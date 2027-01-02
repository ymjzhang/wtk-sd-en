import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

const read = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");
let counter = 0;
function makeCard(name, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === name
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, `${name} exists`);
  card.uid = `${card.uid}-v323-${counter++}`;
  return card;
}
async function gameWith(humanSeat) {
  const prompts = [];
  const game = new Game({
    allBots: false,
    expansion: true,
    playerCount: 5,
    humanSeat,
    rng: seededRng(323),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        prompts.push(prompt);
        if (game._answer) return game._answer(prompt);
        if (prompt.kind === "yesNo") return { yes: true };
        return {};
      },
    },
  });
  game._prompts = prompts;
  await game.setupGame();
  for (const p of game.players) {
    p.hand = []; p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true; p.flags = {}; p.chained = false;
    p.flipped = false; p.markers = { Scar: [], Farmland: [] };
  }
  game.winner = null; game.discardPile = []; game.farmQueue = [];
  game.pendingHeavenlyDraws = [];
  return game;
}
function setGeneral(game, seat, name, role) {
  const p = game.players[seat];
  p.general = ALL_GENERALS.find((g) => g.name === name);
  p.name = p.general.displayName || p.general.name;
  p.kingdom = p.general.kingdom; p.gender = p.general.gender;
  p.role = role; p.roleRevealed = role === "Monarch";
  p.maxHp = p.general.maxHp + (role === "Monarch" ? 1 : 0);
  p.hp = p.maxHp; p.skillsLost = false; p.lostSkills = [];
  p.gainedSkills = []; p.limitedUsed = {}; p.awakened = {};
  return p;
}
function give(game, seat, name, suit, rank) {
  const card = makeCard(name, suit, rank);
  game.players[seat].hand.push(card);
  return card;
}
function deckTop(game, specs) {
  game.deck = specs.map(([n, s, r]) => makeCard(n, s, r)).reverse();
}
function rescueWith(game, seat, peaches) {
  const queue = [...peaches];
  game._answer = (prompt) => {
    if (prompt.kind === "respond" && prompt.seat === seat
      && queue.length) {
      return { cardUids: [queue.shift().uid] };
    }
    if (prompt.kind === "chooseTarget"
      && /Banish whom/.test(prompt.title)) {
      return { target: 3 };
    }
    if (prompt.kind === "yesNo") return { yes: true };
    return {};
  };
}

test("v3.2.3: Cao Pi Banishment X snapshots missing HP before Peach", async () => {
  const game = await gameWith(1);
  const attacker = setGeneral(game, 0, "Zhang Fei", "Rebel");
  const cao = setGeneral(game, 1, "Cao Pi", "Minister");
  setGeneral(game, 2, "Liu Bei", "Monarch");
  const victim = setGeneral(game, 3, "Guan Yu", "Rebel");
  setGeneral(game, 4, "Zhang Liao", "Turncoat");
  assert.equal(cao.hp, 3); assert.equal(cao.maxHp, 3);
  const peach = give(game, 1, "Peach", "heart", 3);
  rescueWith(game, 1, [peach]);
  game.currentSeat = 0;
  deckTop(game, [["Attack", "spade", 7], ["Dodge", "diamond", 2],
    ["Attack", "club", 8]]);
  const result = await game.dealDamage(cao, 3, attacker,
    { cardName: "Attack" });
  assert.equal(result.missingAtDeduction, 3);
  assert.equal(cao.hp, 1, "one Peach rescues Cao Pi to 1 HP");
  assert.equal(victim.hand.length, 3,
    "Banishment X stays 3, not live missing HP 2");
  assert.equal(victim.flipped, true);
  assert.ok(game._prompts.some((p) => /They draw 3 cards/.test(p.title || "")));
});

test("v3.2.3: two rescue Peaches do not shrink Banishment X", async () => {
  const game = await gameWith(1);
  const attacker = setGeneral(game, 0, "Zhang Fei", "Rebel");
  const cao = setGeneral(game, 1, "Cao Pi", "Minister");
  setGeneral(game, 2, "Liu Bei", "Monarch");
  const victim = setGeneral(game, 3, "Guan Yu", "Rebel");
  setGeneral(game, 4, "Zhang Liao", "Turncoat");
  const peaches = [give(game, 1, "Peach", "heart", 3),
    give(game, 1, "Peach", "heart", 4)];
  rescueWith(game, 1, peaches);
  game.currentSeat = 0;
  deckTop(game, [["Attack", "spade", 7], ["Dodge", "diamond", 2],
    ["Attack", "club", 8]]);
  const result = await game.dealDamage(cao, 4, attacker,
    { cardName: "Attack" });
  assert.equal(result.missingAtDeduction, 3,
    "overkill snapshots the full missing bar, capped at max HP");
  assert.equal(cao.hp, 1, "two Peaches rescue from -1 HP");
  assert.equal(cao.hand.length, 0, "both Peaches spent");
  assert.equal(victim.hand.length, 3,
    "Banishment X stays 3 after two rescue Peaches");
});

