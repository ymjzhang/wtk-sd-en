import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";
import { computeScore } from "../src/history.js";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const engine = readFileSync(
  new URL("../src/engine.js", import.meta.url), "utf8");

async function humanGame(seed, ask, playerCount = 5) {
  const game = new Game({
    playerCount,
    humanSeat: 0,
    rng: seededRng(seed),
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
function clearZones(game) {
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.attackedThisTurn = false;
  }
  game.winner = null;
  game.logLines = [];
}
let giveCounter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-v129-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}
function equip(game, seat, cardName) {
  const card = buildDeck().find((c) => c.name === cardName);
  card.uid = `${card.uid}-v129-eq-${giveCounter++}`;
  const slot = card.subtype === "Weapon" ? "weapon"
    : card.subtype === "Armor" ? "armor"
    : card.mount === "+1" ? "plusMount" : "minusMount";
  game.players[seat].equipment[slot] = card;
  return card;
}
function stageAssault(game) {
  clearZones(game);
  const zhang = setGeneral(game, 0, "Zhang Liao");
  zhang.isHuman = true;
  for (const seat of [1, 2, 3, 4]) setGeneral(game, seat, "Zhang Fei");
  give(game, 1, "Attack", "spade");
  give(game, 1, "Dodge", "heart");
  give(game, 2, "Peach", "heart");
  give(game, 3, "Duel", "spade");
  game.currentSeat = 0;
  return zhang;
}

test("v1.29 Assault: two targets picked together, random grab each", async () => {
  const prompts = [];
  const game = await humanGame(1291, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo") return { yes: true };
    if (prompt.kind === "chooseTargets") return { targets: [2, 1] };
    return {};
  });
  const zhang = stageAssault(game);
  const deckBefore = game.deck.length;
  await game.drawPhase(zhang);
  const pick = prompts.find((x) => x.kind === "chooseTargets");
  assert.deepEqual(pick.targetSeats, [1, 2, 3]);
  assert.equal(pick.min, 1);
  assert.equal(pick.max, 2);
  assert.equal(zhang.hand.length, 2, "one card from each target");
  assert.equal(game.players[1].hand.length, 1);
  assert.equal(game.players[2].hand.length, 0);
  assert.equal(game.players[3].hand.length, 1, "unpicked target untouched");
  assert.equal(game.deck.length, deckBefore,
    "Assault replaces the draw, no deck cards drawn");
  assert.ok(!prompts.some((x) => x.kind === "takeCard"),
    "no manual pick popup");
  const takes = game.logLines.filter((l) => l.includes("takes a hand card"));
  assert.equal(takes.length, 2);
  for (const line of takes) {
    assert.ok(!/Attack|Dodge|Peach/.test(line),
      "log names from whom, never the card: " + line);
  }
});

test("v1.29 Assault: one target takes one card, no deck draw", async () => {
  const game = await humanGame(1292, async (prompt) => {
    if (prompt.kind === "yesNo") return { yes: true };
    if (prompt.kind === "chooseTargets") return { targets: [3] };
    return {};
  });
  const zhang = stageAssault(game);
  await game.drawPhase(zhang);
  assert.equal(zhang.hand.length, 1);
  assert.equal(game.players[3].hand.length, 0);
  assert.equal(game.players[1].hand.length, 2);
});

test("v1.29 Assault: Cancel draws normally, No draws normally", async () => {
  for (const answer of ["cancel", "no"]) {
    const game = await humanGame(1293, async (prompt) => {
      if (prompt.kind === "yesNo") return { yes: answer !== "no" };
      if (prompt.kind === "chooseTargets") {
        return { cancel: true, targets: [] };
      }
      return {};
    });
    const zhang = stageAssault(game);
    await game.drawPhase(zhang);
    assert.equal(zhang.hand.length, 2,
      answer + ": normal two-card draw");
    assert.equal(game.players[1].hand.length, 2, "nobody taken from");
    assert.equal(game.players[2].hand.length, 1);
  }
});

test("v1.29 streak bonus is (streak minus 1) times 3", () => {
  const points = (streak) => {
    const score = computeScore({ won: true, role: "Rebel", streak,
      stats: {} });
    const line = score.lines.find((l) => l.key === "streak");
    return line ? line.points : 0;
  };
  assert.equal(points(1), 0, "streak of 1 gives no bonus");
  assert.equal(points(2), 3);
  assert.equal(points(3), 6);
  assert.equal(points(4), 9);
  const first = computeScore({ won: true, role: "Rebel", streak: 1,
    stats: {} });
  assert.equal(first.total, 20, "win only, no streak line at streak 1");
  assert.equal(first.components.streak, undefined);
});

