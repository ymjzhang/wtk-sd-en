import test from "node:test";
import assert from "node:assert/strict";
import { GENERALS } from "../src/data.js";
import {
  attitude, choosePlay, decideNegation, decideResponse, decideYesNo,
  initMinds, observe, pickGeneral, suspicion,
} from "../src/ai.js";

const byName = (name) => GENERALS.find((g) => g.name === name);
const noRng = () => 0;

function fakeGame(playerCount = 8) {
  const roles = playerCount === 8
    ? ["Monarch", "Minister", "Minister", "Rebel", "Rebel", "Rebel", "Rebel", "Turncoat"]
    : ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"];
  const game = {
    playerCount,
    turnCount: 0,
    players: roles.map((role, seat) => ({
      seat, role, alive: true, hp: 4, maxHp: 4, hand: [], judgement: [],
      flags: {}, gender: "Male",
      equipment: { weapon: null, armor: null, plusMount: null, minusMount: null },
      general: byName("Zhao Yun"), roleRevealed: role === "Monarch",
    })),
    nextAliveSeat: (seat) => (seat + 1) % playerCount,
  };
  initMinds(game);
  return game;
}

test("draft: Rebel beside the Monarch takes the aggressive general", () => {
  const options = [byName("Lady Gan"), byName("Lv Bu")];
  const beside = pickGeneral(options, "Rebel", byName("Sun Quan"), noRng,
    { seat: 1, monarchSeat: 0, playerCount: 8 });
  assert.equal(beside.name, "Lv Bu");
});

test("draft: Minister takes a protective general", () => {
  const options = [byName("Pan Feng"), byName("Hua Tuo")];
  const pick = pickGeneral(options, "Minister", byName("Cao Cao"), noRng,
    { seat: 2, monarchSeat: 0, playerCount: 8 });
  assert.equal(pick.name, "Hua Tuo");
});

test("draft: Turncoat takes a survivor, Monarch takes a Monarch-skill general", () => {
  const turncoat = pickGeneral([byName("Pan Feng"), byName("Zhuge Liang")],
    "Turncoat", byName("Sun Quan"), noRng, { seat: 3, monarchSeat: 0, playerCount: 8 });
  assert.equal(turncoat.name, "Zhuge Liang");
  const monarch = pickGeneral([byName("Lv Bu"), byName("Sun Quan")],
    "Monarch", null, noRng, { seat: 0, monarchSeat: 0, playerCount: 8 });
  assert.equal(monarch.name, "Sun Quan");
});

test("suspicion: attacking the Monarch is the loudest signal", () => {
  const game = fakeGame();
  observe(game, 3, 0, "hostile", 1);
  assert.ok(suspicion(game, 1, 3) >= 4);
  observe(game, 4, 0, "helpful", 1);
  assert.ok(suspicion(game, 1, 4) <= -4);
  const minister = game.players[1];
  assert.ok(attitude(game, minister, game.players[3]) < -5);
  assert.ok(attitude(game, minister, game.players[4]) > 5);
});

test("turncoat shields a weak Monarch and pressures a strong one in 5p", () => {
  const game = fakeGame(8);
  const turncoat = game.players[7];
  game.players[0].hp = 2;
  assert.ok(attitude(game, turncoat, game.players[0]) >= 7);
  const game5 = fakeGame(5);
  game5.players[0].hp = 5;
  game5.players[0].maxHp = 5;
  assert.ok(attitude(game5, game5.players[4], game5.players[0]) <= 1);
});

test("minister saves Negation for serious spells on the Monarch", () => {
  const game = fakeGame();
  const minister = game.players[1];
  minister.hand = [{ name: "Negation", suit: "spade", type: "Spell" }];
  game.players[0].hp = 4;
  assert.equal(decideNegation(game, minister,
    { spellName: "Steal", targetSeat: 0, sourceSeat: 3, negated: false }), false);
  assert.equal(decideNegation(game, minister,
    { spellName: "Acedia", targetSeat: 0, sourceSeat: 3, negated: false }), true);
});

let testUid = 0;
const tcard = (name, suit = "spade", type = "Basic", subtype = null) => ({
  uid: `t${testUid++}`, name, suit, type, subtype, range: null, mount: null,
});
function setGeneral(game, seat, name) {
  const p = game.players[seat];
  p.general = byName(name);
  p.gender = p.general.gender;
  return p;
}
function equip(game, seat, slot, name, suit = "spade") {
  const subtype = slot === "weapon" ? "Weapon" : slot === "armor" ? "Armor" : "Mount";
  const card = tcard(name, suit, "Equipment", subtype);
  game.players[seat].equipment[slot] = card;
  return card;
}
function fillHand(game, seat, n) {
  game.players[seat].hand = Array.from({ length: n },
    () => tcard("Negation", "club", "Spell"));
}
const attackAction = (card, targetSeats, maxTargets = 1) => ({
  cardUid: card.uid, asName: "Attack", targetSeats, maxTargets,
});

