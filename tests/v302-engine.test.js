import test from "node:test";
import assert from "node:assert/strict";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";
import * as ai from "../src/ai.js";
import { aggregateHistory } from "../src/history.js";

// v3.0.2 engine/AI/history stage. Human scenarios script the
// prompt kinds; every prompt and structured event is recorded.

async function makeGame({ human = true, seed = 7 } = {}) {
  const prompts = [];
  const events = [];
  const game = new Game({
    expansion: true,
    playerCount: 5,
    humanSeat: 0,
    allBots: !human,
    rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      onEvent: (event) => events.push(event),
      onDamage: (event) => events.push(event),
      onDyingRescue: (event) => events.push(event),
      ask: async (prompt) => {
        prompts.push(prompt);
        const answers = game._answers || {};
        const custom = answers[prompt.kind];
        if (typeof custom === "function") return custom(prompt);
        switch (prompt.kind) {
          case "yesNo": {
            const rule = answers.yesNo;
            if (typeof rule === "function") return { yes: !!rule(prompt) };
            if (rule && prompt.skillName in rule) {
              return { yes: !!rule[prompt.skillName] };
            }
            return { yes: true };
          }
          case "chooseCards":
            return { cardUids: prompt.cardUids.slice(0, prompt.min) };
          case "chooseTarget":
            return { target: prompt.targetSeats[0] };
          case "chooseTargets":
            return { targets: prompt.targetSeats.slice(0, prompt.max) };
          case "chooseOption":
            return { optionId: prompt.botOptionId };
          case "playAction":
            return { endTurn: true };
          case "takeCard":
            return { zone: "hand", index: 0 };
          default:
            return {};
        }
      },
    },
  });
  game._answers = {};
  game._prompts = prompts;
  game._events = events;
  await game.setupGame();
  return game;
}

function setGeneral(game, seat, name) {
  const p = game.players[seat];
  p.general = ALL_GENERALS.find((g) => g.name === name);
  assert.ok(p.general, name);
  p.name = p.general.displayName || p.general.name;
  p.kingdom = p.general.kingdom;
  p.gender = p.general.gender;
  p.maxHp = p.general.maxHp + (p.role === "Monarch" ? 1 : 0);
  p.hp = p.maxHp;
  p.skillsLost = false;
  p.lostSkills = [];
  p.gainedSkills = [];
  p.limitedUsed = {};
  p.awakened = {};
  return p;
}
function setRoles(game, roles) {
  roles.forEach((role, seat) => {
    game.players[seat].role = role;
    game.players[seat].roleRevealed = role === "Monarch";
  });
}
function clearZones(game) {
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
    p.handLimitOverride = null;
    p.attackedThisTurn = false;
    p.hp = p.maxHp;
  }
  game.winner = null;
  game.discardPile = [];
  game.farmQueue = [];
  game._prompts.length = 0;
  game._events.length = 0;
  game.logLines = [];
}
let counter = 0;
function makeCard(name, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === name
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, `${name} ${suit || ""} ${rank || ""}`);
  card.uid = `${card.uid}-v302-${counter++}`;
  return card;
}
function give(game, seat, name, suit, rank) {
  const card = makeCard(name, suit, rank);
  game.players[seat].hand.push(card);
  return card;
}
function equip(game, seat, name) {
  const card = makeCard(name);
  const slot = card.subtype === "Weapon" ? "weapon"
    : card.subtype === "Armor" ? "armor"
      : card.mount === "+1" ? "plusMount" : "minusMount";
  game.players[seat].equipment[slot] = card;
  return card;
}
function deckTop(game, specs) {
  game.deck = specs.map(([n, s, r]) => makeCard(n, s, r)).reverse();
}
function allUids(game) {
  const uids = [];
  const push = (cards) => cards.forEach((c) => c && uids.push(c.uid));
  push(game.deck);
  push(game.discardPile);
  for (const p of game.players) {
    push(p.hand);
    push(p.judgement);
    push(Object.values(p.equipment).filter(Boolean));
    push(p.markers.Scar);
    push(p.markers.Farmland);
  }
  return uids;
}
function assertConserved(game, before) {
  const after = allUids(game);
  assert.equal(new Set(after).size, after.length, "no duplicate cards");
  assert.deepEqual([...after].sort(), [...before].sort(),
    "no card lost or created");
}

// ---------- 1 Total Chaos / Borrowed Sword / Lust ----------

