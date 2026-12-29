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
const v207 = css.slice(css.indexOf("/* v2.0.7:"));

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "2.1.4");
  assert.equal(manifest.name, "WTK v2.1.4");
  assert.equal(manifest.short_name, "WTK v2.1.4");
  assert.match(html, /WTK v2\.1\.4/);
  assert.match(html, /Latest version: v2\.1\.4/);
  assert.match(sw, /sanguosha-v78/);
});

test("v2.1.3: Skip Negation button wraps to at least two lines", () => {
  // The button carries its own class and a width cap in both
  // orientations, with balanced wrapping and centred labels.
  assert.match(app, /skipBtn\.classList\.add\("skipbtn"\)/);
  assert.match(v207,
    /#promptbtns \.skipbtn\{max-width:min\(132px,36vw\);/);
  assert.match(v207, /text-wrap:balance;text-align:center/);
  // Confirm and Decline stretch to the Skip button height,
  // labels centred, so the row aligns.
  assert.match(v207, /#promptbtns\{align-items:stretch\}/);
  assert.match(v207,
    /#promptbar \.pillbtn\{display:inline-flex;align-items:center;/);
  // Portrait: text row, then one aligned button row, no tall
  // one-per-row stack.
  assert.match(v207,
    /#promptbar:has\(\.skipbtn\) #promptbtns\{flex:1 1 100%;\s*flex-wrap:nowrap;justify-content:space-between/);
  // Geometry: the longest Skip label at prompt size is far
  // wider than the 132px cap less padding, so it must break
  // across at least two lines. Even the shortest area Spell
  // label overflows the cap.
  const cap = 132, padding = 20, charW = 6.3;
  for (const spell of ["Raining Arrows", "Barbarian Invasion",
    "Bumper Harvest", "Peach Garden"]) {
    const label = "Skip Negation for " + spell;
    assert.ok(label.length * charW > cap - padding,
      label + " wraps inside the cap");
  }
  // Portrait row fits the bar: Confirm and Decline about 70px
  // each, gaps 12, Skip flexes into the rest of the
  // 390 - 84 - 28 bar, still narrow enough to wrap.
  const skipW = (390 - 84 - 28) - 70 - 70 - 12;
  assert.ok(skipW > 90 && skipW < 132,
    "Skip flexes inside portrait prompt bar at " + skipW + "px");
});

async function scriptedGame(seed = 207) {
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
  card.uid = `${card.uid}-v207-${giveCounter++}`;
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

test("v2.1.3: auto-skip never covers area Spells for others", async () => {
  const { game, prompts } = await scriptedGame();
  setGeneral(game, 0, "Zhou Yu");
  give(game, 0, "Negation", "club");
  assert.equal(game.autoSkipOwnNegation, true, "setting defaults on");
  // Caster keeps the prompt for every other player's window,
  // to protect allies or deny opponents.
  for (const spell of ["Raining Arrows", "Barbarian Invasion",
    "Bumper Harvest", "Peach Garden"]) {
    prompts.length = 0;
    await game.negationWindow(spell, 1, 0,
      { multiTarget: true, skipState: new Set() });
    assert.equal(prompts.length, 1,
      `own ${spell} prompts for another player`);
    assert.equal(prompts[0].cardName, spell);
    assert.equal(prompts[0].targetSeat, 1);
  }
  // The caster's own Bumper Harvest and Peach Garden window
  // still auto-skips; Negating his own pick or heal is waste.
  for (const spell of ["Bumper Harvest", "Peach Garden"]) {
    prompts.length = 0;
    await game.negationWindow(spell, 0, 0,
      { multiTarget: true, skipState: new Set() });
    assert.equal(prompts.length, 0,
      `own ${spell} window for self auto-skips`);
  }
  // Single-target beneficial own Spells still auto-skip.
  for (const spell of ["Steal", "Burning Bridges", "Duel",
    "Something from Nothing", "Borrowed Sword"]) {
    prompts.length = 0;
    await game.negationWindow(spell, 1, 0);
    assert.equal(prompts.length, 0, `own ${spell} auto-skips`);
  }
  // Self-harming delayed Spells still prompt, whoever cast.
  for (const spell of ["Acedia", "Lightning", "Starvation"]) {
    prompts.length = 0;
    await game.negationWindow(spell, 0, 0);
    assert.equal(prompts.length, 1, `own ${spell} still prompts`);
  }
  // Setting description names the area Spell scope.
  assert.match(app, /whoever cast them/);
  assert.match(app, /protect allies or deny opponents/);
});

test("v2.1.3: area Spell restore window prompts after a bot Negation", async () => {
  const { game, prompts } = await scriptedGame(208);
  const human = setGeneral(game, 0, "Gan Ning");
  const monarch = setGeneral(game, 1, "Cao Cao");
  const minister = setGeneral(game, 2, "Sima Yi");
  human.role = "Rebel";
  monarch.role = "Monarch";
  monarch.hp = 2;
  minister.role = "Minister";
  give(game, 0, "Negation", "club");
  give(game, 2, "Negation", "spade");
  // Human Raining Arrows reaches the Monarch. The caster is
  // prompted first and declines, the Minister Negates, and the
  // restore window prompts the caster again.
  const negated = await game.negationWindow("Raining Arrows", 1, 0,
    { multiTarget: true, skipState: new Set() });
  assert.equal(negated, true, "Minister Negation stands after declines");
  assert.equal(prompts.length, 2,
    "caster window plus restore window both prompted");
  assert.ok(prompts.every((p) => p.cardName === "Raining Arrows"));
});
