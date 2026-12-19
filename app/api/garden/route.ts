import { env } from "cloudflare:workers";
import { ensureDatabase } from "../../../db/setup";
import { getPlayerIdentity, type PlayerIdentity } from "../../player";
import { collect, firstThirst, MAX_PLOTS, MAX_POUCH, pickSpecies, plotPrice, SEED_PRICE, settle, water, type Plant } from "../../garden/engine";

type Row = { id: string; species: string; plot: number | null; waters: number; thirsty_at: number; grown_at: number | null; stored: number; produced_at: number; rev: string };

class Problem extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const random = () => crypto.getRandomValues(new Uint32Array(1))[0];
const toPlant = (row: Row): Plant => ({ id: row.id, species: row.species, plot: row.plot, waters: row.waters, thirstyAt: row.thirsty_at, grownAt: row.grown_at, stored: row.stored, producedAt: row.produced_at });
const balanceAtLeast = "EXISTS (SELECT 1 FROM players WHERE email = ?1 AND balance >= ?2)";

async function setUp(user: PlayerIdentity) {
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO players (email, display_name, balance, created_at, updated_at) VALUES (?, ?, 100, ?, ?)").bind(user.email, user.displayName, now, now),
    env.DB.prepare("INSERT OR IGNORE INTO garden_players (player_email) VALUES (?)").bind(user.email),
  ]);
}

async function snapshot(user: PlayerIdentity) {
  const now = Date.now();
  const [player, garden, plants] = await env.DB.batch([
    env.DB.prepare("SELECT display_name, balance FROM players WHERE email = ?").bind(user.email),
    env.DB.prepare("SELECT plots FROM garden_players WHERE player_email = ?").bind(user.email),
    env.DB.prepare("SELECT * FROM garden_plants WHERE player_email = ? ORDER BY created_at").bind(user.email),
  ]);
  const profile = player.results[0] as { display_name: string; balance: number };
  const plots = (garden.results[0] as { plots: number }).plots;
  return {
    displayName: profile.display_name, balance: profile.balance, demo: user.demo, now,
    plots, nextPlotPrice: plotPrice(plots), seedPrice: SEED_PRICE, maxPlots: MAX_PLOTS, maxPouch: MAX_POUCH,
    // Grown plants show what they've made so far; nothing is saved by looking.
    plants: (plants.results as Row[]).map((row) => {
      const plant = settle(toPlant(row), now);
      return { ...plant, thirsty: plant.plot !== null && now >= plant.thirstyAt, thirstyAt: undefined, producedAt: undefined };
    }),
  };
}

async function loadPlant(user: PlayerIdentity, id: unknown) {
  if (typeof id !== "string") throw new Problem("Pick a plant first.");
  const row = await env.DB.prepare("SELECT * FROM garden_plants WHERE id = ? AND player_email = ?").bind(id, user.email).first<Row>();
  if (!row) throw new Problem("That plant isn’t in your garden.", 404);
  return row;
}

/** Saves a plant only if nobody changed it meanwhile, then pays out once, in the same transaction. */
async function savePlant(user: PlayerIdentity, before: Row, plant: Plant, payout: number) {
  const rev = crypto.randomUUID();
  const [saved] = await env.DB.batch([
    env.DB.prepare("UPDATE garden_plants SET waters = ?, thirsty_at = ?, grown_at = ?, stored = ?, produced_at = ?, rev = ? WHERE id = ? AND rev = ?")
      .bind(plant.waters, plant.thirstyAt, plant.grownAt, plant.stored, plant.producedAt, rev, before.id, before.rev),
    env.DB.prepare("UPDATE players SET balance = balance + ?, updated_at = ? WHERE email = ? AND EXISTS (SELECT 1 FROM garden_plants WHERE id = ? AND rev = ?)")
      .bind(payout, new Date().toISOString(), user.email, before.id, rev),
  ]);
  if (!saved.meta.changes) throw new Problem("That plant just changed. Try again.", 409);
}

