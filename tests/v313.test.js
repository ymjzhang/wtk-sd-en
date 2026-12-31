import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeScore, TURNCOAT_WIN_BONUS } from "../src/history.js";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("v3.1.4 stamps", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.1.6");
  assert.match(read("sw.js"), /sanguosha-v96/);
  assert.match(read("index.html"), /WTK v3\.1\.6/);
  assert.match(read("README.md"), /\*\*Current Version:\*\* v3\.1\.6/);
});

test("landscape phone home tiles shrink and fit", () => {
  const css = read("styles.css");
  const v313 = css.slice(css.indexOf("v3.1.3: landscape phone home"));
  assert.match(v313, /#startscreen \.modecard\{width:min\(228px,38vw\);\s*height:min\(96px,24\.5svh\)/);
  // Budget at 852x393 and 740x360: padding, title, tagline,
  // two tile rows plus gap, toggle, footer.
  for (const h of [393, 360, 390, 430]) {
    const tile = Math.min(96, 0.245 * h);
    const total = 6 + Math.min(34, Math.max(24, 0.08 * h)) + 15
      + tile * 2 + 8 + 46 + 8 + 38 + 6;
    assert.ok(total <= h, h + "px home fits: " + total);
  }
});

test("setup drops the expansion counts line", () => {
  const app = read("src/app.js");
  const setup = app.slice(app.indexOf("function renderSetupPanel"),
    app.indexOf("function onSetup"));
  assert.doesNotMatch(setup, /expansionLineHTML/);
  assert.doesNotMatch(setup, /160 cards/);
});

test("self select kingdom columns, square tiles", () => {
  const app = read("src/app.js");
  const css = read("styles.css");
  assert.match(app, /selfSelectKingdomColumnsHTML/);
  assert.match(app, /\["Wei", "Shu", "Wu", "Qun"\]/);
  assert.match(css, /#setup \.choices\.selfchoices\{display:grid;\s*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(css, /\.selfchoices \.gpick\{width:100%;aspect-ratio:1\/1/);
  assert.match(css, /\.kingdomcol\{display:flex;flex-direction:column/);
});

test("bewilder marks clear after resolution", () => {
  const engine = read("src/engine.js");
  const app = read("src/app.js");
  assert.match(engine, /finishBewilder\(p, named, resolves\)/);
  assert.match(engine, /type: "bewilderCleared"/);
  assert.match(engine, /this\.bewilderState = null;/);
  assert.match(app, /type === "bewilderCleared"/);
  assert.match(app, /function queueClearBewilderMarks/);
  // Fallback reads engine state only during a live declaration.
  assert.match(app, /S\.bewilderDeclaration && S\.game/);
});

test("hand stacking caps overlap at 50 percent", () => {
  const app = read("src/app.js");
  assert.match(app, /return Math\.max\(cardW \* 0\.5, \(avail - cardW\) \/ \(count - 1\)\)/);
  assert.match(app, /return Math\.max\(cardW \* 0\.5,/);
  assert.doesNotMatch(app, /cardW \* 0\.4/);
});

test("turncoat win bonus scales with player count", () => {
  assert.deepEqual(TURNCOAT_WIN_BONUS, { 5: 5, 6: 10, 7: 15, 8: 20 });
  for (const [mode, bonus] of [[5, 5], [6, 10], [7, 15], [8, 20]]) {
    const score = computeScore({ won: true, role: "Turncoat",
      mode, streak: 1, stats: {} });
    const line = score.lines.find((l) => l.key === "turncoatWin");
    assert.equal(line.points, bonus);
    assert.match(line.label, new RegExp(mode + "-player"));
    assert.equal(score.total, 20 + bonus);
  }
  const loss = computeScore({ won: false, role: "Turncoat",
    mode: 8, stats: {} });
  assert.ok(!loss.lines.some((l) => l.key === "turncoatWin"));
  const app = read("src/app.js");
  assert.match(app, /mode: S\.mode/);
});
