import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

function fnBody(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  const next = app.indexOf("\nfunction ", start + 10);
  return app.slice(start, next > start ? next : undefined);
}

function loadBundle() {
  const bundle = readFileSync(
    new URL("../src/bundle.js", import.meta.url), "utf8");
  class El {
    constructor(id = "") {
      this.id = id; this.children = []; this.dataset = {};
      this.style = new Proxy({}, {
        get: (t, k) => k === "setProperty" || k === "removeProperty"
          ? () => {} : t[k],
        set: (t, k, v) => { t[k] = v; return true; },
      });
      this.attrs = {}; this._classes = new Set();
      this.textContent = ""; this.innerHTML = ""; this.title = "";
      this.disabled = false; this.onclick = null;
      this.scrollHeight = 0; this.scrollTop = 0; this.clientHeight = 0;
      this.clientWidth = 800; this.offsetWidth = 70;
      const self = this;
      this.classList = {
        add: (...c) => c.forEach((x) => self._classes.add(x)),
        remove: (...c) => c.forEach((x) => self._classes.delete(x)),
        contains: (c) => self._classes.has(c),
        toggle: (c, force) => {
          const on = force === undefined ? !self._classes.has(c) : !!force;
          on ? self._classes.add(c) : self._classes.delete(c);
          return on;
        },
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k]; }
    addEventListener() {}
    appendChild(c) { this.children.push(c); return c; }
    insertAdjacentHTML(pos, html) { this.innerHTML += html; }
    querySelectorAll() { return []; }
    querySelector() { return null; }
    contains(other) { return other === this; }
    animate() { return { pause() {}, play() {} }; }
    remove() {}
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 100, bottom: 40,
        width: 100, height: 40 };
    }
    closest() { return null; }
  }
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, new El(id));
    return els.get(id);
  };
  const store = new Map();
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      hidden: false,
      getElementById: getEl, querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => new El(),
      createElementNS: () => new El(),
      addEventListener: () => {},
      body: getEl("body"),
      documentElement: Object.assign(new El("html"),
        { requestFullscreen: async () => {} }),
      getAnimations: () => [],
    },
    navigator: {},
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    screen: {}, Image: class {}, performance,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.addEventListener = () => {};
  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: "bundle.js" });
  return { fx: sandbox.__sanguoshaFx, getEl };
}

const card = (uid) => ({ uid, name: "Attack", suit: "spade",
  rank: 7, type: "Basic" });
const general = { name: "Cao Cao", kingdom: "Wei", maxHp: 4,
  skills: [], art: "assets/generals/cao-cao.webp" };

function humanGame(fx, handCount) {
  const human = { seat: 0, name: "Cao Cao", general, kingdom: "Wei",
    role: "Monarch", roleRevealed: true, hp: 4, maxHp: 4,
    hand: Array.from({ length: handCount }, (_, i) => card(i + 1)),
    equipment: {}, judgement: [], alive: true, isHuman: true,
    stats: { ownTurns: 3 } };
  fx.state.game = { players: [human], logLines: [], deck: [],
    discardPile: [], currentSeat: 0, phase: "Play", turnCount: 2 };
  fx.state.mode = 5;
  fx.state.setupActive = false;
  return human;
}

test("v1.31: drawn cards and count wait for the flight", async () => {
  const { fx } = loadBundle();
  fx.settings.botSpeed = 16;
  const human = humanGame(fx, 6);
  fx.state.displayHandCounts = { 0: 4 };
  fx.queueDrawCards(0, 2);
  // Engine already holds 6; the screen still shows 4 and the
  // two drawn cards are held back from the hand render.
  assert.equal(human.hand.length, 6);
  assert.equal(fx.state.displayHandCounts[0], 4);
  assert.equal(fx.state.hiddenHandUids.size, 2);
  fx.flushPendingFx();
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(fx.state.displayHandCounts[0], 6);
  assert.equal(fx.state.hiddenHandUids.size, 0);
  // Then a played card drops the badge as it lands: 4, 6, 5.
  fx.adjustDisplayHandCount(0, -1);
  assert.equal(fx.state.displayHandCounts[0], 5);
});