async function act(user: PlayerIdentity, body: { action?: string; plantId?: unknown; plot?: unknown }) {
  const now = Date.now();
  switch (body.action) {
    case "buy-seed": {
      const id = crypto.randomUUID();
      const species = pickSpecies(random());
      const [bought] = await env.DB.batch([
        env.DB.prepare(`INSERT INTO garden_plants (id, player_email, species, rev, created_at)
          SELECT ?3, ?1, ?4, ?3, ?5 WHERE ${balanceAtLeast} AND (SELECT COUNT(*) FROM garden_plants WHERE player_email = ?1 AND plot IS NULL) < ?6`)
          .bind(user.email, SEED_PRICE, id, species.id, now, MAX_POUCH),
        env.DB.prepare("UPDATE players SET balance = balance - ?2, updated_at = ?3 WHERE email = ?1 AND EXISTS (SELECT 1 FROM garden_plants WHERE id = ?4)")
          .bind(user.email, SEED_PRICE, new Date(now).toISOString(), id),
      ]);
      if (!bought.meta.changes) throw new Problem(`You need ${SEED_PRICE} Suds and room in your seed pouch.`, 409);
      return { event: { kind: "seed", species: species.id, plantId: id } };
    }
    case "buy-plot": {
      const garden = await env.DB.prepare("SELECT plots FROM garden_players WHERE player_email = ?").bind(user.email).first<{ plots: number }>();
      const price = plotPrice(garden!.plots);
      if (price === null) throw new Problem("Your garden is as big as it gets!", 409);
      const rev = crypto.randomUUID();
      const [bought] = await env.DB.batch([
        env.DB.prepare(`UPDATE garden_players SET plots = plots + 1, rev = ?3 WHERE player_email = ?1 AND plots = ?4 AND ${balanceAtLeast}`)
          .bind(user.email, price, rev, garden!.plots),
        env.DB.prepare("UPDATE players SET balance = balance - ?2, updated_at = ?4 WHERE email = ?1 AND EXISTS (SELECT 1 FROM garden_players WHERE player_email = ?1 AND rev = ?3)")
          .bind(user.email, price, rev, new Date(now).toISOString()),
      ]);
      if (!bought.meta.changes) throw new Problem(`A new plot costs ${price} Suds.`, 409);
      return { event: { kind: "plot" } };
    }
    case "plant": {
      const row = await loadPlant(user, body.plantId);
      const plot = Number(body.plot);
      if (row.plot !== null) throw new Problem("That one’s already in the ground.", 409);
      if (!Number.isInteger(plot) || plot < 0 || plot >= MAX_PLOTS) throw new Problem("Pick a plot.");
      try {
        const result = await env.DB.prepare("UPDATE garden_plants SET plot = ?, thirsty_at = ?, produced_at = ?, rev = ? WHERE id = ? AND rev = ? AND ? < (SELECT plots FROM garden_players WHERE player_email = ?)")
          .bind(plot, firstThirst(now, random()), now, crypto.randomUUID(), row.id, row.rev, plot, user.email).run();
        if (!result.meta.changes) throw new Problem("You don’t own that plot yet.", 409);
      } catch (error) {
        if (String(error).includes("UNIQUE")) throw new Problem("Something is already growing there.", 409);
        throw error;
      }
      return { event: { kind: "planted", plantId: row.id } };
    }
    case "water": {
      const row = await loadPlant(user, body.plantId);
      const result = water(toPlant(row), now, random());
      if (!result) throw new Problem(row.plot === null ? "Plant it first!" : "It isn’t thirsty yet.", 409);
      await savePlant(user, row, result.plant, result.reward);
      return { event: { kind: result.grewUp ? "grew" : "watered", plantId: row.id, amount: result.reward } };
    }
    case "collect": {
      const row = await loadPlant(user, body.plantId);
      const result = collect(toPlant(row), now);
      if (!result.amount) throw new Problem("Nothing to collect yet.", 409);
      await savePlant(user, row, result.plant, result.amount);
      return { event: { kind: "collected", plantId: row.id, amount: result.amount } };
    }
    default:
      throw new Problem("Unknown garden action.");
  }
}

function reply(user: PlayerIdentity, data: object, status = 200) {
  const response = Response.json(data, { status });
  if (user.cookie) response.headers.set("Set-Cookie", user.cookie);
  return response;
}

export async function GET(request: Request) {
  await ensureDatabase();
  const user = await getPlayerIdentity(request);
  await setUp(user);
  return reply(user, await snapshot(user));
}

export async function POST(request: Request) {
  await ensureDatabase();
  const user = await getPlayerIdentity(request);
  const body = await request.json().catch(() => ({})) as { action?: string; plantId?: unknown; plot?: unknown };
  await setUp(user);
  try {
    const { event } = await act(user, body);
    return reply(user, { ...await snapshot(user), event });
  } catch (error) {
    if (error instanceof Problem) return reply(user, { error: error.message }, error.status);
    throw error;
  }
}
