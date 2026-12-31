import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const engine = readFileSync(
  new URL("../src/engine.js", import.meta.url), "utf8");

function fnBody(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  const next = app.indexOf("\nfunction ", start + 10);
  return app.slice(start, next > start ? next : undefined);
}

test("v1.30.3: center entries carry engine destination, sweep honors it", () => {
  // Default destination is the discard pile for played cards.
  assert.match(fnBody("makeCenterEntry"),
    /dest: \{ zone: "discard", seat: null \}/);
  // Captured sweep specs keep the destination.
  assert.match(fnBody("captureCenterClones"),
    /const dest = entry\.dest \|\| \{ zone: "discard", seat: null \}/);
  // The sweep partitions by destination: discard pile only for
  // discard-bound cards, hand or tile for kept cards.
  const sweep = fnBody("animateCenterSpecs");
  assert.match(sweep, /dest\.zone === "discard"/);
  assert.match(sweep, /animateDiscardClones\(group\)/);
  assert.match(sweep, /dest\.zone === "hand" && dest\.seat === humanSeat\(\)/);
  assert.match(sweep, /tileRect\(dest\.seat\)/);
  // No center sweep path still sends everything to Discard.
  assert.ok(!/[^n] animateDiscardClones\(specs\)|await animateDiscardClones\(specs\)/.test(app),
    "no unconditional discard sweep of center specs remains");
});

test("v1.30.3: Sowing reveal beats in center, then travels to target hand", () => {
  const handler = app.slice(
    app.indexOf("takes and reveals"),
    app.indexOf("picks (.+?)", app.indexOf("takes and reveals")));
  assert.match(handler, /setEntryDestination\(entry, "hand", actorSeat\)/);
  assert.match(handler, /queueKeptCenterEntry\(entry\)/);
  // Kept-entry flight: readable beat, removal from the stack so
  // no later sweep can reach it, then destination flight.
  const kept = fnBody("queueKeptCenterEntry");
  assert.match(kept, /await sleep\(fxMs\(650/);
  assert.match(kept, /S\.centerStack\.splice\(idx, 1\)/);
  assert.match(kept, /animateCenterSpecs\(specs\)/);
  assert.ok(kept.indexOf("sleep") < kept.indexOf("splice"),
    "beat before the card leaves the middle");
});

test("v1.30.3: equipment and delayed Spells are kept, not discarded", () => {
  const start = fnBody("startPlayedAction");
  assert.match(start, /setEntryDestination\(entry, "equipment", actorSeat\)/);
  assert.match(start, /setEntryDestination\(entry, "judgement", actorSeat\)/);
  assert.match(start, /setEntryDestination\(entry, "judgement",/);
  assert.match(start, /queueKeptCenterEntry\(entry\)/);
});

test("v1.30.3: Bumper leftovers and Necromancy original fly to discard", () => {
  const bumper = fnBody("onBumperHarvestEvent");
  assert.match(bumper, /bumperHarvestEnd/);
  assert.match(bumper, /dest: \{ zone: "discard", seat: null \}/);
  assert.match(bumper, /animateCenterSpecs\(specs\)/);
  const necro = app.slice(app.indexOf("replaces the judgement card"),
    app.indexOf("obtains the judgement card"));
  assert.match(necro, /const originalSpecs = captureCenterClones\(\[entry\]\)/);
  assert.ok(necro.indexOf("originalSpecs") <
    necro.indexOf("entry.card = parsed"),
    "original captured before the entry is mutated");
  assert.match(necro, /await animateCenterSpecs\(originalSpecs\)/);
});

test("v1.30.3: cost and phase discards lay face up, then sweep", () => {
  // v3.0.4: discard costs are public. Exact cards lay face up
  // on the table through the structured discardCost event,
  // hold readable, then sweep to the pile; no count-only
  // face-down flight stands in for a cost.
  assert.match(fnBody("queueDiscardCostEntries"), /discardCost/);
  assert.match(fnBody("queueDiscardCostEntries"), /sweepAfter/);
  assert.match(app, /onDiscardCost/);
  assert.match(app, /type === "discardCost"/);
  // Lightning passes tile to tile; resolved delayed Spells discard.
  assert.match(app, /queueTakeCard\(from, to, bolt, false\)/);
  assert.match(app, /Lightning strikes/);
});

async function bareGame(adapter = {}) {
  const game = new Game({
    playerCount: 5, humanSeat: 0, rng: seededRng(1301),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async () => ({}),
      ...adapter,
    },
  });
  await game.setupGame();
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
  }
  game.winner = null;
  game.logLines = [];
  return game;
}
let counter = 0;
function give(game, seat, name) {
  const card = buildDeck().find((c) => c.name === name);
  card.uid = card.uid + "-v1301-" + (counter++);
  game.players[seat].hand.push(card);
  return card;
}

test("v1.30.3: elimination cleanup announces its discard count", async () => {
  const events = [];
  const game = await bareGame({
    onCardsDiscarded: (event) => events.push(event),
  });
  give(game, 2, "Attack");
  give(game, 2, "Dodge");
  const weapon = give(game, 2, "Zhuge Crossbow");
  game.players[2].hand = game.players[2].hand.filter(
    (c) => c.uid !== weapon.uid);
  game.players[2].equipment.weapon = weapon;
  game.players[2].hp = 0;
  await game.handleDeath(game.players[2], game.players[1]);
  assert.equal(events.length, 1);
  assert.equal(events[0].reason, "elimination");
  assert.equal(events[0].count, 3);
  assert.equal(events[0].cards.length, 3,
    "elimination cards ride the event for the face-up lay");
  assert.equal(game.discardPile.length, 3);
});

test("v1.30.3: replaced equipment announces its discard", async () => {
  const events = [];
  const game = await bareGame({
    onCardsDiscarded: (event) => events.push(event),
  });
  const old = give(game, 1, "Zhuge Crossbow");
  game.players[1].hand = [];
  game.players[1].equipment.weapon = old;
  const fresh = give(game, 1, "Kirin Bow");
  game.players[1].hand = [];
  game.equipCard(game.players[1], fresh);
  assert.equal(game.players[1].equipment.weapon.uid, fresh.uid);
  assert.ok(game.discardPile.some((c) => c.uid === old.uid));
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "cardsDiscarded");
  assert.equal(events[0].reason, "equipmentReplaced");
  assert.deepEqual(events[0].cardUids, [old.uid],
    "replaced equipment identity rides the event, face up");
  assert.match(engine,
    /emitCardsDiscarded\(target\.seat, cards\.length, "elimination", cards\)/);
});
