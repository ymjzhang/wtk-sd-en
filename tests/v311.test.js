// v3.1.4 Jason rulings on the v3.1.0 uncertain items.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";
import * as ai from "../src/ai.js";

const read = (path) => readFileSync(
  new URL("../" + path, import.meta.url), "utf8");

async function makeGame({ human = false, seed = 311 } = {}) {
  const game = new Game({
    expansion: true, playerCount: 5, humanSeat: 0,
    allBots: !human, rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        const custom = (game._answers || {})[prompt.kind];
        if (typeof custom === "function") return custom(prompt);
        if (prompt.kind === "yesNo") return { yes: true };
        return {};
      },
    },
  });
  game._answers = {};
  await game.setupGame();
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
    p.limitedUsed = {};
  }
  game.winner = null;
  game.discardPile = [];
  game.logLines = [];
  return game;
}
function setRoles(game, roles) {
  roles.forEach((role, seat) => {
    game.players[seat].role = role;
    game.players[seat].roleRevealed = role === "Monarch";
  });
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
let counter = 0;
function give(game, seat, name, suit = "heart", rank = 3) {
  const card = buildDeck(true).find((c) => c.name === name
    && c.suit === suit && c.rank === rank)
    || buildDeck(true).find((c) => c.name === name);
  assert.ok(card, name);
  card.uid = `${card.uid}-v311-${counter++}`;
  game.players[seat].hand.push(card);
  return card;
}

test("bot before Pang Tong saves a Peach that cannot save him alone", async () => {
  const game = await makeGame();
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Liu Bei");
  const pang = setGeneral(game, 1, "Pang Tong");
  game.currentSeat = 0;
  game.aiMinds[0][1] = -3;
  const peach = give(game, 0, "Peach");
  pang.hp = -1;
  const rescued = await game.dyingRescue(pang);
  assert.equal(rescued, true);
  assert.equal(pang.hp, 3, "Nirvana resets him at his own turn");
  assert.ok(game.hasUsedLimited(pang, "Nirvana"));
  assert.ok(game.players[0].hand.some((c) => c.uid === peach.uid),
    "the insufficient Peach stays in the teammate hand");
});

test("bot before Pang Tong spends enough Peaches to save him alone", async () => {
  const game = await makeGame();
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Liu Bei");
  const pang = setGeneral(game, 1, "Pang Tong");
  game.currentSeat = 0;
  game.aiMinds[0][1] = -3;
  give(game, 0, "Peach", "heart", 3);
  give(game, 0, "Peach", "heart", 4);
  pang.hp = -1;
  const rescued = await game.dyingRescue(pang);
  assert.equal(rescued, true);
  assert.equal(pang.hp, 1);
  assert.equal(game.players[0].hand.length, 0);
  assert.ok(!game.hasUsedLimited(pang, "Nirvana"));
});

test("bot Pang Tong spends Peach first, then Nirvana if still dying", async () => {
  const game = await makeGame();
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Liu Bei");
  const pang = setGeneral(game, 1, "Pang Tong");
  game.currentSeat = 1;
  const peach = give(game, 1, "Peach");
  give(game, 1, "Dodge", "diamond", 2);
  pang.hp = -1;
  const rescued = await game.dyingRescue(pang);
  assert.equal(rescued, true);
  assert.equal(pang.hp, 3);
  assert.ok(game.hasUsedLimited(pang, "Nirvana"));
  assert.ok(game.discardPile.some((c) => c.uid === peach.uid),
    "his Peach was spent before the reset");
  assert.equal(pang.hand.length, 3, "Nirvana discards the rest, draws 3");
});

test("bot Pang Tong with enough Peach preserves Nirvana", async () => {
  const game = await makeGame();
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  setGeneral(game, 0, "Liu Bei");
  const pang = setGeneral(game, 1, "Pang Tong");
  game.currentSeat = 1;
  give(game, 1, "Peach", "heart", 3);
  pang.hp = 0;
  const rescued = await game.dyingRescue(pang);
  assert.equal(rescued, true);
  assert.equal(pang.hp, 1);
  assert.ok(!game.hasUsedLimited(pang, "Nirvana"));
});

test("human Pang Tong prompt still offers Peach or Nirvana choice", async () => {
  const game = await makeGame({ human: true });
  setRoles(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const pang = setGeneral(game, 0, "Pang Tong");
  setGeneral(game, 1, "Liu Bei");
  game.currentSeat = 0;
  game.aiMinds[0][1] = -3;
  const peach = give(game, 0, "Peach");
  pang.hp = -1;
  let sawPrompt = false;
  game._answers.respond = (prompt) => {
    sawPrompt = true;
    assert.equal(prompt.allowNirvana, true);
    assert.ok(prompt.options.some((o) => o.asName === "Nirvana"));
    return { cardUids: [peach.uid] };
  };
  const rescued = await game.dyingRescue(pang);
  assert.equal(sawPrompt, true);
  assert.equal(rescued, false,
    "human choice stands; no automatic Nirvana after a partial Peach");
  assert.ok(!game.hasUsedLimited(pang, "Nirvana"));
});

test("Breakdown at exactly 5 HP loses HP", () => {
  assert.equal(ai.decideBreakdown(null,
    { hp: 5, maxHp: 8, breakdownAbove5: 1,
      breakdownLastMode: "hp" }), "hp");
});

test("Borrowed Sword FIFO retains holder and replaces victim", () => {
  const app = read("src/app.js");
  assert.match(app,
    /isBorrowedSwordAction\(p\.selectedAction\)[\s\S]*?A fresh victim replaces the old one\.[\s\S]*?p\.selectedTargets = \[holderSeat, seat\]/);
  assert.match(app,
    /bewilderBorrowedSword[\s\S]*?else p\.selectedTargets = \[holderSeat, seat\]/);
});

test("bot score is tally only with no streak bonus; human breakdown stays", () => {
  const app = read("src/app.js");
  assert.match(app, /Bots show the tally only, with no breakdown/);
  assert.match(app, /streak: 0, eliminated: p\.alive === false/);
  assert.match(app, /function renderScoreBreakdown\(\)/);
  assert.match(app, /renderScoreBreakdown\(\) \+/);
});

test("Stats KPI strip remains", () => {
  const app = read("src/app.js");
  assert.match(app, /const cards = \[\s*\["Games", agg\.summary\.games\]/);
  assert.match(app, /html \+= '<div class="statcards">' \+ cards/);
});

test("v3.1.4 stamps and Liu Shan art dimensions", () => {
  const pkg = JSON.parse(read("package.json"));
  const manifest = JSON.parse(read("manifest.webmanifest"));
  const html = read("index.html");
  assert.equal(pkg.version, "3.1.9");
  assert.equal(manifest.name, "WTK v3.1.9");
  assert.equal(manifest.short_name, "WTK v3.1.9");
  assert.match(html, /Latest version: v3\.1\.9/);
  assert.match(read("sw.js"), /sanguosha-v99/);
  const art = readFileSync(new URL(
    "../assets/generals/liu-shan.webp", import.meta.url));
  assert.equal(art.toString("ascii", 0, 4), "RIFF");
  assert.ok(art.length > 50000, "approved Liu Shan art installed");
});

test("conservation: multi-target Horse Archery claims the Attack card once", async () => {
  const game = await makeGame();
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Pang De");
  const first = setGeneral(game, 1, "Zhang Fei");
  const second = setGeneral(game, 2, "Guan Yu");
  const third = setGeneral(game, 3, "Ma Chao");
  setGeneral(game, 4, "Zhao Yun");
  // First target: equipment only, so Horse Archery discards the
  // equipment and the Attack card reaches the discard pile after
  // this target, exactly as in the seed 8097636 duplication.
  const bow = give(game, 1, "Kirin Bow", "heart", 5);
  first.hand = first.hand.filter((c) => c.uid !== bow.uid);
  first.equipment.weapon = bow;
  give(game, 2, "Peach", "heart", 3);
  give(game, 3, "Peach", "diamond", 3);
  const attack = give(game, 0, "Fire Attack", "heart", 4);
  attacker.hand = attacker.hand.filter((c) => c.uid !== attack.uid);
  game.currentSeat = 0;
  const cause = { cards: [attack], taken: false };
  const attackStat = { landedCounted: false };
  for (const target of [first, second, third]) {
    await game.resolveAttack(attacker, target, [attack],
      { cause, attackStat, damageBonus: 0, element: "fire",
        attackName: "Fire Attack" });
  }
  const copies = [
    ...game.deck, ...game.discardPile,
    ...game.players.flatMap((p) => [...p.hand, ...p.judgement,
      ...game.equipCards(p),
      ...(p.markers ? [...p.markers.Scar, ...p.markers.Farmland] : [])]),
  ].filter((c) => c.uid === attack.uid);
  assert.equal(copies.length, 1, "Attack card exists exactly once");
  assert.ok(second.hand.some((c) => c.uid === attack.uid),
    "second target gains the card out of the discard pile");
  assert.ok(!third.hand.some((c) => c.uid === attack.uid),
    "third target cannot claim the same card again");
  assert.ok(!game.discardPile.some((c) => c.uid === attack.uid),
    "claimed card leaves the discard pile");
});
