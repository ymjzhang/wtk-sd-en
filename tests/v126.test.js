import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");

function fnBody(name) {
  const start = app.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  const next = app.indexOf("\nfunction ", start + 10);
  return app.slice(start, next < 0 ? undefined : next);
}

test("v1.26: Bumper Harvest claims before the card travels", () => {
  const body = fnBody("queueBumperPick");
  const claim = body.indexOf("renderBumper()");
  const beat = body.indexOf("await sleep(");
  const flight = body.indexOf("animateBumperPick(");
  assert.ok(claim >= 0 && beat > claim && flight > beat,
    "name marking renders, a beat passes, then the card flies");
  // Both the structured event and the log fallback use it.
  assert.equal(app.split("queueBumperPick(spec,").length - 1, 3,
    "definition plus both call sites");
  assert.ok(!/pendingFx\.push\(\(\) => queueFx\(\s*\(\) => animateBumperPick/.test(app),
    "no path flies the card before claiming it");
});

test("v1.26: declared card lands before its arrow names the target", () => {
  const body = fnBody("queueCenterFx");
  const sweep = body.indexOf("animateCenterSpecs(");
  const declare = body.indexOf("flyCenterEntry(");
  const arrow = body.indexOf("drawArrows(");
  assert.ok(sweep >= 0 && declare > sweep && arrow > declare,
    "discard sweep, card placed face up, then arrow");
  assert.ok(!body.includes("Promise.all"),
    "flight and arrow never run in parallel");
});

test("v1.26: End Turn yield predicate, exact v1.25 failure path", () => {
  const body = fnBody("promptYieldsEndTurn");
  assert.match(body, /p\.kind !== "playAction"\) return true/);
  assert.match(body,
    /selectedAction \|\| p\.activeGroup \|\| p\.variantActions/);
  // renderPrompt keys the class on the predicate, not on the
  // mere existence of prompt buttons. Base Play Phase always
  // has Cancel and Confirm; that was the strand.
  assert.match(app,
    /classList\.toggle\("prompt-active",\s*btns\.children\.length > 0 && promptYieldsEndTurn\(p\)\)/);
  assert.ok(!/prompt-active",\s*btns\.children\.length > 0\)/.test(app));
  // The yield must beat the inline visibility render() sets.
  assert.match(css,
    /body\.prompt-active #endbtn\{visibility:visible !important;opacity:\.42;filter:grayscale\(\.7\);pointer-events:none !important\}/);
});

test("v1.26: every yield state has a way back", () => {
  // Cancel paths clear the selection and re-render, which
  // re-evaluates the predicate and restores End Turn.
  assert.match(fnBody("cancelPlaySelection"), /selectedAction = null/);
  assert.match(app, /makePromptButton\("Cancel"/);
  // Answering any prompt clears pending and re-renders.
  const finish = fnBody("finishPending");
  assert.match(finish, /S\.pending = null/);
  assert.match(finish, /render\(\)/);
  // End Turn enablement is recomputed from pending every render.
  assert.match(app,
    /\$\("endbtn"\)\.disabled = !\(p && p\.kind === "playAction" &&\s*!promptYieldsEndTurn\(p\)\);/);
  // New game and home clear every yield class explicitly.
  assert.equal(
    app.split('"prompt-active",').length - 1 +
    app.split('"prompt-active"\n').length - 1 >= 2, true);
  assert.match(app, /classList\.remove\("ingame", "prompt-active",/);
  // Resuming from pause revives a takeover answer that woke
  // paused, so takeover plus rotate cannot strand a prompt.
  const pause = fnBody("setPaused");
  assert.match(pause, /wasPaused && !paused/);
  assert.match(pause, /scheduleTakeoverAnswer\(\)/);
  // Skill and prompt buttons are rebuilt per render, never
  // left disabled by a previous state.
  assert.match(fnBody("renderActions"), /wrap\.innerHTML = ""/);
  assert.match(app, /btns\.innerHTML = ""/);
});

test("v1.26: shipped bundle predicate transitions, DOM stub", () => {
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
    querySelectorAll() { return []; }
    querySelector() { return null; }
    contains(other) { return other === this; }
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40 };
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
      getElementById: getEl, querySelectorAll: () => [],
      querySelector: () => null, createElement: () => new El(),
      createElementNS: () => new El(), addEventListener: () => {},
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

  const yields = sandbox.__sanguoshaFx.promptYieldsEndTurn;
  assert.equal(typeof yields, "function");
  // The exact strand: base Play Phase, Cancel and Confirm up,
  // End Turn must stay live.
  assert.equal(yields({ kind: "playAction" }), false);
  // Selection in progress yields, cancel restores.
  const p = { kind: "playAction", selectedAction: { id: 1 } };
  assert.equal(yields(p), true);
  p.selectedAction = null;
  assert.equal(yields(p), false, "cancel path restores End Turn");
  assert.equal(yields({ kind: "playAction", activeGroup: {} }), true);
  assert.equal(yields({ kind: "playAction", variantActions: [] }), true);
  // Every other prompt yields; no prompt never does.
  for (const kind of ["respond", "chooseCards", "chooseTarget",
    "chooseOption", "takeCard", "yesNo"]) {
    assert.equal(yields({ kind }), true, kind);
  }
  assert.equal(yields(null), false);
});
