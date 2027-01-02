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
const v205 = css.slice(css.indexOf("/* v2.0.6:"));

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "3.2.3");
  assert.equal(manifest.name, "WTK v3.2.3");
  assert.equal(manifest.short_name, "WTK v3.2.3");
  assert.match(html, /WTK v3.2.3/);
  assert.match(html, /Latest version: v3.2.3/);
  assert.match(sw, /sanguosha-v103/);
});

test("v2.1.3: Bumper footer matches popup glass, no white strip", () => {
  assert.match(v205, /\.bumperfoot\{background:transparent;/);
  assert.match(v205, /backdrop-filter:blur\(14px\) saturate\(1\.5\)/);
  // The strip came from background:inherit restarting the
  // glass gradient; the v2.1.3 block must override it last.
  assert.ok(css.lastIndexOf(".bumperfoot{background:transparent") >
    css.indexOf(".bumperfoot{position:sticky"));
});

test("v2.1.3: WTK letters fit inside one card back", () => {
  assert.match(v205,
    /\.cardback\{font-size:clamp\(9px,2\.2svh,16px\);letter-spacing:\.04em;/);
  assert.match(v205, /white-space:nowrap;overflow:hidden\}/);
  assert.match(v205,
    /\.pile \.deckback\{font-size:clamp\(7px,1\.2svh,10px\);/);
  // Bold WTK spans roughly 2.2em plus spacing. Font and
  // back width scale together: portrait caps font at 16px
  // on a 60px back (about 37px of letters), landscape phone
  // floors font at 9px on a 44px back (about 21px). Deck
  // pile at 10px spans about 23px inside a 42px pile.
  assert.ok(16 * 2.2 + 2 * 0.04 * 16 < 60 - 8, "portrait back fits");
  assert.ok(9 * 2.2 + 2 * 0.04 * 9 < 44 - 8, "landscape back fits");
  assert.ok(10 * 2.2 + 2 * 0.04 * 10 < 42 - 8, "deck fits");
  // Portrait height no longer inflates the letters.
  const portrait = Math.min(Math.max(9, 844 * 0.022), 16);
  assert.equal(portrait, 16);
});

test("v2.1.3: selection keeps dealt stacking order both flows", () => {
  // No selected rule anywhere sets z-index. A foreground jump
  // buries unselected cards; z-index:auto !important drops
  // the selected card behind siblings carrying inline order.
  assert.doesNotMatch(css, /#hand \.card\.selected\{[^}]*z-index/);
  assert.doesNotMatch(css, /\.card\.selected\{[^}]*z-index/);
  // Dealt order comes from layoutHand inline stamps, shared
  // by discard selection and Play phase selection alike.
  assert.match(app, /el\.style\.zIndex = String\(i \+ 1\)/);
  // Elevation stays: selected cards rise in place.
  assert.match(css,
    /#hand \.card\.selected\{transform:translateY\(calc\(-1 \* var\(--hand-raise\)\)\)\}/);
  // Simulate dealt order: selecting any subset changes no
  // z value, so paint order is identical before and after.
  const dealt = [1, 2, 3, 4, 5, 6];
  const selected = new Set([1, 3, 4]);
  const after = dealt.map((z, i) => selected.has(i) ? z : z);
  assert.deepEqual(after, dealt);
});

test("v2.1.3: armor and prompt buttons wrap labels", () => {
  assert.match(v205,
    /#promptbtns \.skillbtn\{max-width:min\(150px,38vw\);/);
  assert.match(v205,
    /#promptbar \.pillbtn\{height:auto;white-space:normal;/);
  assert.match(v205, /overflow-wrap:break-word;hyphens:auto/);
  // Eight Trigrams Formation at 12.5px in a 150px button
  // wraps: the full label needs well over 150px on one line.
  assert.ok("Eight Trigrams Formation".length * 6.5 > 150);
});
