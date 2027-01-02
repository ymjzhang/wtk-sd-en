import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

// Items 1, 2, 5, 6, 9: animation gating order, Zhang Liao Assault
// arrows, chained Borrowed Sword and Lust arrows, Entourage arrow
// removal, and hidden hand-card log privacy.

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const engine = readFileSync(new URL("../src/engine.js", import.meta.url),
  "utf8");

async function botGame(seed = 7) {
  const game = new Game({
    allBots: true,
    playerCount: 5,
    rng: seededRng(seed),
    adapter: {
      ask: async () => { throw new Error("Human prompt in a bot game."); },
    },
  });
  await game.setupGame();
  for (const p of game.players) {
    p.general = GENERALS.find((g) => g.name === "Zhang Fei");
    p.name = p.general.name;
    p.kingdom = p.general.kingdom;
    p.gender = p.general.gender;
    p.maxHp = 4;
    p.hp = 4;
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null, plusMount: null,
      minusMount: null };
    p.alive = true;
    p.flags = {};
  }
  game.winner = null;
  game.logLines = [];
  game.currentSeat = 0;
  return game;
}

let giveCounter = 0;
function give(game, seat, cardName) {
  const card = buildDeck().find((c) => c.name === cardName);
  card.uid = `${card.uid}-anim-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}

test("item 1: damage waits for the gate before HP drops or claw fires", async () => {
  const game = await botGame();
  const events = [];
  game.allBots = false;
  game.adapter = {
    ask: async () => { throw new Error("No human prompt expected."); },
    delay: async () => { events.push("delay"); },
    gate: async () => {
      events.push(`gate hp=${game.players[1].hp}`);
      await Promise.resolve();
      events.push(`gate-done hp=${game.players[1].hp}`);
    },
    onDamage: (event) => {
      events.push(`damage seat=${event.seat} hp=${game.players[1].hp}`);
    },
  };
  const attack = give(game, 0, "Attack");
  game.players[0].hand = [];
  // Target holds no Dodge, so no bot pause stands between the
  // Attack and the damage. The gate is the only thing pacing it.
  await game.resolveAttack(game.players[0], game.players[1], [attack]);
  assert.deepEqual(events.slice(0, 3), [
    "gate hp=4", "gate-done hp=4", "damage seat=1 hp=3",
  ]);
  assert.equal(game.players[1].hp, 3);
});

test("item 1: heal, HP loss, and card takes gate before they land", async () => {
  const game = await botGame();
  const seen = [];
  game.allBots = false;
  game.adapter = {
    ask: async () => ({}),
    delay: async () => {},
    gate: async () => {
      seen.push({
        hp: game.players[1].hp,
        targetHand: game.players[1].hand.length,
        actorHand: game.players[0].hand.length,
        log: [...game.logLines],
      });
    },
  };
  game.players[1].hp = 3;
  await game.heal(game.players[1], 1, game.players[0]);
  assert.equal(seen[0].hp, 3, "gate runs before HP rises");
  assert.equal(game.players[1].hp, 4);

  await game.loseHp(game.players[1], 1, game.players[0]);
  assert.equal(seen[1].hp, 4, "gate runs before HP falls");
  assert.equal(game.players[1].hp, 3);

  give(game, 1, "Peach");
  await game.takeCardFrom(game.players[0], game.players[1], "steal",
    "Steal");
  const takeGate = seen[seen.length - 1];
  assert.equal(takeGate.targetHand, 1, "card still with target at gate");
  assert.equal(takeGate.actorHand, 0, "card not yet with actor at gate");
  assert.ok(!takeGate.log.some((l) => l.includes("takes")),
    "no take log line before the gate");
  assert.equal(game.players[0].hand.length, 1);
});

test("item 1: queue, claw, prompt, and dwell leaks are closed", () => {
  // No droppable arrow backlog cap.
  const queueFx = app.slice(app.indexOf("function queueFx"),
    app.indexOf("async function runFxQueue"));
  assert.doesNotMatch(queueFx, /splice|droppable &&/);
  assert.doesNotMatch(app, /queueFx\([^)]*,\s*true\)/);
  // The claw queues behind the arrow instead of firing at once,
  // and HP renders as the claw starts.
  const queueDamage = app.slice(app.indexOf("function queueDamage"),
    app.indexOf("// A card moving into a hand"));
  assert.match(queueDamage, /S\.pendingFx\.push\(\(\) => queueFx/);
  assert.match(queueDamage, /render\(\);[\s\S]*?damageFx\(seat, element\)/);
  assert.doesNotMatch(queueDamage, /^\s*damageFx\(seat\);/m);
  // State renders hold seats, hand, log, and border while
  // animations run; only the centre row moves. The border
  // job queues behind the flight and arrow (v1.31.1).
  const renderGated = app.slice(app.indexOf("function renderGated"),
    app.indexOf("// The resolution gate"));
  assert.match(renderGated, /renderCenter\(\);/);
  assert.doesNotMatch(renderGated, /applyDeciderBorder/);
  assert.doesNotMatch(renderGated, /renderSeats|renderHand|renderLog/);
  assert.match(app, /renderGated\(\);\s*if \(S\.setupActive/);
  // The gate waits the whole queue, releases the deferred render,
  // then dwells from the rendered border landing. The safety cap
  // scales with the speed dial instead of a flat 4000ms.
  const gate = app.slice(app.indexOf("async function waitFxGate"),
    app.indexOf("function showBanner"));
  assert.match(gate, /flushPendingFx\(\)/);
  assert.match(gate, /fxIdle\(\)/);
  assert.match(gate, /Math\.max\(4000, botDelayMs\(9000\)\)/);
  assert.doesNotMatch(gate, /sleep\(4000\)/);
  assert.match(gate, /S\.deciderRenderedAt \|\| S\.deciderSince/);
  assert.match(gate, /fxMs\(520, 200, 1050\)/);
  assert.doesNotMatch(app, /Promise\.race\(\[fxIdle\(\), sleep\(4000\)\]\)/);
  // Prompts, auto answers, takeover answers, bot delay, and the
  // engine gate hook all pass through the same gate.
  const ask = app.slice(app.indexOf("async function ask(prompt"),
    app.indexOf("function renderChooseCardsModal"));
  assert.ok((ask.match(/await waitFxGate\(\)/g) || []).length >= 3,
    "auto, takeover, and human prompt paths gate");
  assert.ok(ask.indexOf("await waitFxGate()") <
    ask.indexOf("return new Promise((resolve)"),
    "gate runs before the prompt renders");
  assert.match(app, /gate: async \(opts\) => \{[\s\S]*?await waitFxGate/);
  assert.match(app, /await sleep\(botDelayMs\(typeof ms === "number" \? ms : 700\)\);\s*\/\/ Bots wait[\s\S]*?await waitFxGate\(\)/);
  // Engine outcomes call the gate.
  for (const fn of ["async dealDamage", "async loseHp", "async heal",
      "async handleDeath"]) {
    const slice = engine.slice(engine.indexOf(fn),
      engine.indexOf(fn) + 700);
    assert.match(slice, /await this\.gate\(/, fn);
  }
});

test("item 2: Assault arrows run target to Zhang Liao before the flight", () => {
  const taken = app.slice(app.indexOf("function onCardTakenEvent"),
    app.indexOf("// Cards drawn from the deck"));
  const arrowAt = taken.indexOf('event.skill === "Assault"');
  const flightAt = taken.indexOf("animateTakeCard");
  assert.ok(arrowAt >= 0 && arrowAt < flightAt,
    "Assault arrow queued ahead of the card flight");
  assert.match(taken, /queueArrows\(\[\[event\.fromSeat, toSeat\]\]\)/);
});

test("item 5: Borrowed Sword and Lust draw one chained arrow", () => {
  // Borrowed Sword: no caster-to-holder arrow at play time, then
  // one chain when the order log names holder and victim.
  assert.match(app,
    /publicEffect \|\| effective === "Borrowed Sword"/);
  assert.match(app,
    /queueArrows\(\[\{ chain: \[actorSeat, holder, victim\] \}\]\)/);
  assert.doesNotMatch(app, /queueArrows\(\[\[holder, victim\]\]\)/);
  // Lust: one chain, not a two-arrow fan.
  assert.match(app, /\{ chain: \[actorSeat, a, b\] \}/);
  assert.doesNotMatch(app, /\[\[actorSeat, a\], \[actorSeat, b\]\]/);
  // Segment geometry: legs reveal in order, fractions are
  // contiguous, and only the final leg carries the head.
  const helper = app.slice(app.indexOf("function arrowSpecSeats"),
    app.indexOf("function drawArrows"));
  const arrowSpecSegments = new Function(
    helper + "; return arrowSpecSegments;")();
  const centers = { 0: [0, 0], 1: [300, 0], 2: [300, 400] };
  const legs = arrowSpecSegments({ chain: [0, 1, 2] }, centers);
  assert.equal(legs.length, 2);
  assert.equal(legs[0].fromSeat, 0);
  assert.equal(legs[0].toSeat, 1);
  assert.equal(legs[1].fromSeat, 1);
  assert.equal(legs[1].toSeat, 2);
  assert.equal(legs[0].startFrac, 0);
  assert.equal(legs[0].endFrac, legs[1].startFrac);
  assert.equal(legs[1].endFrac, 1);
  assert.equal(legs[0].head, false);
  assert.equal(legs[1].head, true);
  // A plain pair stays one leg with a head.
  const pair = arrowSpecSegments([0, 2], centers);
  assert.equal(pair.length, 1);
  assert.equal(pair[0].head, true);
  assert.equal(pair[0].startFrac, 0);
  assert.equal(pair[0].endFrac, 1);
  // Borrowed Sword victim may be the caster: chain still works.
  const back = arrowSpecSegments({ chain: [0, 1, 0] }, centers);
  assert.equal(back.length, 2);
  assert.equal(back[1].toSeat, 0);
});

test("item 6: Entourage has no arrows; Influencing keeps fan and arrow", () => {
  const monarch = app.slice(app.indexOf("function onMonarchHelpEvent"),
    app.indexOf("function onBumperHarvestEvent"));
  assert.match(monarch, /event\.skillName !== "Entourage"/);
  const fallback = app.slice(app.indexOf("function maybeMonarchAsk"),
    app.indexOf("function finishMonarchAsk"));
  assert.match(fallback, /info\.skill !== "Entourage"/);
  const helper = app.slice(app.indexOf("function handleHelperCard"),
    app.indexOf("function startPlayedAction"));
  // Helper card flies to the centre with no arrow; the only arrow
  // is Liu Bei to the Attack target, queued after the flight.
  assert.match(helper, /appendCenterEntry\(entry, \[\]\)/);
  assert.ok(helper.indexOf("appendCenterEntry(entry, [])") <
    helper.indexOf("queueArrows([[monarchSeat, influencingTarget]])"));
  assert.doesNotMatch(helper, /\[\[helperSeat, monarchSeat\]\]/);
  assert.match(helper, /need === "Attack" && influencingTarget/);
});

test("item 9: hidden hand cards stay unnamed in the log", async () => {
  const game = await botGame();
  const actor = game.players[0];
  const target = game.players[1];

  // Assault: from whom, never which card.
  give(game, 1, "Peach");
  await game.takeCardFrom(actor, target, "assault", "Assault");
  let line = game.logLines[game.logLines.length - 1];
  assert.match(line, /takes a hand card from Zhang Fei\./);
  assert.doesNotMatch(line, /Peach/);

  // Steal from hand: same privacy.
  give(game, 1, "Dodge");
  await game.takeCardFrom(actor, target, "steal", "Steal");
  line = game.logLines[game.logLines.length - 1];
  assert.match(line, /takes a hand card from Zhang Fei\./);
  assert.doesNotMatch(line, /Dodge/);

  // Retaliation from hand: same privacy.
  give(game, 1, "Attack");
  await game.takeCardFrom(actor, target, "take", "Retaliation");
  line = game.logLines[game.logLines.length - 1];
  assert.match(line, /takes a hand card from Zhang Fei\./);
  assert.doesNotMatch(line, /Attack/);

  // Equipment and judgement cards are public and stay named.
  const weapon = buildDeck().find((c) => c.name === "Zhuge Crossbow");
  weapon.uid = "anim-weapon";
  target.equipment.weapon = weapon;
  game.finishTake(actor, target, weapon, "steal", "equipment");
  line = game.logLines[game.logLines.length - 1];
  assert.match(line, /takes Zhuge Crossbow/);
  target.equipment.weapon = null;

  const acedia = buildDeck().find((c) => c.name === "Acedia");
  acedia.uid = "anim-acedia";
  target.judgement.push(acedia);
  game.finishTake(actor, target, acedia, "steal", "judgement");
  line = game.logLines[game.logLines.length - 1];
  assert.match(line, /takes Acedia/);

  // A hand card discarded face up to the pile is public.
  const bridges = give(game, 1, "Negation");
  target.hand = target.hand.filter((c) => c.uid !== bridges.uid);
  game.finishTake(actor, target, bridges, "discard", "hand");
  line = game.logLines[game.logLines.length - 1];
  assert.match(line, /discards Negation/);
});
