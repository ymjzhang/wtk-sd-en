import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";
import * as ai from "../src/ai.js";

// v3.0.4 Jason rulings: Feathered Fan forced Attacks, optional
// Influencing, hidden Bewilder Reforge, Second Wind timing,
// Xiao Qiao corrections, Negation and Points Duel beats, face-up
// discard costs, bot disruption before Attack.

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
      onDamage: (event) => events.push(event),
      onDyingRescue: (event) => events.push(event),
      onDiscardCost: (event) => events.push(event),
      onNegation: (event) => events.push(event),
      onPointsDuel: (event) => events.push(event),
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
  card.uid = `${card.uid}-v303-${counter++}`;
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

test("Feathered Fan converts a Borrowed Sword Attack to Fire", async () => {
  const game = await makeGame({ seed: 21 });
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  const holder = setGeneral(game, 0, "Zhang Fei");
  const caster = setGeneral(game, 1, "Guan Yu");
  const victim = setGeneral(game, 2, "Sun Quan");
  setGeneral(game, 3, "Ma Chao");
  setGeneral(game, 4, "Zhao Yun");
  equip(game, 0, "Feathered Fan");
  equip(game, 2, "Rattan Armor");
  const attack = give(game, 0, "Attack", "spade", 7);
  const borrowed = give(game, 1, "Borrowed Sword", "club", 12);
  game.currentSeat = 1;
  game._answers = {
    respond: (prompt) => {
      assert.ok(prompt.options.some((o) => o.featheredFan
        && o.asName === "Fire Attack"), "Fan variant offered");
      return { cardUids: [attack.uid], asName: "Fire Attack" };
    },
  };
  const action = game.legalActions(caster)
    .find((a) => a.cardUid === borrowed.uid);
  assert.ok(action);
  await game.executeAction(caster, action, [0, 2], []);
  assert.equal(victim.hp, victim.maxHp - 2,
    "fire into Rattan Armor deals 2");
  assert.ok(game.logLines.some((line) =>
    /as Fire Attack \(Feathered Fan\)/.test(line)));
  assert.equal(holder.hand.length, 0);
});

