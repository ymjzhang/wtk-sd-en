import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";
import { turncoatMinisterShift, decideYesNo } from "../src/ai.js";

// v3.0.6: Feathered Fan prompt, silent Negation, Turncoat
// experiment B, and the audit fix batch.

async function makeGame({ human = true, seed = 7, playerCount = 5 } = {}) {
  const prompts = [];
  const game = new Game({
    expansion: true, playerCount, humanSeat: 0,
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
  game.pendingEquipmentTriggers = [];
  game._prompts.length = 0;
  game.logLines = [];
}
let counter = 0;
function makeCard(name, suit, rank) {
  const card = buildDeck(true).find((c) => c.name === name
    && (!suit || c.suit === suit) && (!rank || c.rank === rank));
  assert.ok(card, `${name} ${suit || ""} ${rank || ""}`);
  card.uid = `${card.uid}-v306-${counter++}`;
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
const logHas = (game, re) =>
  game.logLines.some((line) => re.test(line));
const src = (rel) => readFileSync(
  new URL("../" + rel, import.meta.url), "utf8");

// Feathered Fan ------------------------------------------------

test("Fan: legal actions carry plain and Fire twins for one Attack", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const p = setGeneral(game, 0, "Zhang Fei");
  setGeneral(game, 1, "Guan Yu");
  equip(game, 0, "Feathered Fan");
  const attack = give(game, 0, "Attack", "spade", 7);
  game.currentSeat = 0;
  const actions = game.legalActions(p);
  const twins = actions.filter((a) => a.cardUid === attack.uid
    && ["Attack", "Fire Attack"].includes(a.asName));
  assert.equal(twins.length, 2);
  assert.ok(twins.some((a) => a.asName === "Fire Attack"
    && (a.viaSkill === "Feathered Fan"
      || a.skillName === "Feathered Fan")));
});

test("Fan: Attack prompt toggle is clear yes or no in every path", () => {
  const app = src("src/app.js");
  assert.match(app, /Feathered Fan: convert to Fire Attack\? /);
  assert.ok((app.match(/Feathered Fan: Fire Attack\? /g) || []).length >= 3,
    "play, forced, and respond prompts");
  assert.match(app, /featheredFanTwin/);
  assert.doesNotMatch(app, /fanReady/);
});

test("Fan: description trimmed everywhere in data and docs", () => {
  for (const rel of ["src/data.js", "src/rules.js",
      "docs/RULEBOOK.md", "docs/GAMECARDS.md"]) {
    assert.doesNotMatch(src(rel),
      /forced Attacks such as Borrowed Sword/, rel);
    assert.doesNotMatch(src(rel),
      /one-Attack-per-turn rule still holds/, rel);
  }
  assert.match(src("src/data.js"),
    /Weapon, range 4\. You may optionally play any Attack as a Fire Attack\."/);
});

test("Fan: Godspeed prompts human and converts through Rattan", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const xiahou = setGeneral(game, 0, "Xiahou Dun");
  const target = setGeneral(game, 1, "Guan Yu");
  equip(game, 0, "Feathered Fan");
  equip(game, 1, "Rattan Armor");
  game.currentSeat = 0;
  game._answers = { yesNo: { "Feathered Fan": true } };
  const hp = target.hp;
  await game.godspeedAttack(xiahou, "judgementDraw", [], 1);
  assert.ok(game._prompts.some((p) => p.kind === "yesNo"
    && p.skillName === "Feathered Fan"));
  assert.equal(target.hp, hp - 2, "fire through Rattan: " + game.logLines.join(" | "));
});

test("Godspeed colorless: Rattan blocks, Nio Shield does not", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const xiahou = setGeneral(game, 0, "Xiahou Dun");
  const rattan = setGeneral(game, 1, "Guan Yu");
  const nio = setGeneral(game, 2, "Ma Chao");
  equip(game, 1, "Rattan Armor");
  equip(game, 2, "Nio Shield");
  game.currentSeat = 0;
  let hp = rattan.hp;
  await game.godspeedAttack(xiahou, "judgementDraw", [], 1);
  assert.equal(rattan.hp, hp, "Rattan blocks colorless");
  hp = nio.hp;
  await game.godspeedAttack(xiahou, "judgementDraw", [], 2);
  assert.equal(nio.hp, hp - 1, "Nio does not block colorless");
});

test("Fan: bot converts Godspeed against Rattan Armor", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const p = setGeneral(game, 0, "Xiahou Dun");
  setGeneral(game, 1, "Guan Yu");
  equip(game, 1, "Rattan Armor");
  assert.equal(decideYesNo(game, p, "Feathered Fan",
    { targetSeat: 1 }), true);
});

