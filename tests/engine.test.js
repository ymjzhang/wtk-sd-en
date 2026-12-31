import test from "node:test";
import assert from "node:assert/strict";
import { Game, seededRng, cardLabel } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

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
  }
  game.winner = null;
}
let giveCounter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-test-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}

test("setup 5 and 8 players, Monarch plus 1 HP in both", async () => {
  for (const playerCount of [5, 8]) {
    const game = await botGame(7, playerCount);
    assert.equal(game.players.length, playerCount);
    const roles = game.players.map((p) => p.role).sort();
    const expected = playerCount === 5
      ? ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]
      : ["Minister", "Minister", "Monarch", "Rebel", "Rebel", "Rebel", "Rebel", "Turncoat"];
    assert.deepEqual(roles, expected);
    const monarch = game.monarch();
    assert.equal(monarch.maxHp, monarch.general.maxHp + 1,
      "Monarch bonus applies at 5 and 8 players");
    assert.equal(monarch.roleRevealed, true);
    assert.equal(game.currentSeat, monarch.seat, "Monarch takes the first turn");
    assert.equal(new Set(game.players.map((p) => p.general.id)).size, playerCount);
    for (const p of game.players) {
      assert.equal(p.hand.length, 4);
      assert.equal(p.hp, p.maxHp);
      if (p.role !== "Monarch") assert.equal(p.maxHp, p.general.maxHp);
    }
    assert.equal(game.deck.length, 108 - playerCount * 4);
    assert.equal(game.setup.monarchSeat, monarch.seat);
    assert.equal(game.setup.monarchGeneral.id, monarch.general.id);
  }
});

test("human draft option counts by role and setup steps", async () => {
  const seen = [];
  const steps = [];
  const game = new Game({
    playerCount: 5,
    humanSeat: 0,
    rng: seededRng(42),
    adapter: {
      onSetup: (info) => steps.push(info.step),
      humanPickGeneral: async (options, context) => {
        seen.push({ count: options.length, role: context.role,
          names: options.map((g) => g.name),
          monarchGeneral: context.monarchGeneral });
        return options[0].id;
      },
      ask: async () => ({ endTurn: true }),
    },
  });
  await game.setupGame();
  assert.equal(seen.length, 1, "human picks exactly once");
  const pick = seen[0];
  const human = game.players[0];
  assert.equal(pick.role, human.role);
  if (human.role === "Monarch") {
    assert.equal(pick.count, 5);
    for (const name of ["Cao Cao", "Liu Bei", "Sun Quan"]) {
      assert.ok(pick.names.includes(name), `Monarch draft includes ${name}`);
    }
  } else if (human.role === "Turncoat") {
    assert.equal(pick.count, 4);
    assert.ok(pick.monarchGeneral, "Monarch general shown before picking");
  } else {
    assert.equal(pick.count, 3);
    assert.ok(pick.monarchGeneral, "Monarch general shown before picking");
  }
  assert.ok(steps.includes(1) && steps.includes(2) && steps.includes(3));
  assert.equal(game.setup.humanRole, human.role);
});

test("distance with mounts, Ma Chao, and Gongsun Zan", async () => {
  const game = await botGame(11, 5);
  clearZones(game);
  const [a, b, c] = game.players;
  setGeneral(game, a.seat, "Zhang Fei");
  setGeneral(game, b.seat, "Zhang Fei");
  assert.equal(game.distance(a.seat, b.seat), 1);
  assert.equal(game.distance(a.seat, c.seat), 2);
  b.equipment.plusMount = buildDeck().find((x) => x.name === "Jue Ying");
  assert.equal(game.distance(a.seat, b.seat), 2);
  assert.equal(game.distance(b.seat, a.seat), 1);
  a.equipment.minusMount = buildDeck().find((x) => x.name === "Red Hare");
  assert.equal(game.distance(a.seat, c.seat), 1);
  a.equipment.minusMount = null;
  setGeneral(game, a.seat, "Ma Chao");
  assert.equal(game.distance(a.seat, c.seat), 1, "Horse Riding");
  setGeneral(game, a.seat, "Gongsun Zan");
  a.hp = 4;
  assert.equal(game.distance(a.seat, c.seat), 1, "Militia above 2 HP");
  a.hp = 2;
  assert.equal(game.distance(a.seat, c.seat), 2, "Militia off at 2 HP");
  assert.equal(game.distance(b.seat, a.seat), 2, "Militia plus 1 incoming at 2 HP");
  assert.equal(game.distance(a.seat, a.seat), 0);
  assert.equal(game.attackRange(a.seat), 1);
  a.equipment.weapon = buildDeck().find((x) => x.name === "Kirin Bow");
  assert.equal(game.attackRange(a.seat), 5);
  assert.ok(game.canAttack(a.seat, c.seat));
});

