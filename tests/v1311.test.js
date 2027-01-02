import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

function fnBody(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  const rest = app.slice(start + 10);
  const m = rest.match(/\n(async )?function /);
  const next = m ? start + 10 + m.index : -1;
  return app.slice(start, next > start ? next : undefined);
}

function loadBundle() {
  const bundle = readFileSync(
    new URL("../src/bundle.js", import.meta.url), "utf8");
  const thinkingEls = [];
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
      this.disabled = false; this.onclick = null; this.className = "";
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
    appendChild(c) {
      this.children.push(c);
      if (c.className === "thinking") thinkingEls.push(c);
      return c;
    }
    insertAdjacentHTML(pos, html) { this.innerHTML += html; }
    querySelectorAll() { return []; }
    querySelector() { return null; }
    contains(other) { return other === this; }
    animate() { return { pause() {}, play() {} }; }
    remove() {
      const i = thinkingEls.indexOf(this);
      if (i >= 0) thinkingEls.splice(i, 1);
    }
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
  const seatEls = [0, 1, 2].map((seat) => {
    const el = new El("seat" + seat);
    el.dataset.seat = String(seat);
    return el;
  });
  const store = new Map();
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    queueMicrotask,
    document: {
      hidden: false,
      getElementById: getEl,
      querySelectorAll: (sel) => sel.includes("[data-seat]") ? seatEls
        : sel === ".thinking" ? [...thinkingEls] : [],
      querySelector: (sel) => {
        const m = sel.match(/data-seat="(\d+)"/);
        return m ? seatEls[Number(m[1])] : null;
      },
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
  sandbox.window.innerWidth = 852;
  sandbox.window.innerHeight = 393;
  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: "bundle.js" });
  return { fx: sandbox.__sanguoshaFx, seatEls, thinkingEls };
}

function game(fx) {
  const general = { name: "Cao Cao", kingdom: "Wei", maxHp: 4,
    skills: [], art: "assets/generals/cao-cao.webp" };
  const mk = (seat, name, isHuman) => ({ seat, name, general,
    kingdom: "Wei", role: seat === 1 ? "Monarch" : "Rebel",
    roleRevealed: seat === 1, hp: 4, maxHp: 4, hand: [],
    equipment: {}, judgement: [], alive: true, isHuman });
  fx.state.game = {
    players: [mk(0, "Human", true), mk(1, "Attacker", false),
      mk(2, "Target", false)],
    logLines: [], deck: [], discardPile: [], currentSeat: 1,
    phase: "Play", turnCount: 2,
  };
  fx.state.mode = 5;
  fx.state.setupActive = false;
  fx.state.deciderSeat = 1;
  fx.state.displayedDeciderSeat = 1;
  fx.state.renderedDeciderSeat = 1;
  fx.state.deciderRenderedAt = performance.now();
}

test("v1.31.1: border and thinking wait for the arrow", async () => {
  const { fx, seatEls, thinkingEls } = loadBundle();
  fx.settings.botSpeed = 16;
  game(fx);
  const seen = [];
  // The Attack flight and arrow occupy the queue first.
  fx.state.fxQueue.push({ fn: async () => {
    seen.push(["arrow", fx.state.displayedDeciderSeat,
      fx.activeSeat(), fx.thinkingSeat()]);
    await new Promise((r) => setTimeout(r, 30));
    seen.push(["arrow-end", fx.state.displayedDeciderSeat]);
  } });
  fx.runFxQueue();
  // The log handler names the target as decider and commits
  // at the handler boundary, behind the arrow job.
  fx.setDecider(2);
  fx.commitScheduledDecider();
  assert.equal(fx.state.deciderSeat, 2, "logical decider advances");
  assert.equal(fx.state.displayedDeciderSeat, 1,
    "displayed border holds on the attacker");
  assert.equal(fx.activeSeat(), 1);
  assert.equal(fx.thinkingSeat(), 1);
  await fx.waitFxGate({ dwell: false });
  assert.deepEqual(seen, [["arrow", 1, 1, 1], ["arrow-end", 1]]);
  assert.equal(fx.state.displayedDeciderSeat, 2,
    "border lands on the target after the arrow");
  assert.equal(fx.thinkingSeat(), 2);
  assert.ok(seatEls[2]._classes.has("current"));
  assert.ok(!seatEls[1]._classes.has("current"));
  assert.equal(thinkingEls.length, 1);
  assert.match(thinkingEls[0].textContent, /Target is thinking/);
});

