// Suds & Symbols rules. Everything here is pure so the server, the tests and the payback
// simulation all use exactly the same logic. Results are decided on the server only.

export const LINE_SYMBOLS = ["DISC", "NOTE", "A", "K", "Q", "J", "10"] as const;
export const SLOT_SYMBOLS = [...LINE_SYMBOLS, "LUCKY", "SCATTER"] as const;
export type LineSymbol = typeof LINE_SYMBOLS[number];
export type SlotSymbol = typeof SLOT_SYMBOLS[number];
export type SlotGrid = SlotSymbol[][];
export type SpinMode = "base" | "free";

export const SYMBOL_NAMES: Record<SlotSymbol, string> = {
  DISC: "Aero Disc", NOTE: "Bubble Isle", A: "A", K: "K", Q: "Q", J: "J", "10": "10", LUCKY: "Lucky", SCATTER: "Scatter",
};

// How often each symbol lands on each reel, as weights. LUCKY only lands on the middle three reels,
// where it is wild. During free spins Luckies land more often, and they stick (see playFreeSpin).
// The weights, the paytable and the scatter awards are tuned together for about 96% payback
// (about 71% from the base game and 25% from free spins).
// Run `node scripts/slots-payback.mjs` after changing any of them.
const BASE_WEIGHTS = { DISC: 16, NOTE: 22, A: 40, K: 45, Q: 50, J: 55, "10": 60, SCATTER: 8 } as const;
function reelWeights(lucky: number): Record<SlotSymbol, number>[] {
  return [0, 1, 2, 3, 4].map((reel) => ({ ...BASE_WEIGHTS, LUCKY: reel === 0 || reel === 4 ? 0 : lucky }));
}
export const REEL_WEIGHTS: Record<SpinMode, Record<SlotSymbol, number>[]> = { base: reelWeights(7), free: reelWeights(13) };

