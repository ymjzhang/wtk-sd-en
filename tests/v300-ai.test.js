import test from "node:test";
import assert from "node:assert/strict";
import { ALL_GENERALS } from "../src/data.js";
import {
  choosePlay, choosePointsDuelCard, chooseTarget, decideFlameTacticCost,
  decideYesNo, initMinds, pickGeneral,
} from "../src/ai.js";

// Stage 4 bot polish: expansion draft, Points Duel, chain, Wine, flip,
// elemental armor pricing, and Bewilder doubt. Bots only; no rules here.

const byName = (name) => ALL_GENERALS.find((g) => g.name === name);
const noRng = () => 0;
let uid = 0;
const card = (name, suit = "spade", rank = 7, type = "Basic") => ({
  uid: `ai${uid++}`, name, suit, rank, type, subtype: null, mount: null,
});
const equipCard = (name, subtype, suit = "spade") => ({
  uid: `ai${uid++}`, name, suit, rank: 2, type: "Equipment",
  subtype, mount: null, range: subtype === "Weapon" ? 2 : null,
});

function fakeGame(playerCount = 8) {
  const roles = playerCount === 8
    ? ["Monarch", "Minister", "Minister", "Rebel", "Rebel", "Rebel",
      "Rebel", "Turncoat"]
    : ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"];
  const game = {
    playerCount,
    turnCount: 30,
    currentSeat: 0,
    expansion: true,
    players: roles.map((role, seat) => ({
      seat, role, alive: true, hp: 4, maxHp: 4, hand: [], judgement: [],
      flags: {}, gender: "Male", chained: false, flipped: false,
      equipment: { weapon: null, armor: null, plusMount: null,
        minusMount: null },
      general: byName("Zhao Yun"), roleRevealed: role === "Monarch",
    })),
    nextAliveSeat: (seat) => (seat + 1) % playerCount,
    canAttack: () => true,
    distance: () => 1,
    attackRange: () => 1,
  };
  initMinds(game);
  return game;
}
function setGeneral(game, seat, name) {
  const p = game.players[seat];
  p.general = byName(name);
  p.gender = p.general.gender;
  p.maxHp = p.general.maxHp + (p.role === "Monarch" ? 1 : 0);
  p.hp = Math.min(p.hp, p.maxHp);
  return p;
}

test("draft: Yu Ji excluded, Dong Zhuo HP alone does not win the draft", () => {
  const ctx = { seat: 3, monarchSeat: 0, playerCount: 8, expansion: true };
  assert.equal(pickGeneral([byName("Yu Ji"), byName("Pan Feng")],
    "Rebel", byName("Sun Quan"), noRng, ctx).name, "Pan Feng");
  assert.equal(pickGeneral([byName("Dong Zhuo"), byName("Lv Bu")],
    "Rebel", byName("Sun Quan"), noRng, ctx).name, "Lv Bu",
    "8 HP does not outrank Unrivaled");
  assert.equal(pickGeneral([byName("Dong Zhuo"), byName("Sun Ce")],
    "Monarch", null, noRng, { ...ctx, seat: 0 }).name, "Sun Ce",
    "9 HP Monarch does not outrank a Monarch skill");
  assert.equal(pickGeneral([byName("Dong Zhuo"), byName("Hua Tuo")],
    "Minister", byName("Cao Cao"), noRng, ctx).name, "Hua Tuo");
});

test("Points Duel: rank trades against keep value", () => {
  const game = fakeGame();
  const p = game.players[3];
  const peachK = card("Peach", "heart", 13);
  const lightningQ = card("Lightning", "spade", 12, "Spell");
  p.hand = [peachK, lightningQ];
  assert.equal(choosePointsDuelCard(game, p, game.players[0],
    { initiator: true }).uid, lightningQ.uid,
    "Queen junk over King Peach");
  const junk2 = card("Lightning", "spade", 2, "Spell");
  const junk9 = card("Acedia", "club", 9, "Spell");
  p.hand = [junk2, junk9];
  assert.equal(choosePointsDuelCard(game, p, game.players[0],
    { initiator: true }).uid, junk9.uid, "best junk still contests");
});

