import test from "node:test";
import assert from "node:assert/strict";
import { GENERALS } from "../src/data.js";
import {
  cheapestCards, choosePlay, chooseTarget, decideYesNo, initMinds,
} from "../src/ai.js";
import { seededRng } from "../src/engine.js";

const byName = (name) => GENERALS.find((g) => g.name === name);
let uid = 0;
const card = (name, suit = "spade", type = "Basic", subtype = null) => ({
  uid: `v132-${uid++}`, name, suit, type, subtype, range: null, mount: null,
});

function fakeGame(playerCount = 8, rng = seededRng(42)) {
  const roles = playerCount === 8
    ? ["Monarch", "Minister", "Minister", "Rebel", "Rebel", "Rebel", "Rebel", "Turncoat"]
    : ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"];
  const game = {
    playerCount,
    turnCount: 0,
    rng,
    players: roles.map((role, seat) => ({
      seat, role, alive: true, hp: 4, maxHp: 4, hand: [], judgement: [],
      flags: {}, gender: "Male",
      equipment: { weapon: null, armor: null, plusMount: null, minusMount: null },
      general: byName("Zhao Yun"), roleRevealed: role === "Monarch",
    })),
    nextAliveSeat: (seat) => (seat + 1) % playerCount,
    canAttack: () => true,
  };
  initMinds(game);
  return game;
}

function fillHand(game, seat, n) {
  game.players[seat].hand = Array.from({ length: n },
    () => card("Negation", "club", "Spell"));
}
const attackAction = (c, targetSeats) => ({
  cardUid: c.uid, asName: "Attack", targetSeats, maxTargets: 1,
});

test("v1.32: equal targets split randomly instead of first seat winning", () => {
  const game = fakeGame(8, seededRng(7));
  const minister = game.players[1];
  const attack = card("Attack");
  minister.hand = [attack];
  fillHand(game, 3, 4);
  fillHand(game, 4, 4);
  game.aiMinds[1][3] = 3;
  game.aiMinds[1][4] = 3;
  const counts = { 3: 0, 4: 0 };
  for (let i = 0; i < 400; i++) {
    const choice = choosePlay(game, minister, [attackAction(attack, [3, 4])]);
    counts[choice.targets[0]]++;
  }
  assert.ok(counts[3] > 140 && counts[4] > 140,
    `tie split ${JSON.stringify(counts)}`);
});

test("v1.32: a clearly better target still always wins", () => {
  const game = fakeGame(8, seededRng(7));
  const minister = game.players[1];
  const attack = card("Attack");
  minister.hand = [attack];
  game.aiMinds[1][3] = 3;
  game.aiMinds[1][4] = 3;
  game.players[3].hp = 1;
  fillHand(game, 3, 0);
  fillHand(game, 4, 4);
  for (let i = 0; i < 50; i++) {
    const choice = choosePlay(game, minister, [attackAction(attack, [3, 4])]);
    assert.deepEqual(choice.targets, [3]);
  }
});

test("v1.32: chooseTarget and cheapestCards shuffle true ties only", () => {
  const game = fakeGame(8, seededRng(11));
  const minister = game.players[1];
  fillHand(game, 3, 4);
  fillHand(game, 4, 4);
  const seats = new Set();
  for (let i = 0; i < 100; i++) {
    seats.add(chooseTarget(game, minister, [3, 4], "hostile"));
  }
  assert.deepEqual([...seats].sort(), [3, 4]);

  const a = card("Attack");
  const b = card("Attack");
  const cheap = card("Lightning", "spade", "Spell");
  minister.hand = [a, b, cheap];
  const picked = new Set();
  for (let i = 0; i < 100; i++) {
    picked.add(cheapestCards(game, minister, [a, b], 1)[0].uid);
  }
  assert.equal(picked.size, 2, "equal keep values both get spent");
  for (let i = 0; i < 20; i++) {
    assert.equal(cheapestCards(game, minister, [a, cheap], 1)[0].uid, cheap.uid,
      "strictly cheaper card always goes first");
  }
});

function monarchOpeningGame() {
  const game = fakeGame(8, seededRng(3));
  const monarch = game.players[0];
  monarch.general = byName("Sun Quan");
  monarch.hp = 5;
  monarch.maxHp = 5;
  return { game, monarch };
}