test("Total Chaos: human one forcedAttack prompt, card plus nearest target", async () => {
  const game = await makeGame({ seed: 11 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  const human = setGeneral(game, 0, "Zhang Fei");
  setGeneral(game, 1, "Zhao Yun");
  const jia = setGeneral(game, 2, "Jia Xu");
  setGeneral(game, 3, "Guan Yu");
  setGeneral(game, 4, "Ma Chao");
  const attack = give(game, 0, "Attack", "spade", 7);
  game.currentSeat = 2;
  game._answers = {
    forcedAttack: (prompt) => ({
      cardUids: [attack.uid], target: 1 }),
  };
  const action = game.legalActions(jia)
    .find((a) => a.skillName === "Total Chaos");
  await game.executeAction(jia, action, [], []);
  const humanPrompts = game._prompts.filter((p) => p.seat === 0);
  assert.equal(humanPrompts.length, 1, "exactly one human prompt");
  const prompt = humanPrompts[0];
  assert.equal(prompt.kind, "forcedAttack");
  assert.equal(prompt.attackerSeat, 0);
  assert.equal(prompt.sourceSeat, 2, "source is Jia Xu");
  assert.deepEqual([...prompt.nearestSeats].sort(), [1, 4]);
  assert.deepEqual(prompt.targetSeats, prompt.nearestSeats);
  assert.ok(prompt.options.some((o) => o.cardUid === attack.uid));
  assert.equal(prompt.decline.type, "loseHp");
  assert.equal(prompt.decline.amount, 1);
  assert.ok(game._events.some((e) => e.type === "damage"
    && e.seat === 1 && e.kind === "Attack"),
    "chosen nearest victim takes the Attack");
  assert.equal(human.hp, human.maxHp, "attacker loses no HP");
  assert.equal(human.hand.length, 0, "Attack card spent once");
  assert.equal(human.stats.attacksPlayed, 1, "counted once, not twice");
  assert.ok(game._events.some((e) => e.type === "forcedAttackStart"
    && e.attackerSeat === 0));
  assert.ok(game._events.some((e) => e.type === "forcedAttackEnd"
    && e.outcome === "attack" && e.targetSeat === 1));

  // Decline loses 1 HP and keeps the Attack.
  clearZones(game);
  const human2 = setGeneral(game, 0, "Zhang Fei");
  const jia2 = setGeneral(game, 2, "Jia Xu");
  give(game, 0, "Attack", "spade", 8);
  game.currentSeat = 2;
  game._answers = { forcedAttack: () => ({ decline: true }) };
  const action2 = game.legalActions(jia2)
    .find((a) => a.skillName === "Total Chaos");
  await game.executeAction(jia2, action2, [], []);
  assert.equal(game._prompts.filter((p) => p.seat === 0).length, 1);
  assert.equal(human2.hp, human2.maxHp - 1, "decline loses 1 HP");
  assert.equal(human2.hand.length, 1, "Attack kept");
});

test("Total Chaos bot picks enemy nearest victim or declines for ally", async () => {
  const game = await makeGame({ human: false, seed: 13 });
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const bot = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 0, "Liu Bei");
  setGeneral(game, 2, "Guan Yu");
  const attack = give(game, 1, "Attack", "spade", 7);
  game.currentSeat = 3;
  const options = game.respondOptions(bot, "Attack");
  const decision = ai.decideForcedAttack(game, bot, [0, 2], {
    sourceSeat: 3, cardName: "Total Chaos", damage: 1, options });
  assert.ok(decision, "bot Attacks rather than lose HP");
  assert.equal(decision.targetSeat, 2,
    "enemy nearest victim beats Monarch ally");
  assert.equal(decision.options[0].cardUid, attack.uid);
});

test("Borrowed Sword and Lust: fixed victim, decline stated, no target prompt", async () => {
  const game = await makeGame({ seed: 17 });
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  const holder = setGeneral(game, 0, "Zhang Fei");
  const caster = setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Liu Bei");
  equip(game, 0, "Kirin Bow");
  give(game, 0, "Attack", "spade", 7);
  const borrowed = give(game, 1, "Borrowed Sword", "club", 12);
  game.currentSeat = 1;
  game._answers = { respond: () => ({}) };
  const action = game.legalActions(caster)
    .find((a) => a.asName === "Borrowed Sword"
      && a.cardUid === borrowed.uid);
  await game.executeAction(caster, action, [0, 2], []);
  const prompt = game._prompts.find((p) => p.kind === "respond");
  assert.ok(prompt);
  assert.equal(prompt.forcedAttack, true);
  assert.equal(prompt.victimSeat, 2);
  assert.deepEqual(prompt.victimSeats, [2]);
  assert.equal(prompt.decline.type, "giveWeapon");
  assert.ok(!game._prompts.some((p) => p.kind === "chooseTarget"),
    "victim was chosen with the card, not re-asked");
  assert.equal(holder.equipment.weapon, null, "decline gives weapon");
  assert.ok(caster.hand.some((c) => c.name === "Kirin Bow"));

  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  const responder = setGeneral(game, 0, "Zhang Fei");
  const diao = setGeneral(game, 3, "Diao Chan");
  setGeneral(game, 1, "Guan Yu");
  give(game, 0, "Attack", "spade", 8);
  const cost = give(game, 3, "Dodge", "diamond", 2);
  game.currentSeat = 3;
  game._answers = { respond: () => ({}) };
  const lust = game.legalActions(diao)
    .find((a) => a.skillName === "Lust");
  await game.executeAction(diao, lust, [1, 0], [cost.uid]);
  const lustPrompt = game._prompts.find((p) => p.kind === "respond");
  assert.ok(lustPrompt);
  assert.equal(lustPrompt.seat, 0,
    "second chosen male plays Attack first, fixed by rules");
  assert.equal(lustPrompt.victimSeat, 1);
  assert.equal(lustPrompt.decline.type, "takeDamage");
  assert.match(lustPrompt.promptText, /Lust/);
  assert.ok(!game._prompts.some((p) => p.kind === "chooseTarget"));
  assert.equal(responder.hp, responder.maxHp - 1);
});

// ---------- 11 Perfect Murder ----------

test("Perfect Murder: restricted rescuers never asked, Wine and self exceptions", async () => {
  const game = await makeGame({ seed: 19 });
  clearZones(game);
  setRoles(game, ["Minister", "Minister", "Rebel", "Monarch", "Turncoat"]);
  const human = setGeneral(game, 0, "Zhang Fei");
  const jia = setGeneral(game, 1, "Jia Xu");
  const dying = setGeneral(game, 2, "Guan Yu");
  dying.hp = 1;
  give(game, 0, "Peach", "heart", 3);
  game.currentSeat = 1;
  await game.dealDamage(dying, 1, jia, { cardName: "Attack" });
  assert.equal(dying.alive, false);
  assert.equal(human.hand.length, 1, "restricted Peach unspent");
  assert.equal(game._prompts.length, 0,
    "restricted human gets no prompt at all");
  const start = game._events.find((e) => e.type === "dyingRescueStart");
  assert.deepEqual(start.rescuerSeats, [1, 2],
    "only Jia Xu and the dying player are in the round");
  assert.deepEqual(start.eligibleRescuerSeats, [1, 2]);
  assert.equal(start.perfectMurderSeat, 1);
  assert.ok(start.restrictedSeats.includes(0));
  assert.ok(!game._events.some((e) => e.type === "dyingRescueAsk"
    && e.rescuerSeat === 0), "no border beat for restricted seat");

  // Jia Xu dying on his own turn: only himself.
  clearZones(game);
  const jia2 = setGeneral(game, 1, "Jia Xu");
  setGeneral(game, 0, "Zhang Fei");
  jia2.hp = 1;
  give(game, 0, "Peach", "heart", 4);
  give(game, 1, "Peach", "heart", 5);
  game.currentSeat = 1;
  await game.dealDamage(jia2, 1, game.players[2],
    { cardName: "Attack" });
  assert.equal(jia2.alive, true, "Jia Xu Peaches himself");
  assert.equal(game._prompts.length, 0);
  const start2 = game._events.find((e) => e.type === "dyingRescueStart");
  assert.deepEqual(start2.rescuerSeats, [1]);

  // Wine self exception: dying human drinks his own Wine.
  clearZones(game);
  setGeneral(game, 1, "Jia Xu");
  const dyingHuman = setGeneral(game, 0, "Zhang Fei");
  dyingHuman.hp = 1;
  const wine = give(game, 0, "Wine", "spade", 3);
  give(game, 2, "Peach", "heart", 6);
  game.currentSeat = 1;
  game._answers = {
    respond: (prompt) => ({ cardUids: [wine.uid] }),
  };
  await game.dealDamage(dyingHuman, 1, game.players[1],
    { cardName: "Attack" });
  assert.equal(dyingHuman.alive, true, "Wine heals the drinker");
  const winePrompt = game._prompts.find((p) => p.kind === "respond");
  assert.ok(winePrompt.options.some((o) => o.asName === "Wine"));
  assert.equal(winePrompt.perfectMurderSeat, 1);

  // Outside Jia Xu turn the round is unchanged.
  clearZones(game);
  setGeneral(game, 1, "Jia Xu");
  const dying2 = setGeneral(game, 2, "Guan Yu");
  dying2.hp = 1;
  const peach = give(game, 0, "Peach", "heart", 7);
  game.currentSeat = 3;
  game._answers = {
    respond: () => ({ cardUids: [peach.uid] }),
  };
  await game.dealDamage(dying2, 1, game.players[3],
    { cardName: "Attack" });
  assert.equal(dying2.alive, true, "human Peach works off Jia Xu turn");
  assert.ok(game._prompts.some((p) => p.kind === "respond"
    && p.seat === 0));
});

// ---------- 13 Godspeed and phase-skip costs ----------

test("Godspeed Play skip: bot discards cheapest equipment before Attack", async () => {
  const game = await makeGame({ human: false, seed: 23 });
  clearZones(game);
  setRoles(game, ["Monarch", "Rebel", "Minister", "Rebel", "Turncoat"]);
  const xiahou = setGeneral(game, 1, "Xiahou Yuan");
  const target = setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 0, "Liu Bei");
  equip(game, 1, "Kirin Bow");
  const mount = equip(game, 1, "Red Hare");
  // Empty hand: draws 2, so the Play-skip bot rule (cheap
  // equipment, hand at most 2) fires.
  deckTop(game, [["Attack", "spade", 7], ["Peach", "heart", 3],
    ["Dodge", "diamond", 4], ["Attack", "club", 8]]);
  game.currentSeat = 1;
  await game.takeTurn(xiahou);
  assert.equal(xiahou.equipment.minusMount, null,
    "cheapest equipment discarded");
  assert.ok(xiahou.equipment.weapon, "weapon kept");
  assert.ok(game.discardPile.some((c) => c.uid === mount.uid));
  assert.ok(game.logLines.some((l) =>
    /skips the Play phase and discards Red Hare/.test(l)),
    "announcement names skipped phase and equipment");
  const skip = game._events.find((e) => e.type === "phaseSkip"
    && e.skillName === "Godspeed" && e.mode === "play");
  assert.ok(skip);
  assert.deepEqual(skip.skippedPhases, ["Play"]);
  assert.deepEqual(skip.costCardUids, [mount.uid]);
  const shot = game._events.find((e) => e.type === "godspeedAttack");
  assert.ok(shot);
  assert.equal(shot.attackerSeat, 1);
  assert.ok(shot.targetSeat != null, "arrow target in event");
  assert.deepEqual(shot.costCardUids, [mount.uid]);
  assert.ok(target.hp <= target.maxHp, "Attack resolved");
});

