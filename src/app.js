// Sanguosha user interface. Drives the engine through the adapter contract
// in docs/design/BUILD_CONTRACT.md: onSetup, humanPickGeneral, ask, onState, delay,
// onGameOver. Layout and liquid glass look reuse docs/design/ui-prototype.html.
import { Game, seededRng } from "./engine.js";
import * as ai from "./ai.js";
import { CARD_INFO } from "./data.js";
import { RULES_MARKDOWN } from "./rules.js";
import { HISTORY_KEY, HISTORY_VERSION, aggregateHistory,
  appendHistoryRecord, computeScore, humanWon, parseHistory,
  streakWithWin } from "./history.js";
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
// One definition per control so the Setting view can grow by adding a row.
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
  }
}
function saveSettings() {
  applySettings();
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

// Opponent seat positions by offset from the human seat. Engine seat order is
// counterclockwise turn order, so offset 1 (the next player) sits on the
// human right, then play runs counterclockwise around the top to the left.
const SEAT_POSITIONS = {
  5: ["right", "top-right", "top-left", "left"],
  8: ["right-bottom", "right-top", "top-right", "top-center",
      "top-left", "left-top", "left-bottom"],
};
// Play Phase skills that get a gold button when usable and a grey glass
// button when not, so the button keeps a fixed home like the prototype.
const PLAY_SKILLS = ["Braveheart", "God of War", "Ambushment", "Captivating",
  "Benevolence", "Equilibrium", "Self Sacrifice", "Prodigal Healer",
  "Betrothment", "Lust", "Sowing Distrust"];
// Skills that take a variable number of hand cards when the action does not
// state an exact needsCards count.
const VARIABLE_CARD_SKILLS = { "Benevolence": 1, "Equilibrium": 1 };

const S = {
  mode: 5,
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
  sowing: null,
  sowingTimer: null,
  // Seat holding Lightning in the judgement zone, tracked so
  // a pass can fly tile to tile instead of teleporting.
  lightningSeat: null,
  logRendered: { count: 0, first: null },
  logPinned: true,
  // Opening the log freezes the reading window on the newest
  // line. New entries append below and raise the pill instead
  // of pushing the view, until the reader scrolls to the
  // bottom by hand.
  logHold: false,
  logProgrammaticScroll: false,
  gameRecordId: null,
  historyRecordedId: null,
  lastScore: null,
  takeoverUsed: false,
};

function players() { return (S.game && S.game.players) || []; }
function humanPlayer() { return players().find((p) => p.isHuman) || null; }
function humanSeat() { const h = humanPlayer(); return h ? h.seat : 0; }
function playerAt(seat) { return players().find((p) => p.seat === seat) || null; }
function playerName(seat) {
  const p = playerAt(seat);
  if (!p) return "A player";
  return p.isHuman ? "You" : (p.name || (p.general && p.general.name) || "A player");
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
  document.querySelectorAll('[data-seat="' + seat + '"] .fan-count')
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
  }
  S.hiddenHandUids.clear();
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
  const info = CARD_INFO && card ? CARD_INFO[card.name] : null;
  return (info && info.text) || (card && card.text) || "";
}
function cardDetail(card) {
  if (!card) return "";
  if (card.subtype === "Weapon" && card.range) return "Range " + card.range;
  if (card.subtype === "Mount" && card.mount) return card.mount;
  return "";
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
  const totalRebels = S.mode === 8 ? 4 : 2;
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
function tileHTML(p) {
  const g = generalOf(p);
  const name = p.name || (g && g.name) || "";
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
  const orbCls = maxHp >= 7 ? "orbs many7" :
    (maxHp === 6 ? "orbs many6" : "orbs");
  return '<div class="nameplate">' + esc(name) + "</div>" +
    '<div class="tilewrap"><div class="tile">' +
    '<div class="artwrap"><img src="' + esc(generalArt(g)) + '" alt="' + esc(name) + '">' +
    '<span class="' + orbCls + '">' + orbsHTML(hp, maxHp) + "</span>" +
    (delayed ? '<span class="delayedstack">' + delayed + "</span>" : "") +
    '<span class="equipstack">' + equip + "</span></div></div>" +
    '<span class="kbanner ' + kingdomClass(kingdom) +
    '" title="Kingdom"><span class="kcloth">' +
    '<span class="ktext">' + esc(kingdomLabel(kingdom)) +
    "</span></span></span>" +
    roleBadgeHTML(p) +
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
  return '<span class="cardhead"><span class="suitrank"><span class="suit">' +
    esc(suitSymbol(card)) + '</span><span class="rank">' + esc(rankLabel(card.rank)) +
    '</span></span><span class="cname">' + esc(card.name) + "</span></span>" +
    '<span class="art"><img src="' + esc(cardArt(card)) + '" alt=""></span>' +
    '<span class="cardfoot"><span class="ctype">' + esc(card.type || "") + "</span>" +
    (detail ? '<span class="crange">' + esc(detail) + "</span>" : "") + "</span>";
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
  // Mounts name their type in every prompt path, so a stacked hand
  // card still reads as +1 or -1 before it is played. Engine labels
  // carry the suffix too; rebuild from the card here so a plain
  // label can never bypass it.
  if (card && card.subtype === "Mount" && card.mount) {
    const base = card.name + " (" + card.mount + " Mount)";
    return action.asName && action.asName !== card.name
      ? base + " as " + action.asName : base;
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
  return true;
}

// Dynamic actor, center stack, and animation tracking. The engine gives
// the UI state snapshots, human prompts, and log lines. It gives no
// structured action events, so this layer infers the current decider,
// the resolving action, and animation cues from log lines and prompts.
// A structured engine event hook would make this exact. See the report
// notes for the hook shape that would replace the inference.
const CARD_NAMES_BY_LENGTH = Object.keys(CARD_INFO || {})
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
  S.scheduledDeciderSeat = seat;
  S.scheduledDeciderToken = S.token;
  if (S.displayDeciderScheduled) return;
  S.displayDeciderScheduled = true;
  queueMicrotask(() => commitScheduledDecider());
}
function commitScheduledDecider() {
  if (!S.displayDeciderScheduled) return;
  S.displayDeciderScheduled = false;
  const next = S.scheduledDeciderSeat;
  const token = S.scheduledDeciderToken;
  S.scheduledDeciderSeat = null;
  S.scheduledDeciderToken = null;
  if (token !== S.token || next === null || next === undefined) return;
  const run = () => {
    if (token !== S.token) return;
    // Two border jobs with no animation between them (the
    // Monarch before the helper ask, the Spell target before
    // the human Negation prompt) coalesce: only the seat
    // actually deciding shows, with no one-frame flash.
    if (S.fxQueue.length &&
        S.fxQueue[0].deciderSeat !== undefined) return;
    applyDisplayedDecider(next);
  };
  run.deciderSeat = next;
  const job = () => queueFx(run);
  job.deciderSeat = next;
  S.pendingFx.push(job);
  flushPendingFx();
}
function logicalDeciderSeat() {
  if (S.setupActive || !S.game) return null;
  const p = S.pending;
  if (p && p.prompt && p.prompt.seat !== null && p.prompt.seat !== undefined) {
    return p.prompt.seat;
  }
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
  document.querySelectorAll("[data-seat]").forEach((el) => {
    const tile = el.querySelector(".tile") || el;
    S.sourceRects.seats.set(Number(el.dataset.seat),
      tile.getBoundingClientRect());
  });
}
function seatElement(seat) {
  return document.querySelector('[data-seat="' + seat + '"]');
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
  // Release the held-back render before waking gate waiters, so
  // the border timestamp they measure dwell from is the moment
  // the border and outcome actually reached the screen.
  if (S.renderDeferred) {
    S.renderDeferred = false;
    syncDisplayHandCounts();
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
  document.querySelectorAll("[data-seat]").forEach((el) => {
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
      el.textContent = (p.name || generalOf(p).name) + " is thinking";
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
function queueArrows(specs) {
  const clean = (specs || []).filter((spec) => arrowSpecSeats(spec));
  if (!clean.length) return;
  S.pendingFx.push(() => queueFx(() => drawArrows(clean)));
}

function captureCenterClones(entries) {
  return entries.map((entry) => {
    const el = document.querySelector(
      '[data-center-key="' + entry.key + '"] .showcard');
    if (!el) return null;
    const dest = entry.dest || { zone: "discard", seat: null };
    return { html: el.outerHTML, rect: el.getBoundingClientRect(),
      red: el.classList.contains("redsuit"),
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
  return Promise.all([...groups.values()].map(({ dest, specs: group }) => {
    if (dest.zone === "discard") {
      return animateDiscardClones(group);
    }
    // Kept cards (equipment, delayed Spells, taken cards) never
    // fall through to Discard, even if their seat went missing.
    if (dest.seat === null || dest.seat === undefined) {
      return Promise.resolve();
    }
    const handEl = $("hand");
    const target = dest.zone === "hand" && dest.seat === humanSeat() && handEl
      ? handEl.getBoundingClientRect() : tileRect(dest.seat);
    return animateClonesTo(group, target, false);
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
      S.sourceRects.hand.has(entry.card.uid)) {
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
  clone.className = "fx-clone";
  clone.innerHTML = cardEl.outerHTML;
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
    anim.onfinish = finish;
    sleep(duration + 450).then(finish);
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
function damageFx(seat) {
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
  // Painted claw mark: three tapered ink strokes raking from the
  // top-right of the tile to the bottom-left, deep red with dry
  // edges and a few ink flecks. No glow, no neon. A clip rectangle
  // inside the rotated group reveals the strokes along the diagonal;
  // requestAnimationFrame sets its width attribute each frame, since
  // unitless WAAPI lengths are dropped by browsers.
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "damage-claw-svg");
  svg.setAttribute("viewBox",
    "0 0 " + window.innerWidth + " " + window.innerHeight);
  svg.dataset.seat = seat;
  const x1 = rect.right - rect.width * 0.06;
  const y1 = rect.top + rect.height * 0.05;
  const x2 = rect.left + rect.width * 0.08;
  const y2 = rect.bottom - rect.height * 0.04;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;
  const clipId = "clawclip-" + Date.now() + "-" +
    Math.floor(Math.random() * 1e6);
  const defs = document.createElementNS(NS, "defs");
  const clip = document.createElementNS(NS, "clipPath");
  clip.setAttribute("id", clipId);
  const clipRect = document.createElementNS(NS, "rect");
  const spread = rect.width * 0.34;
  clipRect.setAttribute("x", String(-length * 0.04));
  clipRect.setAttribute("y", String(-spread));
  clipRect.setAttribute("width", "0");
  clipRect.setAttribute("height", String(spread * 2));
  clip.appendChild(clipRect);
  defs.appendChild(clip);
  svg.appendChild(defs);
  const group = document.createElementNS(NS, "g");
  group.setAttribute("transform",
    "translate(" + x1 + " " + y1 + ") rotate(" + angle + ")");
  group.setAttribute("class", "damage-claw");
  const clipped = document.createElementNS(NS, "g");
  clipped.setAttribute("clip-path", "url(#" + clipId + ")");
  group.appendChild(clipped);
  // Three raking strokes, middle longest, offsets across the tile.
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
  // Ink flecks trailing the strokes, denser near the entry point.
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
      // Fast rake, brief hold, then the ink fades where it lies.
      const drawn = t < 0.3 ? 1 - Math.pow(1 - t / 0.3, 3) : 1;
      clipRect.setAttribute("width",
        String(length * 1.08 * drawn));
      const opacity = t < 0.68 ? 1
        : Math.max(0, 1 - (t - 0.68) / 0.32);
      group.setAttribute("opacity", String(opacity));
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
function queueDamage(seat) {
  if (seat === null || seat === undefined) return;
  // The claw queues behind the arrow and card flight that caused
  // it. Firing it straight from the engine damage event raked the
  // target before the arrow arrived. HP renders as the claw
  // starts, not before: the full render here releases the
  // deferred seat, hand, and log state at claw time.
  S.pendingFx.push(() => queueFx(async () => {
    S.renderDeferred = false;
    render();
    await damageFx(seat);
  }));
  flushPendingFx();
}

// A card moving into a hand: Steal, Retaliation, Assault, Legacy. It
// flies from the source tile straight to the receiving hand or tile
// and never enters the center resolving row. Hand cards fly face-down.
function animateTakeCard(fromSeat, toSeat, card, faceDown, opts = {}) {
  const layer = $("fxlayer");
  const source = opts.fromDeck && $("deckcount")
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
function queueDrawCards(seat, count) {
  if (!count) return;
  // The engine hand already holds the drawn cards. Hold the
  // human copies back from renderHand and keep the badge at
  // its pre-draw number until the flight lands, so no render
  // path can show the cards or the new count early. Drawn
  // cards sit at the end of the hand in draw order.
  const p = playerAt(seat);
  const drawnUids = p && seat === humanSeat()
    ? (p.hand || []).slice(-count).map((c) => c.uid) : [];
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
    const specs = captureCenterClones([kept]);
    renderCenter();
    await animateCenterSpecs(specs);
    if (kept.dest && kept.dest.zone === "hand") {
      if (keptUid) S.hiddenHandUids.delete(keptUid);
      adjustDisplayHandCount(kept.dest.seat, 1);
      renderHand();
    }
  }));
}
// In-person order, the standard for every sequence: the old
// action is swept to the discard pile, the declared card is
// placed face up in the middle where everyone reads it, and only
// then does the arrow name the target. Running the flight and
// the arrow in parallel let the arrow land before the card
// arrived, which reads backwards at a real table.
function queueCenterFx(entry, arrows, discardSpecs) {
  const specs = discardSpecs || [];
  const pairs = (arrows || []).filter((spec) => arrowSpecSeats(spec));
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
  const kept = S.centerStack.filter((e) =>
    e.dest && e.dest.zone !== "discard");
  const swept = S.centerStack.filter((e) =>
    !e.dest || e.dest.zone === "discard");
  const specs = captureCenterClones(swept);
  S.centerStack = kept;
  return specs;
}
function setCenterResolving(entry, arrows) {
  const specs = clearCenterStack();
  if (entry) S.centerStack = [...S.centerStack, entry];
  queueCenterFx(entry, arrows, specs);
}
function appendCenterEntry(entry, arrows) {
  if (!entry) {
    queueArrows(arrows);
    return;
  }
  S.centerStack.push(entry);
  const specs = [];
  while (S.centerStack.length > 5) {
    // Overflow sheds only discard-bound entries; kept cards
    // leave through their own flight to tile or hand.
    const idx = S.centerStack.findIndex((e, i) => i > 0 &&
      (!e.dest || e.dest.zone === "discard"));
    if (idx < 0) break;
    const removed = S.centerStack.splice(idx, 1);
    specs.push(...captureCenterClones(removed));
  }
  queueCenterFx(entry, arrows, specs);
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
      const info = CARD_INFO[name] || {};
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
        .map((seat) => [event.monarchSeat, seat]));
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
        showBanner(event.skillName + ": no one chooses to play " +
          (event.need === "Attack" ? "an Attack." : "a Dodge."));
      }
    }
  }
}
// In-person Bumper Harvest: the picker claims a card first,
// their name marking it where it lies, everyone gets a beat to
// read the claim, and only then does the card travel to the
// picker. The old order flew the card first and rendered the
// name after, because the taken state only reached the screen
// in the deferred render behind the flight.
function queueBumperPick(spec, pickerSeat) {
  if (!spec) return;
  const hiddenUid = pickerSeat === humanSeat() && spec.cardUid
    ? spec.cardUid : null;
  if (hiddenUid) S.hiddenHandUids.add(hiddenUid);
  S.pendingFx.push(() => queueFx(async () => {
    renderBumper();
    await sleep(fxMs(650, 260, 1400));
    await animateBumperPick(spec, pickerSeat);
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
function animateBumperPick(spec, pickerSeat) {
  const layer = $("fxlayer");
  const handEl = $("hand");
  const target = pickerSeat === humanSeat() && handEl
    ? handEl.getBoundingClientRect() : tileRect(pickerSeat);
  if (!layer || !target || !spec) return Promise.resolve();
  const clone = document.createElement("div");
  clone.className = "fx-clone";
  clone.innerHTML = spec.html;
  clone.style.left = spec.rect.left + "px";
  clone.style.top = spec.rect.top + "px";
  clone.style.width = spec.rect.width + "px";
  const inner = clone.firstElementChild;
  if (inner) {
    inner.style.width = "100%";
    inner.classList.add("noanim");
  }
  // Claim beat is over; the slot card hides while its clone
  // travels, then the taken ghost with the picker name returns.
  if (S.bumper && spec.idx !== undefined) {
    S.bumper.flyingIdx = spec.idx;
    renderBumper();
  }
  layer.appendChild(clone);
  const dx = target.left + target.width / 2 -
    (spec.rect.left + spec.rect.width / 2);
  const dy = target.top + target.height / 2 -
    (spec.rect.top + spec.rect.height / 2);
  const duration = fxMs(520, 220, 1100);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clone.remove();
      if (S.bumper && S.bumper.flyingIdx === spec.idx) {
        S.bumper.flyingIdx = undefined;
        renderBumper();
      }
      resolve();
    };
    const anim = trackAnim(clone.animate([
      { transform: "translate(0,0) scale(1)", opacity: 1 },
      { transform: "translate(" + dx + "px," + dy + "px) scale(.42)",
        opacity: 0.35 },
    ], { duration, easing: "cubic-bezier(.3,.7,.35,1)", fill: "forwards" }));
    anim.onfinish = finish;
    sleep(duration + 450).then(finish);
  });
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
  if (card) {
    const entry = makeCenterEntry(playedCardFor(helperSeat, card),
      helperSeat, need, "response");
    appendCenterEntry(entry, []);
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
  if (effective === "Attack") kind = "attack";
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
  const entry = makeCenterEntry(playedCardFor(actorSeat, card),
    actorSeat, effective, "resolving");
  // Public and self effects get flight only. Directed cards
  // arrow to their targets; Barbarian Invasion and Raining
  // Arrows keep the initiator fan to every target.
  const publicEffect = effective === "Peach Garden" ||
    effective === "Bumper Harvest" ||
    effective === "Something from Nothing" ||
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
  } else if (effective === "Acedia" && targets.length) {
    setEntryDestination(entry, "judgement",
      targets[0] === null || targets[0] === undefined
        ? actorSeat : targets[0]);
  }
  setCenterResolving(entry, publicEffect || effective === "Borrowed Sword"
    ? [] : targets.map((seat) => [actorSeat, seat]));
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
    const specs = clearCenterStack();
    if (specs.length) {
      S.pendingFx.push(() => queueFx(() => animateCenterSpecs(specs)));
    }
    setDecider(S.game.currentSeat);
    return;
  }
  if ((m = line.match(/^Lightning passes to (.+)\.$/))) {
    // Judgement-zone resolution and passing are public table
    // movement, not a directed player action: no arrow. The
    // card itself flies from the old holder tile to the new
    // holder judgement zone instead of teleporting.
    const to = seatByName(m[1]);
    const from = S.lightningSeat;
    S.lightningSeat = to;
    if (from !== null && from !== undefined && from !== to) {
      // Fly the true Lightning card, suit and rank included,
      // from whichever judgement zone currently holds it.
      const holder = [playerAt(to), playerAt(from),
        ...players()].find((q) => q && (q.judgement || [])
        .some((c) => c.name === "Lightning"));
      const bolt = holder ? holder.judgement.find(
        (c) => c.name === "Lightning") : parseCardLabel("Lightning");
      queueTakeCard(from, to, bolt, false);
    }
    setDecider(to);
    return;
  }
  if (/^Lightning strikes .+ for 3 thunder damage\.$/.test(line)) {
    queueDiscardFlight(S.lightningSeat !== null &&
      S.lightningSeat !== undefined ? S.lightningSeat
      : (S.game ? S.game.currentSeat : null), 1, { handDelta: 0 });
    S.lightningSeat = null;
    return;
  }
  if (line === "Lightning has nowhere to pass and is discarded.") {
    queueDiscardFlight(S.lightningSeat, 1, { handDelta: 0 });
    S.lightningSeat = null;
    return;
  }
  if (/^(Acedia|Lightning) is discarded\.$/.test(line)) {
    // Negated delayed Spell leaves the judgement zone for the
    // discard pile. The holder is the current turn player.
    queueDiscardFlight(S.game ? S.game.currentSeat : null, 1,
      { handDelta: 0 });
    if (line.startsWith("Lightning")) S.lightningSeat = null;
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
    const card = playedCardFor(actorSeat, parseCardLabel("Negation"));
    const entry = makeCenterEntry(card, actorSeat, "Negation", "response");
    // Negation cancels a Spell in the middle: flight only.
    appendCenterEntry(entry, []);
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
    queueDiscardFlight(actorSeat, 1);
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
    queueDiscardFlight(actorSeat, 1);
    return;
  }
  if (/^discards 2 cards as an Attack(?:, converted to a Dodge \(Serpent Spear, Braveheart\))?\.$/.test(rest)) {
    const need = /converted to a Dodge/.test(rest) ? "Dodge" : "Attack";
    const card = S.game.lastPlayed && S.game.lastPlayed.bySeat === actorSeat
      ? S.game.lastPlayed.card : parseCardLabel("Attack");
    handleResponseCard(actorSeat, card, need);
    queueDiscardFlight(actorSeat, 1);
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
    queueDiscardFlight(actorSeat, 1);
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
    queueDiscardFlight(actorSeat, 1);
    const specs = clearCenterStack();
    closeBumper();
    queueCenterFx(null, [[actorSeat, to]], specs);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^and (.+?) each heal 1 HP \(Betrothment\)\.$/))) {
    const to = seatByName(m[1]);
    queueDiscardFlight(actorSeat, 2);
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
    queueDiscardFlight(actorSeat, 1);
    S.actionCtx = { kind: "duel", sourceSeat: actorSeat,
      targets: [a, b], cardName: "Lust",
      duel: { a, b, responder: b } };
    // One continuous arrow: Diao Chan to the first target, then
    // first to second, in a single flowing motion.
    queueCenterFx(null, [{ chain: [actorSeat, a, b] }], specs);
    setDecider(b);
    maybeMonarchAsk(b, "Attack");
    return;
  }
  if (/^chooses .+ \(Sowing Distrust\)\.$/.test(rest)) {
    const specs = clearCenterStack();
    closeBumper();
    S.actionCtx = { kind: "skill", sourceSeat: S.game.currentSeat,
      targets: [actorSeat], cardName: "Sowing Distrust" };
    queueCenterFx(null, [[S.game.currentSeat, actorSeat]], specs);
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
    // Slash fires from the engine onDamage event, not log parsing.
    finishMonarchAsk(actorSeat, false);
    setDecider(actorSeat);
    advanceMulti(actorSeat);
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
    advanceMulti(actorSeat);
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
    if (parsed) {
      const entry = makeCenterEntry(parsed, actorSeat, m[2], "judgement",
        null);
      entry.fromDeck = true;
      if (S.centerStack.length && ctx.cardName) {
        appendCenterEntry(entry, []);
      } else {
        setCenterResolving(entry, []);
      }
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
    queueDiscardFlight(actorSeat, Number(m[1]));
    queueDrawCards(actorSeat, Number(m[1]));
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^discards (\d+) cards?\.$/))) {
    const specs = clearCenterStack();
    if (specs.length) {
      S.pendingFx.push(() => queueFx(() => animateCenterSpecs(specs)));
    }
    queueDiscardFlight(actorSeat, Number(m[1]));
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^pressures (.+?) \(Dauntless\)\.$/))) {
    queueArrows([[actorSeat, seatByName(m[1])]]);
    queueDiscardFlight(actorSeat, 1);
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
  // Cost and forced discards with no center-row card: the cards
  // still travel to the discard pile on screen.
  if (/^discards 2 hand cards \(Staunchness\)\.$/.test(rest) ||
      /^forces the Attack through \(Rock Cleaving Axe\)\.$/.test(rest)) {
    queueDiscardFlight(actorSeat, 2);
    setDecider(actorSeat);
    return;
  }
  if (/^discards a hand card \(Yin-Yang Swords\)\.$/.test(rest)) {
    queueDiscardFlight(actorSeat, 1);
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^discards the whole hand, (\d+) cards \(Divine Wisdom\)\.$/))) {
    queueDiscardFlight(actorSeat, Number(m[1]));
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^discards (.+?)'s mount \(Kirin Bow\)\.$/))) {
    queueDiscardFlight(seatByName(m[1]), 1, { handDelta: 0 });
    setDecider(actorSeat);
    return;
  }
  if ((m = rest.match(/^moves (.+?) to the discard pile \(Axe of Insanity\)\.$/)) ||
      (m = rest.match(/^discards (.+?) \(Dauntless\)\.$/))) {
    const parsed = parseCardLabel(m[1]);
    if (parsed) {
      const entry = makeCenterEntry(parsed, actorSeat, null,
        "response", actorSeat);
      appendCenterEntry(entry, []);
    } else {
      queueDiscardFlight(actorSeat, 1);
    }
    setDecider(actorSeat);
    return;
  }
  if (/^will skip the Play phase \(Acedia\)\.$/.test(rest) ||
      /^shakes off Acedia with a heart\.$/.test(rest)) {
    queueDiscardFlight(actorSeat, 1, { handDelta: 0 });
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
  // Discards, skill triggers, and phase notes: the named player
  // is the actor until a prompt or a later log line moves the border.
  setDecider(actorSeat);
}
function processNewLogLines() {
  const lines = (S.game && S.game.logLines) || [];
  if (!lines.length || !players().length) return;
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
  S.rescueSeat = null;
  S.renderedDeciderSeat = null;
  S.deciderRenderedAt = 0;
  S.renderDeferred = false;
  S.centerStack = [];
  S.lightningSeat = null;
  S.actionCtx = null;
  S.monarchAsk = null;
  S.logTail = [];
  S.logRendered = { count: 0, first: null };
  S.logPinned = true;
  S.logHold = false;
  S.displayHandCounts = {};
  S.hiddenHandUids = new Set();
  const logEl = $("log");
  if (logEl) logEl.innerHTML = "";
  S.fxQueue = [];
  S.pendingFx = [];
  S.sourceRects = { hand: new Map(), seats: new Map() };
  closeBumper();
  closeSowing();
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
  document.body.classList.toggle("mode8", S.mode === 8);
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
    : esc((current && current.name) || "Waiting");
  let phase = S.game.phase || "";
  if (phase && !/phase/i.test(phase)) {
    phase = phase.charAt(0).toUpperCase() + phase.slice(1) + " Phase";
  }
  el.innerHTML = "<b>" + who + "</b>" + (phase ? " · " + esc(phase) : "");
}
function pseudoMonarchPlayer() {
  const mg = S.setup && S.setup.monarchGeneral;
  if (!mg || !S.setup || S.setup.monarchSeat === undefined) return null;
  return { seat: S.setup.monarchSeat, name: mg.name, general: mg,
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
    mePlayer = { seat: hs, name: g.name, general: g, kingdom: g.kingdom,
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
    if (p.kind === "chooseTarget") {
      p.selectedTarget = seat;
    } else if (p.kind === "chooseTargets") {
      if (p.selectedTargets.includes(seat)) {
        p.selectedTargets = p.selectedTargets.filter((x) => x !== seat);
      } else if (p.selectedTargets.length < ts.max) {
        p.selectedTargets.push(seat);
      } else {
        S.promptOverride = "That is enough targets. Confirm or " +
          "deselect one.";
        renderPrompt();
        return;
      }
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
    } else if (p.selectedTargets.includes(seat)) {
      p.selectedTargets = p.selectedTargets.filter((s) => s !== seat);
    } else if (p.selectedTargets.length < ts.max) {
      p.selectedTargets.push(seat);
    } else if (ts.max === 1) {
      p.selectedTargets = [seat];
    }
    render();
    return;
  }
  inspectPlayer(seat);
}
function renderCenter() {
  const game = S.game;
  $("deckcount").innerHTML = '<span class="deckback">WTK</span><span class="decknum">' +
    (game && game.deck ? game.deck.length : 108) + "</span>";
  const discard = game && game.discardPile ? game.discardPile : [];
  const top = discard[discard.length - 1];
  $("discardtop").innerHTML = top
    ? esc(top.name) + "<br>" + esc(suitSymbol(top) + " " + rankLabel(top.rank))
    : "None";
  $("discardtop").title = discard.length + " cards in the discard pile";
  const played = $("played");
  const stack = S.centerStack.filter((entry) => entry.card);
  played.dataset.count = stack.length;
  played.innerHTML = stack.map((entry, i) => {
    const asText = entry.asName && entry.asName !== entry.card.name
      ? " as " + entry.asName : "";
    const label = entry.kind === "judgement"
      ? playerName(entry.bySeat) + " judgement"
      : playerName(entry.bySeat) + asText;
    return '<div class="center-slot" data-center-key="' + entry.key +
      '" style="z-index:' + (i + 1) +
      (entry.landed ? "" : ";visibility:hidden") + '">' +
      '<div class="showcard noanim' +
      (isRed(entry.card) ? " redsuit" : "") +
      (entry.kind === "resolving" ? " resolving" : "") +
      (entry.kind === "judgement" ? " judgementcard" : "") + '">' +
      cardFaceHTML(entry.card) + "</div>" +
      '<div class="playedby" title="' + esc(label) + '">' +
      esc(label) + "</div></div>";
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
  const stale = lines.length < rendered.count ||
    (rendered.count > 0 && lines[0] !== rendered.first);
  // Follow the bottom only when the reader pinned there by
  // hand. Opening the drawer holds the frame it opened on:
  // entries append below without pushing the view up.
  const pinned = S.logPinned && !S.logHold;
  if (stale) {
    logEl.innerHTML = "";
    rendered.count = 0;
    rendered.first = lines.length ? lines[0] : null;
  }
  const fresh = lines.slice(rendered.count);
  if (fresh.length) {
    const html = fresh.map((line) =>
      '<div' + (isSowingLine(line) ? ' class="public-reveal"' : "") + ">" +
      roleColoredText(line) + "</div>").join("");
    logEl.insertAdjacentHTML("beforeend", html);
    rendered.count = lines.length;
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
  if (p.kind === "respond") {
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
    } else if (p.kind === "respond") {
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
    // Portrait stacks to 60 percent overlap, then the row
    // scrolls horizontally at that step.
    return Math.max(cardW * 0.4, (avail - cardW) / (count - 1));
  }
  const fit = Math.min(count, 10);
  // Beyond 10, spacing is the 10-card spacing: the fill spacing
  // when 10 cards overflow, otherwise the natural spacing.
  // The 60 percent overlap cap applies in landscape too, so a
  // narrow panel scrolls rather than burying card faces.
  return Math.max(cardW * 0.4,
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
  wrap.innerHTML = "";
  const human = humanPlayer();
  const general = generalOf(human) || S.myPickedGeneral;
  const p = S.pending;
  const represented = new Set();
  const addButton = (label, state, title, onclick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pillbtn skillbtn " + state;
    b.textContent = label;
    b.title = title || label;
    b.disabled = state === "skill-unusable";
    b.setAttribute("aria-pressed", state === "skill-on" ? "true" : "false");
    if (onclick) b.onclick = onclick;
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
        });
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
        });
    }
  }
  if (general) {
    for (const skill of general.skills || []) {
      if (PLAY_SKILLS.includes(skill.name) && !represented.has(skill.name)) {
        addButton(skill.name, "skill-unusable",
          skill.name + " cannot be used right now.", null);
      }
    }
  }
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
  if (p.selected.has(key)) {
    p.selected.delete(key);
    return;
  }
  if (String(key).startsWith("special:")) {
    // The engine resolves one special response per answer, so a second
    // special replaces the first instead of stacking with it.
    for (const existing of [...p.selected]) {
      if (String(existing).startsWith("special:")) p.selected.delete(existing);
    }
  }
  if (p.selected.size < count) p.selected.add(key);
  else if (count === 1) p.selected = new Set([key]);
}
function respondConfirmReady(p) {
  const count = p.prompt.count || 1;
  const min = p.prompt.minCount !== undefined && p.prompt.minCount !== null
    ? p.prompt.minCount : (p.prompt.need === "Peach" ? 1 : count);
  const max = p.prompt.maxCount !== undefined && p.prompt.maxCount !== null
    ? p.prompt.maxCount : count;
  return p.selected.size >= min && p.selected.size <= max;
}
function respondAnswer(p) {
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
      text = parts.join(" · ");
    } else if (p.activeGroup) {
      text = "<b>" + esc(p.activeGroup.label) + "</b> · Select a card to play as " +
        esc(p.activeGroup.asName) + ".";
    } else {
      text = "Your <b>Play Phase</b>. Select a card.";
    }
    btns.appendChild(makePromptButton("Cancel", false,
      !(p.selectedAction || p.activeGroup || p.variantActions), cancelPlaySelection));
    btns.appendChild(makePromptButton("Confirm", true,
      !playConfirmReady(p), confirmPlaySelection));
  } else if (p && p.kind === "respond") {
    const count = p.prompt.count || 1;
    text = esc(respondText(p.prompt)) +
      (count > 1 ? " (" + p.selected.size + "/" + count + " selected)" : "");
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
      b.classList.add("skillbtn",
        p.selected.has(key) ? "skill-on" : "skill-ready");
      b.setAttribute("aria-pressed", p.selected.has(key) ? "true" : "false");
      btns.appendChild(b);
    }
    btns.appendChild(makePromptButton("Confirm", true,
      !respondConfirmReady(p),
      () => finishPending(respondAnswer(p))));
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
    text = "<b>" + esc(p.prompt.title || "Choose cards") + "</b> · Select " +
      (min === max ? min : min + " to " + max) + " card" + (max === 1 ? "" : "s") +
      " (" + p.selected.size + " selected).";
    btns.appendChild(makePromptButton("Confirm", true,
      p.selected.size < min || p.selected.size > max,
      () => finishPending({ cardUids: [...p.selected] })));
  } else if (p && p.kind === "chooseTargets") {
    text = "<b>" + esc(p.prompt.title || "Choose targets") + "</b>" +
      (p.selectedTargets.length
        ? " · Targets in order: " + p.selectedTargets
          .map((seat, i) => (i + 1) + " " + playerName(seat))
          .join(", ") + "."
        : "");
    btns.appendChild(makePromptButton("Cancel", false, false,
      () => finishPending({ cancel: true, targets: [] })));
    btns.appendChild(makePromptButton("Confirm", true,
      p.selectedTargets.length < (p.prompt.min || 1) ||
        p.selectedTargets.length > (p.prompt.max || 2),
      () => finishPending({ targets: [...p.selectedTargets] })));
  } else if (p && p.kind === "chooseTarget") {
    text = "<b>" + esc(p.prompt.title || "Choose a target") + "</b>" +
      (p.selectedTarget !== null
        ? " · Target: " + esc(playerName(p.selectedTarget)) + "." : "");
    btns.appendChild(makePromptButton("Confirm", true,
      p.selectedTarget === null,
      () => finishPending({ target: p.selectedTarget })));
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
  }
}
function generalName(seat) {
  const p = playerAt(seat);
  if (!p) return "A player";
  return (p.general && p.general.name) || p.name || "A player";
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
    return "Play " + count + " Peach on " +
      (dying && dying !== "You" ? dying : "yourself") + "?";
  }
  if (source && card) return source + " plays " + card + ". Play " + needText + ".";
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
        if (p.selectedCards.includes(card.uid)) {
          p.selectedCards = p.selectedCards.filter((u) => u !== card.uid);
        } else if (p.selectedCards.length < needs.max) {
          p.selectedCards.push(card.uid);
        } else {
          S.promptOverride = "That is enough cards. Confirm or deselect one.";
          renderPrompt();
          return;
        }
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
  if (p.kind === "respond") {
    if (!p.options.some((o) => o.cardUid === card.uid)) {
      S.promptOverride = "That card cannot answer. You need " +
        (p.prompt.need || "a response") + ".";
      renderPrompt();
      return;
    }
    toggleRespondSelection(p, card.uid);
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
    if (p.selected.has(card.uid)) p.selected.delete(card.uid);
    else if (p.selected.size < p.prompt.max) p.selected.add(card.uid);
    else {
      S.promptOverride = "That is enough cards. Confirm or deselect one.";
      renderPrompt();
      return;
    }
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
  return card.name + " cannot be used right now.";
}
function selectPlayAction(action) {
  const p = S.pending;
  if (!p || p.kind !== "playAction") return;
  p.selectedAction = action;
  p.selectedTargets = [];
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
  const answer = { actionId: action.id };
  if (actionTargets(action)) answer.targets = [...p.selectedTargets];
  if (actionCardNeeds(action)) answer.cardUids = [...p.selectedCards];
  if (["Benevolence", "Equilibrium", "Lust"].includes(action.skillName)) {
    S.skillSelection = { skillName: action.skillName,
      cardUids: [...p.selectedCards], targets: [...p.selectedTargets] };
  }
  finishPending(answer);
}
function finishPending(answer) {
  if (paused) return;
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
  // Inside a rescue round the border stays with the rescuer
  // until the next ask moves it, instead of snapping back to
  // the turn player between rescuers.
  if (S.game) {
    setDecider(S.rescueSeat !== null && S.rescueSeat !== undefined
      ? S.rescueSeat : S.game.currentSeat);
  }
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
        const chosen = ai.decidePeachRescue(game, p, dying,
          prompt.count || 1, options);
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
        return { cardUids: chosen.map((o) => o.cardUid) };
      }
      const serpent = options.find((o) => o.asName === "Serpent Spear");
      if (serpent && (p.hp <= (prompt.damage || 1) ||
          (p.hand || []).length >= 5)) {
        return { cardUids: [null], asName: "Serpent Spear" };
      }
      return { cardUids: [] };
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
      const choice = ai.chooseTakeCard(game, p, target,
        prompt.mode === "frost" ? "discard" : prompt.mode);
      return choice || {};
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
  openSheet("<h2>" + esc(p.name || g.name) + '</h2><div class="sub">' +
    esc(kingdomLabel(p.kingdom || g.kingdom)) + " · Health " +
    (p.hp ?? g.maxHp) + "/" + (p.maxHp ?? g.maxHp) +
    (role !== "Unknown" ? " · " + roleText(role) : "") +
    (p.alive === false ? " · Eliminated" : "") + "</div>" +
    (equip ? (p.isHuman
      ? '<div class="skill"><b>Equipment Zone</b>' + equip + "</div>"
      : '<div class="skill"><b>Equipment</b><br>' + esc(equip) + "</div>") : "") +
    (delayed ? (p.isHuman
      ? '<div class="skill"><b>Judgement Zone</b>' + delayed + "</div>"
      : '<div class="skill"><b>Delayed Spells</b><br>' + esc(delayed) + "</div>") : "") +
    (g.skills || []).map((s) => '<div class="skill"><b>' + esc(s.name) + "</b>" +
      (s.monarch ? " (" + roleText("Monarch") + " skill)" : "") +
      (s.passive ? " (passive)" : "") +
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
async function ask(prompt, token) {
  if (token !== S.token) return new Promise(() => {});
  const auto = autoAnswer(prompt);
  if (auto) {
    // An auto answer is still resolution: the Spell arrow and
    // flight land before the engine moves past this window.
    if (prompt.seat !== null && prompt.seat !== undefined) {
      setDecider(prompt.seat);
    }
    commitScheduledDecider();
    await waitFxGate();
    if (token !== S.token) return new Promise(() => {});
    return auto;
  }
  if (aiTakeover) {
    // The engine flag normally keeps prompts from reaching the UI at
    // all. This covers a prompt created in the same beat as the
    // toggle: the bot answers it at bot pace, border on the seat.
    if (prompt.seat !== null && prompt.seat !== undefined) {
      setDecider(prompt.seat);
    }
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
  if (prompt.seat !== null && prompt.seat !== undefined) {
    setDecider(prompt.seat);
  }
  if (prompt.kind === "yesNo" && prompt.targetSeat !== null &&
      prompt.targetSeat !== undefined && prompt.targetSeat !== prompt.seat &&
      prompt.skillName !== "Entourage" &&
      prompt.skillName !== "Influencing") {
    queueArrows([[prompt.seat, prompt.targetSeat]]);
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
      const actions = prompt.actions || [];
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
          const key = (skillName || "") + "|" + action.asName;
          if (!groups.has(key)) {
            groups.set(key, { key, skillName,
              asName: action.asName,
              label: skillName || ("As " + action.asName), actions: [] });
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
    } else if (kind === "respond") {
      S.pending = { kind, prompt, resolve,
        options: prompt.options || [], selected: new Set() };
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
      S.pending = { kind, prompt, resolve, selectedTake: null };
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
    '<div class="btnrow"><button type="button" class="pillbtn glass" ' +
    'id="eqcancel">Cancel</button>' +
    '<button type="button" class="pillbtn primary" id="eqconfirm"' +
    (count ? "" : " disabled") + ">Confirm</button></div>", true);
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
    ">Confirm</button></div>", true);
  const wrap = $("modalcards");
  const promptCards = new Map((p.prompt.cards || [])
    .map((card) => [card.uid, card]));
  for (const uid of p.prompt.cardUids || []) {
    const card = promptCards.get(uid) || findHumanCard(uid) ||
      { uid, name: "Card", suit: null, rank: null, type: "" };
    const b = pickCardButton(card, p.selected.has(uid));
    b.onclick = () => {
      if (wasLongPress(b)) return;
      if (p.selected.has(uid)) p.selected.delete(uid);
      else if (p.selected.size < max) p.selected.add(uid);
      renderChooseCardsModal();
    };
    wrap.appendChild(b);
  }
  $("modalconfirm").onclick = () =>
    finishPending({ cardUids: [...p.selected] });
}
function renderTakeCardModal() {
  const p = S.pending;
  const target = playerAt(p.prompt.targetSeat);
  const verb = { steal: "Steal", discard: "Discard", take: "Take",
    assault: "Take", sowing: "Take" }[p.prompt.mode] || "Take";
  const title = p.prompt.title ||
    (verb + " a card from " + playerName(p.prompt.targetSeat));
  const selected = p.selectedTake;
  const zones = p.prompt.zones || ["hand", "equipment", "judgement"];
  openModal("<h2>" + roleColoredText(title) + "</h2>" +
    '<div class="sub">Select a card, then Confirm.</div>' +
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
    'id="modalconfirm"' + (selected ? "" : " disabled") +
    ">Confirm</button></div>", true);
  const handWrap = $("tc-hand");
  const handCount = target ? (target.hand || []).length : 0;
  if (handWrap && !handCount) {
    handWrap.innerHTML = '<span class="tc-none">None</span>';
  }
  for (let i = 0; handWrap && i < handCount; i++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cardback" +
      (selected && selected.zone === "hand" && selected.index === i
        ? " selected" : "");
    b.textContent = "WTK";
    b.title = "Face-down hand card";
    b.onclick = () => {
      p.selectedTake = { zone: "hand", cardUid: null, index: i };
      renderTakeCardModal();
    };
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
      const isSelected = selected && selected.zone === zone &&
        selected.cardUid === card.uid;
      const b = pickCardButton(card, isSelected, "tc-card");
      b.onclick = () => {
        if (wasLongPress(b)) return;
        p.selectedTake = { zone, cardUid: card.uid };
        renderTakeCardModal();
      };
      wrap.appendChild(b);
    }
  };
  fillZone("tc-equip",
    target ? equipmentList(target).map((e) => e.card) : [], "equipment");
  fillZone("tc-judge", target ? (target.judgement || []) : [], "judgement");
  $("modalconfirm").onclick = () => {
    if (p.selectedTake) {
      finishPending({ zone: p.selectedTake.zone,
        cardUid: p.selectedTake.cardUid,
        index: p.selectedTake.index });
    }
  };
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
    (allAssigned ? "" : " disabled") + ">Confirm</button></div>", true);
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
  if (S.sowingTimer) { clearTimeout(S.sowingTimer); S.sowingTimer = null; }
  S.sowing = null;
  document.body.classList.remove("sowing-open");
  const el = $("sowingpopup");
  if (el) { el.classList.remove("open", "interactive"); el.innerHTML = ""; }
}
function renderSowing() {
  const el = $("sowingpopup");
  if (!el || !S.sowing) return;
  const sw = S.sowing;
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
    if (S.sowingTimer) clearTimeout(S.sowingTimer);
    S.sowing = { zhouSeat: event.zhouSeat, targetSeat: event.targetSeat,
      chosenSuit: null, interactive: false };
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
    if (S.sowingTimer) clearTimeout(S.sowingTimer);
    S.sowingTimer = setTimeout(closeSowing, fxMs(650, 300, 1400));
  }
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
      ? " disabled" : "") + ">Confirm</button></div>", withCards);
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
    '<div class="btnrow"><button type="button" class="pillbtn primary" id="sgconfirm">Confirm</button></div>',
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
}

