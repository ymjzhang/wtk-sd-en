// v3.1.0 Stage B engine, AI, data, and history coverage.
// Jason items 3, 5, 9, 11, 16, 17, 19, 21, 27, 30, 31, 34, 35,
// plus engine support for items 1, 2, 4, 7, 8, 10, 12, 15, 20,
// 28, 29, and 32.
import test from "node:test";
import assert from "node:assert/strict";
import { Game, seededRng } from "../src/engine.js";
import {
  ALL_GENERALS, BASIC_NAME, EXPANSION_NAME, IDENTITIES,
  ROLE_VERSION_NAME, buildDeck,
} from "../src/data.js";
import * as ai from "../src/ai.js";
import { aggregateHistory, normalizeHistoryRecord } from "../src/history.js";

async function makeGame({ human = false, seed = 7, playerCount = 5,
  expansion = true, yuJiSkipNegation, selfSelectGeneralId } = {}) {
  const prompts = [];
  const events = [];
  const game = new Game({
    expansion, playerCount, humanSeat: 0, allBots: !human,
    rng: seededRng(seed), yuJiSkipNegation, selfSelectGeneralId,
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      onEvent: (event) => events.push(event),
      ask: async (prompt) => {
        prompts.push(prompt);
        const custom = (game._answers || {})[prompt.kind];
        if (typeof custom === "function") return custom(prompt);
        switch (prompt.kind) {
          case "yesNo": return { yes: true };
          case "chooseCards":
            return { cardUids: (prompt.cardUids || [])
              .slice(0, prompt.min || 1) };
          case "chooseTarget": return { target: prompt.targetSeats[0] };
          case "chooseTargets":
            return { targets: prompt.targetSeats
              .slice(0, prompt.min || 1) };
          case "chooseOption": return { optionId: prompt.botOptionId };
          case "respond": {
            const options = prompt.options || [];
            const take = options.slice(0, prompt.count || 1);
            return { cardUids: take.map((o) => o.cardUid) };
          }
          case "takeCard":
            return { zone: "hand", index: 0, choices: Array.from(
              { length: prompt.count || 1 },
              (_, index) => ({ zone: "hand", index })) };
          default: return {};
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
    p.hp = p.maxHp;
    p.limitedUsed = {};
    p.breakdownAbove5 = 0;
    p.breakdownLastMode = null;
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
  card.uid = `${card.uid}-v310-${counter++}`;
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
const inDiscard = (game, card) =>
  game.discardPile.some((c) => c.uid === card.uid);
const eventsOf = (game, type) =>
  game._events.filter((e) => e.type === type);

// Item 3: Points Duel cards discard, Hegemony alone obtains.
test("points duel discards both cards on a Taishi Ci loss", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const taishi = setGeneral(game, 0, "Taishi Ci");
  const target = setGeneral(game, 1, "Zhang Fei");
  const mine = give(game, 0, "Dodge", "diamond", 2);
  const theirs = give(game, 1, "Attack", "diamond", 13);
  const result = await game.pointsDuel(taishi, target,
    { skillName: "Justice of Heaven" });
  assert.equal(result.winnerSeat, 1);
  assert.ok(inDiscard(game, mine));
  assert.ok(inDiscard(game, theirs));
  assert.equal(taishi.hand.length, 0);
  assert.equal(target.hand.length, 0);
});

test("hegemony obtains both cards on a win or draw, never on a loss", async () => {
  for (const [sunRank, otherRank, obtains] of
    [[13, 2, true], [7, 7, true], [2, 11, false]]) {
    const game = await makeGame({ seed: 11 });
    clearZones(game);
    setRoles(game, ["Monarch", "Rebel", "Minister", "Rebel", "Turncoat"]);
    const sun = setGeneral(game, 0, "Sun Ce");
    const other = setGeneral(game, 1, "Zhang Fei");
    const a = give(game, 0, "Dodge", sunRank === 13 ? "heart" : "diamond", sunRank);
    const b = give(game, 1, "Attack", "club", otherRank === 13 ? 11 : otherRank);
    const result = await game.pointsDuel(sun, other);
    assert.equal(result.obtainedBySeat, obtains ? 0 : null);
    if (obtains) {
      assert.ok(sun.hand.some((c) => c.uid === a.uid));
      assert.ok(sun.hand.some((c) => c.uid === b.uid));
      assert.ok(!inDiscard(game, a) && !inDiscard(game, b));
    } else {
      assert.ok(inDiscard(game, a) && inDiscard(game, b));
    }
  }
});

// Item 5: Nirvana inside the seat-by-seat rescue round.
test("earlier rescuer saves Pang Tong first and Nirvana stays unused", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Cao Cao");
  const pang = setGeneral(game, 1, "Pang Tong");
  setGeneral(game, 2, "Zhang Fei");
  game.currentSeat = 0;
  const peach = give(game, 0, "Peach", "heart");
  game._answers.respond = () => ({ cardUids: [peach.uid] });
  pang.hp = 0;
  const rescued = await game.dyingRescue(pang);
  assert.equal(rescued, true);
  assert.equal(pang.hp, 1);
  assert.ok(!game.hasUsedLimited(pang, "Nirvana"));
  assert.equal(eventsOf(game, "nirvanaOffer").length, 0);
});

test("Pang Tong triggers Nirvana at his own rescue turn with no Peach", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Cao Cao");
  const pang = setGeneral(game, 1, "Pang Tong");
  game.currentSeat = 0;
  give(game, 1, "Dodge", "diamond");
  equip(game, 1, "Zhuge Crossbow");
  pang.chained = true;
  pang.hp = 0;
  const rescued = await game.dyingRescue(pang);
  assert.equal(rescued, true);
  assert.equal(pang.hp, 3);
  assert.equal(pang.hand.length, 3);
  assert.equal(pang.equipment.weapon, null);
  assert.equal(pang.chained, false);
  assert.ok(game.hasUsedLimited(pang, "Nirvana"));
  const offer = eventsOf(game, "nirvanaOffer")[0];
  assert.ok(offer);
  assert.equal(offer.hasSelfRescue, false);
});

test("human Pang Tong with a Peach chooses between Peach and Nirvana", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const pang = setGeneral(game, 0, "Pang Tong");
  setGeneral(game, 1, "Cao Cao");
  game.currentSeat = 1;
  const peach = give(game, 0, "Peach", "heart");
  pang.hp = 0;
  game._answers.respond = (prompt) => {
    assert.equal(prompt.allowNirvana, true);
    assert.ok(prompt.options.some((o) => o.asName === "Nirvana"));
    return { cardUids: [peach.uid] };
  };
  const rescued = await game.dyingRescue(pang);
  assert.equal(rescued, true);
  assert.equal(pang.hp, 1);
  assert.ok(!game.hasUsedLimited(pang, "Nirvana"));
});

test("human Pang Tong declining Nirvana does not auto-trigger it", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const pang = setGeneral(game, 0, "Pang Tong");
  setGeneral(game, 1, "Cao Cao");
  game.currentSeat = 0;
  pang.hp = 0;
  game._answers.respond = () => ({ cardUids: [] });
  const rescued = await game.dyingRescue(pang);
  assert.equal(rescued, false);
  assert.ok(!game.hasUsedLimited(pang, "Nirvana"));
});

