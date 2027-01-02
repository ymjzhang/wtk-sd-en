import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const portrait = css.slice(css.indexOf(
  "@media (orientation:portrait) and (max-width:1024px)"));
const landscape = css.slice(0, css.indexOf(
  "@media (orientation:portrait) and (max-width:1024px)"));

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "3.2.3");
  assert.equal(manifest.name, "WTK v3.2.3");
  assert.equal(manifest.short_name, "WTK v3.2.3");
  assert.match(html, /WTK v3.2.3/);
  assert.match(html, /Latest version: v3.2.3/);
  assert.match(sw, /sanguosha-v103/);
});

test("v2.1.3: landscape dock is the v1 flex row at 852x393", () => {
  // No grid dock anywhere; portrait rules stay in their query.
  assert.ok(!css.includes("grid-template-areas"));
  assert.match(landscape, /#dock\{height:100%;display:flex;gap:12px;/);
  assert.match(landscape, /#selfcol\{display:contents\}/);
  assert.match(landscape, /#me\{order:1\}/);
  assert.match(landscape, /#handwrap\{order:2\}/);
  assert.match(landscape, /#actions\{order:3\}/);
  assert.match(portrait, /#selfcol\{display:flex;flex-direction:column/);
  assert.match(portrait, /#dock\{display:flex;gap:8px;/);
  // Geometry: dock 31svh, tile from dock-ref, seat column,
  // actions column, hand takes the rest, prompt clear of hand
  // and of the End Turn column.
  const w = 852, h = 393;
  const dock = Math.min(h * 0.31, 238);
  const dockRef = Math.min(h * 0.35, 262);
  const tile = (dockRef - Math.max(48, Math.min(h * 0.122, 72))) * 5 / 6;
  const seatW = Math.max(13, Math.min(h * 0.034, 22)) + 3 + tile;
  const actions = Math.max(76, Math.min(h * 0.19, 104));
  const hand = w - 20 - 20 - seatW - actions - 2 * Math.max(7, Math.min(h * 0.02, 12));
  assert.ok(Math.abs(dock - 121.83) < 0.1, `dock ${dock}`);
  assert.ok(tile > 74 && tile < 75.2, `tile ${tile}`);
  assert.ok(hand > 560, `hand width ${hand}`);
  const endRight = seatW + 22;
  const endW = Math.max(82, Math.min(h * 0.24, 112));
  const promptW = Math.min(680, w - 2 * (endRight + endW) - 24);
  const promptRight = (w + promptW) / 2;
  const endLeft = w - endRight - endW;
  assert.ok(promptRight < endLeft,
    `prompt right ${promptRight} vs End Turn left ${endLeft}`);
  assert.match(css, /#promptbar\{position:fixed;[^}]*width:min\(680px,calc\(100vw - 2 \* \(var\(--endbtn-right\)/);
});

test("v2.1.3: End Turn persists, greyed when unclickable", () => {
  assert.match(css,
    /body\.prompt-active #endbtn\{visibility:visible !important;opacity:\.42;filter:grayscale\(\.7\);pointer-events:none !important\}/);
  assert.ok(!css.includes("body.prompt-active #endbtn{visibility:hidden"));
  assert.match(css, /body:not\(\.ingame\) #endbtn\{display:none !important\}/);
  // Visible even during setup; disabled outside base Play Phase.
  assert.match(app, /\$\("endbtn"\)\.style\.visibility = "visible";/);
  assert.match(app,
    /\$\("endbtn"\)\.disabled = !\(p && p\.kind === "playAction" &&\s*!promptYieldsEndTurn\(p\)\);/);
  // Portrait prompt reserves the End Turn column, buttons nowrap.
  assert.match(portrait,
    /#promptbar\{left:8px;[^}]*width:calc\(100vw - var\(--endbtn-w\) - 28px\)/);
  assert.match(portrait, /#promptbtns\{flex:1 1 auto;min-width:0;flex-wrap:wrap;/);
  assert.match(portrait, /#endbtn\{right:8px;width:var\(--endbtn-w\)/);
});

test("v2.1.3: 5-player portrait rows spread, middle balanced", () => {
  assert.match(portrait,
    /body:not\(\.mode8\)\{--row1-top:calc\(env\(safe-area-inset-top\) \+ 8svh\)\}/);
  assert.match(portrait,
    /#seat-left\{left:18%;right:auto;top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \+ 5.5svh\)\}/);
  assert.match(portrait,
    /body:not\(\.mode8\) \.pile\{top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \+ 14px\)\}/);
  // 8-player rows unchanged.
  assert.match(portrait, /--row1-top:calc\(env\(safe-area-inset-top\) \+ 56px\)/);
  assert.match(portrait,
    /body\.mode8 #seat-left-bottom\{left:17%;right:auto;\s*top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \* 2 \+ 24px\)\}/);
  for (const [w, h] of [[390, 844], [360, 740]]) {
    const tile = Math.min(w * 0.254, 150, h * 0.17);
    const tileH = tile * 6 / 5;
    const row1 = h * 0.08;
    const row2 = row1 + tileH + h * 0.055;
    const table = h * 0.75;
    // Rows occupy the upper-middle, not just the top strip:
    // row 2 bottom lands past 42 percent of the table.
    assert.ok(row2 + tileH > table * 0.42,
      `row2 bottom ${row2 + tileH} of table ${table} at ${w}x${h}`);
    assert.ok(row2 + tileH < table - 150,
      `row2 bottom ${row2 + tileH} crowds centre at ${w}x${h}`);
    // Piles under the top row clear the active card: centre
    // block bottom is prompt-h + 12 above the table bottom,
    // active plus response heights from the portrait widths.
    const pileTop = row1 + tileH + 14;
    const pileBottom = pileTop + 48 * 7 / 5 + 12;
    const activeH = Math.min(w * 0.223, 96) * 7 / 5 + 14;
    const responseH = Math.min(w * 0.195, 84) * 7 / 5 + 14;
    const centreTop = table - (36 + 12) - activeH - 6 - responseH;
    assert.ok(pileBottom <= centreTop + 2,
      `piles ${pileBottom} vs centre ${centreTop} at ${w}x${h}`);
    // Seat boxes in bounds, no overlap.
    const seatW = 14 + 3 + tile;
    const boxes = [[0.26, row1], [0.74, row1], [0.18, row2], [0.82, row2]]
      .map(([c, top]) => ({ left: c * w - seatW / 2,
        right: c * w + seatW / 2, top, bottom: top + tileH }));
    for (const b of boxes) assert.ok(b.left >= 0 && b.right <= w);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        assert.ok(!(a.left < b.right && b.left < a.right &&
          a.top < b.bottom && b.top < a.bottom),
          `seats ${i} ${j} overlap at ${w}x${h}`);
      }
    }
  }
});