test("v1.29 auto-label defaults on, saved choice respected", () => {
  const def = app.slice(app.indexOf('key: "autoLabelRoles"'));
  assert.match(def.slice(0, 400), /type: "toggle", defaultValue: true/);
  assert.match(def.slice(0, 400), /On by default/);
  // loadSettings overlays any saved boolean on the default; the
  // v1.29.1 one-time migration then forces old saves on.
  assert.match(app, /typeof saved\[def\.key\] === "boolean"/);
});

function stageBorrowed(game) {
  clearZones(game);
  const caster = setGeneral(game, 0, "Zhang Fei");
  caster.isHuman = true;
  for (const seat of [1, 2, 3, 4]) setGeneral(game, seat, "Zhang Fei");
  equip(game, 1, "Zhuge Crossbow"); // range 1: reaches seats 0 and 2
  equip(game, 3, "Kirin Bow"); // range 5: reaches everyone
  const card = give(game, 0, "Borrowed Sword");
  game.currentSeat = 0;
  return { caster, card };
}

test("v1.29 Borrowed Sword action carries holder then victim seats", async () => {
  const game = await humanGame(1294, async () => ({}));
  const { caster } = stageBorrowed(game);
  const action = game.legalActions(caster)
    .find((a) => a.asName === "Borrowed Sword");
  assert.ok(action);
  assert.deepEqual(action.targetSeats, [1, 3],
    "stage one: only generals holding weapons");
  assert.equal(action.minTargets, 2);
  assert.equal(action.maxTargets, 2);
  assert.deepEqual(action.secondTargetSeatsByHolder[1].sort(), [0, 2],
    "holder range 1 reaches the caster and seat 2, never himself");
  assert.deepEqual(action.secondTargetSeatsByHolder[3].sort(),
    [0, 1, 2, 4], "range 5 holder reaches everyone else");
});

test("v1.29 Borrowed Sword preselected victim resolves, no second ask", async () => {
  const prompts = [];
  const game = await humanGame(1295, async (prompt) => {
    prompts.push(prompt);
    return {};
  });
  const { caster, card } = stageBorrowed(game);
  give(game, 1, "Attack", "spade");
  const action = game.legalActions(caster)
    .find((a) => a.asName === "Borrowed Sword");
  // Holder seat 1 must Attack seat 2. The holder is a bot with an
  // Attack; whether he plays it or surrenders the weapon, the
  // victim choice must never be asked again.
  await game.executeAction(caster, action, [1, 2], []);
  assert.ok(!prompts.some((x) => x.kind === "chooseTarget"
    && x.purpose === "borrowedVictim"),
    "victim was chosen before the card was played");
  assert.ok(game.logLines.some((l) =>
    l.includes("plays Borrowed Sword on Zhang Fei to attack")),
    "chain log names holder and victim");
  assert.ok(!caster.hand.some((c) => c.uid === card.uid),
    "card spent only on Confirm");
});

test("v1.29 Borrowed Sword UI: two stages, cancel returns the card", () => {
  // Stage lighting comes from the dependent map.
  assert.match(app, /function isBorrowedSwordAction/);
  assert.match(app, /borrowedVictimSeats\(p\.selectedAction, holderSeat\)/);
  // Deselecting the holder clears the victim; a fresh victim
  // replaces the old one; nothing is spent before Confirm.
  assert.match(app, /Deselecting the holder clears the victim/);
  assert.match(app, /A fresh victim replaces the old one/);
  assert.match(app, /Choose a general holding a weapon/);
  assert.match(app, /Cancel returns the card/);
  // Confirm requires a legal pair.
  assert.match(app, /borrowedVictimSeats\(action, holderSeat\)\.includes\(victimSeat\)/);
  // Engine validates the pair against the dependent map, so the
  // caster-as-victim answer survives the target filter.
  assert.match(engine, /secondTargetSeatsByHolder\[holderSeat\]/);
  // Assault prompt wiring in the UI.
  assert.match(app, /kind === "chooseTargets"/);
  assert.match(app, /finishPending\(\{ cancel: true, targets: \[\] \}\)/);
});
