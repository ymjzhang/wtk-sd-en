import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng, freshStats } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

async function botGame(seed, playerCount = 5) {
  const game = new Game({
    allBots: true,
    playerCount,
    rng: seededRng(seed),
    adapter: {
      ask: async () => { throw new Error("Human prompt reached in a bot game."); },
    },
  });
  await game.setupGame();
  return game;
}

// Plain generals with no damage, heal, or judgement triggers, fixed
// roles, empty zones, and zeroed stats for scripted scenarios.
function stage(game) {
  const roles = ["Minister", "Rebel", "Rebel", "Turncoat", "Monarch",
    "Minister", "Rebel", "Rebel"];
  game.players.forEach((p, i) => {
    p.role = roles[i];
    p.roleRevealed = p.role === "Monarch";
    const general = GENERALS.find((g) => g.name === "Zhang Fei");
    p.general = general;
    p.name = general.name;
    p.kingdom = general.kingdom;
    p.gender = general.gender;
    p.maxHp = general.maxHp + (p.role === "Monarch" ? 1 : 0);
    p.hp = p.maxHp;
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null, plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.stats = freshStats();
  });
  game.winner = null;
  game.currentSeat = game.players[4].seat;
  return game.players;
}

let giveCounter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-stats-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}

test("stats start at zero for every player", async () => {
  const game = await botGame(3, 8);
  for (const p of game.players) assert.deepEqual(p.stats, freshStats());
});

test("damage dealt and received, heal cap, self HP loss, kill credit", async () => {
  const game = await botGame(5);
  const [a, b, c] = stage(game);
  await game.dealDamage(b, 2, a, { cardName: "Attack" });
  assert.equal(a.stats.damageDealt, 2);
  assert.equal(b.stats.damageReceived, 2);
  const healed = await game.heal(b, 5, a);
  assert.equal(healed, 2, "heal caps at max HP");
  assert.equal(b.stats.hpRecovered, 2, "only actual HP regained counts");
  await game.loseHp(a, 1, a);
  assert.equal(a.stats.damageReceived, 1, "self HP loss counts as received");
  assert.equal(a.stats.damageDealt, 2, "self HP loss is never damage dealt");
  c.hp = 1;
  await game.dealDamage(c, 1, a, { cardName: "Attack" });
  assert.equal(c.alive, false);
  assert.equal(a.stats.eliminations, 1);
  assert.equal(a.stats.damageDealt, 3);
  assert.equal(c.stats.damageReceived, 1);
});

test("sourceless damage credits no dealer and no elimination", async () => {
  const game = await botGame(6);
  const [a, b] = stage(game);
  b.hp = 1;
  await game.dealDamage(b, 3, null, { cardName: "Lightning" });
  assert.equal(b.alive, false);
  assert.equal(b.stats.damageReceived, 3);
  assert.equal(a.stats.damageDealt, 0);
  assert.equal(a.stats.eliminations, 0);
});

test("save counts each Peach played on a dying player", async () => {
  const game = await botGame(7);
  const players = stage(game);
  const d = players[3];
  give(game, d.seat, "Peach");
  d.hp = 0;
  game.currentSeat = d.seat;
  const rescued = await game.dyingRescue(d);
  assert.equal(rescued, true);
  assert.equal(d.hp, 1);
  assert.equal(d.stats.saves, 1);
  assert.equal(d.stats.hpRecovered, 1);
  // A Peach outside dying rescue is not a save.
  const e = players[4];
  e.hp = e.maxHp - 1;
  const peach = give(game, e.seat, "Peach");
  await game.playPeachOn(e, e, peach);
  assert.equal(e.stats.saves, 0);
  assert.equal(e.stats.hpRecovered, 1);
});

