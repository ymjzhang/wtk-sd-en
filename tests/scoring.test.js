import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng, freshStats } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";
import {
  aggregateHistory, appendHistoryRecord, computeScore, parseHistory,
  streakWithWin,
} from "../src/history.js";

async function botGame(seed, playerCount = 5) {
  const game = new Game({
    allBots: true,
    playerCount,
    rng: seededRng(seed),
    adapter: {
      ask: async () => { throw new Error("Human prompt reached in a bot game."); },
    },
  });
  await game.setupGame();
  return game;
}

function stage(game) {
  const roles = ["Minister", "Rebel", "Rebel", "Turncoat", "Monarch",
    "Minister", "Rebel", "Rebel"];
  game.players.forEach((p, i) => {
    p.role = roles[i];
    p.roleRevealed = p.role === "Monarch";
    const general = GENERALS.find((g) => g.name === "Zhang Fei");
    p.general = general;
    p.name = general.name;
    p.kingdom = general.kingdom;
    p.gender = general.gender;
    p.maxHp = general.maxHp + (p.role === "Monarch" ? 1 : 0);
    p.hp = p.maxHp;
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null, plusMount: null, minusMount: null };
    p.alive = true;
    p.eliminatedTurn = null;
    p.flags = {};
    p.stats = freshStats();
  });
  game.winner = null;
  game.firstEliminationDone = false;
  game.currentSeat = game.players[4].seat;
  return game.players;
}

let giveCounter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-scoring-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}

test("every rubric line scores, with caps applied", () => {
  const score = computeScore({
    won: true,
    role: "Turncoat",
    streak: 4,
    eliminated: false,
    stats: {
      eliminations: 2, clutchEliminations: 1, firstElimination: 1,
      damageDealt: 7, damageReceived: 5, hpRecovered: 2,
      saves: 2, monarchSaves: 1, ownTurns: 14,
      negationsForAllies: 12, attacksDodged: 11,
    },
  });
  const byKey = Object.fromEntries(
    score.lines.map((line) => [line.key, line.points]));
  assert.equal(byKey.result, 20);
  assert.equal(byKey.turncoatWin, 10);
  assert.equal(byKey.streak, 9, "streak of 4 gives (4-1)*3 bonus points");
  assert.equal(byKey.eliminations, 10);
  assert.equal(byKey.clutch, 2);
  assert.equal(byKey.firstElimination, 3);
  assert.equal(byKey.damageDealt, 7);
  assert.equal(byKey.hpLost, -5);
  assert.equal(byKey.hpRecovered, 2);
  assert.equal(byKey.saves, 2, "one ordinary save at +2");
  assert.equal(byKey.monarchSaves, 4, "Monarch save is +4 in total");
  assert.equal(byKey.turnsAlive, 10, "survival caps at +10");
  assert.equal(byKey.negations, 10, "Negation points cap at +10");
  assert.equal(byKey.dodges, 10, "Dodge points cap at +10");
  assert.equal(score.total, 94);
  assert.equal(score.components.streak.count, 4);
});

test("loss, elimination, and no streak bonus on a loss", () => {
  const score = computeScore({
    won: false, role: "Rebel", streak: 0, eliminated: true,
    stats: { ownTurns: 3, damageReceived: 4 },
  });
  const byKey = Object.fromEntries(
    score.lines.map((line) => [line.key, line.points]));
  assert.equal(byKey.result, -10);
  assert.equal(byKey.eliminated, -5);
  assert.equal(byKey.turnsAlive, 3);
  assert.equal(byKey.hpLost, -4);
  assert.equal(byKey.streak, undefined);
  assert.equal(byKey.turncoatWin, undefined);
  assert.equal(score.total, -16);
  // A Turncoat who loses gets no Turncoat bonus.
  const turncoatLoss = computeScore({
    won: false, role: "Turncoat", eliminated: false, stats: {},
  });
  assert.equal(turncoatLoss.total, -10);
});

test("streak length counts trailing wins plus this win", () => {
  const record = (won, i) => ({
    id: "s" + i, endedAt: i, mode: 5, role: "Rebel",
    general: "Guan Yu", won, turns: 10, stats: {},
  });
  assert.equal(streakWithWin([]), 1);
  assert.equal(streakWithWin([record(true, 1), record(true, 2),
    record(true, 3)]), 4);
  assert.equal(streakWithWin([record(true, 1), record(false, 2),
    record(true, 3)]), 2);
  assert.equal(streakWithWin([record(false, 1)]), 1);
});

test("clutch and first elimination counters", async () => {
  const game = await botGame(21);
  const [a, b, c] = stage(game);
  a.hp = 1;
  b.hp = 1;
  await game.dealDamage(b, 1, a, { cardName: "Attack" });
  assert.equal(a.stats.eliminations, 1);
  assert.equal(a.stats.clutchEliminations, 1);
  assert.equal(a.stats.firstElimination, 1);
  c.hp = 1;
  await game.dealDamage(c, 1, a, { cardName: "Attack" });
  assert.equal(a.stats.eliminations, 2);
  assert.equal(a.stats.clutchEliminations, 2);
  assert.equal(a.stats.firstElimination, 1, "only the first kill counts");
});