// Items 9 and 22 support: phase logs and skill log before result.
test("a full turn logs every phase in order", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const p = setGeneral(game, 0, "Cao Cao");
  for (let seat = 1; seat < 5; seat++) setGeneral(game, seat, "Zhang Fei");
  game.currentSeat = 0;
  await game.takeTurn(p);
  const phases = eventsOf(game, "phaseLog").map((e) => e.phase);
  assert.deepEqual(phases, ["Preparation", "Judgement", "Draw",
    "Play", "Discard", "Final", "End Turn"]);
  for (const phase of phases.slice(0, 6)) {
    assert.ok(game.logLines.some((line) =>
      line.includes(`${phase} phase`)), phase);
  }
  assert.ok(game.logLines.some((line) => line.includes("ends the turn")));
});

test("Zhu Rong Fearsome Blade skill log precedes the duel result", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhu = setGeneral(game, 0, "Zhu Rong");
  const target = setGeneral(game, 1, "Zhang Fei");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 0, "Dodge", "diamond", 11);
  give(game, 1, "Attack", "club", 2);
  game._events.length = 0;
  const action = game.legalActions(zhu)
    .find((a) => a.asName === "Attack" || a.cardName === "Attack");
  assert.ok(action);
  await game.executeAction(zhu, action, [1],
    [zhu.hand[0].uid]);
  const skillIndex = game.logLines.findIndex((line) =>
    line.includes("Fearsome Blade"));
  const duelIndex = game.logLines.findIndex((line) =>
    line.includes("Points Duel:"));
  assert.ok(skillIndex >= 0 && duelIndex > skillIndex);
  assert.ok(eventsOf(game, "skillUse")
    .some((e) => e.skillName === "Fearsome Blade"));
  assert.ok(target.hp < target.maxHp);
});

// Item 11: Iron Chains before an elemental Attack.
test("bot chains before a Fire Attack when spread adds damage", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const bot = setGeneral(game, 2, "Zhang Fei");
  setGeneral(game, 0, "Cao Cao");
  setGeneral(game, 3, "Guan Yu");
  game.currentSeat = 2;
  give(game, 2, "Iron Chains", "club");
  give(game, 2, "Fire Attack", "diamond");
  const actions = game.legalActions(bot);
  const choice = ai.choosePlay(game, bot, actions);
  assert.ok(choice);
  assert.equal(choice.action.cardName || choice.action.asName,
    "Iron Chains");
});

