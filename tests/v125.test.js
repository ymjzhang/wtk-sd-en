import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng, freshStats } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";
import { computeScore, normalizeHistoryRecord } from "../src/history.js";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");

test("layer scale is documented once and every overlay uses it", () => {
  const scale = {
    "--z-table": 1, "--z-start": 30, "--z-setup": 35,
    "--z-phase": 40, "--z-fx": 45,
    "--z-public": 46, "--z-banner": 48, "--z-prompt": 49,
    "--z-skillmodal": 58, "--z-sheet": 70, "--z-role": 80,
    "--z-gameover": 85, "--z-menu": 90,
    "--z-panel": 95,
    "--z-stats": 96, "--z-log": 140, "--z-dropdown": 150,
    "--z-corner": 160,
    "--z-drag": 200,
  };
  for (const [name, value] of Object.entries(scale)) {
    assert.match(css, new RegExp(name + ":" + value + ";"),
      name + " defined at " + value);
  }
  const order = Object.values(scale);
  assert.deepEqual(order, [...order].sort((a, b) => a - b),
    "scale is strictly ordered");
  for (const sel of ["#promptbar", "#setup", "#skillmodal",
    "#headmenu", "#sheet", "#rolepopup", "#gameover",
    "#menupopup", "#logdrawer", ".cornerbtn",
    "#bumperpopup", "#sowingpopup", "#actionbanner"]) {
    assert.match(css, new RegExp(
      sel.replace("#", "#") + "[^{]*\\{[^}]*z-index:var\\(--z-"),
      sel + " takes its layer from the scale");
  }
  // The rotate prompt is gone: no element, no layer rule.
  assert.doesNotMatch(html, /id="rotate"/);
  assert.doesNotMatch(css, /#rotate\{/);
});

test("prompt bar is body level, frontmost, and reserves End Turn", () => {
  const tableEnd = html.indexOf("</main>");
  const promptAt = html.indexOf('id="promptbar"');
  assert.ok(promptAt > tableEnd,
    "promptbar lives outside #table, so the dock cannot cover it");
  assert.match(css, /#promptbar\{position:fixed;[^}]*z-index:var\(--z-prompt\)/);
  assert.match(css, /#promptbar\{[^}]*bottom:calc\(var\(--dock\) \+ 3px\)/);
  assert.match(css,
    /max-width:min\(680px,calc\(100vw - 2 \* \(var\(--endbtn-right\)/);
  assert.match(css,
    /body\.prompt-active #endbtn\{visibility:visible !important;opacity:\.42;filter:grayscale\(\.7\);pointer-events:none !important\}/);
  assert.match(app, /classList\.toggle\("prompt-active"/);
  assert.match(css, /body:not\(\.ingame\) #promptbar\{display:none !important\}/);
  // Near-opaque background: centre labels cannot collide with text.
  assert.match(css, /#promptbar\{[^}]*rgba\(38,46,43,\.94\)/);
});

test("decorative and closed layers never take taps", () => {
  assert.match(css,
    /#center,#center \*,#actionbanner,#fxlayer,#fxlayer \*,/);
  assert.match(css, /\.thinking,\.kbanner,\.handfan,\.targetorder,\.deadtag\{\s*pointer-events:none !important\}/);
  assert.match(css, /#skillmodal:not\(\.open\)/);
  assert.match(css, /#logdrawer:not\(\.open\)\{pointer-events:none/);
  assert.match(css, /#phase\{z-index:var\(--z-phase\);pointer-events:none\}/);
  assert.match(css,
    /body\.sowing-open #actionbanner,\s*body\.bumper-open #actionbanner\{opacity:0 !important\}/);
});

async function humanGame(seed, ask) {
  const game = new Game({
    playerCount: 5, humanSeat: 0, rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask,
    },
  });
  await game.setupGame();
  return game;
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
let counter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-v125-${counter++}`;
  game.players[seat].hand.push(card);
  return card;
}
function clearZones(game) {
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
  game.logLines = [];
}

test("Sowing Distrust: human target picks a face-down card by position", async () => {
  const prompts = [];
  const game = await humanGame(201, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "chooseOption") return { optionId: "heart" };
    if (prompt.kind === "takeCard") {
      return { zone: "hand", cardUid: null, index: 1 };
    }
    return {};
  });
  clearZones(game);
  const zhou = setGeneral(game, 0, "Zhou Yu");
  const target = setGeneral(game, 1, "Zhang Fei");
  target.isHuman = true;
  const first = give(game, 0, "Attack", "spade");
  const picked = give(game, 0, "Peach", "heart");
  game.currentSeat = 0;
  const action = game.legalActions(zhou)
    .find((a) => a.skillName === "Sowing Distrust");
  await game.executeAction(zhou, action, [1], []);
  const pick = prompts.find((p) => p.kind === "takeCard");
  assert.ok(pick, "target is asked to pick after choosing a suit");
  assert.deepEqual(pick.zones, ["hand"], "hand zone only");
  assert.equal(pick.targetSeat, 0);
  assert.ok(target.hand.some((c) => c.uid === picked.uid),
    "the exact picked card goes to the target hand");
  assert.ok(zhou.hand.some((c) => c.uid === first.uid),
    "the unpicked card stays with Zhou Yu");
  assert.equal(target.hp, target.maxHp, "suit matches, no damage");
  assert.ok(game.logLines.some((l) => l.includes("takes and reveals")),
    "picked card is revealed publicly per the rulebook");
});

test("Sowing Distrust: bot target picks blind and keeps the card", async () => {
  const game = await humanGame(202, async () => {
    throw new Error("bot target must not prompt the human");
  });
  clearZones(game);
  const zhou = setGeneral(game, 0, "Zhou Yu");
  const target = setGeneral(game, 1, "Zhang Fei");
  target.isHuman = false;
  give(game, 0, "Attack", "spade");
  give(game, 0, "Dodge", "diamond");
  game.currentSeat = 0;
  const action = game.legalActions(zhou)
    .find((a) => a.skillName === "Sowing Distrust");
  await game.executeAction(zhou, action, [1], []);
  assert.equal(target.hand.length, 1, "bot target keeps one card");
  assert.equal(zhou.hand.length, 1);
});

async function stagedDeath(roles, sourceSeat, targetSeat) {
  const game = await humanGame(203, async () => ({}));
  clearZones(game);
  game.players.forEach((p, i) => {
    p.role = roles[i];
    p.alive = roles[i] !== "Dead";
    if (roles[i] === "Dead") p.role = "Rebel";
  });
  const source = game.players[sourceSeat];
  const target = game.players[targetSeat];
  target.hp = 0;
  await game.handleDeath(target, source);
  return { game, source, target };
}

test("Final Blow: Rebel killing the Monarch scores the stat", async () => {
  const { game, source } = await stagedDeath(
    ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"], 0, 1);
  assert.equal(game.winner.side, "Rebel");
  assert.equal(source.stats.finalBlow, 1);
});

test("Final Blow: killing the last Rebel scores, non-final does not", async () => {
  const last = await stagedDeath(
    ["Minister", "Rebel", "Monarch", "Dead", "Dead"], 0, 1);
  assert.equal(last.game.winner.side, "Monarch");
  assert.equal(last.source.stats.finalBlow, 1);
  const early = await stagedDeath(
    ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"], 0, 1);
  assert.equal(early.game.winner, null);
  assert.equal(early.source.stats.finalBlow, 0);
});

test("Final Blow: Turncoat never earns it", async () => {
  const { game, source } = await stagedDeath(
    ["Turncoat", "Monarch", "Dead", "Dead", "Dead"], 0, 1);
  assert.equal(game.winner.side, "Turncoat");
  assert.equal(source.stats.finalBlow, 0);
  const score = computeScore({
    won: true, role: "Turncoat", streak: 1,
    stats: { finalBlow: 1, eliminations: 1 },
  });
  assert.ok(!score.lines.some((l) => l.key === "finalBlow"));
});

test("Final Blow scoring line is +3 and old records stay valid", () => {
  const score = computeScore({
    won: true, role: "Rebel", streak: 1,
    stats: { finalBlow: 1, eliminations: 1 },
  });
  const line = score.lines.find((l) => l.key === "finalBlow");
  assert.deepEqual(
    { label: line.label, points: line.points },
    { label: "Final blow", points: 3 });
  const old = normalizeHistoryRecord({
    id: "old", mode: 5, role: "Rebel", general: "Zhang Fei",
    won: true, turns: 5,
    stats: { eliminations: 1 },
    score: { total: 30, lines: [], components: {} },
  });
  assert.equal(old.stats.finalBlow, 0);
  assert.equal(old.score.total, 30);
});
