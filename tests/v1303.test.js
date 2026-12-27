import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

function fnBody(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  const next = app.indexOf("\nfunction ", start + 10);
  return app.slice(start, next > start ? next : undefined);
}

test("v1.30.3: kept entries are never captured by a center sweep", () => {
  const clear = fnBody("clearCenterStack");
  // Only discard-bound entries sweep; kept entries stay for
  // their own flight to the tile or hand.
  assert.match(clear, /e\.dest && e\.dest\.zone !== "discard"/);
  assert.match(clear, /captureCenterClones\(swept\)/);
  assert.match(clear, /S\.centerStack = kept/);
  // A new resolving card joins kept entries instead of
  // replacing the stack and orphaning them.
  assert.match(fnBody("setCenterResolving"),
    /S\.centerStack = \[\.\.\.S\.centerStack, entry\]/);
  // Overflow sheds discard-bound entries only.
  assert.match(fnBody("appendCenterEntry"),
    /!e\.dest \|\| e\.dest\.zone === "discard"/);
});

test("v1.30.3: kept destinations never fall through to Discard", () => {
  const sweep = fnBody("animateCenterSpecs");
  assert.match(sweep, /if \(dest\.zone === "discard"\) \{\n\s+return animateDiscardClones\(group\);/);
  assert.ok(!/dest\.seat === null \|\|\n\s+dest\.seat === undefined\) \{\n\s+return animateDiscardClones/.test(sweep),
    "missing seat no longer routes a kept card to Discard");
  assert.match(sweep, /Kept cards \(equipment, delayed Spells/);
  // Captured specs fall back to the owning seat.
  assert.match(fnBody("captureCenterClones"),
    /seat: entry\.bySeat/);
});

test("v1.30.3: Lightning and Acedia placement has one owner, one flight", () => {
  for (const name of ["Lightning", "Acedia"]) {
    const start = app.indexOf("places " + name);
    assert.ok(start >= 0, name + " places handler exists");
    const handler = app.slice(start, start + 900);
    // Handler finds its own entry and only queues if the plays
    // line has not already queued the kept flight.
    assert.match(handler, /S\.centerStack\.find/);
    assert.match(handler, /!top\.keepQueued/);
    assert.match(handler, /setEntryDestination\(top, "judgement"/);
  }
  // Equipment placement follows the same single-owner rule.
  const equip = app.slice(app.indexOf("equips (.+)"),
    app.indexOf("equips (.+)") + 800);
  assert.match(equip, /e\.card\.uid === card\.uid/);
  assert.match(equip, /!top\.keepQueued/);
  // The kept flight itself is idempotent.
  assert.match(fnBody("queueKeptCenterEntry"),
    /if \(!entry \|\| entry\.keepQueued\) return;/);
});

test("v1.30.3: Lightning resolution flies once to its true destination", () => {
  // Passing: one tile-to-tile flight.
  assert.match(app,
    /queueTakeCard\(from, to, parseCardLabel\("Lightning"\), false\)/);
  // Struck or nowhere to pass: one discard flight from holder.
  assert.match(app, /Lightning strikes/);
  assert.match(app, /Lightning has nowhere to pass and is discarded/);
  // Negated delayed Spell discards from the holder; negated
  // Lightning passes in the engine, so no discard log exists.
  assert.match(app, /\(Acedia\|Lightning\) is discarded/);
});

test("v1.31: README carries plain version rows, no badges", () => {
  // Jason removed the shields badges after the version badge
  // rendered broken on GitHub. Plain rows replace them.
  assert.ok(!readme.includes("img.shields.io"),
    "no shields badges remain");
  assert.match(readme, /\*\*Current Version:\*\* v1\.33\.0/);
  assert.match(readme, /\*\*Last Updated On:\*\* Dec 27, 2026/);
});
