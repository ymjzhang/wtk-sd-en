import test from "node:test";
import assert from "node:assert/strict";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

// Stage 2: every Strategem of Warfare general skill, at least one
// scenario each. Bots decide through ai.js; human scenarios script the
// existing prompt kinds (yesNo, chooseCards, chooseTarget,
// chooseOption, respond, playAction).

async function expansionGame(seed = 7, playerCount = 5) {
  const game = new Game({
    allBots: true,
    expansion: true,
    playerCount,
    rng: seededRng(seed),
    adapter: {
      ask: async () => { throw new Error("Human prompt in a bot game."); },
    },
  });
  await game.setupGame();
  return game;
}

async function humanGame(seed = 7, playerCount = 5) {
  const game = new Game({
    expansion: true,
    playerCount,
    humanSeat: 0,
    rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        const answers = game._answers || {};
        const custom = answers[prompt.kind];
        if (custom && prompt.kind !== "yesNo") return custom(prompt);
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
            return { target: answers.target != null
              && prompt.targetSeats.includes(answers.target)
              ? answers.target : prompt.targetSeats[0] };
          case "chooseTargets":
            return { targets: answers.targets
              || prompt.targetSeats.slice(0, prompt.max) };
          case "chooseOption":
            return { optionId: answers.option != null
              ? answers.option : prompt.botOptionId };
          case "respond":
            return {};
          case "playAction":
            return { endTurn: true };
          case "takeCard":
            return { zone: "hand", index: 0 };
          case "stargazing":
            return { top: prompt.cards.map((c) => c.uid), bottom: [] };
          case "distribute":
            return { assignments: prompt.cards.map((c) => ({
              cardUid: c.uid, target: prompt.seat })) };
          default:
            return {};
        }
      },
    },
  });
  game._answers = {};
  await game.setupGame();
  return game;
}

function setGeneral(game, seat, name) {
  const p = game.players[seat];
  p.general = ALL_GENERALS.find((g) => g.name === name);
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
  p.breakCaptivityUses = 0;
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
    p.equipment = { weapon: null, armor: null, plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.chained = false;
    p.flipped = false;
    p.markers = { Scar: [], Farmland: [] };
    p.handLimitOverride = null;
    p.attackedThisTurn = false;
  }
  game.winner = null;
  game.discardPile = [];
  game.farmQueue = [];
}

let giveCounter = 0;
function makeCard(cardName, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === cardName
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, `${cardName} ${suit || ""} ${rank || ""} exists`);
  card.uid = `${card.uid}-gen-${giveCounter++}`;
  return card;
}
function give(game, seat, cardName, suit, rank) {
  const card = makeCard(cardName, suit, rank);
  game.players[seat].hand.push(card);
  return card;
}
function equip(game, seat, cardName) {
  const card = makeCard(cardName);
  const slot = card.subtype === "Weapon" ? "weapon"
    : card.subtype === "Armor" ? "armor"
      : card.mount === "+1" ? "plusMount" : "minusMount";
  game.players[seat].equipment[slot] = card;
  return card;
}
// Deck pops from the end, so specs are listed in draw order.
function deckTop(game, specs) {
  game.deck = specs.map(([name, suit, rank]) => makeCard(name, suit, rank))
    .reverse();
}
function actionFor(game, p, skillName, asName) {
  return game.legalActions(p).find((a) =>
    (skillName == null || a.skillName === skillName)
    && (asName == null || a.asName === asName));
}

// ---------------- Wind ----------------

test("Wind Xiahou Yuan Godspeed and Cao Ren Entrenched flip", async () => {
  const game = await humanGame(101);
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  const xiahou = setGeneral(game, 0, "Xiahou Yuan");
  const far = setGeneral(game, 2, "Zhang Fei");
  const acedia = makeCard("Acedia", "spade", 6);
  acedia.asDelayed = "Acedia";
  xiahou.judgement.push(acedia);
  give(game, 0, "Dodge", "diamond", 2);
  game.currentSeat = 0;
  game._answers = { target: 2 };
  const handBefore = xiahou.hand.length;
  await game.takeTurn(xiahou);
  assert.equal(far.hp, far.maxHp - 1,
    "Godspeed Attack ignores distance");
  assert.equal(xiahou.judgement.length, 1,
    "Judgement phase skipped, Acedia stays");
  assert.equal(xiahou.hand.length, handBefore, "Draw phase skipped");

  clearZones(game);
  const caoRen = setGeneral(game, 0, "Cao Ren");
  give(game, 0, "Dodge", "diamond", 3);
  deckTop(game, [["Attack", "spade", 7], ["Peach", "heart", 3],
    ["Dodge", "diamond", 4], ["Kirin Bow", "heart", 5]]);
  game._answers = {
    chooseCards: (prompt) => ({
      cardUids: [prompt.cards.find((c) => c.name === "Kirin Bow").uid],
    }),
    chooseOption: () => ({ optionId: "equip" }),
  };
  await game.finalPhase(caoRen);
  assert.equal(caoRen.flipped, true, "Entrenched flips face-down");
  assert.equal(caoRen.equipment.weapon.name, "Kirin Bow",
    "discarded equipment may be equipped instead");
  assert.equal(caoRen.hand.length, 1 + 3, "drew 4, equipped 1");
  game._answers = {};
  await game.takeTurn(caoRen);
  assert.equal(caoRen.flipped, false, "flips up and skips the turn");
  assert.equal(caoRen.hand.length, 4, "no draw on the skipped turn");
  // Both Godspeed options in one turn.
  clearZones(game);
  const xiahou2 = setGeneral(game, 0, "Xiahou Yuan");
  const far2 = setGeneral(game, 2, "Zhang Fei");
  equip(game, 0, "Kirin Bow");
  give(game, 0, "Dodge", "diamond", 2);
  game.currentSeat = 0;
  game._answers = { target: 2 };
  await game.takeTurn(xiahou2);
  assert.equal(far2.hp, far2.maxHp - 2,
    "Godspeed twice in one turn, Play Phase skipped");
  assert.equal(xiahou2.equipment.weapon, null,
    "equipment discarded for the second Godspeed");

});