test("a sourceless first death uses up the first elimination", async () => {
  const game = await botGame(22);
  const [a, b, c] = stage(game);
  b.hp = 1;
  await game.dealDamage(b, 3, null, { cardName: "Lightning" });
  c.hp = 1;
  await game.dealDamage(c, 1, a, { cardName: "Attack" });
  assert.equal(a.stats.eliminations, 1);
  assert.equal(a.stats.firstElimination, 0);
});

test("Monarch save counts inside saves", async () => {
  const game = await botGame(23);
  const players = stage(game);
  const minister = players[0];
  const monarch = players[4];
  give(game, minister.seat, "Peach");
  monarch.hp = 0;
  game.currentSeat = minister.seat;
  const rescued = await game.dyingRescue(monarch);
  assert.equal(rescued, true);
  assert.equal(minister.stats.saves, 1);
  assert.equal(minister.stats.monarchSaves, 1);
});

function humanNegationGame(game, seat) {
  game.allBots = false;
  game.humanSeat = seat;
  game.players.forEach((p) => { p.isHuman = p.seat === seat; });
  game.adapter.ask = async (prompt) => {
    if (prompt.need === "Negation" && prompt.options.length) {
      return { cardUids: [prompt.options[0].cardUid] };
    }
    return {};
  };
}

test("Negation for an ally counts, for an enemy does not", async () => {
  const game = await botGame(24);
  const players = stage(game);
  const minister = players[0];
  const rebel = players[1];
  const monarch = players[4];
  humanNegationGame(game, minister.seat);
  give(game, minister.seat, "Negation");
  game.currentSeat = minister.seat;
  const negated = await game.negationWindow("Steal", monarch.seat,
    rebel.seat);
  assert.equal(negated, true);
  assert.equal(minister.stats.negationsForAllies, 1);

  give(game, minister.seat, "Negation");
  const negatedEnemy = await game.negationWindow("Steal", rebel.seat,
    monarch.seat);
  assert.equal(negatedEnemy, true);
  assert.equal(minister.stats.negationsForAllies, 1,
    "negating a Spell aimed at an enemy scores nothing");
});

test("a Negation that restores an ally Spell counts", async () => {
  const game = await botGame(25);
  const players = stage(game);
  const minister = players[0];
  const rebel = players[1];
  const monarch = players[4];
  humanNegationGame(game, minister.seat);
  give(game, minister.seat, "Negation");
  give(game, minister.seat, "Negation");
  game.currentSeat = minister.seat;
  // First Negation cancels Steal on the Monarch. The second one in
  // the same window restores it. Both were aimed at an ally.
  const negated = await game.negationWindow("Steal", monarch.seat,
    rebel.seat);
  assert.equal(negated, false, "second Negation restored the Spell");
  assert.equal(minister.stats.negationsForAllies, 2);
});

test("faction alignment for scoring", async () => {
  const game = await botGame(26);
  const players = stage(game);
  const [minister, rebel, rebel2, turncoat, monarch] = players;
  assert.equal(game.sameFaction(minister, monarch), true);
  assert.equal(game.sameFaction(monarch, minister), true);
  assert.equal(game.sameFaction(rebel, rebel2), true);
  assert.equal(game.sameFaction(rebel, monarch), false);
  assert.equal(game.sameFaction(turncoat, turncoat), true);
  assert.equal(game.sameFaction(turncoat, rebel), false);
  assert.equal(game.sameFaction(rebel, turncoat), false);
});

let seq = 0;
function scoredGame(overrides = {}) {
  seq++;
  return {
    id: "scored-" + seq,
    endedAt: seq * 1000,
    mode: 5,
    role: "Rebel",
    general: "Guan Yu",
    kingdom: "Shu",
    won: true,
    turns: 20,
    eliminationTurn: null,
    takeover: false,
    stats: { damageDealt: 4 },
    score: { total: 30, streak: 1,
      lines: [{ key: "result", label: "Win", count: 1, points: 20 }],
      components: { result: { count: 1, points: 20 } } },
    ...overrides,
  };
}

