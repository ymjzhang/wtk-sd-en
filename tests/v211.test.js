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
  assert.equal(pkg.version, "2.1.4");
  assert.equal(manifest.name, "WTK v2.1.4");
  assert.equal(manifest.short_name, "WTK v2.1.4");
  assert.match(html, /WTK v2\.1\.4/);
  assert.match(html, /Latest version: v2\.1\.4/);
  assert.match(readme, /\*\*Current Version:\*\* v2\.1\.4/);
  assert.match(sw, /sanguosha-v78/);
});

test("v2.1.3: go-easy-on-Monarch window restored to three rounds", () => {
  const shift = ai.split("function earlyRebelShift")[1].split("function hostileValue")[0];
  assert.match(shift, /game\.turnCount >= game\.playerCount \* 3/);
  assert.doesNotMatch(shift, /playerCount \* 2/);
  assert.match(ai, /Rebels spend the first three rounds/);
});

test("v2.1.3: role character badge sheet filed for future use", () => {
  const path = new URL("../assets/roles/role-character-badges.webp", import.meta.url);
  assert.ok(existsSync(path));
  assert.ok(statSync(path).size > 100000);
  // Future use only: not in the offline cache list, no UI reference.
  assert.doesNotMatch(sw, /role-character-badges/);
  assert.match(changes, /role-character-badges\.webp/);
});
