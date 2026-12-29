// Headless bot self-play. Usage: node tools/selfplay.mjs [games]
// Mixes 5-player and 8-player games with deterministic seeds.
// Asserts every game ends with a winner and conserves all 108 cards.

import { Game, seededRng } from "../src/engine.js";

const games = Number(process.argv[2] || 200);
if (!Number.isInteger(games) || games < 1) {
  console.error("Usage: node tools/selfplay.mjs [games]");
  process.exit(2);
}

const wins = { Monarch: 0, Rebel: 0, Turncoat: 0 };
const winsByCount = {
  5: { Monarch: 0, Rebel: 0, Turncoat: 0 },
  8: { Monarch: 0, Rebel: 0, Turncoat: 0 },
};
const turnsByCount = { 5: [], 8: [] };
let failures = 0;
const started = Date.now();

for (let i = 1; i <= games; i++) {
  const playerCount = i % 2 ? 5 : 8;
  const game = new Game({
    allBots: true,
    playerCount,
    rng: seededRng(i * 7919),
    adapter: {
      ask: async () => { throw new Error("Human prompt reached in bot self-play."); },
    },
  });
  const winner = await game.run(600);
  const uids = new Set();
  let total = 0;
  const add = (card) => { total++; uids.add(card.uid); };
  game.deck.forEach(add);
  game.discardPile.forEach(add);
  for (const p of game.players) {
    p.hand.forEach(add);
    p.judgement.forEach(add);
    game.equipCards(p).forEach(add);
  }
  if (!winner || total !== 108 || uids.size !== 108) {
    failures++;
    console.error(`Game ${i} (${playerCount} players) failed: winner=${winner && winner.side} cards=${total} unique=${uids.size} turns=${game.turnCount}`);
    continue;
  }
  wins[winner.side]++;
  winsByCount[playerCount][winner.side]++;
  turnsByCount[playerCount].push(game.turnCount);
}

const allTurns = [...turnsByCount[5], ...turnsByCount[8]];
const avg = (list) => list.length
  ? (list.reduce((s, n) => s + n, 0) / list.length).toFixed(1) : "0";
const pct = (n, total) => total ? `${(100 * n / total).toFixed(1)}%` : "0%";

console.log(`Games: ${games} (${turnsByCount[5].length} five-player, ${turnsByCount[8].length} eight-player)`);
console.log(`Wins: Monarch ${wins.Monarch} (${pct(wins.Monarch, games)}), Rebel ${wins.Rebel} (${pct(wins.Rebel, games)}), Turncoat ${wins.Turncoat} (${pct(wins.Turncoat, games)})`);
for (const playerCount of [5, 8]) {
  const total = turnsByCount[playerCount].length;
  const w = winsByCount[playerCount];
  console.log(`${playerCount} players: Monarch ${w.Monarch} (${pct(w.Monarch, total)}), Rebel ${w.Rebel} (${pct(w.Rebel, total)}), Turncoat ${w.Turncoat} (${pct(w.Turncoat, total)}), avg turns ${avg(turnsByCount[playerCount])}`);
}
console.log(`Average turns: ${avg(allTurns)} player turns, max ${Math.max(...allTurns)}`);
console.log(`Card conservation: ${failures === 0 ? "holds in every game" : `${failures} failures`}`);
console.log(`Elapsed: ${((Date.now() - started) / 1000).toFixed(2)}s`);
process.exit(failures ? 1 : 0);