test("v1.31: queue drain flushes pending flights before render", () => {
  const run = fnBody("runFxQueue");
  assert.ok(run.indexOf("flushPendingFx()") <
    run.indexOf("syncDisplayHandCounts()"),
    "pending flights flush before the deferred render releases");
  assert.match(run, /if \(!S\.pendingFx\.length\) break;/);
  // Auto-label no longer renders around the gate.
  assert.match(fnBody("onPublicActionEvent"), /renderGated\(\);/);
  assert.doesNotMatch(fnBody("onPublicActionEvent"), /\n    render\(\);/);
});

test("v1.31: count deltas ride each flight type", () => {
  // Played card: badge drops on center landing.
  const fly = fnBody("flyCenterEntry");
  assert.match(fly, /adjustDisplayHandCount\(entry\.bySeat, entry\.handDelta/);
  assert.match(fly, /adjustDisplayHandCount\(entry\.fromSeat, entry\.fromDelta/);
  // Equipment conversions and judgement reveals do not drop it.
  const make = fnBody("makeCenterEntry");
  assert.match(make, /removed\.zone === "hand" \? -1 : 0/);
  assert.match(make, /kind === "judgement"/);
  // Discard: drops as cards leave; zone discards pass 0.
  assert.match(fnBody("queueDiscardFlight"),
    /adjustDisplayHandCount\(seat, handDelta\)/);
  assert.match(app, /queueDiscardFlight\(S\.lightningSeat, 1, \{ handDelta: 0 \}\)/);
  assert.match(app, /targetCount: 0/);
  // Take: source drops at departure, recipient rises at landing.
  const taken = fnBody("onCardTakenEvent");
  assert.match(taken, /adjustDisplayHandCount\(event\.fromSeat, sourceDelta\)/);
  assert.match(taken, /adjustDisplayHandCount\(toSeat, recipientDelta\)/);
  assert.match(taken, /event\.skill !== "Legacy"/);
  assert.match(taken, /Axe of Insanity/);
  // Bumper pick and kept center card rise on arrival.
  assert.match(fnBody("queueBumperPick"),
    /adjustDisplayHandCount\(pickerSeat, 1\)/);
  assert.match(fnBody("queueKeptCenterEntry"),
    /kept\.returnDelta = 1/);
  // Tiles read the displayed count, hand hides in-flight cards.
  assert.match(fnBody("tileHTML"), /displayHandCount\(p\)/);
  assert.match(fnBody("renderHand"), /hiddenHandUids\.has\(card\.uid\)/);
});

test("v1.31: log opens at newest and freezes the frame", () => {
  const { fx, getEl } = loadBundle();
  humanGame(fx, 4);
  fx.state.game.logLines = ["one", "two", "three"];
  const logEl = getEl("log");
  logEl.scrollHeight = 1000;
  logEl.clientHeight = 100;
  logEl.scrollTop = 0;
  getEl("logdrawer").classList.add("open");
  fx.scrollLogToNewest();
  assert.equal(logEl.scrollTop, 1000, "opens on the newest line");
  assert.equal(fx.state.logHold, true);
  // A new entry appends below without moving the view, and
  // the pill offers the jump.
  fx.state.game.logLines.push("four");
  fx.renderLog();
  assert.equal(logEl.scrollTop, 1000, "reading window stays frozen");
  assert.equal(getEl("lognew").style.display, "block");
  assert.match(fnBody("scrollLogToNewest"), /logHold = true/);
});

test("v1.31: Turns Alive sits right of Score", () => {
  const { fx, getEl } = loadBundle();
  humanGame(fx, 4);
  fx.renderGameStats();
  const html = getEl("overstats").innerHTML;
  const role = html.indexOf("<th>Role</th>");
  const score = html.indexOf("<th>Score</th>");
  const turns = html.indexOf("<th>Turns Alive</th>");
  const damage = html.indexOf("<th>Damage dealt/received</th>");
  // v3.1.0 score table: Score column, combined damage.
  assert.ok(role >= 0 && score > role && turns > score &&
    damage > turns,
    "column order Role, Score, Turns Alive, Damage dealt/received");
  assert.match(html, /<td>3<\/td>/, "ownTurns value shown");
  assert.match(sw, /sanguosha-v103/);
});
