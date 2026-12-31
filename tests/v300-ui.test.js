import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { aggregateHistory, generalDisplayName,
  normalizeHistoryRecord } from "../src/history.js";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const bundle = readFileSync(new URL("../src/bundle.js", import.meta.url),
  "utf8");

test("v3.0.0 UI: home toggle defaults off and is remembered", () => {
  const mode = html.indexOf('class="modewrap"');
  const toggle = html.indexOf('id="expansiontoggle"');
  const foot = html.indexOf('class="screenfoot"');
  assert.ok(mode >= 0 && toggle > mode && foot > toggle,
    "toggle sits under the mode tiles, above the footer row");
  // v3.1.0 pack name, no Pack suffix on the toggle line.
  assert.match(html, /Strategem of Warfare Expansion</);
  assert.doesNotMatch(html, /Strategem of Warfare Expansion Pack/);
  assert.match(html, /id="expansiontoggle"[^>]*aria-pressed="false"/);
  assert.match(html, /id="expansionstate">Off</);
  assert.ok(!html.includes("expansioncounts"),
    "no second counts line on the toggle");
  // v3.1.0: the toggle is remembered across visits, default
  // off until chosen. Basic is the non-expansion game.
  assert.match(app, /expansion: loadBooleanPref\(EXPANSION_PREF_KEY, false\)/);
  assert.match(app, /saveBooleanPref\(EXPANSION_PREF_KEY, S\.expansion\)/);
  const render = app.slice(app.indexOf("function renderExpansionToggle"),
    app.indexOf("function showScreen"));
  assert.doesNotMatch(render, /expansioncounts|cards ·/);
  assert.match(app, /expansionToggleBtn\.onclick =/);
  // Setup and the engine take the flag; the Basic Monarch trio
  // sort stays Basic-only so the expansion draft keeps engine
  // order (3 Monarch-skill generals plus 2 random).
  assert.match(app, /S\.gameExpansion = S\.expansion === true/);
  assert.match(app, /expansion: S\.gameExpansion/);
  assert.match(app, /context\.role === "Monarch" && !S\.gameExpansion/);
  assert.match(app, /Strategem of Warfare Expansion/);
  assert.match(app, /"Basic"/);
});

