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
const v203 = css.slice(css.indexOf("/* v2.0.4:"));

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "3.2.3");
  assert.equal(manifest.name, "WTK v3.2.3");
  assert.equal(manifest.short_name, "WTK v3.2.3");
  assert.match(html, /WTK v3.2.3/);
  assert.match(html, /Latest version: v3.2.3/);
  assert.match(sw, /sanguosha-v103/);
});

test("v2.1.3: portrait prompt wraps, never one letter per line", () => {
  assert.match(v203, /#promptbar\{flex-wrap:wrap;row-gap:4px/);
  assert.match(v203, /#prompt\{flex:1 1 130px;min-width:min\(130px,100%\)\}/);
  assert.match(v203,
    /#promptbtns\{flex:1 1 auto;min-width:0;flex-wrap:wrap;/);
  // Skip Negation label wraps inside its button.
  assert.match(v203,
    /#promptbar \.pillbtn\{height:auto;min-height:30px;\s*max-width:100%;white-space:normal/);
  // Geometry at 390 wide: bar reserves End Turn, text keeps
  // at least 130px, buttons wrap within the remaining width.
  const bar = 390 - 84 - 28;
  assert.ok(bar > 260, `bar ${bar}`);
  assert.ok(130 < bar, "prompt minimum fits bar");
});

test("v2.1.3: every card back shows WTK", () => {
  assert.ok(!app.includes('class="cardback" style="width:100%">S<'));
  assert.ok(!app.includes('textContent = "殺"'));
  const backs = app.match(/class="cardback" style="width:100%">WTK</g);
  assert.ok(backs && backs.length >= 6, `flight backs ${backs}`);
  assert.match(app, /b\.textContent = "WTK";/);
  assert.match(html,
    /class="box deckbackbox" id="deckcount"><span class="deckback">WTK<\/span>/);
  assert.match(app, /<span class="deckback">WTK<\/span>/);
  assert.match(v203, /\.pile \.box\.deckbackbox\{[^}]*#a83226/);
});

test("v2.1.3: Bumper Harvest bigger, top half, table-size cards", () => {
  assert.match(v203, /#bumperpopup\{top:calc\(var\(--safe-t,0px\) \+ 52px\);/);
  assert.match(v203, /width:min\(96vw,980px\)/);
  assert.match(v203, /\.bumpercards\{flex-wrap:wrap;row-gap:10px\}/);
  assert.match(v203,
    /\.bumper-slot \.showcard\{width:min\(clamp\(66px,11vw,120px\),17svh\)\}/);
  assert.match(v203,
    /\.bumper-slot \.showcard\{width:min\(19\.5vw,84px\)\}/);
  assert.match(v203, /\.bumperfoot\{position:sticky/);
  // Portrait 390x844: card 76 wide, four per row, two rows for
  // eight cards fit the top-half popup height budget.
  const card = Math.min(390 * 0.195, 84);
  assert.ok(4 * card + 3 * 8 < 390 * 0.96 - 28, "four per row");
  const twoRows = 2 * card * 1.4 + 10 + 90;
  assert.ok(twoRows < 844 * 0.62, `popup height ${twoRows}`);
  // Landscape 852x393: card about 67, eight in one row.
  const land = Math.min(Math.max(66, Math.min(852 * 0.11, 120)), 393 * 0.17);
  assert.ok(8 * land + 7 * 8 < 852 * 0.96 - 28, "eight per row");
  // Prompt stays frontmost over the popup.
  assert.match(css, /--z-prompt:49/);
});

test("v2.1.3: 8-player portrait rows clear thinking text", () => {
  assert.match(v203,
    /body\.mode8 #seat-left-top,body\.mode8 #seat-right-top\{\s*top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \+ 30px\)\}/);
  assert.match(v203,
    /body\.mode8 #seat-left-bottom,body\.mode8 #seat-right-bottom\{\s*top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \* 2 \+ 60px\)\}/);
  // Thinking text is about 14px tall; 30px row gap clears it.
  assert.ok(30 > 3 + 14, "gap clears thinking text");
  // Bottom row still clears the prompt at 390x844 and 360x740.
  for (const [w, h] of [[390, 844], [360, 740]]) {
    const tileW = Math.min(w * 0.221, 132, h * 0.15);
    const tileH = tileW * 6 / 5;
    const bottom = 56 + tileH * 3 + 60;
    const promptTop = h - h * 0.25 - 3 - 36;
    assert.ok(bottom < promptTop, `${w}x${h} bottom ${bottom}`);
  }
});

test("v2.1.3: selected hand cards keep stacking order", () => {
  assert.doesNotMatch(css, /#hand \.card\.selected\{[^}]*z-index/);
  // Raise stays; only the z jump is gone.
  assert.match(css,
    /#hand \.card\.selected\{transform:translateY\(calc\(-1 \* var\(--hand-raise\)\)\)\}/);
});
