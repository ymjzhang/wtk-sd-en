import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { Game, seededRng } from "../src/engine.js";
import { ALL_CARD_INFO, ALL_GENERALS, buildDeck } from "../src/data.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const engine = readFileSync(new URL("../src/engine.js", import.meta.url), "utf8");
const bundle = readFileSync(new URL("../src/bundle.js", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(
  new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(
  new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const changes = readFileSync(
  new URL("../docs/CHANGES.md", import.meta.url), "utf8");

test("v3.0.2 home: Expansion label, no counts line, no Fullscreen", () => {
  // v3.1.0 pack name drops the Pack suffix on the toggle.
  assert.match(html, /Strategem of Warfare Expansion</);
  assert.match(html, /aria-label="Strategem of Warfare Expansion"/);
  assert.doesNotMatch(html, /Expansion Pack/);
  assert.ok(!html.includes("expansioncounts"));
  assert.ok(!app.includes("expansioncounts"));
  assert.ok(!html.includes('id="startfullbtn"'));
  assert.ok(!html.includes(">Fullscreen<"));
  assert.doesNotMatch(app, /goFullscreen|startfullbtn/);
  // One line: label, state, switch only.
  const toggle = html.slice(html.indexOf('id="expansiontoggle"'),
    html.indexOf('class="screenfoot"'));
  assert.equal((toggle.match(/<span/g) || []).length, 3);
});

test("v3.0.2 home toggle widths never exceed the mode tiles", () => {
  // Desktop landscape: tiles min(300px,41vw) each, 22px gap.
  assert.match(css,
    /\.expansiontoggle\{width:min\(622px,calc\(82vw \+ 22px\),92vw\)\}/);
  for (const w of [800, 1024, 1280, 1440, 1920]) {
    const combined = Math.min(300, 0.41 * w) * 2 + 22;
    const toggle = Math.min(622, 0.82 * w + 22, 0.92 * w);
    assert.ok(toggle <= combined + 0.001, `desktop ${w}`);
  }
  // Landscape phones: tiles min(260px,38vw), gap at least 14px.
  assert.match(css,
    /@media \(orientation:landscape\) and \(\(pointer:coarse\) or \(max-height:560px\)\)\{\s*\.expansiontoggle\{width:min\(520px,calc\(76vw \+ 14px\),92vw\)\}/);
  for (const w of [568, 667, 740, 844, 852, 932, 1024]) {
    const combined = Math.min(260, 0.38 * w) * 2 + 14;
    const toggle = Math.min(520, 0.76 * w + 14, 0.92 * w);
    assert.ok(toggle <= combined + 0.001, `landscape ${w}`);
  }
  // Portrait: same width as a mode tile, exactly.
  assert.match(css,
    /\.expansiontoggle\{width:min\(320px,80vw\)\}/);
  assert.match(css, /\.modecard\{[^}]*width:min\(320px,80vw\)/);
});

test("v3.0.2 version stamps agree", () => {
  assert.equal(pkg.version, "3.2.3");
  assert.equal(manifest.name, "WTK v3.2.3");
  assert.equal(manifest.short_name, "WTK v3.2.3");
  assert.match(html, /<title>WTK v3.2.3<\/title>/);
  assert.match(html, /Latest version: v3.2.3/);
  assert.match(sw, /sanguosha-v103/);
  assert.match(readme, /\*\*Current Version:\*\* v3.2.3/);
  assert.match(changes, /## v3.0.7/);
});

function loadBundle() {
  class El {
    constructor(id = "") {
      this.id = id;
      this.children = [];
      this.dataset = {};
      this.style = new Proxy({}, {
        get: (t, k) => k === "setProperty" || k === "removeProperty"
          ? () => {} : t[k],
        set: (t, k, v) => { t[k] = v; return true; },
      });
      this.attrs = {};
      this._classes = new Set();
      this.textContent = "";
      this.innerHTML = "";
      this.title = "";
      this.disabled = false;
      this.onclick = null;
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
    contains(other) {
      return other === this || this.children.includes(other);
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
  for (const m of html.matchAll(/id="([\w-]+)"[^>]*class="([^"]*)"/g)) {
    m[2].split(/\s+/).forEach((c) => c && getEl(m[1])._classes.add(c));
  }
  getEl("headmenu").children = [getEl("homebtn"), getEl("rulesbtn"),
    getEl("settingsbtn"), getEl("takeoverbtn"), getEl("resumebtn")];
  const docListeners = {};
  const store = new Map();
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      getElementById: getEl,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => new El(),
      createElementNS: () => new El(),
      addEventListener: (ev, fn) => {
        (docListeners[ev] ||= []).push(fn);
      },
      body: getEl("body"),
      documentElement: new El("html"),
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
    screen: {},
    Image: class {},
    performance,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.addEventListener = () => {};
  vm.createContext(sandbox);
  vm.runInContext(bundle, sandbox, { filename: "bundle.js" });
  const click = (el) =>
    el.onclick && el.onclick({ target: el, stopPropagation() {} });
  const docClick = (target) =>
    (docListeners.click || []).forEach((fn) => fn({ target }));
  const escape = () =>
    (docListeners.keydown || []).forEach((fn) => fn({ key: "Escape" }));
  return { sandbox, getEl, click, docClick, escape };
}

test("v3.0.2 pause: Game Log never resumes, any overlay stack", () => {
  const { sandbox, getEl, click, docClick, escape } = loadBundle();
  const paused = () => sandbox.__sanguoshaFx.isPaused();
  const burger = getEl("hamburgerbtn"), menu = getEl("headmenu");
  const log = getEl("logdrawer");

  // Unpaused: log opens and closes without pausing.
  click(getEl("logbtn"));
  assert.equal(log.classList.contains("open"), true);
  assert.equal(paused(), false, "log alone does not pause");
  click(getEl("logbtn"));
  assert.equal(log.classList.contains("open"), false);
  assert.equal(paused(), false);

  // Hamburger pause, then Game Log: still paused, dropdown
  // still open behind; closing the log returns to it.
  click(burger);
  assert.equal(paused(), true);
  click(getEl("logbtn"));
  assert.equal(log.classList.contains("open"), true);
  assert.equal(menu.classList.contains("open"), true);
  assert.equal(paused(), true, "log over dropdown stays paused");
  click(getEl("closelog"));
  assert.equal(log.classList.contains("open"), false);
  assert.equal(menu.classList.contains("open"), true);
  assert.equal(paused(), true);
  click(getEl("resumebtn"));
  assert.equal(paused(), false, "Resume still releases");

  // Hamburger, Settings, then Game Log: paused behind
  // Settings; closing the log returns to Settings.
  click(burger); click(getEl("settingsbtn"));
  assert.equal(getEl("settingsview").classList.contains("open"), true);
  assert.equal(paused(), true);
  click(getEl("logbtn"));
  assert.equal(log.classList.contains("open"), true);
  assert.equal(getEl("settingsview").classList.contains("open"), true);
  assert.equal(paused(), true, "log over Settings stays paused");
  escape();
  assert.equal(log.classList.contains("open"), false,
    "Escape closes the log first");
  assert.equal(getEl("settingsview").classList.contains("open"), true);
  assert.equal(paused(), true);
  click(getEl("closesettings"));
  assert.equal(menu.classList.contains("open"), true);
  assert.equal(paused(), true);
  click(getEl("resumebtn"));
  assert.equal(paused(), false);

  // Rules and leave confirmation behave the same way.
  for (const [btn, view, close] of [
    ["rulesbtn", "rulesview", "closerules"],
    ["homebtn", "menupopup", "cancelhome"],
  ]) {
    click(burger); click(getEl(btn));
    assert.equal(getEl(view).classList.contains("open"), true);
    click(getEl("logbtn"));
    assert.equal(paused(), true, `log over ${view} stays paused`);
    click(getEl("logbtn"));
    assert.equal(getEl(view).classList.contains("open"), true);
    assert.equal(paused(), true);
    click(getEl(close));
    assert.equal(menu.classList.contains("open"), true);
    assert.equal(paused(), true);
    click(getEl("resumebtn"));
    assert.equal(paused(), false);
  }

  // Backdrop click closing Settings reopens the dropdown and
  // the same click must not fall through to an outside-tap
  // resume.
  click(burger); click(getEl("settingsbtn"));
  click(getEl("settingsview"));
  docClick(getEl("settingsview"));
  assert.equal(menu.classList.contains("open"), true);
  assert.equal(paused(), true, "backdrop close keeps the pause");
  click(getEl("resumebtn"));
  assert.equal(paused(), false);

  // Outside tap on the table still resumes the dropdown.
  click(burger);
  assert.equal(paused(), true);
  docClick(getEl("table"));
  assert.equal(menu.classList.contains("open"), false);
  assert.equal(paused(), false);

  // Source audit: the log handler touches no pause state.
  // Explicit Resume, home, and new game clear every reason.
  const logHandler = app.slice(app.indexOf('$("logbtn").onclick'),
    app.indexOf('$("closelog").onclick'));
  assert.doesNotMatch(logHandler, /closeHeadMenu|setPaused/);
  assert.match(app, /function clearPauseReasons\(\)/);
  assert.equal((app.match(/clearPauseReasons\(\)/g) || []).length, 4,
    "definition plus resumeGame, goHome, and startGame only");
});

test("v3.0.2 card text fits the border for every card", () => {
  const nameSrc = app.slice(app.indexOf("function cardNameFontCqw"),
    app.indexOf("function cardFootFontCqw"));
  const footSrc = app.slice(app.indexOf("function cardFootFontCqw"),
    app.indexOf("// Role colors live once"));
  const cardNameFontCqw = new Function(
    nameSrc + "; return cardNameFontCqw;")();
  const cardFootFontCqw = new Function(
    footSrc + "; return cardFootFontCqw;")();
  // Name budget: head padding 5cqw each side, suit block about
  // 13cqw, gaps; the longest word must fit about 68cqw at a
  // bold average glyph width of 0.62em. Starvation, 10
  // letters, stays on one line.
  for (const name of Object.keys(ALL_CARD_INFO)) {
    const size = cardNameFontCqw(name);
    const longest = Math.max(...name.split(/\s+/).map((w) => w.length));
    assert.ok(longest * size * 0.62 <= 70,
      `${name} longest word fits at ${size}cqw`);
    assert.ok(size >= 6, `${name} stays legible`);
  }
  assert.ok(cardNameFontCqw("Starvation") < 10,
    "Starvation shrinks to one line");
  assert.equal(cardNameFontCqw("Attack"), 14.5);
  // Footer budget: type plus detail inside 90cqw of inner
  // width at 0.72em and 0.56em average glyphs.
  const details = new Set();
  for (const info of Object.values(ALL_CARD_INFO)) {
    const type = info.type.toUpperCase();
    const detail = info.range ? `Range ${info.range}`
      : info.mount ? `${info.mount} Mount`
      : info.subtype === "Armor" ? "Armor" : "";
    if (detail) details.add(detail);
    const size = cardFootFontCqw(type, detail);
    const width = type.length * size * 0.72 +
      (detail ? detail.length * size * 0.56 + size * 0.6 : 0);
    assert.ok(width <= 90, `${type} ${detail} fits at ${size}cqw`);
    assert.ok(size >= 6, `${type} ${detail} stays legible`);
  }
  assert.ok(details.has("+1 Mount") && details.has("-1 Mount"));
  assert.ok([...details].some((d) => d.startsWith("Range ")));
  assert.ok(cardFootFontCqw("EQUIPMENT", "+1 Mount") < 9.5,
    "mount footer shrinks inside the border");
  assert.ok(cardFootFontCqw("EQUIPMENT", "Range 2") < 9.5);
  // The face stamps the computed sizes; CSS keeps words whole.
  assert.match(app, /class="cname" style="font-size:/);
  assert.match(app, /class="ctype" style="font-size:/);
  assert.match(app, /class="crange" style="font-size:/);
  assert.match(css, /\.card,\.showcard,\.pickcard,\.tc-card,\.sgcard\{overflow:hidden\}/);
  assert.match(css, /word-break:normal;hyphens:none/);
  assert.doesNotMatch(css, /\.cname\{[^}]*overflow-wrap:anywhere/);
});

test("v3.0.2 single-select replaces instead of prompting", () => {
  // v3.1.0 FIFO selection: every surface routes through
  // toggleFifoSelection, so a cap of one is plain replacement
  // and a full multi-select drops the earliest selection.
  assert.match(app, /function toggleFifoSelection\(selection, value, max\)/);
  assert.match(app, /toggleFifoSelection\(p\.selectedCards, card\.uid, needs\.max\)/);
  assert.match(app, /toggleFifoSelection\(p\.selectedCards, card\.uid, 1\)/);
  assert.match(app, /toggleFifoSelection\(p\.selected, card\.uid, p\.prompt\.max \|\| 1\)/);
  assert.match(app, /toggleFifoSelection\(p\.selectedTargets, seat, ts\.max\)/);
  assert.match(app, /toggleFifoSelection\(p\.selected, key, count\)/);
  assert.doesNotMatch(app, /That is enough cards\./);
  assert.doesNotMatch(app, /That is enough targets\./);
  // Flame Tactic show-a-card rides the hand choose path.
  assert.match(engine, /Flame Tactic/);
});

test("v3.0.2 Dong Zhuo orbs: one column, equal, shrunk to fit", () => {
  const src = app.slice(app.indexOf("function orbsHTML"),
    app.indexOf("function equipmentList"));
  const orbsHTML = new Function(src + "; return orbsHTML;")();
  for (const [hp, max] of [[8, 8], [9, 9], [3, 9], [1, 8]]) {
    const out = orbsHTML(hp, max);
    assert.equal((out.match(/class="orb /g) || []).length, max);
    assert.ok(!out.includes("orbcol"), "one column only");
  }
  assert.match(app, /maxHp >= 9 \? "orbs many9"/);
  assert.match(app, /maxHp === 8 \? "orbs many8"/);
  // Column height in cqw against the 120cqw tile, orb column
  // bottom offset about 30cqw: 9 and 8 both fit above it.
  const col = (n, d, gap) => n * d + (n - 1) * gap;
  assert.ok(col(9, 7.4, 1.1) + 30 <= 120, "9 orbs fit the tile");
  assert.ok(col(8, 8, 1.15) + 30 <= 120, "8 orbs fit the tile");
  assert.match(css,
    /\.orbs\.many9 \.orb\{width:min\(7\.4cqw,12\.5px\);height:min\(7\.4cqw,12\.5px\)\}/);
  assert.match(css,
    /\.orbs\.many8 \.orb\{width:min\(8cqw,13\.5px\);height:min\(8cqw,13\.5px\)\}/);
  const dong = ALL_GENERALS.find((g) => g.name === "Dong Zhuo");
  assert.equal(dong.maxHp, 8, "8 HP normal, 9 as Monarch");
});

test("v3.0.2 chain overlay asset, 35 to 35", () => {
  const src = app.slice(app.indexOf("function chainOverlayHTML"),
    app.indexOf("function flippedBadgeHTML"));
  assert.match(src, /assets\/effects\/chain\.webp/);
  assert.match(css, /\.chain-overlay \.chain-img\{/);
});

test("v3.0.2 healing heart borderless ink, centred", () => {
  const fx = app.slice(app.indexOf("function healFx"),
    app.indexOf("function queueHeal"));
  assert.match(fx, /heal-heart-strokes/);
  assert.match(fx, /heal-heart-wash/);
  assert.doesNotMatch(fx, /heal-heart-fill|heal-heart-brush/);
  assert.match(fx, /rect\.left \+ rect\.width \/ 2/);
});

test("v3.0.2 elemental damage assets, flame flips bolt sweeps", () => {
  const fx = app.slice(app.indexOf("function damageFx"),
    app.indexOf("function applyDamageJerk"));
  const clawAt = fx.indexOf("// Painted claw mark");
  const elemental = fx.slice(0, clawAt);
  assert.doesNotMatch(elemental, /claw-stroke|clawStrokePath|claw-fleck/);
  assert.match(elemental, /assets\/effects\/flame\.webp/);
  assert.match(elemental, /assets\/effects\/thunderbolt\.webp/);
  assert.match(elemental, /scaleX\(-1\)/);
  assert.match(elemental, /translateY\(/);
  assert.equal((elemental.match(/iterations: Math\.max\(1, Math\.ceil\(duration \/ cycle\)\)/g)||[]).length,2);
});

async function expansionGame(seed = 11) {
  const game = new Game({
    allBots: true,
    expansion: true,
    playerCount: 5,
    rng: seededRng(seed),
    adapter: {
      ask: async () => { throw new Error("Human prompt in a bot game."); },
    },
  });
  await game.setupGame();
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
    p.hp = 10;
    p.maxHp = 10;
  }
  game.winner = null;
  game.discardPile = [];
  return game;
}

test("v3.0.2 chain clears after fire and thunder spread", async () => {
  const game = await expansionGame();
  const [a, b, c, d] = game.players;
  a.chained = b.chained = c.chained = true;
  await game.dealDamage(a, 2, d, { element: "fire" });
  assert.deepEqual([a.hp, b.hp, c.hp, d.hp], [8, 8, 8, 10]);
  assert.deepEqual([a.chained, b.chained, c.chained],
    [false, false, false], "fire clears every chained player hit");

  a.chained = b.chained = true;
  await game.dealDamage(a, 1, d, { element: "thunder" });
  assert.deepEqual([a.hp, b.hp], [7, 7]);
  assert.deepEqual([a.chained, b.chained], [false, false],
    "thunder clears too");

  // A lone chained player clears as well.
  a.chained = true;
  await game.dealDamage(a, 1, d, { element: "fire" });
  assert.equal(a.chained, false);

  // Ordinary damage never clears, and elemental damage to an
  // unchained player leaves the chain alone.
  a.chained = b.chained = true;
  await game.dealDamage(a, 1, d, {});
  assert.deepEqual([a.chained, b.chained], [true, true],
    "ordinary damage keeps the chain");
  const hpBefore = [a.hp, b.hp];
  await game.dealDamage(c, 1, d, { element: "fire" });
  assert.deepEqual([a.hp, b.hp], hpBefore, "no spread from unchained");
  assert.deepEqual([a.chained, b.chained], [true, true]);
  assert.equal(c.chained, false);
});

test("v3.0.2 chain growth example still holds before clearing", async () => {
  const game = await expansionGame(13);
  const [a, b, c, d] = game.players;
  const rattan = () => {
    const card = buildDeck(true).find((x) => x.name === "Rattan Armor");
    card.uid = card.uid + "-" + Math.random();
    return card;
  };
  a.equipment.armor = rattan();
  b.equipment.armor = rattan();
  a.chained = b.chained = c.chained = true;
  // Wine-buffed Fire Attack: A takes 3, B takes 4, C takes 4.
  await game.dealDamage(a, 2, d, { element: "fire" });
  assert.deepEqual([a.hp, b.hp, c.hp], [7, 6, 6]);
  assert.deepEqual([a.chained, b.chained, c.chained],
    [false, false, false]);
  assert.match(engine, /setChained\(q, false, "elemental damage"\)/);
});
