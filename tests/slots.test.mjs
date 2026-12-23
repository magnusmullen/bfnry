import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { getLuckyCallout, LUCKY_CALLOUTS } from "../app/slots/lucky-callouts.ts";
import { evaluateScatter, evaluateSlotGrid, LINE_SYMBOLS, MAX_FREE_SPINS, maxBetFor, PAYTABLE, playBaseSpin, playFreeSpin, REEL_WEIGHTS, SCATTER_AWARDS, startBonusRound, symbolFromRandom } from "../app/slots/engine.ts";
import { hideSecrets, hot3Result, insuranceCost, perfectPairsResult } from "../app/blackjack/engine.ts";

test("blackjack never sends the shoe order or the hole card before the reveal", () => {
  const state = { shoe: [{ rank: "9", suit: "♣" }], discard: [], dealer: [{ rank: "K", suit: "♥" }, { rank: "6", suit: "♦" }], phase: "playing" };
  for (const phase of ["playing", "insurance"]) {
    const visible = hideSecrets({ ...state, phase });
    assert.equal("shoe" in visible, false);
    assert.equal("discard" in visible, false);
    assert.equal(visible.shoeCount, 1);
    assert.equal(visible.dealer[0].facedown, true);
    assert.doesNotMatch(JSON.stringify(visible), /K|♥|♣/);
  }
  assert.deepEqual(hideSecrets({ ...state, phase: "complete" }).dealer, state.dealer);
});

test("blackjack insurance always costs whole Suds", () => {
  assert.equal(insuranceCost(5), 2);
  assert.equal(insuranceCost(10), 5);
  assert.equal(insuranceCost(25), 12);
});

test("test funds are limited to local development", async () => {
  const route = await readFile(new URL("../app/api/test-funds/route.ts", import.meta.url), "utf8");
  assert.match(route, /process\.env\.NODE_ENV !== "development"/);
});

test("blackjack side bets identify Perfect Pairs payout tiers", () => {
  assert.deepEqual(perfectPairsResult([{ rank: "8", suit: "♥" }, { rank: "8", suit: "♥" }]), { name: "Perfect pair", odds: 30 });
  assert.deepEqual(perfectPairsResult([{ rank: "8", suit: "♥" }, { rank: "8", suit: "♦" }]), { name: "Colored pair", odds: 12 });
  assert.deepEqual(perfectPairsResult([{ rank: "8", suit: "♥" }, { rank: "8", suit: "♣" }]), { name: "Mixed pair", odds: 5 });
});

test("blackjack Hot 3 recognizes the highest eligible hand", () => {
  assert.deepEqual(hot3Result([{ rank: "7", suit: "♥" }, { rank: "7", suit: "♣" }, { rank: "7", suit: "♦" }]), { name: "7-7-7", odds: 100 });
  assert.deepEqual(hot3Result([{ rank: "7", suit: "♥" }, { rank: "4", suit: "♥" }, { rank: "K", suit: "♥" }]), { name: "Suited 21", odds: 20 });
  assert.deepEqual(hot3Result([{ rank: "10", suit: "♣" }, { rank: "8", suit: "♥" }, { rank: "A", suit: "♦" }]), { name: "Total 19", odds: 1 });
});

const machineFile = new URL("../app/slots/SlotMachine.tsx", import.meta.url);
const gridOf = (...rows) => rows.map((row) => row.split(" "));

test("LUCKY substitutes for the best line symbol on a payline", () => {
  const grid = gridOf("A LUCKY A K Q", "10 J Q K A", "K Q J 10 K");
  const win = evaluateSlotGrid(grid, 20).find(({ line }) => line === 2);
  assert.deepEqual(win && { symbol: win.symbol, count: win.count, payout: win.payout }, { symbol: "A", count: 3, payout: 20 });
});

test("the Aero Disc and Bubble Isle are the top line symbols", () => {
  assert.deepEqual(LINE_SYMBOLS.slice(0, 2), ["DISC", "NOTE"]);
  for (const count of [3, 4, 5]) {
    assert.ok(PAYTABLE.DISC[count] > PAYTABLE.NOTE[count]);
    assert.ok(PAYTABLE.NOTE[count] > PAYTABLE.A[count]);
  }
  const win = evaluateSlotGrid(gridOf("DISC DISC LUCKY DISC DISC", "10 J Q K A", "K Q J 10 K"), 10).find(({ line }) => line === 2);
  assert.deepEqual(win && { symbol: win.symbol, count: win.count, payout: win.payout }, { symbol: "DISC", count: 5, payout: 1500 });
});