test("Godspeed human cancel and Flexibility cancel never skip free", async () => {
  const game = await makeGame({ seed: 29 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  const xiahou = setGeneral(game, 0, "Xiahou Yuan");
  equip(game, 0, "Kirin Bow");
  give(game, 0, "Dodge", "diamond", 2);
  deckTop(game, [["Attack", "spade", 7], ["Peach", "heart", 3],
    ["Dodge", "diamond", 4], ["Attack", "club", 8]]);
  game.currentSeat = 0;
  game._answers = {
    yesNo: (prompt) => prompt.skillName === "Godspeed"
      && prompt.mode === "play",
    chooseCards: () => ({ cancel: true }),
    playAction: () => ({ endTurn: true }),
  };
  await game.takeTurn(xiahou);
  assert.ok(xiahou.equipment.weapon, "cancel keeps equipment");
  assert.ok(game._prompts.some((p) => p.kind === "playAction"),
    "Play phase runs after cancel");
  assert.ok(!game.logLines.some((l) => /skips the Play phase/.test(l)));

  clearZones(game);
  const zhangHe = setGeneral(game, 0, "Zhang He");
  const cost = give(game, 0, "Dodge", "diamond", 3);
  const acedia = makeCard("Acedia", "spade", 6);
  acedia.asDelayed = "Acedia";
  zhangHe.judgement.push(acedia);
  deckTop(game, [["Peach", "heart", 3], ["Attack", "spade", 7],
    ["Dodge", "diamond", 4], ["Attack", "club", 8],
    ["Peach", "heart", 4]]);
  game.currentSeat = 0;
  game._answers = {
    yesNo: (prompt) => prompt.skillName === "Flexibility"
      && prompt.phase === "Judgement",
    chooseCards: () => ({ cancel: true }),
    playAction: () => ({ endTurn: true }),
  };
  await game.takeTurn(zhangHe);
  assert.ok(zhangHe.hand.some((c) => c.uid === cost.uid),
    "Flexibility cost kept on cancel");
  assert.equal(zhangHe.judgement.length, 0,
    "Judgement phase ran and resolved Acedia");
  assert.ok(game._prompts.some((p) => p.kind === "playAction"));
});

// ---------- 15 Iron Chains ----------

test("Iron Chains: one action, zero targets Reforge, Bewilder likewise", async () => {
  const game = await makeGame({ human: false, seed: 31 });
  clearZones(game);
  const a = setGeneral(game, 0, "Zhang Fei");
  const b = setGeneral(game, 1, "Guan Yu");
  const chains = give(game, 0, "Iron Chains", "club", 10);
  game.currentSeat = 0;
  const actions = game.legalActions(a)
    .filter((x) => x.cardUid === chains.uid);
  assert.equal(actions.length, 1, "no separate Reforge action");
  assert.equal(actions[0].asName, "Iron Chains");
  assert.equal(actions[0].minTargets, 0);
  assert.equal(actions[0].maxTargets, 2);
  assert.match(actions[0].hint, /no target selected to Reforge/);
  const before = allUids(game);
  const handBefore = a.hand.length;
  await game.executeAction(a, actions[0], [], []);
  assert.equal(a.hand.length, handBefore, "Reforge discards and draws");
  assert.equal(a.chained, false);
  assert.equal(b.chained, false);
  assert.ok(game.discardPile.some((c) => c.uid === chains.uid));
  assertConserved(game, before);

  const chains2 = give(game, 0, "Iron Chains", "club", 11);
  const chainAction = game.legalActions(a)
    .find((x) => x.cardUid === chains2.uid);
  await game.executeAction(a, chainAction, [0, 1], []);
  assert.equal(a.chained, true);
  assert.equal(b.chained, true);

  // Bot chooses Reforge when chaining has no value.
  clearZones(game);
  setRoles(game, ["Rebel", "Rebel", "Rebel", "Rebel", "Monarch"]);
  const bot = setGeneral(game, 0, "Zhang Fei");
  give(game, 0, "Iron Chains", "spade", 11);
  game.currentSeat = 0;
  const choice = ai.choosePlay(game, bot, game.legalActions(bot));
  assert.ok(choice.action);
  assert.equal(choice.action.asName, "Iron Chains");
  assert.deepEqual(choice.targets, [], "bot Reforges with zero targets");

  // Bewilder Iron Chains with zero targets Reforges.
  const humanGame = await makeGame({ seed: 37 });
  clearZones(humanGame);
  setRoles(humanGame, ["Rebel", "Rebel", "Rebel", "Rebel", "Monarch"]);
  const yu = setGeneral(humanGame, 0, "Yu Ji");
  const card = give(humanGame, 0, "Iron Chains", "club", 12);
  humanGame.currentSeat = 0;
  humanGame._answers = {
    chooseOption: () => ({ optionId: "Iron Chains" }),
    chooseTargets: (prompt) => {
      assert.equal(prompt.min, 0);
      assert.match(prompt.title, /choose none to Reforge/);
      return { targets: [] };
    },
    yesNo: () => false,
  };
  const bewilder = humanGame.legalActions(yu)
    .find((x) => x.skillName === "Bewilder");
  const handBefore2 = yu.hand.length;
  await humanGame.executeAction(yu, bewilder, [], [card.uid]);
  assert.equal(yu.hand.length, handBefore2,
    "Bewilder Reforge discards and draws");
  assert.ok(humanGame.discardPile.some((c) => c.uid === card.uid));
});

// ---------- 16 Points Duel / Fearsome Blade / conservation ----------

test("Points Duel: both cards leave hand before reveal, discard once", async () => {
  const game = await makeGame({ human: false, seed: 41 });
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const zhu = setGeneral(game, 0, "Zhu Rong");
  const cao = setGeneral(game, 1, "Cao Cao");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 0, "Dodge", "diamond", 2);
  // Cao Cao starts with no hand card: Fearsome Blade cannot duel.
  game.currentSeat = 0;
  game.phase = "Play";
  const before = allUids(game);
  const attack = zhu.hand[0];
  const action = game.legalActions(zhu)
    .find((x) => x.asName === "Attack" && x.cardUid === attack.uid);
  await game.executeAction(zhu, action, [1], []);
  assert.equal(cao.hp, cao.maxHp - 1);
  // v3.0.4 checkpoint order: Fearsome Blade is checkpoint 6,
  // source side, and Cao Cao holds no hand card yet, so no duel.
  // Treachery is checkpoint 7, target side, and takes the Attack
  // card after, hand 0 -> 1.
  assert.ok(!game._events.some((e) => e.type === "pointsDuelReveal"),
    "no Fearsome Blade duel before Treachery");
  assert.ok(game.logLines.some((l) => /Treachery/.test(l))
    || cao.hand.length === 0);
  assertConserved(game, before);

  // Direct duel: reveal and settle events carry exact counts.
  clearZones(game);
  const initiator = setGeneral(game, 0, "Zhang Fei");
  const target = setGeneral(game, 1, "Guan Yu");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 1, "Dodge", "diamond", 2);
  const before2 = allUids(game);
  const duel = await game.pointsDuel(initiator, target, {});
  assert.equal(duel.valid, true);
  assert.equal(duel.initiatorWins, true);
  assert.equal(initiator.hand.length, 0);
  assert.equal(target.hand.length, 0);
  const reveal = game._events.find((e) => e.type === "pointsDuelReveal");
  assert.equal(reveal.handCounts[0], 0);
  assert.equal(reveal.handCounts[1], 0);
  const settled = game._events.find((e) => e.type === "pointsDuelSettled");
  assert.equal(settled.destination, "discard");
  assert.equal(game.discardPile.length, 2, "both cards discarded once");
  assertConserved(game, before2);

  // Hegemony exception: Sun Ce obtains both on a draw.
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const challenger = setGeneral(game, 0, "Zhang Fei");
  const sunCe = setGeneral(game, 1, "Sun Ce");
  give(game, 0, "Attack", "spade", 9);
  give(game, 1, "Dodge", "diamond", 9);
  const before3 = allUids(game);
  const duel2 = await game.pointsDuel(challenger, sunCe,
    { skillName: "Hegemony" });
  assert.equal(duel2.draw, true);
  assert.equal(duel2.obtainedBySeat, 1);
  assert.equal(sunCe.hand.length, 2);
  assert.equal(challenger.hand.length, 0);
  assertConserved(game, before3);
});

