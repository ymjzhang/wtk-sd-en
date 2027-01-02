import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { ALL_GENERALS } from "../src/data.js";

const read = (path) =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");

async function gameWithDong() {
  const game = new Game({
    allBots: true,
    expansion: true,
    playerCount: 5,
    humanSeat: 0,
    rng: seededRng(322),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask: async () => ({}),
    },
  });
  await game.setupGame();
  const dong = game.players[0];
  dong.general = ALL_GENERALS.find((g) => g.name === "Dong Zhuo");
  dong.name = "Dong Zhuo";
  dong.kingdom = dong.general.kingdom;
  dong.gender = dong.general.gender;
  dong.role = "Rebel";
  dong.maxHp = 8;
  dong.skillsLost = false;
  dong.lostSkills = [];
  dong.gainedSkills = [];
  for (const p of game.players) {
    p.alive = true;
    p.hand = [];
    p.hp = 3;
  }
  game.winner = null;
  game.currentSeat = 0;
  return { game, dong };
}

test("v3.2.3: Breakdown tied for lowest HP does not trigger", async () => {
  const { game, dong } = await gameWithDong();
  dong.hp = 3;
  game.players[1].hp = 3;
  game.players[2].hp = 4;
  game.players[3].hp = 5;
  game.players[4].hp = 6;
  const linesBefore = game.logLines.length;
  await game.finalPhase(dong);
  assert.equal(dong.hp, 3, "3 HP against another 3 HP: no HP loss");
  assert.equal(dong.maxHp, 8, "3 HP against another 3 HP: no max HP loss");
  assert.ok(!game.logLines.slice(linesBefore)
    .some((line) => /Breakdown/.test(line)),
    "no Breakdown log at tied lowest HP");
});

test("v3.2.3: Breakdown triggers when strictly above lowest HP", async () => {
  const { game, dong } = await gameWithDong();
  dong.hp = 4;
  game.players[1].hp = 3;
  game.players[2].hp = 4;
  game.players[3].hp = 5;
  game.players[4].hp = 6;
  await game.finalPhase(dong);
  assert.equal(dong.hp, 3, "4 HP against lowest 3 HP loses 1 HP");
  assert.ok(game.logLines.some((line) => /Breakdown/.test(line)));
});

test("v3.2.3: Breakdown text states tied lowest does not trigger", () => {
  for (const path of ["src/data.js", "docs/GENERALS.md"]) {
    assert.match(read(path),
      /Tied for lowest HP does not trigger this skill/, path);
  }
  assert.match(read("src/engine.js"), /if \(p\.hp > lowest\)/);
});

test("v3.2.3: Confirm sits left of Cancel and Decline everywhere", () => {
  const app = read("src/app.js");
  const html = read("index.html");
  // No prompt-bar Cancel or Decline is appended immediately
  // before its Confirm.
  assert.ok(!/makePromptButton\("(Cancel|Decline)"[\s\S]{0,320}?makePromptButton\("Confirm"/.test(app),
    "prompt bar order is Confirm, then Cancel or Decline");
  // Popup pairs by id order in source, which is DOM order.
  assert.ok(app.indexOf('id="eqconfirm"') < app.indexOf('id="eqcancel"'),
    "Equilibrium Confirm before Cancel");
  const bewilder = app.slice(app.indexOf("function renderBewilderResponseModal"),
    app.indexOf("function renderBewilderModal"));
  assert.ok(bewilder.indexOf('id="bewilderconfirm"') <
    bewilder.indexOf('id="bewildercancel"'),
    "Bewilder declaration Confirm before Cancel");
  assert.ok(html.indexOf('id="confirmhome"') < html.indexOf('id="cancelhome"'),
    "leave confirmation primary before Cancel");
  assert.ok(app.indexOf('id="confirmresetstats"') <
    app.indexOf('id="cancelresetstats"'),
    "Stats Erase before Keep");
  assert.ok(app.indexOf('id="modalyes"') < app.indexOf('id="modalno"'),
    "Yes before No");
  // Every modal Confirm precedes its Decline or Cancel sibling.
  for (const match of app.matchAll(/id="(modalconfirm|sgconfirm)"/g)) {
    const tail = app.slice(match.index, match.index + 420);
    const declineAt = tail.search(/id="(modaldecline|sgdecline)"/);
    assert.ok(declineAt === -1 || declineAt > 0,
      "modal Confirm before Decline or Cancel");
  }
});

test("v3.2.3: hamburger shows on home with home-safe items only", () => {
  const css = read("styles.css");
  const app = read("src/app.js");
  assert.match(css, /#hamburgerbtn\{display:flex\}/);
  assert.match(app, /function updateHeadMenuContext\(\)/);
  assert.match(app,
    /\["homebtn", "takeoverbtn", "resumebtn"\][\s\S]{0,220}?atHome \? "none" : ""/);
  assert.match(app, /function openHeadMenu\(\) \{[\s\S]{0,160}?updateHeadMenuContext\(\);/);
});

test("v3.2.3: expansion label white on dark, dark on light", () => {
  const css = read("styles.css");
  const tail = css.slice(css.lastIndexOf("v3.2.3"));
  assert.match(tail, /\.expansionname\{color:#fff/);
  assert.match(tail, /body\.theme-light \.expansionname\{color:#17303a/);
  assert.match(tail, /\.expansionstate\{color:#fff/);
});
