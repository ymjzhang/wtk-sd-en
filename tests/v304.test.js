import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

// v3.0.4 Jason rulings: damage trigger order checkpoints,
// source triggers after a kill, Association Second Wind, and
// collapsed optional yes/no then selection prompts.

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
  card.uid = `${card.uid}-v304-${counter++}`;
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

test("checkpoint 6 source before checkpoint 7 target: Frenzied Bone before Legacy", async () => {
  const game = await makeGame({ human: false, seed: 11 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const wei = setGeneral(game, 0, "Wei Yan");
  const guo = setGeneral(game, 1, "Guo Jia");
  setGeneral(game, 2, "Sun Quan");
  wei.hp = wei.maxHp - 1;
  game.currentSeat = 0;
  await game.dealDamage(guo, 1, wei, { cardName: "Attack" });
  const frenzied = logIndex(game, /Frenzied Bone/);
  const legacy = logIndex(game, /Legacy/);
  assert.ok(frenzied >= 0 && legacy > frenzied,
    `source ${frenzied} before target ${legacy}: ${game.logLines.join(" | ")}`);
});

test("Triumphant source benefit before Retaliation family target trigger", async () => {
  const game = await makeGame({ human: false, seed: 13 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const hua = setGeneral(game, 1, "Hua Xiong");
  setGeneral(game, 2, "Sun Quan");
  give(game, 0, "Attack", "heart", 10);
  game.currentSeat = 0;
  const attack = attacker.hand[0];
  const action = game.legalActions(attacker)
    .find((a) => a.cardUid === attack.uid);
  await game.executeAction(attacker, action, [1], []);
  assert.equal(hua.hp, hua.maxHp - 1);
  assert.ok(logIndex(game, /Triumphant/) >= 0);
  assert.equal(attacker.hand.length, 1, "attacker draws at full HP");
});

test("source triggers fire after a kill, target triggers skipped", async () => {
  const game = await makeGame({ human: false, seed: 17 });
  clearZones(game);
  setRoles(game, ["Rebel", "Rebel", "Monarch", "Minister", "Turncoat"]);
  const wei = setGeneral(game, 0, "Wei Yan");
  const guo = setGeneral(game, 1, "Guo Jia");
  setGeneral(game, 2, "Sun Quan");
  wei.hp = wei.maxHp - 1;
  guo.hp = 1;
  game.currentSeat = 0;
  await game.dealDamage(guo, 1, wei, { cardName: "Attack" });
  assert.equal(guo.alive, false);
  assert.equal(wei.hp, wei.maxHp, "Frenzied Bone heals after the kill");
  assert.ok(!game.logLines.some((l) => /Legacy/.test(l)),
    "dead target Legacy skipped");
});

test("Triumphant draws after lethal red Attack on Hua Xiong", async () => {
  const game = await makeGame({ human: false, seed: 19 });
  clearZones(game);
  setRoles(game, ["Rebel", "Rebel", "Monarch", "Minister", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const hua = setGeneral(game, 1, "Hua Xiong");
  setGeneral(game, 2, "Sun Quan");
  hua.hp = 1;
  give(game, 0, "Attack", "heart", 10);
  game.currentSeat = 0;
  const action = game.legalActions(attacker)
    .find((a) => a.asName === "Attack");
  await game.executeAction(attacker, action, [1], []);
  assert.equal(hua.alive, false);
  assert.ok(logIndex(game, /Triumphant/) >= 0,
    "source benefit fires after kill");
  assert.ok(attacker.hand.length >= 1);
});

test("same-checkpoint seating order: Lament owner before target owner", async () => {
  const game = await makeGame({ seed: 23 });
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  const cai = setGeneral(game, 0, "Cai Wenji");
  const attacker = setGeneral(game, 1, "Zhang Fei");
  const guo = setGeneral(game, 2, "Guo Jia");
  give(game, 0, "Dodge", "diamond", 2);
  give(game, 1, "Attack", "spade", 7);
  game.currentSeat = 0;
  game.deck.push(makeCard("Peach", "heart", 3));
  const action = game.legalActions(attacker)
    .find((a) => a.asName === "Attack");
  await game.executeAction(attacker, action, [2], []);
  const lament = logIndex(game, /Lament/);
  const legacy = logIndex(game, /Legacy/);
  assert.ok(lament >= 0 && legacy > lament,
    `Cai seat 0 before Guo seat 2: ${game.logLines.join(" | ")}`);
  assert.ok(cai.alive);
});

test("Association: Lu Xun draws Second Wind, then receives other hand, cost predates draw", async () => {
  const game = await makeGame({ human: false, seed: 29 });
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  const luSu = setGeneral(game, 0, "Lu Su");
  const luXun = setGeneral(game, 1, "Lu Xun");
  const other = setGeneral(game, 2, "Sun Quan");
  setGeneral(game, 3, "Zhang Fei");
  setGeneral(game, 4, "Guan Yu");
  give(game, 0, "Dodge", "diamond", 2);
  give(game, 0, "Dodge", "diamond", 3);
  give(game, 1, "Attack", "spade", 7);
  give(game, 1, "Attack", "spade", 8);
  // Lu Xun 2, other 0: X = 2, Lu Su discards both. Lu Xun loses
  // his hand, draws Second Wind, receives the empty hand: 1.
  game.currentSeat = 0;
  const action = game.legalActions(luSu)
    .find((a) => a.skillName === "Association");
  assert.ok(action);
  await game.executeAction(luSu, action, [1, 2], []);
  assert.equal(luSu.hand.length, 0, "cost X=2 from pre-swap counts");
  assert.equal(luXun.hand.length, 1, "Second Wind card only");
  assert.equal(other.hand.length, 2, "receives Lu Xun original hand");
  assert.ok(logIndex(game, /Second Wind/) >= 0);
});

test("Association: Lu Xun nonempty receives nonempty, empty Lu Xun draws nothing", async () => {
  const game = await makeGame({ human: false, seed: 31 });
  clearZones(game);
  setRoles(game, ["Minister", "Rebel", "Monarch", "Rebel", "Turncoat"]);
  const luSu = setGeneral(game, 0, "Lu Su");
  const luXun = setGeneral(game, 1, "Lu Xun");
  const other = setGeneral(game, 2, "Sun Quan");
  give(game, 0, "Dodge", "diamond", 2);
  give(game, 1, "Attack", "spade", 7);
  give(game, 2, "Peach", "heart", 3);
  give(game, 2, "Peach", "heart", 4);
  game.currentSeat = 0;
  let action = game.legalActions(luSu)
    .find((a) => a.skillName === "Association");
  await game.executeAction(luSu, action, [1, 2], []);
  assert.equal(luSu.hand.length, 0, "X = |1-2| = 1");
  assert.equal(luXun.hand.length, 3, "2 received plus Second Wind");
  assert.equal(other.hand.length, 1);

  clearZones(game);
  const luSu2 = setGeneral(game, 0, "Lu Su");
  const luXun2 = setGeneral(game, 1, "Lu Xun");
  const other2 = setGeneral(game, 2, "Sun Quan");
  give(game, 0, "Dodge", "diamond", 2);
  give(game, 0, "Dodge", "diamond", 3);
  give(game, 2, "Peach", "heart", 3);
  give(game, 2, "Peach", "heart", 4);
  game.currentSeat = 0;
  action = game.legalActions(luSu2)
    .find((a) => a.skillName === "Association");
  await game.executeAction(luSu2, action, [2, 1], []);
  assert.equal(luXun2.hand.length, 2, "empty hand loses nothing");
  assert.equal(other2.hand.length, 0);
  assert.ok(!game.logLines.some((l) => /Second Wind/.test(l)));
});

test("Flame Tactic cost is one select Confirm Decline prompt", async () => {
  const game = await makeGame({ seed: 37 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const caster = setGeneral(game, 0, "Zhang Fei");
  const target = setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Sun Quan");
  const flame = give(game, 0, "Flame Tactic", "heart", 2);
  give(game, 0, "Attack", "heart", 10);
  give(game, 1, "Dodge", "heart", 2);
  game.currentSeat = 0;
  game._answers = {
    chooseCards: (prompt) => {
      if (prompt.skillName === "Flame Tactic"
        && /Discard a heart/.test(prompt.title)) {
        assert.equal(prompt.allowDecline, true);
        return { decline: true };
      }
      return { cardUids: [prompt.cardUids[0]] };
    },
  };
  const action = game.legalActions(caster)
    .find((a) => a.cardUid === flame.uid);
  await game.executeAction(caster, action, [1], []);
  assert.equal(target.hp, target.maxHp, "declined cost, no damage");
  assert.ok(!game._prompts.some((p) => p.kind === "yesNo"
    && p.skillName === "Flame Tactic"), "no yes gate");
  assert.equal(caster.hand.length, 1, "matching card kept");
});

test("Green Dragon Blade is one Attack select Confirm Decline prompt", async () => {
  const game = await makeGame({ seed: 41 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const target = setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Sun Quan");
  equip(game, 0, "Green Dragon Blade");
  give(game, 0, "Attack", "spade", 7);
  give(game, 0, "Attack", "club", 8);
  give(game, 1, "Dodge", "diamond", 2);
  game.currentSeat = 0;
  let respondCount = 0;
  game._answers = {
    respond: (prompt) => {
      respondCount += 1;
      if (prompt.skillName === "Green Dragon Blade") {
        assert.match(prompt.promptText, /Decline/);
        return { cardUids: [] };
      }
      return { cardUids: [] };
    },
  };
  const action = game.legalActions(attacker)
    .find((a) => a.asName === "Attack");
  await game.executeAction(attacker, action, [1], []);
  assert.ok(game._prompts.some((p) => p.kind === "respond"
    && p.skillName === "Green Dragon Blade"));
  assert.ok(!game._prompts.some((p) => p.kind === "yesNo"
    && p.skillName === "Green Dragon Blade"), "no yes gate");
  assert.equal(target.hp, target.maxHp, "dodged, follow-up declined");
  assert.ok(respondCount >= 1);
});

test("optional selection decline paths pay nothing", async () => {
  const game = await makeGame({ seed: 43 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Ma Chao");
  const daQiao = setGeneral(game, 1, "Da Qiao");
  setGeneral(game, 2, "Sun Quan");
  const cost = give(game, 1, "Attack", "spade", 7);
  give(game, 0, "Attack", "club", 8);
  game.currentSeat = 0;
  game._answers = {
    chooseCards: (prompt) => {
      assert.equal(prompt.allowDecline, true);
      return { decline: true };
    },
  };
  daQiao.isHuman = true;
  const attack = attacker.hand[0];
  await game.resolveAttack(attacker, daQiao, [attack]);
  assert.ok(daQiao.hand.some((c) => c.uid === cost.uid),
    "Deflection declined, cost kept");
  assert.equal(daQiao.hp, daQiao.maxHp - 1, "Attack lands on Da Qiao");
  assert.ok(!game._prompts.some((p) => p.kind === "yesNo"
    && p.skillName === "Deflection"));
});

test("v3.0.4 UI wiring: Decline buttons on selection prompts", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const engine = readFileSync(new URL("../src/engine.js", import.meta.url), "utf8");
  assert.match(app, /allowDecline/);
  assert.match(app, /modaldecline/);
  assert.match(app, /sgdecline/);
  assert.match(engine, /optionalChooseCards/);
  assert.match(engine, /optionalChooseTarget/);
  assert.match(engine, /optionalChooseOption/);
  assert.match(engine, /optionalTakeCard/);
  assert.match(engine, /Checkpoint 6/);
  assert.match(engine, /Checkpoint 7/);
  // Preparation no-selection skills keep Yes/No.
  assert.match(engine, /yesNo\(p, "Goddess of Luo River"/);
  assert.match(engine, /yesNo\(p, "Divine Wisdom"/);
});