// Negation and discard hold -------------------------------------

test("Negation window is silent: no per-bot ask events", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const caster = setGeneral(game, 0, "Zhang Fei");
  setGeneral(game, 1, "Guan Yu");
  const events = [];
  const orig = game.emitStructured.bind(game);
  game.emitStructured = (e) => { events.push(e); return orig(e); };
  const duel = give(game, 0, "Duel", "spade", 1);
  game.currentSeat = 0;
  await game.resolveSpell(caster, duel, "Duel", [1]);
  assert.equal(events.filter((e) => e.type === "negationWindowAsk")
    .length, 0);
  assert.ok(events.some((e) => e.type === "negationWindowStart"
    && e.targetSeat === 1));
  const app = src("src/app.js");
  assert.doesNotMatch(app, /negationWindowAsk/);
  assert.match(app, /Silent window: border stays on the effect target/);
});

test("Discard cost hold is 900ms at 1x, speed scaled", () => {
  const app = src("src/app.js");
  assert.match(app, /holdMs: 450/);
  assert.match(app, /Face-up hold is 900ms at 1x/);
  // botDelayMs doubles the base at 1x.
  assert.match(app, /\(ms \* 2\) \/ speed/);
});

// Turncoat experiment B ------------------------------------------

test("Turncoat shift stacks +6, +4, +3 in 5-player only", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Turncoat", "Minister", "Monarch", "Rebel", "Rebel"]);
  const tc = setGeneral(game, 0, "Zhang Fei");
  const minister = setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Cao Cao");
  game.aiMinds[0][1] = -2;
  minister.hp = 4;
  assert.equal(turncoatMinisterShift(game, tc, minister), 6);
  minister.hp = 2;
  assert.equal(turncoatMinisterShift(game, tc, minister), 10);
  minister.hp = 1;
  assert.equal(turncoatMinisterShift(game, tc, minister), 13);
  assert.equal(turncoatMinisterShift(game, tc, game.players[2]), 0,
    "Monarch never shifted");
  game.aiMinds[0][1] = -1;
  assert.equal(turncoatMinisterShift(game, tc, minister), 0,
    "needs minister read at most -1.5");
  game.aiMinds[0][1] = -2;
  game.players[3].alive = false;
  game.players[4].alive = false;
  assert.equal(turncoatMinisterShift(game, tc, minister), 0,
    "needs at least four alive");
});

test("Turncoat shift does not apply in 8-player games", async () => {
  const game = await makeGame({ playerCount: 8 });
  clearZones(game);
  const tc = game.players[0];
  tc.role = "Turncoat";
  const minister = game.players[1];
  minister.role = "Minister";
  minister.hp = 1;
  game.aiMinds[0][1] = -3;
  assert.equal(turncoatMinisterShift(game, tc, minister), 0);
});

// Legacy ----------------------------------------------------------

test("Legacy decline returns both cards to deck top in order", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const guo = setGeneral(game, 0, "Guo Jia");
  const top = makeCard("Peach", "heart", 3);
  const next = makeCard("Dodge", "diamond", 2);
  game.deck.push(next, top);
  const deckSize = game.deck.length;
  game._answers = { distribute: () => ({ decline: true }) };
  await game.legacyDistribute(guo, { allowDecline: true });
  assert.equal(game.deck.length, deckSize, "conservation");
  assert.equal(game.deck[game.deck.length - 1].uid, top.uid);
  assert.equal(game.deck[game.deck.length - 2].uid, next.uid);
});

// Iron Curtain ----------------------------------------------------

test("Iron Curtain: Bewilder black Duel cannot target Jia Xu", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const yu = setGeneral(game, 0, "Yu Ji");
  const jia = setGeneral(game, 1, "Jia Xu");
  give(game, 1, "Attack", "spade", 7);
  const black = give(game, 0, "Attack", "club", 5);
  game.currentSeat = 0;
  const hp = jia.hp;
  await game.resolveSpell(yu, black, "Duel", [1]);
  assert.equal(jia.hp, hp);
  assert.ok(logHas(game, /Iron Curtain/), game.logLines.join(" | "));
});