// Item 16: Godspeed discards hand equipment.
test("Godspeed play skip discards an equipment card from hand", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
  const xiahou = setGeneral(game, 0, "Xiahou Yuan");
  setGeneral(game, 1, "Cao Cao");
  for (let seat = 2; seat < 5; seat++) setGeneral(game, seat, "Zhang Fei");
  game.currentSeat = 0;
  const fresh = give(game, 0, "Zhuge Crossbow");
  game._answers.optionalChooseCards = (prompt) => {
    assert.equal(prompt.from, "handOrEquipment");
    assert.ok(prompt.cardUids.includes(fresh.uid));
    return { cardUids: [fresh.uid] };
  };
  game._answers.chooseTarget = (prompt) => ({ target: prompt.targetSeats[0] });
  game._answers.respond = () => ({ cardUids: [] });
  await game.takeTurn(xiahou);
  assert.ok(inDiscard(game, fresh));
  const skip = eventsOf(game, "phaseSkip")
    .find((e) => e.skillName === "Godspeed" && e.mode === "play");
  assert.ok(skip);
  assert.equal(skip.costZone, "hand");
});

// Item 17: Iron Curtain and Lightning.
test("black Lightning passing skips Jia Xu, red Lightning lands", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Cao Cao");
  const jia = setGeneral(game, 1, "Jia Xu");
  const next = setGeneral(game, 2, "Zhang Fei");
  const black = makeCard("Lightning", "spade", 1);
  const toSeat = game.passLightning(game.players[0], black);
  assert.equal(toSeat, 2);
  assert.ok(next.judgement.includes(black));
  assert.equal(jia.judgement.length, 0);
  const red = makeCard("Lightning", "heart", 12);
  next.judgement = [];
  assert.equal(game.passLightning(game.players[0], red), 1);
  assert.ok(jia.judgement.includes(red));
});

test("Jia Xu cannot play his own black Lightning or be targeted by black Spells", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const caster = setGeneral(game, 0, "Cao Cao");
  const jia = setGeneral(game, 1, "Jia Xu");
  give(game, 1, "Lightning", "spade", 1);
  assert.ok(!game.legalActions(jia)
    .some((a) => a.cardName === "Lightning"));
  const acedia = give(game, 0, "Acedia", "spade", 6);
  const action = game.legalActions(caster)
    .find((a) => a.cardName === "Acedia");
  assert.ok(action);
  assert.ok(!action.targetSeats.includes(1));
  assert.ok(acedia);
});

// Item 19: delayed Spell on a flipped general.
test("delayed Spell stays through flip-back and resolves next Judgement", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Cao Cao");
  const p = setGeneral(game, 1, "Zhang Fei");
  for (let seat = 2; seat < 5; seat++) setGeneral(game, seat, "Guan Yu");
  const acedia = makeCard("Acedia", "spade", 6);
  p.judgement.push(acedia);
  p.flipped = true;
  game.currentSeat = 1;
  await game.takeTurn(p);
  assert.equal(p.flipped, false);
  assert.ok(p.judgement.includes(acedia));
  assert.ok(!game.logLines.some((line) =>
    line.includes("Acedia resolves")));
  game.logLines = [];
  await game.takeTurn(p);
  assert.ok(!p.judgement.includes(acedia));
  assert.ok(game.logLines.some((line) =>
    line.includes("Acedia resolves")));
});

// Item 21: Raid FILO.
test("Raid uses the last Farmland marker with a tile arrow and no card prompt", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
  const deng = setGeneral(game, 0, "Deng Ai");
  deng.gainedSkills.push("Raid");
  const target = setGeneral(game, 1, "Cao Cao");
  const first = makeCard("Dodge", "diamond", 2);
  const last = makeCard("Attack", "club", 2);
  deng.markers.Farmland.push(first, last);
  const loot = give(game, 1, "Peach", "heart");
  const action = game.legalActions(deng)
    .find((a) => a.skillName === "Raid");
  assert.ok(action);
  assert.ok(!action.needsCards);
  assert.ok(action.targetSeats.includes(1));
  await game.executeSkillAction(deng, action, [1], []);
  assert.ok(!game._prompts.some((prompt) =>
    prompt.kind === "chooseCards"
    && String(prompt.title || "").includes("Raid")));
  assert.deepEqual(deng.markers.Farmland, [first]);
  const raid = eventsOf(game, "raid")[0];
  assert.ok(raid);
  assert.equal(raid.cardUid, last.uid);
  assert.equal(raid.arrow.fromZone, "farmland");
  assert.equal(raid.arrow.toSeat, 1);
  assert.ok(deng.hand.some((c) => c.uid === loot.uid), game.logLines.join(" | "));
  assert.ok(target);
});

