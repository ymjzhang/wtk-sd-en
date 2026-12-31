import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

// Continuous passives that silently change legality, distance,
// range, or hand limit. Jason ruling pending; outcome-changing
// passives announce once per instance instead.
const PASSIVE_EXEMPT = new Set([
  "Battle Cry", "Empty Fortress Stratagem", "Horse Riding",
  "Wizardry", "Modesty", "Militia", "Rosy Cheeks", "Descent",
]);

test("v3.1.4 stamps", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.1.6");
  assert.match(read("sw.js"), /sanguosha-v96/);
  assert.match(read("index.html"), /WTK v3\.1\.6/);
  assert.match(read("index.html"), /Dec 31, 2026/);
  assert.match(read("README.md"), /\*\*Current Version:\*\* v3\.1\.6/);
});

test("skill registry: 61 generals, 107 instances, every skill mapped", () => {
  assert.equal(ALL_GENERALS.length, 61);
  const instances = ALL_GENERALS.flatMap((g) =>
    g.skills.map((s) => (typeof s === "string" ? s : s.name)));
  assert.equal(instances.length, 107);
  const unique = [...new Set(instances)];
  assert.equal(unique.length, 102);
  const engine = read("src/engine.js");
  for (const skill of unique) {
    if (PASSIVE_EXEMPT.has(skill)) continue;
    // Mapped to an announcement path: direct emit, yesNo gate,
    // optional helper, conversion table, or execute branch.
    const mapped = engine.includes(`"${skill}"`);
    assert.ok(mapped, skill + " has no announcement mapping");
  }
  for (const skill of PASSIVE_EXEMPT) {
    assert.ok(unique.includes(skill), skill + " exempt but absent");
  }
});

test("missing announcement emits exist at commitment points", () => {
  const engine = read("src/engine.js");
  for (const skill of ["Cultivation", "Daredevil", "Triumphant",
      "Break Captivity", "Deliverance",
      "First Aid", "Unrivaled", "Iron Curtain", "Second Wind",
      "See Through", "Legacy", "Stargazing",
      "Culprit"]) {
    assert.match(engine,
      new RegExp(`emitSkillUse\\([^)]*"${skill}"`),
      skill + " emit");
  }
  // Owner, not decider, for Monarch and redirect-family skills.
  assert.match(engine, /owner: monarch/);
  assert.match(engine, /emitSkillUse\(target, "Relish"/);
  assert.match(engine, /emitSkillUse\(target, "Deflection"/);
  assert.match(engine, /emitSkillUse\(target, "Banishment"/);
  assert.match(engine, /deciderSeat/);
  assert.match(engine, /loseAllSkills\(source, "Broken Heart", target\)/);
  assert.match(engine, /hasSkill\(p, "Eight Trigrams"\)/);
  assert.match(engine, /emitSkillUse\(p, skillName, \{ log: false \}\)/);
  // Serpent Spear plus Braveheart both announce.
  assert.match(engine, /emitSkillUse\(p, "Braveheart"/);
});

test("one announcement owner in the UI", () => {
  const app = read("src/app.js");
  assert.match(app, /skillBannerRecent/);
  assert.doesNotMatch(app, /showBanner\("Total Chaos"\)/);
  assert.doesNotMatch(app, /gains a " \+/);
  assert.doesNotMatch(app,
    /showSkillBanner\(event\.zhouSeat, "Sowing Distrust"/);
  assert.doesNotMatch(app,
    /showSkillBanner\(eventActorSeat\(event\), "Bewilder"/);
});

test("Yuan Shao stacked active slot, portrait responses below", () => {
  const app = read("src/app.js");
  const css = read("styles.css");
  assert.match(app, /queueRandomAttackStack/);
  assert.match(app, /active-stack-group/);
  assert.match(app, /arrowsConcurrent/);
  assert.match(css, /\.active-stack-group/);
  const engine = read("src/engine.js");
  assert.match(engine, /arrowsAlreadyShown: true/);
});

test("Dong Zhuo art is exact 600 by 800 WebP", () => {
  const buf = readFileSync(new URL(
    "../assets/generals/dong-zhuo.webp", import.meta.url));
  assert.equal(buf.toString("ascii", 0, 4), "RIFF");
  assert.equal(buf.toString("ascii", 8, 12), "WEBP");
  // VP8 lossy header carries 14-bit width and height.
  const w = buf.readUInt16LE(26) & 0x3fff;
  const h = buf.readUInt16LE(28) & 0x3fff;
  assert.equal(w, 600);
  assert.equal(h, 800);
});

async function makeGame() {
  const events = [];
  const game = new Game({
    expansion: true, playerCount: 5, humanSeat: 0, allBots: true,
    rng: seededRng(7),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      onEvent: (event) => events.push(event),
      ask: async (prompt) => prompt.kind === "yesNo"
        ? { yes: true } : {},
    },
  });
  game._events = events;
  await game.setupGame();
  for (const p of game.players) {
    p.hand = []; p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true; p.flags = {}; p.chained = false;
    p.flipped = false; p.markers = { Scar: [], Farmland: [] };
    p.skillsLost = false; p.lostSkills = []; p.gainedSkills = [];
  }
  game.winner = null;
  game._events.length = 0;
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
const skillEvents = (game, skill) => game._events.filter(
  (e) => e.type === "skillUse" && e.skillName === skill);

test("Cultivation announces exactly once per draw", async () => {
  const game = await makeGame();
  const huang = setGeneral(game, 0, "Huang Yueying", "Rebel");
  await game.cultivationDraw(huang);
  assert.equal(skillEvents(game, "Cultivation").length, 1);
  assert.equal(skillEvents(game, "Cultivation")[0].seat, 0);
});

test("Exalted announces Cao Pi as owner, Wei decider", async () => {
  const game = await makeGame();
  const wei = setGeneral(game, 0, "Zhang Liao", "Minister");
  setGeneral(game, 1, "Cao Pi", "Monarch");
  const black = buildDeck(true).find((c) => c.suit === "spade");
  await game.exaltedCheck(wei, black);
  const events = skillEvents(game, "Exalted");
  assert.equal(events.length, 1);
  assert.equal(events[0].seat, 1);
  assert.equal(events[0].ownerSeat, 1);
  assert.equal(events[0].deciderSeat, 0);
});
