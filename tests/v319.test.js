// v3.1.9: bot pricing for Liu Shan Relish and Stargazing
// delayed Spells. Relish costs a second Basic card; Acedia and
// Starvation on Zhuge Liang or awakened Jiang Wei face a
// rigged judgement.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALL_GENERALS } from "../src/data.js";
import {
  choosePlay, decideNegation, decideYesNo, initMinds,
  relishAttackTax, stargazingDelayedTax,
} from "../src/ai.js";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const byName = (name) => ALL_GENERALS.find((g) => g.name === name);
let uid = 0;
const card = (name, suit = "spade", type = "Basic") => ({
  uid: `v319-${uid++}`, name, suit, type, subtype: null,
  range: null, mount: null,
});

function fakeGame() {
  const roles = ["Monarch", "Minister", "Minister", "Rebel",
    "Rebel", "Rebel", "Rebel", "Turncoat"];
  const game = {
    playerCount: 8,
    turnCount: 20,
    players: roles.map((role, seat) => ({
      seat, role, alive: true, hp: 4, maxHp: 4, hand: [],
      judgement: [], flags: {}, gender: "Male",
      equipment: { weapon: null, armor: null,
        plusMount: null, minusMount: null },
      general: byName("Zhao Yun"), roleRevealed: role === "Monarch",
      gainedSkills: [], lostSkills: [], skillsLost: false,
    })),
    nextAliveSeat: (seat) => (seat + 1) % 8,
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
  p.hp = p.general.maxHp;
  p.maxHp = p.general.maxHp;
  return p;
}
const attackAction = (c, targetSeats) => ({
  cardUid: c.uid, asName: "Attack", targetSeats, maxTargets: 1,
});

test("Relish tax: no spare Basic is infinite, dear Basic costs more", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Guan Yu");
  const liu = setGeneral(game, 3, "Liu Shan");
  const attack = card("Attack");
  minister.hand = [attack];
  assert.equal(relishAttackTax(game, minister, liu, attack), Infinity,
    "Attack alone cannot pay Relish");
  minister.hand = [attack, card("Attack", "club")];
  const surplusTax = relishAttackTax(game, minister, liu, attack);
  minister.hand = [attack, card("Peach", "heart")];
  const peachTax = relishAttackTax(game, minister, liu, attack);
  assert.ok(surplusTax > 0 && surplusTax < peachTax,
    "surplus Attack pays cheaper than the only Peach");
  // A card shed at the hand limit anyway costs little.
  minister.hp = 1;
  minister.hand = [attack, card("Peach", "heart"),
    card("Negation", "club", "Spell"), card("Duel", "diamond", "Spell")];
  assert.ok(relishAttackTax(game, minister, liu, attack) < peachTax,
    "shed card discount applies");
  // Duel never pays: tax only exists through Attack pricing,
  // and a non-Liu target has no tax at all.
  const guan = setGeneral(game, 4, "Guan Yu");
  assert.equal(relishAttackTax(game, minister, guan, attack), 0);
});

test("Attack target: Liu Shan deprioritized, not forbidden", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  const liu = setGeneral(game, 3, "Liu Shan");
  const guan = setGeneral(game, 4, "Guan Yu");
  liu.hand = [card("Negation", "club", "Spell")];
  guan.hand = [card("Negation", "club", "Spell")];
  game.aiMinds[1][3] = 4;
  game.aiMinds[1][4] = 4;
  const attack = card("Attack");
  minister.hand = [attack, card("Peach", "heart")];
  assert.deepEqual(
    choosePlay(game, minister, [attackAction(attack, [3, 4])]).targets,
    [4], "equal reads: Guan Yu over Relish-taxed Liu Shan");
  // No spare Basic: Liu Shan alone is not attacked at all.
  minister.hand = [attack];
  assert.deepEqual(choosePlay(game, minister, [attackAction(attack, [3])]),
    { endTurn: true }, "no Basic to pay Relish, Attack held");
  // Surplus Basic: Liu Shan alone is still attacked.
  minister.hand = [attack, card("Attack", "club")];
  assert.deepEqual(
    choosePlay(game, minister, [attackAction(attack, [3])]).targets,
    [3], "cheap Basic in hand, Attack goes through");
});