test("Attack that lands, Attack dodged, Trigrams Dodge", async () => {
  const game = await botGame(8);
  const [a, b] = stage(game);
  const attack = give(game, a.seat, "Attack", "heart");
  await game.executeAction(a, { cardUid: attack.uid, asName: "Attack" },
    [b.seat], []);
  assert.equal(a.stats.attacksPlayed, 1);
  assert.equal(a.stats.attacksLanded, 1);
  assert.equal(a.stats.damageDealt, 1);
  assert.equal(b.stats.damageReceived, 1);
  assert.equal(b.stats.dodgesPlayed, 0);

  give(game, b.seat, "Dodge");
  b.hp = 2;
  const attack2 = give(game, a.seat, "Attack", "heart");
  await game.executeAction(a, { cardUid: attack2.uid, asName: "Attack" },
    [b.seat], []);
  assert.equal(a.stats.attacksPlayed, 2);
  assert.equal(a.stats.attacksLanded, 1, "dodged Attack does not land");
  assert.equal(b.stats.dodgesPlayed, 1);
  assert.equal(b.stats.attacksDodged, 1);
  assert.equal(b.hp, 2);

  // Successful Eight Trigrams Formation counts as a Dodge played and
  // an Attack dodged.
  b.hand = [];
  b.equipment.armor = buildDeck()
    .find((c) => c.name === "Eight Trigrams Formation");
  const red = buildDeck().find((c) => c.suit === "heart");
  red.uid = `${red.uid}-stats-judgement`;
  game.deck = [red];
  const attack3 = give(game, a.seat, "Attack", "heart");
  await game.executeAction(a, { cardUid: attack3.uid, asName: "Attack" },
    [b.seat], []);
  assert.equal(b.stats.dodgesPlayed, 2);
  assert.equal(b.stats.attacksDodged, 2);
  assert.equal(a.stats.attacksLanded, 1);
  assert.equal(b.hp, 2);
});

test("multi-target Attack plays and lands once, damages each target", async () => {
  const game = await botGame(9);
  const [a, b, c] = stage(game);
  const attack = give(game, a.seat, "Attack", "heart");
  await game.executeAction(a, { cardUid: attack.uid, asName: "Attack" },
    [b.seat, c.seat], []);
  assert.equal(a.stats.attacksPlayed, 1);
  assert.equal(a.stats.attacksLanded, 1);
  assert.equal(a.stats.damageDealt, 2);
  assert.equal(b.stats.damageReceived, 1);
  assert.equal(c.stats.damageReceived, 1);
});

test("Duel response Attack counts as played, never landed", async () => {
  const game = await botGame(10);
  const [a, b] = stage(game);
  give(game, a.seat, "Attack", "heart");
  await game.resolveDuel(a, b, { cardName: "Duel" });
  assert.equal(a.stats.attacksPlayed, 1);
  assert.equal(a.stats.attacksLanded, 0);
  assert.equal(b.stats.damageReceived, 1);
  assert.equal(a.stats.damageDealt, 1, "Duel damage still credits the dealer");
});

test("full bot game stats stay sane", async () => {
  const game = new Game({
    allBots: true,
    playerCount: 8,
    rng: seededRng(12345),
    adapter: {
      ask: async () => { throw new Error("Human prompt reached in a bot game."); },
    },
  });
  const winner = await game.run(600);
  assert.ok(winner);
  let dealt = 0;
  let received = 0;
  for (const p of game.players) {
    for (const [field, value] of Object.entries(p.stats)) {
      assert.ok(Number.isFinite(value) && value >= 0,
        `${p.name} ${field} is ${value}`);
    }
    assert.ok(p.stats.attacksLanded <= p.stats.attacksPlayed);
    assert.ok(p.stats.attacksDodged <= p.stats.dodgesPlayed);
    dealt += p.stats.damageDealt;
    received += p.stats.damageReceived;
  }
  assert.ok(dealt <= received,
    "sourceless and self damage explain any gap");
  assert.ok(received > 0 && dealt > 0);
});

test("game over screen carries the stat table and both actions", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(html, /id="overstats"/);
  assert.match(html, /id="playagainbtn"/);
  assert.match(html, /id="overhomebtn"/);
  for (const label of ["Damage dealt", "Damage received", "Eliminations",
    "HP recovered", "Saves", "Attacks landed/played",
    "Dodges dodged/played"]) {
    assert.ok(app.includes(label), label);
  }
  assert.match(app, /humanrow/);
  assert.match(app, /\$\("playagainbtn"\)\.onclick = startGame/);
  assert.match(app, /\$\("overhomebtn"\)\.onclick = goHome/);
  assert.match(css, /\.stattable/);
  assert.match(css, /tr\.humanrow/);
});
