// v3.2.3: Liu Shan Delegation prompt collapse. Discard card
// and general are selected at the same time; one Confirm
// triggers. Decline spends nothing. Bots unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

async function makeGame({ human = true, seed = 11 } = {}) {
  const prompts = [];
  const game = new Game({
    expansion: true, playerCount: 5, humanSeat: 0,
    allBots: !human, rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        prompts.push(prompt);
        const custom = (game._answers || {})[prompt.kind];
        if (typeof custom === "function") return custom(prompt);
        switch (prompt.kind) {
          case "yesNo": return { yes: true };
          case "chooseCards":
            return { cardUids: (prompt.cardUids || [])
              .slice(0, prompt.min || 1) };
          case "chooseTarget":
            return { target: prompt.targetSeats[0] };
          case "chooseOption": return { optionId: prompt.botOptionId };
          default: return {};
        }
      },
    },
  });
  game._answers = {};
  game._prompts = prompts;
  await game.setupGame();
  return game;
}

function stageLiuShan(game) {
  const roles = ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"];
  roles.forEach((role, seat) => {
    game.players[seat].role = role;
    game.players[seat].roleRevealed = role === "Monarch";
  });
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.chained = false;
    p.flipped = false;
    p.markers = { Scar: [], Farmland: [] };
    p.limitedUsed = {};
    p.gainedSkills = [];
    p.lostSkills = [];
    p.skillsLost = false;
  }
  const liu = game.players[0];
  liu.general = ALL_GENERALS.find((g) => g.name === "Liu Shan");
  liu.name = "Liu Shan";
  liu.kingdom = liu.general.kingdom;
  liu.gender = liu.general.gender;
  liu.maxHp = liu.general.maxHp;
  liu.hp = liu.maxHp;
  liu.flags.delegationSkipped = true;
  const deck = buildDeck(true);
  const dodge = deck.find((c) => c.name === "Dodge");
  const peach = deck.find((c) => c.name === "Peach");
  liu.hand = [dodge, peach];
  game.winner = null;
  game.discardPile = [];
  game.extraTurnQueue = [];
  game.currentSeat = 0;
  game._prompts.length = 0;
  return { liu, dodge, peach };
}

test("Delegation human: one collapsed prompt, Confirm grants", async () => {
  const game = await makeGame();
  const { liu, peach } = stageLiuShan(game);
  game._answers.cardAndTarget = (prompt) => ({
    cardUids: [peach.uid], target: 2, targets: [2] });
  await game.finalPhase(liu);
  const delegation = game._prompts.filter(
    (p) => p.skillName === "Delegation");
  assert.equal(delegation.length, 1,
    "exactly one Delegation prompt");
  assert.equal(delegation[0].kind, "cardAndTarget");
  assert.deepEqual(delegation[0].targetSeats, [1, 2, 3, 4]);
  assert.equal(delegation[0].cardUids.length, 2);
  assert.equal(delegation[0].allowDecline, true);
  assert.deepEqual(game.extraTurnQueue, [2],
    "extra turn granted to the selected general");
  assert.equal(liu.hand.length, 1, "selected card discarded");
  assert.equal(liu.hand[0].name, "Dodge",
    "the unselected card stays");
  assert.equal(game.discardPile[game.discardPile.length - 1].uid,
    peach.uid, "discard lands in the discard pile");
});

test("Delegation human: Decline spends nothing", async () => {
  const game = await makeGame();
  const { liu } = stageLiuShan(game);
  game._answers.cardAndTarget = () => ({ decline: true, cardUids: [] });
  await game.finalPhase(liu);
  assert.deepEqual(game.extraTurnQueue, [], "no extra turn");
  assert.equal(liu.hand.length, 2, "no card discarded");
  assert.equal(game.discardPile.length, 0);
});

test("Delegation human: Cancel spends nothing", async () => {
  const game = await makeGame();
  const { liu } = stageLiuShan(game);
  game._answers.cardAndTarget = () => ({ cancel: true, cardUids: [] });
  await game.finalPhase(liu);
  assert.deepEqual(game.extraTurnQueue, [], "no extra turn");
  assert.equal(liu.hand.length, 2, "no card discarded");
});

test("Delegation bot: unchanged gate, target, cheapest card", async () => {
  const game = await makeGame({ human: false });
  const { liu } = stageLiuShan(game);
  // Seat 1 is the Monarch, an obvious ally, so the bot grants.
  await game.finalPhase(liu);
  assert.equal(game.extraTurnQueue.length, 1,
    "bot still grants the extra turn");
  assert.equal(liu.hand.length, 1, "bot discards one card");
  assert.equal(game._prompts.length, 0, "no human prompt in bot game");
});

test("cardAndTarget UI is shared by Delegation and Heavenly Scent", () => {
  const app = read("src/app.js");
  const engine = read("src/engine.js");
  assert.match(engine, /kind: "cardAndTarget"/);
  assert.match(engine, /optionalChooseCardAndTarget\(p,\s*"Delegation"/);
  assert.match(app, /p\.kind === "cardAndTarget"/);
  assert.match(app, /kind === "cardAndTarget" \|\| kind === "heavenlyScent"/);
  assert.doesNotMatch(app, /p\.kind === "heavenlyScent"/,
    "no Heavenly-only pending kind remains");
});
