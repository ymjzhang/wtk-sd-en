// Sanguosha user interface. Drives the engine through the adapter contract
// in docs/design/BUILD_CONTRACT.md: onSetup, humanPickGeneral, ask, onState, delay,
// onGameOver. Layout and liquid glass look reuse docs/design/ui-prototype.html.
import { Game, seededRng } from "./engine.js";
import * as ai from "./ai.js";
import { CARD_INFO, ALL_CARD_INFO, ALL_GENERALS,
  generalPool } from "./data.js";
import { RULES_MARKDOWN } from "./rules.js";
import { HISTORY_KEY, HISTORY_VERSION, aggregateHistory,
  appendHistoryRecord, computeScore, generalDisplayName, humanWon,
  parseHistory, streakWithWin } from "./history.js";
import { applyAutoLabels, autoLabelFor, createAutoLabelTracker,
  recordPublicAction } from "./autolabel.js";

// Installed-app viewport height (v2.1.3). iOS standalone
// reports a layout viewport one status bar shorter than the
// physical screen while drawing from the top under the
// status bar, so 100dvh ended short and left a bare strip
// at the bottom. CSS uses 100lvh when installed; this pixel
// value from the screen size is the fallback where lvh is
// missing. Browser tabs keep 100dvh untouched, so toolbar
// collapse never resizes controls through this path.
function syncAppHeight() {
  const installed =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.navigator.standalone === true;
  if (!installed) return;
  const portrait = window.innerHeight >= window.innerWidth;
  const longSide = Math.max(window.screen.width, window.screen.height);
  const shortSide = Math.min(window.screen.width, window.screen.height);
  const screenH = portrait ? longSide : shortSide;
  const h = Math.max(window.innerHeight, screenH);
  document.documentElement.style.setProperty("--app-h", h + "px");
}
syncAppHeight();
window.addEventListener("resize", syncAppHeight);
window.addEventListener("orientationchange", syncAppHeight);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Pause gate: every pacing delay and animation fallback in this file
// routes through sleep, so pausing holds bots, timers, and queues.
// Human prompts also wait: finishPending refuses while paused.
// Pause carries reasons so the hamburger dropdown and the away
// hold clear independently of each other.
let paused = false;
const pauseReasons = new Set();
function sleep(ms) {
  return new Promise((resolve) => {
    let remaining = Math.max(0, ms);
    let last = Date.now();
    const tick = () => {
      const now = Date.now();
      if (!paused) remaining -= now - last;
      last = now;
      if (remaining <= 0 && !paused) resolve();
      else setTimeout(tick, Math.min(50, Math.max(5, remaining)));
    };
    setTimeout(tick, Math.min(50, Math.max(0, remaining)));
  });
}
function clearPauseReasons() {
  // Explicit Resume, Home, and a fresh game release every hold
  // at once. Overlay closes release only their own reason.
  for (const reason of [...pauseReasons]) setPaused(false, reason);
}
function waitWhilePaused() {
  if (!paused) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => paused ? setTimeout(check, 60) : resolve();
    check();
  });
}
function trackAnim(anim) {
  if (anim && paused && anim.pause) anim.pause();
  return anim;
}
function setPaused(value, reason = "manual") {
  const wasPaused = paused;
  if (value) pauseReasons.add(reason);
  else pauseReasons.delete(reason);
  paused = pauseReasons.size > 0;
  document.body.classList.toggle("paused", paused);
  if (typeof updatePauseButton === "function") updatePauseButton();
  // Resuming must revive anything that gave up while paused. A
  // takeover answer scheduled before a hamburger or away pause
  // returns early when it wakes paused; without this, the open
  // prompt would sit unanswered with takeover on. The human
  // controls are rebuilt by render on the same path.
  if (wasPaused && !paused && typeof scheduleTakeoverAnswer === "function") {
    scheduleTakeoverAnswer();
  }
  if (document.getAnimations) {
    document.getAnimations().forEach((anim) => {
      try { paused ? anim.pause() : anim.play(); } catch (e) { /* done */ }
    });
  }
}
// v2: portrait phones and tablets get the vertical table,
// landscape keeps the v1 table. Rotating switches layout live
// through the stylesheet and never pauses; game state and
// pending decisions stay intact. The body class mirrors the
// portrait media query for the hand stacking rule.
function isPortraitLayout() {
  return typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia(
      "(orientation: portrait) and (max-width: 1024px)").matches
    : false;
}
function syncOrientationLayout() {
  const portrait = isPortraitLayout();
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.toggle("portrait-layout", portrait);
  }
  setPaused(false, "rotate");
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => layoutHand());
  }
  return portrait;
}
if (typeof window !== "undefined" && window.matchMedia) {
  const portraitQuery = window.matchMedia(
    "(orientation: portrait) and (max-width: 1024px)");
  if (portraitQuery.addEventListener) {
    portraitQuery.addEventListener("change", syncOrientationLayout);
  } else if (portraitQuery.addListener) {
    portraitQuery.addListener(syncOrientationLayout);
  }
  window.addEventListener("orientationchange", syncOrientationLayout);
  window.addEventListener("resize", syncOrientationLayout);
}

// ---- Settings ----
// One definition per control so the Settings view can grow by adding a row.
// Values persist as JSON in localStorage and apply live: every bot pacing
// delay in this file routes through botDelayMs, which reads the current
// speed each time a delay starts.
const SETTINGS_KEY = "sanguosha.settings.v1";
// Version 4 is the one-time auto-label migration: saves from
// before it may carry autoLabelRoles false only because that
// was the old default when the player saved any setting, so
// loadSettings forces it on once and rewrites the save at
// this version. From then on the player's toggle is final.
const SETTINGS_VERSION = 4;
// Nine levels. The default 1x is the old Slow 0.5 pace, so every
// base delay is doubled before dividing by the chosen multiplier
// (see botDelayMs). The dial runs from a quarter pace to 16x.
const BOT_SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 4, 8, 16]
  .map((value) => ({ label: value + "x", value }));
// Saved speeds migrate to the nearest new level on a ratio scale.
// Version 2 saved the interim dial. Older saves used the original
// four levels, where 0.5 already meant the pace now called 1x, so
// those map by pace: 0.5 to 1, 1 to 2, 2 to 4, 3 to 8.
const SPEED_MIGRATION_V2 = { 0.25: 0.25, 0.4: 0.5, 0.6: 0.5,
  0.8: 0.75, 1: 1, 1.25: 1.5, 1.6: 1.5, 2.5: 2, 4: 4 };
const SPEED_MIGRATION_V1 = { 0.5: 1, 1: 2, 2: 4, 3: 8 };
function migrateBotSpeed(value, settingsVersion) {
  if (settingsVersion >= 3) {
    return BOT_SPEED_OPTIONS.some((o) => o.value === value)
      ? value : nearestBotSpeed(value);
  }
  const table = settingsVersion === 2
    ? SPEED_MIGRATION_V2 : SPEED_MIGRATION_V1;
  return table[value] !== undefined ? table[value]
    : nearestBotSpeed(value);
}
function nearestBotSpeed(value) {
  const target = Number(value);
  if (!Number.isFinite(target) || target <= 0) return 1;
  let best = 1;
  let bestGap = Infinity;
  for (const option of BOT_SPEED_OPTIONS) {
    const gap = Math.abs(Math.log(option.value / target));
    if (gap < bestGap) { bestGap = gap; best = option.value; }
  }
  return best;
}
const SETTING_DEFS = [
  { key: "botSpeed", label: "Bot reaction speed",
    description: "How quickly bots act and react. 1x is the default pace; " +
      "lower is slower, higher is faster.",
    type: "segmented", options: BOT_SPEED_OPTIONS, defaultValue: 1,
    valueText: (value) => value + "x" },
  { key: "backgroundScheme", label: "Background",
    description: "Dark is the ink battlefield table. Light is a beige " +
      "sepia map in Chinese ink style. Dark is the default.",
    type: "segmented",
    options: [{ label: "Dark", value: "dark" },
      { label: "Light", value: "light" }],
    defaultValue: "dark",
    valueText: (value) => value === "light" ? "Light" : "Dark" },
  { key: "autoSkipOwnNegation",
    label: "Auto skip Negation on beneficial Spells",
    description: "On by default. You are not asked to Negate a " +
      "beneficial single-target Spell you played yourself, such " +
      "as Steal or Burning Bridges, nor your own Bumper Harvest " +
      "pick or Peach Garden heal, whoever cast them. Area " +
      "Spells still prompt for other players, so you can " +
      "protect allies or deny opponents. Acedia, Lightning, " +
      "and harmful Spells still prompt.",
    type: "toggle", defaultValue: true },
  { key: "autoLabelRoles", label: "Auto-label roles",
    description: "On by default. Role badges label themselves from " +
      "public behavior: attacking the Monarch reads Rebel, defending " +
      "the Monarch reads Minister. A badge you set by hand is never " +
      "overwritten.",
    type: "toggle", defaultValue: true },
];
function loadSettings() {
  const values = {};
  for (const def of SETTING_DEFS) values[def.key] = def.defaultValue;
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    for (const def of SETTING_DEFS) {
      if (!saved) continue;
      if (def.type === "toggle") {
        if (typeof saved[def.key] === "boolean") {
          values[def.key] = saved[def.key];
        }
        continue;
      }
      let value = saved[def.key];
      if (def.key === "botSpeed") {
        if (typeof value !== "number") continue;
        value = migrateBotSpeed(value, saved.settingsVersion || 1);
      }
      // Segmented values may be numbers (speed) or strings
      // (background scheme); only a listed option is accepted,
      // so a corrupt save falls back to the default.
      if (def.options.some((o) => o.value === value)) {
        values[def.key] = value;
      }
    }
    if (saved && typeof saved === "object" &&
        (saved.settingsVersion || 1) < SETTINGS_VERSION) {
      values.autoLabelRoles = true;
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(
          { ...values, settingsVersion: SETTINGS_VERSION }));
      } catch (e) { /* Storage unavailable: on this session. */ }
    }
  } catch (e) { /* Private mode or corrupt value: keep defaults. */ }
  return values;
}
const settings = loadSettings();
applySettings();
function applySettings() {
  // CSS animations read the same pace as bot delays and arrows.
  if (document.documentElement && document.documentElement.style) {
    document.documentElement.style.setProperty("--speed-factor",
      String(2 / (settings.botSpeed || 1)));
  }
  // Background scheme applies live: one class on body switches
  // the table art and every scheme color in styles.css. Dark is
  // the default, so existing players see no change.
  const light = settings.backgroundScheme === "light";
  if (document.body && document.body.classList) {
    document.body.classList.toggle("theme-light", light);
  }
  const meta = document.querySelector
    ? document.querySelector('meta[name="theme-color"]') : null;
  if (meta && meta.setAttribute) {
    meta.setAttribute("content", light ? "#efe3ce" : "#171310");
  }
}
function syncSettingsToGame() {
  if (S.game) {
    S.game.autoSkipOwnNegation = settings.autoSkipOwnNegation !== false;
    if (typeof syncYuJiSkipNegationToGame === "function") {
      syncYuJiSkipNegationToGame();
    }
  }
}
function saveSettings() {
  applySettings();
  if (typeof updateSpeedButton === "function") updateSpeedButton();
  syncSettingsToGame();
  // Turning auto-label on mid-game labels from behavior so far.
  // Turning it off leaves current labels in place for manual editing.
  if (settings.autoLabelRoles) applyAutoLabelsToBoard();
  try {
    localStorage.setItem(SETTINGS_KEY,
      JSON.stringify({ ...settings,
        settingsVersion: SETTINGS_VERSION }));
  }
  catch (e) { /* Storage unavailable: the choice still applies this session. */ }
}
function botDelayMs(ms) {
  const speed = settings.botSpeed || 1;
  // The factor of 2 makes the new 1x equal the old Slow 0.5 pace.
  return Math.max(0, Math.round((ms * 2) / speed));
}
// v3.1.0 remembered home and Yu Ji preferences. The expansion
// toggle and the Yu Ji Skip Negation toggle persist across
// visits and games; both default to the Jason-set state below
// (expansion off until chosen, Skip Negation on).
const EXPANSION_PREF_KEY = "sanguosha.expansion.v1";
const YUJI_SKIP_NEGATION_KEY = "sanguosha.yujiSkipNegation.v1";
function loadBooleanPref(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === "true" || raw === "1") return true;
    if (raw === "false" || raw === "0") return false;
    const parsed = JSON.parse(raw || "null");
    return typeof parsed === "boolean" ? parsed : fallback;
  } catch (e) { return fallback; }
}
function saveBooleanPref(key, value) {
  try { localStorage.setItem(key, value ? "true" : "false"); }
  catch (e) { /* Storage unavailable: this session still applies. */ }
}
let yuJiSkipNegation = loadBooleanPref(YUJI_SKIP_NEGATION_KEY, true);
function setYuJiSkipNegation(value) {
  yuJiSkipNegation = value !== false;
  saveBooleanPref(YUJI_SKIP_NEGATION_KEY, yuJiSkipNegation);
  syncYuJiSkipNegationToGame();
  return yuJiSkipNegation;
}
function syncYuJiSkipNegationToGame() {
  const game = S.game;
  if (!game) return;
  // Engine contract when present, under every compatible name;
  // otherwise autoAnswer suppresses the local prompt below.
  for (const key of ["yuJiSkipNegation", "bewilderSkipNegation",
      "skipNegationForBewilder", "skipBewilderNegation"]) {
    if (key in game) game[key] = yuJiSkipNegation;
  }
  for (const method of ["setYuJiSkipNegation",
      "setBewilderSkipNegation", "setSkipNegationForBewilder"]) {
    if (typeof game[method] === "function") {
      try { game[method](yuJiSkipNegation); } catch (e) { /* local */ }
    }
  }
}

// Opponent seat positions by offset from the human seat. Engine seat order is
// counterclockwise turn order, so offset 1 (the next player) sits on the
// human right, then play runs counterclockwise around the top to the left.
const SEAT_POSITIONS = {
  5: ["right", "top-right", "top-left", "left"],
  // Six-player: five opponents in an arch, bottom pair,
  // middle pair, one top centre. Seven-player: six opponents,
  // bottom, middle, and top pairs. Landscape and portrait
  // coordinates for both live in the v3.1.0 styles block.
  6: ["right-bottom", "right-top", "top-center",
      "left-top", "left-bottom"],
  7: ["right-bottom", "right-top", "top-right",
      "top-left", "left-top", "left-bottom"],
  8: ["right-bottom", "right-top", "top-right", "top-center",
      "top-left", "left-top", "left-bottom"],
};
const MODE_LABELS = { 5: "Five-Player", 6: "Six-Player",
  7: "Seven-Player", 8: "Eight-Player" };
const MODE_ROLES = {
  5: [["Monarch", 1], ["Minister", 1], ["Rebel", 2], ["Turncoat", 1]],
  6: [["Monarch", 1], ["Minister", 1], ["Rebel", 3], ["Turncoat", 1]],
  7: [["Monarch", 1], ["Minister", 2], ["Rebel", 3], ["Turncoat", 1]],
  8: [["Monarch", 1], ["Minister", 2], ["Rebel", 4], ["Turncoat", 1]],
};
// Play Phase skills that get a gold button when usable and a grey glass
// button when not, so the button keeps a fixed home like the prototype.
const PLAY_SKILLS = ["Braveheart", "God of War", "Ambushment", "Captivating",
  "Benevolence", "Equilibrium", "Self Sacrifice", "Prodigal Healer",
  "Betrothment", "Lust", "Sowing Distrust",
  // Strategem of Warfare play-phase skills. Yellow Sky and Hegemony
  // belong to the Monarch general, but the button sits in the panel
  // of the other Qun or Wu player who may use it, so they list here
  // and renderActions adds them from the legal actions.
  "Bewilder", "Yellow Sky", "Hegemony", "Tiger against Wolf",
  "Justice of Heaven", "Provocation", "Total Chaos", "Association",
  "Blunt Advice", "Random Attack", "Raid", "Chain Stratagems",
  "Arson", "See Through", "Cut Supply", "Drunkard", "Heroic Duo",
  "Feathered Fan", "Assault", "Influencing"];
// Skills that take a variable number of hand cards when the action does not
// state an exact needsCards count.
const VARIABLE_CARD_SKILLS = { "Benevolence": 1, "Equilibrium": 1 };

const S = {
  mode: 5,
  // Strategem of Warfare home toggle, remembered in
  // localStorage across visits. gameExpansion is the snapshot
  // the running game was started with.
  expansion: loadBooleanPref(EXPANSION_PREF_KEY, false),
  gameExpansion: false,
  game: null,
  token: 0,
  speculation: new Map(),
  // Seats Jason labeled by hand this game. Auto-label never
  // overwrites these. The tracker records public behavior all game,
  // toggle or not, so switching the setting on labels from the
  // behavior so far.
  manualLabels: new Set(),
  autoLabelTracker: createAutoLabelTracker(),
  pending: null,
  setup: null,
  setupActive: false,
  pick: null,
  myPickedGeneral: null,
  promptOverride: null,
  popupSeat: null,
  lastPlayedKey: null,
  gameOverShown: false,
  // Last confirmed Benevolence, Equilibrium, or Lust selection. Lets the UI
  // answer a follow-up engine prompt (chooseCards, who plays Attack first)
  // from the selection the human already made, with no second prompt.
  skillSelection: null,
  // Open Equilibrium popup selection, or null.
  equilibriumPick: null,
  // Active Skip Negation for one multi-target Spell, or null.
  negationSkip: null,
  lastSowingLine: null,
  publicReveal: null,
  // Dynamic actor tracking. The engine exposes state, prompts, and log
  // lines, with no structured action events, so the UI infers the current
  // decider, the resolving action, and animation cues from those three.
  deciderSeat: null,
  // Seat whose green border and thinking text are on screen.
  // The logical decider can advance while a card flight or
  // arrow is still travelling; the displayed seat only moves
  // as a queued animation job after that arrow lands, so the
  // border never reaches the target before the arrow does.
  displayedDeciderSeat: null,
  displayDeciderScheduled: false,
  scheduledDeciderSeat: null,
  scheduledDeciderToken: null,
  scheduledDeciders: [],
  // Seat currently deciding in a dying rescue round, or null
  // outside one. Drives the border and thinking text seat by
  // seat, Peach in hand or not.
  rescueSeat: null,
  centerStack: [],
  centerSeq: 0,
  actionCtx: null,
  monarchAsk: null,
  logTail: [],
  fxQueue: [],
  fxRunning: false,
  fxIdleWaiters: [],
  pendingFx: [],
  sourceRects: { hand: new Map(), seats: new Map() },
  bannerSeq: 0,
  bumper: null,
  bumperTimer: null,
  setupConfirm: null,
  deciderSince: 0,
  // Seat whose green border is actually on screen, and when it
  // landed there. Dwell counts from the rendered border, never
  // from the earlier setDecider call, so a border that only
  // reaches the screen after an animation still dwells in full.
  renderedDeciderSeat: null,
  deciderRenderedAt: 0,
  // A full render held back while animations run, so HP, hand
  // counts, and log lines cannot reveal an outcome before the
  // arrow, flight, or claw that causes it has landed.
  renderDeferred: false,
  // Hand counts as shown on tiles. Engine counts move the instant
  // a card is drawn, played, taken, or discarded, but the badge
  // must move with the visible card: up when a flight lands in
  // the hand, down when a card leaves or lands on the table.
  // Flights adjust this map by delta; a full sync runs only
  // once the animation queue has drained.
  displayHandCounts: {},
  // Human hand cards already in the engine hand but still in
  // flight toward it. renderHand holds them back until landing,
  // so no render path can reveal a drawn or taken card early.
  hiddenHandUids: new Set(),
  damageFxState: null,
  // Chain overlay as displayed, held apart from engine state
  // while its animation runs. Engine chained flips instantly;
  // the overlay lands once, stays, and lifts with the damage
  // that unchains it, never before.
  chainDisplayOverrides: new Map(),
  damageJobs: [],
  elementalUnchainFxDone: new Set(),
  sowing: null,
  sowingSeq: 0,
  // Seat holding Lightning in the judgement zone, tracked so
  // a pass can fly tile to tile instead of teleporting.
  lightningSeat: null,
  logRendered: { count: 0, first: null, lastIndex: 0 },
  logPinned: true,
  // Opening the log freezes the reading window on the newest
  // line. New entries append below and raise the pill instead
  // of pushing the view, until the reader scrolls to the
  // bottom by hand.
  logHold: false,
  logProgrammaticScroll: false,
  gameRecordId: null,
  historyRecordedId: null,
  pointsDuel: null,
  pointsDuelSeq: 0,
  // Last public delayed Spell card seen per seat and name, so
  // the Judgement Phase flight shows its true suit and rank
  // after the engine removes it from the judgement zone.
  delayedCards: {},
  // Damage event and damage log counters. The log fallback
  // fires only when a damage log has no matching event.
  damageEventCount: 0,
  damageLogCount: 0,
  // Structured v3.0.2 sequence events already handled, keyed
  // by type and card uid, so log fallbacks never double-play.
  structuredSeen: new Set(),
  lastScore: null,
  takeoverUsed: false,
  // v3.1.0 animation and prompt state.
  elementalUnchainSeats: new Set(),
  bewilderMarks: new Map(),
  bewilderDeclaration: null,
  skillBannerSeen: new Set(),
  skillBannerRecent: new Map(),
  arrowSeen: new Set(),
  arrowRecent: new Map(),
  structuredEventSeen: new Set(),
  areaFanSeen: new Set(),
  currentLogEventId: null,
  logSeenIndex: 0,
  logPhaseKey: null,
  logDisplayCount: 0,
  pendingPhaseLog: null,
  drawEventMarks: new Map(),
};

function players() { return (S.game && S.game.players) || []; }
function humanPlayer() { return players().find((p) => p.isHuman) || null; }
function humanSeat() { const h = humanPlayer(); return h ? h.seat : 0; }
function playerAt(seat) { return players().find((p) => p.seat === seat) || null; }
// Display name for a general or player: Hu Lang Twin and Shuang
// Zhang everywhere, never the printed pair names.
function displayNameOf(general) {
  if (!general) return "";
  return generalDisplayName(general.displayName || general.name || "");
}
function playerDisplayName(p) {
  if (!p) return "";
  return generalDisplayName(p.name || displayNameOf(p.general) || "");
}
function playerName(seat) {
  const p = playerAt(seat);
  if (!p) return "A player";
  return p.isHuman ? "You" : (playerDisplayName(p) || "A player");
}
// v3.1.0 naming: the non-expansion game is Basic, the
// expansion is Strategem of Warfare Expansion, and the role
// version is Standard in both.
function expansionLabel(expansion) {
  return expansion ? "Strategem of Warfare Expansion" : "Basic";
}
function versionLine(expansion) {
  return expansionLabel(expansion) + " · Standard role version";
}
// Selection FIFO for every prompt: clicking a selected item
// deselects it; clicking a new item at the cap deselects the
// earliest selection instead of refusing the click. A cap of
// one is plain replacement. Works on arrays and Sets, both of
// which preserve insertion order.
function toggleFifoSelection(selection, value, max) {
  const cap = Math.max(1, Number(max) || 1);
  if (selection instanceof Set) {
    if (selection.has(value)) { selection.delete(value); return selection; }
    selection.add(value);
    while (selection.size > cap) {
      selection.delete(selection.values().next().value);
    }
    return selection;
  }
  const list = Array.isArray(selection) ? selection : [];
  const idx = list.indexOf(value);
  if (idx >= 0) list.splice(idx, 1);
  else {
    list.push(value);
    while (list.length > cap) list.shift();
  }
  return list;
}
function seatDistanceAway(fromSeat, toSeat, mode) {
  const n = Number(mode) || S.mode || players().length || 5;
  if (fromSeat === null || fromSeat === undefined ||
      toSeat === null || toSeat === undefined || !n) return null;
  const diff = Math.abs(Number(toSeat) - Number(fromSeat)) % n;
  return Math.min(diff, n - diff);
}
function monarchDistanceText(monarchGeneral, monarchSeat) {
  if (!monarchGeneral) return "";
  const seat = monarchSeat !== null && monarchSeat !== undefined
    ? monarchSeat
    : (players().find((q) => q.role === "Monarch") || {}).seat;
  const away = seatDistanceAway(humanSeat(), seat, S.mode);
  const name = displayNameOf(monarchGeneral);
  if (away === null || away === 0) return "Monarch " + name;
  return "Monarch " + name + " " + away +
    (away === 1 ? " seat away" : " seats away");
}
// Displayed hand count for a tile. First sight of a seat syncs
// from the engine (the deal); after that only flights move it.
function displayHandCount(p) {
  if (!p) return 0;
  if (!(p.seat in S.displayHandCounts)) {
    S.displayHandCounts[p.seat] = (p.hand || []).length;
  }
  return S.displayHandCounts[p.seat];
}
function setDisplayHandCount(seat, count) {
  if (seat === null || seat === undefined) return;
  S.displayHandCounts[seat] = Math.max(0, count);
  document.querySelectorAll('#seats .seat[data-seat="' + seat + '"] .fan-count, #me[data-seat="' + seat + '"] .fan-count')
    .forEach((el) => { el.textContent = S.displayHandCounts[seat]; });
}
function adjustDisplayHandCount(seat, delta) {
  if (!delta || seat === null || seat === undefined) return;
  const p = playerAt(seat);
  const current = seat in S.displayHandCounts
    ? S.displayHandCounts[seat]
    : (p ? (p.hand || []).length - delta : 0);
  setDisplayHandCount(seat, current + delta);
}
// Safety net once every flight has landed: badges and the human
// hand match the engine again, whatever a flow forgot to adjust.
function syncDisplayHandCounts() {
  for (const p of players()) {
    S.displayHandCounts[p.seat] = (p.hand || []).length;
    document.querySelectorAll('#seats .seat[data-seat="' + p.seat + '"] .fan-count, #me[data-seat="' + p.seat + '"] .fan-count')
      .forEach((el) => { el.textContent = S.displayHandCounts[p.seat]; });
  }
  S.hiddenHandUids.clear();
}
// Public delayed Spell snapshot. Cards in a judgement zone are
// public, suit and rank included; remembering the last one per
// seat and name lets the resolution flight use the true card
// after the engine splices it out of the zone.
function syncDelayedCards() {
  for (const p of players()) {
    for (const card of p.judgement || []) {
      const name = card.asDelayed || card.name;
      if (name) S.delayedCards[p.seat + ":" + name] = { ...card };
    }
  }
}
function generalOf(p) { return (p && p.general) || null; }
function kingdomLabel(kingdom) { return String(kingdom || "Qun").toUpperCase(); }
function kingdomClass(kingdom) {
  return { Wei: "wei", Shu: "shu", Wu: "wu", Qun: "neutral" }[kingdom] || "neutral";
}
function slugify(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function generalArt(general) {
  if (!general) return "";
  return general.art || ("assets/generals/" + slugify(general.name) + ".webp");
}
function cardArt(card) {
  if (!card) return "";
  if (card.name === "Peach Garden") return "assets/cards/peach-garden.webp";
  if (card.art) return card.art;
  return "assets/cards/" + slugify(card.name) + ".webp";
}
const SUIT_SYMBOL = { spade: "♠", heart: "♥", club: "♣", diamond: "♦",
  S: "♠", H: "♥", C: "♣", D: "♦" };
function suitSymbol(card) { return SUIT_SYMBOL[card && card.suit] || ""; }
function isRed(card) { return card && (card.suit === "heart" || card.suit === "diamond" ||
  card.suit === "H" || card.suit === "D"); }
function rankLabel(rank) {
  return { 1: "A", 11: "J", 12: "Q", 13: "K" }[rank] || String(rank ?? "");
}
function cardText(card) {
  const info = card
    ? (ALL_CARD_INFO[card.name] || CARD_INFO[card.name]) : null;
  return (info && info.text) || (card && card.text) || "";
}
function cardDetail(card) {
  if (!card) return "";
  if (card.subtype === "Weapon" && card.range) return "Range " + card.range;
  if (card.subtype === "Mount" && card.mount) return card.mount + " Mount";
  if (card.subtype === "Armor") return "Armor";
  return "";
}
// Card-face text fit, in container units so every card size obeys
// the same budget. The name column beside suit and rank holds
// about 58cqw; the longest word sets the size, so Starvation
// stays on one line while multi-word names wrap at spaces. The
// footer budget covers type plus detail, so EQUIPMENT with
// +1 Mount or Range 2 shrinks inside the border instead of
// extruding past it. Estimates use bold glyph widths with margin.
function cardNameFontCqw(name) {
  const longest = Math.max(1, ...String(name || "").split(/\s+/)
    .map((word) => word.length));
  return Math.min(14.5, 98 / longest);
}
function cardFootFontCqw(type, detail) {
  const weighted = String(type || "").length * 0.72 +
    String(detail || "").length * 0.56 + (detail ? 1.2 : 0);
  return weighted ? Math.min(9.5, 82 / weighted) : 9.5;
}
// Role colors live once in styles.css as --role-* variables.
// Chips, labels, and inline role names carry only the role class,
// so every surface colors role text identically and every role
// box keeps the shared styling.
function roleChip(role) {
  const cls = String(role || "Unknown").toLowerCase();
  return '<span class="rolechip ' + cls + '">' +
    esc(role || "Unknown") + "</span>";
}
function roleText(role) {
  return '<span class="roletext ' +
    String(role || "Unknown").toLowerCase() + '">' +
    esc(role || "Unknown") + "</span>";
}
// Color role names inside free text: banners, prompts, log lines,
// score labels, skill text, and the rulebook. Unknown stays out,
// since its neutral is tuned for the light role box.
const ROLE_NAME_RE = /\b(Monarch|Minister|Rebel|Turncoat)(s)?\b/gi;
function colorizeRoleNames(escaped) {
  return String(escaped).replace(ROLE_NAME_RE,
    (match, role) => '<span class="roletext ' +
      role.toLowerCase() + '">' + match + "</span>");
}
function roleColoredText(text) {
  return colorizeRoleNames(esc(text));
}
function colorizeRoleNamesInHTML(html) {
  return String(html).split(/(<[^>]+>)/g).map((part) =>
    part.startsWith("<") ? part : colorizeRoleNames(part)).join("");
}
// The role label the human sees: own role, the Monarch, a revealed role, or
// the human speculation tag. A hidden bot role is never read for display.
function visibleRole(p) {
  if (!p) return "Unknown";
  if (p.isHuman) return p.role || (S.setup && S.setup.humanRole) || "Unknown";
  if (p.role === "Monarch" || p.roleRevealed) return p.role;
  return S.speculation.get(p.seat) || "Unknown";
}
// Auto-label roles: inference from public behavior only, recorded by
// the tracker in src/autolabel.js. Manual labels always win, the
// Monarch and human badges stay fixed, and revealed roles show truth.
function applyAutoLabelsToBoard() {
  if (!S.game || !S.game.players) return;
  const seats = S.game.players
    .filter((p) => !p.isHuman && p.role !== "Monarch" && !p.roleRevealed)
    .map((p) => p.seat);
  applyAutoLabels(S.autoLabelTracker, S.speculation, S.manualLabels, seats);
}
function onPublicActionEvent(event) {
  if (!S.game || !S.game.players || !event) return;
  const players = S.game.players;
  const monarch = players.find((p) => p.role === "Monarch");
  const target = players[event.targetSeat];
  const totalRebels = (MODE_ROLES[S.mode] || MODE_ROLES[5])
    .find(([role]) => role === "Rebel")[1];
  const revealedDeadRebels = players
    .filter((p) => !p.alive && p.roleRevealed && p.role === "Rebel").length;
  recordPublicAction(S.autoLabelTracker, event, {
    monarchSeat: monarch ? monarch.seat : null,
    humanSeat: 0,
    targetLabel: target ? visibleRole(target) : "Unknown",
    aliveCount: players.filter((p) => p.alive).length,
    deaths: players.filter((p) => !p.alive).length,
    rebelsRemaining: totalRebels - revealedDeadRebels,
  });
  if (settings.autoLabelRoles) {
    applyAutoLabelsToBoard();
    // Gated, never direct: a public action fires mid-resolution,
    // and a full render here revealed drawn cards and new hand
    // counts before their flights landed.
    renderGated();
  }
}
function autoLabelReason(p) {
  if (!p || p.isHuman || S.manualLabels.has(p.seat)) return "";
  const label = autoLabelFor(S.autoLabelTracker, p.seat);
  if (label.role === "Unknown" || label.role !== visibleRole(p)) return "";
  return label.reason;
}
function equipIcon(kind) {
  if (kind === "weapon") return '<svg class="weapon" viewBox="0 0 24 24" aria-label="Weapon"><path d="M13.2 1.8c3.4.7 6 3.6 6.8 7.7l-6.4 2.2-1.2-3.1L4.6 19.4 2.2 17.8 10 6.9 8.8 3.8c1.3-1.2 2.8-2 4.4-2z"/></svg>';
  if (kind === "armor") return '<svg viewBox="0 0 24 24" aria-label="Armor"><path d="M12 1.8 20 4.6v6.2c0 5.2-3.4 9.3-8 11.4C7.4 20.1 4 16 4 10.8V4.6z"/></svg>';
  return '<svg class="horse" viewBox="0 0 100 100" aria-label="Mount"><path d="M42.8 0 L43.8 9.1 L56.9 9.1 L62.1 11 L68 15.8 L77.1 27.4 L93.1 35.6 L98.7 42.3 L99.7 50.5 L97.4 56.2 L93.1 60.3 L87.9 62.5 L83.7 62.8 L78.4 61.5 L75.2 59.6 L70.9 54.6 L49 54.9 L61.1 63.7 L73.2 76.3 L80.7 87.7 L85.6 99.7 L2.9 99.7 L0.3 83.6 L0 64.4 L2 49.2 L5.6 36.9 L11.1 25.6 L17.6 16.7 L28.1 7.6 Z"/></svg>';
}
// Orbs render top to bottom, but health empties from the top
// down: lost orbs take the upper slots and the last remaining
// health is always the bottom orb above the hand badge.
function orbsHTML(hp, maxHp) {
  const current = Math.max(0, Math.min(hp, maxHp));
  const cls = current <= 1 ? "hp-low" :
    (current === 2 ? "hp-mid" : "hp-high");
  // One column at every health total. Dong Zhuo reads 8 orbs, or
  // 9 as Monarch, all the same size; the many8 and many9 classes
  // shrink the diameter so the column fits the tile height.
  let out = "";
  for (let i = 0; i < maxHp; i++) {
    out += '<span class="orb ' +
      (i >= maxHp - current ? cls : "lost") + '"></span>';
  }
  return out;
}
function equipmentList(p) {
  const eq = (p && p.equipment) || {};
  const list = [];
  if (eq.weapon) list.push({ kind: "weapon", card: eq.weapon,
    detail: eq.weapon.range ? "(" + eq.weapon.range + ")" : "" });
  if (eq.armor) list.push({ kind: "armor", card: eq.armor, detail: "" });
  if (eq.plusMount) list.push({ kind: "mount", card: eq.plusMount, detail: "+1" });
  if (eq.minusMount) list.push({ kind: "mount", card: eq.minusMount, detail: "-1" });
  return list;
}
function roleBadgeHTML(p) {
  const role = visibleRole(p);
  const clickable = !p.isHuman && role !== "Monarch" && !p.roleRevealed;
  const inner = role === "Unknown"
    ? '<span class="rolebadge-q" aria-hidden="true">?</span>'
    : '<img src="assets/roles/' + role.toLowerCase() +
      '.webp" alt="' + esc(role) + '">';
  const cls = "rolebadge " + role.toLowerCase();
  if (clickable) {
    const reason = autoLabelReason(p);
    const title = reason
      ? "Auto-label: " + role + ". " + reason + " Click to change."
      : "Label this player";
    return '<button type="button" class="' + cls +
      '" data-rolefor="' + p.seat + '" title="' + esc(title) + '" ' +
      'aria-label="Label this player, currently ' + esc(role) + '">' +
      inner + "</button>";
  }
  return '<span class="' + cls + '" title="' +
    (p.isHuman ? "Your role: " : "Role: ") + esc(role) +
    '" aria-label="' + (p.isHuman ? "Your role " : "Role ") +
    esc(role) + '">' + inner + "</span>";
}

// Realistic iron chain asset across a chained tile, from the
// approved v3.0.2 prototype. The asset centerline crosses the
// tile left edge near 35 percent from the top and the right
// edge near 35 percent from the bottom; styles.css carries
// that geometry. The overlay is purely decorative: selection,
// chosen, and active halos paint on the tile box itself and
// read identically chained or unchained.
function chainOverlayHTML() {
  return '<span class="chain-overlay" role="img" aria-label="Chained">' +
    '<img class="chain-img" src="assets/effects/chain.webp" alt="">' +
    "</span>";
}
function flippedBadgeHTML() {
  return '<span class="flippedbadge" role="img" ' +
    'title="General flipped face-down" ' +
    'aria-label="General flipped face-down">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2"/>' +
    '<path d="M20 3v5h-5M4 21v-5h5"/></svg></span>';
}
function bewilderMarkHTML(p) {
  let mark = S.bewilderMarks.get(p.seat);
  const state = S.bewilderDeclaration && S.game
    ? S.game.bewilderState : null;
  if (!mark && state) {
    const decisions = state.decisions || state.decisionBySeat || {};
    const decided = decisions[p.seat] ?? decisions[String(p.seat)];
    if (decided === "doubt" || decided === true) mark = "doubt";
    else if (decided === "believe" || decided === false) mark = "believe";
    else if ((state.doubters || state.doubtSeats || []).includes(p.seat)) {
      mark = "doubt";
    } else if ((state.believers || state.believeSeats || [])
        .includes(p.seat)) {
      mark = "believe";
    }
  }
  if (mark && typeof mark === "object") mark = mark.state;
  if (mark !== "doubt" && mark !== "believe") return "";
  const label = mark === "doubt" ? "Doubt" : "Believe";
  return '<span class="bewildermark ' + mark + '" title="Bewilder: ' +
    label + '" aria-label="Bewilder ' + label + '">' +
    (mark === "doubt" ? "?" : "✓") + " " + label + "</span>";
}
// Doubt and Believe marks belong to one declaration. They
// clear when that Bewilder finishes resolving, queued behind
// the flights and arrows already on screen so the marks stay
// readable through the effect and never linger into the next
// action. The engine state fallback in bewilderMarkHTML only
// reads while a declaration is live.
function clearBewilderMarks() {
  if (!S.bewilderMarks.size && !S.bewilderDeclaration) return;
  S.bewilderMarks = new Map();
  S.bewilderDeclaration = null;
  renderGated();
}
function queueClearBewilderMarks() {
  const token = S.token;
  S.pendingFx.push(() => queueFx(async () => {
    if (token === S.token) clearBewilderMarks();
  }));
  flushPendingFx();
}
function setBewilderMark(seat, mark) {
  if (seat === null || seat === undefined) return;
  if (mark === "doubt" || mark === "believe") {
    S.bewilderMarks.set(seat, mark);
  } else {
    S.bewilderMarks.delete(seat);
  }
  renderGated();
}
function markerChipsHTML(p) {
  const markers = p.markers || {};
  const chips = [];
  const scar = (markers.Scar || []).length;
  const farm = (markers.Farmland || []).length;
  if (scar) {
    chips.push('<button type="button" class="markerchip scar" ' +
      'data-marker-seat="' + p.seat + '" data-marker-type="Scar" ' +
      'title="Scar markers. Tap for identities.">Scar x' + scar +
      "</button>");
  }
  if (farm) {
    chips.push('<button type="button" class="markerchip farm" ' +
      'data-marker-seat="' + p.seat + '" data-marker-type="Farmland" ' +
      'title="Farmland markers. Tap for identities.">Farm x' + farm +
      "</button>");
  }
  return chips.length
    ? '<span class="markerstack">' + chips.join("") + "</span>" : "";
}
function statusChipsHTML(p) {
  const chips = [];
  const wine = p.flags && p.flags.wineBuff;
  if (wine) {
    chips.push('<span class="statuschip wine" title="Wine: next ' +
      'Attack this turn deals +' + wine + ' damage">Wine +' + wine +
      "</span>");
  }
  const g = generalOf(p);
  for (const skill of (g && g.skills) || []) {
    if (skill.limited && p.limitedUsed && p.limitedUsed[skill.name]) {
      chips.push('<span class="statuschip limited-used" title="' +
        esc(skill.name) + ' is a limited skill and has been used">' +
        esc(skill.name) + " used</span>");
    }
    if (skill.awakening && p.awakened && p.awakened[skill.name]) {
      chips.push('<span class="statuschip awakened" title="' +
        esc(skill.name) + ' has awakened">Awakened</span>');
    }
  }
  if (p.skillsLost) {
    chips.push('<span class="statuschip skills-lost" ' +
      'title="All general skills lost">Skills lost</span>');
  }
  return chips.length
    ? '<span class="statusstack">' + chips.join("") + "</span>" : "";
}
// Yellow Sky and Hegemony buttons on the other Qun and Wu panels:
// the Monarch skill belongs to Zhang Jiao or Sun Ce, but the player
// who may use it is the other Qun or Wu general, so the chip sits
// on that general tile. On the human tile it is a live button into
// the Play Phase selection; on bot tiles it shows availability.
function monarchSkillChipHTML(p) {
  if (!S.game || !p || p.alive === false) return "";
  const monarch = players().find((q) => q.role === "Monarch");
  if (!monarch || !monarch.alive || monarch.seat === p.seat) return "";
  const skills = ((monarch.general && monarch.general.skills) || [])
    .map((sk) => sk.name);
  let skill = null;
  if (p.kingdom === "Qun" && skills.includes("Yellow Sky") &&
      !(p.flags && p.flags.yellowSkyUsed)) skill = "Yellow Sky";
  if (p.kingdom === "Wu" && skills.includes("Hegemony") &&
      !(p.flags && p.flags.hegemonyUsed)) skill = "Hegemony";
  if (!skill) return "";
  const live = !!p.isHuman;
  return '<button type="button" class="monarchskillchip' +
    (live ? " live" : "") + '" data-monarch-skill="' + skill + '"' +
    (live ? "" : " disabled") + ' title="' + skill + " (" +
    esc(playerDisplayName(monarch)) + ' Monarch skill)">' + skill +
    "</button>";
}
function inspectMarkers(seat, type) {
  const p = playerAt(seat);
  if (!p) return;
  const cards = (p.markers && p.markers[type]) || [];
  const label = type === "Farmland" ? "Farm" : "Scar";
  const note = type === "Farmland"
    ? "Farmland markers reduce " + playerDisplayName(p) +
      "'s distance to other players by " + cards.length +
      " (outgoing only). Markers cannot be stolen or discarded."
    : "Scar markers keep " + playerDisplayName(p) +
      " alive through Undying. Hand size equals the Scar count. " +
      "Markers cannot be stolen or discarded.";
  openSheet("<h2>" + esc(playerDisplayName(p)) + " · " + label +
    " x" + cards.length + '</h2><div class="sub">' + esc(note) +
    "</div>" + cards.map((card) =>
      '<div class="zonecard"><b>' + esc(card.name) + "</b> " +
      '<span class="zmeta">' +
      esc(suitSymbol(card) + " " + rankLabel(card.rank)) +
      "</span></div>").join("") +
    '<button type="button" class="pillbtn primary" ' +
    'id="closesheet">Close</button>');
}
function tileHTML(p) {
  const g = generalOf(p);
  const name = playerDisplayName(p) || displayNameOf(g);
  const kingdom = p.kingdom || (g && g.kingdom) || "Qun";
  const hp = p.hp ?? (g ? g.maxHp : 0);
  const maxHp = p.maxHp ?? (g ? g.maxHp : 0);
  const delayed = (p.judgement || []).map((c) =>
    '<span class="delayed" title="Delayed Spell">' + esc(c.asDelayed || c.name) + "</span>").join("");
  const equip = equipmentList(p).map((e) =>
    '<span class="equip"' +
    (p.isHuman ? ' data-equip-uid="' + e.card.uid +
      '" title="Tap for description"' : "") +
    '><span class="icon">' + equipIcon(e.kind) + "</span>" +
    '<span class="sr' + (isRed(e.card) ? " red" : "") + '">' +
    esc(suitSymbol(e.card) + rankLabel(e.card.rank)) + "</span>" +
    '<span class="ename">' + esc(e.card.name) + "</span>" +
    (e.detail ? '<span class="detail">' + esc(e.detail) + "</span>" : "") +
    "</span>").join("");
  const handCount = displayHandCount(p);
  const orbCls = maxHp >= 9 ? "orbs many9" :
    maxHp === 8 ? "orbs many8" :
    maxHp === 7 ? "orbs many7" :
    maxHp === 6 ? "orbs many6" : "orbs";
  const displayChained = S.chainDisplayOverrides
    && S.chainDisplayOverrides.has(p.seat)
    ? S.chainDisplayOverrides.get(p.seat) : p.chained;
  return '<div class="nameplate">' + esc(name) + "</div>" +
    '<div class="tilewrap' + (displayChained ? " chained" : "") +
    (p.flipped ? " flipped" : "") + '"><div class="tile">' +
    '<div class="artwrap"><img src="' + esc(generalArt(g)) + '" alt="' + esc(name) + '">' +
    (displayChained ? chainOverlayHTML() : "") +
    '<span class="' + orbCls + '" title="Health ' + hp + "/" + maxHp +
    '">' + orbsHTML(hp, maxHp) + "</span>" +
    (delayed ? '<span class="delayedstack">' + delayed + "</span>" : "") +
    markerChipsHTML(p) + statusChipsHTML(p) +
    '<span class="equipstack">' + equip + "</span></div></div>" +
    '<span class="kbanner ' + kingdomClass(kingdom) +
    '" title="Kingdom"><span class="kcloth">' +
    '<span class="ktext">' + esc(kingdomLabel(kingdom)) +
    "</span></span></span>" +
    roleBadgeHTML(p) +
    (p.flipped ? flippedBadgeHTML() : "") +
    bewilderMarkHTML(p) +
    monarchSkillChipHTML(p) +
    (p.alive === false ? '<span class="deadtag">Eliminated</span>' : "") +
    '<span class="handfan" title="Hand cards"><span class="fan-card a"></span>' +
    '<span class="fan-card b"></span><span class="fan-count">' + handCount + "</span></span></div>";
}
function emptySeatHTML(role, label) {
  const badge = role === "Unknown"
    ? '<span class="rolebadge unknown" title="Role: Unknown">' +
      '<span class="rolebadge-q" aria-hidden="true">?</span></span>'
    : '<span class="rolebadge ' + role.toLowerCase() + '" title="Role: ' +
      esc(role) + '"><img src="assets/roles/' + role.toLowerCase() +
      '.webp" alt="' + esc(role) + '"></span>';
  return '<div class="nameplate empty" aria-hidden="true">&nbsp;</div>' +
    '<div class="tilewrap"><div class="emptytile">' +
    '<span class="seatlabel">' + esc(label) + "</span></div>" +
    badge + "</div>";
}
// Number badge showing click order when several targets are being picked.
// For Lust the order carries meaning: first selected initiates the Duel,
// second selected plays Attack first.
function targetOrderHTML(ts, seat) {
  if (!ts || !ts.ordered || ts.max < 2) return "";
  const index = ts.ordered.indexOf(seat);
  if (index < 0) return "";
  return '<span class="targetorder" title="Selected target ' + (index + 1) +
    '">' + (index + 1) + "</span>";
}
function cardFaceHTML(card) {
  const detail = cardDetail(card);
  const nameSize = cardNameFontCqw(card.name).toFixed(2);
  const footSize = cardFootFontCqw(card.type, detail).toFixed(2);
  return '<span class="cardhead"><span class="suitrank"><span class="suit">' +
    esc(suitSymbol(card)) + '</span><span class="rank">' + esc(rankLabel(card.rank)) +
    '</span></span><span class="cname" style="font-size:' + nameSize +
    'cqw">' + esc(card.name) + "</span></span>" +
    '<span class="art"><img src="' + esc(cardArt(card)) + '" alt=""></span>' +
    '<span class="cardfoot"><span class="ctype" style="font-size:' +
    footSize + 'cqw">' + esc(card.type || "") + "</span>" +
    (detail ? '<span class="crange" style="font-size:' + footSize +
      'cqw">' + esc(detail) + "</span>" : "") + "</span>";
}
function attachLongPress(el, fn) {
  let timer = null;
  el.addEventListener("pointerdown", () => {
    timer = setTimeout(() => { el.dataset.longPressed = "1"; fn(); }, 550);
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) =>
    el.addEventListener(ev, () => clearTimeout(timer)));
  el.addEventListener("contextmenu", (ev) => { ev.preventDefault(); fn(); });
}
function wasLongPress(el) {
  if (el.dataset.longPressed) { delete el.dataset.longPressed; return true; }
  return false;
}

// ---- Action shape helpers (contract prompt kind 1) ----
function actionCardNeeds(action) {
  if (!action) return null;
  let min = null, max = null;
  // Benevolence and Equilibrium carry minCards and maxCards with
  // needsCards 0. The range must win over the zero, or every hand card
  // greys out and the skill can never collect its selection.
  if (typeof action.needsCards === "number" && action.needsCards > 0) {
    min = max = action.needsCards;
  } else if (typeof action.minCards === "number" || typeof action.maxCards === "number") {
    min = action.minCards ?? 0;
    max = action.maxCards ?? 99;
  } else if (action.skillName && VARIABLE_CARD_SKILLS[action.skillName]) {
    min = VARIABLE_CARD_SKILLS[action.skillName];
    max = 99;
  }
  if (min === null) return null;
  let pool = Array.isArray(action.cardUids) && action.cardUids.length
    ? new Set(action.cardUids) : null;
  // Benevolence gifts hand cards only. Equilibrium discards from hand or
  // the Equipment Zone, so its pool names the equipped cards too and the
  // hand row shows them beside the hand for picking.
  const human = humanPlayer();
  if (human && action.skillName === "Benevolence") {
    pool = new Set((human.hand || []).map((c) => c.uid));
  } else if (human && action.skillName === "Equilibrium") {
    pool = new Set([...(human.hand || []).map((c) => c.uid),
      ...equipmentList(human).map((e) => e.card.uid)]);
  }
  return { min, max, pool };
}
function actionTargets(action) {
  if (!action || !Array.isArray(action.targetSeats)) return null;
  return {
    legal: new Set(action.targetSeats),
    min: action.minTargets ?? 1,
    max: action.maxTargets ?? 1,
  };
}
function actionLabel(action) {
  const card = action.cardUid ? findHumanCard(action.cardUid) : null;
  if (action.asName === "Reforge") {
    return "Iron Chains (Reforge: discard and draw)";
  }
  if (action.asName === "Iron Chains" && card) {
    return card.name === "Iron Chains"
      ? "Iron Chains (link or unlink up to two) or Reforge"
      : card.name + " as Iron Chains (link or unlink up to two) or Reforge";
  }
  // Mounts name their type in every prompt path, so a stacked hand
  // card still reads as +1 or -1 before it is played. Engine labels
  // carry the suffix too; rebuild from the card here so a plain
  // label can never bypass it.
  if (card && card.subtype === "Mount" && card.mount) {
    const base = card.name + " (" + card.mount + " Mount)";
    return action.asName && action.asName !== card.name
      ? base + " as " + action.asName : base;
  }
  if (card && card.type === "Equipment" &&
      (!action.asName || action.asName === card.name)) {
    const detail = cardDetail(card);
    return card.name + (detail ? " (" +
      (card.subtype === "Weapon" ? "Weapon, " + detail : detail) +
      ")" : "");
  }
  if (action.label) return action.label;
  if (action.skillName) return action.skillName;
  const base = card ? card.name : "Action";
  return action.asName && action.asName !== base ? base + " as " + action.asName : base;
}
// Borrowed Sword picks two targets in sequence before the card is
// played: a general holding a weapon, then a general in that
// holder's range. The engine action carries the dependent map.
function isBorrowedSwordAction(action) {
  return !!(action && action.secondTargetSeatsByHolder);
}
function borrowedVictimSeats(action, holderSeat) {
  return (action.secondTargetSeatsByHolder || {})[holderSeat] || [];
}
function bewilderVictimSeats(p, holderSeat) {
  const byHolder = (p.prompt && (p.prompt.secondTargetSeatsByHolder ||
    p.prompt.victimSeatsByHolder)) || p.secondTargetSeatsByHolder || {};
  if (Array.isArray(byHolder[holderSeat])) return byHolder[holderSeat];
  const holder = playerAt(holderSeat);
  const weapon = holder && holder.equipment && holder.equipment.weapon;
  const range = weapon && weapon.range ? weapon.range : 1;
  return players().filter((q) => q.alive && q.seat !== holderSeat &&
    uiDistance(holderSeat, q.seat) <= range).map((q) => q.seat);
}
function targetSelection() {
  const p = S.pending;
  if (!p) return null;
  if (p.kind === "playAction" && p.selectedAction) {
    const needs = actionCardNeeds(p.selectedAction);
    if (p.selectedAction.selectCardsFirst && needs &&
        p.selectedCards.length < needs.min) {
      return null;
    }
    const t = actionTargets(p.selectedAction);
    if (t && isBorrowedSwordAction(p.selectedAction)) {
      // Stage one lights weapon holders. Once a holder is chosen,
      // stage two lights only generals in that holder's range.
      const holderSeat = p.selectedTargets[0];
      const legal = holderSeat === undefined ? t.legal
        : new Set(borrowedVictimSeats(p.selectedAction, holderSeat));
      return { legal, chosen: new Set(p.selectedTargets),
        ordered: [...p.selectedTargets], max: 2 };
    }
    if (t) return { legal: t.legal, chosen: new Set(p.selectedTargets),
      ordered: [...p.selectedTargets], max: t.max };
  }
  if (p.kind === "chooseTargets") {
    return { legal: new Set(p.prompt.targetSeats || []),
      chosen: new Set(p.selectedTargets),
      ordered: [...p.selectedTargets], max: p.prompt.max || 2 };
  }
  if (p.kind === "chooseTarget") {
    return { legal: new Set(p.prompt.targetSeats || []),
      chosen: new Set(p.selectedTarget === null ? [] : [p.selectedTarget]), max: 1 };
  }
  if (p.kind === "cardAndTarget") {
    return { legal: new Set(p.targetSeats || []),
      chosen: new Set(p.selectedTarget === null ||
        p.selectedTarget === undefined ? [] : [p.selectedTarget]),
      ordered: p.selectedTarget === null ||
        p.selectedTarget === undefined ? [] : [p.selectedTarget],
      max: 1 };
  }
  if (p.kind === "bewilderBorrowedSword") {
    const holderSeat = p.selectedTargets[0];
    const legal = holderSeat === undefined
      ? new Set(p.holderSeats || p.prompt.targetSeats || [])
      : new Set(bewilderVictimSeats(p, holderSeat));
    return { legal, chosen: new Set(p.selectedTargets),
      ordered: [...p.selectedTargets], max: 2 };
  }
  if (p.kind === "forcedAttack") {
    const legal = new Set(p.prompt.nearestSeats ||
      p.prompt.targetSeats || p.prompt.victimSeats ||
      nearestTargetSeats(promptSeat(p.prompt)));
    return { legal,
      chosen: new Set(p.selectedTarget === null ||
        p.selectedTarget === undefined ? [] : [p.selectedTarget]),
      max: 1 };
  }
  if (p.kind === "respond" && p.prompt.cardName === "Total Chaos" &&
      p.prompt.victimSeat !== null &&
      p.prompt.victimSeat !== undefined) {
    // Fallback respond shape: the nearest victim wears the
    // chosen halo while the Attack is selected.
    return { legal: new Set([p.prompt.victimSeat]),
      chosen: new Set([p.prompt.victimSeat]), max: 1 };
  }
  return null;
}
function playConfirmReady(p) {
  const action = p.selectedAction;
  if (!action) return false;
  const needs = actionCardNeeds(action);
  if (needs && (p.selectedCards.length < needs.min ||
      p.selectedCards.length > needs.max)) return false;
  const t = actionTargets(action);
  if (t && (p.selectedTargets.length < t.min ||
      p.selectedTargets.length > t.max)) return false;
  if (isBorrowedSwordAction(action)) {
    const [holderSeat, victimSeat] = p.selectedTargets;
    if (!borrowedVictimSeats(action, holderSeat).includes(victimSeat)) {
      return false;
    }
  }
  if (action.skillName === "Association"
      && p.selectedTargets.length === 2) {
    // Lu Su pays exactly the hand-count difference, and only
    // a pair he can pay for can confirm.
    const a = playerAt(p.selectedTargets[0]);
    const b = playerAt(p.selectedTargets[1]);
    const human = humanPlayer();
    if (!a || !b || !human) return false;
    const diff = Math.abs((a.hand || []).length
      - (b.hand || []).length);
    if (diff > (human.hand || []).length) return false;
    if (p.selectedCards.length !== diff) return false;
  }
  return true;
}

// Dynamic actor, center stack, and animation tracking. The engine gives
// the UI state snapshots, human prompts, and log lines. It gives no
// structured action events, so this layer infers the current decider,
// the resolving action, and animation cues from log lines and prompts.
// A structured engine event hook would make this exact. See the report
// notes for the hook shape that would replace the inference.
const CARD_NAMES_BY_LENGTH = Object.keys(ALL_CARD_INFO || CARD_INFO || {})
  .sort((a, b) => b.length - a.length);
const SUIT_BY_SYMBOL = { "♠": "spade", "♥": "heart", "♣": "club", "♦": "diamond" };

function seatByName(name) {
  const p = players().find((q) => q.name === name);
  return p ? p.seat : null;
}
function aliveOrderFrom(fromSeat, includeFrom) {
  const ps = players();
  const out = [];
  for (let i = includeFrom ? 0 : 1; i <= ps.length; i++) {
    const p = ps[(fromSeat + i) % ps.length];
    if (p && p.alive) out.push(p.seat);
    if (!includeFrom && i === ps.length) break;
    if (includeFrom && i === ps.length - 1) break;
  }
  return out;
}
function setDecider(seat) {
  if (seat === null || seat === undefined || !playerAt(seat)) return;
  if (S.deciderSeat !== seat) {
    S.deciderSeat = seat;
    S.deciderSince = performance.now();
  }
  scheduleDisplayedDecider(seat);
}
// Queue the visible border move behind the animations that
// lead to this decision. Handlers often name the decider
// before queueing the card flight and arrow, so the job is
// committed at the end of the handler (each log line, engine
// event, and prompt), when the flight and arrow already sit
// ahead of it in the queue. A microtask fallback commits
// decider changes from paths with no handler boundary. Each
// handler commits its own job, so an Attack arrow, the border
// on the target, the Dodge flight, and the border back on
// the attacker stay four beats even when a bot decides and
// logs the Dodge in the same engine stack as the Attack.
function scheduleDisplayedDecider(seat) {
  // Every named decider queues in order. The old single-slot
  // schedule overwrote an intermediate decider named in the
  // same handler, and the commit coalesced adjacent border
  // jobs, so a Borrowed Sword holder, a Negation window, or a
  // Total Chaos victim could decide without the border ever
  // landing on them. Now each seat gets its own job and a
  // visible dwell before the next seat takes the border.
  const last = S.scheduledDeciders[S.scheduledDeciders.length - 1];
  if (!last || last.seat !== seat) {
    S.scheduledDeciders.push({ seat, token: S.token });
  }
  S.scheduledDeciderSeat = seat;
  S.scheduledDeciderToken = S.token;
  if (S.displayDeciderScheduled) return;
  S.displayDeciderScheduled = true;
  queueMicrotask(() => commitScheduledDecider());
}
function commitScheduledDecider() {
  if (!S.displayDeciderScheduled && !S.scheduledDeciders.length) return;
  S.displayDeciderScheduled = false;
  const queued = S.scheduledDeciders.splice(0);
  S.scheduledDeciderSeat = null;
  S.scheduledDeciderToken = null;
  for (const { seat: next, token } of queued) {
    if (token !== S.token || next === null || next === undefined) continue;
    const run = async () => {
      if (token !== S.token) return;
      applyDisplayedDecider(next);
      // A following border job waits a readable beat, so this
      // decider is seen deciding, never skipped by coalescing.
      if (S.fxQueue.length &&
          S.fxQueue[0].deciderSeat !== undefined &&
          S.fxQueue[0].deciderSeat !== next) {
        await sleep(fxMs(320, 130, 700));
      }
    };
    run.deciderSeat = next;
    const job = () => queueFx(run);
    job.deciderSeat = next;
    S.pendingFx.push(job);
  }
  flushPendingFx();
}
// The seat a prompt belongs to, for every prompt kind. The
// engine names seat on all human prompts; chooser and rescuer
// spellings cover structured-event prompts, and a known kind
// with no seat still belongs to the human seat it was asked of.
function promptSeat(prompt) {
  if (!prompt) return null;
  for (const key of ["seat", "chooserSeat", "rescuerSeat",
      "deciderSeat", "actorSeat"]) {
    if (prompt[key] !== null && prompt[key] !== undefined) {
      return prompt[key];
    }
  }
  return humanSeat();
}
// Public distance, mirroring the engine: alive-seat ring,
// mounts, Horse Riding, Farmland, and Militia. Every input is
// public board state, so Total Chaos nearest targets and
// their arrows can be named without reading a hand.
function uiDistance(fromSeat, toSeat) {
  if (fromSeat === toSeat) return 0;
  const alive = players().filter((q) => q.alive);
  const seats = alive.map((q) => q.seat);
  const i = seats.indexOf(fromSeat);
  const j = seats.indexOf(toSeat);
  if (i < 0 || j < 0) return 99;
  const n = seats.length;
  let d = Math.min((j - i + n) % n, (i - j + n) % n);
  const from = playerAt(fromSeat);
  const to = playerAt(toSeat);
  const hasSkill = (q, name) => !!q && ((q.general &&
    (q.general.skills || []).some((sk) => sk.name === name)) ||
    (q.gainedSkills || []).includes(name));
  if (from && from.equipment && from.equipment.minusMount) d -= 1;
  if (hasSkill(from, "Horse Riding")) d -= 1;
  if (from && from.markers && from.markers.Farmland &&
      hasSkill(from, "Farmsteading")) {
    d -= from.markers.Farmland.length;
  }
  if (hasSkill(from, "Militia") && from.hp > 2) d -= 1;
  if (to && to.equipment && to.equipment.plusMount) d += 1;
  if (hasSkill(to, "Militia") && to.hp <= 2) d += 1;
  return Math.max(1, d);
}
function nearestTargetSeats(seat) {
  const from = playerAt(seat);
  if (!from) return [];
  const hasSkill = (q, name) => !!q && ((q.general &&
    (q.general.skills || []).some((sk) => sk.name === name)) ||
    (q.gainedSkills || []).includes(name));
  const candidates = players().filter((q) => q.alive &&
    q.seat !== seat &&
    !(hasSkill(q, "Empty Fortress Stratagem") &&
      displayHandCount(q) === 0));
  if (!candidates.length) return [];
  const min = Math.min(...candidates.map((q) =>
    uiDistance(seat, q.seat)));
  return candidates.filter((q) => uiDistance(seat, q.seat) === min)
    .map((q) => q.seat);
}
function logicalDeciderSeat() {
  if (S.setupActive || !S.game) return null;
  const p = S.pending;
  if (p && p.prompt) return promptSeat(p.prompt);
  if (S.deciderSeat !== null && playerAt(S.deciderSeat)) return S.deciderSeat;
  return S.game.currentSeat;
}
function activeSeat() {
  if (S.setupActive || !S.game) return null;
  // The border shows the displayed seat, never the logical
  // decider ahead of its arrow. Before the first display job
  // lands there is nothing to hold back, so fall through.
  if (S.displayedDeciderSeat !== null &&
      playerAt(S.displayedDeciderSeat)) {
    return S.displayedDeciderSeat;
  }
  return logicalDeciderSeat();
}
function fxMs(base, min, max) {
  // Caps widen past the old range so the slowest and fastest levels
  // still change animation pace instead of clamping to the same value.
  return Math.max(min / 4, Math.min(max * 3, botDelayMs(base)));
}
function snapshotSourceRects() {
  document.querySelectorAll("#hand .card[data-uid]").forEach((el) => {
    S.sourceRects.hand.set(el.dataset.uid, el.getBoundingClientRect());
  });
  // Only real seat hosts. Animation clones also carry
  // data-seat for identification; letting them into this map
  // overwrote a general tile rect with a flying clone rect,
  // so the next card flight launched from a random place.
  document.querySelectorAll("#seats .seat[data-seat], #me[data-seat]")
    .forEach((el) => {
      const tile = el.querySelector(".tile") || el;
      S.sourceRects.seats.set(Number(el.dataset.seat),
        tile.getBoundingClientRect());
    });
}
function seatElement(seat) {
  // Real seat hosts only, never an animation clone that
  // happens to carry the same data-seat.
  return document.querySelector(
    '#seats .seat[data-seat="' + seat + '"], #me[data-seat="' +
    seat + '"]');
}
function tileRect(seat) {
  const el = seatElement(seat);
  if (el) return (el.querySelector(".tile") || el).getBoundingClientRect();
  return S.sourceRects.seats.get(seat) || null;
}
function fxBusy() {
  return S.fxRunning || S.fxQueue.length > 0 || S.pendingFx.length > 0;
}
function queueFx(fn) {
  // Nothing is droppable. The old backlog cap silently discarded
  // queued arrows when more than seven jobs waited, so a target
  // could take damage from an arrow that never drew. Resolution
  // gates on this queue instead, which keeps the backlog short.
  const item = { fn };
  if (fn.deciderSeat !== undefined) item.deciderSeat = fn.deciderSeat;
  S.fxQueue.push(item);
  runFxQueue();
}
async function runFxQueue() {
  if (S.fxRunning) return;
  S.fxRunning = true;
  for (;;) {
    while (S.fxQueue.length) {
      await waitWhilePaused();
      const item = S.fxQueue.shift();
      try { await item.fn(); } catch (e) { /* Animation only. */ }
    }
    // Pending flights are animations too. Draining the queue
    // while a draw flight still sat in pendingFx released the
    // deferred render early: drawn cards appeared in the hand
    // and counts jumped, then the flight played over them.
    // Flush and keep going until nothing is left anywhere.
    if (!S.pendingFx.length) break;
    flushPendingFx();
    if (!S.fxQueue.length) break;
  }
  S.fxRunning = false;
  // Every flight has landed: badges equal the engine hand
  // again, whatever a flow forgot to adjust by delta. Points
  // Duel, hand swaps, and bulk discards all resync here.
  syncDisplayHandCounts();
  // Release the held-back render before waking gate waiters, so
  // the border timestamp they measure dwell from is the moment
  // the border and outcome actually reached the screen.
  if (S.renderDeferred) {
    S.renderDeferred = false;
    render();
  }
  const waiters = S.fxIdleWaiters.splice(0);
  waiters.forEach((resolve) => resolve());
}
function fxIdle() {
  if (!S.fxRunning && !S.fxQueue.length) return Promise.resolve();
  return new Promise((resolve) => S.fxIdleWaiters.push(resolve));
}
function flushPendingFx() {
  const pending = S.pendingFx.splice(0);
  pending.forEach((fn) => fn());
}
// Move only the green border and thinking text on the tiles
// already on screen. Seat contents stay as they were until
// the deferred full render, so HP and hand-count changes
// cannot reveal early. This runs as a queued job after the
// flight and arrow that name the decider, never during them.
function applyDisplayedDecider(seat) {
  if (seat === null || seat === undefined || !playerAt(seat)) return;
  const changed = S.displayedDeciderSeat !== seat;
  S.displayedDeciderSeat = seat;
  let shown = false;
  document.querySelectorAll("#seats .seat[data-seat], #me[data-seat]")
    .forEach((el) => {
    const on = Number(el.dataset.seat) === seat;
    el.classList.toggle("current", on);
    if (on) shown = true;
  });
  document.querySelectorAll(".thinking").forEach((el) => el.remove());
  const thinkSeat = thinkingSeat();
  if (thinkSeat !== null && thinkSeat !== undefined) {
    const host = seatElement(thinkSeat);
    const p = playerAt(thinkSeat);
    if (host && p) {
      const el = document.createElement("div");
      el.className = "thinking";
      el.textContent = playerDisplayName(p) + " is thinking";
      host.appendChild(el);
    }
  }
  if (shown && (changed || S.renderedDeciderSeat !== seat)) {
    S.renderedDeciderSeat = seat;
    S.deciderRenderedAt = performance.now();
  }
}
function applyDeciderBorder() {
  // Reapply the displayed seat only. Reading the logical
  // decider here moved the border onto the target while its
  // arrow was still drawing.
  if (S.displayedDeciderSeat !== null &&
      S.displayedDeciderSeat !== undefined) {
    applyDisplayedDecider(S.displayedDeciderSeat);
  }
}
// Render for engine state changes. While any animation is queued
// or running, only the centre row (the resolving cards, already
// public) updates; seats, hand, log, prompts, and the border
// wait for the queue to reach them. UI interactions call
// render() directly and stay immediate.
function renderGated() {
  if (S.setupActive || !fxBusy()) {
    S.renderDeferred = false;
    render();
    return;
  }
  S.renderDeferred = true;
  renderCenter();
}
// The resolution gate. Engine outcomes (damage, healing, card
// takes, death) and human prompts wait here until every queued
// arrow, card flight, and claw has finished, the deferred render
// has landed, and the green border has dwelled on the decider.
// Every duration scales with the speed dial through fxMs and
// botDelayMs, including the stuck-animation safety cap, which
// used to be a flat 4000ms that expired mid-arrow at slow speeds.
async function waitFxGate(opts = {}) {
  const dwell = !opts || opts.dwell !== false;
  for (;;) {
    if (!S.setupActive) processNewLogLines();
    flushPendingFx();
    if (!fxBusy()) break;
    const cap = Math.max(4000, botDelayMs(9000));
    const drained = await Promise.race([
      fxIdle().then(() => true),
      sleep(cap).then(() => false),
    ]);
    if (!drained) break; // Stuck animation: never hang the game.
  }
  if (S.renderDeferred) {
    S.renderDeferred = false;
    syncDisplayHandCounts();
    render();
  } else if (!fxBusy()) {
    syncDisplayHandCounts();
  }
  // Safety net: a decider named with no animation queued and
  // no display job pending still lands before the dwell, so
  // the prompt and border arrive together. A queued display
  // job already ran inside the drain above.
  if (!fxBusy() && !S.displayDeciderScheduled) {
    const seat = logicalDeciderSeat();
    if (seat !== null && seat !== undefined &&
        seat !== S.displayedDeciderSeat) {
      applyDisplayedDecider(seat);
    }
  }
  applyDeciderBorder();
  if (dwell) {
    const since = S.deciderRenderedAt || S.deciderSince;
    const wait = fxMs(520, 200, 1050) - (performance.now() - since);
    if (wait > 0) await sleep(wait);
  }
}
function showBanner(text) {
  const el = $("actionbanner");
  if (!el) return;
  el.innerHTML = roleColoredText(text);
  el.classList.add("open");
  const token = ++S.bannerSeq;
  sleep(fxMs(2000, 900, 3200)).then(() => {
    if (token === S.bannerSeq) el.classList.remove("open");
  });
}
// Skill broadcast, Yin-Yang Swords style, for every skill
// use. Dedupe is by event instance only: the structured
// event, its adapter double-path copy, and its tagged log
// line all carry the same eventId and show once. A genuine
// repeat use carries a new eventId (or none, on a log-only
// path) and always shows, however close the log lines sit.
function generalSkillsOf(player) {
  if (!player) return [];
  const general = ALL_GENERALS.find((g) => g.id === player.generalId) ||
    ALL_GENERALS.find((g) => displayNameOf(g) ===
      playerDisplayName(player));
  const skills = (general && general.skills) || player.skills || [];
  return skills.map((skill) => typeof skill === "string"
    ? skill : skill.name).filter(Boolean);
}
function playerHasSkill(seat, skillName) {
  return generalSkillsOf(playerAt(seat)).includes(skillName);
}
function showSkillBanner(actorSeat, skillName, targetSeats = [],
    text = null, eventId = undefined) {
  if (!skillName) return false;
  const targets = [...new Set((targetSeats || [])
    .filter((seat) => seat !== null && seat !== undefined &&
      seat !== actorSeat))];
  const id = eventId === undefined ? S.currentLogEventId : eventId;
  if (id !== null && id !== undefined) {
    if (S.skillBannerSeen.has(id)) return false;
    S.skillBannerSeen.add(id);
  }
  // v3.1.4: one announcement owner. Structured skillUse
  // events carry an id and always show on a genuine repeat.
  // Untagged log fallbacks and consequence lines for the same
  // actor and skill inside the banner window are duplicates
  // of that structured announcement, never a second banner.
  if (!S.skillBannerRecent) S.skillBannerRecent = new Map();
  const recentKey = actorSeat + ":" + skillName;
  const now = Date.now();
  if ((id === null || id === undefined)
      && now - (S.skillBannerRecent.get(recentKey) || 0) < 2500) {
    return false;
  }
  S.skillBannerRecent.set(recentKey, now);
  const actor = actorSeat === null || actorSeat === undefined
    ? "" : playerName(actorSeat);
  const targetText = targets.map((seat) => playerName(seat))
    .join(", ");
  showBanner(text || ((actor ? actor + " uses " : "") + skillName +
    (targetText ? " on " + targetText : "")));
  return true;
}
// One arrow per event instance, same eventId rule as the
// banner: adapter double-path and tagged log line draw once,
// a genuine repeat always draws again.
function claimArrowIdentity(identity, specs) {
  const clean = (specs || []).filter((spec) => arrowSpecSeats(spec));
  if (!clean.length) return [];
  const id = identity === undefined ? S.currentLogEventId : identity;
  if (id !== null && id !== undefined) {
    if (S.arrowSeen.has(id)) return [];
    S.arrowSeen.add(id);
  }
  // Untagged consequence logs (Benevolence gives, Prudence lets
  // draw, Dauntless pressures) repeat the arrow their structured
  // skillUse already drew. Same specs within a few log entries
  // is that duplicate; a genuine repeat arrives after the
  // intervening resolution logs and draws again.
  const signature = clean.map((spec) =>
    arrowSpecSeats(spec).join(">")).sort().join("|");
  const now = Date.now();
  const recent = S.arrowRecent.get(signature);
  if ((id === null || id === undefined) && recent
      && S.logSeenIndex - recent.logIndex <= 4
      && now - recent.at < 4000) {
    return [];
  }
  S.arrowRecent.set(signature,
    { logIndex: S.logSeenIndex, at: now });
  return clean;
}
function queueSkillArrows(skillName, specs, eventId = undefined) {
  const clean = (specs || []).filter((spec) => Array.isArray(spec) &&
    spec[0] !== null && spec[0] !== undefined &&
    spec[1] !== null && spec[1] !== undefined && spec[0] !== spec[1]);
  if (!clean.length) return false;
  return queueArrows(clean, eventId);
}

// Original red brush arrow drawn as SVG paths. The shaft tapers, the
// edges jitter like dry brush strokes, and the head is two smaller
// chevron strokes. A clip rectangle extends the arrow from source to
// target, holds briefly, then wipes it away in the same direction.
function brushNoise(i, seed) {
  const v = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}
function brushShaftPath(length, seed) {
  const bow = Math.min(24, length * 0.055);
  const steps = Math.max(10, Math.min(26, Math.round(length / 22)));
  const top = [];
  const bottom = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = t * length;
    const y = -bow * Math.sin(Math.PI * t);
    const width = (4.5 + 7.5 * Math.pow(Math.sin(Math.PI *
      Math.min(1, 0.12 + t * 0.95)), 0.65)) * (1 - 0.22 * t);
    const jag = brushNoise(i, seed) * 1.7;
    top.push([x, y - width / 2 + jag]);
    bottom.push([x, y + width / 2 - jag]);
  }
  const pts = top.concat(bottom.reverse());
  return "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1))
    .join(" L") + " Z";
}
function brushHeadPath(length, side, seed) {
  // Head at half its former size: length, spread, stroke
  // widths, and jitter all scale by one half. Shaft unchanged.
  const headLen = Math.max(13, Math.min(23, length * 0.085));
  const spread = headLen * 0.74;
  const tipX = length + 3.5;
  const tailX = length - headLen;
  const tailY = side * spread;
  const midX = length - headLen * 0.42;
  const midY = side * spread * 0.46;
  const wTip = 4.25;
  const wMid = 3.5;
  const j = (i) => brushNoise(i, seed + side * 3) * 1.1;
  const pts = [
    [tipX, j(1)],
    [midX, midY - wMid + j(2)],
    [tailX + 3.5, tailY - 1.25 + j(3)],
    [tailX, tailY + j(4)],
    [tailX + 5, tailY + 1 + j(5)],
    [midX, midY + wMid + j(6)],
    [length - 1, side * 1.5 + wTip * 0.4],
  ];
  return "M" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1))
    .join(" L") + " Z";
}
// An arrow spec is a pair [fromSeat, toSeat] or a chain
// { chain: [initiator, first, second] } for Borrowed Sword and
// Lust: one continuous arrow that extends initiator to first
// target, then continues first to second in a single flowing
// motion, with the head only at the final tip.
function arrowSpecSeats(spec) {
  const raw = Array.isArray(spec) ? spec
    : (spec && Array.isArray(spec.chain) ? spec.chain : []);
  const seats = [];
  for (const seat of raw) {
    if (seat === null || seat === undefined) continue;
    if (seats.length && seats[seats.length - 1] === seat) continue;
    seats.push(seat);
  }
  return seats.length >= 2 ? seats : null;
}
// Pure segment geometry for one spec, given tile centres by seat.
// Each segment carries its fraction of the whole path length, so
// the clip reveal and the wipe travel the chain leg by leg in
// order instead of drawing two arrows at once.
function arrowSpecSegments(spec, centers) {
  const seats = arrowSpecSeats(spec);
  if (!seats) return [];
  const legs = [];
  for (let i = 0; i + 1 < seats.length; i++) {
    const from = centers[seats[i]];
    const to = centers[seats[i + 1]];
    if (!from || !to) return [];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const dist = Math.hypot(dx, dy);
    if (dist < 30) return [];
    const ux = dx / dist;
    const uy = dy / dist;
    // The shaft starts clear of the initiator tile and stops
    // short of the final target. A chain joint runs to the first
    // target centre, so the stroke turns there without a gap.
    const startInset = i === 0 ? Math.min(52, dist * 0.2) : 0;
    const endInset = i === seats.length - 2
      ? Math.min(38, dist * 0.14) : 0;
    legs.push({
      fromSeat: seats[i], toSeat: seats[i + 1],
      sx: from[0] + ux * startInset,
      sy: from[1] + uy * startInset,
      angle: Math.atan2(dy, dx) * 180 / Math.PI,
      length: Math.max(24, dist - startInset - endInset),
      head: i === seats.length - 2,
      seed: seats[i] * 10 + seats[i + 1] + i,
    });
  }
  const total = legs.reduce((sum, leg) => sum + leg.length, 0);
  let done = 0;
  for (const leg of legs) {
    leg.startFrac = done / total;
    done += leg.length;
    leg.endFrac = done / total;
  }
  return legs;
}
function drawArrows(specs) {
  let svg = $("arrowlayer");
  if (!svg) {
    // Defensive: an older reset cleared the effects layer and took the
    // SVG arrow layer with it, so every arrow silently drew nowhere.
    const layer = $("fxlayer");
    if (!layer) return Promise.resolve();
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.id = "arrowlayer";
    svg.setAttribute("aria-hidden", "true");
    layer.appendChild(svg);
  }
  const clean = (specs || []).filter((spec) => arrowSpecSeats(spec));
  if (!clean.length) return Promise.resolve();
  svg.setAttribute("viewBox",
    "0 0 " + window.innerWidth + " " + window.innerHeight);
  const NS = "http://www.w3.org/2000/svg";
  const groups = [];
  let maxLegs = 1;
  clean.forEach((spec, index) => {
    const centers = {};
    for (const seat of arrowSpecSeats(spec)) {
      const rect = tileRect(seat);
      if (rect) {
        centers[seat] = [rect.left + rect.width / 2,
          rect.top + rect.height / 2];
      }
    }
    const legs = arrowSpecSegments(spec, centers);
    maxLegs = Math.max(maxLegs, legs.length);
    legs.forEach((leg, legIndex) => {
      const { sx, sy, length, angle, seed } = leg;
      const clipId = "arrowclip-" + Date.now() + "-" + index + "-" +
        legIndex + "-" + Math.floor(Math.random() * 1e6);
      const defs = document.createElementNS(NS, "defs");
      const clip = document.createElementNS(NS, "clipPath");
      clip.setAttribute("id", clipId);
      const rect = document.createElementNS(NS, "rect");
      rect.setAttribute("x", "-14");
      rect.setAttribute("y", "-70");
      rect.setAttribute("width", "0");
      rect.setAttribute("height", "140");
      clip.appendChild(rect);
      defs.appendChild(clip);
      const group = document.createElementNS(NS, "g");
      group.setAttribute("transform",
        "translate(" + sx + " " + sy + ") rotate(" + angle + ")");
      group.setAttribute("class", "brush-arrow");
      // The clip must live inside the transformed group. On the group
      // itself it resolves in screen coordinates and clips the arrow to
      // a small box at the top-left corner, so nothing ever shows.
      const clipped = document.createElementNS(NS, "g");
      clipped.setAttribute("clip-path", "url(#" + clipId + ")");
      group.appendChild(clipped);
      const bow = Math.min(24, length * 0.055);
      const streak = document.createElementNS(NS, "path");
      streak.setAttribute("d", "M2 -2.5 Q" + (length / 2) + " " +
        (-bow - 2.5) + " " + (length - 4) + " -1");
      streak.setAttribute("class", "brush-streak");
      const shaft = document.createElementNS(NS, "path");
      shaft.setAttribute("d", brushShaftPath(length, seed));
      shaft.setAttribute("class", "brush-fill");
      clipped.appendChild(shaft);
      clipped.appendChild(streak);
      if (leg.head) {
        const headA = document.createElementNS(NS, "path");
        headA.setAttribute("d", brushHeadPath(length, -1, seed));
        headA.setAttribute("class", "brush-fill");
        const headB = document.createElementNS(NS, "path");
        headB.setAttribute("d", brushHeadPath(length, 1, seed));
        headB.setAttribute("class", "brush-fill");
        clipped.appendChild(headA);
        clipped.appendChild(headB);
      }
      svg.appendChild(defs);
      svg.appendChild(group);
      groups.push({ defs, group, rect, length,
        startFrac: leg.startFrac, endFrac: leg.endFrac });
    });
  });
  if (!groups.length) return Promise.resolve();
  // A chain travels farther in one motion, so it takes longer;
  // the gate waits for the whole path either way.
  const duration = fxMs(800, 260, 1700) * (1 + 0.45 * (maxLegs - 1));
  return new Promise((resolve) => {
    let start = performance.now();
    let lastFrame = start;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      groups.forEach((g) => { g.group.remove(); g.defs.remove(); });
      resolve();
    };
    const frame = (now) => {
      if (paused) {
        start += now - lastFrame;
        lastFrame = now;
        requestAnimationFrame(frame);
        return;
      }
      lastFrame = now;
      const t = Math.min(1, (now - start) / duration);
      groups.forEach((g) => {
        const full = g.length + 22;
        // This leg's share of the whole-path progress, so a chain
        // reveals and wipes leg by leg in order. A plain pair is
        // one leg spanning the full fraction.
        const legProgress = (p) => Math.max(0, Math.min(1,
          (p - g.startFrac) / (g.endFrac - g.startFrac)));
        let x = -14;
        let width = 0;
        if (t < 0.55) {
          const e = 1 - Math.pow(1 - t / 0.55, 3);
          width = full * legProgress(e);
        } else if (t < 0.66) {
          width = full;
        } else {
          const e = Math.pow((t - 0.66) / 0.34, 1.6);
          const w = legProgress(e);
          x = -14 + full * w;
          width = full * (1 - w);
        }
        g.rect.setAttribute("x", String(x));
        g.rect.setAttribute("width", String(Math.max(0, width)));
      });
      if (t < 1) requestAnimationFrame(frame);
      else finish();
    };
    requestAnimationFrame(frame);
    sleep(duration + 400).then(finish);
  });
}
function queueArrows(specs, identity = undefined) {
  const clean = claimArrowIdentity(identity, specs);
  if (!clean.length) return false;
  S.pendingFx.push(() => queueFx(() => drawArrows(clean)));
  return true;
}

function captureCenterClones(entries) {
  return entries.map((entry) => {
    const el = document.querySelector(
      '[data-center-key="' + entry.key + '"] .showcard');
    if (!el) return null;
    const dest = entry.dest || { zone: "discard", seat: null };
    return { html: el.outerHTML, rect: el.getBoundingClientRect(),
      entry, red: el.classList.contains("redsuit"),
      // A kept card with no recorded seat still belongs to its
      // player, never to the discard pile.
      dest: dest.zone === "discard" || dest.seat !== null &&
        dest.seat !== undefined ? dest
        : { zone: dest.zone, seat: entry.bySeat } };
  }).filter(Boolean);
}
function animateDiscardClones(specs) {
  const discard = $("discardtop");
  if (!discard) return Promise.resolve();
  return animateClonesTo(specs, discard.getBoundingClientRect(), true);
}
// Center-row entries carry their true engine destination. Most
// played cards end in the discard pile, but kept cards (Sowing
// Distrust reveal, equipment, delayed Spells) travel to their
// owner's hand or tile instead. Sweeping every center card to
// Discard showed kept cards being thrown away.
function animateCenterSpecs(specs) {
  const groups = new Map();
  for (const spec of specs || []) {
    const dest = spec.dest || { zone: "discard", seat: null };
    const key = dest.zone + ":" + dest.seat;
    if (!groups.has(key)) groups.set(key, { dest, specs: [] });
    groups.get(key).specs.push(spec);
  }
  return Promise.all([...groups.values()].map(async ({ dest, specs: group }) => {
    if (dest.zone === "discard") {
      await animateDiscardClones(group);
      return;
    }
    // Kept cards (equipment, delayed Spells, taken cards) never
    // fall through to Discard, even if their seat went missing.
    if (dest.seat === null || dest.seat === undefined) {
      return Promise.resolve();
    }
    const handEl = $("hand");
    const target = dest.zone === "hand" && dest.seat === humanSeat() && handEl
      ? handEl.getBoundingClientRect() : tileRect(dest.seat);
    await animateClonesTo(group, target, false);
    // A card returning to a hand raises the badge on landing,
    // and a human card held back during its table stay shows.
    for (const spec of group) {
      const entry = spec.entry;
      if (entry && entry.returnDelta) {
        adjustDisplayHandCount(dest.seat, entry.returnDelta);
      }
      if (entry && entry.card && entry.card.uid) {
        S.hiddenHandUids.delete(entry.card.uid);
      }
    }
    if (dest.zone === "hand" && dest.seat === humanSeat()) renderHand();
  }));
}
// Cards leaving a hand or tile for the discard pile without a
// center-row appearance: discard phase, hand limit, skill costs,
// elimination cleanup. Face-down backs fly to the Discard pile so
// the destination reads correctly.
function animateDiscardFrom(seat, count) {
  // The engine already removed these cards; the deferred hand
  // render would leave them visible beside the flying backs.
  if (seat === humanSeat()) renderHand();
  const layer = $("fxlayer");
  const discard = $("discardtop");
  const handEl = $("hand");
  const source = seat === humanSeat() && handEl
    ? handEl.getBoundingClientRect() : tileRect(seat);
  if (!layer || !discard || !source || !count) return Promise.resolve();
  const target = discard.getBoundingClientRect();
  const n = Math.min(count, 4);
  const duration = fxMs(480, 200, 1000);
  const jobs = [];
  for (let i = 0; i < n; i++) {
    jobs.push((async () => {
      await sleep(i * Math.min(110, duration * 0.25));
      const clone = document.createElement("div");
      clone.className = "fx-clone discard-clone";
      clone.dataset.seat = seat;
      const width = 104;
      clone.style.width = width + "px";
      clone.style.left = (source.left + source.width / 2 - width / 2) + "px";
      clone.style.top = (source.top + source.height / 2 - width * 0.7) + "px";
      clone.innerHTML = '<div class="cardback" style="width:100%">WTK</div>';
      layer.appendChild(clone);
      const dx = target.left + target.width / 2 -
        (source.left + source.width / 2);
      const dy = target.top + target.height / 2 -
        (source.top + source.height / 2);
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clone.remove();
          resolve();
        };
        const anim = trackAnim(clone.animate([
          { transform: "translate(0,0) scale(.62) rotate(-3deg)",
            opacity: 1 },
          { transform: "translate(" + dx + "px," + dy +
              "px) scale(.3) rotate(4deg)", opacity: 0.4 },
        ], { duration, easing: "cubic-bezier(.3,.7,.35,1)",
          fill: "forwards" }));
        anim.onfinish = finish;
        sleep(duration + 450).then(finish);
      });
    })());
  }
  return Promise.all(jobs);
}
function queueDiscardFlight(seat, count, opts = {}) {
  if (seat === null || seat === undefined || !count) return;
  // Hand discards drop the badge as the cards leave. Zone
  // discards (Lightning, Acedia, a mount) pass handDelta 0;
  // bulk cleanup passes targetCount 0.
  const handDelta = opts.handDelta !== undefined
    ? opts.handDelta : -count;
  S.pendingFx.push(() => queueFx(async () => {
    if (opts.targetCount !== undefined) {
      setDisplayHandCount(seat, opts.targetCount);
    } else {
      adjustDisplayHandCount(seat, handDelta);
    }
    await animateDiscardFrom(seat, count);
  }));
}
// Fly captured center-row clones to a target rect: the discard pile
// for a finished action, or a player's hand or tile when that player
// takes the card (Treachery, Jealousy of God, Goddess of Luo River).
function animateClonesTo(specs, target, toDiscard) {
  if (!specs.length || !target) return Promise.resolve();
  const layer = $("fxlayer");
  if (!layer) return Promise.resolve();
  const duration = fxMs(400, 170, 850);
  const jobs = specs.map((spec, i) => new Promise((resolve) => {
    const holder = document.createElement("div");
    holder.className = "fx-clone";
    holder.innerHTML = spec.html;
    holder.style.left = spec.rect.left + "px";
    holder.style.top = spec.rect.top + "px";
    holder.style.width = spec.rect.width + "px";
    const inner = holder.firstElementChild;
    if (inner) {
      inner.style.width = "100%";
      inner.classList.add("noanim");
    }
    layer.appendChild(holder);
    const dx = target.left + target.width / 2 -
      (spec.rect.left + spec.rect.width / 2);
    const dy = target.top + target.height / 2 -
      (spec.rect.top + spec.rect.height / 2);
    const scale = toDiscard
      ? Math.max(0.18, target.width / spec.rect.width) : 0.55;
    const anim = trackAnim(holder.animate([
      { transform: "translate(0,0) scale(1) rotate(0deg)", opacity: 1 },
      { transform: "translate(" + dx + "px," + dy + "px) scale(" +
          scale + ") rotate(" + (toDiscard ? -7 : 2) + "deg)",
        opacity: toDiscard ? 0.25 : 0.92 },
    ], { duration, delay: i * Math.min(60, duration * 0.12),
      easing: "cubic-bezier(.45,.05,.55,1)", fill: "forwards" }));
    anim.onfinish = () => { holder.remove(); resolve(); };
    sleep(duration + 500).then(() => { holder.remove(); resolve(); });
  }));
  return Promise.all(jobs);
}
function flyCenterEntry(entry) {
  const layer = $("fxlayer");
  const holder = document.querySelector(
    '[data-center-key="' + entry.key + '"]');
  const land = () => {
    entry.landed = true;
    // The badge drops as the card reaches the table, not when
    // the engine removed it from the hand.
    if (!entry.countApplied) {
      entry.countApplied = true;
      if (!entry.fromDeck) {
        adjustDisplayHandCount(entry.bySeat, entry.handDelta || 0);
        adjustDisplayHandCount(entry.fromSeat, entry.fromDelta || 0);
      }
    }
    renderCenter();
  };
  if (!layer || !holder) { land(); return Promise.resolve(); }
  const cardEl = holder.querySelector(".showcard");
  if (!cardEl) { land(); return Promise.resolve(); }
  const target = cardEl.getBoundingClientRect();
  let source = null;
  if (entry.fromDeck && $("deckcount")) {
    source = $("deckcount").getBoundingClientRect();
  } else if (entry.card && entry.card.uid &&
      (entry.fromSeat === humanSeat() || entry.bySeat === humanSeat()) &&
      S.sourceRects.hand.has(entry.card.uid)) {
    // Owner-gated: a card once in the human hand keeps a stale
    // rect in the snapshot map. A bot later discarding that
    // same physical card must fly from the bot tile, never
    // from the old human hand position.
    source = S.sourceRects.hand.get(entry.card.uid);
  } else if (entry.fromSeat !== null && entry.fromSeat !== undefined) {
    source = tileRect(entry.fromSeat);
  } else if (entry.bySeat !== null && entry.bySeat !== undefined) {
    source = tileRect(entry.bySeat);
  }
  if (!source) { land(); return Promise.resolve(); }
  // The card has left the human hand in the engine, but the hand
  // render is deferred behind the animation queue. Hide the
  // static hand card so only the flying clone shows.
  if (entry.card && entry.card.uid) {
    const handCard = document.querySelector(
      '#hand [data-uid="' + entry.card.uid + '"]');
    if (handCard) handCard.style.visibility = "hidden";
  }
  const clone = document.createElement("div");
  clone.className = "fx-clone" + (entry.flipIn ? " flip-in" : "");
  // Judgement reveals travel face down from the deck and flip
  // on the table. Every other center card flies face up, the
  // delayed Spell and Flame Tactic cards included.
  clone.innerHTML = entry.flipIn
    ? '<div class="showcard noanim facedowncard" style="width:100%">' +
      '<span class="cardback facedownback">WTK</span></div>'
    : cardEl.outerHTML;
  // Render the clone at the final center-card size and scale the whole
  // card down to the source with a transform. Sizing the clone to a
  // small source (the deck pile for a judgement reveal) left the fixed
  // font sizes unscaled, so rank and suit ballooned as it grew.
  clone.style.width = target.width + "px";
  clone.style.left = (source.left + source.width / 2 -
    target.width / 2) + "px";
  clone.style.top = (source.top + source.height / 2 -
    target.height / 2) + "px";
  const inner = clone.firstElementChild;
  if (inner) {
    inner.style.width = "100%";
    inner.classList.add("noanim");
  }
  layer.appendChild(clone);
  holder.style.visibility = "hidden";
  const dx = target.left + target.width / 2 -
    (source.left + source.width / 2);
  const dy = target.top + target.height / 2 -
    (source.top + source.height / 2);
  const startScale = Math.max(0.12,
    Math.min(1, source.width / target.width));
  const duration = fxMs(440, 190, 920);
  return new Promise((resolve) => {
    let done = false;
    let flipping = false;
    const finish = () => {
      if (done) return;
      done = true;
      // Seamless handoff in one frame: the static card appears
      // at the exact rect the clone landed on (clone width is
      // the target width, final translate puts its top-left on
      // the target top-left, scale 1, no rotation), then the
      // clone leaves. No double image, no pop.
      land();
      clone.remove();
      resolve();
    };
    const anim = trackAnim(clone.animate([
      { transform: "translate(0,0) scale(" + startScale +
          ") rotate(-2deg)", opacity: 0.96 },
      { transform: "translate(" + dx + "px," + dy +
          "px) scale(1) rotate(0deg)", opacity: 1 },
    ], { duration, easing: "cubic-bezier(.25,.8,.35,1)", fill: "forwards" }));
    const landed = async () => {
      if (done || flipping) return;
      if (!entry.flipIn) { finish(); return; }
      flipping = true;
      // Flip in place at the table slot: back turns away, the
      // true face turns in, then the static card takes over.
      const flipMs = fxMs(380, 170, 800);
      const base = "translate(" + dx + "px," + dy + "px) ";
      if (clone.animate) {
        const turn = trackAnim(clone.animate([
          { transform: base + "rotateY(0deg)" },
          { transform: base + "rotateY(90deg)" },
        ], { duration: flipMs / 2, easing: "ease-in", fill: "forwards" }));
        await Promise.race([
          new Promise((r) => { turn.onfinish = r; }),
          sleep(flipMs),
        ]);
      }
      clone.innerHTML = cardEl.outerHTML;
      const face = clone.firstElementChild;
      if (face) { face.style.width = "100%"; face.classList.add("noanim"); }
      if (clone.animate) {
        const turn = trackAnim(clone.animate([
          { transform: base + "rotateY(-90deg)" },
          { transform: base + "rotateY(0deg)" },
        ], { duration: flipMs / 2, easing: "ease-out", fill: "forwards" }));
        await Promise.race([
          new Promise((r) => { turn.onfinish = r; }),
          sleep(flipMs),
        ]);
      }
      finish();
    };
    anim.onfinish = landed;
    sleep(duration + (entry.flipIn ? fxMs(900, 400, 1800) : 450))
      .then(finish);
  });
}
// One painted claw stroke as a filled, tapered shape. Width swells
// near the top, thins to a dry point at the bottom, and the edges
// jitter with short notches, the way a loaded brush drags and lifts.
// Local coordinates run along +x; the caller rotates the group onto
// the tile diagonal, top-right to bottom-left.
function clawStrokePath(length, maxWidth, seed, bow) {
  const steps = 22;
  const top = [];
  const bottom = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = t * length;
    const y = bow * Math.sin(Math.PI * t);
    // Pointed at both ends, widest a third of the way down.
    const profile = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.8);
    const width = Math.max(0.6, maxWidth * profile);
    const jagTop = brushNoise(i * 2, seed) * maxWidth * 0.16;
    const jagBottom = brushNoise(i * 2 + 1, seed + 7) * maxWidth * 0.16;
    // Dry-brush notches: occasional bites out of each edge.
    const biteTop = (i % 5 === 3) ? width * 0.34 : 0;
    const biteBottom = (i % 6 === 4) ? width * 0.3 : 0;
    top.push([x, y - width / 2 + jagTop + biteTop]);
    bottom.push([x, y + width / 2 + jagBottom - biteBottom]);
  }
  const pts = top.concat(bottom.reverse());
  return "M" + pts.map((pt) => pt[0].toFixed(1) + " " + pt[1].toFixed(1))
    .join(" L") + " Z";
}
function damageFx(seat, element = null) {
  const layer = $("fxlayer");
  const rect = tileRect(seat);
  if (!layer || !rect || !rect.width || !rect.height) {
    return Promise.resolve();
  }
  const duration = fxMs(620, 300, 1300);
  // Record the jerk so renderSeats can re-apply it after a re-render
  // rebuilds the seat tiles mid-resolution.
  S.damageFxState = { seat, startedAt: performance.now(), duration };
  applyDamageJerk();
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "damage-claw-svg" +
    (element ? " damage-" + element : ""));
  if (element) svg.dataset.element = element;
  svg.setAttribute("viewBox",
    "0 0 " + window.innerWidth + " " + window.innerHeight);
  svg.dataset.seat = seat;
  const group = document.createElementNS(NS, "g");
  let clipRect = null;
  let length = 0;
  if (element === "fire" || element === "thunder") {
    // Elemental damage replaces the slash entirely, with the
    // approved guohua assets. Fire flips left and right like a
    // dancing flame; thunder, Lightning included, sweeps down
    // from above the tile to 30 percent from the bottom,
    // repeating. Both run until the tile jerk ends, speed dial
    // scaled, and the gate waits on this promise as before.
    const img = document.createElement("img");
    img.className = "damage-element-img damage-element-" + element;
    img.src = element === "fire"
      ? "assets/effects/flame.webp" : "assets/effects/thunderbolt.webp";
    img.alt = "";
    img.dataset.seat = seat;
    img.dataset.element = element;
    const w = rect.width * (element === "fire" ? 0.78 : 0.72);
    const h = rect.height * (element === "fire" ? 0.88 : 0.78);
    img.style.left = (rect.left + rect.width / 2 - w / 2) + "px";
    img.style.top = (rect.top + rect.height *
      (element === "fire" ? 0.06 : 0.02)) + "px";
    img.style.width = w + "px";
    img.style.height = h + "px";
    layer.appendChild(img);
    if (img.animate) {
      if (element === "fire") {
        const cycle = fxMs(150, 80, 320);
        trackAnim(img.animate([
          { transform: "scaleX(1) rotate(-2deg)" },
          { transform: "scaleX(-1) rotate(2deg)", offset: 0.5 },
          { transform: "scaleX(1) rotate(-2deg)" },
        ], { duration: cycle, easing: "ease-in-out",
          iterations: Math.max(1, Math.ceil(duration / cycle)) }));
      } else {
        const cycle = fxMs(320, 170, 680);
        trackAnim(img.animate([
          { transform: "translateY(" + (-rect.height * 0.82) +
              "px)", opacity: 0 },
          { transform: "translateY(" + (-rect.height * 0.55) +
              "px)", opacity: 1, offset: 0.2 },
          { transform: "translateY(" + (rect.height * 0.08) +
              "px)", opacity: 1, offset: 0.82 },
          { transform: "translateY(" + (rect.height * 0.22) +
              "px)", opacity: 0 },
        ], { duration: cycle, easing: "ease-in",
          iterations: Math.max(1, Math.ceil(duration / cycle)) }));
      }
    }
    return new Promise((resolve) => {
      sleep(duration).then(() => {
        img.remove();
        if (S.damageFxState && S.damageFxState.seat === seat) {
          S.damageFxState = null;
        }
        resolve();
      });
    });
  } else {
    // Painted claw mark: three tapered ink strokes raking from
    // the top-right of the tile to the bottom-left, deep red
    // with dry edges and ink flecks. A clip rectangle inside
    // the rotated group reveals the strokes along the diagonal.
    const x1 = rect.right - rect.width * 0.06;
    const y1 = rect.top + rect.height * 0.05;
    const x2 = rect.left + rect.width * 0.08;
    const y2 = rect.bottom - rect.height * 0.04;
    const dx = x2 - x1;
    const dy = y2 - y1;
    length = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    const clipId = "clawclip-" + Date.now() + "-" +
      Math.floor(Math.random() * 1e6);
    const defs = document.createElementNS(NS, "defs");
    const clip = document.createElementNS(NS, "clipPath");
    clip.setAttribute("id", clipId);
    clipRect = document.createElementNS(NS, "rect");
    const spread = rect.width * 0.34;
    clipRect.setAttribute("x", String(-length * 0.04));
    clipRect.setAttribute("y", String(-spread));
    clipRect.setAttribute("width", "0");
    clipRect.setAttribute("height", String(spread * 2));
    clip.appendChild(clipRect);
    defs.appendChild(clip);
    svg.appendChild(defs);
    group.setAttribute("transform",
      "translate(" + x1 + " " + y1 + ") rotate(" + angle + ")");
    group.setAttribute("class", "damage-claw");
    const clipped = document.createElementNS(NS, "g");
    clipped.setAttribute("clip-path", "url(#" + clipId + ")");
    group.appendChild(clipped);
    const strokes = [
      { offset: -rect.width * 0.17, scale: 0.86, width: 0.085,
        cls: "claw-stroke claw-dark", bow: 5 },
      { offset: 0, scale: 1, width: 0.115,
        cls: "claw-stroke claw-main", bow: -4 },
      { offset: rect.width * 0.17, scale: 0.9, width: 0.09,
        cls: "claw-stroke claw-deep", bow: 6 },
    ];
    strokes.forEach((spec, index) => {
      const path = document.createElementNS(NS, "path");
      const start = length * (1 - spec.scale) * 0.55;
      path.setAttribute("d", clawStrokePath(length * spec.scale,
        Math.max(7, rect.width * spec.width), seat * 13 + index * 5 + 3,
        spec.bow));
      path.setAttribute("transform",
        "translate(" + start + " " + spec.offset + ")");
      path.setAttribute("class", spec.cls);
      clipped.appendChild(path);
    });
    for (let i = 0; i < 14; i++) {
      const t = Math.pow(brushNoise(i, seat + 31) * 0.5 + 0.5, 1.4);
      const fleck = document.createElementNS(NS, "ellipse");
      fleck.setAttribute("cx", String(length * (0.08 + t * 0.85)));
      fleck.setAttribute("cy", String(
        brushNoise(i * 3, seat + 47) * rect.width * 0.24));
      fleck.setAttribute("rx", String(1.2 + (i % 4) * 0.8));
      fleck.setAttribute("ry", String(0.7 + (i % 3) * 0.5));
      fleck.setAttribute("class", "claw-fleck");
      clipped.appendChild(fleck);
    }
  }
  svg.appendChild(group);
  layer.appendChild(svg);
  return new Promise((resolve) => {
    let start = performance.now();
    let lastFrame = start;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      svg.remove();
      if (S.damageFxState && S.damageFxState.seat === seat) {
        S.damageFxState = null;
      }
      resolve();
    };
    const frame = (now) => {
      if (done) return;
      if (paused) {
        start += now - lastFrame;
        lastFrame = now;
        requestAnimationFrame(frame);
        return;
      }
      lastFrame = now;
      const t = Math.min(1, (now - start) / duration);
      if (clipRect) {
        // Fast rake, brief hold, then the ink fades where it lies.
        const drawn = t < 0.3 ? 1 - Math.pow(1 - t / 0.3, 3) : 1;
        clipRect.setAttribute("width",
          String(length * 1.08 * drawn));
        const opacity = t < 0.68 ? 1
          : Math.max(0, 1 - (t - 0.68) / 0.32);
        group.setAttribute("opacity", String(opacity));
      }
      if (t < 1) requestAnimationFrame(frame);
      else finish();
    };
    requestAnimationFrame(frame);
    sleep(duration + 600).then(finish);
  });
}
function applyDamageJerk() {
  const state = S.damageFxState;
  if (!state) return;
  const elapsed = performance.now() - state.startedAt;
  if (elapsed >= state.duration) { S.damageFxState = null; return; }
  const el = seatElement(state.seat);
  const tile = el && el.querySelector(".tile");
  if (!tile) return;
  tile.classList.add("damage-jerk");
  tile.style.animationDuration = state.duration + "ms";
  tile.style.animationDelay = (-elapsed) + "ms";
  if (paused) tile.style.animationPlayState = "paused";
}

// Element from every damage source: Fire and Thunder Attack,
// Flame Tactic, Lightning in either mode, and Zhang Jiao
// Thunder Strike carry element on the engine event. The name
// map covers an event that names the cause without element.
function damageElement(event) {
  if (!event) return null;
  if (event.element === "fire" || event.element === "thunder") {
    return event.element;
  }
  const name = event.cardName || event.kind || event.skillName || "";
  if (["Thunder Attack", "Lightning", "Thunder Strike"]
      .includes(name)) return "thunder";
  if (["Fire Attack", "Flame Tactic"].includes(name)) return "fire";
  return null;
}
function queueDamageFromLog(line, seat) {
  S.damageLogCount += 1;
  // The engine event fires before its log line, so counts
  // match when the event path ran. A log ahead of the event
  // count means no event arrived; queue from the log text so
  // elemental damage still flips or sweeps.
  if (S.damageLogCount <= S.damageEventCount) return;
  const element = /thunder damage/.test(line) ? "thunder"
    : /fire damage/.test(line) ? "fire" : null;
  queueDamage(seat, element);
}
function queueDamage(seat, element = null) {
  if (seat === null || seat === undefined) return;
  const job = { seat, element, started: false, unchainSeats: [] };
  // Elemental damage to a chained general always unchains
  // them, but the engine unchain log lines arrive only after
  // the whole spread, by which time the gate has drained this
  // damage job. Predict the lift here so it runs with the
  // flame or thunderbolt; the later log line is consumed as
  // already animated.
  const victim = playerAt(seat);
  if (element && victim && (victim.chained
      || S.chainDisplayOverrides.get(seat) === true)) {
    // Chain spread deals this elemental damage to every
    // chained general, so every chain lifts simultaneously
    // with the first damage. Later spread-damage jobs find
    // their seats already in elementalUnchainSeats and never
    // restore or re-lift the chain.
    const chainedSeats = players()
      .filter((q) => q.alive && (q.chained ||
        S.chainDisplayOverrides.get(q.seat) === true))
      .map((q) => q.seat);
    for (const s of new Set([seat, ...chainedSeats])) {
      if (S.elementalUnchainFxDone.has(s)) continue;
      job.unchainSeats.push(s);
      S.elementalUnchainSeats.add(s);
      S.chainDisplayOverrides.set(s, true);
      S.elementalUnchainFxDone.add(s);
    }
  }
  S.damageJobs.push(job);
  // The claw queues behind the arrow and card flight that caused
  // it. Firing it straight from the engine damage event raked the
  // target before the arrow arrived. HP renders as the claw
  // starts, not before: the full render here releases the
  // deferred seat, hand, and log state at claw time.
  S.pendingFx.push(() => queueFx(async () => {
    job.started = true;
    S.damageJobs = S.damageJobs.filter((j) => j !== job);
    S.renderDeferred = false;
    render();
    const target = playerAt(seat);
    const chainedSeats = [...new Set([
      ...players().filter((q) => q.alive && q.chained)
        .map((q) => q.seat),
      ...[...S.chainDisplayOverrides.entries()]
        .filter(([, on]) => on).map(([s]) => s),
      ...(job.unchainSeats.length ? [seat] : []),
    ])];
    const jobs = [damageFx(seat, element)];
    if (element && chainedSeats.length > 1
      && chainedSeats.includes(seat)) {
      jobs.push(chainSpreadFx(seat, element, chainedSeats));
    }
    if (job.unchainSeats.length) {
      // Unchain at the same time as taking the damage: the
      // static overlay hands over to the lifting chain in the
      // same frame the flame or thunderbolt and jerk start.
      for (const s of job.unchainSeats) {
        S.chainDisplayOverrides.set(s, false);
      }
      renderSeats();
      for (const s of job.unchainSeats) {
        jobs.push(chainStatusFx(s, false));
      }
    }
    await Promise.all(jobs);
    // The chain stays gone. The false override is released
    // only once engine state itself reports the seat
    // unchained; deleting it while the spread is still
    // settling made the static chain return after the lift.
    for (const s of job.unchainSeats) {
      const q = playerAt(s);
      if (!q || !q.chained) {
        S.chainDisplayOverrides.delete(s);
        S.elementalUnchainSeats.delete(s);
      } else {
        S.chainDisplayOverrides.set(s, false);
      }
    }
    if (job.unchainSeats.length) renderSeats();
  }));
  flushPendingFx();
}

// Chain spread: silver links run from the struck chained general
// to every other chained general while the elemental slash lands.
function chainSpreadFx(seat, element, seatsOverride) {
  const layer = $("fxlayer");
  const chained = seatsOverride && seatsOverride.length
    ? seatsOverride.map((s) => playerAt(s)).filter(Boolean)
    : players().filter((q) => q.alive && q.chained);
  if (!layer || chained.length < 2) return Promise.resolve();
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "chain-spread-svg chain-spread-" + element);
  svg.setAttribute("viewBox",
    "0 0 " + window.innerWidth + " " + window.innerHeight);
  svg.dataset.element = element;
  const center = (s) => {
    const r = tileRect(s);
    return r ? [r.left + r.width / 2, r.top + r.height / 2] : null;
  };
  const from = center(seat);
  if (!from) return Promise.resolve();
  for (const q of chained) {
    if (q.seat === seat) continue;
    const to = center(q.seat);
    if (!to) continue;
    const line = document.createElementNS(NS, "line");
    line.setAttribute("x1", from[0]); line.setAttribute("y1", from[1]);
    line.setAttribute("x2", to[0]); line.setAttribute("y2", to[1]);
    line.setAttribute("class", "chain-spread-line");
    svg.appendChild(line);
    for (let i = 1; i <= 5; i++) {
      const t = i / 6;
      const link = document.createElementNS(NS, "ellipse");
      link.setAttribute("cx", from[0] + (to[0] - from[0]) * t);
      link.setAttribute("cy", from[1] + (to[1] - from[1]) * t);
      link.setAttribute("rx", "9"); link.setAttribute("ry", "5.5");
      link.setAttribute("class", "chain-spread-link");
      link.setAttribute("transform", "rotate(" +
        (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180 / Math.PI +
          (i % 2 ? 24 : -24)) + " " +
        (from[0] + (to[0] - from[0]) * t) + " " +
        (from[1] + (to[1] - from[1]) * t) + ")");
      svg.appendChild(link);
    }
  }
  layer.appendChild(svg);
  const duration = fxMs(620, 300, 1300);
  return new Promise((resolve) => {
    const anim = trackAnim(svg.animate(
      [{ opacity: 0 }, { opacity: 1, offset: 0.25 },
       { opacity: 1, offset: 0.7 }, { opacity: 0 }],
      { duration, easing: "ease-out" }));
    const done = () => { svg.remove(); resolve(); };
    if (anim) anim.onfinish = done;
    sleep(duration + 500).then(done);
  });
}

// Healing: a borderless ink brush heart centred on the tile,
// from the approved prototype. Two tapered dry-brush strokes
// with turbulence-displaced edges and speckle knocked out by
// a mask; no solid ring and no solid fill border. A subtle
// green wash rises inside the strokes.
function healFx(seat) {
  const layer = $("fxlayer");
  const rect = tileRect(seat);
  if (!layer || !rect || !rect.width) return Promise.resolve();
  const size = Math.min(rect.width, rect.height) * 0.74;
  const el = document.createElement("div");
  el.className = "heal-heart";
  el.dataset.seat = seat;
  el.style.left = (rect.left + rect.width / 2 - size / 2) + "px";
  el.style.top = (rect.top + rect.height / 2 - size / 2) + "px";
  el.style.width = size + "px";
  el.style.height = size + "px";
  const uid = "hh" + seat + "-" + (++S.centerSeq);
  // Deterministic dry-brush speckle around the stroke ring.
  let speckles = "";
  for (let i = 0; i < 90; i++) {
    const a = brushNoise(i, seat + 7) * Math.PI;
    const r = 52 + Math.abs(brushNoise(i * 3, seat + 11)) * 42;
    const cx = 100 + Math.cos(a) * r;
    const cy = 92 + Math.sin(a) * r * 0.92;
    const rad = 0.8 + Math.abs(brushNoise(i * 5, seat + 13)) * 2.6;
    speckles += '<circle cx="' + cx.toFixed(0) + '" cy="' +
      cy.toFixed(0) + '" r="' + rad.toFixed(1) + '" fill="#000"></circle>';
  }
  el.innerHTML = '<svg viewBox="0 0 200 190" aria-hidden="true">' +
    "<defs>" +
    '<filter id="' + uid + '-dry" x="-20%" y="-20%" width="140%" height="140%">' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.055 0.11" ' +
    'numOctaves="3" seed="7" result="n"></feTurbulence>' +
    '<feDisplacementMap in="SourceGraphic" in2="n" scale="7">' +
    "</feDisplacementMap></filter>" +
    '<mask id="' + uid + '-speckle">' +
    '<rect width="200" height="190" fill="#fff"></rect>' + speckles +
    "</mask>" +
    '<clipPath id="' + uid + '-clip">' +
    '<path d="M100 168 C58 128 26 98 26 62 C26 34 46 18 68 18 ' +
    "C84 18 96 28 100 42 C104 28 116 18 132 18 C154 18 174 34 " +
    '174 62 C174 98 142 128 100 168 Z"></path></clipPath></defs>' +
    '<g clip-path="url(#' + uid + '-clip)">' +
    '<rect class="heal-heart-wash" x="20" y="176" width="160" ' +
    'height="160"></rect></g>' +
    '<g class="heal-heart-strokes" filter="url(#' + uid + '-dry)" ' +
    'mask="url(#' + uid + '-speckle)">' +
    '<path d="M100 172 C52 128 18 96 20 58 C21 30 42 12 66 13 ' +
    "C84 14 97 26 100 44 C97 30 86 22 70 23 C50 24 34 38 35 60 " +
    'C36 92 66 124 100 160 Z"></path>' +
    '<path d="M100 172 C148 128 182 96 180 58 C179 30 158 12 ' +
    "134 13 C116 14 103 26 100 44 C103 30 114 22 130 23 " +
    'C150 24 166 38 165 60 C164 92 134 124 100 160 Z"></path>' +
    '<path class="heal-heart-dry" d="M28 52 C40 26 66 16 84 24 ' +
    'C64 22 44 32 36 56 Z"></path>' +
    '<path class="heal-heart-dry" d="M172 52 C160 26 134 16 116 24 ' +
    'C136 22 156 32 164 56 Z"></path></g></svg>';
  layer.appendChild(el);
  const duration = fxMs(900, 420, 1800);
  const wash = el.querySelector(".heal-heart-wash");
  if (wash && wash.animate) {
    trackAnim(wash.animate(
      [{ transform: "translateY(0)" },
       { transform: "translateY(-150px)" }],
      { duration: duration * 0.72, easing: "ease-out",
        fill: "forwards" }));
  }
  return new Promise((resolve) => {
    const anim = trackAnim(el.animate(
      [{ opacity: 0, transform: "scale(.55)" },
       { opacity: 1, transform: "scale(1)", offset: 0.25 },
       { opacity: 1, transform: "scale(1.08)", offset: 0.45 },
       { opacity: 1, transform: "scale(.97)", offset: 0.65 },
       { opacity: 0, transform: "scale(1.02)" }],
      { duration, easing: "ease-out" }));
    const done = () => { el.remove(); resolve(); };
    if (anim) anim.onfinish = done;
    sleep(duration + 500).then(done);
  });
}
function queueHeal(seat) {
  if (seat === null || seat === undefined) return;
  S.pendingFx.push(() => queueFx(async () => {
    S.renderDeferred = false;
    render();
    await healFx(seat);
  }));
  flushPendingFx();
}

// Chain status change: links settle across the tile when chained,
// lift away when unchained. The overlay itself is tileHTML state.
function chainStatusFx(seat, chained) {
  const layer = $("fxlayer");
  const rect = tileRect(seat);
  if (!layer || !rect || !rect.width) return Promise.resolve();
  const el = document.createElement("div");
  el.className = "chain-status-fx" + (chained ? "" : " unchaining");
  el.dataset.seat = seat;
  el.style.left = rect.left + "px";
  el.style.top = rect.top + "px";
  el.style.width = rect.width + "px";
  el.style.height = rect.height + "px";
  el.innerHTML = chainOverlayHTML();
  layer.appendChild(el);
  const duration = fxMs(560, 260, 1150);
  return new Promise((resolve) => {
    const anim = trackAnim(el.animate(chained
      ? [{ opacity: 0, transform: "scale(1.18)" },
         { opacity: 1, transform: "scale(1)" }]
      : [{ opacity: 1, transform: "scale(1)" },
         { opacity: 0, transform: "scale(1.18) translateY(-8px)" }],
      { duration, easing: "ease-out" }));
    const done = () => { el.remove(); resolve(); };
    if (anim) anim.onfinish = done;
    sleep(duration + 500).then(done);
  });
}
function queueChainStatus(seat, chained) {
  if (seat === null || seat === undefined) return;
  if (!chained) {
    // Elemental damage unchains. Attach the lift to that
    // seat damage job so chain, flame or thunderbolt, and
    // jerk run simultaneously, instead of the overlay
    // vanishing in the render before the damage.
    const job = [...S.damageJobs].reverse().find((j) =>
      !j.started && j.seat === seat && j.element);
    if (job) {
      S.chainDisplayOverrides.set(seat, true);
      if (!job.unchainSeats.includes(seat)) {
        job.unchainSeats.push(seat);
      }
      S.elementalUnchainFxDone.add(seat);
      return;
    }
    if (S.elementalUnchainFxDone.has(seat) ||
        S.elementalUnchainSeats.has(seat)) {
      // Lift already ran with the elemental damage. Consume
      // the log line without releasing the false override
      // while engine state still reports the seat chained.
      S.elementalUnchainFxDone.delete(seat);
      const q = playerAt(seat);
      if (!q || !q.chained) {
        S.chainDisplayOverrides.delete(seat);
        S.elementalUnchainSeats.delete(seat);
      } else {
        S.chainDisplayOverrides.set(seat, false);
      }
      renderSeats();
      return;
    }
  }
  // Display state holds the pre-animation overlay: hidden
  // while links settle onto a newly chained tile, shown
  // while they lift off an unlinked one. The static overlay
  // therefore lands exactly once and stays.
  S.chainDisplayOverrides.set(seat, !chained);
  S.pendingFx.push(() => queueFx(async () => {
    S.renderDeferred = false;
    render();
    if (!chained) {
      // Static overlay hands over to the lifting clone in the
      // same frame, never double-imaged under it.
      S.chainDisplayOverrides.set(seat, false);
      renderSeats();
    }
    await chainStatusFx(seat, chained);
    const q = playerAt(seat);
    if (chained || !q || !q.chained) {
      S.chainDisplayOverrides.delete(seat);
    } else {
      S.chainDisplayOverrides.set(seat, false);
    }
    renderSeats();
  }));
  flushPendingFx();
}

// Flipped general: the circular liquid-glass badge flips in
// at the bottom right corner while the tile stays face up.
function flipFx(seat, flipped) {
  const layer = $("fxlayer");
  const rect = tileRect(seat);
  if (!layer || !rect || !rect.width) return Promise.resolve();
  // Visible size equals the role badge visible circle: the
  // role badge box keeps its tap target and shows a 70%
  // circle inside it, so the flipped badge shows at 70% of
  // that box, centred where the full box sat.
  const boxSize = Math.min(Math.max(28, rect.width * 0.38), 64);
  const size = boxSize * 0.7;
  const el = document.createElement("div");
  el.className = "flip-fx" + (flipped ? "" : " unflipping");
  el.dataset.seat = seat;
  el.style.left = (rect.right - boxSize * 0.67) + "px";
  el.style.top = (rect.bottom - boxSize * 0.67) + "px";
  el.style.width = size + "px";
  el.style.height = size + "px";
  el.innerHTML = flippedBadgeHTML();
  layer.appendChild(el);
  const duration = fxMs(620, 300, 1300);
  return new Promise((resolve) => {
    const anim = trackAnim(el.animate(flipped
      ? [{ opacity: 0, transform: "rotateY(90deg) scale(.7)" },
         { opacity: 1, transform: "rotateY(0deg) scale(1.12)",
           offset: 0.65 },
         { opacity: 1, transform: "rotateY(0deg) scale(1)" }]
      : [{ opacity: 1, transform: "rotateY(0deg) scale(1)" },
         { opacity: 0, transform: "rotateY(-90deg) scale(.7)" }],
      { duration, easing: "ease-out" }));
    const done = () => { el.remove(); resolve(); };
    if (anim) anim.onfinish = done;
    sleep(duration + 500).then(done);
  });
}
function queueFlip(seat, flipped) {
  if (seat === null || seat === undefined) return;
  S.pendingFx.push(() => queueFx(async () => {
    S.renderDeferred = false;
    render();
    await flipFx(seat, flipped);
  }));
  flushPendingFx();
}

// Points Duel reveal popup: both hand cards face up at once, rank
// decides, winner named. Holds for a readable beat, then closes.
function showPointsDuel(duel) {
  const el = $("pointsduelpopup");
  if (!el || !duel) return;
  S.pointsDuel = duel;
  const duelSeq = ++S.pointsDuelSeq;
  const side = (seat, card, winner) =>
    '<div class="pointsduel-side' + (winner ? " winner" : "") + '">' +
    '<div class="pointsduel-name">' + esc(playerName(seat)) + "</div>" +
    '<div class="showcard noanim' + (isRed(card) ? " redsuit" : "") +
    '">' + cardFaceHTML(card) + "</div>" +
    '<div class="pointsduel-rank">Rank ' + esc(rankLabel(card.rank)) +
    "</div></div>";
  el.innerHTML = '<div class="pointsduelhead">Points Duel</div>' +
    '<div class="pointsduelcards">' +
    side(duel.initiatorSeat, duel.initiatorCard,
      duel.winnerSeat === duel.initiatorSeat) +
    '<div class="pointsduelvs">vs</div>' +
    side(duel.targetSeat, duel.targetCard,
      duel.winnerSeat === duel.targetSeat) +
    '</div><div class="pointsduelresult">' +
    esc(duel.draw ? "A draw. The initiator does not win."
      : playerName(duel.winnerSeat) + " wins.") + "</div>";
  el.classList.add("open");
  document.body.classList.add("pointsduel-open");
  // Pause-aware hold: sleep freezes while paused, unlike a
  // raw timer that closed the popup behind the pause.
  sleep(fxMs(2400, 1100, 4200)).then(() => {
    if (duelSeq === S.pointsDuelSeq) closePointsDuel();
  });
}
function closePointsDuel() {
  S.pointsDuelSeq++;
  S.pointsDuel = null;
  const el = $("pointsduelpopup");
  if (el) { el.classList.remove("open"); el.innerHTML = ""; }
  document.body.classList.remove("pointsduel-open");
}
function queuePointsDuel(duel) {
  // Event and log describe one duel; queue it once.
  const key = [duel.initiatorSeat, duel.targetSeat,
    duel.initiatorCard && duel.initiatorCard.uid,
    duel.initiatorCard && duel.initiatorCard.name,
    duel.initiatorCard && duel.initiatorCard.rank,
    duel.targetCard && duel.targetCard.uid,
    duel.targetCard && duel.targetCard.name,
    duel.targetCard && duel.targetCard.rank].join(":");
  if (S.lastPointsDuelKey === key) return;
  S.lastPointsDuelKey = key;
  S.pendingFx.push(() => queueFx(async () => {
    // Both cards left their hands for the reveal. The badges
    // drop with the popup, not at some later resync; the
    // drain resync then proves badge equals engine hand.
    if (!duel.countApplied) {
      duel.countApplied = true;
      adjustDisplayHandCount(duel.initiatorSeat, -1);
      adjustDisplayHandCount(duel.targetSeat, -1);
    }
    S.renderDeferred = false;
    render();
    showPointsDuel(duel);
    await sleep(fxMs(900, 420, 1800));
    syncDisplayHandCounts();
  }));
  flushPendingFx();
}

// A card moving into a hand: Steal, Retaliation, Assault, Legacy. It
// flies from the source tile straight to the receiving hand or tile
// and never enters the center resolving row. Hand cards fly face-down.
function animateTakeCard(fromSeat, toSeat, card, faceDown, opts = {}) {
  const layer = $("fxlayer");
  const source = opts.fromDiscard && $("discardtop")
    ? $("discardtop").getBoundingClientRect()
    : opts.fromDeck && $("deckcount")
    ? $("deckcount").getBoundingClientRect()
    : fromSeat === null || fromSeat === undefined
      ? ($("played") && $("played").getBoundingClientRect())
      : tileRect(fromSeat);
  if (!layer || !source) return Promise.resolve();
  const toHuman = toSeat === humanSeat() && !opts.toTile;
  const handEl = $("hand");
  const target = toHuman && handEl
    ? handEl.getBoundingClientRect() : tileRect(toSeat);
  if (!target) return Promise.resolve();
  const clone = document.createElement("div");
  clone.className = "fx-clone";
  // Render at normal card size and scale by transform, so the fixed
  // card-face fonts never distort (same fix as judgement reveals).
  const width = 104;
  const startScale = Math.max(52, Math.min(84, source.width * 0.42)) / width;
  clone.style.width = width + "px";
  clone.style.left = (source.left + source.width / 2 - width / 2) + "px";
  clone.style.top = (source.top + source.height / 2 - width * 0.7) + "px";
  clone.innerHTML = faceDown || !card
    ? '<div class="cardback" style="width:100%">WTK</div>'
    : '<div class="showcard noanim' + (isRed(card) ? " redsuit" : "") +
      '" style="width:100%">' + cardFaceHTML(card) + "</div>";
  if (fromSeat === humanSeat() && card && card.uid) {
    const handCard = document.querySelector(
      '#hand [data-uid="' + card.uid + '"]');
    if (handCard) handCard.style.visibility = "hidden";
  }
  layer.appendChild(clone);
  const dx = target.left + target.width / 2 -
    (source.left + source.width / 2);
  const dy = target.top + target.height / 2 -
    (source.top + source.height / 2);
  const duration = fxMs(560, 240, 1150);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clone.remove();
      resolve();
    };
    const anim = trackAnim(clone.animate([
      { transform: "translate(0,0) scale(" + startScale +
          ") rotate(-3deg)", opacity: 1 },
      { transform: "translate(" + dx + "px," + dy +
          "px) scale(" + (startScale * 0.55) + ") rotate(2deg)",
        opacity: 0.9 },
    ], { duration, easing: "cubic-bezier(.3,.7,.35,1)", fill: "forwards" }));
    anim.onfinish = finish;
    sleep(duration + 450).then(finish);
  });
}
function queueTakeCard(fromSeat, toSeat, card, faceDown) {
  S.pendingFx.push(() => queueFx(
    () => animateTakeCard(fromSeat, toSeat, card, faceDown)));
}
// Structured card-gain event from the engine. Center-zone gains
// (Treachery, Jealousy of God, Goddess of Luo River) release the
// matching center-row entry at once, so the taken card flies to the
// taker and never rides the next action into the discard pile.
// Other gains fly from the source tile into the receiving hand or
// tile, face-down from a hand unless the human receives it.
function onCardTakenEvent(event) {
  if (!event) return;
  const cards = event.cards && event.cards.length ? event.cards
    : (event.card ? [event.card] : []);
  if (!cards.length) return;
  const toSeat = event.toSeat;
  // Badge timing: the source count drops as the card leaves,
  // the recipient count rises as it lands. Legacy cards come
  // off the deck, equipment and judgement cards never sat in
  // a hand, and Axe of Insanity lands in the equipment zone.
  const sourceDelta = event.zone === "hand" &&
    event.skill !== "Legacy" ? -cards.length : 0;
  const recipientDelta = event.skill === "Axe of Insanity"
    ? 0 : cards.length;
  const hiddenUids = toSeat === humanSeat() && recipientDelta
    ? cards.map((c) => c.uid).filter(Boolean) : [];
  hiddenUids.forEach((uid) => S.hiddenHandUids.add(uid));
  const landTaken = () => {
    hiddenUids.forEach((uid) => S.hiddenHandUids.delete(uid));
    adjustDisplayHandCount(toSeat, recipientDelta);
  };
  // Zhang Liao Assault: one arrow from each target to Zhang Liao,
  // queued ahead of the card flight in the same direction. Two
  // targets produce two arrows in sequence, each gated by the
  // take and prompt pacing between them.
  if (event.skill === "Assault") {
    queueArrows([[event.fromSeat, toSeat]]);
  }
  if (event.zone === "center") {
    const specs = [];
    for (const card of cards) {
      let idx = card.uid ? S.centerStack.findIndex((entry) =>
        entry.card && entry.card.uid === card.uid) : -1;
      if (idx < 0) {
        idx = S.centerStack.findIndex((entry) => entry.card &&
          entry.card.name === card.name &&
          entry.card.suit === card.suit && entry.card.rank === card.rank);
      }
      if (idx >= 0) {
        const [entry] = S.centerStack.splice(idx, 1);
        specs.push(...captureCenterClones([entry]));
      }
    }
    renderCenter();
    S.pendingFx.push(() => queueFx(async () => {
      adjustDisplayHandCount(event.fromSeat, sourceDelta);
      // Render after landing, so the taken card does not appear
      // in the receiving hand before its flight arrives.
      if (specs.length) {
        const handEl = $("hand");
        const target = toSeat === humanSeat() && handEl
          ? handEl.getBoundingClientRect() : tileRect(toSeat);
        await animateClonesTo(specs, target, false);
        // Serpent Spear cause: two cards, one center entry. The
        // second card still travels to the taker.
        for (const card of cards.slice(specs.length)) {
          await animateTakeCard(event.fromSeat, toSeat, card,
            event.faceDown);
        }
      } else {
        for (const card of cards) {
          await animateTakeCard(event.fromSeat, toSeat, card,
            event.faceDown);
        }
      }
      landTaken();
      S.renderDeferred = false;
      render();
    }));
  } else {
    S.pendingFx.push(() => queueFx(async () => {
      adjustDisplayHandCount(event.fromSeat, sourceDelta);
      for (const card of cards) {
        await animateTakeCard(event.fromSeat, toSeat, card,
          event.faceDown, {
            // Legacy cards come off the deck top, not Guo Jia hand.
            fromDeck: event.skill === "Legacy",
            fromDiscard: event.zone === "discard",
            // Axe of Insanity moves equipment to the equipment
            // zone on the tile, never into the hand.
            toTile: event.skill === "Axe of Insanity",
          });
      }
      landTaken();
      S.renderDeferred = false;
      render();
    }));
  }
  setDecider(toSeat);
  flushPendingFx();
}

// Cards drawn from the deck fly face-down into the player's hand
// (human) or tile (bot): Something from Nothing, draw phase, and
// skill draws. Count is capped so a big draw stays readable.
function animateDrawCards(seat, count) {
  const layer = $("fxlayer");
  const deckEl = $("deckcount");
  if (!layer || !deckEl || !count) return Promise.resolve();
  const source = deckEl.getBoundingClientRect();
  const toHuman = seat === humanSeat();
  const handEl = $("hand");
  const target = toHuman && handEl
    ? handEl.getBoundingClientRect() : tileRect(seat);
  if (!target) return Promise.resolve();
  const n = Math.min(count, 4);
  const duration = fxMs(560, 240, 1150);
  const jobs = [];
  for (let i = 0; i < n; i++) {
    jobs.push((async () => {
      await sleep(i * Math.min(140, duration * 0.28));
      const clone = document.createElement("div");
      clone.className = "fx-clone draw-clone";
      clone.dataset.seat = seat;
      const width = 104;
      clone.style.width = width + "px";
      clone.style.left = (source.left + source.width / 2 - width / 2) + "px";
      clone.style.top = (source.top + source.height / 2 - width * 0.7) + "px";
      clone.innerHTML = '<div class="cardback" style="width:100%">WTK</div>';
      layer.appendChild(clone);
      const dx = target.left + target.width / 2 -
        (source.left + source.width / 2) + (i - (n - 1) / 2) * 16;
      const dy = target.top + target.height / 2 -
        (source.top + source.height / 2);
      const startScale = Math.max(0.3, source.width / width);
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clone.remove();
          resolve();
        };
        const anim = trackAnim(clone.animate([
          { transform: "translate(0,0) scale(" + startScale +
              ") rotate(-3deg)", opacity: 1 },
          { transform: "translate(" + dx + "px," + dy +
              "px) scale(" + (startScale * 0.8) + ") rotate(2deg)",
            opacity: 0.92 },
        ], { duration, easing: "cubic-bezier(.3,.7,.35,1)",
          fill: "forwards" }));
        anim.onfinish = finish;
        sleep(duration + 450).then(finish);
      });
    })());
  }
  return Promise.all(jobs);
}
function queueDrawCards(seat, count, fromEvent = false, cardUids = null) {
  if (!count || seat === null || seat === undefined) return;
  // drawCards event and its log line describe one draw, in
  // either order. The first path queues the flight and leaves
  // a pending mark; the matching second path consumes it.
  // Marks carry the log position so an orphan from a silent
  // draw cannot suppress a later genuine draw of same size.
  const drawKey = seat + ":" + count;
  const logAt = S.game && S.game.logLines ? S.game.logLines.length : 0;
  const pending = S.drawEventMarks.get(drawKey);
  if (pending && pending.fromEvent !== !!fromEvent
      && Math.abs(logAt - pending.logAt) <= 3) {
    if (pending.count <= 1) S.drawEventMarks.delete(drawKey);
    else pending.count -= 1;
    return;
  }
  if (pending && pending.fromEvent === !!fromEvent
      && Math.abs(logAt - pending.logAt) <= 3) {
    pending.count += 1;
  } else {
    S.drawEventMarks.set(drawKey,
      { fromEvent: !!fromEvent, logAt, count: 1 });
  }
  // The engine hand already holds the drawn cards. Hold the
  // human copies back from renderHand and keep the badge at
  // its pre-draw number until the flight lands, so no render
  // path can show the cards or the new count early. Drawn
  // cards sit at the end of the hand in draw order.
  const p = playerAt(seat);
  const drawnUids = p && seat === humanSeat()
    ? (cardUids && cardUids.length ? [...cardUids]
      : (p.hand || []).slice(-count).map((c) => c.uid)) : [];
  drawnUids.forEach((uid) => S.hiddenHandUids.add(uid));
  if (p && !(seat in S.displayHandCounts)) {
    S.displayHandCounts[seat] =
      Math.max(0, (p.hand || []).length - count);
  }
  S.pendingFx.push(() => queueFx(async () => {
    // Flight first, render after landing. Rendering first put
    // the drawn cards in the human hand, then clones flew in
    // and replaced them.
    await animateDrawCards(seat, count);
    drawnUids.forEach((uid) => S.hiddenHandUids.delete(uid));
    adjustDisplayHandCount(seat, count);
    S.renderDeferred = false;
    render();
  }));
}

function makeCenterEntry(card, bySeat, asName, kind, fromSeat) {
  const from = fromSeat === undefined ? bySeat : fromSeat;
  // Badge delta applied when this card lands on the table.
  // Only a card that left its owner's hand drops the count;
  // judgement reveals, equipment conversions, and cards taken
  // from another player leave it alone. The engine records the
  // removal zone, since the log cannot tell hand from equipment.
  const removed = S.game && S.game.lastRemoved;
  const handDelta = !card || kind === "judgement" || from !== bySeat
    ? 0
    : removed && card.uid && removed.uid === card.uid &&
        removed.seat === bySeat
      ? (removed.zone === "hand" ? -1 : 0)
      : -1;
  // A card pulled from another player's hand to the middle
  // (Sowing Distrust reveal, Burning Bridges, Frost Sword)
  // drops that player's badge as it lands in the center row.
  const fromDelta = card && from !== null && from !== undefined &&
    from !== bySeat && removed && removed.seat === from &&
    removed.zone === "hand" &&
    (!card.uid || removed.uid === card.uid) ? -1 : 0;
  return {
    key: "c" + (++S.centerSeq),
    card: card ? { ...card } : null,
    bySeat,
    asName: asName || null,
    kind: kind || "response",
    fromSeat: from,
    handDelta,
    fromDelta,
    countApplied: false,
    // Engine destination once resolution ends. Discard is the
    // default for played cards and responses; kept cards are
    // retagged by setEntryDestination before they can sweep.
    dest: { zone: "discard", seat: null },
    keepQueued: false,
    // The static center card stays invisible until its flight
    // lands. Rendering it as soon as the entry queued showed the
    // card on the table, then the same card flew in and replaced
    // itself. Declaration is laying the card down: the flying
    // clone is the card until landing, then the static card
    // takes over at the same position and size.
    landed: false,
  };
}
function setEntryDestination(entry, zone, seat) {
  if (entry) entry.dest = { zone, seat };
  return entry;
}
// A kept center card: revealed in the middle for a readable
// beat, then it travels to its destination hand or tile and
// leaves the center row, so no later sweep can send it to
// Discard. Queued behind the flight that brought it to center.
function queueKeptCenterEntry(entry) {
  if (!entry || entry.keepQueued) return;
  entry.keepQueued = true;
  // A kept card bound for the human hand (Sowing Distrust) is
  // already in the engine hand; hold it back until it arrives.
  const keptUid = entry.dest && entry.dest.zone === "hand" &&
    entry.dest.seat === humanSeat() && entry.card
    ? entry.card.uid : null;
  if (keptUid) S.hiddenHandUids.add(keptUid);
  S.pendingFx.push(() => queueFx(async () => {
    await sleep(fxMs(650, 260, 1400));
    const idx = S.centerStack.findIndex((e) => e.key === entry.key);
    if (idx < 0) {
      if (keptUid) S.hiddenHandUids.delete(keptUid);
      return;
    }
    const [kept] = S.centerStack.splice(idx, 1);
    if (kept.dest && kept.dest.zone === "hand" &&
        kept.returnDelta === undefined) {
      kept.returnDelta = 1;
    }
    const specs = captureCenterClones([kept]);
    renderCenter();
    await animateCenterSpecs(specs);
  }));
}
// In-person order, the standard for every sequence: the old
// action is swept to the discard pile, the declared card is
// placed face up in the middle where everyone reads it, and only
// then does the arrow name the target. Running the flight and
// the arrow in parallel let the arrow land before the card
// arrived, which reads backwards at a real table.
function queueCenterFx(entry, arrows, discardSpecs, identity = undefined) {
  const specs = discardSpecs || [];
  const pairs = claimArrowIdentity(identity, arrows);
  if (!entry && !pairs.length && !specs.length) return;
  S.pendingFx.push(() => queueFx(async () => {
    if (specs.length) await animateCenterSpecs(specs);
    if (entry) await flyCenterEntry(entry);
    if (pairs.length) await drawArrows(pairs);
  }));
}
function clearCenterStack() {
  if (!S.centerStack.length) return [];
  // Kept entries (equipment, delayed Spells, Sowing reveal) are
  // owned by their kept flight to the tile or hand. A later
  // action processed before that flight runs must not capture
  // them into its sweep, or the placed card flies a second time
  // and can read as leaving the tile for Discard.
  // Held entries belong to an open sequence (judgement,
  // delayed Spell) and leave only through its resolution
  // sweep. The Flame Tactic reveal is the exception that
  // proves the rule: clearing the table is its completion,
  // so it returns to its hand in the same simultaneous
  // motion that sweeps the Spell and the matching discard.
  const kept = S.centerStack.filter((e) =>
    e.holdCenter || e.costSweepPending ||
    (e.dest && e.dest.zone !== "discard" &&
      e.kind !== "flameReveal"));
  const swept = S.centerStack.filter((e) => !kept.includes(e));
  const specs = captureCenterClones(swept);
  S.centerStack = kept;
  return specs;
}
function setCenterResolving(entry, arrows, identity = undefined) {
  const specs = clearCenterStack();
  if (entry) S.centerStack = [...S.centerStack, entry];
  queueCenterFx(entry, arrows, specs, identity);
}
function appendCenterEntry(entry, arrows, identity = undefined) {
  if (!entry) {
    queueArrows(arrows, identity);
    return;
  }
  S.centerStack.push(entry);
  const specs = [];
  while (S.centerStack.length > 5) {
    // Overflow sheds only discard-bound entries; kept cards
    // leave through their own flight to tile or hand.
    const idx = S.centerStack.findIndex((e, i) => i > 0 &&
      !e.activeStack && !e.stackGroup && !e.holdCenter && !e.costSweepPending &&
      e.kind !== "flameReveal" &&
      (!e.dest || e.dest.zone === "discard"));
    if (idx < 0) break;
    const removed = S.centerStack.splice(idx, 1);
    specs.push(...captureCenterClones(removed));
  }
  queueCenterFx(entry, arrows, specs, identity);
}

// Several center cards in one beat: discard-phase cards laid
// out together, or a delayed Spell with its judgement card.
// Flights run together, hold readable, then optionally sweep
// together. Specs capture at job time, after landing, never
// at log time when the static cards are still hidden.
function queueCenterEntries(entries, opts = {}) {
  const list = (entries || []).filter(Boolean);
  if (!list.length && !(opts.specs || []).length) return;
  const claimedArrows = claimArrowIdentity(opts.arrowIdentity,
    opts.arrows || []);
  S.pendingFx.push(() => queueFx(async () => {
    if (opts.specs && opts.specs.length) {
      await animateCenterSpecs(opts.specs);
    }
    if (list.length) {
      renderCenter();
      const flights = Promise.all(
        list.map((entry) => flyCenterEntry(entry)));
      // Random Attack: the sole arrow fan draws while the two
      // cost cards make their way to the table, not after.
      if (claimedArrows.length &&
          opts.arrowsConcurrent) {
        await Promise.all([flights, drawArrows(claimedArrows)]);
      } else {
        await flights;
      }
    }
    if (opts.holdMs) await sleep(fxMs(opts.holdMs, 320, 2000));
    if (opts.sweepAfter) {
      const present = list.filter((entry) =>
        S.centerStack.includes(entry));
      const specs = captureCenterClones(present);
      S.centerStack = S.centerStack.filter((e) => !present.includes(e));
      renderCenter();
      await animateCenterSpecs(specs);
      syncDisplayHandCounts();
    }
    if (claimedArrows.length &&
        !opts.arrowsConcurrent) {
      await drawArrows(claimedArrows);
    }
  }));
}
// Sweep named center entries in one simultaneous motion:
// judgement resolution, Flame Tactic completion. Destinations
// ride on the entries, so a passing Lightning flies to the
// next judgement zone while Negations sweep to Discard.
function queueCenterSweep(predicate, opts = {}) {
  S.pendingFx.push(() => queueFx(async () => {
    if (opts.holdMs) await sleep(fxMs(opts.holdMs, 260, 1600));
    const present = S.centerStack.filter(predicate);
    if (!present.length) return;
    if (opts.prepare) opts.prepare(present);
    const specs = captureCenterClones(present);
    S.centerStack = S.centerStack.filter((e) => !present.includes(e));
    renderCenter();
    await animateCenterSpecs(specs);
    syncDisplayHandCounts();
    renderCenter();
  }));
}
const DELAYED_SPELLS = ["Acedia", "Starvation", "Lightning"];
function isDelayedEntry(entry) {
  return !!entry && (entry.kind === "delayedSpell" ||
    DELAYED_SPELLS.includes(entry.asName) ||
    (entry.card && DELAYED_SPELLS.includes(
      entry.card.asDelayed || entry.card.name) &&
      entry.kind !== "resolving"));
}
// The delayed Spell leaves its holder tile face up for the
// public table. Created from the Negation prompt, the
// Negation log, the judgement reveal, or a structured event,
// whichever reaches the UI first; later paths find it here
// and never duplicate it.
function ensureDelayedCenterEntry(spellName, holderSeat, cardHint) {
  if (!DELAYED_SPELLS.includes(spellName)) return null;
  const existing = S.centerStack.find((e) =>
    (e.kind === "delayedSpell" && e.asName === spellName) ||
    (e.kind === "resolving" && e.asName === spellName &&
      e.dest && e.dest.zone === "judgement"));
  if (existing) {
    // A placement entry still travelling to the judgement
    // zone is not the resolution entry; only a held one is.
    if (existing.holdCenter) return existing;
    if (existing.kind === "delayedSpell") return existing;
    return null;
  }
  syncDelayedCards();
  const holder = playerAt(holderSeat);
  const inZone = holder && (holder.judgement || []).find((c) =>
    (c.asDelayed || c.name) === spellName);
  const card = cardHint || inZone ||
    S.delayedCards[holderSeat + ":" + spellName] ||
    parseCardLabel(spellName);
  if (!card) return null;
  const entry = makeCenterEntry({ ...card, asDelayed: spellName },
    holderSeat, spellName, "delayedSpell", holderSeat);
  entry.handDelta = 0;
  entry.fromDelta = 0;
  entry.holdCenter = true;
  setEntryDestination(entry, "discard", null);
  const specs = clearCenterStack();
  S.centerStack = [...S.centerStack, entry];
  queueCenterEntries([entry], { specs });
  return entry;
}
function queueJudgementResolution(opts = {}) {
  queueCenterSweep((entry) =>
    entry.kind === "delayedSpell" || entry.kind === "judgement" ||
    entry.asName === "Negation", {
    holdMs: opts.holdMs,
    prepare: (present) => {
      for (const entry of present) {
        entry.holdCenter = false;
        if (entry.kind === "delayedSpell" &&
            opts.passTo !== null && opts.passTo !== undefined) {
          setEntryDestination(entry, "judgement", opts.passTo);
        } else {
          setEntryDestination(entry, "discard", null);
        }
      }
    },
  });
}
function queueFlameCleanup() {
  if (!S.centerStack.some((e) => e.kind === "flameReveal" ||
      e.kind === "flameCost" ||
      (e.asName === "Flame Tactic" && e.kind === "resolving"))) {
    return;
  }
  queueCenterSweep((entry) =>
    entry.kind === "flameReveal" || entry.kind === "flameCost" ||
    (entry.asName === "Flame Tactic" && entry.kind === "resolving") ||
    entry.asName === "Negation");
}
function parseCardLabel(text) {
  if (!text) return null;
  for (const name of CARD_NAMES_BY_LENGTH) {
    if (text === name || text.startsWith(name + " ")) {
      const rest = text.slice(name.length).trim();
      // Mount labels carry the type before the suit and rank,
      // "Jue Ying (+1 Mount) ♠5". The parser must accept that
      // suffix; the old anchored match failed on it and the
      // spade-Ace fallback then printed a false rank on the
      // centre card while log and discard showed the truth.
      const m = rest.match(
        /^(?:\(([+-]1) Mount\) )?([♠♥♣♦])(A|K|Q|J|\d+)$/);
      // A non-empty tail we cannot read is unknown data.
      // Return null rather than inventing a suit and rank.
      if (rest && !m) return null;
      const info = ALL_CARD_INFO[name] || CARD_INFO[name] || {};
      return {
        uid: null, name,
        suit: m ? SUIT_BY_SYMBOL[m[2]] : null,
        rank: m ? ({ A: 1, J: 11, Q: 12, K: 13 }[m[3]] ||
          Number(m[3])) : null,
        type: info.type || "", subtype: info.subtype || null,
        range: info.range || null,
        mount: (m && m[1]) || info.mount || null,
        art: info.art || null,
      };
    }
  }
  return null;
}
function playedCardFor(bySeat, parsed) {
  const last = S.game && S.game.lastPlayed;
  if (last && last.card && last.bySeat === bySeat &&
      (!parsed || last.card.name === parsed.name)) {
    return last.card;
  }
  return parsed;
}
function monarchSkillFor(p, need) {
  if (!p || p.role !== "Monarch" || !p.general) return null;
  const skills = (p.general.skills || []).map((s) => s.name);
  if (need === "Dodge" && skills.includes("Entourage")) {
    return { skill: "Entourage", kingdom: "Wei", need };
  }
  if (need === "Attack" && skills.includes("Influencing")) {
    return { skill: "Influencing", kingdom: "Shu", need };
  }
  return null;
}
function maybeMonarchAsk(monarchSeat, need) {
  // The engine monarch help events are exact. Log inference is only a
  // fallback for an engine without those events.
  if (S.game && "monarchHelp" in S.game) return false;
  const monarch = playerAt(monarchSeat);
  const info = monarchSkillFor(monarch, need);
  if (!info) return false;
  if (S.monarchAsk && S.monarchAsk.monarchSeat === monarchSeat &&
      S.monarchAsk.need === need && !S.monarchAsk.resolved) {
    return true;
  }
  const allies = players().filter((q) => q.alive &&
    q.seat !== monarchSeat && q.kingdom === info.kingdom)
    .map((q) => q.seat);
  if (!allies.length) return false;
  S.monarchAsk = { monarchSeat, need, skill: info.skill,
    kingdom: info.kingdom, allies, helped: false, declined: false,
    resolved: false };
  // Entourage shows no arrows at all, ask fan included.
  // Influencing keeps its ask fan from Liu Bei to the Shu helpers.
  if (info.skill !== "Entourage") {
    queueArrows(allies.map((seat) => [monarchSeat, seat]));
  }
  return true;
}
function finishMonarchAsk(monarchSeat, helped) {
  if (S.game && "monarchHelp" in S.game) return;
  const ask = S.monarchAsk;
  if (!ask || ask.resolved) return;
  if (monarchSeat !== null && monarchSeat !== undefined &&
      ask.monarchSeat !== monarchSeat) return;
  ask.resolved = true;
  if (!helped && !ask.helped && !ask.declined) {
    showBanner(ask.skill + ": no one chooses to play " +
      (ask.need === "Attack" ? "an Attack." : "a Dodge."));
  }
  S.monarchAsk = null;
}
function advanceMulti(seat) {
  const ctx = S.actionCtx;
  if (!ctx || !ctx.queue) return;
  const idx = ctx.queue.indexOf(seat);
  if (idx >= 0 && idx >= (ctx.queueIndex || 0)) {
    ctx.queueIndex = idx + 1;
    if (ctx.queueIndex < ctx.queue.length) {
      setDecider(ctx.queue[ctx.queueIndex]);
    } else {
      setDecider(ctx.sourceSeat);
    }
  }
}
function startActionCtx(ctx) {
  S.actionCtx = ctx;
  if (ctx.queue && ctx.queue.length) setDecider(ctx.queue[0]);
  else if (ctx.targets && ctx.targets.length) setDecider(ctx.targets[0]);
  else setDecider(ctx.sourceSeat);
}

function closeBumper() {
  S.bumperTimer = null;
  S.bumper = null;
  document.body.classList.remove("bumper-open");
}
function scheduleBumperClose() {
  if (!S.bumper) return;
  const bumper = S.bumper;
  const seq = (S.bumperTimer = (S.bumperTimer || 0) + 1);
  sleep(fxMs(1600, 750, 3200)).then(() => {
    if (S.bumper === bumper && S.bumperTimer === seq) {
      closeBumper();
      renderBumper();
    }
  });
}
function bumperChooserSeat() {
  if (S.bumper && S.bumper.chooserSeat !== null &&
      S.bumper.chooserSeat !== undefined) {
    return S.bumper.chooserSeat;
  }
  const ctx = S.actionCtx;
  if (S.bumper && ctx && ctx.queue &&
      ctx.queueIndex < ctx.queue.length) {
    return ctx.queue[ctx.queueIndex];
  }
  return S.bumper ? S.bumper.sourceSeat : null;
}
function onMonarchHelpEvent(event) {
  if (!event) return;
  if (event.type === "monarchHelpStart") {
    setDecider(event.monarchSeat);
    // Entourage: no arrows at all, whether a Dodge is played or
    // not, so no helper-ask fan. Influencing keeps the ask fan
    // from Liu Bei to each Shu helper, then the helper card
    // flight and the Liu Bei to target arrow follow in order.
    if (event.skillName !== "Entourage") {
      queueArrows((event.helperSeats || [])
        .map((seat) => [event.monarchSeat, seat]),
        event.eventId);
    }
  } else if (event.type === "monarchHelpAsk" ||
      event.type === "monarchHelpDecline") {
    setDecider(event.helperSeat);
  } else if (event.type === "monarchHelpEnd") {
    if (event.helpedBySeat !== null && event.helpedBySeat !== undefined) {
      setDecider(event.helpedBySeat);
    } else {
      setDecider(event.monarchSeat);
      if (event.nobodyHelped) {
        showBanner(playerName(event.monarchSeat) + " uses " +
          event.skillName + ": no one chooses to play " +
          (event.need === "Attack" ? "an Attack." : "a Dodge."));
      }
    }
  }
}
// Bumper Harvest pick: claim marking only, no flight beat.
// Jason cut the individual selected-card flight to save time
// across eight pickers.
function queueBumperPick(spec, pickerSeat) {
  if (!spec) return;
  const hiddenUid = pickerSeat === humanSeat() && spec.cardUid
    ? spec.cardUid : null;
  if (hiddenUid) S.hiddenHandUids.add(hiddenUid);
  // No individual pick flight and no claim hold: the claim
  // marking renders, the badge and hand update in the same
  // beat, and the next picker is asked at once.
  S.pendingFx.push(() => queueFx(async () => {
    renderBumper();
    if (hiddenUid) S.hiddenHandUids.delete(hiddenUid);
    adjustDisplayHandCount(pickerSeat, 1);
    renderHand();
  }));
}

// Dying rescue round, visible seat by seat. The engine asks
// every rescuer in order from the current turn player, Peach in
// hand or not, and each ask moves the border and thinking text
// to that seat. The human ask arrives as a normal respond
// prompt, empty options included, so Decline is always there.
function onDyingRescueEvent(event) {
  if (!event) return;
  if (event.type === "dyingRescueAsk") {
    S.rescueSeat = event.rescuerSeat;
    setDecider(event.rescuerSeat);
  } else if (event.type === "dyingRescueEnd") {
    S.rescueSeat = null;
    setDecider(S.game ? S.game.currentSeat : event.dyingSeat);
  }
}
function onBumperHarvestEvent(event) {
  if (!event) return;
  if (event.type === "bumperHarvestEnd" && S.bumper) {
    // Unpicked revealed cards go to the discard pile in the
    // engine. Fly them there from the popup instead of letting
    // them vanish when the popup closes.
    const specs = [];
    S.bumper.cards.forEach((slot, idx) => {
      if (slot.takenBy !== null && slot.takenBy !== undefined) return;
      const el = document.querySelector(
        '[data-bumper-index="' + idx + '"] .showcard');
      if (el) {
        specs.push({ html: el.outerHTML,
          rect: el.getBoundingClientRect(),
          dest: { zone: "discard", seat: null } });
      }
    });
    if (specs.length) {
      S.pendingFx.push(() => queueFx(async () => {
        // Unpicked statics hide as their clones leave, so the
        // popup does not show cards already flying to Discard.
        if (S.bumper) { S.bumper.leaving = true; renderBumper(); }
        await animateCenterSpecs(specs);
      }));
    }
  }
  const picksByUid = new Map((event.picks || [])
    .map((pick) => [pick.cardUid, pick.seat]));
  if (event.type === "bumperHarvestStart") {
    // Revealed cards come off the deck into the popup.
    const count = (event.revealedCards || []).length;
    S.pendingFx.push(() => queueFx(async () => {
      // Faces stay hidden until the deck clones land; showing
      // the revealed cards first, then flying backs onto them,
      // was the same duplication as the center row.
      if (S.bumper) S.bumper.revealing = true;
      renderBumper();
      const deck = $("deckcount");
      const popup = $("bumperpopup");
      if (!deck || !popup || !count) {
        if (S.bumper) { S.bumper.revealing = false; renderBumper(); }
        return;
      }
      const rect = deck.getBoundingClientRect();
      const specs = Array.from({ length: Math.min(count, 4) },
        () => ({
          html: '<div class="cardback" style="width:100%">WTK</div>',
          rect, dest: { zone: "center", seat: null },
        }));
      await animateClonesTo(specs, popup.getBoundingClientRect(), false);
      if (S.bumper) { S.bumper.revealing = false; renderBumper(); }
    }));
  }
  if (event.type === "bumperHarvestPick" && S.bumper) {
    // A Negation picked from Bumper Harvest reopens later
    // Negation windows in the same resolution. Any earlier
    // Skip Negation choice was made without this card.
    if (event.chooserSeat === humanSeat() && event.pickedCard &&
        event.pickedCard.name === "Negation") {
      S.negationSkip = null;
    }
    const idx = S.bumper.cards.findIndex((slot) =>
      slot.card && slot.card.uid === event.cardUid);
    let spec = null;
    if (idx >= 0) {
      const el = document.querySelector(
        '[data-bumper-index="' + idx + '"] .showcard');
      if (el) {
        spec = { html: el.outerHTML, rect: el.getBoundingClientRect(),
          idx, cardUid: event.cardUid };
      }
    }
    const pickerSeat = event.chooserSeat;
    // Arrow policy: the picker takes from the public middle, so
    // the card flies from the popup to the picker with no arrow
    // from the Bumper Harvest caster. Claim marking first.
    queueBumperPick(spec, pickerSeat);
  }
  S.bumper = {
    // Flight-visibility flags survive state replacement, or a
    // following ask event would unhide faces mid-reveal.
    revealing: !!(S.bumper && S.bumper.revealing),
    leaving: !!(S.bumper && S.bumper.leaving),
    flyingIdx: S.bumper ? S.bumper.flyingIdx : undefined,
    sourceSeat: event.sourceSeat,
    chooserSeat: event.currentChooserSeat !== undefined
      ? event.currentChooserSeat : null,
    chooserSeats: event.chooserSeats || [],
    ended: !!event.ended,
    note: event.type === "bumperHarvestSkip" && event.chooserSeat !== undefined
      ? playerName(event.chooserSeat) + " skipped" : null,
    cards: (event.revealedCards || []).map((card) => ({
      card: { ...card },
      takenBy: picksByUid.has(card.uid) ? picksByUid.get(card.uid) : null,
      optionId: undefined,
    })),
  };
  if (event.type === "bumperHarvestStart") S.bumper.revealing = true;
  if (event.type === "bumperHarvestAsk") {
    setDecider(event.chooserSeat);
  } else if (event.type === "bumperHarvestPick" ||
      event.type === "bumperHarvestSkip") {
    setDecider(event.chooserSeat);
  } else if (event.type === "bumperHarvestStart") {
    setDecider(event.sourceSeat);
  } else if (event.type === "bumperHarvestEnd") {
    setDecider(S.game ? S.game.currentSeat : event.sourceSeat);
    scheduleBumperClose();
  }
}
function renderBumper() {
  const el = $("bumperpopup");
  if (!el) return;
  const bumper = S.bumper;
  if (!bumper || S.setupActive) {
    el.classList.remove("open");
    el.innerHTML = "";
    document.body.classList.remove("bumper-open");
    return;
  }
  document.body.classList.add("bumper-open");
  const p = S.pending;
  const humanPick = p && p.kind === "chooseOption" &&
    /bumper harvest/i.test(p.prompt.title || "");
  if (humanPick) {
    for (const option of p.prompt.options || []) {
      if (!option.card) continue;
      let slot = bumper.cards.find((c) => !c.takenBy &&
        c.card && c.card.uid && c.card.uid === option.cardUid);
      if (!slot) {
        slot = bumper.cards.find((c) => !c.takenBy && c.card &&
          c.card.name === option.card.name &&
          c.card.suit === option.card.suit &&
          c.card.rank === option.card.rank && !c.optionId);
      }
      if (slot) {
        slot.card = { ...option.card };
        slot.optionId = option.id;
      }
    }
  }
  const chooser = bumperChooserSeat();
  const chooserText = humanPick ? "Your pick"
    : bumper.note ? bumper.note
    : bumper.ended ? "Done"
    : chooser !== null && chooser !== undefined
      ? playerName(chooser) + " picks" : "Bumper Harvest";
  el.innerHTML = '<div class="bumperhead"><b>Bumper Harvest</b>' +
    '<span>' + esc(chooserText) + "</span></div>" +
    '<div class="bumpercards">' + bumper.cards.map((slot, i) => {
      const taken = slot.takenBy !== null && slot.takenBy !== undefined;
      const selectable = humanPick && !taken && slot.optionId !== undefined;
      const selected = selectable && p.selectedOptionId === slot.optionId;
      return '<div class="bumper-slot' + (taken ? " taken" : "") +
        (selected ? " selected" : "") + '" data-bumper-index="' + i + '">' +
        '<div class="showcard noanim' +
        (isRed(slot.card) ? " redsuit" : "") + '"' +
        (bumper.revealing || bumper.flyingIdx === i ||
          (bumper.leaving && !taken)
          ? ' style="visibility:hidden"' : "") + ">" +
        cardFaceHTML(slot.card) + "</div>" +
        (taken ? '<div class="bumper-taken">' +
          esc(playerName(slot.takenBy)) + "</div>" : "") +
        "</div>";
    }).join("") + "</div>" +
    (humanPick
      ? '<div class="bumperfoot"><button type="button" ' +
        'class="pillbtn primary" id="bumperconfirm"' +
        (p.selectedOptionId === null || p.selectedOptionId === undefined
          ? " disabled" : "") + ">Confirm</button></div>"
      : "");
  el.classList.add("open");
  el.classList.toggle("interactive", !!humanPick);
  if (humanPick) {
    el.querySelectorAll("[data-bumper-index]").forEach((slotEl) => {
      const slot = bumper.cards[Number(slotEl.dataset.bumperIndex)];
      if (!slot || slot.takenBy !== null && slot.takenBy !== undefined ||
          slot.optionId === undefined) return;
      slotEl.onclick = () => {
        p.selectedOptionId = slot.optionId;
        S.promptOverride = null;
        render();
      };
    });
    const confirm = $("bumperconfirm");
    if (confirm) {
      confirm.onclick = () => {
        if (p.selectedOptionId !== null &&
            p.selectedOptionId !== undefined) {
          finishPending({ optionId: p.selectedOptionId });
        }
      };
    }
  }
}

function existingDiscardCostEntry(card) {
  if (!card || !card.uid) return null;
  return S.centerStack.find((e) =>
    (e.kind === "discardCost" || e.stackGroup)
    && e.card && e.card.uid === card.uid) || null;
}
function handleResponseCard(actorSeat, card, need, arrowsOverride) {
  const ctx = S.actionCtx || {};
  let arrows = [];
  finishMonarchAsk(actorSeat, false);
  // Arrow policy: arrows mark directed person-to-person actions.
  // Response cards played to the table (Dodge, Duel and
  // Barbarian Invasion Attack responses, Negation) fly to the
  // centre with no arrow back. Directed follow-up Attacks keep
  // their arrow to the target.
  if (ctx.duel && need === "Attack") {
    const other = ctx.duel.responder === ctx.duel.a
      ? ctx.duel.b : ctx.duel.a;
    ctx.duel.responder = other;
    setDecider(other);
    maybeMonarchAsk(other, "Attack");
  } else if (ctx.kind === "totalChaos" && need === "Attack") {
    // Forced Attack: victim from the structured event or the
    // prompt when known, else the unique nearest player from
    // public distance. A tied nearest set stays unnamed until
    // the Dodge or damage log names the victim.
    const nearest = ctx.nearestSeats || nearestTargetSeats(actorSeat);
    const victim = ctx.victimSeat !== null &&
      ctx.victimSeat !== undefined ? ctx.victimSeat
      : (nearest.length === 1 ? nearest[0] : null);
    if (victim !== null && victim !== undefined) {
      arrows = [[actorSeat, victim]];
      S.actionCtx = { kind: "attack", sourceSeat: actorSeat,
        targets: [victim], queue: [victim], queueIndex: 0,
        cardName: "Attack", totalChaosQueue: ctx.queue,
        totalChaosSourceSeat: ctx.sourceSeat,
        totalChaosAttackerSeat: actorSeat };
      setDecider(victim);
      maybeMonarchAsk(victim, "Dodge");
    } else {
      S.actionCtx = { ...ctx, attackerSeat: actorSeat };
      setDecider(actorSeat);
    }
  } else if (ctx.kind === "borrowed" && need === "Attack" &&
      actorSeat === ctx.holderSeat) {
    // Holder-to-victim arrow already showed when Borrowed Sword
    // was ordered; do not draw it twice for the Attack card.
    if (!ctx.borrowedArrowShown) {
      arrows = [[actorSeat, ctx.victimSeat]];
    }
    S.actionCtx = { kind: "attack", sourceSeat: ctx.holderSeat,
      targets: [ctx.victimSeat], cardName: "Attack",
      borrowedArrowShown: true };
    setDecider(ctx.victimSeat);
    maybeMonarchAsk(ctx.victimSeat, "Dodge");
  } else if (ctx.kind === "attack" && need === "Attack" &&
      actorSeat === ctx.sourceSeat) {
    const arrowTo = ctx.targets && ctx.targets[0];
    if (arrowTo !== null && arrowTo !== undefined) {
      arrows = [[actorSeat, arrowTo]];
    }
    setDecider(arrowTo);
    maybeMonarchAsk(arrowTo, "Dodge");
  } else if (ctx.queue && (ctx.cardName === "Barbarian Invasion" ||
      ctx.cardName === "Raining Arrows")) {
    advanceMulti(actorSeat);
  } else if (ctx.kind === "attack" && need === "Dodge") {
    setDecider(ctx.sourceSeat);
    advanceMulti(actorSeat);
  } else {
    if (ctx.sourceSeat !== undefined) setDecider(ctx.sourceSeat);
  }
  const existing = existingDiscardCostEntry(card);
  if (existing) {
    // Serpent Spear cost cards already lie face up on the
    // table; the Attack is those cards, not a third one.
    existing.asName = need;
    existing.kind = "response";
    for (const e of S.centerStack) {
      if (e.stackGroup && e.bySeat === existing.bySeat) e.asName = need;
    }
    queueArrows(arrowsOverride || arrows);
    return;
  }
  const entry = makeCenterEntry(playedCardFor(actorSeat, card),
    actorSeat, need, "response");
  appendCenterEntry(entry, arrowsOverride || arrows);
}
function handleHelperCard(helperSeat, monarchSeat, card, need, skill) {
  if (S.monarchAsk && S.monarchAsk.monarchSeat === monarchSeat) {
    S.monarchAsk.helped = true;
  }
  finishMonarchAsk(monarchSeat, true);
  const ctx = S.actionCtx || {};
  // Influencing: the Attack source is Liu Bei, not the helper.
  // The card leaves the helper hand first, then the arrow runs
  // from Liu Bei to the Attack target. Entourage Dodges play to
  // the table: flight only, no arrow.
  let influencingTarget = null;
  if (ctx.duel && need === "Attack") {
    const other = ctx.duel.responder === ctx.duel.a
      ? ctx.duel.b : ctx.duel.a;
    influencingTarget = other;
    ctx.duel.responder = other;
    setDecider(other);
    maybeMonarchAsk(other, "Attack");
  } else if (ctx.queue && (ctx.cardName === "Barbarian Invasion" ||
      ctx.cardName === "Raining Arrows")) {
    if (need === "Attack") influencingTarget = ctx.sourceSeat;
    advanceMulti(monarchSeat);
  } else if (ctx.kind === "borrowed" && need === "Attack") {
    influencingTarget = ctx.victimSeat;
    S.actionCtx = { kind: "attack", sourceSeat: monarchSeat,
      targets: [ctx.victimSeat], cardName: "Attack",
      borrowedArrowShown: true };
    setDecider(ctx.victimSeat);
    maybeMonarchAsk(ctx.victimSeat, "Dodge");
  } else if (ctx.kind === "attack" && need === "Dodge") {
    setDecider(ctx.sourceSeat);
    advanceMulti(monarchSeat);
  } else {
    if (need === "Attack" && ctx.sourceSeat !== undefined &&
        ctx.sourceSeat !== monarchSeat) {
      influencingTarget = ctx.sourceSeat;
    }
    setDecider(monarchSeat);
  }
  if (card && !existingDiscardCostEntry(card)) {
    const entry = makeCenterEntry(playedCardFor(helperSeat, card),
      helperSeat, need, "response");
    appendCenterEntry(entry, []);
  } else if (card) {
    const existing = existingDiscardCostEntry(card);
    existing.asName = need;
    existing.kind = "response";
    for (const e of S.centerStack) {
      if (e.stackGroup && e.bySeat === existing.bySeat) e.asName = need;
    }
  }
  if (need === "Attack" && influencingTarget !== null &&
      influencingTarget !== undefined &&
      influencingTarget !== monarchSeat) {
    queueArrows([[monarchSeat, influencingTarget]]);
  }
}
function startPlayedAction(actorSeat, card, asName, targetNames) {
  const effective = asName || card.name;
  let targets = (targetNames || []).map(seatByName)
    .filter((seat) => seat !== null);
  let queue = null;
  let kind = "spell";
  if (["Attack", "Fire Attack", "Thunder Attack"].includes(effective)) {
    kind = "attack";
  }
  else if (effective === "Duel") kind = "duel";
  else if (effective === "Borrowed Sword") kind = "borrowed";
  else if (card.type === "Equipment" && effective === card.name) {
    kind = "equipment";
  }
  if (effective === "Barbarian Invasion" ||
      effective === "Raining Arrows") {
    queue = aliveOrderFrom(actorSeat, false);
    targets = queue;
  } else if (effective === "Peach Garden" ||
      effective === "Bumper Harvest") {
    queue = aliveOrderFrom(actorSeat, true);
    targets = queue.filter((seat) => seat !== actorSeat);
  } else if (kind === "attack" && targets.length > 1) {
    const n = players().length;
    queue = [...targets].sort((a, b) =>
      ((a - actorSeat + n) % n) - ((b - actorSeat + n) % n));
  }
  if (effective !== "Bumper Harvest") closeBumper();
  const ctx = { kind, sourceSeat: actorSeat, targets, queue,
    queueIndex: 0, cardName: effective };
  if (kind === "duel" && targets.length) {
    ctx.duel = { a: actorSeat, b: targets[0], responder: targets[0] };
  }
  if (kind === "borrowed" && targets.length) {
    ctx.holderSeat = targets[0];
  }
  startActionCtx(ctx);
  const existingCost = existingDiscardCostEntry(card);
  const entry = existingCost || makeCenterEntry(
    playedCardFor(actorSeat, card), actorSeat, effective,
    "resolving");
  if (existingCost) {
    existingCost.asName = effective;
    existingCost.kind = "resolving";
  }
  // Public and self effects get flight only. Directed cards
  // arrow to their targets; Barbarian Invasion and Raining
  // Arrows keep the initiator fan to every target.
  const publicEffect = effective === "Peach Garden" ||
    effective === "Bumper Harvest" ||
    effective === "Something from Nothing" ||
    effective === "Wine" || effective === "Reforge" ||
    effective === "Lightning" || kind === "equipment";
  // Borrowed Sword waits: the victim is chosen after the Negation
  // window, and its arrow is one continuous chain from caster to
  // holder to victim, drawn when the order log names both. A
  // caster-to-holder arrow here would make it two arrows.
  // Kept cards never sweep to Discard: equipment goes to the
  // equipment zone, delayed Spells to a judgement zone. They
  // show in the middle, then travel to that tile.
  if (kind === "equipment") {
    setEntryDestination(entry, "equipment", actorSeat);
  } else if (effective === "Lightning") {
    setEntryDestination(entry, "judgement", actorSeat);
    S.lightningSeat = actorSeat;
  } else if ((effective === "Acedia" || effective === "Starvation") &&
      targets.length) {
    setEntryDestination(entry, "judgement",
      targets[0] === null || targets[0] === undefined
        ? actorSeat : targets[0]);
  }
  const playedArrows = publicEffect || effective === "Borrowed Sword"
    ? [] : targets.map((seat) => [actorSeat, seat]);
  let arrowIdentity = undefined;
  if (effective === "Barbarian Invasion"
      || effective === "Raining Arrows") {
    const fanCard = playedCardFor(actorSeat, card);
    arrowIdentity = "area:" + effective + ":" + actorSeat + ":" +
      (fanCard && fanCard.uid ? fanCard.uid : S.logSeenIndex);
    S.areaFanSeen.add(arrowIdentity);
  }
  if (existingCost) {
    queueArrows(playedArrows, arrowIdentity);
  } else {
    setCenterResolving(entry, playedArrows, arrowIdentity);
  }
  if (entry.dest.zone !== "discard") queueKeptCenterEntry(entry);
  if (kind === "attack") {
    targets.forEach((seat) => maybeMonarchAsk(seat, "Dodge"));
  } else if (kind === "duel" && targets.length) {
    maybeMonarchAsk(targets[0], "Attack");
  } else if (effective === "Barbarian Invasion") {
    queue.forEach((seat) => maybeMonarchAsk(seat, "Attack"));
  } else if (effective === "Raining Arrows") {
    queue.forEach((seat) => maybeMonarchAsk(seat, "Dodge"));
  }
}


// Yuan Shao Random Attack owns one stacked active slot. The
// structured event and its log line describe the same two
// physical cards; identity matches by uid when present and by
// name, suit, and rank on the parsed log fallback, so the pair
// is laid once, arrows once, and never swept to Discard and
// restacked. Both entries are resolving cards in one stack
// group; responses append below or beside the group.
function samePhysicalCard(a, b) {
  if (!a || !b) return false;
  if (a.uid && b.uid) return a.uid === b.uid;
  return a.name === b.name && a.suit === b.suit &&
    Number(a.rank) === Number(b.rank);
}
function queueRandomAttackStack(actorSeat, cards, targets) {
  const list = (cards || []).filter(Boolean).slice(0, 2);
  if (list.length !== 2) return false;
  const existing = S.centerStack.filter((e) =>
    e.activeStack && e.bySeat === actorSeat &&
    list.some((card) => samePhysicalCard(e.card, card)));
  if (existing.length >= 2) {
    // Upgrade parsed log cards to exact engine cards in place.
    existing.forEach((entry, index) => {
      const exact = list.find((card) =>
        samePhysicalCard(entry.card, card)) || list[index];
      if (exact && exact.uid) entry.card = { ...exact };
      entry.kind = "resolving";
      entry.asName = index === 0 ? "Raining Arrows" : null;
    });
    renderCenter();
    return true;
  }
  const specs = clearCenterStack();
  const entries = list.map((card, index) => {
    const entry = makeCenterEntry(
      card.uid ? card : playedCardFor(actorSeat, card),
      actorSeat, index === 0 ? "Raining Arrows" : null,
      "resolving", actorSeat);
    entry.handDelta = -1;
    entry.fromDelta = 0;
    entry.stacked = true;
    entry.stackGroup = true;
    entry.activeStack = true;
    entry.stackIndex = index;
    entry.costReason = "Random Attack";
    setEntryDestination(entry, "discard", null);
    return entry;
  });
  S.centerStack = [...S.centerStack, ...entries];
  queueCenterEntries(entries, { specs, holdMs: 350,
    arrows: (targets || []).map((seat) => [actorSeat, seat]),
    arrowsConcurrent: true });
  return true;
}

function nextAliveSeat(seat) {
  const order = aliveOrderFrom(seat, false);
  return order.length ? order[0] : seat;
}
// Structured events arrive before their log line. The event
// handler marks the announcement it already made; the log
// handler consumes the mark instead of repeating banner,
// arrow, or cost flight. Marks expire by log position so a
// later identical announcement still shows.
function markStructured(key) {
  S.structuredSeen.add(key + "@" +
    ((S.game && S.game.logLines) ? S.game.logLines.length : 0));
}
function structuredBannerSeen(key) {
  const prefix = key + "@";
  for (const seen of [...S.structuredSeen]) {
    if (seen.startsWith(prefix)) {
      S.structuredSeen.delete(seen);
      return true;
    }
  }
  return false;
}
function advanceTotalChaos(finishedSeat) {
  const ctx = S.actionCtx;
  if (!ctx || (ctx.kind !== "totalChaos" &&
      !ctx.totalChaosQueue)) return;
  const queue = ctx.totalChaosQueue || ctx.queue || [];
  const idx = queue.indexOf(finishedSeat);
  const nextIndex = idx >= 0 ? idx + 1 : (ctx.queueIndex || 0) + 1;
  if (nextIndex < queue.length) {
    S.actionCtx = { kind: "totalChaos",
      sourceSeat: ctx.totalChaosSourceSeat !== undefined
        ? ctx.totalChaosSourceSeat : ctx.sourceSeat,
      queue, queueIndex: nextIndex, cardName: "Total Chaos" };
    setDecider(queue[nextIndex]);
  } else {
    S.actionCtx = { kind: "spell",
      sourceSeat: ctx.totalChaosSourceSeat !== undefined
        ? ctx.totalChaosSourceSeat : ctx.sourceSeat,
      targets: [], cardName: "Total Chaos" };
    setDecider(S.actionCtx.sourceSeat);
  }
}
function processLogLine(line) {
  if (!line || !players().length) return;
  let m;
  if ((m = line.match(/^Bumper Harvest reveals (.+)\.$/))) {
    if (S.game && "bumperHarvest" in S.game) return;
    const labels = m[1].split(", ");
    const ctx = S.actionCtx || {};
    S.bumper = {
      sourceSeat: ctx.sourceSeat !== undefined ? ctx.sourceSeat
        : S.game.currentSeat,
      cards: labels.map((label) => ({
        card: parseCardLabel(label), takenBy: null, optionId: undefined,
      })).filter((slot) => slot.card),
    };
    if (ctx.queue) setDecider(ctx.queue[ctx.queueIndex || 0]);
    return;
  }
  if (line === "The discard pile is shuffled into a new deck.") {
    // Discard pile travels back into the deck.
    S.pendingFx.push(() => queueFx(async () => {
      const discard = $("discardtop");
      const deck = $("deckcount");
      if (!discard || !deck) return;
      const rect = discard.getBoundingClientRect();
      await animateClonesTo([{
        html: '<div class="cardback" style="width:100%">WTK</div>',
        rect, dest: { zone: "deck", seat: null },
      }], deck.getBoundingClientRect(), false);
    }));
    return;
  }
  if (/side wins\.|lone survivor\./.test(line)) {
    queueClearBewilderMarks();
    const specs = clearCenterStack();
    if (specs.length) {
      S.pendingFx.push(() => queueFx(() => animateCenterSpecs(specs)));
    }
    setDecider(S.game.currentSeat);
    return;
  }
  if ((m = line.match(/^Lightning passes to (.+)\.$/))) {
    // The delayed Spell is already face up on the public
    // table. It flies to the next holder judgement zone while
    // the judgement card and any Negations sweep to Discard,
    // one simultaneous motion, no arrow.
    const to = seatByName(m[1]);
    const from = S.lightningSeat;
    S.lightningSeat = to;
    ensureDelayedCenterEntry("Lightning", from);
    if (S.centerStack.some((e) => e.kind === "delayedSpell")) {
      queueJudgementResolution({ passTo: to, holdMs: 520 });
    } else if (from !== null && from !== undefined && from !== to) {
      const holder = [playerAt(to), playerAt(from),
        ...players()].find((q) => q && (q.judgement || [])
        .some((c) => (c.asDelayed || c.name) === "Lightning"));
      const bolt = holder ? holder.judgement.find(
        (c) => (c.asDelayed || c.name) === "Lightning")
        : parseCardLabel("Lightning");
      queueTakeCard(from, to, bolt, false);
    }
    setDecider(to);
    return;
  }
  if ((m = line.match(/^(Acedia|Starvation|Lightning) resolves for (.+)\.$/))) {
    const holderSeat = seatByName(m[2]);
    if (m[1] === "Lightning") S.lightningSeat = holderSeat;
    ensureDelayedCenterEntry(m[1], holderSeat);
    setDecider(holderSeat);
    return;
  }
  if (/^Lightning strikes .+ for 3 thunder damage\.$/.test(line)) {
    // Result read, then the table sweeps before thunder lands.
    ensureDelayedCenterEntry("Lightning", S.lightningSeat);
    if (S.centerStack.some((e) => e.kind === "delayedSpell" ||
        e.kind === "judgement")) {
      queueJudgementResolution({ holdMs: 520 });
    } else {
      queueDiscardFlight(S.lightningSeat !== null &&
        S.lightningSeat !== undefined ? S.lightningSeat
        : (S.game ? S.game.currentSeat : null), 1, { handDelta: 0 });
    }
    S.lightningSeat = null;
    return;
  }
  if (line === "Lightning has nowhere to pass and is discarded.") {
    if (S.centerStack.some((e) => e.kind === "delayedSpell" ||
        e.kind === "judgement" || e.asName === "Negation")) {
      queueJudgementResolution({ holdMs: 420 });
    } else {
      queueDiscardFlight(S.lightningSeat, 1, { handDelta: 0 });
    }
    S.lightningSeat = null;
    return;
  }
  if ((m = line.match(/^(Acedia|Lightning|Starvation) is discarded\.$/))) {
    // Negated delayed Spell and its Negations sweep together
    // from the public table. Fallback flight only when the
    // table never held them.
    if (S.centerStack.some((e) => e.kind === "delayedSpell" ||
        e.asName === "Negation")) {
      queueJudgementResolution({ holdMs: 420 });
    } else {
      queueDiscardFlight(S.game ? S.game.currentSeat : null, 1,
        { handDelta: 0 });
    }
    if (m[1] === "Lightning") S.lightningSeat = null;
    return;
  }
  if ((m = line.match(/^(.+?)'s general is flipped (face-down|face-up)(?: \(([^)]+)\))?\.$/))) {
    const seat = seatByName(m[1]);
    if (seat !== null) {
      queueFlip(seat, m[2] === "face-down");
      setDecider(seat);
    }
    return;
  }
  if (/^Nobody doubts .+ \(Bewilder\)\.$/.test(line)) {
    const declarerSeat = S.bewilderDeclaration
      ? S.bewilderDeclaration.seat : S.game.currentSeat;
    for (const q of players()) {
      if (q.alive && q.seat !== declarerSeat &&
          !S.bewilderMarks.has(q.seat)) {
        S.bewilderMarks.set(q.seat, "believe");
      }
    }
    renderGated();
    return;
  }
  const actor = players().map((p) => p.name)
    .filter(Boolean).sort((a, b) => b.length - a.length)
    .find((name) => line.startsWith(name + " ") ||
      line.startsWith(name + "'s turn."));
  if (!actor) return;
  const actorSeat = seatByName(actor);
  const rest = line.slice(actor.length).trim();
  const ctx = S.actionCtx || {};

  const usedSkill = generalSkillsOf(playerAt(actorSeat))
    .find((skill) => rest === "uses " + skill + "." ||
      rest.startsWith("uses " + skill + " on "));
  if (usedSkill) {
    const targetName = rest.slice(("uses " + usedSkill + " on ")
      .length).replace(/\.$/, "");
    const targetSeat = rest.includes(" on ")
      ? seatByName(targetName) : null;
    showSkillBanner(actorSeat, usedSkill,
      targetSeat !== null && targetSeat !== undefined
        ? [targetSeat] : []);
    if (targetSeat !== null && targetSeat !== undefined) {
      queueSkillArrows(usedSkill, [[actorSeat, targetSeat]]);
      setDecider(targetSeat);
    } else {
      setDecider(actorSeat);
    }
    return;
  }
  if ((m = rest.match(/^loses 1 HP so (.+?) draws 2 cards \(Inspiring\)\.$/))) {
    // Inspiring: banner, then two cards fly deck to target.
    const targetSeat = seatByName(m[1]);
    showSkillBanner(actorSeat, "Inspiring", [targetSeat]);
    if (targetSeat !== null) queueDrawCards(targetSeat, 2);
    setDecider(targetSeat !== null ? targetSeat : actorSeat);
    return;
  }
  if ((m = rest.match(/^uses (.+?) and (.+?) as Raining Arrows \(Random Attack\)\.$/))) {
    // Log fallback only. The structured event normally arrives
    // first and owns the stacked slot plus sole arrow fan;
    // queueRandomAttackStack identity-matches this line to that
    // pair instead of laying or arrowing anything twice.
    const cards = [parseCardLabel(m[1]), parseCardLabel(m[2])]
      .filter(Boolean);
    showSkillBanner(actorSeat, "Random Attack", []);
    const targets = aliveOrderFrom(nextAliveSeat(actorSeat), false)
      .filter((seat) => seat !== actorSeat);
    S.actionCtx = { kind: "spell", sourceSeat: actorSeat,
      queue: targets, queueIndex: 0, cardName: "Raining Arrows" };
    queueRandomAttackStack(actorSeat, cards, targets);
    if (targets.length) setDecider(targets[0]);
    return;
  }
  if ((m = rest.match(/^uses (.+?) as Steal on (.+?) \(Raid\)\.$/)) ||
      (m = rest.match(/^uses a Farmland marker as Steal on (.+?) \(Raid\)\.$/))) {
    const targetSeat = seatByName(m[m.length - 1]);
    showSkillBanner(actorSeat, "Raid", [targetSeat]);
    const parsed = m.length > 2 ? parseCardLabel(m[1]) : null;
    if (parsed) {
      const entry = makeCenterEntry(
        playedCardFor(actorSeat, parsed), actorSeat, "Steal",
        "resolving", actorSeat);
      entry.handDelta = 0;
      setEntryDestination(entry, "discard", null);
      setCenterResolving(entry, [[actorSeat, targetSeat]]);
    } else {
      queueSkillArrows("Raid", [[actorSeat, targetSeat]]);
    }
    S.actionCtx = { kind: "spell", sourceSeat: actorSeat,
      targets: [targetSeat], cardName: "Steal" };
    setDecider(targetSeat !== null ? targetSeat : actorSeat);
    return;
  }
  if (/^doubts the .+ \(Bewilder\)\.$/.test(rest)) {
    setBewilderMark(actorSeat, "doubt");
    setDecider(actorSeat);
    return;
  }
  if (/^(?:believes|does not doubt) the .+ \(Bewilder\)\.$/.test(rest) ||
      /^believes .+ \(Bewilder\)\.$/.test(rest)) {
    setBewilderMark(actorSeat, "believe");
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^(?:discards .+?|loses 1 HP) \(Assault\)\.$/)) &&
      actor === "Dian Wei") {
    // Cost paid; the Assault arrow and banner fire from the
    // damage event, which first names the victim.
    setDecider(actorSeat);
    return;
  }

  if ((m = rest.match(/^and (.+?) Points Duel: (.+?) against (.+?)\. (A draw\. The initiator does not win\.|(.+?) wins\.)$/))) {
    const targetSeat = seatByName(m[1]);
    const initiatorCard = parseCardLabel(m[2]);
    const targetCard = parseCardLabel(m[3]);
    if (targetSeat !== null && initiatorCard && targetCard) {
      const draw = !!m[4].startsWith("A draw");
      // Engine skillUse announced Justice of Heaven.
      queuePointsDuel({
        initiatorSeat: actorSeat, targetSeat,
        initiatorCard, targetCard, draw,
        winnerSeat: draw ? null : seatByName(m[5]),
      });
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^is (chained|unchained)(?: \(([^)]+)\))?\.$/))) {
    queueChainStatus(actorSeat, m[1] === "chained");
    // Elemental unchain is a consequence, not a decision;
    // the border stays with the damage victim.
    if (!(m[1] === "unchained" && m[2] === "elemental damage")) {
      setDecider(actorSeat);
    }
    return;
  }
  if (/^recovers \d+ HP/.test(rest) ||
      /^resets through Nirvana, heals to 3 HP/.test(rest) ||
      /^survives at 1 HP through Undying/.test(rest)) {
    queueHeal(actorSeat);
    setDecider(actorSeat);
    if (ctx.cardName === "Peach Garden") advanceMulti(actorSeat);
    return;
  }
  if ((m = rest.match(/^declares (.+?) face down \(Bewilder\)\.$/))) {
    // Face down: the centre shows the declaration only. The true
    // card suit, rank, and art stay hidden until the flip.
    const entry = makeCenterEntry(parseCardLabel(m[1]),
      actorSeat, m[1], "resolving");
    entry.faceDown = true;
    S.bewilderMarks = new Map();
    S.bewilderDeclaration = { seat: actorSeat, cardName: m[1] };
    setCenterResolving(entry, []);
    showSkillBanner(actorSeat, "Bewilder", [],
      actor + " declares " + m[1] + " face down (Bewilder)");
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^flips (.+?)\. The declaration was (true|false) \(Bewilder\)\.$/))) {
    const parsed = parseCardLabel(m[1]);
    if (parsed) {
      const entry = makeCenterEntry(
        playedCardFor(actorSeat, parsed), actorSeat, null, "resolving");
      setCenterResolving(entry, []);
    }
    showBanner(actor + " flips " + m[1] + ". The declaration was " +
      m[2] + " (Bewilder)");
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^gains a (Scar|Farmland) marker: (.+?) \((?:Scar|Farmland) x(\d+)\)\.$/))) {
    // Marker gain is a consequence in the log, not a second
    // skill announcement beside Farmsteading or Undying.
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^drinks (.+?) as Wine in the Dying State(?: \(Drunkard\))?\.$/))) {
    // Wine in the Dying State flies from hand to the public
    // table like any played card, then sweeps to Discard.
    const parsed = parseCardLabel(m[1]);
    const card = playedCardFor(actorSeat, parsed);
    const exists = card && card.uid && S.centerStack.some((e) =>
      e.asName === "Wine" && e.card && e.card.uid === card.uid);
    if (parsed && !exists) {
      const entry = makeCenterEntry(card, actorSeat, "Wine",
        "response", actorSeat);
      setEntryDestination(entry, "discard", null);
      appendCenterEntry(entry, []);
    }
    if (/\(Drunkard\)/.test(rest)) {
      showSkillBanner(actorSeat, "Drunkard", []);
    }
    setDecider(actorSeat);
    return;
  }
  if (/^drinks Wine/.test(rest)) {
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^reforges (?:(.+?)|a face-down card) and draws a card(?: \(Bewilder\))?\.$/))) {
    queueDrawCards(actorSeat, 1);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^places Starvation on (.+)\.$/))) {
    const to = seatByName(m[1]);
    const top = S.centerStack.find((e) => e.card &&
      (e.asName === "Starvation" || e.card.name === "Starvation") &&
      e.bySeat === actorSeat);
    if (top && !top.keepQueued) {
      setEntryDestination(top, "judgement", to);
      queueKeptCenterEntry(top);
    }
    setDecider(to);
    return;
  }
  if ((m = rest.match(/^reveals (.+?) \(Flame Tactic\)\.$/))) {
    // The revealed card sits beside the Spell, face up, no
    // flip, until completion returns it to this hand in the
    // same motion that sweeps Spell and cost. It never leaves
    // the engine hand, so the badge drops while it is on the
    // table and rises on return.
    const parsed = parseCardLabel(m[1]);
    const exists = S.centerStack.some((e) => e.kind === "flameReveal" &&
      e.bySeat === actorSeat);
    if (parsed && !exists) {
      const entry = makeCenterEntry(parsed, actorSeat, parsed.name,
        "flameReveal", actorSeat);
      entry.handDelta = -1;
      entry.returnDelta = 1;
      entry.holdCenter = true;
      setEntryDestination(entry, "hand", actorSeat);
      if (actorSeat === humanSeat()) {
        const held = playerAt(actorSeat);
        const heldCard = held && held.hand.find((c) =>
          c.name === parsed.name && c.suit === parsed.suit &&
          c.rank === parsed.rank);
        if (heldCard) {
          entry.card = heldCard;
          S.hiddenHandUids.add(heldCard.uid);
        }
      }
      appendCenterEntry(entry, []);
    }
    setDecider(actorSeat);
    // The caster decides the matching discard next.
    const casterSeat = ctx.sourceSeat !== undefined
      ? ctx.sourceSeat : null;
    if (casterSeat !== null && casterSeat !== actorSeat) {
      setDecider(casterSeat);
    }
    return;
  }
  if ((m = rest.match(/^discards (.+?) \(Flame Tactic\)\.$/))) {
    const parsed = parseCardLabel(m[1]);
    const exists = S.centerStack.some((e) => e.kind === "flameCost" &&
      e.bySeat === actorSeat);
    if (parsed && !exists) {
      const card = playedCardFor(actorSeat, parsed);
      const entry = makeCenterEntry(card, actorSeat, parsed.name,
        "flameCost", actorSeat);
      entry.handDelta = -1;
      entry.holdCenter = true;
      setEntryDestination(entry, "discard", null);
      appendCenterEntry(entry, []);
    }
    setDecider(ctx.targets && ctx.targets.length
      ? ctx.targets[0] : actorSeat);
    return;
  }
  if (/^skips the Judgement and Draw phases \(Godspeed\)\.$/.test(rest)) {
    if (!structuredBannerSeen("Godspeed:" + actorSeat + ":judgementDraw")) {
      showBanner(actor + " skips the Judgement and Draw phases (Godspeed)");
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^skips the Play phase and discards (.+?) \(Godspeed\)\.$/)) ||
      /^skips the Play phase \(Godspeed\)\.$/.test(rest)) {
    if (!structuredBannerSeen("Godspeed:" + actorSeat + ":play")) {
      showBanner(actor + " skips the Play phase (Godspeed)");
    }
    if (m && !structuredBannerSeen(
        "GodspeedCost:" + actorSeat + ":" + m[1])) {
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^uses a distance-ignoring Attack on (.+?) \(Godspeed\)\.$/))) {
    const to = seatByName(m[1]);
    S.actionCtx = { kind: "attack", sourceSeat: actorSeat,
      targets: [to], queue: [to], queueIndex: 0,
      cardName: "Attack", godspeed: true };
    if (!structuredBannerSeen(
        "GodspeedAttack:" + actorSeat + ":" + to)) {
      queueArrows([[actorSeat, to]]);
    }
    setDecider(to);
    maybeMonarchAsk(to, "Dodge");
    return;
  }
  if (rest === "unleashes Total Chaos.") {
    const queue = aliveOrderFrom(
      nextAliveSeat(actorSeat), false).filter((seat) => seat !== actorSeat);
    S.actionCtx = { kind: "totalChaos", sourceSeat: actorSeat,
      queue, queueIndex: 0, cardName: "Total Chaos" };
    // Structured skillUse already announced owner and skill.
    if (queue.length) setDecider(queue[0]);
    return;
  }
  if (/^loses 1 HP \(Total Chaos\)\.$/.test(rest) ||
      /^has no nearest player to Attack and loses 1 HP \(Total Chaos\)\.$/.test(rest)) {
    setDecider(actorSeat);
    advanceTotalChaos(actorSeat);
    return;
  }
  if ((m = rest.match(/^activates Yin-Yang Swords against (.+)\.$/))) {
    const to = seatByName(m[1]);
    queueArrows([[actorSeat, to]]);
    showBanner("Yin-Yang Swords: " + m[1] +
      " discards a hand card or " + actor + " draws a card");
    setDecider(to);
    return;
  }
  if (rest === "'s turn.") {
    const specs = clearCenterStack();
    if (specs.length) {
      S.pendingFx.push(() => queueFx(() => animateCenterSpecs(specs)));
    }
    S.actionCtx = null;
    S.monarchAsk = null;
    closeBumper();
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^plays Negation(?: against Negation)?\. (.+?) (?:is cancelled for|takes effect on) (.+)\.$/))) {
    const targetSeat = seatByName(m[2]);
    const spellName = m[1];
    // A delayed Spell already sits face up on the table; the
    // Negation leaves the hand face up beside it, and a
    // restoring Negation joins the same row.
    if (DELAYED_SPELLS.includes(spellName)) {
      ensureDelayedCenterEntry(spellName, targetSeat);
    }
    const card = playedCardFor(actorSeat, parseCardLabel("Negation"));
    const exists = card && card.uid && S.centerStack.some((e) =>
      e.asName === "Negation" && e.card && e.card.uid === card.uid);
    if (!exists) {
      const entry = makeCenterEntry(card, actorSeat, "Negation",
        "response");
      appendCenterEntry(entry, []);
    }
    setDecider(actorSeat);
    setDecider(targetSeat);
    if (S.bumper && ctx.queue &&
        ctx.queueIndex >= ctx.queue.length - 1 &&
        /is cancelled for/.test(line)) {
      scheduleBumperClose();
    }
    return;
  }
  if ((m = rest.match(/^plays (.+?) as (Attack|Dodge) for (.+?) \(([^)]+)\)\.$/))) {
    handleHelperCard(actorSeat, seatByName(m[3]),
      parseCardLabel(m[1]), m[2], m[4]);
    return;
  }
  if ((m = rest.match(/^discards 2 cards as an Attack for (.+?) \(Serpent Spear, ([^)]+)\)\.$/))) {
    const card = S.game.lastPlayed && S.game.lastPlayed.bySeat === actorSeat
      ? S.game.lastPlayed.card : null;
    handleHelperCard(actorSeat, seatByName(m[1]), card, "Attack", m[2]);
    return;
  }
  if ((m = rest.match(/^counts as having played a Dodge for (.+?) \(([^)]+)\)\.$/))) {
    handleHelperCard(actorSeat, seatByName(m[1]), null, "Dodge", m[2]);
    return;
  }
  if ((m = rest.match(/^uses (.+?) as Peach on (.+?)(?:\. Deliverance adds 1 HP| \(First Aid\))?\.$/))) {
    const targetSeat = seatByName(m[2]);
    const entry = makeCenterEntry(
      playedCardFor(actorSeat, parseCardLabel(m[1])),
      actorSeat, "Peach", "response");
    appendCenterEntry(entry, [[actorSeat, targetSeat]]);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^discards 2 cards as an Attack on (.+?) \(Serpent Spear\)\.$/))) {
    const card = S.game.lastPlayed && S.game.lastPlayed.bySeat === actorSeat
      ? S.game.lastPlayed.card : parseCardLabel("Attack");
    startPlayedAction(actorSeat, card, "Attack", [m[1]]);
    return;
  }
  if (/^discards 2 cards as an Attack(?:, converted to a Dodge \(Serpent Spear, Braveheart\))?\.$/.test(rest)) {
    const need = /converted to a Dodge/.test(rest) ? "Dodge" : "Attack";
    const card = S.game.lastPlayed && S.game.lastPlayed.bySeat === actorSeat
      ? S.game.lastPlayed.card : parseCardLabel("Attack");
    handleResponseCard(actorSeat, card, need);
    return;
  }
  if ((m = rest.match(/^plays Borrowed Sword on (.+?) to attack (.+?)\.$/))) {
    // The order log, not a second play. The Borrowed Sword card
    // already sits in the middle; re-running the generic plays
    // path swept it to Discard early and flew it back in.
    const holder = seatByName(m[1]);
    const victim = seatByName(m[2]);
    S.actionCtx = { kind: "borrowed", sourceSeat: actorSeat,
      holderSeat: holder, victimSeat: victim, targets: [holder],
      cardName: "Borrowed Sword", borrowedArrowShown: true };
    queueArrows([{ chain: [actorSeat, holder, victim] }]);
    setDecider(holder);
    maybeMonarchAsk(holder, "Attack");
    return;
  }
  if ((m = rest.match(/^plays (.+?)(?: as ([A-Za-z ]+?))?(?: on (.+?))?(?: \(([^)]+)\))?\.$/))) {
    const card = parseCardLabel(m[1]);
    if (!card) return;
    const asName = m[2] || null;
    const targetNames = m[3] ? m[3].split(", ") : [];
    const need = asName || card.name;
    const isResponse = !targetNames.length &&
      (need === "Attack" || need === "Dodge" || need === "Negation");
    if (isResponse) handleResponseCard(actorSeat, card, need);
    else startPlayedAction(actorSeat, card, asName, targetNames);
    return;
  }
  if ((m = rest.match(/^redirects the Attack to (.+?) \(Deflection\)\.$/))) {
    const to = seatByName(m[1]);
    queueArrows([[actorSeat, to]]);
        if (S.actionCtx && S.actionCtx.kind === "attack") {
      S.actionCtx.targets = [to];
      if (S.actionCtx.queue) {
        const idx = S.actionCtx.queue.indexOf(actorSeat);
        if (idx >= 0) S.actionCtx.queue[idx] = to;
      }
    }
    setDecider(to);
    maybeMonarchAsk(to, "Dodge");
    return;
  }
  if ((m = rest.match(/^plays Borrowed Sword on (.+?) to attack (.+?)\.$/)) ||
      (m = rest.match(/^orders (.+?) to Attack (.+?) \(Borrowed Sword\)\.$/))) {
    const holder = seatByName(m[1]);
    const victim = seatByName(m[2]);
    S.actionCtx = { kind: "borrowed", sourceSeat: actorSeat,
      holderSeat: holder, victimSeat: victim, targets: [holder],
      cardName: "Borrowed Sword", borrowedArrowShown: true };
    // One continuous arrow: caster to holder, then holder to
    // victim, in a single flowing motion.
    queueArrows([{ chain: [actorSeat, holder, victim] }]);
    setDecider(holder);
    maybeMonarchAsk(holder, "Attack");
    return;
  }
  if ((m = rest.match(/^refuses and gives (.+?) to (.+)\.$/))) {
    // Weapon surrender: the cardTaken flight shows the weapon
    // moving to the caster; no arrow.
    const to = seatByName(m[2]);
    finishMonarchAsk(actorSeat, false);
    setDecider(to);
    return;
  }
  if ((m = rest.match(/^equips (.+)\.$/))) {
    const card = playedCardFor(actorSeat, parseCardLabel(m[1]));
    const top = S.centerStack.find((e) => e.card && card &&
      e.card.uid === card.uid);
    if (!top) {
      const entry = makeCenterEntry(card, actorSeat, null, "resolving");
      setEntryDestination(entry, "equipment", actorSeat);
      setCenterResolving(entry, []);
      queueKeptCenterEntry(entry);
    } else if (!top.keepQueued) {
      setEntryDestination(top, "equipment", actorSeat);
      queueKeptCenterEntry(top);
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^places Lightning in the judgement zone\.$/))) {
    S.lightningSeat = actorSeat;
    // The plays line already tagged and queued this entry; the
    // places line only confirms it. One owner, one flight to
    // the judgement zone, nothing after.
    const top = S.centerStack.find((e) => e.card &&
      e.card.name === "Lightning" && e.bySeat === actorSeat);
    if (top && !top.keepQueued) {
      setEntryDestination(top, "judgement", actorSeat);
      queueKeptCenterEntry(top);
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^places Acedia on (.+)\.$/))) {
    const to = seatByName(m[1]);
    const top = S.centerStack.find((e) => e.card &&
      (e.asName === "Acedia" || e.card.name === "Acedia") &&
      e.bySeat === actorSeat);
    if (top && !top.keepQueued) {
      setEntryDestination(top, "judgement", to);
      queueKeptCenterEntry(top);
    } else if (top && to !== null && to !== undefined) {
      setEntryDestination(top, "judgement", to);
    }
    setDecider(to);
    return;
  }
  if ((m = rest.match(/^gives \d+ cards? to (.+?) \(Benevolence\)\.$/))) {
    const to = seatByName(m[1]);
    const specs = clearCenterStack();
    closeBumper();
    S.actionCtx = { kind: "skill", sourceSeat: actorSeat, targets: [to],
      cardName: "Benevolence" };
    queueCenterFx(null, [[actorSeat, to]], specs);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^gives a card to (.+?) \(Legacy\)\.$/))) {
    // Flight comes from the engine cardTaken event.
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^lets (.+?) draw (\d+) cards? \(Prudence\)\.$/))) {
    queueArrows([[actorSeat, seatByName(m[1])]]);
    queueDrawCards(seatByName(m[1]), Number(m[2]));
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^heals (.+?) \(Prodigal Healer\)\.$/))) {
    const to = seatByName(m[1]);
        const specs = clearCenterStack();
    closeBumper();
    queueCenterFx(null, [[actorSeat, to]], specs);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^and (.+?) each heal 1 HP \(Betrothment\)\.$/))) {
    const to = seatByName(m[1]);
    const specs = clearCenterStack();
    closeBumper();
    queueCenterFx(null, [[actorSeat, to]], specs);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^forces (.+?) and (.+?) to Duel \(Lust\)\. (.+?) plays Attack first\.$/))) {
    const a = seatByName(m[1]);
    const b = seatByName(m[2]);
    const specs = clearCenterStack();
    closeBumper();
        const first = seatByName(m[3]);
    S.actionCtx = { kind: "duel", sourceSeat: actorSeat,
      targets: [a, b], cardName: "Lust",
      duel: { a, b, responder: first } };
    // One continuous arrow: Diao Chan to the first target, then
    // first to second, in a single flowing motion.
    queueCenterFx(null, [{ chain: [actorSeat, a, b] }], specs);
    setDecider(first);
    maybeMonarchAsk(first, "Attack");
    return;
  }
  if (/^chooses .+ \(Sowing Distrust\)\.$/.test(rest)) {
    const specs = clearCenterStack();
    closeBumper();
    S.actionCtx = { kind: "skill", sourceSeat: S.game.currentSeat,
      targets: [actorSeat], cardName: "Sowing Distrust" };
    // Log fallback: arrow first, suit popup after it lands.
    showSkillBanner(S.game.currentSeat, "Sowing Distrust",
      [actorSeat]);
    const drewArrow = queueSkillArrows("Sowing Distrust",
      [[S.game.currentSeat, actorSeat]]);
    if (drewArrow && S.sowing) {
      S.sowing.arrowPending = true;
      renderSowing();
      S.pendingFx.push(() => queueFx(async () => {
        if (S.sowing) S.sowing.arrowPending = false;
        renderSowing();
      }));
      flushPendingFx();
    }
    if (specs.length) {
      S.pendingFx.push(() => queueFx(() => animateCenterSpecs(specs)));
      flushPendingFx();
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^takes and reveals (.+?) from (.+?) \(Sowing Distrust\)\.$/))) {
    const from = seatByName(m[2]);
    const entry = makeCenterEntry(
      playedCardFor(actorSeat, parseCardLabel(m[1])),
      actorSeat, null, "resolving", from);
    // The target keeps this card. It reveals in the middle for
    // a readable beat, then travels into the target hand. It
    // must never ride the next center sweep into Discard.
    setEntryDestination(entry, "hand", actorSeat);
    setCenterResolving(entry, []);
    queueKeptCenterEntry(entry);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^picks (.+?) \(Bumper Harvest\)\.$/))) {
    if (S.game && "bumperHarvest" in S.game) return;
    const parsed = parseCardLabel(m[1]);
    let spec = null;
    if (S.bumper && parsed) {
      const idx = S.bumper.cards.findIndex((slot) =>
        (slot.takenBy === null || slot.takenBy === undefined) &&
        slot.card.name === parsed.name &&
        slot.card.suit === parsed.suit && slot.card.rank === parsed.rank);
      if (idx >= 0) {
        const el = document.querySelector(
          '[data-bumper-index="' + idx + '"] .showcard');
        if (el) {
          spec = { html: el.outerHTML,
            rect: el.getBoundingClientRect(), idx };
        }
        S.bumper.cards[idx].takenBy = actorSeat;
      }
    }
    queueBumperPick(spec, actorSeat);
    advanceMulti(actorSeat);
    if (S.bumper && S.bumper.cards.every((slot) =>
        slot.takenBy !== null && slot.takenBy !== undefined)) {
      scheduleBumperClose();
    } else if (ctx.queue && ctx.queueIndex >= ctx.queue.length) {
      scheduleBumperClose();
    }
    return;
  }
  if ((m = rest.match(/^(takes|discards) (.+?) from (.+)\.$/))) {
    const from = seatByName(m[3]);
    const parsed = parseCardLabel(m[2]);
    if (from !== null && m[1] === "takes") {
      // Steal, Assault, and Retaliation flights come from the engine
      // cardTaken event, which knows the zone the card came from.
    } else if (parsed && from !== null) {
      const entry = makeCenterEntry(parsed, actorSeat, null,
        "response", from);
      appendCenterEntry(entry, []);
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^takes a card from (.+?) \(Retaliation\)\.$/))) {
    setDecider(actorSeat);
    return;
  }
  if (/^takes the damage card \(Treachery\)\.$/.test(rest)) {
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^takes \d+ damage (?:from (.+?)|with no source) \(/))) {
    // Elemental and slash FX fire from onDamage; the log is
    // the fallback when no event preceded it.
    queueDamageFromLog(line, actorSeat);
    finishMonarchAsk(actorSeat, false);
    setDecider(actorSeat);
    if (ctx.totalChaosQueue) {
      advanceTotalChaos(ctx.totalChaosAttackerSeat);
    } else {
      advanceMulti(actorSeat);
    }
    return;
  }
  if (/^loses 1 HP to draw 2 cards \(Self Sacrifice\)\.$/.test(rest)) {
    // Slash fires from the engine onDamage event.
    queueDrawCards(actorSeat, 2);
    const specs = clearCenterStack();
    closeBumper();
    if (specs.length) {
      S.pendingFx.push(() => queueFx(() => animateCenterSpecs(specs)));
    }
    setDecider(actorSeat);
    return;
  }
  if (/^loses \d+ HP \(/.test(rest)) {
    // Slash fires from the engine onDamage event.
    setDecider(actorSeat);
    return;
  }
  if (/^is in the Dying State/.test(rest)) {
    const rescuers = aliveOrderFrom(S.game.currentSeat, true);
    setDecider(rescuers.length ? rescuers[0] : actorSeat);
    return;
  }
  if (/^dodges the Attack\.$/.test(rest)) {
    finishMonarchAsk(actorSeat, false);
    setDecider(ctx.sourceSeat !== undefined ? ctx.sourceSeat : actorSeat);
    if (ctx.totalChaosQueue) {
      advanceTotalChaos(ctx.totalChaosAttackerSeat);
    } else {
      advanceMulti(actorSeat);
    }
    return;
  }
  if (/^is unaffected by the black Attack/.test(rest)) {
    setDecider(ctx.sourceSeat !== undefined ? ctx.sourceSeat : actorSeat);
    advanceMulti(actorSeat);
    return;
  }
  if (/^cannot play Dodge against this Attack/.test(rest)) {
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^reveals judgement card (.+?) \(([^)]+)\)\.$/))) {
    const parsed = parseCardLabel(m[1]);
    const reason = m[2];
    if (DELAYED_SPELLS.includes(reason)) {
      ensureDelayedCenterEntry(reason, actorSeat);
    }
    const exists = S.centerStack.some((e) => e.kind === "judgement" &&
      e.card && parsed && e.card.name === parsed.name &&
      e.card.suit === parsed.suit && e.card.rank === parsed.rank);
    if (parsed && !exists) {
      const entry = makeCenterEntry(parsed, actorSeat, reason,
        "judgement", null);
      entry.fromDeck = true;
      entry.flipIn = true;
      entry.handDelta = 0;
      entry.holdCenter = DELAYED_SPELLS.includes(reason);
      setEntryDestination(entry, "discard", null);
      if (S.centerStack.length) appendCenterEntry(entry, []);
      else setCenterResolving(entry, []);
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^replaces the judgement card with (.+?) \(Necromancy\)\.$/))) {
    const parsed = parseCardLabel(m[1]);
    const entry = [...S.centerStack].reverse()
      .find((e) => e.kind === "judgement");
    if (entry && parsed) {
      // The original judgement card goes to the discard pile;
      // the replacement leaves Sima Yi hand for the middle.
      // Capture the original before mutating the entry, or it
      // vanishes and only the replacement is ever seen.
      const originalSpecs = captureCenterClones([entry]);
      entry.card = parsed;
      entry.bySeat = actorSeat;
      entry.fromSeat = actorSeat;
      entry.fromDeck = false;
      entry.landed = false;
      entry.handDelta = -1;
      entry.countApplied = false;
      setEntryDestination(entry, "discard", null);
      S.pendingFx.push(() => queueFx(async () => {
        await animateCenterSpecs(originalSpecs);
        await flyCenterEntry(entry);
      }));
    }
    setDecider(actorSeat);
    return;
  }
  if (/^obtains the judgement card/.test(rest) ||
      /^judges (red|black)/.test(rest)) {
    setDecider(actorSeat);
    return;
  }
  if (/^recovers \d+ HP/.test(rest)) {
    setDecider(actorSeat);
    if (ctx.cardName === "Peach Garden") advanceMulti(actorSeat);
    return;
  }
  if ((m = rest.match(/^discards (\d+) cards? and draws replacements \(Equilibrium\)\.$/))) {
    const specs = clearCenterStack();
    closeBumper();
    if (specs.length) {
      S.pendingFx.push(() => queueFx(() => animateCenterSpecs(specs)));
    }
        queueDrawCards(actorSeat, Number(m[1]));
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^discards (\d+) cards?\.$/))) {
    // Discard phase: exact cards face up on the public table,
    // held readable, then swept to the pile. Identities come
    // from the structured record, else the discard pile top.
    const count = Number(m[1]);
    const record = S.game && S.game.lastDiscardPhase;
    let cards = record && record.seat === actorSeat &&
      Array.isArray(record.cards) && record.cards.length === count
      ? record.cards : null;
    if (!cards && S.game && Array.isArray(S.game.discardPile)) {
      cards = S.game.discardPile.slice(-count);
    }
    if (cards && cards.length === count) {
      queueDiscardPhaseEntries(actorSeat, cards);
    } else {
      const specs = clearCenterStack();
      if (specs.length) {
        S.pendingFx.push(() => queueFx(() =>
          animateCenterSpecs(specs)));
      }
      queueDiscardFlight(actorSeat, count);
    }
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^pressures (.+?) \(Dauntless\)\.$/))) {
    queueArrows([[actorSeat, seatByName(m[1])]]);
        setDecider(seatByName(m[1]));
    return;
  }
  if ((m = rest.match(/^draws (\d+) cards?\.$/)) ||
      (m = rest.match(/^draws (\d+) cards? \(/))) {
    queueDrawCards(actorSeat, Number(m[1]));
    setDecider(actorSeat);
    return;
  }
  if (/^draws a card\b/.test(rest) ||
      /draws a card through/.test(rest) ||
      /^loses the last hand card and draws a card/.test(rest) ||
      /^loses equipment and draws 2 cards/.test(rest)) {
    queueDrawCards(actorSeat, /draws 2 cards/.test(rest) ? 2 : 1);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^eliminates a Rebel and draws 3 cards\.$/))) {
    queueDrawCards(actorSeat, 3);
    setDecider(actorSeat);
    return;
  }
  // Discard costs lay face up on the public table through the
  // structured discardCost event, exact cards first, then the
  // pile. The log line only moves the border.
  if (/^discards 2 hand cards \(Staunchness\)\.$/.test(rest) ||
      /^forces the Attack through \(Rock Cleaving Axe\)\.$/.test(rest) ||
      /^discards a hand card \(Yin-Yang Swords\)\.$/.test(rest) ||
      /^discards the whole hand, \d+ cards \(Divine Wisdom\)\.$/.test(rest) ||
      /^discards .+?'s mount \(Kirin Bow\)\.$/.test(rest)) {
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^moves (.+?) to the discard pile \(Axe of Insanity\)\.$/)) ||
      (m = rest.match(/^discards (.+?) \(Dauntless\)\.$/))) {
    const parsed = parseCardLabel(m[1]);
    const costExists = parsed && S.centerStack.some((e) =>
      e.kind === "discardCost" && e.bySeat === actorSeat && e.card
      && e.card.name === parsed.name
      && e.card.suit === parsed.suit
      && e.card.rank === parsed.rank);
    if (parsed && !costExists) {
      const entry = makeCenterEntry(parsed, actorSeat, null,
        "response", actorSeat);
      appendCenterEntry(entry, []);
    } else if (!parsed) {
      queueDiscardFlight(actorSeat, 1);
    }
    setDecider(actorSeat);
    return;
  }
  if (/^will skip the Play phase \(Acedia\)\.$/.test(rest) ||
      /^shakes off Acedia with a heart\.$/.test(rest) ||
      /^(will skip|skips) the Draw phase \(Starvation\)\.$/.test(rest) ||
      /^shakes off Starvation with a club\.$/.test(rest)) {
    // Result announced while delayed Spell and judgement card
    // stay face up together. The resolved event, or the
    // discarded log in an older engine, sweeps the pair after
    // any obtain-skill prompt has had its turn.
    showBanner(line.replace(/\.$/, ""));
    if (!S.game || !("resolvingDelayedSpell" in S.game)) {
      queueJudgementResolution({ holdMs: 650 });
    }
    setDecider(actorSeat);
    return;
  }
  if (/^is eliminated\./.test(rest)) {
    setDecider(S.game.currentSeat);
    return;
  }
  if (/^rearranges the top of the deck \(Stargazing\)\.$/.test(rest)) {
    // Cards return to the deck top and bottom, never to a hand.
    S.pendingFx.push(() => queueFx(async () => {
      const deck = $("deckcount");
      const source = tileRect(actorSeat);
      if (!deck || !source) return;
      await animateClonesTo([{
        html: '<div class="cardback" style="width:100%">WTK</div>',
        rect: source, dest: { zone: "deck", seat: null },
      }], deck.getBoundingClientRect(), false);
    }));
    setDecider(actorSeat);
    return;
  }
  // Skill broadcast fallback: a clear activation by the
  // skill owner banners like Yin-Yang Swords. Consequences
  // (damage taken, cards drawn, HP recovered, doubt choices)
  // never reach here as activations.
  const skillMatch = rest.match(/\(([^()]+)\)\.$/);
  const skillName = skillMatch ? skillMatch[1].split(",")[0].trim()
    : null;
  const activation = /^(?:uses|activates|discards|loses|declares|skips|gives|transfers|forces|takes|moves|reveals|places|reforges|draws an extra|counts as|converts|changes|chooses a target|attacks|deals|prevents|returns|exchanges|shows|pays)\b/
    .test(rest);
  const consequenceSkills = ["Retaliation", "Treachery",
    "Deflection", "Bewilder", "Sowing Distrust"];
  if (skillName && activation &&
      !consequenceSkills.includes(skillName) &&
      (playerHasSkill(actorSeat, skillName) ||
        ["Serpent Spear", "Yin-Yang Swords"].includes(skillName))) {
    const targetName = (rest.match(/\b(?:on|against|to|for) (.+?)(?: \(|\.|,)/) || [])[1];
    const targetSeat = targetName ? seatByName(targetName) : null;
    showSkillBanner(actorSeat, skillName,
      targetSeat !== null && targetSeat !== undefined
        ? [targetSeat] : []);
  }
  // Discards, skill triggers, and phase notes: the named player
  // is the actor until a prompt or a later log line moves the border.
  setDecider(actorSeat);
}
function processNewLogLines() {
  syncDelayedCards();
  const entries = (S.game && S.game.logEntries) || null;
  const lines = (S.game && S.game.logLines) || [];
  if (!lines.length || !players().length) return;
  if (entries && entries.length) {
    // Absolute index per entry: fresh means index past the
    // last processed one, stable when the 600 cap shifts.
    // A new game restarts indices, so a last index ahead of
    // the newest entry means start over.
    if (S.logSeenIndex > entries[entries.length - 1].index) {
      S.logSeenIndex = 0;
    }
    const fresh = entries.filter(
      (entry) => entry.index > S.logSeenIndex);
    for (const entry of fresh) {
      S.logSeenIndex = entry.index;
      S.currentLogEventId = entry.skillEventId ?? entry.eventId ?? null;
      processLogLine(entry.text);
      S.currentLogEventId = null;
      commitScheduledDecider();
    }
    S.logTail = lines.slice(-3);
    return;
  }
  let fresh = [];
  if (!S.logTail.length) {
    fresh = lines.slice();
  } else {
    let found = -1;
    for (let i = lines.length - S.logTail.length; i >= 0; i--) {
      if (S.logTail.every((line, j) => lines[i + j] === line)) {
        found = i;
        break;
      }
    }
    fresh = found >= 0
      ? lines.slice(found + S.logTail.length)
      : lines.slice(-3);
  }
  S.logTail = lines.slice(-3);
  fresh.forEach((line) => {
    processLogLine(line);
    commitScheduledDecider();
  });
}
function resetTracker() {
  S.deciderSeat = null;
  S.displayedDeciderSeat = null;
  S.displayDeciderScheduled = false;
  S.scheduledDeciderSeat = null;
  S.scheduledDeciderToken = null;
  S.scheduledDeciders = [];
  S.delayedCards = {};
  S.damageEventCount = 0;
  S.damageLogCount = 0;
  S.structuredSeen = new Set();
  S.rescueSeat = null;
  S.renderedDeciderSeat = null;
  S.deciderRenderedAt = 0;
  S.renderDeferred = false;
  S.centerStack = [];
  S.lightningSeat = null;
  S.actionCtx = null;
  S.monarchAsk = null;
  S.logTail = [];
  S.logRendered = { count: 0, first: null, lastIndex: 0 };
  S.logSeenIndex = 0;
  S.currentLogEventId = null;
  S.logPinned = true;
  S.logHold = false;
  S.displayHandCounts = {};
  S.chainDisplayOverrides = new Map();
  S.damageJobs = [];
  S.elementalUnchainFxDone = new Set();
  S.elementalUnchainSeats = new Set();
  S.bewilderMarks = new Map();
  S.bewilderDeclaration = null;
  S.lastPointsDuelKey = null;
  S.popupSeat = null;
  S.equilibriumPick = null;
  S.bannerSeq++;
  S.skillBannerSeen = new Set();
  S.skillBannerRecent = new Map();
  S.arrowSeen = new Set();
  S.arrowRecent = new Map();
  S.structuredEventSeen = new Set();
  S.areaFanSeen = new Set();
  S.logPhaseKey = null;
  S.pendingPhaseLog = null;
  S.drawEventMarks = new Map();
  S.hiddenHandUids = new Set();
  const logEl = $("log");
  if (logEl) logEl.innerHTML = "";
  S.fxQueue = [];
  S.pendingFx = [];
  S.sourceRects = { hand: new Map(), seats: new Map() };
  closeBumper();
  closeSowing();
  closePointsDuel();
  const banner = $("actionbanner");
  if (banner) banner.classList.remove("open");
  const svg = $("arrowlayer");
  if (svg) svg.innerHTML = "";
  const layer = $("fxlayer");
  if (layer) {
    // Keep the SVG arrow layer itself. Clearing the whole layer used
    // to delete it, and every later arrow drew into a missing node.
    [...layer.children].forEach((child) => {
      if (child !== svg) child.remove();
    });
  }
}

// ---- Rendering ----
function render() {
  // Release elemental-unchain suppression seat by seat as
  // engine state catches up, never before.
  for (const seat of [...S.elementalUnchainSeats]) {
    const q = playerAt(seat);
    if (!q || !q.chained) {
      S.elementalUnchainSeats.delete(seat);
      if (S.chainDisplayOverrides.get(seat) === false) {
        S.chainDisplayOverrides.delete(seat);
      }
    }
  }
  for (const mode of [5, 6, 7, 8]) {
    document.body.classList.toggle("mode" + mode, S.mode === mode);
  }
  $("setup").style.display = S.setupActive ? "flex" : "none";
  $("center").style.visibility = S.setupActive ? "hidden" : "visible";
  $("promptbar").style.visibility = S.setupActive ? "hidden" : "visible";
  $("actions").style.visibility = S.setupActive ? "hidden" : "visible";
  $("endbtn").style.visibility = "visible";
  renderHeader();
  // An idle render may sync the displayed seat to the logical
  // decider. A render during animations, or in the same beat
  // that named a new decider before its arrow queued, must
  // keep the old border until the queued display job runs.
  if (!fxBusy() && !S.displayDeciderScheduled) {
    const seat = logicalDeciderSeat();
    if (seat !== null && seat !== undefined) {
      S.displayedDeciderSeat = seat;
    }
  }
  renderSeats();
  // The border renderSeats just painted starts its dwell now.
  const borderSeat = activeSeat();
  if (borderSeat !== null && borderSeat !== undefined &&
      S.renderedDeciderSeat !== borderSeat) {
    S.renderedDeciderSeat = borderSeat;
    S.deciderRenderedAt = performance.now();
  }
  renderCenter();
  renderHand();
  renderActions();
  renderPrompt();
  renderLog();
  renderBumper();
  if (S.sowing) renderSowing();
}
function renderHeader() {
  const el = $("phase");
  if (S.setupActive || !S.game) { el.innerHTML = "<b>Game setup</b>"; return; }
  if (S.game.winner) { el.innerHTML = "<b>Game Over</b>"; return; }
  const current = playerAt(S.game.currentSeat);
  const who = current && current.isHuman ? "Your turn"
    : esc((current && playerDisplayName(current)) || "Waiting");
  let phase = S.game.phase || "";
  if (phase && !/phase/i.test(phase)) {
    phase = phase.charAt(0).toUpperCase() + phase.slice(1) + " Phase";
  }
  el.innerHTML = "<b>" + who + "</b>" + (phase ? " · " + esc(phase) : "");
}
function pseudoMonarchPlayer() {
  const mg = S.setup && S.setup.monarchGeneral;
  if (!mg || !S.setup || S.setup.monarchSeat === undefined) return null;
  return { seat: S.setup.monarchSeat, name: displayNameOf(mg), general: mg,
    kingdom: mg.kingdom, role: "Monarch", roleRevealed: true,
    hp: mg.maxHp + 1, maxHp: mg.maxHp + 1, hand: [], equipment: {},
    judgement: [], alive: true, isHuman: false };
}
function thinkingSeat() {
  if (!S.game || S.setupActive || S.game.winner || S.pending) return null;
  // Thinking text sits under the displayed decider: the actor
  // in their play phase, the target weighing a Dodge, the
  // helper or rescuer being asked. It moves with the border,
  // after the arrow lands, never ahead of it. The human gets
  // the prompt instead, so only bot seats show the text.
  const seat = S.displayedDeciderSeat !== null &&
      S.displayedDeciderSeat !== undefined
    ? S.displayedDeciderSeat : logicalDeciderSeat();
  const p = playerAt(seat);
  if (!p || p.isHuman || p.alive === false) return null;
  return seat;
}
function wireTileChips(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll("[data-marker-seat]").forEach((btn) => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      inspectMarkers(Number(btn.dataset.markerSeat),
        btn.dataset.markerType);
    };
  });
  root.querySelectorAll("[data-monarch-skill].live").forEach((btn) => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const pending = S.pending;
      if (!pending || pending.kind !== "playAction") {
        S.promptOverride = btn.dataset.monarchSkill +
          " is usable in your Play Phase.";
        renderPrompt();
        return;
      }
      const action = pending.skillActions.find((a) =>
        a.skillName === btn.dataset.monarchSkill);
      if (action) selectPlayAction(action);
    };
  });
}
function renderSeats() {
  const wrap = $("seats");
  wrap.innerHTML = "";
  const positions = SEAT_POSITIONS[S.mode] || SEAT_POSITIONS[5];
  const hs = humanSeat();
  const ts = targetSelection();
  const active = activeSeat();
  const pseudoMonarch = pseudoMonarchPlayer();
  positions.forEach((pos, i) => {
    const seat = (hs + i + 1) % S.mode;
    let p = playerAt(seat);
    if ((!p || !generalOf(p)) && pseudoMonarch && pseudoMonarch.seat === seat) {
      p = pseudoMonarch;
    }
    const el = document.createElement("div");
    el.id = "seat-" + pos;
    el.className = "seat";
    el.dataset.seat = seat;
    if (p && generalOf(p)) {
      if (active === seat) el.classList.add("current");
      if (p.alive === false) el.classList.add("dead");
      if (ts) {
        if (ts.chosen.has(seat)) el.classList.add("chosen");
        else if (ts.legal.has(seat)) el.classList.add("targetable");
        else el.classList.add("dim");
      }
      el.innerHTML = tileHTML(p) + targetOrderHTML(ts, seat) +
        (thinkingSeat() === seat
          ? '<div class="thinking">' + esc(p.name || generalOf(p).name) +
            " is thinking</div>" : "");
      attachLongPress(el, () => inspectPlayer(seat));
      el.onclick = () => seatClick(seat, el);
    } else {
      const isMonarchSeat = S.setup && S.setup.monarchSeat === seat;
      el.innerHTML = emptySeatHTML(isMonarchSeat ? "Monarch" : "Unknown", "Waiting");
    }
    wrap.appendChild(el);
  });
  wireTileChips(wrap);
  wrap.querySelectorAll("[data-rolefor]").forEach((btn) => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      openRolePopup(Number(btn.dataset.rolefor), btn);
    };
  });
  const me = $("me");
  const human = humanPlayer();
  me.className = "";
  me.dataset.seat = hs;
  let mePlayer = human && generalOf(human) ? human : null;
  if (!mePlayer && S.myPickedGeneral) {
    const g = S.myPickedGeneral;
    const role = (S.setup && S.setup.humanRole) || (human && human.role);
    const bonus = role === "Monarch" ? 1 : 0;
    mePlayer = { seat: hs, name: displayNameOf(g), general: g, kingdom: g.kingdom,
      role, roleRevealed: true, hp: g.maxHp + bonus, maxHp: g.maxHp + bonus,
      hand: [], equipment: {}, judgement: [], alive: true, isHuman: true };
  }
  if (mePlayer) {
    if (active === hs) me.classList.add("current");
    if (mePlayer.alive === false) me.classList.add("dead");
    if (ts) {
      if (ts.chosen.has(hs)) me.classList.add("chosen");
      else if (ts.legal.has(hs)) me.classList.add("targetable");
      else me.classList.add("dim");
    }
    me.innerHTML = tileHTML(mePlayer) + targetOrderHTML(ts, hs);
    me.querySelectorAll("[data-equip-uid]").forEach((el) => {
      el.onclick = (ev) => {
        ev.stopPropagation();
        const card = findHumanCard(Number(el.dataset.equipUid));
        if (card) inspectCard(card);
      };
    });
    wireTileChips(me);
    attachLongPress(me, () => inspectPlayer(hs));
    me.onclick = () => seatClick(hs, me);
  } else {
    const role = (S.setup && S.setup.humanRole) || "Unknown";
    me.innerHTML = emptySeatHTML(role, "You");
    me.onclick = null;
  }
  applyDamageJerk();
}
function seatClick(seat, el) {
  if (wasLongPress(el)) return;
  const pending = S.pending;
  if (pending && pending.kind === "playAction" && pending.selectedAction &&
      pending.selectedAction.selectCardsFirst) {
    const needs = actionCardNeeds(pending.selectedAction);
    if (needs && pending.selectedCards.length < needs.min) {
      S.promptOverride = "Select cards first, then choose a target.";
      renderPrompt();
      return;
    }
  }
  const ts = targetSelection();
  if (ts) {
    const p = S.pending;
    if (!ts.legal.has(seat) && !ts.chosen.has(seat)) {
      S.promptOverride = playerName(seat) + " is not a legal target.";
      renderPrompt();
      return;
    }
    S.promptOverride = null;
    if (p.kind === "chooseTarget" || p.kind === "forcedAttack" ||
        p.kind === "cardAndTarget") {
      // Single-select replacement; tapping the chosen general
      // again clears it in the collapsed card-and-target prompt.
      p.selectedTarget = p.selectedTarget === seat &&
          p.kind === "cardAndTarget" ? null : seat;
    } else if (p.kind === "chooseTargets") {
      toggleFifoSelection(p.selectedTargets, seat, ts.max);
    } else if (p.kind === "bewilderBorrowedSword") {
      const [holderSeat, victimSeat] = p.selectedTargets;
      if (seat === holderSeat) p.selectedTargets = [];
      else if (seat === victimSeat) p.selectedTargets = [holderSeat];
      else if (holderSeat === undefined) p.selectedTargets = [seat];
      else p.selectedTargets = [holderSeat, seat];
    } else if (isBorrowedSwordAction(p.selectedAction)) {
      const [holderSeat, victimSeat] = p.selectedTargets;
      if (seat === holderSeat) {
        // Deselecting the holder clears the victim with it, back
        // to stage one. The card never leaves the hand.
        p.selectedTargets = [];
      } else if (seat === victimSeat) {
        p.selectedTargets = [holderSeat];
      } else if (holderSeat === undefined) {
        p.selectedTargets = [seat];
      } else {
        // A fresh victim replaces the old one.
        p.selectedTargets = [holderSeat, seat];
      }
    } else {
      toggleFifoSelection(p.selectedTargets, seat, ts.max);
    }
    render();
    return;
  }
  inspectPlayer(seat);
}
function renderCenter() {
  const game = S.game;
  $("deckcount").innerHTML = '<span class="deckback">WTK</span><span class="decknum">' +
    (game && game.deck ? game.deck.length : (S.gameExpansion || S.expansion ? 160 : 108)) + "</span>";
  const discard = game && game.discardPile ? game.discardPile : [];
  const top = discard[discard.length - 1];
  // An undoubted Bewilder Reforge stays face down in the pile;
  // its identity never renders here.
  $("discardtop").innerHTML = top
    ? (top.faceDownDiscard ? "Face down"
      : esc(top.name) + "<br>" +
        esc(suitSymbol(top) + " " + rankLabel(top.rank)))
    : "None";
  // The pile box is a container; shrink long names such as
  // Starvation to one line inside it.
  $("discardtop").style.fontSize = top && !top.faceDownDiscard
    ? "min(10.5px," + (150 / Math.max(1, ...top.name.split(/\s+/)
      .map((word) => word.length))).toFixed(1) + "cqw)"
    : "";
  $("discardtop").title = discard.length + " cards in the discard pile";
  const played = $("played");
  const stack = S.centerStack.filter((entry) => entry.card);
  played.dataset.count = stack.length;
  const entryHTML = (entry, i, inStackGroup) => {
    const asText = entry.asName && entry.asName !== entry.card.name
      ? " as " + entry.asName : "";
    const label = entry.kind === "judgement"
      ? playerName(entry.bySeat) + " judgement"
      : playerName(entry.bySeat) + asText;
    if (entry.faceDown) {
      return '<div class="center-slot kind-' + esc(entry.kind || "response") + '" data-center-key="' + entry.key +
        '" style="z-index:' + (i + 1) +
        (entry.landed ? "" : ";visibility:hidden") + '">' +
        '<div class="showcard noanim facedowncard">' +
        '<span class="cardback facedownback">WTK</span>' +
        '<span class="facedownname">' + esc(entry.asName || "") +
        "</span></div>" +
        (inStackGroup ? "" :
          '<div class="playedby" title="' + esc(label) + '">' +
          esc(label) + "</div>") + "</div>";
    }
    return '<div class="center-slot kind-' + esc(entry.kind || "response") +
      (entry.stacked ? " stacked-cost" : "") +
      (entry.activeStack ? " active-stack-card stack-index-" +
        (entry.stackIndex || 0) : "") +
      '" data-center-key="' + entry.key +
      '" style="z-index:' + (i + 1) +
      (entry.landed ? "" : ";visibility:hidden") + '">' +
      '<div class="showcard noanim' +
      (isRed(entry.card) ? " redsuit" : "") +
      (entry.kind === "resolving" ? " resolving" : "") +
      (entry.kind === "judgement" ? " judgementcard" : "") + '">' +
      cardFaceHTML(entry.card) + "</div>" +
      (inStackGroup ? "" :
        '<div class="playedby" title="' + esc(label) + '">' +
        esc(label) + "</div>") + "</div>";
  };
  const groups = [];
  for (let i = 0; i < stack.length; i++) {
    const entry = stack[i];
    const next = stack[i + 1];
    if (entry.stackGroup && next && next.stackGroup &&
        entry.bySeat === next.bySeat) {
      groups.push([entry, next]);
      i++;
    } else {
      groups.push([entry]);
    }
  }
  played.innerHTML = groups.map((group) => {
    if (group.length === 2) {
      const first = group[0];
      const stackAs = first.asName || group[1].asName;
      const label = playerName(first.bySeat) +
        (stackAs ? " as " + stackAs : "");
      return '<div class="center-slot kind-resolving ' +
        'active-stack-group"><div class="active-stack-stage">' +
        group.map((entry) =>
          entryHTML(entry, stack.indexOf(entry), true)).join("") +
        '</div><div class="playedby active-stack-label" title="' +
        esc(label) + '">' + esc(label) + "</div></div>";
    }
    return entryHTML(group[0], stack.indexOf(group[0]), false);
  }).join("");
}
function renderLog() {
  const lines = (S.game && S.game.logLines) || [];
  const logEl = $("log");
  // Sowing Distrust is public: highlight that line and surface it in
  // the prompt bar so it is seen without opening the log drawer.
  const isSowingLine = (line) => line.includes("(Sowing Distrust)") &&
    (line.includes("chooses") || line.includes("reveals"));
  const sowing = [...lines].reverse().find(isSowingLine);
  if (sowing && sowing !== S.lastSowingLine) {
    S.lastSowingLine = sowing;
    S.publicReveal = { text: sowing.replace(
      /\b(spade|heart|club|diamond)\b/g,
      (suit) => suit.charAt(0).toUpperCase() + suit.slice(1)),
      until: Date.now() + 4500 };
    const token = S.token;
    sleep(4600).then(() => {
      if (token === S.token && S.publicReveal) {
        S.publicReveal = null;
        renderPrompt();
      }
    });
  }
  // Append only new entries. Rebuilding the whole log and forcing
  // scrollTop to the bottom bumped the text while Jason read above.
  // Auto-scroll only when pinned to the bottom; otherwise the reading
  // position stays put and a New entries pill offers the jump.
  const rendered = S.logRendered;
  const entries = (S.game && S.game.logEntries) || null;
  // With absolute indices, the cap shifting old lines out is
  // not stale: rendered entries keep their numbers and new
  // ones append with theirs. Stale only when a new game
  // restarted numbering behind what is already rendered.
  const stale = entries && entries.length
    ? rendered.lastIndex > entries[entries.length - 1].index
    : lines.length < rendered.count ||
      (rendered.count > 0 && lines[0] !== rendered.first);
  // Follow the bottom only when the reader pinned there by
  // hand. Opening the drawer holds the frame it opened on:
  // entries append below without pushing the view up.
  const pinned = S.logPinned && !S.logHold;
  if (stale) {
    logEl.innerHTML = "";
    rendered.count = 0;
    rendered.lastIndex = 0;
    rendered.first = lines.length ? lines[0] : null;
  }
  const freshEntries = entries && entries.length
    ? entries.filter((entry) => entry.index > rendered.lastIndex)
    : null;
  const fresh = freshEntries
    ? freshEntries.map((entry) => entry.text)
    : lines.slice(rendered.count);
  if (fresh.length) {
    const startIndex = rendered.count;
    const isPhaseLine = (line) =>
      /'s (?:Preparation|Judgement|Draw|Play|Discard|Final) phase\.$/
        .test(line) ||
      /^(?:Preparation|Judgement|Draw|Play|Discard|Final) phase\b/
        .test(line) ||
      / ends the turn\.$/.test(line) || /'s turn\.$/.test(line);
    const html = fresh.map((line, i) => {
      const classes = ["logentry"];
      if (isSowingLine(line)) classes.push("public-reveal");
      if (isPhaseLine(line)) classes.push("logphase");
      const number = freshEntries
        ? freshEntries[i].index : startIndex + i + 1;
      return '<div class="' + classes.join(" ") + '">' +
        '<span class="lognumber">' + number +
        '.</span><span class="logtext">' +
        roleColoredText(line) + "</span></div>";
    }).join("");
    logEl.insertAdjacentHTML("beforeend", html);
    rendered.count = lines.length;
    if (freshEntries) {
      rendered.lastIndex =
        freshEntries[freshEntries.length - 1].index;
    }
    if (rendered.first === null && lines.length) rendered.first = lines[0];
  }
  const open = $("logdrawer").classList.contains("open");
  const pill = $("lognew");
  if (open && pinned) {
    logEl.scrollTop = logEl.scrollHeight;
    if (pill) pill.style.display = "none";
  } else if (open && fresh.length && pill) {
    pill.style.display = "block";
  }
}
// Jump to the newest line and freeze that frame. The scroll
// event this triggers is programmatic, so the scroll handler
// must not read it as the reader pinning to the bottom.
function scrollLogToNewest() {
  const logEl = $("log");
  renderLog();
  S.logProgrammaticScroll = true;
  logEl.scrollTop = logEl.scrollHeight;
  S.logHold = true;
  S.logPinned = false;
  $("lognew").style.display = "none";
}
function handCardClass(card) {
  const p = S.pending;
  // No pending decision means it is not the human turn: the
  // hand stays fully opaque and in colour. Grey is only for
  // cards that cannot be played inside a live decision.
  if (!p) return "";
  if (p.kind === "playAction") {
    const action = p.selectedAction;
    if (action) {
      if (card.uid === action.cardUid) return "selected";
      const needs = actionCardNeeds(action);
      if (needs && (!needs.pool || needs.pool.has(card.uid))) {
        return p.selectedCards.includes(card.uid) ? "selected" : "eligible";
      }
      return "unusable";
    }
    if (p.activeGroup) {
      return p.activeGroup.actions.some((a) => a.cardUid === card.uid)
        ? "" : "unusable";
    }
    return p.normalActions.some((a) => a.cardUid === card.uid) ? "" : "unusable";
  }
  if (p.kind === "cardAndTarget") {
    if (!(p.cardUids || []).includes(card.uid)) return "unusable";
    return p.selectedCards.includes(card.uid) ? "selected" : "eligible";
  }
  if (p.kind === "respond") {
    if (p.selectedSpecial === "Serpent Spear"
      || p.selectedSpecial === "Bewilder") {
      const human = humanPlayer();
      if (!(human && (human.hand || [])
          .some((c) => c.uid === card.uid))) return "unusable";
      return p.selected.has(card.uid) ? "selected" : "eligible";
    }
    if (!p.options.some((o) => o.cardUid === card.uid)) return "unusable";
    return p.selected.has(card.uid) ? "selected" : "eligible";
  }
  if (p.kind === "forcedAttack") {
    if (p.selectedSpecial === "Serpent Spear"
      || p.selectedSpecial === "Bewilder") {
      const human = humanPlayer();
      if (p.selectedSpecial === "Bewilder" && !(human
        && (human.hand || []).some((c) => c.uid === card.uid))) {
        return "unusable";
      }
      return p.selected.has(card.uid) ? "selected" : "eligible";
    }
    if (!p.options.some((o) => o.cardUid === card.uid)) return "unusable";
    return p.selected.has(card.uid) ? "selected" : "eligible";
  }
  if (p.kind === "chooseCards" && p.prompt.from === "hand") {
    if (!(p.prompt.cardUids || []).includes(card.uid)) return "unusable";
    return p.selected.has(card.uid) ? "selected" : "eligible";
  }
  return "";
}
function renderHand() {
  const human = humanPlayer();
  const hand = (human && human.hand) || [];
  const wrap = $("hand");
  wrap.innerHTML = "";
  const cards = hand
    .filter((card) => !S.hiddenHandUids.has(card.uid))
    .map((card) => ({ card, equipped: false }));
  // Equipped cards can be legal plays or responses through conversion
  // skills, and skill cost pools can name them (Equilibrium). Show any
  // equipped card the current prompt can use beside the hand.
  const p = S.pending;
  if (p && human) {
    const usableUids = new Set();
    if (p.kind === "playAction") {
      const needs = p.selectedAction
        ? actionCardNeeds(p.selectedAction) : null;
      if (needs && needs.pool) needs.pool.forEach((uid) => usableUids.add(uid));
      const actions = p.activeGroup ? p.activeGroup.actions
        : p.normalActions;
      actions.forEach((a) => { if (a.cardUid) usableUids.add(a.cardUid); });
      if (p.selectedAction && p.selectedAction.cardUid) {
        usableUids.add(p.selectedAction.cardUid);
      }
    } else if (p.kind === "respond" || p.kind === "forcedAttack") {
      p.options.forEach((o) => { if (o.cardUid) usableUids.add(o.cardUid); });
    } else if (p.kind === "chooseCards") {
      (p.prompt.cardUids || []).forEach((uid) => usableUids.add(uid));
    }
    for (const e of equipmentList(human)) {
      if (usableUids.has(e.card.uid) &&
          !hand.some((c) => c.uid === e.card.uid)) {
        cards.push({ card: e.card, equipped: true });
      }
    }
  }
  for (const { card, equipped } of cards) {
    const b = document.createElement("button");
    b.type = "button";
    const cls = handCardClass(card);
    b.className = "card" + (isRed(card) ? " redsuit" : "") + (cls ? " " + cls : "");
    b.dataset.uid = card.uid;
    b.setAttribute("aria-disabled", cls === "unusable" ? "true" : "false");
    b.innerHTML = cardFaceHTML(card) +
      (equipped ? '<span class="equippedtag">Equipped</span>' : "");
    attachLongPress(b, () => inspectCard(card));
    b.onclick = () => onHandCardClick(card, b);
    wrap.appendChild(b);
  }
  layoutHand();
}
// Hand stacking: cards overlap horizontally once they outgrow the
// panel. Spacing auto-adjusts so up to 10 cards fill the panel
// width exactly, right card over left. Beyond 10 the spacing
// stays at the 10-card spacing and the row scrolls sideways.
function handStep(avail, cardW, count, gap, portrait) {
  if (count <= 1) return cardW + gap;
  const natural = cardW * count + gap * (count - 1);
  if (natural <= avail) return cardW + gap;
  if (portrait) {
    // Portrait stacks to 50 percent overlap, then the row
    // scrolls horizontally at that step.
    return Math.max(cardW * 0.5, (avail - cardW) / (count - 1));
  }
  const fit = Math.min(count, 10);
  // Beyond 10, spacing is the 10-card spacing: the fill spacing
  // when 10 cards overflow, otherwise the natural spacing.
  // The 50 percent overlap cap applies in landscape too, so a
  // narrow panel scrolls rather than burying card faces.
  return Math.max(cardW * 0.5,
    Math.min(cardW + gap, (avail - cardW) / (fit - 1)));
}
window.addEventListener("resize", () => layoutHand());
function layoutHand() {
  const wrap = $("hand");
  if (!wrap) return;
  const els = [...wrap.children];
  if (!els.length) return;
  const cardW = els[0].offsetWidth;
  if (!cardW) { requestAnimationFrame(layoutHand); return; }
  const avail = wrap.clientWidth - 4;
  const gap = 9;
  const step = handStep(avail, cardW, els.length, gap, isPortraitLayout());
  els.forEach((el, i) => {
    el.style.marginLeft = i === 0 ? "0px" : (step - cardW) + "px";
    el.style.zIndex = String(i + 1);
  });
}
function renderActions() {
  const wrap = $("skillbtns");
  const previousSkillScroll = wrap.scrollTop || 0;
  wrap.innerHTML = "";
  const human = humanPlayer();
  const general = generalOf(human) || S.myPickedGeneral;
  const p = S.pending;
  const represented = new Set();
  const addButton = (label, state, title, onclick, skillName) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pillbtn skillbtn " + state;
    if (skillName) b.dataset.skillName = skillName;
    b.textContent = label;
    b.title = title || label;
    b.disabled = state === "skill-unusable";
    b.setAttribute("aria-pressed", state === "skill-on" ? "true" : "false");
    if (onclick) b.onclick = onclick;
    wrap.appendChild(b);
    return b;
  };
  const addYuJiSkipNegationToggle = () => {
    if (!general || general.name !== "Yu Ji") return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pillbtn skillbtn yuji-skip-negation " +
      (yuJiSkipNegation ? "skill-on" : "skill-ready");
    b.dataset.skillName = "Bewilder";
    b.textContent = "Skip Negation: " +
      (yuJiSkipNegation ? "On" : "Off");
    b.title = "Skip Negation prompts when you hold no real " +
      "Negation. Remembered across games.";
    b.setAttribute("aria-pressed",
      yuJiSkipNegation ? "true" : "false");
    b.onclick = () => {
      setYuJiSkipNegation(!yuJiSkipNegation);
      render();
    };
    wrap.appendChild(b);
  };
  if (p && p.kind === "playAction") {
    for (const group of p.convGroups) {
      represented.add(group.skillName);
      addButton(group.label,
        p.activeGroup === group ? "skill-on" : "skill-ready",
        group.actions[0] ? actionLabel(group.actions[0]) : group.label,
        () => {
          p.activeGroup = p.activeGroup === group ? null : group;
          p.selectedAction = null;
          p.selectedTargets = [];
          p.selectedCards = [];
          p.variantActions = null;
          S.promptOverride = null;
          render();
        }, group.skillName);
    }
    for (const action of p.skillActions) {
      represented.add(action.skillName);
      addButton(action.skillName || actionLabel(action),
        p.selectedAction === action ? "skill-on" : "skill-ready",
        actionLabel(action),
        () => {
          p.activeGroup = null;
          if (action.skillName === "Equilibrium" &&
              p.selectedAction !== action) {
            openEquilibriumPopup(action);
            return;
          }
          if (p.selectedAction === action) {
            p.selectedAction = null;
            p.selectedTargets = [];
            p.selectedCards = [];
          } else {
            selectPlayAction(action);
            return;
          }
          S.promptOverride = null;
          render();
        }, action.skillName);
      if (action.skillName === "Bewilder") {
        addYuJiSkipNegationToggle();
      }
    }
  }
  // Serpent Spear keeps a fixed dock home while equipped, so
  // it can be pressed outside the human turn: arm it, select
  // 2 hand cards, Confirm as an Attack.
  const serpentEquipped = human && human.equipment &&
    human.equipment.weapon &&
    human.equipment.weapon.name === "Serpent Spear";
  if (serpentEquipped && !represented.has("Serpent Spear")) {
    represented.add("Serpent Spear");
    const respondSerpent = p && p.kind === "respond" &&
      (p.options || []).some((o) => o.asName === "Serpent Spear");
    const forcedSerpent = p && p.kind === "forcedAttack" &&
      (p.options || []).some((o) => o.asName === "Serpent Spear");
    const armed = p && (p.kind === "respond" ||
      p.kind === "forcedAttack") &&
      p.selectedSpecial === "Serpent Spear";
    const usable = respondSerpent || forcedSerpent;
    addButton("Serpent Spear",
      armed ? "skill-on" : usable ? "skill-ready" : "skill-unusable",
      usable
        ? "Discard 2 hand cards as an Attack (Serpent Spear)"
        : "Serpent Spear cannot be used right now.",
      usable ? () => {
        if (p.kind === "respond") {
          toggleRespondSelection(p, "special:Serpent Spear");
        } else {
          p.selectedSpecial = armed ? null : "Serpent Spear";
          p.selected = new Set();
        }
        S.promptOverride = null;
        render();
      } : null, "Serpent Spear");
  }
  // Influencing keeps a fixed dock home for Liu Bei. During
  // Total Chaos it lights as an optional skill button: click
  // to arm asking Shu helpers, forget it and play like any
  // other player. It never fires on its own.
  let influencingHandled = false;
  if (general && (general.skills || []).some(
      (sk) => sk.name === "Influencing")) {
    influencingHandled = true;
    const forced = p && p.kind === "forcedAttack";
    const canAsk = forced && p.prompt.canAskHelpers;
    addButton("Influencing",
      canAsk
        ? (p.selectedSpecial === "Influencing"
          ? "skill-on" : "skill-ready")
        : "skill-unusable",
      canAsk
        ? "Ask Shu players to Attack for you (Influencing)"
        : "Influencing cannot be used right now.",
      canAsk ? () => {
        p.selectedSpecial = p.selectedSpecial === "Influencing"
          ? null : "Influencing";
        p.selected = new Set();
        S.promptOverride = null;
        render();
      } : null, "Influencing");
  }
  // Bewilder keeps a fixed dock home for Yu Ji. Whenever the
  // current response window offers a declaration, rescue
  // included, the dock button lights and arms it; the prompt
  // button does the same. Otherwise it rests unusable.
  if (general && (general.skills || []).some(
      (sk) => sk.name === "Bewilder")
    && !represented.has("Bewilder")) {
    represented.add("Bewilder");
    const bewilderOption = p && (p.kind === "respond"
      || p.kind === "forcedAttack")
      ? (p.options || []).find((o) => o.asName === "Bewilder")
      : null;
    const armed = !!bewilderOption
      && p.selectedSpecial === "Bewilder";
    addButton("Bewilder",
      armed ? "skill-on" : bewilderOption
        ? "skill-ready" : "skill-unusable",
      bewilderOption
        ? (bewilderOption.label
          || "Declare a hand card face down (Bewilder)")
        : "Bewilder cannot be used right now.",
      bewilderOption ? () => {
        if (p.kind === "respond") {
          toggleRespondSelection(p, "special:Bewilder");
        } else if (armed) {
          p.selectedSpecial = null;
          p.selected = new Set();
        } else {
          p.selectedSpecial = "Bewilder";
          p.selected = new Set();
        }
        S.promptOverride = null;
        render();
      } : null, "Bewilder");
    addYuJiSkipNegationToggle();
  }
  if (general) {
    for (const skill of general.skills || []) {
      if (skill.name === "Influencing" && influencingHandled) continue;
      if (!PLAY_SKILLS.includes(skill.name) ||
          represented.has(skill.name)) continue;
      // Monarch skills are used by other players, and two skill
      // names are shared with passive or draw-phase skills.
      if (skill.name === "Yellow Sky" || skill.name === "Hegemony") {
        continue;
      }
      if (skill.name === "Assault" && general.name !== "Dian Wei") {
        continue;
      }
      if (skill.name === "Lust" && general.name !== "Diao Chan") {
        continue;
      }
      const used = skill.limited && human && human.limitedUsed &&
        human.limitedUsed[skill.name];
      addButton(skill.name, "skill-unusable",
        skill.name + (used ? " has been used (limited)."
          : " cannot be used right now."), null, skill.name);
      if (skill.name === "Bewilder") addYuJiSkipNegationToggle();
    }
  }
  if (general && general.name === "Yu Ji" &&
      !wrap.querySelector(".yuji-skip-negation")) {
    addYuJiSkipNegationToggle();
  }
  // Later acquired active skills append below the printed
  // skills, in acquisition order. Other buttons keep their
  // existing relative order, including the Yu Ji toggle
  // directly after Bewilder.
  const gainedSkills = (human && human.gainedSkills) || [];
  [...wrap.children]
    .map((button, index) => ({ button, index,
      acquired: gainedSkills.indexOf(button.dataset.skillName) }))
    .sort((a, b) =>
      (a.acquired < 0 ? 0 : 1) - (b.acquired < 0 ? 0 : 1)
      || (a.acquired < 0 ? 0 : a.acquired)
        - (b.acquired < 0 ? 0 : b.acquired)
      || a.index - b.index)
    .forEach(({ button }) => wrap.appendChild(button));
  wrap.scrollTop = previousSkillScroll;
  $("endbtn").disabled = !(p && p.kind === "playAction" &&
    !promptYieldsEndTurn(p));
}
function makePromptButton(label, primary, disabled, onclick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "pillbtn " + (primary ? "primary" : "glass");
  b.textContent = label;
  b.disabled = !!disabled;
  b.onclick = onclick;
  return b;
}
// Spells whose Negation window opens once per target. An engine prompt may
// also flag this directly with multiTarget, which wins over the name list.
const MULTI_TARGET_SPELLS = new Set(["Raining Arrows", "Barbarian Invasion",
  "Peach Garden", "Bumper Harvest"]);
function isMultiTargetNegation(prompt) {
  if (!prompt || prompt.need !== "Negation") return false;
  if (prompt.multiTarget || prompt.isMultiTarget ||
      prompt.multiTargetSpell) return true;
  return MULTI_TARGET_SPELLS.has(prompt.cardName);
}
function negationSkipAnswer() {
  return { cardUids: [], skipRound: true, optionId: "skipRound" };
}
function negationSkipMatches(prompt) {
  const skip = S.negationSkip;
  if (!skip || !isMultiTargetNegation(prompt)) return false;
  if (skip.cardName !== prompt.cardName ||
      skip.sourceSeat !== (prompt.sourceSeat ?? null)) return false;
  const game = S.game;
  return !game || (skip.turnCount === game.turnCount &&
    skip.currentSeat === game.currentSeat);
}
function toggleRespondSelection(p, key) {
  const count = p.prompt.count || 1;
  if (key === "special:Bewilder") {
    // Pressing Bewilder arms the declaration: select one hand
    // card face down, Confirm, then declare the needed name.
    // Pressing again disarms and clears the card selection.
    if (p.selectedSpecial === "Bewilder") {
      p.selectedSpecial = null;
      p.selected = new Set();
    } else {
      p.selectedSpecial = "Bewilder";
      p.selected = new Set();
    }
    return;
  }
  if (p.selectedSpecial === "Bewilder" &&
      !String(key).startsWith("special:")) {
    toggleFifoSelection(p.selected, key, 1);
    return;
  }
  if (key === "special:Serpent Spear") {
    // Pressing Serpent Spear outside the turn arms it: select
    // 2 hand cards, Confirm as an Attack. Pressing again
    // disarms and clears the cost selection.
    if (p.selectedSpecial === "Serpent Spear") {
      p.selectedSpecial = null;
      p.selected = new Set();
    } else {
      p.selectedSpecial = "Serpent Spear";
      p.selected = new Set();
    }
    return;
  }
  if (p.selectedSpecial === "Serpent Spear" &&
      !String(key).startsWith("special:")) {
    toggleFifoSelection(p.selected, key, 2);
    return;
  }
  if (String(key).startsWith("special:")) {
    p.selectedSpecial = null;
    for (const existing of [...p.selected]) {
      if (String(existing).startsWith("special:")) {
        p.selected.delete(existing);
      }
    }
    toggleFifoSelection(p.selected, key, count);
    return;
  }
  toggleFifoSelection(p.selected, key, count);
}
function respondConfirmReady(p) {
  if (p.selectedSpecial === "Serpent Spear") {
    return p.selected.size === 2;
  }
  if (p.selectedSpecial === "Bewilder") {
    return p.selected.size === 1;
  }
  const count = p.prompt.count || 1;
  const min = p.prompt.minCount !== undefined && p.prompt.minCount !== null
    ? p.prompt.minCount : (p.prompt.need === "Peach" ? 1 : count);
  const max = p.prompt.maxCount !== undefined && p.prompt.maxCount !== null
    ? p.prompt.maxCount : count;
  return p.selected.size >= min && p.selected.size <= max;
}
function respondAnswer(p, namedCard) {
  if (p.selectedSpecial === "Bewilder") {
    const option = (p.options || []).find(
      (o) => o.asName === "Bewilder");
    const names = (option && option.namedCardOptions) ||
      [option && option.namedCard || p.prompt.need];
    return { cardUids: [...p.selected], asName: "Bewilder",
      namedCard: namedCard || names[0] };
  }
  if (p.selectedSpecial === "Serpent Spear") {
    const cardUids = [...p.selected];
    // Collapsed answer for the current engine; the stored
    // selection also answers a legacy follow-up card prompt.
    S.skillSelection = { skillName: "Serpent Spear", cardUids,
      targets: [] };
    return { cardUids, asName: "Serpent Spear" };
  }
  const cardUids = [];
  let asName = null;
  for (const key of p.selected) {
    if (String(key).startsWith("special:")) {
      cardUids.push(null);
      asName = String(key).slice("special:".length);
    } else {
      cardUids.push(key);
    }
  }
  const answer = { cardUids };
  if (asName) answer.asName = asName;
  else if (p.selectedSpecial === "Fire Attack"
      && cardUids.some((uid) => (p.options || []).some(
        (o) => o.cardUid === uid && o.featheredFan))) {
    answer.asName = "Fire Attack";
  }
  return answer;
}
// End Turn greys out (but stays visible) while a prompt
// needs the space: a
// selection in progress (Lust, Benevolence, a card being aimed)
// or any non-Play prompt. The base Play Phase always carries
// Cancel and Confirm buttons, so keying the yield on buttons
// existing hid End Turn for the whole Play Phase and stranded
// the human with no way to end the turn. That was the v1.25
// regression; this predicate is the single definition.
function promptYieldsEndTurn(p) {
  if (!p) return false;
  if (p.kind !== "playAction") return true;
  return !!(p.selectedAction || p.activeGroup || p.variantActions);
}
// Feathered Fan twin of a selected Attack action: the same
// physical card as plain Attack and as Fire Attack. The Attack
// prompt carries a clear yes or no toggle for every Attack
// use, so conversion never hides in the skill dock alone.
function featheredFanTwin(p, action) {
  if (!p || !action || !action.cardUid) return null;
  if (action.asName !== "Attack" && action.asName !== "Fire Attack") {
    return null;
  }
  const all = [...(p.normalActions || []),
    ...(p.skillActions || []),
    ...(p.convGroups || []).flatMap((g) => g.actions || [])];
  const twin = all.find((a) => a !== action
    && a.cardUid === action.cardUid
    && ((action.asName === "Attack" && a.asName === "Fire Attack"
        && (a.viaSkill === "Feathered Fan"
          || a.skillName === "Feathered Fan"))
      || (action.asName === "Fire Attack" && a.asName === "Attack"
        && (action.viaSkill === "Feathered Fan"
          || action.skillName === "Feathered Fan"))));
  return twin || null;
}
function renderPrompt() {
  const textEl = $("prompt");
  const btns = $("promptbtns");
  btns.innerHTML = "";
  const p = S.pending;
  let text = null;
  if (p && p.kind === "playAction") {
    if (p.variantActions) {
      text = "Choose how to use this card.";
      for (const action of p.variantActions) {
        btns.appendChild(makePromptButton(actionLabel(action), false, false,
          () => selectPlayAction(action)));
      }
    } else if (p.selectedAction) {
      const action = p.selectedAction;
      const parts = ["<b>" + esc(actionLabel(action)) + "</b>"];
      if (action.hint) parts.push(esc(action.hint));
      const needs = actionCardNeeds(action);
      if (needs) {
        if (action.hint) {
          parts.push("(" + p.selectedCards.length + " selected)");
        } else {
          const poolText = action.skillName === "Benevolence"
            ? " hand card" : action.skillName === "Equilibrium"
              ? " card from hand or Equipment Zone" : " card";
          parts.push("Select " + (needs.min === needs.max
            ? needs.min : needs.min + " to " + needs.max) +
            poolText + (needs.max === 1 ? "" : "s") +
            " (" + p.selectedCards.length + " selected).");
        }
      }
      const t = actionTargets(action);
      if (t) {
        if (isBorrowedSwordAction(action)) {
          const [holderSeat, victimSeat] = p.selectedTargets;
          if (holderSeat === undefined) {
            parts.push("Choose a general holding a weapon.");
          } else if (victimSeat === undefined) {
            parts.push("Holder: " + playerName(holderSeat) +
              ". Choose whom " + playerName(holderSeat) +
              " must Attack, in range. Cancel returns the card.");
          } else {
            parts.push(playerName(holderSeat) + " must Attack " +
              playerName(victimSeat) + ". Confirm plays Borrowed " +
              "Sword. Cancel returns the card.");
          }
        } else if (action.skillName === "Lust") {
          parts.push(p.selectedTargets.length
            ? "Targets in order: " + p.selectedTargets.map((seat, i) =>
              (i + 1) + " " + playerName(seat) +
              (i === 0 ? " (initiator)" : " (plays Attack first)")).join(", ") + "."
            : "Choose 2 male targets in order. First initiates the Duel, " +
              "second plays Attack first.");
        } else if (action.asName === "Iron Chains") {
          parts.push(p.selectedTargets.length
            ? "Targets in order: " + p.selectedTargets.map((seat, i) => {
                const q = playerAt(seat);
                return (i + 1) + " " + playerName(seat) + " (" +
                  (q && q.chained ? "unlink" : "link") + ")";
              }).join(", ") + ". Confirm to resolve counterclockwise. " +
              "Deselect all and Confirm alone to Reforge."
            : "Select up to two generals, or Confirm alone to Reforge.");
        } else if (action.skillName === "Bewilder") {
          parts.push(p.selectedCards.length
            ? "Card selected face down. Confirm, then declare a " +
              "card name from the popup."
            : "Select a hand card to play face down, then Confirm.");
        } else if (action.skillName === "Yellow Sky") {
          parts.push("Select a Dodge or Lightning to give to the " +
            "Monarch, then Confirm.");
        } else if (action.skillName === "Hegemony") {
          parts.push("Confirm to Points Duel the Monarch. You " +
            "choose your card next.");
        } else if (action.skillName === "Benevolence") {
          if (p.selectedTargets.length) {
            parts.push("Gift to: " +
              p.selectedTargets.map(playerName).join(", ") + ".");
          } else if (!action.hint) {
            parts.push("Then choose one player to gift them to.");
          }
        } else if (p.selectedTargets.length) {
          parts.push("Target: " +
            p.selectedTargets.map(playerName).join(", ") + ".");
        } else if (!action.hint) {
          parts.push("Choose " + (t.min === t.max ? t.min : t.min + " to " + t.max) +
            " target" + (t.max === 1 ? "" : "s") + ".");
        }
      } else if (action.skillName === "Equilibrium" && !action.hint) {
        parts.push("Confirm discards them and draws the same number.");
      }
      if (action.skillName === "Association"
          && p.selectedTargets.length === 2) {
        const a = playerAt(p.selectedTargets[0]);
        const b = playerAt(p.selectedTargets[1]);
        const human = humanPlayer();
        if (a && b && human) {
          const diff = Math.abs((a.hand || []).length
            - (b.hand || []).length);
          parts.push(diff > (human.hand || []).length
            ? "Difference is " + diff + ". You hold "
              + (human.hand || []).length
              + " hand cards and cannot pay it. Choose another pair."
            : "Discard " + diff + " card" + (diff === 1 ? "" : "s")
              + " to exchange their hands (" + p.selectedCards.length
              + " selected).");
        }
      }
      const fanTwin = featheredFanTwin(p, action);
      if (fanTwin) {
        parts.push("Feathered Fan: convert to Fire Attack? "
          + (action.asName === "Fire Attack" ? "Yes." : "No."));
      }
      text = parts.join(" · ");
    } else if (p.activeGroup) {
      text = "<b>" + esc(p.activeGroup.label) + "</b> · Select a card to play as " +
        esc(p.activeGroup.asName) + ".";
    } else {
      text = "Your <b>Play Phase</b>. Select a card.";
    }
    const fanTwinBtn = p.selectedAction
      ? featheredFanTwin(p, p.selectedAction) : null;
    if (fanTwinBtn) {
      const on = p.selectedAction.asName === "Fire Attack";
      const fanBtn = makePromptButton(
        "Feathered Fan: Fire Attack? " + (on ? "Yes" : "No"),
        false, false, () => {
          const targets = [...p.selectedTargets];
          p.selectedAction = fanTwinBtn;
          p.selectedTargets = targets;
          S.promptOverride = null;
          render();
        });
      fanBtn.classList.add("skillbtn", on ? "skill-on" : "skill-ready");
      fanBtn.setAttribute("aria-pressed", on ? "true" : "false");
      btns.appendChild(fanBtn);
    }
    btns.appendChild(makePromptButton("Confirm", true,
      !playConfirmReady(p), confirmPlaySelection));
    btns.appendChild(makePromptButton("Cancel", false,
      !(p.selectedAction || p.activeGroup || p.variantActions), cancelPlaySelection));
  } else if (p && p.kind === "forcedAttack") {
    const nearest = p.prompt.nearestSeats || p.prompt.targetSeats ||
      p.prompt.victimSeats || [];
    text = "<b>Total Chaos</b> · Select an Attack and a nearest " +
      "general (" + nearest.map(playerName).join(" or ") +
      "), then Confirm. Decline to lose 1 HP." +
      (p.selectedTarget !== null && p.selectedTarget !== undefined
        ? " Target: " + esc(playerName(p.selectedTarget)) + "." : "");
    for (const option of p.options.filter((o) =>
        (o.cardUid === null || o.cardUid === undefined)
        && o.asName !== "Influencing")) {
      const label = option.label || option.asName;
      const b = makePromptButton(label, false, false, () => {
        p.selectedSpecial = p.selectedSpecial === option.asName
          ? null : option.asName;
        p.selected = new Set();
        S.promptOverride = null;
        render();
      });
      b.classList.add("skillbtn",
        p.selectedSpecial === option.asName
          ? "skill-on" : "skill-ready");
      b.setAttribute("aria-pressed",
        p.selectedSpecial === option.asName ? "true" : "false");
      btns.appendChild(b);
    }
    if (p.options.some((o) => o.featheredFan)) {
      // Clear yes or no toggle in the Attack prompt itself,
      // armed before or after picking the Attack card.
      const fanOn = p.selectedSpecial === "Fire Attack";
      const fanBtn = makePromptButton(
        "Feathered Fan: Fire Attack? " + (fanOn ? "Yes" : "No"),
        false, false, () => {
          p.selectedSpecial = fanOn ? null : "Fire Attack";
          S.promptOverride = null;
          render();
        });
      fanBtn.classList.add("skillbtn",
        fanOn ? "skill-on" : "skill-ready");
      fanBtn.setAttribute("aria-pressed", fanOn ? "true" : "false");
      btns.appendChild(fanBtn);
    }
    const ready = p.selectedTarget !== null &&
      p.selectedTarget !== undefined &&
      (p.selectedSpecial === "Influencing" ||
        (p.selectedSpecial === "Serpent Spear"
          ? p.selected.size === 2 : p.selected.size === 1));
    btns.appendChild(makePromptButton("Confirm", true, !ready,
      () => finishPending({
        cardUids: [...p.selected],
        target: p.selectedTarget,
        targets: [p.selectedTarget],
        victimSeat: p.selectedTarget,
        asName: p.selectedSpecial || undefined,
      })));
    btns.appendChild(makePromptButton("Decline", false, false,
      () => finishPending({ decline: true, cardUids: [] })));
  } else if (p && p.kind === "cardAndTarget") {
    text = "<b>" + esc(p.prompt.skillName || "Skill") + "</b> · " +
      esc(p.prompt.promptText || p.prompt.title ||
        "Discard a Heart card and choose who takes this damage.") +
      " Select a card and a general, then Confirm." +
      (p.selectedCards.length ? " Card selected." : "") +
      (p.selectedTarget !== null && p.selectedTarget !== undefined
        ? " Target: " + esc(playerName(p.selectedTarget)) + "." : "");
    btns.appendChild(makePromptButton("Confirm", true,
      !(p.selectedCards.length === 1 &&
        p.selectedTarget !== null && p.selectedTarget !== undefined),
      () => {
        if (p.legacy) {
          S.skillSelection = { skillName: p.prompt.skillName,
            cardUids: [...p.selectedCards],
            targets: [p.selectedTarget] };
          finishPending({ cardUids: [...p.selectedCards] });
        } else {
          finishPending({ cardUids: [...p.selectedCards],
            target: p.selectedTarget, targets: [p.selectedTarget] });
        }
      }));
    btns.appendChild(makePromptButton("Decline", false, false,
      () => finishPending({ decline: true, cardUids: [] })));
  } else if (p && p.kind === "bewilderBorrowedSword") {
    const [holderSeat, victimSeat] = p.selectedTargets;
    text = "<b>Bewilder Borrowed Sword</b> · " +
      (holderSeat === undefined
        ? "Choose a weapon holder, then whom they must Attack."
        : victimSeat === undefined
          ? "Holder: " + esc(playerName(holderSeat)) +
            ". Choose whom they must Attack, in range."
          : esc(playerName(holderSeat)) + " must Attack " +
            esc(playerName(victimSeat)) +
            ". Confirm declares Borrowed Sword.") +
      " Cancel spends nothing.";
    btns.appendChild(makePromptButton("Confirm", true,
      p.selectedTargets.length !== 2,
      () => {
        if (p.legacy) {
          S.skillSelection = { skillName: "Bewilder Borrowed Sword",
            cardUids: [], targets: [...p.selectedTargets] };
          finishPending({ target: p.selectedTargets[0] });
        } else {
          finishPending({ targets: [...p.selectedTargets],
            target: p.selectedTargets[0],
            victimSeat: p.selectedTargets[1] });
        }
      }));
    btns.appendChild(makePromptButton("Cancel", false, false,
      () => finishPending({ decline: true, cancel: true,
        targets: [] })));
  } else if (p && p.kind === "respond") {
    const count = p.prompt.count || 1;
    text = p.selectedSpecial === "Serpent Spear"
      ? "<b>Serpent Spear</b> · Select 2 hand cards (" +
        p.selected.size + "/2 selected), then Confirm as an Attack" +
        (p.prompt.need === "Dodge"
          ? ", converted to a Dodge through Braveheart." : ".")
      : p.selectedSpecial === "Bewilder"
        ? "<b>Bewilder</b> · Select a hand card to play face " +
          "down (" + p.selected.size + "/1 selected), then " +
          "Confirm and declare " +
          (((p.options.find((o) => o.asName === "Bewilder") || {})
            .namedCardOptions || [p.prompt.need]).join(" or ")) + "."
        : esc(respondText(p.prompt)) +
        (count > 1 ? " (" + p.selected.size + "/" + count +
          " selected)" : "");
    // Special responses with no card of their own, such as Eight
    // Trigrams Formation and Serpent Spear. A click only selects.
    // Confirm plays the selection, for every response kind.
    for (const option of p.options.filter((o) =>
        o.cardUid === null || o.cardUid === undefined)) {
      const key = "special:" + (option.asName || option.label || "special");
      const label = option.label || option.asName ||
        "Eight Trigrams Formation";
      const b = makePromptButton(label, false, false, () => {
        toggleRespondSelection(p, key);
        S.promptOverride = null;
        render();
      });
      const specialOn = option.asName === "Serpent Spear"
        || option.asName === "Bewilder"
        ? p.selectedSpecial === option.asName : p.selected.has(key);
      b.classList.add("skillbtn",
        specialOn ? "skill-on" : "skill-ready");
      b.setAttribute("aria-pressed", specialOn ? "true" : "false");
      btns.appendChild(b);
    }
    if (p.options.some((o) => o.featheredFan)) {
      // Clear yes or no toggle in the Attack prompt itself,
      // armed before or after picking the Attack card.
      const fanOn = p.selectedSpecial === "Fire Attack";
      const fanBtn = makePromptButton(
        "Feathered Fan: Fire Attack? " + (fanOn ? "Yes" : "No"),
        false, false, () => {
          p.selectedSpecial = fanOn ? null : "Fire Attack";
          S.promptOverride = null;
          render();
        });
      fanBtn.classList.add("skillbtn",
        fanOn ? "skill-on" : "skill-ready");
      fanBtn.setAttribute("aria-pressed", fanOn ? "true" : "false");
      btns.appendChild(fanBtn);
    }
    btns.appendChild(makePromptButton("Confirm", true,
      !respondConfirmReady(p),
      () => {
        // Rescue declarations go through the name popup, so
        // Peach and Wine stay distinct legal declarations.
        // Fixed-name responses declare directly.
        if (p.selectedSpecial === "Bewilder"
          && p.prompt.need === "Peach") {
          renderBewilderResponseModal(p);
          return;
        }
        finishPending(respondAnswer(p));
      }));
    if (p.prompt.allowSkipRound !== false &&
        (p.prompt.allowSkipRound || isMultiTargetNegation(p.prompt)) &&
        p.prompt.targetSeat !== undefined && p.prompt.targetSeat !== null &&
        p.prompt.targetSeat !== humanSeat()) {
      const skipBtn = makePromptButton(
        "Skip Negation for " + (p.prompt.cardName || "this Spell"),
        false, false, () => {
        S.negationSkip = {
          cardName: p.prompt.cardName,
          sourceSeat: p.prompt.sourceSeat ?? null,
          turnCount: S.game ? S.game.turnCount : null,
          currentSeat: S.game ? S.game.currentSeat : null,
        };
        finishPending(negationSkipAnswer());
      });
      skipBtn.classList.add("skipbtn");
      skipBtn.title = "No more Negation prompts for other players. " +
        "You will still be asked when the effect reaches you.";
      btns.appendChild(skipBtn);
    }
    btns.appendChild(makePromptButton("Decline", false, false,
      () => finishPending({ cardUids: [] })));
  } else if (p && p.kind === "chooseCards" && p.prompt.from === "hand") {
    const { min, max } = p.prompt;
    text = /Points Duel/.test(p.prompt.title || "")
      ? "<b>Points Duel</b> · " + esc(p.prompt.title) +
        ". Select a hand card, then Confirm. Higher rank wins."
      : "<b>" + esc(p.prompt.title || "Choose cards") + "</b> · Select " +
      (min === max ? min : min + " to " + max) + " card" + (max === 1 ? "" : "s") +
      " (" + p.selected.size + " selected).";
    btns.appendChild(makePromptButton("Confirm", true,
      p.selected.size < min || p.selected.size > max,
      () => finishPending({ cardUids: [...p.selected] })));
    if (p.prompt.allowDecline) {
      btns.appendChild(makePromptButton("Decline", false, false,
        () => finishPending({ decline: true, cardUids: [] })));
    } else if (p.prompt.allowCancel) {
      btns.appendChild(makePromptButton("Cancel", false, false,
        () => finishPending({ cancel: true, cardUids: [] })));
    }
  } else if (p && p.kind === "chooseTargets") {
    text = "<b>" + esc(p.prompt.title || "Choose targets") + "</b>" +
      (p.selectedTargets.length
        ? " · Targets in order: " + p.selectedTargets
          .map((seat, i) => (i + 1) + " " + playerName(seat))
          .join(", ") + "."
        : "");
    btns.appendChild(makePromptButton("Confirm", true,
      p.selectedTargets.length < (p.prompt.min || 1) ||
        p.selectedTargets.length > (p.prompt.max || 2),
      () => finishPending({ targets: [...p.selectedTargets] })));
    btns.appendChild(makePromptButton("Cancel", false, false,
      () => finishPending({ cancel: true, targets: [] })));
  } else if (p && p.kind === "chooseTarget") {
    text = "<b>" + esc(p.prompt.title || "Choose a target") + "</b>" +
      (p.selectedTarget !== null
        ? " · Target: " + esc(playerName(p.selectedTarget)) + "." : "");
    btns.appendChild(makePromptButton("Confirm", true,
      p.selectedTarget === null,
      () => finishPending({ target: p.selectedTarget })));
    if (p.prompt.allowDecline) {
      btns.appendChild(makePromptButton("Decline", false, false,
        () => finishPending({ decline: true })));
    }
  } else if (p && p.kind === "chooseOption" &&
      /bumper harvest/i.test(p.prompt.title || "")) {
    text = "<b>Bumper Harvest</b> · Select a card, then Confirm.";
  } else if (p) {
    text = esc(p.prompt.title || p.prompt.skillName || "Choose.");
  } else if (S.publicReveal && Date.now() < S.publicReveal.until) {
    text = esc(S.publicReveal.text);
  } else if (S.setupActive) {
    text = "Game setup.";
  } else if (S.game && S.game.winner) {
    text = "Game Over.";
  } else if (aiTakeover && S.game && !S.setupActive) {
    text = "AI Takeover is playing.";
  } else if (S.game && S.game.currentSeat === humanSeat()) {
    text = "Your turn.";
  } else if (S.game) {
    // Thinking text lives under the thinking general's tile.
    text = "";
  } else {
    text = "Welcome to Sanguosha.";
  }
  textEl.innerHTML = colorizeRoleNamesInHTML(
    S.promptOverride ? esc(S.promptOverride) : text);
  document.body.classList.toggle("prompt-active",
    btns.children.length > 0 && promptYieldsEndTurn(p));
  const bar = $("promptbar");
  if (bar) {
    bar.style.visibility = (!S.setupActive &&
      (S.promptOverride || text || btns.children.length))
      ? "visible" : "hidden";
    // Measured prompt height offsets the centre row, so a
    // grown prompt never covers public cards in either
    // orientation. CSS reads --prompt-actual-h for #center.
    const h = bar.offsetHeight || 0;
    if (h && document.documentElement && document.documentElement.style) {
      document.documentElement.style.setProperty(
        "--prompt-actual-h", h + "px");
    }
  }
}
function generalName(seat) {
  const p = playerAt(seat);
  if (!p) return "A player";
  return playerDisplayName(p) || "A player";
}
function respondText(prompt) {
  if (prompt.cardName === "Borrowed Sword" && prompt.need === "Attack") {
    if (prompt.promptText) return prompt.promptText;
    return generalName(prompt.sourceSeat) +
      " plays Borrowed Sword on you to attack " +
      generalName(prompt.victimSeat) + ". Play an Attack?";
  }
  if (prompt.trigramsFailed) {
    return "Eight Trigrams Formation failed. Play a real Dodge.";
  }
  const need = prompt.need || "card";
  const count = prompt.count || 1;
  const needText = count > 1 ? count + " " + need + "s"
    : (/^[AEIOU]/.test(need) ? "an " : "a ") + need;
  if (prompt.viaMonarchSkill) {
    return playerName(prompt.forSeat) + " asks you to play " + needText + ".";
  }
  const source = prompt.sourceSeat !== undefined && prompt.sourceSeat !== null
    ? playerName(prompt.sourceSeat) : null;
  const card = prompt.cardName || null;
  if (need === "Negation" && card) {
    const target = prompt.targetSeat !== undefined && prompt.targetSeat !== null
      ? playerName(prompt.targetSeat) : null;
    if (prompt.negated) {
      return card + " is cancelled" + (target ? " for " + target : "") +
        ". Play a Negation to restore it?";
    }
    return "Play a Negation against " + card +
      (target ? " on " + target : "") + "?";
  }
  if (need === "Peach") {
    const dying = prompt.targetSeat !== undefined &&
      prompt.targetSeat !== null ? playerName(prompt.targetSeat) : null;
    const hasWine = (prompt.options || []).some((o) =>
      o.asName === "Wine");
    if (hasWine && (!dying || dying === "You")) {
      return "Play " + count + " Peach, or Wine to heal yourself, " +
        "in the Dying State?";
    }
    return "Play " + count + " Peach on " +
      (dying && dying !== "You" ? dying : "yourself") + "?";
  }
  const reason = prompt.responseReason
    ? " (" + prompt.responseReason + ")" : "";
  if (source && card) return source + " plays " + card + ". Play " +
    needText + reason + ".";
  if (card) return card + ". Play " + needText + ".";
  return "Play " + needText + ".";
}

// ---- Hand and play selection ----
function onHandCardClick(card, el) {
  if (wasLongPress(el)) return;
  const p = S.pending;
  if (!p) {
    if (S.game && !S.setupActive) {
      S.promptOverride = "Wait for your turn.";
      renderPrompt();
    }
    return;
  }
  if (p.kind === "playAction") {
    const action = p.selectedAction;
    if (action) {
      const needs = actionCardNeeds(action);
      if (needs && card.uid !== action.cardUid &&
          (!needs.pool || needs.pool.has(card.uid))) {
        toggleFifoSelection(p.selectedCards, card.uid, needs.max);
        S.promptOverride = null;
        render();
        return;
      }
      if (card.uid === action.cardUid) { cancelPlaySelection(); return; }
      S.promptOverride = card.name + " cannot be used right now.";
      renderPrompt();
      return;
    }
    const candidates = p.activeGroup
      ? p.activeGroup.actions.filter((a) => a.cardUid === card.uid)
      : p.normalActions.filter((a) => a.cardUid === card.uid);
    if (candidates.length === 1) { selectPlayAction(candidates[0]); return; }
    if (candidates.length > 1) {
      p.variantActions = candidates;
      S.promptOverride = null;
      render();
      return;
    }
    S.promptOverride = greyCardHint(card, p);
    renderPrompt();
    return;
  }
  if (p.kind === "forcedAttack") {
    if (p.selectedSpecial === "Serpent Spear") {
      toggleFifoSelection(p.selected, card.uid, 2);
    } else if (p.selectedSpecial === "Bewilder") {
      const human = humanPlayer();
      if (!(human && (human.hand || [])
          .some((c) => c.uid === card.uid))) {
        S.promptOverride = "Bewilder plays a hand card face down.";
        renderPrompt();
        return;
      }
      toggleFifoSelection(p.selected, card.uid, 1);
    } else if (!p.options.some((o) => o.cardUid === card.uid)) {
      S.promptOverride = "Select an Attack card for Total Chaos.";
      renderPrompt();
      return;
    } else {
      const keepFan = p.selectedSpecial === "Fire Attack"
        && p.options.some((o) => o.cardUid === card.uid
          && o.featheredFan);
      p.selectedSpecial = keepFan ? "Fire Attack" : null;
      p.selected = p.selected.has(card.uid)
        ? new Set() : new Set([card.uid]);
      if (!p.selected.size) p.selectedSpecial = keepFan
        ? "Fire Attack" : null;
    }
    S.promptOverride = null;
    render();
    return;
  }
  if (p.kind === "cardAndTarget") {
    if (!(p.cardUids || []).includes(card.uid)) {
      S.promptOverride = p.prompt.cardHint ||
        ((p.prompt.skillName || "This skill") +
          " needs a hand card.");
      renderPrompt();
      return;
    }
    toggleFifoSelection(p.selectedCards, card.uid, 1);
    S.promptOverride = null;
    render();
    return;
  }
  if (p.kind === "respond") {
    if (p.selectedSpecial === "Serpent Spear"
      || p.selectedSpecial === "Bewilder") {
      const human = humanPlayer();
      if (!(human && (human.hand || [])
          .some((c) => c.uid === card.uid))) {
        S.promptOverride = p.selectedSpecial === "Bewilder"
          ? "Bewilder plays a hand card face down."
          : "Serpent Spear discards 2 hand cards.";
        renderPrompt();
        return;
      }
      toggleRespondSelection(p, card.uid);
      S.promptOverride = null;
      render();
      return;
    }
    if (!p.options.some((o) => o.cardUid === card.uid)) {
      S.promptOverride = "That card cannot answer. You need " +
        (p.prompt.need || "a response") + ".";
      renderPrompt();
      return;
    }
    toggleRespondSelection(p, card.uid);
    if (p.selectedSpecial === "Fire Attack"
        && ![...p.selected].some((uid) => p.options.some(
          (o) => o.cardUid === uid && o.featheredFan))) {
      p.selectedSpecial = null;
    }
    S.promptOverride = null;
    render();
    return;
  }
  if (p.kind === "chooseCards" && p.prompt.from === "hand") {
    if (!(p.prompt.cardUids || []).includes(card.uid)) {
      S.promptOverride = "That card cannot be chosen here.";
      renderPrompt();
      return;
    }
    toggleFifoSelection(p.selected, card.uid, p.prompt.max || 1);
    S.promptOverride = null;
    render();
  }
}
function greyCardHint(card, p) {
  const human = humanPlayer();
  if (p.activeGroup) {
    return p.activeGroup.label + " is on. Select a card to play as " +
      p.activeGroup.asName + ", or click " + p.activeGroup.label + " again to cancel.";
  }
  const group = p.convGroups.find((g) =>
    g.actions.some((a) => a.cardUid === card.uid));
  if (group) {
    return "Use " + group.label + " to play " + card.name + " as " + group.asName + ".";
  }
  if (card.name === "Peach" && human && human.hp >= human.maxHp) {
    return "Peach cannot be used. You are at full health.";
  }
  if (card.name === "Dodge" || card.name === "Negation") {
    return card.name + " is reactive. You cannot use it during your Play Phase.";
  }
  if (card.name === "Wine" && human && human.flags &&
      human.flags.wineUsed) {
    return "Wine cannot be used. One Wine per Play Phase.";
  }
  if (["Attack", "Fire Attack", "Thunder Attack"].includes(card.name)) {
    return card.name + " cannot be used right now. One Attack per " +
      "Play Phase, shared across Attack, Fire Attack, and Thunder " +
      "Attack, and the target must be in range.";
  }
  if (card.name === "Iron Chains") {
    return "Iron Chains cannot be used right now.";
  }
  return card.name + " cannot be used right now.";
}
function selectPlayAction(action) {
  const p = S.pending;
  if (!p || p.kind !== "playAction") return;
  p.selectedAction = action;
  p.selectedTargets =
    (action.skillName === "Yellow Sky" ||
     action.skillName === "Hegemony") &&
    action.targetSeats && action.targetSeats.length === 1
      ? [...action.targetSeats] : [];
  p.selectedCards = [];
  p.variantActions = null;
  S.promptOverride = null;
  render();
}
function cancelPlaySelection() {
  const p = S.pending;
  if (!p || p.kind !== "playAction") return;
  if (p.variantActions) p.variantActions = null;
  else if (p.selectedAction) {
    p.selectedAction = null;
    p.selectedTargets = [];
    p.selectedCards = [];
  } else if (p.activeGroup) p.activeGroup = null;
  S.promptOverride = null;
  render();
}
function confirmPlaySelection() {
  const p = S.pending;
  if (!p || p.kind !== "playAction" || !playConfirmReady(p)) return;
  const action = p.selectedAction;
  const answer = { actionId:
    action.asName === "Iron Chains" &&
    p.selectedTargets.length === 0 && action.reforgeActionId
      ? action.reforgeActionId : action.id };
  if (actionTargets(action)) answer.targets = [...p.selectedTargets];
  if (actionCardNeeds(action)) answer.cardUids = [...p.selectedCards];
  if (["Benevolence", "Equilibrium", "Lust"].includes(action.skillName)) {
    S.skillSelection = { skillName: action.skillName,
      cardUids: [...p.selectedCards], targets: [...p.selectedTargets] };
  }
  finishPending(answer);
}
function finishPending(answer) {
  if (paused) {
    // Confirm while paused is never silent.
    S.promptOverride = "Paused. Resume to confirm.";
    renderPrompt();
    return;
  }
  const p = S.pending;
  if (!p) return;
  if (p.kind === "yesNo" && S.monarchAsk && !answer.yes &&
      (p.prompt.skillName === "Entourage" ||
       p.prompt.skillName === "Influencing")) {
    S.monarchAsk.declined = true;
  }
  S.pending = null;
  S.equilibriumPick = null;
  S.promptOverride = null;
  // The border stays with the player who just decided until
  // the next prompt, log, or event names the next decider.
  // Snapping to the turn player between sequential prompts
  // flashed the wrong general for Points Duel picks, Flame
  // Tactic cost, Borrowed Sword, Negation, and rescue alike.
  closeModal();
  render();
  commitScheduledDecider();
  flushPendingFx();
  p.resolve(answer);
}


// ---- AI Takeover ----
// The header toggle hands the human seat to a bot. The engine flag
// routes every later decision through src/ai.js with the same
// animations, arrows, and border pacing as other bots. A prompt
// already open when the toggle flips is answered here from the same
// AI functions the engine bot branches call. Toggling off returns
// control at the next decision point; a bot decision already pacing
// simply finishes.
let aiTakeover = false;
let takeoverSeq = 0;
function updateTakeoverButton() {
  const btn = $("takeoverbtn");
  if (!btn) return;
  btn.textContent = "AI Takeover";
  btn.setAttribute("aria-pressed", aiTakeover ? "true" : "false");
  btn.classList.toggle("takeover-on", aiTakeover);
  // Gold dot on the hamburger keeps the state visible while
  // the dropdown is closed.
  const burger = $("hamburgerbtn");
  if (burger) burger.classList.toggle("takeover-on", aiTakeover);
  btn.title = aiTakeover
    ? "AI Takeover is on. Click to take control back."
    : "Let a bot play your seat.";
}
function scheduleTakeoverAnswer() {
  if (!aiTakeover || !S.pending) return;
  const pending = S.pending;
  const seq = ++takeoverSeq;
  sleep(botDelayMs(450)).then(async () => {
    if (!aiTakeover || seq !== takeoverSeq || S.pending !== pending ||
        paused) return;
    // Same animation gate as a bot decision: arrows and flights
    // land and the border dwells before the answer resolves.
    await waitFxGate();
    if (aiTakeover && seq === takeoverSeq && S.pending === pending &&
        !paused) {
      finishPending(botAnswerForPrompt(pending.prompt));
    }
  });
}
function setAiTakeover(value) {
  aiTakeover = !!value;
  if (aiTakeover && S.game && !S.game.winner) S.takeoverUsed = true;
  takeoverSeq++;
  document.body.classList.toggle("takeover", aiTakeover);
  updateTakeoverButton();
  if (S.game) S.game.setAiTakeover(aiTakeover);
  if (aiTakeover) scheduleTakeoverAnswer();
  render();
}
function botAnswerForPrompt(prompt) {
  const game = S.game;
  const p = playerAt(prompt.seat !== null && prompt.seat !== undefined
    ? prompt.seat : humanSeat()) || humanPlayer();
  if (!game || !p) return {};
  switch (prompt.kind) {
    case "playAction": {
      const choice = ai.choosePlay(game, p, prompt.actions || []);
      if (!choice || choice.endTurn || !choice.action) {
        return { endTurn: true };
      }
      const targets = choice.targets || [];
      if (isBorrowedSwordAction(choice.action) && targets.length === 1) {
        // Takeover answering mid-selection still needs the victim,
        // or the engine pair validation would drop the play.
        const victims = borrowedVictimSeats(choice.action, targets[0]);
        if (victims.length) {
          targets.push(ai.chooseTarget(game, p, victims,
            "borrowedVictim"));
        }
      }
      return { actionId: choice.action.id,
        targets, cardUids: choice.cardUids || [] };
    }
    case "respond": {
      const options = prompt.options || [];
      if (prompt.need === "Negation") {
        const use = ai.decideNegation(game, p, {
          spellName: prompt.cardName, targetSeat: prompt.targetSeat,
          sourceSeat: prompt.sourceSeat, negated: prompt.negated });
        const first = options.find((o) => o.cardUid);
        return { cardUids: use && first ? [first.cardUid] : [] };
      }
      if (prompt.need === "Peach") {
        const dying = playerAt(prompt.targetSeat) || p;
        const rescueOrder = prompt.eligibleRescuerSeats || [];
        const chosen = ai.decidePeachRescue(game, p, dying,
          prompt.count || 1, options, { beforeDyingTurn:
            rescueOrder.indexOf(p.seat) >= 0
            && rescueOrder.indexOf(p.seat)
              < rescueOrder.indexOf(dying.seat) });
        return { cardUids: chosen.map((o) => o.cardUid) };
      }
      if (prompt.viaMonarchSkill) {
        const monarch = playerAt(prompt.forSeat);
        if (!monarch || ai.attitude(game, p, monarch) < 2.5) {
          return { cardUids: [] };
        }
        const special = options.find((o) => !o.cardUid);
        if (special && special.asName === "Eight Trigrams") {
          return { cardUids: [null], asName: "Eight Trigrams" };
        }
        const cardOptions = options.filter((o) => o.cardUid)
          .map((o) => ({ option: o, card: findHumanCard(o.cardUid) }))
          .filter((x) => x.card)
          .sort((a, b) => ai.cardKeepValue(game, p, a.card) -
            ai.cardKeepValue(game, p, b.card));
        if (cardOptions.length) {
          return { cardUids: [cardOptions[0].option.cardUid] };
        }
        if (special) return { cardUids: [null], asName: special.asName };
        return { cardUids: [] };
      }
      const trigrams = options.find((o) => o.asName === "Eight Trigrams");
      if (prompt.need === "Dodge" && trigrams && !prompt.trigramsFailed) {
        return { cardUids: [null], asName: "Eight Trigrams" };
      }
      const chosen = ai.decideResponse(game, p, prompt.need,
        prompt.count || 1, { ...prompt, options });
      if (chosen.length >= (prompt.count || 1)) {
        return { cardUids: chosen.map((o) => o.cardUid),
          asName: chosen[0] && chosen[0].asName !== prompt.need
            ? chosen[0].asName : undefined };
      }
      const serpent = options.find((o) => o.asName === "Serpent Spear");
      if (serpent && (p.hp <= (prompt.damage || 1) ||
          (p.hand || []).length >= 5) &&
          (p.hand || []).length >= 2) {
        const cheapest = [...p.hand]
          .sort((a, b) => ai.cardKeepValue(game, p, a) -
            ai.cardKeepValue(game, p, b)).slice(0, 2);
        return { cardUids: cheapest.map((c) => c.uid),
          asName: "Serpent Spear" };
      }
      return { cardUids: [] };
    }
    case "forcedAttack": {
      const nearest = prompt.nearestSeats || prompt.targetSeats ||
        prompt.victimSeats || nearestTargetSeats(p.seat);
      const options = prompt.options || [];
      if (typeof ai.decideForcedAttack === "function") {
        const decision = ai.decideForcedAttack(game, p, nearest, {
          sourceSeat: prompt.sourceSeat, cardName: "Total Chaos",
          damage: 1, options });
        if (!decision) {
          if (prompt.canAskHelpers && nearest.length) {
            const target = ai.chooseTarget(game, p, nearest,
              "hostile");
            return { asName: "Influencing", target,
              targets: [target], cardUids: [] };
          }
          return { decline: true, cardUids: [] };
        }
        const uid = decision.cardUid ||
          (decision.cardUids || [])[0] ||
          (decision.options && decision.options[0]
            ? decision.options[0].cardUid : null) ||
          (options.find((o) => o.cardUid) || {}).cardUid;
        return { cardUids: uid ? [uid] : [],
          target: decision.targetSeat,
          targets: [decision.targetSeat],
          asName: decision.asName || (decision.options
            && decision.options[0]
            ? decision.options[0].asName : undefined) };
      }
      const cardOptions = options.filter((o) => o.cardUid)
        .map((o) => ({ option: o, card: findHumanCard(o.cardUid) }))
        .filter((x) => x.card)
        .sort((a, b) => ai.cardKeepValue(game, p, a.card) -
          ai.cardKeepValue(game, p, b.card));
      if (!cardOptions.length || !nearest.length) {
        return { decline: true, cardUids: [] };
      }
      const target = ai.chooseTarget(game, p, nearest, "hostile");
      return { cardUids: [cardOptions[0].option.cardUid],
        target, targets: [target] };
    }
    case "cardAndTarget":
    case "heavenlyScent": {
      const cardUids = prompt.cardUids ||
        (prompt.options || []).map((o) => o.cardUid).filter(Boolean);
      const targets = prompt.targetSeats || [];
      if (!cardUids.length || !targets.length) {
        return { decline: true, cardUids: [] };
      }
      const target = typeof ai.chooseTarget === "function"
        ? ai.chooseTarget(game, p, targets,
          prompt.purpose || "hostile") : targets[0];
      return { cardUids: [cardUids[0]], target,
        targets: [target] };
    }
    case "bewilderBorrowedSword": {
      const holders = prompt.targetSeats || [];
      const byHolder = prompt.secondTargetSeatsByHolder || {};
      const holder = holders.find((seat) =>
        (byHolder[seat] || []).length);
      if (holder === undefined) return { decline: true, targets: [] };
      return { targets: [holder, byHolder[holder][0]],
        target: holder, victimSeat: byHolder[holder][0] };
    }
    case "yesNo": {
      if (prompt.skillName === "Necromancy") {
        // The bot branch decides from the judgement result it wants.
        // Rebuild that want from the reason the prompt carries.
        const judgement = findCardAnywhere(prompt.judgementCardUid);
        const want = necromancyWant(prompt.reason);
        if (judgement && want) {
          const replacement = ai.decideNecromancy(game, p, judgement,
            want, prompt.targetSeat);
          return { yes: !!replacement };
        }
        return { yes: false };
      }
      return { yes: !!prompt.botYes };
    }
    case "chooseCards": {
      const pool = (prompt.cards && prompt.cards.length)
        ? prompt.cards
        : (prompt.cardUids || []).map((uid) => findHumanCard(uid))
          .filter(Boolean);
      if (prompt.skillName === "Dauntless" && prompt.from === "equipment") {
        const best = [...pool].sort((a, b) =>
          ai.equipmentValue(b) - ai.equipmentValue(a))[0];
        return { cardUids: best ? [best.uid] : [] };
      }
      if (prompt.skillName === "Equilibrium") {
        const low = pool.filter((c) => ai.cardKeepValue(game, p, c) < 5.2);
        const cards = low.length ? low
          : ai.cheapestCards(game, p, pool, prompt.min || 1);
        return { cardUids: cards.map((c) => c.uid) };
      }
      const cards = ai.cheapestCards(game, p, pool, prompt.min || 1);
      return { cardUids: cards.map((c) => c.uid) };
    }
    case "chooseTarget":
      return { target: ai.chooseTarget(game, p,
        prompt.targetSeats || [], prompt.purpose) };
    case "chooseTargets": {
      const pool = [...(prompt.targetSeats || [])];
      const targets = [];
      while (targets.length < (prompt.max || 2) && pool.length) {
        const seat = ai.chooseTarget(game, p, pool, prompt.purpose);
        if (!pool.includes(seat)) break;
        targets.push(seat);
        pool.splice(pool.indexOf(seat), 1);
      }
      return { targets };
    }
    case "chooseOption": {
      if (prompt.skillName === "Bumper Harvest" &&
          prompt.remainingCards && prompt.remainingCards.length) {
        const picked = ai.chooseBumperCard(game, p, prompt.remainingCards);
        return { optionId: picked.uid };
      }
      if (prompt.skillName === "Sowing Distrust") {
        return { optionId: ai.chooseSuit(game, p) };
      }
      if (prompt.skillName === "Bewilder") {
        const names = (prompt.options || []).map((o) => o.id);
        const card = prompt.cardUid ? findHumanCard(prompt.cardUid) : null;
        return { optionId: card && names.includes(card.name)
          ? card.name
          : (names.includes("Attack") ? "Attack" : names[0]) };
      }
      if (prompt.skillName === "Yin-Yang Swords") {
        const cheap = ai.cheapestCards(game, p, p.hand || [], 1)[0];
        const discard = (p.hand || []).length > 1 && cheap &&
          ai.cardKeepValue(game, p, cheap) < 6.2;
        return { optionId: discard ? "discard" : "draw" };
      }
      return { optionId: prompt.botOptionId !== undefined
        ? prompt.botOptionId
        : (prompt.options && prompt.options[0] &&
          prompt.options[0].id) };
    }
    case "takeCard": {
      const target = playerAt(prompt.targetSeat);
      if (!target) return {};
      const count = prompt.count || prompt.maxCount || 1;
      if (count <= 1) {
        const choice = ai.chooseTakeCard(game, p, target,
          prompt.mode === "frost" ? "discard" : prompt.mode);
        return choice || {};
      }
      const view = { ...target, hand: [...(target.hand || [])],
        equipment: { ...(target.equipment || {}) },
        judgement: [...(target.judgement || [])] };
      const choices = [];
      for (let i = 0; i < count; i++) {
        const choice = ai.chooseTakeCard(game, p, view,
          prompt.mode === "frost" ? "discard" : prompt.mode);
        if (!choice) break;
        choices.push(choice);
        if (choice.zone === "hand") view.hand.pop();
        else if (choice.zone === "equipment") {
          for (const slot of Object.keys(view.equipment)) {
            if (view.equipment[slot]
              && view.equipment[slot].uid === choice.cardUid) {
              view.equipment[slot] = null;
            }
          }
        } else if (choice.zone === "judgement") {
          view.judgement = view.judgement.filter(
            (c) => c.uid !== choice.cardUid);
        }
      }
      return { choices };
    }
    case "distribute":
      return { assignments: ai.distributeLegacy(game, p,
        prompt.cards || []) };
    case "stargazing": {
      const arranged = ai.arrangeStargazing(game, p, prompt.cards || []);
      return { top: arranged.top.map((c) => c.uid),
        bottom: arranged.bottom.map((c) => c.uid) };
    }
    default:
      return {};
  }
}
function findCardAnywhere(uid) {
  if (!uid || !S.game) return null;
  const game = S.game;
  const pools = [game.deck || [], game.discardPile || []];
  for (const q of game.players || []) {
    pools.push(q.hand || [], q.judgement || [],
      Object.values(q.equipment || {}).filter(Boolean));
  }
  for (const pool of pools) {
    const card = pool.find((c) => c && c.uid === uid);
    if (card) return card;
  }
  return null;
}
function necromancyWant(reason) {
  const red = (c) => c.suit === "heart" || c.suit === "diamond";
  switch (reason) {
    case "Eight Trigrams Formation": case "Cavalry":
      return red;
    case "Acedia":
      return (c) => c.suit === "heart";
    case "Staunchness":
      return (c) => c.suit !== "heart";
    case "Lightning":
      return (c) => !(c.suit === "spade" && c.rank >= 2 && c.rank <= 9);
    case "Goddess of Luo River":
      return (c) => !red(c);
    default:
      return null;
  }
}

// ---- Inspection sheets and role speculation ----
function openSheet(html) {
  $("sheetbox").innerHTML = html;
  $("sheet").classList.add("open");
  const close = $("closesheet");
  if (close) close.onclick = () => $("sheet").classList.remove("open");
}
function inspectPlayer(seat) {
  let p = playerAt(seat);
  if ((!p || !generalOf(p)) && S.setup && S.setup.monarchSeat === seat) {
    p = pseudoMonarchPlayer();
  }
  if (!p || !generalOf(p)) return;
  const g = generalOf(p);
  const role = visibleRole(p);
  const zoneCard = (label, card, detail) =>
    '<div class="zonecard"><b>' + esc(label) + ": " + esc(card.name) +
    '</b> <span class="zmeta">' +
    esc(suitSymbol(card) + " " + rankLabel(card.rank)) +
    (detail ? " · " + esc(detail) : "") + "</span><br>" +
    roleColoredText(cardText(card)) + "</div>";
  const equip = p.isHuman
    ? equipmentList(p).map((e) => zoneCard(
        e.kind === "weapon" ? "Weapon" :
        e.kind === "armor" ? "Armor" : "Mount",
        e.card, cardDetail(e.card) || e.detail)).join("")
    : equipmentList(p).map((e) => e.card.name +
        (e.detail ? " " + e.detail : "")).join(", ");
  const delayed = p.isHuman
    ? (p.judgement || []).map((c) => zoneCard("Delayed Spell",
        c.asDelayed && c.asDelayed !== c.name
          ? { ...c, name: c.asDelayed } : c, "")).join("")
    : (p.judgement || []).map((c) => c.name).join(", ");
  const stateLine = [
    p.chained ? "Chained" : "",
    p.flipped ? "General flipped face-down" : "",
    p.flags && p.flags.wineBuff
      ? "Wine +" + p.flags.wineBuff + " on next Attack" : "",
    p.skillsLost ? "All general skills lost" : "",
  ].filter(Boolean).join(" · ");
  const markerLine = ["Scar", "Farmland"].map((type) => {
    const cards = (p.markers && p.markers[type]) || [];
    if (!cards.length) return "";
    const label = type === "Farmland" ? "Farm" : "Scar";
    return '<div class="skill"><b>' + label + " x" + cards.length +
      "</b><br>" + cards.map((card) => esc(card.name) + " " +
        esc(suitSymbol(card) + rankLabel(card.rank))).join(", ") +
      "</div>";
  }).join("");
  const skillState = (sk) => {
    const tags = [];
    if (sk.monarch) tags.push(roleText("Monarch") + " skill");
    if (sk.passive) tags.push("passive");
    if (sk.limited) tags.push(p.limitedUsed && p.limitedUsed[sk.name]
      ? "limited, used" : "limited");
    if (sk.awakening) tags.push(p.awakened && p.awakened[sk.name]
      ? "awakening, awakened" : "awakening");
    if (sk.awakened) tags.push((p.gainedSkills || []).includes(sk.name)
      ? "awakened skill, gained" : "awakened skill, locked");
    return tags.length ? " (" + tags.join(", ") + ")" : "";
  };
  openSheet("<h2>" + esc(playerDisplayName(p) || displayNameOf(g)) + '</h2><div class="sub">' +
    esc(kingdomLabel(p.kingdom || g.kingdom)) + " · Health " +
    (p.hp ?? g.maxHp) + "/" + (p.maxHp ?? g.maxHp) +
    (role !== "Unknown" ? " · " + roleText(role) : "") +
    (p.alive === false ? " · Eliminated" : "") +
    (stateLine ? " · " + esc(stateLine) : "") + "</div>" +
    markerLine +
    (equip ? (p.isHuman
      ? '<div class="skill"><b>Equipment Zone</b>' + equip + "</div>"
      : '<div class="skill"><b>Equipment</b><br>' + esc(equip) + "</div>") : "") +
    (delayed ? (p.isHuman
      ? '<div class="skill"><b>Judgement Zone</b>' + delayed + "</div>"
      : '<div class="skill"><b>Delayed Spells</b><br>' + esc(delayed) + "</div>") : "") +
    (g.skills || []).map((s) => '<div class="skill"><b>' + esc(s.name) + "</b>" +
      skillState(s) +
      "<br>" + roleColoredText(s.text) + "</div>").join("") +
    '<button type="button" class="pillbtn primary" id="closesheet">Close</button>');
}
function inspectCard(card) {
  const detail = cardDetail(card);
  openSheet('<div class="carddetail"><h2>' + esc(card.name) + "</h2>" +
    '<div class="meta">' + esc(suitSymbol(card) + " " + rankLabel(card.rank)) +
    " · " + esc(card.type || "") + (detail ? " · " + esc(detail) : "") + "</div>" +
    '<img src="' + esc(cardArt(card)) + '" alt="' + esc(card.name) + '">' +
    '<p class="effect">' + roleColoredText(cardText(card)) + "</p>" +
    '<button type="button" class="pillbtn primary" id="closesheet">Close</button></div>');
}
function openRolePopup(seat, anchor) {
  S.popupSeat = seat;
  const pop = $("rolepopup");
  const r = anchor.getBoundingClientRect();
  pop.classList.add("open");
  const popW = pop.offsetWidth || 150;
  const popH = pop.offsetHeight || 190;
  pop.style.left = Math.max(8,
    Math.min(r.left, window.innerWidth - popW - 8)) + "px";
  pop.style.top = Math.max(8,
    Math.min(r.bottom + 6, window.innerHeight - popH - 8)) + "px";
}
function closeRolePopup() {
  S.popupSeat = null;
  $("rolepopup").classList.remove("open");
}

// ---- Decision modal ----
function openModal(html, wide) {
  $("skillbox").innerHTML = html;
  $("skillbox").classList.remove("sgbox");
  $("skillbox").classList.toggle("wide", !!wide);
  $("skillmodal").classList.add("open");
}
function closeModal() { $("skillmodal").classList.remove("open"); }
function findHumanCard(uid) {
  const human = humanPlayer();
  if (!human) return null;
  return (human.hand || []).find((c) => c.uid === uid) ||
    equipmentList(human).map((e) => e.card).find((c) => c.uid === uid) || null;
}
function pickCardButton(card, selected, extraClass) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "card pickcard" + (isRed(card) ? " redsuit" : "") +
    (selected ? " selected" : "") + (extraClass ? " " + extraClass : "");
  b.innerHTML = cardFaceHTML(card);
  b.title = card.name + " " + suitSymbol(card) + rankLabel(card.rank);
  attachLongPress(b, () => inspectCard(card));
  return b;
}

// ---- Adapter ask: one channel for every human decision ----
// Prompts the UI answers from a choice the human already made, or must not
// show at all. Returns an answer object, or null to show the prompt.
function autoAnswer(prompt) {
  const kind = prompt.kind;
  if (kind === "chooseOption" &&
      /bumper harvest/i.test(prompt.title || "")) {
    // Last Bumper Harvest card auto-picks for the human.
    const options = (prompt.options || []).filter((o) =>
      o && o.id !== null && o.id !== undefined);
    const remaining = prompt.remainingCards || prompt.revealedCards;
    if (options.length === 1 &&
        (!remaining || remaining.length <= 1 ||
          options.length === 1)) {
      return { optionId: options[0].id };
    }
  }
  if (kind === "playAction") {
    // A fresh Play Phase decision ends any stored skill selection and any
    // Skip Negation state from a Spell that has finished resolving.
    S.skillSelection = null;
    S.negationSkip = null;
    return null;
  }
  if (kind === "respond" && prompt.need === "Negation") {
    const options = prompt.options || [];
    const human = humanPlayer();
    const holdsNegation = options.length > 0 || (human &&
      (human.hand || []).some((c) => c.name === "Negation"));
    if (!holdsNegation) return { cardUids: [] };
    // Yu Ji Skip Negation: no prompt on every Spell when the
    // only Negation would be a Bewilder declaration. A real
    // Negation in hand prompts normally.
    const humanGeneral = generalOf(human);
    if (yuJiSkipNegation && humanGeneral &&
        humanGeneral.name === "Yu Ji" &&
        !(human.hand || []).some((c) => c.name === "Negation")) {
      return { cardUids: [] };
    }
    if (S.negationSkip && !negationSkipMatches(prompt)) {
      S.negationSkip = null;
    }
    if (negationSkipMatches(prompt) &&
        prompt.targetSeat !== undefined && prompt.targetSeat !== null &&
        prompt.targetSeat !== humanSeat()) {
      return negationSkipAnswer();
    }
    return null;
  }
  const stored = S.skillSelection;
  if (!stored) return null;
  if (kind === "chooseTarget" &&
      stored.skillName === "Heavenly Scent" &&
      (prompt.skillName === "Heavenly Scent" ||
        /heavenly scent/i.test(prompt.title || "")) &&
      stored.targets.length) {
    S.skillSelection = null;
    return { target: stored.targets[0] };
  }
  if (kind === "chooseTarget" &&
      stored.skillName === "Bewilder Borrowed Sword" &&
      stored.targets.length === 2) {
    const victim = stored.targets[1];
    S.skillSelection = null;
    return { target: victim };
  }
  if (kind === "chooseCards" &&
      stored.skillName === "Serpent Spear" &&
      (prompt.skillName === "Serpent Spear" ||
        /serpent spear/i.test(prompt.title || ""))) {
    const pool = new Set(prompt.cardUids || []);
    const uids = stored.cardUids.filter((uid) => pool.has(uid));
    if (uids.length === 2) {
      S.skillSelection = null;
      return { cardUids: uids };
    }
    return null;
  }
  if (kind === "chooseCards" &&
      (stored.skillName === "Benevolence" ||
       stored.skillName === "Equilibrium") &&
      ((prompt.title || "").includes(stored.skillName) ||
       prompt.skillName === stored.skillName)) {
    const pool = new Set(prompt.cardUids || []);
    const uids = stored.cardUids.filter((uid) => pool.has(uid));
    if (uids.length === stored.cardUids.length &&
        uids.length >= (prompt.min ?? 0) &&
        uids.length <= (prompt.max ?? 99)) {
      S.skillSelection = null;
      return { cardUids: uids };
    }
    return null;
  }
  if (kind === "chooseOption" && stored.skillName === "Lust" &&
      /who plays attack first/i.test(prompt.title || "") &&
      stored.targets.length >= 2) {
    const second = String(stored.targets[1]);
    if ((prompt.options || []).some((o) => String(o.id) === second)) {
      S.skillSelection = null;
      return { optionId: second };
    }
  }
  return null;
}

// Iron Chains has one button and one prompt. An engine that
// still offers a separate Reforge action for the same card
// folds into the Iron Chains action here: zero targets on
// Confirm answers the Reforge action, one or two targets
// answers Iron Chains. The engine minTargets 0 shape passes
// through unchanged. Originals stay untouched for takeover.
function mergeIronChainsActions(actions) {
  const list = (actions || []).map((a) => ({ ...a }));
  const reforges = list.filter((a) => a.asName === "Reforge");
  if (!reforges.length) return list;
  for (const reforge of reforges) {
    const chains = list.find((a) => a.asName === "Iron Chains" &&
      a.cardUid === reforge.cardUid);
    if (chains) {
      chains.minTargets = 0;
      chains.maxTargets = 2;
      chains.reforgeActionId = reforge.id;
      reforge.__mergedAway = true;
    }
  }
  return list.filter((a) => !a.__mergedAway);
}
async function ask(prompt, token) {
  if (token !== S.token) return new Promise(() => {});
  if (prompt.kind === "respond" && prompt.need === "Negation" &&
      prompt.delayed && DELAYED_SPELLS.includes(prompt.cardName)) {
    ensureDelayedCenterEntry(prompt.cardName,
      prompt.delayedOwnerSeat !== null &&
      prompt.delayedOwnerSeat !== undefined
        ? prompt.delayedOwnerSeat : prompt.targetSeat,
      prompt.delayedCard);
  }
  const auto = autoAnswer(prompt);
  if (auto) {
    // An auto answer is still resolution: the Spell arrow and
    // flight land before the engine moves past this window.
    setDecider(promptSeat(prompt));
    commitScheduledDecider();
    await waitFxGate();
    if (token !== S.token) return new Promise(() => {});
    return auto;
  }
  if (aiTakeover) {
    // The engine flag normally keeps prompts from reaching the UI at
    // all. This covers a prompt created in the same beat as the
    // toggle: the bot answers it at bot pace, border on the seat.
    setDecider(promptSeat(prompt));
    commitScheduledDecider();
    await waitFxGate();
    await sleep(botDelayMs(450));
    if (token !== S.token) return new Promise(() => {});
    return botAnswerForPrompt(prompt);
  }
  S.promptOverride = null;
  const ps = players();
  if (ps.length === S.mode && ps.every((p) => generalOf(p))) {
    S.setupActive = false;
    S.pick = null;
  }
  setDecider(promptSeat(prompt));
  if (prompt.kind === "playAction") {
    // A fresh Play Phase prompt completes any Flame Tactic
    // table still standing after a decline or no match.
    queueFlameCleanup();
  }
  if (prompt.kind === "yesNo" && prompt.targetSeat !== null &&
      prompt.targetSeat !== undefined && prompt.targetSeat !== prompt.seat &&
      prompt.skillName !== "Entourage" &&
      prompt.skillName !== "Influencing") {
    queueArrows([[prompt.seat, prompt.targetSeat]],
      prompt.animationEventId);
  }
  // No prompt renders before the arrow that caused it lands and
  // the border dwells on the decider. The yesNo arrow above is
  // part of that wait, so the modal follows its own arrow.
  commitScheduledDecider();
  await waitFxGate();
  if (token !== S.token) return new Promise(() => {});
  return new Promise((resolve) => {
    const kind = prompt.kind;
    if (kind === "playAction") {
      const cardName = (uid) => {
        const c = findHumanCard(uid);
        return c ? c.name : null;
      };
      const actions = mergeIronChainsActions(prompt.actions || []);
      const normalActions = [];
      const skillActions = [];
      const groups = new Map();
      for (const action of actions) {
        if (action.cardUid === null || action.cardUid === undefined) {
          skillActions.push(action);
        } else if (action.asName &&
            action.asName !== (action.cardName || cardName(action.cardUid))) {
          const skillName = action.viaSkill || action.conversionSkill ||
            action.skillName || null;
          // A conversion with no skill behind it is an engine
          // bug, never a button. Dropping it here keeps a
          // skill-less "As Attack" out of the dock for good.
          if (!skillName) continue;
          const groupAs = action.asName;
          const key = (skillName || "") + "|" + groupAs;
          if (!groups.has(key)) {
            groups.set(key, { key, skillName,
              asName: groupAs,
              label: skillName || ("As " + groupAs), actions: [] });
          }
          groups.get(key).actions.push(action);
        } else {
          normalActions.push(action);
        }
      }
      S.pending = { kind, prompt, resolve, normalActions, skillActions,
        convGroups: [...groups.values()], activeGroup: null,
        selectedAction: null, selectedTargets: [], selectedCards: [],
        variantActions: null };
      render();
    } else if (kind === "cardAndTarget" || kind === "heavenlyScent" ||
        (kind === "chooseCards" &&
          prompt.skillName === "Heavenly Scent") ||
        (kind === "respond" &&
          prompt.skillName === "Heavenly Scent" &&
          (prompt.targetSeats || []).length)) {
      // One prompt: Heart card plus transfer target.
      const cardUids = prompt.cardUids ||
        (prompt.options || []).map((o) => o.cardUid).filter(Boolean);
      S.pending = { kind: "cardAndTarget", prompt, resolve,
        cardUids, selectedCards: [], selectedTarget: null,
        targetSeats: prompt.targetSeats ||
          players().filter((q) => q.alive &&
            q.seat !== humanSeat()).map((q) => q.seat),
        legacy: kind !== "cardAndTarget" &&
          kind !== "heavenlyScent" };
      render();
    } else if (kind === "bewilderBorrowedSword" ||
        (kind === "chooseTarget" &&
          prompt.skillName === "Bewilder" &&
          /borrowed sword/i.test(prompt.title || "") &&
          !/whom must/i.test(prompt.title || ""))) {
      // Collapsed holder then victim, one Confirm.
      S.pending = { kind: "bewilderBorrowedSword", prompt, resolve,
        holderSeats: prompt.targetSeats || prompt.holderSeats || [],
        secondTargetSeatsByHolder:
          prompt.secondTargetSeatsByHolder ||
          prompt.victimSeatsByHolder || {},
        selectedTargets: [], legacy: kind !== "bewilderBorrowedSword" };
      render();
    } else if (kind === "forcedAttack") {
      const nearest = prompt.nearestSeats || prompt.targetSeats ||
        prompt.victimSeats || nearestTargetSeats(promptSeat(prompt));
      S.pending = { kind, prompt, resolve,
        options: prompt.options || [], selected: new Set(),
        selectedSpecial: null,
        selectedTarget: nearest.length === 1 ? nearest[0] : null };
      render();
    } else if (kind === "respond") {
      S.pending = { kind, prompt, resolve,
        options: prompt.options || [], selected: new Set(),
        selectedSpecial: null };
      render();
    } else if (kind === "chooseCards" && prompt.from === "hand") {
      S.pending = { kind, prompt, resolve, selected: new Set() };
      render();
    } else if (kind === "chooseTargets") {
      S.pending = { kind, prompt, resolve, selectedTargets: [] };
      render();
    } else if (kind === "chooseTarget") {
      S.pending = { kind, prompt, resolve, selectedTarget: null };
      render();
    } else if (kind === "yesNo") {
      S.pending = { kind, prompt, resolve };
      render();
      openModal("<h2>" + roleColoredText(prompt.skillName || "Skill") + "</h2>" +
        "<div>" + roleColoredText(prompt.text ||
          ("Activate " + (prompt.skillName || "this skill") + "?")) + "</div>" +
        '<div class="btnrow"><button type="button" class="pillbtn primary" id="modalyes">Yes</button>' +
        '<button type="button" class="pillbtn glass" id="modalno">No</button></div>');
      $("modalyes").onclick = () => finishPending({ yes: true });
      $("modalno").onclick = () => finishPending({ yes: false });
    } else if (kind === "chooseCards") {
      S.pending = { kind, prompt, resolve, selected: new Set() };
      render();
      renderChooseCardsModal();
    } else if (kind === "takeCard") {
      S.pending = { kind, prompt, resolve, selectedTake: null,
        selectedTakes: [] };
      render();
      renderTakeCardModal();
    } else if (kind === "distribute") {
      S.pending = { kind, prompt, resolve,
        assignments: new Map(), selectedCardUid: null };
      render();
      renderDistributeModal();
    } else if (kind === "chooseOption") {
      S.pending = { kind, prompt, resolve, selectedOptionId: null };
      render();
      if (/bumper harvest/i.test(prompt.title || "")) {
        if (!S.bumper && prompt.revealedCards) {
          const picksByUid = new Map((prompt.picks || [])
            .map((pick) => [pick.cardUid, pick.seat]));
          S.bumper = {
            sourceSeat: S.actionCtx ? S.actionCtx.sourceSeat : null,
            chooserSeat: prompt.chooserSeat !== undefined
              ? prompt.chooserSeat : prompt.seat,
            ended: false, note: null,
            cards: prompt.revealedCards.map((card) => ({
              card: { ...card },
              takenBy: picksByUid.has(card.uid)
                ? picksByUid.get(card.uid) : null,
              optionId: undefined,
            })),
          };
          render();
        }
        // The persistent Bumper Harvest popup is the picker. No modal.
      } else if (prompt.skillName === "Bewilder") {
        renderBewilderModal();
      } else if (prompt.skillName === "Sowing Distrust") {
        if (!S.sowing) {
          S.sowing = { zhouSeat: prompt.zhouSeat ?? prompt.targetSeat,
            targetSeat: prompt.chooserSeat ?? prompt.seat,
            chosenSuit: null, interactive: true };
        }
        S.sowing.interactive = true;
        renderSowing();
      } else {
        renderChooseOptionModal();
      }
    } else if (kind === "stargazing") {
      const cards = prompt.cards || [];
      const cols = Math.max(5, cards.length);
      S.pending = { kind, prompt, resolve, cols,
        top: cards.concat(Array(cols - cards.length).fill(null)),
        bottom: Array(cols).fill(null), picked: null };
      render();
      renderStargazingModal();
    } else {
      console.warn("Unknown prompt kind", prompt);
      resolve({});
    }
    flushPendingFx();
  });
}

// Sun Quan Equilibrium: a popup with two rows, hand cards and
// Equipment Zone cards. Select any, Confirm discards them and
// draws the same number, Cancel returns to the Play Phase.
function openEquilibriumPopup(action) {
  S.equilibriumPick = { action, selected: new Set() };
  renderEquilibriumPopup();
}
function renderEquilibriumPopup() {
  const pick = S.equilibriumPick;
  const human = humanPlayer();
  if (!pick || !human) return;
  const count = pick.selected.size;
  openModal("<h2>" + roleColoredText("Equilibrium") + "</h2>" +
    '<div class="sub">Select cards to discard, then Confirm to ' +
    "draw the same number.</div>" +
    '<div class="tc-zone eq-row"><h3>Hand cards</h3>' +
    '<div class="tc-cards" id="eq-hand"></div></div>' +
    '<div class="tc-zone eq-row"><h3>Equipment Zone</h3>' +
    '<div class="tc-cards" id="eq-equip"></div></div>' +
    '<div class="modalcount">' + count + " selected" +
    (count ? ", draw " + count : "") + "</div>" +
    '<div class="btnrow"><button type="button" class="pillbtn primary" ' +
    'id="eqconfirm"' +
    (count ? "" : " disabled") + ">Confirm</button>" +
    '<button type="button" class="pillbtn glass" ' +
    'id="eqcancel">Cancel</button></div>', true);
  const fill = (id, cards) => {
    const wrap = $(id);
    if (!wrap) return;
    if (!cards.length) {
      wrap.innerHTML = '<span class="tc-none">None</span>';
      return;
    }
    for (const card of cards) {
      const b = pickCardButton(card, pick.selected.has(card.uid), "eq-card");
      b.onclick = () => {
        if (wasLongPress(b)) return;
        if (pick.selected.has(card.uid)) pick.selected.delete(card.uid);
        else pick.selected.add(card.uid);
        renderEquilibriumPopup();
      };
      wrap.appendChild(b);
    }
  };
  fill("eq-hand", human.hand || []);
  fill("eq-equip", equipmentList(human).map((e) => e.card));
  $("eqcancel").onclick = () => {
    S.equilibriumPick = null;
    closeModal();
    render();
  };
  $("eqconfirm").onclick = () => {
    const p = S.pending;
    if (!p || p.kind !== "playAction" || !pick.selected.size) return;
    p.selectedAction = pick.action;
    p.selectedTargets = [];
    p.selectedCards = [...pick.selected];
    p.variantActions = null;
    S.equilibriumPick = null;
    confirmPlaySelection();
  };
}
function renderChooseCardsModal() {
  const p = S.pending;
  const { min, max } = p.prompt;
  openModal("<h2>" + roleColoredText(p.prompt.title || "Choose cards") + "</h2>" +
    '<div class="sub">Select ' + (min === max ? min : min + " to " + max) +
    " card" + (max === 1 ? "" : "s") + ".</div>" +
    '<div class="pickcards" id="modalcards"></div>' +
    '<div class="modalcount">' + p.selected.size + " selected</div>" +
    '<div class="btnrow"><button type="button" class="pillbtn primary" id="modalconfirm"' +
    (p.selected.size < min || p.selected.size > max ? " disabled" : "") +
    ">Confirm</button>" +
    (p.prompt.allowDecline
      ? '<button type="button" class="pillbtn glass" id="modaldecline">Decline</button>'
      : p.prompt.allowCancel
        ? '<button type="button" class="pillbtn glass" id="modaldecline">Cancel</button>'
        : "") +
    "</div>", true);
  const wrap = $("modalcards");
  const promptCards = new Map((p.prompt.cards || [])
    .map((card) => [card.uid, card]));
  for (const uid of p.prompt.cardUids || []) {
    const card = promptCards.get(uid) || findHumanCard(uid) ||
      { uid, name: "Card", suit: null, rank: null, type: "" };
    const b = pickCardButton(card, p.selected.has(uid));
    b.onclick = () => {
      if (wasLongPress(b)) return;
      toggleFifoSelection(p.selected, uid, max || 1);
      renderChooseCardsModal();
    };
    wrap.appendChild(b);
  }
  $("modalconfirm").onclick = () =>
    finishPending({ cardUids: [...p.selected] });
  const declineBtn = $("modaldecline");
  if (declineBtn) {
    declineBtn.onclick = () =>
      finishPending({ decline: true, cancel: true, cardUids: [] });
  }
}
function renderTakeCardModal() {
  const p = S.pending;
  const target = playerAt(p.prompt.targetSeat);
  const verb = { steal: "Steal", discard: "Discard", take: "Take",
    assault: "Take", sowing: "Take" }[p.prompt.mode] || "Take";
  const title = p.prompt.title ||
    (verb + " a card from " + playerName(p.prompt.targetSeat));
  const selected = p.selectedTake;
  const takeCount = p.prompt.count || p.prompt.maxCount || 1;
  if (!Array.isArray(p.selectedTakes)) {
    p.selectedTakes = selected ? [selected] : [];
  }
  const selectedTakes = p.selectedTakes;
  const toggleTake = (choice) => {
    const key = (c) => c.zone + ":" + (c.zone === "hand"
      ? c.index : c.cardUid);
    const idx = selectedTakes.findIndex((c) => key(c) === key(choice));
    if (idx >= 0) selectedTakes.splice(idx, 1);
    else {
      selectedTakes.push(choice);
      while (selectedTakes.length > takeCount) selectedTakes.shift();
    }
    p.selectedTake = p.selectedTakes[0] || null;
    renderTakeCardModal();
  };
  const zones = p.prompt.zones || ["hand", "equipment", "judgement"];
  openModal("<h2>" + roleColoredText(title) + "</h2>" +
    '<div class="sub">Select ' + takeCount + ' card' +
      (takeCount === 1 ? "" : "s") + ', then Confirm. ' +
      selectedTakes.length + ' of ' + takeCount + ' selected.</div>' +
    (zones.includes("hand")
      ? '<div class="tc-zone tc-top"><h3>Hand cards</h3>' +
        '<div class="tc-cards" id="tc-hand"></div></div>' : "") +
    (zones.includes("equipment") || zones.includes("judgement")
      ? '<div class="tc-bottom">' +
        (zones.includes("equipment")
          ? '<div class="tc-zone"><h3>Equipment Zone</h3>' +
            '<div class="tc-cards" id="tc-equip"></div></div>' : "") +
        (zones.includes("judgement")
          ? '<div class="tc-zone"><h3>Judgement Zone</h3>' +
            '<div class="tc-cards" id="tc-judge"></div></div>' : "") +
        "</div>" : "") +
    '<div class="btnrow"><button type="button" class="pillbtn primary" ' +
    'id="modalconfirm"' +
    (selectedTakes.length === takeCount ? "" : " disabled") +
    ">Confirm</button>" +
    (p.prompt.allowDecline
      ? '<button type="button" class="pillbtn glass" id="modaldecline">Decline</button>'
      : "") +
    "</div>", true);
  const handWrap = $("tc-hand");
  const handCount = target ? (target.hand || []).length : 0;
  if (handWrap && !handCount) {
    handWrap.innerHTML = '<span class="tc-none">None</span>';
  }
  for (let i = 0; handWrap && i < handCount; i++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cardback" +
      (selectedTakes.some((c) => c.zone === "hand" && c.index === i)
        ? " selected" : "");
    b.textContent = "WTK";
    b.title = "Face-down hand card";
    b.onclick = () => toggleTake(
      { zone: "hand", cardUid: null, index: i });
    handWrap.appendChild(b);
  }
  const fillZone = (id, cards, zone) => {
    const wrap = $(id);
    if (!wrap) return;
    if (!cards.length) {
      wrap.innerHTML = '<span class="tc-none">None</span>';
      return;
    }
    for (const card of cards) {
      const isSelected = selectedTakes.some((c) =>
        c.zone === zone && c.cardUid === card.uid);
      const b = pickCardButton(card, isSelected, "tc-card");
      b.onclick = () => {
        if (wasLongPress(b)) return;
        toggleTake({ zone, cardUid: card.uid });
      };
      wrap.appendChild(b);
    }
  };
  fillZone("tc-equip",
    target ? equipmentList(target).map((e) => e.card) : [], "equipment");
  fillZone("tc-judge", target ? (target.judgement || []) : [], "judgement");
  $("modalconfirm").onclick = () => {
    if (selectedTakes.length === takeCount) {
      const first = selectedTakes[0] || {};
      finishPending({ zone: first.zone, cardUid: first.cardUid,
        index: first.index, choices: [...selectedTakes] });
    }
  };
  const declineBtn = $("modaldecline");
  if (declineBtn) {
    declineBtn.onclick = () => finishPending({ decline: true });
  }
}
function renderDistributeModal() {
  const p = S.pending;
  const cards = p.prompt.cards || [];
  const allAssigned = cards.every((c) => p.assignments.has(c.uid));
  openModal("<h2>" + roleColoredText(p.prompt.title || "Distribute cards") + "</h2>" +
    '<div class="sub">Click a card, then click the player who receives it.</div>' +
    '<div class="pickcards" id="distcards"></div>' +
    '<div class="playerchips" id="distplayers"></div>' +
    '<div class="btnrow"><button type="button" class="pillbtn primary" id="modalconfirm"' +
    (allAssigned ? "" : " disabled") + ">Confirm</button>" +
    (p.prompt.allowDecline
      ? '<button type="button" class="pillbtn glass" id="modaldecline">Decline</button>'
      : "") +
    "</div>", true);
  const wrap = $("distcards");
  for (const card of cards) {
    const holder = document.createElement("div");
    holder.className = "dist-wrap";
    const b = pickCardButton(card, p.selectedCardUid === card.uid);
    b.onclick = () => {
      if (wasLongPress(b)) return;
      p.selectedCardUid = p.selectedCardUid === card.uid ? null : card.uid;
      renderDistributeModal();
    };
    const assigned = document.createElement("div");
    assigned.className = "dist-assigned";
    assigned.textContent = p.assignments.has(card.uid)
      ? playerName(p.assignments.get(card.uid)) : "Unassigned";
    holder.appendChild(b);
    holder.appendChild(assigned);
    wrap.appendChild(holder);
  }
  const chips = $("distplayers");
  for (const seat of p.prompt.targetSeats || []) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pillbtn glass";
    b.textContent = playerName(seat);
    b.onclick = () => {
      let uid = p.selectedCardUid;
      if (uid === null || uid === undefined) {
        const next = cards.find((c) => !p.assignments.has(c.uid));
        uid = next ? next.uid : null;
      }
      if (uid === null || uid === undefined) return;
      p.assignments.set(uid, seat);
      const next = cards.find((c) => !p.assignments.has(c.uid));
      p.selectedCardUid = next ? next.uid : null;
      renderDistributeModal();
    };
    chips.appendChild(b);
  }
  $("modalconfirm").onclick = () => finishPending({
    assignments: cards.map((c) => ({ cardUid: c.uid, target: p.assignments.get(c.uid) })),
  });
  const declineBtn = $("modaldecline");
  if (declineBtn) {
    declineBtn.onclick = () => finishPending({ decline: true });
  }
}

// ---- Sowing Distrust public suit popup ----
// The four suits show for everyone. The chooser (human or bot) picks
// publicly; the chosen suit carries a gold border and holds briefly
// before the revealed card resolves.
const SOWING_SUITS = [
  { id: "spade", symbol: "\u2660", label: "Spade", red: false },
  { id: "heart", symbol: "\u2665", label: "Heart", red: true },
  { id: "club", symbol: "\u2663", label: "Club", red: false },
  { id: "diamond", symbol: "\u2666", label: "Diamond", red: true },
];
function closeSowing() {
  S.sowingSeq++;
  S.sowing = null;
  document.body.classList.remove("sowing-open");
  const el = $("sowingpopup");
  if (el) { el.classList.remove("open", "interactive"); el.innerHTML = ""; }
}
function renderSowing() {
  const el = $("sowingpopup");
  if (!el || !S.sowing) return;
  const sw = S.sowing;
  if (sw.arrowPending) {
    // Zhou Yu arrow lands before the suit popup opens.
    el.classList.remove("open", "interactive");
    el.innerHTML = "";
    document.body.classList.remove("sowing-open");
    return;
  }
  document.body.classList.add("sowing-open");
  const interactive = !!sw.interactive;
  el.classList.add("open");
  el.classList.toggle("interactive", interactive);
  const chooser = generalName(sw.targetSeat);
  const zhou = generalName(sw.zhouSeat);
  const head = interactive
    ? "Sowing Distrust: choose a suit, then take a card from " + zhou
    : "Sowing Distrust: " + chooser + " chooses a suit";
  el.innerHTML = '<div class="sowinghead"><span>' + esc(head) +
    '</span></div><div class="sowingsuits">' +
    SOWING_SUITS.map((suit) => {
      const chosen = sw.chosenSuit === suit.id ||
        (interactive && S.pending &&
          S.pending.selectedOptionId === suit.id);
      return '<button type="button" class="sowingsuit' +
        (suit.red ? " redsuit" : "") + (chosen ? " chosen" : "") +
        '" data-suit="' + suit.id + '"' +
        (interactive ? "" : " disabled") +
        ' aria-pressed="' + (chosen ? "true" : "false") + '">' +
        '<span class="sowingsymbol">' + suit.symbol + "</span>" +
        '<span class="sowinglabel">' + suit.label + "</span></button>";
    }).join("") + "</div>" +
    (interactive
      ? '<div class="sowingfoot"><button type="button" ' +
        'class="pillbtn primary" id="sowingconfirm"' +
        (S.pending && S.pending.selectedOptionId ? "" : " disabled") +
        ">Confirm</button></div>"
      : "");
  if (interactive) {
    el.querySelectorAll(".sowingsuit").forEach((b) => {
      b.onclick = () => {
        if (!S.pending) return;
        S.pending.selectedOptionId = b.dataset.suit;
        renderSowing();
      };
    });
    const confirm = $("sowingconfirm");
    if (confirm) {
      confirm.onclick = () => {
        if (S.pending && S.pending.selectedOptionId) {
          if (S.sowing) {
            S.sowing.chosenSuit = S.pending.selectedOptionId;
            S.sowing.interactive = false;
          }
          renderSowing();
          finishPending({ optionId: S.pending.selectedOptionId });
        }
      };
    }
  }
}
function onSowingDistrustEvent(event) {
  if (!event) return;
  if (event.type === "sowingDistrustStart") {
    S.sowingSeq++;
    S.sowing = { zhouSeat: event.zhouSeat, targetSeat: event.targetSeat,
      chosenSuit: null, interactive: false, arrowPending: true };
    // Engine skillUse announced Sowing Distrust and drew the
    // arrow before this popup event.
    S.pendingFx.push(() => queueFx(async () => {
      if (S.sowing) S.sowing.arrowPending = false;
      renderSowing();
    }));
    flushPendingFx();
    setDecider(event.targetSeat);
    renderSowing();
    render();
  } else if (event.type === "sowingDistrustChoice") {
    if (!S.sowing) {
      S.sowing = { zhouSeat: event.zhouSeat,
        targetSeat: event.targetSeat, chosenSuit: null,
        interactive: false };
    }
    S.sowing.chosenSuit = event.chosenSuit;
    S.sowing.interactive = false;
    setDecider(event.targetSeat);
    renderSowing();
  } else if (event.type === "sowingDistrustEnd") {
    const sowingSeq = ++S.sowingSeq;
    sleep(fxMs(650, 300, 1400)).then(() => {
      if (sowingSeq === S.sowingSeq) closeSowing();
    });
  }
}

// Bewilder rescue declaration popup: the legal names for this
// rescue, Peach for another player and Peach or Wine for Yu Ji
// himself. Pick one, Confirm declares it. Cancel returns to
// the rescue prompt with the face-down card still selected.
function renderBewilderResponseModal(p) {
  const option = (p.options || []).find((o) => o.asName === "Bewilder");
  const names = (option && option.namedCardOptions) || ["Peach"];
  if (!p.bewilderNamedCard || !names.includes(p.bewilderNamedCard)) {
    p.bewilderNamedCard = names[0];
  }
  openModal("<h2>Bewilder</h2>" +
    '<div class="sub">Declare a card name for your face-down ' +
    "card. Pick a name, then Confirm.</div>" +
    '<div class="bewildernames" id="bewildernames"></div>' +
    '<div class="btnrow"><button type="button" ' +
    'class="pillbtn primary" id="bewilderconfirm">Confirm</button>' +
    '<button type="button" class="pillbtn glass" ' +
    'id="bewildercancel">Cancel</button></div>', true);
  const wrap = $("bewildernames");
  for (const name of names) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pillbtn glass bewildername" +
      (p.bewilderNamedCard === name ? " option-selected" : "");
    b.setAttribute("aria-pressed",
      p.bewilderNamedCard === name ? "true" : "false");
    b.textContent = name;
    b.onclick = () => {
      p.bewilderNamedCard = name;
      renderBewilderResponseModal(p);
    };
    wrap.appendChild(b);
  }
  $("bewildercancel").onclick = () => {
    closeModal();
    render();
  };
  $("bewilderconfirm").onclick = () => {
    closeModal();
    finishPending(respondAnswer(p, p.bewilderNamedCard));
  };
}
// Bewilder declaration popup: every legal Basic and non-delayed
// Spell name, pick one, Confirm declares it. The face-down card
// stays face down here; only its owner knows it.
function renderBewilderModal() {
  const p = S.pending;
  if (!p) return;
  const names = p.prompt.bewilderNames ||
    (p.prompt.options || []).map((o) => o.id);
  openModal("<h2>Bewilder</h2>" +
    '<div class="sub">Declare a card name for your face-down card. ' +
    "Pick a name, then Confirm.</div>" +
    '<div class="bewildernames" id="bewildernames"></div>' +
    '<div class="btnrow"><button type="button" class="pillbtn primary" ' +
    'id="bewilderconfirm"' +
    (p.selectedOptionId ? "" : " disabled") +
    ">Confirm</button></div>", true);
  const wrap = $("bewildernames");
  for (const name of names) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pillbtn glass bewildername" +
      (p.selectedOptionId === name ? " option-selected" : "");
    b.setAttribute("aria-pressed",
      p.selectedOptionId === name ? "true" : "false");
    b.textContent = name;
    b.onclick = () => {
      p.selectedOptionId = name;
      renderBewilderModal();
    };
    wrap.appendChild(b);
  }
  $("bewilderconfirm").onclick = () => {
    if (p.selectedOptionId) {
      finishPending({ optionId: p.selectedOptionId });
    }
  };
}
function renderChooseOptionModal() {
  const p = S.pending;
  const options = p.prompt.options || [];
  const withCards = options.some((o) => o.card);
  openModal("<h2>" + roleColoredText(p.prompt.title || "Choose") + "</h2>" +
    '<div class="sub">Select, then Confirm.</div>' +
    (withCards
      ? '<div class="pickcards" id="optioncards"></div>'
      : '<div class="optionlist" id="optionlist"></div>') +
    '<div class="btnrow"><button type="button" class="pillbtn primary" ' +
    'id="modalconfirm"' +
    (p.selectedOptionId === null || p.selectedOptionId === undefined
      ? " disabled" : "") + ">Confirm</button>" +
    (p.prompt.allowDecline
      ? '<button type="button" class="pillbtn glass" id="modaldecline">Decline</button>'
      : "") +
    "</div>", withCards);
  if (withCards) {
    const wrap = $("optioncards");
    for (const option of options) {
      const holder = document.createElement("div");
      holder.className = "dist-wrap";
      const b = pickCardButton(option.card,
        p.selectedOptionId === option.id);
      b.onclick = () => {
        if (wasLongPress(b)) return;
        p.selectedOptionId = option.id;
        renderChooseOptionModal();
      };
      const label = document.createElement("div");
      label.className = "dist-assigned";
      label.textContent = option.label || option.card.name;
      holder.appendChild(b);
      holder.appendChild(label);
      wrap.appendChild(holder);
    }
  } else {
    const wrap = $("optionlist");
    for (const option of options) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pillbtn glass" +
        (p.selectedOptionId === option.id ? " option-selected" : "");
      b.setAttribute("aria-pressed",
        p.selectedOptionId === option.id ? "true" : "false");
      b.textContent = (option.label || String(option.id))
        .replace(/\b(spade|heart|club|diamond)\b/g,
          (suit) => suit.charAt(0).toUpperCase() + suit.slice(1));
      b.onclick = () => {
        p.selectedOptionId = option.id;
        renderChooseOptionModal();
      };
      wrap.appendChild(b);
    }
  }
  $("modalconfirm").onclick = () => {
    if (p.selectedOptionId !== null && p.selectedOptionId !== undefined) {
      finishPending({ optionId: p.selectedOptionId });
    }
  };
  const declineBtn = $("modaldecline");
  if (declineBtn) {
    declineBtn.onclick = () => finishPending({ decline: true });
  }
}
function renderStargazingModal(flipFrom) {
  const p = S.pending;
  const rowHTML = (label, cards, row) =>
    '<div class="sgrow"><div class="sglabel">' + label + "</div>" +
    cards.map((c, col) => '<div class="sgslot" data-row="' + row +
      '" data-col="' + col + '">' + (c
        ? '<div class="card sgcard' + (isRed(c) ? " redsuit" : "") +
          (p.picked && p.picked.row === row && p.picked.col === col ? " picked" : "") +
          '" data-row="' + row + '" data-col="' + col +
          '" data-uid="' + c.uid +
          '" title="' + esc(c.name + " " + suitSymbol(c) + rankLabel(c.rank)) + '">' +
          cardFaceHTML(c) + "</div>"
        : "") + "</div>").join("") + "</div>";
  openModal("<h2>Stargazing</h2>" +
    '<div class="sub">Drag cards to rearrange, or tap a card then tap a slot. ' +
    "Left to right is draw order.</div>" +
    rowHTML("Top of deck", p.top, "top") +
    rowHTML("Bottom of deck", p.bottom, "bottom") +
    '<div class="btnrow"><button type="button" class="pillbtn primary" id="sgconfirm">Confirm</button>' +
    (p.prompt.allowDecline
      ? '<button type="button" class="pillbtn glass" id="sgdecline">Decline</button>'
      : "") +
    "</div>",
    true);
  $("skillbox").classList.add("sgbox");
  // FLIP: cards that changed slots glide from their old position.
  if (flipFrom) {
    document.querySelectorAll(".sgcard").forEach((el) => {
      const old = flipFrom.get(el.dataset.uid);
      if (!old) return;
      const now = el.getBoundingClientRect();
      const dx = old.left - now.left, dy = old.top - now.top;
      if (dx || dy) {
        el.animate(
          [{ transform: "translate(" + dx + "px," + dy + "px)" },
           { transform: "none" }],
          { duration: 240, easing: "cubic-bezier(.2,.8,.25,1)" });
      }
    });
  }
  const captureRects = () => {
    const map = new Map();
    document.querySelectorAll(".sgcard").forEach((el) =>
      map.set(el.dataset.uid, el.getBoundingClientRect()));
    return map;
  };
  const move = (from, to) => {
    if (from.row === to.row && from.col === to.col) {
      p.picked = null;
      renderStargazingModal();
      return;
    }
    const before = captureRects();
    const a = from.row === "top" ? p.top : p.bottom;
    const b = to.row === "top" ? p.top : p.bottom;
    const tmp = b[to.col];
    b[to.col] = a[from.col];
    a[from.col] = tmp;
    p.picked = null;
    renderStargazingModal(before);
  };
  const slotAt = (x, y) => {
    let hit = null;
    document.querySelectorAll(".sgslot").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) hit = el;
    });
    return hit;
  };
  document.querySelectorAll(".sgcard").forEach((el) => {
    let drag = null;
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== undefined && ev.button > 0) return;
      const r = el.getBoundingClientRect();
      drag = { x0: ev.clientX, y0: ev.clientY, dx: ev.clientX - r.left,
        dy: ev.clientY - r.top, w: r.width, h: r.height,
        active: false, clone: null, slot: null,
        from: { row: el.dataset.row, col: Number(el.dataset.col) } };
      el.setPointerCapture(ev.pointerId);
    });
    el.addEventListener("pointermove", (ev) => {
      if (!drag) return;
      if (!drag.active) {
        if (Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) < 7) return;
        drag.active = true;
        el.dataset.dragged = "1";
        const clone = el.cloneNode(true);
        clone.classList.add("sg-drag-clone");
        clone.classList.remove("picked");
        clone.style.width = drag.w + "px";
        clone.style.height = drag.h + "px";
        document.body.appendChild(clone);
        drag.clone = clone;
        el.classList.add("drag-source");
      }
      drag.clone.style.left = (ev.clientX - drag.dx) + "px";
      drag.clone.style.top = (ev.clientY - drag.dy) + "px";
      const slot = slotAt(ev.clientX, ev.clientY);
      if (slot !== drag.slot) {
        if (drag.slot) drag.slot.classList.remove("dragover");
        drag.slot = slot;
        if (slot) slot.classList.add("dragover");
      }
    });
    const finishDrag = (ev, cancelled) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (!d.active) return;
      if (d.slot) d.slot.classList.remove("dragover");
      el.classList.remove("drag-source");
      const target = cancelled ? null : d.slot;
      const dest = target
        ? { row: target.dataset.row, col: Number(target.dataset.col) }
        : d.from;
      const slotEl = target || document.querySelector(
        '.sgslot[data-row="' + d.from.row + '"][data-col="' + d.from.col + '"]');
      const r = slotEl.getBoundingClientRect();
      const clone = d.clone;
      const anim = clone.animate(
        [{ left: clone.style.left, top: clone.style.top,
           transform: "rotate(-2deg) scale(1.05)" },
         { left: r.left + "px", top: r.top + "px",
           transform: "rotate(0deg) scale(1)" }],
        { duration: 190, easing: "cubic-bezier(.2,.8,.25,1)",
          fill: "forwards" });
      const done = () => { clone.remove(); move(d.from, dest); };
      if (anim && anim.finished) anim.finished.then(done, done);
      else setTimeout(done, 200);
    };
    el.addEventListener("pointerup", (ev) => finishDrag(ev, false));
    el.addEventListener("pointercancel", (ev) => finishDrag(ev, true));
    el.onclick = (ev) => {
      ev.stopPropagation();
      if (el.dataset.dragged) { delete el.dataset.dragged; return; }
      const at = { row: el.dataset.row, col: Number(el.dataset.col) };
      if (p.picked && (p.picked.row !== at.row || p.picked.col !== at.col)) {
        move(p.picked, at);
      } else {
        p.picked = p.picked ? null : at;
        renderStargazingModal();
      }
    };
  });
  document.querySelectorAll(".sgslot").forEach((el) => {
    el.onclick = () => {
      if (p.picked) move(p.picked, { row: el.dataset.row, col: Number(el.dataset.col) });
    };
  });
  $("sgconfirm").onclick = () => finishPending({
    top: p.top.filter(Boolean).map((c) => c.uid),
    bottom: p.bottom.filter(Boolean).map((c) => c.uid),
  });
  const sgDecline = $("sgdecline");
  if (sgDecline) {
    sgDecline.onclick = () => finishPending({ decline: true });
  }
}

// ---- Setup: three steps over the empty board, minimal text ----
function choiceHTML(general, selectedId, opts = {}) {
  // Selection tiles are pure art filling the whole tile. Name,
  // kingdom, and health show only in the detail panel beside
  // them. Self Select tiles carry a small name so the full
  // pool stays findable, and unavailable generals gray out.
  return '<button type="button" class="gpick' +
    (general.id === selectedId ? " selected" : "") +
    (opts.grayed ? " grayed" : "") +
    (opts.selfSelect ? " selfpick" : "") +
    '" data-general="' + esc(general.id) + '"' +
    (opts.grayed ? " disabled" : "") +
    ' aria-label="' + esc(displayNameOf(general)) + '">' +
    '<img src="' + esc(generalArt(general)) + '" alt="' +
    esc(displayNameOf(general)) + '">' +
    (opts.selfSelect
      ? '<span class="gpickname">' +
        esc(displayNameOf(general)) + "</span>" : "") +
    "</button>";
}
function selfSelectPoolFor(pick) {
  const context = pick.context || {};
  const pool = context.selfSelectPool || context.pool ||
    context.allGenerals || generalPool(S.gameExpansion);
  return [...pool];
}
function selfSelectUnavailableIds(pick) {
  const context = pick.context || {};
  const unavailable = new Set([
    ...(context.unavailableGeneralIds || []),
    ...(context.takenGeneralIds || []),
    ...(context.reservedGeneralIds || []),
  ]);
  if (context.role !== "Monarch" && context.monarchGeneral) {
    unavailable.add(context.monarchGeneral.id);
  }
  for (const q of players()) {
    if (q.generalId && q.seat !== humanSeat()) {
      unavailable.add(q.generalId);
    }
  }
  return unavailable;
}
function generalDetailHTML(general, monarchBonus) {
  if (!general) return "";
  return "<h3>" + esc(displayNameOf(general)) + '</h3><div class="sub">' +
    esc(kingdomLabel(general.kingdom)) + " · Health " + general.maxHp +
    (monarchBonus ? " +1 " + roleText("Monarch") : "") + "</div>" +
    (general.skills || []).map((s) => '<div class="skill"><b>' + esc(s.name) +
      "</b>" + (s.monarch ? " (" + roleText("Monarch") + " skill)" : "") +
      (s.passive ? " (passive)" : "") +
      (s.limited ? " (limited)" : "") +
      (s.awakening ? " (awakening)" : "") +
      (s.awakened ? " (awakened skill)" : "") + "<br>" +
      roleColoredText(s.text) + "</div>").join("");
}
function expansionLineHTML() {
  return '<div class="expansionline">' +
    versionLine(S.gameExpansion) + " · " +
    (S.gameExpansion ? "160 cards · 61 generals"
      : "108 cards · 30 generals") + "</div>";
}
// Self Select: one column per kingdom, Wei, Shu, Wu, Qun,
// square tiles in a single non-overlapping scroll. Pool order
// inside a kingdom is the roster order.
function selfSelectKingdomColumnsHTML(pick) {
  const pool = selfSelectPoolFor(pick);
  const unavailable = selfSelectUnavailableIds(pick);
  return ["Wei", "Shu", "Wu", "Qun"].map((kingdom) => {
    const generals = pool.filter((g) => g.kingdom === kingdom);
    if (!generals.length) return "";
    return '<div class="kingdomcol ' + kingdomClass(kingdom) +
      '"><div class="kingdomhead">' + kingdomLabel(kingdom) +
      "</div>" + generals.map((g) => choiceHTML(g,
        pick.selfSelectedId, { selfSelect: true,
          grayed: unavailable.has(g.id) })).join("") + "</div>";
  }).join("");
}
function renderSetupPanel() {
  const el = $("setup");
  if (!S.setupActive) { el.style.display = "none"; return; }
  // Rebuilding innerHTML resets every scroll container to the
  // top. Capture positions first and restore them after the
  // rebuild, so clicking a Self Select general keeps the
  // reader where they were.
  const scrollState = [...el.querySelectorAll(
    ".choices, .pickdetail, .kingdomcol")].map((node) => ({
      key: node.className, top: node.scrollTop, left: node.scrollLeft,
    }));
  const setupScroll = { top: el.scrollTop, left: el.scrollLeft };
  const restoreScroll = () => {
    el.scrollTop = setupScroll.top;
    el.scrollLeft = setupScroll.left;
    const nodes = [...el.querySelectorAll(
      ".choices, .pickdetail, .kingdomcol")];
    scrollState.forEach((saved, i) => {
      const node = nodes.find((n) => n.className === saved.key);
      if (!node) return;
      node.scrollTop = saved.top;
      node.scrollLeft = saved.left;
    });
  };
  el.style.display = "flex";
  if (S.pick) {
    const pick = S.pick;
    const isMonarch = pick.context.role === "Monarch";
    const monarch = pick.context.monarchGeneral;
    el.innerHTML = '<div class="step">Step ' + (isMonarch ? 2 : 3) + ' of 3</div>' +
      "<h2>" + (isMonarch ? roleText("Monarch") +
        " General Selection" : "General Selection") + "</h2>" +
      (!isMonarch
        ? '<div class="monarchline">' +
          (monarch ? esc(monarchDistanceText(monarch,
              pick.context.monarchSeat ??
              (S.setup && S.setup.monarchSeat))) +
            ' <span class="linesep">·</span> ' : "") +
          "You are " + roleChip(pick.context.role) + "</div>"
        : "") +
      '<div class="pickwrap"><div class="choices' +
      (pick.selfSelectOpen ? " selfchoices" : "") + '">' +
      (pick.selfSelectOpen
        ? selfSelectKingdomColumnsHTML(pick)
        : pick.options.map((g) => choiceHTML(g, pick.selectedId))
          .join("")) +
      '</div><aside class="pickdetail">' +
      generalDetailHTML(pick.detail,
        isMonarch || (!pick.selectedId && !pick.selfSelectedId &&
          monarch && pick.detail === monarch)) +
      "</aside></div>" +
      '<div class="confirmrow">' +
      '<button type="button" class="selfselectbtn" ' +
      'id="selfselecttoggle" aria-pressed="' +
      (pick.selfSelectOpen ? "true" : "false") + '">' +
      (pick.selfSelectOpen ? "Dealt Options" : "Self Select") +
      "</button>" +
      '<button type="button" class="pillbtn primary" id="pickconfirm"' +
      ((pick.selfSelectOpen ? pick.selfSelectedId : pick.selectedId)
        ? "" : " disabled") + ">Confirm</button></div>";
    el.querySelectorAll("[data-general]").forEach((btn) => {
      btn.onclick = () => {
        const pool = pick.selfSelectOpen
          ? selfSelectPoolFor(pick) : pick.options;
        const general = pool.find((g) => g.id === btn.dataset.general);
        if (!general) return;
        if (pick.selfSelectOpen) {
          if (selfSelectUnavailableIds(pick).has(general.id)) return;
          pick.selfSelectedId = general.id;
        } else {
          pick.selectedId = general.id;
        }
        pick.detail = general;
        renderSetupPanel();
      };
    });
    $("selfselecttoggle").onclick = () => {
      pick.selfSelectOpen = !pick.selfSelectOpen;
      if (pick.selfSelectOpen && pick.selfSelectedId) {
        pick.detail = selfSelectPoolFor(pick)
          .find((g) => g.id === pick.selfSelectedId) || pick.detail;
      } else if (!pick.selfSelectOpen && pick.selectedId) {
        pick.detail = pick.options
          .find((g) => g.id === pick.selectedId) || pick.detail;
      }
      renderSetupPanel();
    };
    $("pickconfirm").onclick = () => {
      const pool = pick.selfSelectOpen
        ? selfSelectPoolFor(pick) : pick.options;
      const wantedId = pick.selfSelectOpen
        ? pick.selfSelectedId : pick.selectedId;
      const general = pool.find((g) => g.id === wantedId);
      if (!general) return;
      if (pick.selfSelectOpen && S.game) {
        // Engine contract: bots draft the remaining generals.
        if (typeof S.game.setSelfSelectGeneral === "function") {
          S.game.setSelfSelectGeneral(general.id);
        } else {
          S.game.selfSelectGeneralId = general.id;
        }
      }
      S.myPickedGeneral = general;
      S.pick = null;
      render();
      renderSetupPanel();
      pick.resolve(general.id);
    };
    restoreScroll();
    return;
  }
  const info = S.setup || { step: 1 };
  const step = info.step || 1;
  let body = "";
  if (step === 1) {
    body = info.humanRole
      ? '<div class="bigrole">' + roleChip(info.humanRole) + "</div>"
      : '<div class="waiting">Waiting</div>';
    el.innerHTML = '<div class="step">Step 1 of 3</div><h2>Role Assignment</h2>' + body +
      (info.humanRole
        ? '<div class="confirmrow"><button type="button" ' +
          'class="pillbtn primary" id="setupconfirm">Confirm</button></div>'
        : "");
    const confirm = $("setupconfirm");
    if (confirm) {
      confirm.onclick = () => {
        const resolve = S.setupConfirm;
        S.setupConfirm = null;
        if (resolve) resolve();
      };
    }
  } else if (step === 2) {
    if (info.humanRole !== "Monarch" && info.monarchGeneral) {
      body = '<div class="pickwrap"><div class="monarchshow">' +
        choiceHTML(info.monarchGeneral, null) +
        '</div><aside class="pickdetail">' +
        generalDetailHTML(info.monarchGeneral, true) + "</aside></div>";
    } else {
      body = '<div class="waiting">Waiting</div>';
    }
    el.innerHTML = '<div class="step">Step 2 of 3</div>' +
      "<h2>" + roleText("Monarch") + " General Selection</h2>" +
      (info.humanRole !== "Monarch" && info.monarchGeneral
        ? '<div class="monarchline">' +
          esc(monarchDistanceText(info.monarchGeneral,
            info.monarchSeat)) + "</div>" : "") + body;
  } else {
    el.innerHTML = '<div class="step">Step 3 of 3</div><h2>General Selection</h2>' +
      '<div class="waiting">Waiting</div>';
  }
  restoreScroll();
}
function onSetup(info, token) {
  if (token !== S.token) return new Promise(() => {});
  S.setup = info;
  S.setupActive = true;
  render();
  renderSetupPanel();
  if (info.step === 1 && info.humanRole) {
    // Step 1 holds until the human clicks Confirm.
    return new Promise((resolve) => { S.setupConfirm = resolve; });
  }
  const hold = info.step === 2 && info.humanRole !== "Monarch" ? 1800 : 500;
  return sleep(botDelayMs(hold));
}
function humanPickGeneral(options, context, token) {
  if (token !== S.token) return new Promise(() => {});
  return new Promise((resolve) => {
    S.setupActive = true;
    S.setup = Object.assign({}, S.setup, {
      step: context.role === "Monarch" ? 2 : 3,
      humanRole: context.role,
      monarchGeneral: context.monarchGeneral || (S.setup && S.setup.monarchGeneral),
    });
    const showMonarch = context.role !== "Monarch" && context.monarchGeneral;
    if (context.role === "Monarch" && !S.gameExpansion) {
      // Basic Monarch draft: Cao Cao, Liu Bei, Sun Quan on top.
      // Expansion draft keeps the engine order: 3 random
      // Monarch-skill generals plus 2 random generals.
      const trioOrder = ["Cao Cao", "Liu Bei", "Sun Quan"];
      options = [...options].sort((a, b) => {
        const aIdx = trioOrder.indexOf(a.name);
        const bIdx = trioOrder.indexOf(b.name);
        return (aIdx < 0 ? 99 : aIdx) - (bIdx < 0 ? 99 : bIdx);
      });
    }
    S.pick = {
      options,
      context,
      resolve,
      selfSelectOpen: false,
      selfSelectedId: null,
      selectedId: showMonarch ? null : (options[0] && options[0].id),
      detail: showMonarch ? context.monarchGeneral : options[0],
    };
    render();
    renderSetupPanel();
  });
}


// Defensive readers for v3.1.0 engine events. The engine
// agent may name fields in any of the compatible shapes;
// every reader tolerates the others and the log fallback
// covers an event that never arrives.
function eventActorSeat(event) {
  for (const key of ["actorSeat", "sourceSeat", "seat",
      "playerSeat", "userSeat", "initiatorSeat", "ownerSeat"]) {
    if (event[key] !== null && event[key] !== undefined) {
      return event[key];
    }
  }
  return null;
}
function eventTargetSeats(event) {
  const seats = [];
  for (const key of ["targetSeats", "targets", "victimSeats"]) {
    if (Array.isArray(event[key])) seats.push(...event[key]);
  }
  for (const key of ["targetSeat", "victimSeat", "toSeat"]) {
    if (event[key] !== null && event[key] !== undefined) {
      seats.push(event[key]);
    }
  }
  return [...new Set(seats.map((seat) =>
    seat && typeof seat === "object" ? seat.seat : seat))]
    .filter((seat) => seat !== null && seat !== undefined);
}
function eventSkillName(event) {
  return event.skillName || event.skill || event.name ||
    event.abilityName || null;
}
function onSkillUseEvent(event) {
  const actorSeat = eventActorSeat(event);
  const skillName = eventSkillName(event);
  if (!skillName) return;
  const targets = eventTargetSeats(event);
  showSkillBanner(actorSeat, skillName, targets,
    event.text || event.message || null, event.eventId);
  if (actorSeat !== null && targets.length &&
      event.arrows !== false && event.noArrow !== true) {
    queueSkillArrows(skillName,
      targets.map((seat) => [actorSeat, seat]), event.eventId);
  }
  if (actorSeat !== null) setDecider(actorSeat);
}
function onBewilderDecisionEvent(event, forcedMark = null) {
  const mark = forcedMark || event.decision || event.mark ||
    (event.doubt === true ? "doubt"
      : event.doubt === false ? "believe" : null) ||
    (/believe/i.test(event.type || "") ? "believe" : "doubt");
  const seats = [];
  for (const key of ["doubters", "doubtSeats", "believers",
      "believeSeats", "seats"]) {
    if (Array.isArray(event[key])) seats.push(...event[key]);
  }
  for (const key of ["seat", "doubterSeat", "believerSeat",
      "playerSeat", "actorSeat"]) {
    if (event[key] !== null && event[key] !== undefined) {
      seats.push(event[key]);
    }
  }
  if (event.decisions && typeof event.decisions === "object") {
    for (const [seat, decision] of Object.entries(event.decisions)) {
      setBewilderMark(Number(seat),
        decision === true ? "doubt" : decision === false
          ? "believe" : decision);
    }
  }
  for (const seat of new Set(seats)) setBewilderMark(seat, mark);
  renderGated();
}
function onRaidEvent(event) {
  const actorSeat = eventActorSeat(event);
  const targets = eventTargetSeats(event);
  showSkillBanner(actorSeat, "Raid", targets,
    event.text || event.message || null, event.eventId);
  // The tagged log line lays the marker card and draws the
  // sole arrow with its flight; arrowing here doubled it.
  if (actorSeat !== null) setDecider(actorSeat);
}
function onArrowEvent(event) {
  const specs = [];
  if (Array.isArray(event.arrows)) {
    for (const arrow of event.arrows) {
      if (Array.isArray(arrow)) specs.push(arrow);
      else if (arrow) {
        specs.push([arrow.fromSeat ?? arrow.sourceSeat ?? arrow.from,
          arrow.toSeat ?? arrow.targetSeat ?? arrow.to]);
      }
    }
  }
  const from = event.fromSeat ?? event.sourceSeat ?? eventActorSeat(event);
  for (const to of eventTargetSeats(event)) specs.push([from, to]);
  queueSkillArrows(eventSkillName(event) || "arrow", specs, event.eventId);
}

// Structured engine sequence events, deduped by object
// identity because emitStructured calls the family callback
// and onEvent with the same event. Every branch also has a
// log fallback, and entry creation checks the table first,
// so event plus log never doubles a card, banner, or arrow.
function onStructuredEvent(event) {
  if (!event || event.__uiSeen) return;
  event.__uiSeen = true;
  // Adapter family callback and onEvent deliver the same
  // structured event, sometimes as a spread copy that loses
  // __uiSeen. Event identity is the dedupe key.
  if (event.eventId !== null && event.eventId !== undefined) {
    const key = event.type + ":" + event.eventId;
    if (S.structuredEventSeen.has(key)) return;
    S.structuredEventSeen.add(key);
  }
  const type = event.type;
  if (["skillUse", "skillUsed", "skillActivation",
      "skillActivated", "abilityUse"].includes(type)) {
    onSkillUseEvent(event);
    return;
  }
  if (["bewilderDoubt", "doubt", "bewilderBelieve", "believe",
      "bewilderDecision", "doubtBelieve"].includes(type)) {
    onBewilderDecisionEvent(event);
    return;
  }
  if (["raid", "raidUse", "farmlandRaid"].includes(type)) {
    onRaidEvent(event);
    return;
  }
  if (["arrow", "arrows", "skillArrow", "targetArrow"]
      .includes(type)) {
    onArrowEvent(event);
    return;
  }
  if (type === "drawCards") {
    if (!S.setupActive && S.game && S.game.started !== false) {
      queueDrawCards(event.toSeat ?? event.seat, event.count, true,
        event.cardUids);
    }
    return;
  }
  if (type === "unchain" ||
      (type === "chainState" && event.chained === false &&
        event.simultaneousWithDamage)) {
    // Chain lifts with the elemental damage that follows;
    // suppression holds until engine state agrees.
    S.elementalUnchainSeats.add(event.seat);
    if (S.chainDisplayOverrides.get(event.seat) !== false) {
      S.chainDisplayOverrides.set(event.seat, true);
    }
    return;
  }
  if (type === "areaSpellArrows") {
    const from = event.sourceSeat ?? event.seat;
    const fanIdentity = "area:" + event.spellName + ":" + from + ":" +
      (event.cardUid || (event.card && event.card.uid) || event.eventId);
    if (S.areaFanSeen.has(fanIdentity)) return;
    S.areaFanSeen.add(fanIdentity);
    queueSkillArrows(event.spellName || "areaSpell",
      eventTargetSeats(event).map((seat) => [from, seat]),
      fanIdentity);
    return;
  }
  if (type === "randomAttack") {
    const actorSeat = eventActorSeat(event);
    showSkillBanner(actorSeat, "Random Attack", [], null,
      event.eventId);
    const cards = (event.cards || event.discardCards || [])
      .filter(Boolean);
    const targets = eventTargetSeats(event).length
      ? eventTargetSeats(event)
      : aliveOrderFrom(nextAliveSeat(actorSeat), false)
        .filter((seat) => seat !== actorSeat);
    S.actionCtx = { kind: "spell", sourceSeat: actorSeat,
      queue: targets, queueIndex: 0, cardName: "Raining Arrows" };
    queueRandomAttackStack(actorSeat, cards, targets);
    setDecider(actorSeat);
    return;
  }
  if (type === "wineDying") {
    const actorSeat = eventActorSeat(event);
    const card = event.card || (event.cards || [])[0];
    const exists = card && S.centerStack.some((e) =>
      e.asName === "Wine" && e.card && e.card.uid === card.uid);
    if (card && !exists) {
      const entry = makeCenterEntry(card, actorSeat, "Wine",
        "response", actorSeat);
      setEntryDestination(entry, "discard", null);
      appendCenterEntry(entry, []);
    }
    setDecider(actorSeat);
    return;
  }
  if (type === "bewilderResolved") {
    for (const seat of event.doubterSeats || []) {
      S.bewilderMarks.set(seat, "doubt");
    }
    for (const seat of event.believerSeats || []) {
      S.bewilderMarks.set(seat, "believe");
    }
    renderGated();
    return;
  }
  if (type === "bewilderCleared") {
    // The declared card effect has finished. Marks clear in
    // animation order, behind everything already queued.
    queueClearBewilderMarks();
    return;
  }
  if (type === "phaseLog") {
    S.pendingPhaseLog = event;
    if (event.seat !== null && event.seat !== undefined) {
      setDecider(event.seat);
    }
    return;
  }
  if (type === "bewilderDeclare" || type === "bewilderDeclared") {
    S.bewilderMarks = new Map();
    S.bewilderDeclaration = {
      seat: eventActorSeat(event),
      cardName: event.cardName || event.declaredName || event.name,
    };
    // Engine skillUse announced Bewilder at declaration.
    renderGated();
    return;
  }
  if (type === "delayedSpellResolving") {
    if (event.spellName === "Lightning") {
      S.lightningSeat = event.ownerSeat;
    }
    ensureDelayedCenterEntry(event.spellName, event.ownerSeat,
      event.card);
    setDecider(event.ownerSeat);
    return;
  }
  if (type === "delayedSpellResolved") {
    const pass = /^judgement:(\d+)$/.exec(event.destination || "");
    if (S.centerStack.some((e) => e.kind === "delayedSpell" ||
        e.kind === "judgement" || e.asName === "Negation")) {
      queueJudgementResolution({
        passTo: pass ? Number(pass[1]) : null, holdMs: 420 });
    }
    if (event.spellName === "Lightning") {
      S.lightningSeat = pass ? Number(pass[1]) : null;
    }
    return;
  }
  if (type === "judgementReveal") {
    const delayed = event.delayedSpell;
    if (delayed && DELAYED_SPELLS.includes(delayed.spellName)) {
      ensureDelayedCenterEntry(delayed.spellName,
        delayed.ownerSeat);
    } else if (DELAYED_SPELLS.includes(event.reason)) {
      ensureDelayedCenterEntry(event.reason, event.ownerSeat);
    }
    const exists = S.centerStack.some((e) =>
      e.kind === "judgement" && e.card &&
      e.card.uid === event.cardUid);
    if (!exists && event.card) {
      const entry = makeCenterEntry(event.card, event.ownerSeat,
        event.reason, "judgement", null);
      entry.fromDeck = true;
      entry.flipIn = true;
      entry.handDelta = 0;
      entry.holdCenter = !!delayed ||
        DELAYED_SPELLS.includes(event.reason);
      setEntryDestination(entry, "discard", null);
      if (S.centerStack.length) appendCenterEntry(entry, []);
      else setCenterResolving(entry, []);
    }
    setDecider(event.ownerSeat);
    return;
  }
  if (type === "judgementSwap") {
    // The log handler performs the visible swap; the event
    // only names the decider so the border cannot lag.
    setDecider(event.seat);
    return;
  }
  if (type === "judgementSettled") {
    // A judgement card obtained by skill leaves through the
    // card-taken flight. A discarded one stays on the table
    // until the delayed Spell resolution sweeps it, so the
    // pair leaves together.
    if (event.destination === "discard" &&
        !S.centerStack.some((e) => e.kind === "delayedSpell")) {
      queueCenterSweep((e) => e.kind === "judgement",
        { holdMs: 420 });
    }
    return;
  }
  if (type === "negationWindowStart") {
    // Silent window: border stays on the effect target.
    setDecider(event.targetSeat);
    if (event.delayed && DELAYED_SPELLS.includes(event.spellName)) {
      ensureDelayedCenterEntry(event.spellName,
        event.delayedOwnerSeat !== null &&
        event.delayedOwnerSeat !== undefined
          ? event.delayedOwnerSeat : event.targetSeat,
        event.delayedCard);
    }
    return;
  }
  if (type === "negationPlayed") {
    if (event.delayed && DELAYED_SPELLS.includes(event.spellName)) {
      ensureDelayedCenterEntry(event.spellName,
        event.delayedOwnerSeat !== null &&
        event.delayedOwnerSeat !== undefined
          ? event.delayedOwnerSeat : event.targetSeat,
        event.delayedCard);
    }
    const exists = event.cardUid && S.centerStack.some((e) =>
      e.asName === "Negation" && e.card &&
      e.card.uid === event.cardUid);
    if (!exists && event.card) {
      const entry = makeCenterEntry(event.card, event.seat,
        "Negation", "response");
      appendCenterEntry(entry, []);
    }
    setDecider(event.targetSeat);
    return;
  }
  if (type === "negationWindowEnd") {
    setDecider(event.targetSeat);
    return;
  }
  if (type === "pointsDuelPick") {
    // Picker border before the reveal, second picker included;
    // the chosen card stays hidden until both are down.
    setDecider(event.pickerSeat !== undefined
      ? event.pickerSeat : event.seat);
    return;
  }
  if (type === "discardCost") {
    // Random Attack cards are the resolving stack, never a
    // separate discard-cost lay-down.
    if (event.reason !== "Random Attack") {
      queueDiscardCostEntries(event);
    }
    setDecider(event.seat);
    return;
  }
  if (type === "flameTacticReveal") {
    const exists = S.centerStack.some((e) =>
      e.kind === "flameReveal" && e.card &&
      e.card.uid === event.cardUid);
    if (!exists && event.revealedCard) {
      const entry = makeCenterEntry(event.revealedCard,
        event.targetSeat, event.revealedCard.name,
        "flameReveal", event.targetSeat);
      entry.handDelta = -1;
      entry.returnDelta = 1;
      entry.holdCenter = true;
      setEntryDestination(entry, "hand", event.targetSeat);
      if (event.targetSeat === humanSeat()) {
        S.hiddenHandUids.add(event.revealedCard.uid);
      }
      appendCenterEntry(entry, []);
    }
    setDecider(event.targetSeat);
    setDecider(event.casterSeat);
    return;
  }
  if (type === "flameTacticCost") {
    const exists = S.centerStack.some((e) =>
      e.kind === "flameCost" && e.card &&
      e.card.uid === event.cardUid);
    if (!exists && event.costCard) {
      const entry = makeCenterEntry(event.costCard,
        event.casterSeat, event.costCard.name,
        "flameCost", event.casterSeat);
      entry.handDelta = -1;
      entry.holdCenter = true;
      setEntryDestination(entry, "discard", null);
      appendCenterEntry(entry, []);
    }
    setDecider(event.targetSeat);
    return;
  }
  if (type === "flameTacticResolved") {
    queueFlameCleanup();
    return;
  }
  if (type === "discardPhaseStart") {
    setDecider(event.seat);
    return;
  }
  if (type === "discardPhaseCards") {
    queueDiscardPhaseEntries(event.seat, event.cards || []);
    setDecider(event.seat);
    return;
  }
  if (type === "discardPhaseEnd") return;
  if (type === "phaseSkip") {
    const actor = playerAt(event.seat);
    const name = actor ? actor.name : "";
    const phases = event.skippedPhases || [];
    if (event.skillName === "Godspeed") {
      const mode = phases.includes("Play") ? "play" : "judgementDraw";
      markStructured("Godspeed:" + event.seat + ":" + mode);
      // Structured skillUse announced Godspeed.
      for (const cost of event.costCards || []) {
        markStructured("GodspeedCost:" + event.seat + ":" +
          (cost.name + " " + suitSymbol(cost) + rankLabel(cost.rank)));
      }
      // The equipment cost itself laid face up through the
      // discardCost event that preceded this one.
    } else if (phases.length) {
      // Structured skillUse announced the phase-skip skill.
    }
    setDecider(event.seat);
    return;
  }
  if (type === "godspeedAttack") {
    markStructured("GodspeedAttack:" + event.attackerSeat +
      ":" + event.targetSeat);
    S.actionCtx = { kind: "attack",
      sourceSeat: event.attackerSeat,
      targets: [event.targetSeat], queue: [event.targetSeat],
      queueIndex: 0, cardName: "Attack", godspeed: true };
    queueArrows([[event.attackerSeat, event.targetSeat]]);
    setDecider(event.targetSeat);
    maybeMonarchAsk(event.targetSeat, "Dodge");
    return;
  }
  if (type === "forcedAttackStart") {
    const ctx = S.actionCtx || {};
    if (event.skillName === "Total Chaos") {
      const queue = ctx.kind === "totalChaos" && ctx.queue
        ? ctx.queue : aliveOrderFrom(
            nextAliveSeat(event.sourceSeat), false)
            .filter((seat) => seat !== event.sourceSeat);
      S.actionCtx = { kind: "totalChaos",
        sourceSeat: event.sourceSeat, queue,
        queueIndex: Math.max(0, queue.indexOf(event.attackerSeat)),
        cardName: "Total Chaos",
        attackerSeat: event.attackerSeat,
        nearestSeats: event.nearestSeats || event.victimSeats,
        victimSeat: event.victimSeats &&
          event.victimSeats.length === 1
          ? event.victimSeats[0] : null };
    } else if (event.skillName === "Borrowed Sword") {
      S.actionCtx = { kind: "borrowed",
        sourceSeat: event.sourceSeat,
        holderSeat: event.attackerSeat,
        victimSeat: event.victimSeat,
        targets: [event.attackerSeat],
        cardName: "Borrowed Sword",
        borrowedArrowShown: !!(ctx.borrowedArrowShown) };
    }
    setDecider(event.attackerSeat);
    return;
  }
  if (type === "forcedAttackEnd") {
    if (event.skillName === "Total Chaos" &&
        event.outcome === "attack" &&
        event.targetSeat !== null &&
        event.targetSeat !== undefined) {
      const ctx = S.actionCtx || {};
      S.actionCtx = { kind: "attack",
        sourceSeat: event.attackerSeat,
        targets: [event.targetSeat], queue: [event.targetSeat],
        queueIndex: 0, cardName: "Attack",
        totalChaosQueue: ctx.queue,
        totalChaosSourceSeat: event.sourceSeat,
        totalChaosAttackerSeat: event.attackerSeat };
      queueArrows([[event.attackerSeat, event.targetSeat]]);
      setDecider(event.targetSeat);
      maybeMonarchAsk(event.targetSeat, "Dodge");
    }
    return;
  }
  if (type === "pointsDuelReveal") {
    // Taishi Ci Justice of Heaven: skill arrow lands before
    // the Points Duel reveal popup.
    if (event.skillName === "Justice of Heaven" ||
        playerHasSkill(event.initiatorSeat, "Justice of Heaven")) {
      // Engine skillUse announced Justice of Heaven with its
      // arrow before the duel picks.
    }
    queuePointsDuel({
      initiatorSeat: event.initiatorSeat,
      targetSeat: event.targetSeat,
      initiatorCard: event.initiatorCard,
      targetCard: event.targetCard,
      draw: !!event.draw,
      winnerSeat: event.winnerSeat,
    });
    setDecider(event.initiatorSeat);
    return;
  }
  if (type === "pointsDuelSettled") {
    S.pendingFx.push(() => queueFx(async () => {
      syncDisplayHandCounts();
    }));
    return;
  }
}
function queueDiscardPhaseEntries(seat, cards) {
  const list = (cards || []).filter(Boolean);
  if (!list.length) return false;
  const exists = list.every((card) => S.centerStack.some((e) =>
    e.kind === "discardPhase" && e.card && e.card.uid === card.uid));
  if (exists) return true;
  const entries = list.map((card) => {
    const entry = makeCenterEntry(card, seat, card.name,
      "discardPhase", seat);
    entry.handDelta = -1;
    setEntryDestination(entry, "discard", null);
    return entry;
  });
  const specs = clearCenterStack();
  S.centerStack = [...S.centerStack, ...entries];
  // Laid face up on the public table, held readable, then
  // swept together to the discard pile. Badges drop as each
  // card lands on the table.
  queueCenterEntries(entries, { specs, holdMs: 850,
    sweepAfter: true });
  return true;
}

// Every discard cost laid face up on the public table, held
// readable, then swept to the discard pile. Exact cards and
// origin zones ride the structured event; badges drop as each
// card lands. Serpent Spear cards hold as the Attack cause and
// sweep with the action that follows.
function queueDiscardCostEntries(event) {
  const list = (event.entries && event.entries.length
    ? event.entries
    : (event.cards || []).map((card) => ({ card, zone: "hand" })))
    .filter((e) => e && e.card);
  if (!list.length) return false;
  const fresh = list.filter(({ card }) =>
    !S.centerStack.some((e) => e.card && e.bySeat === event.seat &&
      ((card.uid && e.card.uid === card.uid) ||
        // Yuan Shao Random Attack lays both cards from the log
        // before this cost event names the second one.
        (e.stacked && e.card.name === card.name &&
          e.card.suit === card.suit && e.card.rank === card.rank))));
  if (!fresh.length) return true;
  const serpentStack = event.reason === "Serpent Spear" &&
    fresh.length === 2;
  const entries = fresh.map(({ card, zone }, index) => {
    const entry = makeCenterEntry(card, event.seat,
      serpentStack ? (index === 0 ? "Attack" : null) : card.name,
      serpentStack ? "resolving" : "discardCost", event.seat);
    entry.handDelta = zone === "hand" ? -1 : 0;
    entry.fromDelta = 0;
    entry.costReason = event.reason || null;
    entry.costSweepPending = !event.holdCenter;
    if (serpentStack) {
      entry.stacked = true;
      entry.stackGroup = true;
      entry.activeStack = true;
      entry.stackIndex = index;
    }
    setEntryDestination(entry, "discard", null);
    return entry;
  });
  S.centerStack = [...S.centerStack, ...entries];
  // Face-up hold is 900ms at 1x. holdMs is a base delay that
  // botDelayMs doubles at 1x and scales with the speed dial,
  // so the base is 450.
  queueCenterEntries(entries, { holdMs: 450,
    sweepAfter: !event.holdCenter });
  return true;
}

// ---- Game lifecycle ----
function makeAdapter(token) {
  return {
    onSetup: (info) => onSetup(info, token),
    humanPickGeneral: (options, context) => humanPickGeneral(options, context, token),
    ask: (prompt) => ask(prompt, token),
    onState: (game) => {
      if (token !== S.token) return;
      snapshotSourceRects();
      S.game = game;
      S.promptOverride = null;
      const ps = game.players || [];
      if (ps.length === S.mode && ps.every((p) => generalOf(p))) {
        S.setupActive = false;
        S.pick = null;
      }
      if (!S.setupActive) processNewLogLines();
      // While animations run, seats, hand, log, and border hold
      // their pre-outcome state; only the centre row moves. The
      // border job queues behind the flight and arrow.
      renderGated();
      if (S.setupActive && !S.pick) renderSetupPanel();
      flushPendingFx();
    },
    onMonarchHelp: (event) => {
      if (token !== S.token) return;
      onMonarchHelpEvent(event);
      commitScheduledDecider();
    },
    onBumperHarvest: (event) => {
      if (token !== S.token) return;
      onBumperHarvestEvent(event);
      commitScheduledDecider();
    },
    onDamage: (event) => {
      if (token !== S.token || !event) return;
      S.damageEventCount += 1;
      // Engine skillUse announced Dian Wei Assault with its
      // arrow before the cost and damage.
      queueDamage(event.seat, damageElement(event));
    },
    onSkillUse: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent({ type: "skillUse", ...event });
      commitScheduledDecider();
      flushPendingFx();
    },
    onDoubt: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent({ type: "bewilderDoubt", ...event });
      flushPendingFx();
    },
    onBelieve: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent({ type: "bewilderBelieve", ...event });
      flushPendingFx();
    },
    onRaid: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent({ type: "raid", ...event });
      commitScheduledDecider();
      flushPendingFx();
    },
    onBewilder: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      flushPendingFx();
    },
    onPhaseLog: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      flushPendingFx();
    },
    onDrawCards: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      flushPendingFx();
    },
    onChainState: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      flushPendingFx();
    },
    onAreaSpellArrows: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      flushPendingFx();
    },
    onRandomAttack: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onWineDying: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    yuJiSkipNegation: () => yuJiSkipNegation,
    onPublicAction: (event) => {
      if (token !== S.token || !event) return;
      onPublicActionEvent(event);
    },
    onCardTaken: (event) => {
      if (token !== S.token || !event) return;
      onCardTakenEvent(event);
      commitScheduledDecider();
    },
    onCardsDiscarded: (event) => {
      if (token !== S.token || !event) return;
      // Only whole-zone cleanup empties the hand badge. An
      // equipment replacement discards one equipment card and
      // the hand count stands.
      const emptiesHand = ["elimination", "nirvana",
        "ministerPenalty"].includes(event.reason);
      if (event.cards && event.cards.length) {
        // Bulk cleanup is public too: exact cards face up on
        // the table, then the pile. Badges resync at the sweep.
        queueDiscardCostEntries({ seat: event.seat,
          reason: event.reason,
          entries: event.cards.map((card) =>
            ({ card, zone: "equipment" })) });
      } else {
        queueDiscardFlight(event.seat, event.count,
          emptiesHand ? { targetCount: 0 } : { handDelta: 0 });
      }
      flushPendingFx();
    },
    onSowingDistrust: (event) => {
      if (token !== S.token) return;
      onSowingDistrustEvent(event);
      commitScheduledDecider();
    },
    onDyingRescue: (event) => {
      if (token !== S.token) return;
      onDyingRescueEvent(event);
      commitScheduledDecider();
    },
    // Structured sequence events. Each family handler dedupes
    // against its log line, so either path alone still plays
    // the full sequence.
    onEvent: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onJudgement: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onDelayedSpell: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onNegation: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onDiscardCost: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onFlameTactic: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onDiscardPhase: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onPhaseSkip: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onForcedAttack: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    onPointsDuel: (event) => {
      if (token !== S.token || !event) return;
      onStructuredEvent(event);
      commitScheduledDecider();
      flushPendingFx();
    },
    // Resolution gate for engine outcomes: animations finish,
    // the deferred render lands, and the border dwells on the
    // decider before HP, cards, or death change on screen.
    gate: async (opts) => {
      if (token !== S.token) return new Promise(() => {});
      snapshotSourceRects();
      await waitFxGate(opts || {});
    },
    delay: async (ms) => {
      if (token !== S.token) return new Promise(() => {});
      snapshotSourceRects();
      if (!S.setupActive) processNewLogLines();
      renderGated();
      flushPendingFx();
      await sleep(botDelayMs(typeof ms === "number" ? ms : 700));
      // Bots wait for animations to finish before the next action,
      // with the border dwell measured from its rendered landing.
      await waitFxGate();
    },
    onGameOver: (winner) => {
      if (token !== S.token) return;
      recordCompletedGame(winner);
      sleep(botDelayMs(700)).then(() => {
        if (token === S.token) showGameOver(winner);
      });
    },
  };
}
// End-of-game stat report. One row per player, roles revealed,
// human row highlighted. Attacks read landed/played and Dodges read
// dodged/played. Definitions live with freshStats in src/engine.js.
function signedPoints(points) {
  return (points > 0 ? "+" : "") + points;
}
// Score breakdown for the game over screen: each rubric line that
// occurred, the game total, and the running lifetime total.
function renderScoreBreakdown() {
  const score = S.lastScore;
  if (!score || !Array.isArray(score.lines)) return "";
  const rows = score.lines.map((line) => {
    const count = line.count > 1
      ? ' <span class="scorecount">×' + line.count + "</span>" : "";
    return '<div class="scorerow"><span>' +
      roleColoredText(line.label) + count +
      '</span><b class="' + (line.points < 0 ? "neg" : "pos") + '">' +
      signedPoints(line.points) + "</b></div>";
  }).join("");
  return '<div class="scorebox"><h3>Score</h3>' + rows +
    '<div class="scorerow scoretotal"><span>Game total</span><b>' +
    signedPoints(score.total) + " pts</b></div>" +
    '<div class="scorerow"><span>Lifetime total</span><b>' +
    signedPoints(score.lifetime) + " pts</b></div></div>";
}
function renderGameStats() {
  const box = $("overstats");
  const ps = (S.game && S.game.players) || [];
  if (!ps.length || !ps.some((p) => p.general)) {
    box.innerHTML = "";
    return;
  }
  const num = (p, field) => {
    const v = p.stats && p.stats[field];
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  };
  const winnerSide = S.game && S.game.winner
    ? S.game.winner.side : null;
  const scoreFor = (p) => {
    if (p.isHuman && S.lastScore &&
        Number.isFinite(S.lastScore.total)) {
      return S.lastScore.total;
    }
    // Bots show the tally only, with no breakdown and no
    // winning-streak bonus. The human breakdown above keeps
    // the real streak.
    return computeScore({ role: p.role, mode: S.mode,
      won: winnerSide ? humanWon(p.role, winnerSide) : false,
      streak: 0, eliminated: p.alive === false,
      stats: p.stats || {} }).total;
  };
  const rows = ps.map((p) => {
    const name = playerDisplayName(p) || "Unknown";
    return "<tr" + (p.isHuman ? ' class="humanrow"' : "") + ">" +
      "<td class=\"statname\">" + esc(name) +
      (p.isHuman ? ' <span class="youtag">You</span>' : "") + "</td>" +
      "<td>" + (p.role ? roleChip(p.role) : "") + "</td>" +
      "<td>" + signedPoints(scoreFor(p)) + "</td>" +
      "<td>" + num(p, "ownTurns") + "</td>" +
      "<td>" + num(p, "damageDealt") + "/" +
      num(p, "damageReceived") + "</td>" +
      "<td>" + num(p, "eliminations") + "</td>" +
      "<td>" + num(p, "hpRecovered") + "</td>" +
      "<td>" + num(p, "saves") + "</td>" +
      "<td>" + num(p, "attacksLanded") + "/" + num(p, "attacksPlayed") + "</td>" +
      "<td>" + num(p, "attacksDodged") + "/" + num(p, "dodgesPlayed") + "</td>" +
      "</tr>";
  }).join("");
  box.innerHTML = '<div class="expansionline">' +
    versionLine(!!(S.game && S.game.expansion)) + "</div>" +
    renderScoreBreakdown() +
    '<div class="statwrap"><table class="stattable">' +
    "<thead><tr>" +
    "<th>General</th><th>Role</th><th>Score</th>" +
    "<th>Turns Alive</th><th>Damage dealt/received</th>" +
    "<th>Eliminations</th><th>HP recovered</th><th>Saves</th>" +
    "<th>Attacks landed/played</th><th>Dodges dodged/played</th>" +
    "</tr></thead><tbody>" + rows + "</tbody></table></div>";
}
function showGameOver(winner) {
  recordCompletedGame(winner);
  if (S.gameOverShown) return;
  S.gameOverShown = true;
  const human = humanPlayer();
  const humanVictory = !!(human && winner && winner.side
    && humanWon(human.role, winner.side));
  $("overtitle").textContent = humanVictory
    ? "Congratulations" : "Game Over";
  $("overtext").innerHTML = roleColoredText((winner && winner.text) ||
    (winner && winner.side ? winner.side + " side wins."
      : "The game has ended."));
  renderGameStats();
  $("gameover").classList.add("open");
  render();
}

// ---- Cross-game stats ----
// Completed games persist in localStorage under a versioned key.
// The home Stats screen turns that history into streaks, recent
// form, a win-rate trend, role and general tables, highlights, and
// personal records, so progress stays visible between sessions.
function loadHistory() {
  try {
    return parseHistory(localStorage.getItem(HISTORY_KEY));
  } catch (e) {
    return { version: HISTORY_VERSION, games: [] };
  }
}
function saveHistory(history) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch (e) { /* Storage unavailable: stats last this session only. */ }
}
// Record once per completed game. The game id guard makes the
// delayed overlay, Play again, and re-renders harmless. A game
// abandoned through Home has no winner and never reaches here.
// AI Takeover games still record, since the seat result counts,
// with takeover marked on the record.
function recordCompletedGame(winner) {
  const game = S.game;
  const human = humanPlayer();
  if (!game || !winner || !human || !human.general || !human.role) return;
  if (!S.gameRecordId || S.historyRecordedId === S.gameRecordId) return;
  const turns = human.eliminatedTurn != null
    ? human.eliminatedTurn : (game.turnCount || 0) + 1;
  const won = humanWon(human.role, winner.side);
  const history = loadHistory();
  // The streak bonus counts this win, so it reads the trailing
  // wins already in history before this game records.
  const score = computeScore({
    won,
    role: human.role,
    mode: S.mode,
    streak: won ? streakWithWin(history.games) : 0,
    eliminated: !human.alive,
    stats: human.stats || {},
  });
  const result = appendHistoryRecord(history, {
    id: S.gameRecordId,
    endedAt: Date.now(),
    mode: S.mode,
    role: human.role,
    general: displayNameOf(human.general),
    kingdom: human.kingdom || human.general.kingdom || "",
    won,
    turns,
    eliminationTurn: human.eliminatedTurn != null
      ? human.eliminatedTurn : null,
    takeover: S.takeoverUsed === true,
    expansion: !!(game.expansion ?? S.gameExpansion),
    score,
    stats: human.stats || {},
  });
  saveHistory(result.history);
  S.historyRecordedId = S.gameRecordId;
  const lifetime = result.history.games
    .reduce((sum, g) => sum + (g.score ? g.score.total : 0), 0);
  S.lastScore = { ...score, lifetime };
}
let statsMode = "all";
let statsResetArmed = false;
let scoreChartMode = "pergame";
function pct(rate) { return Math.round((rate || 0) * 100) + "%"; }
function avg1(value) {
  return (Math.round((value || 0) * 10) / 10).toFixed(1);
}
function trendChart(trend) {
  // Last 20 points, percent axis labelled every quarter.
  const shown = (trend || []).slice(-20);
  if (shown.length < 2) {
    return '<div class="statsnote">Play a few games and your ' +
      'win-rate trend appears here.</div>';
  }
  const width = 560;
  const height = 190;
  const left = 52;
  const right = 16;
  const top = 12;
  const bottom = 50;
  const x = (i) => left + (width - left - right) *
    i / (shown.length - 1);
  const y = (rate) => top + (height - top - bottom) * (1 - rate);
  const points = shown.map((point, i) =>
    x(i).toFixed(1) + "," + y(point.winRate).toFixed(1)).join(" ");
  const last = shown[shown.length - 1];
  const grid = [0, 0.25, 0.5, 0.75, 1].map((rate) =>
    '<line x1="' + left + '" y1="' + y(rate).toFixed(1) +
    '" x2="' + (width - right) + '" y2="' + y(rate).toFixed(1) +
    '" class="trendgrid"></line>' +
    '<text x="' + (left - 8) + '" y="' + (y(rate) + 5).toFixed(1) +
    '" class="trendaxis" text-anchor="end">' +
    Math.round(rate * 100) + "%</text>").join("");
  const ticks = [0, Math.floor((shown.length - 1) / 2),
    shown.length - 1].filter((v, i, a) => a.indexOf(v) === i)
    .map((i) => '<text x="' + x(i).toFixed(1) + '" y="' +
      (height - 28) + '" class="trendaxis" text-anchor="' +
      (i === 0 ? "start" : i === shown.length - 1 ? "end" : "middle") +
      '">' + (i + 1) + "</text>").join("") +
    '<text x="' + ((left + width - right) / 2) + '" y="' +
    (height - 8) + '" class="trendaxis" text-anchor="middle">' +
    "Games</text>";
  return '<svg class="trendchart" viewBox="0 0 ' + width + " " + height +
    '" role="img" aria-label="Rolling win rate, last 20 games">' +
    grid +
    '<polyline points="' + points + '" class="trendline"></polyline>' +
    '<circle cx="' + x(shown.length - 1).toFixed(1) + '" cy="' +
    y(last.winRate).toFixed(1) +
    '" r="4" class="trenddot"></circle>' + ticks + "</svg>" +
    '<div class="statsnote">Rolling win rate over the last 10 ' +
    "games, last " + shown.length + " points. Now " +
    pct(last.winRate) + ".</div>";
}
// v3.1.0 stats computed in the UI from raw history records:
// points graph over all games, Recent Form last 40, and the
// roles matrix by mode. History aggregation stays untouched.
function allGamesScoreChart(games) {
  const series = { 5: [], 6: [], 7: [], 8: [] };
  const cumulative = { 5: 0, 6: 0, 7: 0, 8: 0 };
  let unscoredGames = 0;
  for (const game of games || []) {
    if (!game.score || !series[game.mode]) {
      if (!game.score) unscoredGames++;
      continue;
    }
    cumulative[game.mode] += game.score.total;
    series[game.mode].push({
      index: series[game.mode].length + 1,
      mode: game.mode, points: game.score.total,
      cumulative: cumulative[game.mode], won: game.won,
      general: game.general, role: game.role,
      expansion: game.expansion === true,
    });
  }
  return { series, unscoredGames };
}
function recentFormGames(games, mode) {
  const wanted = mode === "all" ? null : Number(mode);
  return (games || [])
    .filter((game) => !wanted || game.mode === wanted)
    .slice(-40);
}
function rolesMatrix(games) {
  const roles = ["Monarch", "Minister", "Rebel", "Turncoat"];
  return [5, 6, 7, 8].map((mode) => ({
    mode,
    cells: roles.map((role) => {
      const played = (games || []).filter((game) =>
        game.mode === mode && game.role === role);
      const wins = played.filter((game) => game.won).length;
      return { role, games: played.length, wins,
        winRate: played.length ? wins / played.length : null };
    }),
  }));
}
function chartAxisTicks(maxIndex) {
  if (maxIndex <= 1) return [1];
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
  const step = steps.find((value) =>
    Math.floor((maxIndex - 1) / value) <= 5) || 1000;
  const ticks = [];
  for (let tick = 1; tick <= maxIndex; tick += step) ticks.push(tick);
  if (ticks[ticks.length - 1] !== maxIndex &&
      maxIndex - ticks[ticks.length - 1] >= step / 2) {
    ticks.push(maxIndex);
  }
  return ticks;
}
// Per-mode points line chart over all games. Each mode
// indexes by games within that mode. Per game is the
// default; Cumulative is the second toggle.
function scoreChart(chart) {
  const modes = [5, 6, 7, 8];
  const series = modes.map((mode) => chart.series[mode] || []);
  const total = series.reduce((sum, line) => sum + line.length, 0);
  const toggle = [["pergame", "Per game"],
    ["cumulative", "Cumulative"]].map(([value, label]) =>
    '<button type="button" class="segment' +
    (scoreChartMode === value ? " selected" : "") +
    '" data-score-chart="' + value + '">' + label + "</button>").join("");
  const head = '<div class="scorecharthead">' +
    '<div class="scorelegend">' +
    modes.map((mode) =>
      '<span class="legenditem"><i class="legendline mode' +
      mode + '"></i>' + MODE_LABELS[mode] + "</span>").join("") +
    "</div>" +
    '<div class="segmented scorecharttoggle" role="group" ' +
    'aria-label="Points chart">' + toggle + "</div></div>";
  let note = "";
  if (chart.unscoredGames) {
    note = '<div class="statsnote">' + chart.unscoredGames +
      " earlier game" + (chart.unscoredGames === 1 ? "" : "s") +
      " predate scoring and sit out the points chart.</div>";
  }
  if (!total) {
    return head + '<div class="statsnote">Finish a game and your ' +
      "points line starts here.</div>" + note;
  }
  const valueOf = (point) => scoreChartMode === "cumulative"
    ? point.cumulative : point.points;
  const values = [0];
  const maxIndex = Math.max(1,
    ...series.map((line) => line.length));
  for (const line of series) {
    for (const point of line) values.push(valueOf(point));
  }
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 5; max += 5; }
  const padY = Math.max(2, (max - min) * 0.12);
  min -= padY;
  max += padY;
  const width = 560;
  const height = 212;
  const left = 52;
  const right = 16;
  const top = 12;
  const bottom = 52;
  const x = (index) => maxIndex <= 1
    ? left + (width - left - right) / 2
    : left + (width - left - right) * (index - 1) / (maxIndex - 1);
  const y = (value) => top + (height - top - bottom) *
    (max - value) / (max - min);
  const lines = modes.map((mode, i) => {
    const line = series[i];
    if (!line.length) return "";
    const points = line.map((point, i) =>
      x(i + 1).toFixed(1) + "," + y(valueOf(point)).toFixed(1)
    ).join(" ");
    const dots = line.map((point, i) =>
      '<circle cx="' + x(i + 1).toFixed(1) + '" cy="' +
      y(valueOf(point)).toFixed(1) + '" r="3" class="scoredot mode' +
      mode + '"><title>' + mode + "P game " + (i + 1) +
      " of " + line.length + " · " +
      esc(generalDisplayName(point.general)) +
      " · " + esc(point.role) + " · " +
      expansionLabel(point.expansion) + " · " +
      signedPoints(point.points) + " pts</title></circle>").join("");
    return (line.length > 1
      ? '<polyline points="' + points + '" class="scoreline mode' +
        mode + '"></polyline>'
      : "") + dots;
  }).join("");
  const svg = '<svg class="scorechart" viewBox="0 0 ' + width + " " +
    height + '" role="img" aria-label="Points by game mode">' +
    '<line x1="' + left + '" y1="' + y(0).toFixed(1) + '" x2="' +
    (width - right) + '" y2="' + y(0).toFixed(1) +
    '" class="scorezero"></line>' +
    '<text x="' + (left - 6) + '" y="' + (y(max - padY) + 4).toFixed(1) +
    '" class="scoreaxis" text-anchor="end">' +
    Math.round(max - padY) + "</text>" +
    '<text x="' + (left - 6) + '" y="' + (y(0) + 4).toFixed(1) +
    '" class="scoreaxis" text-anchor="end">0</text>' +
    '<text x="' + (left - 6) + '" y="' + (y(min + padY) + 4).toFixed(1) +
    '" class="scoreaxis" text-anchor="end">' +
    Math.round(min + padY) + "</text>" +
    chartAxisTicks(maxIndex)
      .map((tick) => '<text x="' + x(tick).toFixed(1) + '" y="' +
        (height - 30) + '" class="scoreaxis" text-anchor="' +
        (tick === 1 ? "start" : tick === maxIndex ? "end" : "middle") +
        '">' + tick + "</text>").join("") +
    '<text x="' + ((left + width - right) / 2) + '" y="' +
    (height - 8) + '" class="scoreaxis scoreaxistitle" ' +
    'text-anchor="middle">' +
    "Games within mode, all games</text>" + lines + "</svg>";
  return head + svg + note;
}
function recordLine(label, record, suffix) {
  if (!record) return "";
  return '<div class="recordrow"><span>' + esc(label) + "</span><b>" +
    record.value + esc(suffix || "") + "</b><span>" +
    esc(generalDisplayName(record.general)) + " · " + roleText(record.role) + " · " +
    record.mode + "P · " +
    expansionLabel(record.expansion) + "</span></div>";
}
function renderHistoryStats() {
  const body = $("statsbody");
  const history = loadHistory();
  const agg = aggregateHistory(history.games, statsMode);
  const tabs = [["all", "All"], ["5", "Five-Player"],
    ["6", "Six-Player"], ["7", "Seven-Player"],
    ["8", "Eight-Player"]].map(([value, label]) =>
    '<button type="button" class="segment' +
    (String(statsMode) === value ? " selected" : "") +
    '" data-stats-mode="' + value + '">' + label + "</button>").join("");
  let html = '<div class="segmented statstabs" role="group" ' +
    'aria-label="Game mode">' + tabs + "</div>";
  if (!agg.summary.games) {
    html += '<div class="statsempty"><h3>No games yet</h3>' +
      "<p>Finish a game and your record starts here: streaks, " +
      "roles, generals, and personal bests.</p></div>";
    body.innerHTML = html;
    wireStatsControls();
    return;
  }
  const streak = agg.streaks.currentType === "W"
    ? agg.streaks.current + " win" + (agg.streaks.current === 1 ? "" : "s")
    : agg.streaks.current + " loss" +
      (agg.streaks.current === 1 ? "" : "es");
  const cards = [
    ["Games", agg.summary.games],
    ["Wins", agg.summary.wins + " · " + pct(agg.summary.winRate)],
    ["Current streak", streak],
    ["Best win streak", agg.streaks.bestWin],
    ...[5, 6, 7, 8].map((mode) => [MODE_LABELS[mode],
      agg.byMode[mode].games + " games · " +
      pct(agg.byMode[mode].winRate)]),
    [statsMode === "all" ? "Lifetime points" : "Points",
      signedPoints(agg.scoring.total) + " pts"],
    ["Avg points / game", agg.scoring.scoredGames
      ? avg1(agg.scoring.average) : "-"],
    ["Best game", agg.scoring.best
      ? signedPoints(agg.scoring.best.value) + " pts" : "-"],
  ].map(([label, value]) => '<div class="statcard"><span>' +
    esc(label) + "</span><b>" + esc(value) + "</b></div>").join("");
  html += '<div class="statcards">' + cards + "</div>";
  html += '<div class="statssection"><h3>Points</h3>' +
    scoreChart(allGamesScoreChart(history.games)) + "</div>";
  const dots = recentFormGames(history.games, statsMode)
    .map((game) =>
    '<span class="formdot ' + (game.won ? "win" : "loss") + " " +
    String(game.role || "unknown").toLowerCase() +
    '" title="' + esc(generalDisplayName(game.general)) + " · " + esc(game.role) +
    " · " + expansionLabel(game.expansion) +
    '">' + (game.won ? "W" : "L") + "</span>").join("");
  html += '<div class="statssection"><h3>Recent form (last 40)</h3>' +
    '<div class="formdots">' + dots + "</div>" +
    trendChart(agg.trend) + "</div>";
  const roleRows = rolesMatrix(history.games).map((row) =>
    "<tr><th>" + MODE_LABELS[row.mode] + "</th>" +
    row.cells.map((cell) => "<td>" + (cell.games
      ? cell.games + " games · " + pct(cell.winRate) : "-") +
      "</td>").join("") + "</tr>").join("");
  html += '<div class="statssection"><h3>Roles</h3>' +
    '<div class="statwrap"><table class="stattable rolematrix">' +
    "<thead><tr><th>Mode</th>" +
    ["Monarch", "Minister", "Rebel", "Turncoat"]
      .map((role) => "<th>" + roleChip(role) + "</th>").join("") +
    "</tr></thead><tbody>" + roleRows +
    "</tbody></table></div></div>";
  const most = agg.highlights.mostPlayed;
  const best = agg.highlights.bestGeneral;
  html += '<div class="statssection"><h3>Highlights</h3>' +
    '<div class="statcards highlightcards">' +
    '<div class="statcard"><span>Most played</span><b>' +
    esc(generalDisplayName(most.general)) + " · " + most.games + "</b></div>" +
    '<div class="statcard"><span>Best general' +
    (agg.highlights.bestGeneralMinGames > 1
      ? " (3+ games)" : "") + '</span><b>' + esc(generalDisplayName(best.general)) +
    " · " + pct(best.winRate) + "</b></div></div>" +
    '<div class="records">' +
    recordLine("Most damage in a game", agg.records.mostDamage) +
    recordLine("Most eliminations", agg.records.mostEliminations) +
    recordLine("Longest survival", agg.records.longestSurvival,
      " turns") +
    recordLine("Most saves", agg.records.mostSaves) +
    "</div></div>";
  const rows = agg.generals.map((row) => {
    const roles = Object.entries(row.roles)
      .sort((a, b) => b[1] - a[1])
      .map(([role, count]) => roleText(role) + " ×" + count).join(", ");
    return "<tr><td class=\"statname\">" + esc(generalDisplayName(row.general)) + "</td>" +
      "<td>" + row.games + "</td><td class=\"rolescell\">" +
      roles + "</td><td>" + row.wins + "-" + row.losses +
      "</td><td>" + pct(row.winRate) + "</td><td>" +
      row.damageDealt + "</td><td>" + row.damageReceived +
      "</td><td>" + row.hpRecovered + "</td><td>" +
      avg1(row.avgTurns) + "</td><td>" +
      (row.expansionGames || 0) +
      " Strategem of Warfare Expansion / " +
      (row.standardGames || 0) + " Basic</td></tr>";
  }).join("");
  html += '<div class="statssection"><h3>Generals</h3>' +
    '<div class="statwrap generalwrap"><table class="stattable">' +
    "<thead><tr><th>General</th><th>Played</th><th>Roles</th>" +
    "<th>W-L</th><th>Win rate</th><th>Damage dealt</th>" +
    "<th>Damage received</th><th>HP recovered</th>" +
    "<th>Avg turns</th><th>Version</th></tr></thead><tbody>" + rows +
    "</tbody></table></div></div>";
  html += '<div class="statsfoot">' +
    (statsResetArmed
      ? '<span>Erase all stats?</span>' +
        '<button type="button" class="pillbtn primary" ' +
        'id="confirmresetstats">Erase</button>' +
        '<button type="button" class="pillbtn glass" ' +
        'id="cancelresetstats">Keep</button>'
      : '<button type="button" class="statsreset" ' +
        'id="resetstats">Reset stats</button>') +
    "</div>";
  body.innerHTML = html;
  wireStatsControls();
}
function wireStatsControls() {
  document.querySelectorAll("[data-stats-mode]").forEach((button) => {
    button.onclick = () => {
      statsMode = button.dataset.statsMode === "all"
        ? "all" : Number(button.dataset.statsMode);
      statsResetArmed = false;
      renderHistoryStats();
    };
  });
  document.querySelectorAll("[data-score-chart]").forEach((button) => {
    button.onclick = () => {
      scoreChartMode = button.dataset.scoreChart;
      renderHistoryStats();
    };
  });
  const reset = $("resetstats");
  if (reset) reset.onclick = () => {
    statsResetArmed = true;
    renderHistoryStats();
  };
  const confirm = $("confirmresetstats");
  if (confirm) confirm.onclick = () => {
    try { localStorage.removeItem(HISTORY_KEY); } catch (e) { /* gone */ }
    statsResetArmed = false;
    renderHistoryStats();
  };
  const cancel = $("cancelresetstats");
  if (cancel) cancel.onclick = () => {
    statsResetArmed = false;
    renderHistoryStats();
  };
}
function openStats() {
  statsResetArmed = false;
  renderHistoryStats();
  $("statsview").classList.add("open");
}
function closeStats() {
  $("statsview").classList.remove("open");
}

function showGameError(err) {
  console.error(err);
  $("overtitle").textContent = "Game error";
  $("overtext").textContent = String((err && err.message) || err) +
    " Play again starts a new game.";
  $("overstats").innerHTML = "";
  $("gameover").classList.add("open");
}
function closeAllOverlays() {
  closeHeadMenu(false);
  closeModal();
  closeRolePopup();
  $("sheet").classList.remove("open");
  $("logdrawer").classList.remove("open");
  $("menupopup").classList.remove("open");
  $("rulesview").classList.remove("open");
  $("settingsview").classList.remove("open");
  $("statsview").classList.remove("open");
  $("gameover").classList.remove("open");
}
function goHome() {
  clearPauseReasons();
  aiTakeover = false;
  takeoverSeq++;
  document.body.classList.remove("takeover");
  updateTakeoverButton();
  S.token++;
  S.game = null;
  S.pending = null;
  S.pick = null;
  S.setup = null;
  S.setupActive = false;
  S.myPickedGeneral = null;
  S.promptOverride = null;
  S.lastPlayedKey = null;
  S.skillSelection = null;
  S.negationSkip = null;
  S.lastSowingLine = null;
  S.publicReveal = null;
  resetTracker();
  document.body.classList.remove("ingame", "prompt-active",
    "bumper-open", "sowing-open");
  closeAllOverlays();
  $("startscreen").classList.add("open");
  render();
}
function startGame() {
  clearPauseReasons();
  aiTakeover = false;
  takeoverSeq++;
  document.body.classList.remove("takeover");
  updateTakeoverButton();
  const token = ++S.token;
  S.gameExpansion = S.expansion === true;
  S.game = null;
  S.pending = null;
  S.pick = null;
  S.setup = { step: 1, humanRole: null, monarchSeat: undefined,
    monarchGeneral: null, expansion: S.gameExpansion };
  S.setupActive = true;
  S.speculation = new Map();
  S.manualLabels = new Set();
  S.autoLabelTracker = createAutoLabelTracker();
  S.myPickedGeneral = null;
  S.promptOverride = null;
  S.lastPlayedKey = null;
  S.skillSelection = null;
  S.negationSkip = null;
  S.lastSowingLine = null;
  S.publicReveal = null;
  S.gameOverShown = false;
  S.gameRecordId = Date.now().toString(36) + "-" + token + "-" +
    Math.floor(Math.random() * 1e9).toString(36);
  S.takeoverUsed = false;
  S.lastScore = null;
  resetTracker();
  document.body.classList.remove("prompt-active",
    "bumper-open", "sowing-open");
  document.body.classList.add("ingame");
  closeAllOverlays();
  $("startscreen").classList.remove("open");
  render();
  renderSetupPanel();
  let game;
  try {
    game = new Game({
      adapter: makeAdapter(token),
      rng: seededRng((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0),
      playerCount: S.mode,
      humanSeat: 0,
      expansion: S.gameExpansion,
    });
  } catch (err) {
    if (token === S.token) showGameError(err);
    return;
  }
  S.game = game;
  syncSettingsToGame();
  render();
  renderSetupPanel();
  game.run().then(() => {
    if (token === S.token && game.winner) {
      recordCompletedGame(game.winner);
      showGameOver(game.winner);
    }
  }).catch((err) => {
    if (token === S.token) showGameError(err);
  });
}
// ---- Game Rules view ----
// Tiny markdown renderer for RULES_MARKDOWN: headings, tables, bullet and
// numbered lists, bold, and inline code. Text is escaped first, so the
// rules file can never inject markup.
function rulesInline(text) {
  return colorizeRoleNamesInHTML(esc(text)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>"));
}
function markdownToHTML(markdown) {
  const lines = markdown.split("\n");
  const out = [];
  let paragraph = [];
  let list = null;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    let html = "";
    for (const line of paragraph) {
      const startsStep = /^\(\d+\)/.test(line) || /^Phase \d+:/.test(line);
      if (html && startsStep) html += "<br>";
      else if (html) html += " ";
      html += rulesInline(line);
    }
    out.push("<p>" + html + "</p>");
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    out.push("<" + list.tag + ">" + list.items.map((item) =>
      "<li>" + rulesInline(item) + "</li>").join("") + "</" + list.tag + ">");
    list = null;
  };
  const flushAll = () => { flushParagraph(); flushList(); };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) { flushAll(); continue; }
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      flushAll();
      const level = heading[1].length + 1;
      out.push("<h" + level + ">" + rulesInline(heading[2]) + "</h" + level + ">");
      continue;
    }
    if (line.startsWith("|") && i + 1 < lines.length &&
        /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      flushAll();
      const cells = (row) => row.replace(/^\||\|$/g, "").split("|")
        .map((cell) => cell.trim());
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(cells(lines[i].trim()));
        i++;
      }
      i--;
      out.push('<div class="rulestablewrap"><table><thead><tr>' +
        head.map((cell) => "<th>" + rulesInline(cell) + "</th>").join("") +
        "</tr></thead><tbody>" + rows.map((row) => "<tr>" +
          row.map((cell) => "<td>" + rulesInline(cell) + "</td>").join("") +
          "</tr>").join("") + "</tbody></table></div>");
      continue;
    }
    const bullet = line.match(/^[-•]\s+(.*)$/);
    const numbered = line.match(/^\d+\.\s+(.*)$/);
    if (bullet || numbered) {
      flushParagraph();
      const tag = bullet ? "ul" : "ol";
      if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
      list.items.push((bullet || numbered)[1]);
      continue;
    }
    if (list && /^\s/.test(raw)) {
      list.items[list.items.length - 1] += " " + line;
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushAll();
  return out.join("\n");
}
let rulesRendered = false;
function openRules() {
  if (!rulesRendered) {
    $("rulesbody").innerHTML = markdownToHTML(RULES_MARKDOWN);
    rulesRendered = true;
  }
  closeHeadMenu(false);
  setPaused(true, "panel");
  $("rulesview").classList.add("open");
}
function closeRules() {
  $("rulesview").classList.remove("open");
  setPaused(false, "panel");
  openHeadMenu();
}

// ---- Settings view ----
// Rows render from SETTING_DEFS, so a future control is one new definition
// plus its use site. Segmented controls save on tap and apply at once.
function renderSettings() {
  const body = $("settingsbody");
  body.innerHTML = "";
  for (const def of SETTING_DEFS) {
    const row = document.createElement("div");
    row.className = "settingrow";
    const text = document.createElement("div");
    text.className = "settingtext";
    const label = document.createElement("div");
    label.className = "settinglabel";
    label.textContent = def.label;
    const description = document.createElement("div");
    description.className = "settingdesc";
    description.textContent = def.description;
    text.appendChild(label);
    text.appendChild(description);
    row.appendChild(text);
    if (def.type === "toggle") {
      const control = document.createElement("div");
      control.className = "segmented";
      control.setAttribute("role", "group");
      control.setAttribute("aria-label", def.label);
      for (const option of [{ label: "On", value: true },
          { label: "Off", value: false }]) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "segment" +
          (settings[def.key] === option.value ? " selected" : "");
        b.textContent = option.label;
        b.setAttribute("aria-pressed",
          settings[def.key] === option.value ? "true" : "false");
        b.onclick = () => {
          settings[def.key] = option.value;
          saveSettings();
          renderSettings();
        };
        control.appendChild(b);
      }
      const wrap = document.createElement("div");
      wrap.className = "settingcontrol";
      wrap.appendChild(control);
      row.appendChild(wrap);
    } else if (def.type === "segmented") {
      const control = document.createElement("div");
      control.className = "segmented";
      control.setAttribute("role", "group");
      control.setAttribute("aria-label", def.label);
      for (const option of def.options) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "segment" +
          (settings[def.key] === option.value ? " selected" : "");
        b.textContent = option.label;
        b.setAttribute("aria-pressed",
          settings[def.key] === option.value ? "true" : "false");
        b.onclick = () => {
          settings[def.key] = option.value;
          saveSettings();
          renderSettings();
        };
        control.appendChild(b);
      }
      const value = document.createElement("div");
      value.className = "settingvalue";
      value.textContent = def.valueText
        ? def.valueText(settings[def.key]) : "";
      const wrap = document.createElement("div");
      wrap.className = "settingcontrol";
      wrap.appendChild(control);
      wrap.appendChild(value);
      row.appendChild(wrap);
    }
    body.appendChild(row);
  }
}
function openSettings() {
  renderSettings();
  closeHeadMenu(false);
  setPaused(true, "panel");
  $("settingsview").classList.add("open");
}
function closeSettings() {
  $("settingsview").classList.remove("open");
  setPaused(false, "panel");
  openHeadMenu();
}


// Pause icon beside the hamburger and speed dial under it.
// The button holds its own pause reason. Closing the dropdown
// by hamburger, outside tap, or Escape never clears it; only
// the explicit Resume item clears every hold. The log drawer
// still adds and removes no reason at all.
function updatePauseButton() {
  const btn = $("pausebtn");
  if (!btn) return;
  btn.innerHTML = paused
    ? '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M8 5v14l11-7z"></path></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M7 5h4v14H7zM13 5h4v14h-4z"></path></svg>';
  btn.setAttribute("aria-label", paused ? "Resume" : "Pause");
  btn.setAttribute("aria-pressed", paused ? "true" : "false");
  btn.title = paused ? "Resume" : "Pause";
  btn.classList.toggle("paused-on", paused);
}
function togglePauseButton() {
  closeSpeedMenu();
  if (pauseReasons.has("button")) {
    setPaused(false, "button");
    return;
  }
  if (!paused) {
    setPaused(true, "button");
    return;
  }
  // Paused by the dropdown or the away hold alone: resume
  // through the same path as Resume. A panel overlay keeps
  // its hold; the button never resumes behind Settings,
  // Game Rules, or the leave confirmation.
  const panelOpen = $("rulesview").classList.contains("open") ||
    $("settingsview").classList.contains("open") ||
    $("menupopup").classList.contains("open");
  if (panelOpen || pauseReasons.has("panel")) {
    setPaused(true, "button");
    return;
  }
  closeHeadMenu();
}
function updateSpeedButton() {
  const btn = $("speedbtn");
  if (btn) {
    btn.textContent = (settings.botSpeed || 1) + "x";
    btn.title = "Bot speed " + (settings.botSpeed || 1) +
      "x. Tap to change.";
    btn.setAttribute("aria-label", btn.title);
  }
  const menu = $("speedmenu");
  if (menu) {
    menu.querySelectorAll("[data-speed]").forEach((item) => {
      const active = Number(item.dataset.speed) ===
        (settings.botSpeed || 1);
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }
}
function closeSpeedMenu() {
  const menu = $("speedmenu");
  if (menu) menu.classList.remove("open");
  const btn = $("speedbtn");
  if (btn) btn.setAttribute("aria-expanded", "false");
}
function toggleSpeedMenu() {
  closeHeadMenu();
  const menu = $("speedmenu");
  if (!menu) return;
  if (menu.classList.contains("open")) {
    closeSpeedMenu();
    return;
  }
  if (!menu.children.length) {
    for (const option of BOT_SPEED_OPTIONS) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "speeditem";
      item.dataset.speed = option.value;
      item.textContent = option.label;
      item.onclick = (ev) => {
        ev.stopPropagation();
        settings.botSpeed = option.value;
        saveSettings();
        closeSpeedMenu();
        if ($("settingsview").classList.contains("open")) {
          renderSettings();
        }
      };
      menu.appendChild(item);
    }
  }
  updateSpeedButton();
  menu.classList.add("open");
  const btn = $("speedbtn");
  if (btn) btn.setAttribute("aria-expanded", "true");
}

// ---- Chrome wiring ----
// Strategem of Warfare Expansion home toggle, under the mode
// tiles. Remembered in localStorage across visits.
function renderExpansionToggle() {
  const btn = $("expansiontoggle");
  if (!btn) return;
  btn.setAttribute("aria-pressed", S.expansion ? "true" : "false");
  btn.classList.toggle("on", !!S.expansion);
  const state = $("expansionstate");
  if (state) state.textContent = S.expansion ? "On" : "Off";
  document.body.classList.toggle("expansion-on", !!S.expansion);
}
const expansionToggleBtn = $("expansiontoggle");
if (expansionToggleBtn) {
  expansionToggleBtn.onclick = () => {
    S.expansion = !S.expansion;
    saveBooleanPref(EXPANSION_PREF_KEY, S.expansion);
    renderExpansionToggle();
    render();
  };
}
renderExpansionToggle();
document.querySelectorAll(".modecard").forEach((card) => {
  card.onclick = () => {
    S.mode = Number(card.dataset.mode);
    document.querySelectorAll(".modecard").forEach((c) =>
      c.classList.toggle("selected", c === card));
    render();
  };
});
$("startbtn").onclick = startGame;
// Hamburger dropdown, top to bottom: Home Page, Game Rules,
// Settings, AI Takeover, Resume. The hamburger itself implies
// the menu, so there is no Menu item and no Fullscreen item.
// Opening the dropdown pauses the game. Resume is an explicit
// command and clears every pause hold. The hamburger again or
// an outside tap closes only the dropdown hold. Game Rules,
// Settings, and the leave confirmation keep the game paused
// behind them and return to the dropdown when closed.
function updateHeadMenuContext() {
  const atHome = $("startscreen").classList.contains("open");
  for (const id of ["homebtn", "takeoverbtn", "resumebtn"]) {
    const item = $(id);
    if (item) item.style.display = atHome ? "none" : "";
  }
}
function openHeadMenu() {
  closeSpeedMenu();
  setPaused(true, "menu");
  updateHeadMenuContext();
  $("headmenu").classList.add("open");
  $("hamburgerbtn").setAttribute("aria-expanded", "true");
}
function closeHeadMenu(resume = true) {
  $("headmenu").classList.remove("open");
  $("hamburgerbtn").setAttribute("aria-expanded", "false");
  if (resume) {
    // Ordinary dropdown closes release only the dropdown hold
    // and the away-return cue. A pause-button hold or a panel
    // hold survives untouched.
    setPaused(false, "menu");
    setPaused(false, "away");
    scheduleTakeoverAnswer();
  }
}
function resumeGame() {
  // Jason ruling: hamburger Resume means resume. It clears
  // every hold, button, panel, away, and menu alike, and
  // closes any panel overlay so play never resumes behind one.
  // Panel closing and outside taps keep independent holds.
  $("headmenu").classList.remove("open");
  $("hamburgerbtn").setAttribute("aria-expanded", "false");
  $("settingsview").classList.remove("open");
  $("rulesview").classList.remove("open");
  $("menupopup").classList.remove("open");
  clearPauseReasons();
  scheduleTakeoverAnswer();
}
function toggleHeadMenu() {
  if ($("headmenu").classList.contains("open")) closeHeadMenu();
  else openHeadMenu();
}
// Compatibility names for the smoke-test hook: the dropdown
// is the paused signal now, opened by hand or on away return.
function openMenu() { openHeadMenu(); }
function closeMenu() {
  $("menupopup").classList.remove("open");
  setPaused(false, "panel");
  closeHeadMenu();
}
// Real holding away from the foreground. Leaving the app,
// locking the screen, or switching tabs adds the "away"
// pause reason, so bot timers, the animation queue, arrows,
// and prompts hold exactly instead of crawling under browser
// throttling and bursting on return. Coming back keeps the
// game paused and opens the hamburger dropdown as the visual
// signal; Resume clears every hold, while an outside tap
// releases only the dropdown and away holds. A
// notification banner never hides the page, so it never
// pauses. The home screen is exempt: no pause, no dropdown
// there. Setup screens hold like gameplay.
function onAwayHidden() {
  if (!document.body.classList.contains("ingame")) return;
  setPaused(true, "away");
}
function onAwayVisible() {
  if (!pauseReasons.has("away")) return;
  if (!document.body.classList.contains("ingame")) {
    setPaused(false, "away");
    return;
  }
  // Every overlay stays exactly as left. Game Rules, Settings,
  // and the leave confirmation hold the panel reason; the log
  // drawer holds no reason and changes none, so it stays open
  // over the paused game and closing it returns to that state.
  if ($("rulesview").classList.contains("open") ||
      $("settingsview").classList.contains("open") ||
      $("menupopup").classList.contains("open")) {
    setPaused(true, "panel");
    return;
  }
  openHeadMenu();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) onAwayHidden();
  else onAwayVisible();
});
window.addEventListener("pagehide", onAwayHidden);
window.addEventListener("pageshow", onAwayVisible);
$("hamburgerbtn").onclick = toggleHeadMenu;
if ($("pausebtn")) $("pausebtn").onclick = (ev) => {
  ev.stopPropagation();
  togglePauseButton();
};
if ($("speedbtn")) $("speedbtn").onclick = (ev) => {
  ev.stopPropagation();
  toggleSpeedMenu();
};
updatePauseButton();
updateSpeedButton();
$("statsbtn").onclick = openStats;
$("closestats").onclick = closeStats;
$("statsview").onclick = (ev) => {
  if (ev.target === $("statsview")) closeStats();
};
$("endbtn").onclick = () => {
  if (S.pending && S.pending.kind === "playAction") {
    finishPending({ endTurn: true });
  }
};
$("takeoverbtn").onclick = () => {
  setAiTakeover(!aiTakeover);
  closeHeadMenu();
};
$("resumebtn").onclick = resumeGame;
$("menupopup").onclick = (ev) => {
  if (ev.target === $("menupopup")) cancelHome();
};
$("homebtn").onclick = () => {
  closeHeadMenu(false);
  setPaused(true, "panel");
  $("menupopup").classList.add("open");
};
function cancelHome() {
  $("menupopup").classList.remove("open");
  setPaused(false, "panel");
  openHeadMenu();
}
$("cancelhome").onclick = cancelHome;
$("confirmhome").onclick = goHome;
$("rulesbtn").onclick = openRules;
$("closerules").onclick = closeRules;
$("rulesview").onclick = (ev) => {
  if (ev.target === $("rulesview")) closeRules();
};
$("settingsbtn").onclick = openSettings;
$("closesettings").onclick = closeSettings;
$("settingsview").onclick = (ev) => {
  if (ev.target === $("settingsview")) closeSettings();
};
$("playagainbtn").onclick = startGame;
$("overhomebtn").onclick = goHome;
$("logbtn").onclick = (ev) => {
  ev.stopPropagation();
  // The log is a pure overlay: it adds no pause reason and
  // removes none. Opening it over the dropdown, Settings, or
  // Game Rules keeps the game paused behind it, and closing it
  // returns to exactly that paused state.
  closeSpeedMenu();
  const drawer = $("logdrawer");
  if (drawer.classList.contains("open")) {
    drawer.classList.remove("open");
    return;
  }
  drawer.classList.add("open");
  // Newest message first, frozen at the frame opened.
  scrollLogToNewest();
};
$("closelog").onclick = () => $("logdrawer").classList.remove("open");
$("log").addEventListener("scroll", () => {
  if (S.logProgrammaticScroll) {
    S.logProgrammaticScroll = false;
    return;
  }
  const logEl = $("log");
  S.logPinned = logEl.scrollHeight - logEl.scrollTop -
    logEl.clientHeight < 48;
  // Scrolling to the bottom by hand resumes following it;
  // scrolling up holds the reading position again.
  S.logHold = !S.logPinned;
  if (S.logPinned) $("lognew").style.display = "none";
});
$("lognew").onclick = () => {
  scrollLogToNewest();
};
$("sheet").onclick = (ev) => {
  if (ev.target === $("sheet")) $("sheet").classList.remove("open");
};
$("rolepopup").addEventListener("click", (ev) => {
  ev.stopPropagation();
  const role = ev.target.dataset && ev.target.dataset.role;
  if (!role || S.popupSeat === null) return;
  S.speculation.set(S.popupSeat, role);
  // A hand-set badge wins over auto-label for the rest of the game.
  S.manualLabels.add(S.popupSeat);
  closeRolePopup();
  render();
});
document.addEventListener("click", (ev) => {
  const drawer = $("logdrawer");
  // A click that closes the log or a panel must not fall through
  // to the dropdown outside-tap rule in the same event: closing
  // Settings reopens the dropdown during this click, and the
  // backdrop target sits outside it, which used to resume the
  // game behind the panel. Log and panel targets only ever
  // close their own overlay.
  const overlayTarget = drawer.contains(ev.target) ||
    $("settingsview").contains(ev.target) ||
    $("rulesview").contains(ev.target) ||
    $("menupopup").contains(ev.target) ||
    ev.target === $("logbtn") ||
    ev.target === $("pausebtn") || ev.target === $("speedbtn") ||
    ($("speedmenu") && $("speedmenu").contains(ev.target));
  if ($("speedmenu") && $("speedmenu").classList.contains("open") &&
      !$("speedmenu").contains(ev.target) &&
      ev.target !== $("speedbtn")) {
    closeSpeedMenu();
  }
  if (!overlayTarget && $("headmenu").classList.contains("open") &&
      !$("headmenu").contains(ev.target) &&
      !$("hamburgerbtn").contains(ev.target)) {
    closeHeadMenu();
  }
  if (drawer.classList.contains("open") && !drawer.contains(ev.target) &&
      ev.target !== $("logbtn")) {
    drawer.classList.remove("open");
  }
  if (S.popupSeat !== null && !$("rolepopup").contains(ev.target)) {
    closeRolePopup();
  }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  if ($("speedmenu") && $("speedmenu").classList.contains("open")) {
    closeSpeedMenu();
    return;
  }
  if ($("logdrawer").classList.contains("open")) {
    $("logdrawer").classList.remove("open");
    return;
  }
  if ($("headmenu").classList.contains("open")) {
    closeHeadMenu();
    return;
  }
  if ($("rulesview").classList.contains("open")) { closeRules(); return; }
  if ($("settingsview").classList.contains("open")) { closeSettings(); return; }
  if ($("statsview").classList.contains("open")) { closeStats(); return; }
  $("sheet").classList.remove("open");
  $("logdrawer").classList.remove("open");
  if ($("menupopup").classList.contains("open")) cancelHome();
  closeRolePopup();
});
// Smoke-test hook: lets a DOM stub verify arrow and slash creation.
if (typeof window !== "undefined") {
  window.__sanguoshaFx = { drawArrows, arrowSpecSegments, waitFxGate,
    damageFx, queueDamage, respondText,
    onSowingDistrustEvent, renderSowing, applyDamageJerk, setPaused, syncOrientationLayout,
    isPortraitLayout, handStep,
    isPaused: () => paused, animateDrawCards, renderLog, flyCenterEntry,
    makeCenterEntry, renderCenter, settings, botDelayMs,
    applySettings, saveSettings, renderSettings, SETTING_DEFS,
    BOT_SPEED_OPTIONS, migrateBotSpeed, state: S, setAiTakeover,
    botAnswerForPrompt, openStats, renderHistoryStats,
    recordCompletedGame, loadHistory, renderScoreBreakdown,
    scoreChart, trendChart, promptSeat, uiDistance,
    nearestTargetSeats, mergeIronChainsActions,
    onStructuredEvent, queueDiscardPhaseEntries,
    ensureDelayedCenterEntry, queueJudgementResolution,
    queueFlameCleanup, damageElement, queueDamageFromLog,
    updatePauseButton, togglePauseButton, updateSpeedButton,
    toggleSpeedMenu, closeSpeedMenu,
    onCardTakenEvent, autoAnswer, closeHeadMenu, resumeGame, toggleHeadMenu,
    openHeadMenu, updateHeadMenuContext, openMenu, closeMenu, onAwayHidden, onAwayVisible,
    onDyingRescueEvent, thinkingSeat,
    pauseReasons: () => [...pauseReasons],
    isAiTakeover: () => aiTakeover, promptYieldsEndTurn,
    queueBumperPick, queueCenterFx, queueDrawCards,
    toggleFifoSelection, seatDistanceAway, monarchDistanceText,
    expansionLabel, versionLine, showSkillBanner, queueSkillArrows,
    allGamesScoreChart, recentFormGames, rolesMatrix,
    chartAxisTicks, selfSelectPoolFor, selfSelectUnavailableIds,
    setYuJiSkipNegation, yuJiSkipNegation: () => yuJiSkipNegation,
    SEAT_POSITIONS, MODE_LABELS, MODE_ROLES,
    queueDiscardFlight, displayHandCount, adjustDisplayHandCount,
    syncDisplayHandCounts, scrollLogToNewest, renderGameStats,
    runFxQueue, flushPendingFx, fxBusy, setDecider, activeSeat,
    logicalDeciderSeat, applyDisplayedDecider, queueArrows,
    commitScheduledDecider,
    processLogLine, tileHTML, orbsHTML, renderExpansionToggle,
    healFx, queueHeal, chainSpreadFx, chainStatusFx, queueChainStatus,
    flipFx, queueFlip, showPointsDuel, closePointsDuel,
    renderBewilderModal, inspectMarkers, actionLabel, displayNameOf,
    playerDisplayName, chainOverlayHTML, flippedBadgeHTML,
    cardFaceHTML, cardNameFontCqw, cardFootFontCqw,
    featheredFanTwin, playConfirmReady, finishPending };
}
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) =>
      console.warn("Service worker registration failed", err));
  });
}
syncOrientationLayout();
render();
