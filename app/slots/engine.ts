export const REGULAR_SLOT_SYMBOLS = ["A", "K", "Q", "J", "10"] as const;
export const SLOT_SYMBOLS = [...REGULAR_SLOT_SYMBOLS, "LUCKY"] as const;
export type RegularSlotSymbol = typeof REGULAR_SLOT_SYMBOLS[number];
export type SlotSymbol = typeof SLOT_SYMBOLS[number];
export type SlotGrid = SlotSymbol[][];

// How often each symbol lands, out of SYMBOL_WEIGHT_TOTAL. A is rarest, 10 most common.
// These weights, the paytable and the Lucky bonus are tuned together for about 97% payback
// (players lose about 3% of what they bet over time). Re-run a simulation after changing any of them.
export const SYMBOL_WEIGHTS: Record<SlotSymbol, number> = { A: 40, K: 45, Q: 50, J: 55, "10": 60, LUCKY: 7 };
export const SYMBOL_WEIGHT_TOTAL = Object.values(SYMBOL_WEIGHTS).reduce((sum, weight) => sum + weight, 0);

// LUCKY only stands in for other symbols on the middle three reels (reels are numbered from 0).
export const WILD_REELS: readonly number[] = [1, 2, 3];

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
export const PAYTABLE: Record<RegularSlotSymbol, Record<3 | 4 | 5, number>> = {
  A: { 3: .6, 4: 3, 5: 25 }, K: { 3: .4, 4: 2, 5: 15 },
  Q: { 3: .4, 4: 1.6, 5: 10 }, J: { 3: .2, 4: 1, 5: 8 },
  "10": { 3: .2, 4: .8, 5: 6 },
};

export const LUCKY_BONUS_MULTIPLIERS = { 3: 15, 4: 100, 5: 500 } as const;

export type SlotWin = { line: number; symbol: RegularSlotSymbol; count: 3 | 4 | 5; multiplier: number; payout: number; rows: readonly number[] };
export type LuckyBonus = { count: number; tier: "BIG BONUS" | "SUPER BONUS" | "BUFFOON BONUS"; multiplier: number; payout: number };

export function symbolFromRandom(random: number): SlotSymbol {
  let bucket = random % SYMBOL_WEIGHT_TOTAL;
  for (const symbol of SLOT_SYMBOLS) {
    bucket -= SYMBOL_WEIGHTS[symbol];
    if (bucket < 0) return symbol;
  }
  return "10";
}

export function evaluateSlotGrid(grid: SlotGrid, bet: number): SlotWin[] {
  const wins: SlotWin[] = [];
  PAYLINES.forEach((rows, index) => {
    let best: SlotWin | null = null;
    for (const symbol of REGULAR_SLOT_SYMBOLS) {
      let count = 0;
      while (count < 5) {
        const shown = grid[rows[count]][count];
        if (shown !== symbol && !(shown === "LUCKY" && WILD_REELS.includes(count))) break;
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

export function evaluateLuckyBonus(grid: SlotGrid, bet: number): LuckyBonus | null {
  const count = grid.flat().filter((symbol) => symbol === "LUCKY").length;
  if (count < 3) return null;
  const tier = count >= 5 ? "BUFFOON BONUS" : count === 4 ? "SUPER BONUS" : "BIG BONUS";
  const multiplier = LUCKY_BONUS_MULTIPLIERS[count >= 5 ? 5 : count === 4 ? 4 : 3];
  return { count, tier, multiplier, payout: bet * multiplier };
}
