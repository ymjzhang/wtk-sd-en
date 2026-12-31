import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyAutoLabels, autoLabelFor, createAutoLabelTracker,
  recordPublicAction,
} from "../src/autolabel.js";

// Monarch seat 1, human seat 0. Context mirrors what the app passes:
// public facts only.
const ctx = (extra = {}) => ({
  monarchSeat: 1, humanSeat: 0, targetLabel: "Unknown",
  aliveCount: 5, deaths: 0, rebelsRemaining: 2, ...extra,
});
const act = (t, actorSeat, targetSeat, kind, weight, extra, context) =>
  recordPublicAction(t, { actorSeat, targetSeat, kind, weight, ...extra },
    ctx(context));

test("attacking the Monarch labels Rebel", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 1, "hostile", 0.8);
  assert.equal(autoLabelFor(t, 2).role, "Rebel");
  assert.match(autoLabelFor(t, 2).reason, /Attacked the Monarch/);
});

test("helping the Monarch labels Minister", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 1, "helpful", 0.9);
  assert.equal(autoLabelFor(t, 2).role, "Minister");
});

test("attacking a Monarch attacker labels Minister", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 1, "hostile", 0.8);
  act(t, 3, 2, "hostile", 0.8, {}, { targetLabel: "Rebel" });
  assert.equal(autoLabelFor(t, 3).role, "Minister");
  assert.match(autoLabelFor(t, 3).reason, /attacked the Monarch/);
});

test("attacking a Minister-labeled player leans Rebel", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 3, "hostile", 0.8, {}, { targetLabel: "Minister" });
  assert.equal(autoLabelFor(t, 2).role, "Rebel");
});

test("saving a Rebel-labeled player leans Rebel", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 3, "helpful", 0.9, {}, { targetLabel: "Rebel" });
  assert.equal(autoLabelFor(t, 2).role, "Rebel");
});

test("attacking a Rebel-labeled player leans Minister", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 3, "hostile", 0.8, {}, { targetLabel: "Rebel" });
  assert.equal(autoLabelFor(t, 2).role, "Minister");
});

test("weak behavior stays Unknown", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 3, "hostile", 0.8);
  act(t, 4, 3, "helpful", 0.5);
  assert.equal(autoLabelFor(t, 2).role, "Unknown");
  assert.equal(autoLabelFor(t, 4).role, "Unknown");
});

test("killing a revealed Rebel reads Minister, Minister reads Rebel", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 3, "hostile", 1, { kill: true, deadRole: "Rebel" },
    { rebelsRemaining: 1, deaths: 1 });
  assert.equal(autoLabelFor(t, 2).role, "Minister");
  act(t, 4, 3, "hostile", 1, { kill: true, deadRole: "Minister" },
    { deaths: 1 });
  assert.equal(autoLabelFor(t, 4).role, "Rebel");
});

test("early Monarch defender who turns on the Monarch is Turncoat", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 1, "helpful", 0.9);
  assert.equal(autoLabelFor(t, 2).role, "Minister");
  act(t, 2, 1, "hostile", 0.8, {}, { deaths: 2, aliveCount: 3 });
  assert.equal(autoLabelFor(t, 2).role, "Turncoat");
  assert.match(autoLabelFor(t, 2).reason, /Defended the Monarch early/);
});

test("last-Rebel killer who turns on the Monarch side is Turncoat", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 3, "hostile", 1, { kill: true, deadRole: "Rebel" },
    { rebelsRemaining: 0, deaths: 2, aliveCount: 3 });
  act(t, 2, 4, "hostile", 0.8, {},
    { targetLabel: "Minister", rebelsRemaining: 0, deaths: 2,
      aliveCount: 3 });
  assert.equal(autoLabelFor(t, 2).role, "Turncoat");
  assert.match(autoLabelFor(t, 2).reason, /last Rebel/);
});

test("no Turncoat guess without strong evidence", () => {
  const t = createAutoLabelTracker();
  // Attacks the Monarch with no prior defense: Rebel, not Turncoat.
  act(t, 2, 1, "hostile", 0.8, {}, { deaths: 2, aliveCount: 3 });
  assert.equal(autoLabelFor(t, 2).role, "Rebel");
  // Helps the Monarch, then attacks an unlabeled player: no turn.
  act(t, 3, 1, "helpful", 0.9);
  act(t, 3, 4, "hostile", 0.8, {}, { deaths: 1, aliveCount: 4 });
  assert.notEqual(autoLabelFor(t, 3).role, "Turncoat");
});

test("Monarch and human actors are never labeled", () => {
  const t = createAutoLabelTracker();
  act(t, 1, 2, "hostile", 1);
  act(t, 0, 1, "hostile", 1);
  assert.equal(autoLabelFor(t, 1).role, "Unknown");
  assert.equal(autoLabelFor(t, 0).role, "Unknown");
});

test("manual labels win over auto labels", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 1, "hostile", 0.8);
  act(t, 3, 1, "helpful", 0.9);
  const speculation = new Map([[2, "Minister"]]);
  const manual = new Set([2]);
  const changed = applyAutoLabels(t, speculation, manual, [2, 3]);
  assert.equal(speculation.get(2), "Minister");
  assert.equal(speculation.get(3), "Minister");
  assert.deepEqual(changed, [3]);
});

test("faded evidence removes the auto label, manual stays", () => {
  const t = createAutoLabelTracker();
  act(t, 2, 3, "hostile", 0.8, {}, { targetLabel: "Minister" });
  const speculation = new Map();
  applyAutoLabels(t, speculation, new Set(), [2]);
  assert.equal(speculation.get(2), "Rebel");
  act(t, 2, 1, "helpful", 0.9);
  applyAutoLabels(t, speculation, new Set(), [2]);
  assert.equal(speculation.has(2), false);
});

test("setting defaults on and persists like other toggles", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(app, /key: "autoLabelRoles", label: "Auto-label roles"/);
  const def = app.slice(app.indexOf('key: "autoLabelRoles"'));
  assert.match(def.slice(0, 400), /type: "toggle", defaultValue: true/);
  // loadSettings reads saved booleans for toggles; saveSettings writes
  // the whole settings object, so the new key persists with the rest.
  assert.match(app, /typeof saved\[def\.key\] === "boolean"/);
  assert.match(app, /if \(settings\.autoLabelRoles\) applyAutoLabelsToBoard\(\)/);
  assert.match(app, /S\.manualLabels\.add\(S\.popupSeat\)/);
});

test("inference reads no hidden role", () => {
  const src = readFileSync(
    new URL("../src/autolabel.js", import.meta.url), "utf8");
  // No player objects, no role fields: inputs are seats, kinds,
  // visible labels, and revealed dead roles only.
  assert.doesNotMatch(src, /\.role\b(?!sRemaining)/);
  assert.doesNotMatch(src, /players|hand|general/);
  const ai = readFileSync(new URL("../src/ai.js", import.meta.url), "utf8");
  assert.match(ai, /onPublicAction\(\{ actorSeat, targetSeat, kind, weight \}\)/);
});