// Item 27: 6 and 7 player modes.
test("6P and 7P identities, draft, and distance", async () => {
  assert.deepEqual([...IDENTITIES[6]].sort(),
    ["Minister", "Monarch", "Rebel", "Rebel", "Rebel", "Turncoat"]);
  assert.deepEqual([...IDENTITIES[7]].sort(),
    ["Minister", "Minister", "Monarch", "Rebel", "Rebel", "Rebel",
      "Turncoat"]);
  for (const playerCount of [6, 7]) {
    const game = await makeGame({ playerCount, seed: 21 });
    assert.equal(game.players.length, playerCount);
    const ids = game.players.map((p) => p.general.id);
    assert.equal(new Set(ids).size, playerCount);
    assert.equal(game.distance(0, playerCount - 1), 1);
    assert.equal(game.distance(0, 2), 2);
  }
});

test("6P Turncoat reads minister-like until two Rebels die", async () => {
  const game = await makeGame({ playerCount: 6, seed: 5 });
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Rebel",
    "Turncoat"]);
  const names = ["Cao Cao", "Zhang Fei", "Guan Yu", "Zhao Yun",
    "Ma Chao", "Huang Zhong"];
  names.forEach((name, seat) => setGeneral(game, seat, name));
  const turncoat = game.players[5];
  const monarch = game.players[0];
  const rebel = game.players[2];
  assert.ok(ai.attitude(game, turncoat, monarch) >= 6);
  assert.ok(ai.turncoatRebelShift(game, turncoat, rebel) >= 0);
  game.players[3].alive = false;
  assert.ok(ai.attitude(game, turncoat, monarch) >= 6);
  game.players[4].alive = false;
  assert.ok(ai.attitude(game, turncoat, monarch) < 6);
});

test("6P Monarch draft prefers pro-survival generals", async () => {
  const game = await makeGame({ playerCount: 6, seed: 5 });
  const options = ALL_GENERALS.filter((g) =>
    ["Cao Cao", "Zhang Fei"].includes(g.name));
  let cao = 0;
  for (let i = 0; i < 40; i++) {
    const pick = ai.pickGeneral(options, "Monarch", null,
      seededRng(i + 1), { playerCount: 6 });
    if (pick.name === "Cao Cao") cao++;
  }
  assert.ok(cao >= 20, `Cao Cao picked ${cao}/40`);
});

// Items 30 and 31: descriptions and naming.
test("naming is Basic, Strategem of Warfare Expansion, Standard roles", () => {
  assert.equal(BASIC_NAME, "Basic");
  assert.equal(EXPANSION_NAME, "Strategem of Warfare Expansion");
  assert.equal(ROLE_VERSION_NAME, "Standard");
  const basic = buildDeck(false);
  assert.ok(basic.every((c) => c.pack === "Basic"));
  const expansion = buildDeck(true)
    .filter((c) => c.pack !== "Basic");
  assert.ok(expansion.length > 0);
  assert.ok(expansion.every((c) =>
    c.pack === "Strategem of Warfare Expansion"));
});

test("Heavenly Scent description is mechanic only", () => {
  const xiao = ALL_GENERALS.find((g) => g.name === "Xiao Qiao");
  const skill = xiao.skills.find((s) => s.name === "Heavenly Scent");
  assert.ok(skill.text.length < 240);
  assert.ok(!/for example|e\.g\.|ruling/i.test(skill.text));
  assert.ok(skill.text.includes("total substitution"));
  assert.ok(skill.text.includes("same source, amount, and element"));
  assert.ok(skill.text.includes("after-damage triggers"));
});

test("history accepts 6P and 7P and aggregates Basic", () => {
  for (const mode of [6, 7]) {
    const record = normalizeHistoryRecord({
      mode, role: "Rebel", winnerSide: "Rebel",
      general: "Zhang Fei", expansion: false,
    });
    assert.ok(record);
    assert.equal(record.mode, mode);
  }
  const aggregate = aggregateHistory([
    { mode: 6, role: "Rebel", winnerSide: "Rebel",
      general: "Zhang Fei", expansion: false },
    { mode: 7, role: "Minister", winnerSide: "Monarch",
      general: "Guan Yu", expansion: true },
  ]);
  assert.ok(aggregate.byMode[6]);
  assert.ok(aggregate.byMode[7]);
  assert.ok(aggregate.byExpansion.basic);
});

