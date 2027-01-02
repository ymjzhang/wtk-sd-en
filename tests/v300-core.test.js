import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import {
  GENERALS, EXPANSION_GENERALS, ALL_GENERALS, CARD_INFO,
  EXPANSION_CARD_INFO, ALL_CARD_INFO, buildDeck, generalPool,
  hasMonarchSkill,
} from "../src/data.js";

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
  return p;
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
  }
  game.winner = null;
  game.discardPile = [];
}

let giveCounter = 0;
function give(game, seat, cardName, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === cardName
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, `${cardName} ${suit || ""} ${rank || ""} exists`);
  card.uid = `${card.uid}-v300-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}
function equip(game, seat, cardName) {
  const card = buildDeck(true).find((c) => c.name === cardName);
  card.uid = `${card.uid}-v300-${giveCounter++}`;
  const slot = card.subtype === "Weapon" ? "weapon"
    : card.subtype === "Armor" ? "armor"
      : card.mount === "+1" ? "plusMount" : "minusMount";
  game.players[seat].equipment[slot] = card;
  return card;
}

test("v3 data: 31 expansion generals, 61 pool, display names, Yu Ji bot excluded", () => {
  assert.equal(GENERALS.length, 30);
  assert.equal(EXPANSION_GENERALS.length, 31);
  assert.equal(ALL_GENERALS.length, 61);
  assert.equal(generalPool(false).length, 30);
  assert.equal(generalPool(true).length, 61);
  assert.equal(generalPool({ expansion: true }).length, 61);
  const packs = {};
  for (const g of EXPANSION_GENERALS) packs[g.pack] = (packs[g.pack] || 0) + 1;
  assert.deepEqual(packs, { Wind: 8, Forest: 8, Fire: 8, Mountain: 7 });
  assert.ok(!ALL_GENERALS.some((g) => g.name === "Zuo Ci"));
  assert.equal(new Set(ALL_GENERALS.map((g) => g.id)).size, 61);
  const huLang = ALL_GENERALS.find((g) => g.name === "Yan Liang & Wen Chou");
  assert.equal(huLang.displayName, "Hu Lang Twin");
  const shuang = ALL_GENERALS.find((g) => g.name === "Zhang Zhao & Zhang Hong");
  assert.equal(shuang.displayName, "Shuang Zhang");
  const yuJi = ALL_GENERALS.find((g) => g.name === "Yu Ji");
  assert.equal(yuJi.botExcluded, true);
  assert.equal(ALL_GENERALS.find((g) => g.name === "Dong Zhuo").maxHp, 8);
  assert.ok(ALL_GENERALS.some((g) => g.name === "Wolong Zhuge"));
  assert.ok(ALL_GENERALS.some((g) => g.name === "Zhuge Liang"));
  for (const g of EXPANSION_GENERALS) {
    assert.ok(existsSync(new URL(`../${g.art}`, import.meta.url)), g.art);
    assert.ok(g.skills.length >= 1, g.name);
    for (const skill of g.skills) {
      assert.ok(skill.name && skill.text, `${g.name} skill text`);
      assert.ok(!skill.text.includes("\u2014"), "no em dashes");
    }
  }
  const monarchNames = EXPANSION_GENERALS.filter(hasMonarchSkill)
    .map((g) => g.name).sort();
  assert.deepEqual(monarchNames,
    ["Cao Pi", "Dong Zhuo", "Sun Ce", "Yuan Shao", "Zhang Jiao"]);
});

test("v3 data: deck 108 off, 160 on, exact expansion suit and rank", () => {
  assert.equal(buildDeck().length, 108);
  assert.equal(buildDeck(false).length, 108);
  const deck = buildDeck(true);
  assert.equal(deck.length, 160);
  assert.equal(new Set(deck.map((c) => c.uid)).size, 160);
  assert.equal(Object.keys(CARD_INFO).length, 32, "Basic names unchanged");
  assert.equal(Object.keys(EXPANSION_CARD_INFO).length, 11);
  assert.equal(Object.keys(ALL_CARD_INFO).length, 43);
  const expansionCards = deck.filter(
    (c) => c.pack === "Strategem of Warfare Expansion");
  assert.equal(expansionCards.length, 52);
  const counts = {};
  for (const c of expansionCards) counts[c.name] = (counts[c.name] || 0) + 1;
  assert.deepEqual(counts, {
    "Thunder Attack": 9, Dodge: 9, "Fire Attack": 5, Wine: 5, Peach: 4,
    "Iron Chains": 6, Negation: 3, "Flame Tactic": 3, Starvation: 2,
    "Guding Blade": 1, "Feathered Fan": 1, "Silver Lion Helmet": 1,
    "Rattan Armor": 2, "Hua Liu": 1,
  });
  const codes = (name) => expansionCards.filter((c) => c.name === name)
    .map((c) => `${c.suit[0].toUpperCase()}${c.rank}`).sort();
  assert.deepEqual(codes("Thunder Attack"),
    ["C5", "C6", "C7", "C8", "S4", "S5", "S6", "S7", "S8"]);
  assert.deepEqual(codes("Fire Attack"), ["D4", "D5", "H10", "H4", "H7"]);
  assert.deepEqual(codes("Wine"), ["C3", "C9", "D9", "S3", "S9"]);
  assert.deepEqual(codes("Iron Chains"),
    ["C10", "C11", "C12", "C13", "S11", "S12"]);
  assert.deepEqual(codes("Flame Tactic"), ["D12", "H2", "H3"]);
  assert.deepEqual(codes("Starvation"), ["C4", "S10"]);
  assert.deepEqual(codes("Guding Blade"), ["S1"]);
  assert.deepEqual(codes("Feathered Fan"), ["D1"]);
  assert.deepEqual(codes("Silver Lion Helmet"), ["C1"]);
  assert.deepEqual(codes("Rattan Armor"), ["C2", "S2"]);
  assert.deepEqual(codes("Hua Liu"), ["D13"]);
  assert.equal(ALL_CARD_INFO["Guding Blade"].range, 2);
  assert.equal(ALL_CARD_INFO["Feathered Fan"].range, 4);
  assert.equal(ALL_CARD_INFO.Starvation.delayed, true);
  assert.equal(ALL_CARD_INFO["Hua Liu"].mount, "+1");
  for (const name of Object.keys(EXPANSION_CARD_INFO)) {
    assert.ok(existsSync(new URL(`../${EXPANSION_CARD_INFO[name].art}`,
      import.meta.url)), name);
  }
});

test("v3 setup: expansion draft, deck, Yu Ji never dealt to bots, Dong Zhuo Monarch 9 HP", async () => {
  const game = await expansionGame(7, 5);
  assert.equal(game.expansion, true);
  assert.equal(game.deck.length, 160 - 20);
  const monarchDraft = game.draftOptions.find((d) => d.role === "Monarch");
  assert.equal(monarchDraft.optionIds.length, 5);
  assert.equal(new Set(monarchDraft.optionIds).size, 5, "disjoint options");
  const options = monarchDraft.optionIds
    .map((id) => ALL_GENERALS.find((g) => g.id === id));
  assert.ok(options.filter(hasMonarchSkill).length >= 3,
    "3 random Monarch-skill generals in the draft");
  for (let seed = 1; seed <= 30; seed++) {
    const g = await expansionGame(seed, seed % 2 ? 5 : 8);
    assert.ok(!g.players.some((p) => p.general.name === "Yu Ji"),
      `seed ${seed}: bot pool excludes Yu Ji`);
    assert.equal(new Set(g.players.map((p) => p.general.id)).size,
      g.players.length);
  }
  const dong = game.players[0];
  game.assignGeneral(dong, ALL_GENERALS.find((g) => g.name === "Dong Zhuo"), true);
  assert.equal(dong.maxHp, 9);
  assert.equal(dong.hp, 9);
  const standard = new Game({
    allBots: true, playerCount: 5, rng: seededRng(7),
    adapter: { ask: async () => { throw new Error("human prompt"); } },
  });
  assert.equal(standard.expansion, false, "expansion defaults off");
  await standard.setupGame();
  assert.equal(standard.deck.length, 108 - 20);
  assert.ok(standard.players.every((p) => p.general.pack === "Basic"),
    "non-expansion pack is Basic; Standard is the role version");
});

test("v3 chain: Rattan example grows downstream, global shared state", async () => {
  const game = await expansionGame(11, 5);
  clearZones(game);
  const [attacker, a, b, c, d] = game.players;
  for (const p of [a, b, c, d]) { p.maxHp = 10; p.hp = 10; }
  equip(game, a.seat, "Rattan Armor");
  equip(game, b.seat, "Rattan Armor");
  a.chained = true; b.chained = true; c.chained = true;
  // Wine-buffed Fire Attack base 2 into A with Rattan: A 3, B 4, C 4.
  await game.dealDamage(a, 2, attacker,
    { cardName: "Fire Attack", element: "fire" });
  assert.equal(a.hp, 7, "A takes 3");
  assert.equal(b.hp, 6, "B takes 4");
  assert.equal(c.hp, 6, "C takes 4");
  assert.equal(d.hp, 10, "unchained player untouched");
  assert.deepEqual([a.chained, b.chained, c.chained],
    [false, false, false],
    "chained status clears after fire spread");
  // Ordinary damage does not spread. Elemental damage to an unchained
  // player does not enter the chain.
  await game.dealDamage(a, 1, attacker, { cardName: "Attack" });
  assert.equal(a.hp, 6);
  assert.equal(b.hp, 6);
  await game.dealDamage(d, 1, attacker,
    { cardName: "Thunder Attack", element: "thunder" });
  assert.equal(d.hp, 9);
  assert.equal(b.hp, 6, "no spread from an unchained target");
});

test("v3 flip: skip whole turn, delayed Spells wait, still targetable", async () => {
  const game = await expansionGame(13, 5);
  clearZones(game);
  const [a, b] = game.players;
  setGeneral(game, a.seat, "Cao Ren");
  setGeneral(game, b.seat, "Zhang Fei");
  const acedia = give(game, a.seat, "Acedia", "spade", 6);
  a.hand = [];
  a.judgement.push(acedia);
  give(game, a.seat, "Peach");
  a.flipped = true;
  assert.equal(game.canAttack(b.seat, a.seat), true, "flipped is targetable");
  const handBefore = a.hand.length;
  game.currentSeat = a.seat;
  await game.takeTurn(a);
  assert.equal(a.flipped, false, "flips face-up on the skipped turn");
  assert.equal(a.hand.length, handBefore, "no draw on the skipped turn");
  assert.equal(a.judgement.length, 1,
    "delayed Spell does not resolve on the flip-up turn");
});

test("v3 Points Duel: higher rank wins, tie initiator does not win, Sun Ce obtains on win or draw", async () => {
  const game = await expansionGame(17, 5);
  clearZones(game);
  const [a, b, c] = game.players;
  give(game, a.seat, "Attack", "diamond", 13);
  give(game, a.seat, "Dodge", "diamond", 2);
  give(game, b.seat, "Attack", "heart", 10);
  let result = await game.pointsDuel(a, b);
  assert.equal(result.valid, true);
  assert.equal(result.initiatorWins, true);
  assert.equal(result.winnerSeat, a.seat);
  assert.equal(a.hand.length, 1, "both duel cards discard");
  assert.equal(b.hand.length, 0);
  assert.equal(game.discardPile.length, 2);

  clearZones(game);
  give(game, a.seat, "Duel", "spade", 1);
  give(game, b.seat, "Duel", "club", 1);
  result = await game.pointsDuel(a, b);
  assert.equal(result.draw, true);
  assert.equal(result.initiatorWins, false, "tie means initiator does not win");

  result = await game.pointsDuel(a, c);
  assert.equal(result.valid, false, "no hand card cannot be target");

  // Sun Ce as Monarch target: wins or draws, he obtains both cards.
  clearZones(game);
  for (const p of game.players) p.role = "Rebel";
  c.role = "Monarch";
  setGeneral(game, c.seat, "Sun Ce");
  give(game, a.seat, "Attack", "heart", 10);
  give(game, c.seat, "Attack", "diamond", 13);
  result = await game.pointsDuel(a, c);
  assert.equal(result.winnerSeat, c.seat);
  assert.equal(result.obtainedBySeat, c.seat);
  assert.equal(c.hand.length, 2, "Sun Ce obtains both cards on a win");

  clearZones(game);
  give(game, a.seat, "Duel", "spade", 1);
  give(game, c.seat, "Duel", "club", 1);
  result = await game.pointsDuel(a, c);
  assert.equal(result.draw, true);
  assert.equal(result.obtainedBySeat, c.seat, "Sun Ce obtains on a draw");
  assert.equal(c.hand.length, 2);

  clearZones(game);
  give(game, a.seat, "Attack", "diamond", 13);
  give(game, c.seat, "Attack", "heart", 10);
  result = await game.pointsDuel(a, c);
  assert.equal(result.winnerSeat, a.seat);
  assert.equal(result.obtainedBySeat, null,
    "Sun Ce does not obtain when he loses");
  assert.equal(c.hand.length, 0);
});

test("v3 Wine: one per play phase, buffs next Attack, dying heal self only", async () => {
  const game = await expansionGame(19, 5);
  clearZones(game);
  const [a, b] = game.players;
  setGeneral(game, a.seat, "Zhang Fei");
  setGeneral(game, b.seat, "Zhang Fei");
  b.maxHp = 10; b.hp = 10;
  const wine1 = give(game, a.seat, "Wine");
  give(game, a.seat, "Wine", "club", 9);
  const attack = give(game, a.seat, "Attack", "spade", 7);
  game.currentSeat = a.seat;
  let wineAction = game.legalActions(a).find((x) => x.asName === "Wine");
  assert.ok(wineAction);
  await game.executeAction(a, wineAction, [], []);
  assert.equal(a.flags.wineBuff, 1);
  assert.ok(!game.legalActions(a).some((x) => x.asName === "Wine"),
    "one Wine per play phase");
  const attackAction = game.legalActions(a)
    .find((x) => x.asName === "Attack" && x.cardUid === attack.uid);
  await game.executeAction(a, attackAction, [b.seat], []);
  assert.equal(b.hp, 8, "Wine-buffed Attack deals 2");
  assert.equal(a.flags.wineBuff, 0, "Wine spent on the Attack");
  assert.ok(game.discardPile.some((c) => c.uid === wine1.uid));

  // Dying Wine: self only, not a Peach, no save stat.
  clearZones(game);
  setGeneral(game, a.seat, "Zhang Fei");
  setGeneral(game, b.seat, "Zhang Fei");
  a.hp = 1;
  give(game, a.seat, "Wine");
  give(game, b.seat, "Wine", "club", 9);
  assert.ok(!game.peachOptions(b, a).some((o) => o.asName === "Wine"),
    "Wine never offered for another player");
  assert.ok(game.peachOptions(a, a).some((o) => o.asName === "Wine"));
  game.currentSeat = b.seat;
  await game.dealDamage(a, 1, b, { cardName: "Attack" });
  assert.equal(a.alive, true);
  assert.equal(a.hp, 1, "dying Wine heals the drinker back to 1");
  assert.equal(a.stats.saves, 0, "Wine is not a Peach save");
});

test("v3 delayed order: Lightning first, then LIFO, Starvation skips draw", async () => {
  const game = await expansionGame(23, 5);
  clearZones(game);
  const [a] = game.players;
  setGeneral(game, a.seat, "Zhang Fei");
  // Placed Acedia, then Starvation, then Lightning.
  for (const name of ["Acedia", "Starvation", "Lightning"]) {
    const card = give(game, a.seat, name);
    a.hand = a.hand.filter((c) => c.uid !== card.uid);
    card.asDelayed = name;
    a.judgement.push(card);
  }
  const judgementCard = (name, suit, rank) => {
    const card = buildDeck(true).find((c) => c.name === name
      && c.suit === suit && c.rank === rank);
    card.uid = `${card.uid}-v300-${giveCounter++}`;
    return card;
  };
  // Deck pops from the end: Lightning heart, Starvation club, Acedia heart.
  game.deck = [
    judgementCard("Peach", "heart", 3),
    judgementCard("Attack", "club", 2),
    judgementCard("Peach", "heart", 4),
  ];
  game.currentSeat = a.seat;
  const skipPlay = await game.judgementPhase(a);
  assert.deepEqual(game.lastJudgementOrder,
    ["Lightning", "Starvation", "Acedia"]);
  assert.equal(skipPlay, false);
  assert.equal(a.flags.skipDrawPhase, false, "club shakes off Starvation");

  clearZones(game);
  const starvation = give(game, a.seat, "Starvation");
  a.hand = [];
  starvation.asDelayed = "Starvation";
  a.judgement.push(starvation);
  game.deck = [judgementCard("Peach", "heart", 3)];
  await game.judgementPhase(a);
  assert.equal(a.flags.skipDrawPhase, true, "non-club skips the Draw phase");
});

test("v3 Iron Chains: up to two CCW including self, reforge exclusive", async () => {
  const game = await expansionGame(29, 5);
  clearZones(game);
  const [a, b, c] = game.players;
  const chains = give(game, a.seat, "Iron Chains");
  game.currentSeat = a.seat;
  const actions = game.legalActions(a)
    .filter((x) => x.cardUid === chains.uid);
  const chainAction = actions.find((x) => x.asName === "Iron Chains");
  assert.equal(actions.length, 1, "one Iron Chains action");
  assert.ok(chainAction, "chain offered");
  assert.equal(chainAction.minTargets, 0, "zero targets reforges");
  assert.equal(chainAction.maxTargets, 2);
  assert.ok(chainAction.targetSeats.includes(a.seat), "may self-target");
  await game.executeAction(a, chainAction, [b.seat, a.seat], []);
  assert.equal(a.chained, true);
  assert.equal(b.chained, true);
  assert.equal(c.chained, false);

  const chains2 = give(game, a.seat, "Iron Chains", "club", 10);
  const unlink = game.legalActions(a)
    .find((x) => x.asName === "Iron Chains" && x.cardUid === chains2.uid);
  await game.executeAction(a, unlink, [a.seat], []);
  assert.equal(a.chained, false, "Iron Chains unlinks");
  assert.equal(b.chained, true);

  const chains3 = give(game, a.seat, "Iron Chains", "club", 11);
  const handBefore = a.hand.length;
  const reforge = game.legalActions(a)
    .find((x) => x.asName === "Iron Chains" && x.cardUid === chains3.uid);
  await game.executeAction(a, reforge, [], []);
  assert.equal(a.hand.length, handBefore, "reforge discards and draws");
  assert.equal(b.chained, true, "reforge does not chain or unlink");
});

test("v3 elemental armor: Rattan, Silver Lion, Guding, Feathered Fan", async () => {
  const game = await expansionGame(31, 5);
  clearZones(game);
  const [a, b] = game.players;
  setGeneral(game, a.seat, "Zhang Fei");
  setGeneral(game, b.seat, "Zhang Fei");
  b.maxHp = 10; b.hp = 10;
  equip(game, b.seat, "Rattan Armor");
  game.currentSeat = a.seat;
  const attack = give(game, a.seat, "Attack", "spade", 7);
  let action = game.legalActions(a)
    .find((x) => x.asName === "Attack" && x.cardUid === attack.uid);
  await game.executeAction(a, action, [b.seat], []);
  assert.equal(b.hp, 10, "Rattan blocks ordinary Attack");

  a.attackedThisTurn = false;
  const fire = give(game, a.seat, "Fire Attack", "heart", 4);
  action = game.legalActions(a)
    .find((x) => x.asName === "Fire Attack" && x.cardUid === fire.uid);
  assert.ok(action, "Fire Attack is a legal play action");
  await game.executeAction(a, action, [b.seat], []);
  assert.equal(b.hp, 8, "Fire Attack deals 1 plus Rattan 1");

  // Silver Lion caps damage at 1 and heals when it leaves.
  clearZones(game);
  setGeneral(game, a.seat, "Zhang Fei");
  setGeneral(game, b.seat, "Zhang Fei");
  b.maxHp = 10; b.hp = 10;
  equip(game, b.seat, "Silver Lion Helmet");
  await game.dealDamage(b, 3, a,
    { cardName: "Lightning", element: "thunder" });
  assert.equal(b.hp, 9, "Silver Lion caps 3 thunder damage at 1");
  game.loseEquipment(b, "armor", "discard");
  assert.equal(b.hp, 10, "Silver Lion heals 1 when it leaves");

  // Guding Blade range 2, +1 against an empty hand.
  clearZones(game);
  setGeneral(game, a.seat, "Zhang Fei");
  setGeneral(game, b.seat, "Zhang Fei");
  b.maxHp = 10; b.hp = 10;
  equip(game, a.seat, "Guding Blade");
  assert.equal(game.attackRange(a.seat), 2);
  game.currentSeat = a.seat;
  const atk = give(game, a.seat, "Attack", "spade", 8);
  action = game.legalActions(a)
    .find((x) => x.asName === "Attack" && x.cardUid === atk.uid);
  await game.executeAction(a, action, [b.seat], []);
  assert.equal(b.hp, 8, "Guding deals +1 against no hand cards");

  // Feathered Fan: optional Fire conversion beside the plain Attack.
  clearZones(game);
  setGeneral(game, a.seat, "Zhang Fei");
  setGeneral(game, b.seat, "Zhang Fei");
  b.maxHp = 10; b.hp = 10;
  equip(game, a.seat, "Feathered Fan");
  equip(game, b.seat, "Rattan Armor");
  assert.equal(game.attackRange(a.seat), 4);
  game.currentSeat = a.seat;
  const atk2 = give(game, a.seat, "Attack", "spade", 9);
  const offered = game.legalActions(a).filter((x) => x.cardUid === atk2.uid);
  assert.ok(offered.some((x) => x.asName === "Attack"));
  const fanAction = offered.find((x) => x.asName === "Fire Attack");
  assert.ok(fanAction, "Feathered Fan offers Fire conversion");
  await game.executeAction(a, fanAction, [b.seat], []);
  assert.equal(b.hp, 8, "converted Fire Attack gains Rattan +1");
  assert.ok(!game.legalActions(a).some((x) => x.asName === "Attack"
    || x.asName === "Fire Attack"),
  "one Attack per turn still holds with Feathered Fan");
});

test("v3 Flame Tactic and Starvation resolve; Barbarian Invasion Rattan block", async () => {
  const game = await expansionGame(37, 5);
  clearZones(game);
  const [a, b, c] = game.players;
  setGeneral(game, a.seat, "Zhang Fei");
  setGeneral(game, b.seat, "Zhang Fei");
  setGeneral(game, c.seat, "Zhang Fei");
  a.role = "Rebel"; b.role = "Monarch"; c.role = "Minister";
  b.maxHp = 10; b.hp = 10;
  const flame = give(game, a.seat, "Flame Tactic", "heart", 2);
  give(game, a.seat, "Peach", "heart", 3);
  const revealed = give(game, b.seat, "Peach", "heart", 4);
  game.currentSeat = a.seat;
  const action = game.legalActions(a)
    .find((x) => x.asName === "Flame Tactic" && x.cardUid === flame.uid);
  await game.executeAction(a, action, [b.seat], []);
  assert.equal(b.hp, 9, "matching suit discard deals 1 fire damage");
  assert.ok(b.hand.some((x) => x.uid === revealed.uid),
    "revealed card stays in hand");

  // Starvation needs distance 1.
  clearZones(game);
  const starvation = give(game, a.seat, "Starvation");
  game.currentSeat = a.seat;
  const sAction = game.legalActions(a)
    .find((x) => x.asName === "Starvation" && x.cardUid === starvation.uid);
  assert.ok(sAction.targetSeats.includes(b.seat));
  assert.ok(!sAction.targetSeats.includes(c.seat),
    "Starvation target must be within distance 1");
  await game.executeAction(a, sAction, [b.seat], []);
  assert.equal(b.judgement.length, 1);
  assert.equal(game.delayedName(b.judgement[0]), "Starvation");

  // Rattan Armor blocks Barbarian Invasion with no response owed.
  clearZones(game);
  setGeneral(game, b.seat, "Zhang Fei");
  b.maxHp = 10; b.hp = 10;
  equip(game, b.seat, "Rattan Armor");
  const barbarian = give(game, a.seat, "Barbarian Invasion");
  game.currentSeat = a.seat;
  const bAction = game.legalActions(a)
    .find((x) => x.asName === "Barbarian Invasion"
      && x.cardUid === barbarian.uid);
  await game.executeAction(a, bAction, [], []);
  assert.equal(b.hp, 10, "Rattan blocks Barbarian Invasion");
});

test("v3 core state: markers, Zhou Tai hand limit, skill loss, limited, awakening, extra turn", async () => {
  const game = await expansionGame(41, 8);
  clearZones(game);
  const [a, , , d] = game.players;
  const zhou = setGeneral(game, a.seat, "Zhou Tai");
  zhou.hp = 4;
  assert.equal(game.handLimit(zhou), 4, "no Scars, limit is HP");
  game.addMarker(zhou, "Scar", give(game, a.seat, "Attack", "spade", 7));
  zhou.hand = [];
  game.addMarker(zhou, "Scar", give(game, a.seat, "Attack", "spade", 8));
  zhou.hand = [];
  assert.equal(game.handLimit(zhou), 2, "hand limit equals Scar count");
  assert.ok(!game.allZoneCards(zhou).some((c) => c.name === "Attack"),
    "markers sit outside steal and discard zones");
  for (let i = 0; i < 4; i++) give(game, a.seat, "Dodge", "diamond", 2 + i);
  await game.discardPhase(zhou);
  assert.equal(zhou.hand.length, 2, "discards down to Scar count");

  // Farmland reduces outgoing distance only.
  clearZones(game);
  const deng = setGeneral(game, a.seat, "Deng Ai");
  game.addMarker(deng, "Farmland", give(game, a.seat, "Attack", "spade", 7));
  deng.hand = [];
  game.addMarker(deng, "Farmland", give(game, a.seat, "Attack", "spade", 8));
  deng.hand = [];
  assert.equal(game.distance(a.seat, d.seat), 1, "3 seats minus 2 Farmlands");
  assert.equal(game.distance(d.seat, a.seat), 3, "incoming distance unchanged");

  assert.equal(game.useLimited(deng, "Total Chaos"), true);
  assert.equal(game.useLimited(deng, "Total Chaos"), false);
  assert.equal(game.markAwakened(deng, "Pathfinder"), true);
  assert.equal(game.markAwakened(deng, "Pathfinder"), false);
  game.gainSkill(deng, "Raid");
  assert.equal(game.hasSkill(deng, "Raid"), true);
  game.loseAllSkills(deng, "Broken Heart");
  assert.equal(game.hasSkill(deng, "Farmsteading"), false);
  assert.equal(game.hasSkill(deng, "Raid"), false,
    "skill loss covers awakened and gained skills");

  // Extra turn queue: Liu Shan, A, B seating. Give B the extra turn:
  // B extra, then A, then B own turn.
  const order = [];
  const monarchSeat = game.monarch().seat;
  const seatA = (monarchSeat + 1) % game.players.length;
  const seatB = (monarchSeat + 2) % game.players.length;
  game.currentSeat = monarchSeat;
  game.winner = null;
  game.takeTurn = async (p) => {
    order.push(p.seat);
    if (order.length === 1) game.grantExtraTurn(seatB);
    if (order.length === 4) game.winner = { side: "Monarch", text: "done" };
  };
  await game.run(10);
  assert.deepEqual(order, [monarchSeat, seatB, seatA, seatB]);
});

test("v3 judgement swap hook: Dark Magic swaps black and obtains original", async () => {
  const game = await expansionGame(43, 5);
  clearZones(game);
  const [a] = game.players;
  const zhang = setGeneral(game, a.seat, "Zhang Jiao");
  give(game, a.seat, "Attack", "spade", 7);
  const top = buildDeck(true).find((c) => c.name === "Peach"
    && c.suit === "heart" && c.rank === 3);
  top.uid = `${top.uid}-v300-${giveCounter++}`;
  game.deck = [top];
  game.currentSeat = a.seat;
  const card = await game.revealJudgement(zhang, "test", (c) => !game.isRed(c));
  assert.equal(card.suit, "spade", "black card becomes the judgement card");
  assert.ok(zhang.hand.some((c) => c.uid === top.uid),
    "Zhang Jiao obtains the original judgement card");
});

test("v3 transfer core: source amount element preserved, chain at new target, draw missing HP", async () => {
  const game = await expansionGame(47, 5);
  clearZones(game);
  const [attacker, xiao, liu] = game.players;
  setGeneral(game, liu.seat, "Liu Bei");
  liu.maxHp = 4; liu.hp = 3;
  xiao.chained = true; liu.chained = true;
  const handBefore = liu.hand.length;
  // Xiao Qiao already processed in the outer conduction, as in
  // the real dealDamage flow: she stays chained, Liu Bei takes
  // the fire damage, unchains, and draws after settlement.
  const session = { processed: new Set([xiao.seat]),
    tookElemental: [], current: 2 };
  await game.transferDamage(xiao, 2, attacker,
    { cardName: "Fire Attack", element: "fire",
      _chainSession: session }, liu);
  assert.equal(liu.hp, 1);
  assert.equal(liu.hand.length, handBefore + 3,
    "transfer 2 to 3 HP Liu Bei draws 3");
  assert.equal(xiao.hp, xiao.maxHp, "no chain spread back to Xiao Qiao");
  assert.equal(xiao.chained, true, "Xiao Qiao stays chained");
  assert.ok(session.tookElemental.includes(liu),
    "new target took elemental damage and unchains at spread end");
});
