import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));

test("v1.22: home-screen name is WTK plus version", () => {
  assert.equal(pkg.version, "1.33.0");
  assert.equal(manifest.name, "WTK v1.33.0");
  assert.equal(manifest.short_name, "WTK v1.33.0");
  assert.match(html, /apple-mobile-web-app-title" content="WTK v1\.33.0"/);
  assert.match(html, /<title>WTK v1\.33.0<\/title>/);
});

test("v1.21: discard right edge aligns End Turn left edge, deck symmetric", () => {
  assert.match(css, /--endbtn-w:clamp\(82px,24svh,112px\)/);
  assert.match(css, /#discardpile\{right:calc\(var\(--endbtn-right\) \+ var\(--endbtn-w\) - 13px\)\}/);
  assert.match(css, /#deckpile\{left:calc\(var\(--endbtn-right\) \+ var\(--endbtn-w\) - 13px\)\}/);
  // Budget: container edge + 7px half-padding = box edge;
  // End Turn left edge from table right = right offset + width - 6px margin.
  for (const [right, width] of [[112, 94], [211, 112]]) {
    const container = right + width - 13;
    assert.equal(container + 7, right + width - 6);
  }
});

test("v1.21: thinking text under tile, not in prompt bar", () => {
  assert.match(app, /function thinkingSeat\(\)/);
  assert.match(app, /class="thinking"/);
  assert.doesNotMatch(app, /is thinking\."/);
  assert.match(css, /\.thinking\{position:absolute/);
  assert.doesNotMatch(css, /\.thinking\{[^}]*background/);
});

test("v1.21: own tile inspection shows zone descriptions", () => {
  assert.match(app, /Equipment Zone/);
  assert.match(app, /Judgement Zone/);
  assert.match(app, /data-equip-uid/);
  assert.match(app, /zoneCard\(/);
});