test("LUCKY only lands on the middle three reels and SCATTER never makes a line", () => {
  for (const mode of ["base", "free"]) {
    assert.equal(REEL_WEIGHTS[mode][0].LUCKY, 0);
    assert.equal(REEL_WEIGHTS[mode][4].LUCKY, 0);
    for (const reel of [1, 2, 3]) assert.ok(REEL_WEIGHTS[mode][reel].LUCKY > 0);
  }
  assert.ok(REEL_WEIGHTS.free[2].LUCKY > REEL_WEIGHTS.base[2].LUCKY);
  assert.equal(evaluateSlotGrid(gridOf("SCATTER SCATTER SCATTER SCATTER SCATTER", "10 J Q K A", "K Q J 10 K"), 10).find(({ line }) => line === 2), undefined);
});

test("symbols land in proportion to their reel weights", () => {
  for (const reel of [0, 2]) {
    const weights = REEL_WEIGHTS.base[reel];
    const total = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
    const samples = Array.from({ length: total * 4 }, (_, random) => symbolFromRandom(random, reel));
    for (const [symbol, weight] of Object.entries(weights)) assert.equal(samples.filter((shown) => shown === symbol).length, weight * 4, `${symbol} on reel ${reel}`);
  }
});

test("every payout is a whole number of Suds at every bet", () => {
  const multipliers = [...Object.values(PAYTABLE).flatMap((pays) => Object.values(pays)), ...Object.values(SCATTER_AWARDS).map(({ multiplier }) => multiplier)];
  for (const bet of [5, 10, 15, 50, 95, 100]) {
    for (const multiplier of multipliers) assert.ok(Math.abs(bet * multiplier - Math.round(bet * multiplier)) < 1e-9, `${bet} × ${multiplier}`);
  }
});

test("3, 4 and 5+ scatters anywhere start bigger Bubble Baths", () => {
  const withScatters = (count) => {
    const symbols = Array(15).fill("10");
    for (let i = 0; i < count; i++) symbols[i * 3] = "SCATTER";
    return [symbols.slice(0, 5), symbols.slice(5, 10), symbols.slice(10, 15)];
  };
  assert.equal(evaluateScatter(withScatters(2), 10), null);
  assert.deepEqual(evaluateScatter(withScatters(3), 10), { count: 3, spins: 8, multiplier: 2, payout: 20, tier: "BUBBLE BATH" });
  assert.deepEqual(evaluateScatter(withScatters(4), 10), { count: 4, spins: 12, multiplier: 10, payout: 100, tier: "SUPER BUBBLE BATH" });
  assert.deepEqual(evaluateScatter(withScatters(5), 10), { count: 5, spins: 20, multiplier: 50, payout: 500, tier: "BUFFOON BUBBLE BATH" });
});

test("Luckies stick for the rest of a Bubble Bath and the round counts down", () => {
  let round = startBonusRound(10, { count: 3, spins: 2, multiplier: 2, payout: 20, tier: "BUBBLE BATH" });
  // Find random numbers that land a Lucky in the middle cell.
  const luckyRandom = Array.from({ length: 2000 }, (_, random) => random).find((random) => symbolFromRandom(random, 2, "free") === "LUCKY");
  const tenRandom = Array.from({ length: 2000 }, (_, random) => random).find((random) => symbolFromRandom(random, 2, "free") === "10");
  const first = Array(15).fill(tenRandom); first[7] = luckyRandom;
  let spin = playFreeSpin(first, round);
  assert.deepEqual(spin.newSticky, ["1-2"]);
  assert.deepEqual(spin.round.sticky, ["1-2"]);
  assert.equal(spin.round.spinsLeft, 1);
  round = spin.round;
  spin = playFreeSpin(Array(15).fill(tenRandom), round);
  assert.equal(spin.grid[1][2], "LUCKY");
  assert.deepEqual(spin.newSticky, []);
  assert.equal(spin.round.spinsLeft, 0);
  assert.equal(spin.round.totalWon, round.totalWon + spin.payout);
});

test("retriggers add spins but a round never passes the free-spin cap", () => {
  const scatterRandom = Array.from({ length: 2000 }, (_, random) => random).find((random) => symbolFromRandom(random, 0, "free") === "SCATTER");
  const randoms = Array(15).fill(scatterRandom);
  const fresh = { bet: 10, spinsLeft: 5, spinsPlayed: 3, totalWon: 0, sticky: [], tier: "BUBBLE BATH" };
  assert.equal(playFreeSpin(randoms, fresh).round.spinsLeft, 5 - 1 + SCATTER_AWARDS[5].spins);
  const nearCap = { ...fresh, spinsLeft: 2, spinsPlayed: MAX_FREE_SPINS - 4 };
  const capped = playFreeSpin(randoms, nearCap);
  assert.equal(capped.extraSpins, 2);
  assert.equal(capped.round.spinsPlayed + capped.round.spinsLeft, MAX_FREE_SPINS);
});

