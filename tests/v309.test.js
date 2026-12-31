import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
function fnBody(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  const next = app.indexOf("\nfunction ", start + 10);
  return app.slice(start, next < 0 ? undefined : next);
}

async function makeGame({ human = false, seed = 7 } = {}) {
  const prompts = [];
  const game = new Game({
    expansion: true, playerCount: 5, humanSeat: 0,
    allBots: !human, rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        prompts.push(prompt);
        const custom = (game._answers || {})[prompt.kind];
        if (typeof custom === "function") return custom(prompt);
        switch (prompt.kind) {
          case "yesNo": return { yes: true };
          case "chooseCards":
            return { cardUids: prompt.cardUids.slice(0, prompt.min) };
          case "chooseTarget": return { target: prompt.targetSeats[0] };
          case "chooseOption": return { optionId: prompt.botOptionId };
          case "respond": {
            const options = prompt.options || [];
            const take = options.slice(0, prompt.count || 1);
            return { cardUids: take.map((o) => o.cardUid) };
          }
          case "takeCard":
            return { choices: Array.from(
              { length: prompt.count || 1 },
              (_, index) => ({ zone: "hand", index })) };
          default: return {};
        }
      },
    },
  });
  game._answers = {};
  game._prompts = prompts;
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
  }
  game.winner = null;
  game.discardPile = [];
  game.farmQueue = [];
  game._prompts.length = 0;
  game.logLines = [];
}
let counter = 0;
function makeCard(name, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === name
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, `${name} ${suit || ""} ${rank || ""}`);
  card.uid = `${card.uid}-v309-${counter++}`;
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

