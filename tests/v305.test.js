import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

// v3.0.7 Jason ruling: total substitution. Heavenly Scent
// and Da Qiao Deflection replace the target entirely.

async function makeGame({ human = true, seed = 7 } = {}) {
  const prompts = [];
  const game = new Game({
    expansion: true, playerCount: 5, humanSeat: 0,
    allBots: !human, rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async (prompt) => {
        prompts.push(prompt);
        const answers = game._answers || {};
        const custom = answers[prompt.kind];
        if (typeof custom === "function") return custom(prompt);
        switch (prompt.kind) {
          case "yesNo": {
            const rule = answers.yesNo;
            if (typeof rule === "function") return { yes: !!rule(prompt) };
            if (rule && prompt.skillName in rule) {
              return { yes: !!rule[prompt.skillName] };
            }
            return { yes: true };
          }
          case "chooseCards":
            return { cardUids: prompt.cardUids.slice(0, prompt.min) };
          case "chooseTarget":
            return { target: answers.target ?? prompt.targetSeats[0] };
          case "chooseTargets":
            return { targets: prompt.targetSeats.slice(0, prompt.max) };
          case "chooseOption":
            return { optionId: prompt.botOptionId };
          case "respond":
            return { cardUids: [] };
          case "playAction":
            return { endTurn: true };
          case "takeCard":
            return { zone: "hand", index: 0 };
          default:
            return {};
        }
      },
    },
  });
  game._answers = {};
  game._prompts = prompts;
  await game.setupGame();
  return game;
}
function setGeneral(game, seat, name) {
  const p = game.players[seat];
  p.general = ALL_GENERALS.find((g) => g.name === name);
  assert.ok(p.general, name);
  p.name = p.general.displayName || p.general.name;
  p.kingdom = p.general.kingdom;
  p.gender = p.general.gender;
  p.maxHp = p.general.maxHp + (p.role === "Monarch" ? 1 : 0);
  p.hp = p.maxHp;
  p.skillsLost = false;
  p.lostSkills = [];
  p.gainedSkills = [];
  p.limitedUsed = {};
  p.awakened = {};
  return p;
}
function setRoles(game, roles) {
  roles.forEach((role, seat) => {
    game.players[seat].role = role;
    game.players[seat].roleRevealed = role === "Monarch";
  });
}
function clearZones(game) {
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.chained = false;
    p.flipped = false;
    p.markers = { Scar: [], Farmland: [] };
    p.handLimitOverride = null;
    p.hp = p.maxHp;
  }
  game.winner = null;
  game.discardPile = [];
  game.farmQueue = [];
  game._prompts.length = 0;
  game.logLines = [];
}
let counter = 0;
function makeCard(name, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === name
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, `${name} ${suit || ""} ${rank || ""}`);
  card.uid = `${card.uid}-v305-${counter++}`;
  return card;
}
function give(game, seat, name, suit, rank) {
  const card = makeCard(name, suit, rank);
  game.players[seat].hand.push(card);
  return card;
}
function equip(game, seat, name) {
  const card = makeCard(name);
  const slot = card.subtype === "Weapon" ? "weapon"
    : card.subtype === "Armor" ? "armor"
      : card.mount === "+1" ? "plusMount" : "minusMount";
  game.players[seat].equipment[slot] = card;
  return card;
}
const logIndex = (game, re) =>
  game.logLines.findIndex((line) => re.test(line));

