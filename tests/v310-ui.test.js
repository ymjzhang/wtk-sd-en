import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function fnSource(name) {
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
  throw new Error(name + " body not found");
}
function loadFn(name, prelude = "") {
  return new Function(prelude + fnSource(name) + "; return " + name + ";")();
}

test("FIFO selection replaces single and drops earliest at cap", () => {
  const toggle = loadFn("toggleFifoSelection");
  const single = [1];
  toggle(single, 2, 1);
  assert.deepEqual(single, [2]);
  toggle(single, 2, 1);
  assert.deepEqual(single, []);
  const multi = [1, 2];
  toggle(multi, 3, 2);
  assert.deepEqual(multi, [2, 3]);
  const set = new Set(["a", "b"]);
  toggle(set, "c", 2);
  assert.deepEqual([...set], ["b", "c"]);
  toggle(set, "b", 2);
  assert.deepEqual([...set], ["c"]);
  // Every selection path routes through the helper.
  for (const marker of [
    "toggleFifoSelection(p.selectedTargets, seat, ts.max)",
    "toggleFifoSelection(p.selectedCards, card.uid, needs.max)",
    "toggleFifoSelection(p.selected, card.uid, 2)",
    "toggleFifoSelection(p.selected, uid, max || 1)",
    "toggleFifoSelection(p.selected, key, count)",
  ]) assert.ok(app.includes(marker), marker);
  assert.ok(!app.includes("That is enough cards"));
  assert.ok(!app.includes("That is enough targets"));
});

test("Monarch distance and naming helpers", () => {
  const away = loadFn("seatDistanceAway",
    "const S = { mode: 8 }; const players = () => [];\n");
  assert.equal(away(0, 1, 8), 1);
  assert.equal(away(0, 7, 8), 1);
  assert.equal(away(0, 4, 8), 4);
  assert.equal(away(2, 5, 6), 3);
  const label = loadFn("expansionLabel");
  assert.equal(label(false), "Basic");
  assert.equal(label(true), "Strategem of Warfare Expansion");
  assert.ok(app.includes('"Monarch " + name + " " + away'));
  assert.ok(app.includes('" seat away" : " seats away"'));
  assert.ok(app.includes("monarchDistanceText(monarch,"));
  assert.ok(app.includes("Standard role version"));
  assert.ok(!html.includes("Expansion Pack"));
  assert.ok(html.includes("Basic game plus the Strategem of " +
    "Warfare Expansion toggle, Standard role version"));
});

test("home has 5 6 7 8 modes, no Mode line, grid layouts", () => {
  for (const mode of [5, 6, 7, 8]) {
    assert.ok(html.includes('data-mode="' + mode + '"'), mode);
  }
  for (const text of ["Five-Player", "Six-Player", "Seven-Player",
      "Eight-Player", "Monarch ×1", "Rebel ×3", "Minister ×2"]) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!html.includes("modeline"));
  assert.ok(css.includes("grid-template-columns:repeat(2,auto)"));
  assert.ok(css.includes(".modewrap{display:flex;" +
    "flex-direction:column;gap:8px}"));
  assert.ok(css.includes(".expansionname,.expansionstate{" +
    "color:#17303a"));
  assert.ok(app.includes('6: ["right-bottom", "right-top", ' +
    '"top-center"'));
  assert.ok(app.includes('7: ["right-bottom", "right-top", ' +
    '"top-right"'));
  for (const selector of ["body.mode6 #seat-top-center",
      "body.mode7 #seat-top-left", "body.mode6{--human-tile-w",
      "body.mode7{--human-tile-w"]) {
    assert.ok(css.includes(selector), selector);
  }
});

test("expansion toggle and Yu Ji Skip Negation persist", () => {
  assert.ok(app.includes(
    'expansion: loadBooleanPref(EXPANSION_PREF_KEY, false)'));
  assert.ok(app.includes(
    "saveBooleanPref(EXPANSION_PREF_KEY, S.expansion)"));
  assert.ok(app.includes(
    "let yuJiSkipNegation = loadBooleanPref(" +
    "YUJI_SKIP_NEGATION_KEY, true)"));
  assert.ok(app.includes("yuJiSkipNegation: () => yuJiSkipNegation"));
  assert.ok(app.includes("addYuJiSkipNegationToggle"));
  assert.ok(app.includes('general.name !== "Yu Ji"'));
  assert.ok(app.includes('"Skip Negation: "'));
});