test("target pricing: black Attack is held against Nio Shield, red is spent", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Lv Bu");
  setGeneral(game, 0, "Sun Quan");
  equip(game, 0, "armor", "Nio Shield", "club");
  fillHand(game, 0, 2);
  const black = tcard("Attack", "spade");
  const red = tcard("Attack", "heart");
  rebel.hand = [black];
  // Even Lv Bu Unrivaled does not rescue a black Attack: the shield
  // returns it before any Dodge is requested.
  assert.deepEqual(choosePlay(game, rebel, [attackAction(black, [0])]),
    { endTurn: true });
  rebel.hand = [black, red];
  const choice = choosePlay(game, rebel,
    [attackAction(black, [0]), attackAction(red, [0])]);
  assert.equal(choice.action.cardUid, red.uid, "red Attack chosen over black");
  assert.deepEqual(choice.targets, [0]);
});

test("target pricing: black Attack retargets away from Nio Shield", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  setGeneral(game, 1, "Guan Yu");
  equip(game, 0, "armor", "Nio Shield", "club");
  fillHand(game, 0, 2);
  game.aiMinds[3][1] = -4;
  const black = tcard("Attack", "club");
  rebel.hand = [black];
  const choice = choosePlay(game, rebel, [attackAction(black, [0, 1])]);
  assert.deepEqual(choice.targets, [1], "other enemy over shielded Monarch");
});

test("target pricing: Blue Steel Sword black Attack still hits Nio Shield", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  equip(game, 0, "armor", "Nio Shield", "club");
  equip(game, 3, "weapon", "Blue Steel Sword");
  fillHand(game, 0, 1);
  const black = tcard("Attack", "spade");
  rebel.hand = [black];
  const choice = choosePlay(game, rebel, [attackAction(black, [0])]);
  assert.deepEqual(choice.targets, [0]);
});

test("target pricing: Cavalry, Green Dragon Blade, Bared Bodied do not rescue black into Nio Shield", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Ma Chao");
  setGeneral(game, 0, "Sun Quan");
  equip(game, 0, "armor", "Nio Shield", "club");
  equip(game, 3, "weapon", "Green Dragon Blade");
  rebel.flags.baredBodied = true;
  fillHand(game, 0, 1);
  const black = tcard("Attack", "spade");
  rebel.hand = [black, tcard("Attack", "club")];
  assert.deepEqual(choosePlay(game, rebel, [attackAction(black, [0])]),
    { endTurn: true });
});

test("target pricing: Yin-Yang Swords payout can justify black into Nio Shield", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Lv Bu");
  setGeneral(game, 0, "Zhen Ji");
  equip(game, 0, "armor", "Nio Shield", "club");
  equip(game, 3, "weapon", "Yin-Yang Swords");
  fillHand(game, 0, 2);
  const black = tcard("Attack", "spade");
  rebel.hand = [black, tcard("Attack", "club"),
    tcard("Negation", "club", "Spell"), tcard("Negation", "club", "Spell"),
    tcard("Negation", "club", "Spell")];
  const choice = choosePlay(game, rebel, [attackAction(black, [0])]);
  assert.deepEqual(choice.targets, [0],
    "discard-or-draw triggers before the shield check");
});

test("target pricing: Halberd multi-target Attack skips the Nio Shield target", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  setGeneral(game, 1, "Guan Yu");
  equip(game, 0, "armor", "Nio Shield", "club");
  equip(game, 3, "weapon", "Sky Piercing Halberd", "diamond");
  game.aiMinds[3][1] = -4;
  const black = tcard("Attack", "spade");
  rebel.hand = [black];
  const choice = choosePlay(game, rebel, [attackAction(black, [0, 1], 3)]);
  assert.deepEqual(choice.targets, [1]);
});

test("target pricing: Serpent Spear pair avoids two black cards into Nio Shield", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 3, "Guan Yu");
  equip(game, 3, "armor", "Nio Shield", "club");
  equip(game, 1, "weapon", "Serpent Spear");
  game.aiMinds[1][3] = 5;
  const blackA = tcard("Negation", "spade", "Spell");
  const blackB = tcard("Negation", "club", "Spell");
  const red = tcard("Peach", "heart");
  minister.hand = [blackA, blackB, red];
  const choice = choosePlay(game, minister, [{
    skillName: "Serpent Spear", asName: "Attack", targetSeats: [3],
  }]);
  assert.deepEqual(choice.targets, [3]);
  assert.ok(choice.cardUids.includes(red.uid),
    "mixed-color pair counts as no color and is not blocked");
});