test("Feathered Fan converts a Total Chaos Attack; Duel offers no variant", async () => {
  const game = await makeGame({ seed: 23 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  setGeneral(game, 0, "Zhang Fei");
  const victim = setGeneral(game, 1, "Zhao Yun");
  const jia = setGeneral(game, 2, "Jia Xu");
  setGeneral(game, 3, "Guan Yu");
  setGeneral(game, 4, "Ma Chao");
  equip(game, 0, "Feathered Fan");
  equip(game, 1, "Rattan Armor");
  const attack = give(game, 0, "Attack", "spade", 8);
  game.currentSeat = 2;
  game._answers = {
    forcedAttack: (prompt) => {
      assert.ok(prompt.options.some((o) => o.featheredFan));
      return { cardUids: [attack.uid], target: 1,
        asName: "Fire Attack" };
    },
  };
  const action = game.legalActions(jia)
    .find((a) => a.skillName === "Total Chaos");
  await game.executeAction(jia, action, [], []);
  assert.ok(game.logLines.some((line) =>
    /takes 2 fire damage/.test(line)),
    "fire into Rattan Armor deals 2, before his own Total Chaos loss");
  const plain = give(game, 0, "Attack", "club", 9);
  const duelOptions = game.respondOptions(game.players[0], "Attack",
    { cardName: "Duel" });
  assert.ok(!duelOptions.some((o) => o.featheredFan),
    "Duel Attack response is not an Attack use");
  assert.ok(duelOptions.some((o) => o.cardUid === plain.uid));
});

test("Influencing is optional in Total Chaos and failure returns the choice", async () => {
  const game = await makeGame({ seed: 29 });
  clearZones(game);
  setRoles(game, ["Monarch", "Rebel", "Rebel", "Rebel", "Turncoat"]);
  const liu = setGeneral(game, 0, "Liu Bei");
  const victim = setGeneral(game, 1, "Zhao Yun");
  const jia = setGeneral(game, 3, "Jia Xu");
  const helper = setGeneral(game, 2, "Guan Yu");
  setGeneral(game, 4, "Ma Chao");
  give(game, 2, "Attack", "spade", 7);
  const attack = give(game, 0, "Attack", "heart", 10);
  game.currentSeat = 3;
  let asks = 0;
  game._answers = {
    forcedAttack: (prompt) => {
      asks += 1;
      assert.equal(prompt.canAskHelpers, asks === 1);
      if (asks === 1) return { asName: "Influencing", target: 1 };
      return { cardUids: [attack.uid], target: 1 };
    },
  };
  const action = game.legalActions(jia)
    .find((a) => a.skillName === "Total Chaos");
  await game.executeAction(jia, action, [], []);
  assert.equal(asks, 2, "nobody helping re-prompts Liu Bei");
  assert.ok(game.logLines.some((line) =>
    /takes 1 damage from Liu Bei/.test(line)),
    "personal Attack still lands");
  assert.equal(liu.hp, liu.maxHp, "no decline HP loss");
  assert.equal(helper.hand.length, 1, "helper kept the Attack");
});

test("Bewilder Iron Chains Reforge hides the physical card", async () => {
  const game = await makeGame({ human: false, seed: 31 });
  clearZones(game);
  const yu = setGeneral(game, 0, "Yu Ji");
  const card = give(game, 0, "Peach", "heart", 3);
  game.bewilderState = { faceDown: true, named: "Iron Chains" };
  game.removeFromHand(yu, [card]);
  const handBefore = yu.hand.length;
  await game.resolveBewilderCard(yu, card, "Iron Chains", []);
  assert.equal(yu.hand.length, handBefore + 1, "reforge draws");
  const top = game.discardPile[game.discardPile.length - 1];
  assert.equal(top.uid, card.uid);
  assert.equal(top.faceDownDiscard, true, "face down in the pile");
  assert.ok(game.logLines.some((line) =>
    /reforges a face-down card and draws a card \(Bewilder\)/.test(line)));
  assert.ok(!game.logLines.some((line) =>
    /Peach/.test(line) && /reforges/.test(line)),
    "log never names the card");
});

test("Second Wind: Lu Xun Something from Nothing ends with three", async () => {
  const game = await makeGame({ human: false, seed: 37 });
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const lu = setGeneral(game, 1, "Lu Xun");
  setGeneral(game, 0, "Sun Quan");
  const spell = give(game, 1, "Something from Nothing", "heart", 11);
  game.currentSeat = 1;
  const action = game.legalActions(lu)
    .find((a) => a.cardUid === spell.uid);
  await game.executeAction(lu, action, [], []);
  assert.equal(lu.hand.length, 3,
    "Second Wind draw, then the Spell draws two");
  const secondWindAt = game.logLines.findIndex((line) =>
    /Second Wind/.test(line));
  assert.ok(secondWindAt >= 0);
});

test("Second Wind triggers on the Points Duel pick, both seats", async () => {
  const game = await makeGame({ human: false, seed: 41 });
  clearZones(game);
  const lu = setGeneral(game, 1, "Lu Xun");
  const other = setGeneral(game, 2, "Guan Yu");
  give(game, 1, "Peach", "heart").rank = 13;
  give(game, 2, "Attack", "club").rank = 12;
  give(game, 2, "Dodge", "diamond", 2);
  const result = await game.pointsDuel(lu, other,
    { skillName: "Tiger against Wolf" });
  assert.equal(result.winnerSeat, 1);
  assert.equal(lu.hand.length, 1,
    "last card picked, Second Wind card remains");
  assert.ok(game.logLines.some((line) => /Second Wind/.test(line)));
  const picks = game._events.filter((e) => e.type === "pointsDuelPick");
  assert.deepEqual(picks.map((e) => e.pickOrder), [1, 2]);
  assert.ok(picks.every((e) => !("card" in e) && !("cardUid" in e)),
    "pick beats leak no card");
  const revealAt = game._events.findIndex(
    (e) => e.type === "pointsDuelReveal");
  assert.ok(game._events.indexOf(picks[1]) < revealAt,
    "second picker beat lands before the reveal");
});

test("Flame Tactic: Xiao Qiao revealed spade counts as heart", async () => {
  const game = await makeGame({ seed: 43 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const caster = setGeneral(game, 0, "Zhou Yu");
  const xiao = setGeneral(game, 1, "Xiao Qiao");
  setGeneral(game, 2, "Sun Quan");
  setGeneral(game, 3, "Ma Chao");
  setGeneral(game, 4, "Zhao Yun");
  const flame = give(game, 0, "Flame Tactic", "heart", 2);
  const heartCost = give(game, 0, "Peach", "heart", 5);
  give(game, 0, "Attack", "spade", 9);
  give(game, 1, "Attack", "spade", 7);
  game.currentSeat = 0;
  game._answers = {
    yesNo: () => ({ yes: true }),
    chooseCards: (prompt) => {
      if (/Discard a heart/.test(prompt.title)) {
        assert.deepEqual(prompt.cardUids, [heartCost.uid],
          "only a heart matches the revealed spade");
        return { cardUids: [heartCost.uid] };
      }
      return { cardUids: prompt.cardUids.slice(0, prompt.min) };
    },
  };
  const action = game.legalActions(caster)
    .find((a) => a.cardUid === flame.uid);
  await game.executeAction(caster, action, [1], []);
  assert.ok(game.logLines.some((line) =>
    /counts as heart \(Flame Tactic, Rosy Cheeks\)/.test(line)));
  assert.ok(game.discardPile.some((c) => c.uid === heartCost.uid));
  assert.ok(xiao.hp <= xiao.maxHp);
});

test("Flame Tactic: Xiao Qiao casting cannot match a spade reveal", async () => {
  const game = await makeGame({ human: false, seed: 47 });
  clearZones(game);
  const xiao = setGeneral(game, 0, "Xiao Qiao");
  const target = setGeneral(game, 1, "Guan Yu");
  const flame = give(game, 0, "Flame Tactic", "heart", 3);
  give(game, 0, "Attack", "spade", 7);
  give(game, 0, "Attack", "spade", 9);
  give(game, 1, "Attack", "spade", 9);
  game.currentSeat = 0;
  const action = game.legalActions(xiao)
    .find((a) => a.cardUid === flame.uid);
  await game.executeAction(xiao, action, [1], []);
  assert.equal(target.hp, target.maxHp,
    "her spades are hearts, so no spade cost exists");
});

test("Heavenly Scent: Rattan target adds fire, chained target spreads", async () => {
  const game = await makeGame({ human: false, seed: 53 });
  clearZones(game);
  const attacker = setGeneral(game, 0, "Zhou Yu");
  const xiao = setGeneral(game, 1, "Xiao Qiao");
  const rattan = setGeneral(game, 2, "Guan Yu");
  equip(game, 2, "Rattan Armor");
  await game.transferDamage(xiao, 1, attacker,
    { cardName: "Flame Tactic", element: "fire" }, rattan);
  assert.equal(rattan.hp, rattan.maxHp - 2,
    "fire preserved, Rattan adds 1 at the new target");
  assert.ok(rattan.hand.length > 0, "draw after settlement");

  clearZones(game);
  const a = setGeneral(game, 2, "Guan Yu");
  const b = setGeneral(game, 3, "Ma Chao");
  a.chained = true;
  b.chained = true;
  await game.transferDamage(xiao, 1, attacker,
    { cardName: "Fire Attack", element: "fire" }, a);
  assert.equal(a.hp, a.maxHp - 1);
  assert.equal(b.hp, b.maxHp - 1, "conduction reaches the chain");
  assert.equal(a.chained, false);
  assert.equal(b.chained, false);
});

test("Heavenly Scent: chained Xiao Qiao stays chained, her Rattan adds nothing", async () => {
  const game = await makeGame({ human: false, seed: 59 });
  clearZones(game);
  const attacker = setGeneral(game, 0, "Zhou Yu");
  const xiao = setGeneral(game, 1, "Xiao Qiao");
  const target = setGeneral(game, 2, "Guan Yu");
  xiao.chained = true;
  equip(game, 1, "Rattan Armor");
  const session = { processed: new Set([xiao.seat]),
    tookElemental: [], current: 1 };
  await game.transferDamage(xiao, 1, attacker,
    { cardName: "Flame Tactic", element: "fire",
      _chainSession: session }, target);
  assert.equal(target.hp, target.maxHp - 1,
    "only 1: her armor never added before the transfer");
  assert.equal(xiao.chained, true);
  assert.equal(xiao.hp, xiao.maxHp);
});

test("Negation window is silent, no seat beats (v3.0.7)", async () => {
  const game = await makeGame({ seed: 61 });
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Zhao Yun");
  const caster = setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Sun Quan");
  setGeneral(game, 3, "Ma Chao");
  setGeneral(game, 4, "Zhang Fei");
  const spell = give(game, 1, "Something from Nothing", "heart", 11);
  game.currentSeat = 1;
  const action = game.legalActions(caster)
    .find((a) => a.cardUid === spell.uid);
  await game.executeAction(caster, action, [], []);
  const asks = game._events.filter(
    (e) => e.type === "negationWindowAsk");
  assert.deepEqual(asks, [], "silent window, border stays on target");
});

test("discard costs emit exact face-up cards", async () => {
  const game = await makeGame({ human: false, seed: 67 });
  clearZones(game);
  const sun = setGeneral(game, 0, "Sun Quan");
  const c1 = give(game, 0, "Attack", "spade", 7);
  const c2 = give(game, 0, "Dodge", "diamond", 2);
  give(game, 0, "Peach", "heart", 5);
  game.currentSeat = 0;
  const action = game.legalActions(sun)
    .find((a) => a.skillName === "Equilibrium");
  assert.ok(action);
  await game.executeAction(sun, action, [], [c1.uid, c2.uid]);
  const cost = game._events.find((e) => e.type === "discardCost"
    && e.reason === "Equilibrium");
  assert.ok(cost, "Equilibrium discardCost event");
  assert.deepEqual([...cost.cardUids].sort(),
    [c1.uid, c2.uid].sort());
  assert.equal(cost.faceUp, true);
  assert.deepEqual(cost.zones, ["hand", "hand"]);

  clearZones(game);
  const zhao = setGeneral(game, 1, "Zhao Yun");
  equip(game, 1, "Serpent Spear");
  const s1 = give(game, 1, "Attack", "club", 8);
  const s2 = give(game, 1, "Dodge", "heart", 2);
  const target = setGeneral(game, 2, "Guan Yu");
  game.currentSeat = 1;
  const serpent = game.legalActions(zhao)
    .find((a) => a.skillName === "Serpent Spear");
  assert.ok(serpent);
  await game.executeAction(zhao, serpent, [2], [s1.uid, s2.uid]);
  const serpentCost = game._events.find((e) =>
    e.type === "discardCost" && e.reason === "Serpent Spear");
  assert.ok(serpentCost);
  assert.deepEqual([...serpentCost.cardUids].sort(),
    [s1.uid, s2.uid].sort());
  assert.equal(serpentCost.holdCenter, true);
  assert.ok(target.hp <= target.maxHp);
});

test("bot disruption strips before Attack, take picks the blocker", () => {
  const byName = (name) => ALL_GENERALS.find((g) => g.name === name);
  let uid = 0;
  const card = (name, suit = "spade", rank = 7, type = "Basic") => ({
    uid: `v303ai${uid++}`, name, suit, rank, type,
    subtype: null, mount: null,
  });
  const equipCard = (name, subtype) => ({
    uid: `v303ai${uid++}`, name, suit: "spade", rank: 2,
    type: "Equipment", subtype, mount: null,
    range: subtype === "Weapon" ? 2 : null,
  });
  const roles = ["Monarch", "Minister", "Minister", "Rebel", "Rebel",
    "Rebel", "Rebel", "Turncoat"];
  const game = {
    playerCount: 8, turnCount: 30, currentSeat: 3, expansion: true,
    players: roles.map((role, seat) => ({
      seat, role, alive: true, hp: 4, maxHp: 4, hand: [],
      judgement: [], flags: {}, gender: "Male", chained: false,
      flipped: false,
      equipment: { weapon: null, armor: null, plusMount: null,
        minusMount: null },
      general: byName("Zhao Yun"), roleRevealed: role === "Monarch",
    })),
    nextAliveSeat: (seat) => (seat + 1) % 8,
    canAttack: () => true,
    distance: () => 1,
    attackRange: () => 1,
  };
  ai.initMinds(game);
  const rebel = game.players[3];
  rebel.general = byName("Zhang Fei");
  const monarch = game.players[0];
  monarch.general = byName("Sun Quan");
  monarch.equipment.armor = equipCard("Nio Shield", "Armor");
  monarch.equipment.weapon = equipCard("Kirin Bow", "Weapon");
  monarch.hand = [card("Dodge", "diamond", 2),
    card("Attack", "heart", 10)];
  const black = card("Attack", "spade", 7);
  const bridges = card("Burning Bridges", "heart", 3, "Spell");
  rebel.hand = [black, bridges];
  const choice = ai.choosePlay(game, rebel, [
    { cardUid: black.uid, asName: "Attack", targetSeats: [0] },
    { cardUid: bridges.uid, asName: "Burning Bridges",
      targetSeats: [0] },
  ]);
  assert.equal(choice.action.asName, "Burning Bridges",
    "strip the shield before the black Attack");
  const take = ai.chooseTakeCard(game, rebel, monarch, "discard");
  assert.equal(take.zone, "equipment");
  assert.equal(take.cardUid, monarch.equipment.armor.uid,
    "the blocking armor outranks the Kirin Bow");
});

test("v3.0.4 UI wiring: Fan toggle, Influencing dock, face-up costs", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url),
    "utf8");
  assert.doesNotMatch(app, /negationWindowAsk/);
  assert.match(app, /pointsDuelPick[\s\S]{0,300}setDecider/);
  assert.match(app, /queueDiscardCostEntries/);
  assert.match(app, /Feathered Fan: Fire Attack/);
  assert.match(app, /"Influencing"/);
  assert.match(app, /canAskHelpers/);
  assert.match(app, /faceDownDiscard/);
  assert.ok(!/queueDiscardFlight\(actorSeat, 2\)/.test(app),
    "no face-down cost flight remains");
});