test("v3.2.3: Heavenly Scent substitute draws snapshot after Peach", async () => {
  const game = await gameWith(2);
  const attacker = setGeneral(game, 0, "Zhang Fei", "Rebel");
  const xiao = setGeneral(game, 1, "Xiao Qiao", "Minister");
  const substitute = setGeneral(game, 2, "Cao Pi", "Rebel");
  setGeneral(game, 3, "Liu Bei", "Monarch");
  setGeneral(game, 4, "Zhang Liao", "Turncoat");
  assert.equal(substitute.hp, 3);
  assert.equal(substitute.maxHp, 3);
  const peach = give(game, 2, "Peach", "heart", 3);
  game._answer = (prompt) => {
    if (prompt.kind === "respond" && prompt.seat === 2) {
      return { cardUids: [peach.uid] };
    }
    if (prompt.kind === "chooseTarget"
      && /Banish whom/.test(prompt.title)) {
      return { decline: true };
    }
    if (prompt.kind === "yesNo") return { yes: true };
    return {};
  };
  game.currentSeat = 0;
  deckTop(game, [["Attack", "spade", 7], ["Dodge", "diamond", 2],
    ["Attack", "club", 8]]);
  const result = await game.transferDamage(xiao, 3, attacker,
    { cardName: "Attack" }, substitute);
  assert.equal(result.missingAtDeduction, 3);
  assert.equal(substitute.hp, 1, "Peach rescues substitute to 1 HP");
  assert.equal(substitute.hand.length, 3,
    "spent Peach, then Heavenly Scent draws snapshot X 3");
  assert.ok(game.logLines.some((line) =>
    /Cao Pi draws 3 cards after the transferred damage/.test(line)),
  game.logLines.join(" | "));
  assert.equal(game.pendingHeavenlyDraws.length, 0);
});

test("v3.2.3: Heroic Spirit and Arise Again keep live phase X", async () => {
  const game = await gameWith(0);
  const sun = setGeneral(game, 0, "Sun Jian", "Minister");
  const ally = setGeneral(game, 1, "Liu Bei", "Monarch");
  sun.hp = 2; // 4 max HP, live missing HP 2 in Preparation.
  give(game, 1, "Dodge", "diamond", 2);
  deckTop(game, [["Attack", "spade", 7], ["Dodge", "diamond", 8]]);
  game._answer = (prompt) => {
    if (prompt.kind === "chooseTarget") return { target: 1 };
    if (prompt.kind === "chooseOption") return { optionId: "drawMany" };
    if (prompt.kind === "chooseCards") {
      return { cardUids: [prompt.cardUids[0]] };
    }
    if (prompt.kind === "yesNo") return { yes: true };
    return {};
  };
  await game.heroicSpirit(sun);
  assert.ok(game._prompts.some((p) =>
    /They draw 2 then discard 1/.test(p.title || "")),
  "Heroic Spirit X is live lost HP in Preparation");
  assert.equal(ally.hand.length, 2, "draw 2 then discard 1 from 1 card");

  const game2 = await gameWith(2);
  const meng = setGeneral(game2, 2, "Meng Huo", "Rebel");
  meng.hp = 2; // 4 max HP, live missing HP 2 in Draw phase.
  deckTop(game2, [["Peach", "heart", 3], ["Attack", "spade", 7]]);
  game2._answer = (prompt) => prompt.kind === "yesNo"
    ? { yes: true } : {};
  await game2.drawPhase(meng);
  assert.ok(game2._prompts.some((p) =>
    /reveal the top 2 cards/.test(p.text || p.title || "")),
  "Arise Again X is live lost HP in Draw phase");
  assert.equal(meng.hp, 3);
  assert.equal(meng.hand.length, 1);
});

test("v3.2.3: ruling text and version stamps", () => {
  for (const path of ["src/data.js", "docs/GENERALS.md"]) {
    assert.match(read(path), /missing at HP deduction, before (any )?rescue healing/, path);
  }
  for (const path of ["docs/RULEBOOK.md", "src/rules.js"]) {
    assert.match(read(path),
      /currently missing uses the missing HP at this deduction, before checkpoint 5 rescue healing/, path);
    assert.match(read(path), /Banishment X is Cao Pi missing HP at/, path);
  }
  assert.equal(JSON.parse(read("package.json")).version, "3.2.3");
  assert.match(read("sw.js"), /sanguosha-v103/);
  assert.match(read("index.html"), /WTK v3\.2\.3/);
  assert.match(read("index.html"), /Jan 1, 2027/);
  assert.match(read("README.md"), /\*\*Current Version:\*\* v3\.2\.3/);
  assert.match(read("README.md"), /\*\*Last Updated On:\*\* Jan 1, 2027/);
});
