import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");

function fnBody(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  const next = app.indexOf("\nfunction ", start + 10);
  return app.slice(start, next > start ? next : undefined);
}

test("v1.30.3: center entry hidden until its flight lands", () => {
  // Entries start unlanded.
  assert.match(fnBody("makeCenterEntry"), /landed: false/);
  // The static slot reserves layout but stays invisible while
  // unlanded, so no card shows on the table before it is laid.
  const render = fnBody("renderCenter");
  assert.match(render,
    /entry\.landed \? "" : ";visibility:hidden"/);
  // Every center entry reaches the row through setCenterResolving
  // or appendCenterEntry, both queueing the flight; no direct
  // stack push bypasses the landed flag.
  assert.match(fnBody("setCenterResolving"), /queueCenterFx\(entry/);
  assert.match(fnBody("appendCenterEntry"), /queueCenterFx\(entry/);
  // Necromancy replacement is a new card entering the middle:
  // unlanded again, so it cannot show before its flight.
  assert.match(app, /entry\.landed = false;[\s\S]{0,120}setEntryDestination/);
});

test("v1.30.3: clone-to-static handoff geometry matches exactly", () => {
  const fly = fnBody("flyCenterEntry");
  // Clone rendered at final center size, centered on the source.
  assert.match(fly, /clone\.style\.width = target\.width \+ "px"/);
  assert.match(fly,
    /clone\.style\.left = \(source\.left \+ source\.width \/ 2 -\n\s+target\.width \/ 2\)/);
  assert.match(fly,
    /clone\.style\.top = \(source\.top \+ source\.height \/ 2 -\n\s+target\.height \/ 2\)/);
  // Final translate is center-to-center at scale 1, no rotation:
  // clone top-left lands exactly on the static slot top-left.
  assert.match(fly,
    /const dx = target\.left \+ target\.width \/ 2 -\n\s+\(source\.left \+ source\.width \/ 2\)/);
  assert.match(fly,
    /const dy = target\.top \+ target\.height \/ 2 -\n\s+\(source\.top \+ source\.height \/ 2\)/);
  assert.match(fly, /scale\(1\) rotate\(0deg\)/);
  // Arithmetic check of the same formulas.
  const source = { left: 40, top: 300, width: 74, height: 104 };
  const target = { left: 380, top: 120, width: 92, height: 129 };
  const cloneLeft = source.left + source.width / 2 - target.width / 2;
  const cloneTop = source.top + source.height / 2 - target.height / 2;
  const dx = target.left + target.width / 2 -
    (source.left + source.width / 2);
  const dy = target.top + target.height / 2 -
    (source.top + source.height / 2);
  assert.equal(cloneLeft + dx, target.left);
  assert.equal(cloneTop + dy, target.top);
  // Handoff in one frame: static appears, then clone leaves.
  const finish = fly.slice(fly.indexOf("const finish"));
  assert.ok(finish.indexOf("land();") <
    finish.indexOf("clone.remove();"),
    "static card lands before the clone is removed");
  assert.match(fly, /entry\.landed = true;[\s\S]{0,400}renderCenter\(\);/);
  // No flight possible still lands the card; nothing stays hidden.
  assert.match(fly, /if \(!layer \|\| !holder\) \{ land\(\);/);
  assert.match(fly, /if \(!source\) \{ land\(\);/);
});

test("v1.30.3: source hand card hides while its clone flies", () => {
  const fly = fnBody("flyCenterEntry");
  assert.match(fly, /#hand \[data-uid="/);
  assert.match(fly, /handCard\.style\.visibility = "hidden"/);
  const take = fnBody("animateTakeCard");
  assert.match(take, /fromSeat === humanSeat\(\) && card && card\.uid/);
  assert.match(take, /handCard\.style\.visibility = "hidden"/);
});

test("v1.30.3: draw and take render after landing, not before", () => {
  const draw = fnBody("queueDrawCards");
  assert.ok(draw.indexOf("animateDrawCards") < draw.indexOf("render();"),
    "draw flight precedes the hand render");
  const taken = fnBody("onCardTakenEvent");
  // No render ahead of either flight branch.
  assert.ok(!/render\(\);\n\s+if \(specs\.length\)/.test(taken));
  assert.ok(taken.indexOf("animateClonesTo") <
    taken.lastIndexOf("render();"));
  assert.ok(taken.indexOf("animateTakeCard") <
    taken.lastIndexOf("render();"));
});

test("v1.30.3: Bumper reveal, pick, and leftovers hide statics", () => {
  const render = fnBody("renderBumper");
  assert.match(render, /bumper\.revealing \|\| bumper\.flyingIdx === i/);
  assert.match(render, /bumper\.leaving && !taken/);
  const handler = fnBody("onBumperHarvestEvent");
  // Reveal flag set at the start event and preserved across the
  // state-object replacement on later events.
  assert.match(handler,
    /event\.type === "bumperHarvestStart"\) S\.bumper\.revealing = true/);
  assert.match(handler, /revealing: !!\(S\.bumper && S\.bumper\.revealing\)/);
  assert.match(handler, /S\.bumper\.revealing = false; renderBumper\(\)/);
  assert.match(handler, /S\.bumper\.leaving = true; renderBumper\(\)/);
  // Pick flight hides the slot after the claim beat, restores
  // the taken ghost on landing.
  const pick = fnBody("animateBumperPick");
  assert.match(pick, /S\.bumper\.flyingIdx = spec\.idx/);
  assert.match(pick, /S\.bumper\.flyingIdx = undefined/);
  const queue = fnBody("queueBumperPick");
  assert.ok(queue.indexOf("sleep") < queue.indexOf("animateBumperPick"),
    "claim beat before movement");
});

test("v1.30.3: cost and phase discards clear the human hand first", () => {
  const discard = fnBody("animateDiscardFrom");
  assert.match(discard,
    /if \(seat === humanSeat\(\)\) renderHand\(\);/);
  assert.ok(discard.indexOf("renderHand()") <
    discard.indexOf("layer.appendChild(clone)"),
    "discarded statics leave before backs fly");
});

test("v1.30.3: in-person order and gating unchanged", () => {
  const queue = fnBody("queueCenterFx");
  assert.ok(queue.indexOf("animateCenterSpecs(specs)") <
    queue.indexOf("flyCenterEntry(entry)"),
    "sweep before the declared card lands");
  assert.ok(queue.indexOf("flyCenterEntry(entry)") <
    queue.indexOf("drawArrows(pairs)"),
    "card lands face up before the arrow names the target");
});