test("v1.31.1: Dodge flight returns the border after landing", async () => {
  const { fx } = loadBundle();
  fx.settings.botSpeed = 16;
  game(fx);
  fx.state.deciderSeat = 2;
  fx.state.displayedDeciderSeat = 2;
  fx.state.fxQueue.push({ fn: async () => {
    assert.equal(fx.state.displayedDeciderSeat, 2,
      "border stays on the target while the Dodge flies");
    await new Promise((r) => setTimeout(r, 20));
  } });
  fx.runFxQueue();
  fx.setDecider(1);
  fx.commitScheduledDecider();
  assert.equal(fx.state.displayedDeciderSeat, 2);
  await fx.waitFxGate({ dwell: false });
  assert.equal(fx.state.displayedDeciderSeat, 1,
    "border returns to the attacker after the Dodge lands");
  assert.equal(fx.thinkingSeat(), 1);
});

test("v1.31.1: adjacent border jobs coalesce to the decider", async () => {
  const { fx } = loadBundle();
  fx.settings.botSpeed = 16;
  game(fx);
  // Spell target, then the human Negation prompt in the same
  // beat with no animation between the two border jobs.
  fx.setDecider(2);
  fx.commitScheduledDecider();
  fx.setDecider(0);
  fx.commitScheduledDecider();
  assert.deepEqual(
    Array.from(fx.state.fxQueue, (item) => item.deciderSeat), [2, 0]);
  await fx.waitFxGate({ dwell: false });
  assert.equal(fx.state.displayedDeciderSeat, 0,
    "only the seat actually deciding shows");
});

test("v1.31.1: every border path queues behind its animation", () => {
  // Gated renders never move the border.
  assert.doesNotMatch(fnBody("renderGated"), /applyDeciderBorder/);
  assert.match(fnBody("applyDeciderBorder"),
    /S\.displayedDeciderSeat/);
  assert.doesNotMatch(fnBody("applyDeciderBorder"),
    /logicalDeciderSeat|activeSeat\(\)/);
  // Each log line commits its border job after its flight
  // and arrow queue, so Attack, target border, Dodge flight,
  // attacker border stay separate beats in one engine stack.
  assert.match(fnBody("processNewLogLines"),
    /processLogLine\(line\);\s*commitScheduledDecider\(\);/);
  // Card flight lands before the arrow draws, border job after.
  const center = fnBody("queueCenterFx");
  assert.ok(center.indexOf("flyCenterEntry") <
    center.indexOf("drawArrows"));
  // Prompts commit the border job before the gate, and the
  // gate dwells from the rendered border before rendering.
  const ask = app.slice(app.indexOf("async function ask(prompt"),
    app.indexOf("function renderChooseCardsModal"));
  assert.ok((ask.match(/commitScheduledDecider\(\)/g) || []).length >= 3,
    "auto, takeover, and human prompt paths commit");
  assert.ok(ask.lastIndexOf("commitScheduledDecider()") <
    ask.indexOf("return new Promise((resolve)"));
  const gate = fnBody("waitFxGate");
  assert.match(gate, /fxMs\(520, 200, 1050\)/);
  assert.match(gate, /S\.deciderRenderedAt/);
  // Engine events commit at their boundary: Monarch helper
  // asks, Bumper Harvest chooser, dying rescue, Sowing
  // Distrust, and card takes.
  for (const fn of ["onMonarchHelpEvent(event)",
      "onBumperHarvestEvent(event)", "onCardTakenEvent(event)",
      "onSowingDistrustEvent(event)", "onDyingRescueEvent(event)"]) {
    assert.match(app, new RegExp(
      fn.replace(/[()]/g, "\\$&") + ";\\s*commitScheduledDecider\\(\\);"),
      fn);
  }
  // Thinking text follows the displayed seat, and the speed
  // dial scales the arrow the border job waits behind.
  assert.match(fnBody("thinkingSeat"), /S\.displayedDeciderSeat/);
  assert.match(fnBody("drawArrows"), /fxMs\(800, 260, 1700\)/);
  assert.match(sw, /sanguosha-v103/);
});
