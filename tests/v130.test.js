import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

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
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
  }
  game.winner = null;
  game.logLines = [];
}
let giveCounter = 0;
function give(game, seat, cardName) {
  const card = buildDeck().find((c) => c.name === cardName);
  card.uid = `${card.uid}-v130-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}
async function rescueGame(ask) {
  const events = [];
  const delays = [];
  const game = new Game({
    playerCount: 5,
    humanSeat: 0,
    rng: seededRng(130),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask,
      delay: async (ms) => { delays.push(ms); },
      onDyingRescue: (event) => events.push(event),
    },
  });
  await game.setupGame();
  delays.length = 0;
  events.length = 0;
  clearZones(game);
  for (let seat = 0; seat < 5; seat++) {
    setGeneral(game, seat, "Zhang Fei");
    game.players[seat].isHuman = seat === 0;
  }
  return { game, events, delays };
}

test("v1.30: rescue round asks every seat in order, human without Peach", async () => {
  const prompts = [];
  const { game, events, delays } = await rescueGame(async (prompt) => {
    prompts.push(prompt);
    return { cardUids: [] };
  });
  const dying = game.players[2];
  dying.hp = 0;
  // Rescue starts at the current turn player, seat 1, and runs
  // counterclockwise through every alive seat.
  game.currentSeat = 1;
  const rescued = await game.dyingRescue(dying);
  assert.equal(rescued, false);
  const asks = events.filter((e) => e.type === "dyingRescueAsk");
  assert.deepEqual(asks.map((e) => e.rescuerSeat), [1, 2, 3, 4, 0],
    "border order starts at the turn player, nobody skipped");
  assert.ok(asks.every((e) => e.dyingSeat === 2 && e.needed === 1));
  assert.equal(events[0].type, "dyingRescueStart");
  assert.deepEqual(events[0].rescuerSeats, [1, 2, 3, 4, 0]);
  assert.equal(events[events.length - 1].type, "dyingRescueEnd");
  assert.equal(events[events.length - 1].rescued, false);
  // The human holds no Peach and still gets the decision.
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].kind, "respond");
  assert.equal(prompts[0].need, "Peach");
  assert.equal(prompts[0].seat, 0);
  assert.equal(prompts[0].count, 1);
  assert.deepEqual(prompts[0].options, []);
  // Every bot rescuer got the same paced beat, Peach or not.
  assert.deepEqual(delays, [450, 450, 450, 450]);
});

test("v1.30: rescue stops at the saver, needed count rides the prompt", async () => {
  const prompts = [];
  const { game, events } = await rescueGame(async (prompt) => {
    prompts.push(prompt);
    return { cardUids: prompt.options.map((o) => o.cardUid) };
  });
  const dying = game.players[3];
  dying.role = "Monarch";
  dying.hp = -1;
  // Seat 1 is a Minister holding a Peach. The round reaches
  // seat 1 first from the turn player and ends there, one
  // Peach short, so the round continues to seat 2, then the
  // human at seat 0 is never reached once seat 2 saves.
  game.players[1].role = "Minister";
  give(game, 1, "Peach");
  game.players[2].role = "Minister";
  give(game, 2, "Peach");
  game.currentSeat = 1;
  const rescued = await game.dyingRescue(dying);
  assert.equal(rescued, true);
  assert.equal(dying.hp, 1);
  const asks = events.filter((e) => e.type === "dyingRescueAsk");
  assert.deepEqual(asks.map((e) => e.rescuerSeat), [1, 2]);
  assert.deepEqual(asks.map((e) => e.needed), [2, 1]);
  assert.equal(prompts.length, 0, "human not asked after the save");
});

test("v1.30: human prompt carries the full Peach count", async () => {
  const prompts = [];
  const { game } = await rescueGame(async (prompt) => {
    prompts.push(prompt);
    return { cardUids: [] };
  });
  const dying = game.players[4];
  dying.hp = -2;
  game.currentSeat = 0;
  await game.dyingRescue(dying);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].count, 3);
  assert.equal(prompts[0].targetSeat, 4);
});

test("v1.30: app wires rescue border, thinking, and prompt text", () => {
  assert.match(app, /onDyingRescue: \(event\) => \{/);
  assert.match(app, /function onDyingRescueEvent\(event\) \{/);
  assert.match(app, /S\.rescueSeat = event\.rescuerSeat;\s*setDecider\(event\.rescuerSeat\);/);
  assert.match(app, /S\.rescueSeat = null;/);
  // Thinking text follows the displayed decider, which the
  // rescue ask moves seat by seat behind the queue.
  assert.match(app, /const seat = S\.displayedDeciderSeat !== null/);
  // Prompt names the count and the dying player.
  assert.match(app, /"Play " \+ count \+ " Peach on "/);
  // Away return opens the hamburger dropdown as the paused
  // signal; Resume (or any dropdown close that resumes)
  // releases the away hold with the dropdown hold. Closing
  // without resume, for Game Rules, Settings, or the leave
  // confirmation, releases nothing.
  assert.match(app, /function onAwayVisible\(\) \{[\s\S]*?openHeadMenu\(\);/);
  assert.match(app, /function openHeadMenu\(\) \{\s*setPaused\(true\);/);
  const closeHead = app.slice(app.indexOf("function closeHeadMenu("),
    app.indexOf("function toggleHeadMenu()"));
  assert.match(closeHead, /function closeHeadMenu\(resume = true\)/);
  assert.match(closeHead,
    /if \(resume\) \{\s*setPaused\(false\);\s*setPaused\(false, "away"\);/);
  assert.match(app, /\$\("resumebtn"\)\.onclick = \(\) => closeHeadMenu\(\);/);
  assert.match(app, /closeHeadMenu\(false\)/);
});

test("v1.30: README keeps one play call to action", () => {
  const calls = readme.match(/Play the game now/g) || [];
  assert.equal(calls.length, 1, "one play link near the top");
  assert.ok(!readme.includes("No install, no account"),
    "deleted block stays deleted");
  assert.ok(!readme.includes("Sanguosha seats you against bots"),
    "deleted block stays deleted");
  assert.ok(!readme.includes("—"), "no em dashes");
  // Distinct facts survive the trim.
  for (const fact of ["30 generals", "108-card", "Five-Player Mode",
      "Eight-Player Mode", "Blazing Beaver", "noncommercial"]) {
    assert.ok(readme.includes(fact), `README keeps: ${fact}`);
  }
});
