import test from "node:test";
import assert from "node:assert/strict";
import { GENERALS } from "../src/data.js";
import {
  attitude, cardKeepValue, initMinds, pickGeneral,
} from "../src/ai.js";

const byName = (name) => GENERALS.find((g) => g.name === name);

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
  };
  initMinds(game);
  return game;
}

test("v1.33: Turncoat draft prioritizes self-sustaining generals", () => {
  const rng = () => 0;
  const pick = pickGeneral(
    [byName("Lv Bu"), byName("Zhuge Liang"), byName("Zhang Fei")],
    "Turncoat", byName("Cao Cao"), rng, { playerCount: 8 });
  assert.equal(pick.name, "Zhuge Liang");
  const pick2 = pickGeneral(
    [byName("Huang Gai"), byName("Hua Tuo")],
    "Turncoat", byName("Cao Cao"), rng, { playerCount: 8 });
  assert.equal(pick2.name, "Hua Tuo");
});

test("v1.33: early camouflage keeps Turncoat reads near neutral", () => {
  const game = fakeGame(8);
  const tc = game.players[7];
  const monarch = game.players[0];
  const ministerLike = game.players[1];
  const rebelLike = game.players[3];
  game.aiMinds[7][1] = -3;
  game.aiMinds[7][3] = 3;
  game.turnCount = 4;
  // Healthy Monarch: near neutral, not minister-like shielding.
  assert.equal(attitude(game, tc, monarch), 1);
  // Minister-like and Rebel-like reads both stay within reach:
  // neither a protected ally nor a loud focus target.
  const attMin = attitude(game, tc, ministerLike);
  const attReb = attitude(game, tc, rebelLike);
  assert.ok(attMin < 2.5, `minister-like attitude ${attMin}`);
  assert.ok(attReb > -3.5, `rebel-like attitude ${attReb}`);
  // A frail Monarch still gets shielded.
  monarch.hp = 2;
  assert.equal(attitude(game, tc, monarch), 7);
});

test("v1.33: jump-board hits the side that is ahead after three deaths", () => {
  const game = fakeGame(8);
  const tc = game.players[7];
  game.turnCount = 40;
  // Three deaths: two Ministers and a Rebel gone, Rebels ahead.
  game.players[1].alive = false;
  game.players[2].alive = false;
  game.players[6].alive = false;
  game.aiMinds[7][3] = 3;
  game.aiMinds[7][4] = 3;
  game.aiMinds[7][5] = -3;
  const attRebel = attitude(game, tc, game.players[3]);
  const attMinister = attitude(game, tc, game.players[5]);
  assert.ok(attRebel < attMinister - 2,
    `rebel ${attRebel} vs minister ${attMinister}`);
  // Flip the reads: minister-like strength ahead, target flips.
  game.aiMinds[7][3] = -3;
  game.aiMinds[7][4] = -3;
  game.aiMinds[7][5] = 3;
  const attMinister2 = attitude(game, tc, game.players[3]);
  const attRebel2 = attitude(game, tc, game.players[5]);
  assert.ok(attMinister2 < attRebel2 - 0.8,
    `minister ${attMinister2} vs rebel ${attRebel2}`);
});

test("v1.33: endgame hoarding raises Peach, Dodge, Negation keep value", () => {
  const game = fakeGame(8);
  const tc = game.players[7];
  const peach = { uid: "p1", name: "Peach", suit: "heart", type: "Basic" };
  const negation = { uid: "n1", name: "Negation", suit: "spade", type: "Spell" };
  tc.hand = [peach, negation];
  const earlyPeach = cardKeepValue(game, tc, peach);
  const earlyNegation = cardKeepValue(game, tc, negation);
  for (const seat of [1, 2, 4, 5]) game.players[seat].alive = false;
  assert.ok(cardKeepValue(game, tc, peach) > earlyPeach);
  assert.ok(cardKeepValue(game, tc, negation) > earlyNegation);
  // Monarch chipping setup: healthy Monarch reads hostile at four
  // alive, frail Monarch reads protected.
  const monarch = game.players[0];
  monarch.hp = 5;
  assert.ok(attitude(game, tc, monarch) < 0);
  monarch.hp = 2;
  assert.ok(attitude(game, tc, monarch) > 0);
});