test("Iron Curtain: Raid black Farmland Steal blocked centrally", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const deng = setGeneral(game, 0, "Deng Ai");
  const jia = setGeneral(game, 1, "Jia Xu");
  const kept = give(game, 1, "Peach", "heart", 3);
  const marker = makeCard("Attack", "spade", 7);
  deng.markers.Farmland.push(marker);
  game.currentSeat = 0;
  await game.resolveSpell(deng, marker, "Steal", [1]);
  assert.ok(jia.hand.some((c) => c.uid === kept.uid));
  assert.ok(logHas(game, /Iron Curtain/));
});

test("Iron Curtain: red Spell still targets Jia Xu", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const caster = setGeneral(game, 0, "Zhang Fei");
  const jia = setGeneral(game, 1, "Jia Xu");
  const red = give(game, 0, "Duel", "diamond", 1);
  game.currentSeat = 0;
  const hp = jia.hp;
  await game.resolveSpell(caster, red, "Duel", [1]);
  assert.equal(jia.hp, hp - 1, game.logLines.join(" | "));
});

// Association -----------------------------------------------------

test("Association: unpayable pair rejected, skill not spent", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const lu = setGeneral(game, 0, "Lu Su");
  setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Ma Chao");
  give(game, 0, "Attack", "spade", 7);
  give(game, 1, "Attack", "spade", 8);
  give(game, 1, "Dodge", "heart", 2);
  give(game, 1, "Peach", "heart", 3);
  game.currentSeat = 0;
  await game.executeSkillAction(lu, { skillName: "Association" }, [1, 2], []);
  assert.ok(!lu.flags.associationUsed);
  assert.equal(game.players[1].hand.length, 3);
  assert.ok(logHas(game, /cannot pay the Association difference/));
});

test("Association: payable pair exchanges and pays difference", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const lu = setGeneral(game, 0, "Lu Su");
  setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Ma Chao");
  give(game, 0, "Attack", "spade", 7);
  give(game, 0, "Dodge", "heart", 2);
  give(game, 1, "Attack", "spade", 8);
  give(game, 1, "Peach", "heart", 3);
  give(game, 2, "Dodge", "diamond", 2);
  game.currentSeat = 0;
  await game.executeSkillAction(lu, { skillName: "Association" }, [1, 2], []);
  assert.ok(lu.flags.associationUsed);
  assert.equal(game.players[1].hand.length, 1);
  assert.equal(game.players[2].hand.length, 2);
});

// Thunder Strike and Exalted --------------------------------------

test("Thunder Strike fires on Eight Trigrams judgement Dodge", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const zhang = setGeneral(game, 1, "Zhang Jiao");
  setGeneral(game, 2, "Cao Cao");
  equip(game, 1, "Eight Trigrams Formation");
  const attack = give(game, 0, "Attack", "spade", 7);
  const red = makeCard("Peach", "heart", 3);
  const spadeJudge = makeCard("Attack", "spade", 9);
  game.deck.push(spadeJudge, red);
  game.currentSeat = 0;
  game._answers = { target: 2 };
  const hp = zhang.hp;
  await game.resolveAttack(attacker, zhang, [attack]);
  assert.equal(zhang.hp, hp, "judgement Dodge holds");
  assert.ok(logHas(game, /Thunder Strike/),
    game.logLines.join(" | "));
});

test("Exalted reads Goddess obtained black judgement", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const cao = setGeneral(game, 0, "Cao Pi");
  const zhen = setGeneral(game, 1, "Zhen Ji");
  const black = makeCard("Attack", "spade", 7);
  const red = makeCard("Peach", "heart", 3);
  game.deck.push(red, black);
  game.currentSeat = 1;
  const caoHand = cao.hand.length;
  await game.preparationPhase(zhen);
  assert.ok(zhen.hand.some((c) => c.uid === black.uid));
  assert.equal(cao.hand.length, caoHand + 1,
    game.logLines.join(" | "));
});

test("Exalted reads Farmsteading black judgement", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const cao = setGeneral(game, 0, "Cao Pi");
  const deng = setGeneral(game, 1, "Deng Ai");
  const black = makeCard("Attack", "club", 5);
  game.deck.push(black);
  game.currentSeat = 2;
  const caoHand = cao.hand.length;
  game.noteCardsLost(deng, 1);
  await game.processFarmQueue();
  assert.equal(deng.markers.Farmland.length, 1);
  assert.equal(cao.hand.length, caoHand + 1,
    game.logLines.join(" | "));
});

