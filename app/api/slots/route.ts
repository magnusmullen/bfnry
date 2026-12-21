import { env } from "cloudflare:workers";
import { ensureDatabase } from "../../../db/setup";
import { getPlayerIdentity } from "../../player";
import { recordRound } from "../../stats";
import { playBaseSpin, playFreeSpin, type BonusRound } from "../../slots/engine";

const randoms = () => crypto.getRandomValues(new Uint32Array(15));

async function loadBonus(playerEmail: string) {
  const row = await env.DB.prepare("SELECT state FROM slot_bonus_rounds WHERE player_email = ?").bind(playerEmail).first<{ state: string }>();
  return row ? { raw: row.state, round: JSON.parse(row.state) as BonusRound } : null;
}

// Lets the page pick up a Bubble Bath round that was still going when it was closed.
export async function GET(request: Request) {
  await ensureDatabase();
  const user = await getPlayerIdentity(request);
  const bonus = await loadBonus(user.email);
  const response = Response.json({ bonus: bonus?.round ?? null });
  if (user.cookie) response.headers.set("Set-Cookie", user.cookie);
  return response;
}

export async function POST(request: Request) {
  await ensureDatabase();
  const body = await request.json().catch(() => ({})) as { bet?: number; free?: boolean };
  const user = await getPlayerIdentity(request);
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT OR IGNORE INTO players (email, display_name, balance, created_at, updated_at) VALUES (?, ?, 100, ?, ?)").bind(user.email, user.displayName, now, now).run();
  const active = await loadBonus(user.email);
  const reply = (data: object, status = 200) => {
    const response = Response.json(data, { status });
    if (user.cookie) response.headers.set("Set-Cookie", user.cookie);
    return response;
  };

  if (body.free) {
    if (!active) return reply({ error: "No free spins left" }, 409);
    const spin = playFreeSpin(randoms(), active.round);
    const finished = spin.round.spinsLeft <= 0;
    // Claim this free spin first, so two requests racing for the same spin can't both be paid.
    const claim = finished
      ? await env.DB.prepare("DELETE FROM slot_bonus_rounds WHERE player_email = ? AND state = ?").bind(user.email, active.raw).run()
      : await env.DB.prepare("UPDATE slot_bonus_rounds SET state = ?, updated_at = ? WHERE player_email = ? AND state = ?").bind(JSON.stringify(spin.round), now, user.email, active.raw).run();
    if (!claim.meta.changes) return reply({ error: "That free spin was already played" }, 409);
    await env.DB.batch([
      env.DB.prepare("UPDATE players SET balance = balance + ?, updated_at = ? WHERE email = ?").bind(spin.payout, now, user.email),
      env.DB.prepare("INSERT INTO slot_results (player_email, bet, payout, grid, created_at) VALUES (?, 0, ?, ?, ?)").bind(user.email, spin.payout, JSON.stringify(spin.grid), now),
      recordRound(user.email, "slots", spin.payout),
    ]);
    const balance = (await env.DB.prepare("SELECT balance FROM players WHERE email = ?").bind(user.email).first<{ balance: number }>())?.balance ?? 0;
    return reply({
      displayName: user.displayName, balance, demo: user.demo, free: true, bet: spin.round.bet,
      grid: spin.grid, wins: spin.wins, scatter: spin.scatter, payout: spin.payout, delta: spin.payout,
      extraSpins: spin.extraSpins, newSticky: spin.newSticky, bonus: spin.round,
    });
  }

  if (active) return reply({ error: "Finish your free spins first", bonus: active.round }, 409);
  const bet = Number(body.bet);
  if (!Number.isInteger(bet) || bet < 5 || bet > 100 || bet % 5 !== 0) return reply({ error: "Bet must be between 5 and 100 Suds, in steps of 5" }, 400);
  const current = await env.DB.prepare("SELECT balance FROM players WHERE email = ?").bind(user.email).first<{ balance: number }>();
  if (!current || current.balance < bet) return reply({ error: "Not enough Suds" }, 409);

  const spin = playBaseSpin(randoms(), bet);
  const delta = spin.payout - bet;
  const charged = await env.DB.prepare("UPDATE players SET balance = balance + ?, updated_at = ? WHERE email = ? AND balance >= ?").bind(delta, now, user.email, bet).run();
  if (!charged.meta.changes) return reply({ error: "Not enough Suds" }, 409);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO slot_results (player_email, bet, payout, grid, created_at) VALUES (?, ?, ?, ?, ?)").bind(user.email, bet, spin.payout, JSON.stringify(spin.grid), now),
    recordRound(user.email, "slots", delta),
    ...(spin.bonus ? [env.DB.prepare("INSERT OR REPLACE INTO slot_bonus_rounds (player_email, state, updated_at) VALUES (?, ?, ?)").bind(user.email, JSON.stringify(spin.bonus), now)] : []),
  ]);
  const balance = (await env.DB.prepare("SELECT balance FROM players WHERE email = ?").bind(user.email).first<{ balance: number }>())?.balance ?? 0;
  return reply({
    displayName: user.displayName, balance, demo: user.demo, free: false, bet,
    grid: spin.grid, wins: spin.wins, scatter: spin.scatter, payout: spin.payout, delta,
    extraSpins: 0, newSticky: [], bonus: spin.bonus,
  });
}
