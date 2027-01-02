import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, seededRng, freshStats } from "../src/engine.js";
import { GENERALS, buildDeck } from "../src/data.js";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const engine = readFileSync(
  new URL("../src/engine.js", import.meta.url), "utf8");

function layer(name) {
  const m = css.match(new RegExp(name + ":(\\d+);"));
  assert.ok(m, name + " defined in the layer scale");
  return Number(m[1]);
}

test("prompt bar layers above public popups and the banner", () => {
  assert.ok(layer("--z-prompt") > layer("--z-public"),
    "a pending prompt can never sit under Bumper Harvest");
  assert.ok(layer("--z-prompt") > layer("--z-banner"));
  assert.ok(layer("--z-prompt") < layer("--z-skillmodal"),
    "modals still cover the prompt bar");
  assert.match(css, /#promptbar\{[^}]*z-index:var\(--z-prompt\)/);
  assert.match(css, /#bumperpopup,#sowingpopup\{z-index:var\(--z-public\)\}/);
});

test("public popups stay visible behind the prompt", () => {
  // Jason's correction: reveal before Negation windows is
  // correct order, and the revealed cards stay in view while
  // the Negation decision is pending. Only the layer was
  // wrong, so no popup hides for a foreign prompt.
  assert.ok(!app.includes("publicPopupYields"),
    "no popup-yield hiding");
  assert.match(app, /if \(!bumper \|\| S\.setupActive\) \{/,
    "Bumper Harvest render is not gated on the pending prompt");
  const sowing = engine.slice(engine.indexOf('if (skill === "Sowing Distrust")'));
  assert.ok(!sowing.slice(0, 3000).includes("negationWindow"),
    "Sowing Distrust opens no Negation window");
});

async function humanGame(seed, ask) {
  const game = new Game({
    playerCount: 5, humanSeat: 0, rng: seededRng(seed),
    adapter: {
      humanPickGeneral: async (options) => options[0].id,
      ask,
    },
  });
  await game.setupGame();
  return game;
}

test("Bumper Harvest: Negation window runs before that chooser picks", async () => {
  // Jason's screenshot state: a bot casts Bumper Harvest, the
  // human holds Negation, and the first chooser's Negation
  // window is pending. Per Q5 and Q8 the cards reveal at cast
  // and windows run sequentially per chooser; the window must
  // still complete before that chooser's pick begins.
  const order = [];
  let negationCard;
  const game = await humanGame(293, async (prompt) => {
    if (prompt.kind === "respond" && prompt.need === "Negation") {
      order.push("negation:" + prompt.targetSeat);
      if (prompt.targetSeat !== 0) {
        assert.equal(prompt.allowSkipRound, true,
          "Skip Negation is offered on the multi-target window");
        return { skipRound: true };
      }
      return { cardUids: [] };
    }
    if (prompt.kind === "chooseOption") {
      return { optionId: prompt.options[0].id };
    }
    return {};
  });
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
  negationCard = buildDeck().find((c) => c.name === "Negation");
  negationCard.uid = negationCard.uid + "-v1293";
  game.players[0].hand.push(negationCard);
  const revealed = buildDeck().slice(0, 5)
    .map((c, i) => ({ ...c, uid: "v1293-" + i }));
  game.deck = [...revealed].reverse();
  game.currentSeat = 1;
  game.adapter.onBumperHarvest = (event) => {
    if (event.type === "bumperHarvestAsk"
      || event.type === "bumperHarvestPick") {
      order.push(event.type + ":" + event.chooserSeat);
    }
  };
  const bumper = buildDeck().find((c) => c.name === "Bumper Harvest");
  await game.resolveSpell(game.players[1], bumper, "Bumper Harvest", []);
  assert.equal(order[0], "negation:1",
    "the caster's Negation window opens first");
  assert.ok(order.indexOf("negation:1")
    < order.indexOf("bumperHarvestAsk:1"),
    "no pick begins while that Negation decision is pending");
  assert.ok(order.includes("bumperHarvestPick:0"),
    "the human still picks when the effect reaches them");
});