test("score records once and aggregates with the chart series", () => {
  const games = [
    scoredGame({ mode: 5, score: { total: 30, streak: 1, lines: [],
      components: {} } }),
    scoredGame({ mode: 8, won: false,
      score: { total: -12, streak: 0, lines: [], components: {} } }),
    scoredGame({ mode: 5,
      score: { total: 45, streak: 2, lines: [], components: {} } }),
    scoredGame({ mode: 8,
      score: { total: 10, streak: 1, lines: [], components: {} } }),
  ];
  const first = appendHistoryRecord(parseHistory(null), games[0]);
  assert.equal(first.added, true);
  assert.equal(first.history.games[0].score.total, 30);
  const again = appendHistoryRecord(first.history, games[0]);
  assert.equal(again.added, false);
  assert.equal(again.history.games.length, 1);

  const agg = aggregateHistory(games, "all");
  assert.equal(agg.scoring.total, 73);
  assert.equal(agg.scoring.average, 73 / 4);
  assert.equal(agg.scoring.best.value, 45);
  assert.equal(agg.scoringByMode[5].total, 75);
  assert.equal(agg.scoringByMode[8].total, -2);
  assert.deepEqual(agg.scoreChart.series[5].map((p) => p.cumulative),
    [30, 75]);
  assert.deepEqual(agg.scoreChart.series[8].map((p) => p.cumulative),
    [-12, -2]);
  assert.deepEqual(agg.scoreChart.series[5].map((p) => p.index), [1, 2],
    "x index counts games within the mode");
  assert.equal(agg.scoreChart.unscoredGames, 0);

  const five = aggregateHistory(games, 5);
  assert.equal(five.scoring.total, 75, "cards follow the tab");
  assert.equal(five.scoreChart.series[8].length, 2,
    "the chart keeps both mode lines under a tab");
});

test("records from before scoring sit out points gracefully", () => {
  const old = scoredGame({ score: undefined });
  delete old.score;
  const games = [old, scoredGame({
    score: { total: 25, streak: 1, lines: [], components: {} },
  })];
  const agg = aggregateHistory(games, "all");
  assert.equal(agg.summary.games, 2);
  assert.equal(agg.scoring.scoredGames, 1);
  assert.equal(agg.scoring.total, 25);
  assert.equal(agg.scoring.average, 25);
  assert.equal(agg.scoreChart.unscoredGames, 1);
  assert.equal(agg.scoreChart.series[5].length, 1);
  const reparsed = parseHistory(JSON.stringify({ version: 1, games }));
  assert.equal(reparsed.games[0].score, null);
  assert.equal(reparsed.games[1].score.total, 25);
});

test("full bot game scoring counters stay sane", async () => {
  const game = new Game({
    allBots: true,
    playerCount: 8,
    rng: seededRng(777),
    adapter: {
      ask: async () => { throw new Error("Human prompt reached in a bot game."); },
    },
  });
  const winner = await game.run(600);
  assert.ok(winner);
  let firsts = 0;
  let ownTurns = 0;
  for (const p of game.players) {
    assert.ok(p.stats.clutchEliminations <= p.stats.eliminations);
    assert.ok(p.stats.monarchSaves <= p.stats.saves);
    assert.ok(p.stats.negationsForAllies >= 0);
    firsts += p.stats.firstElimination;
    ownTurns += p.stats.ownTurns;
    const score = computeScore({
      won: false, role: p.role, eliminated: !p.alive, stats: p.stats,
    });
    assert.ok(Number.isFinite(score.total));
  }
  assert.ok(firsts <= 1, "at most one first elimination credit");
  assert.ok(ownTurns > 0, "turns taken are counted");
});

test("score breakdown, chart, and rulebook section are wired", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const rulebook = readFileSync(
    new URL("../docs/RULEBOOK.md", import.meta.url), "utf8");
  const rules = readFileSync(new URL("../src/rules.js", import.meta.url), "utf8");
  assert.match(app, /function renderScoreBreakdown\(\)/);
  assert.match(app, /Game total/);
  assert.match(app, /Lifetime total/);
  assert.match(app, /Lifetime points/);
  assert.match(app, /Avg points \/ game/);
  assert.match(app, /Best game/);
  assert.match(app, /data-score-chart/);
  // v3.1.0 stats: All plus 5 to 8 player tabs, points chart
  // over all games, Recent form last 40.
  assert.match(app, /\["all", "All"\]/);
  for (const label of ["Five-Player", "Six-Player",
      "Seven-Player", "Eight-Player"]) {
    assert.ok(app.includes('"' + label + '"'), label);
  }
  assert.match(app, /scoreChart\(allGamesScoreChart\(history\.games\)\)/);
  assert.match(app, /Recent form \(last 40\)/);
  const cardsAt = app.indexOf('html += \'<div class="statcards">\'');
  const chartAt = app.indexOf("scoreChart(allGamesScoreChart");
  const recentAt = app.indexOf("<h3>Recent form (last 40)</h3>");
  assert.ok(cardsAt >= 0 && cardsAt < chartAt && chartAt < recentAt,
    "points chart sits directly below the overall summary");
  assert.match(css, /\.scoreline\.mode5/);
  assert.match(css, /\.scoreline\.mode8/);
  for (const text of ["## Scoring", "Winning the game: +20 points",
    "Winning as Turncoat: bonus points by player count",
    "winning streak of 4 gives +9",
    "Saving the Monarch from dying",
    "Turncoat counts"]) {
    assert.ok(rulebook.includes(text), "RULEBOOK " + text);
    assert.ok(rules.includes(text), "rules.js " + text);
  }
});
