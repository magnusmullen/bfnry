import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { getLuckyCallout, LUCKY_CALLOUTS } from "../app/slots/lucky-callouts.ts";
import { evaluateLuckyBonus, evaluateSlotGrid, PAYTABLE, SYMBOL_WEIGHT_TOTAL, SYMBOL_WEIGHTS, symbolFromRandom } from "../app/slots/engine.ts";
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

test("LUCKY substitutes for the best regular symbol on a payline", () => {
  const grid = [
    ["A", "LUCKY", "A", "K", "Q"],
    ["10", "J", "Q", "K", "A"],
    ["K", "Q", "J", "10", "K"],
  ];

  const win = evaluateSlotGrid(grid, 20).find(({ line }) => line === 2);
  assert.deepEqual(win && { symbol: win.symbol, count: win.count, payout: win.payout }, { symbol: "A", count: 3, payout: 12 });
});

test("LUCKY is not wild on the first or last reel", () => {
  const grid = [
    ["LUCKY", "A", "A", "K", "Q"],
    ["10", "J", "Q", "K", "A"],
    ["K", "Q", "J", "10", "K"],
  ];
  assert.equal(evaluateSlotGrid(grid, 20).find(({ line }) => line === 2), undefined);

  grid[0] = ["A", "A", "A", "A", "LUCKY"];
  const win = evaluateSlotGrid(grid, 20).find(({ line }) => line === 2);
  assert.deepEqual(win && { symbol: win.symbol, count: win.count }, { symbol: "A", count: 4 });
});

test("symbols land in proportion to their weights", () => {
  const samples = Array.from({ length: SYMBOL_WEIGHT_TOTAL * 10 }, (_, random) => symbolFromRandom(random));
  for (const [symbol, weight] of Object.entries(SYMBOL_WEIGHTS)) {
    assert.equal(samples.filter((shown) => shown === symbol).length, weight * 10, symbol);
  }
});

test("every payline payout is a whole number of Suds at every bet", () => {
  for (const bet of [5, 10, 15, 50, 95, 100]) {
    for (const pays of Object.values(PAYTABLE)) {
      for (const multiplier of Object.values(pays)) assert.ok(Math.abs(bet * multiplier - Math.round(bet * multiplier)) < 1e-9, `${bet} × ${multiplier}`);
    }
  }
});

test("slots pay back a little under 100% over many spins", () => {
  let seed = 20261220;
  const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  const spins = 200000;
  const bet = 100;
  let paid = 0;
  for (let spin = 0; spin < spins; spin++) {
    const grid = Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => symbolFromRandom(next())));
    paid += evaluateSlotGrid(grid, bet).reduce((sum, win) => sum + win.payout, 0) + (evaluateLuckyBonus(grid, bet)?.payout ?? 0);
  }
  const payback = paid / (spins * bet);
  assert.ok(payback > .92 && payback < 1.02, `payback was ${(payback * 100).toFixed(1)}%`);
});

test("Lucky bonuses escalate at three, four, and five symbols", () => {
  const gridWith = (count) => {
    const symbols = Array(15).fill("10");
    symbols.fill("LUCKY", 0, count);
    return [symbols.slice(0, 5), symbols.slice(5, 10), symbols.slice(10, 15)];
  };

  assert.deepEqual(evaluateLuckyBonus(gridWith(3), 10), { count: 3, tier: "BIG BONUS", multiplier: 15, payout: 150 });
  assert.deepEqual(evaluateLuckyBonus(gridWith(4), 10), { count: 4, tier: "SUPER BONUS", multiplier: 100, payout: 1000 });
  assert.deepEqual(evaluateLuckyBonus(gridWith(5), 10), { count: 5, tier: "BUFFOON BONUS", multiplier: 500, payout: 5000 });
});