test("skill arrows and banner hooks", () => {
  assert.ok(!app.includes('queueSkillArrows("Justice of Heaven"'));
  // v3.1.4: engine skillUse owns the Justice banner and
  // arrow; the reveal event must not banner a second time.
  assert.ok(!app.includes('showSkillBanner(event.initiatorSeat, ' +
    '"Justice of Heaven"'));
  assert.ok(app.includes("arrowPending: true"));
  assert.ok(app.includes("Zhou Yu arrow lands before the suit popup"));
  assert.ok(!app.includes('generalName(sourceSeat) === "Dian Wei"'));
  // v3.1.4: engine skillUse owns the Assault arrow.
  assert.ok(!app.includes('queueSkillArrows("Assault"'));
  assert.ok(app.includes("function showSkillBanner"));
  assert.ok(app.includes('"skillUse", "skillUsed"'));
  assert.ok(app.includes("onSkillUse: (event)"));
  assert.ok(app.includes("uses ${skillName}") ||
    app.includes("Skill broadcast fallback"));
});

test("chain lifts with elemental damage and never returns", () => {
  const body = fnSource("queueDamage");
  assert.ok(body.includes("elementalUnchainSeats"));
  assert.ok(body.includes("S.chainDisplayOverrides.set(s, false)"));
  assert.ok(body.includes("if (!q || !q.chained)"));
  assert.ok(app.includes("simultaneousWithDamage"));
  const status = fnSource("queueChainStatus");
  assert.ok(status.includes("S.elementalUnchainSeats.has(seat)"));
});

test("Inspiring, Yuan Shao, Wine animation origins", () => {
  assert.ok(app.includes("loses 1 HP so (.+?) draws 2 cards " +
    "\\(Inspiring\\)"));
  assert.ok(app.includes("queueDrawCards(targetSeat, 2)"));
  assert.ok(app.includes('type === "drawCards"'));
  assert.ok(app.includes("as Raining Arrows \\(Random Attack\\)"));
  assert.ok(app.includes("entry.stacked = true"));
  assert.ok(css.includes(".active-stack-group"));
  assert.ok(app.includes("fan arrows") ||
    app.includes("areaSpellArrows"));
  assert.ok(app.includes("as Wine in the Dying State"));
  assert.ok(app.includes('type === "wineDying"'));
  assert.ok(app.includes('makeCenterEntry(card, actorSeat, "Wine"'));
});

test("log phases visible and entries numbered", () => {
  assert.ok(app.includes('class="lognumber"'));
  assert.ok(app.includes("startIndex + i + 1"));
  assert.ok(app.includes("logphase"));
  assert.ok(app.includes("Preparation|Judgement|Draw|Play|" +
    "Discard|Final"));
  assert.ok(css.includes("#log .logphase"));
  assert.ok(app.includes('type === "phaseLog"'));
});

test("end-game table Score column and combined damage", () => {
  const body = fnSource("renderGameStats");
  assert.ok(body.indexOf("<th>Role</th>") <
    body.indexOf("<th>Score</th>"));
  assert.ok(body.indexOf("<th>Score</th>") <
    body.indexOf("<th>Turns Alive</th>"));
  assert.ok(body.includes("Damage dealt/received"));
  assert.ok(!body.includes("Turns Stayed Alive"));
  assert.ok(body.includes('num(p, "damageDealt") + "/"'));
});

test("flipped badge visible size equals role badge visible", () => {
  const flipped = css.slice(css.lastIndexOf(".flippedbadge{"));
  // Role badge circle shows at 70% of its tap-target box;
  // the flipped badge visible circle matches that 70%.
  assert.ok(css.includes(".rolebadge img{width:70%"));
  assert.ok(flipped.includes(
    "width:calc(min(max(28px,calc(var(--tile-w) * .38)),64px) * .7)"));
  assert.ok(flipped.includes("backdrop-filter:blur(10px)"));
  assert.ok(!flipped.slice(0, 900).includes("#e8b93c"));
  assert.ok(app.includes(
    "const boxSize = Math.min(Math.max(28, rect.width * 0.38), 64)"));
  assert.ok(app.includes("const size = boxSize * 0.7;"));
});

