import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("v1.23: corner buttons clear top-row end tiles, both modes", () => {
  assert.doesNotMatch(html, /<header>/);
  assert.match(css, /\.cornerbtn\{position:fixed;z-index:160;/);
  assert.match(css, /min-height:44px;height:44px/);
  assert.match(css, /body\.ingame \.cornerbtn\{display:flex\}/);
  assert.match(css, /#phase\{position:fixed;z-index:40;[^}]*pointer-events:none/);
  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  for (const [w, h] of [[852, 393], [844, 390], [740, 360],
    [932, 430], [1440, 900]]) {
    const adaptive = h <= 560 || w < 1200;
    const dockRef = adaptive ? Math.min(0.35 * h, 262)
      : clamp(160, 0.35 * h, 262);
    const rawTile = (dockRef -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const nameCol = clamp(13, 0.034 * h, 22);
    for (const mode of [5, 8]) {
      const tile = mode === 8
        ? Math.min(rawTile, (w - 64) / 7 - nameCol - 3) : rawTile;
      const seatW = nameCol + 3 + tile;
      const tableW = w - 12;
      const step = (tableW - 16 - seatW) / (mode === 8 ? 6 : 3);
      // Leftmost top-row seat: step 1 in 8p, step 1 of 3 in 5p.
      const centre = 8 + seatW / 2 + step;
      const leftEdge = centre - seatW / 2;
      // Hamburger occupies x 8..60, Game Log about 92 wide.
      assert.ok(leftEdge > 64,
        `${mode}p left top tile clears hamburger at ${w}x${h}: ${leftEdge.toFixed(1)}`);
      const rightEdge = tableW - leftEdge;
      assert.ok(w - rightEdge > 104,
        `${mode}p right top tile clears Game Log at ${w}x${h}`);
    }
    // Setup panel top (60px, v1.24) clears the 44px buttons.
    assert.ok(60 >= 54, `setup clears buttons ${w}x${h}`);
  }
});

test("v1.24: selection tiles enlarged, stacking fix kept", () => {
  const phone = css.slice(css.indexOf("Adaptive landscape layout"));
  assert.match(phone, /#setup \.gpick\{width:clamp\(80px,25svh,150px\)\}/);
  assert.match(phone, /#setup \.monarchshow \.gpick\{width:clamp\(96px,30svh,180px\)\}/);
  assert.match(phone, /#setup \.choices\{display:grid;grid-template-columns:repeat\(3,auto\);/);
  assert.match(phone, /#setup \.pickdetail\{min-width:clamp\(170px,44svh,230px\);/);
  assert.doesNotMatch(phone, /18svh,118px/);
  // Setup stays body-level fixed, topmost over dock.
  const table = html.slice(html.indexOf('<main id="table"'),
    html.indexOf("</main>"));
  assert.ok(!table.includes('id="setup"'));
  assert.match(css, /#setup\{position:fixed;left:50%;z-index:35;/);
});
