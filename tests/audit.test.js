import test from "node:test";
import assert from "node:assert/strict";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, CARD_INFO, buildDeck } from "../src/data.js";

// Tests for Jason's QUESTIONS.md answers and the expanded RULEBOOK.md,
// GAMECARDS.md, and GENERALS.md wording. Q numbers match QUESTIONS.md.

async function botGame(seed, playerCount = 5) {
  const game = new Game({
    allBots: true,
    playerCount,
    rng: seededRng(seed),
    adapter: {
      ask: async () => { throw new Error("Human prompt reached in a bot game."); },
    },
  });
  await game.setupGame();
  return game;
}

async function humanGame(seed, ask, playerCount = 5) {
  const game = new Game({
    playerCount,
    humanSeat: 0,
    rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask,
    },
  });
  await game.setupGame();
  return game;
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
function clearZones(game) {
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null, plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.attackedThisTurn = false;
  }
  game.winner = null;
  game.logLines = [];
}
let giveCounter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-audit-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}
function equip(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-audit-${giveCounter++}`;
  const slot = card.subtype === "Weapon" ? "weapon"
    : card.subtype === "Armor" ? "armor"
      : card.mount === "+1" ? "plusMount" : "minusMount";
  game.players[seat].equipment[slot] = card;
  return card;
}

test("Q2 draft: non-Monarch option sets are disjoint, Monarch unpicked return", async () => {
  for (const playerCount of [5, 8]) {
    const game = await botGame(101, playerCount);
    const monarchDraft = game.draftOptions.find((d) => d.role === "Monarch");
    assert.equal(monarchDraft.optionIds.length, 5);
    const trio = ["cao-cao", "liu-bei", "sun-quan"];
    for (const id of trio) assert.ok(monarchDraft.optionIds.includes(id));
    const seen = new Set();
    for (const draft of game.draftOptions) {
      if (draft.role === "Monarch") continue;
      assert.equal(draft.optionIds.length,
        draft.role === "Turncoat" ? 4 : 3, draft.role);
      for (const id of draft.optionIds) {
        assert.ok(!seen.has(id),
          `general ${id} dealt to two non-Monarch players`);
        seen.add(id);
      }
    }
    assert.equal(new Set(game.players.map((p) => p.general.id)).size,
      playerCount);
  }
});

test("Q5 Skip Negation for a Spell suppresses other targets, prompts for self", async () => {
  const prompts = [];
  let negationCard;
  let dodgeCard;
  const game = await humanGame(103, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "respond" && prompt.need === "Negation") {
      if (prompt.allowSkipRound) return { skipRound: true };
      return { cardUids: [] };
    }
    if (prompt.kind === "respond" && prompt.need === "Dodge") {
      return { cardUids: [dodgeCard.uid] };
    }
    return {};
  });
  clearZones(game);
  for (const p of game.players) setGeneral(game, p.seat, "Zhang Fei");
  // Human sits at seat 2 for this scenario; caster is seat 0.
  for (const p of game.players) p.isHuman = p.seat === 2;
  const human = game.players[2];
  negationCard = give(game, 2, "Negation");
  dodgeCard = give(game, 2, "Dodge");
  for (const p of game.players) p.hp = 4;
  game.currentSeat = 0;
  const raining = buildDeck().find((c) => c.name === "Raining Arrows");
  await game.resolveSpell(game.players[0], raining, "Raining Arrows", []);
  const negationPrompts = prompts.filter(
    (p) => p.kind === "respond" && p.need === "Negation");
  assert.deepEqual(negationPrompts.map((p) => p.targetSeat), [1, 2],
    "prompted for the first target, skipped the rest, prompted for self");
  assert.equal(negationPrompts[0].allowSkipRound, true);
  assert.equal(negationPrompts[0].cardName, "Raining Arrows",
    "button reads Skip Negation for Raining Arrows");
  assert.equal(negationPrompts[0].multiTarget, true);
  assert.equal(negationPrompts[1].allowSkipRound, false);
  const dodgePrompts = prompts.filter(
    (p) => p.kind === "respond" && p.need === "Dodge");
  assert.equal(dodgePrompts.length, 1, "Negation window before Dodge window");
  assert.ok(prompts.indexOf(negationPrompts[1]) < prompts.indexOf(dodgePrompts[0]));
  assert.ok(human.hand.some((c) => c.uid === negationCard.uid),
    "Skip Negation spends no Negation");
});

test("Q5 human without Negation is never prompted", async () => {
  const prompts = [];
  const game = await humanGame(107, async (prompt) => {
    prompts.push(prompt);
    return {};
  });
  clearZones(game);
  for (const p of game.players) setGeneral(game, p.seat, "Zhang Fei");
  game.currentSeat = 1;
  const negated = await game.negationWindow("Duel", 0, 1);
  assert.equal(negated, false);
  assert.equal(prompts.length, 0);
});

test("Q9 Borrowed Sword victim can be the caster", async () => {
  const game = await botGame(109);
  clearZones(game);
  const caster = setGeneral(game, 0, "Zhang Fei");
  const holder = setGeneral(game, 1, "Zhang Fei");
  equip(game, 1, "Kirin Bow");
  // Seat 2 cannot be attacked, so the caster is the holder's only
  // in-range victim besides seat 2. Range 5 reaches everyone, so use
  // a range 1 weapon and block seat 2 with Empty Fortress.
  holder.equipment.weapon = null;
  equip(game, 1, "Zhuge Crossbow");
  setGeneral(game, 2, "Zhuge Liang");
  game.players[2].hand = [];
  give(game, 0, "Borrowed Sword");
  const action = game.legalActions(caster)
    .find((a) => a.asName === "Borrowed Sword");
  assert.ok(action, "Borrowed Sword is legal with only the caster as victim");
  assert.ok(action.targetSeats.includes(1));
});

test("Q10 Q11 order: Deflection, Cavalry, Yin-Yang Swords, then Dodge", async () => {
  const order = [];
  let costCard;
  const game = await humanGame(113, async (prompt) => {
    if (prompt.kind === "yesNo") {
      order.push(prompt.skillName);
      return { yes: true };
    }
    if (prompt.kind === "chooseCards") {
      order.push(prompt.skillName || "chooseCards");
      return { cardUids: [costCard.uid] };
    }
    if (prompt.kind === "chooseTarget") {
      order.push("chooseTarget");
      return { target: 2 };
    }
    if (prompt.kind === "chooseOption") {
      order.push("Yin-Yang Swords");
      return { optionId: "draw" };
    }
    return {};
  });
  clearZones(game);
  const attacker = setGeneral(game, 0, "Ma Chao");
  const daQiao = setGeneral(game, 1, "Da Qiao");
  const zhenJi = setGeneral(game, 2, "Zhen Ji");
  attacker.isHuman = true;
  daQiao.isHuman = true;
  zhenJi.isHuman = true;
  equip(game, 0, "Yin-Yang Swords");
  costCard = give(game, 1, "Attack", "spade");
  give(game, 2, "Dodge");
  zhenJi.hp = 3;
  // Red judgement on top of the deck: Cavalry stops the Dodge.
  game.deck.push(buildDeck().find((c) => c.name === "Peach"));
  game.currentSeat = 0;
  const attack = buildDeck().find((c) => c.name === "Attack" && c.suit === "club");
  await game.resolveAttack(attacker, daQiao, [attack]);
  assert.deepEqual(order,
    ["Deflection", "chooseTarget", "Cavalry", "Yin-Yang Swords"],
    "Deflection is one select Confirm Decline prompt, no yes gate");
  assert.equal(zhenJi.hp, 2, "redirected target takes the damage");
  assert.equal(daQiao.hp, daQiao.maxHp);
});

test("Q10 Green Dragon Blade follow-up targets the redirected player", async () => {
  let costCard;
  let followUp;
  const prompts = [];
  const game = await humanGame(127, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo") return { yes: true };
    if (prompt.kind === "chooseCards") return { cardUids: [costCard.uid] };
    if (prompt.kind === "respond" && prompt.need === "Attack") {
      return { cardUids: [followUp.uid] };
    }
    return {};
  });
  clearZones(game);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const daQiao = setGeneral(game, 1, "Da Qiao");
  const victim = setGeneral(game, 2, "Zhang Fei");
  attacker.isHuman = true;
  daQiao.isHuman = true;
  equip(game, 0, "Green Dragon Blade");
  costCard = give(game, 1, "Attack", "spade");
  followUp = give(game, 0, "Attack", "club");
  give(game, 2, "Dodge");
  victim.hp = 2;
  game.currentSeat = 0;
  const attack = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
  await game.resolveAttack(attacker, daQiao, [attack]);
  assert.equal(victim.hp, 1, "follow-up Attack hits the redirected player");
  assert.equal(daQiao.hp, daQiao.maxHp, "Da Qiao is never re-targeted");
  const greenPrompt = prompts.find(
    (p) => p.kind === "respond" && p.skillName === "Green Dragon Blade");
  assert.ok(greenPrompt, "one select Confirm Decline Attack prompt");
  assert.ok(!prompts.some((p) => p.kind === "yesNo"
    && p.skillName === "Green Dragon Blade"));
});

test("Q13 Rock Cleaving Axe cost cannot be the Axe itself", async () => {
  const prompts = [];
  let handCost;
  let armorCost;
  const game = await humanGame(131, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo") return { yes: true };
    if (prompt.kind === "chooseCards") {
      return { cardUids: [handCost.uid, armorCost.uid] };
    }
    return {};
  });
  clearZones(game);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const target = setGeneral(game, 1, "Zhang Fei");
  const axe = equip(game, 0, "Rock Cleaving Axe");
  handCost = give(game, 0, "Attack", "club");
  armorCost = equip(game, 0, "Eight Trigrams Formation");
  give(game, 1, "Dodge");
  target.hp = 2;
  game.currentSeat = 0;
  const attack = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
  await game.resolveAttack(attacker, target, [attack]);
  const choose = prompts.find((p) => p.kind === "chooseCards");
  assert.ok(choose, "Axe prompt offered with 2 non-Axe cards");
  assert.ok(!choose.cardUids.includes(axe.uid), "Axe is not in the cost pool");
  assert.equal(target.hp, 1, "damage forced through");
  assert.equal(attacker.equipment.weapon.uid, axe.uid, "Axe stays equipped");

  // With only the Axe and one hand card, there is no legal cost.
  clearZones(game);
  setGeneral(game, 0, "Zhang Fei");
  setGeneral(game, 1, "Zhang Fei");
  equip(game, 0, "Rock Cleaving Axe");
  give(game, 0, "Attack", "club");
  give(game, 1, "Dodge");
  game.players[1].hp = 2;
  prompts.length = 0;
  const attack2 = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
  await game.resolveAttack(game.players[0], game.players[1], [attack2]);
  assert.ok(!prompts.some((p) => p.kind === "yesNo"
    && p.skillName === "Rock Cleaving Axe"), "no Axe offer without 2 other cards");
  assert.equal(game.players[1].hp, 2, "Attack stays dodged");
});

test("Q15 Sky Piercing Halberd resolves in seating order, Treachery blocks pickup", async () => {
  const game = await botGame(137);
  clearZones(game);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const cao = setGeneral(game, 1, "Cao Cao");
  const other = setGeneral(game, 2, "Zhang Fei");
  equip(game, 0, "Sky Piercing Halberd");
  const attack = give(game, 0, "Attack", "diamond");
  cao.hp = 4;
  other.hp = 4;
  game.currentSeat = 0;
  const action = game.legalActions(attacker)
    .find((a) => a.cardUid === attack.uid && a.asName === "Attack");
  assert.equal(action.maxTargets, 3);
  // Targets chosen in reverse seating order on purpose.
  await game.executeAction(attacker, action, [2, 1], []);
  const caoDamage = game.logLines.findIndex((l) => l.includes("Cao Cao takes"));
  const otherDamage = game.logLines.findIndex((l) => l.includes("Zhang Fei takes"));
  assert.ok(caoDamage >= 0 && otherDamage > caoDamage,
    "seat 1 resolves before seat 2, counterclockwise from the source");
  assert.ok(cao.hand.some((c) => c.uid === attack.uid),
    "Cao Cao took the Attack card through Treachery");
  const copies = [
    ...game.discardPile,
    ...game.players.flatMap((p) => [...p.hand, ...p.judgement,
      ...game.equipCards(p)]),
  ].filter((c) => c.uid === attack.uid);
  assert.equal(copies.length, 1, "card exists exactly once after both targets");
});

test("Q20 conversion skills read hand and equipment zone", async () => {
  const game = await botGame(139);
  clearZones(game);
  // First Aid: red mount in the equipment zone counts as Peach.
  const hua = setGeneral(game, 0, "Hua Tuo");
  const mount = equip(game, 0, "Red Hare");
  game.currentSeat = 1;
  assert.ok(game.peachOptions(hua).some((o) => o.cardUid === mount.uid),
    "First Aid reads equipment zone");
  game.currentSeat = 0;
  assert.ok(!game.peachOptions(hua).some((o) => o.cardUid === mount.uid),
    "First Aid stops on his own turn");
  // God of War: red weapon as Attack from the equipment zone.
  clearZones(game);
  const guan = setGeneral(game, 0, "Guan Yu");
  const bow = equip(game, 0, "Kirin Bow");
  setGeneral(game, 1, "Zhang Fei");
  const attackAction = game.legalActions(guan)
    .find((a) => a.cardUid === bow.uid && a.asName === "Attack");
  assert.ok(attackAction, "God of War reads equipment zone");
  // Empress Dowager: black armor as Dodge.
  clearZones(game);
  const zhen = setGeneral(game, 0, "Zhen Ji");
  const armor = equip(game, 0, "Eight Trigrams Formation", "spade");
  assert.ok(game.respondOptions(zhen, "Dodge")
    .some((o) => o.cardUid === armor.uid), "Empress Dowager reads equipment zone");
  // Ambushment: black weapon as Burning Bridges.
  clearZones(game);
  const gan = setGeneral(game, 0, "Gan Ning");
  const sword = equip(game, 0, "Blue Steel Sword");
  setGeneral(game, 1, "Zhang Fei");
  give(game, 1, "Attack");
  assert.ok(game.legalActions(gan)
    .some((a) => a.cardUid === sword.uid && a.asName === "Burning Bridges"),
    "Ambushment reads equipment zone");
  // Captivating: diamond mount as Acedia.
  clearZones(game);
  const da = setGeneral(game, 0, "Da Qiao");
  const ziXing = equip(game, 0, "Zi Xing");
  setGeneral(game, 1, "Zhang Fei");
  assert.ok(game.legalActions(da)
    .some((a) => a.cardUid === ziXing.uid && a.asName === "Acedia"),
    "Captivating reads equipment zone");
});

test("Q22 Entourage helpers start next to Monarch and may use Eight Trigrams", async () => {
  const prompts = [];
  const game = await humanGame(149, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo") return { yes: true };
    return {};
  });
  clearZones(game);
  const monarch = game.monarch();
  // Move the Monarch role to seat 0 for a fixed seating picture.
  for (const p of game.players) {
    if (p.role === "Monarch") p.role = "Rebel";
    p.roleRevealed = false;
  }
  game.players[0].role = "Monarch";
  game.players[0].roleRevealed = true;
  const cao = setGeneral(game, 0, "Cao Cao");
  cao.isHuman = true;
  // Seat 2: Wei Minister with Eight Trigrams and no Dodge card.
  game.players[2].role = "Minister";
  setGeneral(game, 2, "Zhen Ji");
  equip(game, 2, "Eight Trigrams Formation", "club");
  // Seat 4: Wei Minister holding a Dodge. Seat 2 is asked first.
  game.players[4].role = "Minister";
  setGeneral(game, 4, "Zhang Liao");
  const dodge = give(game, 4, "Dodge");
  game.deck.push(buildDeck().find((c) => c.name === "Peach"));
  game.currentSeat = 1;
  const response = await game.requestResponse(cao, "Dodge", 1, {
    sourceSeat: 1, cardName: "Attack", targetSeat: 0, damage: 1,
  });
  assert.equal(response.success, true);
  assert.ok(game.players[4].hand.some((c) => c.uid === dodge.uid),
    "seat 2 helper answered first through Eight Trigrams");
  assert.ok(game.logLines.some((l) => l.includes("Entourage")));
});

test("Q24 Dauntless fixed target is ending player, no target prompt, Yue Jin chooses equipment", async () => {
  const prompts = [];
  let basicCost;
  let weaponCard;
  const game = await humanGame(151, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo") return { yes: true };
    if (prompt.kind === "chooseCards" && prompt.from === "hand") {
      return { cardUids: [basicCost.uid] };
    }
    if (prompt.kind === "chooseCards" && prompt.from === "equipment") {
      return { cardUids: [weaponCard.uid] };
    }
    return {};
  });
  clearZones(game);
  const diao = setGeneral(game, 0, "Diao Chan");
  const yue = setGeneral(game, 1, "Yue Jin");
  const target = setGeneral(game, 2, "Zhang Fei");
  diao.isHuman = true;
  yue.isHuman = true;
  basicCost = give(game, 1, "Attack", "spade");
  weaponCard = equip(game, 0, "Kirin Bow");
  equip(game, 0, "Nio Shield");
  equip(game, 2, "Green Dragon Blade");
  game.currentSeat = 0;
  await game.finalPhase(diao);
  const yesNos = prompts.filter((p) => p.kind === "yesNo")
    .map((p) => p.skillName);
  assert.deepEqual(yesNos, ["Beauty Outshining the Moon"],
    "turn player's own Final Phase skill resolves first");
  const dauntlessPrompt = prompts.find((p) => p.kind === "chooseCards"
    && p.skillName === "Dauntless" && p.from === "hand");
  assert.ok(dauntlessPrompt && dauntlessPrompt.allowDecline,
    "Dauntless cost is one select Confirm Decline prompt");
  const equipPrompt = prompts.find(
    (p) => p.kind === "chooseCards" && p.from === "equipment");
  assert.equal(equipPrompt.seat, 1, "Yue Jin chooses the equipment card");
  assert.equal(prompts.some((p) => p.kind === "chooseTarget"), false,
    "Dauntless never asks Yue Jin to choose a target");
  assert.equal(equipPrompt.targetSeat, 0,
    "fixed target is Diao Chan, whose turn is ending");
  assert.deepEqual(equipPrompt.cards.map((c) => c.name).sort(),
    ["Kirin Bow", "Nio Shield"],
    "chooseCards carries card objects for pools the human does not hold");
  assert.equal(equipPrompt.skillName, "Dauntless");
  assert.equal(diao.equipment.weapon, null, "ending player's chosen weapon discarded");
  assert.ok(diao.equipment.armor, "other equipment stays");
  assert.ok(target.equipment.weapon, "bystander equipment untouched");
});


test("Dauntless bot Yue Jin hits ending player with no target prompt", async () => {
  const prompts = [];
  const game = await humanGame(152, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo") return { yes: true };
    return {};
  });
  clearZones(game);
  const ending = setGeneral(game, 0, "Diao Chan");
  const yue = setGeneral(game, 1, "Yue Jin");
  const bystander = setGeneral(game, 2, "Zhang Fei");
  ending.role = "Monarch"; yue.role = "Rebel"; bystander.role = "Minister";
  ending.isHuman = true; yue.isHuman = false;
  give(game, 1, "Attack", "spade");
  equip(game, 0, "Kirin Bow");
  equip(game, 2, "Green Dragon Blade");
  game.currentSeat = 0;
  await game.finalPhase(ending);
  assert.equal(prompts.some((p) => p.kind === "chooseTarget"), false);
  assert.equal(ending.equipment.weapon, null,
    "bot Dauntless discards ending player's equipment");
  assert.ok(bystander.equipment.weapon, "bystander untouched");
  assert.ok(game.logLines.some((l) =>
    l.includes("Yue Jin pressures Diao Chan (Dauntless)")));
});

test("Q25 Sowing Distrust broadcasts suit choice and revealed card", async () => {
  const game = await humanGame(157, async (prompt) => {
    if (prompt.kind === "chooseOption") return { optionId: "heart" };
    return {};
  });
  clearZones(game);
  const zhou = setGeneral(game, 0, "Zhou Yu");
  const target = setGeneral(game, 1, "Zhang Fei");
  target.isHuman = true;
  give(game, 0, "Attack", "spade");
  game.currentSeat = 0;
  const action = game.legalActions(zhou)
    .find((a) => a.skillName === "Sowing Distrust");
  await game.executeAction(zhou, action, [1], []);
  const suitLog = game.logLines.findIndex((l) => l.includes("chooses")
    && l.includes("heart"));
  const revealLog = game.logLines.findIndex((l) => l.includes("reveals"));
  assert.ok(suitLog >= 0 && revealLog > suitLog,
    "suit choice is public before the card is revealed");
  assert.ok(game.publicReveal && game.publicReveal.card);
  assert.ok(target.hand.some((c) => c.uid === game.publicReveal.card.uid),
    "target keeps the revealed card");
  assert.equal(target.hp, target.maxHp - 1, "suit mismatch deals 1 damage");
});

test("Q26 Lust selection order decides who plays Attack first", async () => {
  const game = await botGame(163);
  clearZones(game);
  const diao = setGeneral(game, 0, "Diao Chan");
  const initiator = setGeneral(game, 1, "Zhang Fei");
  const responder = setGeneral(game, 2, "Zhang Fei");
  const cost = give(game, 0, "Attack", "spade");
  give(game, 2, "Attack", "club");
  initiator.hp = 4;
  responder.hp = 4;
  game.currentSeat = 0;
  const action = game.legalActions(diao).find((a) => a.skillName === "Lust");
  assert.ok(action);
  // First chosen is the initiator; second chosen Attacks first and
  // the initiator, holding no Attack, takes the damage.
  await game.executeAction(diao, action, [1, 2], [cost.uid]);
  assert.equal(initiator.hp, 3);
  assert.equal(responder.hp, 4);
});

test("Q28 Cultivation: normal Spells only, before resolution", async () => {
  const game = await botGame(167);
  clearZones(game);
  const huang = setGeneral(game, 0, "Huang Yueying");
  setGeneral(game, 1, "Zhang Fei");
  game.currentSeat = 0;
  const before = huang.hand.length;
  const something = buildDeck().find((c) => c.name === "Something from Nothing");
  await game.resolveSpell(huang, something, "Something from Nothing", []);
  assert.equal(huang.hand.length, before + 3,
    "1 Cultivation card plus 2 from the Spell");
  const cultivationLog = game.logLines.findIndex((l) => l.includes("Cultivation"));
  const drawLog = game.logLines.findIndex((l) => l.includes("draws 2 cards"));
  assert.ok(cultivationLog >= 0 && drawLog > cultivationLog,
    "Cultivation draw happens before the Spell resolves");
  // Delayed Spells never trigger Cultivation.
  const beforeLightning = huang.hand.length;
  const lightning = buildDeck().find((c) => c.name === "Lightning");
  await game.resolveSpell(huang, lightning, "Lightning", []);
  assert.equal(huang.hand.length, beforeLightning);
  assert.equal(huang.judgement.length, 1);
});

test("Q28 Cultivation draws inside the Negation chain", async () => {
  let negationCard;
  const game = await humanGame(173, async (prompt) => {
    if (prompt.kind === "respond" && prompt.need === "Negation") {
      return { cardUids: [negationCard.uid] };
    }
    return {};
  });
  clearZones(game);
  const huang = setGeneral(game, 0, "Huang Yueying");
  huang.isHuman = true;
  setGeneral(game, 1, "Zhang Fei");
  negationCard = give(game, 0, "Negation");
  game.currentSeat = 1;
  const negated = await game.negationWindow("Duel", 1, 1);
  assert.equal(negated, true);
  assert.equal(huang.hand.length, 1,
    "Negation spent, Cultivation card drawn before resolution");
  assert.ok(!huang.hand.some((c) => c.uid === negationCard.uid));
});

test("Q34 Triumphant auto-draws at full HP with no prompt; Pan Feng triggers", async () => {
  const prompts = [];
  const game = await humanGame(179, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "chooseOption") return { optionId: "draw" };
    if (prompt.kind === "yesNo") return { yes: true };
    return {};
  });
  clearZones(game);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const huaXiong = setGeneral(game, 1, "Hua Xiong");
  attacker.isHuman = true;
  attacker.hp = attacker.maxHp;
  huaXiong.hp = 6;
  const handBefore = attacker.hand.length;
  game.currentSeat = 0;
  const redAttack = buildDeck().find((c) => c.name === "Attack" && c.suit === "heart");
  await game.resolveAttack(attacker, huaXiong, [redAttack]);
  assert.equal(huaXiong.hp, 5);
  assert.equal(attacker.hand.length, handBefore + 1, "auto-draw at full HP");
  assert.ok(!prompts.some((p) => p.kind === "chooseOption"),
    "no heal-or-draw prompt at full HP");

  // Pan Feng Axe of Insanity fires after Attack damage.
  clearZones(game);
  const pan = setGeneral(game, 0, "Pan Feng");
  const target = setGeneral(game, 1, "Zhang Fei");
  pan.isHuman = true;
  const mount = equip(game, 1, "Red Hare");
  target.hp = 4;
  game.currentSeat = 0;
  const attack = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
  await game.resolveAttack(pan, target, [attack]);
  assert.equal(target.hp, 3);
  assert.equal(target.equipment.minusMount, null,
    "Axe of Insanity moves the mount");
  assert.ok(game.discardPile.some((c) => c.uid === mount.uid)
    || pan.equipment.minusMount);
});

test("Q36 Benevolence and Equilibrium accept preselected cards", async () => {
  const prompts = [];
  const game = await humanGame(181, async (prompt) => {
    prompts.push(prompt);
    return {};
  });
  clearZones(game);
  const liu = setGeneral(game, 0, "Liu Bei");
  const ally = setGeneral(game, 1, "Zhang Fei");
  liu.isHuman = true;
  liu.hp = liu.maxHp - 1;
  const c1 = give(game, 0, "Attack", "spade");
  const c2 = give(game, 0, "Attack", "club");
  const c3 = give(game, 0, "Dodge");
  game.currentSeat = 0;
  const benevolence = game.legalActions(liu)
    .find((a) => a.skillName === "Benevolence");
  await game.executeAction(liu, benevolence, [1], [c1.uid]);
  assert.equal(liu.hp, liu.maxHp - 1, "no heal below 2 gifted cards");
  await game.executeAction(liu, benevolence, [1], [c2.uid]);
  assert.equal(liu.hp, liu.maxHp, "heal once at cumulative 2 gifted cards");
  assert.equal(ally.hand.length, 2);
  assert.ok(!prompts.some((p) => p.kind === "chooseCards"),
    "preselected cards need no extra prompt");

  clearZones(game);
  const sun = setGeneral(game, 0, "Sun Quan");
  sun.isHuman = true;
  const junk = give(game, 0, "Attack", "spade");
  const mount = equip(game, 0, "Red Hare");
  game.currentSeat = 0;
  const equilibrium = game.legalActions(sun)
    .find((a) => a.skillName === "Equilibrium");
  await game.executeAction(sun, equilibrium, [], [junk.uid, mount.uid]);
  assert.equal(sun.equipment.minusMount, null);
  assert.equal(sun.hand.length, 2, "discard 2 from hand and equipment, draw 2");
});

test("wording updates from GENERALS.md and GAMECARDS.md", () => {
  const skillText = (general, skill) => GENERALS
    .find((g) => g.name === general).skills
    .find((s) => s.name === skill).text;
  assert.ok(skillText("Da Qiao", "Deflection")
    .includes("(hand or equipment zone)"));
  assert.ok(skillText("Yue Jin", "Dauntless")
    .startsWith("At the Final Phase of another player's turn"));
  assert.ok(skillText("Sima Yi", "Retaliation").includes("judgement zone"));
  assert.ok(skillText("Hua Tuo", "First Aid")
    .includes("(hand or equipment zone)"));
  assert.ok(CARD_INFO["Rock Cleaving Axe"].text
    .includes("discard 2 cards (hand or equipment zone)"));
  assert.ok(CARD_INFO["Rock Cleaving Axe"].text.includes("cannot include this Axe"));
  assert.ok(CARD_INFO["Kirin Bow"].text
    .startsWith("Weapon, range 5. When dealing Attack damage"));
  assert.equal(CARD_INFO["Peach Garden"].art, "assets/cards/peach-garden.webp");
  for (const g of GENERALS) {
    for (const skill of g.skills) assert.ok(!skill.text.includes("—"));
  }
  for (const info of Object.values(CARD_INFO)) {
    assert.ok(!info.text.includes("—"));
  }
});

test("v1.2 Kirin Bow resolves before HP deduction, dying, retaliation, Pan Feng", async () => {
  const game = await botGame(211);
  clearZones(game);
  const pan = setGeneral(game, 0, "Pan Feng");
  const sima = setGeneral(game, 1, "Sima Yi");
  equip(game, 0, "Kirin Bow");
  equip(game, 1, "Red Hare");
  equip(game, 1, "Zhuge Crossbow");
  give(game, 0, "Peach");
  sima.hp = 3;
  game.currentSeat = 0;
  const attack = buildDeck().find((c) => c.name === "Attack" && c.suit === "club");
  await game.resolveAttack(pan, sima, [attack]);
  const kirinAt = game.logLines.findIndex((l) => l.includes("Kirin Bow"));
  const damageAt = game.logLines.findIndex((l) => l.includes("takes 1 damage"));
  const retaliationAt = game.logLines.findIndex((l) => l.includes("Retaliation"));
  const panAt = game.logLines.findIndex((l) => l.includes("Axe of Insanity"));
  assert.ok(kirinAt >= 0 && kirinAt < damageAt,
    "Kirin Bow mount discard logs before HP deduction");
  assert.ok(retaliationAt === -1 || kirinAt < retaliationAt,
    "Kirin Bow before on-damage retaliation");
  assert.ok(panAt === -1 || kirinAt < panAt, "Kirin Bow before Pan Feng");
  assert.equal(sima.equipment.minusMount, null, "mount discarded");
  assert.equal(sima.hp, 2);

  // Lethal hit: Kirin Bow still resolves before Dying resolution.
  clearZones(game);
  const pan2 = setGeneral(game, 0, "Pan Feng");
  const target = setGeneral(game, 1, "Zhang Fei");
  equip(game, 0, "Kirin Bow");
  equip(game, 1, "Red Hare");
  target.hp = 1;
  game.currentSeat = 0;
  const attack2 = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
  await game.resolveAttack(pan2, target, [attack2]);
  const k2 = game.logLines.findIndex((l) => l.includes("Kirin Bow"));
  const dyingAt = game.logLines.findIndex((l) => l.includes("Dying State"));
  assert.ok(k2 >= 0 && dyingAt > k2, "Kirin Bow before Dying resolution");
  assert.equal(target.alive, false);
});

test("v1.2 Influencing: Shu bot helper uses Serpent Spear for Liu Bei", async () => {
  const game = await botGame(223);
  clearZones(game);
  for (const p of game.players) {
    if (p.role === "Monarch") p.role = "Rebel";
    p.roleRevealed = false;
  }
  game.players[0].role = "Monarch";
  game.players[0].roleRevealed = true;
  const liu = setGeneral(game, 0, "Liu Bei");
  game.players[1].role = "Minister";
  const helper = setGeneral(game, 1, "Zhang Fei");
  equip(game, 1, "Serpent Spear");
  give(game, 1, "Peach");
  give(game, 1, "Dodge");
  game.currentSeat = 2;
  const response = await game.requestResponse(liu, "Attack", 1, {
    sourceSeat: 2, cardName: "Duel", targetSeat: 0, damage: 1,
  });
  assert.equal(response.success, true, "helper Serpent Spear counts as Attack");
  assert.equal(helper.hand.length, 0, "helper discarded 2 hand cards");
  assert.ok(game.logLines.some((l) => l.includes("Serpent Spear")
    && l.includes("Influencing")));
});

test("v1.2 Influencing: Shu human helper may choose Serpent Spear", async () => {
  let costUids = [];
  const game = await humanGame(227, async (prompt) => {
    if (prompt.kind === "respond" && prompt.need === "Attack") {
      assert.ok(prompt.options.some((o) => o.asName === "Serpent Spear"),
        "Serpent Spear offered to the human helper");
      return { cardUids: [null], asName: "Serpent Spear" };
    }
    if (prompt.kind === "chooseCards") return { cardUids: costUids };
    return {};
  });
  clearZones(game);
  for (const p of game.players) {
    if (p.role === "Monarch") p.role = "Rebel";
    p.roleRevealed = false;
    p.isHuman = p.seat === 1;
  }
  game.players[0].role = "Monarch";
  game.players[0].roleRevealed = true;
  const liu = setGeneral(game, 0, "Liu Bei");
  game.players[1].role = "Minister";
  const helper = setGeneral(game, 1, "Zhang Fei");
  equip(game, 1, "Serpent Spear");
  costUids = [give(game, 1, "Peach").uid, give(game, 1, "Dodge").uid];
  game.currentSeat = 2;
  const response = await game.requestResponse(liu, "Attack", 1, {
    sourceSeat: 2, cardName: "Duel", targetSeat: 0, damage: 1,
  });
  assert.equal(response.success, true);
  assert.equal(helper.hand.length, 0);
});

test("v1.2 Braveheart hand-only, Serpent Spear Attack converts to Dodge", async () => {
  let costUids = [];
  const game = await humanGame(229, async (prompt) => {
    if (prompt.kind === "respond" && prompt.need === "Dodge") {
      return { cardUids: [null], asName: "Serpent Spear" };
    }
    if (prompt.kind === "chooseCards") return { cardUids: costUids };
    return {};
  });
  clearZones(game);
  const zhao = setGeneral(game, 0, "Zhao Yun");
  zhao.isHuman = true;
  equip(game, 0, "Serpent Spear");
  costUids = [give(game, 0, "Peach").uid, give(game, 0, "Steal").uid];
  const dodgeOptions = game.respondOptions(zhao, "Dodge");
  assert.ok(dodgeOptions.some((o) => o.asName === "Serpent Spear"
    && o.label === "Serpent Spear + Braveheart"),
    "Serpent Spear plus Braveheart offered as a Dodge");
  game.currentSeat = 1;
  const response = await game.requestResponse(zhao, "Dodge", 1, {
    sourceSeat: 1, cardName: "Attack", targetSeat: 0, damage: 1,
  });
  assert.equal(response.success, true, "virtual Attack converts to Dodge");
  assert.equal(zhao.hand.length, 0);
  assert.ok(game.logLines.some((l) => l.includes("converted to a Dodge")));

  // Reverse flows still work from hand, and Braveheart reads no equipment.
  clearZones(game);
  const zhao2 = setGeneral(game, 0, "Zhao Yun");
  const dodge = give(game, 0, "Dodge");
  const attack = give(game, 0, "Attack");
  const mount = equip(game, 0, "Red Hare");
  assert.ok(game.respondOptions(zhao2, "Attack")
    .some((o) => o.cardUid === dodge.uid), "hand Dodge as Attack");
  assert.ok(game.respondOptions(zhao2, "Dodge")
    .some((o) => o.cardUid === attack.uid), "hand Attack as Dodge");
  assert.ok(!game.respondOptions(zhao2, "Dodge")
    .some((o) => o.cardUid === mount.uid), "Braveheart is hand-only");
  assert.ok(!game.respondOptions(zhao2, "Attack")
    .some((o) => o.cardUid === mount.uid), "Braveheart is hand-only");
});

test("v1.2 Braveheart bot uses Serpent Spear as Dodge when fragile", async () => {
  const game = await botGame(233);
  clearZones(game);
  const zhao = setGeneral(game, 0, "Zhao Yun");
  equip(game, 0, "Serpent Spear");
  give(game, 0, "Peach");
  give(game, 0, "Steal");
  zhao.hp = 1;
  game.currentSeat = 1;
  const response = await game.requestResponse(zhao, "Dodge", 1, {
    sourceSeat: 1, cardName: "Attack", targetSeat: 0, damage: 1,
  });
  assert.equal(response.success, true);
  assert.equal(zhao.hand.length, 0);
});

test("v1.2 Benevolence heal is spent at full HP", async () => {
  const game = await botGame(239);
  clearZones(game);
  const liu = setGeneral(game, 0, "Liu Bei");
  setGeneral(game, 1, "Zhang Fei");
  const a = give(game, 0, "Attack");
  const b = give(game, 0, "Dodge");
  give(game, 0, "Peach");
  liu.hp = liu.maxHp;
  game.currentSeat = 0;
  const action = game.legalActions(liu)
    .find((x) => x.skillName === "Benevolence");
  await game.executeAction(liu, action, [1], [a.uid, b.uid]);
  assert.equal(liu.flags.benevolenceHealed, true,
    "heal spent while at full HP");
  liu.hp = liu.maxHp - 1;
  const c = give(game, 0, "Steal");
  const d = give(game, 0, "Duel");
  const action2 = game.legalActions(liu)
    .find((x) => x.skillName === "Benevolence");
  await game.executeAction(liu, action2, [1], [c.uid, d.uid]);
  assert.equal(liu.hp, liu.maxHp - 1, "no second heal that Play Phase");
});

test("Eight Trigrams once per Dodge instance, black judgement prompts a real Dodge", async () => {
  const prompts = [];
  let dodgeCard;
  const game = await humanGame(241, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "respond" && prompt.need === "Dodge") {
      if (prompt.trigramsFailed) return { cardUids: [dodgeCard.uid] };
      return { cardUids: [null], asName: "Eight Trigrams" };
    }
    return {};
  });
  clearZones(game);
  const target = setGeneral(game, 0, "Zhang Fei");
  target.isHuman = true;
  equip(game, 0, "Eight Trigrams Formation", "spade");
  dodgeCard = give(game, 0, "Dodge", "diamond");
  // Top of deck is the end of the array: black first, red behind it.
  // A re-trigger would judge the red card and succeed for free.
  const red = buildDeck().find((c) => c.name === "Peach");
  const black = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
  game.deck = [red, black];
  game.currentSeat = 1;
  const response = await game.requestResponse(target, "Dodge", 1, {
    sourceSeat: 1, cardName: "Attack", targetSeat: 0, damage: 1,
  });
  assert.equal(response.success, true, "real Dodge answers after the failure");
  assert.equal(prompts.length, 2, "one trigrams prompt, one real Dodge prompt");
  assert.ok(prompts[0].options.some((o) => o.asName === "Eight Trigrams"));
  assert.ok(!prompts[1].options.some((o) => o.asName === "Eight Trigrams"),
    "Eight Trigrams cannot re-trigger for the same Dodge");
  assert.equal(prompts[1].trigramsFailed, true);
  assert.ok(game.logLines.some((l) => l.includes("judgement failed")
    && l.includes("real Dodge is still needed")));
  assert.equal(game.deck[game.deck.length - 1].uid, red.uid,
    "the red card behind the black judgement is never judged");
  assert.equal(target.hand.length, 0, "the real Dodge was spent");

  // Two Dodges owed: each unit is a fresh instance. Red judgement
  // meets the first, Eight Trigrams is offered again for the
  // second, judges black, and a real Dodge finishes the job.
  clearZones(game);
  const target2 = setGeneral(game, 0, "Zhang Fei");
  target2.isHuman = true;
  equip(game, 0, "Eight Trigrams Formation", "club");
  dodgeCard = give(game, 0, "Dodge", "diamond");
  const red2 = buildDeck().find((c) => c.name === "Peach");
  const black2 = buildDeck().find((c) => c.name === "Attack" && c.suit === "club");
  game.deck = [black2, red2];
  prompts.length = 0;
  const response2 = await game.requestResponse(target2, "Dodge", 2, {
    sourceSeat: 1, cardName: "Attack", targetSeat: 0, damage: 1,
  });
  assert.equal(response2.success, true);
  assert.deepEqual(prompts.map((p) => p.count), [2, 1, 1]);
  assert.equal(prompts[0].allowPartial, true,
    "trigrams alone can be confirmed against a count of 2");
  assert.ok(prompts[1].options.some((o) => o.asName === "Eight Trigrams"),
    "the second Dodge is a new instance and may judge again");
  assert.ok(!prompts[2].options.some((o) => o.asName === "Eight Trigrams"));
  assert.equal(prompts[2].trigramsFailed, true);
});

test("Entourage round does not restart after failed judgements", async () => {
  const prompts = [];
  const events = [];
  let dodgeCard;
  const game = await humanGame(251, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo") return { yes: true };
    if (prompt.kind === "respond" && prompt.trigramsFailed) {
      return { cardUids: [dodgeCard.uid] };
    }
    if (prompt.kind === "respond") {
      return { cardUids: [null], asName: "Eight Trigrams" };
    }
    return {};
  });
  clearZones(game);
  for (const p of game.players) {
    p.role = "Rebel";
    p.roleRevealed = false;
    p.isHuman = p.seat === 0;
  }
  game.players[0].role = "Monarch";
  game.players[0].roleRevealed = true;
  const cao = setGeneral(game, 0, "Cao Cao");
  equip(game, 0, "Eight Trigrams Formation", "spade");
  dodgeCard = give(game, 0, "Dodge", "diamond");
  // Seat 2: the only eligible Wei helper, armor only, no Dodge card.
  game.players[2].role = "Minister";
  setGeneral(game, 2, "Zhang Liao");
  equip(game, 2, "Eight Trigrams Formation", "club");
  for (const seat of [1, 3, 4]) setGeneral(game, seat, "Zhang Fei");
  // Helper judges black, Monarch judges black, red trap behind them.
  const red = buildDeck().find((c) => c.name === "Peach");
  const blackA = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
  const blackB = buildDeck().find((c) => c.name === "Attack" && c.suit === "club");
  game.deck = [red, blackB, blackA];
  game.currentSeat = 1;
  game.adapter.onMonarchHelp = (event) => events.push(event);
  const response = await game.requestResponse(cao, "Dodge", 1, {
    sourceSeat: 1, cardName: "Attack", targetSeat: 0, damage: 1,
  });
  assert.equal(response.success, true, "Monarch spends a real Dodge at the end");
  assert.equal(prompts.filter((p) => p.kind === "yesNo").length, 1,
    "Monarch is asked once for this Dodge");
  const respondPrompts = prompts.filter((p) => p.kind === "respond");
  assert.equal(respondPrompts.length, 2,
    "Monarch trigrams prompt, then real Dodge prompt");
  assert.equal(respondPrompts[1].trigramsFailed, true);
  assert.deepEqual(events.map((e) => e.type),
    ["monarchHelpStart", "monarchHelpAsk", "monarchHelpDecline",
     "monarchHelpEnd"]);
  assert.deepEqual(events[0].helperSeats, [2]);
  assert.equal(events[1].helperSeat, 2);
  assert.equal(events[2].trigramsFailed, true);
  assert.equal(events[3].nobodyHelped, true);
  assert.equal(events[3].asked, true);
  assert.ok(game.logLines.some((l) => l.includes("No Wei player helps Cao Cao")));
  assert.equal(game.deck[game.deck.length - 1].uid, red.uid,
    "no third judgement for the same Dodge");
});

test("Influencing events list helpers in asking order, nobody helps", async () => {
  const prompts = [];
  const events = [];
  let attackCard;
  const game = await humanGame(257, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo") return { yes: true };
    if (prompt.kind === "respond") return { cardUids: [attackCard.uid] };
    return {};
  });
  clearZones(game);
  for (const p of game.players) {
    p.role = "Rebel";
    p.roleRevealed = false;
    p.isHuman = p.seat === 0;
  }
  game.players[0].role = "Monarch";
  game.players[0].roleRevealed = true;
  const liu = setGeneral(game, 0, "Liu Bei");
  attackCard = give(game, 0, "Attack", "spade");
  setGeneral(game, 1, "Guan Yu");
  give(game, 1, "Attack", "club");
  setGeneral(game, 2, "Zhao Yun");
  give(game, 2, "Dodge", "diamond");
  setGeneral(game, 3, "Ma Chao");
  give(game, 3, "Attack", "spade");
  setGeneral(game, 4, "Sun Quan");
  give(game, 4, "Attack", "club");
  game.currentSeat = 4;
  game.adapter.onMonarchHelp = (event) => events.push(event);
  const response = await game.requestResponse(liu, "Attack", 1, {
    sourceSeat: 4, cardName: "Duel", targetSeat: 0, damage: 1,
  });
  assert.equal(response.success, true, "Liu Bei spends his own Attack last");
  const yesNo = prompts.find((p) => p.kind === "yesNo");
  assert.deepEqual(yesNo.helperSeats, [1, 2, 3],
    "yesNo prompt carries eligible Shu helpers for arrows");
  assert.equal(yesNo.skillName, "Influencing");
  assert.deepEqual(events.filter((e) => e.type === "monarchHelpAsk")
    .map((e) => e.helperSeat), [1, 2, 3], "asking order from next to Monarch");
  assert.deepEqual(events.filter((e) => e.type === "monarchHelpDecline")
    .map((e) => e.helperSeat), [1, 2, 3]);
  const end = events.find((e) => e.type === "monarchHelpEnd");
  assert.equal(end.nobodyHelped, true);
  assert.ok(end.text.includes("No Shu player helps Liu Bei"));
  assert.ok(game.logLines.some((l) => l.includes("No Shu player helps Liu Bei")));
});

test("Benevolence and Equilibrium actions carry selectable card pools", async () => {
  const prompts = [];
  const game = await humanGame(263, async (prompt) => {
    prompts.push(prompt);
    return {};
  });
  clearZones(game);
  const liu = setGeneral(game, 0, "Liu Bei");
  const ally = setGeneral(game, 1, "Zhang Fei");
  liu.isHuman = true;
  liu.hp = liu.maxHp - 1;
  const c1 = give(game, 0, "Attack", "spade");
  const c2 = give(game, 0, "Attack", "club");
  give(game, 0, "Dodge", "diamond");
  game.currentSeat = 0;
  const benevolence = game.legalActions(liu)
    .find((a) => a.skillName === "Benevolence");
  assert.equal(benevolence.needsCards, null,
    "variable count must not read as no selection");
  assert.equal(benevolence.minCards, 1);
  assert.equal(benevolence.maxCards, 3);
  assert.equal(benevolence.cardPool, "hand");
  assert.deepEqual(new Set(benevolence.cardUids),
    new Set(liu.hand.map((c) => c.uid)));
  assert.equal(benevolence.selectCardsFirst, true);
  await game.executeAction(liu, benevolence, [1], [c1.uid, c2.uid]);
  assert.equal(ally.hand.length, 2, "multi-card gift transfers both cards");
  assert.equal(liu.hp, liu.maxHp, "gift of 2 heals once");
  assert.ok(!prompts.some((p) => p.kind === "chooseCards"),
    "preselected multi-card gift needs no fallback prompt");

  clearZones(game);
  const sun = setGeneral(game, 0, "Sun Quan");
  sun.isHuman = true;
  const junk = give(game, 0, "Attack", "spade");
  const mount = equip(game, 0, "Red Hare");
  game.currentSeat = 0;
  const equilibrium = game.legalActions(sun)
    .find((a) => a.skillName === "Equilibrium");
  assert.equal(equilibrium.needsCards, null);
  assert.equal(equilibrium.minCards, 1);
  assert.equal(equilibrium.maxCards, 2);
  assert.equal(equilibrium.cardPool, "handOrEquipment");
  assert.deepEqual(new Set(equilibrium.cardUids),
    new Set([junk.uid, mount.uid]));
  await game.executeAction(sun, equilibrium, [], [junk.uid, mount.uid]);
  assert.equal(sun.equipment.minusMount, null);
  assert.equal(sun.hand.length, 2);

  clearZones(game);
  const huang = setGeneral(game, 0, "Huang Gai");
  const selfSacrifice = game.legalActions(huang)
    .find((a) => a.skillName === "Self Sacrifice");
  assert.equal(selfSacrifice.needsCards, null);
  assert.equal(selfSacrifice.minCards, null);
  assert.equal(selfSacrifice.cardUids, null);
});

test("conversion actions name their skill and equipped cards execute", async () => {
  const game = await botGame(269);
  clearZones(game);
  const guan = setGeneral(game, 0, "Guan Yu");
  const target = setGeneral(game, 1, "Zhang Fei");
  const peach = give(game, 0, "Peach", "heart");
  game.currentSeat = 0;
  let action = game.legalActions(guan)
    .find((a) => a.cardUid === peach.uid && a.asName === "Attack");
  assert.equal(action.skillName, "God of War");
  assert.equal(action.viaSkill, "God of War");
  assert.equal(action.zone, "hand");

  clearZones(game);
  const guan2 = setGeneral(game, 0, "Guan Yu");
  const target2 = setGeneral(game, 1, "Zhang Fei");
  const bow = equip(game, 0, "Kirin Bow", "heart");
  target2.hp = 4;
  game.currentSeat = 0;
  action = game.legalActions(guan2)
    .find((a) => a.cardUid === bow.uid && a.asName === "Attack");
  assert.equal(action.skillName, "God of War");
  assert.equal(action.zone, "equipment");
  await game.executeAction(guan2, action, [1], []);
  assert.equal(target2.hp, 3, "equipped red card plays as Attack");
  assert.equal(guan2.equipment.weapon, null);

  clearZones(game);
  const zhao = setGeneral(game, 0, "Zhao Yun");
  setGeneral(game, 1, "Zhang Fei");
  const dodge = give(game, 0, "Dodge", "diamond");
  game.currentSeat = 0;
  action = game.legalActions(zhao)
    .find((a) => a.cardUid === dodge.uid && a.asName === "Attack");
  assert.equal(action.skillName, "Braveheart");

  clearZones(game);
  const gan = setGeneral(game, 0, "Gan Ning");
  setGeneral(game, 1, "Zhang Fei");
  give(game, 1, "Attack", "spade");
  const black = give(game, 0, "Attack", "spade");
  game.currentSeat = 0;
  action = game.legalActions(gan)
    .find((a) => a.cardUid === black.uid && a.asName === "Burning Bridges");
  assert.equal(action.skillName, "Ambushment");

  clearZones(game);
  const da = setGeneral(game, 0, "Da Qiao");
  setGeneral(game, 1, "Zhang Fei");
  const diamond = give(game, 0, "Dodge", "diamond");
  game.currentSeat = 0;
  action = game.legalActions(da)
    .find((a) => a.cardUid === diamond.uid && a.asName === "Acedia");
  assert.equal(action.skillName, "Captivating");
  assert.ok(target && target2);
});

test("Lust cost may come from the Equipment Zone", async () => {
  const game = await botGame(271);
  clearZones(game);
  const diao = setGeneral(game, 0, "Diao Chan");
  const initiator = setGeneral(game, 1, "Zhang Fei");
  const responder = setGeneral(game, 2, "Zhang Fei");
  initiator.role = "Monarch";
  responder.role = "Rebel";
  const mount = equip(game, 0, "Red Hare");
  give(game, 2, "Attack", "club");
  initiator.hp = 4;
  responder.hp = 4;
  game.currentSeat = 0;
  const action = game.legalActions(diao).find((a) => a.skillName === "Lust");
  assert.ok(action, "Lust is legal with an empty hand and equipped card");
  assert.equal(action.cardPool, "handOrEquipment");
  assert.ok(action.cardUids.includes(mount.uid));
  await game.executeAction(diao, action, [1, 2], [mount.uid]);
  assert.equal(diao.equipment.minusMount, null, "mount paid the Lust cost");
  assert.ok(game.discardPile.some((c) => c.uid === mount.uid));
  assert.equal(initiator.hp, 3, "second chosen male played Attack first");
  assert.equal(responder.hp, 4);
});

test("Bumper Harvest events expose revealed set and every pick", async () => {
  const prompts = [];
  const events = [];
  const game = await humanGame(277, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "chooseOption") {
      return { optionId: prompt.options[0].id };
    }
    return {};
  });
  clearZones(game);
  for (const p of game.players) {
    setGeneral(game, p.seat, "Zhang Fei");
    p.isHuman = p.seat === 0;
  }
  const revealedCards = buildDeck().slice(0, 5)
    .map((c, i) => ({ ...c, uid: `bumper-${i}` }));
  // Pop order is the reveal order, so the deck array is reversed.
  game.deck = [...revealedCards].reverse();
  game.currentSeat = 3;
  game.adapter.onBumperHarvest = (event) => events.push(event);
  const bumper = buildDeck().find((c) => c.name === "Bumper Harvest");
  await game.resolveSpell(game.players[3], bumper, "Bumper Harvest", []);
  const start = events.find((e) => e.type === "bumperHarvestStart");
  assert.deepEqual(start.revealedCards.map((c) => c.uid),
    revealedCards.map((c) => c.uid), "full revealed set at start");
  assert.deepEqual(start.chooserSeats, [3, 4, 0, 1, 2]);
  assert.deepEqual(events.filter((e) => e.type === "bumperHarvestAsk")
    .map((e) => e.chooserSeat), [3, 4, 0, 1, 2],
    "chooser border moves in turn order from the caster");
  const picks = events.filter((e) => e.type === "bumperHarvestPick");
  assert.deepEqual(picks.map((e) => e.chooserSeat), [3, 4, 0, 1, 2]);
  assert.deepEqual(picks.map((e) => e.remainingCards.length),
    [4, 3, 2, 1, 0]);
  const end = events.find((e) => e.type === "bumperHarvestEnd");
  assert.equal(end.ended, true);
  assert.equal(end.active, false);
  assert.equal(end.picks.length, 5);
  assert.deepEqual(new Set(end.picks.map((pick) => pick.cardUid)),
    new Set(revealedCards.map((c) => c.uid)), "everyone sees who got what");
  assert.equal(game.bumperHarvest.ended, true,
    "state persists after resolution for the popup");
  const humanPrompt = prompts.find((p) => p.kind === "chooseOption");
  assert.equal(humanPrompt.chooserSeat, 0);
  assert.equal(humanPrompt.remainingCards.length, 3,
    "human picks from the same remaining set");
  assert.ok(humanPrompt.options.every((o) => o.card
    && o.card.uid === o.cardUid), "options carry card objects");
  const humanPick = end.picks.find((pick) => pick.seat === 0);
  assert.ok(game.players[0].hand.some((c) => c.uid === humanPick.cardUid));
});

test("Bumper Harvest negated chooser emits a skip event", async () => {
  const events = [];
  let negationCard;
  const game = await humanGame(281, async (prompt) => {
    if (prompt.kind === "respond" && prompt.need === "Negation"
      && prompt.targetSeat === 1) {
      return { cardUids: [negationCard.uid] };
    }
    if (prompt.kind === "chooseOption") {
      return { optionId: prompt.options[0].id };
    }
    return {};
  });
  clearZones(game);
  for (const p of game.players) {
    setGeneral(game, p.seat, "Zhang Fei");
    p.isHuman = p.seat === 0;
  }
  negationCard = give(game, 0, "Negation");
  const revealedCards = buildDeck().slice(0, 5)
    .map((c, i) => ({ ...c, uid: `bumper-neg-${i}` }));
  game.deck = [...revealedCards].reverse();
  game.currentSeat = 1;
  game.adapter.onBumperHarvest = (event) => events.push(event);
  const bumper = buildDeck().find((c) => c.name === "Bumper Harvest");
  await game.resolveSpell(game.players[1], bumper, "Bumper Harvest", []);
  const skip = events.find((e) => e.type === "bumperHarvestSkip");
  assert.equal(skip.chooserSeat, 1);
  assert.equal(skip.reason, "negated");
  const end = events.find((e) => e.type === "bumperHarvestEnd");
  assert.deepEqual(end.picks.map((pick) => pick.seat), [2, 3, 4, 0]);
  assert.equal(end.discardedCards.length, 1,
    "the unpicked revealed card is discarded at the end");
});

test("Assault picks targets together and grabs at random, no popup", async () => {
  const prompts = [];
  const game = await humanGame(283, async (prompt) => {
    prompts.push(prompt);
    if (prompt.kind === "yesNo" && prompt.skillName === "Assault") {
      return { yes: true };
    }
    if (prompt.kind === "chooseTargets") return { targets: [1] };
    return {};
  });
  clearZones(game);
  const zhang = setGeneral(game, 0, "Zhang Liao");
  zhang.isHuman = true;
  setGeneral(game, 1, "Zhang Fei");
  give(game, 1, "Attack", "spade");
  equip(game, 1, "Kirin Bow");
  game.currentSeat = 0;
  await game.drawPhase(zhang);
  assert.equal(prompts.filter((x) => x.kind === "yesNo").length, 0,
    "no Assault yes gate, one multi-target prompt");
  assert.equal(prompts.filter((x) => x.kind === "chooseTargets").length, 1);
  const pick = prompts.find((x) => x.kind === "chooseTargets");
  assert.ok(pick, "one multi-target prompt");
  assert.equal(pick.min, 1);
  assert.equal(pick.max, 1, "only one victim holds a hand card");
  assert.ok(!prompts.some((x) => x.kind === "takeCard"),
    "no manual pick popup; the card is grabbed at random");
  assert.equal(zhang.hand.length, 1, "one random hand card taken");
  assert.ok(game.players[1].equipment.weapon, "equipment untouched");
});

test("Monarch draft order and simultaneous non-Monarch reveal", async () => {
  for (const playerCount of [5, 8]) {
    const steps = [];
    let assignedAtHumanPick = null;
    let monarchOptions = null;
    const game = new Game({
      playerCount,
      humanSeat: 0,
      rng: seededRng(777),
      adapter: {
        onSetup: async (info) => { steps.push(info.step); },
        humanPickGeneral: async (options, context) => {
          if (context.role === "Monarch") {
            monarchOptions = options.map((g) => g.name);
          } else {
            assignedAtHumanPick = game.players
              .filter((p) => p.role !== "Monarch")
              .map((p) => p.general && p.general.name);
          }
          return options[0].id;
        },
        ask: async () => ({}),
      },
    });
    await game.setupGame();
    assert.deepEqual(steps, [1, 2, 3],
      "setup steps fire once each, no per-player Step 3 turns");
    const draft = game.draftOptions.find((d) => d.role === "Monarch");
    assert.deepEqual(draft.optionIds.slice(0, 3),
      ["cao-cao", "liu-bei", "sun-quan"],
      "Cao Cao, Liu Bei, Sun Quan always on the top row in order");
    if (monarchOptions) {
      assert.deepEqual(monarchOptions.slice(0, 3),
        ["Cao Cao", "Liu Bei", "Sun Quan"]);
    }
    if (assignedAtHumanPick) {
      assert.ok(assignedAtHumanPick.every((name) => !name),
        "no non-Monarch general is assigned or revealed before the " +
        "human confirms; everyone reveals at once");
    }
    assert.ok(game.players.every((p) => p.general));
  }
});

test("Lust text states hand or Equipment Zone", () => {
  const diao = GENERALS.find((g) => g.name === "Diao Chan");
  const lust = diao.skills.find((s) => s.name === "Lust");
  assert.match(lust.text, /discard a card from your hand or Equipment Zone/);
});