test("Bumper Harvest last card auto-picks", () => {
  const body = fnSource("autoAnswer");
  assert.ok(body.includes("bumper harvest"));
  assert.ok(body.includes("options.length === 1"));
  assert.ok(body.includes("return { optionId: options[0].id }"));
});

test("stats defaults, all games, recent 40, roles matrix", () => {
  assert.ok(app.includes('let scoreChartMode = "pergame"'));
  assert.ok(app.indexOf('["pergame", "Per game"]') <
    app.indexOf('["cumulative", "Cumulative"]'));
  assert.ok(!app.includes('"Expansion games"'));
  assert.ok(!app.includes('"Standard games"'));
  assert.ok(!app.includes('"Expansion points"'));
  assert.ok(!app.includes('"Standard points"'));
  assert.ok(app.includes("allGamesScoreChart(history.games)"));
  assert.ok(app.includes("recentFormGames(history.games, statsMode)"));
  assert.ok(app.includes("rolesMatrix(history.games)"));
  for (const label of ["Six-Player", "Seven-Player"]) {
    assert.ok(app.includes('"' + label + '"'), label);
  }
  const recent = loadFn("recentFormGames");
  const games = Array.from({ length: 55 }, (_, i) =>
    ({ mode: i % 2 ? 6 : 5, won: true }));
  assert.equal(recent(games, "all").length, 40);
  const matrix = loadFn("rolesMatrix");
  const rows = matrix([
    { mode: 5, role: "Monarch", won: true },
    { mode: 5, role: "Monarch", won: false },
    { mode: 7, role: "Rebel", won: true },
  ]);
  assert.deepEqual(rows.map((r) => r.mode), [5, 6, 7, 8]);
  assert.equal(rows[0].cells[0].games, 2);
  assert.equal(rows[0].cells[0].winRate, 0.5);
  assert.equal(rows[1].cells[0].winRate, null);
  const chart = loadFn("allGamesScoreChart");
  const many = Array.from({ length: 30 }, () =>
    ({ mode: 6, score: { total: 2 }, won: true }));
  assert.equal(chart(many).series[6].length, 30);
  assert.equal(chart(many).series[6][29].cumulative, 60);
  const ticks = loadFn("chartAxisTicks");
  assert.ok(ticks(100).length <= 7);
  assert.ok(app.includes("height - 30"));
  assert.ok(app.includes("Games within mode, all games"));
});

test("Heavenly Scent one prompt card plus target", () => {
  assert.ok(app.includes('kind === "heavenlyScent"'));
  assert.ok(app.includes("Select a card and a general, then Confirm"));
  assert.ok(app.includes("target: p.selectedTarget"));
  assert.ok(app.includes('case "heavenlyScent"'));
});

test("Serpent Spear outside turn press select two Confirm", () => {
  assert.ok(app.includes("Serpent Spear keeps a fixed dock home"));
  assert.ok(app.includes('toggleRespondSelection(p, ' +
    '"special:Serpent Spear")'));
  assert.ok(app.includes("Select 2 hand cards"));
  assert.ok(app.includes('return { cardUids, asName: "Serpent Spear" }'));
  assert.ok(app.includes("respondSerpent"));
});

test("Self Select beside Confirm, pool governed, Monarch grayed", () => {
  assert.ok(app.includes('id="selfselecttoggle"'));
  assert.ok(app.includes('"Self Select"'));
  assert.ok(app.indexOf('id="selfselecttoggle"') <
    app.indexOf('id="pickconfirm"'));
  assert.ok(app.includes("generalPool(S.gameExpansion)"));
  assert.ok(app.includes("selfSelectUnavailableIds"));
  assert.ok(app.includes("context.role !== \"Monarch\""));
  assert.ok(css.includes(".gpick.grayed"));
  assert.ok(app.includes("setSelfSelectGeneral"));
});