test("Wind Huang Zhong Fearsome Archer and Wei Yan Frenzied Bone", async () => {
  const game = await expansionGame(103);
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const huang = setGeneral(game, 0, "Huang Zhong");
  const target = setGeneral(game, 1, "Zhang Fei");
  const attack = give(game, 0, "Attack", "spade", 7);
  give(game, 1, "Dodge", "diamond", 2);
  give(game, 1, "Dodge", "diamond", 3);
  give(game, 1, "Peach", "heart", 3);
  give(game, 1, "Peach", "heart", 4);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(huang)
    .find((a) => a.asName === "Attack" && a.cardUid === attack.uid);
  await game.executeAction(huang, action, [1], []);
  assert.equal(target.hp, target.maxHp - 1,
    "hand count at least Huang Zhong HP makes the Attack undodgeable");
  assert.equal(target.hand.length, 4, "no Dodge was spent");

  clearZones(game);
  const weiYan = setGeneral(game, 0, "Wei Yan");
  const victim = setGeneral(game, 1, "Zhang Fei");
  weiYan.hp = 2;
  await game.dealDamage(victim, 1, weiYan, { cardName: "Attack" });
  assert.equal(weiYan.hp, 3, "Frenzied Bone heals within distance 1");
});

test("Wind Xiao Qiao Heavenly Scent with Rosy Cheeks", async () => {
  const game = await expansionGame(107);
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Minister", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const xiao = setGeneral(game, 1, "Xiao Qiao");
  const monarch = setGeneral(game, 2, "Liu Bei");
  monarch.hp = 3;
  // A spade counts as a Heart for Xiao Qiao.
  give(game, 1, "Attack", "spade", 7);
  const handBefore = monarch.hand.length;
  await game.dealDamage(xiao, 2, attacker,
    { cardName: "Fire Attack", element: "fire" });
  assert.equal(xiao.hp, xiao.maxHp, "damage prevented");
  assert.equal(xiao.hand.length, 0, "spade Heart discarded");
  assert.equal(monarch.hp, 1, "damage transferred, element dropped");
  assert.equal(monarch.hand.length, handBefore + 4,
    "draws HP missing after damage (5 max as Monarch, 1 left)");
});

test("Wind Zhou Tai Undying Scar and Inspiring", async () => {
  const game = await expansionGame(109);
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const monarch = setGeneral(game, 0, "Liu Bei");
  const zhou = setGeneral(game, 1, "Zhou Tai");
  game.addMarker(zhou, "Scar", makeCard("Attack", "spade", 7));
  zhou.hp = 1;
  deckTop(game, [["Dodge", "diamond", 8]]);
  await game.dealDamage(zhou, 1, monarch, { cardName: "Attack" });
  assert.equal(zhou.alive, true);
  assert.equal(zhou.hp, 1, "Undying restores to 1 HP");
  assert.equal(game.markerCount(zhou, "Scar"), 2);
  assert.equal(game.handLimit(zhou), 2, "hand limit equals Scar count");
  // Duplicate rank kills.
  zhou.hp = 1;
  deckTop(game, [["Peach", "heart", 7]]);
  await game.dealDamage(zhou, 1, monarch, { cardName: "Attack" });
  assert.equal(zhou.alive, false, "second Scar of the same rank kills");

  clearZones(game);
  const zhou2 = setGeneral(game, 1, "Zhou Tai");
  monarch.hand = [];
  deckTop(game, [["Attack", "spade", 7], ["Dodge", "diamond", 2]]);
  game.currentSeat = 0;
  await game.finalPhase(monarch);
  assert.equal(zhou2.hp, zhou2.maxHp - 1, "Inspiring loses 1 HP");
  assert.equal(monarch.hand.length, 2, "empty-handed player draws 2");
});

test("Wind Zhang Jiao Thunder Strike and Yellow Sky", async () => {
  const game = await expansionGame(113);
  clearZones(game);
  setRoles(game, ["Monarch", "Rebel", "Minister", "Minister", "Turncoat"]);
  const monarch = setGeneral(game, 0, "Zhang Fei");
  const zhang = setGeneral(game, 1, "Zhang Jiao");
  zhang.hp = 2;
  give(game, 1, "Dodge", "diamond", 2);
  const attack = give(game, 0, "Attack", "spade", 7);
  deckTop(game, [["Attack", "spade", 8]]);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(monarch)
    .find((a) => a.asName === "Attack" && a.cardUid === attack.uid);
  await game.executeAction(monarch, action, [1], []);
  assert.equal(zhang.hp, 2, "Dodge worked");
  assert.equal(monarch.hp, monarch.maxHp - 2,
    "spade judgement deals 2 thunder damage to the attacker");

  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const zhangMonarch = setGeneral(game, 0, "Zhang Jiao");
  const giver = setGeneral(game, 1, "Dong Zhuo");
  const lightning = give(game, 1, "Lightning", "spade", 1);
  give(game, 1, "Dodge", "diamond", 2);
  game.currentSeat = 1;
  const gift = actionFor(game, giver, "Yellow Sky");
  assert.ok(gift, "Yellow Sky action on the Qun player panel");
  await game.executeAction(giver, gift, [0], [lightning.uid]);
  assert.ok(zhangMonarch.hand.some((c) => c.uid === lightning.uid));
  assert.ok(!actionFor(game, giver, "Yellow Sky"),
    "once per Play Phase");
});

