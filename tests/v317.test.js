// v3.1.9: Yu Ji Bewilder in every card-play window, dying
// rescue included. The dying player never votes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

async function makeGame({ human = true, seed = 7 } = {}) {
  const prompts = [];
  const events = [];
  const game = new Game({
    expansion: true, playerCount: 5, humanSeat: 0,
    allBots: !human, rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      onEvent: (event) => events.push(event),
      ask: async (prompt) => {
        prompts.push(prompt);
        const custom = (game._answers || {})[prompt.kind];
        if (typeof custom === "function") return custom(prompt);
        switch (prompt.kind) {
          case "yesNo": return { yes: false };
          case "chooseCards":
            return { cardUids: (prompt.cardUids || [])
              .slice(0, prompt.min || 1) };
          case "chooseOption": return { optionId: prompt.botOptionId };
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
function setup(game, roles) {
  roles.forEach((role, seat) => {
    game.players[seat].role = role;
    game.players[seat].roleRevealed = role === "Monarch";
  });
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
  game.farmQueue = [];
  game._prompts.length = 0;
  game._events.length = 0;
  game.logLines = [];
  const yu = setGeneral(game, 0, "Yu Ji");
  for (let seat = 1; seat < 5; seat++) setGeneral(game, seat, "Zhang Fei");
  return yu;
}
let counter = 0;
function give(game, seat, name, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === name
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, name);
  card.uid = `${card.uid}-v317-${counter++}`;
  game.players[seat].hand.push(card);
  return card;
}
const marks = (game) => game._events.filter(
  (e) => e.type === "bewilderDoubt" || e.type === "bewilderBelieve");

test("v3.1.9 stamps", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.1.9");
  assert.match(read("sw.js"), /sanguosha-v99/);
  assert.match(read("index.html"), /WTK v3\.1\.9/);
  assert.match(read("README.md"), /\*\*Current Version:\*\* v3\.1\.9/);
});

test("Yu Ji declares Peach to rescue another player, dying player does not vote", async () => {
  const game = await makeGame();
  const yu = setup(game,
    ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const dying = game.players[1];
  dying.hp = 0;
  for (let seat = 2; seat < 5; seat++) game.players[seat].hp = 1;
  game.currentSeat = 0;
  const card = give(game, 0, "Dodge", "diamond", 2);
  let sawBewilder = false;
  game._answers.respond = (prompt) => {
    const option = prompt.options.find((o) => o.asName === "Bewilder");
    assert.ok(option, "rescue prompt offers Bewilder");
    assert.deepEqual(option.namedCardOptions, ["Peach"]);
    sawBewilder = true;
    return { asName: "Bewilder", cardUids: [card.uid],
      namedCard: "Peach" };
  };
  assert.equal(await game.dyingRescue(dying), true);
  assert.ok(sawBewilder);
  assert.equal(dying.hp, 1);
  assert.equal(yu.hand.length, 0);
  assert.ok(game.discardPile.some((c) => c.uid === card.uid));
  assert.equal(yu.stats.saves, 1);
  assert.equal(yu.stats.monarchSaves, 1);
  // Every living voter except Yu Ji and the dying Monarch.
  assert.deepEqual(marks(game).map((e) => e.seat).sort(), [2, 3, 4]);
  assert.equal(game._events.filter(
    (e) => e.type === "bewilderCleared").length, 1);
  assert.equal(game.bewilderState, null);
});

test("Yu Ji declares Peach or Wine in his own dying phase", async () => {
  for (const named of ["Peach", "Wine"]) {
    const game = await makeGame();
    const yu = setup(game,
      ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
    yu.hp = 0;
    for (let seat = 1; seat < 5; seat++) game.players[seat].hp = 1;
    game.currentSeat = 0;
    const card = give(game, 0, "Attack", "club", 2);
    game._answers.respond = (prompt) => {
      if (prompt.seat !== 0) return { cardUids: [] };
      const option = prompt.options.find((o) => o.asName === "Bewilder");
      assert.ok(option);
      assert.deepEqual(option.namedCardOptions, ["Peach", "Wine"]);
      return { asName: "Bewilder", cardUids: [card.uid],
        namedCard: named };
    };
    assert.equal(await game.dyingRescue(yu), true, named);
    assert.equal(yu.hp, 1, named);
    assert.ok(marks(game).every((e) => e.seat !== 0), named);
    assert.equal(game.bewilderState, null, named);
  }
});

test("failed rescue declaration re-asks while hand cards remain", async () => {
  const game = await makeGame();
  setup(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const dying = game.players[1];
  dying.hp = 0;
  game.currentSeat = 0;
  const bluff = give(game, 0, "Attack", "club", 2);
  const truth = give(game, 0, "Peach", "heart", 3);
  let asks = 0;
  game._answers.yesNo = () => ({ yes: true });
  game._answers.respond = () => {
    asks += 1;
    return { asName: "Bewilder",
      cardUids: [asks === 1 ? bluff.uid : truth.uid],
      namedCard: "Peach" };
  };
  assert.equal(await game.dyingRescue(dying), true);
  assert.equal(asks, 2);
  assert.equal(dying.hp, 1);
  assert.equal(game.bewilderState, null);
});

test("bot Yu Ji rescues through Bewilder under AI Takeover rules", async () => {
  const game = await makeGame({ human: false });
  const yu = setup(game,
    ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const dying = game.players[1];
  dying.hp = 0;
  for (let seat = 2; seat < 5; seat++) game.players[seat].hp = 1;
  game.currentSeat = 0;
  give(game, 0, "Dodge", "diamond", 2);
  game._answers.yesNo = () => ({ yes: false });
  assert.equal(await game.dyingRescue(dying), true);
  assert.equal(dying.hp, 1);
  assert.equal(yu.hand.length, 0);
});

test("Yu Ji declares the Total Chaos forced Attack, failure re-prompts", async () => {
  const game = await makeGame();
  const yu = setup(game,
    ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
  const bluff = give(game, 0, "Dodge", "diamond", 2);
  const truth = give(game, 0, "Attack", "heart", 10);
  let asks = 0;
  game._answers.yesNo = () => ({ yes: true });
  game._answers.forcedAttack = (prompt) => {
    assert.ok(prompt.options.some((o) => o.asName === "Bewilder"));
    asks += 1;
    return { asName: "Bewilder",
      cardUids: [asks === 1 ? bluff.uid : truth.uid],
      target: 1, targets: [1] };
  };
  const result = await game.forcedAttack(yu, game.players[2], [1, 4]);
  assert.equal(result.success, true);
  assert.equal(result.targetSeat, 1);
  assert.equal(asks, 2);
  assert.equal(yu.hand.length, 0);
});

test("failed Bewilder Negation re-prompts in the same window", async () => {
  const game = await makeGame();
  setup(game, ["Minister", "Monarch", "Rebel", "Rebel", "Turncoat"]);
  const bluff = give(game, 0, "Attack", "club", 2);
  const truth = give(game, 0, "Negation", "spade", 11);
  game.currentSeat = 1;
  let asks = 0;
  game._answers.yesNo = () => ({ yes: true });
  game._answers.respond = (prompt) => {
    assert.equal(prompt.need, "Negation");
    asks += 1;
    if (asks === 2) {
      for (let seat = 1; seat < 5; seat++) game.players[seat].hp = 1;
    }
    return { asName: "Bewilder",
      cardUids: [asks === 1 ? bluff.uid : truth.uid] };
  };
  assert.equal(await game.negationWindow("Steal", 2, 1, {}), true);
  assert.equal(asks, 2);
});

test("rescue UI arms Bewilder and declares through the name popup", () => {
  const app = read("src/app.js");
  assert.match(app, /function renderBewilderResponseModal\(p\)/);
  assert.match(app, /namedCardOptions/);
  assert.match(app, /p\.selectedSpecial === "Bewilder"/);
  assert.match(app, /toggleRespondSelection\(p, "special:Bewilder"\)/);
  assert.match(app, /renderBewilderResponseModal\(p\);/);
  assert.match(app, /respondAnswer\(p, p\.bewilderNamedCard\)/);
});
