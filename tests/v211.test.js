import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const ai = readFileSync(new URL("../src/ai.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const changes = readFileSync(
  new URL("../docs/CHANGES.md", import.meta.url), "utf8");

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "3.1.6");
  assert.equal(manifest.name, "WTK v3.1.6");
  assert.equal(manifest.short_name, "WTK v3.1.6");
  assert.match(html, /WTK v3\.1\.6/);
  assert.match(html, /Latest version: v3\.1\.6/);
  assert.match(readme, /\*\*Current Version:\*\* v3\.1\.6/);
  assert.match(sw, /sanguosha-v96/);
});

test("v2.1.3: grace window is mode-scoped", () => {
  const shift = ai.split("function earlyRebelShift")[1].split("function hostileValue")[0];
  assert.match(shift, /graceRounds = game\.playerCount === 8 \? 2 : 4/);
  
  assert.match(ai, /4-round grace at 6 players, 2-round/);
});

test("v2.1.3: role character badge sheet filed for future use", () => {
  const path = new URL("../assets/roles/role-character-badges.webp", import.meta.url);
  assert.ok(existsSync(path));
  assert.ok(statSync(path).size > 100000);
  // Future use only: not in the offline cache list, no UI reference.
  assert.doesNotMatch(sw, /role-character-badges/);
  assert.match(changes, /role-character-badges\.webp/);
});
