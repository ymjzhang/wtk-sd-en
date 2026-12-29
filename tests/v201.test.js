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

test("v2.0.1: version stamps", () => {
  assert.equal(pkg.version, "2.1.4");
  assert.equal(manifest.name, "WTK v2.1.4");
  assert.equal(manifest.short_name, "WTK v2.1.4");
  assert.match(html, /WTK v2.1.4/);
  assert.match(html, /Latest version: v2.1.4/);
  assert.match(sw, /sanguosha-v78/);
});

// Seat geometry recomputed from the portrait CSS values:
// centres as a fraction of table width, seat width is the
// name column plus gap plus tile width.
function seatBoxes(w, h, mode) {
  const tile = mode === 8
    ? Math.min(w * 0.221, 132, h * 0.15)
    : Math.min(w * 0.254, 150, h * 0.17);
  const seatW = 14 + 3 + tile;
  const tileH = tile * 6 / 5;
  const row1 = 56;
  const rows = mode === 8
    ? [[0.17, 0.50, 0.83], [0.17, 0.83], [0.17, 0.83]]
    : [[0.26, 0.74], [0.18, 0.82]];
  const tops = mode === 8
    ? [row1, row1 + tileH + 12, row1 + tileH * 2 + 24]
    : [row1, row1 + tileH + 18];
  const boxes = [];
  rows.forEach((centres, r) => {
    for (const c of centres) {
      boxes.push({ left: c * w - seatW / 2, right: c * w + seatW / 2,
        top: tops[r], bottom: tops[r] + tileH });
    }
  });
  return boxes;
}

test("v2.0.1: portrait seats centred, in bounds, no overlap", () => {
  // The transform must be declared at ID specificity: the
  // landscape side seats carry translateY(-50%) on ID rules,
  // which outranked the old portrait .seat class rule.
  for (const id of ["#seat-left", "#seat-right", "#seat-top-left",
    "#seat-top-right", "#seat-left-bottom", "#seat-right-bottom",
    "#seat-left-top", "#seat-right-top", "#seat-top-center"]) {
    assert.ok(portrait.includes(id), id);
  }
  assert.match(portrait,
    /#seat-top-center\{\s*transform:translateX\(-50%\);right:auto\}/);
  assert.ok(!portrait.includes(".seat{transform:translateX(-50%)}"));
  for (const [w, h] of [[390, 844], [360, 740]]) {
    for (const mode of [5, 8]) {
      const boxes = seatBoxes(w, h, mode);
      for (const b of boxes) {
        assert.ok(b.left >= 0 && b.right <= w,
          `mode${mode} seat ${b.left}..${b.right} at ${w}x${h}`);
        assert.ok(b.bottom < h * 0.75 - 36,
          `mode${mode} seat bottom ${b.bottom} at ${w}x${h}`);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          const overlap = a.left < b.right && b.left < a.right &&
            a.top < b.bottom && b.top < a.bottom;
          assert.ok(!overlap,
            `mode${mode} seats ${i} and ${j} overlap at ${w}x${h}`);
        }
      }
    }
  }
});

test("v2.0.1: portrait home, no Fullscreen, one-line watermark", () => {
  assert.match(portrait, /#startfullbtn\{display:none\}/);
  assert.match(portrait,
    /#startscreen \.watermark\{[^}]*white-space:nowrap/);
  assert.match(portrait,
    /#startscreen \.watermark \.wm-line\{display:inline\}/);
  assert.match(portrait,
    /\.screen\{padding-bottom:calc\(env\(safe-area-inset-bottom\) \+ 36px\)\}/);
  // Landscape keeps three stacked lines and the button.
  assert.match(css,
    /#startscreen \.watermark \.wm-line\{display:block\}/);
  assert.ok(html.includes('id="startfullbtn"'));
  const wm = html.slice(html.indexOf('class="watermark"'));
  assert.equal((wm.match(/wm-line/g) || []).length, 3);
  assert.ok(!wm.slice(0, wm.indexOf("</div>")).includes("<br>"));
});

test("v2.0.1: own tile 30 percent bigger, skills still fit", () => {
  assert.equal(
    (portrait.match(/min\(22\.6vw,99px,12\.35svh\)/g) || []).length, 2);
  for (const [w, h] of [[390, 844], [360, 740]]) {
    const own = Math.min(w * 0.226, 99, h * 0.1235);
    const before = Math.min(w * 0.174, 76, h * 0.095);
    assert.ok(Math.abs(own / before - 1.3) < 0.01,
      `own tile ${own} vs ${before} at ${w}x${h}`);
    // Panel 25 percent, dock padding 12, gap 5: two skill
    // buttons share what the tile leaves, at least 28px each.
    const panel = h * 0.25;
    const left = panel - 12 - own * 6 / 5 - 5;
    assert.ok((left - 5) / 2 >= 28,
      `skill height ${(left - 5) / 2} at ${w}x${h}`);
  }
  assert.match(portrait,
    /#skillbtns \.skillbtn\{min-height:28px;max-height:38px;[^}]*font-size:var\(--endbtn-font\)/);
});

test("v2.0.1: hand fully opaque, grey only inside a decision", () => {
  assert.match(css, /\.card\{opacity:1\}/);
  assert.match(css,
    /\.card\.unusable\{filter:grayscale\(1\) brightness\(\.82\);opacity:1/);
  const fn = app.slice(app.indexOf("function handCardClass"),
    app.indexOf("function renderHand"));
  assert.match(fn, /if \(!p\) return "";/);
  // Unusable still applies inside live decisions.
  assert.match(fn, /p\.normalActions\.some[\s\S]*?: "unusable"/);
});