// Broken Heart flags ----------------------------------------------

test("Broken Heart clears pre-set flags and gates conversions", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const p = setGeneral(game, 0, "Zhang Fei");
  p.flags.heroicDuoColor = "red";
  p.flags.justiceWin = true;
  p.flags.justiceNoAttack = true;
  p.flags.baredBodied = true;
  game.loseAllSkills(p);
  assert.equal(p.flags.heroicDuoColor, undefined);
  assert.equal(p.flags.justiceWin, undefined);
  assert.equal(p.flags.justiceNoAttack, undefined);
  assert.equal(p.flags.baredBodied, undefined);
  // Even a re-set flag does nothing without the skill.
  p.flags.baredBodied = true;
  game.currentSeat = 0;
  assert.equal(game.attackDamageBonus(p, false), 0);
});

// Empty Fortress damage skills ------------------------------------

test("Empty Fortress does not block Dian Wei Assault target", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const dian = setGeneral(game, 0, "Dian Wei");
  setGeneral(game, 1, "Zhuge Liang");
  game.currentSeat = 0;
  const action = game.legalActions(dian)
    .find((a) => a.skillName === "Assault");
  assert.ok(action, "Assault offered");
  assert.ok(action.targetSeats.includes(1),
    "empty-handed Zhuge Liang is a legal Assault target");
  assert.equal(game.canAttack(0, 1), false,
    "Attack targeting still blocked");
});

test("Green Dragon follow-up rechecks Empty Fortress", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const zhuge = setGeneral(game, 1, "Zhuge Liang");
  equip(game, 0, "Green Dragon Blade");
  const attack = give(game, 0, "Attack", "spade", 7);
  give(game, 0, "Attack", "club", 5);
  give(game, 1, "Dodge", "heart", 2);
  game.currentSeat = 0;
  const hp = zhuge.hp;
  await game.resolveAttack(attacker, zhuge, [attack]);
  assert.equal(zhuge.hp, hp, game.logLines.join(" | "));
  assert.equal(zhuge.hand.length, 0);
  assert.ok(!game._prompts.some((p) => p.kind === "respond"
    && p.skillName === "Green Dragon Blade"));
});

// Halberd ----------------------------------------------------------

test("Halberd needs Attack as sole hand card, not conversion", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const p = setGeneral(game, 0, "Guan Yu");
  setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Ma Chao");
  setGeneral(game, 3, "Zhao Yun");
  equip(game, 0, "Sky Piercing Halberd");
  game.currentSeat = 0;
  // One hand card plus red equipment convertible to Attack.
  give(game, 0, "Peach", "heart", 3);
  const redEquip = equip(game, 0, "Red Hare");
  let actions = game.legalActions(p)
    .filter((a) => a.cardUid === redEquip.uid
      && a.asName === "Attack");
  assert.ok(actions.length);
  assert.ok(actions.every((a) => (a.maxTargets || 1) === 1),
    "equipment conversion gets no extra targets");
  // Attack as sole hand card gets three targets.
  p.hand = [];
  const attack = give(game, 0, "Attack", "spade", 7);
  actions = game.legalActions(p)
    .filter((a) => a.cardUid === attack.uid && a.asName === "Attack");
  assert.ok(actions.some((a) => a.maxTargets === 3));
});

// Death skills -----------------------------------------------------

test("Successor stops after game-ending Monarch death", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
  const killer = setGeneral(game, 0, "Zhang Fei");
  const monarch = setGeneral(game, 1, "Cao Cao");
  setGeneral(game, 2, "Cao Pi");
  equip(game, 1, "Red Hare");
  monarch.hp = 1;
  game.currentSeat = 0;
  await game.dealDamage(monarch, 1, killer, {});
  assert.ok(game.winner);
  assert.ok(!logHas(game, /Successor/),
    game.logLines.join(" | "));
});

test("Break Captivity stops after game-ending death", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
  const killer = setGeneral(game, 0, "Zhang Fei");
  const monarch = setGeneral(game, 1, "Cao Cao");
  setGeneral(game, 2, "Sun Jian");
  monarch.hp = 1;
  game.currentSeat = 0;
  await game.dealDamage(monarch, 1, killer, {});
  assert.ok(game.winner);
  assert.ok(!logHas(game, /Break Captivity/),
    game.logLines.join(" | "));
});

