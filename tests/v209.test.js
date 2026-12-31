import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const v209 = css.slice(css.indexOf("/* v2.0.9:"), css.indexOf("/* v2.1.3:"));

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "3.1.9");
  assert.equal(manifest.name, "WTK v3.1.9");
  assert.equal(manifest.short_name, "WTK v3.1.9");
  assert.match(html, /WTK v3\.1\.9/);
  assert.match(html, /Latest version: v3\.1\.9/);
  assert.match(sw, /sanguosha-v99/);
});

async function scriptedGame(seed = 209) {
  const prompts = [];
  const game = new Game({
    allBots: true,
    playerCount: 5,
    humanSeat: 0,
    rng: seededRng(seed),
    adapter: {
      ask: async (prompt) => {
        prompts.push(prompt);
        return { cardUids: [], yes: false };
      },
    },
  });
  await game.setupGame();
  game.allBots = false;
  game.players[0].isHuman = true;
  for (const p of game.players) {
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
  }
  game.winner = null;
  game.currentSeat = 0;
  return { game, prompts };
}
let giveCounter = 0;
function give(game, seat, cardName, suit) {
  const card = buildDeck().find((c) => c.name === cardName
    && (!suit || c.suit === suit));
  card.uid = `${card.uid}-v209-${giveCounter++}`;
  game.players[seat].hand.push(card);
  return card;
}
function setGeneral(game, seat, name) {
  const p = game.players[seat];
  p.general = GENERALS.find((g) => g.name === name);
  p.name = p.general.name;
  p.kingdom = p.general.kingdom;
  p.gender = p.general.gender;
  return p;
}

test("v2.1.3: auto-skip own beneficial window, other caster", async () => {
  const { game, prompts } = await scriptedGame();
  setGeneral(game, 0, "Zhou Yu");
  give(game, 0, "Negation", "club");
  assert.equal(game.autoSkipOwnNegation, true, "setting defaults on");
  // Another player casts Bumper Harvest or Peach Garden: the
  // human's own pick or heal window never prompts.
  for (const spell of ["Bumper Harvest", "Peach Garden"]) {
    prompts.length = 0;
    await game.negationWindow(spell, 0, 1,
      { multiTarget: true, skipState: new Set() });
    assert.equal(prompts.length, 0,
      `other caster ${spell} own window auto-skips`);
  }
  // Other players' windows still prompt, so denying an
  // opponent a pick or heal stays possible.
  for (const spell of ["Bumper Harvest", "Peach Garden"]) {
    prompts.length = 0;
    await game.negationWindow(spell, 2, 1,
      { multiTarget: true, skipState: new Set() });
    assert.equal(prompts.length, 1,
      `other caster ${spell} prompts for another player`);
    assert.equal(prompts[0].targetSeat, 2);
  }
  // Harmful area Spells reaching the human still prompt,
  // whoever cast them.
  for (const spell of ["Raining Arrows", "Barbarian Invasion"]) {
    prompts.length = 0;
    await game.negationWindow(spell, 0, 1,
      { multiTarget: true, skipState: new Set() });
    assert.equal(prompts.length, 1,
      `other caster ${spell} on self still prompts`);
  }
  // Setting off: own Bumper Harvest window prompts again.
  game.autoSkipOwnNegation = false;
  prompts.length = 0;
  await game.negationWindow("Bumper Harvest", 0, 1,
    { multiTarget: true, skipState: new Set() });
  assert.equal(prompts.length, 1,
    "setting off restores the own-window prompt");
  // Naming matches behavior.
  assert.match(app, /Auto skip Negation on beneficial Spells/);
  assert.match(app, /whoever cast them/);
});

test("v2.1.3: game-over scroll structure, buttons reachable", () => {
  // Flex column capped to the viewport, shrinkable below
  // content size; score and table scroll in #overstats while
  // title, result line, and actions stay pinned.
  assert.match(v209,
    /#gameover \.overbox\{display:flex;flex-direction:column;\s*min-height:0;max-height:100%;overflow:hidden\}/);
  assert.match(v209,
    /#gameover \.overbox h2,#gameover \.overbox p,\s*#gameover \.overactions\{flex:0 0 auto\}/);
  assert.match(v209,
    /#overstats\{flex:1 1 auto;min-height:0;overflow-y:auto;/);
  assert.match(v209, /overscroll-behavior:contain/);
  // Table keeps horizontal scroll only, one vertical column.
  assert.match(v209,
    /#gameover \.statwrap\{max-height:none;overflow-x:auto;\s*overflow-y:hidden\}/);
  // Safe-area padding on the overlay in both orientations:
  // the block is not inside an orientation media query.
  assert.ok(v209.indexOf("#gameover{padding:") >= 0);
  assert.doesNotMatch(v209, /@media/);
  // Buttons live outside the scroll container.
  const statsAt = html.indexOf('id="overstats"');
  const actionsAt = html.indexOf('class="overactions"');
  assert.ok(statsAt >= 0 && actionsAt > statsAt,
    "actions follow the scroll area");
  assert.match(html, /id="playagainbtn"/);
  assert.match(html, /id="overhomebtn"/);
});

test("v2.1.3: hamburger dropdown layers above Game Over", () => {
  const layer = (name) => {
    const m = css.match(new RegExp(name + ":(\\d+);"));
    assert.ok(m, name + " defined");
    return Number(m[1]);
  };
  assert.ok(layer("--z-dropdown") > layer("--z-gameover"),
    "dropdown above game over");
  assert.ok(layer("--z-dropdown") > layer("--z-panel"),
    "dropdown in front of Game Rules and Settings panels");
  assert.ok(layer("--z-dropdown") < layer("--z-corner"),
    "dropdown below corner buttons");
  assert.match(css, /#headmenu\{z-index:var\(--z-dropdown\)\}/);
  assert.match(css, /#gameover\{z-index:var\(--z-gameover\)\}/);
});

test("v2.1.3: Game Over title, Congratulations on human win", () => {
  assert.match(html, /<h2 id="overtitle">Game Over<\/h2>/);
  assert.match(html, /aria-label="Game Over"/);
  assert.match(app,
    /humanWon\(human\.role, winner\.side\)/);
  assert.match(app,
    /\$\("overtitle"\)\.textContent = humanVictory\s*\? "Congratulations" : "Game Over";/);
  // Result subtitle line stays under either title.
  assert.match(app, /\$\("overtext"\)\.innerHTML = roleColoredText/);
  // No lowercase Game over remains in shipped text.
  assert.doesNotMatch(app, /Game over/);
  assert.doesNotMatch(html, /Game over/);
});
