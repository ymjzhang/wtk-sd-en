// Headless bot self-play.
// Usage: node tools/selfplay.mjs [games] [--expansion]
//        [--players 5|6|7|8|5,6,7,8|all]
// Without --players, games mix all four player counts in
// rotation. Seeds are i * 7919 for game i; use --players N
// for matched-seed balance measurements at one count.
// Asserts every game ends with a winner and conserves all cards:
// 108 in Basic mode, 160 with the Strategem of Warfare Expansion.

import { Game, seededRng } from "../src/engine.js";

const args = process.argv.slice(2);
const expansion = args.includes("--expansion");
let playersArg = null;
const positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--expansion") continue;
  if (args[i] === "--players") playersArg = args[++i];
  else if (args[i].startsWith("--players=")) {
    playersArg = args[i].slice("--players=".length);
  } else positional.push(args[i]);
}
const games = Number(positional[0] || 200);
const counts = playersArg == null || playersArg === "all"
  ? [5, 6, 7, 8]
  : playersArg.split(",").map((part) => Number(part.trim()));
const expectedCards = expansion ? 160 : 108;
if (!Number.isInteger(games) || games < 1 || !counts.length
  || counts.some((n) => ![5, 6, 7, 8].includes(n))) {
  console.error("Usage: node tools/selfplay.mjs [games] "
    + "[--expansion] [--players 5|6|7|8|5,6,7,8|all]");
  process.exit(2);
}

const wins = { Monarch: 0, Rebel: 0, Turncoat: 0 };
const winsByCount = {};
const turnsByCount = {};
for (const n of counts) {
  winsByCount[n] = { Monarch: 0, Rebel: 0, Turncoat: 0 };
  turnsByCount[n] = [];
}
let failures = 0;
const started = Date.now();

for (let i = 1; i <= games; i++) {
  const playerCount = counts[(i - 1) % counts.length];
  const game = new Game({
    allBots: true,
    expansion,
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
    if (p.markers) {
      p.markers.Scar.forEach(add);
      p.markers.Farmland.forEach(add);
    }
  }
  if (!winner || total !== expectedCards || uids.size !== expectedCards) {
    failures++;
    console.error(`Game ${i} (${playerCount} players) failed: winner=${winner && winner.side} cards=${total} unique=${uids.size} turns=${game.turnCount}`);
    continue;
  }
  wins[winner.side]++;
  winsByCount[playerCount][winner.side]++;
  turnsByCount[playerCount].push(game.turnCount);
}

const allTurns = counts.flatMap((n) => turnsByCount[n]);
const avg = (list) => list.length
  ? (list.reduce((s, n) => s + n, 0) / list.length).toFixed(1) : "0";
const pct = (n, total) => total ? `${(100 * n / total).toFixed(1)}%` : "0%";

console.log(`Games: ${games} (${counts.map((n) => `${turnsByCount[n].length} at ${n} players`).join(", ")})${expansion ? ", Strategem of Warfare expansion" : ""}`);
console.log(`Wins: Monarch ${wins.Monarch} (${pct(wins.Monarch, games)}), Rebel ${wins.Rebel} (${pct(wins.Rebel, games)}), Turncoat ${wins.Turncoat} (${pct(wins.Turncoat, games)})`);
for (const playerCount of counts) {
  const total = turnsByCount[playerCount].length;
  const w = winsByCount[playerCount];
  console.log(`${playerCount} players: Monarch ${w.Monarch} (${pct(w.Monarch, total)}), Rebel ${w.Rebel} (${pct(w.Rebel, total)}), Turncoat ${w.Turncoat} (${pct(w.Turncoat, total)}), avg turns ${avg(turnsByCount[playerCount])}`);
}
console.log(`Average turns: ${avg(allTurns)} player turns, max ${allTurns.length ? Math.max(...allTurns) : 0}`);
console.log(`Card conservation: ${failures === 0 ? "holds in every game" : `${failures} failures`}`);
console.log(`Elapsed: ${((Date.now() - started) / 1000).toFixed(2)}s`);
process.exit(failures ? 1 : 0);