// Farmsteading and Points Duel timing ------------------------------

test("Farmsteading: one operation, one judgement", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const deng = setGeneral(game, 0, "Deng Ai");
  game.currentSeat = 1;
  game.noteCardsLost(deng, 2);
  game.noteCardsLost(deng, 1);
  assert.equal(game.farmQueue.length, 1);
  await game.processFarmQueue();
  assert.equal(game.farmQueue.length, 0);
});

test("Points Duel card deemed hand until settlement, then trigger", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const initiator = setGeneral(game, 0, "Zhang Fei");
  const deng = setGeneral(game, 1, "Deng Ai");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 1, "Dodge", "heart", 2);
  game.currentSeat = 0;
  const result = await game.pointsDuel(initiator, deng);
  assert.ok(result.valid);
  // Deng Ai lost his only card at settlement: one Farm
  // judgement ran, marker or heart discard either way.
  assert.ok(logHas(game, /Farmsteading/),
    game.logLines.join(" | "));
  assert.equal(game.farmQueue.length, 0);
});

test("Points Duel Second Wind fires after settlement only", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const initiator = setGeneral(game, 0, "Zhang Fei");
  const lu = setGeneral(game, 1, "Lu Xun");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 1, "Dodge", "heart", 2);
  game.currentSeat = 0;
  await game.pointsDuel(initiator, lu);
  assert.equal(lu.hand.length, 1, "Second Wind drew one");
  assert.ok(logHas(game, /Second Wind/));
});

// Monarch penalty, Silver Lion, Daredevil --------------------------

test("Monarch kills Minister: penalty refill skills trigger", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"]);
  const monarch = setGeneral(game, 0, "Lu Xun");
  const minister = setGeneral(game, 1, "Guan Yu");
  give(game, 0, "Attack", "spade", 7);
  minister.hp = 1;
  game.currentSeat = 0;
  await game.dealDamage(minister, 1, monarch, {});
  assert.ok(logHas(game, /penalty|discards all/i),
    game.logLines.join(" | "));
  assert.ok(logHas(game, /Second Wind/),
    "refill on penalty loss: " + game.logLines.join(" | "));
});

test("Silver Lion heal queues while dying, fires after rescue", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const p = setGeneral(game, 0, "Zhang Fei");
  p.hp = 0;
  const lion = equip(game, 0, "Silver Lion Helmet");
  await game.loseEquipment(p, "armor", "discard");
  assert.equal(p.hp, 0, "no heal while dying");
  assert.equal(game.pendingEquipmentTriggers.length, 1);
  p.hp = 1;
  await game.flushEquipmentTriggers(p);
  assert.equal(p.hp, 2, "heal after rescue");
  assert.ok(game.discardPile.some((c) => c.uid === lion.uid));
});

test("Daredevil draw queues while dying, death discards queue", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const sun = setGeneral(game, 0, "Sun Shangxiang");
  sun.hp = 0;
  equip(game, 0, "Red Hare");
  await game.loseEquipment(sun, "minusMount", "discard");
  assert.equal(sun.hand.length, 0, "no draw while dying");
  assert.equal(game.pendingEquipmentTriggers.length, 1);
  sun.hp = 1;
  await game.flushEquipmentTriggers(sun);
  assert.equal(sun.hand.length, 2, "draw after rescue");
});

// Braveheart and Serpent Spear -------------------------------------

test("Braveheart converts Fire and Thunder Attack to Dodge", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhao = setGeneral(game, 0, "Zhao Yun");
  give(game, 0, "Fire Attack", "heart", 4);
  give(game, 0, "Thunder Attack", "spade", 4);
  const options = game.respondOptions(zhao, "Dodge");
  assert.ok(options.some((o) => o.viaSkill === "Braveheart"
    && o.asName === "Dodge"));
  assert.ok(options.filter((o) => o.viaSkill === "Braveheart")
    .length >= 2);
});

