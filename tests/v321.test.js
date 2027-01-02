import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
let counter = 0;
function makeCard(name, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === name
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, `${name} exists`);
  card.uid = `${card.uid}-v321-${counter++}`;
  return card;
}
async function gameWith(humanSeat = null) {
  const prompts = [];
  const game = new Game({
    allBots: humanSeat == null,
    expansion: true,
    playerCount: 5,
    humanSeat: humanSeat == null ? 0 : humanSeat,
    rng: seededRng(321),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        prompts.push(prompt);
        if (prompt.kind === "respond" && game._rescueAnswer) {
          return game._rescueAnswer(prompt);
        }
        if (prompt.kind === "yesNo") return { yes: true };
        return {};
      },
    },
  });
  game._prompts = prompts;
  await game.setupGame();
  for (const p of game.players) {
    p.hand = []; p.judgement = [];
    p.equipment = { weapon: null, armor: null, plusMount: null, minusMount: null };
    p.alive = true; p.flags = {}; p.chained = false; p.flipped = false;
    p.markers = { Scar: [], Farmland: [] };
  }
  game.winner = null; game.discardPile = []; game.farmQueue = [];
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

test("v3.2.3: human Zhou Tai drinks Wine before any Scar", async () => {
  const game = await gameWith(0);
  const zhou = setGeneral(game, 0, "Zhou Tai", "Minister");
  const attacker = setGeneral(game, 1, "Zhang Fei", "Rebel");
  setGeneral(game, 2, "Liu Bei", "Monarch");
  const wine = give(game, 0, "Wine", "spade", 9);
  zhou.hp = 1; game.currentSeat = 1;
  deckTop(game, [["Dodge", "diamond", 8]]);
  game._rescueAnswer = (prompt) => prompt.seat === 0
    ? { cardUids: [wine.uid] } : {};
  await game.dealDamage(zhou, 1, attacker, { cardName: "Attack" });
  assert.ok(game._prompts.some((p) => p.kind === "respond"
    && p.seat === 0 && p.options.some((o) => o.cardUid === wine.uid)),
    "rescue prompt offers the Wine");
  assert.equal(zhou.hp, 1);
  assert.equal(zhou.hand.length, 0, "Wine spent");
  assert.equal(game.markerCount(zhou, "Scar"), 0, "no Scar after Wine rescue");
  assert.equal(game.deck.length, 1, "deck top untouched");
});

test("v3.2.3: declining rescue lets Undying place the Scar", async () => {
  const game = await gameWith(0);
  const zhou = setGeneral(game, 0, "Zhou Tai", "Minister");
  const attacker = setGeneral(game, 1, "Zhang Fei", "Rebel");
  setGeneral(game, 2, "Liu Bei", "Monarch");
  give(game, 0, "Wine", "spade", 9);
  zhou.hp = 1; game.currentSeat = 1;
  deckTop(game, [["Dodge", "diamond", 8]]);
  game._rescueAnswer = () => ({});
  await game.dealDamage(zhou, 1, attacker, { cardName: "Attack" });
  assert.equal(zhou.hp, 1);
  assert.equal(zhou.hand.length, 1, "declined Wine stays in hand");
  assert.equal(game.markerCount(zhou, "Scar"), 1);
});

test("v3.2.3: ally Peach rescues Zhou Tai before Undying", async () => {
  const game = await gameWith(0);
  const monarch = setGeneral(game, 0, "Liu Bei", "Monarch");
  const zhou = setGeneral(game, 1, "Zhou Tai", "Minister");
  const attacker = setGeneral(game, 2, "Zhang Fei", "Rebel");
  const peach = give(game, 0, "Peach", "heart", 3);
  zhou.hp = 1; game.currentSeat = 2;
  deckTop(game, [["Dodge", "diamond", 8]]);
  game._rescueAnswer = (prompt) => prompt.seat === 0
    ? { cardUids: [peach.uid] } : {};
  await game.dealDamage(zhou, 1, attacker, { cardName: "Attack" });
  assert.equal(zhou.hp, 1);
  assert.equal(monarch.hand.length, 0, "Monarch Peach spent");
  assert.equal(game.markerCount(zhou, "Scar"), 0);
});

test("v3.2.3: bots keep insufficient rescue cards and Undying settles", async () => {
  const game = await gameWith();
  const monarch = setGeneral(game, 0, "Liu Bei", "Monarch");
  const zhou = setGeneral(game, 1, "Zhou Tai", "Minister");
  const attacker = setGeneral(game, 2, "Zhang Fei", "Rebel");
  give(game, 0, "Peach", "heart", 3);
  give(game, 1, "Wine", "spade", 9);
  zhou.hp = 1; game.currentSeat = 2;
  deckTop(game, [["Dodge", "diamond", 8]]);
  await game.dealDamage(zhou, 3, attacker, { cardName: "Attack" });
  assert.equal(zhou.hp, 1, "Undying restores after failed rescue round");
  assert.equal(monarch.hand.length, 1, "insufficient Peach not wasted");
  assert.equal(zhou.hand.length, 1, "insufficient Wine not wasted");
  assert.equal(game.markerCount(zhou, "Scar"), 1);
});

test("v3.2.3: duplicate Scar kills only after rescue fails", async () => {
  const game = await gameWith();
  const monarch = setGeneral(game, 0, "Liu Bei", "Monarch");
  const zhou = setGeneral(game, 1, "Zhou Tai", "Minister");
  game.addMarker(zhou, "Scar", makeCard("Attack", "spade", 7));
  zhou.hp = 1; game.currentSeat = 0;
  deckTop(game, [["Peach", "heart", 7]]);
  await game.dealDamage(zhou, 1, monarch, { cardName: "Attack" });
  assert.equal(zhou.alive, false);
  assert.ok(game.logEntries.some((e) => /second Scar of rank 7 and dies/.test(e.text || e)));
});

test("v3.2.3: Inspiring into dying offers Wine before Scar, then draws", async () => {
  const game = await gameWith(0);
  const zhou = setGeneral(game, 0, "Zhou Tai", "Minister");
  const empty = setGeneral(game, 1, "Zhang Fei", "Rebel");
  setGeneral(game, 2, "Liu Bei", "Monarch");
  const wine = give(game, 0, "Wine", "spade", 9);
  zhou.hp = 1; game.currentSeat = 1;
  deckTop(game, [["Attack", "spade", 7], ["Dodge", "diamond", 2],
    ["Peach", "heart", 3]]);
  game._rescueAnswer = (prompt) => prompt.seat === 0
    ? { cardUids: [wine.uid] } : {};
  await game.finalPhase(empty);
  assert.equal(zhou.hp, 1);
  assert.equal(game.markerCount(zhou, "Scar"), 0);
  assert.equal(empty.hand.length, 2, "Inspiring draw still lands");
});

test("v3.2.3: version stamps", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.2.3");
  assert.match(read("sw.js"), /sanguosha-v103/);
  assert.match(read("index.html"), /WTK v3\.2\.3/);
  assert.match(read("index.html"), /Jan 1, 2027/);
  assert.match(read("README.md"), /\*\*Current Version:\*\* v3\.2\.3/);
  assert.match(read("README.md"), /\*\*Last Updated On:\*\* Jan 1, 2027/);
  assert.match(read("docs/RULEBOOK.md"), /\*\*Undying\.\*\* The dying rescue round runs first/);
  assert.match(read("src/rules.js"), /\*\*Undying\.\*\* The dying rescue round runs first/);
});