export const PAYLINES = [
  [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
  [0, 1, 1, 1, 0], [2, 1, 1, 1, 2],
  [1, 2, 2, 2, 1], [1, 0, 0, 0, 1], [0, 1, 0, 1, 0],
  [2, 1, 2, 1, 2], [1, 0, 1, 0, 1], [1, 2, 1, 2, 1],
  [2, 2, 1, 2, 2], [0, 0, 1, 0, 0], [1, 1, 0, 1, 1],
  [1, 1, 2, 1, 1],
] as const;

// Multipliers of the whole bet. Keep them multiples of 0.2 so every 5-Sud bet step pays whole Suds.
export const PAYTABLE: Record<LineSymbol, Record<3 | 4 | 5, number>> = {
  DISC: { 3: 3, 4: 15, 5: 150 },
  NOTE: { 3: 1.6, 4: 8, 5: 60 },
  A: { 3: 1, 4: 4, 5: 30 }, K: { 3: .8, 4: 3, 5: 20 },
  Q: { 3: .6, 4: 2, 5: 15 }, J: { 3: .4, 4: 1.6, 5: 10 },
  "10": { 3: .4, 4: 1.2, 5: 8 },
};

// 3, 4 or 5+ scatters anywhere: free spins plus an instant payout (a multiple of the bet).
// Landing them again during free spins adds the same number of spins, up to MAX_FREE_SPINS in one round.
export const SCATTER_AWARDS = {
  3: { spins: 8, multiplier: 2, tier: "BUBBLE BATH" },
  4: { spins: 12, multiplier: 10, tier: "SUPER BUBBLE BATH" },
  5: { spins: 20, multiplier: 50, tier: "BUFFOON BUBBLE BATH" },
} as const;
export const MAX_FREE_SPINS = 60;

export type SlotWin = { line: number; symbol: LineSymbol; count: 3 | 4 | 5; multiplier: number; payout: number; rows: readonly number[] };
export type ScatterAward = { count: number; spins: number; multiplier: number; payout: number; tier: typeof SCATTER_AWARDS[3 | 4 | 5]["tier"] };
export type BonusRound = { bet: number; spinsLeft: number; spinsPlayed: number; totalWon: number; sticky: string[]; tier: ScatterAward["tier"] };

const cellKey = (row: number, reel: number) => `${row}-${reel}`;

export function symbolFromRandom(random: number, reel = 2, mode: SpinMode = "base"): SlotSymbol {
  const weights = REEL_WEIGHTS[mode][reel];
  const total = SLOT_SYMBOLS.reduce((sum, symbol) => sum + weights[symbol], 0);
  let bucket = random % total;
  for (const symbol of SLOT_SYMBOLS) {
    bucket -= weights[symbol];
    if (bucket < 0) return symbol;
  }
  return "10";
}

/** Builds a 3 × 5 grid from 15 random 32-bit numbers. Sticky cells always show LUCKY. */
export function makeGrid(randoms: ArrayLike<number>, mode: SpinMode = "base", sticky: readonly string[] = []): SlotGrid {
  return Array.from({ length: 3 }, (_, row) => Array.from({ length: 5 }, (_, reel) =>
    sticky.includes(cellKey(row, reel)) ? "LUCKY" : symbolFromRandom(randoms[row * 5 + reel], reel, mode)));
}

export function evaluateSlotGrid(grid: SlotGrid, bet: number): SlotWin[] {
  const wins: SlotWin[] = [];
  PAYLINES.forEach((rows, index) => {
    let best: SlotWin | null = null;
    for (const symbol of LINE_SYMBOLS) {
      let count = 0;
      while (count < 5) {
        const shown = grid[rows[count]][count];
        if (shown !== symbol && shown !== "LUCKY") break;
        count++;
      }
      if (count < 3) continue;
      const matched = count as 3 | 4 | 5;
      const multiplier = PAYTABLE[symbol][matched];
      const candidate = { line: index + 1, symbol, count: matched, multiplier, payout: Math.max(1, Math.round(bet * multiplier)), rows };
      if (!best || candidate.payout > best.payout) best = candidate;
    }
    if (best) wins.push(best);
  });
  return wins;
}

export function evaluateScatter(grid: SlotGrid, bet: number): ScatterAward | null {
  const count = grid.flat().filter((symbol) => symbol === "SCATTER").length;
  if (count < 3) return null;
  const award = SCATTER_AWARDS[count >= 5 ? 5 : count === 4 ? 4 : 3];
  return { count, spins: award.spins, multiplier: award.multiplier, payout: bet * award.multiplier, tier: award.tier };
}

export function luckyCells(grid: SlotGrid): string[] {
  return grid.flatMap((row, rowIndex) => row.flatMap((symbol, reel) => symbol === "LUCKY" ? [cellKey(rowIndex, reel)] : []));
}

export function startBonusRound(bet: number, award: ScatterAward): BonusRound {
  return { bet, spinsLeft: award.spins, spinsPlayed: 0, totalWon: 0, sticky: [], tier: award.tier };
}

/** Plays one base-game spin for `bet`. */
export function playBaseSpin(randoms: ArrayLike<number>, bet: number) {
  const grid = makeGrid(randoms, "base");
  const wins = evaluateSlotGrid(grid, bet);
  const scatter = evaluateScatter(grid, bet);
  const payout = wins.reduce((sum, win) => sum + win.payout, 0) + (scatter?.payout ?? 0);
  return { grid, wins, scatter, payout, bonus: scatter ? startBonusRound(bet, scatter) : null };
}

/** Plays one free spin of a bonus round. Every Lucky that lands stays put for the rest of the round. */
export function playFreeSpin(randoms: ArrayLike<number>, round: BonusRound) {
  const grid = makeGrid(randoms, "free", round.sticky);
  const wins = evaluateSlotGrid(grid, round.bet);
  const scatter = evaluateScatter(grid, round.bet);
  const payout = wins.reduce((sum, win) => sum + win.payout, 0) + (scatter?.payout ?? 0);
  const totalSpins = round.spinsPlayed + round.spinsLeft;
  const extra = scatter ? Math.max(0, Math.min(scatter.spins, MAX_FREE_SPINS - totalSpins)) : 0;
  const newSticky = luckyCells(grid).filter((cell) => !round.sticky.includes(cell));
  const next: BonusRound = {
    ...round,
    spinsLeft: round.spinsLeft - 1 + extra,
    spinsPlayed: round.spinsPlayed + 1,
    totalWon: round.totalWon + payout,
    sticky: [...round.sticky, ...newSticky],
  };
  return { grid, wins, scatter, payout, extraSpins: extra, newSticky, round: next };
}

export const MIN_BET = 5;
export const MAX_BET = 100;
export const BET_STEP = 5;

/** The biggest allowed bet this balance can cover, or 0 if it can't cover the smallest one. */
export function maxBetFor(balance: number) {
  return Math.max(0, Math.min(MAX_BET, Math.floor(balance / BET_STEP) * BET_STEP));
}
