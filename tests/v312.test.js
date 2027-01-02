import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
test("v3.1.4 stamps and tuning", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.2.3");
  assert.match(read("sw.js"), /sanguosha-v103/);
  const ai = read("src/ai.js");
  assert.match(ai, /4-round grace at 6 players, 2-round/);
  assert.match(ai, /quietTurncoat/);
  const engine = read("src/engine.js");
  assert.equal((engine.match(/claimCauseCards\(/g) || []).length >= 4, true);
});