test("Wind Yu Ji Bewilder true Heart resolves, false feeds doubters", async () => {
  const game = await humanGame(127);
  clearZones(game);
  setRoles(game, ["Monarch", "Rebel", "Rebel", "Minister", "Turncoat"]);
  const yu = setGeneral(game, 0, "Yu Ji");
  const target = setGeneral(game, 1, "Zhang Fei");
  const duel = give(game, 0, "Attack", "heart", 10);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = actionFor(game, yu, "Bewilder");
  assert.ok(action.bewilderNames.includes("Duel"));
  assert.ok(!action.bewilderNames.includes("Acedia"),
    "delayed Spells cannot be named");
  game._answers = { target: 1, option: "Attack" };
  const hpBefore = game.players.map((p) => p.hp);
  await game.executeAction(yu, action, [], [duel.uid]);
  assert.equal(target.hp, hpBefore[1] - 2,
    "doubter loses 1, then the true Heart Attack still resolves");
  assert.equal(game.players[2].hp, hpBefore[2] - 1,
    "each doubter loses 1 HP");

  clearZones(game);
  const yu2 = setGeneral(game, 0, "Yu Ji");
  const fake = give(game, 0, "Dodge", "diamond", 2);
  game._answers = { target: 1, option: "Attack" };
  const handsBefore = game.players.map((p) => p.hand.length);
  const hp2 = game.players.map((p) => p.hp);
  await game.executeAction(yu2, actionFor(game, yu2, "Bewilder"),
    [], [fake.uid]);
  assert.equal(game.players[1].hp, hp2[1], "false card does not resolve");
  assert.equal(game.players[1].hand.length, handsBefore[1] + 1,
    "doubters draw a card");
});

// ---------------- Forest ----------------

test("Forest Xu Huang Cut Supply ignores range", async () => {
  const game = await expansionGame(131);
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  const xu = setGeneral(game, 0, "Xu Huang");
  const far = setGeneral(game, 2, "Zhang Fei");
  const black = give(game, 0, "Attack", "spade", 7);
  give(game, 2, "Dodge", "diamond", 2);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(xu)
    .find((a) => a.asName === "Starvation" && a.cardUid === black.uid);
  assert.ok(action, "black Basic counts as Starvation");
  assert.ok(action.targetSeats.includes(2),
    "range ignored when target hand is at least Xu Huang hand");
  await game.executeAction(xu, action, [2], []);
  assert.equal(far.judgement.length, 1);
  assert.equal(game.delayedName(far.judgement[0]), "Starvation");
});

test("Forest Cao Pi Banishment, Successor, Exalted", async () => {
  const game = await expansionGame(137);
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Minister", "Turncoat"]);
  const source = setGeneral(game, 0, "Zhang Fei");
  const caoPi = setGeneral(game, 1, "Cao Pi");
  const monarch = setGeneral(game, 2, "Liu Bei");
  const handBefore = monarch.hand.length;
  await game.dealDamage(caoPi, 1, source, { cardName: "Attack" });
  assert.equal(monarch.flipped, true, "Banishment flips the target");
  assert.equal(monarch.hand.length, handBefore + 1,
    "target draws X, X missing HP");

  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const caoMonarch = setGeneral(game, 0, "Cao Pi");
  const wei = setGeneral(game, 1, "Zhang Liao");
  const caoHand = caoMonarch.hand.length;
  await game.settleJudgement(wei, makeCard("Attack", "spade", 7));
  assert.equal(caoMonarch.hand.length, caoHand + 1,
    "Exalted: black Wei judgement lets Cao Pi draw");

  clearZones(game);
  setGeneral(game, 0, "Liu Bei");
  const caoPi2 = setGeneral(game, 1, "Cao Pi");
  const dead = setGeneral(game, 2, "Zhang Fei");
  dead.hp = 1;
  give(game, 2, "Dodge", "diamond", 2);
  equip(game, 2, "Kirin Bow");
  const killer = setGeneral(game, 3, "Zhang Fei");
  await game.dealDamage(dead, 1, killer, { cardName: "Attack" });
  assert.equal(dead.alive, false);
  assert.ok(caoPi2.hand.some((c) => c.name === "Dodge"),
    "Successor takes the hand");
  assert.ok(caoPi2.hand.some((c) => c.name === "Kirin Bow"),
    "Successor takes the equipment");
});

test("Forest Zhu Rong Giant Elephant and Fearsome Blade", async () => {
  const game = await expansionGame(139);
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Minister", "Monarch", "Turncoat"]);
  const caster = setGeneral(game, 0, "Zhang Fei");
  const zhu = setGeneral(game, 1, "Zhu Rong");
  const barbarian = give(game, 0, "Barbarian Invasion", "spade", 7);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(caster)
    .find((a) => a.asName === "Barbarian Invasion"
      && a.cardUid === barbarian.uid);
  await game.executeAction(caster, action, [], []);
  assert.equal(zhu.hp, zhu.maxHp, "Giant Elephant immune");
  assert.ok(zhu.hand.some((c) => c.uid === barbarian.uid),
    "Zhu Rong takes the Barbarian Invasion card");

  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const zhu2 = setGeneral(game, 0, "Zhu Rong");
  const target = setGeneral(game, 1, "Zhang Fei");
  const attack = give(game, 0, "Attack", "spade", 7);
  give(game, 0, "Attack", "diamond", 13);
  give(game, 1, "Peach", "heart", 3);
  equip(game, 1, "Kirin Bow");
  game.currentSeat = 0;
  game.phase = "Play";
  const atk = game.legalActions(zhu2)
    .find((a) => a.asName === "Attack" && a.cardUid === attack.uid);
  await game.executeAction(zhu2, atk, [1], []);
  assert.equal(target.hp, target.maxHp - 1, "Attack lands");
  assert.equal(target.equipment.weapon, null,
    "Fearsome Blade Points Duel win takes a target card");
  assert.ok(zhu2.hand.some((c) => c.name === "Kirin Bow"));
});