test("conversion skills read cards as other names", async () => {
  const game = await botGame(13, 5);
  const deck = buildDeck();
  const red = deck.find((c) => c.name === "Peach");
  const black = deck.find((c) => c.name === "Attack" && c.suit === "spade");
  const diamondDodge = deck.find((c) => c.name === "Dodge" && c.suit === "diamond");
  const p = game.players[0];
  setGeneral(game, 0, "Guan Yu");
  assert.ok(game.cardAs(p, red, "Attack"));
  setGeneral(game, 0, "Zhao Yun");
  assert.ok(game.cardAs(p, diamondDodge, "Attack"));
  assert.ok(game.cardAs(p, black, "Dodge"));
  setGeneral(game, 0, "Zhen Ji");
  assert.ok(game.cardAs(p, black, "Dodge"));
  setGeneral(game, 0, "Gan Ning");
  assert.ok(game.cardAs(p, black, "Burning Bridges"));
  setGeneral(game, 0, "Da Qiao");
  assert.ok(game.cardAs(p, diamondDodge, "Acedia"));
  setGeneral(game, 0, "Hua Tuo");
  game.currentSeat = 1;
  const redAttack = deck.find((c) => c.name === "Attack" && c.suit === "heart");
  assert.ok(game.cardAs(p, redAttack, "Peach"), "First Aid outside his turn");
  game.currentSeat = 0;
  assert.ok(!game.cardAs(p, redAttack, "Peach"), "First Aid stops on his turn");
});

test("legal actions grey out Peach at full HP and reactive cards", async () => {
  const game = await botGame(17, 5);
  clearZones(game);
  const p = setGeneral(game, 0, "Zhang Fei");
  p.hp = p.maxHp;
  give(game, 0, "Peach");
  give(game, 0, "Dodge");
  give(game, 0, "Negation");
  give(game, 0, "Attack", "spade");
  const actions = game.legalActions(p);
  assert.ok(!actions.some((a) => a.asName === "Peach"), "Peach at full HP");
  assert.ok(!actions.some((a) => a.asName === "Dodge"));
  assert.ok(!actions.some((a) => a.asName === "Negation"));
  const attack = actions.find((a) => a.asName === "Attack");
  assert.ok(attack);
  assert.deepEqual(attack.targetSeats.sort(), [1, 4],
    "range 1 reaches neighbors only");
  p.hp = p.maxHp - 1;
  assert.ok(game.legalActions(p).some((a) => a.asName === "Peach"));
  // Empty Fortress and Modesty targeting bans.
  setGeneral(game, 1, "Zhuge Liang");
  game.players[1].hand = [];
  assert.ok(!game.canAttack(0, 1), "Empty Fortress blocks Attack");
  setGeneral(game, 1, "Lu Xun");
  give(game, 1, "Attack");
  give(game, 0, "Steal");
  const steal = game.legalActions(p).find((a) => a.asName === "Steal");
  assert.ok(!steal || !steal.targetSeats.includes(1), "Modesty blocks Steal");
});

test("Negation window protects the Monarch from Acedia", async () => {
  const game = await botGame(19, 5);
  clearZones(game);
  const monarch = game.monarch();
  const minister = game.players.find((p) => p.role === "Minister");
  const rebel = game.players.find((p) => p.role === "Rebel");
  setGeneral(game, minister.seat, "Zhang Fei");
  give(game, minister.seat, "Negation");
  game.currentSeat = rebel.seat;
  const negated = await game.negationWindow("Acedia", monarch.seat, rebel.seat);
  assert.equal(negated, true);
  assert.equal(minister.hand.length, 0, "Negation was spent");
});

test("delayed spells: Lightning negated passes, Acedia negated is discarded", async () => {
  const game = await botGame(23, 5);
  clearZones(game);
  const monarch = game.monarch();
  const minister = game.players.find((p) => p.role === "Minister");
  setGeneral(game, minister.seat, "Zhang Fei");
  setGeneral(game, monarch.seat, "Sun Quan");
  monarch.hp = monarch.maxHp;
  const lightning = buildDeck().find((c) => c.name === "Lightning");
  lightning.asDelayed = "Lightning";
  monarch.judgement.push(lightning);
  give(game, minister.seat, "Negation");
  game.currentSeat = monarch.seat;
  const hpBefore = monarch.hp;
  await game.judgementPhase(monarch);
  assert.equal(monarch.hp, hpBefore, "no judgement, no damage");
  assert.ok(!monarch.judgement.includes(lightning));
  const next = game.players[game.nextAliveSeat(monarch.seat)];
  assert.ok(next.judgement.includes(lightning), "Lightning passes on");

  clearZones(game);
  const acedia = buildDeck().find((c) => c.name === "Acedia");
  acedia.asDelayed = "Acedia";
  monarch.judgement.push(acedia);
  give(game, minister.seat, "Negation");
  const skip = await game.judgementPhase(monarch);
  assert.equal(skip, false);
  assert.ok(game.discardPile.includes(acedia), "negated Acedia is discarded");
});