// ---- Setup: three steps over the empty board, minimal text ----
function choiceHTML(general, selectedId) {
  // Selection tiles are pure art filling the whole tile. Name,
  // kingdom, and health show only in the detail panel beside them.
  return '<button type="button" class="gpick' +
    (general.id === selectedId ? " selected" : "") +
    '" data-general="' + esc(general.id) +
    '" aria-label="' + esc(general.name) + '">' +
    '<img src="' + esc(generalArt(general)) + '" alt="' + esc(general.name) + '">' +
    "</button>";
}
function generalDetailHTML(general, monarchBonus) {
  if (!general) return "";
  return "<h3>" + esc(general.name) + '</h3><div class="sub">' +
    esc(kingdomLabel(general.kingdom)) + " · Health " + general.maxHp +
    (monarchBonus ? " +1 " + roleText("Monarch") : "") + "</div>" +
    (general.skills || []).map((s) => '<div class="skill"><b>' + esc(s.name) +
      "</b>" + (s.monarch ? " (" + roleText("Monarch") + " skill)" : "") +
      (s.passive ? " (passive)" : "") + "<br>" +
      roleColoredText(s.text) + "</div>").join("");
}
function renderSetupPanel() {
  const el = $("setup");
  if (!S.setupActive) { el.style.display = "none"; return; }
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
          (monarch ? roleChip("Monarch") + " " + esc(monarch.name) +
            ' <span class="linesep">·</span> ' : "") +
          "You are " + roleChip(pick.context.role) + "</div>"
        : "") +
      '<div class="pickwrap"><div class="choices">' +
      pick.options.map((g) => choiceHTML(g, pick.selectedId)).join("") +
      '</div><aside class="pickdetail">' +
      generalDetailHTML(pick.detail,
        !pick.selectedId && monarch && pick.detail === monarch) +
      "</aside></div>" +
      '<div class="confirmrow"><button type="button" class="pillbtn primary" id="pickconfirm"' +
      (pick.selectedId ? "" : " disabled") + ">Confirm</button></div>";
    el.querySelectorAll("[data-general]").forEach((btn) => {
      btn.onclick = () => {
        const general = pick.options.find((g) => g.id === btn.dataset.general);
        if (!general) return;
        pick.selectedId = general.id;
        pick.detail = general;
        renderSetupPanel();
      };
    });
    $("pickconfirm").onclick = () => {
      const general = pick.options.find((g) => g.id === pick.selectedId);
      if (!general) return;
      S.myPickedGeneral = general;
      S.pick = null;
      render();
      renderSetupPanel();
      pick.resolve(general.id);
    };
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
      "<h2>" + roleText("Monarch") + " General Selection</h2>" + body;
  } else {
    el.innerHTML = '<div class="step">Step 3 of 3</div><h2>General Selection</h2>' +
      '<div class="waiting">Waiting</div>';
  }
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
    if (context.role === "Monarch") {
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
      selectedId: showMonarch ? null : (options[0] && options[0].id),
      detail: showMonarch ? context.monarchGeneral : options[0],
    };
    render();
    renderSetupPanel();
  });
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
      queueDamage(event.seat);
    },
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
      queueDiscardFlight(event.seat, event.count, { targetCount: 0 });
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
  const rows = ps.map((p) => {
    const name = p.name || (p.general && p.general.name) || "Unknown";
    return "<tr" + (p.isHuman ? ' class="humanrow"' : "") + ">" +
      "<td class=\"statname\">" + esc(name) +
      (p.isHuman ? ' <span class="youtag">You</span>' : "") + "</td>" +
      "<td>" + (p.role ? roleChip(p.role) : "") + "</td>" +
      "<td>" + num(p, "ownTurns") + "</td>" +
      "<td>" + num(p, "damageDealt") + "</td>" +
      "<td>" + num(p, "damageReceived") + "</td>" +
      "<td>" + num(p, "eliminations") + "</td>" +
      "<td>" + num(p, "hpRecovered") + "</td>" +
      "<td>" + num(p, "saves") + "</td>" +
      "<td>" + num(p, "attacksLanded") + "/" + num(p, "attacksPlayed") + "</td>" +
      "<td>" + num(p, "attacksDodged") + "/" + num(p, "dodgesPlayed") + "</td>" +
      "</tr>";
  }).join("");
  box.innerHTML = renderScoreBreakdown() +
    '<div class="statwrap"><table class="stattable">' +
    "<thead><tr>" +
    "<th>General</th><th>Role</th><th>Turns Stayed Alive</th>" +
    "<th>Damage dealt</th><th>Damage received</th>" +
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
    streak: won ? streakWithWin(history.games) : 0,
    eliminated: !human.alive,
    stats: human.stats || {},
  });
  const result = appendHistoryRecord(history, {
    id: S.gameRecordId,
    endedAt: Date.now(),
    mode: S.mode,
    role: human.role,
    general: human.general.name,
    kingdom: human.kingdom || human.general.kingdom || "",
    won,
    turns,
    eliminationTurn: human.eliminatedTurn != null
      ? human.eliminatedTurn : null,
    takeover: S.takeoverUsed === true,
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
let scoreChartMode = "cumulative";
function pct(rate) { return Math.round((rate || 0) * 100) + "%"; }
function avg1(value) {
  return (Math.round((value || 0) * 10) / 10).toFixed(1);
}
function trendChart(trend) {
  if (trend.length < 2) {
    return '<div class="statsnote">Play a few games and your ' +
      'win-rate trend appears here.</div>';
  }
  const width = 560;
  const height = 96;
  const pad = 8;
  const points = trend.map((point, i) => {
    const x = pad + (width - pad * 2) * i / (trend.length - 1);
    const y = height - pad - (height - pad * 2) * point.winRate;
    return x.toFixed(1) + "," + y.toFixed(1);
  }).join(" ");
  const last = trend[trend.length - 1];
  const lastX = width - pad;
  const lastY = height - pad - (height - pad * 2) * last.winRate;
  return '<svg class="trendchart" viewBox="0 0 ' + width + " " + height +
    '" role="img" aria-label="Rolling win rate, last 10 games">' +
    '<line x1="' + pad + '" y1="' + (height / 2) + '" x2="' +
    (width - pad) + '" y2="' + (height / 2) +
    '" class="trendmid"></line>' +
    '<polyline points="' + points + '" class="trendline"></polyline>' +
    '<circle cx="' + lastX + '" cy="' + lastY.toFixed(1) +
    '" r="4" class="trenddot"></circle></svg>' +
    '<div class="statsnote">Rolling win rate, last 10 games. ' +
    "Now " + pct(last.winRate) + ".</div>";
}
// Per-mode points line chart. One line per mode over the shared
// scored-game timeline, cumulative by default with a per-game
// toggle. Both lines show under every mode tab.
function scoreChart(chart) {
  const modes = [5, 8];
  const series = modes.map((mode) => chart.series[mode] || []);
  const total = series.reduce((sum, line) => sum + line.length, 0);
  const toggle = [["cumulative", "Cumulative"],
    ["pergame", "Per game"]].map(([value, label]) =>
    '<button type="button" class="segment' +
    (scoreChartMode === value ? " selected" : "") +
    '" data-score-chart="' + value + '">' + label + "</button>").join("");
  const head = '<div class="scorecharthead">' +
    '<div class="scorelegend">' +
    '<span class="legenditem"><i class="legendline mode5"></i>' +
    "Five-Player</span>" +
    '<span class="legenditem"><i class="legendline mode8"></i>' +
    "Eight-Player</span></div>" +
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
  let maxIndex = 1;
  for (const line of series) {
    for (const point of line) {
      values.push(valueOf(point));
      maxIndex = Math.max(maxIndex, point.index);
    }
  }
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 5; max += 5; }
  const padY = Math.max(2, (max - min) * 0.12);
  min -= padY;
  max += padY;
  const width = 560;
  const height = 150;
  const left = 38;
  const right = 12;
  const top = 10;
  const bottom = 20;
  const x = (index) => maxIndex <= 1
    ? left + (width - left - right) / 2
    : left + (width - left - right) * (index - 1) / (maxIndex - 1);
  const y = (value) => top + (height - top - bottom) *
    (max - value) / (max - min);
  const lines = modes.map((mode, i) => {
    const line = series[i];
    if (!line.length) return "";
    const points = line.map((point) =>
      x(point.index).toFixed(1) + "," + y(valueOf(point)).toFixed(1)
    ).join(" ");
    const dots = line.map((point) =>
      '<circle cx="' + x(point.index).toFixed(1) + '" cy="' +
      y(valueOf(point)).toFixed(1) + '" r="3" class="scoredot mode' +
      mode + '"><title>' + mode + "P · " + esc(point.general) +
      " · " + esc(point.role) + " · " +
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
    '<text x="' + left + '" y="' + (height - 5) +
    '" class="scoreaxis">Game 1</text>' +
    '<text x="' + (width - right) + '" y="' + (height - 5) +
    '" class="scoreaxis" text-anchor="end">Game ' + maxIndex +
    "</text>" + lines + "</svg>";
  return head + svg + note;
}
function recordLine(label, record, suffix) {
  if (!record) return "";
  return '<div class="recordrow"><span>' + esc(label) + "</span><b>" +
    record.value + esc(suffix || "") + "</b><span>" +
    esc(record.general) + " · " + roleText(record.role) + " · " +
    record.mode + "P</span></div>";
}
function renderHistoryStats() {
  const body = $("statsbody");
  const history = loadHistory();
  const agg = aggregateHistory(history.games, statsMode);
  const tabs = [["all", "All"], ["5", "Five-Player"],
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
    ["Five-Player", agg.byMode[5].games + " games · " +
      pct(agg.byMode[5].winRate)],
    ["Eight-Player", agg.byMode[8].games + " games · " +
      pct(agg.byMode[8].winRate)],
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
    scoreChart(agg.scoreChart) + "</div>";
  const dots = agg.recent.map((game) =>
    '<span class="formdot ' + (game.won ? "win" : "loss") + " " +
    String(game.role || "unknown").toLowerCase() +
    '" title="' + esc(game.general) + " · " + esc(game.role) +
    '">' + (game.won ? "W" : "L") + "</span>").join("");
  html += '<div class="statssection"><h3>Recent form</h3>' +
    '<div class="formdots">' + dots + "</div>" +
    trendChart(agg.trend) + "</div>";
  const roleCards = agg.roles.map((row) =>
    '<div class="statcard rolecard"><span>' + roleChip(row.role) +
    "</span><b>" + row.wins + "/" + row.games + " · " +
    pct(row.winRate) + "</b></div>").join("");
  html += '<div class="statssection"><h3>Roles</h3>' +
    '<div class="statcards rolecards">' + roleCards + "</div></div>";
  const most = agg.highlights.mostPlayed;
  const best = agg.highlights.bestGeneral;
  html += '<div class="statssection"><h3>Highlights</h3>' +
    '<div class="statcards highlightcards">' +
    '<div class="statcard"><span>Most played</span><b>' +
    esc(most.general) + " · " + most.games + "</b></div>" +
    '<div class="statcard"><span>Best general' +
    (agg.highlights.bestGeneralMinGames > 1
      ? " (3+ games)" : "") + '</span><b>' + esc(best.general) +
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
    return "<tr><td class=\"statname\">" + esc(row.general) + "</td>" +
      "<td>" + row.games + "</td><td class=\"rolescell\">" +
      roles + "</td><td>" + row.wins + "-" + row.losses +
      "</td><td>" + pct(row.winRate) + "</td><td>" +
      row.damageDealt + "</td><td>" + row.damageReceived +
      "</td><td>" + row.hpRecovered + "</td><td>" +
      avg1(row.avgTurns) + "</td></tr>";
  }).join("");
  html += '<div class="statssection"><h3>Generals</h3>' +
    '<div class="statwrap generalwrap"><table class="stattable">' +
    "<thead><tr><th>General</th><th>Played</th><th>Roles</th>" +
    "<th>W-L</th><th>Win rate</th><th>Damage dealt</th>" +
    "<th>Damage received</th><th>HP recovered</th>" +
    "<th>Avg turns</th></tr></thead><tbody>" + rows +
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
  closeHeadMenu();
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
  setPaused(false);
  setPaused(false, "away");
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
  setPaused(false);
  setPaused(false, "away");
  aiTakeover = false;
  takeoverSeq++;
  document.body.classList.remove("takeover");
  updateTakeoverButton();
  const token = ++S.token;
  S.game = null;
  S.pending = null;
  S.pick = null;
  S.setup = { step: 1, humanRole: null, monarchSeat: undefined, monarchGeneral: null };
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
async function goFullscreen() {
  try {
    await document.documentElement.requestFullscreen();
  } catch (e) {
    // Fullscreen is not available in this browser. Both
    // orientations play without it.
  }
}

// ---- Game Rule view ----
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
  $("rulesview").classList.add("open");
}
function closeRules() {
  $("rulesview").classList.remove("open");
  openHeadMenu();
}

// ---- Setting view ----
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
  $("settingsview").classList.add("open");
}
function closeSettings() {
  $("settingsview").classList.remove("open");
  openHeadMenu();
}

// ---- Chrome wiring ----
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
// Opening the dropdown pauses the game; Resume, the hamburger
// again, or an outside tap closes it and resumes. Game Rules,
// Settings, and the leave confirmation keep the game paused
// behind them and return to the dropdown when closed.
function openHeadMenu() {
  setPaused(true);
  $("headmenu").classList.add("open");
  $("hamburgerbtn").setAttribute("aria-expanded", "true");
}
function closeHeadMenu(resume = true) {
  $("headmenu").classList.remove("open");
  $("hamburgerbtn").setAttribute("aria-expanded", "false");
  if (resume) {
    setPaused(false);
    setPaused(false, "away");
    scheduleTakeoverAnswer();
  }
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
  closeHeadMenu();
}
// Real holding away from the foreground. Leaving the app,
// locking the screen, or switching tabs adds the "away"
// pause reason, so bot timers, the animation queue, arrows,
// and prompts hold exactly instead of crawling under browser
// throttling and bursting on return. Coming back keeps the
// game paused and opens the hamburger dropdown as the visual
// signal; Resume or an outside tap releases the hold. A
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
  // The log drawer layers above the dropdown, so it closes to
  // let the paused signal show. Game Rules, Settings, and the
  // leave confirmation stay as left; closing any of them
  // returns to the dropdown, still paused.
  $("logdrawer").classList.remove("open");
  if ($("rulesview").classList.contains("open") ||
      $("settingsview").classList.contains("open") ||
      $("menupopup").classList.contains("open")) {
    setPaused(true);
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
$("startfullbtn").onclick = goFullscreen;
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
$("resumebtn").onclick = () => closeHeadMenu();
$("menupopup").onclick = (ev) => {
  if (ev.target === $("menupopup")) cancelHome();
};
$("homebtn").onclick = () => {
  closeHeadMenu(false);
  $("menupopup").classList.add("open");
};
function cancelHome() {
  $("menupopup").classList.remove("open");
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
  closeHeadMenu();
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
  if ($("headmenu").classList.contains("open") &&
      !$("headmenu").contains(ev.target) &&
      !$("hamburgerbtn").contains(ev.target)) {
    closeHeadMenu();
  }
  const drawer = $("logdrawer");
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
    scoreChart,
    onCardTakenEvent, autoAnswer, closeHeadMenu, toggleHeadMenu,
    openHeadMenu, openMenu, closeMenu, onAwayHidden, onAwayVisible,
    onDyingRescueEvent, thinkingSeat,
    pauseReasons: () => [...pauseReasons],
    isAiTakeover: () => aiTakeover, promptYieldsEndTurn,
    queueBumperPick, queueCenterFx, queueDrawCards,
    queueDiscardFlight, displayHandCount, adjustDisplayHandCount,
    syncDisplayHandCounts, scrollLogToNewest, renderGameStats,
    runFxQueue, flushPendingFx, fxBusy, setDecider, activeSeat,
    logicalDeciderSeat, applyDisplayedDecider, queueArrows,
    commitScheduledDecider,
    processLogLine };
}
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) =>
      console.warn("Service worker registration failed", err));
  });
}
syncOrientationLayout();
render();