// Item 34: Bewilder outside turn.
test("human Yu Ji Dodges through Bewilder with doubt and believe events", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const yu = setGeneral(game, 0, "Yu Ji");
  for (let seat = 1; seat < 5; seat++) setGeneral(game, seat, "Zhang Fei");
  const card = give(game, 0, "Attack", "club", 2);
  game._answers.respond = (prompt) => {
    assert.ok(prompt.options.some((o) => o.asName === "Bewilder"
      && o.collapsed));
    return { asName: "Bewilder", cardUids: [card.uid] };
  };
  const result = await game.requestResponse(yu, "Dodge", 1,
    { sourceSeat: 1, cardName: "Attack", damage: 1 });
  assert.equal(result.success, true);
  assert.ok(inDiscard(game, card));
  const marks = game._events.filter((e) =>
    e.type === "bewilderDoubt" || e.type === "bewilderBelieve");
  assert.equal(marks.length, 4);
  assert.ok(marks.every((e) => e.yuSeat === 0
    && e.namedCard === "Dodge"));
  // Marks clear when the declaration finishes resolving.
  assert.equal(game._events.filter((e) =>
    e.type === "bewilderCleared").length, 1);
  assert.equal(game.bewilderState, null);
});

test("Yu Ji Negation prompt is gated by the Skip Negation toggle", async () => {
  for (const [skip, prompted] of [[true, false], [false, true]]) {
    const game = await makeGame({ human: true, yuJiSkipNegation: skip });
    clearZones(game);
    setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
    setGeneral(game, 0, "Yu Ji");
    for (let seat = 1; seat < 5; seat++) setGeneral(game, seat, "Zhang Fei");
    give(game, 0, "Attack", "club", 2);
    game.currentSeat = 1;
    let sawPrompt = false;
    game._answers.respond = (prompt) => {
      if (prompt.need === "Negation") {
        sawPrompt = true;
        assert.ok(prompt.options.some((o) => o.asName === "Bewilder"));
      }
      return { cardUids: [] };
    };
    const negated = await game.negationWindow("Steal", 2, 1, {});
    assert.equal(negated, false);
    assert.equal(sawPrompt, prompted);
  }
});

test("real Negation prompts Yu Ji normally with Bewilder as an option", async () => {
  const game = await makeGame({ human: true, yuJiSkipNegation: true });
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Yu Ji");
  for (let seat = 1; seat < 5; seat++) setGeneral(game, seat, "Zhang Fei");
  const negation = give(game, 0, "Negation", "spade", 11);
  game.currentSeat = 1;
  game._answers.respond = (prompt) => {
    assert.ok(prompt.options.some((o) => o.cardUid === negation.uid));
    assert.ok(prompt.options.some((o) => o.asName === "Bewilder"));
    return { cardUids: [negation.uid] };
  };
  assert.equal(await game.negationWindow("Steal", 2, 1, {}), true);
});

test("Bewilder Borrowed Sword is one collapsed prompt", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
  const yu = setGeneral(game, 0, "Yu Ji");
  setGeneral(game, 1, "Cao Cao");
  setGeneral(game, 2, "Zhang Fei");
  equip(game, 1, "Zhuge Crossbow");
  const card = give(game, 0, "Borrowed Sword", "club", 12);
  game._answers.chooseOption = () => ({ optionId: "Borrowed Sword" });
  game._answers.bewilderBorrowedSword = (prompt) => {
    assert.equal(prompt.minTargets, 2);
    assert.ok(prompt.secondTargetSeatsByHolder[1].includes(2));
    return { targets: [1, 2] };
  };
  game._answers.respond = () => ({ cardUids: [] });
  const action = game.legalActions(yu)
    .find((a) => a.skillName === "Bewilder");
  assert.ok(action);
  await game.executeSkillAction(yu, action, [], [card.uid]);
  assert.equal(game._prompts
    .filter((p) => p.kind === "bewilderBorrowedSword").length, 1);
  assert.ok(game.players[2].hp < game.players[2].maxHp);
});

// Item 35: Breakdown sequence.
test("bot Breakdown alternates above 5 HP and loses HP at 5 or below", () => {
  const p = { hp: 8, maxHp: 8, breakdownAbove5: 0,
    breakdownLastMode: null };
  assert.equal(ai.decideBreakdown(null, p), "hp");
  p.breakdownAbove5 = 1; p.breakdownLastMode = "hp"; p.hp = 7;
  assert.equal(ai.decideBreakdown(null, p), "maxHp");
  p.breakdownAbove5 = 2; p.breakdownLastMode = "maxHp";
  p.maxHp = 7; p.hp = 7;
  assert.equal(ai.decideBreakdown(null, p), "hp");
  p.hp = 6;
  assert.equal(ai.decideBreakdown(null, p), "maxHp");
  p.breakdownAbove5 = 3; p.breakdownLastMode = "maxHp";
  assert.equal(ai.decideBreakdown(null, p), "hp");
  p.hp = 5;
  assert.equal(ai.decideBreakdown(null, p), "hp");
  p.hp = 4;
  assert.equal(ai.decideBreakdown(null, p), "hp");
});