test("converted Acedia resolves and cannot stack", async () => {
  const game = await botGame(29, 5);
  clearZones(game);
  const daQiao = setGeneral(game, 0, "Da Qiao");
  const target = setGeneral(game, 1, "Zhang Fei");
  const diamond = give(game, 0, "Dodge", "diamond");
  const action = game.legalActions(daQiao)
    .find((a) => a.cardUid === diamond.uid && a.asName === "Acedia");
  assert.ok(action);
  await game.executeAction(daQiao, action, [1], []);
  assert.equal(target.judgement.length, 1);
  assert.equal(game.delayedName(target.judgement[0]), "Acedia");
  const diamond2 = give(game, 0, "Attack", "diamond");
  const again = game.legalActions(daQiao)
    .filter((a) => a.cardUid === diamond2.uid && a.asName === "Acedia");
  assert.ok(!again.length || !again[0].targetSeats.includes(1),
    "one Acedia per judgement zone");
  game.currentSeat = 1;
  game.deck.push(buildDeck().find((c) => c.name === "Attack" && c.suit === "spade"));
  const skip = await game.judgementPhase(target);
  assert.equal(skip, true, "non-heart judgement skips Play");
  assert.equal(target.judgement.length, 0);
  assert.ok(game.discardPile.some((c) => c.uid === diamond.uid));
});

test("Lv Bu Attack needs two Dodges", async () => {
  const game = await botGame(31, 5);
  clearZones(game);
  const lvBu = setGeneral(game, 0, "Lv Bu");
  const target = setGeneral(game, 1, "Zhang Fei");
  target.hp = 4;
  give(game, 1, "Dodge");
  const attack = give(game, 0, "Attack", "spade");
  lvBu.hand = lvBu.hand.filter((c) => c.uid !== attack.uid);
  game.currentSeat = 0;
  await game.resolveAttack(lvBu, target, [attack]);
  assert.equal(target.hp, 3, "one Dodge cannot offset Lv Bu");
  target.hp = 1;
  give(game, 1, "Dodge");
  give(game, 1, "Dodge", "heart");
  const attack2 = buildDeck().find((c) => c.name === "Attack" && c.suit === "club");
  await game.resolveAttack(lvBu, target, [attack2]);
  assert.equal(target.hp, 1, "two Dodges offset Lv Bu");
  assert.equal(target.hand.length, 1, "the first Dodge was kept");
});

test("Nio Shield blocks black Attack, Blue Steel Sword ignores armor", async () => {
  const game = await botGame(37, 5);
  clearZones(game);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const target = setGeneral(game, 1, "Zhang Fei");
  target.equipment.armor = buildDeck().find((c) => c.name === "Nio Shield");
  target.hp = 4;
  game.currentSeat = 0;
  const black = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
  await game.resolveAttack(attacker, target, [black]);
  assert.equal(target.hp, 4);
  attacker.equipment.weapon = buildDeck().find((c) => c.name === "Blue Steel Sword");
  const black2 = buildDeck().find((c) => c.name === "Attack" && c.suit === "club");
  await game.resolveAttack(attacker, target, [black2]);
  assert.equal(target.hp, 3, "Blue Steel Sword ignores Nio Shield");
});

test("dying rescue asks in turn order from the current turn player (rulebook, Q19 reversed)", async () => {
  const prompts = [];
  const game = new Game({
    playerCount: 5,
    humanSeat: 0,
    rng: seededRng(41),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        prompts.push(prompt);
        return { cardUids: [] };
      },
    },
  });
  await game.setupGame();
  clearZones(game);
  for (const p of game.players) {
    setGeneral(game, p.seat, "Zhang Fei");
    p.isHuman = true;
    give(game, p.seat, "Peach");
  }
  game.currentSeat = 2;
  const dying = game.players[4];
  dying.hp = 1;
  const source = game.players[2];
  await game.dealDamage(dying, 1, source, {});
  const peachPrompts = prompts.filter((p) => p.kind === "respond" && p.need === "Peach");
  assert.deepEqual(peachPrompts.map((p) => p.seat), [2, 3, 4, 0, 1],
    "current turn player seat 2 first, then counterclockwise");
  assert.equal(dying.alive, false);
});