test("Forest Meng Huo Culprit source and Arise Again", async () => {
  const game = await expansionGame(149);
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Minister", "Monarch", "Turncoat"]);
  const caster = setGeneral(game, 0, "Zhang Fei");
  const meng = setGeneral(game, 1, "Meng Huo");
  const victim = setGeneral(game, 2, "Zhao Yun");
  const barbarian = give(game, 0, "Barbarian Invasion", "spade", 7);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(caster)
    .find((a) => a.asName === "Barbarian Invasion"
      && a.cardUid === barbarian.uid);
  await game.executeAction(caster, action, [], []);
  assert.equal(meng.hp, meng.maxHp, "Culprit immune");
  assert.equal(victim.hp, victim.maxHp - 1);
  assert.equal(meng.stats.damageDealt, 3,
    "Meng Huo counts as the damage source for every victim");
  assert.equal(caster.stats.damageDealt, 0);

  clearZones(game);
  const meng2 = setGeneral(game, 1, "Meng Huo");
  meng2.hp = 2;
  deckTop(game, [["Peach", "heart", 3], ["Attack", "spade", 7]]);
  await game.drawPhase(meng2);
  assert.equal(meng2.hp, 3, "revealed Heart heals 1");
  assert.equal(meng2.hand.length, 1, "remaining revealed card to hand");
  assert.equal(meng2.hand[0].suit, "spade");
});

test("Forest Sun Jian Heroic Spirit and Break Captivity", async () => {
  const game = await expansionGame(151);
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const sun = setGeneral(game, 0, "Sun Jian");
  const monarch = setGeneral(game, 1, "Liu Bei");
  sun.hp = 2;
  give(game, 1, "Dodge", "diamond", 2);
  await game.preparationPhase(sun);
  assert.equal(monarch.hand.length, 2,
    "ally draws X then discards 1, net +1 from 1");

  clearZones(game);
  const sun2 = setGeneral(game, 0, "Sun Jian");
  const rebel = setGeneral(game, 2, "Zhang Fei");
  rebel.hp = 1;
  const hands = game.players.map((p) => p.hand.length);
  await game.dealDamage(rebel, 1, sun2, { cardName: "Attack" });
  assert.equal(rebel.alive, false);
  for (const p of game.alivePlayers()) {
    const expected = hands[p.seat] + 1
      + (p.seat === sun2.seat ? 3 : 0);
    assert.equal(p.hand.length, expected,
      `Break Captivity first use draws 1 for seat ${p.seat}`);
  }
  // Eliminated branch: second use draws 2 for everyone living.
  sun2.hp = 1;
  sun2.hand = [];
  const hands2 = game.players.map((p) => p.hand.length);
  await game.dealDamage(sun2, 1, game.players[3],
    { cardName: "Attack" });
  assert.equal(sun2.alive, false);
  for (const p of game.alivePlayers()) {
    assert.equal(p.hand.length, hands2[p.seat] + 2,
      "Break Captivity second use draws 2");
  }
});

test("Forest Lu Su Altruism and Association", async () => {
  const game = await expansionGame(157);
  clearZones(game);
  const lu = setGeneral(game, 0, "Lu Su");
  give(game, 0, "Dodge", "diamond", 2);
  give(game, 0, "Dodge", "diamond", 3);
  give(game, 1, "Peach", "heart", 3);
  give(game, 1, "Peach", "heart", 4);
  await game.drawPhase(lu);
  assert.equal(lu.hand.length, 3, "drew 4 to 6, gave half away");
  assert.equal(game.players[2].hand.length
    + game.players[3].hand.length
    + game.players[4].hand.length, 3,
  "fewest-hand player received 3");

  clearZones(game);
  const lu2 = setGeneral(game, 0, "Lu Su");
  give(game, 0, "Dodge", "diamond", 2);
  give(game, 0, "Dodge", "diamond", 3);
  give(game, 1, "Peach", "heart", 3);
  give(game, 2, "Attack", "spade", 7);
  give(game, 2, "Attack", "spade", 8);
  give(game, 2, "Attack", "spade", 9);
  game.currentSeat = 0;
  const action = actionFor(game, lu2, "Association");
  await game.executeAction(lu2, action, [1, 2],
    lu2.hand.map((c) => c.uid));
  assert.equal(game.players[1].hand.length, 3, "hands exchanged");
  assert.equal(game.players[2].hand.length, 1);
  assert.equal(lu2.hand.length, 0, "discarded the difference");
});

test("Forest Jia Xu Iron Curtain, Perfect Murder, Total Chaos", async () => {
  const game = await expansionGame(163);
  clearZones(game);
  const caster = setGeneral(game, 0, "Zhang Fei");
  const jia = setGeneral(game, 1, "Jia Xu");
  const blackDuel = give(game, 0, "Duel", "spade", 1);
  const redDuel = give(game, 0, "Duel", "diamond", 1);
  game.currentSeat = 0;
  const blackAction = game.legalActions(caster)
    .find((a) => a.asName === "Duel" && a.cardUid === blackDuel.uid);
  assert.ok(!blackAction.targetSeats.includes(1),
    "black Spell cannot target Jia Xu");
  const redAction = game.legalActions(caster)
    .find((a) => a.asName === "Duel" && a.cardUid === redDuel.uid);
  assert.ok(redAction.targetSeats.includes(1));

  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const jia2 = setGeneral(game, 0, "Jia Xu");
  const dying = setGeneral(game, 2, "Zhang Fei");
  dying.hp = 1;
  give(game, 1, "Peach", "heart", 3);
  game.currentSeat = 0;
  await game.dealDamage(dying, 1, jia2, { cardName: "Attack" });
  assert.equal(dying.alive, false,
    "Perfect Murder bars the Minister Peach during Jia Xu turn");
  assert.equal(game.players[1].hand.length, 1, "Peach unspent");

  clearZones(game);
  const jia3 = setGeneral(game, 0, "Jia Xu");
  for (const p of game.players) { p.hp = p.maxHp; p.alive = true; }
  game.currentSeat = 0;
  const chaos = actionFor(game, jia3, "Total Chaos");
  await game.executeAction(jia3, chaos, [], []);
  for (const p of game.players.slice(1)) {
    assert.equal(p.hp, p.maxHp - 1,
      "no Attack to play means lose 1 HP");
  }
  assert.ok(!actionFor(game, jia3, "Total Chaos"), "limited once");
});

