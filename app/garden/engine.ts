// Rules for Bubble Garden. Everything here is plain data and maths so the
// server and the tests share it; the server is the only one that changes Suds.

export type Rarity = "Common" | "Uncommon" | "Rare" | "Legendary";
/** `produceEveryMs` and `waterReward` are for grown plants; sprouts all pay the same. */
export type Species = { id: string; name: string; image: string; weight: number; rarity: Rarity; produceEveryMs: number; waterReward: number };

/** Seed packets pick from this list by weight. Add a species with its art in public/garden/. */
export const SPECIES: readonly Species[] = [
  { id: "bubble-daisy", name: "Bubble Daisy", image: "/garden/bubble-daisy.webp", weight: 3, rarity: "Common", produceEveryMs: 2 * 60_000, waterReward: 8 },
  { id: "jelly-raspberry", name: "Jelly Raspberry", image: "/garden/jelly-raspberry.webp", weight: 1, rarity: "Uncommon", produceEveryMs: 90_000, waterReward: 10 },
];

export const SEED_PRICE = 40;
export const MAX_PLOTS = 9;
export const MAX_POUCH = 6;
/** Waterings a sprout needs, each time it asks, before it grows up. */
export const WATERS_TO_GROW = 5;
export const SPROUT_WATER_REWARD = 3;
/** What a grown Common plant pays per watering and how often it makes a Sud. */
export const GROWN_WATER_REWARD = 8;
export const PRODUCE_EVERY_MS = 2 * 60_000;
/** …and hold at most this many before someone collects them. */
export const STORE_CAP = 30;

const MINUTE = 60_000;
const FIRST_THIRST: [number, number] = [20_000, 60_000];
const SPROUT_THIRST: [number, number] = [1 * MINUTE, 3 * MINUTE];
const GROWN_THIRST: [number, number] = [15 * MINUTE, 45 * MINUTE];

export type Plant = {
  id: string;
  species: string;
  plot: number | null;
  waters: number;
  thirstyAt: number;
  grownAt: number | null;
  stored: number;
  producedAt: number;
};

/** The first plot is free; each one after costs twice the last, starting at 100. */
export function plotPrice(plotsOwned: number): number | null {
  if (plotsOwned >= MAX_PLOTS) return null;
  return 100 * 2 ** (plotsOwned - 1);
}

/** `random` is a uniform 32-bit number. */
export function pickSpecies(random: number): Species {
  const total = SPECIES.reduce((sum, species) => sum + species.weight, 0);
  let roll = (random / 0x1_0000_0000) * total;
  for (const species of SPECIES) {
    roll -= species.weight;
    if (roll < 0) return species;
  }
  return SPECIES[SPECIES.length - 1];
}

export const speciesById = (id: string) => SPECIES.find((species) => species.id === id) ?? SPECIES[0];

function between([low, high]: [number, number], random: number) {
  return low + Math.floor((random / 0x1_0000_0000) * (high - low));
}

export const firstThirst = (now: number, random: number) => now + between(FIRST_THIRST, random);

/** Banks what a grown plant made up to `now`. It makes nothing while thirsty. */
export function settle(plant: Plant, now: number): Plant {
  if (plant.grownAt === null || plant.plot === null) return plant;
  const until = Math.min(now, plant.thirstyAt);
  if (until <= plant.producedAt) return plant;
  const every = speciesById(plant.species).produceEveryMs;
  const made = Math.floor((until - plant.producedAt) / every);
  const stored = Math.min(STORE_CAP, plant.stored + made);
  // A full plant doesn't keep a backlog: the clock restarts once it empties.
  const producedAt = stored >= STORE_CAP ? until : plant.producedAt + made * every;
  return { ...plant, stored, producedAt };
}

export type WaterResult = { plant: Plant; reward: number; grewUp: boolean };

/** Waters a planted, thirsty plant. Returns null if it doesn't need water yet. */
export function water(plant: Plant, now: number, random: number): WaterResult | null {
  if (plant.plot === null || now < plant.thirstyAt) return null;
  const settled = settle(plant, now);
  const waters = settled.waters + 1;
  const wasGrown = settled.grownAt !== null;
  const grewUp = !wasGrown && waters >= WATERS_TO_GROW;
  const grown = wasGrown || grewUp;
  return {
    plant: {
      ...settled,
      waters,
      grownAt: grewUp ? now : settled.grownAt,
      thirstyAt: now + between(grown ? GROWN_THIRST : SPROUT_THIRST, random),
      // Production restarts from the watering, so thirsty time never counts.
      producedAt: grown ? now : settled.producedAt,
    },
    reward: wasGrown ? speciesById(plant.species).waterReward : SPROUT_WATER_REWARD,
    grewUp,
  };
}

/** Empties a grown plant's Suds bubble. */
export function collect(plant: Plant, now: number): { plant: Plant; amount: number } {
  const settled = settle(plant, now);
  return { plant: { ...settled, stored: 0 }, amount: settled.stored };
}