test("Serpent Spear both cost cards transfer through Horse Archery", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Pang De");
  const pang = setGeneral(game, 1, "Zhang Fei");
  equip(game, 0, "Serpent Spear");
  give(game, 1, "Peach", "heart", 3);
  const c1 = give(game, 0, "Attack", "spade", 7);
  const c2 = give(game, 0, "Attack", "club", 5);
  game.currentSeat = 0;
  // Real Serpent Spear flow removes both cost cards from hand
  // into resolution limbo before resolveAttack runs.
  attacker.hand = attacker.hand.filter(
    (c) => c.uid !== c1.uid && c.uid !== c2.uid);
  game._answers = { takeCard: () => ({ zone: "hand", index: 0 }) };
  await game.resolveAttack(attacker, pang, [c1, c2],
    { viaSkill: "Serpent Spear" });
  assert.ok(pang.hand.some((c) => c.uid === c1.uid));
  assert.ok(pang.hand.some((c) => c.uid === c2.uid));
});

// Dead source -------------------------------------------------------

test("Chain damage continues after source dies", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const source = setGeneral(game, 0, "Zhang Fei");
  const first = setGeneral(game, 1, "Guan Yu");
  const second = setGeneral(game, 2, "Ma Chao");
  first.chained = true;
  second.chained = true;
  source.alive = false;
  game.currentSeat = 1;
  const hp = second.hp;
  await game.dealDamage(first, 1, source,
    { element: "fire", attackName: "Fire Attack" });
  assert.ok(second.hp < hp, game.logLines.join(" | "));
});

// UI source checks --------------------------------------------------

test("UI: speed grid, prompt offset, discard shape, stats, banner", () => {
  const css = src("styles.css");
  assert.match(css, /grid-template-columns:1fr 1fr/);
  assert.match(css, /--prompt-actual-h/);
  assert.match(css, /kind-resolving:first-child/);
  assert.match(css, /\.recordrow\{flex-wrap:wrap/);
  assert.match(css, /body\.pointsduel-open #actionbanner/);
  const app = src("src/app.js");
  assert.match(app, /kind-' \+ esc\(entry\.kind/);
  assert.match(app, /--prompt-actual-h/);
});

test("UI: pause-aware popups, Resume holds, Confirm feedback", () => {
  const app = src("src/app.js");
  assert.doesNotMatch(app, /pointsDuelTimer = setTimeout/);
  assert.doesNotMatch(app, /sowingTimer = setTimeout/);
  assert.match(app, /sleep\(fxMs\(2400, 1100, 4200\)\)/);
  assert.match(app, /setPaused\(false, "menu"\)/);
  assert.match(app, /pause-button hold or a panel/);
  assert.match(app, /Paused\. Resume to confirm\./);
});

test("Docs: SPEC archived, media metadata gone, no em dashes new", () => {
  const spec = src("docs/design/SPEC.md");
  assert.match(spec.slice(0, 600), /ARCHIVED SPEC, superseded/);
  assert.match(spec.slice(0, 600), /Monarch/);
  for (const dir of ["assets/cards", "assets/generals"]) {
    const files = readdirSync(new URL("../" + dir, import.meta.url));
    assert.equal(files.filter((f) =>
      f.startsWith("media-generation-")).length, 0, dir);
  }
  const changes = src("docs/CHANGES.md");
  const entry = changes.slice(changes.indexOf("## v3.0.6"), changes.indexOf("## v3.0.5"));
  assert.doesNotMatch(entry, /—|--/);
  assert.match(entry, /v3\.0\.6/);
  assert.match(entry, /sanguosha-v86/);
});

test("Version stamps read 3.1.0", () => {
  assert.match(src("package.json"), /"version": "3\.1\.9"/);
  assert.match(src("manifest.webmanifest"), /WTK v3\.1\.9/);
  assert.match(src("index.html"), /<title>WTK v3\.1\.9<\/title>/);
  assert.match(src("index.html"), /Latest version: v3\.1\.9/);
  assert.match(src("README.md"), /Current Version:\*\* v3\.1\.9/);
  assert.match(src("sw.js"), /sanguosha-v99/);
  assert.ok(existsSync(new URL("../src/bundle.js", import.meta.url)));
});

// Jason batch rulings -------------------------------------------

test("Flexibility moves only into empty equipment slots", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhang = setGeneral(game, 0, "Zhang He");
  setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Ma Chao");
  const armor = equip(game, 1, "Rattan Armor");
  const kept = equip(game, 2, "Nio Shield");
  game.currentSeat = 0;
  // Human picks the armor; destinations must exclude seat 2
  // (armor occupied) and offer only empty armor slots.
  let destSeats = null;
  game._answers = {
    chooseOption: (prompt) => ({ optionId: armor.uid }),
    chooseTarget: (prompt) => {
      destSeats = prompt.targetSeats;
      return { target: 3 };
    },
  };
  await game.flexibilityMove(zhang);
  assert.ok(destSeats && !destSeats.includes(2),
    "occupied armor slot not offered: " + destSeats);
  assert.equal(game.players[3].equipment.armor.uid, armor.uid);
  assert.equal(game.players[2].equipment.armor.uid, kept.uid,
    "existing armor never displaced");
});

test("Flexibility cannot duplicate a delayed Spell", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhang = setGeneral(game, 0, "Zhang He");
  setGeneral(game, 1, "Guan Yu");
  setGeneral(game, 2, "Ma Chao");
  const acedia = makeCard("Acedia", "heart", 6);
  game.players[1].judgement.push(acedia);
  game.players[2].judgement.push(makeCard("Acedia", "club", 6));
  game.currentSeat = 0;
  let destSeats = null;
  game._answers = {
    chooseOption: () => ({ optionId: acedia.uid }),
    chooseTarget: (prompt) => {
      destSeats = prompt.targetSeats;
      return { target: 3 };
    },
  };
  await game.flexibilityMove(zhang);
  assert.ok(destSeats && !destSeats.includes(2),
    "duplicate Acedia target excluded: " + destSeats);
  assert.equal(game.players[3].judgement.length, 1);
  assert.equal(game.players[2].judgement.length, 1);
});

test("Inspiring self-target at own Final Phase", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhou = setGeneral(game, 0, "Zhou Tai");
  zhou.hp = 3;
  game.currentSeat = 0;
  await game.finalPhase(zhou);
  assert.equal(zhou.hp, 2, game.logLines.join(" | "));
  assert.equal(zhou.hand.length, 2);
  assert.ok(logHas(game, /Inspiring/));
});