test("Forest Dong Zhuo Drunkard, Lust, Breakdown, Tyrant", async () => {
  const game = await expansionGame(167);
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const qun = setGeneral(game, 0, "Pang De");
  const dong = setGeneral(game, 1, "Dong Zhuo");
  assert.equal(dong.maxHp, 9, "Dong Zhuo Monarch 9 HP");
  dong.hp = 7;
  deckTop(game, [["Attack", "spade", 7]]);
  await game.dealDamage(game.players[2], 1, qun, { cardName: "Attack" });
  assert.equal(dong.hp, 8, "Tyrant spade judgement heals Dong Zhuo");

  clearZones(game);
  const dong2 = setGeneral(game, 1, "Dong Zhuo");
  const spade = give(game, 1, "Attack", "spade", 7);
  game.currentSeat = 1;
  const wine = game.legalActions(dong2)
    .find((a) => a.asName === "Wine" && a.cardUid === spade.uid);
  assert.ok(wine, "Drunkard spade counts as Wine");
  assert.ok(game.peachOptions(dong2, dong2)
    .some((o) => o.asName === "Wine"), "dying Wine through Drunkard");

  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const female = setGeneral(game, 0, "Da Qiao");
  const dong3 = setGeneral(game, 1, "Dong Zhuo");
  const attack = give(game, 0, "Attack", "heart", 10);
  give(game, 1, "Dodge", "diamond", 2);
  game.currentSeat = 0;
  game.phase = "Play";
  const atk = game.legalActions(female)
    .find((a) => a.asName === "Attack" && a.cardUid === attack.uid);
  await game.executeAction(female, atk, [1], []);
  assert.equal(dong3.hp, dong3.maxHp - 1,
    "Lust demands 2 Dodges from a female attacker");

  clearZones(game);
  const dong4 = setGeneral(game, 1, "Dong Zhuo");
  dong4.breakdownAbove5 = 0;
  dong4.breakdownLastMode = null;
  await game.finalPhase(dong4);
  // v3.1.0 Breakdown sequence: above 5 HP the bot alternates,
  // losing HP first, then reducing max HP.
  assert.equal(dong4.hp, 8, "Breakdown loses HP first above 5");
  assert.equal(dong4.maxHp, 9);
  await game.finalPhase(dong4);
  assert.equal(dong4.maxHp, 8,
    "Breakdown then reduces max HP when not at lowest HP");
});

// ---------------- Fire ----------------

test("Fire Dian Wei Assault and Xun Yu Tiger against Wolf, Eternal Loyalty", async () => {
  const game = await expansionGame(173);
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const dian = setGeneral(game, 0, "Dian Wei");
  const monarch = setGeneral(game, 1, "Liu Bei");
  game.currentSeat = 0;
  const action = actionFor(game, dian, "Assault");
  await game.executeAction(dian, action, [1], []);
  assert.equal(monarch.hp, monarch.maxHp - 1);
  assert.equal(dian.hp, dian.maxHp - 1, "paid 1 HP with no weapon card");
  assert.ok(!actionFor(game, dian, "Assault"), "once per Play Phase");

  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  const xun = setGeneral(game, 0, "Xun Yu");
  const target = setGeneral(game, 1, "Zhang Fei");
  const monarch2 = setGeneral(game, 2, "Liu Bei");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 1, "Dodge", "diamond", 2);
  xun.stats.damageDealt = 0;
  game.currentSeat = 0;
  const tiger = actionFor(game, xun, "Tiger against Wolf");
  assert.ok(tiger.targetSeats.includes(1), "target HP greater than Xun Yu");
  await game.executeAction(xun, tiger, [1], []);
  assert.equal(monarch2.hp, monarch2.maxHp - 1,
    "winning makes the target damage a chosen player in range");
  assert.equal(xun.stats.damageDealt, 0, "target is the damage source");

  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const xun2 = setGeneral(game, 0, "Xun Yu");
  const monarch3 = setGeneral(game, 1, "Liu Bei");
  give(game, 1, "Dodge", "diamond", 2);
  await game.dealDamage(xun2, 1, game.players[2], { cardName: "Attack" });
  assert.equal(monarch3.hand.length, monarch3.maxHp,
    "Eternal Loyalty draws up to maximum HP");
});

test("Fire Pang Tong Chain Stratagems and Nirvana full reset", async () => {
  const game = await expansionGame(179);
  clearZones(game);
  const pang = setGeneral(game, 0, "Pang Tong");
  const club = give(game, 0, "Attack", "club", 2);
  game.currentSeat = 0;
  const chains = game.legalActions(pang)
    .find((a) => a.asName === "Iron Chains" && a.cardUid === club.uid);
  assert.ok(chains, "club hand card counts as Iron Chains");
  assert.equal(chains.minTargets, 0, "zero targets reforges");

  clearZones(game);
  const pang2 = setGeneral(game, 0, "Pang Tong");
  pang2.hp = 1;
  pang2.chained = true;
  pang2.flipped = true;
  equip(game, 0, "Kirin Bow");
  // v3.1.0 Nirvana timing: a Peach that saves him alone is
  // spent first and preserves Nirvana, so the full reset is
  // tested with no Peach in hand.
  give(game, 0, "Dodge", "diamond", 2);
  const acedia = makeCard("Acedia", "spade", 6);
  acedia.asDelayed = "Acedia";
  pang2.judgement.push(acedia);
  game.addMarker(pang2, "Farmland", makeCard("Attack", "spade", 7));
  await game.dealDamage(pang2, 1, game.players[1],
    { cardName: "Attack" });
  assert.equal(pang2.alive, true);
  assert.equal(pang2.hp, 3, "Nirvana heals to 3");
  assert.equal(pang2.hand.length, 3, "draws 3");
  assert.equal(pang2.chained, false);
  assert.equal(pang2.flipped, false);
  assert.equal(game.equipCards(pang2).length, 0);
  assert.equal(pang2.judgement.length, 0);
  assert.equal(game.markerCount(pang2, "Farmland"), 0);
  pang2.hp = 1;
  pang2.hand = [];
  await game.dealDamage(pang2, 1, game.players[1],
    { cardName: "Attack" });
  assert.equal(pang2.alive, false, "Nirvana is limited once");
});