test("Serpent Spear pair cannot pay its own Relish tax", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhao Yun");
  const liu = setGeneral(game, 3, "Liu Shan");
  liu.hp = 1;
  liu.hand = [];
  game.aiMinds[1][3] = 4;
  minister.equipment.weapon = {
    ...card("Serpent Spear", "spade", "Equipment"),
    subtype: "Weapon", range: 3,
  };
  const action = { skillName: "Serpent Spear", targetSeats: [3] };
  minister.hand = [card("Attack"), card("Dodge", "heart")];
  assert.deepEqual(choosePlay(game, minister, [action]),
    { endTurn: true }, "pair spent, nothing left for Relish");
  minister.hand = [card("Attack"), card("Dodge", "heart"),
    card("Attack", "club")];
  assert.deepEqual(choosePlay(game, minister, [action]).targets, [3],
    "third Basic pays Relish");
});

test("Relish payment gate: cheap Basic yes, Peach for neutral no", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  const liu = setGeneral(game, 3, "Liu Shan");
  game.aiMinds[1][3] = 4;
  minister.hand = [card("Attack", "club")];
  assert.equal(decideYesNo(game, minister, "Relish",
    { owner: liu, targetSeat: 1 }), true,
    "surplus Attack pays against a clear Rebel read");
  game.aiMinds[1][3] = 0;
  minister.hand = [card("Peach", "heart")];
  assert.equal(decideYesNo(game, minister, "Relish",
    { owner: liu, targetSeat: 1 }), false,
    "only Peach against a neutral read is declined");
  // Lethal Liu Shan is worth the Peach.
  game.aiMinds[1][3] = 4;
  liu.hp = 1;
  assert.equal(decideYesNo(game, minister, "Relish",
    { owner: liu, targetSeat: 1 }), true,
    "Peach pays for a likely kill");
});

test("Stargazing tax: Zhuge and awakened Jiang Wei only", () => {
  const game = fakeGame();
  const zhuge = setGeneral(game, 3, "Zhuge Liang");
  const jiang = setGeneral(game, 4, "Jiang Wei");
  assert.ok(stargazingDelayedTax(game, zhuge, "Acedia") > 3);
  assert.ok(stargazingDelayedTax(game, zhuge, "Starvation") > 3);
  assert.equal(stargazingDelayedTax(game, jiang, "Acedia"), 0,
    "unawakened Jiang Wei has no Stargazing yet");
  jiang.gainedSkills = ["Stargazing"];
  assert.ok(stargazingDelayedTax(game, jiang, "Acedia") > 3,
    "awakened Jiang Wei rigs judgement too");
  jiang.skillsLost = true;
  assert.equal(stargazingDelayedTax(game, jiang, "Acedia"), 0,
    "lost skills rig nothing");
});

test("Acedia and Starvation deprioritize Stargazing targets", () => {
  for (const spell of ["Acedia", "Starvation"]) {
    const game = fakeGame();
    const minister = setGeneral(game, 1, "Zhang Fei");
    const zhuge = setGeneral(game, 3, "Zhuge Liang");
    const guan = setGeneral(game, 4, "Guan Yu");
    zhuge.hand = [card("Negation", "club", "Spell")];
    guan.hand = [card("Negation", "club", "Spell")];
    game.aiMinds[1][3] = 4;
    game.aiMinds[1][4] = 4;
    const c = card(spell, "spade", "Spell");
    minister.hand = [c];
    const action = { cardUid: c.uid, asName: spell, targetSeats: [3, 4] };
    assert.deepEqual(choosePlay(game, minister, [action]).targets, [4],
      `${spell}: equal reads, Guan Yu over Zhuge Liang`);
    // Zhuge alone with a clear read still gets it. Gamble, not ban.
    const solo = { cardUid: c.uid, asName: spell, targetSeats: [3] };
    assert.deepEqual(choosePlay(game, minister, [solo]).targets, [3],
      `${spell}: Zhuge alone still targeted`);
  }
});

test("Negation saved when Stargazing rigs the judgement", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  minister.hand = [card("Negation", "spade", "Spell")];
  setGeneral(game, 0, "Sun Quan");
  assert.equal(decideNegation(game, minister,
    { spellName: "Acedia", targetSeat: 0, sourceSeat: 3,
      negated: false }), true, "Acedia on Monarch negated");
  setGeneral(game, 0, "Zhuge Liang");
  game.players[0].hp = 3;
  game.players[0].maxHp = 3;
  assert.equal(decideNegation(game, minister,
    { spellName: "Acedia", targetSeat: 0, sourceSeat: 3,
      negated: false }), false,
    "Zhuge Monarch rigs his own heart, Negation saved");
});

test("version stamps v3.1.9", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.1.9");
  assert.match(read("sw.js"), /sanguosha-v99/);
  assert.match(read("index.html"), /WTK v3\.1\.9/);
  assert.match(read("README.md"), /\*\*Current Version:\*\* v3\.1\.9/);
});