test("target pricing: Eight Trigrams target is passed over for an equal target", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 3, "Guan Yu");
  setGeneral(game, 4, "Guan Yu");
  game.aiMinds[1][3] = 4;
  game.aiMinds[1][4] = 4;
  fillHand(game, 3, 2);
  fillHand(game, 4, 2);
  equip(game, 3, "armor", "Eight Trigrams Formation");
  const black = tcard("Attack", "spade");
  minister.hand = [black];
  assert.deepEqual(
    choosePlay(game, minister, [attackAction(black, [3, 4])]).targets, [4]);
  game.players[3].equipment.armor = null;
  equip(game, 4, "armor", "Eight Trigrams Formation", "club");
  assert.deepEqual(
    choosePlay(game, minister, [attackAction(black, [3, 4])]).targets, [3],
    "preference follows the armor, not the seat");
});

test("target pricing: fewer hand cards is the preferred Attack target", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 3, "Guan Yu");
  setGeneral(game, 4, "Guan Yu");
  game.aiMinds[1][3] = 4;
  game.aiMinds[1][4] = 4;
  fillHand(game, 3, 0);
  fillHand(game, 4, 5);
  const black = tcard("Attack", "spade");
  minister.hand = [black];
  assert.deepEqual(
    choosePlay(game, minister, [attackAction(black, [3, 4])]).targets, [3]);
  fillHand(game, 3, 5);
  fillHand(game, 4, 0);
  assert.deepEqual(
    choosePlay(game, minister, [attackAction(black, [3, 4])]).targets, [4]);
});

test("target pricing: Zhen Ji black-as-Dodge is priced, Guan Yu red-as-Attack is not a defense", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 3, "Zhen Ji");
  setGeneral(game, 4, "Guan Yu");
  game.aiMinds[1][3] = 4;
  game.aiMinds[1][4] = 4;
  fillHand(game, 3, 3);
  fillHand(game, 4, 3);
  const black = tcard("Attack", "spade");
  minister.hand = [black];
  assert.deepEqual(
    choosePlay(game, minister, [attackAction(black, [3, 4])]).targets, [4]);
});

test("target pricing: Duel avoids Unrivaled and red-as-Attack supply", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 3, "Lv Bu");
  setGeneral(game, 4, "Pan Feng");
  game.aiMinds[1][3] = 4;
  game.aiMinds[1][4] = 4;
  fillHand(game, 3, 2);
  fillHand(game, 4, 2);
  const duel = tcard("Duel", "spade", "Spell");
  minister.hand = [duel, tcard("Attack", "spade"), tcard("Attack", "club"),
    tcard("Negation", "club", "Spell")];
  const action = { cardUid: duel.uid, asName: "Duel", targetSeats: [3, 4] };
  assert.deepEqual(choosePlay(game, minister, [action]).targets, [4],
    "Lv Bu demands two Attacks per Duel round");
  setGeneral(game, 3, "Guan Yu");
  fillHand(game, 3, 4);
  fillHand(game, 4, 4);
  assert.deepEqual(choosePlay(game, minister, [action]).targets, [4],
    "Guan Yu turns every red card into Duel supply");
});

test("target pricing: Green Dragon Blade follow-up spends red into Nio Shield or declines", () => {
  const game = fakeGame();
  const rebel = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  equip(game, 0, "armor", "Nio Shield", "club");
  equip(game, 3, "weapon", "Green Dragon Blade");
  const black = tcard("Attack", "spade");
  const red = tcard("Attack", "heart");
  rebel.hand = [black, red];
  const ctx = {
    cardName: "Green Dragon Blade", targetSeat: 0, sourceSeat: 0,
    options: [{ cardUid: black.uid }, { cardUid: red.uid }],
  };
  assert.deepEqual(decideResponse(game, rebel, "Attack", 1, ctx),
    [{ cardUid: red.uid }]);
  rebel.hand = [black];
  ctx.options = [{ cardUid: black.uid }];
  assert.deepEqual(decideResponse(game, rebel, "Attack", 1, ctx), []);
  assert.equal(decideYesNo(game, rebel, "Green Dragon Blade",
    { targetSeat: 0 }), false);
  rebel.hand = [black, red];
  assert.equal(decideYesNo(game, rebel, "Green Dragon Blade",
    { targetSeat: 0 }), true);
});

