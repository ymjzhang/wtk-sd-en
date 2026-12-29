import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng, freshStats, cardLabel, cardDisplayName }
  from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";
import { computeScore, normalizeHistoryRecord } from "../src/history.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const generalsDoc = readFileSync(
  new URL("../docs/GENERALS.md", import.meta.url), "utf8");
const rulebook = readFileSync(
  new URL("../docs/RULEBOOK.md", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "2.1.4");
  assert.equal(manifest.name, "WTK v2.1.4");
  assert.equal(manifest.short_name, "WTK v2.1.4");
  assert.match(html, /WTK v2\.1\.4/);
  assert.match(html, /Latest version: v2\.1\.4/);
  assert.match(sw, /sanguosha-v78/);
});

test("v2.1.3: all 30 general HP values match GENERALS.md", () => {
  const standard = generalsDoc.split("## Standard Pack (30)")[1]
    .split("## Wind Pack")[0];
  const docHp = new Map();
  for (const match of standard.matchAll(
    /^### ([^:]+):[^\n]*\n- Kingdom: [^|]+\| Gender: [^|]+\| HP: (\d+) \|/gm)) {
    docHp.set(match[1], Number(match[2]));
  }
  assert.equal(docHp.size, 30);
  assert.equal(GENERALS.length, 30);
  for (const general of GENERALS) {
    assert.equal(general.maxHp, docHp.get(general.name), general.name);
  }
  assert.equal(GENERALS.find((g) => g.name === "Pan Feng").maxHp, 4);
  const game = new Game({ allBots: true, rng: seededRng(210) });
  const player = { role: "Monarch" };
  game.assignGeneral(player,
    GENERALS.find((g) => g.name === "Pan Feng"), true);
  assert.equal(player.maxHp, 5, "Monarch +1 applies on printed 4 HP");
  assert.equal(player.hp, 5);
});

async function scriptedGame(seed = 210) {
  const game = new Game({
    allBots: true, playerCount: 5, humanSeat: 0,
    rng: seededRng(seed),
    adapter: { ask: async () => ({}) },
  });
  await game.setupGame();
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.stats = freshStats();
  }
  game.winner = null;
  game.currentSeat = 0;
  return game;
}
let counter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-v210-${counter++}`;
  game.players[seat].hand.push(card);
  return card;
}
function setGeneral(game, seat, name) {
  const p = game.players[seat];
  p.general = GENERALS.find((g) => g.name === name);
  p.name = p.general.name;
  p.kingdom = p.general.kingdom;
  p.gender = p.general.gender;
  p.maxHp = p.general.maxHp + (p.role === "Monarch" ? 1 : 0);
  p.hp = p.maxHp;
  return p;
}

test("v2.1.3: every mount selection prompt names +1 or -1", async () => {
  const signs = {
    "Jue Ying": "+1", "Da Wan": "-1", "Red Hare": "-1",
    "Lightning Hoof": "+1", "Di Lu": "+1", "Zi Xing": "-1",
  };
  const game = await scriptedGame();
  const human = setGeneral(game, 0, "Zhang Fei");
  for (const [name, sign] of Object.entries(signs)) {
    human.hand = [];
    const card = give(game, 0, name);
    const action = game.legalActions(human)
      .find((a) => a.cardUid === card.uid && a.asName === name);
    assert.ok(action, name + " legal action");
    assert.equal(action.label, `${name} (${sign} Mount)`,
      name + " play prompt");
    assert.equal(cardDisplayName(card), `${name} (${sign} Mount)`);
    assert.match(cardLabel(card),
      new RegExp("^" + name + " \\(" + sign.replace("+", "\\+")
        + " Mount\\) "));
  }
  // Conversion path: a red mount played as Attack through God of War.
  const guan = setGeneral(game, 0, "Guan Yu");
  guan.hand = [];
  const redHare = give(game, 0, "Red Hare", "heart");
  const conversion = game.legalActions(guan)
    .find((a) => a.cardUid === redHare.uid && a.asName === "Attack");
  assert.equal(conversion.label, "Red Hare (-1 Mount) as Attack");
  // Response path: a black mount converted to Dodge.
  const zhen = setGeneral(game, 0, "Zhen Ji");
  zhen.hand = [];
  const jueYing = give(game, 0, "Jue Ying", "spade");
  const response = game.respondOptions(zhen, "Dodge")
    .find((o) => o.cardUid === jueYing.uid);
  assert.equal(response.label, "Jue Ying (+1 Mount) as Dodge");
  // App path: actionLabel rebuilds the suffix from the card, so a
  // plain engine label can never bypass it again.
  assert.match(app, /const card = action\.cardUid \? findHumanCard\(action\.cardUid\) : null;/);
  assert.match(app, /card\.name \+ " \(" \+ card\.mount \+ " Mount\)"/);
  assert.doesNotMatch(app,
    /function actionLabel\(action\) \{\s*if \(action\.label\) return action\.label;/);
});

async function stagedDeath(roles, sourceSeat, targetSeat) {
  const game = await scriptedGame(211);
  game.players.forEach((p, i) => { p.role = roles[i]; });
  const source = game.players[sourceSeat];
  const target = game.players[targetSeat];
  target.hp = 0;
  await game.handleDeath(target, source);
  return { game, source, target };
}

test("v2.1.3: Monarch eliminating Minister scores -10 penalty", async () => {
  const { source } = await stagedDeath(
    ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"], 0, 1);
  assert.equal(source.stats.monarchMinisterEliminations, 1);
  const score = computeScore({
    won: false, role: "Monarch",
    stats: source.stats,
  });
  const line = score.lines
    .find((l) => l.key === "monarchMinisterEliminations");
  assert.deepEqual(
    { label: line.label, count: line.count, points: line.points },
    { label: "Monarch/Minister elimination penalty",
      count: 1, points: -10 });
});

test("v2.1.3: Minister eliminating Monarch scores -10 penalty", async () => {
  const { game, source } = await stagedDeath(
    ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"], 0, 1);
  assert.equal(game.winner.side, "Rebel");
  assert.equal(source.stats.monarchMinisterEliminations, 1);
  const score = computeScore({
    won: false, role: "Minister",
    stats: source.stats,
  });
  const line = score.lines
    .find((l) => l.key === "monarchMinisterEliminations");
  assert.equal(line.points, -10);
  // Other pairings never trigger it.
  const rebelKill = await stagedDeath(
    ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"], 0, 1);
  assert.equal(rebelKill.source.stats.monarchMinisterEliminations, 0);
});

test("v2.1.3: penalty field records in Stats, docs name it", () => {
  const record = normalizeHistoryRecord({
    id: "v210", mode: 8, role: "Monarch", general: "Cao Cao",
    won: true, turns: 9,
    stats: { eliminations: 2, monarchMinisterEliminations: 2 },
    score: { total: 10, lines: [], components: {} },
  });
  assert.equal(record.stats.monarchMinisterEliminations, 2);
  const old = normalizeHistoryRecord({
    id: "old", mode: 5, role: "Rebel", general: "Zhang Fei",
    won: true, turns: 5, stats: { eliminations: 1 },
    score: { total: 30, lines: [], components: {} },
  });
  assert.equal(old.stats.monarchMinisterEliminations, 0);
  assert.match(rulebook,
    /Monarch and Minister eliminating each other: -10 points/);
  assert.match(readme,
    /Monarch and Minister eliminating each other \| -10 each/);
});
