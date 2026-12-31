import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  SUITS, rankLabel, GENERALS, CARD_INFO, buildDeck, IDENTITIES,
  MONARCH_DRAFT_NAMES,
} from "../src/data.js";

const CARD_NAMES = [
  "Attack", "Dodge", "Peach", "Duel", "Burning Bridges", "Steal", "Negation",
  "Barbarian Invasion", "Raining Arrows", "Peach Garden", "Bumper Harvest",
  "Borrowed Sword", "Something from Nothing", "Lightning", "Acedia",
  "Zhuge Crossbow", "Yin-Yang Swords", "Blue Steel Sword", "Green Dragon Blade",
  "Serpent Spear", "Rock Cleaving Axe", "Sky Piercing Halberd", "Kirin Bow",
  "Frost Sword", "Eight Trigrams Formation", "Nio Shield", "Jue Ying", "Da Wan",
  "Red Hare", "Lightning Hoof", "Di Lu", "Zi Xing",
];

test("30 Standard generals, Wei 8 Shu 8 Wu 8 Qun 6", () => {
  assert.equal(GENERALS.length, 30);
  const counts = {};
  for (const g of GENERALS) counts[g.kingdom] = (counts[g.kingdom] || 0) + 1;
  assert.deepEqual(counts, { Wei: 8, Shu: 8, Wu: 8, Qun: 6 });
  const names = GENERALS.map((g) => g.name);
  for (const included of ["Yue Jin", "Xu Chu", "Lady Gan", "Hua Xiong",
    "Gongsun Zan", "Pan Feng"]) {
    assert.ok(names.includes(included), `${included} must be included`);
  }
  assert.ok(!names.includes("Yuan Shu"), "Yuan Shu is out");
  assert.ok(!names.includes("Zu Chu"), "Xu Chu spelling only");
  assert.equal(new Set(GENERALS.map((g) => g.id)).size, 30);
  const huaXiong = GENERALS.find((g) => g.name === "Hua Xiong");
  assert.equal(huaXiong.maxHp, 6);
  assert.equal(GENERALS.find((g) => g.name === "Sun Shangxiang").maxHp, 3);
  for (const g of GENERALS) {
    assert.ok(["Male", "Female"].includes(g.gender), g.name);
    assert.equal(g.art, `assets/generals/${g.id}.webp`, g.name);
    assert.ok(existsSync(new URL(`../${g.art}`, import.meta.url)), g.art);
    assert.ok(g.skills.length >= 1, g.name);
    for (const skill of g.skills) {
      assert.ok(skill.name && skill.text, `${g.name} skill text`);
      assert.ok(!skill.text.includes("\u2014"), "no em dashes");
    }
  }
  const monarchSkills = GENERALS.flatMap((g) => g.skills
    .filter((s) => s.monarch).map((s) => s.name));
  assert.deepEqual(monarchSkills.sort(),
    ["Deliverance", "Entourage", "Influencing"]);
});

test("CARD_INFO covers exactly the 32 contract names", () => {
  assert.deepEqual(Object.keys(CARD_INFO).sort(), [...CARD_NAMES].sort());
  for (const name of CARD_NAMES) {
    const info = CARD_INFO[name];
    assert.ok(["Basic", "Spell", "Equipment"].includes(info.type), name);
    assert.ok(info.text && !info.text.includes("\u2014"), name);
    assert.ok(!info.text.includes("Stratagem"), name);
    assert.ok(existsSync(new URL(`../${info.art}`, import.meta.url)), info.art);
  }
  assert.equal(CARD_INFO["Peach Garden"].art,
    "assets/cards/peach-garden.webp");
  assert.equal(CARD_INFO.Lightning.delayed, true);
  assert.equal(CARD_INFO.Acedia.delayed, true);
  assert.equal(CARD_INFO["Kirin Bow"].range, 5);
  assert.equal(CARD_INFO["Jue Ying"].mount, "+1");
  assert.equal(CARD_INFO["Red Hare"].mount, "-1");
  assert.equal(CARD_INFO["Nio Shield"].subtype, "Armor");
});

test("108 card deck with exact composition", () => {
  const deck = buildDeck();
  assert.equal(deck.length, 108);
  assert.equal(new Set(deck.map((c) => c.uid)).size, 108);
  const expected = {
    Attack: 30, Dodge: 15, Peach: 8, Duel: 3, "Burning Bridges": 6,
    Steal: 5, Negation: 4, "Barbarian Invasion": 3, "Raining Arrows": 1,
    "Peach Garden": 1, "Bumper Harvest": 2, "Borrowed Sword": 2,
    "Something from Nothing": 4, Lightning: 2, Acedia: 3,
    "Zhuge Crossbow": 2, "Yin-Yang Swords": 1, "Blue Steel Sword": 1,
    "Green Dragon Blade": 1, "Serpent Spear": 1, "Rock Cleaving Axe": 1,
    "Sky Piercing Halberd": 1, "Kirin Bow": 1, "Frost Sword": 1,
    "Eight Trigrams Formation": 2, "Nio Shield": 1, "Jue Ying": 1,
    "Da Wan": 1, "Red Hare": 1, "Lightning Hoof": 1, "Di Lu": 1, "Zi Xing": 1,
  };
  const counts = {};
  for (const card of deck) counts[card.name] = (counts[card.name] || 0) + 1;
  assert.deepEqual(counts, expected);
  const byType = {};
  for (const card of deck) byType[card.type] = (byType[card.type] || 0) + 1;
  assert.deepEqual(byType, { Basic: 53, Spell: 36, Equipment: 19 });
  for (const card of deck) {
    assert.ok(SUITS[card.suit], card.uid);
    assert.ok(card.rank >= 1 && card.rank <= 13, card.uid);
    assert.equal(card.art, CARD_INFO[card.name].art);
    assert.equal(card.type, CARD_INFO[card.name].type);
  }
  // Exact suit and rank spot checks from GAMECARDS.md.
  const has = (name, suit, rank) => deck.some(
    (c) => c.name === name && c.suit === suit && c.rank === rank);
  assert.ok(has("Negation", "diamond", 12), "EX Negation diamond Q");
  assert.ok(has("Lightning", "heart", 12), "EX Lightning heart Q");
  assert.ok(has("Frost Sword", "spade", 2), "EX Frost Sword spade 2");
  assert.ok(has("Nio Shield", "club", 2), "EX Nio Shield club 2");
  assert.ok(has("Peach Garden", "heart", 1));
  assert.ok(has("Raining Arrows", "heart", 1));
  assert.ok(has("Acedia", "heart", 6));
});

test("suits, ranks, identities, draft names", () => {
  assert.equal(SUITS.spade.red, false);
  assert.equal(SUITS.heart.red, true);
  assert.equal(SUITS.club.symbol, "♣");
  assert.equal(SUITS.diamond.symbol, "♦");
  assert.equal(rankLabel(1), "A");
  assert.equal(rankLabel(10), "10");
  assert.equal(rankLabel(11), "J");
  assert.equal(rankLabel(12), "Q");
  assert.equal(rankLabel(13), "K");
  assert.deepEqual(IDENTITIES[5],
    ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  assert.deepEqual(IDENTITIES[8],
    ["Monarch", "Minister", "Minister", "Rebel", "Rebel", "Rebel", "Rebel", "Turncoat"]);
  assert.deepEqual(MONARCH_DRAFT_NAMES, ["Cao Cao", "Liu Bei", "Sun Quan"]);
});
