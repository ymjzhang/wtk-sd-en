// Sanguosha game engine: Basic, plus Strategem of Warfare
// Expansion core systems behind the expansion config flag (default
// off). The role version is Standard, as opposed to Kingdom Wars.
// No DOM, no timers of its own.
// Human decisions go through adapter.ask per docs/design/BUILD_CONTRACT.md.
// Bots decide through src/ai.js. In allBots mode adapter.ask is never
// called and adapter.delay is skipped, so self-play runs at full speed.

import { GENERALS, buildDeck, generalPool, hasMonarchSkill, IDENTITIES, MONARCH_DRAFT_NAMES, SUITS, rankLabel } from "./data.js";
import * as ai from "./ai.js";

export function seededRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function cardDisplayName(card) {
  if (!card) return "";
  return card.name + (card.subtype === "Mount" && card.mount
    ? ` (${card.mount} Mount)` : "");
}
export function cardLabel(card) {
  if (!card) return "";
  return `${cardDisplayName(card)} ${SUITS[card.suit].symbol}${rankLabel(card.rank)}`;
}

// End-of-game stat report fields, tracked per player from engine
// events so bots and the human count alike. Definitions:
// - damageDealt: HP damage inflicted on other players. Self-inflicted
//   damage and sourceless damage (Lightning) credit nobody as dealer.
// - damageReceived: all HP damage taken, plus HP loss such as Self
//   Sacrifice, which counts as received and never as dealt.
// - eliminations: kills credited to a distinct source player.
// - hpRecovered: actual HP regained, capped at max HP.
// - saves: Peach or First Aid cards played on a dying player, counted
//   per card played during dying rescue, even if the player still dies.
// - attacksPlayed: every Attack played, including converted Attacks,
//   Serpent Spear Attacks (one per use), Borrowed Sword forced Attacks
//   (credited to the holder), Duel and Barbarian Invasion responses,
//   and Influencing helper Attacks. A Sky Piercing Halberd Attack
//   counts once however many targets it has.
// - attacksLanded: Attacks resolved against a target that dealt at
//   least 1 damage, counted once per Attack card even when a
//   multi-target Attack damages several targets. Duel, Barbarian
//   Invasion, and Influencing Attacks never land damage themselves,
//   so they add to attacksPlayed only.
// - dodgesPlayed: every Dodge played, including Braveheart and
//   Empress Dowager conversions, Serpent Spear plus Braveheart, and a
//   successful Eight Trigrams Formation judgement, which counts as
//   having played a Dodge. A failed judgement counts neither stat.
//   Entourage helper Dodges credit the helper who played them.
// - attacksDodged: Attacks fully negated by that player's Dodge
//   response. A Dodge forced through by Rock Cleaving Axe, or one of
//   two Dodges owed to Lv Bu that still lets damage through, counts
//   as played but not as an Attack dodged. Raining Arrows Dodges
//   count as played but are not Attacks dodged.
// Scoring counters, feeding Jason's points rubric in history.js:
// - clutchEliminations: eliminations credited while at 1 HP.
// - firstElimination: 1 when this player scored the game's first
//   credited elimination. A sourceless or self first death uses up
//   the first elimination with no credit.
// - monarchSaves: the subset of saves played on the Monarch.
// - negationsForAllies: Negation cards played on a Spell aimed at
//   the player or a true ally. Allies share true faction: Monarch
//   and Ministers together, Rebels together, Turncoat alone. A
//   Negation that restores a Spell counts when that Spell targeted
//   the player or an ally.
// - ownTurns: turns this player has taken, for survival points.
// - finalBlow: 1 when this player landed the game-ending
//   elimination (Rebel killing the Monarch, or Monarch side
//   killing the last Rebel or Turncoat). Never the Turncoat.
// - monarchMinisterEliminations: eliminations where Monarch and
//   Minister kill each other, either direction. Scoring -10 each.
export function freshStats() {
  return {
    damageDealt: 0,
    damageReceived: 0,
    eliminations: 0,
    hpRecovered: 0,
    saves: 0,
    attacksPlayed: 0,
    attacksLanded: 0,
    dodgesPlayed: 0,
    attacksDodged: 0,
    clutchEliminations: 0,
    firstElimination: 0,
    monarchSaves: 0,
    negationsForAllies: 0,
    ownTurns: 0,
    finalBlow: 0,
    monarchMinisterEliminations: 0,
  };
}

const EQUIP_SLOTS = ["weapon", "armor", "plusMount", "minusMount"];
const HARMFUL_SPELLS = new Set(["Duel", "Burning Bridges", "Steal", "Borrowed Sword",
  "Barbarian Invasion", "Raining Arrows", "Lightning", "Acedia",
  "Iron Chains", "Flame Tactic", "Starvation"]);
export const ATTACK_NAMES = new Set(["Attack", "Fire Attack", "Thunder Attack"]);
export const isAttackName = (name) => ATTACK_NAMES.has(name);
// Single-target Spells the caster wants to land. With the auto-skip
// setting on, the human is never prompted to Negate one of these
// when he played it himself, since playing Negation would only
// cancel his own Spell. Area Spells are separate below: the caster
// may want to Negate one for an ally, or deny an opponent, so other
// players' windows always prompt. Self-harming and delayed Spells
// (Acedia, Lightning, Starvation) are deliberately absent: those
// windows always prompt.
const AUTO_SKIP_OWN_SPELLS = new Set(["Steal", "Burning Bridges", "Duel",
  "Something from Nothing", "Borrowed Sword", "Iron Chains", "Flame Tactic"]);
const AREA_SPELLS = new Set(["Barbarian Invasion", "Raining Arrows",
  "Peach Garden", "Bumper Harvest"]);
// Area Spells whose effect on the human is purely beneficial:
// a card pick or a heal. The human's own window auto-skips
// whoever cast them; other players' windows still prompt, so
// denying an opponent stays possible.
const BENEFICIAL_AREA_SPELLS = new Set(["Peach Garden",
  "Bumper Harvest"]);

export class Game {
  constructor({ adapter = {}, rng = Math.random, playerCount = 5, humanSeat = 0, allBots = false, expansion = false, yuJiSkipNegation, selfSelectGeneralId = null, forcedHumanGeneralId = null } = {}) {
    // Strategem of Warfare Expansion flag. Default off. The UI
    // toggle is remembered between sessions; the engine only
    // reads the flag it is given for this game.
    this.expansion = !!expansion;
    this.extraTurnQueue = [];
    this.adapter = adapter;
    this.rng = rng;
    this.playerCount = IDENTITIES[playerCount] ? playerCount : 5;
    this.humanSeat = humanSeat;
    this.allBots = allBots;
    this.players = [];
    this.deck = [];
    this.discardPile = [];
    this.currentSeat = 0;
    this.phase = "Setup";
    this.turnCount = 0;
    this.winner = null;
    this.logLines = [];
    // Absolute log numbering: every entry carries its own index,
    // counted from 1 for the whole game, so numbering stays
    // stable when the 600-entry cap drops old lines. logLines
    // stays a plain string array for existing readers; the
    // parallel logEntries array holds {index, text, skillEventId}.
    this.logEntries = [];
    this.logSeq = 0;
    this.eventSeq = 0;
    this.lastPlayed = null;
    this.publicReveal = null;
    // Latest Entourage or Influencing event, for UI arrows and the
    // active border. See emitMonarchHelp for the event shapes.
    this.monarchHelp = null;
    this.lastEightTrigrams = null;
    // Latest Bumper Harvest state, for the persistent pick popup.
    // See emitBumperHarvest for the event shapes. The state stays
    // after resolution ends so the UI can keep showing who got
    // what until it dismisses the popup.
    this.bumperHarvest = null;
    this.sowingDistrust = null;
    // Latest dying rescue event, for the visible rescue round.
    // See emitDyingRescue for the event shapes.
    this.dyingRescueState = null;
    this.lastDamage = null;
    this.firstEliminationDone = false;
    this.setup = { step: 1, humanRole: null, monarchSeat: null, monarchGeneral: null };
    this.started = false;
    // AI Takeover: a bot plays the human seat. The seat keeps its
    // isHuman identity for the UI (hand, tile, role), but every
    // decision branch treats it as bot-controlled while this is on.
    this.aiTakeover = false;
    // Setting, default on: never prompt the human to Negate a
    // beneficial Spell he played himself. The UI syncs the saved
    // value onto the game at start and on every change.
    this.autoSkipOwnNegation = true;
    // Yu Ji Bewilder Negation prompt gate. Default ON (true):
    // a human Yu Ji holding no real Negation is not prompted on
    // every Spell. The UI wires its persisted Skip Negation
    // toggle by setting game.yuJiSkipNegation, or by passing
    // yuJiSkipNegation in the constructor or on the adapter
    // (boolean or function returning boolean). A real Negation
    // in hand prompts normally either way.
    this.yuJiSkipNegation = yuJiSkipNegation != null
      ? yuJiSkipNegation
      : (adapter.yuJiSkipNegation != null
        ? adapter.yuJiSkipNegation : true);
    // Self Select: force the human general from the pool. Set
    // here, on the adapter (selfSelectGeneralId, or an async
    // selfSelectGeneral() callback), through
    // setSelfSelectGeneral(id) before setupGame, or inside
    // general selection by returning any pool id from
    // humanPickGeneral, dealt or undealt. Bots draft or redraft
    // the remaining generals with no duplicates. The picker
    // grays out the Monarch general for a non-Monarch human;
    // the engine also refuses that id.
    this.selfSelectGeneralId = selfSelectGeneralId
      || forcedHumanGeneralId
      || adapter.selfSelectGeneralId
      || adapter.forcedHumanGeneralId || null;
    this.lastSkillUse = null;
    this.lastPhaseLog = null;
    this.aiMinds = null;
    this.farmQueue = [];
    this.farmProcessing = false;
    this.bewilderState = null;
    this.lastDiscardPhase = null;
    // v3.0.2 structured sequence state for the UI. Each event is
    // also passed to adapter.onEvent and to its specific adapter
    // callback when present. See emitStructured for the families.
    this.lastStructuredEvent = null;
    this.resolvingDelayedSpell = null;
    this.lastJudgementEvent = null;
    this.lastNegationEvent = null;
    this.lastFlameTacticEvent = null;
    this.lastPhaseSkip = null;
    this.lastForcedAttack = null;
    this.pointsDuelState = null;
    this.damageDepth = 0;
    this.pendingHeavenlyDraws = [];
    // Silver Lion heal and Daredevil draw owed while dying.
    // They fire only once the owner is alive above 0 HP again.
    this.pendingEquipmentTriggers = [];
    this.lastDiscardCost = null;
  }

  // ---------- basics ----------
  shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  emit() { if (this.adapter.onState) this.adapter.onState(this); }
  // True only while the human personally decides for this player.
  // Under AI Takeover the human seat decides through src/ai.js like
  // every bot, with the same role knowledge and public suspicion
  // record a bot in that seat would hold.
  humanControlled(p) { return !!(p && p.isHuman && !this.aiTakeover); }
  // True faction alignment for scoring. The Turncoat counts only
  // himself as an ally.
  sameFaction(a, b) {
    if (!a || !b) return false;
    if (a.seat === b.seat) return true;
    const side = (role) => role === "Monarch" || role === "Minister"
      ? "Monarch" : role;
    return side(a.role) === side(b.role) && a.role !== "Turncoat";
  }
  setAiTakeover(value) {
    this.aiTakeover = !!value;
    this.emit();
  }
  // Structured card-gain event for the UI flight animation: a card
  // moving into a hand (Treachery, Retaliation, Steal, Assault).
  // Log parsing could not tell the center row to release the cause
  // card toward Cao Cao instead of the discard pile.
  emitCardTaken(event) {
    const full = { type: "cardTaken", eventId: ++this.eventSeq,
      ...event };
    this.lastCardTaken = full;
    if (this.adapter.onCardTaken) this.adapter.onCardTaken(full);
  }
  // Structured bulk-discard event: elimination cleanup and the
  // Monarch-kills-Minister penalty send every zone card to the
  // discard pile with no per-card log line, so the UI needs the
  // count to fly them there.
  emitCardsDiscarded(seat, count, reason, cards = null) {
    if (!count) return;
    const event = { type: "cardsDiscarded", seat, count, reason,
      cards: cards ? [...cards] : null,
      cardUids: cards ? cards.map((c) => c.uid) : null,
      faceUp: !!cards, handCounts: this.handCounts() };
    this.lastCardsDiscarded = event;
    if (this.adapter.onCardsDiscarded) {
      this.adapter.onCardsDiscarded(event);
    }
  }
  // Stat counters reset with each new game in setupGame. The guard
  // keeps scripted test states safe if a player lacks the field.
  addStat(p, field, amount = 1) {
    if (!p || !amount) return;
    if (!p.stats) p.stats = freshStats();
    p.stats[field] = (p.stats[field] || 0) + amount;
  }
  // One played Attack or Dodge unit, credited to whoever played it.
  countResponsePlayed(p, need) {
    if (need === "Attack") this.addStat(p, "attacksPlayed");
    else if (need === "Dodge") this.addStat(p, "dodgesPlayed");
  }
  // Structured damage event for the UI slash. Log parsing proved too
  // fragile a trigger, so every HP loss announces itself directly.
  emitDamage(seat, amount, sourceSeat, kind, element = null) {
    const event = { type: "damage", eventId: ++this.eventSeq, seat, amount,
      sourceSeat: sourceSeat != null ? sourceSeat : null, kind, element };
    this.lastDamage = event;
    if (this.adapter.onDamage) this.adapter.onDamage(event);
  }
  // v3.0.2 structured sequence events. Families and specific
  // callbacks: judgement* -> onJudgement, delayedSpell* ->
  // onDelayedSpell, negation* -> onNegation, flameTactic* ->
  // onFlameTactic, discardPhase* -> onDiscardPhase, phaseSkip and
  // godspeedAttack -> onPhaseSkip, forcedAttack* -> onForcedAttack,
  // pointsDuel* -> onPointsDuel. Every event also goes to
  // adapter.onEvent. Card fields are full card objects; cardUid /
  // cardUids mirror them for keying. Seat fields are numbers or
  // null. Destination strings are "discard", "hand:<seat>",
  // "judgement:<seat>", or "equipment:<seat>".
  emitStructured(event) {
    if (event.eventId == null) event.eventId = ++this.eventSeq;
    this.lastStructuredEvent = event;
    const specific = {
      judgementReveal: "onJudgement", judgementSwap: "onJudgement",
      judgementSettled: "onJudgement",
      delayedSpellResolving: "onDelayedSpell",
      delayedSpellResolved: "onDelayedSpell",
      negationWindowStart: "onNegation",
      negationPlayed: "onNegation", negationWindowEnd: "onNegation",
      flameTacticReveal: "onFlameTactic",
      flameTacticCost: "onFlameTactic",
      flameTacticResolved: "onFlameTactic",
      discardPhaseStart: "onDiscardPhase",
      discardPhaseCards: "onDiscardPhase",
      discardPhaseEnd: "onDiscardPhase",
      phaseSkip: "onPhaseSkip", godspeedAttack: "onPhaseSkip",
      forcedAttackStart: "onForcedAttack",
      forcedAttackEnd: "onForcedAttack",
      pointsDuelReveal: "onPointsDuel",
      pointsDuelSettled: "onPointsDuel",
      pointsDuelPick: "onPointsDuel",
      discardCost: "onDiscardCost",
      skillUse: "onSkillUse",
      phaseLog: "onPhaseLog",
      drawCards: "onDrawCards",
      chainState: "onChainState",
      unchain: "onChainState",
      bewilderDoubt: "onBewilder",
      bewilderBelieve: "onBewilder",
      bewilderDeclare: "onBewilder",
      bewilderResolved: "onBewilder",
      bewilderCleared: "onBewilder",
      areaSpellArrows: "onAreaSpellArrows",
      randomAttack: "onRandomAttack",
      raid: "onRaid",
      wineDying: "onWineDying",
      nirvanaOffer: "onNirvana",
    }[event.type];
    if (event.type.startsWith("judgement")) {
      this.lastJudgementEvent = event;
    } else if (event.type.startsWith("negation")) {
      this.lastNegationEvent = event;
    } else if (event.type.startsWith("flameTactic")) {
      this.lastFlameTacticEvent = event;
    } else if (event.type === "phaseSkip"
      || event.type === "godspeedAttack") {
      this.lastPhaseSkip = event;
    } else if (event.type.startsWith("forcedAttack")) {
      this.lastForcedAttack = event;
    }
    if (specific && this.adapter[specific]) {
      this.adapter[specific](event);
    }
    if (this.adapter.onEvent) this.adapter.onEvent(event);
    this.emit();
    return event;
  }
  handCounts() {
    const counts = {};
    for (const p of this.players) counts[p.seat] = p.hand.length;
    return counts;
  }
  emitSowingDistrust(type, extra = {}) {
    const state = this.sowingDistrust || {};
    const event = { type, eventId: ++this.eventSeq,
      zhouSeat: state.zhouSeat ?? null,
      targetSeat: state.targetSeat ?? null,
      chosenSuit: state.chosenSuit ?? null, ...extra };
    if (this.adapter.onSowingDistrust) {
      this.adapter.onSowingDistrust(event);
    }
    this.emit();
    return event;
  }
  // Skill broadcast: one structured event per skill use, fired
  // before the skill result lands, with a log line naming the
  // skill first. Shape: {type:"skillUse", skillName, seat,
  // generalName, targetSeat, targetSeats, arrow, arrows}.
  // arrow is {fromSeat, toSeat, kind:"skill"} when a target is
  // known, so the UI can draw Taishi Ci Justice, Sowing
  // Distrust, Dian Wei Assault, Raid, and every other targeted
  // skill the same way. opts.log === false keeps the event but
  // leaves logging to a caller line that already names the
  // skill before its result.
  emitSkillUse(p, skillName, opts = {}) {
    if (!p || !skillName) return null;
    const targetSeats = opts.targetSeats
      || (opts.targetSeat != null ? [opts.targetSeat] : []);
    const event = { type: "skillUse", skillName,
      seat: p.seat, ownerSeat: p.seat,
      deciderSeat: opts.deciderSeat != null ? opts.deciderSeat : p.seat,
      generalName: p.name,
      targetSeat: targetSeats.length ? targetSeats[0] : null,
      targetSeats: [...targetSeats],
      arrow: targetSeats.length
        ? { fromSeat: p.seat, toSeat: targetSeats[0],
            kind: "skill", skillName,
            fromZone: opts.fromZone || null } : null,
      arrows: targetSeats.map((toSeat) => ({
        fromSeat: p.seat, toSeat, kind: "skill", skillName,
        fromZone: opts.fromZone || null })),
      ...opts.extra };
    if (event.eventId == null) event.eventId = ++this.eventSeq;
    this.lastSkillUse = event;
    this.emitStructured(event);
    if (opts.log !== false) {
      const targetNames = targetSeats
        .map((seat) => this.players[seat]
          && this.players[seat].name).filter(Boolean).join(", ");
      this.log(`${p.name} uses ${skillName}${targetNames ? ` on ${targetNames}` : ""}.`,
        { skillEventId: event.eventId });
    }
    return event;
  }
  // Every phase logs an entry, so the Game Log shows the full
  // turn skeleton: Preparation, Judgement, Draw, Play, Discard,
  // Final, and End Turn. Numbering is UI rendering over these
  // entries. Event: {type:"phaseLog", seat, phase, turnCount}.
  logPhase(p, phase) {
    this.phase = phase;
    const event = { type: "phaseLog", seat: p.seat,
      generalName: p.name, phase, turnCount: this.turnCount };
    this.lastPhaseLog = event;
    this.emitStructured(event);
    this.log(phase === "End Turn"
      ? `${p.name} ends the turn.`
      : `${p.name}'s ${phase} phase.`);
    this.emit();
    return event;
  }
  setSelfSelectGeneral(id) {
    this.selfSelectGeneralId = id || null;
    this.emit();
  }
  // Generals the human may Self Select from in this game.
  selfSelectPool() {
    return generalPool(this.expansion);
  }
  yuJiSkipNegationOn() {
    const value = typeof this.yuJiSkipNegation === "function"
      ? this.yuJiSkipNegation() : this.yuJiSkipNegation;
    return value !== false;
  }
  log(text, meta = {}) {
    const entry = { index: ++this.logSeq, text,
      skillEventId: meta.skillEventId ?? null,
      eventId: meta.eventId ?? meta.skillEventId ?? null };
    this.logLines.push(text);
    this.logEntries.push(entry);
    if (this.logLines.length > 600) {
      this.logLines.shift();
      this.logEntries.shift();
    }
    this.emit();
    return entry;
  }
  async pause(ms = 650) {
    if (!this.allBots && this.adapter.delay) await this.adapter.delay(ms);
  }
  // Animation gate: resolution outcomes wait until the UI has
  // finished the arrow, card flight, and claw that lead to them,
  // plus the green border dwell on the decider. Unlike pause it
  // adds no fixed pacing of its own. Self-play skips it, as with
  // delay, so bot games run at full speed.
  async gate(opts = {}) {
    if (!this.allBots && this.adapter.gate) await this.adapter.gate(opts);
  }
  alivePlayers() { return this.players.filter((p) => p.alive); }
  monarch() { return this.players.find((p) => p.role === "Monarch"); }
  current() { return this.players[this.currentSeat]; }
  hasSkill(p, name) {
    if (!p || p.skillsLost) return false;
    if (p.lostSkills && p.lostSkills.includes(name)) return false;
    if (p.gainedSkills && p.gainedSkills.includes(name)) return true;
    if (!p.general) return false;
    const skill = p.general.skills.find((s) => s.name === name);
    if (!skill) return false;
    // Awakened skills printed on the general (Raid, Stargazing for
    // Jiang Wei) stay locked until the awakening grants them.
    if (skill.awakened) return false;
    return true;
  }
  // Rosy Cheeks: Xiao Qiao spade cards count as hearts wherever she
  // uses or plays them. Other players cards keep their printed suit.
  effectiveSuit(p, card) {
    if (!card) return null;
    if (p && this.hasSkill(p, "Rosy Cheeks") && card.suit === "spade") {
      return "heart";
    }
    return card.suit;
  }
  isRedFor(p, card) {
    const suit = this.effectiveSuit(p, card);
    return !!(suit && SUITS[suit].red);
  }
  genderOf(p) {
    return (p && (p.gender || (p.general && p.general.gender))) || null;
  }
  // Skill state systems for expansion generals (stage 2 fills the
  // triggers). Limited skills fire once per game, awakening skills fire
  // once and may grant skills, and skill loss is permanent, Monarch and
  // awakened skills included (Broken Heart).
  useLimited(p, skillName) {
    if (!p.limitedUsed) p.limitedUsed = {};
    if (p.limitedUsed[skillName]) return false;
    p.limitedUsed[skillName] = true;
    return true;
  }
  hasUsedLimited(p, skillName) {
    return !!(p && p.limitedUsed && p.limitedUsed[skillName]);
  }
  markAwakened(p, skillName) {
    if (!p.awakened) p.awakened = {};
    if (p.awakened[skillName]) return false;
    p.awakened[skillName] = true;
    return true;
  }
  isAwakened(p, skillName) {
    return !!(p && p.awakened && p.awakened[skillName]);
  }
  gainSkill(p, skillName) {
    if (!p.gainedSkills) p.gainedSkills = [];
    if (!p.gainedSkills.includes(skillName)) p.gainedSkills.push(skillName);
    this.emit();
  }
  loseSkill(p, skillName) {
    if (!p.lostSkills) p.lostSkills = [];
    if (!p.lostSkills.includes(skillName)) p.lostSkills.push(skillName);
    this.emit();
  }
  loseAllSkills(p, reason = null, owner = null) {
    p.skillsLost = true;
    // Broken Heart also ends skill states already switched on
    // this turn: Heroic Duo conversion, Justice of Heaven
    // Attack allowance or ban, and Bared Bodied damage.
    if (p.flags) {
      delete p.flags.heroicDuoColor;
      delete p.flags.justiceWin;
      delete p.flags.justiceNoAttack;
      delete p.flags.baredBodied;
    }
    if (owner && reason) {
      this.emitSkillUse(owner, reason,
        { targetSeat: p.seat, log: false });
    }
    this.log(`${p.name} loses all general skills${reason ? ` (${reason})` : ""}.`);
    this.emit();
  }
  // Chained status is one global shared state. Every chained player
  // takes elemental damage when any chained player does.
  setChained(p, value, reason = null) {
    p.chained = !!value;
    // Unchain from elemental damage is simultaneous with that
    // damage on screen, even though the state clears after the
    // spread finishes. The event says so, and dealDamageSingle
    // fires a matching unchain event at the damage moment; the
    // UI may override its chain overlay from either.
    this.emitStructured({ type: "chainState", seat: p.seat,
      chained: p.chained, reason,
      simultaneousWithDamage: !p.chained
        && reason === "elemental damage" });
    this.log(`${p.name} is ${p.chained ? "chained" : "unchained"}${reason ? ` (${reason})` : ""}.`);
    this.emit();
  }
  chainedPlayers() {
    return this.alivePlayers().filter((q) => q.chained);
  }
  // Flipped general: targetable, skills and Peach rescue allowed, only
  // the flipped player's own turn is skipped (see takeTurn).
  setFlipped(p, value, reason = null) {
    p.flipped = !!value;
    this.log(`${p.name}'s general is flipped ${p.flipped ? "face-down" : "face-up"}${reason ? ` (${reason})` : ""}.`);
    this.emit();
  }
  // Markers (Scar, Farmland) sit face up on the general. They are not in
  // hand, equipment, or judgement zones, so steal and discard effects
  // cannot touch them unless a skill says otherwise.
  markersOf(p, type) {
    if (!p.markers) p.markers = { Scar: [], Farmland: [] };
    if (!p.markers[type]) p.markers[type] = [];
    return p.markers[type];
  }
  markerCount(p, type) { return this.markersOf(p, type).length; }
  addMarker(p, type, card) {
    this.markersOf(p, type).push(card);
    this.log(`${p.name} gains a ${type} marker: ${cardLabel(card)} (${type} x${this.markerCount(p, type)}).`);
    this.emit();
    return card;
  }
  removeMarker(p, type, cardUid = null) {
    const list = this.markersOf(p, type);
    const idx = cardUid ? list.findIndex((c) => c.uid === cardUid) : 0;
    if (idx < 0 || !list.length) return null;
    const [card] = list.splice(idx, 1);
    this.emit();
    return card;
  }
  clearMarkers(p, destination = "discard") {
    const cards = [...this.markersOf(p, "Scar"), ...this.markersOf(p, "Farmland")];
    p.markers = { Scar: [], Farmland: [] };
    if (destination === "discard") {
      for (const card of cards) this.discardCard(card);
    }
    return cards;
  }
  // Hand limit: current HP, except Zhou Tai with Scars, whose limit
  // equals his Scar count. handLimitOverride is the hook for stage 2
  // skills such as Delegation and Descent.
  handLimit(p) {
    if (p.handLimitOverride != null) return p.handLimitOverride;
    let limit;
    if (this.hasSkill(p, "Undying") && this.markerCount(p, "Scar") > 0) {
      limit = this.markerCount(p, "Scar");
    } else {
      limit = Math.max(0, p.hp);
    }
    // Descent (Yuan Shao Monarch): +2 per living Qun player.
    if (p.role === "Monarch" && this.hasSkill(p, "Descent")) {
      limit += 2 * this.alivePlayers()
        .filter((q) => q.kingdom === "Qun").length;
    }
    return limit;
  }
  grantExtraTurn(seat) {
    this.extraTurnQueue.push(seat);
    this.emit();
  }
  // Reforge: discard the card, draw a card. Mutually exclusive with the
  // card's normal use (Iron Chains chaining).
  reforge(p, card, opts = {}) {
    this.discardCard(card);
    if (opts.hiddenIdentity) {
      // Bewilder undoubted: the physical card stays face down in
      // the discard pile and its identity never reaches the log.
      card.faceDownDiscard = true;
      this.log(`${p.name} reforges a face-down card and draws a card (Bewilder).`);
    } else {
      delete card.faceDownDiscard;
      this.log(`${p.name} reforges ${cardLabel(card)} and draws a card.`);
    }
    this.drawCards(p, 1, true);
    this.emit();
  }
  nextAliveSeat(fromSeat) {
    for (let i = 1; i <= this.players.length; i++) {
      const seat = (fromSeat + i) % this.players.length;
      if (this.players[seat].alive) return seat;
    }
    return fromSeat;
  }
  orderFrom(seat) {
    const out = [];
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[(seat + i) % this.players.length];
      if (p.alive) out.push(p);
    }
    return out;
  }
  isRed(card) { return SUITS[card.suit].red; }
  // A converted delayed spell keeps its printed name. asDelayed records
  // what it counts as while it sits in a judgement zone.
  delayedName(card) { return card.asDelayed || card.name; }

  distance(fromSeat, toSeat) {
    if (fromSeat === toSeat) return 0;
    const from = this.players[fromSeat];
    const to = this.players[toSeat];
    const seats = this.alivePlayers().map((p) => p.seat);
    const i = seats.indexOf(fromSeat);
    const j = seats.indexOf(toSeat);
    if (i < 0 || j < 0) return 99;
    const n = seats.length;
    let d = Math.min((j - i + n) % n, (i - j + n) % n);
    if (from.equipment.minusMount) d -= 1;
    if (this.hasSkill(from, "Horse Riding")) d -= 1;
    // Farmland markers reduce outgoing distance only (Deng Ai).
    if (from.markers && from.markers.Farmland
      && this.hasSkill(from, "Farmsteading")) {
      d -= from.markers.Farmland.length;
    }
    if (this.hasSkill(from, "Militia") && from.hp > 2) d -= 1;
    if (to.equipment.plusMount) d += 1;
    if (this.hasSkill(to, "Militia") && to.hp <= 2) d += 1;
    return Math.max(1, d);
  }
  attackRange(seat) {
    const p = this.players[seat];
    return p.equipment.weapon ? p.equipment.weapon.range : 1;
  }
  // Range alone, with no target legality. Damage skills that
  // use Attack Range without declaring an Attack (Dian Wei
  // Assault, Tiger against Wolf victim choice) read this, so
  // Empty Fortress Stratagem never blocks them. It blocks
  // Attack and Duel declarations only.
  inAttackRange(fromSeat, toSeat) {
    if (fromSeat === toSeat) return false;
    const to = this.players[toSeat];
    if (!to || !to.alive) return false;
    const from = this.players[fromSeat];
    if (from.flags && from.flags.justiceWin
      && this.hasSkill(from, "Justice of Heaven")
      && this.currentSeat === fromSeat) return true;
    return this.distance(fromSeat, toSeat) <= this.attackRange(fromSeat);
  }
  canAttack(fromSeat, toSeat) {
    const to = this.players[toSeat];
    if (!to || !to.alive) return false;
    if (this.hasSkill(to, "Empty Fortress Stratagem") && to.hand.length === 0) return false;
    return this.inAttackRange(fromSeat, toSeat);
  }

  assignGeneral(p, general, isMonarch) {
    p.general = general;
    p.name = general.displayName || general.name;
    p.kingdom = general.kingdom;
    p.gender = general.gender;
    p.maxHp = general.maxHp + (isMonarch ? 1 : 0);
    p.hp = p.maxHp;
  }

  // ---------- setup ----------
  async setupGame() {
    const roles = this.shuffle(IDENTITIES[this.playerCount]);
    this.players = roles.map((role, seat) => ({
      seat,
      name: "",
      general: null,
      kingdom: null,
      gender: null,
      role,
      roleRevealed: role === "Monarch",
      hp: 0,
      maxHp: 0,
      hand: [],
      equipment: { weapon: null, armor: null, plusMount: null, minusMount: null },
      judgement: [],
      alive: true,
      eliminatedTurn: null,
      isHuman: !this.allBots && seat === this.humanSeat,
      attackedThisTurn: false,
      flags: {},
      chained: false,
      flipped: false,
      markers: { Scar: [], Farmland: [] },
      skillsLost: false,
      lostSkills: [],
      gainedSkills: [],
      limitedUsed: {},
      awakened: {},
      handLimitOverride: null,
      breakCaptivityUses: 0,
      breakdownAbove5: 0,
      breakdownLastMode: null,
      stats: freshStats(),
    }));
    ai.initMinds(this);
    this.firstEliminationDone = false;
    const monarchSeat = roles.indexOf("Monarch");
    this.currentSeat = monarchSeat;
    const humanRole = this.allBots ? null : roles[this.humanSeat];
    this.setup = { step: 1, humanRole, monarchSeat, monarchGeneral: null };
    this.phase = "Setup";
    this.deck = this.shuffle(buildDeck(this.expansion));
    this.discardPile = [];
    this.emit();
    if (this.adapter.onSetup) {
      await this.adapter.onSetup({ step: 1, humanRole, monarchSeat, monarchGeneral: null });
    }
    await this.pause(500);

    // Q2: only the Monarch's unpicked generals return to the pool.
    // The Monarch picks first and is revealed. Every non-Monarch then
    // picks simultaneously from disjoint option sets: all options are
    // dealt at once, choices are collected without assigning or
    // revealing any general, and everyone reveals together at the end.
    let pool = this.shuffle(generalPool(this.expansion));
    this.draftOptions = [];
    // Self Select: resolve the forced human general before any
    // draft, and remove it from the pool so bots draft the
    // remaining generals with no duplicates.
    let selfSelected = null;
    if (!this.allBots) {
      let forcedId = this.selfSelectGeneralId;
      if (!forcedId && typeof this.adapter.selfSelectGeneral === "function") {
        forcedId = await this.adapter.selfSelectGeneral(
          this.selfSelectPool(), { role: humanRole, monarchSeat });
      }
      if (forcedId) {
        selfSelected = pool.find((g) => g.id === forcedId) || null;
        if (selfSelected) {
          pool = pool.filter((g) => g.id !== selfSelected.id);
          this.setup.selfSelectGeneralId = selfSelected.id;
        }
      }
    }
    const monarchPlayer = this.players[monarchSeat];
    this.setup.step = 2;
    if (this.adapter.onSetup) {
      await this.adapter.onSetup({
        step: 2, humanRole, monarchSeat, monarchGeneral: null,
      });
    }
    let monarchOptions;
    if (this.expansion) {
      // Expansion Monarch draft: 3 random generals with a Monarch skill
      // plus 2 random disjoint generals. Unpicked generals return to
      // the pool below, since only the chosen general leaves it. Yu Ji
      // is excluded from the bot pool entirely.
      const monarchSkillPool = this.shuffle(pool.filter(hasMonarchSkill));
      const trio = monarchSkillPool.slice(0, 3);
      const trioIds = new Set(trio.map((g) => g.id));
      const rest = pool.filter((g) => !trioIds.has(g.id)
        && (monarchPlayer.isHuman || !g.botExcluded));
      monarchOptions = [...trio, ...rest.slice(0, 2)];
    } else {
      const trio = MONARCH_DRAFT_NAMES
        .map((name) => GENERALS.find((g) => g.name === name))
        .filter((g) => pool.some((q) => q.id === g.id));
      const rest = pool.filter((g) => !trio.some((t) => t.id === g.id));
      // Cao Cao, Liu Bei, and Sun Quan always sit on the top row, in
      // that order, with the 2 randomly drawn generals below them.
      monarchOptions = [...trio, ...rest.slice(0, 2)];
    }
    this.draftOptions.push({
      seat: monarchSeat, role: "Monarch",
      optionIds: monarchOptions.map((g) => g.id),
    });
    let monarchChosen;
    if (monarchPlayer.isHuman && selfSelected) {
      monarchChosen = selfSelected;
      monarchOptions = [selfSelected,
        ...monarchOptions.filter((g) => g.id !== selfSelected.id)];
      this.draftOptions[this.draftOptions.length - 1].optionIds =
        monarchOptions.map((g) => g.id);
    } else if (monarchPlayer.isHuman && this.adapter.humanPickGeneral) {
      const id = await this.adapter.humanPickGeneral(monarchOptions, {
        role: "Monarch", monarchGeneral: null, monarchSeat,
        selfSelectPool: this.selfSelectPool(),
        unavailableGeneralIds: [],
      });
      // Self Select inside general selection: the UI may return
      // any general from the full pool, dealt or undealt. Honor
      // it and take it out of the pool below, so the bots draft
      // the remaining generals with no duplicates.
      monarchChosen = this.selfSelectPool().find((g) => g.id === id) ||
        monarchOptions[0];
      if (!monarchOptions.some((g) => g.id === monarchChosen.id)) {
        this.selfSelectGeneralId = monarchChosen.id;
        this.setup.selfSelectGeneralId = monarchChosen.id;
        monarchOptions = [monarchChosen, ...monarchOptions];
        this.draftOptions[this.draftOptions.length - 1].optionIds =
          monarchOptions.map((g) => g.id);
      }
    } else {
      monarchChosen = ai.pickGeneral(monarchOptions, "Monarch", null,
        this.rng, { seat: monarchSeat, monarchSeat,
          playerCount: this.playerCount, expansion: this.expansion });
    }
    pool = pool.filter((g) => g.id !== monarchChosen.id);
    this.assignGeneral(monarchPlayer, monarchChosen, true);
    this.setup.monarchGeneral = monarchChosen;
    this.emit();
    await this.pause(350);

    const others = this.players.filter((p) => p.role !== "Monarch");
    const dealt = others.map((p) => {
      const count = p.role === "Turncoat" ? 4 : 3;
      const options = pool.slice(0, count);
      const ids = new Set(options.map((g) => g.id));
      pool = pool.filter((g) => !ids.has(g.id));
      this.draftOptions.push({
        seat: p.seat, role: p.role, optionIds: options.map((g) => g.id),
      });
      return { player: p, options };
    });
    // Yu Ji is excluded from the bot pool entirely. A bot dealt Yu Ji
    // swaps him for an undealt general; the human may still pick him.
    for (const deal of dealt) {
      if (deal.player.isHuman) continue;
      const idx = deal.options.findIndex((g) => g.botExcluded);
      if (idx < 0) continue;
      const replacement = pool.find((g) => !g.botExcluded);
      if (!replacement) continue;
      const [yuJi] = deal.options.splice(idx, 1, replacement);
      pool = pool.filter((g) => g.id !== replacement.id);
      pool.push(yuJi);
      const record = this.draftOptions.find((d) => d.seat === deal.player.seat);
      if (record) record.optionIds = deal.options.map((g) => g.id);
    }
    this.setup.step = 3;
    if (this.adapter.onSetup) {
      await this.adapter.onSetup({
        step: 3, humanRole, monarchSeat,
        monarchGeneral: this.setup.monarchGeneral,
      });
    }
    const choices = new Map();
    const humanDeal = dealt.find(({ player: p }) => p.isHuman);
    if (humanDeal && selfSelected) {
      // The dealt options return to the pool unused; bots were
      // dealt disjoint sets that never contained the forced
      // general, so no duplicate can appear.
      humanDeal.options = [selfSelected];
      const record = this.draftOptions
        .find((d) => d.seat === humanDeal.player.seat);
      if (record) record.optionIds = [selfSelected.id];
      choices.set(humanDeal.player.seat, selfSelected);
    } else if (humanDeal && this.adapter.humanPickGeneral) {
      const id = await this.adapter.humanPickGeneral(humanDeal.options, {
        role: humanDeal.player.role,
        monarchGeneral: this.setup.monarchGeneral,
        monarchSeat,
        selfSelectPool: this.selfSelectPool(),
        unavailableGeneralIds: [monarchChosen.id],
      });
      // Self Select inside general selection: honor any pool
      // general the UI returns, dealt or undealt, except the
      // Monarch general, which the picker grays out. The human
      // pick is resolved before the bots choose, so a general
      // dealt to a bot is swapped out of that bot set and the
      // bots redraft from the remaining generals, no duplicates.
      const picked = this.selfSelectPool()
        .find((g) => g.id === id && g.id !== monarchChosen.id);
      const chosen = picked || humanDeal.options[0];
      if (!humanDeal.options.some((g) => g.id === chosen.id)) {
        this.selfSelectGeneralId = chosen.id;
        this.setup.selfSelectGeneralId = chosen.id;
        // Replacement stock: the undealt pool plus the human
        // dealt options, which return unused.
        const stock = [...pool, ...humanDeal.options]
          .filter((g) => g.id !== chosen.id);
        pool = pool.filter((g) => g.id !== chosen.id);
        for (const deal of dealt) {
          if (deal.player.isHuman) continue;
          const idx = deal.options
            .findIndex((g) => g.id === chosen.id);
          if (idx < 0) continue;
          const replacement = stock.find((g) => !g.botExcluded
            && !dealt.some((d) => d.options
              .some((q) => q.id === g.id)));
          if (replacement) {
            deal.options.splice(idx, 1, replacement);
            pool = pool.filter((g) => g.id !== replacement.id);
          } else {
            deal.options.splice(idx, 1);
          }
          const record = this.draftOptions
            .find((d) => d.seat === deal.player.seat);
          if (record) {
            record.optionIds = deal.options.map((g) => g.id);
          }
        }
        humanDeal.options = [chosen];
        const record = this.draftOptions
          .find((d) => d.seat === humanDeal.player.seat);
        if (record) record.optionIds = [chosen.id];
      }
      choices.set(humanDeal.player.seat, chosen);
    } else if (humanDeal) {
      choices.set(humanDeal.player.seat, humanDeal.options[0]);
    }
    // Bots choose last, from their final option sets, so a Self
    // Select swap above is already reflected in their draft.
    for (const { player: p, options } of dealt) {
      if (!p.isHuman) {
        choices.set(p.seat, ai.pickGeneral(options, p.role,
          this.setup.monarchGeneral, this.rng,
          { seat: p.seat, monarchSeat, playerCount: this.playerCount,
            expansion: this.expansion }));
      }
    }
    // Simultaneous reveal: every general lands at once.
    for (const { player: p } of dealt) {
      this.assignGeneral(p, choices.get(p.seat), false);
    }
    this.emit();
    await this.pause(350);
    for (const p of this.players) this.drawCards(p, 4, true);
    this.currentSeat = monarchSeat;
    this.started = true;
    this.phase = "Preparation";
    const monarch = this.monarch();
    this.log(`${monarch.name} is the Monarch and takes the first turn.`);
    if (!this.allBots) {
      const human = this.players[this.humanSeat];
      this.log(`You are ${human.name}, the ${human.role}.`);
    }
    this.emit();
  }

  async run(maxTurns = 600) {
    if (!this.started) await this.setupGame();
    // Extra turns (Liu Shan Delegation) run immediately after the
    // granting turn, then normal order resumes where it left off.
    // Seating Liu Shan, A, B: give A, A extra turn, then A original
    // turn. Give B, B extra turn, then A, then B own turn.
    let pendingNormalSeat = null;
    while (!this.winner && this.turnCount < maxTurns) {
      const p = this.current();
      if (p.alive) await this.takeTurn(p);
      if (this.winner) break;
      this.turnCount++;
      const extraSeat = this.extraTurnQueue.findIndex(
        (seat) => this.players[seat] && this.players[seat].alive);
      if (extraSeat >= 0) {
        const [seat] = this.extraTurnQueue.splice(extraSeat, 1);
        if (pendingNormalSeat == null) {
          pendingNormalSeat = this.nextAliveSeat(this.currentSeat);
        }
        this.currentSeat = seat;
      } else if (pendingNormalSeat != null) {
        this.currentSeat = this.players[pendingNormalSeat].alive
          ? pendingNormalSeat
          : this.nextAliveSeat(pendingNormalSeat);
        pendingNormalSeat = null;
      } else {
        this.currentSeat = this.nextAliveSeat(this.currentSeat);
      }
    }
    this.phase = "Game Over";
    this.emit();
    if (this.winner && this.adapter.onGameOver) this.adapter.onGameOver(this.winner);
    return this.winner;
  }

  // ---------- card zones ----------
  ensureDeck() {
    if (this.deck.length === 0 && this.discardPile.length > 0) {
      this.deck = this.shuffle(this.discardPile);
      this.discardPile = [];
      this.log("The discard pile is shuffled into a new deck.");
    }
  }
  drawCards(p, count, silent = false) {
    const drawn = [];
    for (let i = 0; i < count; i++) {
      this.ensureDeck();
      if (!this.deck.length) break;
      const card = this.deck.pop();
      delete card.faceDownDiscard;
      p.hand.push(card);
      drawn.push(card);
    }
    if (drawn.length) {
      // Draw flight event: deck to target, count only. Card
      // identities stay hidden for bot hands. Inspiring and
      // every other draw share this shape.
      this.emitStructured({ type: "drawCards", seat: p.seat,
        toSeat: p.seat, fromSeat: null, fromZone: "deck",
        count: drawn.length,
        cardUids: drawn.map((c) => c.uid),
        arrow: { fromSeat: null, fromZone: "deck",
          toSeat: p.seat, kind: "draw" },
        handCounts: this.handCounts() });
    }
    if (!silent && drawn.length) {
      this.log(`${p.name} draws ${drawn.length} card${drawn.length > 1 ? "s" : ""}.`);
    }
    this.emit();
    return drawn;
  }
  equipCards(p) {
    return EQUIP_SLOTS.map((s) => p.equipment[s]).filter(Boolean);
  }
  slotOf(p, card) {
    return EQUIP_SLOTS.find((s) => p.equipment[s] && p.equipment[s].uid === card.uid) || null;
  }
  allZoneCards(p) {
    return [...p.hand, ...this.equipCards(p), ...p.judgement];
  }
  // Conversion skills read hand and equipment zone (Q20 and GENERALS edits).
  handOrEquipCards(p) {
    return [...p.hand, ...this.equipCards(p)];
  }
  findHandOrEquip(p, uid) {
    return this.handOrEquipCards(p).find((c) => c.uid === uid) || null;
  }
  // Remove a card from hand or equipment zone without discarding it.
  // Equipment loss still triggers Daredevil through loseEquipment.
  removeHandOrEquip(p, card) {
    const slot = this.slotOf(p, card);
    // The UI times the hand-count badge to the card flight; it
    // needs to know whether the card left the hand or the
    // equipment zone, which the log line alone cannot say.
    this.lastRemoved = { uid: card.uid, seat: p.seat,
      zone: slot ? "equipment" : "hand" };
    if (slot) {
      this.loseEquipment(p, slot, "limbo");
    } else {
      this.removeFromHand(p, [card]);
    }
  }
  noteCardsLost(p, count) {
    // Farmsteading (Deng Ai): losing cards outside his turn queues a
    // judgement. Loss paths are synchronous, so the queue drains at
    // the next safe point (processFarmQueue callers).
    if (!count || !this.started || !p.alive) return;
    if (this.currentSeat === p.seat) return;
    if (!this.hasSkill(p, "Farmsteading")) return;
    // One judgement per loss event. A single operation that
    // removes several hand or equipment cards (Frost Sword,
    // Staunchness discard, Lament discard, minister penalty,
    // Equilibrium) queues once; the queue drains after the
    // current event completes, so a later separate loss queues
    // again. Judgement-zone and marker losses never reach here.
    if (!this.farmQueue.includes(p.seat)) this.farmQueue.push(p.seat);
  }
  async processFarmQueue() {
    if (this.farmProcessing) return;
    this.farmProcessing = true;
    try {
      while (this.farmQueue.length && !this.winner) {
        const seat = this.farmQueue.shift();
        const deng = this.players[seat];
        if (!deng || !deng.alive || !this.hasSkill(deng, "Farmsteading")) continue;
        const yes = await this.yesNo(deng, "Farmsteading",
          "Make a judgement. A non-Heart becomes a Farmland (Farmsteading)?", {});
        if (!yes) continue;
        const card = await this.revealJudgement(deng, "Farmsteading",
          (c) => c.suit !== "heart");
        if (!card) continue;
        if (card.suit !== "heart") {
          await this.exaltedCheck(deng, card);
          this.addMarker(deng, "Farmland", card);
        } else {
          await this.settleJudgement(deng, card);
        }
      }
    } finally {
      this.farmProcessing = false;
    }
  }
  secondWindIfEmpty(p) {
    if (p.hand.length === 0 && p.alive && this.started
      && this.hasSkill(p, "Second Wind")) {
      this.emitSkillUse(p, "Second Wind");
      this.log(`${p.name} loses the last hand card and draws a card (Second Wind).`);
      this.drawCards(p, 1, true);
      return true;
    }
    return false;
  }
  removeFromHand(p, cards, opts = {}) {
    const had = p.hand.length;
    const lostCount = cards.filter((c) =>
      p.hand.some((h) => h.uid === c.uid)).length;
    const uids = new Set(cards.map((c) => c.uid));
    p.hand = p.hand.filter((c) => !uids.has(c.uid));
    // suppressLossTriggers: the card is deemed still in hand
    // until its settlement ends (Points Duel). The caller
    // fires Second Wind and Farmsteading after settlement.
    if (!opts.suppressLossTriggers) {
      if (had > 0) this.secondWindIfEmpty(p);
      this.noteCardsLost(p, lostCount);
    }
    this.emit();
  }
  // Equipment-loss refill triggers owed while dying fire once
  // the owner is rescued above 0 HP, in the order they were
  // owed. Death discards them. Silver Lion heal is capped by
  // missing HP at firing time, so a full rescue wastes it.
  flushEquipmentTriggers(p) {
    if (!p || !p.alive || p.hp <= 0) return;
    const owed = this.pendingEquipmentTriggers
      .filter((t) => t.seat === p.seat);
    this.pendingEquipmentTriggers = this.pendingEquipmentTriggers
      .filter((t) => t.seat !== p.seat);
    for (const t of owed) {
      if (!p.alive || p.hp <= 0 || this.winner) break;
      if (t.kind === "silverLion" && p.hp < p.maxHp) {
        p.hp += 1;
        this.addStat(p, "hpRecovered", 1);
        this.log(`${p.name} recovers 1 HP as Silver Lion Helmet leaves the equipment zone (${p.hp}/${p.maxHp}).`);
      } else if (t.kind === "daredevil"
        && this.hasSkill(p, "Daredevil")) {
        this.emitSkillUse(p, "Daredevil", { log: false });
        this.log(`${p.name} loses equipment and draws 2 cards (Daredevil).`);
        this.drawCards(p, 2, true);
      }
    }
    if (owed.length) this.emit();
  }
  loseEquipment(p, slot, destination = "discard") {
    const card = p.equipment[slot];
    if (!card) return null;
    this.lastRemoved = { uid: card.uid, seat: p.seat,
      zone: "equipment" };
    p.equipment[slot] = null;
    if (destination === "discard") this.discardCard(card);
    else if (destination && destination.hand) destination.hand.push(card);
    // The card has fully left the equipment zone before any
    // loss trigger is noted (Farmsteading timing).
    this.noteCardsLost(p, 1);
    const dying = p.alive && p.hp <= 0;
    if (card.name === "Silver Lion Helmet" && p.alive) {
      if (dying) {
        this.pendingEquipmentTriggers.push(
          { seat: p.seat, kind: "silverLion" });
      } else if (p.hp < p.maxHp) {
        p.hp += 1;
        this.addStat(p, "hpRecovered", 1);
        this.log(`${p.name} recovers 1 HP as Silver Lion Helmet leaves the equipment zone (${p.hp}/${p.maxHp}).`);
      }
    }
    if (p.alive && this.hasSkill(p, "Daredevil")) {
      if (dying) {
        this.pendingEquipmentTriggers.push(
          { seat: p.seat, kind: "daredevil" });
      } else {
        this.emitSkillUse(p, "Daredevil", { log: false });
        this.log(`${p.name} loses equipment and draws 2 cards (Daredevil).`);
        this.drawCards(p, 2, true);
      }
    }
    this.emit();
    return card;
  }
  // Every discard cost is public: the exact cards lay face up on
  // the table, hold readable, then sweep to the discard pile.
  // The structured event carries identities and origin zones so
  // the UI never guesses from a count-only log line. Serpent
  // Spear cards hold as the Attack cause instead of sweeping.
  emitDiscardCost(p, cards, reason = null, zones = null) {
    const list = (cards || []).filter(Boolean);
    if (!list.length) return null;
    const entries = list.map((card, i) => ({
      card, cardUid: card.uid,
      zone: zones && zones[i] ? zones[i] : "hand",
    }));
    const event = { type: "discardCost", seat: p.seat,
      reason: reason || "Discard", skillName: reason || null,
      cards: [...list], cardUids: list.map((c) => c.uid),
      entries, zones: entries.map((e) => e.zone),
      faceUp: true, destination: "discard",
      holdCenter: reason === "Serpent Spear",
      handCounts: this.handCounts() };
    this.lastDiscardCost = event;
    this.emitStructured(event);
    return event;
  }
  discardFromHand(p, cards, reason = null) {
    const list = (cards || []).filter((c) =>
      p.hand.some((h) => h.uid === c.uid));
    this.removeFromHand(p, cards);
    for (const card of cards) this.discardCard(card);
    if (reason !== "Discard Phase" && reason !== "Flame Tactic"
      && reason !== "suppress") {
      this.emitDiscardCost(p, list, reason);
    }
    this.emit();
  }
  // True while a physical card sits in a player zone. Resolution
  // limbo cards (played, revealed, judgement) are in no zone.
  cardInZone(card) {
    if (!card) return false;
    return this.players.some((p) =>
      p.hand.some((c) => c.uid === card.uid)
      || EQUIP_SLOTS.some((slot) => p.equipment[slot]
        && p.equipment[slot].uid === card.uid)
      || p.judgement.some((c) => c.uid === card.uid)
      || (p.markers && ["Scar", "Farmland"].some((type) =>
        (p.markers[type] || []).some((c) => c.uid === card.uid))));
  }
  // Single entry point to the discard pile. A card in resolution limbo can
  // be discarded, reshuffled into the deck, and discarded again by a later
  // target of the same effect. This guard keeps one physical copy.
  // A card another effect already moved into a zone (Treachery
  // taking the cause card, Giant Elephant taking Barbarian
  // Invasion, Horse Archery handing over the Attack) must never
  // also land in the discard pile, so zone membership blocks the
  // discard. Callers remove the card from its zone first.
  discardCard(card) {
    if (!card) return false;
    if (this.discardPile.some((c) => c.uid === card.uid)) return false;
    delete card.faceDownDiscard;
    if (this.cardInZone(card)) return false;
    const deckIdx = this.deck.findIndex((c) => c.uid === card.uid);
    if (deckIdx >= 0) this.deck.splice(deckIdx, 1);
    this.discardPile.push(card);
    return true;
  }

  // Take or discard one card from a target, chosen by the actor.
  // mode: "steal" and "take" go to the actor hand, "discard" and "frost"
  // go to the discard pile, "assault" takes a random hand card only.
  async takeCardFrom(actor, target, mode, title, opts = {}) {
    let choice = null;
    if (mode === "assault") {
      // Assault grabs a random hand card. No pick popup, for the
      // human or a bot; the arrow and flight tell the story.
      choice = { zone: "hand", cardUid: null };
    } else if (this.humanControlled(actor)) {
      const answer = await this.askHuman(actor, {
        kind: "takeCard", seat: actor.seat, targetSeat: target.seat,
        title: title || `${actor.name} chooses a card from ${target.name}`,
        mode,
        skillName: opts.skillName || null,
        allowDecline: !!opts.allowDecline,
        zones: ["hand", "equipment", "judgement"],
        targetHandCount: target.hand.length,
      });
      if (opts.allowDecline && (answer.decline || answer.cancel)) {
        return null;
      }
      choice = { zone: answer.zone, cardUid: answer.cardUid || null,
        index: answer.index };
    } else {
      choice = ai.chooseTakeCard(this, actor, target, mode === "frost" ? "discard" : mode);
      await this.pause(350);
    }
    if (!choice) return null;
    let card = null;
    if (choice.zone === "hand" || mode === "assault") {
      if (!target.hand.length) return null;
      // A human picks one face-down card by position; that exact
      // card is taken. Bots and Assault stay random.
      card = Number.isInteger(choice.index)
        && target.hand[choice.index] && mode !== "assault"
        ? target.hand[choice.index]
        : target.hand[Math.floor(this.rng() * target.hand.length)];
      // The Steal arrow (or the previous Assault arrow and flight)
      // lands before the card leaves the hand.
      await this.gate({ dwell: false });
      this.removeFromHand(target, [card]);
    } else if (choice.zone === "equipment") {
      const slot = EQUIP_SLOTS.find((s) => target.equipment[s]
        && target.equipment[s].uid === choice.cardUid);
      if (!slot) return null;
      card = target.equipment[slot];
      await this.gate({ dwell: false });
      const dest = (mode === "steal" || mode === "take") ? actor : "discard";
      this.loseEquipment(target, slot, dest);
      return this.finishTake(actor, target, card, mode, "equipment");
    } else if (choice.zone === "judgement") {
      const idx = target.judgement.findIndex((c) => c.uid === choice.cardUid);
      if (idx < 0) return null;
      card = target.judgement[idx];
      await this.gate({ dwell: false });
      target.judgement.splice(idx, 1);
    } else {
      return null;
    }
    return this.finishTake(actor, target, card, mode,
      mode === "assault" ? "hand" : choice.zone);
  }

  // Take or discard several cards in one selection. Frost Sword
  // discards two at once: one modal, two toggles, one Confirm,
  // never two sequential one-card prompts. Choices are captured
  // as physical cards before any removal, so hand indices cannot
  // shift under the second pick.
  async takeCardsFrom(actor, target, mode, title, opts = {}) {
    const total = this.allZoneCards(target).length;
    const count = Math.min(opts.count || 1, total);
    if (!count) return [];
    let choices = [];
    if (this.humanControlled(actor)) {
      const answer = await this.askHuman(actor, {
        kind: "takeCard", seat: actor.seat, targetSeat: target.seat,
        title: title || `${actor.name} chooses ${count} cards from ${target.name}`,
        mode, skillName: opts.skillName || null,
        allowDecline: !!opts.allowDecline,
        zones: ["hand", "equipment", "judgement"],
        targetHandCount: target.hand.length,
        count, minCount: count, maxCount: count,
      });
      if (opts.allowDecline && (answer.decline || answer.cancel)) {
        return null;
      }
      choices = Array.isArray(answer.choices) && answer.choices.length
        ? answer.choices
        : [{ zone: answer.zone, cardUid: answer.cardUid || null,
            index: answer.index }];
    } else {
      // Bot picks stay distinct: each choice is priced against a
      // view of the target with earlier picks already removed.
      const view = { ...target, hand: [...target.hand],
        equipment: { ...target.equipment },
        judgement: [...target.judgement] };
      for (let i = 0; i < count; i++) {
        const choice = ai.chooseTakeCard(this, actor, view,
          mode === "frost" ? "discard" : mode);
        if (!choice) break;
        choices.push(choice);
        if (choice.zone === "hand") view.hand.pop();
        else if (choice.zone === "equipment") {
          const slot = EQUIP_SLOTS.find((sl) => view.equipment[sl]
            && view.equipment[sl].uid === choice.cardUid);
          if (slot) view.equipment[slot] = null;
        } else if (choice.zone === "judgement") {
          view.judgement = view.judgement.filter(
            (c) => c.uid !== choice.cardUid);
        }
      }
      await this.pause(350);
    }
    const picked = [];
    const seen = new Set();
    for (const choice of choices.slice(0, count)) {
      let card = null;
      let zone = choice.zone;
      if (zone === "hand") {
        card = Number.isInteger(choice.index)
          ? target.hand[choice.index] : null;
        if (!card || seen.has(card.uid)) {
          card = target.hand.find((c) => !seen.has(c.uid)) || null;
        }
      } else if (zone === "equipment") {
        card = this.equipCards(target).find(
          (c) => c.uid === choice.cardUid) || null;
      } else if (zone === "judgement") {
        card = target.judgement.find(
          (c) => c.uid === choice.cardUid) || null;
      }
      if (card && !seen.has(card.uid)) {
        seen.add(card.uid);
        picked.push({ card, zone });
      }
    }
    if (!picked.length) return [];
    await this.gate({ dwell: false });
    const taken = [];
    for (const { card, zone } of picked) {
      if (zone === "hand") {
        if (!target.hand.some((c) => c.uid === card.uid)) continue;
        this.removeFromHand(target, [card]);
      } else if (zone === "equipment") {
        const slot = EQUIP_SLOTS.find((sl) => target.equipment[sl]
          && target.equipment[sl].uid === card.uid);
        if (!slot) continue;
        const dest = (mode === "steal" || mode === "take")
          ? actor : "discard";
        this.loseEquipment(target, slot, dest);
      } else if (zone === "judgement") {
        const idx = target.judgement.findIndex(
          (c) => c.uid === card.uid);
        if (idx < 0) continue;
        target.judgement.splice(idx, 1);
      }
      taken.push(this.finishTake(actor, target, card, mode, zone));
    }
    return taken.filter(Boolean);
  }
  async optionalTakeCards(actor, target, mode, title, skillName,
    opts = {}) {
    if (!this.humanControlled(actor)) {
      const yes = await this.yesNo(actor, skillName, title,
        { targetSeat: target.seat });
      if (!yes) return null;
      return this.takeCardsFrom(actor, target, mode, title,
        { ...opts, skillName });
    }
    return this.takeCardsFrom(actor, target, mode, title,
      { ...opts, skillName, allowDecline: true });
  }
  finishTake(actor, target, card, mode, zone = "hand") {
    if (!card) return null;
    this.lastRemoved = { uid: card.uid, seat: target.seat, zone };
    const toActor = mode === "steal" || mode === "take" || mode === "assault";
    if (toActor && !actor.hand.some((c) => c.uid === card.uid)) actor.hand.push(card);
    if (!toActor && !this.discardPile.some((c) => c.uid === card.uid)) {
      this.discardCard(card);
    }
    const delayedRemoval = (card.delayed || card.asDelayed)
      && (mode === "discard" || mode === "steal");
    card.asDelayed = null;
    ai.observe(this, actor.seat, target.seat,
      delayedRemoval ? "helpful" : "hostile", 0.45);
    // Log privacy: a hand card taken into another hand stays
    // hidden, so Assault, Steal, and Retaliation name only the
    // player it came from, never the card. Equipment and
    // judgement cards are public and stay named, as does a hand
    // card discarded face up to the discard pile.
    this.log(toActor && zone === "hand"
      ? `${actor.name} takes a hand card from ${target.name}.`
      : toActor
        ? `${actor.name} takes ${cardLabel(card)} from ${target.name}.`
        : `${actor.name} discards ${cardLabel(card)} from ${target.name}.`);
    if (toActor) {
      // Retaliation, Steal, and Assault share this path. A hand card
      // flies face-down unless it lands in the human hand, where the
      // human may see his own new card. Equipment and judgement
      // cards are public, so they fly face up.
      this.emitCardTaken({
        skill: mode === "take" ? "Retaliation"
          : mode === "steal" ? "Steal" : "Assault",
        fromSeat: target.seat, toSeat: actor.seat,
        card, cards: [card], zone,
        faceDown: zone === "hand" && actor.seat !== this.humanSeat,
      });
    }
    this.emit();
    return card;
  }

  // ---------- human prompts ----------
  async askHuman(p, prompt) {
    this.emit();
    if (!this.adapter.ask) throw new Error("Human prompt reached with no adapter.ask.");
    const answer = await this.adapter.ask(prompt);
    return answer || {};
  }
  async yesNo(p, skillName, text, ctx = {}) {
    const animationEventId = ++this.eventSeq;
    const broadcast = (yes) => {
      // Bewilder doubt and Feathered Fan conversion have their
      // own declaration and log paths. Every other yes is the
      // skill firing, broadcast before its result.
      if (yes && skillName !== "Bewilder"
        && skillName !== "Feathered Fan" && !ctx.noSkillBroadcast) {
        const owner = ctx.owner || p;
        this.emitSkillUse(owner, skillName, {
          deciderSeat: p.seat,
          targetSeat: ctx.targetSeat != null ? ctx.targetSeat
            : (owner.seat !== p.seat ? p.seat : null),
          targetSeats: ctx.targetSeats || null,
          extra: { ...(ctx.noArrow ? { noArrow: true } : {}),
            eventId: animationEventId },
        });
      }
      return yes;
    };
    if (this.humanControlled(p)) {
      // ctx carries prompt data for the UI, such as targetSeat,
      // redirectSeats, or the Entourage and Influencing helperSeats
      // to arrow to. causeCards is reduced to uids and labels.
      const { causeCards, ...rest } = ctx || {};
      const answer = await this.askHuman(p, {
        kind: "yesNo", seat: p.seat, skillName, text,
        animationEventId, ...rest,
        botYes: ai.decideYesNo(this, p, skillName, ctx),
        ...(causeCards ? {
          causeCardUids: causeCards.map((c) => c.uid),
          causeCardLabels: causeCards.map((c) => cardLabel(c)),
        } : {}),
      });
      return broadcast(!!answer.yes);
    }
    const yes = ai.decideYesNo(this, p, skillName, ctx);
    if (yes) await this.pause(300);
    return broadcast(yes);
  }
  // opts.allowCancel adds allowCancel to the human prompt; a
  // {cancel:true} answer returns null instead of a card list, so
  // cost selections for phase skips can be backed out of without
  // paying or skipping. Only opt-in callers see null.
  async chooseCards(p, title, cards, min, max, from, opts = {}) {
    if (this.humanControlled(p)) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const answer = await this.askHuman(p, {
          kind: "chooseCards", seat: p.seat, title, min, max, from,
          cardUids: cards.map((c) => c.uid),
          // Full card objects, so pools the human does not hold, such
          // as the Dauntless target equipment, still render face up.
          cards,
          skillName: opts.skillName || null,
          targetSeat: opts.targetSeat != null ? opts.targetSeat : null,
          allowCancel: !!opts.allowCancel,
          allowDecline: !!opts.allowDecline,
          ...(opts.extra || {}),
        });
        if ((opts.allowCancel || opts.allowDecline)
          && (answer.cancel || answer.decline)) return null;
        const chosen = (answer.cardUids || [])
          .map((uid) => cards.find((c) => c.uid === uid)).filter(Boolean);
        const unique = [...new Map(chosen.map((c) => [c.uid, c])).values()];
        if (unique.length >= min && unique.length <= max) return unique;
      }
      return cards.slice(0, min);
    }
    return ai.cheapestCards(this, p, cards, min);
  }
  async chooseTarget(p, title, seats, purpose, opts = {}) {
    if (this.humanControlled(p)) {
      const answer = await this.askHuman(p, {
        kind: "chooseTarget", seat: p.seat, title, targetSeats: seats,
        purpose: purpose || null,
        skillName: opts.skillName || null,
        allowDecline: !!opts.allowDecline,
        ...(opts.extra || {}),
      });
      if (opts.allowDecline && (answer.decline || answer.cancel)) {
        return null;
      }
      if (seats.includes(answer.target)) return answer.target;
      return seats[0];
    }
    return ai.chooseTarget(this, p, seats, purpose, opts);
  }
  // Multi-target pick in one prompt, order preserved. Returns the
  // chosen seats, or null when the human cancels. Assault uses it
  // so one or two targets are picked together, with Cancel drawing
  // normally instead of stranding the skill half-chosen.
  async chooseTargets(p, title, seats, min, max, purpose) {
    if (this.humanControlled(p)) {
      const answer = await this.askHuman(p, {
        kind: "chooseTargets", seat: p.seat, title,
        targetSeats: seats, min, max, purpose: purpose || null,
      });
      if (answer.cancel) return null;
      const chosen = [...new Set(answer.targets || [])]
        .filter((seat) => seats.includes(seat)).slice(0, max);
      return chosen.length >= min ? chosen : null;
    }
    const chosen = [];
    const pool = [...seats];
    while (chosen.length < max && pool.length) {
      const seat = ai.chooseTarget(this, p, pool, purpose);
      if (!pool.includes(seat)) break;
      chosen.push(seat);
      pool.splice(pool.indexOf(seat), 1);
      if (chosen.length >= min && chosen.length >= 2) break;
    }
    return chosen.length >= min ? chosen : null;
  }
  async chooseOption(p, title, options, botOptionId, opts = {}) {
    if (this.humanControlled(p)) {
      const answer = await this.askHuman(p, {
        kind: "chooseOption", seat: p.seat, title, options, botOptionId,
        skillName: opts.skillName || null,
        targetSeat: opts.targetSeat != null ? opts.targetSeat : null,
        allowDecline: !!opts.allowDecline,
        ...(opts.extra || {}),
      });
      if (opts.allowDecline && (answer.decline || answer.cancel)) {
        return null;
      }
      if (options.some((o) => o.id === answer.optionId)) return answer.optionId;
      return options[0].id;
    }
    return botOptionId;
  }

  // Optional skill with a selection: one select, Confirm,
  // Decline prompt for the human. No yes/no gate first. Bots
  // keep the decideYesNo gate internally, so bot behavior and
  // balance do not change. Null means declined.
  async optionalChooseCards(p, skillName, title, cards, min, max,
    from, opts = {}, ctx = {}) {
    if (!this.humanControlled(p)) {
      const yes = await this.yesNo(p, skillName, title, ctx);
      if (!yes) return null;
      return this.chooseCards(p, title, cards, min, max, from, opts);
    }
    const animationEventId = ++this.eventSeq;
    const chosen = await this.chooseCards(p, title, cards, min, max, from,
      { ...opts, skillName, allowDecline: true,
        extra: { ...(opts.extra || {}), animationEventId } });
    if (chosen && !ctx.noSkillBroadcast && !opts.noSkillBroadcast) {
      const owner = ctx.owner || opts.owner || p;
      this.emitSkillUse(owner, skillName, {
        deciderSeat: p.seat,
        targetSeat: opts.targetSeat != null ? opts.targetSeat
          : (ctx.targetSeat != null ? ctx.targetSeat
            : (owner.seat !== p.seat ? p.seat : null)),
        extra: { eventId: animationEventId } });
    }
    return chosen;
  }
  async optionalChooseTarget(p, skillName, title, seats, purpose,
    opts = {}, ctx = {}) {
    if (!this.humanControlled(p)) {
      const yes = await this.yesNo(p, skillName, title, ctx);
      if (!yes) return null;
      return this.chooseTarget(p, title, seats, purpose, opts);
    }
    const seat = await this.chooseTarget(p, title, seats, purpose,
      { ...opts, skillName, allowDecline: true });
    if (seat != null && !ctx.noSkillBroadcast
        && !opts.noSkillBroadcast) {
      const owner = ctx.owner || opts.owner || p;
      this.emitSkillUse(owner, skillName,
        { deciderSeat: p.seat, targetSeat: seat });
    }
    return seat;
  }
  // Optional skill costing one hand card and naming one general:
  // card and general are selected at the same time, one Confirm
  // triggers, Decline or Cancel spends nothing. Bots keep the
  // decideYesNo gate, then target, then cheapest card, so bot
  // behavior and balance do not change. The caller broadcasts
  // the skill once the pair validates. Null means declined.
  async optionalChooseCardAndTarget(p, skillName, spec) {
    const { title, promptText, cards, seats, purpose,
      ctx = {}, cardHint = null } = spec;
    if (!this.humanControlled(p)) {
      const yes = await this.yesNo(p, skillName, title, ctx);
      if (!yes) return null;
      const seat = await this.chooseTarget(p, title, seats, purpose);
      const cost = await this.chooseCards(p, title, cards, 1, 1, "hand",
        { skillName, targetSeat: seat });
      return cost && cost.length === 1 ? { seat, cost } : null;
    }
    const answer = await this.askHuman(p, {
      kind: "cardAndTarget", seat: p.seat, skillName, title,
      promptText: promptText || title,
      options: cards.map((c) => ({ cardUid: c.uid,
        asName: skillName, cardName: c.name,
        suit: c.suit, rank: c.rank, zone: "hand",
        label: cardDisplayName(c) })),
      cardUids: cards.map((c) => c.uid), cards,
      minCards: 1, maxCards: 1, needsCards: 1,
      targetSeats: seats, minTargets: 1, maxTargets: 1,
      purpose: purpose || null, cardHint,
      selectCardsFirst: true, collapsed: true,
      allowDecline: true,
    });
    if (answer.decline || answer.cancel) return null;
    const uid = (answer.cardUids || [])[0];
    const card = cards.find((c) => c.uid === uid);
    const seat = answer.target != null ? answer.target
      : (answer.targets || [])[0];
    if (card && seats.includes(seat)) return { seat, cost: [card] };
    if (!Object.keys(answer).length) {
      // Compatibility: an adapter that does not know the
      // collapsed prompt yet answers empty. Fall back to the
      // old general then card prompts. The collapsed UI
      // answers {decline:true} to decline.
      const fallbackSeat = await this.optionalChooseTarget(p,
        skillName, title, seats, purpose, {},
        { ...ctx, noSkillBroadcast: true });
      if (fallbackSeat == null) return null;
      const cost = await this.chooseCards(p, title, cards, 1, 1,
        "hand", { skillName, targetSeat: fallbackSeat,
          allowDecline: true });
      return cost && cost.length === 1
        ? { seat: fallbackSeat, cost } : null;
    }
    return null;
  }
  async optionalChooseOption(p, skillName, title, options,
    botOptionId, opts = {}, ctx = {}) {
    if (!this.humanControlled(p)) {
      const yes = await this.yesNo(p, skillName, title, ctx);
      if (!yes) return null;
      return botOptionId;
    }
    const id = await this.chooseOption(p, title, options, botOptionId,
      { ...opts, skillName, allowDecline: true });
    if (id != null && !ctx.noSkillBroadcast
        && !opts.noSkillBroadcast) {
      const owner = ctx.owner || opts.owner || p;
      this.emitSkillUse(owner, skillName, {
        deciderSeat: p.seat,
        targetSeat: opts.targetSeat != null ? opts.targetSeat
          : (ctx.targetSeat != null ? ctx.targetSeat
            : (owner.seat !== p.seat ? p.seat : null)) });
    }
    return id;
  }
  async optionalTakeCard(actor, target, mode, title, skillName,
    ctx = {}) {
    if (!this.humanControlled(actor)) {
      const yes = await this.yesNo(actor, skillName, title, ctx);
      if (!yes) return null;
      return this.takeCardFrom(actor, target, mode, title,
        { skillName });
    }
    const taken = await this.takeCardFrom(actor, target, mode, title,
      { skillName, allowDecline: true });
    if (taken) {
      this.emitSkillUse(actor, skillName,
        { targetSeat: target.seat, log: false });
    }
    return taken;
  }

  // ---------- conversions and responses ----------
  cardAs(p, card, asName) {
    if (card.name === asName) return true;
    if (asName === "Attack"
      && (card.name === "Fire Attack" || card.name === "Thunder Attack")) {
      return true;
    }
    if (asName === "Fire Attack" && p.equipment.weapon
      && p.equipment.weapon.name === "Feathered Fan"
      && this.cardAs(p, card, "Attack")) return true;
    if (asName === "Attack") {
      if (this.hasSkill(p, "God of War") && this.isRed(card)) return true;
      if (this.hasSkill(p, "Braveheart") && card.name === "Dodge") return true;
    }
    if (asName === "Dodge") {
      if (this.hasSkill(p, "Empress Dowager") && !this.isRed(card)) return true;
      // Braveheart converts any Attack card, Fire and Thunder
      // Attack included, to Dodge, and Dodge to Attack.
      if (this.hasSkill(p, "Braveheart") && isAttackName(card.name)) return true;
    }
    if (asName === "Peach") {
      if (this.hasSkill(p, "First Aid") && this.isRed(card)
        && this.currentSeat !== p.seat) return true;
    }
    if (asName === "Burning Bridges") {
      if (this.hasSkill(p, "Ambushment") && !this.isRed(card)) return true;
    }
    if (asName === "Acedia") {
      if (this.hasSkill(p, "Captivating") && card.suit === "diamond") return true;
    }
    if (asName === "Starvation") {
      // Cut Supply: black Basic or Equipment card. Printed suit
      // decides; Xu Huang has no suit conversion.
      if (this.hasSkill(p, "Cut Supply") && !this.isRed(card)
        && (card.type === "Basic" || card.type === "Equipment")) return true;
    }
    if (asName === "Iron Chains") {
      if (this.hasSkill(p, "Chain Stratagems") && card.suit === "club"
        && p.hand.some((h) => h.uid === card.uid)) return true;
    }
    if (asName === "Flame Tactic") {
      if (this.hasSkill(p, "Arson") && this.isRedFor(p, card)
        && p.hand.some((h) => h.uid === card.uid)) return true;
    }
    if (asName === "Negation") {
      if (this.hasSkill(p, "See Through") && !this.isRedFor(p, card)
        && p.hand.some((h) => h.uid === card.uid)) return true;
    }
    if (asName === "Wine") {
      if (this.hasSkill(p, "Drunkard") && card.suit === "spade"
        && p.hand.some((h) => h.uid === card.uid)) return true;
    }
    if (asName === "Duel") {
      // Heroic Duo: hand card of the opposite color to the judgement
      // card, for the rest of this turn.
      if (p.flags && p.flags.heroicDuoColor
        && this.hasSkill(p, "Heroic Duo")
        && p.hand.some((h) => h.uid === card.uid)
        && this.isRedFor(p, card) !== (p.flags.heroicDuoColor === "red")) {
        return true;
      }
    }
    return false;
  }
  conversionSkill(p, card, asName) {
    if (card.name === asName) return null;
    // A printed Fire or Thunder Attack is already an Attack with
    // its element. It is never a God of War or Braveheart
    // conversion, and playing it never downgrades it to plain.
    if (asName === "Attack" && isAttackName(card.name)) return null;
    if (asName === "Fire Attack" && card.name !== "Fire Attack") {
      return "Feathered Fan";
    }
    if (asName === "Attack" && this.hasSkill(p, "God of War")) return "God of War";
    if ((asName === "Attack" || asName === "Dodge") && this.hasSkill(p, "Braveheart")) {
      return "Braveheart";
    }
    if (asName === "Dodge" && this.hasSkill(p, "Empress Dowager")) return "Empress Dowager";
    if (asName === "Peach" && this.hasSkill(p, "First Aid")) return "First Aid";
    if (asName === "Burning Bridges" && this.hasSkill(p, "Ambushment")) return "Ambushment";
    if (asName === "Acedia" && this.hasSkill(p, "Captivating")) return "Captivating";
    if (asName === "Starvation" && this.hasSkill(p, "Cut Supply")) return "Cut Supply";
    if (asName === "Iron Chains" && this.hasSkill(p, "Chain Stratagems")) return "Chain Stratagems";
    if (asName === "Flame Tactic" && this.hasSkill(p, "Arson")) return "Arson";
    if (asName === "Negation" && this.hasSkill(p, "See Through")) return "See Through";
    if (asName === "Wine" && this.hasSkill(p, "Drunkard")) return "Drunkard";
    if (asName === "Duel" && p.flags && p.flags.heroicDuoColor
      && this.hasSkill(p, "Heroic Duo")) return "Heroic Duo";
    return null;
  }
  respondOptions(p, need, ctx = {}) {
    // Justice of Heaven lost: no Attack use for the rest of this turn.
    if (need === "Attack" && p.flags && p.flags.justiceNoAttack
      && this.hasSkill(p, "Justice of Heaven")
      && this.currentSeat === p.seat) return [];
    const options = this.handOrEquipCards(p)
      .filter((c) => this.cardAs(p, c, need)
        // A printed Attack or Dodge never sits in the equipment zone;
        // equipment cards enter only through a conversion skill.
        // Braveheart is hand-only, unlike the zone conversion skills.
        && (p.hand.some((h) => h.uid === c.uid)
          || (this.conversionSkill(p, c, need)
            && this.conversionSkill(p, c, need) !== "Braveheart")))
      .map((c) => ({
        cardUid: c.uid, asName: need,
        cardName: c.name, suit: c.suit, rank: c.rank,
        // Equipment zone options need rendering beside the hand, or
        // conversion cards there are offered but unselectable.
        zone: p.hand.some((h) => h.uid === c.uid) ? "hand" : "equipment",
        viaSkill: this.conversionSkill(p, c, need),
        label: c.name === need ? cardDisplayName(c)
          : `${cardDisplayName(c)} as ${need}`,
      }));
    // Feathered Fan conversion in a forced Attack (Jason ruling:
    // Borrowed Sword and Total Chaos, and by the same logic
    // Provocation and the Green Dragon Blade follow-up, which are
    // Attack uses; Duel, Lust, and Barbarian Invasion Attack
    // responses are not Attack uses and never carry the flag).
    if (need === "Attack" && ctx.allowFeatheredFan
      && p.equipment.weapon
      && p.equipment.weapon.name === "Feathered Fan") {
      for (const option of [...options]) {
        const card = this.findHandOrEquip(p, option.cardUid);
        if (card && card.name !== "Fire Attack"
          && this.cardAs(p, card, "Fire Attack")) {
          options.push({ ...option, asName: "Fire Attack",
            viaSkill: "Feathered Fan", featheredFan: true,
            label: `${cardDisplayName(card)} as Fire Attack (Feathered Fan)` });
        }
      }
    }
    // Eight Trigrams Formation triggers once per Dodge-needed
    // instance. ctx.trigramsTried holds the seats that already
    // judged for this instance, so a black judgement cannot
    // re-trigger. A later Dodge, such as the second Dodge against
    // Lv Bu, is a new instance with a fresh set.
    const trigramsTried = ctx.trigramsTried
      && (typeof ctx.trigramsTried.has === "function"
        ? ctx.trigramsTried.has(p.seat)
        : ctx.trigramsTried.includes(p.seat));
    if (need === "Dodge" && p.equipment.armor
      && p.equipment.armor.name === "Eight Trigrams Formation"
      && !ctx.armorIgnored && !trigramsTried) {
      options.push({ cardUid: null, asName: "Eight Trigrams",
        label: "Eight Trigrams Formation", zone: "equipment",
        viaSkill: "Eight Trigrams Formation" });
    }
    // Wolong Zhuge Eight Trigrams: virtual armor only while no armor
    // is equipped.
    if (need === "Dodge" && !p.equipment.armor
      && this.hasSkill(p, "Eight Trigrams")
      && !ctx.armorIgnored && !trigramsTried) {
      options.push({ cardUid: null, asName: "Eight Trigrams",
        label: "Eight Trigrams (Wolong Zhuge)", zone: "equipment",
        viaSkill: "Eight Trigrams" });
    }
    if (p.equipment.weapon && p.equipment.weapon.name === "Serpent Spear"
      && p.hand.length >= 2
      && (need === "Attack"
        // Zhao Yun may discard 2 hand cards as an Attack through
        // Serpent Spear, then convert that Attack to a Dodge through
        // Braveheart (Jason confirmed exception).
        || (need === "Dodge" && this.hasSkill(p, "Braveheart")))) {
      options.push({ cardUid: null, asName: "Serpent Spear",
        label: need === "Dodge" ? "Serpent Spear + Braveheart" : "Serpent Spear",
        // Collapsed outside-turn selection: select 2 hand cards
        // and Confirm in this same prompt. Answer shape:
        // {asName:"Serpent Spear", cardUids:[uid, uid]}. The old
        // {cardUids:[null]} answer still falls back to a
        // chooseCards prompt for compatibility.
        needsCards: 2, minCards: 2, maxCards: 2,
        cardUids: p.hand.map((c) => c.uid), cardPool: "hand",
        selectCardsFirst: true, collapsed: true,
        viaSkill: "Serpent Spear" });
    }
    // Bewilder outside the Play Phase: Yu Ji may declare any
    // card he is called on to play with a hand card face down.
    // Negation responses run through negationWindow, which adds
    // its own Bewilder option; Dodge and Attack needs land here.
    // Peach and Wine needs are built by peachOptions, with the
    // same option shape.
    if ((need === "Dodge" || need === "Attack"
        || need === "Peach" || need === "Wine")
      && this.hasSkill(p, "Bewilder") && p.hand.length) {
      options.push({ cardUid: null, asName: "Bewilder",
        namedCard: need, namedCardOptions: [need],
        label: `Bewilder as ${need}`,
        zone: "skill", viaSkill: "Bewilder",
        needsCards: 1, minCards: 1, maxCards: 1,
        cardUids: p.hand.map((c) => c.uid), cardPool: "hand",
        selectCardsFirst: true, collapsed: true });
    }
    return options;
  }

  // Monarch skills: Wei players may Dodge for Cao Cao, Shu players may
  // Attack for Liu Bei. Q22: helpers are asked starting with the player
  // next to the Monarch, in turn order, before the Monarch spends a
  // personal card. A helper may use Eight Trigrams Formation for Cao Cao,
  // a Shu helper may use Serpent Spear for Liu Bei, and conversion cards
  // may come from hand or equipment zone.
  // Returns the spent card, true for a successful Eight Trigrams
  // judgement with no card spent, or null.
  // Monarch help events for the UI. Every event is stored on
  // game.monarchHelp, passed to adapter.onMonarchHelp when present,
  // and followed by adapter.onState. Shapes:
  // {type:"monarchHelpStart", skillName, kingdom, need, monarchSeat,
  //  helperSeats, sourceSeat, cardName}
  // {type:"monarchHelpAsk", ..., helperSeat, helperIndex, helperSeats}
  // {type:"monarchHelpDecline", ..., helperSeat, helperIndex,
  //  trigramsFailed}
  // {type:"monarchHelpEnd", ..., helperSeats, asked, helpedBySeat,
  //  nobodyHelped, text}
  // helperSeats lists every eligible helper in asking order, so the
  // UI can arrow to all of them at Start and move the active border
  // on each Ask. Eligible means the player can actually play the
  // needed card, by card, conversion, Eight Trigrams Formation, or
  // Serpent Spear.
  emitMonarchHelp(event) {
    if (event.eventId == null) event.eventId = ++this.eventSeq;
    this.monarchHelp = event;
    if (this.adapter.onMonarchHelp) this.adapter.onMonarchHelp(event);
    this.emit();
  }

  // Bumper Harvest events for the persistent pick popup. The full
  // state lives on game.bumperHarvest and every event carries a
  // snapshot of it, passed to adapter.onBumperHarvest when present
  // and followed by adapter.onState. Shapes:
  // {type:"bumperHarvestStart", sourceSeat, revealedCards,
  //  remainingCards, chooserSeats, currentChooserSeat:null, picks:[],
  //  discardedCards:[], active:true, ended:false, text}
  // {type:"bumperHarvestAsk", ..., chooserSeat, chooserIndex,
  //  currentChooserSeat:chooserSeat, remainingCards, picks, text}
  // {type:"bumperHarvestPick", ..., chooserSeat, chooserIndex,
  //  pickedCard, cardUid, remainingCards, picks, text}
  // {type:"bumperHarvestSkip", ..., chooserSeat, chooserIndex,
  //  reason:"negated"|"eliminated"|"noCardsLeft"|"gameOver", text}
  // {type:"bumperHarvestEnd", ..., currentChooserSeat:null,
  //  remainingCards, discardedCards, picks, active:false,
  //  ended:true, text}
  // revealedCards is the full revealed set and never shrinks.
  // remainingCards shrinks as picks land. picks entries are
  // {seat, cardUid, card} in pick order. Cards are full card
  // objects. The human pick prompt is a chooseOption whose options
  // carry card objects, plus chooserSeat, chooserIndex,
  // revealedCards, remainingCards, and picks.
  emitBumperHarvest(type, extra = {}) {
    const state = this.bumperHarvest || {};
    const event = {
      type,
      sourceSeat: state.sourceSeat != null ? state.sourceSeat : null,
      revealedCards: [...(state.revealedCards || [])],
      remainingCards: [...(state.remainingCards || [])],
      chooserSeats: [...(state.chooserSeats || [])],
      currentChooserSeat: state.currentChooserSeat != null
        ? state.currentChooserSeat : null,
      picks: (state.picks || []).map((pick) => ({ ...pick })),
      discardedCards: [...(state.discardedCards || [])],
      active: !!state.active,
      ended: !!state.ended,
      ...extra,
    };
    if (this.adapter.onBumperHarvest) this.adapter.onBumperHarvest(event);
    this.emit();
    return event;
  }

  async monarchHelper(p, need, ctx, instance) {
    let kingdom = null;
    let skillName = null;
    if (need === "Dodge" && p.role === "Monarch" && this.hasSkill(p, "Entourage")) {
      kingdom = "Wei"; skillName = "Entourage";
    } else if (need === "Attack" && p.role === "Monarch" && this.hasSkill(p, "Influencing")) {
      kingdom = "Shu"; skillName = "Influencing";
    } else {
      return null;
    }
    // One asking round per Dodge-needed or Attack-needed instance.
    // A failed Eight Trigrams judgement by the Monarch or a helper
    // never restarts the round for the same instance.
    if (instance && instance.monarchHelpDone) return null;
    const optCtx = { ...ctx,
      trigramsTried: instance ? instance.trigramsTried : null };
    const canHelp = (q) => this.respondOptions(q, need, optCtx).length > 0;
    const helpers = this.orderFrom(this.nextAliveSeat(p.seat))
      .filter((q) => q.seat !== p.seat && q.kingdom === kingdom && canHelp(q)
        && !(instance && instance.helpersAsked.has(q.seat)));
    const helperSeats = helpers.map((q) => q.seat);
    const base = {
      skillName, kingdom, need, monarchSeat: p.seat, helperSeats,
      sourceSeat: ctx.sourceSeat != null ? ctx.sourceSeat : null,
      cardName: ctx.cardName || need,
    };
    this.emitMonarchHelp({ type: "monarchHelpStart", ...base });
    if (!helpers.length) {
      if (instance) instance.monarchHelpDone = true;
      this.emitMonarchHelp({ type: "monarchHelpEnd", ...base, asked: false,
        helpedBySeat: null, nobodyHelped: true,
        reason: "noEligibleHelpers",
        text: `No ${kingdom} player can play a ${need} for ${p.name} (${skillName}).` });
      return null;
    }
    // skipMonarchAsk: the Monarch already chose to ask inside a
    // combined prompt (Total Chaos forcedAttack), so asking again
    // would be a second prompt for the same decision.
    if (ctx.skipMonarchAsk) {
      this.emitSkillUse(p, skillName,
        { targetSeats: helperSeats, log: false,
          extra: { noArrow: true } });
    }
    const ask = ctx.skipMonarchAsk ? true : await this.yesNo(p, skillName,
      `Ask willing ${kingdom} players to play a ${need} for you (${skillName})?`,
      { kingdom, need, helperSeats, monarchSeat: p.seat,
        sourceSeat: base.sourceSeat, cardName: base.cardName,
        victimSeat: ctx.victimSeat != null ? ctx.victimSeat : null,
        nearestSeats: ctx.nearestSeats || null });
    if (!ask) {
      if (instance) instance.monarchHelpDone = true;
      this.emitMonarchHelp({ type: "monarchHelpEnd", ...base, asked: false,
        helpedBySeat: null, nobodyHelped: false,
        reason: "monarchDeclined",
        text: `${p.name} does not ask for help (${skillName}).` });
      return null;
    }
    this.log(`${p.name} asks willing ${kingdom} players to play a ${need} (${skillName}).`);
    for (let helperIndex = 0; helperIndex < helpers.length; helperIndex++) {
      const helper = helpers[helperIndex];
      if (!helper.alive) continue;
      if (instance) instance.helpersAsked.add(helper.seat);
      const options = this.respondOptions(helper, need, optCtx);
      if (!options.length) continue;
      this.emitMonarchHelp({ type: "monarchHelpAsk", ...base,
        helperSeat: helper.seat, helperIndex });
      // Give the active border a beat on bot helpers. Human helpers
      // hold the prompt until they answer.
      if (!this.humanControlled(helper)) await this.pause(300);
      let chosen = null;
      let chosenAsName = null;
      let trigrams = false;
      let serpent = false;
      let trigramsFailed = false;
      const helperPrompt = (opts, extra = {}) => ({
        kind: "respond", seat: helper.seat, need, count: 1,
        minCount: 1, maxCount: 1, allowPartial: false,
        sourceSeat: base.sourceSeat, askerSeat: p.seat,
        cardName: base.cardName, options: opts,
        viaMonarchSkill: true, forSeat: p.seat, monarchSeat: p.seat,
        skillName, kingdom, helperSeats, helperIndex,
        targetSeat: ctx.targetSeat != null ? ctx.targetSeat : p.seat,
        victimSeat: ctx.victimSeat != null ? ctx.victimSeat : null,
        victimSeats: ctx.victimSeat != null ? [ctx.victimSeat] : [],
        nearestSeats: ctx.nearestSeats || null,
        forcedAttack: !!ctx.forcedAttack,
        attackerSeat: p.seat,
        decline: ctx.decline || null,
        promptText: ctx.promptText || null,
        damage: ctx.damage || 1,
        ...extra,
      });
      if (this.humanControlled(helper)) {
        const answer = await this.askHuman(helper, helperPrompt(options));
        const uids = answer.cardUids || [];
        if (uids.includes(null) || answer.asName === "Eight Trigrams"
          || answer.asName === "Serpent Spear") {
          const special = options.find((o) => o.cardUid === null
            && (!answer.asName || o.asName === answer.asName));
          trigrams = !!special && special.asName === "Eight Trigrams";
          serpent = !!special && special.asName === "Serpent Spear";
        }
        const uid = uids.find((u) => u);
        chosen = uid ? this.findHandOrEquip(helper, uid) : null;
        const chosenOption = options.find((o) => o.cardUid === uid
          && o.asName === (answer.asName || need))
          || options.find((o) => o.cardUid === uid
            && o.asName === need);
        if (!chosenOption) chosen = null;
        else chosenAsName = chosenOption.asName;
      } else if (ai.attitude(this, helper, p) >= 2.5) {
        // Bots try a free Eight Trigrams judgement before spending a card.
        trigrams = options.some((o) => o.asName === "Eight Trigrams");
        if (!trigrams) {
          chosen = [...new Map(options.filter((o) => o.cardUid)
            .map((o) => [o.cardUid, o])).values()]
            .map((o) => this.findHandOrEquip(helper, o.cardUid))
            .filter(Boolean)
            .sort((a, b) => ai.cardKeepValue(this, helper, a)
              - ai.cardKeepValue(this, helper, b))[0] || null;
          if (chosen && ctx.allowFeatheredFan
            && options.some((o) => o.cardUid === chosen.uid
              && o.asName === "Fire Attack")) {
            const victim = ctx.victimSeat != null
              ? this.players[ctx.victimSeat] : null;
            if (victim && ai.attitude(this, helper, victim) < 0
              && ((victim.equipment.armor
                  && victim.equipment.armor.name === "Rattan Armor")
                || victim.chained)) {
              chosenAsName = "Fire Attack";
            }
          }
          // No Attack card to spend: a Shu bot helper with Serpent
          // Spear discards 2 hand cards for Liu Bei (Influencing).
          if (!chosen) {
            serpent = options.some((o) => o.asName === "Serpent Spear");
          }
        }
      }
      const helped = async (result, via) => {
        if (instance) instance.monarchHelpDone = true;
        this.emitMonarchHelp({ type: "monarchHelpEnd", ...base, asked: true,
          helpedBySeat: helper.seat, nobodyHelped: false, via,
          text: `${helper.name} plays a ${need} for ${p.name} (${skillName}).` });
        ai.observe(this, helper.seat, p.seat, "helpful", 1);
        await this.pause(350);
        // The seat travels with the result so stat credit lands on
        // the helper who played the card, not the Monarch.
        return { card: Array.isArray(result) ? result[0] : result,
          cards: Array.isArray(result) ? result : null,
          asName: via === "Serpent Spear" ? "Serpent Spear"
            : (chosenAsName && chosenAsName !== need
              ? chosenAsName : null),
          seat: helper.seat };
      };
      if (serpent) {
        const cards = this.humanControlled(helper)
          ? await this.chooseCards(helper,
            "Discard 2 hand cards as an Attack (Serpent Spear)",
            [...helper.hand], 2, 2, "hand",
            { skillName: "Serpent Spear", targetSeat: p.seat })
          : ai.cheapestCards(this, helper, helper.hand, 2);
        if (cards.length === 2) {
          this.emitSkillUse(helper, "Serpent Spear",
            { targetSeat: p.seat, log: false,
              extra: { noArrow: true } });
          this.removeFromHand(helper, cards);
          this.emitDiscardCost(helper, cards, "Serpent Spear");
          this.lastPlayed = { card: cards[0], bySeat: helper.seat };
          this.log(`${helper.name} discards 2 cards as an Attack for ${p.name} (Serpent Spear, ${skillName}).`);
          return helped(cards, "Serpent Spear");
        }
      }
      if (trigrams) {
        if (instance) instance.trigramsTried.add(helper.seat);
        const ok = await this.eightTrigrams(helper);
        if (ok) {
          this.log(`${helper.name} counts as having played a Dodge for ${p.name} (${skillName}).`);
          return helped(true, "Eight Trigrams");
        }
        trigramsFailed = true;
        if (instance) instance.trigramsFailedSeats.add(helper.seat);
        // Judgement failed. The helper may still spend a real card,
        // but Eight Trigrams Formation cannot trigger again here.
        const cardOptions = options.filter((o) => o.cardUid);
        if (this.humanControlled(helper) && cardOptions.length) {
          const answer = await this.askHuman(helper,
            helperPrompt(cardOptions, { trigramsFailed: true }));
          const uid = (answer.cardUids || []).find((u) => u);
          chosen = uid && cardOptions.some((o) => o.cardUid === uid)
            ? this.findHandOrEquip(helper, uid) : null;
        } else if (!this.humanControlled(helper) && ai.attitude(this, helper, p) >= 2.5) {
          chosen = cardOptions
            .map((o) => this.findHandOrEquip(helper, o.cardUid))
            .filter(Boolean)
            .sort((x, y) => ai.cardKeepValue(this, helper, x)
              - ai.cardKeepValue(this, helper, y))[0] || null;
        }
      }
      if (chosen) {
        const via = this.conversionSkill(helper, chosen,
          chosenAsName || need);
        if (via) {
          this.emitSkillUse(helper, via,
            { targetSeat: p.seat, log: false });
        }
        this.removeHandOrEquip(helper, chosen);
        this.discardCard(chosen);
        this.lastPlayed = { card: chosen, bySeat: helper.seat };
        this.log(`${helper.name} plays ${cardLabel(chosen)} as ${chosenAsName || need}${chosenAsName === "Fire Attack" ? " (Feathered Fan)" : ""} for ${p.name} (${skillName}).`);
        if (need === "Dodge") await this.thunderStrikeCheck(helper);
        return helped(chosen, "card");
      }
      this.emitMonarchHelp({ type: "monarchHelpDecline", ...base,
        helperSeat: helper.seat, helperIndex, trigramsFailed,
        text: `${helper.name} does not play a ${need} for ${p.name} (${skillName}).` });
    }
    if (instance) instance.monarchHelpDone = true;
    const text = `No ${kingdom} player helps ${p.name} (${skillName}).`;
    this.log(text);
    this.emitMonarchHelp({ type: "monarchHelpEnd", ...base, asked: true,
      helpedBySeat: null, nobodyHelped: true, text });
    return null;
  }
  // Ask a player for Dodge or Attack cards. Spent cards go to the discard
  // pile at once, even when the full count is not met.
  async requestResponse(p, need, count, ctx = {}) {
    let remaining = count;
    const played = [];
    // Seat that supplied each met unit, in order. Monarch helpers
    // and Eight Trigrams Formation credit their own player.
    const responders = [];
    // One instance per single Dodge or Attack owed. Eight Trigrams
    // Formation and the Entourage or Influencing asking round each
    // fire at most once per instance. Meeting one unit of a count
    // above 1, such as the first of two Dodges against Lv Bu, starts
    // a fresh instance for the next unit.
    const freshInstance = () => ({
      trigramsTried: new Set(),
      trigramsFailedSeats: new Set(),
      helpersAsked: new Set(),
      monarchHelpDone: false,
    });
    let instance = freshInstance();
    let viaSerpentSpear = false;
    let playedAsName = null;
    while (remaining > 0 && p.alive && !this.winner) {
      const remainingBefore = remaining;
      const helperCard = await this.monarchHelper(p, need, ctx, instance);
      if (helperCard) {
        if (helperCard.asName === "Serpent Spear") viaSerpentSpear = true;
        if (helperCard.asName) playedAsName = helperCard.asName;
        played.push(...(helperCard.cards || [helperCard.card]));
        responders.push(helperCard.seat);
        this.countResponsePlayed(this.players[helperCard.seat], need);
        remaining--;
        instance = freshInstance();
        continue;
      }
      const options = this.respondOptions(p, need,
        { ...ctx, trigramsTried: instance.trigramsTried });
      if (!options.length) break;
      if (this.humanControlled(p)) {
        const answer = await this.askHuman(p, {
          kind: "respond", seat: p.seat, need, count: remaining,
          // Selecting is UI state and Confirm sends the answer. For
          // a count above 1 the human may confirm a partial answer,
          // such as Eight Trigrams Formation alone, then answer the
          // re-prompt for the rest.
          minCount: 1, maxCount: remaining, allowPartial: remaining > 1,
          sourceSeat: ctx.sourceSeat != null ? ctx.sourceSeat : null,
          cardName: ctx.cardName || need, options,
          targetSeat: ctx.targetSeat != null ? ctx.targetSeat : p.seat,
          victimSeat: ctx.victimSeat != null ? ctx.victimSeat : null,
          promptText: ctx.promptText || null,
          damage: ctx.damage || 1,
          // Forced-Attack family fields (Borrowed Sword, Lust and
          // Duel, Provocation, Green Dragon Blade): the victim is
          // fixed by the rules, never a false target choice. The
          // border sits on seat, the arrow runs seat -> victimSeat,
          // and decline states the exact consequence of answering
          // with no card. Total Chaos uses kind forcedAttack
          // instead, because the nearest victim is a real choice.
          forcedAttack: !!ctx.forcedAttack,
          attackerSeat: ctx.attackerSeat != null ? ctx.attackerSeat : p.seat,
          victimSeats: ctx.victimSeats
            || (ctx.victimSeat != null ? [ctx.victimSeat] : []),
          nearestSeats: ctx.nearestSeats || null,
          skillName: ctx.skillName || ctx.cardName || null,
          responseReason: ctx.responseReason || null,
          decline: ctx.decline || null,
          trigramsFailed: instance.trigramsFailedSeats.has(p.seat),
          trigramsTriedSeats: [...instance.trigramsTried],
        });
        const uids = answer.cardUids || [];
        if (!uids.length && !answer.asName) break;
        let progressed = false;
        if (answer.asName === "Bewilder"
          && options.some((o) => o.asName === "Bewilder")) {
          // Collapsed: the face-down card was selected in this
          // same prompt. A null card falls back to a card pick.
          let card = p.hand.find((c) => c.uid === uids[0]) || null;
          if (!card) {
            const chosenCards = await this.chooseCards(p,
              `Play a hand card face down as ${need} (Bewilder)`,
              [...p.hand], 1, 1, "hand", { skillName: "Bewilder" });
            card = chosenCards[0] || null;
          }
          if (card) {
            progressed = true;
            const result = await this.bewilderResponse(p, card, need, {
              targetSeat: p.seat,
              targetSeats: [p.seat],
            });
            if (result.resolves) {
              played.push(card);
              responders.push(p.seat);
              this.countResponsePlayed(p, need);
              if (need === "Dodge") await this.thunderStrikeCheck(p);
              remaining--;
            }
            // A failed declaration spends the card and the need
            // stands: the loop re-prompts for a real card or
            // another declaration while cards remain.
          }
        } else if (answer.asName === "Serpent Spear"
          && uids.filter(Boolean).length === 2
          && options.some((o) => o.asName === "Serpent Spear")) {
          // Collapsed Serpent Spear: 2 hand cards selected and
          // confirmed in this same prompt, no second prompt.
          const cards = [...new Set(uids.filter(Boolean))]
            .map((uid) => p.hand.find((c) => c.uid === uid))
            .filter(Boolean);
          if (cards.length === 2) {
            progressed = true;
            this.emitSkillUse(p, "Serpent Spear", { log: false,
              extra: { noArrow: true } });
            if (need === "Dodge") {
              this.emitSkillUse(p, "Braveheart", { log: false });
            }
            this.removeFromHand(p, cards);
            if (need === "Dodge") {
              for (const card of cards) this.discardCard(card);
            }
            this.emitDiscardCost(p, cards, "Serpent Spear");
            this.lastPlayed = { card: cards[0], bySeat: p.seat };
            this.log(need === "Dodge"
              ? `${p.name} discards 2 cards as an Attack, converted to a Dodge (Serpent Spear, Braveheart).`
              : `${p.name} discards 2 cards as an Attack (Serpent Spear).`);
            if (need === "Dodge") await this.thunderStrikeCheck(p);
            played.push(...cards);
            viaSerpentSpear = true;
            responders.push(p.seat);
            this.countResponsePlayed(p, need);
            remaining--;
          }
        } else if (uids.includes(null) || answer.asName === "Eight Trigrams"
          || answer.asName === "Serpent Spear") {
          const special = options.find((o) => o.cardUid === null
            && (!answer.asName || o.asName === answer.asName));
          if (special && special.asName === "Eight Trigrams") {
            progressed = true;
            instance.trigramsTried.add(p.seat);
            const ok = await this.eightTrigrams(p);
            if (ok) {
              played.push(null);
              responders.push(p.seat);
              this.countResponsePlayed(p, need);
              remaining--;
            }
            else instance.trigramsFailedSeats.add(p.seat);
          } else if (special && special.asName === "Serpent Spear") {
            const cards = await this.chooseCards(p,
              need === "Dodge"
                ? "Discard 2 hand cards as an Attack, converted to a Dodge (Serpent Spear, Braveheart)"
                : "Discard 2 hand cards as an Attack (Serpent Spear)",
              [...p.hand], 2, 2, "hand",
              { skillName: "Serpent Spear" });
            if (cards.length === 2) {
              this.emitSkillUse(p, "Serpent Spear", { log: false,
                extra: { noArrow: true } });
              if (need === "Dodge") {
                this.emitSkillUse(p, "Braveheart", { log: false });
              }
            }
            this.removeFromHand(p, cards);
            if (need === "Dodge") {
              for (const card of cards) this.discardCard(card);
            }
            this.emitDiscardCost(p, cards, "Serpent Spear");
            this.lastPlayed = { card: cards[0], bySeat: p.seat };
            this.log(need === "Dodge"
              ? `${p.name} discards 2 cards as an Attack, converted to a Dodge (Serpent Spear, Braveheart).`
              : `${p.name} discards 2 cards as an Attack (Serpent Spear).`);
            if (need === "Dodge") await this.thunderStrikeCheck(p);
            played.push(...cards);
            viaSerpentSpear = true;
            responders.push(p.seat);
            this.countResponsePlayed(p, need);
            remaining--;
            progressed = true;
          }
        }
        for (const uid of (answer.asName === "Bewilder"
            || answer.asName === "Serpent Spear" ? [] : uids)) {
          if (remaining <= 0) break;
          if (!uid) continue;
          const card = this.findHandOrEquip(p, uid);
          const option = options.find((o) => o.cardUid === uid
            && o.asName === (answer.asName || need))
            || options.find((o) => o.cardUid === uid
              && o.asName === need);
          if (!card || !option) continue;
          playedAsName = isAttackName(card.name) && option.asName === "Attack"
            ? card.name : option.asName;
          await this.spendResponseCard(p, card, need,
            { asName: option.asName, viaSkill: option.viaSkill });
          played.push(card);
          responders.push(p.seat);
          this.countResponsePlayed(p, need);
          remaining--;
          progressed = true;
        }
        if (!progressed) break;
        // A black judgement alone keeps the same instance, so the
        // re-prompt offers real cards only. Meeting a unit starts
        // the next instance fresh.
        if (remaining < remainingBefore) instance = freshInstance();
      } else {
        if (need === "Dodge" && options.some((o) => o.asName === "Eight Trigrams")) {
          instance.trigramsTried.add(p.seat);
          const ok = await this.eightTrigrams(p);
          if (ok) {
            played.push(null);
            responders.push(p.seat);
            this.countResponsePlayed(p, need);
            remaining--;
            instance = freshInstance();
            continue;
          }
          instance.trigramsFailedSeats.add(p.seat);
        }
        const chosen = ai.decideResponse(this, p, need, remaining, { ...ctx, options });
        if (chosen.length >= remaining) {
          for (const option of chosen.slice(0, remaining)) {
            const card = this.findHandOrEquip(p, option.cardUid);
            if (card) {
              playedAsName = isAttackName(card.name)
                && (option.asName || need) === "Attack"
                ? card.name : (option.asName || need);
              await this.spendResponseCard(p, card, need,
                { asName: option.asName || need,
                  viaSkill: option.viaSkill });
              played.push(card);
              responders.push(p.seat);
              this.countResponsePlayed(p, need);
            }
          }
          remaining = 0;
          await this.pause(350);
          break;
        }
        if ((need === "Attack" || need === "Dodge")
          && options.some((o) => o.asName === "Serpent Spear")
          && (p.hp <= (ctx.damage || 1) || p.hand.length >= 5)) {
          const cards = ai.cheapestCards(this, p, p.hand, 2);
          if (cards.length === 2) {
            this.emitSkillUse(p, "Serpent Spear", { log: false,
              extra: { noArrow: true } });
            if (need === "Dodge") {
              this.emitSkillUse(p, "Braveheart", { log: false });
            }
            this.removeFromHand(p, cards);
            if (need === "Dodge") {
              for (const card of cards) this.discardCard(card);
            }
            this.emitDiscardCost(p, cards, "Serpent Spear");
            this.lastPlayed = { card: cards[0], bySeat: p.seat };
            this.log(need === "Dodge"
              ? `${p.name} discards 2 cards as an Attack, converted to a Dodge (Serpent Spear, Braveheart).`
              : `${p.name} discards 2 cards as an Attack (Serpent Spear).`);
            if (need === "Dodge") await this.thunderStrikeCheck(p);
            played.push(...cards);
            viaSerpentSpear = true;
            responders.push(p.seat);
            this.countResponsePlayed(p, need);
            remaining--;
            instance = freshInstance();
            await this.pause(350);
            continue;
          }
        }
        // Bot Yu Ji (AI Takeover only; bots never draft him):
        // declare the response through Bewilder with the true
        // card when held, else the cheapest hand card, when the
        // damage matters and no real card was spent.
        if (options.some((o) => o.asName === "Bewilder")
          && p.hand.length
          && (p.hp <= (ctx.damage || 1) + 1 || p.hand.length >= 4)) {
          const card = p.hand.find((c) => c.name === need)
            || ai.cheapestCards(this, p, p.hand, 1)[0];
          if (card) {
            const result = await this.bewilderResponse(p, card, need, {
              targetSeat: p.seat, targetSeats: [p.seat] });
            if (result.resolves) {
              played.push(card);
              responders.push(p.seat);
              this.countResponsePlayed(p, need);
              if (need === "Dodge") await this.thunderStrikeCheck(p);
              remaining--;
              instance = freshInstance();
              continue;
            }
            // Failed declaration: cards are finite, so retrying
            // the loop terminates. A real card may still answer.
            if (p.hand.length) continue;
          }
        }
        break;
      }
    }
    await this.processFarmQueue();
    // Serpent Spear cost cards sit in limbo for resolveAttack
    // cause handling in forced Attacks. Duel and Barbarian
    // Invasion responses have no resolveAttack, so their cost
    // cards discard here or they leave every zone.
    if (viaSerpentSpear && need === "Attack" && !ctx.attackUse) {
      for (const card of played.filter(Boolean)) {
        this.discardCard(card);
      }
    }
    // A Serpent Spear Attack is a plain Attack however elemental
    // its two cost cards look; a single Fire or Thunder Attack
    // card played as a forced Attack keeps its element.
    const single = played.filter(Boolean);
    const attackName = viaSerpentSpear || single.length !== 1
      ? "Attack" : (playedAsName && playedAsName !== "Attack"
        ? playedAsName : single[0].name);
    return { success: remaining <= 0, played, responders,
      viaSerpentSpear, attackName,
      element: attackName === "Fire Attack" ? "fire"
        : attackName === "Thunder Attack" ? "thunder" : null };
  }
  // Total Chaos forced Attack. The human gets exactly one
  // prompt, kind "forcedAttack", selecting the Attack card and
  // the nearest victim together, then Confirm, the same shape
  // as Borrowed Sword's holder-plus-victim selection. There is
  // no separate chooseTarget and no follow-up respond prompt.
  // Prompt: {kind:"forcedAttack", seat, attackerSeat, sourceSeat,
  //  skillName:"Total Chaos", cardName:"Total Chaos", need:"Attack",
  //  count:1, minCount:1, maxCount:1, options, nearestSeats,
  //  targetSeats:nearestSeats, victimSeats:nearestSeats,
  //  minTargets:1, maxTargets:1, promptText, title, damage:1,
  //  decline:{type:"loseHp", amount:1, sourceSeat, label},
  //  helperSeats, canAskHelpers}
  // options are respondOptions Attack entries, conversions
  // included, plus a Serpent Spear entry (cardUid null) when
  // held and an Influencing entry (cardUid null,
  // asName:"Influencing") when Shu helpers can Attack for a
  // Monarch Liu Bei. Answers:
  //  {cardUids:[uid], target:seat} or {cardUids:[uid],
  //   targets:[seat]} plays that Attack on that nearest victim.
  //  {asName:"Serpent Spear", cardUids:[uid,uid], target:seat}
  //   discards those two hand cards as the Attack, same prompt.
  //  {asName:"Influencing", target:seat} asks Shu helpers to
  //   Attack that victim; nobody helping means decline.
  //  {decline:true}, {cancel:true}, or {} declines and loses
  //   1 HP. An invalid card or non-nearest target also declines,
  //   so a malformed answer can never Attack a farther player.
  // Bots decide victim and card together through
  // ai.decideForcedAttack, then spend through requestResponse
  // so helper, Serpent Spear, stats, and element handling stay
  // in one path. Returns {success, played, responders,
  // targetSeat, attackName, element}.
  async forcedAttack(q, source, nearestSeats) {
    const decline = { type: "loseHp", amount: 1,
      sourceSeat: source.seat,
      label: "Decline and lose 1 HP" };
    this.emitStructured({ type: "forcedAttackStart",
      skillName: "Total Chaos", cardName: "Total Chaos",
      attackerSeat: q.seat, seat: q.seat, sourceSeat: source.seat,
      nearestSeats: [...nearestSeats],
      victimSeats: [...nearestSeats], decline });
    const finish = (result) => {
      this.emitStructured({ type: "forcedAttackEnd",
        skillName: "Total Chaos", cardName: "Total Chaos",
        attackerSeat: q.seat, seat: q.seat,
        sourceSeat: source.seat, nearestSeats: [...nearestSeats],
        outcome: result.success ? "attack" : "decline",
        targetSeat: result.targetSeat != null
          ? result.targetSeat : null,
        cards: (result.played || []).filter(Boolean),
        cardUids: (result.played || []).filter(Boolean)
          .map((c) => c.uid) });
      return result;
    };
    const spendPlayed = async (response, targetSeat) => {
      const cards = response.played.filter(Boolean);
      for (const c of cards) {
        const idx = this.discardPile.findIndex((x) => x.uid === c.uid);
        if (idx >= 0) this.discardPile.splice(idx, 1);
      }
      return finish({ success: true, played: cards,
        responders: response.responders, targetSeat,
        attackName: response.attackName, element: response.element });
    };
    if (!this.humanControlled(q)) {
      await this.pause(450);
      const options = this.respondOptions(q, "Attack",
        { allowFeatheredFan: true });
      const decision = ai.decideForcedAttack(this, q, nearestSeats, {
        sourceSeat: source.seat, cardName: "Total Chaos",
        damage: 1, options });
      const helperSeats = q.role === "Monarch"
        && this.hasSkill(q, "Influencing")
        ? this.alivePlayers().filter((h) => h.seat !== q.seat
            && h.kingdom === "Shu"
            && this.respondOptions(h, "Attack").length)
          .map((h) => h.seat) : [];
      if (!decision && !helperSeats.length
        && !(options.some((o) => o.asName === "Serpent Spear")
          && q.hp <= 1)) {
        return finish({ success: false, played: [], responders: [],
          targetSeat: null, attackName: "Attack", element: null });
      }
      const targetSeat = decision ? decision.targetSeat
        : ai.chooseTarget(this, q, nearestSeats, "hostile");
      const response = await this.requestResponse(q, "Attack", 1, {
        sourceSeat: source.seat, cardName: "Total Chaos",
        skillName: "Total Chaos", targetSeat: q.seat,
        victimSeat: targetSeat, victimSeats: [targetSeat],
        nearestSeats, attackerSeat: q.seat, forcedAttack: true,
        attackUse: true,
        decline, damage: 1, allowFeatheredFan: true,
        promptText: `Total Chaos: play an Attack on ${this.players[targetSeat].name}, or lose 1 HP.`,
      });
      if (!response.success) {
        return finish({ success: false, played: [], responders: [],
          targetSeat: null, attackName: "Attack", element: null });
      }
      return spendPlayed(response, targetSeat);
    }
    const options = this.respondOptions(q, "Attack",
      { allowFeatheredFan: true });
    let helperSeats = q.role === "Monarch"
      && this.hasSkill(q, "Influencing")
      ? this.alivePlayers().filter((h) => h.seat !== q.seat
          && h.kingdom === "Shu"
          && this.respondOptions(h, "Attack",
            { allowFeatheredFan: true }).length)
        .map((h) => h.seat) : [];
    const nearestNames = nearestSeats
      .map((seat) => this.players[seat].name).join(" or ");
    const declined = { success: false, played: [], responders: [],
      targetSeat: null, attackName: "Attack", element: null };
    // Influencing is optional and never automatic (Jason ruling):
    // the skill button in the dock arms it, forgetting it plays
    // exactly like any other player. If nobody helps, the choice
    // returns to Liu Bei personally instead of consuming his
    // forced Attack, so asking is never a trap.
    let nobodyHelped = false;
    for (;;) {
      const promptOptions = [...options];
      if (helperSeats.length) {
        promptOptions.push({ cardUid: null, asName: "Influencing",
          label: "Ask Shu players to Attack for you (Influencing)",
          zone: "skill", viaSkill: "Influencing" });
      }
      const answer = await this.askHuman(q, {
        kind: "forcedAttack", seat: q.seat, attackerSeat: q.seat,
        sourceSeat: source.seat, skillName: "Total Chaos",
        cardName: "Total Chaos", need: "Attack",
        count: 1, minCount: 1, maxCount: 1, allowPartial: false,
        options: promptOptions,
        nearestSeats: [...nearestSeats],
        targetSeats: [...nearestSeats],
        victimSeats: [...nearestSeats],
        minTargets: 1, maxTargets: 1,
        helperSeats, canAskHelpers: helperSeats.length > 0,
        decline, damage: 1, allowFeatheredFan: true,
        title: "Total Chaos",
        promptText: nobodyHelped
          ? `No Shu player helped (Influencing). Total Chaos: select an Attack and a nearest player (${nearestNames}), then Confirm. Decline to lose 1 HP.`
          : `Total Chaos: select an Attack and a nearest player (${nearestNames}), then Confirm. Decline to lose 1 HP.`,
      });
      const targetSeat = answer.target != null ? answer.target
        : (answer.targets || [])[0];
      if (answer.decline || answer.cancel
        || !nearestSeats.includes(targetSeat)) {
        return finish(declined);
      }
      if (answer.asName === "Influencing" && helperSeats.length) {
        const instance = { trigramsTried: new Set(),
          trigramsFailedSeats: new Set(), helpersAsked: new Set(),
          monarchHelpDone: false };
        const helped = await this.monarchHelper(q, "Attack", {
          sourceSeat: source.seat, cardName: "Total Chaos",
          skillName: "Total Chaos", targetSeat: q.seat,
          victimSeat: targetSeat, victimSeats: [targetSeat],
          nearestSeats, attackerSeat: q.seat, forcedAttack: true,
          decline, damage: 1, skipMonarchAsk: true,
          allowFeatheredFan: true,
        }, instance);
        if (!helped) {
          helperSeats = [];
          nobodyHelped = true;
          continue;
        }
        const cards = (helped.cards || [helped.card]).filter(Boolean);
        for (const c of cards) {
          const idx = this.discardPile.findIndex((x) => x.uid === c.uid);
          if (idx >= 0) this.discardPile.splice(idx, 1);
        }
        this.countResponsePlayed(this.players[helped.seat], "Attack");
        const attackName = helped.asName === "Serpent Spear"
          || cards.length !== 1 ? "Attack"
          : (helped.asName || cards[0].name);
        return finish({ success: true, played: cards,
          responders: [helped.seat], targetSeat, attackName,
          element: attackName === "Fire Attack" ? "fire"
            : attackName === "Thunder Attack" ? "thunder" : null });
      }
      if (answer.asName === "Bewilder") {
        // Yu Ji under Total Chaos declares the forced Attack
        // face down. A failed declaration spends the card and
        // the need stands, so the prompt returns while hand
        // cards remain instead of declining into HP loss.
        if (!options.some((o) => o.asName === "Bewilder")) {
          return finish(declined);
        }
        let card = q.hand.find(
          (c) => c.uid === (answer.cardUids || [])[0]) || null;
        if (!card) {
          const picked = await this.chooseCards(q,
            "Play a hand card face down as Attack (Bewilder)",
            [...q.hand], 1, 1, "hand", { skillName: "Bewilder" });
          card = picked[0] || null;
        }
        if (!card) continue;
        const result = await this.bewilderResponse(q, card,
          "Attack", { targetSeat: q.seat, targetSeats: [targetSeat],
            victimSeat: targetSeat });
        if (!result.resolves) {
          if (q.hand.length) continue;
          return finish(declined);
        }
        const idx = this.discardPile.findIndex((x) => x.uid === card.uid);
        if (idx >= 0) this.discardPile.splice(idx, 1);
        this.countResponsePlayed(q, "Attack");
        return finish({ success: true, played: [card],
          responders: [q.seat], targetSeat,
          attackName: "Attack", element: null });
      }
      if (answer.asName === "Serpent Spear") {
        const uids = [...new Set((answer.cardUids || []).filter(Boolean))];
        const cards = uids.map((uid) =>
          q.hand.find((c) => c.uid === uid)).filter(Boolean);
        if (!options.some((o) => o.asName === "Serpent Spear")
          || cards.length !== 2) {
          return finish(declined);
        }
        this.emitSkillUse(q, "Serpent Spear",
          { targetSeat: targetSeat, log: false,
            extra: { noArrow: true } });
        this.removeFromHand(q, cards);
        this.emitDiscardCost(q, cards, "Serpent Spear");
        this.lastPlayed = { card: cards[0], bySeat: q.seat };
        this.log(`${q.name} discards 2 cards as an Attack (Serpent Spear).`);
        this.countResponsePlayed(q, "Attack");
        return finish({ success: true, played: cards,
          responders: [q.seat], targetSeat,
          attackName: "Attack", element: null });
      }
      const uid = (answer.cardUids || []).find((u) => u);
      const card = uid ? this.findHandOrEquip(q, uid) : null;
      const option = options.find((o) => o.cardUid === uid
        && o.asName === (answer.asName || "Attack"))
        || options.find((o) => o.cardUid === uid
          && o.asName === "Attack");
      if (!card || !option) return finish(declined);
      await this.spendResponseCard(q, card, "Attack",
        { asName: option.asName, viaSkill: option.viaSkill });
      this.countResponsePlayed(q, "Attack");
      const idx = this.discardPile.findIndex((x) => x.uid === card.uid);
      if (idx >= 0) this.discardPile.splice(idx, 1);
      const attackName = option.asName === "Attack"
        ? card.name : option.asName;
      return finish({ success: true, played: [card],
        responders: [q.seat], targetSeat, attackName,
        element: attackName === "Fire Attack" ? "fire"
          : attackName === "Thunder Attack" ? "thunder" : null });
    }
  }
  async thunderStrikeCheck(p) {
    if (!p.alive || this.winner || !this.hasSkill(p, "Thunder Strike")) return;
    const others = this.alivePlayers().filter((q) => q.seat !== p.seat);
    if (!others.length) return;
    const seat = await this.optionalChooseTarget(p, "Thunder Strike",
      "Thunder Strike whom? Spade judgement deals 2 thunder damage; Club heals you 1 and deals 1. Select a general, Confirm, or Decline.",
      others.map((q) => q.seat), "hostile");
    if (seat == null) return;
    const target = this.players[seat];
    if (!target || !target.alive) return;
    this.log(`${p.name} calls thunder on ${target.name} (Thunder Strike).`);
    const card = await this.revealJudgement(target, "Thunder Strike",
      (c) => c.suit === "spade" || c.suit === "club");
    const suit = card ? card.suit : null;
    await this.settleJudgement(target, card);
    if (suit === "spade" && target.alive && !this.winner) {
      await this.dealDamage(target, 2, p,
        { cardName: "Thunder Strike", element: "thunder" });
    } else if (suit === "club" && !this.winner) {
      await this.heal(p, 1, null);
      if (target.alive && !this.winner) {
        await this.dealDamage(target, 1, p,
          { cardName: "Thunder Strike", element: "thunder" });
      }
    }
  }
  async spendResponseCard(p, card, need, opts = {}) {
    this.removeHandOrEquip(p, card);
    this.discardCard(card);
    this.lastPlayed = { card, bySeat: p.seat };
    const asName = opts.asName || need;
    const via = opts.viaSkill
      || this.conversionSkill(p, card, asName);
    if (via) this.emitSkillUse(p, via, { log: false });
    this.log(card.name !== asName
      ? `${p.name} plays ${cardLabel(card)} as ${asName}${via ? ` (${via})` : ""}.`
      : `${p.name} plays ${cardLabel(card)}.`);
    if (need === "Attack" && this.currentSeat === p.seat) p.flags.usedAttackThisTurn = true;
    this.emit();
    if (need === "Dodge") await this.thunderStrikeCheck(p);
  }
  async eightTrigrams(p) {
    const skillName = this.hasSkill(p, "Eight Trigrams")
      ? "Eight Trigrams" : "Eight Trigrams Formation";
    this.emitSkillUse(p, skillName, { log: false });
    const card = await this.revealJudgement(p, "Eight Trigrams Formation",
      (c) => this.isRed(c));
    const ok = !!card && this.isRed(card);
    this.lastEightTrigrams = {
      seat: p.seat, success: ok,
      cardUid: card ? card.uid : null,
      cardLabel: card ? cardLabel(card) : null,
    };
    this.log(ok
      ? `${p.name} judges red and counts as having played a Dodge (Eight Trigrams Formation).`
      : `${p.name} judges black. The Eight Trigrams Formation judgement failed, so a real Dodge is still needed.`);
    await this.settleJudgement(p, card);
    // A successful judgement counts as playing a Dodge, so
    // Thunder Strike triggers here for the owner and for a
    // Monarch helper alike. A failed judgement plays no Dodge.
    if (ok) await this.thunderStrikeCheck(p);
    return ok;
  }

  // ---------- judgement ----------
  // Judgement swap hooks, in seat order from the current player, once
  // per judgement each: Sima Yi Necromancy (any hand card replaces the
  // judgement card, original discarded) and Zhang Jiao Dark Magic
  // (black hand or equipment card swaps in, Zhang Jiao obtains the
  // original). Stage 2 adds further judgement skills through this list.
  judgementSwapCandidates() {
    const out = [];
    for (const q of this.orderFrom(this.currentSeat)) {
      if (this.hasSkill(q, "Necromancy") && q.hand.length) {
        out.push({ player: q, skillName: "Necromancy", swap: false,
          pool: () => [...q.hand] });
      }
      if (this.hasSkill(q, "Dark Magic")) {
        const pool = this.handOrEquipCards(q).filter((c) => !this.isRed(c));
        if (pool.length) {
          out.push({ player: q, skillName: "Dark Magic", swap: true,
            pool: () => this.handOrEquipCards(q).filter((c) => !this.isRed(c)) });
        }
      }
    }
    return out;
  }
  async revealJudgement(owner, reason, want) {
    this.ensureDeck();
    if (!this.deck.length) return null;
    let card = this.deck.pop();
    this.emitStructured({ type: "judgementReveal",
      ownerSeat: owner.seat, seat: owner.seat, reason,
      card, cardUid: card.uid, suit: card.suit, rank: card.rank,
      faceUp: true, fromZone: "deck",
      delayedSpell: this.resolvingDelayedSpell
        ? { spellName: this.resolvingDelayedSpell.spellName,
            cardUid: this.resolvingDelayedSpell.cardUid,
            ownerSeat: this.resolvingDelayedSpell.ownerSeat }
        : null });
    this.log(`${owner.name} reveals judgement card ${cardLabel(card)} (${reason}).`);
    this.emit();
    await this.pause(300);
    for (const cand of this.judgementSwapCandidates()) {
      const q = cand.player;
      if (!q.alive || this.winner) continue;
      const pool = cand.pool();
      if (!pool.length) continue;
      let replacement = null;
      if (this.humanControlled(q)) {
        const chosen = await this.optionalChooseCards(q, cand.skillName,
          cand.swap
            ? `Swap judgement card ${cardLabel(card)} (${reason}) with a black card and obtain it (Dark Magic). Select a card, Confirm, or Decline.`
            : `Replace judgement card ${cardLabel(card)} (${reason}) with a hand card (Necromancy). Select a card, Confirm, or Decline.`,
          pool, 1, 1, cand.swap ? "handOrEquipment" : "hand",
          { targetSeat: owner.seat });
        replacement = chosen ? chosen[0] || null : null;
      } else {
        replacement = ai.decideNecromancy(this, q, card, want, owner.seat);
        if (replacement && !pool.some((c) => c.uid === replacement.uid)) {
          replacement = pool.find((c) => want && want(c) !== want(card)) || null;
        }
      }
      if (replacement) {
        if (!this.humanControlled(q)) {
          this.emitSkillUse(q, cand.skillName,
            { targetSeat: owner.seat, log: false });
        }
        this.removeHandOrEquip(q, replacement);
        if (cand.swap) {
          q.hand.push(card);
          this.log(`${q.name} swaps the judgement card for ${cardLabel(replacement)} and obtains the original (Dark Magic).`);
          this.emitCardTaken({
            skill: "Dark Magic", fromSeat: null, toSeat: q.seat,
            card, cards: [card], zone: "center", faceDown: false,
          });
        } else {
          this.discardCard(card);
          this.log(`${q.name} replaces the judgement card with ${cardLabel(replacement)} (Necromancy).`);
        }
        this.emitStructured({ type: "judgementSwap",
          ownerSeat: owner.seat, seat: q.seat,
          skillName: cand.skillName, reason,
          originalCard: card, originalCardUid: card.uid,
          replacementCard: replacement,
          replacementCardUid: replacement.uid,
          card: replacement, cardUid: replacement.uid,
          originalDestination: cand.swap ? `hand:${q.seat}` : "discard",
          faceUp: true });
        card = replacement;
        this.emit();
        await this.pause(300);
      }
    }
    return card;
  }
  // Exalted (Cao Pi Monarch): another Wei player whose final
  // judgement card is black may let Cao Pi draw a card. This
  // hook runs for every judgement settlement, including black
  // judgements the owner obtains instead of discarding:
  // Goddess of Luo River, Farmsteading Farmland, Heroic Duo.
  async exaltedCheck(owner, card) {
    if (!card || !owner || !owner.alive) return;
    const monarch = this.monarch();
    if (monarch && monarch.alive && monarch.seat !== owner.seat
      && owner.kingdom === "Wei" && !this.isRed(card)
      && this.hasSkill(monarch, "Exalted") && monarch.role === "Monarch") {
      const yes = await this.yesNo(owner, "Exalted",
        `Your judgement is black. Let ${monarch.name} draw a card (Exalted)?`,
        { targetSeat: owner.seat, owner: monarch });
      if (yes) {
        this.log(`${owner.name} lets ${monarch.name} draw a card (Exalted).`);
        this.drawCards(monarch, 1, true);
      }
    }
  }
  async settleJudgement(owner, card, reason = null) {
    if (!card) return;
    await this.exaltedCheck(owner, card);
    if (owner.alive && this.hasSkill(owner, "Jealousy of God")) {
      const yes = await this.yesNo(owner, "Jealousy of God",
        `Obtain the judgement card ${cardLabel(card)} (Jealousy of God)?`,
        { judgementCardUid: card.uid, judgementCardLabel: cardLabel(card) });
      if (yes) {
        owner.hand.push(card);
        this.log(`${owner.name} obtains the judgement card (Jealousy of God).`);
        this.emitCardTaken({
          skill: "Jealousy of God", fromSeat: null, toSeat: owner.seat,
          card, cards: [card], zone: "center", faceDown: false,
        });
        this.emitStructured({ type: "judgementSettled",
          ownerSeat: owner.seat, seat: owner.seat, reason,
          card, cardUid: card.uid,
          destination: `hand:${owner.seat}`,
          viaSkill: "Jealousy of God" });
        this.emit();
        return;
      }
    }
    this.discardCard(card);
    this.emitStructured({ type: "judgementSettled",
      ownerSeat: owner.seat, seat: owner.seat, reason,
      card, cardUid: card.uid, destination: "discard",
      viaSkill: null });
    this.emit();
  }

  // ---------- healing, damage, death ----------
  async heal(p, amount, source = null) {
    if (!p.alive || amount <= 0 || p.hp >= p.maxHp) return 0;
    // The Peach arrow and flight land before HP rises on screen.
    await this.gate({ dwell: false });
    if (!p.alive || p.hp >= p.maxHp) return 0;
    const actual = Math.min(amount, p.maxHp - p.hp);
    p.hp += actual;
    this.addStat(p, "hpRecovered", actual);
    this.log(`${p.name} recovers ${actual} HP (${p.hp}/${p.maxHp}).`);
    if (source && source.seat !== p.seat) {
      ai.observe(this, source.seat, p.seat, "helpful", 0.9);
    }
    this.emit();
    if (this.hasSkill(p, "Prudence")) {
      for (let i = 0; i < actual; i++) {
        const others = this.alivePlayers().filter((q) => q.seat !== p.seat);
        if (!others.length) break;
        // One trigger per HP recovered. Declining one does not
        // forfeit the next trigger in the same heal.
        const seat = await this.optionalChooseTarget(p, "Prudence",
          "Choose a player to draw a card (Prudence), or Decline.",
          others.map((q) => q.seat), "prudence");
        if (seat == null) continue;
        const target = this.players[seat];
        const n = target.hand.length === 0 ? 2 : 1;
        this.log(`${p.name} lets ${target.name} draw ${n} card${n > 1 ? "s" : ""} (Prudence).`);
        this.drawCards(target, n, true);
      }
    }
    return actual;
  }

  peachOptions(p, target = null) {
    const options = this.handOrEquipCards(p)
      .filter((c) => this.cardAs(p, c, "Peach")
        && (p.hand.some((h) => h.uid === c.uid)
          || this.conversionSkill(p, c, "Peach")))
      .map((c) => ({
        cardUid: c.uid, asName: "Peach",
        cardName: c.name, suit: c.suit, rank: c.rank,
        zone: p.hand.some((h) => h.uid === c.uid) ? "hand" : "equipment",
        viaSkill: this.conversionSkill(p, c, "Peach"),
        label: c.name === "Peach" ? "Peach"
          : `${cardDisplayName(c)} as Peach`,
      }));
    // Wine in the Dying State heals the drinker only. It is not a
    // Peach, so it never appears for another player.
    if (target && target.seat === p.seat) {
      for (const c of p.hand.filter((h) => h.name === "Wine"
        || this.cardAs(p, h, "Wine"))) {
        options.push({
          cardUid: c.uid, asName: "Wine", cardName: c.name,
          suit: c.suit, rank: c.rank, zone: "hand",
          viaSkill: this.conversionSkill(p, c, "Wine"),
        label: c.name === "Wine" ? "Wine (heal yourself)"
          : `${cardDisplayName(c)} as Wine (heal yourself)`,
        });
      }
    }
    // Bewilder in the Dying State: Yu Ji may declare a Peach
    // for any dying player, and a Peach or Wine for himself,
    // with any hand card face down. This option is a real
    // rescue decision, so a Yu Ji holding only non-Peach cards
    // still gets the prompt instead of auto-declining.
    if (target && this.hasSkill(p, "Bewilder") && p.hand.length) {
      const names = target.seat === p.seat
        ? ["Peach", "Wine"] : ["Peach"];
      options.push({ cardUid: null, asName: "Bewilder",
        namedCard: names[0], namedCardOptions: names,
        label: names.length > 1
          ? "Bewilder as Peach or Wine" : "Bewilder as Peach",
        zone: "skill", viaSkill: "Bewilder",
        needsCards: 1, minCards: 1, maxCards: 1,
        cardUids: p.hand.map((c) => c.uid), cardPool: "hand",
        selectCardsFirst: true, collapsed: true });
    }
    return options;
  }
  // A Bewilder declaration that resolved as a Peach or Wine in
  // the Dying State. bewilderResponse already discarded the
  // physical card, so this only settles stats, Deliverance,
  // the log, and the heal, exactly as playPeachOn would.
  async playBewilderPeachOn(rescuer, target, card, named) {
    this.lastPlayed = { card, bySeat: rescuer.seat };
    if (named === "Wine") {
      this.log(`${rescuer.name} drinks a declared Wine in the Dying State (Bewilder).`);
      await this.heal(target, 1, rescuer);
      return;
    }
    this.addStat(rescuer, "saves");
    if (target.role === "Monarch") {
      this.addStat(rescuer, "monarchSaves");
    }
    let amount = 1;
    if (target.role === "Monarch" && this.hasSkill(target, "Deliverance")
      && rescuer.seat !== target.seat && rescuer.kingdom === "Wu") {
      amount = 2;
      this.emitSkillUse(target, "Deliverance",
        { deciderSeat: rescuer.seat, targetSeat: rescuer.seat,
          log: false });
      this.log(`${rescuer.name} uses a declared Peach on ${target.name} (Bewilder). Deliverance adds 1 HP.`);
    } else {
      this.log(`${rescuer.name} uses a declared Peach on ${target.name} (Bewilder).`);
    }
    await this.heal(target, amount, rescuer);
  }
  async playPeachOn(rescuer, target, card, opts = {}) {
    if (card.name === "Wine" || this.cardAs(rescuer, card, "Wine")) {
      // Wine heals the drinker only and is not a Peach: no save stat,
      // no Deliverance bonus.
      this.removeHandOrEquip(rescuer, card);
      this.discardCard(card);
      this.lastPlayed = { card, bySeat: rescuer.seat };
      // The Wine card goes to the table face up before the heal,
      // so the UI flights it to the center, not the discard pile.
      this.emitStructured({ type: "wineDying", seat: rescuer.seat,
        dyingSeat: target.seat, card, cardUid: card.uid,
        cards: [card], cardUids: [card.uid], faceUp: true,
        destination: "table", thenDestination: "discard",
        viaSkill: card.name !== "Wine" ? "Drunkard" : null,
        handCounts: this.handCounts() });
      if (card.name !== "Wine") {
        this.emitSkillUse(rescuer, "Drunkard", { log: false });
      }
      this.log(`${rescuer.name} drinks ${cardLabel(card)} as Wine in the Dying State${card.name !== "Wine" ? " (Drunkard)" : ""}.`);
      await this.heal(target, 1, rescuer);
      return;
    }
    // A save is each Peach or First Aid card played on a dying
    // player during dying rescue, successful rescue or not.
    if (opts.dying) {
      this.addStat(rescuer, "saves");
      if (target.role === "Monarch") {
        this.addStat(rescuer, "monarchSaves");
      }
    }
    this.removeHandOrEquip(rescuer, card);
    this.discardCard(card);
    this.lastPlayed = { card, bySeat: rescuer.seat };
    let amount = 1;
    if (card.name !== "Peach") {
      this.emitSkillUse(rescuer, "First Aid",
        { targetSeat: target.seat, log: false });
    }
    if (target.role === "Monarch" && this.hasSkill(target, "Deliverance")
      && rescuer.seat !== target.seat && rescuer.kingdom === "Wu") {
      amount = 2;
      this.emitSkillUse(target, "Deliverance",
        { deciderSeat: rescuer.seat, targetSeat: rescuer.seat,
          log: false });
      this.log(`${rescuer.name} uses ${cardLabel(card)} as Peach on ${target.name}. Deliverance adds 1 HP.`);
    } else {
      const via = card.name !== "Peach" ? " (First Aid)" : "";
      this.log(`${rescuer.name} uses ${cardLabel(card)} as Peach on ${target.name}${via}.`);
    }
    await this.heal(target, amount, rescuer);
  }
  // Dying rescue events for the UI. Every event is stored on
  // game.dyingRescueState, passed to adapter.onDyingRescue when
  // present, and followed by adapter.onState. Shapes:
  // {type:"dyingRescueStart", dyingSeat, rescuerSeats,
  //  eligibleRescuerSeats, perfectMurderSeat, restrictedSeats}
  // {type:"dyingRescueAsk", dyingSeat, rescuerSeat, rescuerIndex,
  //  needed, perfectMurderSeat}
  // {type:"dyingRescueEnd", dyingSeat, rescued, perfectMurderSeat}
  // The ask fires for every eligible rescuer in order, Peach in
  // hand or not, so the border and thinking text travel around
  // the table the way the decision does in person. Nobody at the
  // table knows who holds a Peach, and the round must not leak
  // it by skipping empty hands. Perfect Murder is the exception:
  // during Jia Xu's turn restricted players are not eligible at
  // all, so they get no ask, no prompt, and no border beat; they
  // appear only in restrictedSeats, never in rescuerSeats.
  emitDyingRescue(event) {
    this.dyingRescueState = event;
    if (this.adapter.onDyingRescue) this.adapter.onDyingRescue(event);
    this.emit();
  }
  // Nirvana reset, fired from inside the rescue round at Pang
  // Tong's own rescue turn. Returns true when it fires.
  doNirvana(target) {
    if (!this.hasSkill(target, "Nirvana")
      || this.hasUsedLimited(target, "Nirvana")) return false;
    if (!this.useLimited(target, "Nirvana")) return false;
    this.emitSkillUse(target, "Nirvana");
    const cards = this.allZoneCards(target);
    for (const card of cards) card.asDelayed = null;
    target.hand = [];
    target.judgement = [];
    for (const slot of EQUIP_SLOTS) target.equipment[slot] = null;
    cards.push(...this.clearMarkers(target, "limbo"));
    for (const card of cards) this.discardCard(card);
    this.emitCardsDiscarded(target.seat, cards.length, "nirvana", cards);
    target.chained = false;
    target.flipped = false;
    target.hp = 3;
    this.log(`${target.name} resets through Nirvana, heals to 3 HP, and draws 3 cards.`);
    this.drawCards(target, 3, true);
    this.emit();
    return true;
  }
  async dyingRescue(target) {
    this.log(`${target.name} is in the Dying State at ${target.hp} HP.`);
    // Rulebook (Jason confirmed over his Q19 answer): rescuers are
    // asked in turn order starting from the current turn player,
    // counterclockwise, with no second pass.
    const turnPlayer = this.current();
    const perfectMurderSeat = turnPlayer && turnPlayer.alive
      && this.hasSkill(turnPlayer, "Perfect Murder")
      ? turnPlayer.seat : null;
    const everyone = this.orderFrom(this.currentSeat);
    // Perfect Murder (Jia Xu): during his turn only the dying
    // player and Jia Xu may use Peaches, so only they are asked.
    // Wine is not a Peach; the dying player is always eligible
    // and may drink his own. When Jia Xu himself is dying on his
    // own turn the eligible list is himself alone. Outside his
    // turn perfectMurderSeat is null and the round is unchanged.
    const rescuers = perfectMurderSeat == null ? everyone
      : everyone.filter((q) => q.seat === target.seat
          || q.seat === perfectMurderSeat);
    const restrictedSeats = perfectMurderSeat == null ? []
      : everyone.filter((q) => !rescuers.includes(q))
        .map((q) => q.seat);
    if (perfectMurderSeat != null) {
      this.emitSkillUse(turnPlayer, "Perfect Murder",
        { targetSeat: target.seat });
      this.log(`Only ${target.name} and ${turnPlayer.name} may use Peaches (Perfect Murder).`);
    }
    this.emitDyingRescue({ type: "dyingRescueStart",
      dyingSeat: target.seat,
      rescuerSeats: rescuers.map((p) => p.seat),
      eligibleRescuerSeats: rescuers.map((p) => p.seat),
      perfectMurderSeat, restrictedSeats });
    try {
      for (let rescuerIndex = 0; rescuerIndex < rescuers.length;
          rescuerIndex++) {
        const rescuer = rescuers[rescuerIndex];
        let asked = false;
        while (target.hp <= 0 && target.alive && !this.winner) {
          const selfOptions = this.peachOptions(rescuer, target);
          // Nirvana timing: Pang Tong is offered Nirvana only
          // when his own rescue turn arrives in seat order from
          // the turn player. Earlier rescuers may save him
          // first and preserve the limited skill. With no Peach
          // or Wine self-rescue he may trigger it then; with
          // one in hand the prompt carries Nirvana as an option
          // beside the normal Peach or Wine choice.
          const nirvanaAvailable = rescuer.seat === target.seat
            && (!asked || !this.humanControlled(target))
            && this.hasSkill(target, "Nirvana")
            && !this.hasUsedLimited(target, "Nirvana");
          const options = nirvanaAvailable
            ? [...selfOptions, { cardUid: null, asName: "Nirvana",
                cardName: "Nirvana", zone: "skill",
                viaSkill: "Nirvana",
                label: "Nirvana: discard everything, reset, draw 3, heal to 3 HP" }]
            : selfOptions;
          // A rescuer who played part of the need is asked again
          // only while another Peach option remains. Asking again
          // with empty hands would be a false decision.
          if (asked && !selfOptions.length && !nirvanaAvailable) break;
          asked = true;
          const needed = 1 - target.hp;
          this.emitDyingRescue({ type: "dyingRescueAsk",
            dyingSeat: target.seat, rescuerSeat: rescuer.seat,
            rescuerIndex, needed, perfectMurderSeat,
            nirvanaAvailable,
            eligibleRescuerSeats: rescuers.map((q) => q.seat) });
          if (nirvanaAvailable) {
            this.emitStructured({ type: "nirvanaOffer",
              seat: target.seat, dyingSeat: target.seat,
              rescuerIndex, needed,
              hasSelfRescue: selfOptions.length > 0,
              skillName: "Nirvana" });
          }
          let chosen = [];
          let bewilderAttempt = null;
          let useNirvana = false;
          if (this.humanControlled(rescuer)
              && !options.length) {
            // Prompt collapse: no Peach, Wine, conversion, or
            // Nirvana means no decision exists. Hold the border
            // for the same beat a bot rescuer gets, then move on
            // without revealing the empty hand by timing.
            await this.pause(450);
          } else if (this.humanControlled(rescuer)) {
            const answer = await this.askHuman(rescuer, {
              kind: "respond", seat: rescuer.seat, need: "Peach",
              count: needed,
              // A rescuer may play fewer Peaches than the full need
              // and leave the rest to the next rescuer.
              minCount: 1, maxCount: needed, allowPartial: needed > 1,
              sourceSeat: null, cardName: "Dying State", options,
              targetSeat: target.seat, dyingSeat: target.seat, damage: 0,
              perfectMurderSeat,
              allowNirvana: nirvanaAvailable,
              nirvana: nirvanaAvailable
                ? { available: true, skillName: "Nirvana",
                    hasSelfRescue: selfOptions.length > 0 }
                : null,
              promptText: nirvanaAvailable
                ? (selfOptions.length
                  ? `Play ${needed} Peach on yourself, or trigger Nirvana?`
                  : "No Peach or Wine. Trigger Nirvana, or decline and let the rescue round continue?")
                : null,
              eligibleRescuerSeats: rescuers.map((q) => q.seat),
            });
            useNirvana = nirvanaAvailable && !!(answer.nirvana
              || answer.asName === "Nirvana"
              || answer.optionId === "nirvana"
              || answer.optionId === "Nirvana");
            const bewilderOption = selfOptions.find(
              (o) => o.asName === "Bewilder");
            if (!useNirvana && answer.asName === "Bewilder"
              && bewilderOption) {
              let card = rescuer.hand.find(
                (c) => c.uid === (answer.cardUids || [])[0]) || null;
              if (!card) {
                const picked = await this.chooseCards(rescuer,
                  "Play a hand card face down (Bewilder)",
                  [...rescuer.hand], 1, 1, "hand",
                  { skillName: "Bewilder" });
                card = picked[0] || null;
              }
              const names = bewilderOption.namedCardOptions || ["Peach"];
              let named = names.includes(answer.namedCard)
                ? answer.namedCard : null;
              if (card && !named && names.length > 1) {
                const declaration = await this.askHuman(rescuer, {
                  kind: "chooseOption", seat: rescuer.seat,
                  skillName: "Bewilder",
                  title: "Declare a card name (Bewilder)",
                  bewilderNames: names,
                  namedCardOptions: names,
                  options: names.map((name) => ({ id: name,
                    label: name })),
                  cardUid: card.uid,
                  targetSeat: target.seat, dyingSeat: target.seat,
                });
                named = names.includes(declaration.optionId)
                  ? declaration.optionId : null;
              }
              if (card && (named || names.length === 1)) {
                bewilderAttempt = { card, named: named || names[0] };
              }
            } else {
              chosen = useNirvana ? [] : (answer.cardUids || [])
                .map((uid) => uid && selfOptions.some((o) => o.cardUid === uid)
                  ? this.findHandOrEquip(rescuer, uid) : null).filter(Boolean);
            }
          } else {
            // Every bot rescuer gets the same visible beat, Peach
            // in hand or not, so the round reads around the table
            // and empty hands stay hidden.
            await this.pause(450);
            if (nirvanaAvailable && !selfOptions.length) {
              // Bot Pang Tong spends Peach or Wine first. Only
              // when that spend still leaves him dying, and no
              // self-rescue remains, does Nirvana fire; it then
              // discards everything else as part of the reset.
              useNirvana = await this.yesNo(target, "Nirvana",
                "Discard everything, reset your general, draw 3 cards, and heal to 3 HP (Nirvana)?",
                { noSkillBroadcast: true });
            }
            const decided = useNirvana ? []
              : ai.decidePeachRescue(this, rescuer, target, needed,
                selfOptions, { beforeDyingTurn:
                  rescuerIndex < rescuers.findIndex(
                    (q) => q.seat === target.seat) });
            const bewilderOption = decided.find(
              (o) => o.asName === "Bewilder");
            if (bewilderOption && rescuer.hand.length) {
              const names = bewilderOption.namedCardOptions || ["Peach"];
              const trueCard = rescuer.hand.find(
                (c) => names.includes(c.name));
              const card = trueCard
                || ai.cheapestCards(this, rescuer, rescuer.hand, 1)[0];
              if (card) {
                bewilderAttempt = { card,
                  named: names.includes(card.name) ? card.name : "Peach" };
              }
            } else {
              chosen = decided
                .map((o) => this.findHandOrEquip(rescuer, o.cardUid))
                .filter(Boolean);
            }
          }
          if (useNirvana) {
            if (this.doNirvana(target)) return true;
            break;
          }
          if (bewilderAttempt) {
            // The dying player never votes on the declaration:
            // doubtRound excludes every player at 0 HP or below,
            // and the explicit exclusion keeps that true even
            // if HP changes during doubter penalties.
            const result = await this.bewilderResponse(rescuer,
              bewilderAttempt.card, bewilderAttempt.named, {
                targetSeat: target.seat, targetSeats: [target.seat],
                dyingSeat: target.seat,
                excludeSeats: [target.seat],
              });
            if (result.resolves && target.alive) {
              await this.playBewilderPeachOn(rescuer, target,
                bewilderAttempt.card, bewilderAttempt.named);
            }
            // Resolved or not, the need may still stand. The
            // loop re-asks while another Peach, Wine, or
            // Bewilder declaration remains; each attempt spends
            // a hand card, so it terminates.
            continue;
          }
          if (!chosen.length) break;
          for (const card of chosen) {
            if (target.hp > 0) break;
            if (!this.findHandOrEquip(rescuer, card.uid)) continue;
            await this.playPeachOn(rescuer, target, card, { dying: true });
          }
        }
        if (target.hp > 0) break;
      }
      return target.hp > 0;
    } finally {
      this.emitDyingRescue({ type: "dyingRescueEnd",
        dyingSeat: target.seat, rescued: target.hp > 0,
        perfectMurderSeat });
    }
  }

  // Dying resolution order: the seat-by-seat Peach and Wine
  // rescue round runs first. Nirvana is offered inside that
  // round at Pang Tong's own rescue turn. Undying is the last
  // resort after rescue fails, so Zhou Tai can drink Wine or
  // receive a Peach and avoid taking a Scar at all. Returns
  // true when the player survives.
  async resolveDying(target, source) {
    const rescued = await this.resolveDyingInner(target, source);
    // Owed Silver Lion and Daredevil triggers fire only once
    // the owner is alive above 0 HP again. Death discards
    // them in handleDeath.
    if (rescued) this.flushEquipmentTriggers(target);
    return rescued;
  }
  async resolveDyingInner(target, source) {
    if (await this.dyingRescue(target)) return true;
    if (!target.alive || target.hp > 0) return target.hp > 0;
    if (this.hasSkill(target, "Undying")) {
      this.emitSkillUse(target, "Undying");
      this.ensureDeck();
      if (this.deck.length) {
        const scar = this.deck.pop();
        const duplicate = this.markersOf(target, "Scar")
          .some((c) => c.rank === scar.rank);
        this.addMarker(target, "Scar", scar);
        if (duplicate) {
          this.log(`${target.name} gains a second Scar of rank ${scar.rank} and dies (Undying).`);
          return false;
        }
        target.hp = 1;
        this.log(`${target.name} survives at 1 HP through Undying (Scar x${this.markerCount(target, "Scar")}).`);
        this.emit();
        return true;
      }
    }
    return false;
  }

  // Damage transfer core (Xiao Qiao Heavenly Scent): total
  // substitution. The new target replaces Xiao Qiao entirely,
  // so resolution runs source versus new target: source and
  // target after-damage triggers, Fearsome Blade, and Axe of
  // Insanity all key on the substitute, never on Xiao Qiao.
  // Source, amount, and element carry over, so fire into Rattan
  // Armor gains +1 at the new target and a chained new target
  // triggers conduction and then unchains. Xiao Qiao herself
  // never took the damage: chained, she stays chained and
  // starts no conduction, and her own Rattan Armor adds nothing
  // before the transfer. The draw waits until all damage and
  // dying settlement finish (see flushHeavenlyDraws). The
  // queued X is the missing HP snapshotted at checkpoint 4,
  // before rescue healing, not the HP left after settlement.
  async transferDamage(target, amount, source, opts, newTarget) {
    const result = await this.dealDamage(newTarget, amount, source, {
      ...opts, transferred: true, transferredFromSeat: target.seat,
      chainSpread: false,
    });
    this.pendingHeavenlyDraws.push({
      seat: newTarget.seat,
      missingAtDeduction: result.missingAtDeduction,
    });
    if (this.damageDepth === 0) this.flushHeavenlyDraws();
    return result;
  }
  flushHeavenlyDraws() {
    const draws = this.pendingHeavenlyDraws.splice(0);
    for (const draw of draws) {
      const seat = typeof draw === "number" ? draw : draw.seat;
      const q = this.players[seat];
      if (!q || !q.alive || q.hp <= 0 || this.winner) continue;
      const missing = typeof draw === "number"
        ? q.maxHp - q.hp : draw.missingAtDeduction;
      if (!(missing > 0)) continue;
      this.log(`${q.name} draws ${missing} card${missing > 1 ? "s" : ""} after the transferred damage.`);
      this.drawCards(q, missing, true);
    }
  }

  // opts: {cause:{cards,taken}, isAttack, attackRed, cardName, element,
  // armorIgnored, noChainSpread}. Elemental damage to a chained player
  // spreads to every chained player in downstream seating order from
  // the first target. The amount grows by each target's own modifiers:
  // A with Rattan Armor takes a Wine-buffed Fire Attack for 3, B
  // chained with Rattan Armor takes 4, C downstream takes 4.
  // After the spread, chained status clears from every player
  // who took the elemental damage. A Heavenly Scent transfer into
  // the chain joins the same conduction session: players already
  // processed never take the spread twice, and a chained Xiao Qiao
  // who transferred away stays chained and is not re-hit.
  async dealDamage(target, amount, source, opts = {}) {
    if (!target.alive || amount <= 0 || this.winner) {
      return { died: false, effectiveAmount: 0 };
    }
    this.damageDepth += 1;
    try {
      // Arrow, flight, and dwell complete before any HP drops, chain
      // spread included. The single-target step skips its own gate when
      // this wrapper already gated.
      await this.gate();
      if (!target.alive || this.winner) {
        return { died: false, effectiveAmount: 0 };
      }
      opts = { ...opts, gated: true };
      if (opts.element && target.chained && !opts.noChainSpread) {
        const ownSession = !opts._chainSession;
        const session = opts._chainSession || {
          processed: new Set(), tookElemental: [], current: amount,
        };
        session.current = amount;
        const order = this.orderFrom(target.seat)
          .filter((q) => q.chained);
        let primary = null;
        for (const q of order) {
          const isPrimary = q.seat === target.seat;
          // The primary of a nested transfer takes the diverted
          // damage even if the spread already reached them; every
          // other processed player is skipped, so conduction
          // never repeats a seat.
          if (!isPrimary && session.processed.has(q.seat)) continue;
          if (!q.alive) continue;
          session.processed.add(q.seat);
          const result = await this.dealDamageSingle(
            q, session.current, source, {
              ...opts, _chainSession: session,
              cause: isPrimary ? opts.cause : undefined,
              armorIgnored: isPrimary ? opts.armorIgnored : false,
              isAttack: isPrimary ? opts.isAttack : false,
              attackRed: isPrimary ? opts.attackRed : false,
              attackAfterDamage: isPrimary
                ? opts.attackAfterDamage : false,
              chainSpread: !isPrimary,
            });
          if (isPrimary) primary = result;
          // A player who transferred the damage away through
          // Heavenly Scent never took elemental damage, so their
          // chain status survives; everyone who took it clears.
          if (!result.transferred
            && !session.tookElemental.includes(q)) {
            session.tookElemental.push(q);
          }
          if (result.chainAmount != null) {
            session.current = result.chainAmount;
          } else if (result.effectiveAmount != null) {
            session.current = result.effectiveAmount;
          }
          if (this.winner) break;
        }
        if (ownSession) {
          // After the spread finishes, chained status clears from
          // every player who took the fire or thunder damage.
          for (const q of session.tookElemental) {
            if (q.alive && q.chained) {
              this.setChained(q, false, "elemental damage");
            }
          }
          if (session.tookElemental.length) this.emit();
        }
        const out = primary
          || { died: !target.alive, effectiveAmount: session.current };
        return { ...out, chainAmount: session.current };
      }
      return await this.dealDamageSingle(target, amount, source, opts);
    } finally {
      this.damageDepth -= 1;
      if (this.damageDepth === 0) this.flushHeavenlyDraws();
    }
  }

  async dealDamageSingle(target, amount, source, opts = {}) {
    if (!target.alive || amount <= 0 || this.winner) {
      return { died: false, effectiveAmount: 0 };
    }
    // Arrow, flight, border movement, and dwell all complete
    // before HP drops or the claw rakes. Bot targets who cannot
    // Dodge reach here with no pause of their own, which is how
    // damage used to render ahead of the arrow.
    if (!opts.gated) await this.gate();
    if (!target.alive || this.winner) {
      return { died: false, effectiveAmount: 0 };
    }
    // Checkpoint 1, preventing or redirecting damage. Heavenly
    // Scent (Xiao Qiao): discard a Heart hand card (spades
    // count through Rosy Cheeks) to transfer the damage before
    // armor modifiers, so her Rattan Armor adds nothing and the
    // new target armor applies when the damage lands there.
    // Source, amount, and element carry over unchanged.
    if (!opts.transferred && this.hasSkill(target, "Heavenly Scent")) {
      const hearts = target.hand.filter((c) =>
        this.effectiveSuit(target, c) === "heart");
      const others = this.alivePlayers()
        .filter((q) => q.seat !== target.seat);
      if (hearts.length && others.length) {
        let cost = null;
        let seat = null;
        if (this.humanControlled(target)) {
          // Collapsed prompt: Heart card and transfer target in
          // one selection, one Confirm. Decline keeps the
          // damage and pays nothing. Answer shape:
          // {cardUids:[uid], target:seat} or {decline:true}.
          const answer = await this.askHuman(target, {
            kind: "heavenlyScent", seat: target.seat,
            skillName: "Heavenly Scent",
            title: `Discard a Heart card and choose who takes this ${amount} damage (Heavenly Scent). Select a card and a general, Confirm, or Decline.`,
            promptText: `Discard a Heart card and choose who takes this ${amount} damage (Heavenly Scent).`,
            options: hearts.map((c) => ({ cardUid: c.uid,
              asName: "Heavenly Scent", cardName: c.name,
              suit: c.suit, rank: c.rank, zone: "hand",
              label: cardDisplayName(c) })),
            cardUids: hearts.map((c) => c.uid), cards: hearts,
            minCards: 1, maxCards: 1, needsCards: 1,
            targetSeats: others.map((q) => q.seat),
            minTargets: 1, maxTargets: 1,
            selectCardsFirst: true, collapsed: true,
            allowDecline: true, amount,
            cardHint: "Heavenly Scent needs a Heart hand card.",
            element: opts.element || null,
            sourceSeat: source ? source.seat : null,
            damage: amount,
          });
          if (!answer.decline && !answer.cancel) {
            const uid = (answer.cardUids || [])[0];
            const card = hearts.find((c) => c.uid === uid);
            const targetSeat = answer.target != null ? answer.target
              : (answer.targets || [])[0];
            if (card && others.some((q) => q.seat === targetSeat)) {
              cost = [card];
              seat = targetSeat;
              this.emitSkillUse(target, "Heavenly Scent",
                { targetSeat: seat });
            } else if (!Object.keys(answer).length) {
              // Compatibility: an adapter that does not know the
              // collapsed prompt yet answers empty. Fall back to
              // the old card then target prompts. The collapsed
              // UI answers {decline:true} to decline.
              cost = await this.optionalChooseCards(target,
                "Heavenly Scent",
                `Discard a Heart card to transfer this ${amount} damage (Heavenly Scent). Select a card, Confirm, or Decline.`,
                hearts, 1, 1, "hand",
                { targetSeat: source ? source.seat : null },
                { targetSeat: source ? source.seat : null,
                  damage: amount, element: opts.element || null,
                  noSkillBroadcast: true });
              if (cost) {
                seat = await this.chooseTarget(target,
                  "Transfer the damage to whom (Heavenly Scent)? Decline keeps the damage.",
                  others.map((q) => q.seat), "heavenlyScent",
                  { amount, element: opts.element || null, source,
                    skillName: "Heavenly Scent",
                    allowDecline: true });
              }
            }
          }
        } else {
          cost = await this.optionalChooseCards(target,
            "Heavenly Scent",
            `Discard a Heart card to transfer this ${amount} damage (Heavenly Scent). Select a card, Confirm, or Decline.`,
            hearts, 1, 1, "hand",
            { targetSeat: source ? source.seat : null },
            { targetSeat: source ? source.seat : null, damage: amount,
              element: opts.element || null,
              noSkillBroadcast: true });
          if (cost) {
            seat = await this.chooseTarget(target,
              "Transfer the damage to whom (Heavenly Scent)? Decline keeps the damage.",
              others.map((q) => q.seat), "heavenlyScent",
              { amount, element: opts.element || null, source,
                skillName: "Heavenly Scent",
                allowDecline: false });
          }
        }
        if (cost) {
          if (seat == null) {
            // Declined at target step: no cost paid, damage stays.
          } else {
          const newTarget = this.players[seat];
          if (!this.humanControlled(target)
              || !cost[0] || true) {
            // Human collapsed path already emitted with the
            // substitute; recent-banner dedupe in the UI keeps
            // this commitment emit from doubling it, while bot
            // and compatibility paths announce here once.
            this.emitSkillUse(target, "Heavenly Scent",
              { targetSeat: seat, log: false });
          }
          this.discardFromHand(target, cost, "Heavenly Scent");
          this.log(`${target.name} transfers the damage to ${newTarget.name} (Heavenly Scent).`);
          ai.observe(this, target.seat, newTarget.seat, "hostile", 0.8);
          const moved = await this.transferDamage(target, amount,
            source, opts, newTarget);
          await this.processFarmQueue();
          return { died: false,
            effectiveAmount: moved.effectiveAmount != null
              ? moved.effectiveAmount : amount,
            // Conduction continues at the grown amount only when
            // the new target is chained; diverting to an unchained
            // player feeds no modifier back into the chain.
            chainAmount: newTarget.chained
              || (opts._chainSession
                && opts._chainSession.tookElemental.includes(newTarget))
              ? (moved.chainAmount != null
                ? moved.chainAmount : moved.effectiveAmount)
              : amount,
            transferred: true, transferredToSeat: newTarget.seat };
          }
        }
      }
    }
    // Checkpoint 1 cap, then checkpoint 3 target modifiers.
    // Source modifiers (Wine, Bared Bodied, Guding Blade) and
    // Kirin Bow resolved at checkpoint 2 before this call, in
    // resolveAttack. Armor applies per target, so chain spread
    // grows or is capped as it reaches each chained player.
    // Blue Steel Sword ignores armor, cap and Rattan included.
    // One armor slot means cap and Rattan never share a target.
    let effective = amount;
    const armorName = target.equipment.armor
      ? target.equipment.armor.name : null;
    if (!opts.armorIgnored && armorName === "Silver Lion Helmet") {
      effective = Math.min(effective, 1);
    }
    if (!opts.armorIgnored && opts.element === "fire"
      && armorName === "Rattan Armor") {
      effective += 1;
    }
    amount = effective;
    if (source && opts._dist == null) {
      opts = { ...opts, _dist: this.distance(source.seat, target.seat) };
    }
    // Checkpoint 4, HP deduction. Elemental damage to a chained
    // player unchains them simultaneous with the damage on
    // screen; the state itself clears after the spread, in
    // dealDamage. The UI overrides its chain overlay from this
    // event at the damage moment.
    if (opts.element && target.chained) {
      this.emitStructured({ type: "unchain", seat: target.seat,
        chained: false, element: opts.element, amount,
        simultaneousWithDamage: true,
        sourceSeat: source ? source.seat : null });
    }
    target.hp -= amount;
    // Jason ruling: "currently missing" in a damage trigger
    // means missing at this HP deduction, before checkpoint 5
    // rescue healing. Snapshot it here and carry the value to
    // checkpoint 7 and any Heavenly Scent draw flush. Rescue
    // Peaches therefore do not shrink X. Overkill cannot make
    // more than the full HP bar missing.
    const missingAtDeduction = target.maxHp - Math.max(0, target.hp);
    this.addStat(target, "damageReceived", amount);
    if (source && source.seat !== target.seat) {
      this.addStat(source, "damageDealt", amount);
    }
    this.emitDamage(target.seat, amount,
      source ? source.seat : null, opts.cardName || "damage",
      opts.element || null);
    const sourceText = source ? ` from ${source.name}` : " with no source";
    const elementText = opts.element ? ` ${opts.element}` : "";
    const chainText = opts.chainSpread ? " through the chain" : "";
    this.log(`${target.name} takes ${amount}${elementText} damage${sourceText}${chainText} (${target.hp}/${target.maxHp}).`);
    if (source && source.seat !== target.seat) {
      ai.observe(this, source.seat, target.seat, "hostile", amount);
    }
    this.emit();
    await this.pause(350);
    // Checkpoint 5, dying resolution.
    if (target.hp <= 0) {
      const rescued = await this.resolveDying(target, source);
      if (!rescued) {
        await this.handleDeath(target, source);
        // Jason ruling: checkpoint 6 source triggers still fire
        // after a kill. Checkpoint 7 target triggers are skipped
        // because the target is dead. A finished game ends play.
        if (!this.winner) {
          await this.sourceDamageTriggers(source, target, amount, opts);
        }
        await this.processFarmQueue();
        return { died: true, effectiveAmount: amount,
          missingAtDeduction };
      }
    }
    if (!target.alive || this.winner) {
      return { died: !target.alive, effectiveAmount: amount,
        missingAtDeduction };
    }
    // Checkpoint 6, after dealing damage, source side, resolves
    // before checkpoint 7, after taking damage, target side.
    await this.sourceDamageTriggers(source, target, amount, opts);
    await this.targetDamageTriggers(source, target, amount, opts,
      missingAtDeduction);
    await this.processFarmQueue();
    return { died: false, effectiveAmount: amount,
      missingAtDeduction };
  }

  // Same-checkpoint triggers resolve in seating order from the
  // current turn player, counterclockwise. Owner seat decides,
  // so Tyrant orders by Dong Zhuo and Lament by Cai Wenji.
  seatingOrderIndex(seat) {
    const n = this.players.length;
    return ((seat - this.currentSeat) % n + n) % n;
  }
  async runDamageTriggers(triggers) {
    const ordered = triggers
      .map((t, i) => ({ ...t, i }))
      .sort((a, b) => this.seatingOrderIndex(a.owner.seat)
        - this.seatingOrderIndex(b.owner.seat) || a.i - b.i);
    for (const t of ordered) {
      if (this.winner) break;
      await t.run();
    }
  }

  // Checkpoint 7, after taking damage: target retaliation and
  // draw skills, plus Lament, ordered by owner seating.
  async targetDamageTriggers(source, target, amount, opts = {},
    missingAtDeduction = null) {
    if (!target.alive || this.winner) return;
    const triggers = [{ owner: target, run: async () => {
      if (target.hp > 0 && this.hasSkill(target, "Legacy") && target.general
        && target.general.name === "Guo Jia") {
        for (let i = 0; i < amount && target.alive && !this.winner; i++) {
          if (this.humanControlled(target)) {
            await this.legacyDistribute(target, { allowDecline: true });
          } else if (await this.yesNo(target, "Legacy",
            "Look at the top 2 deck cards and distribute them (Legacy)?", {})) {
            await this.legacyDistribute(target);
          }
        }
      }
      if (this.hasSkill(target, "Treachery") && opts.cause && opts.cause.cards.length
        && !opts.cause.taken) {
        const yes = await this.yesNo(target, "Treachery",
          "Take the card that caused the damage (Treachery)?",
          { causeCards: opts.cause.cards });
        if (yes) {
          const claimed = this.claimCauseCards(opts.cause, target);
          if (claimed.length) {
          this.log(`${target.name} takes the damage card (Treachery).`);
          // The cause card leaves the center row toward Cao Cao. It is
          // already out of the discard pile above, and the UI removes
          // its center entry so it never flies to discard either.
          this.emitCardTaken({
            skill: "Treachery",
            fromSeat: source ? source.seat : null, toSeat: target.seat,
            card: opts.cause.cards[0], cards: [...opts.cause.cards],
            zone: "center", faceDown: false,
          });
          this.emit();
          }
        }
      }
      if (this.hasSkill(target, "Retaliation") && source && source.alive
        && source.seat !== target.seat && this.allZoneCards(source).length) {
        const taken = await this.optionalTakeCard(target, source, "take",
          `Take one card from ${source.name} (Retaliation). Select a card, Confirm, or Decline.`,
          "Retaliation", { targetSeat: source.seat });
        if (taken) {
          this.log(`${target.name} takes a card from ${source.name} (Retaliation).`);
        }
      }
      if (this.hasSkill(target, "Staunchness") && source && source.alive
        && source.seat !== target.seat && !this.winner) {
        const yes = await this.yesNo(target, "Staunchness",
          `Make a judgement against ${source.name} (Staunchness)?`,
          { targetSeat: source.seat });
        if (yes) {
          const card = await this.revealJudgement(target, "Staunchness",
            (c) => c.suit !== "heart");
          const punish = !!card && card.suit !== "heart";
          await this.settleJudgement(target, card);
          if (punish && source.alive && !this.winner) {
            let discard = false;
            if (source.hand.length >= 2) {
              if (this.humanControlled(source)) {
                const id = await this.chooseOption(source,
                  "Discard 2 hand cards or take 1 damage (Staunchness)",
                  [{ id: "discard", label: "Discard 2 hand cards" },
                   { id: "damage", label: "Take 1 damage" }], "discard",
                  { skillName: "Staunchness", targetSeat: target.seat });
                discard = id === "discard";
              } else {
                const cheapTwo = ai.cheapestCards(this, source, source.hand, 2)
                  .reduce((s, c) => s + ai.cardKeepValue(this, source, c), 0);
                discard = source.hp > 1 && cheapTwo < 11;
              }
            }
            if (discard) {
              const cards = await this.chooseCards(source,
                "Discard 2 hand cards (Staunchness)", [...source.hand], 2, 2, "hand",
                { skillName: "Staunchness", targetSeat: target.seat });
              this.discardFromHand(source, cards, "Staunchness");
              this.log(`${source.name} discards 2 hand cards (Staunchness).`);
            } else {
              await this.dealDamage(source, 1, target, { cardName: "Staunchness" });
            }
          }
        }
      }
      // Banishment (Cao Pi): checkpoint 7, after dying settles
      // and Cao Pi is rescued above 0 HP. Another target draws X
      // cards and flips face-down. X is the missing HP snapshot
      // from checkpoint 4, before rescue healing, so Peaches
      // spent in checkpoint 5 do not shrink it. Cao Pi is never
      // his own target, and the flip then persists independently
      // if Cao Pi later dies.
      if (this.hasSkill(target, "Banishment") && target.alive
        && target.hp > 0 && !this.winner) {
        const others = this.alivePlayers()
          .filter((q) => q.seat !== target.seat);
        const missing = missingAtDeduction != null
          ? missingAtDeduction : target.maxHp - target.hp;
        if (others.length && missing > 0) {
          const seat = await this.optionalChooseTarget(target,
            "Banishment",
            `Banish whom? They draw ${missing} cards and flip face-down (Banishment). Select a general, Confirm, or Decline.`,
            others.map((q) => q.seat), "banishment",
            { missingAtDeduction: missing },
            { targetSeat: source ? source.seat : null,
              missingAtDeduction: missing,
              noSkillBroadcast: true });
          if (seat != null) {
            const victim = this.players[seat];
            this.emitSkillUse(target, "Banishment",
              { targetSeat: seat, log: false });
            this.log(`${target.name} banishes ${victim.name} (Banishment).`);
            ai.observe(this, target.seat, victim.seat, "hostile", 0.8);
            this.drawCards(victim, missing, true);
            if (!victim.flipped) this.setFlipped(victim, true, "Banishment");
            else this.log(`${victim.name} is already face-down.`);
          }
        }
      }
      // Eternal Loyalty (Xun Yu): per point of damage, a player draws
      // up to their max HP hand size, at most 5 cards.
      if (this.hasSkill(target, "Eternal Loyalty") && target.alive
        && !this.winner) {
        for (let i = 0; i < amount && target.alive && !this.winner; i++) {
          const seat = await this.optionalChooseTarget(target,
            "Eternal Loyalty",
            "Who draws up to their maximum HP in hand cards (Eternal Loyalty)? Select a general, Confirm, or Decline.",
            this.alivePlayers().map((q) => q.seat), "eternalLoyalty");
          if (seat == null) continue;
          const chosen = this.players[seat];
          const n = Math.min(5, Math.max(0, chosen.maxHp - chosen.hand.length));
          if (n > 0) {
            this.log(`${chosen.name} draws ${n} card${n > 1 ? "s" : ""} (Eternal Loyalty).`);
            this.drawCards(chosen, n, true);
          }
        }
      }
    } }];
    if (opts.isAttack && source) {
      const cai = this.players.find((q) => q.alive
        && this.hasSkill(q, "Lament")
        && this.handOrEquipCards(q).length);
      if (cai) {
        triggers.push({ owner: cai,
          run: async () => this.lamentCheck(target, source) });
      }
    }
    await this.runDamageTriggers(triggers);
  }

  // Checkpoint 6, after dealing damage: Frenzied Bone, Tyrant,
  // Triumphant (attacker benefit, fires even when Hua Xiong
  // dies), Axe of Insanity, and Fearsome Blade. Ordered by
  // owner seating. Axe moves equipment only and deals no
  // additional damage. A choice skill fizzles when its owner
  // is dead before this checkpoint: dead Pan Feng makes no Axe
  // choice and dead Zhu Rong starts no Fearsome Blade duel.
  // Damage already dealt still stands, benefits for a dead
  // source fizzle, and an automatic effect already triggered
  // completes.
  async sourceDamageTriggers(source, target, amount, opts = {}) {
    if (!source || !source.alive || this.winner) return;
    if (source.seat === target.seat) return;
    const triggers = [];
    triggers.push({ owner: source, run: async () => {
      // Frenzied Bone (Wei Yan): recover 1 per point dealt within
      // distance 1.
      if (source.alive && source.hp > 0
        && this.hasSkill(source, "Frenzied Bone") && source.hp < source.maxHp
        && (opts._dist != null ? opts._dist
          : this.distance(source.seat, target.seat)) <= 1) {
        const yes = await this.yesNo(source, "Frenzied Bone",
          `Recover ${amount} HP (Frenzied Bone)?`,
          { targetSeat: target.seat });
        if (yes) {
          this.log(`${source.name} recovers through Frenzied Bone.`);
          await this.heal(source, amount, null);
        }
      }
    } });
    const monarch = this.monarch();
    if (monarch) {
      triggers.push({ owner: monarch, run: async () => {
      // Tyrant (Dong Zhuo Monarch): another Qun player who dealt damage
      // may judge; spade heals Dong Zhuo.
      const monarch = this.monarch();
      if (source.alive && source.hp > 0
        && monarch && monarch.alive && monarch.seat !== source.seat
        && source.kingdom === "Qun" && monarch.role === "Monarch"
        && this.hasSkill(monarch, "Tyrant") && monarch.hp < monarch.maxHp) {
        const yes = await this.yesNo(source, "Tyrant",
          `Make a judgement. Spade heals ${monarch.name} 1 HP (Tyrant)?`,
          { targetSeat: source.seat, owner: monarch });
        if (yes) {
          const card = await this.revealJudgement(source, "Tyrant",
            (c) => c.suit === "spade");
          const spade = !!card && card.suit === "spade";
          await this.settleJudgement(source, card);
          if (spade && monarch.alive && !this.winner) {
            this.log(`${monarch.name} recovers through Tyrant.`);
            await this.heal(monarch, 1, source);
          }
        }
      }
      } });
    }
    triggers.push({ owner: target, run: async () => {
      if (this.hasSkill(target, "Triumphant") && opts.isAttack && opts.attackRed
        && source && source.alive && source.hp > 0 && !this.winner) {
        // Q34: Triumphant is passive. Hua Xiong is never prompted. The
        // attacker chooses heal or draw, and at full HP draws at once
        // with no prompt.
        this.emitSkillUse(target, "Triumphant",
          { deciderSeat: source.seat, targetSeat: source.seat,
            log: false });
        let id;
        if (source.hp >= source.maxHp) {
          id = "draw";
        } else if (this.humanControlled(source)) {
          id = await this.chooseOption(source,
            "Heal 1 HP or draw a card (Triumphant)",
            [{ id: "heal", label: "Heal 1 HP" }, { id: "draw", label: "Draw a card" }],
            "draw", { skillName: "Triumphant", targetSeat: target.seat });
        } else {
          id = source.hp < source.maxHp ? "heal" : "draw";
        }
        if (id === "heal" && source.hp < source.maxHp) {
          this.log(`${source.name} heals through Triumphant.`);
          await this.heal(source, 1, null);
        } else {
          this.log(`${source.name} draws a card through Triumphant.`);
          this.drawCards(source, 1, true);
        }
      }
    } });
    triggers.push({ owner: source, run: async () => {
      if (opts.attackAfterDamage && target.alive && this.hasSkill(source, "Axe of Insanity") && this.equipCards(target).length
        && source.alive && source.hp > 0 && target.alive && !this.winner) {
        {
          const options = this.equipCards(target).map((card) => ({
            id: card.uid, label: cardLabel(card), cardUid: card.uid, card,
          }));
          const botCard = [...this.equipCards(target)].sort(
            (a, b) => ai.equipmentValue(b) - ai.equipmentValue(a))[0];
          const uid = await this.optionalChooseOption(source,
            "Axe of Insanity",
            `Move an equipment card from ${target.name} (Axe of Insanity). Select equipment, Confirm, or Decline.`,
            options, botCard.uid,
            { targetSeat: target.seat }, { targetSeat: target.seat });
          if (uid != null) {
          const card = this.equipCards(target).find((c) => c.uid === uid) || botCard;
          const slot = this.slotOf(target, card);
          const destId = await this.chooseOption(source,
            "Discard it or equip it (Axe of Insanity)?",
            [{ id: "discard", label: "Move it to the discard pile" },
             { id: "equip", label: "Move it to your equipment zone" }],
            source.equipment[slot]
              && ai.equipmentValue(source.equipment[slot]) >= ai.equipmentValue(card)
              ? "discard" : "equip",
            { skillName: "Axe of Insanity", targetSeat: target.seat });
          if (destId === "equip") {
            if (source.equipment[slot]) {
              const replaced = source.equipment[slot];
              this.loseEquipment(source, slot, "discard");
              this.emitCardsDiscarded(source.seat, 1,
                "equipmentReplaced", [replaced]);
            }
            this.loseEquipment(target, slot, source);
            const idx = source.hand.findIndex((c) => c.uid === card.uid);
            if (idx >= 0) source.hand.splice(idx, 1);
            source.equipment[slot] = card;
            this.log(`${source.name} takes ${cardLabel(card)} into the equipment zone (Axe of Insanity).`);
            this.emitCardTaken({
              skill: "Axe of Insanity", fromSeat: target.seat,
              toSeat: source.seat, card, cards: [card],
              zone: "equipment", faceDown: false,
            });
          } else {
            this.loseEquipment(target, slot, "discard");
            this.log(`${source.name} moves ${cardLabel(card)} to the discard pile (Axe of Insanity).`);
          }
          this.emit();
          }
        }
      }
    } });
    triggers.push({ owner: source, run: async () => {
      // Fearsome Blade (Zhu Rong): after Attack damage, Points Duel the
      // target; winning takes one of their cards.
      if (opts.attackAfterDamage && this.hasSkill(source, "Fearsome Blade") && source.alive
        && source.hp > 0 && target.alive && !this.winner
        && source.hand.length && target.hand.length) {
        const yes = this.humanControlled(source)
          || await this.yesNo(source, "Fearsome Blade",
            `Points Duel ${target.name}. Winning takes one of their cards (Fearsome Blade)?`,
            { targetSeat: target.seat });
        if (yes) {
          // Skill log before the result: broadcast and log land
          // before the Points Duel reveal, never after it. The
          // bot yesNo gate already broadcast; the human path
          // broadcasts here.
          const duel = await this.pointsDuel(source, target,
            { skillName: "Fearsome Blade",
              allowDeclineInitiator: this.humanControlled(source),
              onCommit: () => {
                if (this.humanControlled(source)) {
                  this.emitSkillUse(source, "Fearsome Blade",
                    { targetSeat: target.seat, log: false });
                }
                this.log(`${source.name} Points Duels ${target.name} (Fearsome Blade).`);
              } });
          if (duel.initiatorWins && target.alive
            && this.allZoneCards(target).length) {
            await this.takeCardFrom(source, target, "take",
              `Take a card from ${target.name} (Fearsome Blade)`);
          }
        }
      }
    } });
    await this.runDamageTriggers(triggers);
  }

  async lamentCheck(damaged, attacker) {
    const cai = this.players.find((q) => q.alive
      && this.hasSkill(q, "Lament")
      && this.handOrEquipCards(q).length);
    if (!cai || !damaged.alive || this.winner) return;
    const cost = await this.optionalChooseCards(cai, "Lament",
      `Discard a card. ${damaged.name} makes a judgement (Lament). Select a card, Confirm, or Decline.`,
      this.handOrEquipCards(cai), 1, 1,
      "handOrEquipment", { targetSeat: damaged.seat },
      { targetSeat: damaged.seat, attackerSeat: attacker.seat });
    if (!cost) return;
    this.discardCostCards(cai, cost, "Lament");
    this.log(`${cai.name} plays a lament for ${damaged.name} (Lament).`);
    const card = await this.revealJudgement(damaged, "Lament", () => true);
    const suit = card ? card.suit : null;
    await this.settleJudgement(damaged, card);
    if (!suit || this.winner) return;
    if (suit === "heart" && damaged.alive) {
      await this.heal(damaged, 1, cai);
    } else if (suit === "diamond" && damaged.alive) {
      this.log(`${damaged.name} draws 2 cards (Lament).`);
      this.drawCards(damaged, 2, true);
    } else if (suit === "club" && attacker.alive) {
      const pool = this.handOrEquipCards(attacker);
      const n = Math.min(2, pool.length);
      if (n > 0) {
        const cards = await this.chooseCards(attacker,
          `Discard ${n} cards (Lament)`, pool, n, n, "handOrEquipment",
          { skillName: "Lament", targetSeat: cai.seat });
        this.discardCostCards(attacker, cards, "Lament");
        this.log(`${attacker.name} discards ${n} card${n > 1 ? "s" : ""} (Lament).`);
      }
    } else if (suit === "spade" && attacker.alive) {
      if (!attacker.flipped) this.setFlipped(attacker, true, "Lament");
      else this.log(`${attacker.name} is already face-down (Lament).`);
    }
  }

  async legacyDistribute(p, opts = {}) {
    // Legacy is checkpoint 7. Dying settles at checkpoint 5, so
    // Guo Jia distributes only after rescue above 0 HP. He is
    // never dying while Legacy is mid-resolution.
    if (!p.alive || p.hp <= 0 || this.winner) return;
    const cards = [];
    for (let i = 0; i < 2; i++) {
      this.ensureDeck();
      if (!this.deck.length) break;
      cards.push(this.deck.pop());
    }
    if (!cards.length) return;
    let assignments;
    if (this.humanControlled(p)) {
      const answer = await this.askHuman(p, {
        kind: "distribute", seat: p.seat,
        title: "Distribute these cards (Legacy)",
        allowDecline: !!opts.allowDecline,
        cards,
        targetSeats: this.alivePlayers().map((q) => q.seat),
      });
      if (opts.allowDecline && (answer.decline || answer.cancel)) {
        // Declining after the reveal returns both cards to the
        // deck top in their original order. cards[0] was the
        // top card, so they push back in reverse. Conservation
        // holds and the next draw sees the same top card.
        for (const card of [...cards].reverse()) this.deck.push(card);
        this.emit();
        return;
      }
      assignments = answer.assignments || [];
    } else {
      assignments = ai.distributeLegacy(this, p, cards);
      await this.pause(300);
    }
    if (this.humanControlled(p)) {
      this.emitSkillUse(p, "Legacy", { log: false });
    }
    for (const card of cards) {
      const found = assignments.find((a) => a.cardUid === card.uid);
      const target = found && this.players[found.target] && this.players[found.target].alive
        ? this.players[found.target] : p;
      target.hand.push(card);
      this.log(`${p.name} gives a card to ${target.name} (Legacy).`);
      this.emitCardTaken({
        skill: "Legacy", fromSeat: p.seat, toSeat: target.seat,
        card, cards: [card], zone: "hand",
        faceDown: target.seat !== this.humanSeat
          && p.seat !== this.humanSeat,
      });
      if (target.seat !== p.seat) ai.observe(this, p.seat, target.seat, "helpful", 0.5);
    }
    this.emit();
  }

  async handleDeath(target, source) {
    await this.gate();
    const aliveBefore = this.alivePlayers();
    // A game-ending death stops death skills: Successor and
    // Break Captivity never fire once this elimination decides
    // the game. The winner is computed here, before cleanup,
    // and assigned below where it always was.
    const gameEnds = target.role === "Monarch"
      || (!aliveBefore.some((q) => q.seat !== target.seat
          && (q.role === "Rebel" || q.role === "Turncoat"))
        && aliveBefore.some((q) => q.seat !== target.seat
          && q.role === "Monarch"));
    this.pendingEquipmentTriggers = this.pendingEquipmentTriggers
      .filter((t) => t.seat !== target.seat);
    target.alive = false;
    target.eliminatedTurn = this.turnCount + 1;
    target.roleRevealed = true;
    target.hp = Math.min(target.hp, 0);
    this.log(`${target.name} is eliminated. The role was ${target.role}.`);
    // Successor (Cao Pi): may take the eliminated player's hand and
    // equipment cards before they are discarded.
    const successor = gameEnds ? null : this.players.find((q) => q.alive
      && q.seat !== target.seat && this.hasSkill(q, "Successor"));
    let successorCards = [];
    if (successor && (target.hand.length || this.equipCards(target).length)) {
      const yes = await this.yesNo(successor, "Successor",
        `Take all of ${target.name}'s hand and equipment cards (Successor)?`,
        { targetSeat: target.seat });
      if (yes) {
        successorCards = [...target.hand, ...this.equipCards(target)];
        target.hand = [];
        for (const slot of EQUIP_SLOTS) target.equipment[slot] = null;
        successor.hand.push(...successorCards);
        this.log(`${successor.name} takes ${successorCards.length} cards from ${target.name} (Successor).`);
        this.emitCardTaken({
          skill: "Successor", fromSeat: target.seat,
          toSeat: successor.seat, card: successorCards[0],
          cards: [...successorCards], zone: "hand",
          faceDown: successor.seat !== this.humanSeat,
        });
      }
    }
    // Broken Heart (Cai Wenji): the killer loses all general skills.
    if (source && source.alive && source.seat !== target.seat
      && this.hasSkill(target, "Broken Heart")) {
      this.loseAllSkills(source, "Broken Heart", target);
    }
    const cards = this.allZoneCards(target);
    for (const card of cards) card.asDelayed = null;
    target.hand = [];
    target.judgement = [];
    target.chained = false;
    target.flipped = false;
    // Markers leave with the general and go to the discard pile.
    cards.push(...this.clearMarkers(target, "limbo"));
    for (const slot of EQUIP_SLOTS) target.equipment[slot] = null;
    for (const card of cards) this.discardCard(card);
    this.emitCardsDiscarded(target.seat, cards.length, "elimination", cards);
    if (source && source.seat !== target.seat) {
      this.addStat(source, "eliminations");
      if ((source.role === "Monarch" && target.role === "Minister")
        || (source.role === "Minister" && target.role === "Monarch")) {
        this.addStat(source, "monarchMinisterEliminations");
      }
      if (source.hp === 1) this.addStat(source, "clutchEliminations");
      if (!this.firstEliminationDone) {
        this.addStat(source, "firstElimination");
      }
      ai.observeKill(this, source.seat, target.seat);
    }
    this.firstEliminationDone = true;
    if (target.role === "Monarch") {
      const other = aliveBefore.find((q) => q.seat !== target.seat);
      if (aliveBefore.length === 2 && other && other.role === "Turncoat") {
        this.winner = { side: "Turncoat", text: "The Turncoat wins as the lone survivor." };
      } else {
        this.winner = { side: "Rebel", text: "The Rebels win. The Monarch has fallen." };
      }
    } else if (!this.alivePlayers().some((q) => q.role === "Rebel" || q.role === "Turncoat")
      && this.monarch().alive) {
      this.winner = { side: "Monarch", text: "The Monarch and Ministers win." };
    }
    if (this.winner && source && source.seat !== target.seat
      && source.role !== "Turncoat"
      && ((target.role === "Monarch" && source.role === "Rebel")
        || (this.winner.side === "Monarch"
          && (target.role === "Rebel" || target.role === "Turncoat")
          && (source.role === "Monarch" || source.role === "Minister")))) {
      this.addStat(source, "finalBlow");
    }
    this.emit();
    // Break Captivity (Sun Jian): when he kills someone or is
    // eliminated, all living players draw X, X the use count
    // including this one.
    const sunJian = gameEnds ? null : this.players.find((q) =>
      this.hasSkill(q, "Break Captivity")
      && ((source && q.seat === source.seat && q.seat !== target.seat)
        || q.seat === target.seat));
    if (sunJian) {
      sunJian.breakCaptivityUses = (sunJian.breakCaptivityUses || 0) + 1;
      const x = sunJian.breakCaptivityUses;
      this.emitSkillUse(sunJian, "Break Captivity", { log: false });
      this.log(`All living players draw ${x} card${x > 1 ? "s" : ""} (Break Captivity).`);
      for (const q of this.alivePlayers()) this.drawCards(q, x, true);
    }
    if (this.winner) {
      this.log(this.winner.text);
      return;
    }
    if (source && source.alive && source.seat !== target.seat) {
      if (target.role === "Rebel") {
        this.log(`${source.name} eliminates a Rebel and draws 3 cards.`);
        this.drawCards(source, 3, true);
      }
      if (source.role === "Monarch" && target.role === "Minister") {
        this.log(`${source.name} eliminates a Minister and discards all hand and equipment cards.`);
        this.discardFromHand(source, [...source.hand], "Minister Penalty");
        const penaltyEquip = this.equipCards(source);
        for (const slot of EQUIP_SLOTS) {
          if (source.equipment[slot]) this.loseEquipment(source, slot, "discard");
        }
        if (penaltyEquip.length) {
          this.emitDiscardCost(source, penaltyEquip,
            "Minister Penalty",
            penaltyEquip.map(() => "equipment"));
        }
      }
    }
    this.emit();
  }

  async loseHp(p, amount, sourceForDeath = null) {
    if (!p.alive || amount <= 0) return { died: false };
    await this.gate();
    if (!p.alive) return { died: false };
    p.hp -= amount;
    // HP loss counts as damage received for the report. It is never
    // damage dealt, including self-inflicted loss.
    this.addStat(p, "damageReceived", amount);
    this.emitDamage(p.seat, amount,
      sourceForDeath ? sourceForDeath.seat : null, "hpLoss");
    this.log(`${p.name} loses ${amount} HP (${p.hp}/${p.maxHp}).`);
    this.emit();
    if (p.hp <= 0) {
      const rescued = await this.resolveDying(p, sourceForDeath);
      if (!rescued) {
        await this.handleDeath(p, sourceForDeath);
        await this.processFarmQueue();
        return { died: true };
      }
    }
    await this.processFarmQueue();
    return { died: false };
  }

  // ---------- Negation ----------
  // Returns true when the spell effect on this target is cancelled.
  // Each Negation restarts the reaction order from the current player.
  // Q5: windows open per target as that target resolves. A human who
  // holds no Negation is never prompted, with one exception: human
  // Yu Ji holding any hand card is prompted for a Bewilder
  // Negation whenever a Spell is played, unless the Skip Negation
  // toggle is on. The toggle contract: game.yuJiSkipNegation,
  // set from the constructor option, adapter.yuJiSkipNegation, or
  // directly by the UI from its persisted setting. Default true
  // (toggle on, no Bewilder Negation prompt). A boolean or a
  // zero-argument function returning one. Holding a real Negation
  // prompts normally whatever the toggle says, with Bewilder as
  // an added option. On a multi-target Spell the
  // human prompt carries allowSkipRound: true (button reads Skip Negation for [Spell]); answering
  // { skipRound: true } (also accepted: { optionId: "skipRound" })
  // suppresses Negation prompts for every later target of this Spell
  // except when the effect is about to reach the human, who is then
  // prompted for Negation before their own response. Callers share one
  // skipState Set across the targets of a single multi-target Spell.
  // opts may carry spellCard, delayed, delayedCard, and
  // delayedOwnerSeat so the UI can place a played Negation beside
  // the delayed Spell it answers. Events: negationWindowStart,
  // negationPlayed (per Negation, negatedAfter flips each time),
  // negationWindowEnd {negated}.
  async negationWindow(spellName, targetSeat, sourceSeat, opts = {}) {
    let negated = false;
    const skipState = opts.skipState || null;
    const forcePromptSeats = opts.forcePromptSeats || null;
    const delayedCard = opts.delayedCard
      || (opts.delayed ? opts.spellCard : null) || null;
    const negationBase = {
      spellName, targetSeat,
      sourceSeat: sourceSeat != null ? sourceSeat : null,
      spellCard: opts.spellCard || delayedCard,
      spellCardUid: (opts.spellCard || delayedCard)
        ? (opts.spellCard || delayedCard).uid : null,
      delayed: !!delayedCard,
      delayedCard,
      delayedCardUid: delayedCard ? delayedCard.uid : null,
      delayedOwnerSeat: opts.delayedOwnerSeat != null
        ? opts.delayedOwnerSeat : (delayedCard ? targetSeat : null),
    };
    this.emitStructured({ type: "negationWindowStart",
      ...negationBase, negated: false });
    let negationRound = 0;
    for (;;) {
      if (this.winner) break;
      let played = false;
      negationRound += 1;
      const negationOrder = this.orderFrom(this.currentSeat);
      for (let qi = 0; qi < negationOrder.length; qi++) {
        const q = negationOrder[qi];
        // Silent Negation window (v3.0.6, reversing the seat by
        // seat beats): bots without a Negation give no border
        // or thinking beat, and the border stays on the effect
        // target. Only a played Negation and the human prompt
        // move the decider. Points Duel keeps its picker beat.
        if (this.winner) break;
        const negation = q.hand.find((c) => c.name === "Negation")
          || q.hand.find((c) => this.cardAs(q, c, "Negation"));
        const bewilderNegation = this.hasSkill(q, "Bewilder")
          && q.hand.length > 0
          && (!!negation || !this.humanControlled(q)
            || !this.yuJiSkipNegationOn());
        if (!negation && !bewilderNegation) continue;
        if (skipState && skipState.has(q.seat) && targetSeat !== q.seat &&
            !(forcePromptSeats && forcePromptSeats.has(q.seat))) continue;
        // Auto skip Negation on beneficial Spells: the human is
        // not asked to cancel a beneficial single-target Spell he
        // played himself, nor his own Bumper Harvest pick or
        // Peach Garden heal, whoever cast those. Area Spells
        // prompt for every other player's window, so he can
        // protect an ally from Raining Arrows or Barbarian
        // Invasion, or deny an opponent a pick or heal. Once a
        // bot has Negated it (negated true), the window prompts
        // again so he may restore the effect. Acedia, Lightning,
        // and other self-harming or delayed Spells never
        // auto-skip, whoever played them.
        if (this.autoSkipOwnNegation && !negated
          && this.humanControlled(q)
          && ((sourceSeat === q.seat
              && AUTO_SKIP_OWN_SPELLS.has(spellName))
            || (BENEFICIAL_AREA_SPELLS.has(spellName)
              && targetSeat === q.seat)) &&
          !(forcePromptSeats && forcePromptSeats.has(q.seat))) continue;
        let use = false;
        let bewilderNegationUsed = false;
        if (this.humanControlled(q)) {
          const options = q.hand
            .filter((c) => c.name === "Negation"
              || this.cardAs(q, c, "Negation"))
            .map((c) => ({ cardUid: c.uid, asName: "Negation",
              cardName: c.name, suit: c.suit, rank: c.rank,
              zone: "hand",
              viaSkill: this.conversionSkill(q, c, "Negation"),
              label: c.name === "Negation" ? "Negation"
                : `${cardDisplayName(c)} as Negation` }));
          if (bewilderNegation) {
            options.push({ cardUid: null, asName: "Bewilder",
              namedCard: "Negation", label: "Bewilder as Negation",
              zone: "skill", viaSkill: "Bewilder",
              needsCards: 1, minCards: 1, maxCards: 1,
              cardUids: q.hand.map((c) => c.uid), cardPool: "hand",
              selectCardsFirst: true, collapsed: true });
          }
          const allowSkipRound = !!(opts.multiTarget && skipState
            && targetSeat !== q.seat);
          const answer = await this.askHuman(q, {
            kind: "respond", seat: q.seat, need: "Negation", count: 1,
            minCount: 1, maxCount: 1, allowPartial: false,
            sourceSeat, cardName: spellName, options,
            targetSeat, negated, damage: 0,
            multiTarget: !!opts.multiTarget, allowSkipRound,
            delayed: negationBase.delayed,
            delayedCard, delayedCardUid: negationBase.delayedCardUid,
            delayedOwnerSeat: negationBase.delayedOwnerSeat,
            spellCard: negationBase.spellCard,
            spellCardUid: negationBase.spellCardUid,
          });
          if (allowSkipRound && (answer.skipRound
            || answer.optionId === "skipRound"
            || answer.asName === "Skip Round")) {
            skipState.add(q.seat);
            if (forcePromptSeats) forcePromptSeats.delete(q.seat);
            continue;
          }
          const uid = (answer.cardUids || [])[0];
          if (answer.asName === "Bewilder" && bewilderNegation) {
            let card = q.hand.find((c) => c.uid === uid) || null;
            if (!card) {
              const chosenCards = await this.chooseCards(q,
                "Play a hand card face down as Negation (Bewilder)",
                [...q.hand], 1, 1, "hand",
                { skillName: "Bewilder" });
              card = chosenCards[0] || null;
            }
            if (card) {
              const result = await this.bewilderResponse(q, card,
                "Negation", { targetSeat, targetSeats: [targetSeat],
                  spellName, spellTargetSeat: targetSeat, negated });
              use = result.resolves;
              if (use) bewilderNegationUsed = true;
              else if (q.hand.length) { qi -= 1; continue; }
              else continue;
            }
          } else {
            use = options.some((o) => o.cardUid === uid);
            if (use) {
              const card = q.hand.find((c) => c.uid === uid);
              this.removeFromHand(q, [card]);
              this.discardCard(card);
              this.lastPlayed = { card, bySeat: q.seat };
            }
          }
        } else {
          use = ai.decideNegation(this, q, { spellName, targetSeat, sourceSeat, negated });
          if (use && negation) {
            this.removeFromHand(q, [negation]);
            this.discardCard(negation);
            this.lastPlayed = { card: negation, bySeat: q.seat };
            await this.pause(350);
          } else if (use && bewilderNegation) {
            const card = q.hand.find((c) => c.name === "Negation")
              || ai.cheapestCards(this, q, q.hand, 1)[0];
            const result = await this.bewilderResponse(q, card,
              "Negation", { targetSeat, targetSeats: [targetSeat],
                spellName, spellTargetSeat: targetSeat, negated });
            use = result.resolves;
            if (use) bewilderNegationUsed = true;
            else if (q.hand.length) { qi -= 1; continue; }
            else continue;
          } else {
            use = false;
          }
        }
        if (use) {
          negated = !negated;
          played = true;
          const target = this.players[targetSeat];
          // Scoring: a Negation counts when the Spell was aimed at
          // the player or a true ally, including a Negation that
          // restores such a Spell after an opponent cancelled it.
          if (this.sameFaction(q, target)) {
            this.addStat(q, "negationsForAllies");
          }
          const negationCard = this.lastPlayed
            ? this.lastPlayed.card : null;
          this.emitStructured({ type: "negationPlayed",
            ...negationBase, seat: q.seat, negatorSeat: q.seat,
            card: negationCard,
            cardUid: negationCard ? negationCard.uid : null,
            viaSkill: bewilderNegationUsed ? "Bewilder"
              : (negationCard
                ? this.conversionSkill(q, negationCard, "Negation")
                : null),
            negatedAfter: negated,
            besideDelayed: !!delayedCard,
            position: delayedCard ? "besideDelayedSpell" : "center",
            destination: "discard",
            handCounts: this.handCounts() });
          this.log(negated
            ? `${q.name} plays Negation. ${spellName} is cancelled for ${target.name}.`
            : `${q.name} plays Negation against Negation. ${spellName} takes effect on ${target.name}.`);
          if (this.lastPlayed && this.lastPlayed.card
            && this.lastPlayed.card.name !== "Negation") {
            this.emitSkillUse(q, "See Through",
              { targetSeat: targetSeat, log: false });
            this.log(`${q.name} used See Through.`);
          }
          ai.observe(this, q.seat, targetSeat,
            HARMFUL_SPELLS.has(spellName) ? "helpful" : "hostile", 0.8);
          // Q28: Cultivation triggers when using the Spell, before it
          // resolves, so the draw happens inside the Negation chain.
          await this.cultivationDraw(q);
          break;
        }
      }
      if (!played) break;
    }
    this.emitStructured({ type: "negationWindowEnd",
      ...negationBase, negated });
    await this.processFarmQueue();
    return negated;
  }
  async cultivationDraw(p) {
    if (p.alive && this.hasSkill(p, "Cultivation") && !this.winner) {
      this.emitSkillUse(p, "Cultivation", { log: false });
      this.log(`${p.name} draws a card (Cultivation).`);
      this.drawCards(p, 1, true);
    }
  }

  // ---------- Attack and Duel ----------
  discardCause(cause) {
    if (!cause || cause.discarded) return;
    cause.discarded = true;
    // Treachery may have taken one cause card into a hand;
    // discardCard refuses cards already in a zone, so the taken
    // card stays kept and every other cause card, such as the
    // second Serpent Spear cost card, still reaches the pile.
    for (const card of cause.cards) this.discardCard(card);
    this.emit();
  }
  // Single entry point for claiming cause cards into a hand
  // (Treachery, Horse Archery, Giant Elephant). A multi-target
  // Attack discards its cause card after the first target, so a
  // later claim must pull the card back out of the discard pile,
  // or out of the deck after a reshuffle, before it enters a
  // hand. A card already in a zone, or already claimed by an
  // earlier target, is never claimed twice. Returns the cards
  // actually claimed.
  claimCauseCards(cause, recipient) {
    if (!cause || cause.taken || !recipient) return [];
    const claimed = [];
    for (const card of cause.cards) {
      if (this.cardInZone(card)) continue;
      const idx = this.discardPile.findIndex((c) => c.uid === card.uid);
      if (idx >= 0) this.discardPile.splice(idx, 1);
      const deckIdx = this.deck.findIndex((c) => c.uid === card.uid);
      if (deckIdx >= 0) this.deck.splice(deckIdx, 1);
      card.asDelayed = null;
      recipient.hand.push(card);
      claimed.push(card);
    }
    if (claimed.length) cause.taken = true;
    return claimed;
  }
  attackDamageBonus(attacker, includeWine = true) {
    let bonus = 0;
    if (attacker.flags && attacker.flags.baredBodied
      && this.hasSkill(attacker, "Bared Bodied")
      && this.currentSeat === attacker.seat) bonus += 1;
    // Wine adds +1 to the next Attack this turn, never to a Duel.
    if (includeWine && attacker.flags && attacker.flags.wineBuff) {
      bonus += attacker.flags.wineBuff;
    }
    return bonus;
  }

  // Iron Curtain (Jia Xu): black-suited Spell cards cannot target him.
  ironCurtainBlocks(caster, card, target) {
    return !!(target && this.hasSkill(target, "Iron Curtain") && card
      && !this.isRedFor(caster, card));
  }
  async fervorCheck(p, cardRed, cause) {
    if (!cardRed || !p.alive || this.winner) return;
    if (!this.hasSkill(p, "Fervor")) return;
    if (cause && cause.fervorSeats && cause.fervorSeats.has(p.seat)) return;
    if (cause) {
      if (!cause.fervorSeats) cause.fervorSeats = new Set();
      cause.fervorSeats.add(p.seat);
    }
    const yes = await this.yesNo(p, "Fervor",
      "Draw a card (Fervor)?", {});
    if (yes) {
      this.log(`${p.name} draws a card (Fervor).`);
      this.drawCards(p, 1, true);
    }
  }

  async resolveAttack(attacker, target, attackCards, opts = {}) {
    // One landed credit per Attack card. Multi-target Attacks share
    // this record across targets, so damaging three targets with one
    // Sky Piercing Halberd Attack still lands once.
    const attackStat = opts.attackStat || { landedCounted: false };
    // Multi-target Attacks share one cause record, so Treachery taking
    // the card once stops every later target from discarding it again.
    const cause = opts.cause || { cards: attackCards, taken: false };
    const attackRed = attackCards.length > 0
      && attackCards.every((c) => this.isRedFor(attacker, c));
    const attackBlack = attackCards.length > 0
      && attackCards.every((c) => !this.isRedFor(attacker, c));
    // A multi-card Attack is a Serpent Spear Attack: plain, with
    // no element, however elemental its cost cards look. A single
    // Fire or Thunder Attack card keeps its element, including
    // when played as a forced Attack (Borrowed Sword, Total
    // Chaos, Provocation, Green Dragon Blade follow-up).
    const attackName = opts.attackName || (attackCards.length === 1
      ? attackCards[0].name : "Attack");
    const element = opts.element !== undefined ? opts.element
      : (attackName === "Fire Attack" ? "fire"
        : attackName === "Thunder Attack" ? "thunder" : null);
    let amount = 1 + (opts.damageBonus != null
      ? opts.damageBonus : this.attackDamageBonus(attacker));
    ai.observe(this, attacker.seat, target.seat, "hostile", 0.8);
    await this.fervorCheck(attacker, attackRed, cause);

    // Q10/Q11: Da Qiao Deflection redirects when she becomes the
    // target, before Cavalry, Yin-Yang Swords, armor, and Dodge.
    // Total substitution: the substitute replaces Da Qiao
    // entirely, so every later step resolves attacker versus
    // substitute: Relish, Guding Blade hand count, Fearsome
    // Archer, Horse Archery, Cavalry, Yin-Yang Swords, armor,
    // Dodge, Kirin Bow, damage, and after-damage triggers.
    // Green Dragon Blade follow-ups target the substitute.
    // Becoming-target timing loops for a substitute who can
    // also Deflect, each seat at most once. Captivating is a
    // card conversion and plays no part here.
    const deflectedSeats = new Set();
    while (this.hasSkill(target, "Deflection")
      && !deflectedSeats.has(target.seat)
      && target.hand.length + this.equipCards(target).length > 0) {
      deflectedSeats.add(target.seat);
      const redirectSeats = this.alivePlayers()
        .filter((q) => q.seat !== attacker.seat && q.seat !== target.seat
          && this.distance(target.seat, q.seat) <= this.attackRange(target.seat)
          && !(this.hasSkill(q, "Empty Fortress Stratagem") && q.hand.length === 0))
        .map((q) => q.seat);
      const costCards = [...target.hand, ...this.equipCards(target)];
      if (!redirectSeats.length || !costCards.length) break;
      const cost = await this.optionalChooseCards(target, "Deflection",
        "Discard a card to redirect this Attack (Deflection). Select a card, Confirm, or Decline.",
        costCards, 1, 1, "handOrEquipment",
        { targetSeat: attacker.seat },
        { redirectSeats, noSkillBroadcast: true });
      if (!cost) break;
      const seat = await this.chooseTarget(target,
        "Redirect the Attack to whom (Deflection)? Decline keeps the Attack on you.",
        redirectSeats, "deflection",
        { skillName: "Deflection",
          allowDecline: this.humanControlled(target) });
      if (seat == null) break; // Declined: cost not paid.
      const costCard = cost[0];
      const slot = this.slotOf(target, costCard);
      if (slot) {
        this.loseEquipment(target, slot, "discard");
        this.emitDiscardCost(target, [costCard], "Deflection",
          ["equipment"]);
      } else this.discardFromHand(target, [costCard], "Deflection");
      const newTarget = this.players[seat];
      this.emitSkillUse(target, "Deflection",
        { targetSeat: seat, log: false });
      this.log(`${target.name} redirects the Attack to ${newTarget.name} (Deflection).`);
      ai.observe(this, target.seat, newTarget.seat, "hostile", 0.7);
      target = newTarget;
    }

    // Relish (Liu Shan) checks the final substituted target.
    if (this.hasSkill(target, "Relish") && target.alive) {
      const basics = attacker.hand.filter((c) => c.type === "Basic");
      let paid = false;
      // A dead attacker in a locked multi-target Attack makes no
      // choice and cannot pay, so Relish still nullifies it.
      if (attacker.alive && attacker.hp > 0 && basics.length) {
        const cost = await this.optionalChooseCards(attacker, "Relish",
          `Discard a Basic card or this Attack has no effect on ${target.name} (Relish). Select a card, Confirm, or Decline.`,
          basics, 1, 1, "hand", { targetSeat: attacker.seat },
          { targetSeat: attacker.seat, owner: target });
        if (cost) {
          this.discardFromHand(attacker, cost, "Relish");
          this.log(`${attacker.name} discards a Basic card (Relish).`);
          paid = true;
        }
      }
      if (!paid) {
        if (!(attacker.alive && attacker.hp > 0 && basics.length)) {
          this.emitSkillUse(target, "Relish",
            { deciderSeat: attacker.seat,
              targetSeat: attacker.seat, log: false });
        }
        this.log(`The Attack has no effect on ${target.name} (Relish).`);
        this.discardCause(cause);
        return { blocked: true, relish: true };
      }
    }
    // Guding Blade: +1 against the final target holding no hand.
    if (attacker.equipment.weapon
      && attacker.equipment.weapon.name === "Guding Blade"
      && target.hand.length === 0) amount += 1;

    await this.fervorCheck(target, attackRed, cause);

    // Fearsome Archer (Huang Zhong): declared after the target is
    // known, before the Dodge prompt, in his Play Phase only.
    let cannotDodge = false;
    if (attacker.alive && attacker.hp > 0
      && this.hasSkill(attacker, "Fearsome Archer")
      && this.currentSeat === attacker.seat && this.phase === "Play"
      && target.alive
      && (target.hand.length >= attacker.hp
        || target.hand.length <= this.attackRange(attacker.seat))) {
      const yes = await this.yesNo(attacker, "Fearsome Archer",
        `Make this Attack undodgeable (Fearsome Archer)? ${target.name} holds ${target.hand.length} hand cards.`,
        { targetSeat: target.seat });
      if (yes) {
        cannotDodge = true;
        this.log(`${target.name} cannot Dodge this Attack (Fearsome Archer).`);
      }
    }
    // Horse Archery (Pang De): discard one of the target cards; an
    // equipment card means no Dodge, otherwise the target gains the
    // Attack card.
    if (attacker.alive && attacker.hp > 0
      && this.hasSkill(attacker, "Horse Archery") && target.alive
      && this.allZoneCards(target).length && !this.winner) {
      {
        const equipUids = new Set(this.equipCards(target).map((c) => c.uid));
        const taken = await this.optionalTakeCard(attacker, target,
          "discard",
          `Discard a card from ${target.name} (Horse Archery). Select a card, Confirm, or Decline.`,
          "Horse Archery", { targetSeat: target.seat });
        if (taken && equipUids.has(taken.uid)) {
          cannotDodge = true;
          this.log(`${target.name} cannot Dodge this Attack (Horse Archery).`);
        } else if (taken && attackCards.length) {
          const claimed = this.claimCauseCards(cause, target);
          if (claimed.length) {
            this.log(`${target.name} gains the Attack card (Horse Archery).`);
            this.emitCardTaken({
              skill: "Horse Archery", fromSeat: attacker.seat,
              toSeat: target.seat, card: claimed[0],
              cards: [...claimed], zone: "center", faceDown: false,
            });
          }
        }
      }
    }

    // Cavalry (general skill) resolves before Yin-Yang Swords (Q11).
    if (attacker.alive && attacker.hp > 0
      && this.hasSkill(attacker, "Cavalry") && target.alive) {
      const yes = await this.yesNo(attacker, "Cavalry",
        `Make a judgement. Red stops ${target.name} from playing Dodge (Cavalry)?`,
        { targetSeat: target.seat });
      if (yes) {
        const card = await this.revealJudgement(attacker, "Cavalry",
          (c) => this.isRed(c));
        cannotDodge = cannotDodge || (!!card && this.isRed(card));
        await this.settleJudgement(attacker, card);
        if (card && this.isRed(card)) this.log(`${target.name} cannot play Dodge against this Attack (Cavalry).`);
      }
    }

    // Yin-Yang Swords (equipment) resolves after Cavalry: general
    // skills take priority over equipment effects (Q11). Gender
    // falls back to the general record, so a stale or missing
    // player-level field can never suppress the trigger. The
    // activation is logged and paced before the choice, because a
    // bot target otherwise resolves instantly with only a log line
    // and the trigger looks like it never fired.
    const genderOf = (p) => p.gender || (p.general && p.general.gender) || null;
    if (attacker.equipment.weapon
      && attacker.equipment.weapon.name === "Yin-Yang Swords"
      && genderOf(attacker) && genderOf(target)
      && genderOf(attacker) !== genderOf(target) && target.alive) {
      this.log(`${attacker.name} activates Yin-Yang Swords against ${target.name}.`);
      if (!this.humanControlled(target)) await this.pause(650);
      let discard = false;
      if (target.hand.length) {
        if (this.humanControlled(target)) {
          const id = await this.chooseOption(target,
            "Discard a hand card or let the attacker draw a card (Yin-Yang Swords)",
            [{ id: "discard", label: "Discard a hand card" },
             { id: "draw", label: `${attacker.name} draws a card` }], "draw",
            { skillName: "Yin-Yang Swords", targetSeat: attacker.seat });
          discard = id === "discard";
        } else {
          const cheap = ai.cheapestCards(this, target, target.hand, 1)[0];
          discard = target.hand.length > 1
            && ai.cardKeepValue(this, target, cheap) < 6.2;
        }
      }
      if (discard) {
        const cards = await this.chooseCards(target,
          "Discard a hand card (Yin-Yang Swords)", [...target.hand], 1, 1, "hand",
          { skillName: "Yin-Yang Swords", targetSeat: attacker.seat });
        this.discardFromHand(target, cards, "Yin-Yang Swords");
        this.log(`${target.name} discards a hand card (Yin-Yang Swords).`);
      } else {
        this.log(`${attacker.name} draws a card (Yin-Yang Swords).`);
        this.drawCards(attacker, 1, true);
      }
    }

    const armorIgnored = !!(attacker.equipment.weapon
      && attacker.equipment.weapon.name === "Blue Steel Sword");
    if (target.equipment.armor && target.equipment.armor.name === "Nio Shield"
      && attackBlack && !armorIgnored) {
      this.log(`${target.name} is unaffected by the black Attack (Nio Shield).`);
      this.discardCause(cause);
      return { blocked: true };
    }
    // Rattan Armor blocks ordinary Attacks only. Fire and Thunder
    // Attacks pass, and fire damage gains +1 in dealDamage.
    if (target.equipment.armor
      && target.equipment.armor.name === "Rattan Armor"
      && !element && !armorIgnored) {
      this.log(`${target.name} is unaffected by the ordinary Attack (Rattan Armor).`);
      this.discardCause(cause);
      return { blocked: true };
    }

    let dodged = false;
    let dodgeResponders = [];
    if (!cannotDodge && target.alive) {
      let count = this.hasSkill(attacker, "Unrivaled") ? 2 : 1;
      // Lust (Dong Zhuo): two Dodges when he Attacks a female
      // character or a female character Attacks him.
      const dongLust = (this.hasSkill(attacker, "Lust")
          && attacker.general && attacker.general.name === "Dong Zhuo"
          && this.genderOf(target) === "Female")
        || (this.hasSkill(target, "Lust")
          && target.general && target.general.name === "Dong Zhuo"
          && this.genderOf(attacker) === "Female");
      if (dongLust) count = Math.max(count, 2);
      const dodgeReason = dongLust ? "Lust"
        : count > 1 ? "Unrivaled" : null;
      if (count > 1 && dodgeReason) {
        const owner = dodgeReason === "Lust"
          ? (this.hasSkill(attacker, "Lust")
            && attacker.general && attacker.general.name === "Dong Zhuo"
            ? attacker : target)
          : attacker;
        this.emitSkillUse(owner, dodgeReason,
          { targetSeat: owner.seat === attacker.seat
            ? target.seat : attacker.seat, log: false,
            extra: { noArrow: true } });
        this.log(`${target.name} must play ${count} Dodges (${dodgeReason}).`);
      }
      const response = await this.requestResponse(target, "Dodge", count, {
        sourceSeat: attacker.seat, cardName: attackName,
        targetSeat: target.seat, armorIgnored, damage: amount,
        responseReason: dodgeReason,
      });
      if (!response.success && dodgeReason
        && (response.responders || []).length) {
        this.log(`${target.name} plays ${(response.responders || []).length} of ${count} Dodges (${dodgeReason}), so the Attack still deals damage.`);
      }
      dodged = response.success;
      dodgeResponders = response.responders || [];
    }
    // Credit Attacks dodged only once the Attack is truly negated.
    // Rock Cleaving Axe can still force it through below.
    const creditDodged = () => {
      for (const seat of dodgeResponders) {
        this.addStat(this.players[seat], "attacksDodged");
      }
    };
    if (dodged) {
      this.log(`${target.name} dodges the Attack.`);
      // Green Dragon Blade: attack again at the same target.
      // The follow-up is a new Attack declaration, so legality
      // is rechecked now: a Zhuge Liang who Dodged with his
      // last hand card is an Empty Fortress and cannot be
      // targeted again. Locked resolutions already declared
      // (multi-target Attack, Duel, Deflection substitute)
      // are not rechecked this way.
      if (attacker.equipment.weapon
        && attacker.equipment.weapon.name === "Green Dragon Blade"
        && attacker.alive && target.alive && !this.winner
        && !(this.hasSkill(target, "Empty Fortress Stratagem")
          && target.hand.length === 0)
        && !(attacker.flags.justiceNoAttack
          && this.hasSkill(attacker, "Justice of Heaven")
          && this.currentSeat === attacker.seat)
        && this.respondOptions(attacker, "Attack").length) {
        // One prompt: select an Attack, Confirm, or Decline.
        // Bots keep the yes/no gate internally.
        const yes = this.humanControlled(attacker)
          || await this.yesNo(attacker, "Green Dragon Blade",
            `Play another Attack on ${target.name} (Green Dragon Blade)?`,
            { targetSeat: target.seat });
        if (yes) {
          const response = await this.requestResponse(attacker, "Attack", 1, {
            sourceSeat: target.seat, cardName: "Green Dragon Blade",
            targetSeat: target.seat, damage: 1,
            victimSeat: target.seat, victimSeats: [target.seat],
            attackerSeat: attacker.seat, forcedAttack: true,
            attackUse: true, allowFeatheredFan: true,
            promptText: `Green Dragon Blade: select an Attack on ${target.name}, Confirm, or Decline.`,
          });
          this.discardCause(cause);
          creditDodged();
          if (response.success) {
            const cards = response.played.filter(Boolean);
            // Response cards already sit in the discard pile. Treachery
            // can still claim them through the cause record.
            for (const card of cards) {
              const idx = this.discardPile.findIndex((c) => c.uid === card.uid);
              if (idx >= 0) this.discardPile.splice(idx, 1);
            }
            return this.resolveAttack(attacker, target, cards,
              { ...opts, cause: undefined, attackStat: undefined,
                damageBonus: undefined, element: response.element,
                attackName: response.attackName });
          }
          return { dodged: true };
        }
      }
      // Rock Cleaving Axe: discard 2 cards to force the damage through.
      if (attacker.equipment.weapon
        && attacker.equipment.weapon.name === "Rock Cleaving Axe"
        && attacker.alive && target.alive && !this.winner) {
        // Q13: cost cards come from hand or equipment zone, but the
        // discarded cards cannot include the Axe itself.
        const pool = [...attacker.hand, ...this.equipCards(attacker)]
          .filter((c) => c.uid !== attacker.equipment.weapon.uid);
        if (pool.length >= 2) {
          const cards = await this.optionalChooseCards(attacker,
            "Rock Cleaving Axe",
            "Discard 2 cards to force the damage through (Rock Cleaving Axe). Select 2 cards, Confirm, or Decline.",
            pool, 2, 2, "handOrEquipment",
            { targetSeat: target.seat }, { targetSeat: target.seat });
          if (cards) {
            this.discardCostCards(attacker, cards,
              "Rock Cleaving Axe");
            this.log(`${attacker.name} forces the Attack through (Rock Cleaving Axe).`);
            dodged = false;
          }
        }
      }
      if (dodged) {
        creditDodged();
        this.discardCause(cause);
        return { dodged: true };
      }
    }

    // Frost Sword can cancel the damage and discard 2 of the target cards.
    if (attacker.equipment.weapon
      && attacker.equipment.weapon.name === "Frost Sword"
      && attacker.alive && target.alive && this.allZoneCards(target).length
      && !this.winner) {
      {
        const frostCount = Math.min(2, this.allZoneCards(target).length);
        const taken = await this.optionalTakeCards(attacker, target,
          "frost",
          `Cancel the damage and discard ${frostCount} card${frostCount === 1 ? "" : "s"} from ${target.name} (Frost Sword). Select ${frostCount} card${frostCount === 1 ? "" : "s"}, Confirm, or Decline.`,
          "Frost Sword", { count: frostCount });
        const frostUsed = !!(taken && taken.length === frostCount);
        if (frostUsed) {
          this.log(`${attacker.name} cancels the damage (Frost Sword).`);
        }
        if (!frostUsed) {
          // Declined: damage proceeds below.
        } else {
        this.discardCause(cause);
        return { frost: true };
        }
      }
    }

    // Q34 confirmed: Kirin Bow resolves when dealing damage, before
    // HP deduction, Dying resolution, and on-damage retaliation, and
    // before Pan Feng's after-dealing-damage Axe of Insanity.
    if (attacker.equipment.weapon
      && attacker.equipment.weapon.name === "Kirin Bow"
      && attacker.alive && target.alive && !this.winner
      && (target.equipment.plusMount || target.equipment.minusMount)) {
      {
        const mounts = ["plusMount", "minusMount"].filter((s) => target.equipment[s]);
        const id = await this.optionalChooseOption(attacker, "Kirin Bow",
          `Discard a mount from ${target.name} (Kirin Bow). Select a mount, Confirm, or Decline.`,
          mounts.map((s) => ({
            id: s, label: cardLabel(target.equipment[s]),
            cardUid: target.equipment[s].uid, card: target.equipment[s],
          })), mounts[0],
          { targetSeat: target.seat }, { targetSeat: target.seat });
        if (id != null) {
        const slot = id;
        const mountCard = target.equipment[slot];
        this.log(`${attacker.name} discards ${target.name}'s mount (Kirin Bow).`);
        this.loseEquipment(target, slot, "discard");
        if (mountCard) {
          this.emitDiscardCost(target, [mountCard], "Kirin Bow",
            ["equipment"]);
        }
        }
      }
    }

    const result = await this.dealDamage(target, amount, attacker, {
      cause, isAttack: true, attackRed, cardName: attackName,
      element, armorIgnored, attackAfterDamage: true,
    });
    if (!attackStat.landedCounted) {
      attackStat.landedCounted = true;
      this.addStat(attacker, "attacksLanded");
    }
    this.discardCause(cause);
    return result;
  }

  async resolveDuel(first, second, opts = {}) {
    // Fervor (Sun Ce): red Duel used or targeted.
    if (opts.red) {
      const cause = opts.cause || { cards: [] };
      if (opts.initiator) await this.fervorCheck(opts.initiator, true, cause);
      const duelTarget = opts.initiator
        ? (opts.initiator.seat === first.seat ? second : first) : null;
      if (duelTarget) await this.fervorCheck(duelTarget, true, cause);
    }
    // first plays Attack first. Damage source is the other duelist.
    let responder = first;
    let other = second;
    const cause = opts.cause || { cards: [], taken: false };
    while (!this.winner && responder.alive && other.alive) {
      const count = this.hasSkill(other, "Unrivaled") ? 2 : 1;
      if (count > 1) {
        this.emitSkillUse(other, "Unrivaled",
          { targetSeat: responder.seat, log: false });
        this.log(`${responder.name} must play 2 Attacks (Unrivaled).`);
      }
      const damage = 1 + this.attackDamageBonus(other, false);
      const response = await this.requestResponse(responder, "Attack", count, {
        sourceSeat: opts.sourceSeat != null ? opts.sourceSeat : other.seat,
        cardName: opts.cardName || "Duel",
        skillName: opts.cardName || "Duel",
        targetSeat: responder.seat, victimSeat: other.seat,
        victimSeats: [other.seat], attackerSeat: responder.seat,
        forcedAttack: true,
        decline: { type: "takeDamage", amount: damage,
          sourceSeat: other.seat,
          label: `Decline and take ${damage} damage` },
        promptText: opts.cardName === "Lust"
          ? `Lust: play an Attack against ${other.name} first, or take ${damage} damage.`
          : null,
        damage,
      });
      if (!response.success) {
        return this.dealDamage(responder, damage, other, {
          cause, cardName: opts.cardName || "Duel",
        });
      }
      [responder, other] = [other, responder];
    }
    return { died: false };
  }

  // Points Duel subgame: hand cards only, revealed at the same time,
  // higher rank wins, Ace 1 and King 13. A tie means the initiator
  // does not win. A player with no hand card cannot be the target.
  // Both cards discard after, except Sun Ce obtains both when he wins
  // or draws (Hegemony). Stage 2 skills call this and read the result.
  async pointsDuel(initiator, target, opts = {}) {
    if (!initiator.hand.length || !target.hand.length) {
      return { valid: false, winnerSeat: null, draw: false,
        initiatorCard: null, targetCard: null, obtainedBySeat: null };
    }
    const pick = async (p, other, pickOrder) => {
      // Jason ruling Q6: the picker, above all the second
      // picker, gets the border and thinking text before the
      // reveal. The event names seats only, never the card.
      this.emitStructured({ type: "pointsDuelPick",
        initiatorSeat: initiator.seat, targetSeat: target.seat,
        seat: p.seat, pickerSeat: p.seat, otherSeat: other.seat,
        pickOrder, skillName: opts.skillName || "Points Duel" });
      if (!this.humanControlled(p)) await this.pause(300);
      if (this.humanControlled(p)) {
        const allowDecline = pickOrder === 1
          && !!opts.allowDeclineInitiator;
        const chosen = await this.chooseCards(p,
          allowDecline
            ? `Points Duel ${other.name} (${opts.skillName || "Points Duel"}). Select a hand card, Confirm, or Decline.`
            : `Choose a hand card for the Points Duel against ${other.name}`,
          [...p.hand], 1, 1, "hand",
          { skillName: opts.skillName || "Points Duel",
            targetSeat: other.seat, allowDecline });
        if (!chosen) return null;
        return chosen[0] || p.hand[0];
      }
      // Bots trade rank against keep value; the initiator must win
      // outright and the defender only needs to not lose.
      return ai.choosePointsDuelCard(this, p, other,
        { initiator: p.seat === initiator.seat,
          skillName: opts.skillName || "Points Duel" });
    };
    // Each card leaves its hand as soon as it is picked, face
    // down, so hand counts drop before the reveal and neither
    // card can be spent twice. Both are out of hand before
    // either is revealed.
    const initiatorCard = await pick(initiator, target, 1);
    if (!initiatorCard
      || !initiator.hand.some((c) => c.uid === initiatorCard.uid)) {
      return { valid: false, winnerSeat: null, draw: false,
        initiatorCard: null, targetCard: null, obtainedBySeat: null };
    }
    this.removeFromHand(initiator, [initiatorCard],
      { suppressLossTriggers: true });
    // Commitment point: initiator picked, reveal not yet shown.
    // Fearsome Blade announces here so a human decline at the
    // pick prompt never banners, yet the skill log still
    // precedes the duel result.
    if (opts.onCommit) opts.onCommit();
    const targetCard = await pick(target, initiator, 2);
    if (!targetCard
      || !target.hand.some((c) => c.uid === targetCard.uid)) {
      // No valid opposing card: the initiator card returns, so
      // conservation holds and nobody loses a card to a void duel.
      initiator.hand.push(initiatorCard);
      this.emit();
      return { valid: false, winnerSeat: null, draw: false,
        initiatorCard: null, targetCard: null, obtainedBySeat: null };
    }
    this.removeFromHand(target, [targetCard],
      { suppressLossTriggers: true });
    this.publicReveal = { card: initiatorCard, bySeat: initiator.seat,
      fromSeat: target.seat };
    const draw = initiatorCard.rank === targetCard.rank;
    const winner = draw ? null
      : initiatorCard.rank > targetCard.rank ? initiator : target;
    this.pointsDuelState = {
      initiatorSeat: initiator.seat, targetSeat: target.seat,
      initiatorCard, targetCard,
      winnerSeat: winner ? winner.seat : null, draw,
      skillName: opts.skillName || "Points Duel",
      handCounts: this.handCounts(),
    };
    const pointsDuelEvent = this.emitStructured({ type: "pointsDuelReveal",
      initiatorSeat: initiator.seat, targetSeat: target.seat,
      initiatorCard, initiatorCardUid: initiatorCard.uid,
      targetCard, targetCardUid: targetCard.uid,
      cards: [initiatorCard, targetCard],
      cardUids: [initiatorCard.uid, targetCard.uid],
      winnerSeat: winner ? winner.seat : null, draw,
      skillName: opts.skillName || "Points Duel",
      handCounts: this.handCounts() });
    this.log(`${initiator.name} and ${target.name} Points Duel: ${cardLabel(initiatorCard)} against ${cardLabel(targetCard)}. ${draw ? "A draw. The initiator does not win." : `${winner.name} wins.`}`,
      { skillEventId: pointsDuelEvent.eventId });
    this.emit();
    await this.pause(400);
    let obtainedBySeat = null;
    const sunCe = [initiator, target].find((q) => this.hasSkill(q, "Hegemony")
      && q.role === "Monarch");
    if (sunCe && (!winner || winner.seat === sunCe.seat)) {
      const yes = await this.yesNo(sunCe, "Hegemony",
        "Obtain both Points Duel cards (Hegemony)?",
        { mode: "obtain", noSkillBroadcast: true,
          targetSeat: sunCe.seat === initiator.seat
            ? target.seat : initiator.seat });
      if (yes) {
        for (const card of [initiatorCard, targetCard]) {
          if (!sunCe.hand.some((c) => c.uid === card.uid)) {
            sunCe.hand.push(card);
          }
        }
        obtainedBySeat = sunCe.seat;
        this.log(`${sunCe.name} obtains both Points Duel cards (Hegemony).`);
        this.emitCardTaken({
          skill: "Hegemony", fromSeat: null, toSeat: sunCe.seat,
          card: initiatorCard, cards: [initiatorCard, targetCard],
          zone: "center", faceDown: false,
        });
      }
    }
    if (obtainedBySeat == null) {
      this.discardCard(initiatorCard);
      this.discardCard(targetCard);
    }
    // Both cards were deemed in hand until settlement ended.
    // Now the loss lands, once per player whose card did not
    // return to their own hand: Second Wind if that emptied
    // the hand, and one Farmsteading judgement for Deng Ai.
    // Sun Ce obtaining both cards means the other player lost
    // a card and Sun Ce lost none.
    for (const [player, card] of [[initiator, initiatorCard],
        [target, targetCard]]) {
      if (player.hand.some((c) => c.uid === card.uid)) continue;
      this.secondWindIfEmpty(player);
      this.noteCardsLost(player, 1);
    }
    this.pointsDuelState = { ...this.pointsDuelState,
      obtainedBySeat,
      destination: obtainedBySeat == null
        ? "discard" : `hand:${obtainedBySeat}`,
      handCounts: this.handCounts() };
    this.emitStructured({ type: "pointsDuelSettled",
      initiatorSeat: initiator.seat, targetSeat: target.seat,
      initiatorCard, initiatorCardUid: initiatorCard.uid,
      targetCard, targetCardUid: targetCard.uid,
      cards: [initiatorCard, targetCard],
      cardUids: [initiatorCard.uid, targetCard.uid],
      winnerSeat: winner ? winner.seat : null, draw,
      obtainedBySeat,
      destination: obtainedBySeat == null
        ? "discard" : `hand:${obtainedBySeat}`,
      skillName: opts.skillName || "Points Duel",
      handCounts: this.handCounts() });
    this.emit();
    await this.processFarmQueue();
    return { valid: true, winnerSeat: winner ? winner.seat : null,
      draw, initiatorCard, targetCard, obtainedBySeat,
      initiatorWins: !!winner && winner.seat === initiator.seat };
  }

  equipCard(p, card) {
    const slot = card.subtype === "Weapon" ? "weapon"
      : card.subtype === "Armor" ? "armor"
        : card.mount === "+1" ? "plusMount" : "minusMount";
    if (p.equipment[slot]) {
      const replaced = p.equipment[slot];
      this.loseEquipment(p, slot, "discard");
      this.emitCardsDiscarded(p.seat, 1, "equipmentReplaced",
        [replaced]);
    }
    p.equipment[slot] = card;
    if (!p.flags) p.flags = {};
    p.flags.equippedSlotsThisTurn = [
      ...(p.flags.equippedSlotsThisTurn || []), slot];
    this.lastPlayed = { card, bySeat: p.seat };
    this.log(`${p.name} equips ${cardLabel(card)}.`);
    this.emit();
  }

  // ---------- Play phase actions ----------
  bewilderLegalNames(p) {
    const names = ["Attack", "Fire Attack", "Thunder Attack", "Dodge",
      "Peach", "Wine", "Duel", "Burning Bridges", "Steal", "Negation",
      "Barbarian Invasion", "Raining Arrows", "Peach Garden",
      "Bumper Harvest", "Borrowed Sword", "Something from Nothing",
      "Iron Chains", "Flame Tactic"];
    return names.filter((name) => {
      if (isAttackName(name)) {
        const crossbow = p.equipment.weapon
          && p.equipment.weapon.name === "Zhuge Crossbow";
        const count = p.flags.attackCount != null
          ? p.flags.attackCount : (p.attackedThisTurn ? 1 : 0);
        if (!crossbow && !this.hasSkill(p, "Battle Cry")
          && (count >= 1 + (p.flags.justiceWin
              && this.hasSkill(p, "Justice of Heaven") ? 1 : 0)
            || (p.flags.justiceNoAttack
              && this.hasSkill(p, "Justice of Heaven")))) return false;
        if (!this.alivePlayers().some((q) => q.seat !== p.seat
          && this.canAttack(p.seat, q.seat))) return false;
      }
      if (name === "Peach" && p.hp >= p.maxHp) return false;
      if (name === "Wine" && p.flags.wineUsed) return false;
      return true;
    });
  }
  legalActions(p) {
    const actions = [];
    const add = (action) => {
      actions.push({
        id: `a${actions.length}`,
        label: action.label,
        cardUid: action.cardUid || null,
        asName: action.asName || null,
        skillName: action.skillName || null,
        targetSeats: action.targetSeats || null,
        secondTargetSeatsByHolder:
          action.secondTargetSeatsByHolder || null,
        minTargets: action.minTargets != null ? action.minTargets
          : (action.targetSeats ? 1 : 0),
        maxTargets: action.maxTargets != null ? action.maxTargets
          : (action.targetSeats ? 1 : 0),
        // Card selection counts. needsCards is an exact count, or
        // null when the action takes a variable number described by
        // minCards and maxCards, or no extra cards at all. It must
        // never default to 0 alongside minCards and maxCards: the UI
        // reads 0 as no selection, which greyed out every hand card
        // for Benevolence and Equilibrium and forced a fallback
        // prompt after Confirm.
        needsCards: action.needsCards != null ? action.needsCards : null,
        minCards: action.minCards != null ? action.minCards : null,
        maxCards: action.maxCards != null ? action.maxCards : null,
        // Pool the extra cards may come from, as uids plus a zone
        // name, so the UI can render equipped pool cards beside the
        // hand and grey everything else.
        cardUids: action.cardUids || null,
        cardPool: action.cardPool || null,
        selectCardsFirst: !!action.selectCardsFirst,
        hint: action.hint || null,
        viaSkill: action.viaSkill || null,
        conversionSkill: action.viaSkill || null,
        cardName: action.cardName || null,
        zone: action.zone || null,
        // Bewilder name popup data for the UI stage: legal names to
        // declare for the selected face-down card.
        bewilderNames: action.bewilderNames || null,
        namedCardOptions: action.bewilderNames || null,
      });
    };
    const others = this.alivePlayers().filter((q) => q.seat !== p.seat);
    const attackTargets = others.filter((q) => this.canAttack(p.seat, q.seat))
      .map((q) => q.seat);
    const crossbow = p.equipment.weapon && p.equipment.weapon.name === "Zhuge Crossbow";
    const attackCount = p.flags.attackCount != null
      ? p.flags.attackCount : (p.attackedThisTurn ? 1 : 0);
    const justiceOn = this.hasSkill(p, "Justice of Heaven");
    const attackAllowance = 1
      + (justiceOn && p.flags.justiceWin ? 1 : 0);
    const attackLimited = !crossbow && !this.hasSkill(p, "Battle Cry")
      && (attackCount >= attackAllowance
        || !!(justiceOn && p.flags.justiceNoAttack));

    // Conversion skills read hand and equipment zone, so an equipped
    // card can be played as Attack, Burning Bridges, or Acedia. An
    // equipped card offers only its conversion names, never itself.
    for (const card of this.handOrEquipCards(p)) {
      const inHand = p.hand.some((h) => h.uid === card.uid);
      const names = inHand ? [card.name] : [];
      for (const asName of ["Attack", "Burning Bridges", "Acedia",
        "Starvation", "Iron Chains", "Flame Tactic", "Wine", "Duel"]) {
        if (asName !== card.name && this.cardAs(p, card, asName)
          && !(asName === "Attack" && isAttackName(card.name))
          && (inHand || this.conversionSkill(p, card, asName))) names.push(asName);
      }
      // Feathered Fan: optional, unlimited conversion of Attacks to
      // Fire Attacks. The plain Attack action stays beside it.
      if (card.name !== "Fire Attack" && this.cardAs(p, card, "Fire Attack")
        && this.cardAs(p, card, "Attack")) names.push("Fire Attack");
      for (const asName of names) {
        const viaSkill = this.conversionSkill(p, card, asName);
        const label = asName === card.name ? cardDisplayName(card)
          : `${cardDisplayName(card)} as ${asName}`;
        // skillName names the conversion skill on conversion
        // actions, so the UI toggle reads God of War, Braveheart,
        // Ambushment, or Captivating and lights up instead of
        // showing a grey skill button beside an As Attack button.
        // Dispatch keys on cardUid, so a card action never routes
        // into executeSkillAction.
        const base = { label, cardUid: card.uid, asName, viaSkill,
          skillName: viaSkill, cardName: card.name,
          zone: inHand ? "hand" : "equipment" };
        switch (asName) {
          case "Attack": case "Fire Attack": case "Thunder Attack": {
            if (attackLimited || !attackTargets.length) break;
            // Sky Piercing Halberd needs the Attack itself to
            // be the sole hand card. An equipment-zone card
            // converted to Attack never counts, even when the
            // hand holds exactly one other card.
            const halberd = p.equipment.weapon
              && p.equipment.weapon.name === "Sky Piercing Halberd"
              && inHand && p.hand.length === 1
              && p.hand[0].uid === card.uid;
            add({ ...base, targetSeats: attackTargets,
              minTargets: 1,
              maxTargets: (halberd ? 3 : 1)
                + (justiceOn && p.flags.justiceWin ? 1 : 0) });
            break;
          }
          case "Peach":
            if (p.hp < p.maxHp) add(base);
            break;
          case "Wine":
            // One Wine per Play phase.
            if (!p.flags.wineUsed) add(base);
            break;
          case "Iron Chains": {
            const seats = this.alivePlayers()
              .filter((q) => !this.ironCurtainBlocks(p, card, q))
              .map((q) => q.seat);
            // One action for both uses: zero targets reforges,
            // one or two targets chain. There is no separate
            // Reforge action to select.
            add({ ...base, targetSeats: seats, minTargets: 0, maxTargets: 2,
              hint: "Choose one or two players to link or unlink, including yourself, then Confirm. Confirm with no target selected to Reforge instead: discard Iron Chains and draw a card." });
            break;
          }
          case "Flame Tactic": {
            const seats = others.filter((q) => q.hand.length
              && !this.ironCurtainBlocks(p, card, q))
              .map((q) => q.seat);
            if (seats.length) add({ ...base, targetSeats: seats });
            break;
          }
          case "Starvation": {
            const seats = others.filter((q) =>
              !q.judgement.some((c) => this.delayedName(c) === "Starvation")
              && !this.ironCurtainBlocks(p, card, q)
              && (this.hasSkill(p, "Wizardry")
                || this.distance(p.seat, q.seat) <= 1
                // Cut Supply: range ignored when the target holds at
                // least as many hand cards as Xu Huang.
                || (viaSkill === "Cut Supply"
                  && q.hand.length >= p.hand.length)))
              .map((q) => q.seat);
            if (seats.length) add({ ...base, targetSeats: seats });
            break;
          }
          case "Duel": {
            const seats = others.filter((q) => !(this.hasSkill(q, "Empty Fortress Stratagem")
              && q.hand.length === 0)
              && !this.ironCurtainBlocks(p, card, q)).map((q) => q.seat);
            if (seats.length) add({ ...base, targetSeats: seats });
            break;
          }
          case "Burning Bridges": {
            const seats = others.filter((q) => this.allZoneCards(q).length
              && !this.ironCurtainBlocks(p, card, q))
              .map((q) => q.seat);
            if (seats.length) add({ ...base, targetSeats: seats });
            break;
          }
          case "Steal": {
            const seats = others.filter((q) => this.allZoneCards(q).length
              && !this.hasSkill(q, "Modesty")
              && !this.ironCurtainBlocks(p, card, q)
              && (this.hasSkill(p, "Wizardry") || this.distance(p.seat, q.seat) <= 1))
              .map((q) => q.seat);
            if (seats.length) add({ ...base, targetSeats: seats });
            break;
          }
          case "Borrowed Sword": {
            // Q9: the victim may be the caster, so only the holder is
            // excluded as a victim. Both targets are chosen before
            // the card is played: first a general holding a weapon,
            // then a general in that holder's range. Cancel before
            // Confirm returns the card to hand, so there is no
            // limbo where the card is spent and the victim unwanted.
            // Bots still answer with the holder only and choose the
            // victim at resolution, as before.
            const secondTargetSeatsByHolder = {};
            const seats = [];
            for (const q of others) {
              if (!q.equipment.weapon) continue;
              if (this.ironCurtainBlocks(p, card, q)) continue;
              const victims = this.alivePlayers()
                .filter((v) => v.seat !== q.seat
                  && this.canAttack(q.seat, v.seat))
                .map((v) => v.seat);
              if (victims.length) {
                seats.push(q.seat);
                secondTargetSeatsByHolder[q.seat] = victims;
              }
            }
            if (seats.length) {
              add({ ...base, targetSeats: seats, minTargets: 2,
                maxTargets: 2, secondTargetSeatsByHolder });
            }
            break;
          }
          case "Lightning":
            // Iron Curtain: Jia Xu cannot be targeted by a black
            // Spell, including his own black Lightning.
            if (!p.judgement.some((c) => this.delayedName(c) === "Lightning")
              && !this.ironCurtainBlocks(p, card, p)) add(base);
            break;
          case "Acedia": {
            const seats = others.filter((q) => !this.hasSkill(q, "Modesty")
              && !this.ironCurtainBlocks(p, card, q)
              && !q.judgement.some((c) => this.delayedName(c) === "Acedia")).map((q) => q.seat);
            if (seats.length) add({ ...base, targetSeats: seats });
            break;
          }
          case "Barbarian Invasion": case "Raining Arrows":
          case "Peach Garden": case "Bumper Harvest":
          case "Something from Nothing":
            add(base);
            break;
          default:
            if (card.type === "Equipment" && asName === card.name) add(base);
            break;
        }
      }
    }

    const handUids = p.hand.map((c) => c.uid);
    const handOrEquipUids = this.handOrEquipCards(p).map((c) => c.uid);
    if (p.equipment.weapon && p.equipment.weapon.name === "Serpent Spear"
      && p.hand.length >= 2 && !attackLimited && attackTargets.length) {
      add({ label: "Serpent Spear: 2 cards as Attack", skillName: "Serpent Spear",
        asName: "Attack", targetSeats: attackTargets, needsCards: 2,
        minTargets: 1,
        maxTargets: 1 + (justiceOn && p.flags.justiceWin ? 1 : 0),
        cardUids: handUids, cardPool: "hand", selectCardsFirst: true,
        hint: "Select 2 hand cards, then choose a target, then Confirm." });
    }
    if (this.hasSkill(p, "Benevolence") && p.hand.length && others.length) {
      add({ label: "Benevolence", skillName: "Benevolence",
        targetSeats: others.map((q) => q.seat),
        minCards: 1, maxCards: p.hand.length,
        cardUids: handUids, cardPool: "hand", selectCardsFirst: true,
        hint: "Select one or more hand cards, then choose one player to gift them to, then Confirm." });
    }
    if (this.hasSkill(p, "Equilibrium") && !p.flags.equilibriumUsed
      && (p.hand.length || this.equipCards(p).length)) {
      add({ label: "Equilibrium", skillName: "Equilibrium",
        minCards: 1, maxCards: handOrEquipUids.length,
        cardUids: handOrEquipUids, cardPool: "handOrEquipment",
        selectCardsFirst: true,
        hint: "Select one or more cards from hand or Equipment Zone, then Confirm to discard them and draw the same number." });
    }
    if (this.hasSkill(p, "Self Sacrifice")) {
      add({ label: "Self Sacrifice", skillName: "Self Sacrifice",
        hint: "Confirm to lose 1 HP and draw 2 cards." });
    }
    if (this.hasSkill(p, "Prodigal Healer") && !p.flags.prodigalUsed && p.hand.length) {
      const seats = this.alivePlayers().filter((q) => q.hp < q.maxHp)
        .map((q) => q.seat);
      if (seats.length) {
        add({ label: "Prodigal Healer", skillName: "Prodigal Healer",
          targetSeats: seats, needsCards: 1,
          cardUids: handUids, cardPool: "hand", selectCardsFirst: true,
          hint: "Select a hand card to discard, then choose an injured player to heal, then Confirm." });
      }
    }
    if (this.hasSkill(p, "Betrothment") && !p.flags.betrothmentUsed
      && p.hand.length >= 2) {
      const seats = others.filter((q) => q.gender === "Male" && q.hp < q.maxHp)
        .map((q) => q.seat);
      if (seats.length) {
        add({ label: "Betrothment", skillName: "Betrothment",
          targetSeats: seats, needsCards: 2,
          cardUids: handUids, cardPool: "hand", selectCardsFirst: true,
          hint: "Select 2 hand cards to discard, then choose an injured male player. You both heal 1 HP." });
      }
    }
    // Lust discards a card, with no hand restriction in docs/GENERALS.md,
    // unlike Betrothment and Prodigal Healer. The cost pool is hand
    // or Equipment Zone.
    if (this.hasSkill(p, "Lust") && p.general && p.general.name === "Diao Chan" && !p.flags.lustUsed
      && handOrEquipUids.length) {
      const seats = this.alivePlayers().filter((q) => q.gender === "Male"
        && !(this.hasSkill(q, "Empty Fortress Stratagem") && q.hand.length === 0))
        .map((q) => q.seat);
      if (seats.length >= 2) {
        add({ label: "Lust", skillName: "Lust", targetSeats: seats,
          minTargets: 2, maxTargets: 2, needsCards: 1,
          cardUids: handOrEquipUids, cardPool: "handOrEquipment",
          selectCardsFirst: true,
          hint: "Select a card to discard, then choose 2 male targets in order. First initiates the Duel, second plays Attack first." });
      }
    }
    if (this.hasSkill(p, "Sowing Distrust") && !p.flags.sowingUsed && p.hand.length) {
      add({ label: "Sowing Distrust", skillName: "Sowing Distrust",
        targetSeats: others.map((q) => q.seat),
        hint: "Choose a target. They choose a suit, then take and reveal a random card from your hand." });
    }
    // ---- Strategem of Warfare play-phase skills ----
    const assaultTargets = others
      .filter((q) => this.inAttackRange(p.seat, q.seat))
      .map((q) => q.seat);
    if (this.hasSkill(p, "Assault") && p.general
      && p.general.name === "Dian Wei" && !p.flags.dianWeiAssaultUsed
      && assaultTargets.length) {
      add({ label: "Assault", skillName: "Assault",
        targetSeats: assaultTargets,
        hint: "Lose 1 HP or discard a weapon card to deal 1 damage to a player in your Attack Range." });
    }
    if (this.hasSkill(p, "Tiger against Wolf")
      && !p.flags.tigerWolfUsed && p.hand.length) {
      const seats = others.filter((q) => q.hp > p.hp && q.hand.length)
        .map((q) => q.seat);
      if (seats.length) {
        add({ label: "Tiger against Wolf", skillName: "Tiger against Wolf",
          targetSeats: seats,
          hint: "Points Duel a player with more HP than you. Winning makes them damage a player you choose in their range; otherwise they damage you." });
      }
    }
    if (this.hasSkill(p, "Justice of Heaven")
      && !p.flags.justiceUsed && p.hand.length) {
      const seats = others.filter((q) => q.hand.length).map((q) => q.seat);
      if (seats.length) {
        add({ label: "Justice of Heaven", skillName: "Justice of Heaven",
          targetSeats: seats,
          hint: "Points Duel another player. Winning grants an extra Attack, unlimited range, and an extra target per Attack this turn. Losing bars Attack this turn." });
      }
    }
    if (this.hasSkill(p, "Provocation") && !p.flags.provocationUsed) {
      const seats = others.filter((q) => this.canAttack(q.seat, p.seat))
        .map((q) => q.seat);
      if (seats.length) {
        add({ label: "Provocation", skillName: "Provocation",
          targetSeats: seats,
          hint: "Choose a player who has you in Attack Range. Unless they Attack you, you discard one of their cards." });
      }
    }
    if (this.hasSkill(p, "Total Chaos")
      && !this.hasUsedLimited(p, "Total Chaos") && others.length) {
      add({ label: "Total Chaos", skillName: "Total Chaos",
        hint: "Limited. Every other player must Attack the nearest player or lose 1 HP." });
    }
    if (this.hasSkill(p, "Association") && !p.flags.associationUsed
      && others.length >= 2
      && others.some((a) => others.some((b) => b.seat !== a.seat
        && Math.abs(a.hand.length - b.hand.length) <= p.hand.length))) {
      add({ label: "Association", skillName: "Association",
        targetSeats: others.map((q) => q.seat),
        minTargets: 2, maxTargets: 2,
        minCards: 0, maxCards: p.hand.length,
        cardUids: handUids, cardPool: "hand", selectCardsFirst: true,
        hint: "Choose two other players and discard cards equal to the difference in their hand counts to exchange their hands." });
    }
    if (this.hasSkill(p, "Blunt Advice")) {
      const equipHand = p.hand.filter((c) => c.type === "Equipment");
      if (equipHand.length && others.length) {
        add({ label: "Blunt Advice", skillName: "Blunt Advice",
          targetSeats: others.map((q) => q.seat), needsCards: 1,
          cardUids: equipHand.map((c) => c.uid), cardPool: "hand",
          selectCardsFirst: true,
          hint: "Place an Equipment card from your hand into another player's Equipment Zone, then draw a card." });
      }
    }
    if (this.hasSkill(p, "Random Attack") && p.hand.length >= 2) {
      const bySuit = {};
      for (const c of p.hand) bySuit[c.suit] = (bySuit[c.suit] || 0) + 1;
      if (Object.values(bySuit).some((n) => n >= 2)) {
        add({ label: "Random Attack", skillName: "Random Attack",
          needsCards: 2, cardUids: handUids, cardPool: "hand",
          selectCardsFirst: true,
          hint: "Use two hand cards of the same suit as Raining Arrows." });
      }
    }
    if (this.hasSkill(p, "Raid") && this.markerCount(p, "Farmland") > 0) {
      const raidMarkers = this.markersOf(p, "Farmland");
      const raidCard = raidMarkers[raidMarkers.length - 1];
      const seats = others.filter((q) => this.allZoneCards(q).length
        && !this.hasSkill(q, "Modesty")
        && !this.ironCurtainBlocks(p, raidCard, q)
        && this.distance(p.seat, q.seat) <= 1).map((q) => q.seat);
      if (seats.length) {
        add({ label: "Raid", skillName: "Raid", targetSeats: seats,
          hint: "Select a target and Confirm. Your last Farmland marker is used as Steal automatically." });
      }
    }
    // Yellow Sky (Zhang Jiao Monarch): other Qun players may hand him
    // a Dodge or Lightning once per their Play Phase.
    const monarch = this.monarch();
    if (monarch && monarch.alive && monarch.seat !== p.seat
      && p.kingdom === "Qun" && monarch.role === "Monarch"
      && this.hasSkill(monarch, "Yellow Sky")
      && !p.flags.yellowSkyUsed) {
      const gift = p.hand.filter((c) =>
        c.name === "Dodge" || c.name === "Lightning");
      if (gift.length) {
        add({ label: "Yellow Sky", skillName: "Yellow Sky",
          targetSeats: [monarch.seat], needsCards: 1,
          cardUids: gift.map((c) => c.uid), cardPool: "hand",
          selectCardsFirst: true,
          hint: `Give a Dodge or Lightning to ${monarch.name} (Yellow Sky).` });
      }
    }
    // Hegemony (Sun Ce Monarch): other Wu players may Points Duel him
    // once per their Play Phase.
    if (monarch && monarch.alive && monarch.seat !== p.seat
      && p.kingdom === "Wu" && monarch.role === "Monarch"
      && this.hasSkill(monarch, "Hegemony")
      && !p.flags.hegemonyUsed && p.hand.length && monarch.hand.length) {
      add({ label: "Hegemony", skillName: "Hegemony",
        targetSeats: [monarch.seat],
        hint: `Points Duel ${monarch.name} (Hegemony). If he wins or draws, he may obtain both cards.` });
    }
    if (this.hasSkill(p, "Bewilder") && p.hand.length) {
      const names = this.bewilderLegalNames(p);
      add({ label: "Bewilder", skillName: "Bewilder",
        needsCards: 1, cardUids: handUids, cardPool: "hand",
        selectCardsFirst: true, bewilderNames: names,
        hint: "Select a hand card, then declare a Basic or non-delayed Spell name. Others may doubt it." });
    }
    return actions;
  }

  // Preselected cost cards from the playAction answer, or a
  // chooseCards fallback. pool is "hand" by default, or
  // "handOrEquipment" for costs with no hand restriction, such as
  // Lust. Discarding is the caller job, so equipment costs can go
  // through loseEquipment and trigger Daredevil where relevant.
  async costCards(p, cardUids, n, title, pool = "hand", skillName = null) {
    const cards = pool === "handOrEquipment"
      ? this.handOrEquipCards(p) : [...p.hand];
    const valid = (cardUids || [])
      .map((uid) => cards.find((c) => c.uid === uid)).filter(Boolean);
    const unique = [...new Map(valid.map((c) => [c.uid, c])).values()];
    if (unique.length === n) return unique;
    return this.chooseCards(p, title, cards, n, n, pool, { skillName });
  }
  discardCostCards(p, cards, reason = null) {
    const entries = [];
    for (const card of cards) {
      const slot = this.slotOf(p, card);
      if (slot) {
        entries.push({ card, zone: "equipment" });
        this.loseEquipment(p, slot, "discard");
      } else if (p.hand.some((c) => c.uid === card.uid)) {
        entries.push({ card, zone: "hand" });
        this.discardFromHand(p, [card], "suppress");
      }
    }
    if (entries.length) {
      this.emitDiscardCost(p, entries.map((e) => e.card), reason,
        entries.map((e) => e.zone));
    }
  }

  async playPhase(p) {
    let guard = 0;
    while (p.alive && !this.winner && guard++ < 80) {
      const actions = this.legalActions(p);
      if (this.humanControlled(p)) {
        const answer = await this.askHuman(p, {
          kind: "playAction", seat: p.seat, actions,
        });
        if (answer.endTurn) break;
        const action = actions.find((a) => a.id === answer.actionId);
        if (!action) continue;
        let targets;
        if (action.secondTargetSeatsByHolder) {
          // Borrowed Sword: holder first, victim second. The victim
          // need not be a legal holder, and may be the caster, so
          // the pair validates against the dependent map instead
          // of the flat target list.
          const [holderSeat, victimSeat] = answer.targets || [];
          const victims = action.secondTargetSeatsByHolder[holderSeat]
            || [];
          targets = victims.includes(victimSeat)
            ? [holderSeat, victimSeat] : [];
          if (!targets.length) continue;
        } else {
          targets = (answer.targets || [])
            .filter((seat) => (action.targetSeats || []).includes(seat));
          targets = [...new Set(targets)]
            .slice(0, action.maxTargets || 0);
          if (targets.length < (action.minTargets || 0)) {
            targets = (action.targetSeats || [])
              .slice(0, action.minTargets);
          }
        }
        await this.executeAction(p, action, targets, answer.cardUids || []);
        await this.processFarmQueue();
      } else {
        const choice = ai.choosePlay(this, p, actions);
        if (choice.endTurn || !choice.action) break;
        await this.executeAction(p, choice.action, choice.targets || [],
          choice.cardUids || []);
        await this.processFarmQueue();
        await this.pause(650);
      }
    }
  }

  async executeAction(p, action, targets, cardUids) {
    // Conversion card actions carry skillName for the UI toggle but
    // also carry cardUid. Only cardless skill actions route here.
    if (action.skillName && !action.cardUid) {
      await this.executeSkillAction(p, action, targets, cardUids);
      return;
    }
    const card = this.findHandOrEquip(p, action.cardUid);
    if (!card) return;
    // A stale or synthetic plain Attack action on a printed
    // elemental card must never strip the element.
    const asName = action.asName === "Attack" && isAttackName(card.name)
      ? card.name : (action.asName || card.name);
    this.removeHandOrEquip(p, card);
    this.lastPlayed = { card, bySeat: p.seat };
    const targetNames = targets.map((seat) => this.players[seat].name).join(", ");
    const via = this.conversionSkill(p, card, asName);
    const viaEvent = via ? this.emitSkillUse(p, via,
      { targetSeats: targets.length ? targets : null, log: false }) : null;
    this.log(asName === card.name
      ? `${p.name} plays ${cardLabel(card)}${targetNames ? ` on ${targetNames}` : ""}.`
      : `${p.name} plays ${cardLabel(card)} as ${asName}${targetNames ? ` on ${targetNames}` : ""}${via ? ` (${via})` : ""}.`,
      viaEvent ? { skillEventId: viaEvent.eventId } : {});
    this.emit();

    if (isAttackName(asName)) {
      this.addStat(p, "attacksPlayed");
      p.attackedThisTurn = true;
      p.flags.usedAttackThisTurn = true;
      p.flags.attackCount = (p.flags.attackCount || 0) + 1;
      const cause = { cards: [card], taken: false };
      const damageBonus = this.attackDamageBonus(p);
      // Wine is spent on this Attack, dodged or not, multi-target or
      // not. The bonus rides in damageBonus for every target.
      p.flags.wineBuff = 0;
      const element = asName === "Fire Attack" ? "fire"
        : asName === "Thunder Attack" ? "thunder" : null;
      // Q15: multi-target Attacks (Sky Piercing Halberd) resolve in
      // seating order counterclockwise from the source, whatever
      // order the targets were chosen in. The shared cause record
      // means Treachery taking the card blocks later cause-card
      // pickup and the card is never discarded a second time.
      const ordered = [...targets].sort((a, b) =>
        ((a - p.seat + this.players.length) % this.players.length)
        - ((b - p.seat + this.players.length) % this.players.length));
      const attackStat = { landedCounted: false };
      for (const seat of ordered) {
        const target = this.players[seat];
        if (!target.alive || this.winner) continue;
        await this.resolveAttack(p, target, [card],
          { cause, attackStat, damageBonus, element, attackName: asName });
      }
      this.discardCause(cause);
      await this.processFarmQueue();
      return;
    }
    if (asName === "Peach") {
      this.discardCard(card);
      await this.heal(p, 1, p);
      return;
    }
    if (asName === "Wine") {
      this.discardCard(card);
      p.flags.wineUsed = true;
      p.flags.wineBuff = (p.flags.wineBuff || 0) + 1;
      this.log(`${p.name} drinks Wine. The next Attack this turn deals +1 damage.`);
      this.emit();
      return;
    }
    if (asName === "Reforge"
      || (asName === "Iron Chains" && !(targets || []).length)) {
      // Zero targets is Reforge. It bypasses resolveSpell, so no
      // Negation window and no Cultivation draw, exactly as the
      // old separate Reforge action behaved.
      this.reforge(p, card);
      return;
    }
    if (card.type === "Equipment" && asName === card.name) {
      this.equipCard(p, card);
      return;
    }
    await this.resolveSpell(p, card, asName, targets);
  }

  async resolveSpell(p, card, asName, targets, opts = {}) {
    const cause = { cards: [card], taken: false };
    // Iron Curtain central check: every targeted Spell reads
    // the physical card suit here, so Bewilder declared Spells
    // and Raid Farmland-as-Steal cannot bypass it through a
    // side path. Multi-target Spells check per target below.
    // Self Spells (Something from Nothing, Lightning) are not
    // targeted at another player and stay usable.
    const singleTargetSpells = ["Duel", "Burning Bridges", "Steal",
      "Borrowed Sword", "Flame Tactic", "Acedia", "Starvation"];
    if (singleTargetSpells.includes(asName) && targets.length) {
      const target = this.players[targets[0]];
      if (target && target.seat !== p.seat
        && this.ironCurtainBlocks(p, card, target)) {
        this.emitSkillUse(target, "Iron Curtain", { targetSeat: p.seat });
        this.log(`${target.name} cannot be targeted by the black ${asName} (Iron Curtain).`);
        this.discardCause(cause);
        return;
      }
    }
    const finish = async () => {
      this.discardCause(cause);
    };
    // Q28: Cultivation applies to normal Spells only, and triggers when
    // using the Spell, after target selection and before resolution.
    // Delayed Spells (Lightning, Acedia) never trigger it.
    if (asName !== "Lightning" && asName !== "Acedia" && asName !== "Starvation") {
      await this.cultivationDraw(p);
    }
    switch (asName) {
      case "Duel": {
        const target = this.players[targets[0]];
        ai.observe(this, p.seat, target.seat, "hostile", 0.9);
        const negated = await this.negationWindow("Duel", target.seat, p.seat, { spellCard: card });
        if (!negated && target.alive) {
          await this.resolveDuel(target, p, { cause, cardName: "Duel",
            red: this.isRedFor(p, card), initiator: p });
        }
        await finish();
        break;
      }
      case "Burning Bridges": case "Steal": {
        const target = this.players[targets[0]];
        const negated = await this.negationWindow(asName, target.seat, p.seat, { spellCard: card });
        if (!negated && target.alive && this.allZoneCards(target).length) {
          await this.takeCardFrom(p, target,
            asName === "Steal" ? "steal" : "discard",
            `${asName}: choose a card from ${target.name}`);
        }
        await finish();
        break;
      }
      case "Barbarian Invasion": case "Raining Arrows": {
        const need = asName === "Barbarian Invasion" ? "Attack" : "Dodge";
        const order = this.orderFrom(this.nextAliveSeat(p.seat))
          .filter((q) => q.seat !== p.seat);
        const skipState = new Set();
        // Culprit (Meng Huo): immune, and counts as the damage source
        // when others play Barbarian Invasion.
        const culprit = asName === "Barbarian Invasion"
          ? this.players.find((q) => q.alive && q.seat !== p.seat
            && this.hasSkill(q, "Culprit")) : null;
        const damageSource = culprit || p;
        if (culprit) {
          this.emitSkillUse(culprit, "Culprit",
            { targetSeat: p.seat, log: false });
          this.log(`${culprit.name} counts as the damage source for Barbarian Invasion (Culprit).`);
        }
        // Fan arrows to every target at declaration, before the
        // per-target Negation windows and responses. Random
        // Attack already drew this one fan while its two cost
        // cards travelled to the table, so it suppresses the
        // second declaration fan here.
        if (!opts.arrowsAlreadyShown) this.emitStructured({ type: "areaSpellArrows",
          spellName: asName, seat: p.seat, sourceSeat: p.seat,
          targetSeats: order.map((q) => q.seat),
          card, cardUid: card && card.uid,
          arrows: order.map((q) => ({ fromSeat: p.seat,
            toSeat: q.seat, kind: "spell", spellName: asName })) });
        for (const target of order) {
          if (this.winner || !target.alive) continue;
          if (this.ironCurtainBlocks(p, card, target)) {
            this.emitSkillUse(target, "Iron Curtain", { targetSeat: p.seat });
            this.log(`${target.name} is unaffected by the black ${asName} (Iron Curtain).`);
            continue;
          }
          if (asName === "Barbarian Invasion"
            && (this.hasSkill(target, "Giant Elephant")
              || this.hasSkill(target, "Culprit"))) {
            this.emitSkillUse(target,
              this.hasSkill(target, "Giant Elephant")
                ? "Giant Elephant" : "Culprit",
              { targetSeat: p.seat });
            this.log(`${target.name} is unaffected by Barbarian Invasion (${this.hasSkill(target, "Giant Elephant") ? "Giant Elephant" : "Culprit"}).`);
            continue;
          }
          if (target.equipment.armor
            && target.equipment.armor.name === "Rattan Armor") {
            this.log(`${target.name} is unaffected by ${asName} (Rattan Armor).`);
            continue;
          }
          const negated = await this.negationWindow(asName, target.seat, p.seat,
            { multiTarget: true, skipState, spellCard: card });
          if (negated) continue;
          const response = await this.requestResponse(target, need, 1, {
            sourceSeat: damageSource.seat, cardName: asName,
            targetSeat: target.seat, damage: 1,
          });
          if (!response.success && target.alive) {
            await this.dealDamage(target, 1, damageSource,
              { cause, cardName: asName });
          }
        }
        // Giant Elephant (Zhu Rong): takes others Barbarian Invasion
        // card after it resolves.
        if (asName === "Barbarian Invasion" && !cause.taken) {
          const zhu = this.players.find((q) => q.alive
            && q.seat !== p.seat && this.hasSkill(q, "Giant Elephant"));
          const claimed = zhu ? this.claimCauseCards(cause, zhu) : [];
          if (zhu && claimed.length) {
            this.emitSkillUse(zhu, "Giant Elephant",
              { targetSeat: p.seat });
            this.log(`${zhu.name} takes the Barbarian Invasion card (Giant Elephant).`);
            this.emitCardTaken({
              skill: "Giant Elephant", fromSeat: p.seat, toSeat: zhu.seat,
              card, cards: [card], zone: "center", faceDown: false,
            });
          }
        }
        await finish();
        break;
      }
      case "Peach Garden": {
        const skipState = new Set();
        for (const target of this.orderFrom(p.seat)) {
          if (this.winner || !target.alive) continue;
          if (this.ironCurtainBlocks(p, card, target)) {
            this.emitSkillUse(target, "Iron Curtain", { targetSeat: p.seat });
            this.log(`${target.name} is unaffected by the black Peach Garden (Iron Curtain).`);
            continue;
          }
          const negated = await this.negationWindow(asName, target.seat, p.seat,
            { multiTarget: true, skipState, spellCard: card });
          if (!negated && target.alive) await this.heal(target, 1, p);
        }
        await finish();
        break;
      }
      case "Bumper Harvest": {
        const revealedAll = [];
        const count = this.alivePlayers().length;
        for (let i = 0; i < count; i++) {
          this.ensureDeck();
          if (!this.deck.length) break;
          revealedAll.push(this.deck.pop());
        }
        const remaining = [...revealedAll];
        const choosers = this.orderFrom(p.seat);
        this.bumperHarvest = {
          active: true, ended: false, sourceSeat: p.seat,
          revealedCards: [...revealedAll], remainingCards: remaining,
          chooserSeats: choosers.map((q) => q.seat),
          currentChooserSeat: null, picks: [], discardedCards: [],
        };
        this.log(`Bumper Harvest reveals ${revealedAll.map(cardLabel).join(", ")}.`);
        this.emitBumperHarvest("bumperHarvestStart", {
          text: `Bumper Harvest reveals ${revealedAll.map(cardLabel).join(", ")}.`,
        });
        await this.pause(400);
        const skipState = new Set();
        // Picking Negation from the revealed cards reopens later
        // windows for that player in this same resolution, even
        // after an earlier Skip Negation or the auto-skip setting
        // for the caster. Windows read the current hand each time.
        const forcePromptSeats = new Set();
        for (let chooserIndex = 0; chooserIndex < choosers.length; chooserIndex++) {
          const target = choosers[chooserIndex];
          if (this.winner || !target.alive || !remaining.length) {
            this.bumperHarvest.currentChooserSeat = null;
            this.emitBumperHarvest("bumperHarvestSkip", {
              chooserSeat: target.seat, chooserIndex,
              reason: this.winner ? "gameOver"
                : !target.alive ? "eliminated" : "noCardsLeft",
              text: `${target.name} does not pick a card (Bumper Harvest).`,
            });
            continue;
          }
          if (this.ironCurtainBlocks(p, card, target)) {
            this.emitSkillUse(target, "Iron Curtain",
              { targetSeat: p.seat, log: false });
            this.log(`${target.name} does not pick a card (Iron Curtain).`);
            this.bumperHarvest.currentChooserSeat = null;
            this.emitBumperHarvest("bumperHarvestSkip", {
              chooserSeat: target.seat, chooserIndex,
              reason: "ironCurtain",
              text: `${target.name} does not pick a card (Iron Curtain).`,
            });
            continue;
          }
          const negated = await this.negationWindow(asName, target.seat, p.seat,
            { multiTarget: true, skipState, forcePromptSeats, spellCard: card });
          if (negated) {
            this.bumperHarvest.currentChooserSeat = null;
            this.emitBumperHarvest("bumperHarvestSkip", {
              chooserSeat: target.seat, chooserIndex, reason: "negated",
              text: `${target.name} does not pick a card. Bumper Harvest is negated for ${target.name}.`,
            });
            continue;
          }
          this.bumperHarvest.currentChooserSeat = target.seat;
          this.emitBumperHarvest("bumperHarvestAsk", {
            chooserSeat: target.seat, chooserIndex,
            text: `${target.name} chooses a card (Bumper Harvest).`,
          });
          let picked;
          let autoPick = false;
          if (this.humanControlled(target) && remaining.length === 1) {
            // Last card standing: it goes to the human with no
            // pick prompt. The Negation window above still ran.
            picked = remaining[0];
            autoPick = true;
          } else if (this.humanControlled(target)) {
            const options = remaining.map((c) => ({
              id: c.uid, label: cardLabel(c), cardUid: c.uid, card: c,
            }));
            const id = await this.chooseOption(target,
              "Pick a card (Bumper Harvest)", options, options[0].id,
              { skillName: "Bumper Harvest", targetSeat: target.seat,
                extra: {
                  chooserSeat: target.seat, chooserIndex,
                  revealedCards: [...revealedAll],
                  remainingCards: [...remaining],
                  picks: this.bumperHarvest.picks.map((pick) => ({ ...pick })),
                } });
            picked = remaining.find((c) => c.uid === id) || remaining[0];
          } else {
            // Hold the green border on the bot chooser before the
            // pick lands, then again on the result.
            await this.pause(400);
            picked = ai.chooseBumperCard(this, target, remaining);
          }
          remaining.splice(remaining.indexOf(picked), 1);
          target.hand.push(picked);
          if (picked.name === "Negation") {
            skipState.delete(target.seat);
            forcePromptSeats.add(target.seat);
          }
          this.bumperHarvest.picks.push({
            seat: target.seat, cardUid: picked.uid, card: picked,
            auto: autoPick,
          });
          this.log(autoPick
            ? `${target.name} takes the last card, ${cardLabel(picked)} (Bumper Harvest).`
            : `${target.name} picks ${cardLabel(picked)} (Bumper Harvest).`);
          this.emitBumperHarvest("bumperHarvestPick", {
            chooserSeat: target.seat, chooserIndex, auto: autoPick,
            pickedCard: picked, cardUid: picked.uid,
            text: `${target.name} picks ${cardLabel(picked)} (Bumper Harvest).`,
          });
          await this.pause(400);
        }
        this.bumperHarvest.discardedCards = [...remaining];
        for (const card of remaining) this.discardCard(card);
        this.bumperHarvest.active = false;
        this.bumperHarvest.ended = true;
        this.bumperHarvest.currentChooserSeat = null;
        this.emitBumperHarvest("bumperHarvestEnd", {
          discardedCards: [...remaining],
          text: "Bumper Harvest ends.",
        });
        await finish();
        break;
      }
      case "Something from Nothing": {
        const negated = await this.negationWindow(asName, p.seat, p.seat, { spellCard: card });
        if (!negated && p.alive) this.drawCards(p, 2);
        await finish();
        break;
      }
      case "Borrowed Sword": {
        const holder = this.players[targets[0]];
        const negated = await this.negationWindow(asName, holder.seat, p.seat, { spellCard: card });
        if (!negated && holder.alive && holder.equipment.weapon) {
          const victims = this.alivePlayers().filter((v) =>
            v.seat !== holder.seat && this.canAttack(holder.seat, v.seat))
            .map((v) => v.seat);
          if (victims.length) {
            // The human chose holder and victim together before
            // playing the card. Bots arrive with the holder only
            // and choose the victim here, as before. A preselected
            // victim who is no longer legal falls back to a choice.
            const victimSeat = victims.includes(targets[1])
              ? targets[1]
              : await this.chooseTarget(p,
                `Whom must ${holder.name} Attack (Borrowed Sword)?`,
                victims, "borrowedVictim");
            const victim = this.players[victimSeat];
            this.log(`${p.name} plays Borrowed Sword on ${holder.name} to attack ${victim.name}.`);
            this.emitStructured({ type: "forcedAttackStart",
              skillName: "Borrowed Sword", cardName: "Borrowed Sword",
              attackerSeat: holder.seat, seat: holder.seat,
              sourceSeat: p.seat, victimSeat,
              victimSeats: [victimSeat], nearestSeats: null,
              decline: { type: "giveWeapon", toSeat: p.seat,
                cardUid: holder.equipment.weapon.uid,
                label: `Decline and give your weapon to ${p.name}` } });
            const response = await this.requestResponse(holder, "Attack", 1, {
              sourceSeat: p.seat, cardName: "Borrowed Sword",
              skillName: "Borrowed Sword",
              targetSeat: holder.seat, victimSeat,
              victimSeats: [victimSeat], attackerSeat: holder.seat,
              forcedAttack: true, attackUse: true,
              decline: { type: "giveWeapon", toSeat: p.seat,
                cardUid: holder.equipment.weapon.uid,
                label: `Decline and give your weapon to ${p.name}` },
              damage: 1, allowFeatheredFan: true,
              promptText: `${p.name} plays Borrowed Sword on you to attack ${victim.name}. Select an Attack and Confirm, or decline and give your weapon to ${p.name}.`,
            });
            this.emitStructured({ type: "forcedAttackEnd",
              skillName: "Borrowed Sword", cardName: "Borrowed Sword",
              attackerSeat: holder.seat, seat: holder.seat,
              sourceSeat: p.seat, victimSeat,
              outcome: response.success ? "attack" : "decline",
              cards: response.played.filter(Boolean),
              cardUids: response.played.filter(Boolean)
                .map((c) => c.uid) });
            if (response.success) {
              const cards = response.played.filter(Boolean);
              for (const c of cards) {
                const idx = this.discardPile.findIndex((x) => x.uid === c.uid);
                if (idx >= 0) this.discardPile.splice(idx, 1);
              }
              await this.resolveAttack(holder, victim, cards,
                { damageBonus: 0, attackName: response.attackName,
                  element: response.element });
            } else if (holder.equipment.weapon) {
              const weapon = holder.equipment.weapon;
              // The chained arrow lands before the weapon moves.
              await this.gate({ dwell: false });
              this.loseEquipment(holder, "weapon", p);
              this.log(`${holder.name} refuses and gives ${cardLabel(weapon)} to ${p.name}.`);
              this.emitCardTaken({
                skill: "Borrowed Sword", fromSeat: holder.seat,
                toSeat: p.seat, card: weapon, cards: [weapon],
                zone: "equipment", faceDown: false,
              });
              ai.observe(this, p.seat, holder.seat, "hostile", 0.7);
            }
          }
        }
        await finish();
        break;
      }
      case "Iron Chains": {
        // Up to two targets including the caster, resolving in seating
        // order counterclockwise from the initiator. Negation applies
        // per target. Reforge is a separate action, never both.
        const ordered = [...new Set(targets)].sort((a, b) =>
          ((a - p.seat + this.players.length) % this.players.length)
          - ((b - p.seat + this.players.length) % this.players.length));
        const skipState = new Set();
        for (const seat of ordered) {
          const target = this.players[seat];
          if (!target || !target.alive || this.winner) continue;
          ai.observe(this, p.seat, target.seat,
            target.chained ? "helpful" : "hostile", 0.5);
          if (this.ironCurtainBlocks(p, card, target)) {
            this.emitSkillUse(target, "Iron Curtain", { targetSeat: p.seat });
            this.log(`${target.name} cannot be targeted by the black Iron Chains (Iron Curtain).`);
            continue;
          }
          const negated = await this.negationWindow("Iron Chains",
            target.seat, p.seat, { multiTarget: ordered.length > 1, skipState, spellCard: card });
          if (!negated && target.alive) {
            this.setChained(target, !target.chained, "Iron Chains");
          }
          await this.pause(300);
        }
        await finish();
        break;
      }
      case "Flame Tactic": {
        const target = this.players[targets[0]];
        ai.observe(this, p.seat, target.seat, "hostile", 0.8);
        const negated = await this.negationWindow("Flame Tactic",
          target.seat, p.seat, { spellCard: card });
        // Sequence for the UI: reveal (the revealed card never
        // leaves the target hand), then the matching-suit cost
        // discard, then fire damage through onDamage with
        // element "fire", then flameTacticResolved. The spell
        // card itself discards after the resolved event.
        let outcome = negated ? "negated" : "noTargetHand";
        let revealed = null;
        let costCard = null;
        if (!negated && target.alive && target.hand.length) {
          outcome = "noMatchingSuit";
          if (this.humanControlled(target)) {
            const chosen = await this.chooseCards(target,
              `Reveal a hand card (Flame Tactic from ${p.name})`,
              [...target.hand], 1, 1, "hand",
              { skillName: "Flame Tactic", targetSeat: p.seat });
            revealed = chosen[0] || target.hand[0];
          } else {
            revealed = (ai.chooseFlameTacticReveal
              ? ai.chooseFlameTacticReveal(this, target, p)
              : ai.cheapestCards(this, target, target.hand, 1)[0])
              || target.hand[0];
            await this.pause(350);
          }
          this.publicReveal = { card: revealed, bySeat: target.seat,
            fromSeat: p.seat };
          // Rosy Cheeks locks Xiao Qiao spades as hearts on both
          // sides of Flame Tactic: a revealed spade counts as
          // heart, so the caster must discard a heart, and Xiao
          // Qiao casting can never match a spade reveal because
          // her own spades are hearts.
          const revealedSuit = this.effectiveSuit(target, revealed);
          this.emitStructured({ type: "flameTacticReveal",
            casterSeat: p.seat, sourceSeat: p.seat,
            targetSeat: target.seat, spellCard: card,
            spellCardUid: card.uid,
            revealedCard: revealed, card: revealed,
            cardUid: revealed.uid, suit: revealedSuit,
            printedSuit: revealed.suit,
            destination: `hand:${target.seat}`,
            handCounts: this.handCounts() });
          this.log(revealedSuit !== revealed.suit
            ? `${target.name} reveals ${cardLabel(revealed)}, which counts as ${revealedSuit} (Flame Tactic, Rosy Cheeks).`
            : `${target.name} reveals ${cardLabel(revealed)} (Flame Tactic).`);
          this.emit();
          await this.pause(400);
          const matching = p.hand.filter((c) =>
            this.effectiveSuit(p, c) === revealedSuit);
          if (matching.length && target.alive && !this.winner) {
            outcome = "declined";
            let cost = null;
            if (this.humanControlled(p)) {
              const chosen = await this.optionalChooseCards(p,
                "Flame Tactic",
                `Discard a ${revealedSuit} card to deal 1 fire damage to ${target.name} (Flame Tactic). Select a card, Confirm, or Decline.`,
                matching, 1, 1, "hand",
                { targetSeat: target.seat },
                { targetSeat: target.seat,
                  revealedCardUid: revealed.uid, revealedSuit });
              cost = chosen ? chosen[0] || null : null;
            } else {
              cost = ai.decideFlameTacticCost(this, p, target, matching);
            }
            if (cost) {
              costCard = cost;
              outcome = "damage";
              this.discardFromHand(p, [cost], "Flame Tactic");
              this.emitStructured({ type: "flameTacticCost",
                casterSeat: p.seat, sourceSeat: p.seat,
                targetSeat: target.seat, spellCard: card,
                spellCardUid: card.uid,
                revealedCard: revealed,
                revealedCardUid: revealed.uid, suit: revealedSuit,
                printedSuit: revealed.suit,
                costCard: cost, card: cost, cardUid: cost.uid,
                destination: "discard",
                handCounts: this.handCounts() });
              this.log(`${p.name} discards ${cardLabel(cost)} (Flame Tactic).`);
              await this.dealDamage(target, 1, p,
                { cause, cardName: "Flame Tactic", element: "fire" });
            }
          }
        }
        this.emitStructured({ type: "flameTacticResolved",
          casterSeat: p.seat, sourceSeat: p.seat,
          targetSeat: target.seat, spellCard: card,
          spellCardUid: card.uid, outcome, negated,
          revealedCard: revealed,
          revealedCardUid: revealed ? revealed.uid : null,
          revealedDestination: revealed ? `hand:${target.seat}` : null,
          costCard, costCardUid: costCard ? costCard.uid : null,
          element: outcome === "damage" ? "fire" : null,
          spellDestination: "discard",
          handCounts: this.handCounts() });
        await finish();
        break;
      }
      case "Starvation": {
        const target = this.players[targets[0]];
        card.asDelayed = "Starvation";
        target.judgement.push(card);
        this.log(`${p.name} places Starvation on ${target.name}.`);
        ai.observe(this, p.seat, target.seat, "hostile", 0.9);
        this.emit();
        break;
      }
      case "Lightning": {
        card.asDelayed = "Lightning";
        p.judgement.push(card);
        this.log(`${p.name} places Lightning in the judgement zone.`);
        this.emit();
        break;
      }
      case "Acedia": {
        const target = this.players[targets[0]];
        card.asDelayed = "Acedia";
        target.judgement.push(card);
        this.log(`${p.name} places Acedia on ${target.name}.`);
        ai.observe(this, p.seat, target.seat, "hostile", 0.9);
        this.emit();
        break;
      }
      default:
        await finish();
        break;
    }
  }

  async executeSkillAction(p, action, targets, cardUids) {
    const skill = action.skillName;
    // Broadcast first: the skill log and arrow land before any
    // popup or result. This covers Taishi Ci Justice of Heaven
    // (arrow to the duel target), Sowing Distrust (arrow before
    // the suit popup), Dian Wei Assault (arrow before damage),
    // Random Attack, Raid (tile to target), and the rest.
    // Skills with their own declaration sequence broadcast
    // there, once: Bewilder, Random Attack, and Raid. Serpent
    // Spear banners here but arrows with its stacked cards in
    // the log sequence, never twice.
    const ownSequence = ["Bewilder", "Random Attack", "Raid",
      "Association", "Blunt Advice", "Yellow Sky", "Hegemony",
      "Justice of Heaven", "Tiger against Wolf", "Total Chaos",
      "Sowing Distrust", "Assault"];
    if (!ownSequence.includes(skill)
        || (skill === "Assault"
          && !(p.general && p.general.name === "Dian Wei"))) {
      this.emitSkillUse(p, skill, {
        targetSeats: targets && targets.length ? targets : null,
        fromZone: skill === "Raid" ? "farmland" : null,
        extra: skill === "Serpent Spear" ? { noArrow: true } : {},
      });
    }
    if (skill === "Serpent Spear") {
      const cards = await this.costCards(p, cardUids, 2,
        "Discard 2 hand cards as an Attack (Serpent Spear)",
        "hand", "Serpent Spear");
      this.removeFromHand(p, cards);
      // Cause cards stay in resolution limbo until discardCause,
      // so Treachery can take one without duplicating it.
      this.emitDiscardCost(p, cards, "Serpent Spear");
      this.lastPlayed = { card: cards[0], bySeat: p.seat };
      this.addStat(p, "attacksPlayed");
      p.attackedThisTurn = true;
      p.flags.usedAttackThisTurn = true;
      p.flags.attackCount = (p.flags.attackCount || 0) + 1;
      const ordered = [...targets].sort((a, b) =>
        ((a - p.seat + this.players.length) % this.players.length)
        - ((b - p.seat + this.players.length) % this.players.length));
      const targetNames = ordered
        .map((seat) => this.players[seat].name).join(", ");
      this.log(`${p.name} discards 2 cards as an Attack on ${targetNames} (Serpent Spear).`);
      const damageBonus = this.attackDamageBonus(p);
      p.flags.wineBuff = 0;
      const cause = { cards, taken: false };
      const attackStat = { landedCounted: false };
      for (const seat of ordered) {
        const target = this.players[seat];
        if (!target.alive || this.winner) continue;
        await this.resolveAttack(p, target, cards,
          { damageBonus, cause, attackStat,
            attackName: "Attack", element: null });
      }
      this.discardCause(cause);
      await this.processFarmQueue();
      return;
    }
    if (skill === "Benevolence") {
      const target = this.players[targets[0]];
      let cards;
      // Q36: the UI selects cards first, then the target, then
      // confirms, sending cardUids with the action. Fall back to a
      // chooseCards prompt only when no valid selection arrived.
      const preselected = (cardUids || [])
        .map((uid) => p.hand.find((c) => c.uid === uid)).filter(Boolean);
      if (preselected.length) {
        cards = [...new Map(preselected.map((c) => [c.uid, c])).values()];
      } else if (this.humanControlled(p)) {
        cards = await this.chooseCards(p,
          `Give hand cards to ${target.name} (Benevolence)`,
          [...p.hand], 1, p.hand.length, "hand",
          { skillName: "Benevolence", targetSeat: target.seat });
      } else {
        const wantHeal = p.hp < p.maxHp && !p.flags.benevolenceHealed
          && p.hand.length >= 2;
        const sorted = [...p.hand].sort((a, b) => {
          const score = (c) => ai.cardKeepValue(this, p, c)
            - (c.name === "Peach" && target.hp <= 1 ? 4 : 0)
            - (c.name === "Dodge" && target.hp <= 2 ? 2 : 0);
          return score(a) - score(b);
        });
        cards = sorted.slice(0, wantHeal ? 2 : 1);
      }
      this.removeFromHand(p, cards);
      target.hand.push(...cards);
      this.log(`${p.name} gives ${cards.length} card${cards.length > 1 ? "s" : ""} to ${target.name} (Benevolence).`);
      this.emitCardTaken({
        skill: "Benevolence", fromSeat: p.seat, toSeat: target.seat,
        card: cards[0], cards: [...cards], zone: "hand",
        faceDown: p.seat !== this.humanSeat
          && target.seat !== this.humanSeat,
      });
      ai.observe(this, p.seat, target.seat, "helpful", 0.8);
      p.flags.benevolenceGiven = (p.flags.benevolenceGiven || 0) + cards.length;
      if (p.flags.benevolenceGiven >= 2 && !p.flags.benevolenceHealed) {
        p.flags.benevolenceHealed = true;
        await this.heal(p, 1, null);
      }
      this.emit();
      return;
    }
    if (skill === "Equilibrium") {
      p.flags.equilibriumUsed = true;
      const pool = [...p.hand, ...this.equipCards(p)];
      let cards;
      const preselected = (cardUids || [])
        .map((uid) => pool.find((c) => c.uid === uid)).filter(Boolean);
      if (preselected.length) {
        cards = [...new Map(preselected.map((c) => [c.uid, c])).values()];
      } else if (this.humanControlled(p)) {
        cards = await this.chooseCards(p,
          "Discard any number of cards to draw replacements (Equilibrium)",
          pool, 1, pool.length, "handOrEquipment",
          { skillName: "Equilibrium" });
      } else {
        cards = pool.filter((c) => ai.cardKeepValue(this, p, c) < 5.2
          || (this.slotOf(p, c) && this.hasSkill(p, "Daredevil")));
        if (!cards.length) cards = ai.cheapestCards(this, p, pool, 1);
      }
      const count = cards.length;
      this.discardCostCards(p, cards, "Equilibrium");
      this.log(`${p.name} discards ${count} card${count > 1 ? "s" : ""} and draws replacements (Equilibrium).`);
      this.drawCards(p, count, true);
      return;
    }
    if (skill === "Self Sacrifice") {
      p.flags.selfSacrificeCount = (p.flags.selfSacrificeCount || 0) + 1;
      // Log after the HP loss so the UI queues the draw flight
      // behind the claw, not ahead of it.
      const result = await this.loseHp(p, 1, p);
      this.log(`${p.name} loses 1 HP to draw 2 cards (Self Sacrifice).`);
      if (!result.died && p.alive && !this.winner) this.drawCards(p, 2, true);
      return;
    }
    if (skill === "Prodigal Healer") {
      p.flags.prodigalUsed = true;
      const cost = await this.costCards(p, cardUids, 1,
        "Discard a hand card (Prodigal Healer)", "hand", "Prodigal Healer");
      this.discardFromHand(p, cost, "Prodigal Healer");
      const target = this.players[targets[0]];
      this.log(`${p.name} heals ${target.name} (Prodigal Healer).`);
      await this.heal(target, 1, p);
      return;
    }
    if (skill === "Betrothment") {
      p.flags.betrothmentUsed = true;
      const cost = await this.costCards(p, cardUids, 2,
        "Discard 2 hand cards (Betrothment)", "hand", "Betrothment");
      this.discardFromHand(p, cost, "Betrothment");
      const target = this.players[targets[0]];
      this.log(`${p.name} and ${target.name} each heal 1 HP (Betrothment).`);
      ai.observe(this, p.seat, target.seat, "helpful", 0.8);
      await this.heal(p, 1, null);
      if (target.alive) await this.heal(target, 1, p);
      return;
    }
    if (skill === "Lust") {
      p.flags.lustUsed = true;
      const cost = await this.costCards(p, cardUids, 1,
        "Discard a card (Lust)", "handOrEquipment", "Lust");
      this.discardCostCards(p, cost, "Lust");
      // Q26: selection order decides. The first chosen male is the
      // Duel initiator, so the second chosen male plays Attack first.
      // No separate who-first prompt.
      const initiator = this.players[targets[0]];
      const responder = this.players[targets[1]];
      this.log(`${p.name} forces ${initiator.name} and ${responder.name} to Duel (Lust). ${responder.name} plays Attack first.`);
      ai.observe(this, p.seat, initiator.seat, "hostile", 0.6);
      ai.observe(this, p.seat, responder.seat, "hostile", 0.6);
      await this.resolveDuel(responder, initiator,
        { cardName: "Lust", sourceSeat: p.seat });
      return;
    }
    if (skill === "Sowing Distrust") {
      this.emitSkillUse(p, skill,
        { targetSeats: targets, log: false });
      p.flags.sowingUsed = true;
      const target = this.players[targets[0]];
      const suitOptions = ["spade", "heart", "club", "diamond"].map((suit) => ({
        id: suit, label: `${SUITS[suit].symbol} ${suit}`,
      }));
      this.sowingDistrust = { zhouSeat: p.seat, targetSeat: target.seat,
        chosenSuit: null };
      this.sowingDistrust.eventId =
        this.emitSowingDistrust("sowingDistrustStart").eventId;
      let suit;
      if (this.humanControlled(target)) {
        suit = await this.chooseOption(target,
          `Choose a suit, then pick a card from ${p.name}'s hand (Sowing Distrust)`,
          suitOptions, "spade",
          { skillName: "Sowing Distrust", targetSeat: p.seat,
            zhouSeat: p.seat, chooserSeat: target.seat });
      } else {
        await this.pause(650);
        suit = ai.chooseSuit(this, target);
      }
      // Q25: the suit choice is broadcast publicly, then the taken
      // card is displayed publicly. The popup holds the gold-bordered
      // choice briefly before the reveal continues.
      this.sowingDistrust.chosenSuit = suit;
      this.emitSowingDistrust("sowingDistrustChoice", { chosenSuit: suit });
      this.log(`${target.name} chooses ${SUITS[suit].symbol} ${suit} (Sowing Distrust).`,
        { skillEventId: this.sowingDistrust.eventId });
      await this.pause(750);
      if (!p.hand.length) {
        this.emitSowingDistrust("sowingDistrustEnd");
        return;
      }
      // The target picks one face-down card from Zhou Yu's hand,
      // Steal-like with the hand zone only. Bots pick blind.
      let pickIndex = Math.floor(this.rng() * p.hand.length);
      if (this.humanControlled(target)) {
        const answer = await this.askHuman(target, {
          kind: "takeCard", seat: target.seat, targetSeat: p.seat,
          title: `Pick a card from ${p.name}'s hand (Sowing Distrust)`,
          mode: "sowing",
          zones: ["hand"],
          targetHandCount: p.hand.length,
        });
        if (Number.isInteger(answer.index) && p.hand[answer.index]) {
          pickIndex = answer.index;
        }
      } else {
        await this.pause(350);
      }
      if (!p.hand.length) {
        this.emitSowingDistrust("sowingDistrustEnd");
        return;
      }
      const card = p.hand[pickIndex];
      this.removeFromHand(p, [card]);
      target.hand.push(card);
      this.publicReveal = { card, bySeat: target.seat, fromSeat: p.seat, suit };
      this.lastPlayed = { card, bySeat: target.seat };
      this.log(`${target.name} takes and reveals ${cardLabel(card)} from ${p.name} (Sowing Distrust).`);
      ai.observe(this, p.seat, target.seat, "hostile", 0.7);
      if (card.suit !== suit && target.alive) {
        await this.dealDamage(target, 1, p, { cardName: "Sowing Distrust" });
      }
      this.emitSowingDistrust("sowingDistrustEnd");
      return;
    }
    if (skill === "Assault" && p.general && p.general.name === "Dian Wei") {
      this.emitSkillUse(p, skill,
        { targetSeats: targets, log: false });
      p.flags.dianWeiAssaultUsed = true;
      const target = this.players[targets[0]];
      const weapons = [...p.hand.filter((c) => c.subtype === "Weapon"),
        ...(p.equipment.weapon ? [p.equipment.weapon] : [])];
      let payWeapon = false;
      if (weapons.length) {
        if (this.humanControlled(p)) {
          const id = await this.chooseOption(p,
            "Lose 1 HP or discard a weapon card (Assault)",
            [{ id: "hp", label: "Lose 1 HP" },
             { id: "weapon", label: "Discard a weapon card" }],
            p.hp <= 2 ? "weapon" : "hp",
            { skillName: "Assault", targetSeat: target.seat,
              noSkillBroadcast: true });
          payWeapon = id === "weapon";
        } else {
          const cheap = ai.cheapestCards(this, p, weapons, 1)[0];
          payWeapon = p.hp <= 2
            || ai.cardKeepValue(this, p, cheap) < 5.6;
        }
      }
      if (payWeapon) {
        const cost = await this.costCards(p, cardUids, 1,
          "Discard a weapon card (Assault)", "handOrEquipment", "Assault")
          .catch(() => []);
        const weapon = weapons.some((w) => cost[0] && w.uid === cost[0].uid)
          ? cost[0] : await this.chooseCards(p,
            "Discard a weapon card (Assault)", weapons, 1, 1,
            "handOrEquipment", { skillName: "Assault",
              targetSeat: target.seat,
              noSkillBroadcast: true }).then((c) => c[0]);
        this.discardCostCards(p, [weapon], "Assault");
        this.log(`${p.name} discards ${cardLabel(weapon)} (Assault).`);
      } else {
        const result = await this.loseHp(p, 1, p);
        this.log(`${p.name} loses 1 HP (Assault).`);
        if (result.died || !p.alive || this.winner) return;
      }
      if (target.alive && !this.winner) {
        ai.observe(this, p.seat, target.seat, "hostile", 0.9);
        await this.dealDamage(target, 1, p, { cardName: "Assault" });
      }
      return;
    }
    if (skill === "Tiger against Wolf") {
      const target = this.players[targets[0]];
      if (!target || !p.hand.length || !target.hand.length) return;
      this.emitSkillUse(p, skill,
        { targetSeat: target.seat, log: false });
      p.flags.tigerWolfUsed = true;
      this.log(`${p.name} sets ${target.name} against the pack (Tiger against Wolf).`);
      const duel = await this.pointsDuel(p, target,
        { skillName: "Tiger against Wolf" });
      if (!duel.valid || this.winner || !target.alive) return;
      if (duel.initiatorWins) {
        const seats = this.alivePlayers()
          .filter((q) => q.seat !== target.seat
            && this.inAttackRange(target.seat, q.seat))
          .map((q) => q.seat);
        if (seats.length) {
          const seat = await this.chooseTarget(p,
            `Whom does ${target.name} damage (Tiger against Wolf)?`,
            seats, "hostile");
          const victim = this.players[seat];
          this.log(`${target.name} deals 1 damage to ${victim.name} (Tiger against Wolf).`);
          await this.dealDamage(victim, 1, target,
            { cardName: "Tiger against Wolf" });
        }
      } else if (p.alive) {
        this.log(`${target.name} deals 1 damage to ${p.name} (Tiger against Wolf).`);
        await this.dealDamage(p, 1, target,
          { cardName: "Tiger against Wolf" });
      }
      return;
    }
    if (skill === "Justice of Heaven") {
      const target = this.players[targets[0]];
      if (!target || !p.hand.length || !target.hand.length) return;
      this.emitSkillUse(p, skill,
        { targetSeat: target.seat, log: false });
      p.flags.justiceUsed = true;
      const duel = await this.pointsDuel(p, target,
        { skillName: "Justice of Heaven" });
      if (!duel.valid) return;
      if (duel.initiatorWins) {
        p.flags.justiceWin = true;
        this.log(`${p.name} wins Justice of Heaven: an extra Attack, unlimited range, and an extra target per Attack this turn.`);
      } else {
        p.flags.justiceNoAttack = true;
        this.log(`${p.name} does not win Justice of Heaven and cannot use Attack this turn.`);
      }
      this.emit();
      return;
    }
    if (skill === "Provocation") {
      p.flags.provocationUsed = true;
      const target = this.players[targets[0]];
      this.log(`${p.name} provokes ${target.name} (Provocation).`);
      ai.observe(this, p.seat, target.seat, "hostile", 0.6);
      const response = await this.requestResponse(target, "Attack", 1, {
        sourceSeat: p.seat, cardName: "Provocation",
        skillName: "Provocation",
        targetSeat: target.seat, victimSeat: p.seat,
        victimSeats: [p.seat], attackerSeat: target.seat,
        forcedAttack: true, attackUse: true,
        decline: { type: "discardCard", toSeat: p.seat,
          label: `Decline and ${p.name} discards one of your cards` },
        damage: 1, allowFeatheredFan: true,
        promptText: `${p.name} provokes you. Select an Attack on ${p.name} and Confirm, or decline and they discard one of your cards (Provocation).`,
      });
      if (response.success) {
        const cards = response.played.filter(Boolean);
        for (const c of cards) {
          const idx = this.discardPile.findIndex((x) => x.uid === c.uid);
          if (idx >= 0) this.discardPile.splice(idx, 1);
        }
        await this.resolveAttack(target, p, cards,
          { damageBonus: 0, attackName: response.attackName,
            element: response.element });
      } else if (target.alive && this.allZoneCards(target).length) {
        await this.takeCardFrom(p, target, "discard",
          `Discard a card from ${target.name} (Provocation)`);
      }
      return;
    }
    if (skill === "Total Chaos") {
      if (!this.useLimited(p, "Total Chaos")) return;
      this.emitSkillUse(p, skill, { log: false });
      this.log(`${p.name} unleashes Total Chaos.`);
      const order = this.orderFrom(this.nextAliveSeat(p.seat))
        .filter((q) => q.seat !== p.seat);
      for (const q of order) {
        if (!q.alive || this.winner) continue;
        const candidates = this.alivePlayers()
          .filter((v) => v.seat !== q.seat
            && !(this.hasSkill(v, "Empty Fortress Stratagem")
              && v.hand.length === 0));
        if (!candidates.length) {
          this.log(`${q.name} has no nearest player to Attack and loses 1 HP (Total Chaos).`);
          await this.loseHp(q, 1, p);
          continue;
        }
        const minDist = Math.min(...candidates.map((v) =>
          this.distance(q.seat, v.seat)));
        const nearestSeats = candidates
          .filter((v) => this.distance(q.seat, v.seat) === minDist)
          .map((v) => v.seat);
        const response = await this.forcedAttack(q, p, nearestSeats);
        const victim = response.targetSeat != null
          ? this.players[response.targetSeat] : null;
        if (response.success && victim && victim.alive) {
          await this.resolveAttack(q, victim, response.played, {
            damageBonus: 0, attackName: response.attackName,
            element: response.element });
        } else if (q.alive && !this.winner) {
          this.log(`${q.name} loses 1 HP (Total Chaos).`);
          await this.loseHp(q, 1, p);
        }
      }
      return;
    }
    if (skill === "Association") {
      const a = this.players[targets[0]];
      const b = this.players[targets[1]];
      if (!a || !b || a.seat === b.seat) return;
      const x = Math.abs(a.hand.length - b.hand.length);
      // Lu Su must pay the full difference. A pair he cannot
      // pay for is rejected outright, human and bot alike, and
      // the once-per-turn use is not consumed.
      if (x > p.hand.length) {
        this.log(`${p.name} cannot pay the Association difference of ${x} with ${p.hand.length} hand cards.`);
        return;
      }
      this.emitSkillUse(p, skill,
        { targetSeats: targets, log: false });
      p.flags.associationUsed = true;
      if (x > 0) {
        const cost = await this.costCards(p, cardUids, x,
          `Discard ${x} cards (Association)`, "hand", "Association");
        this.discardFromHand(p, cost, "Association");
      }
      // Jason ruling: losing the whole hand in the swap counts
      // as losing the last hand card. Lu Xun draws for Second
      // Wind, then receives the other hand. The Association
      // cost above was calculated from hand counts before that
      // draw, so the drawn card never changes X. An empty hand
      // loses nothing and draws nothing.
      const handA = [...a.hand];
      const handB = [...b.hand];
      const secondWind = (player, outgoing) => {
        if (!outgoing.length || !player.alive
          || !this.hasSkill(player, "Second Wind")) return [];
        player.hand = [];
        this.emitSkillUse(player, "Second Wind", { log: false });
        this.log(`${player.name} loses the last hand card and draws a card (Second Wind).`);
        const before = new Set(player.hand.map((c) => c.uid));
        this.drawCards(player, 1, true);
        const drawn = player.hand.filter((c) => !before.has(c.uid));
        player.hand = [];
        return drawn;
      };
      const drawnA = secondWind(a, handA);
      const drawnB = secondWind(b, handB);
      a.hand = [...handB, ...drawnA];
      b.hand = [...handA, ...drawnB];
      this.log(`${p.name} makes ${a.name} and ${b.name} exchange hands (Association).`);
      ai.observe(this, p.seat, a.seat, "hostile", 0.3);
      ai.observe(this, p.seat, b.seat, "hostile", 0.3);
      this.emit();
      return;
    }
    if (skill === "Blunt Advice") {
      const target = this.players[targets[0]];
      const equipHand = p.hand.filter((c) => c.type === "Equipment");
      const cost = await this.costCards(p, cardUids, 1,
        "Place an Equipment card (Blunt Advice)", "hand", "Blunt Advice");
      const card = equipHand.some((c) => cost[0] && c.uid === cost[0].uid)
        ? cost[0] : equipHand[0];
      if (!card || !target) return;
      this.emitSkillUse(p, skill,
        { targetSeat: target.seat, log: false });
      this.removeFromHand(p, [card]);
      const slot = card.subtype === "Weapon" ? "weapon"
        : card.subtype === "Armor" ? "armor"
          : card.mount === "+1" ? "plusMount" : "minusMount";
      if (target.equipment[slot]) {
        const replaced = target.equipment[slot];
        this.loseEquipment(target, slot, "discard");
        this.emitCardsDiscarded(target.seat, 1, "equipmentReplaced",
          [replaced]);
      }
      target.equipment[slot] = card;
      this.log(`${p.name} places ${cardLabel(card)} in ${target.name}'s Equipment Zone and draws a card (Blunt Advice).`);
      ai.observe(this, p.seat, target.seat, "helpful", 0.6);
      this.emitCardTaken({
        skill: "Blunt Advice", fromSeat: p.seat, toSeat: target.seat,
        card, cards: [card], zone: "equipment", faceDown: false,
      });
      this.drawCards(p, 1, true);
      this.emit();
      return;
    }
    if (skill === "Random Attack") {
      let cards = (cardUids || [])
        .map((uid) => p.hand.find((c) => c.uid === uid)).filter(Boolean);
      cards = [...new Map(cards.map((c) => [c.uid, c])).values()];
      if (cards.length !== 2 || cards[0].suit !== cards[1].suit) {
        if (this.humanControlled(p)) {
          cards = await this.chooseCards(p,
            "Use two hand cards of the same suit as Raining Arrows (Random Attack)",
            [...p.hand], 2, 2, "hand", { skillName: "Random Attack" });
        } else {
          const bySuit = {};
          for (const c of p.hand) {
            if (!bySuit[c.suit]) bySuit[c.suit] = [];
            bySuit[c.suit].push(c);
          }
          const suit = Object.keys(bySuit).find((k) => bySuit[k].length >= 2);
          cards = suit ? ai.cheapestCards(this, p, bySuit[suit], 2) : [];
        }
      }
      if (cards.length !== 2 || cards[0].suit !== cards[1].suit) return;
      this.removeFromHand(p, cards);
      this.lastPlayed = { card: cards[0], bySeat: p.seat };
      const randomAttackEventId = ++this.eventSeq;
      const targetSeats = this.orderFrom(this.nextAliveSeat(p.seat))
        .filter((q) => q.seat !== p.seat).map((q) => q.seat);
      // Structured event first, log second. The log emits state
      // synchronously, so logging first made the UI stack two
      // parsed cards and draw arrows, then the exact-card event
      // could not match them by uid, swept that pair to Discard,
      // restacked the cards, and resolveSpell drew arrows again.
      // One event now owns the stacked active slot and the sole
      // arrow fan, drawn while the cards travel to the table.
      // No discardCost event: these are the resolving cards, not
      // a separate cost lay-down and sweep.
      this.emitStructured({ type: "randomAttack",
        eventId: randomAttackEventId, seat: p.seat,
        cards: [...cards], cardUids: cards.map((c) => c.uid),
        discardCards: [...cards],
        discardCardUids: cards.map((c) => c.uid),
        targetSeats,
        arrows: targetSeats.map((toSeat) => ({ fromSeat: p.seat,
          toSeat, kind: "skill", skillName: "Random Attack" })),
        public: true, spellName: "Raining Arrows" });
      this.log(`${p.name} uses ${cards.map(cardLabel).join(" and ")} as Raining Arrows (Random Attack).`,
        { skillEventId: randomAttackEventId });
      this.discardCard(cards[1]);
      await this.resolveSpell(p, cards[0], "Raining Arrows", [],
        { arrowsAlreadyShown: true });
      return;
    }
    if (skill === "Raid") {
      const target = this.players[targets[0]];
      const markers = this.markersOf(p, "Farmland");
      if (!markers.length || !target) return;
      // Stack order: the last Farmland marker placed leaves the
      // tile automatically, first in last out. Selecting the
      // target and Confirming is the whole flow; no card prompt
      // follows, and Cancel before Confirm spends nothing.
      const marker = markers[markers.length - 1];
      const raidEvent = this.emitStructured({ type: "raid", seat: p.seat,
        targetSeat: target.seat, card: marker,
        cardUid: marker.uid, fromZone: "farmland",
        markerCount: markers.length,
        arrow: { fromSeat: p.seat, fromZone: "farmland",
          toSeat: target.seat, kind: "skill", skillName: "Raid" } });
      this.removeMarker(p, "Farmland", marker.uid);
      this.lastPlayed = { card: marker, bySeat: p.seat };
      this.log(`${p.name} uses ${cardLabel(marker)} as Steal on ${target.name} (Raid).`,
        { skillEventId: raidEvent.eventId });
      await this.resolveSpell(p, marker, "Steal", [target.seat]);
      return;
    }
    if (skill === "Yellow Sky") {
      p.flags.yellowSkyUsed = true;
      const monarch = this.monarch();
      const gift = p.hand.filter((c) =>
        c.name === "Dodge" || c.name === "Lightning");
      const cost = await this.costCards(p, cardUids, 1,
        "Give a Dodge or Lightning (Yellow Sky)", "hand", "Yellow Sky");
      const card = gift.some((c) => cost[0] && c.uid === cost[0].uid)
        ? cost[0] : gift[0];
      if (!card || !monarch) return;
      this.emitSkillUse(monarch, skill,
        { deciderSeat: p.seat, targetSeat: p.seat, log: false });
      this.removeFromHand(p, [card]);
      monarch.hand.push(card);
      this.log(`${p.name} gives a card to ${monarch.name} (Yellow Sky).`);
      ai.observe(this, p.seat, monarch.seat, "helpful", 0.8);
      this.emitCardTaken({
        skill: "Yellow Sky", fromSeat: p.seat, toSeat: monarch.seat,
        card, cards: [card], zone: "hand",
        faceDown: monarch.seat !== this.humanSeat
          && p.seat !== this.humanSeat,
      });
      this.emit();
      return;
    }
    if (skill === "Hegemony") {
      const monarch = this.monarch();
      if (!monarch || !monarch.alive) return;
      // Sun Ce may decline only once Awakened (Aura). A decline
      // consumes nothing: this Wu player may offer again later
      // in the same Play Phase, and again next turn. The once
      // per turn scope is per Wu player per own Play Phase,
      // spent only when a duel actually happens. A bot Wu
      // player remembers a decline this turn so it does not
      // loop offers; the human action stays legal.
      if (this.isAwakened(monarch, "Aura")) {
        const yes = await this.yesNo(monarch, "Hegemony",
          `Accept ${p.name}'s Points Duel (Hegemony)?`,
          { mode: "accept", targetSeat: p.seat,
            noSkillBroadcast: true });
        if (!yes) {
          p.flags.hegemonyDeclined = true;
          this.log(`${monarch.name} declines the Points Duel (Hegemony). ${p.name} may offer again.`);
          return;
        }
      }
      p.flags.hegemonyUsed = true;
      this.emitSkillUse(monarch, skill,
        { deciderSeat: p.seat, targetSeat: p.seat, log: false });
      this.log(`${p.name} Points Duels ${monarch.name} (Hegemony).`);
      await this.pointsDuel(p, monarch, { skillName: "Hegemony" });
      return;
    }
    if (skill === "Bewilder") {
      await this.bewilder(p, action, cardUids);
      return;
    }
  }


  // Bewilder (Yu Ji): name a Basic or non-delayed Spell card, play a
  // hand card face down, others in seat order may doubt. Human name
  // choice goes through chooseOption with the legal names as options
  // (the names popup UI reads action.bewilderNames / this prompt).
  async bewilder(p, action, cardUids) {
    let cards = (cardUids || [])
      .map((uid) => p.hand.find((c) => c.uid === uid)).filter(Boolean);
    if (cards.length !== 1) {
      cards = await this.chooseCards(p,
        "Play a hand card face down (Bewilder)", [...p.hand], 1, 1,
        "hand", { skillName: "Bewilder" });
    }
    const card = cards[0];
    if (!card) return;
    const names = this.bewilderLegalNames(p);
    let named;
    if (this.humanControlled(p)) {
      named = await this.chooseOption(p,
        "Declare a card name (Bewilder)",
        names.map((name) => ({ id: name, label: name })),
        names.includes(card.name) ? card.name : names[0],
        { skillName: "Bewilder",
          extra: { bewilderNames: names, cardUid: card.uid } });
    } else {
      // Bot policy (AI Takeover only; bots never draft Yu Ji): declare
      // the true name when legal, else Attack.
      named = names.includes(card.name) ? card.name
        : (names.includes("Attack") ? "Attack" : names[0]);
    }
    // Target selection before the doubt round, as declared in person.
    const others = this.alivePlayers().filter((q) => q.seat !== p.seat);
    let targets = [];
    const pickTarget = async (seats, purpose) => {
      if (!seats.length) return null;
      return this.chooseTarget(p,
        `Choose a target for ${named} (Bewilder)`, seats, purpose);
    };
    if (isAttackName(named)) {
      const seat = await pickTarget(
        others.filter((q) => this.canAttack(p.seat, q.seat))
          .map((q) => q.seat), "hostile");
      if (seat == null) return;
      targets = [seat];
    } else if (named === "Duel") {
      const seat = await pickTarget(others.filter((q) =>
        !(this.hasSkill(q, "Empty Fortress Stratagem")
          && q.hand.length === 0)
        && !this.ironCurtainBlocks(p, card, q)).map((q) => q.seat), "hostile");
      if (seat == null) return;
      targets = [seat];
    } else if (named === "Burning Bridges" || named === "Flame Tactic") {
      const seat = await pickTarget(others.filter((q) =>
        (named === "Flame Tactic" ? q.hand.length
          : this.allZoneCards(q).length)
        && !this.ironCurtainBlocks(p, card, q)).map((q) => q.seat), "hostile");
      if (seat == null) return;
      targets = [seat];
    } else if (named === "Steal") {
      const seat = await pickTarget(others.filter((q) =>
        this.allZoneCards(q).length && !this.hasSkill(q, "Modesty")
        && !this.ironCurtainBlocks(p, card, q)
        && this.distance(p.seat, q.seat) <= 1).map((q) => q.seat),
        "steal");
      if (seat == null) return;
      targets = [seat];
    } else if (named === "Borrowed Sword") {
      // Collapsed flow, like normal Borrowed Sword: holder and
      // victim in one prompt, one Confirm, Cancel before
      // Confirm spends nothing. Prompt shape mirrors the
      // playAction Borrowed Sword action:
      // {kind:"bewilderBorrowedSword", targetSeats:holders,
      //  secondTargetSeatsByHolder, minTargets:2, maxTargets:2}
      // Answer: {targets:[holderSeat, victimSeat]}.
      const holders = others.filter((q) => q.equipment.weapon
        && !this.ironCurtainBlocks(p, card, q)
        && this.alivePlayers().some((v) => v.seat !== q.seat
          && this.canAttack(q.seat, v.seat)));
      if (!holders.length) return;
      const secondTargetSeatsByHolder = {};
      for (const holder of holders) {
        secondTargetSeatsByHolder[holder.seat] = this.alivePlayers()
          .filter((v) => v.seat !== holder.seat
            && this.canAttack(holder.seat, v.seat))
          .map((v) => v.seat);
      }
      if (this.humanControlled(p)) {
        const answer = await this.askHuman(p, {
          kind: "bewilderBorrowedSword", seat: p.seat,
          skillName: "Bewilder", namedCard: named,
          title: "Choose a weapon holder, then whom they must Attack (Bewilder Borrowed Sword)",
          promptText: "Choose a weapon holder, then whom they must Attack, then Confirm (Bewilder Borrowed Sword).",
          targetSeats: holders.map((q) => q.seat),
          secondTargetSeatsByHolder,
          minTargets: 2, maxTargets: 2, collapsed: true,
          allowDecline: true,
        });
        if (answer.decline || answer.cancel) return;
        const [holderSeat, victimSeat] = answer.targets
          || [answer.target, answer.victimSeat];
        if (!secondTargetSeatsByHolder[holderSeat]
          || !secondTargetSeatsByHolder[holderSeat]
            .includes(victimSeat)) return;
        targets = [holderSeat, victimSeat];
      } else {
        const holderSeat = await pickTarget(
          holders.map((q) => q.seat), "hostile");
        if (holderSeat == null) return;
        const victimSeat = await this.chooseTarget(p,
          `Whom must ${this.players[holderSeat].name} Attack (Bewilder Borrowed Sword)?`,
          secondTargetSeatsByHolder[holderSeat], "borrowedVictim");
        targets = [holderSeat, victimSeat];
      }
    } else if (named === "Iron Chains") {
      const seats = this.alivePlayers().map((q) => q.seat);
      if (this.humanControlled(p)) {
        const chosen = await this.chooseTargets(p,
          "Link or unlink up to two players, or choose none to Reforge: discard and draw (Bewilder Iron Chains)",
          seats, 0, 2, "hostile");
        if (!chosen) return;
        targets = chosen;
      } else {
        const enemy = others.find((q) => !q.chained
          && ai.attitude(this, p, q) < -1);
        targets = enemy ? [enemy.seat] : [];
      }
    }
    this.removeFromHand(p, [card]);
    const resolves = await this.bewilderDoubtRound(p, card, named,
      targets, {});
    const hiddenIdentity = !!(this.bewilderState
      && this.bewilderState.faceDown);
    if (resolves && p.alive && !this.winner) {
      await this.resolveBewilderCard(p, card, named, targets);
    }
    this.discardCard(card);
    if (hiddenIdentity
      && this.discardPile.some((c) => c.uid === card.uid)) {
      // Nobody doubted, so the physical card was never flipped:
      // it stays face down in the pile for Reforge and chaining
      // alike, and the pile top never names it.
      card.faceDownDiscard = true;
    }
    this.bewilderState = { ...this.bewilderState, faceDown: false,
      resolved: resolves };
    this.emit();
    await this.processFarmQueue();
    this.finishBewilder(p, named, resolves);
  }
  // One declaration, one set of Doubt and Believe marks. When
  // the declared card effect has finished, the marks clear and
  // the state drops, so no tile keeps a stale verdict.
  finishBewilder(p, named, resolves) {
    this.bewilderState = null;
    this.emitStructured({ type: "bewilderCleared", seat: p.seat,
      yuSeat: p.seat, namedCard: named, resolves });
  }
  // Shared Bewilder doubt round for Play Phase declarations and
  // outside-turn Dodge, Attack, and Negation responses. The card
  // is already out of Yu Ji's hand. Every other living player
  // decides in seat order; each decision emits a structured
  // doubt or believe event for the UI marks:
  // {type:"bewilderDoubt"|"bewilderBelieve", seat, yuSeat,
  //  namedCard, doubt, targetSeats}
  // Returns true when the declaration takes effect: nobody
  // doubted, or it was doubted, true, and a Heart. Doubter
  // penalties and draws settle here. The caller discards the
  // physical card and resolves the effect.
  async bewilderDoubtRound(p, card, named, targets = [], ctx = {}) {
    this.bewilderState = { seat: p.seat, named, cardUid: card.uid,
      faceDown: true, targetSeats: targets, doubters: [],
      believers: [], response: !!ctx.response,
      dyingSeat: ctx.dyingSeat != null ? ctx.dyingSeat : null,
      excludeSeats: [...(ctx.excludeSeats || [])] };
    this.lastPlayed = { card, bySeat: p.seat };
    this.emitSkillUse(p, "Bewilder",
      { targetSeats: targets.length ? targets : null, log: false });
    const bewilderEvent = this.emitStructured({ type: "bewilderDeclare", seat: p.seat,
      yuSeat: p.seat, namedCard: named, cardUid: card.uid,
      targetSeats: [...targets], response: !!ctx.response,
      faceDown: true });
    this.log(`${p.name} declares ${named} face down (Bewilder).`,
      { skillEventId: bewilderEvent.eventId });
    this.emit();
    await this.pause(400);
    const doubters = [];
    const believers = [];
    const excludeSeats = new Set(ctx.excludeSeats || []);
    if (ctx.dyingSeat != null) excludeSeats.add(ctx.dyingSeat);
    for (const q of this.orderFrom(this.nextAliveSeat(p.seat))) {
      // Players at 0 HP or below never vote. The dying player
      // a rescue declaration aims to save is excluded by seat
      // as well, so no mark ever lands on their tile.
      if (q.seat === p.seat || !q.alive || q.hp <= 0 || this.winner
        || excludeSeats.has(q.seat)) continue;
      const doubt = await this.yesNo(q, "Bewilder",
        `Doubt ${p.name}'s declared ${named} (Bewilder)?`,
        { targetSeat: p.seat, namedCard: named,
          bewilderTargetSeats: targets,
          bewilderResponse: !!ctx.response,
          bewilderSpellName: ctx.spellName || null,
          bewilderSpellTargetSeat: ctx.spellTargetSeat != null
            ? ctx.spellTargetSeat : null,
          bewilderDyingSeat: ctx.dyingSeat != null
            ? ctx.dyingSeat : null,
          bewilderNegated: !!ctx.negated });
      if (doubt) {
        doubters.push(q);
        this.log(`${q.name} doubts the ${named} (Bewilder).`);
      } else {
        believers.push(q);
        this.log(`${q.name} believes the ${named} (Bewilder).`);
      }
      this.emitStructured({
        type: doubt ? "bewilderDoubt" : "bewilderBelieve",
        seat: q.seat, yuSeat: p.seat, namedCard: named,
        doubt: !!doubt, believe: !doubt,
        targetSeats: [...targets] });
    }
    this.bewilderState.doubters = doubters.map((q) => q.seat);
    this.bewilderState.believers = believers.map((q) => q.seat);
    let resolves = false;
    if (!doubters.length) {
      resolves = true;
      this.log(`Nobody doubts. The card takes effect as ${named} (Bewilder).`);
    } else {
      const truth = card.name === named;
      this.bewilderState.faceDown = false;
      this.publicReveal = { card, bySeat: p.seat, fromSeat: p.seat };
      this.log(`${p.name} flips ${cardLabel(card)}. The declaration was ${truth ? "true" : "false"} (Bewilder).`);
      this.emit();
      await this.pause(400);
      if (truth) {
        for (const q of doubters) {
          if (q.alive && !this.winner) await this.loseHp(q, 1, p);
        }
        resolves = card.suit === "heart";
        if (resolves) {
          this.log(`A true Heart still resolves as ${named} (Bewilder).`);
        }
      } else {
        for (const q of doubters) {
          if (q.alive) this.drawCards(q, 1, true);
        }
        this.log(`Each doubter draws a card (Bewilder).`);
      }
    }
    this.emitStructured({ type: "bewilderResolved", seat: p.seat,
      yuSeat: p.seat, namedCard: named, resolves,
      doubterSeats: doubters.map((q) => q.seat),
      believerSeats: believers.map((q) => q.seat),
      faceDown: !!this.bewilderState.faceDown });
    return resolves;
  }
  // Outside-turn Bewilder response: declare Dodge, Attack, or
  // Negation with a hand card. The card leaves the hand, the
  // doubt round runs, and the physical card discards either
  // way. Returns {resolves, card}.
  async bewilderResponse(p, card, named, ctx = {}) {
    if (!card || !p.hand.some((c) => c.uid === card.uid)) {
      return { resolves: false, card: null };
    }
    this.removeFromHand(p, [card]);
    const targets = ctx.targetSeats
      || (ctx.targetSeat != null ? [ctx.targetSeat] : [p.seat]);
    const resolves = await this.bewilderDoubtRound(p, card, named,
      targets, { ...ctx, response: true });
    const hiddenIdentity = !!(this.bewilderState
      && this.bewilderState.faceDown);
    this.discardCard(card);
    if (hiddenIdentity
      && this.discardPile.some((c) => c.uid === card.uid)) {
      card.faceDownDiscard = true;
    }
    this.bewilderState = { ...this.bewilderState, faceDown: false,
      resolved: resolves };
    this.emit();
    await this.processFarmQueue();
    this.finishBewilder(p, named, resolves);
    return { resolves, card };
  }
  async resolveBewilderCard(p, card, named, targets) {
    if (isAttackName(named)) {
      this.addStat(p, "attacksPlayed");
      p.attackedThisTurn = true;
      p.flags.usedAttackThisTurn = true;
      p.flags.attackCount = (p.flags.attackCount || 0) + 1;
      const cause = { cards: [card], taken: false };
      const damageBonus = this.attackDamageBonus(p);
      p.flags.wineBuff = 0;
      const element = named === "Fire Attack" ? "fire"
        : named === "Thunder Attack" ? "thunder" : null;
      const target = this.players[targets[0]];
      if (target && target.alive) {
        await this.resolveAttack(p, target, [card],
          { cause, damageBonus, element, attackName: named });
      }
      this.discardCause(cause);
      return;
    }
    if (named === "Peach") {
      await this.heal(p, 1, p);
      return;
    }
    if (named === "Wine") {
      p.flags.wineUsed = true;
      p.flags.wineBuff = (p.flags.wineBuff || 0) + 1;
      this.log(`${p.name} drinks Wine (Bewilder). The next Attack this turn deals +1 damage.`);
      return;
    }
    if (named === "Dodge" || named === "Negation") {
      this.log(`${named} has no effect in the Play Phase (Bewilder).`);
      return;
    }
    if (named === "Iron Chains" && !(targets || []).length) {
      // Undoubted Bewilder Reforge keeps the physical card
      // hidden; a doubted card was already flipped in public.
      this.reforge(p, card, { hiddenIdentity:
        !!(this.bewilderState && this.bewilderState.faceDown) });
      return;
    }
    await this.resolveSpell(p, card, named, targets);
  }

  // ---------- turn structure ----------
  async flexibilitySkip(p, phaseName) {
    // Flexibility (Zhang He): discard a hand card to skip a phase
    // other than Preparation and Final. The cost is paid exactly
    // once, before the skip; cancelling the cost selection pays
    // nothing and the phase runs normally.
    if (!this.hasSkill(p, "Flexibility") || !p.hand.length) return false;
    const cost = await this.optionalChooseCards(p, "Flexibility",
      `Discard a hand card to skip your ${phaseName} phase (Flexibility). Select a card, Confirm, or Decline.`,
      [...p.hand], 1, 1, "hand", {}, { phase: phaseName });
    if (!cost || cost.length !== 1
      || !p.hand.some((c) => c.uid === cost[0].uid)) return false;
    this.discardFromHand(p, cost, "Flexibility");
    this.emitStructured({ type: "phaseSkip", seat: p.seat,
      skillName: "Flexibility", mode: phaseName,
      skippedPhases: [phaseName], costCards: [...cost],
      costCardUids: cost.map((c) => c.uid),
      destination: "discard" });
    this.log(`${p.name} discards ${cardLabel(cost[0])} and skips the ${phaseName} phase (Flexibility).`);
    return true;
  }
  godspeedTargets(p) {
    return this.alivePlayers().filter((q) => q.seat !== p.seat
      && !(this.hasSkill(q, "Empty Fortress Stratagem")
        && q.hand.length === 0));
  }
  // The phaseSkip event and log announce the skipped phases and
  // the equipment cost before the target is chosen; the
  // godspeedAttack event then carries attackerSeat -> targetSeat
  // for the arrow, with the same skippedPhases and costCards.
  async godspeedAttack(p, mode, costCards = [], presetSeat = null) {
    const others = this.godspeedTargets(p);
    if (!others.length) return false;
    const seat = presetSeat != null ? presetSeat
      : await this.chooseTarget(p,
        "Godspeed Attack whom? Distance is ignored.",
        others.map((q) => q.seat), "hostile",
        { skillName: "Godspeed" });
    const target = this.players[seat];
    if (!target || !target.alive) return false;
    this.addStat(p, "attacksPlayed");
    this.emitStructured({ type: "godspeedAttack", seat: p.seat,
      attackerSeat: p.seat, targetSeat: target.seat,
      skillName: "Godspeed", mode,
      skippedPhases: mode === "play" ? ["Play"]
        : ["Judgement", "Draw"],
      costCards: [...costCards],
      costCardUids: costCards.map((c) => c.uid) });
    this.log(`${p.name} uses a distance-ignoring Attack on ${target.name} (Godspeed).`);
    ai.observe(this, p.seat, target.seat, "hostile", 0.8);
    // Godspeed is a colorless Attack use: Rattan Armor blocks
    // it, Nio Shield does not. Feathered Fan may convert it
    // to a Fire Attack, prompted like every other Attack use.
    // Bots convert when fire helps against Rattan Armor or a
    // hostile chain, and hold back when the chain holds allies.
    let element = null;
    let attackName = "Attack";
    if (p.equipment.weapon
      && p.equipment.weapon.name === "Feathered Fan") {
      const yes = await this.yesNo(p, "Feathered Fan",
        `Convert this Godspeed Attack on ${target.name} to a Fire Attack (Feathered Fan)?`,
        { targetSeat: target.seat });
      if (yes) {
        element = "fire";
        attackName = "Fire Attack";
        this.log(`${p.name} converts the Godspeed Attack to a Fire Attack (Feathered Fan).`);
      }
    }
    await this.resolveAttack(p, target, [],
      { damageBonus: 0, element, attackName,
        cause: { cards: [], taken: false } });
    return true;
  }

  async takeTurn(p) {
    this.addStat(p, "ownTurns");
    p.attackedThisTurn = false;
    p.flags = {};
    p.handLimitOverride = null;
    this.log(`${p.name}'s turn.`);
    this.logPhase(p, "Preparation");
    this.emit();
    if (p.flipped) {
      // Flipped general: flip face-up and skip the whole turn. Delayed
      // Spells stay in the judgement zone and resolve at the Judgement
      // Phase of the next turn, not this one.
      this.setFlipped(p, false);
      this.log(`${p.name} flips face-up and skips the turn.`);
      // Every skipped phase logs, like a normal turn skeleton.
      for (const phase of ["Judgement", "Draw", "Play",
        "Discard", "Final"]) {
        this.logPhase(p, phase);
        this.log(`${p.name} skips the ${phase} phase (flipped).`);
      }
      this.logPhase(p, "End Turn");
      await this.pause(450);
      return;
    }
    if (!this.humanControlled(p)) await this.pause(450);
    await this.preparationPhase(p);
    if (!p.alive || this.winner) return;

    // Godspeed (Xiahou Yuan) first option and Flexibility judgement
    // skip share the Judgement plus Draw window.
    let skipJudgementDraw = false;
    if (this.hasSkill(p, "Godspeed") && this.godspeedTargets(p).length) {
      const seat = await this.optionalChooseTarget(p, "Godspeed",
        "Skip Judgement and Draw to Attack whom? Distance is ignored (Godspeed). Select a general, Confirm, or Decline.",
        this.godspeedTargets(p).map((q) => q.seat), "hostile",
        {}, { mode: "judgementDraw" });
      if (seat != null) {
        skipJudgementDraw = true;
        this.logPhase(p, "Judgement");
        this.logPhase(p, "Draw");
        this.emitStructured({ type: "phaseSkip", seat: p.seat,
          skillName: "Godspeed", mode: "judgementDraw",
          skippedPhases: ["Judgement", "Draw"],
          costCards: [], costCardUids: [] });
        this.log(`${p.name} skips the Judgement and Draw phases (Godspeed).`);
        await this.godspeedAttack(p, "judgementDraw", [], seat);
        if (!p.alive || this.winner) return;
      }
    }
    let skipPlay = false;
    if (!skipJudgementDraw) {
      this.logPhase(p, "Judgement");
      this.emit();
      if (await this.flexibilitySkip(p, "Judgement")) {
        // Delayed Spells stay for the next Judgement Phase.
      } else {
        skipPlay = await this.judgementPhase(p);
      }
      if (!p.alive || this.winner) return;
      this.logPhase(p, "Draw");
      this.emit();
      if (p.flags.skipDrawPhase) {
        this.log(`${p.name} skips the Draw phase (Starvation).`);
      } else if (await this.flexibilitySkip(p, "Draw")) {
        // Take one hand card from up to two other characters.
        const victims = this.alivePlayers()
          .filter((q) => q.seat !== p.seat && q.hand.length);
        if (victims.length) {
          const chosen = await this.chooseTargets(p,
            "Flexibility: take a hand card from one or two players, then Confirm. Cancel takes none.",
            victims.map((q) => q.seat), 1,
            Math.min(2, victims.length), "assault");
          for (const seat of chosen || []) {
            const target = this.players[seat];
            if (target.alive && target.hand.length) {
              await this.takeCardFrom(p, target, "assault",
                `Take a hand card from ${target.name} (Flexibility)`);
            }
          }
        }
      } else {
        await this.drawPhase(p);
      }
      if (!p.alive || this.winner) return;
    }

    this.logPhase(p, "Play");
    this.emit();
    let skippedPlayVoluntarily = false;
    if (skipPlay) {
      this.log(`${p.name} skips the Play phase (Acedia).`);
    } else {
      let playHandled = false;
      // Godspeed Play skip: a target must exist and the
      // equipment cost must actually be discarded before the
      // Attack. Cancelling the cost selection, or a bot
      // returning no cost, falls through to the normal Play
      // phase; the skip is never free and never paid twice.
      // The Play skip cost is any equipment card: equipped, or
      // an equipment card in hand, including one just drawn.
      const godspeedCostPool = [
        ...p.hand.filter((c) => c.type === "Equipment"),
        ...this.equipCards(p),
      ];
      if (this.hasSkill(p, "Godspeed")
        && godspeedCostPool.length
        && this.godspeedTargets(p).length) {
        const cost = await this.optionalChooseCards(p, "Godspeed",
          "Skip Play and discard an equipment card from your hand or Equipment Zone to Attack at any distance (Godspeed). Select equipment, Confirm, or Decline.",
          godspeedCostPool, 1, 1, "handOrEquipment", {},
          { mode: "play" });
        const slot = cost && cost.length === 1
          ? this.slotOf(p, cost[0]) : null;
        const fromHand = !!(cost && cost.length === 1 && !slot
          && p.hand.some((c) => c.uid === cost[0].uid));
        if (slot || fromHand) {
          if (slot) this.loseEquipment(p, slot, "discard");
          else {
            this.removeFromHand(p, [cost[0]]);
            this.discardCard(cost[0]);
          }
          this.emitDiscardCost(p, [cost[0]], "Godspeed",
            [slot ? "equipment" : "hand"]);
          this.emitStructured({ type: "phaseSkip", seat: p.seat,
            skillName: "Godspeed", mode: "play",
            skippedPhases: ["Play"], costCards: [cost[0]],
            costCardUids: [cost[0].uid], equipmentSlot: slot,
            costZone: slot ? "equipment" : "hand",
            destination: "discard" });
          this.log(`${p.name} skips the Play phase and discards ${cardLabel(cost[0])} (Godspeed).`);
          skippedPlayVoluntarily = true;
          playHandled = true;
          await this.godspeedAttack(p, "play", [cost[0]]);
        }
      }
      if (!playHandled && await this.flexibilitySkip(p, "Play")) {
        skippedPlayVoluntarily = true;
        playHandled = true;
        await this.flexibilityMove(p);
      }
      if (!playHandled && this.hasSkill(p, "Delegation")
        && await this.yesNo(p, "Delegation",
          "Skip your Play phase. Your hand limit becomes your maximum HP, and in the Final Phase you may discard a hand card to grant another player an extra turn (Delegation)?",
          { mode: "skip" })) {
        p.flags.delegationSkipped = true;
        p.handLimitOverride = p.maxHp;
        skippedPlayVoluntarily = true;
        playHandled = true;
        this.emitStructured({ type: "phaseSkip", seat: p.seat,
          skillName: "Delegation", mode: "skip",
          skippedPhases: ["Play"], costCards: [], costCardUids: [] });
        this.log(`${p.name} skips the Play phase (Delegation). Hand limit is ${p.maxHp}.`);
      }
      if (!playHandled) await this.playPhase(p);
    }
    if (!p.alive || this.winner) return;
    this.logPhase(p, "Discard");
    this.emit();
    if (await this.flexibilitySkip(p, "Discard")) {
      this.lastDiscardPhase = { seat: p.seat, cards: [],
        cardUids: [], skipped: true, reason: "Flexibility",
        handCountAfter: p.hand.length };
    } else {
      await this.discardPhase(p);
      await this.stabilizationCheck(p);
    }
    if (!p.alive || this.winner) return;
    this.logPhase(p, "Final");
    this.emit();
    await this.finalPhase(p);
    p.flags.wineBuff = 0;
    await this.processFarmQueue();
    this.logPhase(p, "End Turn");
  }

  async flexibilityMove(p) {
    // Move one field card to the corresponding area of another
    // player: equipment to the same slot, delayed Spell to the
    // judgement zone. Markers never move.
    const options = [];
    for (const q of this.alivePlayers()) {
      for (const slot of EQUIP_SLOTS) {
        const card = q.equipment[slot];
        if (card) options.push({ owner: q, card, kind: "equipment", slot });
      }
      for (const card of q.judgement) {
        options.push({ owner: q, card, kind: "judgement", slot: null });
      }
    }
    // Flexibility moves only into empty slots. Equipment needs
    // the matching slot empty on the destination; a delayed
    // Spell cannot land where the same delayed Spell already
    // sits. Options with no legal destination are not offered
    // to the human or the bot.
    const legalDest = (o, q) => q.seat !== o.owner.seat
      && (o.kind === "equipment" ? !q.equipment[o.slot]
        : !q.judgement.some((c) =>
            this.delayedName(c) === this.delayedName(o.card))
          && !this.ironCurtainBlocks(p, o.card, q));
    const movable = options.filter((o) =>
      this.alivePlayers().some((q) => legalDest(o, q)));
    if (!movable.length) return;
    options.length = 0;
    options.push(...movable);
    let chosen = null;
    if (this.humanControlled(p)) {
      const id = await this.optionalChooseOption(p, "Flexibility",
        "Move one field card to another player (Flexibility). Select a card, Confirm, or Decline.",
        options.map((o) => ({
          id: o.card.uid,
          label: `${cardLabel(o.card)} from ${o.owner.name}`,
          cardUid: o.card.uid, card: o.card,
        })), options[0].card.uid, {}, { phase: "PlayMove" });
      if (id == null) return;
      chosen = options.find((o) => o.card.uid === id) || options[0];
    } else {
      const yes = await this.yesNo(p, "Flexibility",
        "Move one card on the field to the corresponding area of another player (Flexibility)?",
        { phase: "PlayMove", noSkillBroadcast: true });
      if (!yes) return;
      // Bot: strip enemy equipment to himself, or shift a delayed
      // Spell off an ally onto an enemy. Fall back to the first
      // enemy equipment card.
      const scored = options.map((o) => {
        const att = ai.attitude(this, p, o.owner);
        let score = 0;
        if (o.kind === "equipment" && att < 0) {
          score = ai.equipmentValue(o.card) - att;
        } else if (o.kind === "judgement" && att >= 2) {
          score = 6 + att;
        }
        return { o, score };
      }).sort((a, b) => b.score - a.score);
      if (!scored.length || scored[0].score <= 0) return;
      chosen = scored[0].o;
    }
    const destinations = this.alivePlayers()
      .filter((q) => legalDest(chosen, q));
    if (!destinations.length) return;
    let destSeat;
    if (this.humanControlled(p)) {
      destSeat = await this.chooseTarget(p,
        `Move ${cardLabel(chosen.card)} to whom (Flexibility)?`,
        destinations.map((q) => q.seat), "flexibilityMove");
    } else if (chosen.kind === "equipment") {
      destSeat = destinations.some((q) => q.seat === p.seat)
        ? p.seat : destinations[0].seat;
    } else {
      destSeat = await this.chooseTarget(p,
        "Move the delayed Spell to whom (Flexibility)?",
        destinations.map((q) => q.seat), "hostile");
    }
    const dest = this.players[destSeat];
    // Engine validation mirrors the legal target list: an
    // occupied slot or duplicate delayed Spell aborts the
    // move with nothing displaced.
    if (!dest || !legalDest(chosen, dest)) {
      this.log(`${p.name} cannot move ${cardLabel(chosen.card)} there (Flexibility). The slot is not empty.`);
      return;
    }
    this.emitSkillUse(p, "Flexibility",
      { targetSeat: dest.seat, log: false });
    if (chosen.kind === "equipment") {
      this.loseEquipment(chosen.owner, chosen.slot, "limbo");
      dest.equipment[chosen.slot] = chosen.card;
    } else {
      const idx = chosen.owner.judgement
        .findIndex((c) => c.uid === chosen.card.uid);
      if (idx >= 0) chosen.owner.judgement.splice(idx, 1);
      dest.judgement.push(chosen.card);
    }
    this.log(`${p.name} moves ${cardLabel(chosen.card)} from ${chosen.owner.name} to ${dest.name} (Flexibility).`);
    this.emitCardTaken({
      skill: "Flexibility", fromSeat: chosen.owner.seat,
      toSeat: dest.seat, card: chosen.card, cards: [chosen.card],
      zone: chosen.kind, faceDown: false,
    });
    this.emit();
  }

  async heroicSpirit(p) {
    // Preparation-phase skill, outside damage resolution: X is
    // live lost HP at activation, with no rescue snapshot.
    if (!this.hasSkill(p, "Heroic Spirit") || p.hp >= p.maxHp) return;
    const others = this.alivePlayers().filter((q) => q.seat !== p.seat);
    if (!others.length) return;
    const x = p.maxHp - p.hp;
    const seat = await this.optionalChooseTarget(p, "Heroic Spirit",
      `Heroic Spirit on whom? They draw ${x} then discard 1, or draw 1 then discard ${x}. Select a general, Confirm, or Decline.`,
      others.map((q) => q.seat), "heroicSpirit");
    if (seat == null) return;
    const target = this.players[seat];
    let mode;
    if (this.humanControlled(p)) {
      mode = await this.chooseOption(p,
        `Heroic Spirit for ${target.name}`,
        [{ id: "drawMany", label: `Draw ${x}, then discard 1` },
         { id: "discardMany", label: `Draw 1, then discard ${x}` }],
        "drawMany", { skillName: "Heroic Spirit",
          targetSeat: target.seat });
    } else {
      mode = ai.attitude(this, p, target) >= 1 ? "drawMany" : "discardMany";
    }
    const drawN = mode === "drawMany" ? x : 1;
    const discardN = mode === "drawMany" ? 1 : x;
    this.log(`${target.name} draws ${drawN} then discards ${discardN} (Heroic Spirit).`);
    this.drawCards(target, drawN, true);
    const n = Math.min(discardN, target.hand.length);
    if (n > 0 && target.alive) {
      const cards = await this.chooseCards(target,
        `Discard ${n} card${n > 1 ? "s" : ""} (Heroic Spirit)`,
        [...target.hand], n, n, "hand",
        { skillName: "Heroic Spirit", targetSeat: p.seat });
      this.discardFromHand(target, cards, "Heroic Spirit");
    }
  }

  async preparationPhase(p) {
    // Pathfinder (Deng Ai awakening): 3 or more Farmlands.
    if (this.hasSkill(p, "Pathfinder") && !this.isAwakened(p, "Pathfinder")
      && this.markerCount(p, "Farmland") >= 3) {
      this.markAwakened(p, "Pathfinder");
      p.maxHp = Math.max(1, p.maxHp - 1);
      p.hp = Math.min(p.hp, p.maxHp);
      this.gainSkill(p, "Raid");
      this.emitSkillUse(p, "Pathfinder");
      this.log(`${p.name} awakens Pathfinder, loses 1 maximum HP, and gains Raid.`);
      this.emit();
    }
    // Legacy (Jiang Wei awakening): no hand cards in Preparation.
    if (this.hasSkill(p, "Legacy") && p.general
      && p.general.name === "Jiang Wei"
      && !this.isAwakened(p, "Legacy") && p.hand.length === 0) {
      this.markAwakened(p, "Legacy");
      let mode;
      if (this.humanControlled(p)) {
        mode = await this.chooseOption(p,
          "Recover 1 HP or draw 2 cards (Legacy awakening)",
          [{ id: "heal", label: "Recover 1 HP" },
           { id: "draw", label: "Draw 2 cards" }],
          p.hp <= 2 ? "heal" : "draw", { skillName: "Legacy" });
      } else {
        mode = p.hp <= 2 && p.hp < p.maxHp ? "heal" : "draw";
      }
      if (mode === "heal") await this.heal(p, 1, null);
      else this.drawCards(p, 2, true);
      p.maxHp = Math.max(1, p.maxHp - 1);
      p.hp = Math.min(p.hp, p.maxHp);
      this.gainSkill(p, "Stargazing");
      this.emitSkillUse(p, "Legacy");
      this.log(`${p.name} awakens Legacy, loses 1 maximum HP, and gains Stargazing.`);
      this.emit();
    }
    // Aura (Sun Ce awakening): 2 or less HP in Preparation.
    if (this.hasSkill(p, "Aura") && !this.isAwakened(p, "Aura")
      && p.hp <= 2) {
      this.markAwakened(p, "Aura");
      p.maxHp = Math.max(1, p.maxHp - 1);
      p.hp = Math.min(p.hp, p.maxHp);
      this.gainSkill(p, "Heroic");
      this.gainSkill(p, "Heroic Spirit");
      this.emitSkillUse(p, "Aura");
      this.log(`${p.name} awakens Aura, loses 1 maximum HP, and gains Heroic and Heroic Spirit.`);
      this.emit();
    }
    if (this.hasSkill(p, "Stargazing")) {
      if (this.humanControlled(p)) {
        await this.stargazing(p, { allowDecline: true });
      } else if (await this.yesNo(p, "Stargazing",
        "Look at the top cards of the deck and rearrange them (Stargazing)?", {})) {
        await this.stargazing(p);
      }
    }
    if (this.hasSkill(p, "Goddess of Luo River") && p.alive && !this.winner) {
      for (let i = 0; i < 30; i++) {
        const yes = await this.yesNo(p, "Goddess of Luo River",
          "Make a judgement. Black goes to your hand and you may repeat (Goddess of Luo River)?", {});
        if (!yes) break;
        const card = await this.revealJudgement(p, "Goddess of Luo River",
          (c) => !this.isRed(c));
        if (!card) break;
        if (!this.isRed(card)) {
          await this.exaltedCheck(p, card);
          p.hand.push(card);
          this.log(`${p.name} obtains ${cardLabel(card)} (Goddess of Luo River).`);
          this.emitCardTaken({
            skill: "Goddess of Luo River", fromSeat: null, toSeat: p.seat,
            card, cards: [card], zone: "center", faceDown: false,
          });
          this.emit();
        } else {
          await this.settleJudgement(p, card);
          break;
        }
      }
    }
    if (this.hasSkill(p, "Divine Wisdom") && p.hand.length && p.alive && !this.winner) {
      const yes = await this.yesNo(p, "Divine Wisdom",
        "Discard your whole hand. Heal 1 HP if you discarded more cards than your current HP (Divine Wisdom)?", {});
      if (yes) {
        const count = p.hand.length;
        const hpBefore = p.hp;
        this.discardFromHand(p, [...p.hand], "Divine Wisdom");
        this.log(`${p.name} discards the whole hand, ${count} cards (Divine Wisdom).`);
        if (count > hpBefore) await this.heal(p, 1, null);
      }
    }
    if (p.alive && !this.winner) await this.heroicSpirit(p);
  }

  async stargazing(p, opts = {}) {
    const x = Math.min(5, this.alivePlayers().length);
    // Short deck: the discard pile reshuffles into the deck
    // before any card is revealed, so the full X cards are
    // seen and arranged. Never a partial reveal, then shuffle.
    if (this.deck.length < x && this.discardPile.length) {
      this.deck = this.shuffle([...this.deck, ...this.discardPile]);
      this.discardPile = [];
      this.log("The discard pile is shuffled into a new deck.");
    }
    const count = Math.min(x, this.deck.length);
    if (!count) return;
    // Draw order: the top of the deck is the end of the array.
    const cards = this.deck.slice(-count).reverse();
    let top;
    let bottom;
    if (this.humanControlled(p)) {
      const answer = await this.askHuman(p, {
        kind: "stargazing", seat: p.seat, cards,
        allowDecline: !!opts.allowDecline,
      });
      if (opts.allowDecline && (answer.decline || answer.cancel)) return;
      this.emitSkillUse(p, "Stargazing", { log: false });
      const byUid = new Map(cards.map((c) => [c.uid, c]));
      top = (answer.top || []).map((uid) => byUid.get(uid)).filter(Boolean);
      bottom = (answer.bottom || []).map((uid) => byUid.get(uid)).filter(Boolean);
      const seen = new Set([...top, ...bottom].map((c) => c.uid));
      for (const card of cards) {
        if (!seen.has(card.uid)) top.push(card);
      }
    } else {
      const arranged = ai.arrangeStargazing(this, p, cards);
      top = arranged.top;
      bottom = arranged.bottom;
      await this.pause(300);
    }
    const rest = this.deck.slice(0, this.deck.length - count);
    // top[0] is drawn first, so it sits at the very end of the array.
    // bottom[0] is drawn first among the bottom cards.
    this.deck = [...[...bottom].reverse(), ...rest, ...[...top].reverse()];
    this.log(`${p.name} rearranges the top of the deck (Stargazing).`);
    this.emit();
  }

  passLightning(from, card) {
    for (let i = 1; i <= this.players.length; i++) {
      const q = this.players[(from.seat + i) % this.players.length];
      if (!q.alive || q.seat === from.seat) continue;
      if (q.judgement.some((c) => this.delayedName(c) === "Lightning")) continue;
      // Iron Curtain: a black Lightning cannot target Jia Xu, so
      // passing skips him to the next judgement zone. A red
      // Lightning may land on him. Flipped players still receive
      // it; it waits in their judgement zone through flip-back.
      if (this.ironCurtainBlocks(from, card, q)) {
        this.emitSkillUse(q, "Iron Curtain",
          { targetSeat: q.seat, log: false });
        this.log(`Lightning skips ${q.name} (Iron Curtain).`);
        continue;
      }
      q.judgement.push(card);
      this.log(`Lightning passes to ${q.name}.`);
      this.emit();
      return q.seat;
    }
    this.discardCard(card);
    this.log("Lightning has nowhere to pass and is discarded.");
    this.emit();
    return null;
  }

  async judgementPhase(p) {
    let skipPlay = false;
    p.flags.skipDrawPhase = false;
    // Delayed stack order: Lightning always first, then last placed
    // first (LIFO) for Acedia, Starvation, and any later delayed Spell.
    this.lastJudgementOrder = null;
    const lightning = p.judgement.filter((c) => this.delayedName(c) === "Lightning");
    const rest = p.judgement.filter((c) => this.delayedName(c) !== "Lightning").reverse();
    const ordered = [...lightning, ...rest];
    this.lastJudgementOrder = ordered.map((c) => this.delayedName(c));
    for (let index = 0; index < ordered.length; index++) {
      const card = ordered[index];
      if (!p.alive || this.winner) break;
      const idx = p.judgement.findIndex((c) => c.uid === card.uid);
      if (idx < 0) continue;
      p.judgement.splice(idx, 1);
      const spellName = this.delayedName(card);
      // The delayed Spell leaves the judgement zone and resolves
      // face up in the center. resolvingDelayedSpell holds it
      // for the UI until delayedSpellResolved names its
      // destination; the Negation window that follows carries
      // delayedCard so a Negation can sit beside it.
      this.resolvingDelayedSpell = {
        seat: p.seat, ownerSeat: p.seat, spellName,
        card, cardUid: card.uid, fromZone: "judgement",
        faceUp: true, index,
        judgementOrder: [...this.lastJudgementOrder],
      };
      this.emitStructured({ type: "delayedSpellResolving",
        ...this.resolvingDelayedSpell });
      this.log(`${spellName} resolves for ${p.name}.`);
      this.emit();
      if (spellName === "Lightning"
        && this.ironCurtainBlocks(null, card, p)) {
        this.emitSkillUse(p, "Iron Curtain",
          { targetSeat: p.seat, log: false });
        this.log(`Lightning cannot target ${p.name} (Iron Curtain) and passes on.`);
        const toSeat = this.passLightning(p, card);
        this.emitStructured({ type: "delayedSpellResolved",
          seat: p.seat, ownerSeat: p.seat, spellName,
          card, cardUid: card.uid, negated: false,
          outcome: "ironCurtain",
          destination: toSeat == null ? "discard" : `judgement:${toSeat}`,
          index, judgementOrder: [...this.lastJudgementOrder] });
        this.resolvingDelayedSpell = null;
        this.emit();
        continue;
      }
      const negated = await this.negationWindow(spellName, p.seat, null,
        { spellCard: card, delayed: true, delayedCard: card,
          delayedOwnerSeat: p.seat });
      let destination = "discard";
      let outcome = negated ? "negated" : "resolved";
      if (negated) {
        if (spellName === "Lightning") {
          const toSeat = this.passLightning(p, card);
          destination = toSeat == null
            ? "discard" : `judgement:${toSeat}`;
        } else {
          card.asDelayed = null;
          this.discardCard(card);
          this.log(`${spellName} is discarded.`);
          this.emit();
        }
      } else if (spellName === "Lightning") {
        const judgement = await this.revealJudgement(p, "Lightning",
          (c) => !(c.suit === "spade" && c.rank >= 2 && c.rank <= 9));
        const struck = !!judgement && judgement.suit === "spade"
          && judgement.rank >= 2 && judgement.rank <= 9;
        await this.settleJudgement(p, judgement, "Lightning");
        if (struck) {
          outcome = "struck";
          this.log(`Lightning strikes ${p.name} for 3 thunder damage.`);
          const cause = { cards: [card], taken: false };
          await this.dealDamage(p, 3, null,
            { cause, cardName: "Lightning", element: "thunder" });
          card.asDelayed = null;
          this.discardCause(cause);
          destination = cause.taken ? `hand:${p.seat}` : "discard";
        } else {
          outcome = "passed";
          const toSeat = this.passLightning(p, card);
          destination = toSeat == null
            ? "discard" : `judgement:${toSeat}`;
        }
      } else if (spellName === "Acedia") {
        const judgement = await this.revealJudgement(p, "Acedia",
          (c) => c.suit === "heart");
        if (!judgement || judgement.suit !== "heart") {
          skipPlay = true;
          outcome = "skipPlay";
          this.log(`${p.name} will skip the Play phase (Acedia).`);
        } else {
          outcome = "shakenOff";
          this.log(`${p.name} shakes off Acedia with a heart.`);
        }
        await this.settleJudgement(p, judgement, "Acedia");
        card.asDelayed = null;
        this.discardCard(card);
        this.emit();
      } else if (spellName === "Starvation") {
        const judgement = await this.revealJudgement(p, "Starvation",
          (c) => c.suit === "club");
        if (!judgement || judgement.suit !== "club") {
          p.flags.skipDrawPhase = true;
          outcome = "skipDraw";
          this.log(`${p.name} will skip the Draw phase (Starvation).`);
        } else {
          outcome = "shakenOff";
          this.log(`${p.name} shakes off Starvation with a club.`);
        }
        await this.settleJudgement(p, judgement, "Starvation");
        card.asDelayed = null;
        this.discardCard(card);
        this.emit();
      }
      this.emitStructured({ type: "delayedSpellResolved",
        seat: p.seat, ownerSeat: p.seat, spellName,
        card, cardUid: card.uid, negated, outcome, destination,
        index, judgementOrder: [...this.lastJudgementOrder] });
      this.resolvingDelayedSpell = null;
      this.emit();
    }
    return skipPlay;
  }

  async drawPhase(p) {
    if (this.hasSkill(p, "Assault") && p.general
      && p.general.name === "Zhang Liao") {
      const victims = () => this.alivePlayers()
        .filter((q) => q.seat !== p.seat && q.hand.length);
      if (victims().length) {
        const yes = this.humanControlled(p)
          || await this.yesNo(p, "Assault",
            "Use Assault? Skip drawing and take one hand card from " +
            "each of up to two other players.", {});
        if (yes && this.humanControlled(p)) {
          // One prompt picks one or two targets together, order
          // badges on the tiles. Cancel draws normally. The card
          // from each target is grabbed at random, no pick popup.
          const seats = victims().map((q) => q.seat);
          const chosen = await this.chooseTargets(p,
            "Assault: choose one or two players to take a hand " +
            "card from, then Confirm. Cancel draws normally.",
            seats, 1, Math.min(2, seats.length), "assault");
          if (chosen && chosen.length) {
            this.log(`${p.name} skips drawing and takes hand cards (Assault).`);
            for (const seat of chosen) {
              const target = this.players[seat];
              if (target.alive && target.hand.length) {
                await this.takeCardFrom(p, target, "assault",
                  `Take a hand card from ${target.name} (Assault)`);
              }
            }
            return;
          }
          // Cancelled: fall through and draw normally.
        } else if (yes) {
          this.log(`${p.name} skips drawing and takes hand cards (Assault).`);
          const takenFrom = new Set();
          for (let i = 0; i < 2; i++) {
            const seats = victims().filter((q) => !takenFrom.has(q.seat))
              .map((q) => q.seat);
            if (!seats.length) break;
            if (i === 1) {
              const more = await this.yesNo(p, "Assault",
                "Take a hand card from another player (Assault)?", {});
              if (!more) break;
            }
            const seat = await this.chooseTarget(p,
              "Take a hand card from whom (Assault)?", seats, "assault");
            takenFrom.add(seat);
            await this.takeCardFrom(p, this.players[seat], "assault",
              `Take a hand card from ${this.players[seat].name} (Assault)`);
          }
          return;
        }
      }
    }
    // Arise Again (Meng Huo): reveal X, hearts heal and discard, the
    // rest enter hand, instead of drawing. Draw-phase skill,
    // outside damage resolution: X is live lost HP here.
    if (this.hasSkill(p, "Arise Again") && p.hp < p.maxHp) {
      const x = p.maxHp - p.hp;
      const yes = await this.yesNo(p, "Arise Again",
        `Give up drawing and reveal the top ${x} cards. Each Heart heals you 1 HP (Arise Again)?`,
        {});
      if (yes) {
        const revealed = [];
        for (let i = 0; i < x; i++) {
          this.ensureDeck();
          if (!this.deck.length) break;
          revealed.push(this.deck.pop());
        }
        this.publicReveal = revealed.length
          ? { card: revealed[0], bySeat: p.seat, fromSeat: p.seat } : null;
        this.log(`${p.name} reveals ${revealed.map(cardLabel).join(", ")} (Arise Again).`);
        this.emit();
        await this.pause(400);
        const hearts = revealed.filter((c) => c.suit === "heart");
        const rest = revealed.filter((c) => c.suit !== "heart");
        for (const card of hearts) this.discardCard(card);
        if (hearts.length) await this.heal(p, hearts.length, null);
        p.hand.push(...rest);
        this.log(`${p.name} takes ${rest.length} revealed card${rest.length === 1 ? "" : "s"} into hand (Arise Again).`);
        this.emit();
        return;
      }
    }
    // Heroic Duo (Hu Lang Twin): judgement instead of drawing, obtain
    // it, opposite-color hand cards count as Duel this turn.
    if (this.hasSkill(p, "Heroic Duo")) {
      const yes = await this.yesNo(p, "Heroic Duo",
        "Forgo drawing and make a judgement. You obtain it, and hand cards of the opposite color count as Duel this turn (Heroic Duo)?",
        {});
      if (yes) {
        const card = await this.revealJudgement(p, "Heroic Duo", () => true);
        if (card) {
          await this.exaltedCheck(p, card);
          p.hand.push(card);
          p.flags.heroicDuoColor = this.isRed(card) ? "red" : "black";
          this.log(`${p.name} obtains ${cardLabel(card)}. ${p.flags.heroicDuoColor === "red" ? "Black" : "Red"} hand cards count as Duel this turn (Heroic Duo).`);
          this.emitCardTaken({
            skill: "Heroic Duo", fromSeat: null, toSeat: p.seat,
            card, cards: [card], zone: "center", faceDown: false,
          });
          this.emit();
        }
        return;
      }
    }
    let drawCount = 2;
    if (this.hasSkill(p, "Bared Bodied")) {
      const yes = await this.yesNo(p, "Bared Bodied",
        "Draw one fewer card. Your Attacks and Duels deal +1 damage this turn (Bared Bodied)?", {});
      if (yes) {
        p.flags.baredBodied = true;
        drawCount -= 1;
        this.log(`${p.name} draws one fewer card (Bared Bodied).`);
      }
    }
    if (this.hasSkill(p, "Heroic")) {
      const yes = await this.yesNo(p, "Heroic",
        "Draw one extra card (Heroic)?", {});
      if (yes) {
        drawCount += 1;
        this.log(`${p.name} draws an extra card (Heroic).`);
      }
    }
    let altruism = false;
    if (this.hasSkill(p, "Altruism")) {
      altruism = await this.yesNo(p, "Altruism",
        "Draw two extra cards. If your hand exceeds 5, you give half of it to the player with the fewest hand cards (Altruism)?",
        {});
      if (altruism) {
        drawCount += 2;
        this.log(`${p.name} draws two extra cards (Altruism).`);
      }
    }
    this.drawCards(p, Math.max(0, drawCount));
    if (altruism && p.hand.length > 5 && p.alive && !this.winner) {
      const giveCount = Math.floor(p.hand.length / 2);
      const others = this.alivePlayers().filter((q) => q.seat !== p.seat);
      if (others.length && giveCount > 0) {
        const fewest = Math.min(...others.map((q) => q.hand.length));
        const tied = others.filter((q) => q.hand.length === fewest);
        let recipient = tied[0];
        if (tied.length > 1) {
          const seat = await this.chooseTarget(p,
            "Give half your hand to whom (Altruism)?",
            tied.map((q) => q.seat), "give");
          recipient = this.players[seat] || recipient;
        }
        const cards = await this.chooseCards(p,
          `Give ${giveCount} hand cards to ${recipient.name} (Altruism)`,
          [...p.hand], giveCount, giveCount, "hand",
          { skillName: "Altruism", targetSeat: recipient.seat });
        this.removeFromHand(p, cards);
        recipient.hand.push(...cards);
        this.log(`${p.name} gives ${giveCount} cards to ${recipient.name} (Altruism).`);
        ai.observe(this, p.seat, recipient.seat, "helpful", 0.7);
        this.emitCardTaken({
          skill: "Altruism", fromSeat: p.seat, toSeat: recipient.seat,
          card: cards[0], cards: [...cards], zone: "hand",
          faceDown: p.seat !== this.humanSeat
            && recipient.seat !== this.humanSeat,
        });
        this.emit();
      }
    }
  }

  async discardPhase(p) {
    const limit = this.handLimit(p);
    const excess = Math.max(0, p.hand.length - limit);
    this.lastDiscardPhase = { seat: p.seat, cards: [],
      cardUids: [], limit, excess,
      handCountBefore: p.hand.length,
      handCountAfter: p.hand.length };
    this.emitStructured({ type: "discardPhaseStart", seat: p.seat,
      handCount: p.hand.length, limit, excess,
      handCounts: this.handCounts() });
    if (excess <= 0) {
      this.emitStructured({ type: "discardPhaseEnd", seat: p.seat,
        cards: [], cardUids: [], destination: "discard",
        skipped: false, reason: "withinLimit", limit, excess,
        handCountAfter: p.hand.length,
        handCounts: this.handCounts() });
      return;
    }
    if (this.hasSkill(p, "Composure") && !p.flags.usedAttackThisTurn) {
      const yes = await this.yesNo(p, "Composure",
        "Skip the Discard phase (Composure)?", {});
      if (yes) {
        this.log(`${p.name} skips the Discard phase (Composure).`);
        this.emitStructured({ type: "discardPhaseEnd", seat: p.seat,
          cards: [], cardUids: [], destination: "discard",
          skipped: true, reason: "Composure", limit, excess,
          handCountAfter: p.hand.length,
          handCounts: this.handCounts() });
        return;
      }
    }
    const cards = await this.chooseCards(p,
      `Discard ${excess} card${excess > 1 ? "s" : ""} down to ${limit} card${limit === 1 ? "" : "s"} (hand limit)`,
      [...p.hand], excess, excess, "hand", { skillName: "Discard Phase" });
    const chosen = (cards || []).filter((c) =>
      p.hand.some((h) => h.uid === c.uid));
    this.discardFromHand(p, chosen, "Discard Phase");
    this.lastDiscardPhase = { seat: p.seat, cards: [...chosen],
      cardUids: chosen.map((c) => c.uid), limit, excess,
      handCountBefore: limit + excess,
      handCountAfter: p.hand.length };
    // Card identities are public here: discard phase cards fly
    // face up to the discard pile.
    this.emitStructured({ type: "discardPhaseCards", seat: p.seat,
      cards: [...chosen], cardUids: chosen.map((c) => c.uid),
      destination: "discard", limit, excess,
      handCountAfter: p.hand.length,
      handCounts: this.handCounts() });
    this.log(`${p.name} discards ${chosen.length} card${chosen.length > 1 ? "s" : ""}.`);
    this.emitStructured({ type: "discardPhaseEnd", seat: p.seat,
      cards: [...chosen], cardUids: chosen.map((c) => c.uid),
      destination: "discard", skipped: false, reason: null,
      limit, excess, handCountAfter: p.hand.length,
      handCounts: this.handCounts() });
  }

  async stabilizationCheck(turnPlayer) {
    // Stabilization (Shuang Zhang): at the end of another player's
    // Discard Phase, give one discarded card back, then may obtain
    // the remaining discarded cards.
    const record = this.lastDiscardPhase;
    if (!record || record.seat !== turnPlayer.seat) return;
    const discarded = record.cards.filter((c) =>
      this.discardPile.some((d) => d.uid === c.uid));
    if (!discarded.length || this.winner) return;
    const shuang = this.players.find((q) => q.alive
      && q.seat !== turnPlayer.seat
      && this.hasSkill(q, "Stabilization"));
    if (!shuang) return;
    let giveBack;
    if (this.humanControlled(shuang)) {
      if (discarded.length === 1) {
        // Prompt collapse: Confirm the skill and the sole
        // discard returns automatically. No selection popup.
        const yes = await this.yesNo(shuang, "Stabilization",
          `Give ${cardLabel(discarded[0])} back to ${turnPlayer.name} (Stabilization)?`,
          { mode: "give", targetSeat: turnPlayer.seat });
        if (!yes) return;
        giveBack = discarded[0];
      } else {
        const chosen = await this.optionalChooseCards(shuang,
          "Stabilization",
          `Stabilization: select one discarded card to give back to ${turnPlayer.name}. Confirm returns it and you obtain the rest.`,
          discarded, 1, 1, "discard",
          { targetSeat: turnPlayer.seat },
          { mode: "give", targetSeat: turnPlayer.seat });
        if (!chosen) return;
        giveBack = chosen[0] || discarded[0];
      }
    } else {
      const yes = await this.yesNo(shuang, "Stabilization",
        `Give one of ${turnPlayer.name}'s discarded cards back to them, then obtain the rest (Stabilization)?`,
        { mode: "give", targetSeat: turnPlayer.seat });
      if (!yes) return;
      const sorted = [...discarded].sort((a, b) =>
        ai.cardKeepValue(this, shuang, a)
        - ai.cardKeepValue(this, shuang, b));
      giveBack = ai.attitude(this, shuang, turnPlayer) >= 2
        ? sorted[sorted.length - 1] : sorted[0];
    }
    const removeFromDiscard = (card) => {
      const idx = this.discardPile.findIndex((c) => c.uid === card.uid);
      if (idx >= 0) this.discardPile.splice(idx, 1);
    };
    removeFromDiscard(giveBack);
    turnPlayer.hand.push(giveBack);
    this.log(`${shuang.name} gives ${cardLabel(giveBack)} back to ${turnPlayer.name} (Stabilization).`);
    this.emitCardTaken({
      skill: "Stabilization", fromSeat: shuang.seat,
      toSeat: turnPlayer.seat, card: giveBack,
      cards: [giveBack], zone: "discard", faceDown: false,
    });
    const remaining = discarded.filter((c) => c.uid !== giveBack.uid
      && this.discardPile.some((d) => d.uid === c.uid));
    if (remaining.length) {
      // Human Confirm already committed to the whole skill:
      // return one, obtain the rest, no second prompt.
      const obtain = true;
      if (obtain) {
        for (const card of remaining) removeFromDiscard(card);
        shuang.hand.push(...remaining);
        this.log(`${shuang.name} obtains ${remaining.length} discarded card${remaining.length > 1 ? "s" : ""} (Stabilization).`);
        this.emitCardTaken({
          skill: "Stabilization", fromSeat: turnPlayer.seat,
          toSeat: shuang.seat, card: remaining[0],
          cards: [...remaining], zone: "discard", faceDown: false,
        });
      }
    }
    this.emit();
  }

  async finalPhase(p) {
    // Q24: Final Phase skills resolve with the turn player's own
    // skill first, then other players' Final Phase skills in seating
    // order. Dauntless triggers at the Final Phase of another
    // player's turn, after the Discard Phase.
    if (this.hasSkill(p, "Beauty Outshining the Moon") && p.alive) {
      const yes = await this.yesNo(p, "Beauty Outshining the Moon",
        "Draw a card (Beauty Outshining the Moon)?", {});
      if (yes) {
        this.log(`${p.name} draws a card (Beauty Outshining the Moon).`);
        this.drawCards(p, 1, true);
      }
    }
    // Delegation (Liu Shan): after skipping the Play Phase, discard a
    // hand card to grant another player an extra turn.
    if (p.alive && p.flags.delegationSkipped && p.hand.length
      && !this.winner) {
      const others = this.alivePlayers().filter((q) => q.seat !== p.seat);
      if (others.length) {
        // Collapsed prompt: discard card and general selected at
        // the same time, one Confirm grants the extra turn.
        // Decline spends nothing.
        const picked = await this.optionalChooseCardAndTarget(p,
          "Delegation", {
            title: "Discard a hand card to grant an extra turn (Delegation). Select a card and a general, Confirm, or Decline.",
            promptText: "Discard a hand card to grant another player an extra turn.",
            cards: [...p.hand],
            seats: others.map((q) => q.seat),
            purpose: "delegation",
            ctx: { mode: "grant", noSkillBroadcast: true },
            cardHint: "Delegation discards a hand card.",
          });
        if (picked && p.hand.some((c) => c.uid === picked.cost[0].uid)) {
          const { seat, cost } = picked;
          this.emitSkillUse(p, "Delegation",
            { targetSeat: seat, log: false });
          this.discardFromHand(p, cost, "Delegation");
          this.grantExtraTurn(seat);
          this.log(`${p.name} grants ${this.players[seat].name} an extra turn (Delegation).`);
          ai.observe(this, p.seat, seat, "helpful", 1);
        }
      }
    }
    // Breakdown (Dong Zhuo): only when his HP is strictly
    // higher than another living player's HP. Tied for lowest
    // counts as lowest, so 3 HP against another 3 HP does not
    // trigger. Lose 1 HP or 1 maximum HP.
    if (p.alive && this.hasSkill(p, "Breakdown") && !this.winner) {
      const lowest = Math.min(...this.alivePlayers().map((q) => q.hp));
      if (p.hp > lowest) {
        // Bot sequence (ai.decideBreakdown): above 5 HP,
        // alternate lose HP and lose maximum HP, turn 1 HP,
        // turn 2 maximum HP, turn 3 HP if full else maximum HP,
        // then alternate while above 5. At 5 HP or below,
        // including exactly 5, lose HP. The human prompt
        // defaults to the same suggestion.
        const suggested = ai.decideBreakdown(this, p);
        let mode;
        if (this.humanControlled(p)) {
          mode = await this.chooseOption(p,
            "Lose 1 HP or reduce maximum HP by 1 (Breakdown)",
            [{ id: "hp", label: "Lose 1 HP" },
             { id: "maxHp", label: "Reduce maximum HP by 1" }],
            suggested,
            { skillName: "Breakdown" });
        } else {
          mode = suggested;
        }
        if (p.hp > 5) {
          p.breakdownAbove5 = (p.breakdownAbove5 || 0) + 1;
          p.breakdownLastMode = mode;
        } else {
          p.breakdownAbove5 = 0;
          p.breakdownLastMode = null;
        }
        this.emitSkillUse(p, "Breakdown", { log: false });
        if (mode === "maxHp") {
          p.maxHp = Math.max(1, p.maxHp - 1);
          p.hp = Math.min(p.hp, p.maxHp);
          this.log(`${p.name} reduces maximum HP to ${p.maxHp} (Breakdown).`);
          this.emit();
        } else {
          this.log(`${p.name} loses 1 HP (Breakdown).`);
          await this.loseHp(p, 1, p);
        }
      }
    }
    // Entrenched (Cao Ren): flip face-down, draw 4, discard 1; an
    // equipment discard may be equipped instead.
    if (p.alive && this.hasSkill(p, "Entrenched") && !p.flipped
      && !this.winner) {
      const yes = await this.yesNo(p, "Entrenched",
        "Flip your general face-down, draw 4 cards, then discard 1. You will skip your next turn (Entrenched)?",
        { mode: "flip" });
      if (yes) {
        this.setFlipped(p, true, "Entrenched");
        this.drawCards(p, 4, true);
        this.log(`${p.name} draws 4 cards (Entrenched).`);
        if (p.hand.length) {
          const cost = await this.chooseCards(p,
            "Discard a card (Entrenched). Equipment may be equipped instead.",
            [...p.hand], 1, 1, "hand", { skillName: "Entrenched" });
          const card = cost && cost[0];
          // Unreachable with a valid prompt answer. Guard so a
          // malformed answer cannot crash the Final Phase or
          // skip the Dauntless and Inspiring checks below.
          if (card) {
          let equip = false;
          if (card && card.type === "Equipment") {
            if (this.humanControlled(p)) {
              const id = await this.chooseOption(p,
                `${cardLabel(card)} (Entrenched)`,
                [{ id: "equip", label: "Equip it" },
                 { id: "discard", label: "Discard it" }],
                "discard", { skillName: "Entrenched",
                  noSkillBroadcast: true });
              equip = id === "equip";
            } else {
              equip = await this.yesNo(p, "Entrenched",
                `Equip ${cardLabel(card)} instead of discarding it (Entrenched)?`,
                { mode: "equip", noSkillBroadcast: true });
            }
          }
          this.removeFromHand(p, [card]);
          if (equip) {
            this.equipCard(p, card);
          } else {
            this.discardCard(card);
            this.emitDiscardCost(p, [card], "Entrenched");
            this.log(`${p.name} discards ${cardLabel(card)} (Entrenched).`);
          }
          }
        }
        this.emit();
      }
    }
    if (!this.winner) await this.dauntlessCheck(p);
    // Inspiring (Zhou Tai): at the end of a player's Final Phase, if
    // they hold no hand cards, Zhou Tai may lose 1 HP to let them
    // draw 2. Self-target is allowed: Zhou Tai ending his own
    // Final Phase empty-handed may inspire himself.
    if (!this.winner && p.alive && p.hand.length === 0) {
      const zhou = this.players.find((q) => q.alive
        && this.hasSkill(q, "Inspiring"));
      if (zhou) {
        const yes = await this.yesNo(zhou, "Inspiring",
          `Lose 1 HP to let ${p.name} draw 2 cards (Inspiring)?`,
          { targetSeat: p.seat });
        if (yes) {
          const result = await this.loseHp(zhou, 1, zhou);
          this.log(`${zhou.name} loses 1 HP so ${p.name} draws 2 cards (Inspiring).`);
          if (!result.died && p.alive && !this.winner) {
            this.drawCards(p, 2, true);
          }
        }
      }
    }
  }

  async dauntlessCheck(turnPlayer) {
    const yue = this.players.find((q) => q.alive
      && q.seat !== turnPlayer.seat && this.hasSkill(q, "Dauntless")
      && q.hand.some((c) => c.type === "Basic"));
    if (!yue || this.winner) return;
    // The target is fixed by the skill: the player whose Final
    // Phase this is. Yue Jin never chooses a Dauntless target.
    const target = turnPlayer;
    const basics = yue.hand.filter((c) => c.type === "Basic");
    const cost = await this.optionalChooseCards(yue, "Dauntless",
      `Discard a Basic card. ${target.name} discards equipment of your choice or takes 1 damage (Dauntless). Select a card, Confirm, or Decline.`,
      basics, 1, 1, "hand", { targetSeat: target.seat },
      { targetSeat: target.seat });
    if (!cost) return;
    this.discardFromHand(yue, cost, "Dauntless");
    this.log(`${yue.name} pressures ${target.name} (Dauntless).`);
    ai.observe(this, yue.seat, target.seat, "hostile", 0.7);
    if (this.equipCards(target).length) {
      // Q24: Yue Jin chooses which equipment card is discarded.
      let card;
      if (this.equipCards(target).length === 1) {
        // One equipment card leaves no choice to prompt for.
        card = this.equipCards(target)[0];
      } else if (this.humanControlled(yue)) {
        const chosen = await this.chooseCards(yue,
          `Choose an equipment card for ${target.name} to discard (Dauntless)`,
          this.equipCards(target), 1, 1, "equipment",
          { skillName: "Dauntless", targetSeat: target.seat });
        card = chosen[0];
      } else {
        card = [...this.equipCards(target)].sort(
          (a, b) => ai.equipmentValue(b) - ai.equipmentValue(a))[0];
      }
      const slot = this.slotOf(target, card);
      this.loseEquipment(target, slot, "discard");
      this.log(`${target.name} discards ${cardLabel(card)} (Dauntless).`);
    } else {
      await this.dealDamage(target, 1, yue, { cardName: "Dauntless" });
    }
  }
}
