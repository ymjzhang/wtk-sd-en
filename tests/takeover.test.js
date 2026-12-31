import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

// A bot game with seat 0 flipped to the human seat, so scripted
// states can drive human prompts, AI Takeover, and Negation windows
// without the draft.
async function scriptedGame(seed = 11) {
  const prompts = [];
  const taken = [];
  const game = new Game({
    allBots: true,
    playerCount: 5,
    humanSeat: 0,
    rng: seededRng(seed),
    adapter: {
      ask: async (prompt) => {
        prompts.push(prompt);
        return { cardUids: [], yes: false };
      },
      onCardTaken: (event) => taken.push(event),
    },
  });
  await game.setupGame();
  game.allBots = false;
  game.players[0].isHuman = true;
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null, plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
  }
  game.winner = null;
  game.currentSeat = 0;
  return { game, prompts, taken };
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
let giveCounter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-takeover-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}

test("Treachery card goes to Cao Cao, never the discard pile, with a taken event", async () => {
  const { game, taken } = await scriptedGame();
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const cao = setGeneral(game, 1, "Cao Cao");
  const attack = give(game, 0, "Attack", "spade");
  attacker.hand = [];
  // The cause card already sits in the discard pile, as a Duel
  // response Attack would. Treachery must pull it back out.
  game.discardPile.push(attack);
  const cause = { cards: [attack], taken: false };
  await game.dealDamage(cao, 1, attacker, { cause, cardName: "Attack" });
  game.discardCause(cause);
  assert.equal(cause.taken, true, "bot Cao Cao takes the damage card");
  assert.ok(cao.hand.some((c) => c.uid === attack.uid),
    "cause card lands in Cao Cao's hand");
  assert.ok(!game.discardPile.some((c) => c.uid === attack.uid),
    "cause card is not in the discard pile");
  const event = taken.find((e) => e.skill === "Treachery");
  assert.ok(event, "cardTaken event fired for the flight animation");
  assert.equal(event.toSeat, cao.seat);
  assert.equal(event.fromSeat, attacker.seat);
  assert.equal(event.zone, "center");
  assert.deepEqual(event.cards.map((c) => c.uid), [attack.uid]);
});

test("Retaliation take fires a zone-aware cardTaken event", async () => {
  const { game, taken } = await scriptedGame();
  const source = setGeneral(game, 0, "Zhang Fei");
  const sima = setGeneral(game, 1, "Sima Yi");
  give(game, 0, "Peach", "heart");
  give(game, 0, "Dodge", "diamond");
  const before = source.hand.length;
  await game.dealDamage(sima, 1, source, { cardName: "Attack" });
  const event = taken.find((e) => e.skill === "Retaliation");
  assert.ok(event, "cardTaken event fired");
  assert.equal(event.fromSeat, source.seat);
  assert.equal(event.toSeat, sima.seat);
  assert.equal(event.zone, "hand");
  assert.equal(event.faceDown, true,
    "a hand card taken by a bot flies face-down");
  assert.equal(source.hand.length, before - 1);
  assert.ok(sima.hand.some((c) => c.uid === event.card.uid));
});

test("AI Takeover answers human prompts through the bot, toggle off restores", async () => {
  const { game, prompts } = await scriptedGame();
  const human = setGeneral(game, 0, "Liu Bei");
  setGeneral(game, 1, "Cao Cao");
  give(game, 0, "Dodge", "heart");
  give(game, 0, "Attack", "spade");
  human.hp = 1;
  game.setAiTakeover(true);
  assert.equal(game.humanControlled(human), false);
  // Skill prompt: bot decides, adapter.ask never runs.
  assert.equal(await game.yesNo(human, "Legacy", "Legacy?", {}), true);
  // Response prompt: bot spends the Dodge at 1 HP.
  const response = await game.requestResponse(human, "Dodge", 1, {
    sourceSeat: 1, cardName: "Attack", damage: 1,
  });
  assert.equal(response.success, true);
  // Play phase: bot plays or ends the turn without a prompt.
  human.hp = human.maxHp;
  give(game, 0, "Peach", "heart");
  await game.playPhase(human);
  assert.equal(prompts.length, 0, "no human prompt under takeover");
  // Toggle off: the next decision is the human's again.
  game.setAiTakeover(false);
  assert.equal(game.humanControlled(human), true);
  assert.equal(await game.yesNo(human, "Legacy", "Legacy?", {}), false);
  assert.equal(prompts.length, 1);
  assert.equal(typeof prompts[0].botYes, "boolean",
    "yesNo prompt carries the bot decision for a mid-prompt toggle");
});

test("auto skip Negation on my own beneficial Spells, never self-harming ones", async () => {
  const { game, prompts } = await scriptedGame();
  setGeneral(game, 0, "Zhou Yu");
  give(game, 0, "Negation", "club");
  assert.equal(game.autoSkipOwnNegation, true, "setting defaults on");
  // Own Steal: no prompt at all.
  let negated = await game.negationWindow("Steal", 1, 0);
  assert.equal(negated, false);
  assert.equal(prompts.length, 0, "own Steal is not prompted");
  // Own Burning Bridges and Something from Nothing: also skipped.
  await game.negationWindow("Burning Bridges", 1, 0);
  await game.negationWindow("Something from Nothing", 0, 0);
  assert.equal(prompts.length, 0);
  // Own Acedia, Lightning, and Starvation always prompt.
  for (const spell of ["Acedia", "Lightning", "Starvation"]) {
    prompts.length = 0;
    await game.negationWindow(spell, 0, 0);
    assert.equal(prompts.length, 1, `own ${spell} still prompts`);
    assert.equal(prompts[0].cardName, spell);
  }
  // Another player's Steal on the human prompts normally.
  prompts.length = 0;
  await game.negationWindow("Steal", 0, 1);
  assert.equal(prompts.length, 1);
  // Setting off: own Steal prompts again.
  game.autoSkipOwnNegation = false;
  prompts.length = 0;
  await game.negationWindow("Steal", 1, 0);
  assert.equal(prompts.length, 1);
});

test("auto skip still prompts to restore an own Spell a bot Negated", async () => {
  const { game, prompts } = await scriptedGame();
  const human = setGeneral(game, 0, "Gan Ning");
  const monarch = setGeneral(game, 1, "Cao Cao");
  const minister = setGeneral(game, 2, "Sima Yi");
  human.role = "Rebel";
  monarch.role = "Monarch";
  monarch.hp = 2;
  minister.role = "Minister";
  give(game, 0, "Negation", "club");
  give(game, 2, "Negation", "spade");
  // Human Steals from the Monarch. His own window auto-skips, the
  // Minister Negates to protect the Monarch, and the restore window
  // must prompt the human.
  const negated = await game.negationWindow("Steal", 1, 0);
  assert.equal(negated, true, "Minister Negation stands after decline");
  assert.equal(prompts.length, 1, "only the restore window prompted");
});

test("UI wires takeover, cardTaken flights, and the setting", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="takeoverbtn"[^>]*>AI Takeover</);
  assert.doesNotMatch(html, /Pause</);
  assert.match(app, /onCardTaken: \(event\) => \{[^}]*onCardTakenEvent\(event\)/);
  // Center-zone gains splice the entry out of the center row, so the
  // taken card cannot ride a later action into the discard pile.
  assert.match(app, /S\.centerStack\.splice\(idx, 1\)/);
  assert.match(app, /animateClonesTo\(specs, target, false\)/);
  assert.match(app, /game\.setAiTakeover\(aiTakeover\)/);
  assert.match(app, /settings\.autoSkipOwnNegation/);
});