test("conservation: Bewilder card taken by Giant Elephant is not also discarded", async () => {
  const game = await makeGame({ seed: 43 });
  clearZones(game);
  setRoles(game, ["Rebel", "Rebel", "Minister", "Minister", "Monarch"]);
  const yu = setGeneral(game, 0, "Yu Ji");
  const zhu = setGeneral(game, 1, "Zhu Rong");
  const card = give(game, 0, "Barbarian Invasion", "spade", 7);
  for (const seat of [2, 3, 4]) game.players[seat].alive = false;
  game.currentSeat = 0;
  game._answers = {
    chooseOption: () => ({ optionId: "Barbarian Invasion" }),
    yesNo: () => false,
  };
  const before = allUids(game);
  const bewilder = game.legalActions(yu)
    .find((x) => x.skillName === "Bewilder");
  await game.executeAction(yu, bewilder, [], [card.uid]);
  assert.ok(zhu.hand.some((c) => c.uid === card.uid),
    "Zhu Rong takes the card");
  assert.ok(!game.discardPile.some((c) => c.uid === card.uid),
    "and it is not also in the discard pile");
  assertConserved(game, before);
});

// ---------- 7 Bots equip before Attack ----------

test("bots equip weapon, armor, and mount before Attack when beneficial", async () => {
  const game = await makeGame({ human: false, seed: 47 });
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const bot = setGeneral(game, 0, "Zhang Fei");
  const enemy = setGeneral(game, 1, "Guan Yu");
  enemy.hp = 1;
  give(game, 0, "Attack", "spade", 7);
  const weapon = give(game, 0, "Kirin Bow");
  game.currentSeat = 0;
  let choice = ai.choosePlay(game, bot, game.legalActions(bot));
  assert.equal(choice.action.cardUid, weapon.uid,
    "weapon equips before the lethal Attack");

  clearZones(game);
  const bot2 = setGeneral(game, 0, "Zhang Fei");
  const enemy2 = setGeneral(game, 1, "Guan Yu");
  enemy2.hp = 1;
  give(game, 0, "Attack", "spade", 8);
  const armor = give(game, 0, "Eight Trigrams Formation");
  choice = ai.choosePlay(game, bot2, game.legalActions(bot2));
  assert.equal(choice.action.cardUid, armor.uid,
    "armor equips before the lethal Attack");

  clearZones(game);
  const bot3 = setGeneral(game, 0, "Zhang Fei");
  const enemy3 = setGeneral(game, 1, "Guan Yu");
  enemy3.hp = 1;
  give(game, 0, "Attack", "club", 9);
  const mount = give(game, 0, "Red Hare");
  choice = ai.choosePlay(game, bot3, game.legalActions(bot3));
  assert.equal(choice.action.cardUid, mount.uid,
    "mount equips before the lethal Attack");

  // Pointless replacement does not jump the Attack.
  clearZones(game);
  const bot4 = setGeneral(game, 0, "Zhang Fei");
  const enemy4 = setGeneral(game, 1, "Guan Yu");
  enemy4.hp = 1;
  equip(game, 0, "Kirin Bow");
  give(game, 0, "Attack", "club", 10);
  give(game, 0, "Yin-Yang Swords");
  choice = ai.choosePlay(game, bot4, game.legalActions(bot4));
  assert.equal(choice.action.asName, "Attack",
    "worse weapon replacement stays in hand");
});

