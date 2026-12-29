// Sanguosha Standard game engine. No DOM, no timers of its own.
// Human decisions go through adapter.ask per docs/design/BUILD_CONTRACT.md.
// Bots decide through src/ai.js. In allBots mode adapter.ask is never
// called and adapter.delay is skipped, so self-play runs at full speed.

import { GENERALS, buildDeck, IDENTITIES, MONARCH_DRAFT_NAMES, SUITS, rankLabel } from "./data.js";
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
  "Barbarian Invasion", "Raining Arrows", "Lightning", "Acedia"]);
// Single-target Spells the caster wants to land. With the auto-skip
// setting on, the human is never prompted to Negate one of these
// when he played it himself, since playing Negation would only
// cancel his own Spell. Area Spells are separate below: the caster
// may want to Negate one for an ally, or deny an opponent, so other
// players' windows always prompt. Self-harming and delayed Spells
// (Acedia, Lightning, Starvation) are deliberately absent: those
// windows always prompt.
const AUTO_SKIP_OWN_SPELLS = new Set(["Steal", "Burning Bridges", "Duel",
  "Something from Nothing", "Borrowed Sword"]);
const AREA_SPELLS = new Set(["Barbarian Invasion", "Raining Arrows",
  "Peach Garden", "Bumper Harvest"]);
// Area Spells whose effect on the human is purely beneficial:
// a card pick or a heal. The human's own window auto-skips
// whoever cast them; other players' windows still prompt, so
// denying an opponent stays possible.
const BENEFICIAL_AREA_SPELLS = new Set(["Peach Garden",
  "Bumper Harvest"]);