test("v1.32: Monarch opening equips defense, then holds cards at the limit", () => {
  const { game, monarch } = monarchOpeningGame();
  const attack = card("Attack");
  const duel = card("Duel", "spade", "Spell");
  const armor = card("Eight Trigrams Formation", "club", "Equipment", "Armor");
  monarch.hand = [attack, duel, card("Dodge"), card("Peach", "heart"),
    card("Negation", "club", "Spell"), armor];
  fillHand(game, 1, 4);
  const actions = [
    attackAction(attack, [1]),
    { cardUid: duel.uid, asName: "Duel", targetSeats: [1] },
    { cardUid: armor.uid, asName: armor.name, targetSeats: [] },
  ];
  const first = choosePlay(game, monarch, actions);
  assert.equal(first.action.cardUid, armor.uid, "armor equips first");
  // Armor equipped: hand is at the limit, nothing speculative plays.
  monarch.hand = monarch.hand.filter((c) => c.uid !== armor.uid);
  monarch.equipment.armor = armor;
  assert.deepEqual(choosePlay(game, monarch, actions.slice(0, 2)),
    { endTurn: true });
});

test("v1.32: Monarch opening sheds only the card that would be discarded", () => {
  const { game, monarch } = monarchOpeningGame();
  const attack = card("Attack");
  const duel = card("Duel", "spade", "Spell");
  // Six cards, limit five: the black Attack is the lowest keep value,
  // so it is played for value instead of discarded. The Duel, which
  // would survive the limit, stays in hand.
  monarch.hand = [attack, duel, card("Dodge"), card("Peach", "heart"),
    card("Negation", "club", "Spell"), card("Steal", "diamond", "Spell")];
  fillHand(game, 1, 4);
  const choice = choosePlay(game, monarch, [
    attackAction(attack, [1]),
    { cardUid: duel.uid, asName: "Duel", targetSeats: [1] },
  ]);
  assert.equal(choice.action.cardUid, attack.uid);
  // At the limit from the start, the same Attack is preserved.
  monarch.hand = monarch.hand.slice(0, 5);
  assert.deepEqual(choosePlay(game, monarch, [attackAction(attack, [1])]),
    { endTurn: true });
});

test("v1.32: Monarch opening allows Equilibrium, blocks Lust and Bared Bodied", () => {
  const { game, monarch } = monarchOpeningGame();
  monarch.hand = [card("Lightning", "spade", "Spell"), card("Attack"),
    card("Dodge"), card("Peach", "heart"), card("Negation", "club", "Spell")];
  const equilibrium = { skillName: "Equilibrium", targetSeats: [] };
  assert.equal(choosePlay(game, monarch, [equilibrium]).action, equilibrium);
  const lust = { skillName: "Lust", targetSeats: [1, 2] };
  assert.deepEqual(choosePlay(game, monarch, [lust]), { endTurn: true });
  assert.equal(decideYesNo(game, monarch, "Bared Bodied", {}), false);
  assert.equal(decideYesNo(game, monarch, "Assault", {}), false);
});

test("v1.32: restraint ends after round one and never applies in 5-player", () => {
  const { game, monarch } = monarchOpeningGame();
  const attack = card("Attack");
  monarch.hand = [attack, card("Dodge"), card("Peach", "heart"),
    card("Negation", "club", "Spell"), card("Steal", "diamond", "Spell")];
  game.players[1].hp = 2;
  game.aiMinds[0][1] = 3;
  fillHand(game, 1, 0);
  assert.deepEqual(choosePlay(game, monarch, [attackAction(attack, [1])]),
    { endTurn: true }, "opening turn holds the Attack");
  game.turnCount = 8;
  const later = choosePlay(game, monarch, [attackAction(attack, [1])]);
  assert.equal(later.action.cardUid, attack.uid, "round two plays freely");

  const game5 = fakeGame(5, seededRng(3));
  const monarch5 = game5.players[0];
  monarch5.hp = 5;
  monarch5.maxHp = 5;
  const attack5 = card("Attack");
  monarch5.hand = [attack5, card("Dodge"), card("Peach", "heart"),
    card("Negation", "club", "Spell"), card("Steal", "diamond", "Spell")];
  game5.players[2].hp = 2;
  game5.aiMinds[0][2] = 3;
  fillHand(game5, 2, 0);
  const choice5 = choosePlay(game5, monarch5, [attackAction(attack5, [2])]);
  assert.equal(choice5.action.cardUid, attack5.uid,
    "5-player opening is unchanged");
});