test("elemental pricing: Rattan blocks ordinary, invites fire", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  game.players[0].equipment.armor = equipCard("Rattan Armor", "Armor");
  game.players[0].hand = [card("Dodge", "diamond", 2)];
  const plain = card("Attack", "heart", 10);
  rebel.hand = [plain];
  assert.deepEqual(choosePlay(game, rebel,
    [{ cardUid: plain.uid, asName: "Attack", targetSeats: [0] }]),
    { endTurn: true }, "ordinary Attack held against Rattan Armor");
  const fire = card("Fire Attack", "heart", 10);
  rebel.hand = [plain, fire];
  const choice = choosePlay(game, rebel, [
    { cardUid: plain.uid, asName: "Attack", targetSeats: [0] },
    { cardUid: fire.uid, asName: "Fire Attack", targetSeats: [0] },
  ]);
  assert.equal(choice.action.cardUid, fire.uid);
  assert.deepEqual(choice.targets, [0]);
  // Feathered Fan conversion carries the element in the action name.
  rebel.equipment.weapon = equipCard("Feathered Fan", "Weapon", "diamond");
  rebel.hand = [plain];
  const fan = choosePlay(game, rebel, [
    { cardUid: plain.uid, asName: "Attack", targetSeats: [0] },
    { cardUid: plain.uid, asName: "Fire Attack", targetSeats: [0] },
  ]);
  assert.equal(fan.action.asName, "Fire Attack");
});

test("chain spread: fire avoids a chain holding an ally", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  game.aiMinds[1][3] = 6;
  game.aiMinds[1][4] = 6;
  game.players[0].chained = true;
  game.players[0].hp = 2;
  game.players[3].chained = true;
  game.players[3].hp = 2;
  game.players[4].hp = 3;
  const fire = card("Fire Attack", "heart", 10);
  minister.hand = [fire];
  const choice = choosePlay(game, minister,
    [{ cardUid: fire.uid, asName: "Fire Attack", targetSeats: [3, 4] }]);
  assert.deepEqual(choice.targets, [4],
    "unchained enemy over a spread that cooks the Monarch");
});

test("chain targeting: unlink a vulnerable ally, else chain value enemies", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Pang Tong");
  game.aiMinds[1][3] = 6;
  game.aiMinds[1][4] = 6;
  game.players[0].chained = true;
  game.players[0].hp = 2;
  game.players[3].hp = 2;
  game.players[3].equipment.armor = equipCard("Rattan Armor", "Armor");
  const chains = card("Iron Chains", "club", 6, "Spell");
  const fire = card("Fire Attack", "heart", 10);
  minister.hand = [chains, fire];
  const action = { cardUid: chains.uid, asName: "Iron Chains",
    targetSeats: [0, 1, 2, 3, 4, 5, 6, 7], maxTargets: 2 };
  assert.deepEqual(choosePlay(game, minister, [action]).targets, [0],
    "chained Monarch unlinked before enemies are chained");
  game.players[0].chained = false;
  game.players[0].hp = 5;
  const pair = choosePlay(game, minister, [action]).targets;
  assert.ok(pair.includes(3), "low HP Rattan enemy is chained first");
  assert.ok(!pair.includes(0) && !pair.includes(1),
    "allies are never chained");
});

test("Wine timing: drink for the kill, hold it as a second life", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  game.players[0].hp = 2;
  game.players[0].hand = [];
  const wine = card("Wine", "diamond", 9);
  const attack = card("Attack", "spade", 7);
  rebel.hand = [wine, attack];
  const actions = [
    { cardUid: wine.uid, asName: "Wine", targetSeats: [] },
    { cardUid: attack.uid, asName: "Attack", targetSeats: [0] },
  ];
  assert.equal(choosePlay(game, rebel, actions).action.asName, "Wine",
    "Wine first when it turns 1 damage into a kill");
  // No Attack in hand: Wine is not drunk for nothing.
  rebel.hand = [wine, card("Dodge", "diamond", 2)];
  assert.deepEqual(choosePlay(game, rebel, [actions[0]]),
    { endTurn: true });
  // At 1 HP against a healthy Monarch, Wine stays as Dying State heal.
  rebel.hand = [wine, attack];
  rebel.hp = 1;
  game.players[0].hp = 5;
  assert.equal(choosePlay(game, rebel, actions).action.asName, "Attack");
  // Silver Lion Helmet caps the buff away.
  rebel.hp = 4;
  game.players[0].hp = 2;
  game.players[0].equipment.armor =
    equipCard("Silver Lion Helmet", "Armor", "club");
  assert.equal(choosePlay(game, rebel, actions).action.asName, "Attack",
    "no Wine into a damage cap");
});