test("elemental Attacks never downgrade to plain Attack", async () => {
  const game = await makeGame({ seed: 31 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhu = setGeneral(game, 0, "Zhu Rong");
  setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Sun Quan");
  const fire = give(game, 0, "Fire Attack", "diamond", 4);
  const thunder = give(game, 0, "Thunder Attack", "spade", 4);
  for (const card of [fire, thunder]) {
    const actions = game.legalActions(zhu)
      .filter((a) => a.cardUid === card.uid);
    assert.deepEqual(actions.map((a) => a.asName), [card.name],
      card.name + " offers only itself, no As Attack twin");
  }
  // Guan Yu and Zhao Yun get no mislabeled downgrade either,
  // while their real conversions survive.
  const guan = setGeneral(game, 0, "Guan Yu");
  assert.ok(!game.legalActions(guan).some((a) =>
    a.cardUid === thunder.uid && a.asName === "Attack"));
  const zhao = setGeneral(game, 0, "Zhao Yun");
  const dodge = give(game, 0, "Dodge", "heart", 2);
  assert.ok(game.legalActions(zhao).some((a) =>
    a.cardUid === dodge.uid && a.asName === "Attack"
    && a.viaSkill === "Braveheart"));
  assert.ok(!game.legalActions(zhao).some((a) =>
    a.cardUid === fire.uid && a.asName === "Attack"));
  // Responses still answer an Attack need with elemental cards.
  const options = game.respondOptions(zhu, "Attack");
  assert.ok(options.some((o) => o.cardUid === thunder.uid));
});

test("no skill-less conversion action exists for any general", async () => {
  const game = await makeGame({ seed: 37 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Sun Quan");
  const cards = [
    give(game, 0, "Fire Attack", "diamond", 4),
    give(game, 0, "Thunder Attack", "spade", 4),
    give(game, 0, "Attack", "spade", 7),
    give(game, 0, "Dodge", "heart", 2),
    give(game, 0, "Peach", "heart", 3),
    give(game, 0, "Steal", "spade", 3),
  ];
  for (const general of ALL_GENERALS) {
    const p = setGeneral(game, 0, general.name);
    p.flags = { heroicDuoColor: "red" };
    for (const action of game.legalActions(p)) {
      if (action.cardUid && action.asName
        && action.asName !== action.cardName) {
        assert.ok(action.viaSkill,
          `${general.name}: ${action.cardName} as ${action.asName} has a skill`);
      }
    }
    void cards;
  }
});

test("Thunder Attack keeps thunder, conducts, and unchains", async () => {
  const game = await makeGame({ seed: 41 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const lu = setGeneral(game, 0, "Lu Xun");
  const zhu = setGeneral(game, 1, "Zhu Rong");
  setGeneral(game, 2, "Sun Quan");
  const thunder = give(game, 0, "Thunder Attack", "spade", 8);
  lu.chained = true;
  zhu.chained = true;
  game.currentSeat = 0;
  const action = game.legalActions(lu).find((a) =>
    a.cardUid === thunder.uid);
  assert.equal(action.asName, "Thunder Attack");
  await game.executeAction(lu, action, [1], []);
  assert.equal(zhu.hp, zhu.maxHp - 1, game.logLines.join(" | "));
  assert.equal(lu.hp, lu.maxHp - 1, "conduction reaches Lu Xun");
  assert.equal(lu.chained, false);
  assert.equal(zhu.chained, false);
  assert.ok(game.logLines.some((l) =>
    /plays Thunder Attack .* on Zhu Rong/.test(l)));
  assert.ok(!game.logLines.some((l) =>
    /Thunder Attack .* as Attack/.test(l)));
});

test("Dong Zhuo Lust demands two Dodges and says so", async () => {
  const game = await makeGame({ human: true, seed: 43 });
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  const zhu = setGeneral(game, 0, "Zhu Rong");
  const dong = setGeneral(game, 1, "Dong Zhuo");
  setGeneral(game, 2, "Sun Quan");
  const attack = give(game, 1, "Attack", "club", 3);
  give(game, 0, "Dodge", "heart", 12);
  game.currentSeat = 1;
  game.phase = "Play";
  await game.resolveAttack(dong, zhu, [attack]);
  assert.equal(zhu.hp, zhu.maxHp - 1,
    "one Dodge does not offset Lust: " + game.logLines.join(" | "));
  assert.ok(game.logLines.some((l) =>
    /must play 2 Dodges \(Lust\)/.test(l)), game.logLines.join(" | "));
  assert.ok(game.logLines.some((l) =>
    /plays 1 of 2 Dodges \(Lust\)/.test(l)), game.logLines.join(" | "));
  const prompt = game._prompts.find((p) => p.kind === "respond"
    && p.need === "Dodge");
  assert.equal(prompt.count, 2);
});

test("Frost Sword selects two cards in one prompt", async () => {
  const game = await makeGame({ human: true, seed: 47 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Taishi Ci");
  const target = setGeneral(game, 1, "Zhuge Liang");
  setGeneral(game, 2, "Sun Quan");
  equip(game, 0, "Frost Sword");
  const attack = give(game, 0, "Attack", "spade", 7);
  give(game, 1, "Peach", "heart", 3);
  give(game, 1, "Duel", "diamond", 1);
  give(game, 1, "Steal", "spade", 3);
  give(game, 1, "Negation", "club", 12);
  game.currentSeat = 0;
  game.phase = "Play";
  await game.resolveAttack(attacker, target, [attack]);
  const frostPrompts = game._prompts.filter((p) =>
    p.kind === "takeCard" && p.skillName === "Frost Sword");
  assert.equal(frostPrompts.length, 1, "one modal, not two");
  assert.equal(frostPrompts[0].count, 2);
  assert.equal(target.hand.length, 2, "two cards discarded at once");
  assert.equal(target.hp, target.maxHp, "damage cancelled");
});

test("chain overlay display holds apart from engine state", () => {
  const tile = fnBody("tileHTML");
  assert.match(tile, /chainDisplayOverrides/);
  assert.match(tile, /displayChained \? chainOverlayHTML/);
  const queue = fnBody("queueChainStatus");
  assert.match(queue, /chainDisplayOverrides\.set\(seat, !chained\)/,
    "static overlay held back while links settle");
  assert.match(queue, /job\.unchainSeats\.push\(seat\)/,
    "elemental unchain attaches to the damage job");
  const damage = fnBody("queueDamage");
  assert.match(damage, /Promise\.all\(jobs\)/,
    "damage and unchain run together");
  assert.match(damage, /chainStatusFx\(s, false\)/);
});

test("flight origins read real seat hosts only", () => {
  assert.match(fnBody("snapshotSourceRects"),
    /#seats \.seat\[data-seat\], #me\[data-seat\]/);
  assert.match(fnBody("seatElement"),
    /#seats \.seat\[data-seat=/);
  assert.doesNotMatch(app,
    /querySelectorAll\("\[data-seat\]"\)/,
    "no unscoped data-seat sweep can read an animation clone");
});

test("Bumper Harvest pick has no flight beat", () => {
  const queue = fnBody("queueBumperPick");
  assert.doesNotMatch(queue, /animateBumperPick|await sleep/);
  assert.match(queue, /renderBumper\(\)/);
  assert.match(queue, /adjustDisplayHandCount\(pickerSeat, 1\)/);
  assert.ok(!app.includes("function animateBumperPick"),
    "pick flight function removed");
});

test("take-card modal toggles up to the required count", () => {
  const modal = fnBody("renderTakeCardModal");
  assert.match(modal, /selectedTakes\.length === takeCount/);
  assert.match(modal, /toggleTake/);
  assert.match(modal, /choices: \[\.\.\.selectedTakes\]/);
});

test("stale plain Attack action cannot strip element", async () => {
  const game = await makeGame({ seed: 53 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const lu = setGeneral(game, 0, "Lu Xun");
  const zhu = setGeneral(game, 1, "Zhu Rong");
  setGeneral(game, 2, "Sun Quan");
  const thunder = give(game, 0, "Thunder Attack", "spade", 8);
  lu.chained = true;
  zhu.chained = true;
  game.currentSeat = 0;
  await game.executeAction(lu,
    { cardUid: thunder.uid, cardName: thunder.name, asName: "Attack" },
    [1], []);
  assert.equal(lu.hp, lu.maxHp - 1, "conduction still happens");
  assert.equal(zhu.chained, false);
  assert.ok(!game.logLines.some((l) => /as Attack/.test(l)));
});

test("Lust prompt carries the reason", async () => {
  const game = await makeGame({ human: true, seed: 59 });
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  const zhu = setGeneral(game, 0, "Zhu Rong");
  const dong = setGeneral(game, 1, "Dong Zhuo");
  setGeneral(game, 2, "Sun Quan");
  const attack = give(game, 1, "Attack", "club", 3);
  give(game, 0, "Dodge", "heart", 12);
  game.currentSeat = 1;
  await game.resolveAttack(dong, zhu, [attack]);
  const prompt = game._prompts.find((p) => p.kind === "respond");
  assert.equal(prompt.responseReason, "Lust");
  assert.match(fnBody("respondText"), /prompt\.responseReason/);
});

test("unchain lift predicted with damage, log consumed", () => {
  const damage = fnBody("queueDamage");
  // v3.1.0: every chained general unchains simultaneously
  // with the first elemental damage, not seat by seat.
  assert.match(damage, /job\.unchainSeats\.push\(s\)/);
  assert.match(damage, /new Set\(\[seat, \.\.\.chainedSeats\]\)/);
  assert.match(damage, /elementalUnchainFxDone\.add\(s\)/);
  const queue = fnBody("queueChainStatus");
  assert.match(queue, /elementalUnchainFxDone\.has\(seat\)/);
  assert.match(queue, /chainDisplayOverrides\.set\(seat, false\)/);
});

test("hand flight origin is owner-gated", () => {
  const fly = fnBody("flyCenterEntry");
  assert.match(fly, /entry\.fromSeat === humanSeat\(\)/);
  assert.match(fly, /sourceRects\.hand\.has\(entry\.card\.uid\)/);
});