// Engine support: arrows, broadcasts, flights.
test("Justice, Sowing, and Dian Wei Assault arrows precede results", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const taishi = setGeneral(game, 0, "Taishi Ci");
  setGeneral(game, 1, "Zhang Fei");
  give(game, 0, "Dodge", "diamond", 11);
  give(game, 1, "Attack", "club", 2);
  const justice = game.legalActions(taishi)
    .find((a) => a.skillName === "Justice of Heaven");
  assert.ok(justice);
  await game.executeSkillAction(taishi, justice, [1], []);
  const justiceEvent = eventsOf(game, "skillUse")
    .find((e) => e.skillName === "Justice of Heaven");
  assert.ok(justiceEvent);
  assert.equal(justiceEvent.arrow.toSeat, 1);

  clearZones(game);
  const zhou = setGeneral(game, 0, "Zhou Yu");
  setGeneral(game, 1, "Zhang Fei");
  give(game, 0, "Attack", "club", 2);
  const sowing = game.legalActions(zhou)
    .find((a) => a.skillName === "Sowing Distrust");
  assert.ok(sowing);
  await game.executeSkillAction(zhou, sowing, [1], []);
  const sowingIndex = game._events.findIndex((e) =>
    e.type === "skillUse" && e.skillName === "Sowing Distrust");
  const popupIndex = game._events.findIndex((e) =>
    e.type === "sowingDistrustStart");
  assert.ok(sowingIndex >= 0);
  assert.ok(popupIndex === -1 || sowingIndex < popupIndex);

  clearZones(game);
  const dian = setGeneral(game, 0, "Dian Wei");
  const victim = setGeneral(game, 1, "Zhang Fei");
  const assault = game.legalActions(dian)
    .find((a) => a.skillName === "Assault");
  assert.ok(assault);
  const hpBefore = victim.hp;
  await game.executeSkillAction(dian, assault, [1], []);
  const assaultEvent = eventsOf(game, "skillUse")
    .find((e) => e.skillName === "Assault");
  assert.ok(assaultEvent);
  assert.equal(assaultEvent.arrow.toSeat, 1);
  assert.ok(victim.hp < hpBefore);
});

test("Random Attack discards are public and Raining Arrows fans out", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const yuan = setGeneral(game, 0, "Yuan Shao");
  for (let seat = 1; seat < 5; seat++) setGeneral(game, seat, "Zhang Fei");
  const a = give(game, 0, "Attack", "club", 2);
  const b = give(game, 0, "Attack", "club", 3);
  const action = game.legalActions(yuan)
    .find((x) => x.skillName === "Random Attack");
  assert.ok(action);
  await game.executeSkillAction(yuan, action, [], [a.uid, b.uid]);
  const random = eventsOf(game, "randomAttack")[0];
  assert.ok(random);
  assert.deepEqual([...random.discardCardUids].sort(),
    [a.uid, b.uid].sort());
  assert.ok(inDiscard(game, a) && inDiscard(game, b));
  assert.equal(random.arrows.length, 4,
    "sole arrow fan rides the randomAttack event");
  assert.equal(eventsOf(game, "areaSpellArrows").length, 0,
    "no second Raining Arrows fan");
  assert.equal(eventsOf(game, "discardCost")
    .filter((e) => e.reason === "Random Attack").length, 0,
    "no separate discard-cost lay-down");
});

test("Inspiring draw flight, Wine dying, and unchain events fire", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const empty = setGeneral(game, 0, "Zhang Fei");
  setGeneral(game, 1, "Zhou Tai");
  game.currentSeat = 0;
  await game.finalPhase(empty);
  const draw = eventsOf(game, "drawCards")
    .find((e) => e.toSeat === 0);
  assert.ok(draw);
  assert.equal(draw.fromZone, "deck");
  assert.equal(draw.arrow.fromZone, "deck");

  clearZones(game);
  const dying = setGeneral(game, 1, "Zhang Fei");
  dying.hp = 0;
  game.currentSeat = 1;
  const wine = give(game, 1, "Wine", "diamond", 9);
  const rescued = await game.dyingRescue(dying);
  assert.equal(rescued, true);
  const wineEvent = eventsOf(game, "wineDying")[0];
  assert.ok(wineEvent);
  assert.equal(wineEvent.cardUid, wine.uid);
  assert.equal(wineEvent.destination, "table");
  assert.equal(wineEvent.faceUp, true);

  clearZones(game);
  const chained = setGeneral(game, 1, "Zhang Fei");
  chained.chained = true;
  await game.dealDamage(chained, 1, game.players[0],
    { element: "fire", cardName: "Fire Attack" });
  const unchain = eventsOf(game, "unchain")[0];
  assert.ok(unchain);
  assert.equal(unchain.simultaneousWithDamage, true);
  assert.equal(chained.chained, false);
});

