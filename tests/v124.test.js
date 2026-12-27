import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));

// v1.24.0 budgets: panel 94vw by 78svh, top at 60px below the
// 44px corner buttons, covering the unused dock. Confirm is
// last in the panel scroll flow.
const viewports = [[852, 393], [844, 390], [740, 360],
  [932, 430], [1440, 900]];

test("v1.24: panel covers about 70 percent at every budget size", () => {
  for (const [w, h] of viewports) {
    const desktop = w >= 1200 && h > 560;
    const panelW = desktop ? Math.min(1240, 0.94 * w)
      : Math.min(980, 0.94 * w, w - 16);
    const panelH = Math.min(0.78 * h, h - 72);
    const area = panelW * panelH / (w * h);
    assert.ok(area > 0.62 && area < 0.76,
      `${w}x${h} panel ${panelW.toFixed(0)}x${panelH.toFixed(0)} ` +
      `area ${(area * 100).toFixed(1)}%`);
    // Top edge below corner buttons (8 + 44 = 52), bottom on screen.
    assert.ok(60 > 52 && 60 + panelH <= h - 8,
      `${w}x${h} panel vertical span 60..${(60 + panelH).toFixed(0)}`);
    // Covers part of the dock, which has no use during setup.
    const dockTop = h - (desktop ? clamp(140, 0.31 * h, 238)
      : Math.min(0.31 * h, 238));
    assert.ok(60 + panelH > dockTop, `${w}x${h} panel covers dock`);
  }
  assert.match(css, /width:min\(1240px,94vw\);/);
  assert.match(css, /width:min\(980px,94vw,/);
  assert.match(css, /height:min\(78svh,/g);
});

test("v1.24: corner buttons, dropdown, log stay above panel", () => {
  // Layer order: setup 35, dropdown 60, log 140, corners 160.
  assert.match(css, /#setup\{position:fixed;left:50%;z-index:35;/);
  assert.match(css, /#headmenu\{position:fixed;z-index:60;/);
  assert.match(css, /#logdrawer\{z-index:140\}/);
  assert.match(css, /\.cornerbtn\{position:fixed;z-index:160;/);
  assert.match(css, /min-height:44px;height:44px/);
  // Panel content starts below the buttons, so no overlap.
  assert.match(css, /#setup\{position:fixed;z-index:35;left:50%;\s*top:calc\(var\(--safe-t\) \+ 60px\);/);
});

test("v1.24: Confirm in scroll flow, no fixed footer, big tap target", () => {
  assert.match(css, /#setup\{[^}]*overflow-y:auto/);
  assert.match(css, /overscroll-behavior:contain/);
  // No inner scroll traps: pick area and detail flow with panel.
  assert.doesNotMatch(css, /#setup \.pickwrap\{[^}]*overflow/);
  assert.doesNotMatch(css, /#setup \.pickdetail\{[^}]*overflow/);
  assert.doesNotMatch(css, /#setup \.confirmrow\{[^}]*position:(fixed|sticky|absolute)/);
  // Confirm markup comes after the pick area in every step.
  const pick = app.indexOf('id="pickconfirm"');
  assert.ok(pick > app.indexOf('class="pickwrap"'));
  assert.match(css, /#setup \.confirmrow \.pillbtn\{min-height:44px;/);
  assert.match(css, /#setup \.confirmrow \.pillbtn\{min-height:46px;/);
});

test("v1.24: bigger tiles, Monarch five and Turncoat four fit grid", () => {
  const phone = css.slice(css.indexOf("Adaptive landscape layout"));
  assert.match(phone, /#setup \.gpick\{width:clamp\(80px,25svh,150px\)\}/);
  assert.match(css, /#setup \.gpick\{width:clamp\(140px,13vw,190px\)/);
  assert.match(css, /#setup \.choices\{display:grid;grid-template-columns:repeat\(3,auto\);/);
  for (const [w, h] of viewports) {
    const desktop = w >= 1200 && h > 560;
    const panelW = desktop ? Math.min(1240, 0.94 * w)
      : Math.min(980, 0.94 * w, w - 16);
    const tileW = desktop ? clamp(140, 0.13 * w, 190)
      : clamp(80, 0.25 * h, 150);
    const gap = desktop ? 12 : clamp(8, 0.022 * h, 12);
    const choicesW = 3 * tileW + 2 * gap;
    const pad = desktop ? 52 : 2 * clamp(14, 0.038 * h, 22);
    const wrapGap = desktop ? 18 : clamp(12, 0.032 * h, 18);
    const detailW = Math.min(panelW - pad, 1080) - choicesW - wrapGap;
    assert.ok(detailW >= 220,
      `${w}x${h} detail ${detailW.toFixed(0)}px beside 3 tiles ` +
      `${tileW.toFixed(0)}px; five and four options wrap to row two`);
  }
  // Pure-art tiles: detail carries name, kingdom, health, skills.
  assert.ok(html.indexOf('id="setup"') > html.indexOf("</main>"));
});
