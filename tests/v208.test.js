import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, CARD_INFO, buildDeck } from "../src/data.js";

const root = new URL("../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), "utf8");
const html = read("index.html");
const app = read("src/app.js");
const css = read("styles.css");
const readme = read("README.md");
const pkg = JSON.parse(read("package.json"));
const manifest = JSON.parse(read("manifest.webmanifest"));
const sw = read("sw.js");

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "3.1.6");
  assert.equal(manifest.name, "WTK v3.1.6");
  assert.equal(manifest.short_name, "WTK v3.1.6");
  assert.match(html, /WTK v3\.1\.6/);
  assert.match(html, /Latest version: v3\.1\.6/);
  assert.match(readme, /\*\*Current Version:\*\* v3\.1\.6/);
  assert.match(sw, /sanguosha-v96/);
});

test("v2.1.3: icons live under assets, new logo installed", () => {
  for (const name of ["Gemini_Generated_Image__1.jpeg",
    "Gemini_Generated_Image__2.jpeg", "Gemini_Generated_Image__3.jpeg",
    "shanshuifeiniao.jpeg", "icon-192.png", "icon-512.png",
    "logo-alt-ink-mountains.png", "logo-current-swirl-charcoal.png",
    "logo-alt-swirl-grey.png", "logo-alt-lotus-weapons.png",
    "README.md"]) {
    assert.ok(existsSync(new URL("assets/icons/" + name, root)),
      "assets/icons/" + name + " exists");
  }
  assert.ok(!existsSync(new URL("icons", root)),
    "top-level icons folder is gone");
  // Generated icon dimensions from the PNG header.
  for (const [file, size] of [["icon-192.png", 192],
    ["icon-512.png", 512]]) {
    const buf = readFileSync(new URL("assets/icons/" + file, root));
    assert.equal(buf.readUInt32BE(16), size, file + " width");
    assert.equal(buf.readUInt32BE(20), size, file + " height");
  }
  for (const icon of manifest.icons) {
    assert.match(icon.src, /^\.\/assets\/icons\/icon-\d+\.png$/);
    assert.ok(existsSync(new URL(icon.src.slice(2), root)),
      icon.src + " resolves");
  }
  assert.match(html, /rel="icon" href="\.\/assets\/icons\/icon-192\.png"/);
  assert.match(html,
    /rel="apple-touch-icon" href="\.\/assets\/icons\/icon-192\.png"/);
  assert.match(sw, /"\.\/assets\/icons\/icon-192\.png"/);
  assert.match(sw, /"\.\/assets\/icons\/icon-512\.png"/);
  assert.doesNotMatch(html + sw + JSON.stringify(manifest),
    /"\.\/icons\//);
  assert.match(readme, /assets\/\n {2}icons\//);
  assert.match(read("assets/icons/README.md"), /shanshuifeiniao\.jpeg/);
});

test("v2.1.3: Equilibrium opens a two-row popup", () => {
  // Skill button routes to the popup, not panel selection.
  assert.match(app, /action\.skillName === "Equilibrium" &&\s*\n\s*p\.selectedAction !== action\) \{\s*\n\s*openEquilibriumPopup\(action\);/);
  assert.match(app, /function renderEquilibriumPopup\(\)/);
  assert.match(app, /<h3>Hand cards<\/h3>/);
  assert.match(app, /<h3>Equipment Zone<\/h3>/);
  assert.match(app, /fill\("eq-hand", human\.hand \|\| \[\]\)/);
  assert.match(app,
    /fill\("eq-equip", equipmentList\(human\)\.map\(\(e\) => e\.card\)\)/);
  // Count shown, Confirm gated on a selection, Cancel returns.
  assert.match(app, /count \+ " selected"/);
  assert.match(app, /\(count \? "" : " disabled"\) \+ ">Confirm/);
  assert.match(app, /\$\("eqcancel"\)\.onclick/);
  assert.match(app, /S\.equilibriumPick = null;\s*\n\s*closeModal\(\);/);
  // Confirm hands the selection to the normal play flow, which
  // stores it for the engine follow-up prompt.
  assert.match(app, /p\.selectedCards = \[\.\.\.pick\.selected\];/);
  assert.match(app, /confirmPlaySelection\(\);/);
  // Popup cards readable in both orientations.
  assert.match(css, /\.eq-card\{width:clamp\(76px,11vw,104px\)/);
});

test("v2.1.3: Equilibrium popup selection redraws equal count", async () => {
  const prompts = [];
  const game = new Game({
    allBots: true, playerCount: 5, humanSeat: 0,
    rng: seededRng(208),
    adapter: { ask: async (prompt) => {
      prompts.push(prompt);
      return {};
    } },
  });
  await game.setupGame();
  game.allBots = false;
  const sun = game.players[0];
  sun.isHuman = true;
  sun.general = GENERALS.find((g) => g.name === "Sun Quan");
  sun.name = sun.general.name;
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
  }
  game.winner = null;
  game.currentSeat = 0;
  const deck = buildDeck();
  const junk = deck.find((c) => c.name === "Attack");
  const dodge = deck.find((c) => c.name === "Dodge");
  const mount = deck.find((c) => c.name === "Red Hare");
  sun.hand.push(junk, dodge);
  sun.equipment.minusMount = mount;
  const action = game.legalActions(sun)
    .find((a) => a.skillName === "Equilibrium");
  assert.ok(action, "Equilibrium action offered");
  assert.deepEqual(new Set(action.cardUids),
    new Set([junk.uid, dodge.uid, mount.uid]),
    "pool covers hand and equipment rows");
  // Popup Confirm path: preselected hand plus equipment cards.
  await game.executeAction(sun, action, [], [junk.uid, mount.uid]);
  assert.equal(sun.equipment.minusMount, null);
  assert.equal(sun.hand.length, 3,
    "discard 2, draw 2, one hand card kept");
  assert.ok(!prompts.some((p) => p.kind === "chooseCards"),
    "no second selection prompt after popup Confirm");
});

test("v2.1.3: mount prompt names +1 or -1 type", () => {
  const signs = {
    "Jue Ying": "+1", "Da Wan": "-1", "Red Hare": "-1",
    "Lightning Hoof": "+1", "Di Lu": "+1", "Zi Xing": "-1",
  };
  for (const [name, sign] of Object.entries(signs)) {
    assert.equal(CARD_INFO[name].subtype, "Mount", name);
    assert.equal(CARD_INFO[name].mount, sign, name + " sign");
  }
  // Prompt label appends the type for mounts only.
  assert.match(app,
    /card\.name \+ " \(" \+ card\.mount \+ " Mount\)"/);
});
