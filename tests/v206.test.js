import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng, freshStats } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const v206 = css.slice(css.indexOf("/* v2.0.6:"));

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "3.1.9");
  assert.equal(manifest.name, "WTK v3.1.9");
  assert.equal(manifest.short_name, "WTK v3.1.9");
  assert.match(html, /WTK v3\.1\.9/);
  assert.match(html, /Latest version: v3\.1\.9/);
  assert.match(sw, /sanguosha-v99/);
});

test("v2.1.3: hand stacking caps overlap at 50 percent", () => {
  // Step floor is 50 percent of card width in both
  // orientations, so at most 50 percent of a card is covered
  // before the row scrolls.
  assert.match(app,
    /return Math\.max\(cardW \* 0\.5, \(avail - cardW\) \/ \(count - 1\)\)/);
  assert.match(app, /return Math\.max\(cardW \* 0\.5,/);
  assert.doesNotMatch(app, /cardW \* 0\.3, \(avail - cardW\)/);
  const cardW = 140;
  assert.equal(cardW * 0.5, 70);
  assert.ok((cardW - 70) / cardW <= 0.5 + 1e-9);
});

test("v2.1.3: Bumper footer has no strip of its own", () => {
  // The strip was the sticky footer's nested backdrop-filter
  // band over the popup gradient. The final footer rule
  // removes background, filter, border, and shadow, so
  // Confirm sits directly on the popup glass.
  assert.match(v206, /\.bumperfoot\{background:none;border:0;box-shadow:none;/);
  assert.match(v206, /backdrop-filter:none;-webkit-backdrop-filter:none\}/);
  assert.ok(css.lastIndexOf(".bumperfoot{background:none") >
    css.indexOf(".bumperfoot{background:transparent"),
    "the no-strip rule overrides the v2.1.3 footer last");
  // Systemic check: no other popup footer paints a band.
  for (const foot of [".sowingfoot", ".statsfoot", ".screenfoot"]) {
    const rules = css.split(foot).slice(1)
      .map((part) => part.slice(0, part.indexOf("}")));
    for (const rule of rules) {
      assert.doesNotMatch(rule, /backdrop-filter:(?!none)/,
        foot + " carries no backdrop band");
    }
  }
});

async function bumperGame({ seed, sourceSeat, ask, humanHand = [] }) {
  const game = new Game({
    playerCount: 5, humanSeat: 0, rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask,
    },
  });
  await game.setupGame();
  for (const p of game.players) {
    p.general = GENERALS.find((g) => g.name === "Zhang Fei");
    p.name = p.general.name;
    p.kingdom = p.general.kingdom;
    p.gender = p.general.gender;
    p.hand = [];
    p.judgement = [];
    p.equipment = { weapon: null, armor: null,
      plusMount: null, minusMount: null };
    p.alive = true;
    p.flags = {};
    p.stats = freshStats();
    p.isHuman = p.seat === 0;
  }
  game.winner = null;
  game.players[0].hand = [...humanHand];
  const deck = buildDeck();
  const negation = deck.find((c) => c.name === "Negation");
  negation.uid = negation.uid + "-v206-revealed";
  // A Peach outranks Negation for the bot caster pick, so
  // the revealed Negation survives until the human chooser.
  const peach = deck.find((c) => c.name === "Peach");
  const fillers = [peach,
    ...deck.filter((c) => c.name === "Attack").slice(0, 3)]
    .map((c, i) => ({ ...c, uid: "v206-fill-" + i }));
  const revealed = [negation, ...fillers];
  game.deck = [...revealed].reverse();
  game.currentSeat = sourceSeat;
  const bumper = buildDeck().find((c) => c.name === "Bumper Harvest");
  return { game, bumper, negation };
}

test("v2.1.3: Negation picked from Bumper Harvest prompts later", async () => {
  // Human holds a Negation and skips the first window, then
  // picks the revealed Negation. The earlier skip was chosen
  // without the new card, so the next chooser window must
  // prompt again with the current hand.
  const held = buildDeck().find((c) => c.name === "Negation");
  held.uid = held.uid + "-v206-held";
  const windows = [];
  let negationUid = null;
  const { game, bumper, negation } = await bumperGame({
    seed: 206, sourceSeat: 4, humanHand: [held],
    ask: async (prompt) => {
      if (prompt.kind === "respond" && prompt.need === "Negation") {
        windows.push(prompt.targetSeat);
        if (prompt.targetSeat === 4) return { skipRound: true };
        if (prompt.targetSeat === 1 &&
            prompt.options.some((o) => o.cardUid === negationUid)) {
          return { cardUids: [negationUid] };
        }
        return { cardUids: [] };
      }
      if (prompt.kind === "chooseOption") {
        return { optionId: negationUid };
      }
      return {};
    },
  });
  negationUid = negation.uid;
  await game.resolveSpell(game.players[4], bumper, "Bumper Harvest", []);
  assert.deepEqual(windows.slice(0, 2), [4, 1],
    "skip, own window auto-skipped, fresh prompt after pick");
  assert.ok(game.discardPile.some((c) => c.uid === negationUid),
    "the picked Negation was playable in the same resolution");
  assert.ok(!game.bumperHarvest.picks.some((pick) => pick.seat === 1),
    "seat 1 pick was negated by the just-picked Negation");
});

test("v2.1.3: caster picking Negation prompts despite auto-skip", async () => {
  // Human casts Bumper Harvest with auto-skip on and picks
  // Negation first. Later windows must still prompt so the
  // caster may deny another player the pick.
  const windows = [];
  let negationUid = null;
  const { game, bumper, negation } = await bumperGame({
    seed: 207, sourceSeat: 0,
    ask: async (prompt) => {
      if (prompt.kind === "respond" && prompt.need === "Negation") {
        windows.push(prompt.targetSeat);
        return { cardUids: [] };
      }
      if (prompt.kind === "chooseOption") {
        return { optionId: negationUid };
      }
      return {};
    },
  });
  negationUid = negation.uid;
  game.autoSkipOwnNegation = true;
  await game.resolveSpell(game.players[0], bumper, "Bumper Harvest", []);
  assert.ok(windows.includes(1),
    "later chooser window prompts the caster holding picked Negation");
  // App layer clears its stored skip on the same pick event.
  assert.match(app,
    /event\.pickedCard\.name === "Negation"\) \{\s*S\.negationSkip = null;/);
});