test("Bumper Harvest last card auto-gives to the human", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Zhang Fei");
  const caster = setGeneral(game, 1, "Cao Cao");
  for (let seat = 2; seat < 5; seat++) setGeneral(game, seat, "Guan Yu");
  for (let seat = 2; seat < 5; seat++) game.players[seat].alive = false;
  const card = give(game, 1, "Bumper Harvest", "heart", 3);
  game._answers.respond = () => ({ cardUids: [] });
  game._answers.chooseOption = () => {
    throw new Error("last card must not prompt");
  };
  await game.resolveSpell(caster, card, "Bumper Harvest", []);
  assert.equal(game.bumperHarvest.picks.length, 2);
  assert.equal(game.bumperHarvest.picks[1].auto, true);
});

test("Heavenly Scent is one collapsed card and target prompt", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const xiao = setGeneral(game, 0, "Xiao Qiao");
  setGeneral(game, 1, "Cao Cao");
  const victim = setGeneral(game, 2, "Zhang Fei");
  const heart = give(game, 0, "Dodge", "heart", 2);
  game._answers.heavenlyScent = (prompt) => {
    assert.ok(prompt.cardUids.includes(heart.uid));
    assert.ok(prompt.targetSeats.includes(2));
    return { cardUids: [heart.uid], target: 2 };
  };
  await game.dealDamage(xiao, 1, game.players[1],
    { cardName: "Attack" });
  assert.equal(game._prompts
    .filter((p) => p.kind === "heavenlyScent").length, 1);
  assert.ok(victim.hp < victim.maxHp);
  assert.ok(eventsOf(game, "skillUse")
    .some((e) => e.skillName === "Heavenly Scent"));
});

test("Serpent Spear response selects two cards in one prompt", async () => {
  const game = await makeGame({ human: true });
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const p = setGeneral(game, 0, "Zhang Fei");
  setGeneral(game, 1, "Cao Cao");
  equip(game, 0, "Serpent Spear");
  const a = give(game, 0, "Dodge", "diamond", 2);
  const b = give(game, 0, "Attack", "club", 2);
  game._answers.respond = (prompt) => {
    const option = prompt.options
      .find((o) => o.asName === "Serpent Spear");
    assert.ok(option);
    assert.equal(option.needsCards, 2);
    assert.equal(option.collapsed, true);
    return { asName: "Serpent Spear", cardUids: [a.uid, b.uid] };
  };
  const result = await game.requestResponse(p, "Attack", 1,
    { sourceSeat: 1, cardName: "Duel", damage: 1 });
  assert.equal(result.success, true);
  assert.equal(result.viaSerpentSpear, true);
  assert.ok(!game._prompts.some((prompt) =>
    prompt.kind === "chooseCards"));
});

test("Self Select forces the human general with no bot duplicates", async () => {
  const forced = ALL_GENERALS.find((g) => g.name === "Yu Ji");
  const game = await makeGame({ human: true,
    selfSelectGeneralId: forced.id, seed: 9 });
  assert.equal(game.players[0].general.id, forced.id);
  const ids = game.players.map((p) => p.general.id);
  assert.equal(new Set(ids).size, ids.length);
});

// Self Select inside general selection: humanPickGeneral may
// return any pool id, including one never dealt to the human.
// The engine honors it and the bots draft or redraft the rest.
async function selfSelectInSelection(wantMonarch) {
  for (let seed = 1; seed <= 200; seed++) {
    let picked = null;
    let role = null;
    const game = new Game({
      expansion: true, playerCount: 5, humanSeat: 0,
      rng: seededRng(seed),
      adapter: {
        humanPickGeneral: async (options, context) => {
          role = context.role;
          const dealt = new Set(options.map((g) => g.id));
          const unavailable = new Set(
            context.unavailableGeneralIds || []);
          picked = context.selfSelectPool.find((g) =>
            !dealt.has(g.id) && !unavailable.has(g.id));
          return picked.id;
        },
        ask: async () => ({}),
      },
    });
    await game.setupGame();
    if ((role === "Monarch") !== wantMonarch) continue;
    return { game, picked, role };
  }
  throw new Error("no seed found");
}

test("Self Select undealt in selection, human Monarch", async () => {
  const { game, picked } = await selfSelectInSelection(true);
  assert.equal(game.players[0].role, "Monarch");
  assert.equal(game.players[0].general.id, picked.id);
  assert.equal(game.setup.selfSelectGeneralId, picked.id);
  const ids = game.players.map((p) => p.general.id);
  assert.equal(new Set(ids).size, ids.length, "no duplicates");
  for (const deal of game.draftOptions) {
    if (deal.seat === 0) continue;
    assert.ok(!deal.optionIds.includes(picked.id),
      "bots draft the remaining generals");
  }
});