test("Fire Wolong Zhuge Eight Trigrams, Arson, See Through", async () => {
  const game = await expansionGame(181);
  clearZones(game);
  const wolong = setGeneral(game, 0, "Wolong Zhuge");
  assert.ok(game.respondOptions(wolong, "Dodge")
    .some((o) => o.asName === "Eight Trigrams"),
  "virtual Eight Trigrams without armor");
  equip(game, 0, "Nio Shield");
  assert.ok(!game.respondOptions(wolong, "Dodge")
    .some((o) => o.asName === "Eight Trigrams"),
  "equipped armor replaces the virtual one");
  clearZones(game);
  const wolong2 = setGeneral(game, 0, "Wolong Zhuge");
  const red = give(game, 0, "Attack", "heart", 10);
  game.currentSeat = 0;
  give(game, 1, "Peach", "heart", 3);
  assert.ok(game.legalActions(wolong2)
    .some((a) => a.asName === "Flame Tactic" && a.cardUid === red.uid),
  "Arson red hand card as Flame Tactic");

  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  const caster = setGeneral(game, 0, "Zhang Fei");
  const wolong3 = setGeneral(game, 1, "Wolong Zhuge");
  give(game, 1, "Attack", "spade", 7);
  const duel = give(game, 0, "Duel", "diamond", 1);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(caster)
    .find((a) => a.asName === "Duel" && a.cardUid === duel.uid);
  await game.executeAction(caster, action, [1], []);
  assert.equal(wolong3.hp, wolong3.maxHp,
    "See Through black card Negates the Duel");
  assert.equal(wolong3.hand.length, 0);
});

test("Fire Taishi Ci Justice of Heaven win and lose", async () => {
  const game = await expansionGame(191);
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  const taishi = setGeneral(game, 0, "Taishi Ci");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 0, "Attack", "spade", 7);
  give(game, 1, "Dodge", "diamond", 2);
  game.currentSeat = 0;
  game.phase = "Play";
  await game.executeAction(taishi,
    actionFor(game, taishi, "Justice of Heaven"), [1], []);
  assert.equal(taishi.flags.justiceWin, true);
  const attack = game.legalActions(taishi)
    .find((a) => a.asName === "Attack");
  assert.ok(attack.targetSeats.includes(2),
    "unlimited range reaches across the table");
  assert.equal(attack.maxTargets, 2, "each Attack gains a target");

  clearZones(game);
  const taishi2 = setGeneral(game, 0, "Taishi Ci");
  give(game, 0, "Dodge", "diamond", 2);
  give(game, 0, "Attack", "spade", 7);
  give(game, 1, "Attack", "diamond", 13);
  game.currentSeat = 0;
  await game.executeAction(taishi2,
    actionFor(game, taishi2, "Justice of Heaven"), [1], []);
  assert.equal(taishi2.flags.justiceNoAttack, true);
  assert.equal(game.respondOptions(taishi2, "Attack").length, 0,
    "losing bars Attack use this turn");
  assert.ok(!game.legalActions(taishi2)
    .some((a) => a.asName === "Attack"));
});

test("Fire Pang De Horse Riding and Horse Archery", async () => {
  const game = await expansionGame(193);
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const pang = setGeneral(game, 0, "Pang De");
  const target = setGeneral(game, 2, "Zhang Fei");
  assert.equal(game.distance(0, 2), 1, "Horse Riding outgoing -1");
  assert.equal(game.distance(2, 0), 2, "incoming distance unchanged");
  const attack = give(game, 0, "Attack", "spade", 7);
  give(game, 2, "Dodge", "diamond", 2);
  equip(game, 2, "Jue Ying");
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(pang)
    .find((a) => a.asName === "Attack" && a.cardUid === attack.uid);
  await game.executeAction(pang, action, [2], []);
  assert.equal(target.hp, target.maxHp - 1,
    "equipment discarded means no Dodge");
  assert.equal(target.equipment.plusMount, null);

  clearZones(game);
  const pang2 = setGeneral(game, 0, "Pang De");
  const target2 = setGeneral(game, 1, "Zhang Fei");
  const attack2 = give(game, 0, "Attack", "spade", 8);
  give(game, 1, "Peach", "heart", 3);
  game.currentSeat = 0;
  const action2 = game.legalActions(pang2)
    .find((a) => a.asName === "Attack" && a.cardUid === attack2.uid);
  await game.executeAction(pang2, action2, [1], []);
  assert.ok(target2.hand.some((c) => c.uid === attack2.uid),
    "non-equipment discard gives the target the Attack card");
});

test("Fire Hu Lang Twin Heroic Duo and Yuan Shao Random Attack, Descent", async () => {
  const game = await expansionGame(197);
  clearZones(game);
  const huLang = setGeneral(game, 0, "Yan Liang & Wen Chou");
  assert.equal(huLang.name, "Hu Lang Twin");
  give(game, 0, "Attack", "spade", 7);
  deckTop(game, [["Peach", "heart", 3]]);
  await game.drawPhase(huLang);
  assert.equal(huLang.hand.length, 2, "obtains the judgement card");
  game.currentSeat = 0;
  const duel = game.legalActions(huLang)
    .find((a) => a.asName === "Duel" && a.viaSkill === "Heroic Duo");
  assert.ok(duel, "black hand card counts as Duel after red judgement");

  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const yuan = setGeneral(game, 0, "Yuan Shao");
  setGeneral(game, 1, "Dong Zhuo");
  setGeneral(game, 2, "Pang De");
  const qunCount = game.alivePlayers()
    .filter((q) => q.kingdom === "Qun").length;
  assert.equal(game.handLimit(yuan), yuan.hp + 2 * qunCount,
    "Descent +2 per living Qun player");
  const a = give(game, 0, "Attack", "spade", 7);
  const b = give(game, 0, "Attack", "spade", 8);
  game.currentSeat = 0;
  const action = actionFor(game, yuan, "Random Attack");
  await game.executeAction(yuan, action, [], [a.uid, b.uid]);
  assert.equal(game.players[2].hp, game.players[2].maxHp - 1,
    "two same-suit cards resolve as Raining Arrows");
});

