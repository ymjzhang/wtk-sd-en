import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

// Regression tests for Jason's report: Zhen Ji with Yin-Yang Swords
// attacked Cao Cao and the opposite-gender trigger did not appear
// to fire. Gender data was correct and the engine branch existed,
// but a bot target resolved instantly with only a log line, so the
// activation was effectively invisible. These tests pin the
// trigger, both branches, and the activation log line the UI uses
// for the arrow and banner.

async function humanGame(seed, ask) {
  const game = new Game({
    playerCount: 5,
    humanSeat: 0,
    rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask,
    },
  });
  await game.setupGame();
  return game;
}

function setGeneral(game, seat, name) {
  const p = game.players[seat];
  p.general = GENERALS.find((g) => g.name === name);
  p.name = p.general.name;
  p.kingdom = p.general.kingdom;
  p.gender = p.general.gender;
  p.maxHp = p.general.maxHp + (p.role === "Monarch" ? 1 : 0);
  p.hp = p.maxHp;
  return p;
}

function clearZones(game) {
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null, plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.attackedThisTurn = false;
  }
  game.winner = null;
  game.logLines = [];
}

let counter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-yy-${counter++}`;
  game.players[seat].hand.push(card);
  return card;
}
function equipYinYang(game, seat) {
  const card = buildDeck().find((c) => c.name === "Yin-Yang Swords");
  card.uid = `${card.uid}-yy-${counter++}`;
  game.players[seat].equipment.weapon = card;
  return card;
}

test("gender data matches GENERALS.md for all 30 Standard generals", () => {
  const md = readFileSync(new URL("../docs/GENERALS.md", import.meta.url), "utf8");
  const standard = md.split("## Wind Pack")[0];
  const rows = [...standard.matchAll(
    /^### (.+?):.*\n- Kingdom: \w+ \| Gender: (Male|Female) \|/gm)];
  assert.equal(rows.length, 30, "30 Standard generals parsed");
  for (const [, name, gender] of rows) {
    const general = GENERALS.find((g) => g.name === name);
    assert.ok(general, `${name} in roster`);
    assert.equal(general.gender, gender, `${name} gender`);
  }
  assert.equal(GENERALS.length, 30);
  assert.ok(GENERALS.every((g) => g.gender === "Male" || g.gender === "Female"));
});

test("Zhen Ji with Yin-Yang Swords versus Cao Cao: bot target discards or attacker draws", async () => {
  const game = await humanGame(201, async () => ({}));
  clearZones(game);
  const zhenJi = setGeneral(game, 0, "Zhen Ji");
  const caoCao = setGeneral(game, 1, "Cao Cao");
  equipYinYang(game, 0);
  give(game, 0, "Attack", "spade");
  // Two cheap hand cards: the bot prefers discarding one.
  give(game, 1, "Dodge");
  give(game, 1, "Attack", "club");
  const action = game.legalActions(zhenJi).find((a) => a.asName === "Attack");
  await game.executeAction(zhenJi, action, [1], []);
  assert.ok(game.logLines.some((l) =>
    l === "Zhen Ji activates Yin-Yang Swords against Cao Cao."),
    "activation is logged for the UI arrow and banner");
  const discarded = game.logLines.some((l) =>
    l === "Cao Cao discards a hand card (Yin-Yang Swords).");
  const drew = game.logLines.some((l) =>
    l === "Zhen Ji draws a card (Yin-Yang Swords).");
  assert.ok(discarded !== drew, "exactly one branch resolves");
});

test("female attacker versus male human target: both branches offered and honored", async () => {
  for (const choice of ["discard", "draw"]) {
    let costCard;
    const prompts = [];
    const game = await humanGame(211, async (prompt) => {
      prompts.push(prompt);
      if (prompt.kind === "chooseOption") return { optionId: choice };
      if (prompt.kind === "chooseCards") return { cardUids: [costCard.uid] };
      return {};
    });
    clearZones(game);
    const zhenJi = setGeneral(game, 1, "Zhen Ji");
    const caoCao = setGeneral(game, 0, "Cao Cao");
    zhenJi.isHuman = false;
    caoCao.isHuman = true;
    equipYinYang(game, 1);
    costCard = give(game, 0, "Attack", "club");
    give(game, 0, "Dodge");
    const attack = buildDeck().find((c) => c.name === "Attack" && c.suit === "spade");
    const attackerHand = zhenJi.hand.length;
    const targetHand = caoCao.hand.length;
    await game.resolveAttack(zhenJi, caoCao, [attack]);
    const option = prompts.find((p) => p.kind === "chooseOption");
    assert.ok(option, "human target is prompted");
    assert.equal(option.skillName, "Yin-Yang Swords");
    assert.deepEqual(option.options.map((o) => o.id), ["discard", "draw"]);
    if (choice === "discard") {
      assert.equal(caoCao.hand.length, targetHand - 1,
        "discard branch removes one hand card");
      assert.equal(zhenJi.hand.length, attackerHand);
    } else {
      assert.equal(zhenJi.hand.length, attackerHand + 1,
        "draw branch gives the attacker a card");
    }
  }
});

test("male attacker versus female target triggers", async () => {
  const game = await humanGame(223, async () => ({}));
  clearZones(game);
  const caoCao = setGeneral(game, 0, "Cao Cao");
  const zhenJi = setGeneral(game, 1, "Zhen Ji");
  zhenJi.isHuman = false;
  equipYinYang(game, 0);
  give(game, 0, "Attack", "spade");
  give(game, 1, "Dodge");
  const action = game.legalActions(caoCao).find((a) => a.asName === "Attack");
  await game.executeAction(caoCao, action, [1], []);
  assert.ok(game.logLines.some((l) =>
    l === "Cao Cao activates Yin-Yang Swords against Zhen Ji."));
  assert.ok(game.logLines.some((l) => /Yin-Yang Swords\)\.$/.test(l)
    && !l.includes("activates")), "a branch resolves");
});

test("same-gender target does not trigger", async () => {
  const game = await humanGame(227, async () => ({}));
  clearZones(game);
  const zhenJi = setGeneral(game, 0, "Zhen Ji");
  const diaoChan = setGeneral(game, 1, "Diao Chan");
  diaoChan.isHuman = false;
  equipYinYang(game, 0);
  give(game, 0, "Attack", "spade");
  give(game, 1, "Dodge");
  const action = game.legalActions(zhenJi).find((a) => a.asName === "Attack");
  await game.executeAction(zhenJi, action, [1], []);
  assert.ok(!game.logLines.some((l) => l.includes("Yin-Yang Swords")),
    "no activation against a same-gender target");
});