test("slots pay back a little under 100% over many spins, free spins included", () => {
  let seed = 20261220;
  const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  const randoms = () => Array.from({ length: 15 }, next);
  const spins = 300000;
  const bet = 100;
  let paid = 0;
  for (let i = 0; i < spins; i++) {
    const spin = playBaseSpin(randoms(), bet);
    paid += spin.payout;
    let round = spin.bonus;
    while (round && round.spinsLeft > 0) {
      const free = playFreeSpin(randoms(), round);
      paid += free.payout;
      round = free.round;
    }
  }
  const payback = paid / (spins * bet);
  assert.ok(payback > .9 && payback < 1.02, `payback was ${(payback * 100).toFixed(1)}%`);
});

test("free spins are claimed on the server before they pay", async () => {
  const [route, setup, auth] = await Promise.all([
    readFile(new URL("../app/api/slots/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/setup.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/auth/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(setup, /CREATE TABLE IF NOT EXISTS slot_bonus_rounds/);
  assert.match(auth, /"slot_bonus_rounds"/);
  assert.match(route, /WHERE player_email = \? AND state = \?/);
  assert.match(route, /if \(!claim\.meta\.changes\) return reply/);
  assert.match(route, /Finish your free spins first/);
});

test("bet controls use explicit mobile-safe buttons and functional updates", async () => {
  const machine = await readFile(machineFile, "utf8");
  assert.match(machine, /chooseBet\(Math\.max\(MIN_BET, bet - BET_STEP\), event\)/);
  assert.match(machine, /chooseBet\(Math\.min\(MAX_BET, bet \+ BET_STEP\), event\)/);
  assert.match(machine, /new AudioContextClass\(\)/);
});

test("the paytable shows every symbol's pay at the current bet", async () => {
  const [machine, arcade] = await Promise.all([readFile(machineFile, "utf8"), readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8")]);
  assert.match(machine, /aria-label="Open paytable"/);
  assert.match(machine, /role="dialog" aria-modal="true"/);
  assert.match(machine, /LINE_SYMBOLS\.map\(\(symbol\) =>/);
  assert.match(machine, /event\.key === "Escape"/);
  assert.match(arcade, /<SlotMachine profile=\{profile\} onProfile=\{setProfile\} \/>/);
});

test("Scatter landings build suspense and the board reacts", async () => {
  const [machine, css] = await Promise.all([readFile(machineFile, "utf8"), readFile(new URL("../app/slots/slots.css", import.meta.url), "utf8")]);
  assert.match(machine, /new Audio\("\/sfx\/lucky\.mp3\?v=2"\)/);
  assert.match(machine, /audio\.playbackRate = Math\.min\(1\.35/);
  assert.match(machine, /scatterCountRef\.current \+= landedScatters\.length/);
  assert.match(machine, /if \(count >= 2\) shout\(getLuckyCallout\(count\), count\)/);
  assert.match(machine, /scatterCountRef\.current >= 2 \? 1100 : 180/);
  assert.match(machine, /Hold your breath…/);
  assert.match(machine, /machine\.width \* \(\.2 \+ Math\.random\(\) \* \.6\)/);
  assert.match(machine, /setLandings\(\{\}\); setPlaying\(false\)/);
  assert.match(css, /@keyframes lucky-screen-flash/);
  assert.match(css, /@keyframes suspense-machine-pulse/);
  assert.match(css, /\.lucky-float-callout\{position:fixed;z-index:25;/);
  assert.match(css, /\.slot-cell\.lucky-landed\{transform:none;animation-name:lucky-cell-glow\}/);
  assert.match(css, /\.slot-art\{position:absolute;inset:0;[^}]*overflow:hidden\}/);
});

test("big wins and Bubble Baths get full-machine celebrations, small wins stay quiet", async () => {
  const [machine, css] = await Promise.all([readFile(machineFile, "utf8"), readFile(new URL("../app/slots/slots.css", import.meta.url), "utf8")]);
  assert.match(machine, /tier: "buffoon", atLeast: 75/);
  assert.match(machine, /tier: "mega", atLeast: 25/);
  assert.match(machine, /tier: "big", atLeast: 10/);
  assert.match(machine, /return payout < bet \? "small" : "win";/);
  assert.match(machine, /kind: "bonus-intro"/);
  assert.match(machine, /kind: "bonus-outro"/);
  assert.match(machine, /<CountUp value=\{overlay\.amount\}/);
  assert.match(css, /\.slot-cell\.win-cell\{/);
  assert.match(css, /\.slot-cell\.dim-cell\{/);
  assert.match(css, /\.slot-cell\.sticky\{/);
  assert.match(css, /@keyframes big-win-bubble/);
});

test("each Scatter sequence position has its own editable phrase list", () => {
  assert.equal(LUCKY_CALLOUTS.length, 5);
  LUCKY_CALLOUTS.forEach((phrases) => assert.ok(phrases.length >= 3));
  assert.equal(getLuckyCallout(1, () => 0), LUCKY_CALLOUTS[0][0]);
  assert.equal(getLuckyCallout(2, () => 0), LUCKY_CALLOUTS[1][0]);
  assert.equal(getLuckyCallout(99, () => 0), LUCKY_CALLOUTS[4][0]);
});

test("slot styles are loaded, the reels keep their rhythm and the new art is served", async () => {
  const [layout, machine] = await Promise.all([readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"), readFile(machineFile, "utf8")]);
  assert.match(layout, /import "\.\/slots\/slots\.css";[\s\S]*import "\.\/globals\.css";/);
  assert.match(machine, /}, 92\)/);
  assert.match(machine, /reel === 0 \? 170 : free \? 200 : 260/);
  assert.match(machine, /LUCKY" \? "\?v=4"/);
  for (const art of ["DISC", "NOTE", "SCATTER"]) await readFile(new URL(`../public/slots/${art}.webp`, import.meta.url));
});

test("jukebox has an empty-library state and editable local playlist", async () => {
  const [arcade, jukebox, jukeboxCss, playlist] = await Promise.all([
    readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/Jukebox.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/jukebox.css", import.meta.url), "utf8"),
    readFile(new URL("../app/music/playlist.ts", import.meta.url), "utf8"),
  ]);
  assert.match(arcade, /<Jukebox \/>/);
  assert.match(jukebox, /NOW PLAYING:/);
  assert.match(jukebox, /MUSIC BAY EMPTY/);
  assert.match(jukebox, /type="range"/);
  assert.match(jukebox, /className="jukebox-status"/);
  assert.doesNotMatch(jukebox, /<footer>/);
  assert.match(jukeboxCss, /\.jukebox\{display:none\}/);
  assert.match(playlist, /export const MUSIC_TRACKS/);
  assert.match(playlist, /new URL\("\.\/ocean-dream\.mp3", import\.meta\.url\)\.href/);
});

test("slot and ambient effects always animate regardless of motion preferences", async () => {
  const [machine, arcade, slotsCss, globalCss] = await Promise.all([
    readFile(new URL("../app/slots/SlotMachine.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/slots/slots.css", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(arcade, /prefers-reduced-motion|reducedMotion/);
  assert.doesNotMatch(machine, /prefers-reduced-motion|reducedMotion/);
  assert.doesNotMatch(slotsCss, /prefers-reduced-motion/);
  assert.doesNotMatch(globalCss, /prefers-reduced-motion/);
});

test("Max bets the most the balance covers, in steps of 5 up to 100", () => {
  assert.deepEqual([0, 4, 5, 9, 47, 100, 104, 5000].map(maxBetFor), [0, 0, 5, 5, 45, 100, 100, 100]);
});

test("a spin can be stopped early without changing its result", async () => {
  const machine = await readFile(machineFile, "utf8");
  const stop = machine.slice(machine.indexOf("function stopSpin()"), machine.indexOf("async function runSpin"));
  assert.match(stop, /if \(!playing \|\| stopRequestedRef\.current\) return/);
  assert.doesNotMatch(stop, /fetch\(|setGrid|setResult|onProfile/);
  assert.match(machine, /target = next\.grid/);
});

test("Space plays the slots without hijacking typing, buttons or dialogs", async () => {
  const machine = await readFile(machineFile, "utf8");
  assert.match(machine, /closest\("input, textarea, select, button, a,/);
  assert.match(machine, /querySelector\("\[role=dialog\], dialog\[open\]"\)/);
  assert.match(machine, /if \(!event\.repeat\) primaryAction\(\)/);
});

test("line wins cycle one at a time with their amounts", async () => {
  const machine = await readFile(machineFile, "utf8");
  assert.match(machine, /index = \(index \+ 1\) % result\.wins\.length/);
  assert.match(machine, /className="line-amount"[\s\S]*\+\{activeWin\.payout\}/);
});