// ---------------- Mountain ----------------

test("Mountain Zhang He Flexibility skip Draw and skip Play move", async () => {
  const game = await humanGame(199);
  clearZones(game);
  const zhang = setGeneral(game, 0, "Zhang He");
  give(game, 0, "Dodge", "diamond", 2);
  give(game, 0, "Dodge", "diamond", 3);
  give(game, 1, "Peach", "heart", 3);
  give(game, 2, "Peach", "heart", 4);
  game.currentSeat = 0;
  game._answers = {
    chooseCards: (prompt) => /skip your Draw phase/.test(prompt.title)
      ? { cardUids: [prompt.cardUids[0]] } : { decline: true },
    targets: [1, 2],
  };
  await game.takeTurn(zhang);
  assert.equal(game.players[1].hand.length, 0);
  assert.equal(game.players[2].hand.length, 0);
  assert.equal(zhang.hand.length, 3,
    "discard 1 to skip Draw, take 2 hand cards");

  clearZones(game);
  const zhang2 = setGeneral(game, 0, "Zhang He");
  give(game, 0, "Dodge", "diamond", 2);
  const weapon = equip(game, 1, "Kirin Bow");
  game.currentSeat = 0;
  game._answers = {
    chooseCards: (prompt) => /skip your Play phase/.test(prompt.title)
      ? { cardUids: [prompt.cardUids[0]] } : { decline: true },
    chooseOption: () => ({ optionId: weapon.uid }),
    target: 0,
  };
  await game.takeTurn(zhang2);
  assert.equal(zhang2.equipment.weapon.uid, weapon.uid,
    "skipping Play moves a field card to another player");
  assert.equal(game.players[1].equipment.weapon, null);
});

test("Mountain Deng Ai Farmsteading, Pathfinder, Raid", async () => {
  const game = await expansionGame(211);
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Minister", "Turncoat"]);
  const thief = setGeneral(game, 0, "Zhang Fei");
  const deng = setGeneral(game, 1, "Deng Ai");
  give(game, 1, "Peach", "heart", 3);
  game.currentSeat = 0;
  deckTop(game, [["Attack", "spade", 7]]);
  await game.takeCardFrom(thief, deng, "steal", "Steal");
  await game.processFarmQueue();
  assert.equal(game.markerCount(deng, "Farmland"), 1,
    "non-Heart judgement becomes a Farmland");
  assert.equal(game.distance(1, 3), 1, "Farmland reduces outgoing distance");
  assert.equal(game.distance(3, 1), 2, "incoming distance unchanged");

  game.addMarker(deng, "Farmland", makeCard("Attack", "spade", 8));
  game.addMarker(deng, "Farmland", makeCard("Attack", "spade", 9));
  const maxBefore = deng.maxHp;
  await game.preparationPhase(deng);
  assert.equal(deng.maxHp, maxBefore - 1, "Pathfinder loses 1 max HP");
  assert.equal(game.hasSkill(deng, "Raid"), true);
  give(game, 2, "Peach", "heart", 4);
  game.currentSeat = 1;
  const raid = actionFor(game, deng, "Raid");
  assert.ok(raid, "Raid action with Farmlands");
  await game.executeAction(deng, raid, [2], []);
  assert.ok(deng.hand.some((c) => c.name === "Peach"),
    "Farmland used as Steal");
  assert.equal(game.markerCount(deng, "Farmland"), 2);
});

test("Mountain Jiang Wei Provocation and Legacy awakening Stargazing", async () => {
  const game = await expansionGame(223);
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const jiang = setGeneral(game, 0, "Jiang Wei");
  const monarch = setGeneral(game, 1, "Liu Bei");
  give(game, 1, "Peach", "heart", 3);
  game.currentSeat = 0;
  assert.equal(game.hasSkill(jiang, "Stargazing"), false,
    "Stargazing locked before awakening");
  const action = actionFor(game, jiang, "Provocation");
  assert.ok(action.targetSeats.includes(1),
    "target has Jiang Wei in Attack Range");
  await game.executeAction(jiang, action, [1], []);
  assert.equal(monarch.hand.length, 0,
    "no Attack played, Jiang Wei discards one of their cards");

  clearZones(game);
  const jiang2 = setGeneral(game, 0, "Jiang Wei");
  deckTop(game, [["Attack", "spade", 7], ["Dodge", "diamond", 2],
    ["Peach", "heart", 3], ["Duel", "spade", 1],
    ["Negation", "spade", 11], ["Steal", "spade", 3],
    ["Acedia", "spade", 6]]);
  await game.preparationPhase(jiang2);
  assert.equal(game.isAwakened(jiang2, "Legacy"), true);
  assert.equal(jiang2.maxHp, 3, "Legacy reduces maximum HP by 1");
  assert.equal(game.hasSkill(jiang2, "Stargazing"), true);
  assert.equal(jiang2.hand.length, 2, "drew 2 through Legacy");
});

