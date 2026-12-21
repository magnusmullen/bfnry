import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { collect, GROWN_WATER_REWARD, PRODUCE_EVERY_MS, SPECIES, SPROUT_WATER_REWARD, STORE_CAP, WATERS_TO_GROW, pickSpecies, plotPrice, settle, water } from "../app/garden/engine.ts";

const planted = (extra = {}) => ({ id: "p", species: "bubble-daisy", plot: 0, waters: 0, thirstyAt: 1000, grownAt: null, stored: 0, producedAt: 0, ...extra });

test("the first plot is free and each new one costs double", () => {
  assert.deepEqual([1, 2, 3, 4].map(plotPrice), [100, 200, 400, 800]);
  assert.equal(plotPrice(9), null);
});

test("seed packets always give a real species", () => {
  for (const random of [0, 1, 0x7fffffff, 0xffffffff]) assert.ok(SPECIES.includes(pickSpecies(random)));
});

test("plants can only be watered when they ask", () => {
  assert.equal(water(planted(), 999, 0), null);
  assert.equal(water(planted({ plot: null }), 5000, 0), null);
  const result = water(planted(), 1000, 0);
  assert.equal(result.reward, SPROUT_WATER_REWARD);
  assert.equal(result.plant.waters, 1);
  assert.ok(result.plant.thirstyAt > 1000);
});

test("a sprout grows up after enough waterings, then pays more", () => {
  let plant = planted();
  let now = 1000;
  for (let i = 1; i <= WATERS_TO_GROW; i++) {
    const result = water(plant, now, 0);
    assert.equal(result.grewUp, i === WATERS_TO_GROW);
    plant = result.plant; now = plant.thirstyAt;
  }
  assert.equal(plant.grownAt !== null, true);
  assert.equal(water(plant, now, 0).reward, GROWN_WATER_REWARD);
});

test("grown plants make Suds over time, stop when thirsty, and cap out", () => {
  const grown = planted({ grownAt: 0, thirstyAt: 10 * PRODUCE_EVERY_MS });
  assert.equal(settle(grown, 3 * PRODUCE_EVERY_MS + 5).stored, 3);
  assert.equal(settle(grown, 50 * PRODUCE_EVERY_MS).stored, 10, "nothing is made while thirsty");
  assert.equal(settle(planted({ grownAt: 0, thirstyAt: Infinity }), 1000 * PRODUCE_EVERY_MS).stored, STORE_CAP);
  assert.equal(settle(planted(), 50 * PRODUCE_EVERY_MS).stored, 0, "sprouts don't make Suds");
  const { plant, amount } = collect(grown, 4 * PRODUCE_EVERY_MS);
  assert.equal(amount, 4);
  assert.equal(settle(plant, 5 * PRODUCE_EVERY_MS).stored, 1);
});

test("uncommon plants make a little more than common ones", () => {
  const daisy = SPECIES.find((species) => species.id === "bubble-daisy");
  const raspberry = SPECIES.find((species) => species.id === "jelly-raspberry");
  assert.equal(raspberry.rarity, "Uncommon");
  assert.ok(raspberry.weight < daisy.weight, "rarer than the daisy");
  assert.ok(raspberry.produceEveryMs < daisy.produceEveryMs && raspberry.waterReward > daisy.waterReward);
  const grownRaspberry = planted({ species: "jelly-raspberry", grownAt: 0, thirstyAt: Infinity });
  assert.equal(settle(grownRaspberry, 6 * 60_000).stored, 4);
  assert.equal(water(grownRaspberry, Infinity, 0).reward, raspberry.waterReward);
});

test("the garden route keeps Suds changes on the server and moves with new accounts", async () => {
  const [route, auth] = await Promise.all([
    readFile(new URL("../app/api/garden/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/auth/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(route, /getPlayerIdentity\(request\)/);
  assert.doesNotMatch(route, /body\.(amount|reward|balance)/);
  assert.match(auth, /"garden_players", "garden_plants"/);
});