test("v3.0.0 UI: tile overlays chain, flipped, markers, wine, states", () => {
  assert.match(app, /function chainOverlayHTML\(\)/);
  assert.match(app, /assets\/effects\/chain\.webp/);
  assert.match(app, /displayChained \? chainOverlayHTML\(\) : ""/);
  assert.match(css, /\.chain-overlay\{position:absolute;inset:0/);
  assert.match(css, /\.chain-img\{/);
  assert.match(app, /function flippedBadgeHTML\(\)/);
  assert.match(app, /p\.flipped \? flippedBadgeHTML\(\) : ""/);
  assert.match(css, /\.flippedbadge\{position:absolute;right:-7px;bottom:-7px/);
  assert.match(css, /\.flippedbadge\{[^}]*radial-gradient\(circle at 35% 30%,#ffe9a8,#e8b93c/);
  // Marker chips carry counts and tap through to identities.
  assert.match(app, />Scar x' \+ scar \+/);
  assert.match(app, />Farm x' \+ farm \+/);
  assert.match(app, /data-marker-type="Scar"/);
  assert.match(app, /data-marker-type="Farmland"/);
  assert.match(app, /function inspectMarkers\(seat, type\)/);
  assert.match(app, /function wireTileChips\(root\)/);
  assert.match(app, /wireTileChips\(wrap\)/);
  assert.match(app, /wireTileChips\(me\)/);
  // Wine, limited-used, awakening, skills-lost chips.
  assert.match(app, /"Wine \+" \+ p\.flags\.wineBuff/);
  assert.match(app, /statuschip limited-used/);
  assert.match(app, />Awakened</);
  assert.match(app, />Skills lost</);
  // Monarch skill chips only on the other Qun and Wu panels.
  assert.match(app, /skills\.includes\("Yellow Sky"\)/);
  assert.match(app, /p\.kingdom === "Qun" &&/);
  assert.match(app, /skills\.includes\("Hegemony"\)/);
  assert.match(app, /p\.kingdom === "Wu" &&/);
  assert.match(app, /monarchskillchip/);
  assert.match(css, /\.monarchskillchip\{position:absolute/);
});

test("v3.0.2 UI: health orbs one column, Dong Zhuo 8 and 9", () => {
  const src = app.slice(app.indexOf("function orbsHTML"),
    app.indexOf("function equipmentList"));
  const orbsHTML = new Function(src + "; return orbsHTML;")();
  const count = (hp, max) =>
    (orbsHTML(hp, max).match(/class="orb /g) || []).length;
  assert.equal(count(9, 9), 9, "Dong Zhuo Monarch 9 HP");
  assert.equal(count(8, 8), 8, "Dong Zhuo 8 HP");
  assert.ok(!orbsHTML(9, 9).includes("orbcol"), "one column");
  assert.match(app, /maxHp >= 9 \? "orbs many9"/);
  assert.match(app, /maxHp === 8 \? "orbs many8"/);
  assert.match(css, /\.orbs\.many9 \.orb\{width:min\(7\.4cqw/);
  assert.doesNotMatch(css, /orbs-two-col/);
});

test("v3.0.2 UI: elemental damage replaces the slash", () => {
  assert.match(app, /function damageFx\(seat, element = null\)/);
  const fx = app.slice(app.indexOf("function damageFx"),
    app.indexOf("function queueDamage"));
  // Fire flips left and right; thunder sweeps down and repeats.
  assert.match(fx, /assets\/effects\/flame\.webp/);
  assert.match(fx, /scaleX\(-1\)/);
  assert.match(fx, /assets\/effects\/thunderbolt\.webp/);
  assert.match(fx, /damage-element-img/);
  assert.match(fx, /iterations: Math\.max\(1, Math\.ceil\(duration \/ cycle\)\)/);
  // The claw lives only in the normal-damage branch.
  const elemental = fx.slice(0, fx.indexOf("} else {"));
  assert.doesNotMatch(elemental, /claw-stroke|clawStrokePath/);
  assert.match(css, /\.damage-element-fire\{/);
  assert.match(css, /\.damage-element-thunder\{/);
  assert.match(app, /queueDamage\(event\.seat, damageElement\(event\)\)/);
  assert.match(app, /const jobs = \[damageFx\(seat, element\)\]/);
  assert.match(app, /jobs\.push\(chainSpreadFx\(seat, element, chainedSeats\)\)/);
  assert.match(app, /await Promise\.all\(jobs\)/);
  assert.match(app, /function chainSpreadFx\(seat, element, seatsOverride\)/);
  assert.match(css, /\.chain-spread-svg\{position:fixed/);
  assert.match(app, /function queueChainStatus\(seat, chained\)/);
  assert.match(app, /function queueFlip\(seat, flipped\)/);
  assert.match(css, /\.flip-fx\{position:fixed/);
});

test("v3.0.0 UI: healing heart fills solid in Basic and expansion", () => {
  assert.match(app, /function healFx\(seat\)/);
  assert.match(app, /heal-heart-wash/);
  assert.match(app, /heal-heart-strokes/);
  assert.match(app, /feTurbulence/);
  assert.match(app, /heal-heart-wash/);
  assert.doesNotMatch(app, /heal-heart-fill/);
  assert.match(css, /\.heal-heart-strokes/);
  assert.match(css, /\.heal-heart-wash\{/);
  // Every heal log line queues the heart with no expansion gate.
  assert.match(app, /recovers \\d\+ HP/);
  assert.match(app, /queueHeal\(actorSeat\)/);
  const healAt = app.indexOf("recovers \\d+ HP");
  const heal = app.slice(healAt - 200, healAt + 400);
  assert.doesNotMatch(heal, /expansion/);
});

test("v3.0.0 UI: Points Duel reveal and Bewilder prompts", () => {
  assert.match(html, /id="pointsduelpopup"/);
  assert.match(app, /function showPointsDuel\(duel\)/);
  assert.match(app, /function queuePointsDuel\(duel\)/);
  assert.match(app, /Points Duel: \(\.\+\?\) against \(\.\+\?\)/);
  assert.match(css, /#pointsduelpopup\.open\{opacity:1/);
  assert.match(css, /#pointsduelpopup:not\(\.open\)\{pointer-events:none/);
  assert.match(app, /<b>Points Duel<\/b>/);
  // Bewilder: card first, skill Confirm, then legal names popup,
  // pick a name, Confirm. The face-down declaration leaks nothing.
  assert.match(app, /function renderBewilderModal\(\)/);
  assert.match(app, /bewildernames/);
  assert.match(app, /p\.selectedOptionId \? "" : " disabled"/);
  assert.match(css, /\.bewildernames\{display:grid/);
  assert.match(app, /entry\.faceDown = true/);
  assert.match(app, /facedowncard/);
  // Iron Chains: up to two targets including self, order badges,
  // reforge as its own exclusive variant.
  assert.match(app, /Confirm alone to Reforge/);
  assert.match(app, /Iron Chains \(Reforge: discard and draw\)/);
  assert.match(app, /Select up to two generals/);
  assert.match(app, /q\.chained \? "unlink" : "link"/);
  // New cards playable from hand with type labels.
  assert.match(app, /ALL_CARD_INFO\[card\.name\] \|\| CARD_INFO\[card\.name\]/);
  assert.match(app, /"Weapon, " \+ detail/);
  assert.match(app, /card\.subtype === "Armor"\) return "Armor"/);
  assert.match(app, /card\.mount \+ " Mount"/);
  assert.match(app, /One Wine per Play Phase\./);
});

test("v3.0.0 UI: Hu Lang Twin and Shuang Zhang display names", () => {
  assert.equal(generalDisplayName("Yan Liang & Wen Chou"), "Hu Lang Twin");
  assert.equal(generalDisplayName("Zhang Zhao & Zhang Hong"), "Shuang Zhang");
  assert.equal(generalDisplayName("Cao Cao"), "Cao Cao");
  assert.match(app, /function displayNameOf\(general\)/);
  assert.match(app, /generalDisplayName\(general\.displayName \|\| general\.name/);
  // Monarch line shows the display name with seats away.
  assert.match(app, /monarchDistanceText\(monarch,/);
  assert.match(app, /const name = displayNameOf\(monarchGeneral\)/);
  assert.match(app, /general: displayNameOf\(human\.general\)/);
  const old = normalizeHistoryRecord({ mode: 5, role: "Rebel",
    general: "Yan Liang & Wen Chou", won: true, turns: 9 });
  assert.equal(old.general, "Hu Lang Twin");
  assert.equal(old.expansion, false, "old records normalize to Basic");
});

test("v3.0.0 UI: stats flag, combined totals, records show flag", () => {
  const base = { mode: 5, role: "Monarch", turns: 10, stats: {} };
  const games = [
    { ...base, id: "a", endedAt: 1, general: "Cao Cao", won: true,
      score: { total: 20 } },
    { ...base, id: "b", endedAt: 2, general: "Zhang Zhao & Zhang Hong",
      won: false, expansion: true, score: { total: 7 } },
    { ...base, id: "c", endedAt: 3, general: "Shuang Zhang",
      won: true, expansion: true, score: { total: 13 } },
  ];
  const agg = aggregateHistory(games, "all");
  assert.equal(agg.summary.games, 3, "combined total keeps both");
  assert.equal(agg.byExpansion.expansion.games, 2);
  assert.equal(agg.byExpansion.standard.games, 1);
  assert.equal(agg.byExpansion.all.games, 3);
  assert.equal(agg.scoringByExpansion.expansion.total, 20);
  assert.equal(agg.scoringByExpansion.standard.total, 20);
  assert.equal(agg.scoringByExpansion.all.total, 40);
  assert.deepEqual(agg.recent.map((g) => g.expansion),
    [false, true, true]);
  const shuang = agg.generals.find((g) => g.general === "Shuang Zhang");
  assert.ok(shuang, "pair names merge under the display name");
  assert.equal(shuang.games, 2);
  assert.equal(shuang.expansionGames, 2);
  assert.equal(shuang.standardGames, 0);
  assert.match(app, /expansion: !!\(game\.expansion \?\? S\.gameExpansion\)/);
  // v3.1.0 stats naming: full expansion name against Basic.
  assert.match(app, /" Strategem of Warfare Expansion \/ "/);
  assert.match(app, /" Basic<\/td><\/tr>"/);
  assert.match(app, /Strategem of Warfare Expansion/);
  assert.equal(agg.byExpansion.basic.games, 1);
  assert.equal(agg.scoringByExpansion.basic.total, 20);
});

test("v3.0.0 UI: service worker caches every general and card art", () => {
  for (const folder of ["assets/generals", "assets/cards"]) {
    const files = readdirSync(new URL("../" + folder, import.meta.url))
      .filter((f) => f.endsWith(".webp"));
    assert.ok(files.length > 0, folder);
    for (const file of files) {
      assert.ok(sw.includes("./" + folder + "/" + file),
        folder + "/" + file + " cached");
    }
  }
  assert.match(sw, /fire-attack\.webp/);
  assert.match(sw, /dong-zhuo\.webp/);
  // Bundle carries the new imports, so the shipped file runs.
  assert.match(bundle, /ALL_CARD_INFO/);
  assert.match(bundle, /generalDisplayName/);
  assert.match(bundle, /expansiontoggle/);
});
