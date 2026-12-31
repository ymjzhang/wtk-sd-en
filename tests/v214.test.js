import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildDeck, CARD_INFO, ALL_CARD_INFO } from "../src/data.js";
import { cardLabel } from "../src/engine.js";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

// Extract the shipped parser so the test runs the real code,
// not a copy that can drift from it.
function shippedParser() {
  const start = app.indexOf("function parseCardLabel(text) {");
  const end = app.indexOf("function playedCardFor", start);
  assert.ok(start >= 0 && end > start, "parseCardLabel found");
  const CARD_NAMES_BY_LENGTH = Object.keys(ALL_CARD_INFO)
    .sort((a, b) => b.length - a.length);
  const SUIT_BY_SYMBOL = { "♠": "spade", "♥": "heart",
    "♣": "club", "♦": "diamond" };
  return new Function("CARD_NAMES_BY_LENGTH", "SUIT_BY_SYMBOL",
    "CARD_INFO", "ALL_CARD_INFO",
    app.slice(start, end) + "\nreturn parseCardLabel;")(
    CARD_NAMES_BY_LENGTH, SUIT_BY_SYMBOL, CARD_INFO, ALL_CARD_INFO);
}

test("v2.1.5: version stamps", () => {
  assert.equal(pkg.version, "3.1.6");
  assert.equal(manifest.name, "WTK v3.1.6");
  assert.equal(manifest.short_name, "WTK v3.1.6");
  assert.match(html, /WTK v3\.1\.6/);
  assert.match(html, /Latest version: v3\.1\.6/);
  assert.match(readme, /\*\*Current Version:\*\* v3\.1\.6/);
  assert.match(sw, /sanguosha-v96/);
});

test("v2.1.5: Lightning judgement Jue Ying renders spade 5", () => {
  const parse = shippedParser();
  const card = parse("Jue Ying (+1 Mount) ♠5");
  assert.equal(card.name, "Jue Ying");
  assert.equal(card.suit, "spade");
  assert.equal(card.rank, 5);
  assert.equal(card.mount, "+1");
  // The face renderer prints the parsed rank, no fallback.
  assert.match(app, /esc\(rankLabel\(card\.rank\)\)/);
  assert.doesNotMatch(app, /suit: "spade", rank: 1/);
});

test("v2.1.5: all 108 deck cards round-trip label to face data", () => {
  const parse = shippedParser();
  const deck = buildDeck();
  assert.equal(deck.length, 108);
  for (const card of deck) {
    const parsed = parse(cardLabel(card));
    assert.ok(parsed, cardLabel(card));
    assert.equal(parsed.name, card.name, cardLabel(card));
    assert.equal(parsed.suit, card.suit, cardLabel(card));
    assert.equal(parsed.rank, card.rank, cardLabel(card));
    assert.equal(parsed.mount, card.mount, cardLabel(card));
    assert.equal(parsed.type, card.type, cardLabel(card));
  }
  // Unknown tails never invent a suit or rank.
  assert.equal(parse("Jue Ying (+1 Mount) banana"), null);
  const bare = parse("Lightning");
  assert.equal(bare.suit, null);
  assert.equal(bare.rank, null);
});

test("v2.1.5: phase text wraps in full, never ellipsis", () => {
  const phaseRules = css.match(/#phase\{[^}]*\}/g) || [];
  assert.ok(phaseRules.length >= 2);
  for (const rule of phaseRules) {
    assert.doesNotMatch(rule, /text-overflow:ellipsis/);
    assert.doesNotMatch(rule, /white-space:nowrap/);
  }
  assert.match(css, /#phase\{top:calc\(env\(safe-area-inset-top\) \+ 8px\);\s*max-width:calc\(100vw - 186px\);font-size:13px;\s*white-space:normal;overflow:visible;text-overflow:clip\}/);
});