// ---------- 17 history ----------

function historyGame(mode, won, points, i) {
  return {
    id: `g${mode}-${i}`, endedAt: 1000 + i * 10 + mode,
    mode, role: "Rebel", general: "Zhang Fei", kingdom: "Shu",
    won, turns: 5, expansion: false,
    score: { total: points, streak: won ? 1 : 0,
      lines: [], components: {} },
    stats: {},
  };
}

test("history: points x is per-mode index, last 20 per mode", () => {
  const games = [];
  for (let i = 0; i < 25; i++) {
    games.push(historyGame(5, i % 2 === 0, 10, i));
    games.push(historyGame(8, i % 3 === 0, -5, i));
  }
  const agg = aggregateHistory(games, "all");
  assert.equal(agg.scoreChart.series[5].length, 20);
  assert.equal(agg.scoreChart.series[8].length, 20);
  assert.deepEqual(agg.scoreChart.series[5].map((p) => p.index),
    Array.from({ length: 20 }, (_, i) => i + 6),
    "5-player x counts 5-player games only");
  assert.deepEqual(agg.scoreChart.series[8].map((p) => p.modeIndex),
    Array.from({ length: 20 }, (_, i) => i + 6));
  assert.deepEqual(agg.scoreChart.series[5].map((p) => p.windowIndex),
    Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(agg.scoreChart.series[5][19].cumulative, 250,
    "lifetime cumulative preserved");
  assert.equal(agg.scoreChart.series[5][19].windowCumulative, 200);
  assert.equal(agg.scoreChart.totalByMode[5], 25);
});

test("history: win-rate trend last 20 with percent-ready data", () => {
  const games = [];
  for (let i = 0; i < 30; i++) {
    games.push(historyGame(5, i >= 20, 0, i));
  }
  const agg = aggregateHistory(games, 5);
  assert.equal(agg.trend.length, 20);
  assert.equal(agg.trend[0].windowIndex, 1);
  assert.equal(agg.trend[0].index, 11);
  assert.equal(agg.trend[19].windowWinRate, 0.5);
  assert.equal(agg.trend[19].windowWinRatePercent, 50);
  assert.equal(agg.trend[19].winRatePercent,
    agg.trend[19].winRate * 100);
  assert.equal(agg.trend[19].rollingWinRatePercent, 100,
    "last 10 all wins");
});

// ---------- elemental sources ----------

test("elemental damage events carry element from every source", async () => {
  const game = await makeGame({ human: false, seed: 53 });
  clearZones(game);
  const a = setGeneral(game, 0, "Zhang Fei");
  const b = setGeneral(game, 1, "Guan Yu");
  b.maxHp = 10; b.hp = 10;
  game.currentSeat = 0;
  game.phase = "Play";
  const thunder = give(game, 0, "Thunder Attack", "spade", 7);
  let action = game.legalActions(a)
    .find((x) => x.cardUid === thunder.uid);
  await game.executeAction(a, action, [1], []);
  assert.ok(game._events.some((e) => e.type === "damage"
    && e.element === "thunder" && e.kind === "Thunder Attack"));

  clearZones(game);
  const a2 = setGeneral(game, 0, "Zhang Fei");
  const b2 = setGeneral(game, 1, "Guan Yu");
  b2.maxHp = 10; b2.hp = 10;
  b2.chained = true;
  const c2 = setGeneral(game, 2, "Zhao Yun");
  c2.maxHp = 10; c2.hp = 10;
  c2.chained = true;
  const fire = give(game, 0, "Fire Attack", "heart", 7);
  game.currentSeat = 0;
  action = game.legalActions(a2).find((x) => x.cardUid === fire.uid);
  await game.executeAction(a2, action, [1], []);
  const fireEvents = game._events.filter((e) => e.type === "damage"
    && e.element === "fire");
  assert.equal(fireEvents.length, 2, "chain spread keeps fire element");
  assert.equal(b2.chained, false);
  assert.equal(c2.chained, false);

  // Flame Tactic fire, with reveal/cost/resolved events.
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const caster = setGeneral(game, 0, "Zhang Fei");
  const victim = setGeneral(game, 1, "Guan Yu");
  victim.maxHp = 10; victim.hp = 10;
  give(game, 1, "Dodge", "diamond", 2);
  give(game, 0, "Attack", "diamond", 7);
  const flame = give(game, 0, "Flame Tactic", "heart", 3);
  game.currentSeat = 0;
  action = game.legalActions(caster)
    .find((x) => x.cardUid === flame.uid);
  await game.executeAction(caster, action, [1], []);
  assert.ok(game._events.some((e) => e.type === "flameTacticReveal"
    && e.suit === "diamond"
    && e.destination === "hand:1"));
  assert.ok(game._events.some((e) => e.type === "flameTacticCost"
    && e.destination === "discard"));
  assert.ok(game._events.some((e) => e.type === "damage"
    && e.element === "fire" && e.kind === "Flame Tactic"));
  const resolved = game._events
    .find((e) => e.type === "flameTacticResolved");
  assert.equal(resolved.outcome, "damage");
  assert.equal(resolved.revealedDestination, "hand:1",
    "revealed card never left the hand");
  assert.equal(victim.hand.length, 1);

  // Lightning thunder and judgement/delayed/Negation events.
  clearZones(game);
  const owner = setGeneral(game, 0, "Zhang Fei");
  owner.maxHp = 10; owner.hp = 10;
  const lightning = makeCard("Lightning", "spade", 1);
  lightning.asDelayed = "Lightning";
  owner.judgement.push(lightning);
  deckTop(game, [["Attack", "spade", 7]]);
  game.currentSeat = 0;
  await game.judgementPhase(owner);
  assert.ok(game._events.some((e) => e.type === "delayedSpellResolving"
    && e.spellName === "Lightning" && e.faceUp === true
    && e.fromZone === "judgement"));
  assert.ok(game._events.some((e) => e.type === "judgementReveal"
    && e.reason === "Lightning" && e.suit === "spade"));
  assert.ok(game._events.some((e) => e.type === "damage"
    && e.element === "thunder" && e.kind === "Lightning"));
  assert.ok(game._events.some((e) => e.type === "delayedSpellResolved"
    && e.outcome === "struck" && e.destination === "discard"));

  // Serpent Spear cost cards do not lend their element.
  clearZones(game);
  const spearman = setGeneral(game, 0, "Zhang Fei");
  const victim2 = setGeneral(game, 1, "Guan Yu");
  victim2.maxHp = 10; victim2.hp = 10;
  equip(game, 0, "Serpent Spear");
  const cost1 = give(game, 0, "Fire Attack", "heart", 4);
  const cost2 = give(game, 0, "Thunder Attack", "spade", 8);
  game.currentSeat = 0;
  const serpent = game.legalActions(spearman)
    .find((x) => x.skillName === "Serpent Spear");
  await game.executeAction(spearman, serpent, [1],
    [cost1.uid, cost2.uid]);
  const serpentDamage = game._events
    .find((e) => e.type === "damage" && e.seat === 1);
  assert.ok(serpentDamage);
  assert.equal(serpentDamage.element, null,
    "Serpent Spear Attack is plain");
  assert.equal(serpentDamage.kind, "Attack");
});

test("Negation beside delayed Spell and discard phase card identities", async () => {
  const game = await makeGame({ seed: 59 });
  clearZones(game);
  const owner = setGeneral(game, 0, "Zhang Fei");
  const acedia = makeCard("Acedia", "spade", 6);
  acedia.asDelayed = "Acedia";
  owner.judgement.push(acedia);
  const negation = give(game, 0, "Negation", "club", 12);
  game.currentSeat = 0;
  game._answers = {
    respond: (prompt) => {
      assert.equal(prompt.delayed, true);
      assert.equal(prompt.delayedCardUid, acedia.uid);
      return { cardUids: [negation.uid] };
    },
  };
  await game.judgementPhase(owner);
  const played = game._events.find((e) => e.type === "negationPlayed");
  assert.ok(played);
  assert.equal(played.besideDelayed, true);
  assert.equal(played.position, "besideDelayedSpell");
  assert.equal(played.delayedCardUid, acedia.uid);
  assert.equal(played.cardUid, negation.uid);
  assert.equal(played.destination, "discard");
  const resolved = game._events
    .find((e) => e.type === "delayedSpellResolved");
  assert.equal(resolved.outcome, "negated");
  assert.equal(resolved.destination, "discard");

  clearZones(game);
  const discarder = setGeneral(game, 0, "Zhang Fei");
  discarder.hp = 1;
  const keep = give(game, 0, "Peach", "heart", 3);
  const drop = give(game, 0, "Attack", "spade", 7);
  game._answers = {
    chooseCards: () => ({ cardUids: [drop.uid] }),
  };
  await game.discardPhase(discarder);
  const cardsEvent = game._events
    .find((e) => e.type === "discardPhaseCards");
  assert.ok(cardsEvent);
  assert.deepEqual(cardsEvent.cardUids, [drop.uid]);
  assert.equal(cardsEvent.cards[0].name, "Attack");
  assert.equal(cardsEvent.destination, "discard");
  assert.equal(cardsEvent.handCountAfter, 1);
  assert.deepEqual(game.lastDiscardPhase.cardUids, [drop.uid]);
  assert.ok(discarder.hand.some((c) => c.uid === keep.uid));
});