test("Heavenly Scent: Fearsome Blade duels substitute, Xiao Qiao out", async () => {
  const game = await makeGame({ seed: 7 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhu = setGeneral(game, 0, "Zhu Rong");
  const xiao = setGeneral(game, 1, "Xiao Qiao");
  const sub = setGeneral(game, 2, "Zhang Fei");
  setGeneral(game, 3, "Guan Yu");
  setGeneral(game, 4, "Ma Chao");
  xiao.isHuman = true;
  const attack = give(game, 0, "Attack", "spade", 7);
  give(game, 0, "Attack", "diamond", 13);
  const heart = give(game, 1, "Dodge", "heart", 2);
  give(game, 2, "Peach", "heart", 3);
  const kirin = equip(game, 2, "Kirin Bow");
  game.currentSeat = 0;
  game._answers = { target: 2, takeCard: () => ({ zone: "equipment", cardUid: kirin.uid }) };
  await game.resolveAttack(zhu, xiao, [attack]);
  assert.equal(xiao.hp, xiao.maxHp);
  assert.equal(sub.hp, sub.maxHp - 1);
  assert.ok(logIndex(game, /Points Duels Zhang Fei \(Fearsome Blade\)/) >= 0,
    game.logLines.join(" | "));
  assert.equal(sub.equipment.weapon, null,
    "duel win takes substitute equipment: " + game.logLines.join(" | "));
  assert.ok(!xiao.hand.some((c) => c.uid === heart.uid), "cost paid");
});

test("Heavenly Scent: Axe moves substitute equipment", async () => {
  const game = await makeGame({ seed: 11 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const pan = setGeneral(game, 0, "Pan Feng");
  const xiao = setGeneral(game, 1, "Xiao Qiao");
  const sub = setGeneral(game, 2, "Zhang Fei");
  xiao.isHuman = true;
  const attack = give(game, 0, "Attack", "spade", 7);
  give(game, 1, "Dodge", "heart", 2);
  equip(game, 1, "Red Hare");
  equip(game, 2, "Kirin Bow");
  game.currentSeat = 0;
  game._answers = { target: 2 };
  await game.resolveAttack(pan, xiao, [attack]);
  assert.equal(xiao.hp, xiao.maxHp);
  assert.equal(sub.hp, sub.maxHp - 1);
  assert.equal(sub.equipment.weapon, null, "Axe keys on substitute");
  assert.ok(xiao.equipment.minusMount, "Xiao Qiao equipment untouched");
});

test("Heavenly Scent: target triggers belong to substitute", async () => {
  const game = await makeGame({ seed: 13 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const xiao = setGeneral(game, 1, "Xiao Qiao");
  const guo = setGeneral(game, 2, "Guo Jia");
  xiao.isHuman = true;
  const attack = give(game, 0, "Attack", "spade", 7);
  give(game, 1, "Dodge", "heart", 2);
  game.currentSeat = 0;
  game._answers = { target: 2 };
  await game.resolveAttack(attacker, xiao, [attack]);
  assert.equal(guo.hp, guo.maxHp - 1);
  assert.ok(logIndex(game, /Legacy/) >= 0, "substitute Legacy fires");
  assert.equal(xiao.hp, xiao.maxHp);
});

test("Deflection: substitute faces Relish and Guding hand count", async () => {
  const game = await makeGame({ seed: 17 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const da = setGeneral(game, 1, "Da Qiao");
  const liu = setGeneral(game, 2, "Liu Shan");
  da.isHuman = true;
  equip(game, 0, "Guding Blade");
  const attack = give(game, 0, "Attack", "spade", 7);
  attacker.hand = attacker.hand.filter((c) => c.uid !== attack.uid);
  give(game, 1, "Attack", "club", 8);
  game.currentSeat = 0;
  game._answers = { target: 2 };
  await game.resolveAttack(attacker, da, [attack]);
  assert.equal(da.hp, da.maxHp);
  assert.equal(liu.hp, liu.maxHp, "Relish blocks, no Basic to pay");
  assert.ok(logIndex(game, /no effect on Liu Shan \(Relish\)/) >= 0);

  clearZones(game);
  const attacker2 = setGeneral(game, 0, "Zhang Fei");
  const da2 = setGeneral(game, 1, "Da Qiao");
  const sub = setGeneral(game, 2, "Guan Yu");
  da2.isHuman = true;
  equip(game, 0, "Guding Blade");
  const attack2 = give(game, 0, "Attack", "spade", 7);
  give(game, 1, "Attack", "club", 8);
  give(game, 1, "Dodge", "diamond", 2);
  game.currentSeat = 0;
  game._answers = { target: 2 };
  await game.resolveAttack(attacker2, da2, [attack2]);
  assert.equal(sub.hp, sub.maxHp - 2,
    "Guding reads substitute empty hand, not Da Qiao hand");
  assert.equal(da2.hp, da2.maxHp);
});

test("Deflection: decline at target step pays no cost", async () => {
  const game = await makeGame({ seed: 19 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const da = setGeneral(game, 1, "Da Qiao");
  setGeneral(game, 2, "Guan Yu");
  da.isHuman = true;
  const attack = give(game, 0, "Attack", "spade", 7);
  const cost = give(game, 1, "Attack", "club", 8);
  game.currentSeat = 0;
  game._answers = {
    chooseTarget: () => ({ decline: true }),
  };
  await game.resolveAttack(attacker, da, [attack]);
  assert.ok(da.hand.some((c) => c.uid === cost.uid), "cost kept");
  assert.equal(da.hp, da.maxHp - 1, "Attack stays on Da Qiao");
});

test("Deflection: substitute armor and Dodge resolve, Captivating unchanged", async () => {
  const game = await makeGame({ seed: 23 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const da = setGeneral(game, 1, "Da Qiao");
  const sub = setGeneral(game, 2, "Guan Yu");
  da.isHuman = true;
  const attack = give(game, 0, "Attack", "club", 7);
  give(game, 1, "Attack", "spade", 8);
  equip(game, 2, "Nio Shield");
  game.currentSeat = 0;
  game._answers = { target: 2 };
  await game.resolveAttack(attacker, da, [attack]);
  assert.equal(sub.hp, sub.maxHp, "substitute Nio Shield blocks black");
  assert.equal(da.hp, da.maxHp);
  const diamond = give(game, 1, "Dodge", "diamond", 2);
  const action = game.legalActions(da)
    .find((a) => a.cardUid === diamond.uid && a.asName === "Acedia");
  assert.ok(action, "Captivating conversion still offered");
  assert.equal(action.skillName, "Captivating");
});

test("v3.0.7 docs: total substitution stated, Captivating separate", () => {
  const generals = readFileSync(new URL("../docs/GENERALS.md", import.meta.url), "utf8");
  const rulebook = readFileSync(new URL("../docs/RULEBOOK.md", import.meta.url), "utf8");
  const data = readFileSync(new URL("../src/data.js", import.meta.url), "utf8");
  assert.match(generals, /total substitution/i);
  assert.match(rulebook, /total substitution/i);
  assert.match(generals, /substitute replaces her entirely/);
  assert.match(rulebook, /substitute replaces Da Qiao entirely/);
  // v3.1.0: data skill text states the mechanic only, rulings
  // live in the docs above.
  assert.match(data, /Heavenly Scent.*total substitution/);
  assert.match(data, /Deflection.*redirect that Attack/);
  assert.match(data, /Captivating.*diamond/);
});
