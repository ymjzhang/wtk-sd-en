import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const app = read("src/app.js");
const engine = read("src/engine.js");
const css = read("styles.css");
const html = read("index.html");

function fnSource(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name);
  let depth = 0;
  for (let i = app.indexOf("{", start); i < app.length; i++) {
    if (app[i] === "{") depth++;
    if (app[i] === "}" && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(name);
}

test("v3.1.5 stamps", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.1.9");
  assert.match(read("sw.js"), /sanguosha-v99/);
  assert.match(html, /WTK v3\.1\.9/);
  assert.match(read("README.md"), /\*\*Current Version:\*\* v3\.1\.9/);
});

test("animation identity: structured, log, area, draw owners dedupe", () => {
  assert.match(app, /structuredEventSeen/);
  assert.match(app, /event\.type \+ ":" \+ event\.eventId/);
  assert.match(app, /claimArrowIdentity/);
  assert.match(app, /arrowRecent/);
  assert.match(app, /areaFanSeen/);
  assert.match(engine, /cardUid: card && card\.uid/);
  assert.match(engine, /cardUids: drawn\.map/);
  assert.match(app, /pending\.fromEvent !== !!fromEvent/);
  // Declaration arrow already drew; announcement stays silent.
  assert.match(engine, /dodgeReason[\s\S]{0,220}noArrow: true/);
  assert.match(engine, /skipMonarchAsk[\s\S]{0,220}noArrow: true/);
  // Every direct arrow path routes through the claim helper.
  for (const name of ["queueArrows", "queueCenterFx"]) {
    assert.match(fnSource(name), /claimArrowIdentity/, name);
  }
  assert.match(fnSource("appendCenterEntry"), /identity/);
});

test("arrow claim: identity and untagged consequence duplicate once", () => {
  const prelude = "const S = { arrowSeen: new Set(), " +
    "arrowRecent: new Map(), currentLogEventId: null, " +
    "logSeenIndex: 10 }; " +
    "function arrowSpecSeats(spec) { return Array.isArray(spec) " +
    "? spec : spec.chain; }\n";
  const claim = new Function(prelude + fnSource("claimArrowIdentity") +
    "; return claimArrowIdentity;")();
  assert.deepEqual(claim(7, [[1, 2]]), [[1, 2]]);
  assert.deepEqual(claim(7, [[1, 2]]), []);
  // Benevolence gives log repeats the structured arrow untagged.
  assert.deepEqual(claim(undefined, [[1, 2]]), []);
  // Genuine repeat with a new identity draws again.
  assert.deepEqual(claim(8, [[1, 2]]), [[1, 2]]);
  assert.deepEqual(claim(9, [[2, 1]]), [[2, 1]]);
});

