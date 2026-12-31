import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const app = read("src/app.js");
const css = read("styles.css");
const html = read("index.html");

test("v3.1.6 stamps", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.1.6");
  assert.match(read("sw.js"), /sanguosha-v96/);
  assert.match(html, /WTK v3\.1\.6/);
  assert.match(read("README.md"), /\*\*Current Version:\*\* v3\.1\.6/);
});

test("active stack stage geometry overlaps exactly half a card", () => {
  // Portrait phone from the screenshot: 390px wide.
  const cardW = Math.min(0.223 * 390, 96);
  const stageW = cardW * 1.5;
  const firstX = 0;
  const secondX = cardW / 2;
  const overlap = firstX + cardW - secondX;
  assert.equal(Math.round(cardW * 100) / 100, 86.97);
  assert.ok(Math.abs(stageW - 130.455) < 0.001);
  assert.ok(Math.abs(secondX - 43.485) < 0.001);
  assert.equal(overlap / cardW, 0.5);
  // Stage centres in the full-width portrait row; responses wrap below.
  assert.ok(Math.abs((390 - stageW) / 2 - 129.7725) < 0.001);
  assert.match(app, /active-stack-stage/);
  assert.match(css, /\.active-stack-stage\{[^}]*width:calc\(var\(--stack-card-w\) \* 1\.5\)/);
  assert.match(css, /\.stack-index-0\{left:0\}/);
  assert.match(css, /\.stack-index-1\{[^}]*left:calc\(var\(--stack-card-w\) \/ 2\)/);
  assert.match(css, /@media \(orientation:portrait\)[\s\S]*?\.active-stack-group\{[^}]*flex:0 0 100%;order:-1;width:100%/);
});

test("stack cascade beats generic center-slot and count rules", () => {
  // ID plus four classes beats #played[data-count] .showcard and
  // the portrait first-child width; nested cards cannot inherit
  // the full-row flex basis or sibling margins.
  assert.match(css, /#played \.center-slot\.active-stack-group \.active-stack-card\{[^}]*position:absolute;[^}]*flex:none;[^}]*margin:0\}/);
  assert.match(css, /#played \.center-slot\.active-stack-group \.active-stack-card \.showcard\{[^}]*width:var\(--stack-card-w\)\}/);
});

test("stack label shows full player as card under the stage", () => {
  assert.match(app, /playedby active-stack-label/);
  assert.match(css, /\.active-stack-label\{[^}]*width:calc\(var\(--stack-card-w\) \* 1\.5\);[^}]*max-width:calc\(var\(--stack-card-w\) \* 1\.5\);[^}]*white-space:normal;overflow:visible;text-overflow:clip/);
  assert.match(app, /index === 0 \? "Raining Arrows" : null/);
  assert.match(app, /serpentStack \? \(index === 0 \? "Attack"/);
  assert.match(app, /stackAs \? " as " \+ stackAs/);
});