test("death rewards, Monarch Minister penalty, Turncoat lone survivor", async () => {
  const game = await botGame(43, 5);
  clearZones(game);
  const monarch = game.monarch();
  const rebel = game.players.find((p) => p.role === "Rebel");
  const minister = game.players.find((p) => p.role === "Minister");
  const turncoat = game.players.find((p) => p.role === "Turncoat");
  for (const p of game.players) setGeneral(game, p.seat, "Zhang Fei");
  rebel.hp = 1;
  const handBefore = monarch.hand.length;
  await game.dealDamage(rebel, 1, monarch, {});
  assert.equal(rebel.alive, false);
  assert.equal(rebel.roleRevealed, true);
  assert.equal(monarch.hand.length, handBefore + 3, "Rebel kill draws 3");
  assert.equal(game.winner, null);
  minister.hp = 1;
  monarch.equipment.weapon = buildDeck().find((c) => c.name === "Kirin Bow");
  await game.dealDamage(minister, 1, monarch, {});
  assert.equal(minister.alive, false);
  assert.equal(monarch.hand.length, 0, "Monarch discards hand");
  assert.equal(monarch.equipment.weapon, null, "Monarch discards equipment");
  // Leave only Monarch and Turncoat, then the Monarch falls.
  for (const p of game.players) {
    if (p.role === "Rebel" && p.alive) {
      p.alive = false;
      p.roleRevealed = true;
    }
  }
  monarch.hp = 1;
  await game.dealDamage(monarch, 1, turncoat, {});
  assert.equal(game.winner.side, "Turncoat");
});

test("human Play phase prompt carries legal actions", async () => {
  const prompts = [];
  const game = new Game({
    playerCount: 5,
    humanSeat: 0,
    rng: seededRng(47),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        prompts.push(prompt);
        return { endTurn: true };
      },
    },
  });
  await game.setupGame();
  const human = game.players[0];
  game.currentSeat = 0;
  await game.playPhase(human);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].kind, "playAction");
  assert.equal(prompts[0].seat, 0);
  assert.ok(Array.isArray(prompts[0].actions));
  for (const action of prompts[0].actions) {
    assert.ok(action.id && action.label);
    assert.ok("cardUid" in action && "asName" in action && "skillName" in action);
    assert.ok("targetSeats" in action && "minTargets" in action
      && "maxTargets" in action);
  }
  assert.ok(cardLabel(human.hand[0]).length > 0);
});

test("self-play terminates with a winner and conserves cards", async () => {
  const winners = {};
  for (let seed = 1; seed <= 40; seed++) {
    const playerCount = seed % 2 ? 5 : 8;
    const game = new Game({
      allBots: true,
      playerCount,
      rng: seededRng(seed * 7919),
      adapter: {
        ask: async () => { throw new Error("Human prompt in bot game."); },
      },
    });
    const winner = await game.run(600);
    assert.ok(winner, `seed ${seed} produces a winner`);
    assert.ok(["Monarch", "Rebel", "Turncoat"].includes(winner.side));
    winners[winner.side] = (winners[winner.side] || 0) + 1;
    const uids = new Set();
    let total = 0;
    const add = (card) => { total++; uids.add(card.uid); };
    game.deck.forEach(add);
    game.discardPile.forEach(add);
    for (const p of game.players) {
      p.hand.forEach(add);
      p.judgement.forEach(add);
      game.equipCards(p).forEach(add);
    }
    assert.equal(total, 108, `seed ${seed} card count`);
    assert.equal(uids.size, 108, `seed ${seed} unique cards`);
  }
  console.log("self-play winners over 40 seeds:", winners);
});

test("halberd multi-target Attack with Treachery conserves the card", async () => {
  const game = await botGame(53, 5);
  clearZones(game);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const cao = setGeneral(game, 1, "Cao Cao");
  const other = setGeneral(game, 2, "Zhang Fei");
  attacker.equipment.weapon = buildDeck()
    .find((c) => c.name === "Sky Piercing Halberd");
  const attack = give(game, 0, "Attack", "diamond");
  cao.hp = 4;
  other.hp = 4;
  game.currentSeat = 0;
  const action = game.legalActions(attacker)
    .find((a) => a.cardUid === attack.uid && a.asName === "Attack");
  assert.equal(action.maxTargets, 3, "last hand card with halberd");
  await game.executeAction(attacker, action, [1, 2], []);
  const copies = [
    ...game.discardPile,
    ...game.players.flatMap((p) => [...p.hand, ...p.judgement,
      ...game.equipCards(p)]),
  ].filter((c) => c.uid === attack.uid);
  assert.equal(copies.length, 1, "attack card exists exactly once");
  assert.ok(cao.hand.some((c) => c.uid === attack.uid),
    "Cao Cao took the damage card");
});