test("Mountain Liu Shan Relish and Delegation extra turn", async () => {
  const game = await expansionGame(227);
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const liu = setGeneral(game, 1, "Liu Shan");
  const attack = give(game, 0, "Attack", "spade", 7);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(attacker)
    .find((a) => a.asName === "Attack" && a.cardUid === attack.uid);
  await game.executeAction(attacker, action, [1], []);
  assert.equal(liu.hp, liu.maxHp,
    "Relish: no Basic card to discard, Attack has no effect");

  const human = await humanGame(229);
  clearZones(human);
  setRoles(human, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const liu2 = setGeneral(human, 0, "Liu Shan");
  liu2.hp = 2;
  give(human, 0, "Dodge", "diamond", 2);
  give(human, 0, "Dodge", "diamond", 3);
  give(human, 0, "Dodge", "diamond", 4);
  give(human, 0, "Dodge", "diamond", 5);
  human.currentSeat = 0;
  human._answers = { target: 1 };
  await human.takeTurn(liu2);
  assert.deepEqual(human.extraTurnQueue, [1],
    "Delegation grants the extra turn");
  assert.equal(liu2.hand.length, 2,
    "drew to 6, Discard limit was max HP 3, then 1 discarded in Final");
});

test("Mountain Sun Ce Fervor, Aura awakening, Hegemony action", async () => {
  const game = await expansionGame(233);
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const sun = setGeneral(game, 0, "Sun Ce");
  const monarch = setGeneral(game, 1, "Liu Bei");
  const attack = give(game, 0, "Attack", "heart", 10);
  game.currentSeat = 0;
  game.phase = "Play";
  const action = game.legalActions(sun)
    .find((a) => a.asName === "Attack" && a.cardUid === attack.uid);
  await game.executeAction(sun, action, [1], []);
  assert.equal(sun.hand.length, 1, "Fervor draws on a red Attack");
  assert.equal(monarch.hp, monarch.maxHp - 1);

  clearZones(game);
  const sun2 = setGeneral(game, 0, "Sun Ce");
  sun2.hp = 2;
  await game.preparationPhase(sun2);
  assert.equal(game.isAwakened(sun2, "Aura"), true);
  assert.equal(sun2.maxHp, 3);
  assert.equal(game.hasSkill(sun2, "Heroic"), true);
  assert.equal(game.hasSkill(sun2, "Heroic Spirit"), true);

  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const sunMonarch = setGeneral(game, 0, "Sun Ce");
  const wu = setGeneral(game, 1, "Zhou Yu");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 1, "Dodge", "diamond", 2);
  game.currentSeat = 1;
  const hegemony = actionFor(game, wu, "Hegemony");
  assert.ok(hegemony, "Hegemony action on the Wu player panel");
  await game.executeAction(wu, hegemony, [0], []);
  assert.equal(sunMonarch.hand.length, 2,
    "Sun Ce wins the Points Duel and obtains both cards");
});

test("Mountain Shuang Zhang Blunt Advice and Stabilization", async () => {
  const game = await expansionGame(239);
  clearZones(game);
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const shuang = setGeneral(game, 0, "Zhang Zhao & Zhang Hong");
  assert.equal(shuang.name, "Shuang Zhang");
  const monarch = setGeneral(game, 1, "Liu Bei");
  const weapon = give(game, 0, "Kirin Bow", "heart", 5);
  game.currentSeat = 0;
  const action = actionFor(game, shuang, "Blunt Advice");
  await game.executeAction(shuang, action, [1], [weapon.uid]);
  assert.equal(monarch.equipment.weapon.uid, weapon.uid);
  assert.equal(shuang.hand.length, 1, "draws a card after placing");

  clearZones(game);
  const shuang2 = setGeneral(game, 0, "Zhang Zhao & Zhang Hong");
  const turn = setGeneral(game, 1, "Zhang Fei");
  turn.hp = 2;
  give(game, 1, "Dodge", "diamond", 2);
  give(game, 1, "Dodge", "diamond", 3);
  give(game, 1, "Peach", "heart", 3);
  give(game, 1, "Peach", "heart", 4);
  game.currentSeat = 1;
  await game.discardPhase(turn);
  await game.stabilizationCheck(turn);
  assert.equal(turn.hand.length, 3,
    "discarded to 2, one card given back");
  assert.equal(shuang2.hand.length, 1,
    "remaining discarded card obtained");
});

test("Mountain Cai Wenji Lament and Broken Heart", async () => {
  const game = await expansionGame(241);
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const victim = setGeneral(game, 1, "Zhao Yun");
  const cai = setGeneral(game, 2, "Cai Wenji");
  give(game, 2, "Lightning", "spade", 1);
  give(game, 0, "Peach", "heart", 3);
  give(game, 0, "Peach", "heart", 4);
  deckTop(game, [["Attack", "club", 2]]);
  await game.dealDamage(victim, 1, attacker,
    { cardName: "Attack", isAttack: true });
  assert.equal(cai.hand.length, 0, "Lament cost discarded");
  assert.equal(attacker.hand.length, 0,
    "club judgement makes the attacker discard 2");

  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Minister", "Turncoat"]);
  const attacker2 = setGeneral(game, 0, "Zhang Fei");
  const victim2 = setGeneral(game, 1, "Zhao Yun");
  const caiFlip = setGeneral(game, 2, "Cai Wenji");
  give(game, 2, "Lightning", "spade", 1);
  deckTop(game, [["Attack", "spade", 7]]);
  await game.dealDamage(victim2, 1, attacker2,
    { cardName: "Attack", isAttack: true });
  assert.equal(attacker2.flipped, true,
    "spade Lament flips the attacker");
  assert.equal(caiFlip.hand.length, 0);

  clearZones(game);
  const killer = setGeneral(game, 0, "Zhang Fei");
  const cai2 = setGeneral(game, 2, "Cai Wenji");
  cai2.hp = 1;
  await game.dealDamage(cai2, 1, killer, { cardName: "Attack" });
  assert.equal(cai2.alive, false);
  assert.equal(killer.skillsLost, true, "Broken Heart strips all skills");
  assert.equal(game.hasSkill(killer, "Battle Cry"), false);
});
