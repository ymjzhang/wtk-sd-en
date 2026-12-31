import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS, buildDeck } from "../src/data.js";

// v3.0.9 Jason corrections: Axe of Insanity moves equipment and
// deals no additional damage; dying settles before checkpoint 6
// source and checkpoint 7 target triggers; choice triggers
// fizzle when their owner is dead before the checkpoint.

async function makeGame({ human = false, seed = 7 } = {}) {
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
          case "yesNo": return { yes: true };
          case "chooseCards":
            return { cardUids: prompt.cardUids.slice(0, prompt.min) };
          case "chooseTarget":
            return { target: answers.target ?? prompt.targetSeats[0] };
          case "chooseOption":
            return { optionId: prompt.botOptionId };
          case "respond": {
            const peach = (prompt.options || [])
              .find((o) => o.asName === "Peach");
            return { cardUids: peach ? [peach.cardUid] : [] };
          }
          case "distribute":
            return { assignments: prompt.cards.map((card) => ({
              cardUid: card.uid, target: prompt.seat })) };
          case "takeCard":
            return { zone: "hand", index: 0 };
          default: return {};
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
  card.uid = `${card.uid}-v308-${counter++}`;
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

test("Axe of Insanity moves equipment, no additional damage", async () => {
  const game = await makeGame({ seed: 11 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const pan = setGeneral(game, 0, "Pan Feng");
  const target = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Sun Quan");
  const attack = give(game, 0, "Attack", "spade", 7);
  equip(game, 1, "Kirin Bow");
  game.currentSeat = 0;
  await game.resolveAttack(pan, target, [attack]);
  assert.equal(target.hp, target.maxHp - 1,
    "Attack damage only, Axe adds none: " + game.logLines.join(" | "));
  assert.equal(target.equipment.weapon, null);
  assert.ok(pan.equipment.weapon
    || game.discardPile.some((c) => c.name === "Kirin Bow"),
    "equipment moved to Pan Feng zone or discard");
  const skill = pan.general.skills
    .find((s) => s.name === "Axe of Insanity");
  assert.equal(skill.text,
    "After his Attack damages another player, he can move one equipment card from the target player's equipment zone to the discard pile or his own equipment zone.");
});

test("dead Pan Feng gets no Axe choice at checkpoint 6", async () => {
  const game = await makeGame({ human: true, seed: 13 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const pan = setGeneral(game, 0, "Pan Feng");
  const target = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Sun Quan");
  equip(game, 1, "Kirin Bow");
  pan.alive = false;
  pan.hp = 0;
  game.currentSeat = 0;
  await game.sourceDamageTriggers(pan, target, 1,
    { isAttack: true, attackAfterDamage: true });
  assert.ok(target.equipment.weapon, "equipment stays");
  assert.ok(!game._prompts.some((p) => p.skillName === "Axe of Insanity"),
    "no choice prompt for a dead source");
});

test("dead Zhu Rong gets no Fearsome Blade duel", async () => {
  const game = await makeGame({ human: true, seed: 17 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhu = setGeneral(game, 0, "Zhu Rong");
  const target = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Sun Quan");
  give(game, 0, "Attack", "diamond", 13);
  give(game, 1, "Peach", "heart", 3);
  zhu.alive = false;
  zhu.hp = 0;
  game.currentSeat = 0;
  await game.sourceDamageTriggers(zhu, target, 1,
    { isAttack: true, attackAfterDamage: true });
  assert.equal(zhu.hand.length, 1);
  assert.equal(target.hand.length, 1);
  assert.ok(!game.logLines.some((l) => /Fearsome Blade/.test(l)));
});

test("living Zhu Rong Fearsome Blade duel discards both cards", async () => {
  const game = await makeGame({ seed: 19 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const zhu = setGeneral(game, 0, "Zhu Rong");
  const target = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Sun Quan");
  const attack = give(game, 0, "Attack", "spade", 7);
  const duelCard = give(game, 0, "Attack", "diamond", 13);
  const targetCard = give(game, 1, "Peach", "heart", 3);
  game.currentSeat = 0;
  await game.resolveAttack(zhu, target, [attack]);
  assert.ok(logIndex(game, /Points Duels Zhang Fei \(Fearsome Blade\)/) >= 0,
    game.logLines.join(" | "));
  assert.ok(game.discardPile.some((c) => c.uid === duelCard.uid));
  assert.ok(game.discardPile.some((c) => c.uid === targetCard.uid),
    "both Points Duel cards discard");
});

test("Legacy fires only after Guo Jia is rescued from dying", async () => {
  const game = await makeGame({ seed: 23 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const guo = setGeneral(game, 1, "Guo Jia");
  setGeneral(game, 2, "Sun Quan");
  guo.hp = 1;
  guo.isHuman = true;
  give(game, 1, "Peach", "heart", 3);
  game.currentSeat = 0;
  await game.dealDamage(guo, 1, attacker, { cardName: "Attack" });
  assert.equal(guo.alive, true);
  assert.equal(guo.hp, 1, "rescued before Legacy");
  const rescue = logIndex(game, /as Peach on Guo Jia/);
  const legacy = logIndex(game, /Legacy/);
  assert.ok(rescue >= 0 && legacy > rescue,
    game.logLines.join(" | "));
});

test("Banishment fires after Cao Pi rescue, never targets himself", async () => {
  const game = await makeGame({ seed: 29 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const attacker = setGeneral(game, 0, "Zhang Fei");
  const cao = setGeneral(game, 1, "Cao Pi");
  const monarch = setGeneral(game, 2, "Sun Quan");
  cao.hp = 1;
  cao.isHuman = true;
  give(game, 1, "Peach", "heart", 3);
  game.currentSeat = 0;
  await game.dealDamage(cao, 1, attacker, { cardName: "Attack" });
  assert.equal(cao.alive, true);
  assert.equal(cao.hp, 1);
  assert.equal(cao.flipped, false, "Cao Pi cannot banish himself");
  const flipped = game.players.filter((p) => p.flipped);
  assert.equal(flipped.length, 1, game.logLines.join(" | "));
  assert.notEqual(flipped[0].seat, cao.seat);
  assert.ok(monarch.alive);
});

test("flipped general stays flipped after Cao Pi dies", async () => {
  const game = await makeGame({ seed: 31 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const killer = setGeneral(game, 0, "Zhang Fei");
  const cao = setGeneral(game, 1, "Cao Pi");
  setGeneral(game, 2, "Sun Quan");
  const victim = setGeneral(game, 3, "Guan Yu");
  victim.flipped = true;
  cao.hp = 1;
  game.currentSeat = 0;
  await game.dealDamage(cao, 1, killer, { cardName: "Attack" });
  assert.equal(cao.alive, false);
  assert.equal(victim.flipped, true,
    "flip is independent of Cao Pi once applied");
});

test("dead attacker makes no Cavalry or Relish choice in locked Attack", async () => {
  const game = await makeGame({ human: true, seed: 37 });
  clearZones(game);
  setRoles(game, ["Rebel", "Minister", "Monarch", "Rebel", "Turncoat"]);
  const ma = setGeneral(game, 0, "Ma Chao");
  const target = setGeneral(game, 1, "Zhang Fei");
  setGeneral(game, 2, "Sun Quan");
  const attack = give(game, 0, "Attack", "spade", 7);
  ma.alive = false;
  ma.hp = 0;
  ma.hand = [];
  game.currentSeat = 0;
  await game.resolveAttack(ma, target, [attack]);
  assert.equal(target.hp, target.maxHp - 1,
    "locked Attack damage continues");
  assert.ok(!game._prompts.some((p) => p.skillName === "Cavalry"),
    "dead Ma Chao is not prompted");

  clearZones(game);
  const dead = setGeneral(game, 0, "Zhang Fei");
  const liu = setGeneral(game, 1, "Liu Shan");
  setGeneral(game, 2, "Sun Quan");
  const attack2 = give(game, 0, "Attack", "spade", 8);
  give(game, 0, "Dodge", "diamond", 2);
  dead.alive = false;
  dead.hp = 0;
  game.currentSeat = 0;
  await game.resolveAttack(dead, liu, [attack2]);
  assert.equal(liu.hp, liu.maxHp, "Relish nullifies, dead attacker cannot pay");
  assert.ok(!game._prompts.some((p) => p.skillName === "Relish"));
});

test("v3.1.0 stamps, cache, and rulebook corrections", () => {
  const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  assert.match(read("package.json"), /"version": "3\.1\.9"/);
  assert.match(read("manifest.webmanifest"), /WTK v3\.1\.9/);
  assert.match(read("index.html"), /WTK v3\.1\.9/);
  assert.match(read("sw.js"), /sanguosha-v99/);
  assert.match(read("README.md"), /Current Version:\*\* v3\.1\.9/);
  assert.match(read("docs/CHANGES.md"), /## v3\.1\.3/);
  const rules = read("docs/RULEBOOK.md");
  assert.match(rules, /Axe of Insanity deals no additional damage/);
  assert.match(rules, /choice skill fizzles/);
  assert.match(read("src/rules.js"), /Axe of Insanity deals no additional damage/);
});