export class Game {
  constructor({ adapter = {}, rng = Math.random, playerCount = 5, humanSeat = 0, allBots = false } = {}) {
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
    this.aiMinds = null;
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
    const full = { type: "cardTaken", ...event };
    this.lastCardTaken = full;
    if (this.adapter.onCardTaken) this.adapter.onCardTaken(full);
  }
  // Structured bulk-discard event: elimination cleanup and the
  // Monarch-kills-Minister penalty send every zone card to the
  // discard pile with no per-card log line, so the UI needs the
  // count to fly them there.
  emitCardsDiscarded(seat, count, reason) {
    if (!count) return;
    const event = { type: "cardsDiscarded", seat, count, reason };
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
  emitDamage(seat, amount, sourceSeat, kind) {
    const event = { type: "damage", seat, amount,
      sourceSeat: sourceSeat != null ? sourceSeat : null, kind };
    this.lastDamage = event;
    if (this.adapter.onDamage) this.adapter.onDamage(event);
  }
  emitSowingDistrust(type, extra = {}) {
    const state = this.sowingDistrust || {};
    const event = { type, zhouSeat: state.zhouSeat ?? null,
      targetSeat: state.targetSeat ?? null,
      chosenSuit: state.chosenSuit ?? null, ...extra };
    if (this.adapter.onSowingDistrust) {
      this.adapter.onSowingDistrust(event);
    }
    this.emit();
    return event;
  }
  log(text) {
    this.logLines.push(text);
    if (this.logLines.length > 600) this.logLines.shift();
    this.emit();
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
    return !!(p && p.general && p.general.skills.some((s) => s.name === name));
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
    if (this.hasSkill(from, "Militia") && from.hp > 2) d -= 1;
    if (to.equipment.plusMount) d += 1;
    if (this.hasSkill(to, "Militia") && to.hp <= 2) d += 1;
    return Math.max(1, d);
  }
  attackRange(seat) {
    const p = this.players[seat];
    return p.equipment.weapon ? p.equipment.weapon.range : 1;
  }
  canAttack(fromSeat, toSeat) {
    if (fromSeat === toSeat) return false;
    const to = this.players[toSeat];
    if (!to.alive) return false;
    if (this.hasSkill(to, "Empty Fortress Stratagem") && to.hand.length === 0) return false;
    return this.distance(fromSeat, toSeat) <= this.attackRange(fromSeat);
  }

  assignGeneral(p, general, isMonarch) {
    p.general = general;
    p.name = general.name;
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
      stats: freshStats(),
    }));
    ai.initMinds(this);
    this.firstEliminationDone = false;
    const monarchSeat = roles.indexOf("Monarch");
    this.currentSeat = monarchSeat;
    const humanRole = this.allBots ? null : roles[this.humanSeat];
    this.setup = { step: 1, humanRole, monarchSeat, monarchGeneral: null };
    this.phase = "Setup";
    this.deck = this.shuffle(buildDeck());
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
    let pool = this.shuffle(GENERALS);
    this.draftOptions = [];
    const monarchPlayer = this.players[monarchSeat];
    this.setup.step = 2;
    if (this.adapter.onSetup) {
      await this.adapter.onSetup({
        step: 2, humanRole, monarchSeat, monarchGeneral: null,
      });
    }
    const trio = MONARCH_DRAFT_NAMES
      .map((name) => GENERALS.find((g) => g.name === name));
    const rest = pool.filter((g) => !MONARCH_DRAFT_NAMES.includes(g.name));
    // Cao Cao, Liu Bei, and Sun Quan always sit on the top row, in
    // that order, with the 2 randomly drawn generals below them.
    const monarchOptions = [...trio, ...rest.slice(0, 2)];
    this.draftOptions.push({
      seat: monarchSeat, role: "Monarch",
      optionIds: monarchOptions.map((g) => g.id),
    });
    let monarchChosen;
    if (monarchPlayer.isHuman && this.adapter.humanPickGeneral) {
      const id = await this.adapter.humanPickGeneral(monarchOptions, {
        role: "Monarch", monarchGeneral: null,
      });
      monarchChosen = monarchOptions.find((g) => g.id === id) ||
        monarchOptions[0];
    } else {
      monarchChosen = ai.pickGeneral(monarchOptions, "Monarch", null,
        this.rng, { seat: monarchSeat, monarchSeat,
          playerCount: this.playerCount });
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
    this.setup.step = 3;
    if (this.adapter.onSetup) {
      await this.adapter.onSetup({
        step: 3, humanRole, monarchSeat,
        monarchGeneral: this.setup.monarchGeneral,
      });
    }
    const choices = new Map();
    for (const { player: p, options } of dealt) {
      if (!p.isHuman) {
        choices.set(p.seat, ai.pickGeneral(options, p.role,
          this.setup.monarchGeneral, this.rng,
          { seat: p.seat, monarchSeat, playerCount: this.playerCount }));
      }
    }
    const humanDeal = dealt.find(({ player: p }) => p.isHuman);
    if (humanDeal && this.adapter.humanPickGeneral) {
      const id = await this.adapter.humanPickGeneral(humanDeal.options, {
        role: humanDeal.player.role,
        monarchGeneral: this.setup.monarchGeneral,
      });
      choices.set(humanDeal.player.seat,
        humanDeal.options.find((g) => g.id === id) || humanDeal.options[0]);
    } else if (humanDeal) {
      choices.set(humanDeal.player.seat, humanDeal.options[0]);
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
    while (!this.winner && this.turnCount < maxTurns) {
      const p = this.current();
      if (p.alive) await this.takeTurn(p);
      if (this.winner) break;
      this.currentSeat = this.nextAliveSeat(this.currentSeat);
      this.turnCount++;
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
      p.hand.push(card);
      drawn.push(card);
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
  removeFromHand(p, cards) {
    const had = p.hand.length;
    const uids = new Set(cards.map((c) => c.uid));
    p.hand = p.hand.filter((c) => !uids.has(c.uid));
    if (had > 0 && p.hand.length === 0 && p.alive && this.started
      && this.hasSkill(p, "Second Wind")) {
      this.log(`${p.name} loses the last hand card and draws a card (Second Wind).`);
      this.drawCards(p, 1, true);
    }
    this.emit();
  }
  loseEquipment(p, slot, destination = "discard") {
    const card = p.equipment[slot];
    if (!card) return null;
    this.lastRemoved = { uid: card.uid, seat: p.seat,
      zone: "equipment" };
    p.equipment[slot] = null;
    if (destination === "discard") this.discardCard(card);
    else if (destination && destination.hand) destination.hand.push(card);
    if (p.alive && this.hasSkill(p, "Daredevil")) {
      this.log(`${p.name} loses equipment and draws 2 cards (Daredevil).`);
      this.drawCards(p, 2, true);
    }
    this.emit();
    return card;
  }
  discardFromHand(p, cards) {
    this.removeFromHand(p, cards);
    for (const card of cards) this.discardCard(card);
    this.emit();
  }
  // Single entry point to the discard pile. A card in resolution limbo can
  // be discarded, reshuffled into the deck, and discarded again by a later
  // target of the same effect. This guard keeps one physical copy.
  discardCard(card) {
    if (!card) return;
    if (this.discardPile.some((c) => c.uid === card.uid)) return;
    const deckIdx = this.deck.findIndex((c) => c.uid === card.uid);
    if (deckIdx >= 0) this.deck.splice(deckIdx, 1);
    this.discardPile.push(card);
  }

  // Take or discard one card from a target, chosen by the actor.
  // mode: "steal" and "take" go to the actor hand, "discard" and "frost"
  // go to the discard pile, "assault" takes a random hand card only.
  async takeCardFrom(actor, target, mode, title) {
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
        zones: ["hand", "equipment", "judgement"],
        targetHandCount: target.hand.length,
      });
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
    if (this.humanControlled(p)) {
      // ctx carries prompt data for the UI, such as targetSeat,
      // redirectSeats, or the Entourage and Influencing helperSeats
      // to arrow to. causeCards is reduced to uids and labels.
      const { causeCards, ...rest } = ctx || {};
      const answer = await this.askHuman(p, {
        kind: "yesNo", seat: p.seat, skillName, text, ...rest,
        botYes: ai.decideYesNo(this, p, skillName, ctx),
        ...(causeCards ? {
          causeCardUids: causeCards.map((c) => c.uid),
          causeCardLabels: causeCards.map((c) => cardLabel(c)),
        } : {}),
      });
      return !!answer.yes;
    }
    const yes = ai.decideYesNo(this, p, skillName, ctx);
    if (yes) await this.pause(300);
    return yes;
  }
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
        });
        const chosen = (answer.cardUids || [])
          .map((uid) => cards.find((c) => c.uid === uid)).filter(Boolean);
        const unique = [...new Map(chosen.map((c) => [c.uid, c])).values()];
        if (unique.length >= min && unique.length <= max) return unique;
      }
      return cards.slice(0, min);
    }
    return ai.cheapestCards(this, p, cards, min);
  }
  async chooseTarget(p, title, seats, purpose) {
    if (this.humanControlled(p)) {
      const answer = await this.askHuman(p, {
        kind: "chooseTarget", seat: p.seat, title, targetSeats: seats,
        purpose: purpose || null,
      });
      if (seats.includes(answer.target)) return answer.target;
      return seats[0];
    }
    return ai.chooseTarget(this, p, seats, purpose);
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
        ...(opts.extra || {}),
      });
      if (options.some((o) => o.id === answer.optionId)) return answer.optionId;
      return options[0].id;
    }
    return botOptionId;
  }

  // ---------- conversions and responses ----------
  cardAs(p, card, asName) {
    if (card.name === asName) return true;
    if (asName === "Attack") {
      if (this.hasSkill(p, "God of War") && this.isRed(card)) return true;
      if (this.hasSkill(p, "Braveheart") && card.name === "Dodge") return true;
    }
    if (asName === "Dodge") {
      if (this.hasSkill(p, "Empress Dowager") && !this.isRed(card)) return true;
      if (this.hasSkill(p, "Braveheart") && card.name === "Attack") return true;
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
    return false;
  }
  conversionSkill(p, card, asName) {
    if (card.name === asName) return null;
    if (asName === "Attack" && this.hasSkill(p, "God of War")) return "God of War";
    if ((asName === "Attack" || asName === "Dodge") && this.hasSkill(p, "Braveheart")) {
      return "Braveheart";
    }
    if (asName === "Dodge" && this.hasSkill(p, "Empress Dowager")) return "Empress Dowager";
    if (asName === "Peach" && this.hasSkill(p, "First Aid")) return "First Aid";
    if (asName === "Burning Bridges" && this.hasSkill(p, "Ambushment")) return "Ambushment";
    if (asName === "Acedia" && this.hasSkill(p, "Captivating")) return "Captivating";
    return null;
  }
  respondOptions(p, need, ctx = {}) {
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
    if (p.equipment.weapon && p.equipment.weapon.name === "Serpent Spear"
      && p.hand.length >= 2
      && (need === "Attack"
        // Zhao Yun may discard 2 hand cards as an Attack through
        // Serpent Spear, then convert that Attack to a Dodge through
        // Braveheart (Jason confirmed exception).
        || (need === "Dodge" && this.hasSkill(p, "Braveheart")))) {
      options.push({ cardUid: null, asName: "Serpent Spear",
        label: need === "Dodge" ? "Serpent Spear + Braveheart" : "Serpent Spear" });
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
    const ask = await this.yesNo(p, skillName,
      `Ask willing ${kingdom} players to play a ${need} for you (${skillName})?`,
      { kingdom, need, helperSeats, monarchSeat: p.seat,
        sourceSeat: base.sourceSeat, cardName: base.cardName });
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
        if (chosen && !options.some((o) => o.cardUid === uid)) chosen = null;
      } else if (ai.attitude(this, helper, p) >= 2.5) {
        // Bots try a free Eight Trigrams judgement before spending a card.
        trigrams = options.some((o) => o.asName === "Eight Trigrams");
        if (!trigrams) {
          chosen = options.filter((o) => o.cardUid)
            .map((o) => this.findHandOrEquip(helper, o.cardUid))
            .filter(Boolean)
            .sort((a, b) => ai.cardKeepValue(this, helper, a)
              - ai.cardKeepValue(this, helper, b))[0] || null;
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
        return { card: result, seat: helper.seat };
      };
      if (serpent) {
        const cards = this.humanControlled(helper)
          ? await this.chooseCards(helper,
            "Discard 2 hand cards as an Attack (Serpent Spear)",
            [...helper.hand], 2, 2, "hand",
            { skillName: "Serpent Spear", targetSeat: p.seat })
          : ai.cheapestCards(this, helper, helper.hand, 2);
        if (cards.length === 2) {
          this.discardFromHand(helper, cards);
          this.lastPlayed = { card: cards[0], bySeat: helper.seat };
          this.log(`${helper.name} discards 2 cards as an Attack for ${p.name} (Serpent Spear, ${skillName}).`);
          return helped(cards[0], "Serpent Spear");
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
        this.removeHandOrEquip(helper, chosen);
        this.discardCard(chosen);
        this.lastPlayed = { card: chosen, bySeat: helper.seat };
        this.log(`${helper.name} plays ${cardLabel(chosen)} as ${need} for ${p.name} (${skillName}).`);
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
    while (remaining > 0 && p.alive && !this.winner) {
      const remainingBefore = remaining;
      const helperCard = await this.monarchHelper(p, need, ctx, instance);
      if (helperCard) {
        played.push(helperCard.card);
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
          trigramsFailed: instance.trigramsFailedSeats.has(p.seat),
          trigramsTriedSeats: [...instance.trigramsTried],
        });
        const uids = answer.cardUids || [];
        if (!uids.length && !answer.asName) break;
        let progressed = false;
        if (uids.includes(null) || answer.asName === "Eight Trigrams"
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
            this.discardFromHand(p, cards);
            this.lastPlayed = { card: cards[0], bySeat: p.seat };
            this.log(need === "Dodge"
              ? `${p.name} discards 2 cards as an Attack, converted to a Dodge (Serpent Spear, Braveheart).`
              : `${p.name} discards 2 cards as an Attack (Serpent Spear).`);
            played.push(...cards);
            responders.push(p.seat);
            this.countResponsePlayed(p, need);
            remaining--;
            progressed = true;
          }
        }
        for (const uid of uids) {
          if (remaining <= 0) break;
          if (!uid) continue;
          const card = this.findHandOrEquip(p, uid);
          if (!card || !options.some((o) => o.cardUid === uid)) continue;
          this.spendResponseCard(p, card, need);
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
              this.spendResponseCard(p, card, need);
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
            this.discardFromHand(p, cards);
            this.lastPlayed = { card: cards[0], bySeat: p.seat };
            this.log(need === "Dodge"
              ? `${p.name} discards 2 cards as an Attack, converted to a Dodge (Serpent Spear, Braveheart).`
              : `${p.name} discards 2 cards as an Attack (Serpent Spear).`);
            played.push(...cards);
            responders.push(p.seat);
            this.countResponsePlayed(p, need);
            remaining--;
            instance = freshInstance();
            await this.pause(350);
            continue;
          }
        }
        break;
      }
    }
    return { success: remaining <= 0, played, responders };
  }
  spendResponseCard(p, card, need) {
    this.removeHandOrEquip(p, card);
    this.discardCard(card);
    this.lastPlayed = { card, bySeat: p.seat };
    const via = this.conversionSkill(p, card, need);
    this.log(card.name !== need
      ? `${p.name} plays ${cardLabel(card)} as ${need}${via ? ` (${via})` : ""}.`
      : `${p.name} plays ${cardLabel(card)}.`);
    if (need === "Attack" && this.currentSeat === p.seat) p.flags.usedAttackThisTurn = true;
    this.emit();
  }
  async eightTrigrams(p) {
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
    return ok;
  }

  // ---------- judgement ----------
  async revealJudgement(owner, reason, want) {
    this.ensureDeck();
    if (!this.deck.length) return null;
    let card = this.deck.pop();
    this.log(`${owner.name} reveals judgement card ${cardLabel(card)} (${reason}).`);
    this.emit();
    await this.pause(300);
    const sima = this.players.find((q) => q.alive && this.hasSkill(q, "Necromancy")
      && q.hand.length > 0);
    if (sima) {
      let replacement = null;
      if (this.humanControlled(sima)) {
        const yes = await this.yesNo(sima, "Necromancy",
          `Replace the judgement card ${cardLabel(card)} (${reason}) with a hand card (Necromancy)?`,
          { targetSeat: owner.seat, reason,
            judgementCardUid: card.uid, judgementCardLabel: cardLabel(card) });
        if (yes) {
          const chosen = await this.chooseCards(sima,
            "Choose a hand card to become the judgement card (Necromancy)",
            [...sima.hand], 1, 1, "hand",
            { skillName: "Necromancy", targetSeat: owner.seat });
          replacement = chosen[0] || null;
        }
      } else {
        replacement = ai.decideNecromancy(this, sima, card, want, owner.seat);
      }
      if (replacement) {
        this.removeFromHand(sima, [replacement]);
        this.discardCard(card);
        card = replacement;
        this.log(`${sima.name} replaces the judgement card with ${cardLabel(card)} (Necromancy).`);
        this.emit();
        await this.pause(300);
      }
    }
    return card;
  }
  async settleJudgement(owner, card) {
    if (!card) return;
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
        this.emit();
        return;
      }
    }
    this.discardCard(card);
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
        const yes = await this.yesNo(p, "Prudence",
          "Let another player draw a card (Prudence)?", {});
        // One trigger per HP recovered. Declining one does not
        // forfeit the next trigger in the same heal.
        if (!yes) continue;
        const seat = await this.chooseTarget(p,
          "Choose a player to draw a card (Prudence)",
          others.map((q) => q.seat), "prudence");
        const target = this.players[seat];
        const n = target.hand.length === 0 ? 2 : 1;
        this.log(`${p.name} lets ${target.name} draw ${n} card${n > 1 ? "s" : ""} (Prudence).`);
        this.drawCards(target, n, true);
      }
    }
    return actual;
  }

  peachOptions(p) {
    return this.handOrEquipCards(p)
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
  }
  async playPeachOn(rescuer, target, card, opts = {}) {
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
    if (target.role === "Monarch" && this.hasSkill(target, "Deliverance")
      && rescuer.seat !== target.seat && rescuer.kingdom === "Wu") {
      amount = 2;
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
  // {type:"dyingRescueStart", dyingSeat, rescuerSeats}
  // {type:"dyingRescueAsk", dyingSeat, rescuerSeat, rescuerIndex,
  //  needed}
  // {type:"dyingRescueEnd", dyingSeat, rescued}
  // The ask fires for every rescuer in order, Peach in hand or
  // not, so the border and thinking text travel around the table
  // the way the decision does in person. Nobody at the table
  // knows who holds a Peach, and the round must not leak it by
  // skipping empty hands.
  emitDyingRescue(event) {
    this.dyingRescueState = event;
    if (this.adapter.onDyingRescue) this.adapter.onDyingRescue(event);
    this.emit();
  }
  async dyingRescue(target) {
    this.log(`${target.name} is in the Dying State at ${target.hp} HP.`);
    // Rulebook (Jason confirmed over his Q19 answer): rescuers are
    // asked in turn order starting from the current turn player,
    // counterclockwise, with no second pass.
    const rescuers = this.orderFrom(this.currentSeat);
    this.emitDyingRescue({ type: "dyingRescueStart",
      dyingSeat: target.seat,
      rescuerSeats: rescuers.map((p) => p.seat) });
    try {
      for (let rescuerIndex = 0; rescuerIndex < rescuers.length;
          rescuerIndex++) {
        const rescuer = rescuers[rescuerIndex];
        let asked = false;
        while (target.hp <= 0 && target.alive && !this.winner) {
          const options = this.peachOptions(rescuer);
          // A rescuer who played part of the need is asked again
          // only while another Peach option remains. Asking again
          // with empty hands would be a false decision.
          if (asked && !options.length) break;
          asked = true;
          const needed = 1 - target.hp;
          this.emitDyingRescue({ type: "dyingRescueAsk",
            dyingSeat: target.seat, rescuerSeat: rescuer.seat,
            rescuerIndex, needed });
          let chosen = [];
          if (this.humanControlled(rescuer)) {
            // The human always gets the decision prompt, Peach in
            // hand or not. With no Peach or First Aid the options
            // list is empty, Confirm stays disabled, and Decline
            // is the working answer.
            const answer = await this.askHuman(rescuer, {
              kind: "respond", seat: rescuer.seat, need: "Peach",
              count: needed,
              // A rescuer may play fewer Peaches than the full need
              // and leave the rest to the next rescuer.
              minCount: 1, maxCount: needed, allowPartial: needed > 1,
              sourceSeat: null, cardName: "Dying State", options,
              targetSeat: target.seat, dyingSeat: target.seat, damage: 0,
            });
            chosen = (answer.cardUids || [])
              .map((uid) => options.some((o) => o.cardUid === uid)
                ? this.findHandOrEquip(rescuer, uid) : null).filter(Boolean);
          } else {
            // Every bot rescuer gets the same visible beat, Peach
            // in hand or not, so the round reads around the table
            // and empty hands stay hidden.
            await this.pause(450);
            chosen = ai.decidePeachRescue(this, rescuer, target, needed,
              options)
              .map((o) => this.findHandOrEquip(rescuer, o.cardUid))
              .filter(Boolean);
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
        dyingSeat: target.seat, rescued: target.hp > 0 });
    }
  }

  // opts: {cause:{cards,taken}, isAttack, attackRed, cardName}
  async dealDamage(target, amount, source, opts = {}) {
    if (!target.alive || amount <= 0 || this.winner) return { died: false };
    // Arrow, flight, border movement, and dwell all complete
    // before HP drops or the claw rakes. Bot targets who cannot
    // Dodge reach here with no pause of their own, which is how
    // damage used to render ahead of the arrow.
    await this.gate();
    if (!target.alive || this.winner) return { died: false };
    target.hp -= amount;
    this.addStat(target, "damageReceived", amount);
    if (source && source.seat !== target.seat) {
      this.addStat(source, "damageDealt", amount);
    }
    this.emitDamage(target.seat, amount,
      source ? source.seat : null, opts.cardName || "damage");
    const sourceText = source ? ` from ${source.name}` : " with no source";
    this.log(`${target.name} takes ${amount} damage${sourceText} (${target.hp}/${target.maxHp}).`);
    if (source && source.seat !== target.seat) {
      ai.observe(this, source.seat, target.seat, "hostile", amount);
    }
    this.emit();
    await this.pause(350);
    if (target.hp <= 0) {
      const rescued = await this.dyingRescue(target);
      if (!rescued) {
        await this.handleDeath(target, source);
        return { died: true };
      }
    }
    if (!target.alive || this.winner) return { died: !target.alive };
    if (this.hasSkill(target, "Legacy")) {
      for (let i = 0; i < amount && target.alive && !this.winner; i++) {
        const yes = await this.yesNo(target, "Legacy",
          "Look at the top 2 deck cards and distribute them (Legacy)?", {});
        if (yes) await this.legacyDistribute(target);
      }
    }
    if (this.hasSkill(target, "Treachery") && opts.cause && opts.cause.cards.length
      && !opts.cause.taken) {
      const yes = await this.yesNo(target, "Treachery",
        "Take the card that caused the damage (Treachery)?",
        { causeCards: opts.cause.cards });
      if (yes) {
        opts.cause.taken = true;
        for (const card of opts.cause.cards) {
          const idx = this.discardPile.findIndex((c) => c.uid === card.uid);
          if (idx >= 0) this.discardPile.splice(idx, 1);
          const deckIdx = this.deck.findIndex((c) => c.uid === card.uid);
          if (deckIdx >= 0) this.deck.splice(deckIdx, 1);
          card.asDelayed = null;
          if (!target.hand.some((c) => c.uid === card.uid)) target.hand.push(card);
        }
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
    if (this.hasSkill(target, "Retaliation") && source && source.alive
      && source.seat !== target.seat && this.allZoneCards(source).length) {
      const yes = await this.yesNo(target, "Retaliation",
        `Take one card from ${source.name} (Retaliation)?`,
        { targetSeat: source.seat });
      if (yes) {
        this.log(`${target.name} takes a card from ${source.name} (Retaliation).`);
        await this.takeCardFrom(target, source, "take",
          `Take one card from ${source.name} (Retaliation)`);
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
            this.discardFromHand(source, cards);
            this.log(`${source.name} discards 2 hand cards (Staunchness).`);
          } else {
            await this.dealDamage(source, 1, target, { cardName: "Staunchness" });
          }
        }
      }
    }
    if (this.hasSkill(target, "Triumphant") && opts.isAttack && opts.attackRed
      && source && source.alive && !this.winner) {
      // Q34: Triumphant is passive. Hua Xiong is never prompted. The
      // attacker chooses heal or draw, and at full HP draws at once
      // with no prompt.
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
    return { died: false };
  }

  async legacyDistribute(p) {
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
        cards,
        targetSeats: this.alivePlayers().map((q) => q.seat),
      });
      assignments = answer.assignments || [];
    } else {
      assignments = ai.distributeLegacy(this, p, cards);
      await this.pause(300);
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
    target.alive = false;
    target.eliminatedTurn = this.turnCount + 1;
    target.roleRevealed = true;
    target.hp = Math.min(target.hp, 0);
    this.log(`${target.name} is eliminated. The role was ${target.role}.`);
    const cards = this.allZoneCards(target);
    for (const card of cards) card.asDelayed = null;
    target.hand = [];
    target.judgement = [];
    for (const slot of EQUIP_SLOTS) target.equipment[slot] = null;
    for (const card of cards) this.discardCard(card);
    this.emitCardsDiscarded(target.seat, cards.length, "elimination");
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
        const penaltyCount = source.hand.length
          + this.equipCards(source).length;
        this.discardFromHand(source, [...source.hand]);
        for (const slot of EQUIP_SLOTS) {
          if (source.equipment[slot]) this.loseEquipment(source, slot, "discard");
        }
        this.emitCardsDiscarded(source.seat, penaltyCount,
          "ministerPenalty");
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
      const rescued = await this.dyingRescue(p);
      if (!rescued) {
        await this.handleDeath(p, sourceForDeath);
        return { died: true };
      }
    }
    return { died: false };
  }

  // ---------- Negation ----------
  // Returns true when the spell effect on this target is cancelled.
  // Each Negation restarts the reaction order from the current player.
  // Q5: windows open per target as that target resolves. A human who
  // holds no Negation is never prompted. On a multi-target Spell the
  // human prompt carries allowSkipRound: true (button reads Skip Negation for [Spell]); answering
  // { skipRound: true } (also accepted: { optionId: "skipRound" })
  // suppresses Negation prompts for every later target of this Spell
  // except when the effect is about to reach the human, who is then
  // prompted for Negation before their own response. Callers share one
  // skipState Set across the targets of a single multi-target Spell.
  async negationWindow(spellName, targetSeat, sourceSeat, opts = {}) {
    let negated = false;
    const skipState = opts.skipState || null;
    const forcePromptSeats = opts.forcePromptSeats || null;
    for (;;) {
      if (this.winner) break;
      let played = false;
      for (const q of this.orderFrom(this.currentSeat)) {
        const negation = q.hand.find((c) => c.name === "Negation");
        if (!negation) continue;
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
        if (this.humanControlled(q)) {
          const options = q.hand.filter((c) => c.name === "Negation")
            .map((c) => ({ cardUid: c.uid, asName: "Negation",
              cardName: c.name, suit: c.suit, rank: c.rank,
              zone: "hand", viaSkill: null, label: "Negation" }));
          const allowSkipRound = !!(opts.multiTarget && skipState
            && targetSeat !== q.seat);
          const answer = await this.askHuman(q, {
            kind: "respond", seat: q.seat, need: "Negation", count: 1,
            minCount: 1, maxCount: 1, allowPartial: false,
            sourceSeat, cardName: spellName, options,
            targetSeat, negated, damage: 0,
            multiTarget: !!opts.multiTarget, allowSkipRound,
          });
          if (allowSkipRound && (answer.skipRound
            || answer.optionId === "skipRound"
            || answer.asName === "Skip Round")) {
            skipState.add(q.seat);
            if (forcePromptSeats) forcePromptSeats.delete(q.seat);
            continue;
          }
          const uid = (answer.cardUids || [])[0];
          use = options.some((o) => o.cardUid === uid);
          if (use) {
            const card = q.hand.find((c) => c.uid === uid);
            this.removeFromHand(q, [card]);
            this.discardCard(card);
            this.lastPlayed = { card, bySeat: q.seat };
          }
        } else {
          use = ai.decideNegation(this, q, { spellName, targetSeat, sourceSeat, negated });
          if (use) {
            this.removeFromHand(q, [negation]);
            this.discardCard(negation);
            this.lastPlayed = { card: negation, bySeat: q.seat };
            await this.pause(350);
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
          this.log(negated
            ? `${q.name} plays Negation. ${spellName} is cancelled for ${target.name}.`
            : `${q.name} plays Negation against Negation. ${spellName} takes effect on ${target.name}.`);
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
    return negated;
  }
  async cultivationDraw(p) {
    if (p.alive && this.hasSkill(p, "Cultivation") && !this.winner) {
      this.log(`${p.name} draws a card (Cultivation).`);
      this.drawCards(p, 1, true);
    }
  }

  // ---------- Attack and Duel ----------
  discardCause(cause) {
    if (!cause || cause.taken || cause.discarded) return;
    cause.discarded = true;
    for (const card of cause.cards) this.discardCard(card);
    this.emit();
  }
  attackDamageBonus(attacker) {
    return attacker.flags && attacker.flags.baredBodied
      && this.currentSeat === attacker.seat ? 1 : 0;
  }

  async resolveAttack(attacker, target, attackCards, opts = {}) {
    // One landed credit per Attack card. Multi-target Attacks share
    // this record across targets, so damaging three targets with one
    // Sky Piercing Halberd Attack still lands once.
    const attackStat = opts.attackStat || { landedCounted: false };
    // Multi-target Attacks share one cause record, so Treachery taking
    // the card once stops every later target from discarding it again.
    const cause = opts.cause || { cards: attackCards, taken: false };
    const attackRed = attackCards.length > 0 && attackCards.every((c) => this.isRed(c));
    const attackBlack = attackCards.length > 0 && attackCards.every((c) => !this.isRed(c));
    const amount = 1 + (opts.damageBonus != null
      ? opts.damageBonus : this.attackDamageBonus(attacker));
    ai.observe(this, attacker.seat, target.seat, "hostile", 0.8);

    // Q10/Q11: Da Qiao Deflection redirects when she becomes the
    // target, before Cavalry, Yin-Yang Swords, armor, and Dodge.
    // The Attack target changes outright, so Green Dragon Blade
    // follow-ups below target the redirected player, not Da Qiao.
    if (this.hasSkill(target, "Deflection") && this.allZoneCards(target).length
      && target.judgement.length + target.hand.length + this.equipCards(target).length > 0) {
      const redirectSeats = this.alivePlayers()
        .filter((q) => q.seat !== attacker.seat && q.seat !== target.seat
          && this.distance(target.seat, q.seat) <= this.attackRange(target.seat)
          && !(this.hasSkill(q, "Empty Fortress Stratagem") && q.hand.length === 0))
        .map((q) => q.seat);
      const costCards = [...target.hand, ...this.equipCards(target)];
      if (redirectSeats.length && costCards.length) {
        const yes = await this.yesNo(target, "Deflection",
          `Discard a card to redirect this Attack (Deflection)?`,
          { redirectSeats });
        if (yes) {
          const cost = await this.chooseCards(target,
            "Discard a card (Deflection)", costCards, 1, 1, "handOrEquipment",
            { skillName: "Deflection", targetSeat: attacker.seat });
          const costCard = cost[0];
          const slot = this.slotOf(target, costCard);
          if (slot) this.loseEquipment(target, slot, "discard");
          else this.discardFromHand(target, [costCard]);
          const seat = await this.chooseTarget(target,
            "Redirect the Attack to whom (Deflection)?", redirectSeats, "deflection");
          const newTarget = this.players[seat];
          this.log(`${target.name} redirects the Attack to ${newTarget.name} (Deflection).`);
          ai.observe(this, target.seat, newTarget.seat, "hostile", 0.7);
          target = newTarget;
        }
      }
    }

    // Cavalry (general skill) resolves before Yin-Yang Swords (Q11).
    let cannotDodge = false;
    if (this.hasSkill(attacker, "Cavalry") && target.alive) {
      const yes = await this.yesNo(attacker, "Cavalry",
        `Make a judgement. Red stops ${target.name} from playing Dodge (Cavalry)?`,
        { targetSeat: target.seat });
      if (yes) {
        const card = await this.revealJudgement(attacker, "Cavalry",
          (c) => this.isRed(c));
        cannotDodge = !!card && this.isRed(card);
        await this.settleJudgement(attacker, card);
        if (cannotDodge) this.log(`${target.name} cannot play Dodge against this Attack (Cavalry).`);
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
        this.discardFromHand(target, cards);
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

    let dodged = false;
    let dodgeResponders = [];
    if (!cannotDodge && target.alive) {
      const count = this.hasSkill(attacker, "Unrivaled") ? 2 : 1;
      const response = await this.requestResponse(target, "Dodge", count, {
        sourceSeat: attacker.seat, cardName: "Attack",
        targetSeat: target.seat, armorIgnored, damage: amount,
      });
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
      if (attacker.equipment.weapon
        && attacker.equipment.weapon.name === "Green Dragon Blade"
        && attacker.alive && target.alive && !this.winner
        && this.respondOptions(attacker, "Attack").length) {
        const yes = await this.yesNo(attacker, "Green Dragon Blade",
          `Play another Attack on ${target.name} (Green Dragon Blade)?`,
          { targetSeat: target.seat });
        if (yes) {
          const response = await this.requestResponse(attacker, "Attack", 1, {
            sourceSeat: target.seat, cardName: "Green Dragon Blade",
            targetSeat: target.seat, damage: 1,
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
              { ...opts, cause: undefined, attackStat: undefined });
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
          const yes = await this.yesNo(attacker, "Rock Cleaving Axe",
            `Discard 2 cards to force the damage through (Rock Cleaving Axe)?`,
            { targetSeat: target.seat });
          if (yes) {
            const cards = await this.chooseCards(attacker,
              "Discard 2 cards (Rock Cleaving Axe)", pool, 2, 2, "handOrEquipment",
              { skillName: "Rock Cleaving Axe", targetSeat: target.seat });
            for (const card of cards) {
              const slot = this.slotOf(attacker, card);
              if (slot) this.loseEquipment(attacker, slot, "discard");
              else this.discardFromHand(attacker, [card]);
            }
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
      const yes = await this.yesNo(attacker, "Frost Sword",
        `Cancel the damage and discard 2 cards from ${target.name} (Frost Sword)?`,
        { targetSeat: target.seat });
      if (yes) {
        this.log(`${attacker.name} cancels the damage (Frost Sword).`);
        for (let i = 0; i < 2 && this.allZoneCards(target).length; i++) {
          await this.takeCardFrom(attacker, target, "frost",
            `Discard a card from ${target.name} (Frost Sword)`);
        }
        this.discardCause(cause);
        return { frost: true };
      }
    }

    // Q34 confirmed: Kirin Bow resolves when dealing damage, before
    // HP deduction, Dying resolution, and on-damage retaliation, and
    // before Pan Feng's after-dealing-damage Axe of Insanity.
    if (attacker.equipment.weapon
      && attacker.equipment.weapon.name === "Kirin Bow"
      && attacker.alive && target.alive && !this.winner
      && (target.equipment.plusMount || target.equipment.minusMount)) {
      const yes = await this.yesNo(attacker, "Kirin Bow",
        `Discard a mount from ${target.name} (Kirin Bow)?`,
        { targetSeat: target.seat });
      if (yes) {
        const mounts = ["plusMount", "minusMount"].filter((s) => target.equipment[s]);
        let slot = mounts[0];
        if (mounts.length > 1) {
          const id = await this.chooseOption(attacker,
            "Discard which mount (Kirin Bow)?",
            mounts.map((s) => ({
              id: s, label: cardLabel(target.equipment[s]),
              cardUid: target.equipment[s].uid, card: target.equipment[s],
            })), mounts[0],
            { skillName: "Kirin Bow", targetSeat: target.seat });
          slot = id;
        }
        this.log(`${attacker.name} discards ${target.name}'s mount (Kirin Bow).`);
        this.loseEquipment(target, slot, "discard");
      }
    }

    const result = await this.dealDamage(target, amount, attacker, {
      cause, isAttack: true, attackRed, cardName: "Attack",
    });
    if (!attackStat.landedCounted) {
      attackStat.landedCounted = true;
      this.addStat(attacker, "attacksLanded");
    }
    this.discardCause(cause);
    if (!target.alive || !attacker.alive || this.winner) return result;

    if (this.hasSkill(attacker, "Axe of Insanity") && this.equipCards(target).length
      && attacker.alive && target.alive && !this.winner) {
      const yes = await this.yesNo(attacker, "Axe of Insanity",
        `Move an equipment card from ${target.name} (Axe of Insanity)?`,
        { targetSeat: target.seat });
      if (yes) {
        const options = this.equipCards(target).map((card) => ({
          id: card.uid, label: cardLabel(card), cardUid: card.uid, card,
        }));
        const botCard = [...this.equipCards(target)].sort(
          (a, b) => ai.equipmentValue(b) - ai.equipmentValue(a))[0];
        const uid = options.length === 1 ? options[0].id
          : await this.chooseOption(attacker,
            "Move which equipment card (Axe of Insanity)?", options, botCard.uid,
            { skillName: "Axe of Insanity", targetSeat: target.seat });
        const card = this.equipCards(target).find((c) => c.uid === uid) || botCard;
        const slot = this.slotOf(target, card);
        const destId = await this.chooseOption(attacker,
          "Discard it or equip it (Axe of Insanity)?",
          [{ id: "discard", label: "Move it to the discard pile" },
           { id: "equip", label: "Move it to your equipment zone" }],
          attacker.equipment[slot]
            && ai.equipmentValue(attacker.equipment[slot]) >= ai.equipmentValue(card)
            ? "discard" : "equip",
          { skillName: "Axe of Insanity", targetSeat: target.seat });
        if (destId === "equip") {
          if (attacker.equipment[slot]) {
            this.loseEquipment(attacker, slot, "discard");
            this.emitCardsDiscarded(attacker.seat, 1,
              "equipmentReplaced");
          }
          this.loseEquipment(target, slot, attacker);
          const idx = attacker.hand.findIndex((c) => c.uid === card.uid);
          if (idx >= 0) attacker.hand.splice(idx, 1);
          attacker.equipment[slot] = card;
          this.log(`${attacker.name} takes ${cardLabel(card)} into the equipment zone (Axe of Insanity).`);
          this.emitCardTaken({
            skill: "Axe of Insanity", fromSeat: target.seat,
            toSeat: attacker.seat, card, cards: [card],
            zone: "equipment", faceDown: false,
          });
        } else {
          this.loseEquipment(target, slot, "discard");
          this.log(`${attacker.name} moves ${cardLabel(card)} to the discard pile (Axe of Insanity).`);
        }
        this.emit();
      }
    }
    return result;
  }

  async resolveDuel(first, second, opts = {}) {
    // first plays Attack first. Damage source is the other duelist.
    let responder = first;
    let other = second;
    const cause = opts.cause || { cards: [], taken: false };
    while (!this.winner && responder.alive && other.alive) {
      const count = this.hasSkill(other, "Unrivaled") ? 2 : 1;
      const damage = 1 + this.attackDamageBonus(other);
      const response = await this.requestResponse(responder, "Attack", count, {
        sourceSeat: other.seat, cardName: opts.cardName || "Duel",
        targetSeat: responder.seat, damage,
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

  equipCard(p, card) {
    const slot = card.subtype === "Weapon" ? "weapon"
      : card.subtype === "Armor" ? "armor"
        : card.mount === "+1" ? "plusMount" : "minusMount";
    if (p.equipment[slot]) {
      this.loseEquipment(p, slot, "discard");
      this.emitCardsDiscarded(p.seat, 1, "equipmentReplaced");
    }
    p.equipment[slot] = card;
    this.lastPlayed = { card, bySeat: p.seat };
    this.log(`${p.name} equips ${cardLabel(card)}.`);
    this.emit();
  }

  // ---------- Play phase actions ----------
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
      });
    };
    const others = this.alivePlayers().filter((q) => q.seat !== p.seat);
    const attackTargets = others.filter((q) => this.canAttack(p.seat, q.seat))
      .map((q) => q.seat);
    const crossbow = p.equipment.weapon && p.equipment.weapon.name === "Zhuge Crossbow";
    const attackLimited = p.attackedThisTurn && !crossbow
      && !this.hasSkill(p, "Battle Cry");

    // Conversion skills read hand and equipment zone, so an equipped
    // card can be played as Attack, Burning Bridges, or Acedia. An
    // equipped card offers only its conversion names, never itself.
    for (const card of this.handOrEquipCards(p)) {
      const inHand = p.hand.some((h) => h.uid === card.uid);
      const names = inHand ? [card.name] : [];
      for (const asName of ["Attack", "Burning Bridges", "Acedia"]) {
        if (asName !== card.name && this.cardAs(p, card, asName)
          && (inHand || this.conversionSkill(p, card, asName))) names.push(asName);
      }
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
          case "Attack": {
            if (attackLimited || !attackTargets.length) break;
            const halberd = p.equipment.weapon
              && p.equipment.weapon.name === "Sky Piercing Halberd"
              && p.hand.length === 1;
            add({ ...base, targetSeats: attackTargets,
              minTargets: 1, maxTargets: halberd ? 3 : 1 });
            break;
          }
          case "Peach":
            if (p.hp < p.maxHp) add(base);
            break;
          case "Duel": {
            const seats = others.filter((q) => !(this.hasSkill(q, "Empty Fortress Stratagem")
              && q.hand.length === 0)).map((q) => q.seat);
            if (seats.length) add({ ...base, targetSeats: seats });
            break;
          }
          case "Burning Bridges": {
            const seats = others.filter((q) => this.allZoneCards(q).length)
              .map((q) => q.seat);
            if (seats.length) add({ ...base, targetSeats: seats });
            break;
          }
          case "Steal": {
            const seats = others.filter((q) => this.allZoneCards(q).length
              && !this.hasSkill(q, "Modesty")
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
            if (!p.judgement.some((c) => this.delayedName(c) === "Lightning")) add(base);
            break;
          case "Acedia": {
            const seats = others.filter((q) => !this.hasSkill(q, "Modesty")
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
    if (this.hasSkill(p, "Lust") && !p.flags.lustUsed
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
  discardCostCards(p, cards) {
    for (const card of cards) {
      const slot = this.slotOf(p, card);
      if (slot) this.loseEquipment(p, slot, "discard");
      else if (p.hand.some((c) => c.uid === card.uid)) {
        this.discardFromHand(p, [card]);
      }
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
      } else {
        const choice = ai.choosePlay(this, p, actions);
        if (choice.endTurn || !choice.action) break;
        await this.executeAction(p, choice.action, choice.targets || [],
          choice.cardUids || []);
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
    const asName = action.asName || card.name;
    this.removeHandOrEquip(p, card);
    this.lastPlayed = { card, bySeat: p.seat };
    const targetNames = targets.map((seat) => this.players[seat].name).join(", ");
    const via = this.conversionSkill(p, card, asName);
    this.log(asName === card.name
      ? `${p.name} plays ${cardLabel(card)}${targetNames ? ` on ${targetNames}` : ""}.`
      : `${p.name} plays ${cardLabel(card)} as ${asName}${targetNames ? ` on ${targetNames}` : ""}${via ? ` (${via})` : ""}.`);
    this.emit();

    if (asName === "Attack") {
      this.addStat(p, "attacksPlayed");
      p.attackedThisTurn = true;
      p.flags.usedAttackThisTurn = true;
      const cause = { cards: [card], taken: false };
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
        await this.resolveAttack(p, target, [card], { cause, attackStat });
      }
      this.discardCause(cause);
      return;
    }
    if (asName === "Peach") {
      this.discardCard(card);
      await this.heal(p, 1, p);
      return;
    }
    if (card.type === "Equipment" && asName === card.name) {
      this.equipCard(p, card);
      return;
    }
    await this.resolveSpell(p, card, asName, targets);
  }

  async resolveSpell(p, card, asName, targets) {
    const cause = { cards: [card], taken: false };
    const finish = async () => {
      this.discardCause(cause);
    };
    // Q28: Cultivation applies to normal Spells only, and triggers when
    // using the Spell, after target selection and before resolution.
    // Delayed Spells (Lightning, Acedia) never trigger it.
    if (asName !== "Lightning" && asName !== "Acedia") {
      await this.cultivationDraw(p);
    }
    switch (asName) {
      case "Duel": {
        const target = this.players[targets[0]];
        ai.observe(this, p.seat, target.seat, "hostile", 0.9);
        const negated = await this.negationWindow("Duel", target.seat, p.seat);
        if (!negated && target.alive) {
          await this.resolveDuel(target, p, { cause, cardName: "Duel" });
        }
        await finish();
        break;
      }
      case "Burning Bridges": case "Steal": {
        const target = this.players[targets[0]];
        const negated = await this.negationWindow(asName, target.seat, p.seat);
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
        for (const target of order) {
          if (this.winner || !target.alive) continue;
          const negated = await this.negationWindow(asName, target.seat, p.seat,
            { multiTarget: true, skipState });
          if (negated) continue;
          const response = await this.requestResponse(target, need, 1, {
            sourceSeat: p.seat, cardName: asName, targetSeat: target.seat,
            damage: 1,
          });
          if (!response.success && target.alive) {
            await this.dealDamage(target, 1, p, { cause, cardName: asName });
          }
        }
        await finish();
        break;
      }
      case "Peach Garden": {
        const skipState = new Set();
        for (const target of this.orderFrom(p.seat)) {
          if (this.winner || !target.alive) continue;
          const negated = await this.negationWindow(asName, target.seat, p.seat,
            { multiTarget: true, skipState });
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
          const negated = await this.negationWindow(asName, target.seat, p.seat,
            { multiTarget: true, skipState, forcePromptSeats });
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
          if (this.humanControlled(target)) {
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
          });
          this.log(`${target.name} picks ${cardLabel(picked)} (Bumper Harvest).`);
          this.emitBumperHarvest("bumperHarvestPick", {
            chooserSeat: target.seat, chooserIndex,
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
        const negated = await this.negationWindow(asName, p.seat, p.seat);
        if (!negated && p.alive) this.drawCards(p, 2);
        await finish();
        break;
      }
      case "Borrowed Sword": {
        const holder = this.players[targets[0]];
        const negated = await this.negationWindow(asName, holder.seat, p.seat);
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
            const response = await this.requestResponse(holder, "Attack", 1, {
              sourceSeat: p.seat, cardName: "Borrowed Sword",
              targetSeat: holder.seat, victimSeat, damage: 1,
              promptText: `${p.name} plays Borrowed Sword on you to attack ${victim.name}. Play an Attack?`,
            });
            if (response.success) {
              const cards = response.played.filter(Boolean);
              for (const c of cards) {
                const idx = this.discardPile.findIndex((x) => x.uid === c.uid);
                if (idx >= 0) this.discardPile.splice(idx, 1);
              }
              await this.resolveAttack(holder, victim, cards,
                { damageBonus: 0 });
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
    if (skill === "Serpent Spear") {
      const cards = await this.costCards(p, cardUids, 2,
        "Discard 2 hand cards as an Attack (Serpent Spear)",
        "hand", "Serpent Spear");
      this.removeFromHand(p, cards);
      this.lastPlayed = { card: cards[0], bySeat: p.seat };
      this.addStat(p, "attacksPlayed");
      p.attackedThisTurn = true;
      p.flags.usedAttackThisTurn = true;
      const target = this.players[targets[0]];
      this.log(`${p.name} discards 2 cards as an Attack on ${target.name} (Serpent Spear).`);
      await this.resolveAttack(p, target, cards);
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
      for (const card of cards) {
        const slot = this.slotOf(p, card);
        if (slot) this.loseEquipment(p, slot, "discard");
        else if (p.hand.some((c) => c.uid === card.uid)) {
          this.discardFromHand(p, [card]);
        }
      }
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
      this.discardFromHand(p, cost);
      const target = this.players[targets[0]];
      this.log(`${p.name} heals ${target.name} (Prodigal Healer).`);
      await this.heal(target, 1, p);
      return;
    }
    if (skill === "Betrothment") {
      p.flags.betrothmentUsed = true;
      const cost = await this.costCards(p, cardUids, 2,
        "Discard 2 hand cards (Betrothment)", "hand", "Betrothment");
      this.discardFromHand(p, cost);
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
      this.discardCostCards(p, cost);
      // Q26: selection order decides. The first chosen male is the
      // Duel initiator, so the second chosen male plays Attack first.
      // No separate who-first prompt.
      const initiator = this.players[targets[0]];
      const responder = this.players[targets[1]];
      this.log(`${p.name} forces ${initiator.name} and ${responder.name} to Duel (Lust). ${responder.name} plays Attack first.`);
      ai.observe(this, p.seat, initiator.seat, "hostile", 0.6);
      ai.observe(this, p.seat, responder.seat, "hostile", 0.6);
      await this.resolveDuel(responder, initiator, { cardName: "Lust" });
      return;
    }
    if (skill === "Sowing Distrust") {
      p.flags.sowingUsed = true;
      const target = this.players[targets[0]];
      const suitOptions = ["spade", "heart", "club", "diamond"].map((suit) => ({
        id: suit, label: `${SUITS[suit].symbol} ${suit}`,
      }));
      this.sowingDistrust = { zhouSeat: p.seat, targetSeat: target.seat,
        chosenSuit: null };
      this.emitSowingDistrust("sowingDistrustStart");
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
      this.log(`${target.name} chooses ${SUITS[suit].symbol} ${suit} (Sowing Distrust).`);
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
  }

  // ---------- turn structure ----------
  async takeTurn(p) {
    this.addStat(p, "ownTurns");
    p.attackedThisTurn = false;
    p.flags = {};
    this.phase = "Preparation";
    this.log(`${p.name}'s turn.`);
    this.emit();
    if (!this.humanControlled(p)) await this.pause(450);
    await this.preparationPhase(p);
    if (!p.alive || this.winner) return;
    this.phase = "Judgement";
    this.emit();
    const skipPlay = await this.judgementPhase(p);
    if (!p.alive || this.winner) return;
    this.phase = "Draw";
    this.emit();
    await this.drawPhase(p);
    if (!p.alive || this.winner) return;
    this.phase = "Play";
    this.emit();
    if (skipPlay) {
      this.log(`${p.name} skips the Play phase (Acedia).`);
    } else {
      await this.playPhase(p);
    }
    if (!p.alive || this.winner) return;
    this.phase = "Discard";
    this.emit();
    await this.discardPhase(p);
    if (!p.alive || this.winner) return;
    this.phase = "Final";
    this.emit();
    await this.finalPhase(p);
  }

  async preparationPhase(p) {
    if (this.hasSkill(p, "Stargazing")) {
      const yes = await this.yesNo(p, "Stargazing",
        "Look at the top cards of the deck and rearrange them (Stargazing)?", {});
      if (yes) await this.stargazing(p);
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
        this.discardFromHand(p, [...p.hand]);
        this.log(`${p.name} discards the whole hand, ${count} cards (Divine Wisdom).`);
        if (count > hpBefore) await this.heal(p, 1, null);
      }
    }
  }

  async stargazing(p) {
    const x = Math.min(5, this.alivePlayers().length);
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
      });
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
      q.judgement.push(card);
      this.log(`Lightning passes to ${q.name}.`);
      this.emit();
      return;
    }
    this.discardCard(card);
    this.log("Lightning has nowhere to pass and is discarded.");
    this.emit();
  }

  async judgementPhase(p) {
    let skipPlay = false;
    const lightning = p.judgement.filter((c) => this.delayedName(c) === "Lightning");
    const rest = p.judgement.filter((c) => this.delayedName(c) !== "Lightning").reverse();
    for (const card of [...lightning, ...rest]) {
      if (!p.alive || this.winner) break;
      const idx = p.judgement.findIndex((c) => c.uid === card.uid);
      if (idx < 0) continue;
      p.judgement.splice(idx, 1);
      this.emit();
      const spellName = this.delayedName(card);
      const negated = await this.negationWindow(spellName, p.seat, null);
      if (negated) {
        if (spellName === "Lightning") this.passLightning(p, card);
        else {
          card.asDelayed = null;
          this.discardCard(card);
          this.log(`${spellName} is discarded.`);
          this.emit();
        }
        continue;
      }
      if (spellName === "Lightning") {
        const judgement = await this.revealJudgement(p, "Lightning",
          (c) => !(c.suit === "spade" && c.rank >= 2 && c.rank <= 9));
        const struck = !!judgement && judgement.suit === "spade"
          && judgement.rank >= 2 && judgement.rank <= 9;
        await this.settleJudgement(p, judgement);
        if (struck) {
          this.log(`Lightning strikes ${p.name} for 3 thunder damage.`);
          const cause = { cards: [card], taken: false };
          await this.dealDamage(p, 3, null, { cause, cardName: "Lightning" });
          card.asDelayed = null;
          this.discardCause(cause);
        } else {
          this.passLightning(p, card);
        }
      } else if (spellName === "Acedia") {
        const judgement = await this.revealJudgement(p, "Acedia",
          (c) => c.suit === "heart");
        if (!judgement || judgement.suit !== "heart") {
          skipPlay = true;
          this.log(`${p.name} will skip the Play phase (Acedia).`);
        } else {
          this.log(`${p.name} shakes off Acedia with a heart.`);
        }
        await this.settleJudgement(p, judgement);
        card.asDelayed = null;
        this.discardCard(card);
        this.emit();
      }
    }
    return skipPlay;
  }

  async drawPhase(p) {
    if (this.hasSkill(p, "Assault")) {
      const victims = () => this.alivePlayers()
        .filter((q) => q.seat !== p.seat && q.hand.length);
      if (victims().length) {
        const yes = await this.yesNo(p, "Assault",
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
    if (this.hasSkill(p, "Bared Bodied")) {
      const yes = await this.yesNo(p, "Bared Bodied",
        "Draw one fewer card. Your Attacks and Duels deal +1 damage this turn (Bared Bodied)?", {});
      if (yes) {
        p.flags.baredBodied = true;
        this.log(`${p.name} draws one fewer card (Bared Bodied).`);
        this.drawCards(p, 1);
        return;
      }
    }
    if (this.hasSkill(p, "Heroic")) {
      const yes = await this.yesNo(p, "Heroic",
        "Draw one extra card (Heroic)?", {});
      if (yes) this.log(`${p.name} draws an extra card (Heroic).`);
      this.drawCards(p, yes ? 3 : 2);
      return;
    }
    this.drawCards(p, 2);
  }

  async discardPhase(p) {
    const excess = p.hand.length - p.hp;
    if (excess <= 0) return;
    if (this.hasSkill(p, "Composure") && !p.flags.usedAttackThisTurn) {
      const yes = await this.yesNo(p, "Composure",
        "Skip the Discard phase (Composure)?", {});
      if (yes) {
        this.log(`${p.name} skips the Discard phase (Composure).`);
        return;
      }
    }
    const cards = await this.chooseCards(p,
      `Discard ${excess} card${excess > 1 ? "s" : ""} down to ${p.hp} HP`,
      [...p.hand], excess, excess, "hand", { skillName: "Discard Phase" });
    this.discardFromHand(p, cards);
    this.log(`${p.name} discards ${cards.length} card${cards.length > 1 ? "s" : ""}.`);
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
    if (!this.winner) await this.dauntlessCheck(p);
  }

  async dauntlessCheck(turnPlayer) {
    const yue = this.players.find((q) => q.alive
      && q.seat !== turnPlayer.seat && this.hasSkill(q, "Dauntless")
      && q.hand.some((c) => c.type === "Basic"));
    if (!yue || this.winner) return;
    // The target is fixed by the skill: the player whose Final
    // Phase this is. Yue Jin never chooses a Dauntless target.
    const target = turnPlayer;
    const yes = await this.yesNo(yue, "Dauntless",
      `Discard a Basic card. ${target.name} discards an equipment card of your choice or takes 1 damage (Dauntless)?`,
      { targetSeat: target.seat });
    if (!yes) return;
    const basics = yue.hand.filter((c) => c.type === "Basic");
    const cost = await this.chooseCards(yue,
      "Discard a Basic card (Dauntless)", basics, 1, 1, "hand",
      { skillName: "Dauntless", targetSeat: target.seat });
    this.discardFromHand(yue, cost);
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
