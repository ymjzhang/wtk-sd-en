import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

function extract(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  let depth = 0;
  for (let i = app.indexOf("{", start); i < app.length; i++) {
    if (app[i] === "{") depth++;
    if (app[i] === "}") {
      depth--;
      if (depth === 0) return app.slice(start, i + 1);
    }
  }
  throw new Error("unterminated " + name);
}
function load(names, sandbox) {
  const code = names.map(extract).join("\n") +
    "\n;({" + names.join(",") + "})";
  return vm.runInNewContext(code, sandbox);
}

test("v3.0.2 effects assets installed, referenced, cached offline", () => {
  for (const name of ["chain", "flame", "thunderbolt"]) {
    const path = new URL("../assets/effects/" + name + ".webp",
      import.meta.url);
    const size = statSync(path).size;
    assert.ok(size > 5000 && size < 160000, name + " size " + size);
    assert.ok(sw.includes("./assets/effects/" + name + ".webp"));
  }
  assert.match(app, /assets\/effects\/chain\.webp/);
  assert.match(app, /assets\/effects\/flame\.webp/);
  assert.match(app, /assets\/effects\/thunderbolt\.webp/);
});

test("chain crossings and halo parity chained or unchained", () => {
  assert.match(app, /35 percent from the top/);
  assert.match(app, /35 percent from the bottom/);
  assert.match(css, /\.chain-overlay \.chain-img\{position:absolute;left:-25%;width:150%;\s*top:19%;height:61%/);
  assert.match(css, /\.tilewrap\.chained \.tile\{box-shadow:0 12px 28px/);
  for (const state of ["current", "targetable", "chosen"]) {
    assert.ok(css.includes(".seat." + state + " .tilewrap.chained .tile"));
    assert.ok(css.includes("#me." + state + " .tilewrap.chained .tile"));
  }
  assert.match(css, /\.seat\.current \.tilewrap\.chained \.tile,[\s\S]*?#7cfc00/);
  assert.match(css, /\.seat\.targetable \.tilewrap\.chained \.tile,[\s\S]*?#f2c93c/);
  assert.match(css, /\.seat\.chosen \.tilewrap\.chained \.tile,[\s\S]*?#ff4d00/);
});

test("decider: prompt seat for every kind, no coalesced skip", () => {
  const { promptSeat } = load(["promptSeat"], { humanSeat: () => 0 });
  for (const kind of ["playAction", "respond", "yesNo", "chooseCards",
    "chooseTarget", "chooseTargets", "chooseOption", "takeCard",
    "distribute", "stargazing", "forcedAttack"]) {
    assert.equal(promptSeat({ kind, seat: 3 }), 3, kind);
  }
  assert.equal(promptSeat({ kind: "respond", chooserSeat: 2 }), 2);
  assert.equal(promptSeat({ kind: "respond", rescuerSeat: 4 }), 4);
  assert.equal(promptSeat({ kind: "respond" }), 0);
  assert.match(app, /scheduledDeciders\.push/);
  assert.match(app, /visible dwell|readable beat/);
  assert.doesNotMatch(app, /only seat actually deciding shows/);
  const finish = extract("finishPending");
  assert.doesNotMatch(finish, /S\.game\.currentSeat/);
  assert.match(app, /setDecider\(promptSeat\(prompt\)\)/);
  // Named families keep their decider paths.
  assert.match(app, /Borrowed Sword[\s\S]*?setDecider\(holder\)/);
  assert.match(app, /plays Attack first[\s\S]*?setDecider\(first\)/);
  assert.match(app, /declares[\s\S]*?Bewilder[\s\S]*?setDecider\(actorSeat\)/);
  assert.match(app, /pointsDuelReveal[\s\S]*?setDecider\(event\.initiatorSeat\)/);
  assert.match(app, /negationPlayed[\s\S]*?setDecider\(event\.seat\)/);
});

test("Total Chaos forcedAttack prompt and respond fallback", () => {
  assert.match(app, /kind === "forcedAttack"/);
  assert.match(app, /Select an Attack and a nearest/);
  assert.match(app, /Decline to lose 1 HP/);
  assert.match(app, /nearestSeats \|\| prompt\.targetSeats/);
  assert.match(app, /p\.prompt\.cardName === "Total Chaos"/);
  assert.match(app, /forcedAttackStart/);
  assert.match(app, /unleashes Total Chaos/);
  assert.match(app, /advanceTotalChaos/);
  const { mergeIronChainsActions } = load(["mergeIronChainsActions"], {});
  assert.equal(typeof mergeIronChainsActions, "function");
});

test("Godspeed arrow and skipped phase announcement", () => {
  assert.match(app, /skips the Judgement and Draw phases \(Godspeed\)/);
  assert.match(app, /skips the Play phase \(Godspeed\)/);
  assert.match(app, /distance-ignoring Attack on/);
  assert.match(app, /type === "godspeedAttack"[\s\S]*?queueArrows\(\[\[event\.attackerSeat, event\.targetSeat\]\]\)/);
  assert.match(app, /type === "phaseSkip"/);
});

test("elemental damage assets flip and sweep, all sources", () => {
  const { damageElement } = load(["damageElement"], {});
  assert.equal(damageElement({ element: "fire" }), "fire");
  assert.equal(damageElement({ cardName: "Lightning" }), "thunder");
  assert.equal(damageElement({ cardName: "Thunder Strike" }), "thunder");
  assert.equal(damageElement({ cardName: "Thunder Attack" }), "thunder");
  assert.equal(damageElement({ cardName: "Flame Tactic" }), "fire");
  assert.equal(damageElement({ cardName: "Fire Attack" }), "fire");
  assert.equal(damageElement({ cardName: "Attack" }), null);
  assert.match(app, /damage-element-img/);
  assert.match(app, /scaleX\(-1\)/);
  assert.match(app, /translateY/);
  assert.match(app, /queueDamageFromLog/);
  assert.match(app, /damageLogCount <= S\.damageEventCount/);
  assert.match(css, /\.damage-element-fire/);
  assert.match(css, /\.damage-element-thunder/);
});

test("pause and speed controls exact dial, reasons, layers", () => {
  assert.match(html, /id="pausebtn"/);
  assert.match(html, /id="speedbtn"/);
  assert.match(html, /id="speedmenu"/);
  assert.match(app, /\[0\.25, 0\.5, 0\.75, 1, 1\.5, 2, 4, 8, 16\]/);
  assert.match(app, /settings\.botSpeed = option\.value;\s*saveSettings\(\)/);
  assert.match(app, /pauseReasons\.has\("button"\)/);
  assert.match(app, /setPaused\(true, "button"\)/);
  assert.match(css, /#pausebtn\{left:calc\(env\(safe-area-inset-left\) \+ 68px\)/);
  assert.match(css, /#speedbtn\{left:calc\(env\(safe-area-inset-left\) \+ 8px\);\s*top:calc\(env\(safe-area-inset-top\) \+ 60px\)/);
  assert.match(css, /#speedmenu\{position:fixed;z-index:159/);
  assert.match(css, /body\.ingame #speedmenu\.open\{display:flex\}/);
  // Log drawer still adds no pause reason.
  const logWiring = app.slice(app.indexOf('$("logbtn").onclick'),
    app.indexOf('$("closelog").onclick'));
  assert.doesNotMatch(logWiring, /setPaused/);
});

test("healing heart borderless ink dry brush and green wash", () => {
  const heal = extract("healFx");
  assert.match(heal, /heal-heart-strokes/);
  assert.match(heal, /feTurbulence/);
  assert.match(heal, /heal-heart-wash/);
  assert.doesNotMatch(heal, /heal-heart-outline|heal-heart-fill|heal-heart-brush/);
  assert.match(css, /\.heal-heart-strokes path\{fill:#15100b;stroke:none\}/);
  assert.match(css, /\.heal-heart-wash\{fill:rgba\(74,196,92,\.34\);stroke:none\}/);
});

test("discard phase face up table hold sweep, counts move", () => {
  assert.match(app, /queueDiscardPhaseEntries/);
  assert.match(app, /"discardPhase", seat/);
  assert.match(app, /entry\.handDelta = -1/);
  assert.match(app, /holdMs: 850,\s*sweepAfter: true/);
  assert.match(app, /type === "discardPhaseCards"/);
  assert.match(app, /lastDiscardPhase/);
});

test("judgement sequence delayed, flip, Negation beside, sweep pass", () => {
  assert.match(app, /ensureDelayedCenterEntry/);
  assert.match(app, /"delayedSpell", holderSeat/);
  assert.match(app, /entry\.flipIn = true/);
  assert.match(app, /entry\.fromDeck = true/);
  assert.match(app, /queueJudgementResolution\(\{ passTo: to/);
  assert.match(app, /type === "delayedSpellResolving"/);
  assert.match(app, /type === "delayedSpellResolved"/);
  assert.match(app, /type === "negationPlayed"[\s\S]*?ensureDelayedCenterEntry/);
  assert.match(css, /#played \.center-slot:first-child\{flex:0 0 100%\}/);
});

test("Flame Tactic exact sequence no flips simultaneous finish", () => {
  assert.match(app, /"flameReveal", actorSeat/);
  assert.match(app, /"flameCost", actorSeat/);
  assert.match(app, /entry\.returnDelta = 1/);
  assert.match(app, /type === "flameTacticResolved"[\s\S]*?queueFlameCleanup/);
  assert.match(app, /function queueFlameCleanup/);
  assert.doesNotMatch(extract("queueFlameCleanup"), /flipIn/);
  // Reveal appends beside the Spell; it never replaces it.
  const reveal = app.slice(app.indexOf("flameTacticReveal"),
    app.indexOf("flameTacticCost"));
  assert.match(reveal, /appendCenterEntry/);
  assert.doesNotMatch(reveal, /setCenterResolving/);
});

test("Iron Chains one prompt, zero generals Reforge, minTargets 0", () => {
  const { mergeIronChainsActions } = load(["mergeIronChainsActions"], {});
  const merged = mergeIronChainsActions([
    { id: "a1", cardUid: 7, asName: "Iron Chains", minTargets: 1, maxTargets: 2 },
    { id: "a2", cardUid: 7, asName: "Reforge" },
    { id: "a3", cardUid: 8, asName: "Attack" },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].minTargets, 0);
  assert.equal(merged[0].maxTargets, 2);
  assert.equal(merged[0].reforgeActionId, "a2");
  const single = mergeIronChainsActions([
    { id: "a1", cardUid: 7, asName: "Iron Chains", minTargets: 0, maxTargets: 2 },
  ]);
  assert.equal(single[0].minTargets, 0);
  assert.match(app, /Select up to two generals, or Confirm alone to Reforge/);
  assert.doesNotMatch(app, /groupAs = action\.asName === "Reforge"/);
});

test("hand badges resync after Points Duel and every movement", () => {
  assert.match(app, /adjustDisplayHandCount\(duel\.initiatorSeat, -1\)/);
  assert.match(app, /adjustDisplayHandCount\(duel\.targetSeat, -1\)/);
  assert.match(app, /type === "pointsDuelSettled"[\s\S]*?syncDisplayHandCounts/);
  assert.match(app, /Every flight has landed: badges equal the engine hand/);
  assert.match(app, /equipmentReplaced[\s\S]*?handDelta: 0|emptiesHand/);
  assert.match(app, /\.fan-count/);
});

test("stats points per mode all games, win rate percent last 20", () => {
  const sandbox = {
    scoreChartMode: "cumulative",
    esc: (s) => String(s),
    generalDisplayName: (g) => g,
    signedPoints: (n) => (n > 0 ? "+" : "") + n,
    pct: (r) => Math.round(r * 100) + "%",
    MODE_LABELS: { 5: "Five-Player", 6: "Six-Player",
      7: "Seven-Player", 8: "Eight-Player" },
    expansionLabel: (e) => e
      ? "Strategem of Warfare Expansion" : "Basic",
  };
  const { trendChart, scoreChart } = load(
    ["trendChart", "chartAxisTicks", "scoreChart"], sandbox);
  const trend = Array.from({ length: 30 }, (_, i) => ({
    index: i + 1, winRate: i / 29, won: i % 2 === 0,
  }));
  const trendHtml = trendChart(trend);
  for (const label of ["0%", "25%", "50%", "75%", "100%"]) {
    assert.ok(trendHtml.includes(">" + label + "</text>"), label);
  }
  assert.match(trendHtml, /last 20 points/);
  assert.match(trendHtml, />20<\/text>/);
  const makeSeries = (offset) => Array.from({ length: 25 }, (_, i) => ({
    index: offset + i * 3, points: i - 5, cumulative: i * 2 - 20,
    general: "Cao Cao", role: "Monarch", expansion: false,
  }));
  const scoreHtml = scoreChart({
    series: { 5: makeSeries(1), 8: makeSeries(2) },
    unscoredGames: 0,
  });
  // v3.1.0: points chart covers all games in every mode.
  assert.match(scoreHtml, /Games within mode, all games/);
  assert.match(scoreHtml, />25<\/text>/);
  assert.match(scoreHtml, /5P game 25 of 25/);
  assert.match(scoreHtml, /8P game 25 of 25/);
  assert.match(scoreHtml, /Six-Player/);
  assert.match(scoreHtml, /Seven-Player/);
  assert.doesNotMatch(scoreHtml, /last 20/);
  assert.match(css, /\.trendaxis,\.scoreaxis\{[^}]*font-size:14px/);
});
