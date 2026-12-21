// Simulates Suds & Symbols with the real rules and prints its payback and how often things happen.
// Usage: node scripts/slots-payback.mjs [spins]   (default 1,000,000 paid spins)
import { playBaseSpin, playFreeSpin } from "../app/slots/engine.ts";

const spins = Number(process.argv[2]) || 1_000_000;
const bet = 100;
const randoms = new Uint32Array(15);
const roll = () => crypto.getRandomValues(randoms);

let paid = 0, basePaid = 0, bonusPaid = 0, hits = 0, belowBet = 0, rounds = 0, freeSpins = 0, retriggers = 0;
const roundWins = [];
const spinTiers = { "10×+": 0, "25×+": 0, "75×+": 0 };

for (let spin = 0; spin < spins; spin++) {
  const result = playBaseSpin(roll(), bet);
  let won = result.payout;
  basePaid += result.payout;
  if (result.payout > 0) hits++;
  if (result.payout > 0 && result.payout < bet) belowBet++;
  if (result.bonus) {
    rounds++;
    let round = result.bonus;
    while (round.spinsLeft > 0) {
      const free = playFreeSpin(roll(), round);
      if (free.extraSpins) retriggers++;
      round = free.round;
      freeSpins++;
    }
    roundWins.push(round.totalWon / bet);
    bonusPaid += round.totalWon;
    won += round.totalWon;
  }
  paid += won;
  if (won >= bet * 10) spinTiers["10×+"]++;
  if (won >= bet * 25) spinTiers["25×+"]++;
  if (won >= bet * 75) spinTiers["75×+"]++;
}

const pct = (value) => `${(value * 100).toFixed(1)}%`;
const oneIn = (count) => count ? `1 in ${Math.round(spins / count).toLocaleString()}` : "never";
roundWins.sort((a, b) => a - b);
const quantile = (q) => roundWins.length ? roundWins[Math.floor((roundWins.length - 1) * q)].toFixed(1) : "-";
console.log(`Payback ${pct(paid / spins / bet)}  (base game ${pct(basePaid / spins / bet)}, free spins ${pct(bonusPaid / spins / bet)})`);
console.log(`Paid spins that win anything: ${pct(hits / spins)}, of which less than the bet: ${pct(belowBet / spins)}`);
console.log(`Bubble Bath rounds: ${oneIn(rounds)}, ${(freeSpins / Math.max(1, rounds)).toFixed(1)} free spins each, retriggers in ${pct(retriggers / Math.max(1, rounds))} of rounds`);
console.log(`Round wins (× bet): average ${(roundWins.reduce((s, v) => s + v, 0) / Math.max(1, roundWins.length)).toFixed(1)}, median ${quantile(.5)}, 90th percentile ${quantile(.9)}, best ${quantile(1)}`);
console.log(`Spins (with their bonus) worth 10×+: ${oneIn(spinTiers["10×+"])}, 25×+: ${oneIn(spinTiers["25×+"])}, 75×+: ${oneIn(spinTiers["75×+"])}`);