test("Yu Ji marks and Bewilder Borrowed collapsed", () => {
  assert.ok(app.includes("bewilderMarkHTML(p)"));
  assert.ok(css.includes(".bewildermark.doubt"));
  assert.ok(css.includes(".bewildermark.believe"));
  assert.ok(app.includes('"bewilderDoubt", "doubt", ' +
    '"bewilderBelieve", "believe"'));
  assert.ok(app.includes("doubts the .+ \\(Bewilder\\)"));
  assert.ok(app.includes("believes|does not doubt"));
  assert.ok(app.includes('kind === "bewilderBorrowedSword"'));
  assert.ok(app.includes("Choose a weapon holder, then whom " +
    "they must Attack"));
  assert.ok(app.includes("secondTargetSeatsByHolder"));
});

test("defensive raid and arrow events", () => {
  assert.ok(app.includes('type === "raid"') ||
    app.includes('"raid", "raidUse"'));
  assert.ok(app.includes("function onRaidEvent"));
  assert.ok(app.includes("function onArrowEvent"));
  assert.ok(app.includes("onRaid: (event)"));
  assert.ok(app.includes("onBewilder: (event)"));
});


test("skill broadcast dedupe is by event instance only", () => {
  const prelude = "const S = { skillBannerSeen: new Set(), " +
    "arrowSeen: new Set(), currentLogEventId: null }; " +
    "const shown = []; const arrows = []; " +
    "function showBanner(t) { shown.push(t); } " +
    "function playerName(seat) { return 'P' + seat; } " +
    "function queueArrows(specs, id) { " +
    "if (id != null) { if (S.arrowSeen.has(id)) return false; " +
    "S.arrowSeen.add(id); } arrows.push(specs); return true; }\n";
  const banner = loadFn("showSkillBanner", prelude +
    "globalThis.__shown = shown;\n");
  assert.equal(banner(1, "Skill", [2], null, 10), true);
  // Adapter double-path and tagged log line: same event id.
  assert.equal(banner(1, "Skill", [2], null, 10), false);
  // Genuine repeat: new event id, however close in the log.
  assert.equal(banner(1, "Skill", [2], null, 11), true);
  // v3.1.4: untagged log fallback inside the banner window
  // is a duplicate of the structured announcement.
  assert.equal(banner(1, "Skill", [2]), false);
  // A different skill or actor still shows untagged.
  assert.equal(banner(1, "Other", [2]), true);
  assert.equal(banner(2, "Skill", [1]), true);
  const queue = loadFn("queueSkillArrows", prelude);
  assert.equal(queue("Skill", [[1, 2]], 20), true);
  assert.equal(queue("Skill", [[1, 2]], 20), false);
  assert.equal(queue("Skill", [[1, 2]], 21), true);
  assert.equal(queue("Skill", [[1, 2]]), true);
  assert.equal(queue("Skill", [[1, 2]]), true);
});

test("log rendering uses absolute entry indices", () => {
  const body = fnSource("renderLog");
  assert.ok(body.includes("entry.index > rendered.lastIndex"));
  assert.ok(body.includes("freshEntries[i].index"));
  const processBody = fnSource("processNewLogLines");
  assert.ok(processBody.includes("entry.index > S.logSeenIndex"));
  assert.ok(processBody.includes("entry.skillEventId"));
});

test("naming leftovers use full names and archived spec", () => {
  assert.ok(app.includes(
    '" Strategem of Warfare Expansion / "'));
  assert.ok(!app.includes('" Strategem / "'));
  const spec = readFileSync(
    new URL("../docs/design/SPEC.md", import.meta.url), "utf8");
  assert.ok(spec.startsWith("# ARCHIVED SPEC, superseded"));
  assert.ok(spec.includes("stale and must not be used"));
  const generals = readFileSync(
    new URL("../docs/GENERALS.md", import.meta.url), "utf8");
  assert.ok(!generals.includes("The expansion pack introduces"));
  assert.ok(generals.includes(
    "The Strategem of Warfare Expansion introduces"));
  const selfplay = readFileSync(
    new URL("../tools/selfplay.mjs", import.meta.url), "utf8");
  assert.ok(selfplay.includes("--players 5|6|7|8|5,6,7,8|all"));
  assert.ok(selfplay.includes("[5, 6, 7, 8]"));
});
