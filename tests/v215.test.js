import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

// The v2.1.5 block is the last word in the cascade.
const block = css.slice(css.indexOf("/* v2.1.5:"));
assert.ok(block.length > 0, "v2.1.5 block present");

test("v2.1.5: version stamps", () => {
  assert.equal(pkg.version, "3.2.3");
  assert.equal(manifest.name, "WTK v3.2.3");
  assert.equal(manifest.short_name, "WTK v3.2.3");
  assert.match(html, /WTK v3\.2.3/);
  assert.match(html, /Latest version: v3\.2.3/);
  assert.match(readme, /\*\*Current Version:\*\* v3\.2.3/);
  assert.match(sw, /sanguosha-v103/);
});

// Portrait geometry at 390x844, iPhone safe areas top 47,
// bottom 34. Panel is 25svh with a 1px top border; dock
// padding 2 top and 2 + safe-bottom below; tile width
// min(22.6vw, 99px, 12.35svh), tile height 6/5 of width;
// column gap 5.
function portraitRegion(width, height, safeBottom) {
  const dock = 0.25 * height;
  const content = dock - 1 - 2 - (2 + safeBottom);
  const tileW = Math.min(0.226 * width, 99, 0.1235 * height);
  const tileH = tileW * 6 / 5;
  return { dock, content, tileW, tileH, region: content - tileH - 5 };
}

test("v2.1.5: two skill buttons fit the portrait region", () => {
  const g = portraitRegion(390, 844, 34);
  assert.ok(Math.abs(g.dock - 211) < 0.01);
  assert.ok(Math.abs(g.region - 61.2) < 0.2, `region ${g.region}`);
  // Buttons still flex-share the fixed region rather than
  // sizing it from their minimum heights.
  assert.ok(28 + 5 + 28 <= g.region + 0.2);
  // Flex-shared height per button, gap 5.
  const btnH = (g.region - 5) / 2;
  assert.ok(btnH > 28 && btnH < 28.2, `button ${btnH}`);
  // Dynamic font: clamp(8px, 19cqh, 14px) of region height.
  const font = Math.min(14, Math.max(8, 0.19 * g.region));
  // Two label lines at line-height 1.05 plus 2px padding fit.
  assert.ok(2 * font * 1.05 + 2 <= btnH,
    `font ${font} in button ${btnH}`);
  assert.match(block, /#skillbtns \.skillbtn\{flex:1 1 0;min-height:0;max-height:38px;/);
  assert.match(block, /font-size:clamp\(8px,19cqh,14px\)/);
  assert.match(block, /#actions\{flex:1 1 0;min-height:0;overflow:hidden;\s*container-type:size/);
  assert.match(block, /#selfcol\{height:100%;min-height:0;overflow:hidden\}/);
});

test("v2.1.5: four skill buttons scroll inside the region", () => {
  const g = portraitRegion(390, 844, 34);
  // Each button flex-basis 42 percent of (region - 10px gaps).
  const basis = Math.max(24, Math.min(38, (g.region - 10) * 0.42));
  const total = 4 * basis + 3 * 5;
  assert.ok(total > g.region, "stack taller than region, scrolls");
  // Two full buttons fit the fold; the fade and scrollbar
  // mark the scroll. On a taller panel the third peeks.
  assert.ok(2 * basis + 5 < g.region, "two visible");
  const tall = portraitRegion(390, 932, 34);
  const tallBasis = Math.max(24, Math.min(38, (tall.region - 10) * 0.42));
  assert.ok(2 * tallBasis + 10 < tall.region, "third peeks when tall");
  assert.match(block,
    /#skillbtns:has\(>\.skillbtn:nth-child\(3\)\) \.skillbtn\{\s*flex:0 0 calc\(\(100% - 10px\) \* \.42\);/);
  assert.match(block, /#skillbtns\{flex:1 1 auto;min-height:0;height:100%;\s*overflow-y:auto/);
  assert.match(block, /mask-image:linear-gradient\(180deg,#000 calc\(100% - 14px\)/);
});

test("v2.1.5: prompt clears the panel at any prompt height", () => {
  // Dock height is pinned to --dock and children may shrink,
  // so content never pushes the panel up under the prompt,
  // which anchors its bottom edge to --dock + 3px and grows
  // upward as buttons wrap.
  assert.match(block, /#dockwrap\{height:var\(--dock\);min-height:0\}/);
  assert.match(block, /#dock\{min-height:0\}/);
  assert.match(block, /#handwrap\{min-height:0\}/);
  assert.match(css, /#promptbar\{left:8px;right:auto;transform:none;\s*bottom:calc\(var\(--dock\) \+ 3px\)/);
  // Raise headroom sits in hand-row padding outside the
  // card content box; it is not subtracted a second time.
  assert.match(block, /#hand \.card\{height:100%\}/);
  assert.doesNotMatch(block, /#hand \.card\{height:calc\(100% - 12px\)\}/);
});

test("v2.1.5: landscape skill stack scrolls without clipping", () => {
  assert.match(block, /#actions\{min-height:0;overscroll-behavior:contain\}/);
  assert.match(block, /#actions\{justify-content:safe center\}/);
  assert.match(css, /#actions\{flex:0 0 104px;overflow-y:auto;scrollbar-width:thin;container-type:inline-size\}/);
});