test("bet controls use explicit mobile-safe buttons and functional updates", async () => {
  const arcade = await readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8");
  assert.match(arcade, /type="button" onClick=\{\(\) => \{ setBet\(\(current\) => Math\.max\(5, current - 5\)\)/);
  assert.match(arcade, /type="button" onClick=\{\(\) => \{ setBet\(\(current\) => Math\.min\(100, current \+ 5\)\)/);
  assert.match(arcade, /new AudioContextClass\(\)/);
});

test("Lucky tiles trigger a landing effect when their reel locks", async () => {
  const [arcade, css] = await Promise.all([
    readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/slots/slots.css", import.meta.url), "utf8"),
  ]);
  assert.match(arcade, /playLuckyHit\(luckyNumber\)/);
  assert.match(arcade, /new Audio\("\/sfx\/lucky\.mp3\?v=2"\)/);
  assert.match(arcade, /audio\.playbackRate = Math\.min\(1\.35/);
  assert.match(arcade, /luckyCountRef\.current \+= landedLuckies\.length/);
  assert.match(arcade, /lucky-float-callout/);
  assert.match(css, /@keyframes lucky-impact/);
  assert.match(css, /@keyframes lucky-ring/);
  assert.match(css, /@keyframes lucky-screen-flash/);
  assert.match(css, /@keyframes lucky-word-punch/);
  assert.match(css, /\.slot-cell\.lucky-landed\{transform:none;animation-name:lucky-cell-glow\}/);
  assert.match(arcade, /<span className="slot-art"><img/);
  assert.match(css, /\.slot-art\{position:absolute;inset:0;[^}]*overflow:hidden\}/);
  assert.match(css, /\.spinning \.slot-cell\.lucky-landed \.slot-art img\{animation:lucky-symbol-pop/);
  assert.match(arcade, /setLuckyLandings\(\{\}\); setPlaying\(false\)/);
  assert.doesNotMatch(css, /prefers-reduced-motion/);
});

test("Lucky landings pause later reels and two Luckies add suspense", async () => {
  const [arcade, css] = await Promise.all([
    readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/slots/slots.css", import.meta.url), "utf8"),
  ]);
  assert.match(arcade, /luckyCountRef\.current >= 2 \? 1100 : 180/);
  assert.match(arcade, /playSuspenseSound\(luckyCountRef\.current, suspenseDelay\)/);
  assert.match(arcade, /await new Promise\(\(resolve\) => window\.setTimeout\(resolve, suspenseDelay\)\)/);
  assert.match(arcade, /Hold your breath…/);
  assert.match(css, /@keyframes suspense-machine-pulse/);
});

test("big wins get tiered celebrations and small wins stay quiet", async () => {
  const [arcade, css] = await Promise.all([
    readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/slots/slots.css", import.meta.url), "utf8"),
  ]);
  assert.match(arcade, /tier: "buffoon", atLeast: 75/);
  assert.match(arcade, /tier: "mega", atLeast: 25/);
  assert.match(arcade, /tier: "big", atLeast: 10/);
  assert.match(arcade, /return payout < bet \? "small" : "win";/);
  assert.match(arcade, /className=\{`big-win big-win-\$\{bigWin\.tier\}`\}/);
  assert.match(arcade, /<CountUp value=\{bigWin\.payout\}/);
  assert.match(css, /\.slot-cell\.win-cell\{/);
  assert.match(css, /\.slot-cell\.dim-cell\{/);
  assert.match(css, /@keyframes big-win-bubble/);
});

test("Lucky art is enlarged and each landing gets a varied floating message", async () => {
  const [arcade, css] = await Promise.all([
    readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/slots/slots.css", import.meta.url), "utf8"),
  ]);
  assert.match(arcade, /machine\.width \* \(\.2 \+ Math\.random\(\) \* \.6\)/);
  assert.match(arcade, /getLuckyCallout\(level\)/);
  assert.match(arcade, /if \(level < 2\) return \[\];/);
  assert.match(css, /\.lucky-float-callout\{position:fixed;z-index:25;/);
  assert.match(css, /\.slot-cell\.lucky img\{[^}]*transform:scale\(1\.08\)/);
  assert.match(css, /@keyframes lucky-callout-float/);
});

test("each Lucky sequence position has its own editable phrase list", () => {
  assert.equal(LUCKY_CALLOUTS.length, 5);
  LUCKY_CALLOUTS.forEach((phrases) => assert.ok(phrases.length >= 3));
  assert.equal(getLuckyCallout(1, () => 0), LUCKY_CALLOUTS[0][0]);
  assert.equal(getLuckyCallout(2, () => 0), LUCKY_CALLOUTS[1][0]);
  assert.equal(getLuckyCallout(99, () => 0), LUCKY_CALLOUTS[4][0]);
});

test("Lucky effects are loaded and the baseline reels spin more deliberately", async () => {
  const [layout, arcade] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(layout, /import "\.\/slots\/slots\.css";[\s\S]*import "\.\/globals\.css";/);
  assert.match(arcade, /}, 92\)/);
  assert.match(arcade, /Math\.max\(0, 760 - \(Date\.now\(\) - startedAt\)\)/);
  assert.match(arcade, /reel === 0 \? 170 : 260/);
  assert.match(arcade, /LUCKY" \? "\?v=4"/);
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
  const [arcade, slotsCss, globalCss] = await Promise.all([
    readFile(new URL("../app/Arcade.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/slots/slots.css", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(arcade, /prefers-reduced-motion|reducedMotion/);
  assert.doesNotMatch(slotsCss, /prefers-reduced-motion/);
  assert.doesNotMatch(globalCss, /prefers-reduced-motion/);
});