test("Stargazing reshuffles discard before revealing full X", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhuge = setGeneral(game, 0, "Zhuge Liang");
  game.deck = [makeCard("Peach", "heart", 3),
    makeCard("Dodge", "diamond", 2)];
  game.discardPile = [makeCard("Attack", "spade", 7),
    makeCard("Attack", "club", 5), makeCard("Wine", "spade", 3),
    makeCard("Duel", "diamond", 1)];
  let seen = null;
  game._answers = {
    stargazing: (prompt) => {
      seen = prompt.cards;
      return { top: prompt.cards.map((c) => c.uid), bottom: [] };
    },
  };
  await game.stargazing(zhuge);
  assert.equal(seen.length, 5, "full X revealed after reshuffle");
  assert.equal(game.discardPile.length, 0);
  assert.equal(game.deck.length, 6, "conservation");
});

test("Hegemony decline consumes nothing, offer again same turn", async () => {
  const game = await makeGame();
  clearZones(game);
  setRoles(game, ["Rebel", "Monarch", "Minister", "Rebel", "Turncoat"]);
  const wu = setGeneral(game, 0, "Zhou Yu");
  const sun = setGeneral(game, 1, "Sun Ce");
  sun.awakened = { Aura: true };
  game.humanSeat = 1;
  sun.isHuman = true;
  wu.isHuman = false;
  give(game, 0, "Attack", "diamond", 13);
  give(game, 1, "Dodge", "heart", 2);
  game.currentSeat = 0;
  let accepts = 0;
  game._answers = { yesNo: (prompt) => {
    if (prompt.skillName === "Hegemony"
        && /Accept/.test(prompt.text || "")) {
      accepts += 1;
      return { yes: accepts > 1 };
    }
    return { yes: true };
  } };
  await game.executeSkillAction(wu,
    { skillName: "Hegemony" }, [1], []);
  assert.ok(!wu.flags.hegemonyUsed, "decline not consumed");
  assert.ok(game.legalActions(wu)
    .some((a) => a.skillName === "Hegemony"),
    "action offered again same Play Phase");
  await game.executeSkillAction(wu,
    { skillName: "Hegemony" }, [1], []);
  assert.ok(wu.flags.hegemonyUsed, "duel spends: " + game.logLines.join(" | ") + " accepts=" + accepts);
  assert.ok(!game.legalActions(wu)
    .some((a) => a.skillName === "Hegemony"));
});