test("Self Select undealt in selection, human non-Monarch", async () => {
  // Several seeds, so the pick covers both a general dealt to a
  // bot (that bot redrafts) and one left in the undealt pool.
  let checked = 0;
  for (let seed = 1; seed <= 60 && checked < 12; seed++) {
    let picked = null;
    let role = null;
    const game = new Game({
      expansion: true, playerCount: 8, humanSeat: 0,
      rng: seededRng(seed),
      adapter: {
        humanPickGeneral: async (options, context) => {
          role = context.role;
          const dealt = new Set(options.map((g) => g.id));
          const unavailable = new Set(
            context.unavailableGeneralIds || []);
          picked = context.selfSelectPool.find((g) =>
            !dealt.has(g.id) && !unavailable.has(g.id));
          return picked.id;
        },
        ask: async () => ({}),
      },
    });
    await game.setupGame();
    if (role === "Monarch") continue;
    checked++;
    assert.equal(game.players[0].general.id, picked.id,
      `seed ${seed} role ${role}`);
    assert.notEqual(picked.id, game.setup.monarchGeneral.id);
    const ids = game.players.map((p) => p.general.id);
    assert.equal(new Set(ids).size, ids.length,
      `seed ${seed}: no duplicates`);
    for (const deal of game.draftOptions) {
      // The Monarch draft record is history; bot deals redraft.
      if (deal.seat === 0 || deal.role === "Monarch") continue;
      assert.ok(!deal.optionIds.includes(picked.id),
        `seed ${seed}: bot option sets redrafted`);
    }
  }
  assert.equal(checked, 12);
});


test("log numbering stable past the 600 cap", async () => {
  const game = await makeGame({ playerCount: 5, seed: 3 });
  game.logLines = [];
  game.logEntries = [];
  game.logSeq = 0;
  for (let i = 1; i <= 650; i++) game.log(`line ${i}`);
  assert.equal(game.logLines.length, 600);
  assert.equal(game.logEntries.length, 600);
  assert.equal(game.logEntries[0].index, 51);
  assert.equal(game.logEntries[0].text, "line 51");
  assert.equal(game.logEntries[599].index, 650);
  const entry = game.log("line 651", { skillEventId: 42 });
  assert.equal(entry.index, 651);
  assert.equal(entry.skillEventId, 42);
  assert.equal(game.logEntries[599].index, 651);
});

test("skill broadcast event id tags its log line", async () => {
  const game = await makeGame({ playerCount: 5, seed: 4 });
  const p = game.players[1];
  const first = game.emitSkillUse(p, "Test Skill",
    { targetSeat: 2 });
  const second = game.emitSkillUse(p, "Test Skill",
    { targetSeat: 2 });
  assert.notEqual(first.eventId, second.eventId);
  const tagged = game.logEntries.filter(
    (entry) => entry.skillEventId === first.eventId);
  assert.equal(tagged.length, 1);
  assert.ok(tagged[0].text.includes("uses Test Skill"));
});

test("flipped turn logs every skipped phase", async () => {
  const game = await makeGame({ playerCount: 5, seed: 5 });
  clearZones(game);
  game.logEntries = [];
  const p = game.players[1];
  p.flipped = true;
  await game.takeTurn(p);
  const lines = game.logLines;
  for (const phase of ["Preparation", "Judgement", "Draw",
    "Play", "Discard", "Final"]) {
    assert.ok(lines.some((line) =>
      line.includes(`'s ${phase} phase.`)), phase);
  }
  for (const phase of ["Judgement", "Draw", "Play",
    "Discard", "Final"]) {
    assert.ok(lines.some((line) =>
      line.includes(`skips the ${phase} phase (flipped)`)), phase);
  }
  assert.ok(lines.some((line) => line.includes("ends the turn")));
  assert.equal(p.flipped, false);
});

test("6P Monarch draft stacks pro-survival and Monarch skill", () => {
  const options = ALL_GENERALS.filter((g) =>
    ["Cao Pi", "Zhuge Liang"].includes(g.name));
  assert.equal(options.length, 2);
  const pick = ai.pickGeneral(options, "Monarch", null,
    () => 0, { playerCount: 6, expansion: true });
  assert.equal(pick.name, "Cao Pi");
});

test("7P Turncoat balances against a healthy Monarch", async () => {
  const game = await makeGame({ playerCount: 7, seed: 6 });
  setRoles(game, ["Monarch", "Minister", "Minister", "Rebel",
    "Rebel", "Rebel", "Turncoat"]);
  const monarch = game.players[0];
  monarch.hp = monarch.maxHp;
  const turncoat = game.players[6];
  assert.ok(ai.attitude(game, turncoat, monarch) < 0);
  monarch.hp = 2;
  assert.ok(ai.attitude(game, turncoat, monarch) >= 6);
});