test("hamburger dropdown fronts panels, Game Rules plural", () => {
  const layer = (name) => Number(css.match(
    new RegExp(name + ":(\\d+);"))[1]);
  assert.ok(layer("--z-dropdown") > layer("--z-panel"));
  assert.ok(layer("--z-dropdown") > layer("--z-log"));
  assert.ok(layer("--z-dropdown") < layer("--z-corner"));
  assert.match(html, /<h2>Game Rules<\/h2>/);
  assert.match(html, /aria-label="Game Rules"/);
  assert.doesNotMatch(html, /Game Rule"/);
  assert.doesNotMatch(html, /<h2>Game Rule<\/h2>/);
});

test("multi-card conversions stack at max overlap with as label", () => {
  assert.match(css, /left:calc\(var\(--stack-card-w\) \/ 2\)/);
  assert.match(css, /\.active-stack-stage\{[^}]*width:calc\(var\(--stack-card-w\) \* 1\.5\)/);
  assert.match(app, /stackAs \? " as " \+ stackAs/);
  assert.match(app, /serpentStack \? \(index === 0 \? "Attack"/);
  assert.match(app, /index === 0 \? "Raining Arrows" : null/);
});

test("self select preserves scroll across rerender", () => {
  const body = fnSource("renderSetupPanel");
  assert.match(body, /scrollState/);
  assert.match(body, /restoreScroll\(\)/);
  assert.match(body, /node\.scrollTop = saved\.top/);
});

async function makeGame(ask) {
  const delays = [];
  const events = [];
  const game = new Game({
    expansion: true, playerCount: 5, humanSeat: 0, allBots: false,
    rng: seededRng(315),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: ask || (async () => ({})),
      delay: async (ms) => { delays.push(ms); },
      onEvent: (event) => events.push(event),
    },
  });
  await game.setupGame();
  for (const p of game.players) {
    p.hand = []; p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true; p.flags = {}; p.chained = false;
    p.flipped = false; p.markers = { Scar: [], Farmland: [] };
    p.skillsLost = false; p.lostSkills = []; p.gainedSkills = [];
    p.isHuman = p.seat === 0;
  }
  game.winner = null;
  game._delays = delays;
  game._events = events;
  return game;
}
function setGeneral(game, seat, name, role) {
  const p = game.players[seat];
  p.general = ALL_GENERALS.find((g) => g.name === name);
  p.name = p.general.displayName || p.general.name;
  p.kingdom = p.general.kingdom;
  p.gender = p.general.gender;
  if (role) p.role = role;
  p.maxHp = p.general.maxHp + (p.role === "Monarch" ? 1 : 0);
  p.hp = p.maxHp;
  return p;
}
function cards(n) {
  return buildDeck(true).slice(0, n).map((c, i) =>
    ({ ...c, uid: "v315-" + i + "-" + c.uid }));
}

test("Stabilization popup selects discard, rest obtained, one prompt", async () => {
  const prompts = [];
  const game = await makeGame(async (prompt) => {
    prompts.push(prompt);
    return { cardUids: [prompt.cardUids[1]] };
  });
  const shuang = setGeneral(game, 0, "Zhang Zhao & Zhang Hong", "Minister");
  const turn = setGeneral(game, 1, "Zhang Fei", "Monarch");
  const discarded = cards(3);
  game.discardPile = [...discarded];
  game.lastDiscardPhase = { seat: 1, cards: discarded,
    cardUids: discarded.map((c) => c.uid) };
  await game.stabilizationCheck(turn);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].kind, "chooseCards");
  assert.equal(prompts[0].from, "discard");
  assert.deepEqual(prompts[0].cardUids, discarded.map((c) => c.uid));
  assert.deepEqual(turn.hand.map((c) => c.uid), [discarded[1].uid]);
  assert.deepEqual(shuang.hand.map((c) => c.uid).sort(),
    [discarded[0].uid, discarded[2].uid].sort());
  assert.equal(game.discardPile.length, 0);
});

test("Stabilization single discard collapses to Confirm only", async () => {
  const prompts = [];
  const game = await makeGame(async (prompt) => {
    prompts.push(prompt);
    return { yes: true };
  });
  const shuang = setGeneral(game, 0, "Zhang Zhao & Zhang Hong", "Minister");
  const turn = setGeneral(game, 1, "Zhang Fei", "Monarch");
  const discarded = cards(1);
  game.discardPile = [...discarded];
  game.lastDiscardPhase = { seat: 1, cards: discarded,
    cardUids: discarded.map((c) => c.uid) };
  await game.stabilizationCheck(turn);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].kind, "yesNo");
  assert.deepEqual(turn.hand.map((c) => c.uid), [discarded[0].uid]);
  assert.equal(shuang.hand.length, 0);
});

test("dying rescue human without Peach auto-declines with bot dwell", async () => {
  const prompts = [];
  const game = await makeGame(async (prompt) => {
    prompts.push(prompt);
    return { cardUids: [] };
  });
  setGeneral(game, 0, "Zhang Fei", "Minister");
  const dying = setGeneral(game, 2, "Zhao Yun", "Rebel");
  dying.hp = 0;
  game.currentSeat = 1;
  game._delays.length = 0;
  const rescued = await game.dyingRescue(dying);
  assert.equal(rescued, false);
  assert.equal(prompts.length, 0);
  assert.deepEqual(game._delays, [450, 450, 450, 450, 450]);
});

test("dying rescue human with Peach still prompts", async () => {
  const prompts = [];
  const game = await makeGame(async (prompt) => {
    prompts.push(prompt);
    return { cardUids: [] };
  });
  const human = setGeneral(game, 0, "Zhang Fei", "Minister");
  human.hand = [{ ...buildDeck(true).find((c) => c.name === "Peach"),
    uid: "v315-peach" }];
  const dying = setGeneral(game, 2, "Zhao Yun", "Rebel");
  dying.hp = 0;
  game.currentSeat = 0;
  await game.dyingRescue(dying);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].need, "Peach");
});