test("target pricing: Borrowed Sword holder refuses a black Attack into Nio Shield with a cheap weapon", () => {
  const game = fakeGame();
  const holder = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  equip(game, 0, "armor", "Nio Shield", "club");
  equip(game, 3, "weapon", "Yin-Yang Swords");
  const black = tcard("Attack", "spade");
  holder.hand = [black];
  const ctx = {
    cardName: "Borrowed Sword", victimSeat: 0, sourceSeat: 1,
    options: [{ cardUid: black.uid }],
  };
  assert.deepEqual(decideResponse(game, holder, "Attack", 1, ctx), [],
    "wasting the Attack is worse than handing over Yin-Yang Swords");
  const red = tcard("Attack", "heart");
  holder.hand = [black, red];
  ctx.options = [{ cardUid: black.uid }, { cardUid: red.uid }];
  assert.deepEqual(decideResponse(game, holder, "Attack", 1, ctx),
    [{ cardUid: red.uid }], "red Attack lands and keeps the weapon");
});

test("target pricing: Kirin Bow prefers the mounted equal target", () => {
  const game = fakeGame();
  const minister = setGeneral(game, 1, "Ma Chao");
  setGeneral(game, 3, "Guan Yu");
  setGeneral(game, 4, "Guan Yu");
  equip(game, 1, "weapon", "Kirin Bow", "heart");
  equip(game, 4, "plusMount", "Jue Ying");
  game.aiMinds[1][3] = 4;
  game.aiMinds[1][4] = 4;
  fillHand(game, 3, 2);
  fillHand(game, 4, 2);
  const black = tcard("Attack", "spade");
  minister.hand = [black];
  assert.deepEqual(
    choosePlay(game, minister, [attackAction(black, [3, 4])]).targets, [4]);
});

// Early 8-player Rebel targeting: Monarch at seat 0, Rebel at seat 3
// (not beside the Monarch), equal defenses on both candidate targets,
// so only the early-round shift can change the pick.
function earlyRebelGame() {
  const game = fakeGame(8);
  const rebel = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  setGeneral(game, 1, "Guan Yu");
  fillHand(game, 0, 2);
  fillHand(game, 1, 2);
  const black = tcard("Attack", "spade");
  rebel.hand = [black];
  return { game, rebel, black };
}

test("early 8p Rebel: minister-like target is hit before the Monarch in rounds 1-2", () => {
  const { game, rebel, black } = earlyRebelGame();
  game.aiMinds[3][1] = -4;
  game.turnCount = 8;
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 1])]).targets, [1]);
  game.turnCount = 15;
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 1])]).targets, [1],
    "still shifted on the last turn of round 2");
});

test("early 8p Rebel: the read is public suspicion, not the hidden role", () => {
  const { game, rebel, black } = earlyRebelGame();
  // Seat 4 is secretly a fellow Rebel, but has behaved minister-like.
  setGeneral(game, 4, "Guan Yu");
  fillHand(game, 4, 2);
  game.aiMinds[3][4] = -4;
  game.turnCount = 8;
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 4])]).targets, [4]);
});

test("early 8p Rebel: a Rebel beside the Monarch may still hit the Monarch", () => {
  const { game, black } = earlyRebelGame();
  game.players[1].role = "Rebel";
  game.players[3].role = "Minister";
  const rebel = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Guan Yu");
  fillHand(game, 2, 2);
  rebel.hand = [black];
  game.aiMinds[1][2] = -4;
  game.turnCount = 8;
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 2])]).targets, [0]);
});

test("early 8p Rebel: no minister-like signal falls back to the Monarch", () => {
  const { game, rebel, black } = earlyRebelGame();
  game.turnCount = 8;
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 1])]).targets, [0]);
  game.aiMinds[3][1] = -1;
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 1])]).targets, [0],
    "a faint read below the -1.5 threshold does not trigger the shift");
});

test("early 8p Rebel: normal Monarch focus resumes after round 3", () => {
  const { game, rebel, black } = earlyRebelGame();
  game.aiMinds[3][1] = -4;
  game.turnCount = 24;
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 1])]).targets, [0]);
});

test("early 8p Rebel: a Monarch at 1 HP is still finished off", () => {
  const { game, rebel, black } = earlyRebelGame();
  game.aiMinds[3][1] = -4;
  game.turnCount = 8;
  game.players[0].hp = 1;
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 1])]).targets, [0]);
});

test("early Rebel shift does not apply in 5-player games", () => {
  const game = fakeGame(5);
  const rebel = setGeneral(game, 2, "Zhang Fei");
  setGeneral(game, 0, "Sun Quan");
  setGeneral(game, 1, "Guan Yu");
  fillHand(game, 0, 2);
  fillHand(game, 1, 2);
  game.aiMinds[2][1] = -4;
  game.turnCount = 5;
  const black = tcard("Attack", "spade");
  rebel.hand = [black];
  assert.deepEqual(
    choosePlay(game, rebel, [attackAction(black, [0, 1])]).targets, [0]);
});