test("flip valuation: delayed Spells and Banishment price the skipped turn", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Da Qiao");
  game.aiMinds[1][3] = 6;
  game.aiMinds[1][4] = 6;
  game.players[3].flipped = true;
  const acedia = card("Acedia", "diamond", 6, "Spell");
  minister.hand = [acedia];
  const choice = choosePlay(game, minister,
    [{ cardUid: acedia.uid, asName: "Acedia", targetSeats: [3, 4] }]);
  assert.deepEqual(choice.targets, [4], "Acedia skips the flipped player");
  // Banishment: imminent enemy first, already flipped never.
  game.currentSeat = 2;
  const caoPi = setGeneral(game, 2, "Cao Pi");
  game.aiMinds[2][3] = 6;
  game.aiMinds[2][4] = 6;
  game.players[4].hand = [card("Attack"), card("Attack"), card("Dodge")];
  assert.equal(chooseTarget(game, caoPi, [3, 4], "banishment"), 4);
  game.players[4].flipped = true;
  assert.equal(chooseTarget(game, caoPi, [3, 4], "banishment"), 3);
  // Banishment at deep missing HP pays the victim too many cards.
  caoPi.maxHp = 4;
  caoPi.hp = 1;
  game.players[4].flipped = false;
  game.players[4].hand = [card("Attack"), card("Attack"), card("Dodge")];
  game.currentSeat = 6;
  assert.equal(decideYesNo(game, caoPi, "Banishment",
    { targetSeat: 4 }), false);
  caoPi.hp = 3;
  assert.equal(decideYesNo(game, caoPi, "Banishment",
    { targetSeat: 4 }), true);
  // Entrenched equip prompt is not the flip prompt.
  const caoRen = setGeneral(game, 5, "Cao Ren");
  caoRen.hand = [card("Attack"), card("Attack"), card("Attack"),
    card("Attack"), card("Attack")];
  assert.equal(decideYesNo(game, caoRen, "Entrenched",
    { mode: "equip" }), true);
  assert.equal(decideYesNo(game, caoRen, "Entrenched",
    { mode: "flip" }), false, "full hand does not flip for cards");
});

test("Bewilder doubt: protect allies, let enemies be hit, guard 1 HP", () => {
  const game = fakeGame();
  const minister = game.players[1];
  const rebel = game.players[3];
  const yu = game.players[4];
  // Minister doubts an Attack declared on the Monarch.
  assert.equal(decideYesNo(game, minister, "Bewilder",
    { targetSeat: 4, namedCard: "Attack", bewilderTargetSeats: [0] }),
  true);
  // Rebel does not doubt an Attack declared on a minister-like player.
  game.aiMinds[3][1] = -5;
  assert.equal(decideYesNo(game, rebel, "Bewilder",
    { targetSeat: 4, namedCard: "Attack", bewilderTargetSeats: [1] }),
  false);
  // At 1 HP, doubting a beneficial declaration risks death for a draw.
  minister.hp = 1;
  assert.equal(decideYesNo(game, minister, "Bewilder",
    { targetSeat: 3, namedCard: "Something from Nothing",
      bewilderTargetSeats: [] }), false);
  // Dodge declared in the Play Phase does nothing; never doubt it.
  minister.hp = 4;
  assert.equal(decideYesNo(game, minister, "Bewilder",
    { targetSeat: yu.seat, namedCard: "Dodge", bewilderTargetSeats: [] }),
  false);
});

test("Flame Tactic cost: a Peach is not spent for 1 damage on an unknown", () => {
  const game = fakeGame();
  const minister = game.players[1];
  const unknown = game.players[5];
  const peach = card("Peach", "heart", 9);
  assert.equal(decideFlameTacticCost(game, minister, unknown, [peach]),
    null);
  const junk = card("Lightning", "spade", 1, "Spell");
  game.aiMinds[1][5] = 6;
  unknown.hp = 1;
  assert.equal(decideFlameTacticCost(game, minister, unknown,
    [peach, junk]).uid, junk.uid, "cheap matching card pays for a kill");
});
