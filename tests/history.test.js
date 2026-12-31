import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  aggregateHistory, appendHistoryRecord, humanWon, parseHistory,
} from "../src/history.js";

let seq = 0;
function game(overrides = {}) {
  seq++;
  return {
    id: "game-" + seq,
    endedAt: seq * 1000,
    mode: 5,
    role: "Rebel",
    general: "Guan Yu",
    kingdom: "Shu",
    won: true,
    turns: 20,
    eliminationTurn: null,
    takeover: false,
    stats: { damageDealt: 4, damageReceived: 3, eliminations: 1,
      hpRecovered: 2, saves: 1, attacksPlayed: 6, attacksLanded: 3,
      dodgesPlayed: 2, attacksDodged: 2 },
    ...overrides,
  };
}

test("human win follows role and winning side", () => {
  assert.equal(humanWon("Monarch", "Monarch"), true);
  assert.equal(humanWon("Minister", "Monarch"), true);
  assert.equal(humanWon("Rebel", "Monarch"), false);
  assert.equal(humanWon("Rebel", "Rebel"), true);
  assert.equal(humanWon("Turncoat", "Turncoat"), true);
  assert.equal(humanWon("Minister", "Rebel"), false);
});

test("a completed game records once, even when appended again", () => {
  const record = game();
  const first = appendHistoryRecord(parseHistory(null), record);
  assert.equal(first.added, true);
  assert.equal(first.history.games.length, 1);
  const second = appendHistoryRecord(first.history, record);
  assert.equal(second.added, false);
  assert.equal(second.history.games.length, 1);
  const reparsed = parseHistory(JSON.stringify(second.history));
  assert.equal(reparsed.games.length, 1);
  assert.equal(reparsed.version, 1);
});

test("corrupt or invalid history falls back to empty", () => {
  assert.deepEqual(parseHistory("{not json").games, []);
  assert.deepEqual(parseHistory(null).games, []);
  assert.equal(parseHistory({ games: [{ mode: 7 }] }).games.length, 0);
});

test("aggregation splits modes, roles, and generals", () => {
  const games = [
    game({ mode: 5, role: "Monarch", general: "Cao Cao", won: true,
      turns: 24 }),
    game({ mode: 5, role: "Rebel", general: "Guan Yu", won: false,
      turns: 12, eliminationTurn: 12 }),
    game({ mode: 8, role: "Rebel", general: "Guan Yu", won: true,
      turns: 30, stats: { damageDealt: 7, damageReceived: 5,
        eliminations: 2, hpRecovered: 3, saves: 0,
        attacksPlayed: 9, attacksLanded: 5, dodgesPlayed: 3,
        attacksDodged: 3 } }),
    game({ mode: 8, role: "Turncoat", general: "Lv Bu", won: false,
      turns: 18, takeover: true }),
  ];
  const all = aggregateHistory(games, "all");
  assert.equal(all.summary.games, 4);
  assert.equal(all.summary.wins, 2);
  assert.equal(all.summary.winRate, 0.5);
  assert.equal(all.byMode[5].games, 2);
  assert.equal(all.byMode[8].winRate, 0.5);
  assert.equal(all.takeoverGames, 1);
  const rebel = all.roles.find((r) => r.role === "Rebel");
  assert.equal(rebel.games, 2);
  assert.equal(rebel.wins, 1);
  const guan = all.generals.find((g) => g.general === "Guan Yu");
  assert.equal(guan.games, 2);
  assert.equal(guan.wins, 1);
  assert.equal(guan.losses, 1);
  assert.equal(guan.roles.Rebel, 2);
  assert.equal(guan.damageDealt, 11);
  assert.equal(guan.hpRecovered, 5);
  assert.equal(guan.avgTurns, 21);
  const five = aggregateHistory(games, 5);
  assert.equal(five.summary.games, 2);
  assert.equal(five.generals.length, 2);
});

test("streaks, recent form, trend, highlights, and records", () => {
  const results = [true, true, false, true, true, true, false, true];
  const games = results.map((won, i) => game({
    won,
    general: i < 5 ? "Zhao Yun" : "Zhou Yu",
    turns: 10 + i,
    stats: { damageDealt: i === 3 ? 11 : 2, damageReceived: 1,
      eliminations: i === 4 ? 3 : 0, hpRecovered: 0,
      saves: i === 6 ? 2 : 0, attacksPlayed: 1, attacksLanded: 1,
      dodgesPlayed: 0, attacksDodged: 0 },
  }));
  const agg = aggregateHistory(games, "all");
  assert.equal(agg.streaks.current, 1);
  assert.equal(agg.streaks.currentType, "W");
  assert.equal(agg.streaks.bestWin, 3);
  assert.equal(agg.recent.length, 8);
  assert.equal(agg.recent[7].won, true);
  assert.equal(agg.trend.length, 8);
  assert.equal(agg.trend[7].winRate, 6 / 8);
  assert.equal(agg.highlights.mostPlayed.general, "Zhao Yun");
  assert.equal(agg.records.mostDamage.value, 11);
  assert.equal(agg.records.mostEliminations.value, 3);
  assert.equal(agg.records.longestSurvival.value, 17);
  assert.equal(agg.records.mostSaves.value, 2);
});

test("empty aggregation is safe for the first-run screen", () => {
  const agg = aggregateHistory([], "all");
  assert.equal(agg.summary.games, 0);
  assert.equal(agg.summary.winRate, 0);
  assert.deepEqual(agg.generals, []);
  assert.equal(agg.highlights.mostPlayed, null);
  assert.equal(agg.records.mostDamage, null);
});

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");

test("Stats button sits after Confirm on home, no Fullscreen", () => {
  const foot = html.slice(html.indexOf('class="screenfoot"'));
  const confirm = foot.indexOf('id="startbtn"');
  const stats = foot.indexOf('id="statsbtn"');
  assert.ok(confirm >= 0 && confirm < stats);
  assert.ok(!html.includes('id="startfullbtn"'));
  assert.ok(!html.includes(">Fullscreen<"));
  assert.match(html, /id="statsview"/);
  assert.match(app, /\$\("statsbtn"\)\.onclick = openStats/);
  assert.match(app, /function recordCompletedGame\(winner\)/);
  assert.match(app, /S\.historyRecordedId === S\.gameRecordId/);
});
