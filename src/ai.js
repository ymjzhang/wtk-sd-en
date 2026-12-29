// Bot heuristics, original code written for this game in the spirit of
// noname identity play. No noname code is copied.
//
// Model, in brief:
// - Each bot keeps a suspicion score for every other player. Positive means
//   rebel-like, negative means minister-like. Public hostile and helpful
//   acts move the score, weighted by how the observer already reads the
//   target. Attacking the Monarch is the loudest signal in the game.
// - Attitude turns suspicion plus the bot's own role into a friend or foe
//   value. Ministers protect the Monarch, Rebels focus the Monarch when a
//   kill looks viable, the Monarch stays cautious with unknowns early, and
//   the Turncoat balances the table and saves the Monarch for last. In
//   8-player games, Rebels spend the first three rounds hitting
//   minister-like players first, so the Monarch gets room to breathe
//   instead of eating early focus fire (see earlyRebelShift).
// - Cards carry keep-values that shift with health, hand size, duplicates,
//   and conversion skills. Responses spend cheap cards first and save
//   Dodge, Peach, and Negation against lethal or high value threats.
// - Play phase choices score every legal action and target, including kill
//   setup, equipment upgrades, distance, and discard pressure. A bot ends
//   its turn when nothing clears the value threshold.
// - Target scoring prices public defenses in expected value: armor, hand
//   count, health, conversion skills, Monarch helpers, and weapon
//   follow-ups. A black Attack into Nio Shield scores as wasted, since
//   the shield returns it before Dodge, unless a pre-shield effect such
//   as Yin-Yang Swords still pays out. Hidden hands are probabilities
//   from deck composition, never read directly.

import { SUITS } from "./data.js";

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Random tie-breaking. Near-equal scores used to resolve to the first
// seat or card in list order, and the human sits in seat 0, so the
// human won every exact tie and ate a disproportionate share of
// opening Attacks. Candidates within TIE_EPSILON of the best score
// now form a pool and the game rng picks uniformly from it, which
// keeps seeded self-play reproducible. Without a game rng (unit
// stubs) the first candidate still wins, as before.
const TIE_EPSILON = 0.1;
const rngOf = (game) => (game && typeof game.rng === "function" ? game.rng : null);

function pickTied(game, items, epsilon = TIE_EPSILON) {
  if (!items.length) return null;
  const max = Math.max(...items.map((i) => i.score));
  const tied = items.filter((i) => i.score >= max - epsilon);
  const rng = rngOf(game);
  if (!rng || tied.length === 1) return tied[0];
  return tied[Math.min(tied.length - 1, Math.floor(rng() * tied.length))];
}

// Sort by card keep value, shuffling exact ties so equal-value cards
// do not always spend or get picked in hand order. Defined here,
// used below cardKeepValue.
function sortByKeep(game, p, items, cardOf, descending = false) {
  const rng = rngOf(game);
  const dir = descending ? -1 : 1;
  return items
    .map((item) => ({
      item, value: cardKeepValue(game, p, cardOf(item)), tie: rng ? rng() : 0,
    }))
    .sort((a, b) => dir * (a.value - b.value) || (a.tie - b.tie))
    .map((x) => x.item);
}

// Sort by score descending, letting near-equal entries shuffle past
// each other. Used where a ranked list is sliced, so ties at the
// cutoff do not resolve by list order either.
function sortTied(game, items, scoreFn, epsilon = TIE_EPSILON) {
  const rng = rngOf(game);
  return items
    .map((item) => ({ item, key: scoreFn(item) + (rng ? rng() * epsilon : 0) }))
    .sort((a, b) => b.key - a.key)
    .map((x) => x.item);
}
// A synthetic no-color Attack (Serpent Spear mixed colors) has no suit.
const isRed = (card) => !!(card && card.suit && SUITS[card.suit].red);

export function initMinds(game) {
  game.aiMinds = game.players.map(() => game.players.map(() => 0));
}

export function suspicion(game, viewerSeat, targetSeat) {
  if (!game.aiMinds) return 0;
  return game.aiMinds[viewerSeat][targetSeat] || 0;
}

// kind: "hostile" or "helpful". weight scales the signal.
export function observe(game, actorSeat, targetSeat, kind, weight = 1) {
  if (!game.aiMinds || actorSeat == null || targetSeat == null) return;
  if (actorSeat === targetSeat) return;
  // Public action feed for the UI auto-label tracker. The event carries
  // seats and kind only, never hidden roles.
  if (game.adapter && game.adapter.onPublicAction) {
    game.adapter.onPublicAction({ actorSeat, targetSeat, kind, weight });
  }
  const actor = game.players[actorSeat];
  const target = game.players[targetSeat];
  if (!actor || !target || actor.role === "Monarch") return;
  for (const viewer of game.players) {
    if (viewer.seat === actorSeat) continue;
    const mind = game.aiMinds[viewer.seat];
    let delta = 0;
    if (target.role === "Monarch") {
      delta = kind === "hostile" ? 4.4 : -4.2;
    } else if (!target.alive && target.roleRevealed) {
      const rebelSide = target.role === "Rebel" || target.role === "Turncoat";
      delta = kind === "hostile" ? (rebelSide ? -3.2 : 3.4) : (rebelSide ? 3.0 : -2.8);
    } else {
      const read = mind[targetSeat] || 0;
      if (read >= 1.5) delta = kind === "hostile" ? -2.2 : 2.4;
      else if (read <= -1.5) delta = kind === "hostile" ? 2.2 : -1.8;
      else delta = kind === "hostile" ? 0.6 : -0.45;
    }
    mind[actorSeat] = clamp((mind[actorSeat] || 0) + delta * weight, -7, 7);
  }
}

// A kill reveals a role. That is the strongest public signal of all.
export function observeKill(game, killerSeat, deadSeat) {
  if (!game.aiMinds || killerSeat == null) return;
  const dead = game.players[deadSeat];
  const killer = game.players[killerSeat];
  if (!dead || !killer || killer.role === "Monarch") return;
  // The dead role is public here: elimination reveals it.
  if (game.adapter && game.adapter.onPublicAction) {
    game.adapter.onPublicAction({ actorSeat: killerSeat,
      targetSeat: deadSeat, kind: "hostile", weight: 1,
      kill: true, deadRole: dead.role });
  }
  const rebelSide = dead.role === "Rebel" || dead.role === "Turncoat";
  for (const viewer of game.players) {
    if (viewer.seat === killerSeat) continue;
    const mind = game.aiMinds[viewer.seat];
    mind[killerSeat] = clamp((mind[killerSeat] || 0) + (rebelSide ? -4.4 : 5.6), -7, 7);
  }
}

function remainingRoles(game, viewer) {
  const pool = game.playerCount === 8
    ? ["Minister", "Minister", "Rebel", "Rebel", "Rebel", "Rebel", "Turncoat"]
    : ["Minister", "Rebel", "Rebel", "Turncoat"];
  const remove = (role) => {
    const i = pool.indexOf(role);
    if (i >= 0) pool.splice(i, 1);
  };
  if (viewer.role !== "Monarch") remove(viewer.role);
  for (const p of game.players) {
    if (!p.alive && p.role !== "Monarch") remove(p.role);
  }
  return pool;
}

// Positive: friend. Negative: foe. Roughly -10 to 10.
export function attitude(game, viewer, target) {
  if (!viewer || !target) return 0;
  if (viewer.seat === target.seat) return 10;
  const alive = game.players.filter((p) => p.alive);
  const monarch = game.players.find((p) => p.role === "Monarch");
  if (target.role === "Monarch") {
    if (viewer.role === "Minister") return 10;
    if (viewer.role === "Rebel") return -10;
    if (viewer.role === "Turncoat") {
      if (alive.length <= 2) return -10;
      // Endgame: the Monarch must be the last opponent standing, so
      // weaken a healthy Monarch before the duel but protect a frail
      // one while anyone else lives. Killing the Monarch early hands
      // the game to the Rebels; the kill guards in attack and duel
      // scoring enforce that separately.
      if (alive.length === 3) return target.hp <= 2 ? 6 : -1;
      if (alive.length === 4) {
        return target.hp <= 2 ? 4 : target.hp >= 4 ? -1.5 : 0.5;
      }
      // Early camouflage, 8-player first three rounds: do not
      // over-shield the Monarch and read as a Minister. Stay near
      // neutral unless the Monarch is genuinely frail.
      if (game.playerCount === 8 && game.turnCount < game.playerCount * 3) {
        return target.hp <= 2 ? 7 : 1;
      }
      // Balance: shield a weak Monarch, pressure a dominant one.
      const rebelDeaths = game.players.filter((p) => !p.alive && p.role === "Rebel").length;
      const ministerDeaths = game.players.filter((p) => !p.alive && p.role === "Minister").length;
      if (target.hp <= 3) return 8;
      if (game.playerCount === 5 && alive.length === 5) return target.hp <= 2 ? 7 : 0;
      if (target.hp <= target.maxHp - 2 && alive.length >= 5) return 6;
      if (rebelDeaths >= 2 && ministerDeaths === 0) return -3;
      return 4;
    }
    return 0;
  }
  if (!target.alive && target.roleRevealed) return 0;
  const s = suspicion(game, viewer.seat, target.seat);
  const pool = remainingRoles(game, viewer);
  const possible = [...new Set(pool)];
  let base;
  if (viewer.role === "Monarch" || viewer.role === "Minister") {
    base = -s * 2.05 - 0.25;
    if (possible.length && possible.every((r) => r === "Minister")) base = 8;
    if (possible.length && possible.every((r) => r === "Rebel" || r === "Turncoat")) base = -8;
    // The Monarch does not swing at unknowns early without a read.
    if (viewer.role === "Monarch" && game.playerCount === 5
      && Math.abs(s) < 1.2 && game.turnCount < game.playerCount * 2) {
      base = Math.min(base, -0.6);
    }
  } else if (viewer.role === "Rebel") {
    base = game.playerCount === 5 ? s * 1.9 - 0.55 : s * 1.35 - 1.1;
    if (possible.length && possible.every((r) => r === "Rebel")) base = 8;
    if (possible.length && possible.every((r) => r === "Minister" || r === "Turncoat")) base = -7;
  } else {
    // Turncoat: lean against whichever side is winning, hit threats.
    const monarchWeak = monarch && monarch.hp <= 3 && alive.length > 3;
    const monarchStrong = monarch && monarch.hp >= monarch.maxHp - 1
      && game.players.some((p) => !p.alive && p.role === "Rebel");
    const rebelDeaths = game.players.filter((q) => !q.alive && q.role === "Rebel").length;
    const deaths = game.players.length - alive.length;
    if (alive.length <= 3) base = -7;
    else if (deaths >= 3) {
      // Jump-board: after the first three deaths, break the power
      // balance for the Turncoat agenda. Side strength is estimated
      // from public suspicion reads weighted by health. Whichever
      // side is ahead gets hit; the trailing side is spared so both
      // keep weakening each other. The Monarch stays alive, handled
      // above, but not dominant.
      let rebelStrength = 0;
      let ministerStrength = 0;
      for (const q of alive) {
        if (q.seat === viewer.seat || q.role === "Monarch") continue;
        const w = clamp(suspicion(game, viewer.seat, q.seat) / 3, -1, 1);
        if (w > 0) rebelStrength += w * (q.hp + 1);
        else ministerStrength += -w * (q.hp + 1);
      }
      const balance = (rebelStrength - ministerStrength)
        / Math.max(4, rebelStrength + ministerStrength);
      base = -s * (0.4 + 1.7 * balance) - 0.5;
    }
    else if (game.playerCount === 8
      && game.turnCount < game.playerCount * 3) {
      // Early camouflage: near-neutral reads both ways, so visible
      // behavior balances instead of painting the Turncoat as a
      // Minister for Rebel focus fire. Slight lean against clear
      // Rebel behavior remains, since the Monarch must survive.
      base = -s * 0.65 - 0.35;
    }
    else if (game.playerCount === 8 && rebelDeaths >= 3) base = s * 1.6 - 1.4;
    else if (game.playerCount === 8 && rebelDeaths < 3 && alive.length >= 5) base = -s * 1.8 - 0.9;
    else if (monarchWeak) base = -s * 1.7 - 0.8;
    else if (monarchStrong) base = game.playerCount === 5 ? s * 1.9 - 0.8 : s * 1.2 - 0.5;
    else base = -1.2 - Math.abs(s) * 0.2;
    const threat = target.hp + target.hand.length * 0.35
      + (target.equipment.weapon ? 0.8 : 0) + (target.equipment.armor ? 0.6 : 0);
    base -= Math.max(0, threat - 5) * 0.45;
  }
  return clamp(base, -10, 10);
}

export const isAlly = (game, viewer, target) => attitude(game, viewer, target) >= 2.5;
export const isEnemy = (game, viewer, target) => attitude(game, viewer, target) <= -2.5;

const WEAPON_VALUE = {
  "Zhuge Crossbow": 7.5, "Yin-Yang Swords": 6.2, "Blue Steel Sword": 6.4,
  "Green Dragon Blade": 7.2, "Serpent Spear": 6.8, "Rock Cleaving Axe": 6.6,
  "Sky Piercing Halberd": 7.0, "Kirin Bow": 7.4, "Frost Sword": 7.0,
};

export function equipmentValue(card) {
  if (!card) return 0;
  if (card.subtype === "Weapon") return (WEAPON_VALUE[card.name] || 6) + (card.range || 1) * 0.25;
  if (card.subtype === "Armor") return card.name === "Eight Trigrams Formation" ? 7.6 : 7.0;
  if (card.subtype === "Mount") return card.mount === "+1" ? 6.4 : 6.0;
  return 4;
}

function hasSkill(p, name) {
  return !!(p.general && p.general.skills.some((s) => s.name === name));
}

export function cardKeepValue(game, p, card) {
  if (!card) return 0;
  const lowHp = p.hp <= 1 ? 2.4 : p.hp === 2 ? 1.2 : 0;
  const count = (name) => p.hand.filter((c) => c.name === name).length;
  let v;
  switch (card.name) {
    case "Peach": v = 9 + lowHp; break;
    case "Dodge": v = 7 + lowHp * 0.8; break;
    case "Negation": v = 8; break;
    // A red Attack still works against Nio Shield and rewards against
    // Hua Xiong, so it is kept over a black Attack when discarding.
    case "Attack": v = isRed(card) ? 5.55 : 5.15; break;
    case "Duel": v = 5.6; break;
    case "Steal": v = 6.2; break;
    case "Burning Bridges": v = 5.6; break;
    case "Something from Nothing": v = 7.2; break;
    case "Barbarian Invasion": case "Raining Arrows": v = 5.2; break;
    case "Peach Garden": v = 5.4 + lowHp; break;
    case "Bumper Harvest": v = 6.4; break;
    case "Borrowed Sword": v = 5.2; break;
    case "Lightning": v = 3.4; break;
    case "Acedia": v = 5.8; break;
    default: v = equipmentValue(card); break;
  }
  // Duplicates lose value, except Peach.
  const dup = count(card.name);
  if (card.name === "Attack" && dup > 2 && !hasSkill(p, "Battle Cry")
    && !(p.equipment.weapon && p.equipment.weapon.name === "Zhuge Crossbow")) v -= (dup - 2) * 1.1;
  if (card.name === "Dodge" && dup > 2) v -= (dup - 2) * 0.9;
  if (card.name === "Negation" && dup > 2) v -= (dup - 2) * 1.4;
  if (card.type === "Equipment" && dup > 1) v -= 1.2;
  if (p.role === "Minister" && (card.name === "Peach" || card.name === "Negation")) {
    v += game.playerCount === 8 ? 0.8 : 0.6;
  }
  if (p.role === "Turncoat"
    && ["Peach", "Dodge", "Negation"].includes(card.name)) v += 1.2;
  // Endgame preparation: from four players left, the Turncoat hoards
  // Peach, Dodge, and Negation for the final duel with the Monarch,
  // and keeps Attacks to win it.
  if (p.role === "Turncoat"
    && game.players.filter((q) => q.alive).length <= 4) {
    if (["Peach", "Dodge", "Negation"].includes(card.name)) v += 1.6;
    if (card.name === "Attack") v += 0.5;
  }
  if (p.role === "Rebel" && game.playerCount === 5
    && ["Attack", "Duel", "Acedia", "Peach", "Dodge"].includes(card.name)) v += 0.9;
  // Conversion flexibility raises keep value.
  if (hasSkill(p, "Empress Dowager") && !isRed(card)) v = Math.max(v, 6.4);
  if (hasSkill(p, "God of War") && isRed(card)) v = Math.max(v, 5.4);
  if (hasSkill(p, "Braveheart") && (card.name === "Attack" || card.name === "Dodge")) v += 0.9;
  if (hasSkill(p, "Ambushment") && !isRed(card)) v += 0.5;
  if (hasSkill(p, "Captivating") && card.suit === "diamond") v += 0.5;
  if (hasSkill(p, "First Aid") && isRed(card)) v = Math.max(v, 7.4);
  return v;
}

export function cheapestCards(game, p, cards, n) {
  // Exact keep-value ties shuffle, so discard and cost choices do not
  // always spend the first matching card in hand order. A strictly
  // cheaper card still always goes first.
  const rng = rngOf(game);
  return [...cards]
    .map((card) => ({
      card, value: cardKeepValue(game, p, card), tie: rng ? rng() : 0,
    }))
    .sort((a, b) => (a.value - b.value) || (a.tie - b.tie))
    .slice(0, n)
    .map((x) => x.card);
}

const GENERAL_STRENGTH = {
  "Cao Cao": 8, "Sima Yi": 7.6, "Xiahou Dun": 7.2, "Zhang Liao": 7.8,
  "Xu Chu": 7.4, "Guo Jia": 7.8, "Zhen Ji": 7.6, "Yue Jin": 7.0,
  "Liu Bei": 7.8, "Guan Yu": 7.0, "Zhang Fei": 7.4, "Zhuge Liang": 8.2,
  "Zhao Yun": 7.8, "Ma Chao": 7.6, "Huang Yueying": 8.0, "Lady Gan": 7.0,
  "Sun Quan": 8.2, "Gan Ning": 7.8, "Lv Meng": 7.4, "Huang Gai": 7.6,
  "Zhou Yu": 8.0, "Da Qiao": 7.0, "Lu Xun": 7.2, "Sun Shangxiang": 7.8,
  "Hua Tuo": 7.4, "Lv Bu": 8.4, "Diao Chan": 7.8, "Hua Xiong": 7.2,
  "Gongsun Zan": 7.2, "Pan Feng": 7.3,
};
const AGGRESSIVE = new Set(["Lv Bu", "Huang Gai", "Ma Chao", "Gan Ning", "Zhou Yu",
  "Diao Chan", "Yue Jin", "Zhang Fei", "Xu Chu", "Zhang Liao"]);
const SURVIVOR = new Set(["Zhuge Liang", "Zhao Yun", "Sun Shangxiang", "Hua Tuo",
  "Lv Meng", "Zhen Ji", "Sima Yi", "Lu Xun", "Da Qiao", "Hua Xiong"]);
// Turncoat draft weights: self-sustaining generals first. Card draw,
// healing, defense, and survival skills carry a lone player through
// the long game; pure aggression does not.
const SELF_SUSTAIN = {
  "Zhuge Liang": 3.4, "Sun Shangxiang": 3.2, "Hua Tuo": 3.2,
  "Zhao Yun": 3.0, "Zhen Ji": 3.0, "Sima Yi": 2.8, "Guo Jia": 2.8,
  "Lu Xun": 2.6, "Lv Meng": 2.6, "Da Qiao": 2.4, "Huang Yueying": 2.4,
  "Cao Cao": 2.2, "Sun Quan": 2.2, "Liu Bei": 2.0, "Lady Gan": 2.0,
  "Xiahou Dun": 1.8, "Hua Xiong": 1.8, "Gan Ning": 1.4, "Zhou Yu": 1.4,
  "Zhang Liao": 1.2, "Diao Chan": 1.2,
};

const PROTECTIVE = new Set(["Hua Tuo", "Lady Gan", "Liu Bei", "Sun Shangxiang",
  "Zhuge Liang", "Guo Jia", "Sima Yi", "Cao Cao", "Sun Quan", "Da Qiao"]);

export function pickGeneral(options, role, monarchGeneral, rng = Math.random, ctx = {}) {
  let best = options[0];
  let bestScore = -Infinity;
  for (const g of options) {
    let score = (GENERAL_STRENGTH[g.name] || 7) + g.maxHp * 0.55 + rng() * 0.8;
    if (role === "Monarch") {
      if (["Cao Cao", "Liu Bei", "Sun Quan"].includes(g.name)) score += ctx.playerCount === 5 ? 1.6 : 2.8;
      score += g.maxHp * 0.4;
    }
    if (role === "Minister") {
      if (monarchGeneral && g.kingdom === monarchGeneral.kingdom) score += ctx.playerCount === 5 ? 2.3 : 0.7;
      if (PROTECTIVE.has(g.name)) score += ctx.playerCount === 5 ? 0.6 : 2.2;
    }
    if (role === "Rebel" && AGGRESSIVE.has(g.name)) {
      score += 1.3;
      const n = ctx.playerCount || 5;
      if (ctx.seat != null && ctx.monarchSeat != null) {
        const d = Math.min((ctx.seat - ctx.monarchSeat + n) % n,
          (ctx.monarchSeat - ctx.seat + n) % n);
        if (d === 1) score += n === 5 ? 2.2 : 1.1;
        else if (d === 2) score += 0.8;
      }
    }
    if (role === "Turncoat") {
      score += SELF_SUSTAIN[g.name] || 0;
      if (SURVIVOR.has(g.name)) score += 0.8;
      score += g.maxHp * 0.35;
    }
    if (score > bestScore) { bestScore = score; best = g; }
  }
  return best;
}

// ---- Defense pricing -------------------------------------------------
// Target scoring prices only public information: equipped armor and
// weapon, hand count, health, gender, kingdom, and general skills. Hand
// contents stay hidden, so a hand card is a probability, never a fact.
// Deck math behind the rates: 108 cards, half red. Dodge is 15 cards,
// Attack is 30 (9 red, 21 black), Negation is 4. Kept hands run richer
// in Dodge and Attack than a random draw, hence the small uplift.

const weaponName = (p) => (p.equipment && p.equipment.weapon
  ? p.equipment.weapon.name : null);
const armorName = (p) => (p.equipment && p.equipment.armor
  ? p.equipment.armor.name : null);
const genderOf = (p) => p.gender || (p.general && p.general.gender) || null;
const equipCardsOf = (p) => ["weapon", "armor", "plusMount", "minusMount"]
  .map((slot) => p.equipment && p.equipment[slot]).filter(Boolean);
const allZoneCount = (p) => p.hand.length + equipCardsOf(p).length
  + (p.judgement ? p.judgement.length : 0);

// Nio Shield returns the Attack before any Dodge is requested. Only
// effects that resolve before that check can still change the outcome:
// Yin-Yang Swords (discard or draw) and Da Qiao Deflection (her choice
// of victim, so the attacker gains nothing priced here). Cavalry is
// judged before the check but its cannot-Dodge result is moot, and
// Green Dragon Blade, Rock Cleaving Axe, Frost Sword, Kirin Bow,
// Unrivaled, and Bared Bodied all resolve at or after the Dodge or
// damage step the shield skips, so none of them rescue a black Attack.
// Blue Steel Sword ignores armor outright. A no-color Attack (Serpent
// Spear mixed colors) is not black and is not blocked.
function nioBlocks(attacker, target, card) {
  return armorName(target) === "Nio Shield" && !!card && !card.noColor
    && !isRed(card) && weaponName(attacker) !== "Blue Steel Sword";
}

// Chance one hidden hand card can be played as the needed card.
// Zhen Ji plays any black card as Dodge, Zhao Yun swaps Attack and
// Dodge, and Guan Yu plays any red card as Attack. God of War does not
// help him Dodge, and Empress Dowager does not help Zhen Ji Attack.
function dodgePerCard(p) {
  if (hasSkill(p, "Empress Dowager")) return 0.60;
  if (hasSkill(p, "Braveheart")) return 0.42;
  return 0.16;
}
function attackPerCard(p) {
  if (hasSkill(p, "God of War")) return 0.66;
  if (hasSkill(p, "Braveheart")) return 0.42;
  return 0.30;
}

// Probability a set of binomial sources supplies at least `need` cards.
function supplyChance(sources, need) {
  let dist = [1];
  for (const { n, p } of sources) {
    if (!n || p <= 0) continue;
    const pmf = [];
    for (let k = 0; k <= Math.min(n, need); k++) {
      let comb = 1;
      for (let i = 0; i < k; i++) comb = comb * (n - i) / (i + 1);
      pmf[k] = comb * Math.pow(p, k) * Math.pow(1 - p, n - k);
    }
    if (n > need) {
      pmf[need] = 1 - pmf.slice(0, need).reduce((a, b) => a + b, 0);
    }
    const next = new Array(need + 1).fill(0);
    for (let a = 0; a <= need && a < dist.length; a++) {
      for (let b = 0; b < pmf.length; b++) {
        next[Math.min(need, a + b)] += dist[a] * pmf[b];
      }
    }
    dist = next;
  }
  return clamp(dist[need] || 0, 0, 1);
}

// Public conversion sources beyond the hand. Zhen Ji may spend a black
// equipped card as Dodge and Guan Yu a red equipped card as Attack, at
// the cost of the equipment. Zhao Yun with Serpent Spear may discard
// two hand cards as an Attack and convert it to a Dodge. Monarch
// helpers are public by kingdom but their willingness is not, so each
// helper counts at half weight and the attacker never helps.
function dodgeSupplyChance(game, attacker, target, need = 1, opts = {}) {
  const handSize = opts.handSize != null ? opts.handSize : target.hand.length;
  const sources = [{ n: handSize, p: dodgePerCard(target) }];
  if (hasSkill(target, "Empress Dowager")) {
    sources.push({ n: equipCardsOf(target).filter((c) => !isRed(c)).length, p: 0.9 });
  }
  if (hasSkill(target, "Braveheart")
    && weaponName(target) === "Serpent Spear" && handSize >= 2) {
    sources.push({ n: 1, p: 0.55 });
  }
  if (armorName(target) === "Eight Trigrams Formation"
    && weaponName(attacker) !== "Blue Steel Sword") {
    // One red judgement per Dodge owed, and a failed judgement still
    // leaves the real Dodge playable, so it stacks with the hand.
    sources.push({ n: need, p: 0.5 });
  }
  if (opts.helpers !== false && target.role === "Monarch"
    && hasSkill(target, "Entourage")) {
    for (const q of game.players) {
      if (!q.alive || q.seat === target.seat
        || (attacker && q.seat === attacker.seat)
        || !q.general || q.general.kingdom !== "Wei") continue;
      sources.push({
        n: 1,
        p: 0.5 * dodgeSupplyChance(game, attacker, q, 1, { helpers: false }),
      });
    }
  }
  return supplyChance(sources, need);
}

function attackSupplyChance(game, p, need = 1, opts = {}) {
  const handSize = opts.handSize != null ? opts.handSize : p.hand.length;
  const sources = [{ n: handSize, p: attackPerCard(p) }];
  if (hasSkill(p, "God of War")) {
    sources.push({ n: equipCardsOf(p).filter((c) => isRed(c)).length, p: 0.9 });
  }
  if (weaponName(p) === "Serpent Spear" && handSize >= 2) {
    sources.push({ n: Math.floor(handSize / 2), p: 0.5 });
  }
  if (opts.helpers !== false && p.role === "Monarch"
    && hasSkill(p, "Influencing")) {
    for (const q of game.players) {
      if (!q.alive || q.seat === p.seat || q.seat === opts.excludeSeat
        || !q.general || q.general.kingdom !== "Shu") continue;
      sources.push({
        n: 1,
        p: 0.5 * attackSupplyChance(game, q, 1, { helpers: false }),
      });
    }
  }
  return supplyChance(sources, need);
}

// Expected number of Attacks a player can produce, for Duel math where
// the whole exchange matters, not just the first card.
function expectedAttackSupply(game, p, opts = {}) {
  const handSize = opts.handSize != null ? opts.handSize : p.hand.length;
  let supply = handSize * attackPerCard(p);
  if (hasSkill(p, "God of War")) {
    supply += equipCardsOf(p).filter((c) => isRed(c)).length * 0.9;
  }
  if (weaponName(p) === "Serpent Spear") {
    supply = Math.max(supply, Math.floor(handSize / 2) * 0.92);
  }
  if (opts.helpers !== false && p.role === "Monarch"
    && hasSkill(p, "Influencing")) {
    let help = 0;
    for (const q of game.players) {
      if (!q.alive || q.seat === p.seat || q.seat === opts.excludeSeat
        || !q.general || q.general.kingdom !== "Shu") continue;
      help += 0.5 * expectedAttackSupply(game, q, { helpers: false });
    }
    supply += Math.min(1.6, help);
  }
  return supply;
}

// Attack-convertible cards the bot can see in its own hand and, for
// God of War, equipment zone. Used to price Green Dragon Blade
// follow-ups and to refuse a black follow-up into Nio Shield.
function ownAttackCards(p) {
  const cards = p.hand.filter((c) => c.name === "Attack"
    || (hasSkill(p, "Braveheart") && c.name === "Dodge")
    || (hasSkill(p, "God of War") && isRed(c)));
  if (hasSkill(p, "God of War")) {
    cards.push(...equipCardsOf(p).filter((c) => isRed(c)
      && !cards.some((h) => h.uid === c.uid)));
  }
  return cards;
}

// Early 8-player Rebel targeting. For the first three rounds, a Rebel
// who is not seated right next to the Monarch prioritizes minister-like
// players over the Monarch, provided somebody has actually behaved
// minister-like in public. Minister-like means this Rebel's own
// suspicion read is at most -1.5, the same threshold the rest of the
// AI uses for a clear read; hidden roles are never consulted. With no
// such signal, or from round four on, targeting is unchanged. A Rebel
// beside the Monarch keeps the normal focus, since that seat is the
// one early pressure the Monarch cannot be shielded from anyway, and
// a Monarch at 1 HP is still finished off. turnCount counts completed
// player turns, so the first three rounds are turnCount below
// playerCount * 3; eliminations shrink later rounds, which stretches
// the window slightly in round terms. 5-player games are untouched.
function earlyRebelShift(game, p, target) {
  if (game.playerCount !== 8 || p.role !== "Rebel") return 0;
  if (game.turnCount >= game.playerCount * 3) return 0;
  const monarch = game.players.find((q) => q.role === "Monarch");
  if (!monarch || !monarch.alive) return 0;
  const n = game.playerCount;
  const seatDistance = Math.min((p.seat - monarch.seat + n) % n,
    (monarch.seat - p.seat + n) % n);
  if (seatDistance <= 1) return 0;
  const ministerLike = (q) => q.alive && q.seat !== p.seat
    && q.role !== "Monarch" && suspicion(game, p.seat, q.seat) <= -1.5;
  if (!game.players.some(ministerLike)) return 0;
  if (target.role === "Monarch") return target.hp <= 1 ? 0 : -7;
  if (ministerLike(target)) return 3.5;
  return 0;
}

function hostileValue(game, p, target) {
  const att = attitude(game, p, target);
  let v = -att;
  if (target.role === "Monarch" && p.role === "Rebel") v += 3;
  if (target.hp <= 1) v += 2.2;
  else if (target.hp === 2) v += 1.1;
  v += Math.max(0, 3 - target.hand.length) * 0.35;
  if (target.equipment.weapon) v += 0.5;
  v += earlyRebelShift(game, p, target);
  return v;
}

// Chance an Attack actually lands, before weapon follow-ups. Cavalry
// halves the Dodge chance because a red judgement forbids Dodge and
// Eight Trigrams alike; Unrivaled demands two Dodges.
function attackHitChance(game, attacker, target, card, opts = {}) {
  if (nioBlocks(attacker, target, card)) return { hit: 0, dodge: 1 };
  const need = hasSkill(attacker, "Unrivaled") ? 2 : 1;
  const dodge = dodgeSupplyChance(game, attacker, target, need, opts);
  let hit = 1 - dodge;
  if (hasSkill(attacker, "Cavalry")) hit = 0.5 + 0.5 * hit;
  return { hit, dodge: 1 - hit };
}

function attackScore(game, p, target, card, damage = 1) {
  const att = attitude(game, p, target);
  if (att >= 2) return -30;
  const weapon = weaponName(p);
  if (nioBlocks(p, target, card)) {
    // The card is wasted for damage. Yin-Yang Swords still triggers
    // before the shield check, so that card swing is the only value,
    // and it clears the play threshold only with a spare Attack, a
    // repeat-Attack skill, or discard pressure added by the caller.
    if (weapon === "Yin-Yang Swords" && genderOf(p) && genderOf(target)
      && genderOf(p) !== genderOf(target)) {
      let s = 0.75 + Math.max(0, -att) * 0.08;
      if (hasSkill(p, "Battle Cry")) s += 0.9;
      if (ownAttackCards(p).length >= 2) s += 0.55;
      if (target.hand.length === 0) s += 0.35;
      return s;
    }
    return -30;
  }

  const { hit, dodge } = attackHitChance(game, p, target, card);
  let effectiveHit = hit;
  let followCost = 0;
  let weaponBonus = 0;

  // Yin-Yang Swords pays out before Dodge, hit or miss.
  if (weapon === "Yin-Yang Swords" && genderOf(p) && genderOf(target)
    && genderOf(p) !== genderOf(target)) weaponBonus += 1.7;

  if (weapon === "Green Dragon Blade" && dodge > 0) {
    const spare = ownAttackCards(p)
      .filter((c) => !card || c.uid !== card.uid).length;
    if (spare >= 1) {
      // The target spent a Dodge, so the follow-up faces a thinner
      // hand. The second Attack card is a real cost.
      const again = attackHitChance(game, p, target, card,
        { handSize: Math.max(0, target.hand.length - 1) });
      effectiveHit += dodge * 0.78 * again.hit;
      followCost += dodge * 0.78 * 0.85;
    }
  }
  if (weapon === "Rock Cleaving Axe" && dodge > 0) {
    const pool = [...p.hand.filter((c) => !card || c.uid !== card.uid),
      ...equipCardsOf(p).filter((c) => c.name !== "Rock Cleaving Axe")];
    if (pool.length >= 2) {
      const cheapTwo = cheapestCards(game, p, pool, 2)
        .reduce((s, c) => s + cardKeepValue(game, p, c), 0);
      if (target.hp <= 1 || cheapTwo < 8.5) {
        effectiveHit += dodge * 0.92;
        followCost += dodge * cheapTwo * 0.32;
      }
    }
  }
  effectiveHit = clamp(effectiveHit, 0, 0.99);

  if (weapon === "Frost Sword" && target.hp > damage) {
    const cards = allZoneCount(target);
    if (cards >= 2) weaponBonus += effectiveHit * 1.5;
    else if (cards === 1) weaponBonus += effectiveHit * 0.5;
  }
  if (weapon === "Kirin Bow"
    && (target.equipment.plusMount || target.equipment.minusMount)) {
    weaponBonus += effectiveHit * 1.6;
  }
  if (hasSkill(p, "Axe of Insanity") && equipCardsOf(target).length) {
    weaponBonus += effectiveHit * 1.4;
  }
  if (hasSkill(target, "Triumphant") && isRed(card)) {
    weaponBonus += effectiveHit * 1.15;
  }
  // On-damage retaliation taxes a hit, never a miss.
  let retaliation = 0;
  if (hasSkill(target, "Retaliation")) retaliation += 1.05;
  if (hasSkill(target, "Staunchness")) retaliation += p.hand.length >= 2 ? 1.25 : 0.8;
  if (hasSkill(target, "Legacy")) retaliation += 0.85;
  if (hasSkill(target, "Treachery")) retaliation += 0.45;
  weaponBonus -= effectiveHit * retaliation;

  // A dodged Attack still forces a defense spend, but a free Eight
  // Trigrams judgement or a cheap black conversion costs the target
  // far less than a real Dodge card.
  let defenseCost = 1;
  if (armorName(target) === "Eight Trigrams Formation"
    && weapon !== "Blue Steel Sword") defenseCost *= 0.45;
  if (hasSkill(target, "Empress Dowager")) defenseCost *= 0.55;
  if (hasSkill(target, "Braveheart")) defenseCost *= 0.8;
  let forced = dodge * clamp(-att, 0, 10) * 0.15 * defenseCost
    + (target.hp <= damage ? dodge * 0.4 : 0);
  // Rebel pressure on the Monarch also serves the Rebel team, since
  // every Dodge the Monarch spends is one the next Rebel need not beat.
  if (p.role === "Rebel" && target.role === "Monarch") forced *= 1.6;

  let score = effectiveHit * (hostileValue(game, p, target) * 1.02
    + (damage - 1) * 2.4) + forced + weaponBonus - followCost;
  if (target.hp <= damage) {
    score += effectiveHit * (target.role === "Monarch" ? 16 : 11);
    if (target.role === "Monarch" && p.role === "Turncoat"
      && game.players.filter((q) => q.alive).length > 2) score -= 40;
  }
  // Spend black before red against a target where color does not
  // matter, saving red for Nio Shield and Hua Xiong.
  if (card && !card.noColor && !isRed(card)) score += 0.16;
  // Da Qiao redirects before armor and Dodge, to a victim of her
  // choosing, so most of the priced value evaporates.
  if (hasSkill(target, "Deflection") && allZoneCount(target) > 0) {
    score = score * 0.42 - 1.1;
  }

  // Role bonuses scale with the chance the Attack lands, so a clear
  // read does not override a near-certain Dodge. Penalties stay whole.
  const roleScale = 0.4 + 0.6 * effectiveHit;
  if (att > 0) score -= 8;
  if (p.role === "Rebel" && target.role === "Monarch" && target.hp >= 4
    && game.players.filter((q) => q.alive).length >= 6) score -= 2.6;
  if ((p.role === "Monarch" || p.role === "Minister")
    && suspicion(game, p.seat, target.seat) >= 1.5) {
    score += (p.role === "Minister" ? 3.4 : 2.6) * roleScale;
  }
  if (p.role === "Rebel" && target.role === "Monarch" && game.playerCount === 5) {
    const aliveN = game.players.filter((q) => q.alive).length;
    score += target.hp <= 2 ? 4.5 * roleScale
      : (aliveN >= 4 && target.hp >= 4 ? -1.2 : 2.0 * roleScale);
  }
  if ((p.role === "Monarch" || p.role === "Minister") && game.playerCount === 8
    && target.hp <= 2 && target.hand.length <= 2) score += 2.2 * roleScale;
  if (p.role === "Turncoat" && suspicion(game, p.seat, target.seat) >= 2) {
    const monarch = game.players.find((q) => q.role === "Monarch");
    if (monarch && monarch.hp <= 3) score += 2.6 * roleScale;
  }
  if (p.role === "Turncoat") {
    const aliveN = game.players.filter((q) => q.alive).length;
    // Chip a healthy Monarch before the final duel, never finish him
    // while others live; the -40 kill guard above covers the finish.
    if (target.role === "Monarch" && aliveN <= 4 && target.hp > 2) {
      score += 1.4 * roleScale;
    }
    // Jump-board eliminations: securing a kill on either side after
    // the first three deaths serves the agenda directly.
    if (target.role !== "Monarch" && target.hp <= damage
      && game.players.length - aliveN >= 3) score += 2.2 * roleScale;
  }
  if (p.role === "Monarch" && game.playerCount === 5
    && Math.abs(suspicion(game, p.seat, target.seat)) < 1 && target.hp > 1) score -= 2.4;
  if ((p.role === "Monarch" || p.role === "Minister") && target.hp <= 2
    && suspicion(game, p.seat, target.seat) >= 1) score += 3.0 * roleScale;
  // Keep one Attack back for Duel defense when fragile, and do not
  // fish into a near-certain Dodge without a weapon payout.
  const attacks = p.hand.filter((c) => c.name === "Attack").length;
  if (attacks <= 1 && p.hp <= 2 && target.hp > damage) score -= 1.6;
  if (effectiveHit < 0.15 && target.hp > damage && weaponBonus < 1
    && !(p.role === "Rebel" && target.role === "Monarch")) score -= 1.2;
  return score;
}

// Duel pricing. The target plays Attack first, so the initiator wins
// ties. Supply counts conversion skills on both sides, Serpent Spear
// pairs, Influencing helpers, and Unrivaled doubling the demand on
// whoever faces Lv Bu. Armor does not apply to a Duel.
function duelWinChance(game, initiator, responder, opts = {}) {
  let mine = expectedAttackSupply(game, initiator,
    { handSize: opts.initiatorHand, excludeSeat: responder.seat });
  let theirs = expectedAttackSupply(game, responder,
    { excludeSeat: initiator.seat });
  if (hasSkill(initiator, "Unrivaled")) theirs /= 2;
  if (hasSkill(responder, "Unrivaled")) mine /= 2;
  return 1 / (1 + Math.exp(-1.25 * (mine - theirs + 0.45)));
}

function duelScore(game, p, target) {
  const att = attitude(game, p, target);
  if (att >= 3) return -30;
  const damage = p.flags && p.flags.baredBodied ? 2 : 1;
  const win = duelWinChance(game, p, target,
    { initiatorHand: Math.max(0, p.hand.length - 1) });
  // A Negation in the target hand cancels the Duel outright.
  const survival = clamp(1 - 0.035 * target.hand.length, 0.82, 1);
  let gain = hostileValue(game, p, target) * 1.15 + (damage - 1) * 2.2;
  if (target.hp <= damage) gain += target.role === "Monarch" ? 15 : 10;
  const loss = p.hp <= 1 ? 11 : p.hp === 2 ? 6.5 : 3.8;
  let score = survival * (win * gain - (1 - win) * loss);
  if (att > 0) score -= att * 2;
  if (target.role === "Monarch" && p.role === "Turncoat"
    && game.players.filter((q) => q.alive).length > 2) score -= 40;
  if (target.role === "Monarch" && p.role === "Rebel"
    && game.playerCount === 5 && target.hp <= 2) score += 3.0 * win;
  return score;
}

function bestTargetScore(game, p, seats, scoreFn) {
  const scored = [];
  for (const seat of seats || []) {
    const target = game.players[seat];
    if (!target || !target.alive) continue;
    scored.push({ seat, score: scoreFn(target) });
  }
  return pickTied(game, scored);
}

// Choose a Play phase action. Returns {action, targets, cardUids} or
// {endTurn:true}. Engine supplies legal actions only.
export function choosePlay(game, p, actions) {
  const excess = Math.max(0, p.hand.length - p.hp);
  const late = game.turnCount > game.playerCount * 9;
  let threshold = late ? 0.2 : 1.15;
  if (!late && game.playerCount === 8 && (p.role === "Monarch" || p.role === "Minister")) threshold = 0.3;
  if (!late && game.playerCount === 8 && p.role === "Turncoat") threshold = 1.4;
  if (p.role === "Turncoat") {
    const aliveN = game.players.filter((q) => q.alive).length;
    const deaths = game.players.length - aliveN;
    // Camouflage early: fewer loud plays, cards preserved. Jump-board
    // and endgame: act decisively while hoarding through keep values.
    if (game.playerCount === 8 && game.turnCount < game.playerCount * 3
      && deaths < 3) threshold = Math.max(threshold, 1.9);
    else if (deaths >= 3 || aliveN <= 4) threshold = Math.min(threshold, 0.85);
  }
  // Monarch opening restraint, 8-player only. On the first turn the
  // Monarch preserves hand cards for survival and does the bare
  // minimum: equipment into an empty slot, a Peach or heal skill when
  // genuinely hurt, Equilibrium (no net card loss), and otherwise
  // only shedding plays, meaning a card that would be discarded at
  // the hand limit anyway gets played for value instead. No
  // speculative Attacks, Duels, or Spells into unknowns beyond that
  // shed set. turnCount counts completed turns and the Monarch acts
  // first, so turnCount 0 is exactly the opening turn. Each shed play
  // or equip shrinks the excess, so the gate tightens as the hand
  // reaches the limit. Later rounds and 5-player games are unchanged.
  const monarchOpening = game.playerCount === 8 && p.role === "Monarch"
    && game.turnCount === 0;
  const shedUids = monarchOpening && excess > 0
    ? new Set(cheapestCards(game, p, p.hand, excess).map((c) => c.uid))
    : new Set();
  const openingAllows = (name, action, card) => {
    if (!monarchOpening) return true;
    if (action.skillName === "Serpent Spear") return excess >= 2;
    if (action.skillName && !action.cardUid) {
      if (name === "Equilibrium") return true;
      if (name === "Benevolence" || name === "Prodigal Healer"
        || name === "Betrothment") return p.hp < p.maxHp;
      return false;
    }
    if (!card) return false;
    if (card.type === "Equipment") {
      const slot = card.subtype === "Weapon" ? "weapon"
        : card.subtype === "Armor" ? "armor"
          : card.mount === "+1" ? "plusMount" : "minusMount";
      // Empty slot: the card leaves the hand but stays in play as
      // defense or threat. Replacement discards the old card, so it
      // counts as a shed play only.
      return !p.equipment[slot] || shedUids.has(card.uid);
    }
    if (name === "Peach" || name === "Peach Garden") {
      return p.hp <= p.maxHp - 2 || shedUids.has(card.uid);
    }
    return shedUids.has(card.uid);
  };
  const candidates = [{ score: threshold, endTurn: true }];
  const consider = (score, action, targets = [], cardUids = []) => {
    // A shed play beats discarding the same card at the limit, so it
    // clears the threshold unless the play itself is truly wasted
    // (ally target, Nio Shield block, and similar -30 scores).
    const shed = monarchOpening && action.cardUid
      && shedUids.has(action.cardUid);
    candidates.push({
      score: shed ? score + 2.5 : score, action, targets, cardUids,
    });
  };

  for (const action of actions) {
    const card = action.cardUid
      ? [...p.hand, ...["weapon", "armor", "plusMount", "minusMount"]
        .map((slot) => p.equipment[slot]).filter(Boolean)]
        .find((c) => c.uid === action.cardUid) : null;
    const name = action.asName || (card && card.name) || action.skillName;
    const cost = card ? Math.max(0, cardKeepValue(game, p, card) - 5) * 0.35 : 0;
    const targets = action.targetSeats || [];
    if (!openingAllows(name, action, card)) continue;

    if (action.skillName === "Serpent Spear") {
      // The pair sets the Attack color: two black cards are blocked by
      // Nio Shield, mixed colors count as no color, and two red cards
      // reward against Hua Xiong. Price the cheapest pair of each
      // color class against its best target and keep the best net.
      const damage = p.flags && p.flags.baredBodied ? 2 : 1;
      const pairs = [];
      for (let i = 0; i < p.hand.length; i++) {
        for (let j = i + 1; j < p.hand.length; j++) {
          pairs.push([p.hand[i], p.hand[j]]);
        }
      }
      const byClass = new Map();
      const rng = rngOf(game);
      for (const pair of pairs) {
        const reds = pair.filter((c) => isRed(c)).length;
        const spend = pair.reduce((s, c) => s + cardKeepValue(game, p, c), 0);
        const current = byClass.get(reds);
        // Equal-spend pairs shuffle instead of keeping hand order.
        if (!current || spend < current.spend
          || (spend === current.spend && rng && rng() < 0.5)) {
          byClass.set(reds, { pair, spend });
        }
      }
      for (const [reds, { pair, spend }] of byClass) {
        const synthetic = reds === 2 ? { suit: "heart" }
          : reds === 0 ? { suit: "spade" } : { suit: null, noColor: true };
        const bt = bestTargetScore(game, p, targets,
          (t) => attackScore(game, p, t, synthetic, damage));
        if (bt) consider(bt.score - spend * 0.55 + excess * 0.8, action,
          [bt.seat], pair.map((c) => c.uid));
      }
      continue;
    }
    // Conversion card actions carry skillName plus cardUid and are
    // scored as the card they convert to, below.
    if (action.skillName && !action.cardUid) {
      scoreSkillAction(game, p, action, targets, consider, excess);
      continue;
    }
    if (!card) continue;

    switch (name) {
      case "Attack": {
        const damage = p.flags && p.flags.baredBodied ? 2 : 1;
        if (action.maxTargets > 1) {
          const scored = sortTied(game, targets
            .map((seat) => ({ seat, score: attackScore(game, p, game.players[seat], card, damage) }))
            .filter((x) => x.score > 0), (x) => x.score)
            .slice(0, action.maxTargets);
          if (scored.length) {
            consider(scored.reduce((s, x) => s + x.score, 0) - cost,
              action, scored.map((x) => x.seat));
          }
        } else {
          const bt = bestTargetScore(game, p, targets,
            (t) => attackScore(game, p, t, card, damage));
          if (bt) consider(bt.score - cost + excess * 0.25, action, [bt.seat]);
        }
        break;
      }
      case "Peach": {
        let score = p.hp <= 1 ? 14 : p.hp === 2 ? 8.5 : 4.2;
        if ((p.role === "Monarch" || p.role === "Minister") && p.hp <= 3) score += 2.6;
        if (p.hp === p.maxHp - 1 && excess === 0) score -= 2.6;
        consider(score, action);
        break;
      }
      case "Duel": {
        const bt = bestTargetScore(game, p, targets,
          (t) => duelScore(game, p, t));
        if (bt) consider(bt.score - 0.4, action, [bt.seat]);
        break;
      }
      case "Steal": case "Burning Bridges": {
        const bt = bestTargetScore(game, p, targets, (t) => {
          const att = attitude(game, p, t);
          let value = 2.2 + Math.min(3, t.hand.length * 0.35);
          for (const slot of ["weapon", "armor", "plusMount", "minusMount"]) {
            if (t.equipment[slot]) value = Math.max(value, equipmentValue(t.equipment[slot]) - 1.4);
          }
          const acedia = t.judgement.some((c) => (c.asDelayed || c.name) === "Acedia");
          const lightning = t.judgement.some((c) => (c.asDelayed || c.name) === "Lightning");
          if (att >= 2.5) {
            // Help an ally only by removing a delayed spell.
            if (acedia) return 7.5;
            if (lightning && name === "Burning Bridges") return 6.5;
            return -30;
          }
          if (acedia) value -= 3.5;
          // Stripping armor also strips the defense it prices into
          // every later Attack, beyond the card value itself.
          if (t.equipment.armor) value += 0.7;
          let s2 = hostileValue(game, p, t) * 0.55 + value;
          if (p.role === "Minister" && game.playerCount === 8
            && suspicion(game, p.seat, t.seat) >= 1.5) s2 += 2.4;
          // A Negation in a large hand can cancel the spell.
          return s2 * clamp(1 - 0.03 * t.hand.length, 0.85, 1);
        });
        if (bt) consider(bt.score - cost, action, [bt.seat]);
        break;
      }
      case "Acedia": {
        const bt = bestTargetScore(game, p, targets, (t) => {
          if (attitude(game, p, t) >= 2.5) return -30;
          let s = hostileValue(game, p, t) * 0.95 + 2.4;
          if ((p.role === "Monarch" || p.role === "Minister") && game.playerCount === 8
            && suspicion(game, p.seat, t.seat) >= 1.5) s += 2.2;
          // A large hand loses more to a skipped Play phase, and a
          // weapon makes the skipped turn hurt more, but a large hand
          // also holds Negation more often. Armor is irrelevant here.
          if (t.hand.length >= 4) s += 1.2;
          if (t.equipment.weapon) s += 0.6;
          if (t.role === "Monarch" && p.role === "Rebel") s += 1.6;
          return s * clamp(1 - 0.035 * t.hand.length, 0.82, 1);
        });
        if (bt) consider(bt.score - cost, action, [bt.seat]);
        break;
      }
      case "Lightning": {
        const next = game.players[game.nextAliveSeat(p.seat)];
        const nextAtt = next ? attitude(game, p, next) : 0;
        let score = p.hp >= 3 ? 2.6 : p.hp === 2 ? 0.8 : -4;
        if (nextAtt < -2) score += 1.8;
        if (nextAtt >= 2.5) score -= 3.2;
        if (excess > 0) score += 1;
        consider(score, action);
        break;
      }
      case "Something from Nothing":
        consider(7.5, action);
        break;
      case "Bumper Harvest":
        consider(6.8, action);
        break;
      case "Peach Garden": {
        let net = 0;
        for (const q of game.players) {
          if (!q.alive || q.hp >= q.maxHp) continue;
          net += q.seat === p.seat ? 3.2 : attitude(game, p, q) * 0.55;
        }
        if (p.hp <= 1) net += 5;
        consider(net, action);
        break;
      }
      case "Barbarian Invasion": case "Raining Arrows": {
        // Neither spell is an Attack card, so Nio Shield does not
        // apply. Eight Trigrams, conversion skills, and Monarch
        // helpers do, through the same supply pricing as Attacks.
        let net = 0;
        for (const q of game.players) {
          if (!q.alive || q.seat === p.seat) continue;
          const att = attitude(game, p, q);
          const supply = name === "Raining Arrows"
            ? dodgeSupplyChance(game, p, q, 1)
            : attackSupplyChance(game, q, 1, { excludeSeat: p.seat });
          const fail = clamp(1 - supply, 0.03, 0.97);
          net += -att * 0.5 * fail + (q.hp <= 1 && att < 0 ? 4 * fail : 0);
          if (att >= 3) net -= 2.2 * fail;
        }
        consider(net + 0.6, action);
        break;
      }
      case "Borrowed Sword": {
        const bt = bestTargetScore(game, p, targets, (holder) => {
          const victims = game.players.filter((q) => q.alive
            && q.seat !== holder.seat
            && game.canAttack(holder.seat, q.seat));
          if (!victims.length) return -30;
          // The holder Attack color is hidden. Against Nio Shield
          // only a red Attack (9 of 30) lands, unless the holder
          // weapon ignores armor. Victim defenses price as usual.
          const victimScore = Math.max(...victims.map((q) => {
            const colorFactor = armorName(q) === "Nio Shield"
              && weaponName(holder) !== "Blue Steel Sword" ? 0.32 : 1;
            const { hit } = attackHitChance(game, holder, q, null);
            return hostileValue(game, p, q) * (0.3 + 0.8 * hit * colorFactor)
              + (q.hp <= 1 ? 4 * hit * colorFactor : 0);
          }));
          const holderAtt = attitude(game, p, holder);
          // The holder may refuse and hand over the weapon instead.
          // A thin hand makes refusal likely, which is a prize from
          // an enemy holder and a loss from an ally holder.
          const pAttack = attackSupplyChance(game, holder, 1,
            { excludeSeat: p.seat });
          const weaponVal = equipmentValue(holder.equipment.weapon);
          const refuseValue = holderAtt < -2 ? weaponVal * 0.75
            : holderAtt >= 2.5 ? -weaponVal * 0.6 : 1.2;
          let s = pAttack * victimScore + (1 - pAttack) * refuseValue + 0.8;
          if (holderAtt < -2) s += 1.4;
          if (holderAtt > 3 && victimScore < 4) s -= 4;
          return s;
        });
        if (bt) consider(bt.score, action, [bt.seat]);
        break;
      }
      default: {
        if (card.type === "Equipment") {
          const slot = card.subtype === "Weapon" ? "weapon"
            : card.subtype === "Armor" ? "armor"
              : card.mount === "+1" ? "plusMount" : "minusMount";
          const current = p.equipment[slot];
          let score;
          if (!current) score = 3.2 + equipmentValue(card) * 0.45;
          else {
            score = (equipmentValue(card) - equipmentValue(current)) * 1.5;
            if (hasSkill(p, "Daredevil")) score += 4.2;
            if (card.name === "Zhuge Crossbow"
              && p.hand.filter((c) => c.name === "Attack").length >= 2) score += 3;
          }
          if (card.subtype === "Mount" && card.mount === "-1") {
            const reach = game.players.some((q) => q.alive && q.seat !== p.seat
              && attitude(game, p, q) < -2 && !game.canAttack(p.seat, q.seat));
            if (reach) score += 1.4;
          }
          consider(score, action);
        }
        break;
      }
    }
  }
  const best = pickTied(game, candidates);
  if (best.endTurn) return { endTurn: true };
  return { action: best.action, targets: best.targets, cardUids: best.cardUids };
}

function scoreSkillAction(game, p, action, targets, consider, excess) {
  const cheap = cheapestCards(game, p, p.hand, 2);
  const cheapValue = cheap.length ? cardKeepValue(game, p, cheap[0]) : 9;
  switch (action.skillName) {
    case "Benevolence": {
      const bt = bestTargetScore(game, p, targets, (t) => {
        const att = attitude(game, p, t);
        if (att < 1.5 && t.role !== "Monarch") return -30;
        let s = att * 0.7 + Math.max(0, 3 - t.hand.length) * 1.3;
        if (t.role === "Monarch" && p.role === "Minister") s += 3;
        if (p.hp < p.maxHp && p.hand.length >= 2) s += 4.5;
        return s;
      });
      if (bt) consider(bt.score - cheapValue * 0.4, action, [bt.seat]);
      break;
    }
    case "Equilibrium": {
      const junk = p.hand.filter((c) => cardKeepValue(game, p, c) < 5.2).length;
      const spareEquip = ["weapon", "armor", "plusMount", "minusMount"]
        .filter((s) => p.equipment[s] && hasSkill(p, "Daredevil")).length;
      consider(junk * 1.7 + spareEquip * 2 - 0.8, action);
      break;
    }
    case "Self Sacrifice": {
      const hasPeach = p.hand.some((c) => c.name === "Peach");
      let score = -30;
      if (p.hp >= 3) score = 4.6 - p.hand.length * 0.45;
      else if (p.hp === 2 && hasPeach) score = 3.4;
      else if (p.hp === 2 && p.hand.length <= 1) score = 2.2;
      if (p.flags && p.flags.selfSacrificeCount >= 2) score = -30;
      consider(score, action);
      break;
    }
    case "Prodigal Healer": {
      const bt = bestTargetScore(game, p, targets, (t) => {
        const att = t.seat === p.seat ? 6 : attitude(game, p, t);
        if (att < 1) return -30;
        let s = att * 0.75 + (t.hp <= 1 ? 6 : t.hp === 2 ? 3 : 1.2);
        if (t.role === "Monarch" && p.role === "Minister") s += 3;
        return s;
      });
      if (bt) consider(bt.score - cheapValue * 0.55, action, [bt.seat],
        cheap.length ? [cheap[0].uid] : []);
      break;
    }
    case "Betrothment": {
      const bt = bestTargetScore(game, p, targets, (t) => {
        const att = attitude(game, p, t);
        if (att < 0.5) return -30;
        let s = att * 0.6 + (t.hp <= 1 ? 5 : 2.4) + (p.hp < p.maxHp ? 3.4 : 0);
        if (t.role === "Monarch" && p.role === "Minister") s += 3;
        return s;
      });
      if (bt && cheap.length === 2) {
        consider(bt.score - cheap.reduce((s, c) => s + cardKeepValue(game, p, c), 0) * 0.5,
          action, [bt.seat], cheap.map((c) => c.uid));
      }
      break;
    }
    case "Lust": {
      const males = targets.map((seat) => game.players[seat])
        .filter((t) => t && t.alive);
      // Lust cost may come from hand or Equipment Zone.
      const lustPool = [...p.hand,
        ...["weapon", "armor", "plusMount", "minusMount"]
          .map((slot) => p.equipment[slot]).filter(Boolean)];
      const lustCost = cheapestCards(game, p, lustPool, 1)[0];
      if (males.length >= 2 && lustCost) {
        // Selection order: first is Duel initiator, second Attacks
        // first and loses ties. Price every ordered pair by who is
        // likely to run out of Attacks, conversion skills included,
        // so the damage lands on an enemy where possible.
        const pairOptions = [];
        for (const initiator of males) {
          for (const responder of males) {
            if (initiator.seat === responder.seat) continue;
            const win = duelWinChance(game, initiator, responder);
            const value = win * (hostileValue(game, p, responder)
                + (responder.hp <= 1 ? 9 : 0))
              + (1 - win) * (hostileValue(game, p, initiator)
                + (initiator.hp <= 1 ? 9 : 0));
            pairOptions.push({ score: value, pair: [initiator.seat, responder.seat] });
          }
        }
        const bestPair = pickTied(game, pairOptions);
        bestPair.value = bestPair.score;
        const costValue = cardKeepValue(game, p, lustCost);
        const score = bestPair.value * 0.85 + 1.4 - costValue * 0.4;
        consider(score, action, bestPair.pair, [lustCost.uid]);
      }
      break;
    }
    case "Sowing Distrust": {
      const bt = bestTargetScore(game, p, targets, (t) => {
        if (attitude(game, p, t) >= 2) return -30;
        let s = hostileValue(game, p, t) * 0.8 + 2.6;
        if (t.hp <= 1) s += 3.4;
        return s;
      });
      if (bt && p.hand.length >= 2) {
        const avg = p.hand.reduce((s, c) => s + cardKeepValue(game, p, c), 0) / p.hand.length;
        consider(bt.score - avg * 0.42, action, [bt.seat]);
      }
      break;
    }
    default:
      break;
  }
}

// Response decisions. options: [{cardUid, asName}] from the engine.
// Returns the options to play (possibly empty). For count above 1 the bot
// commits to the full set or declines at once, so it never wastes one card.
export function decideResponse(game, p, need, count, ctx) {
  const options = (ctx.options || []).filter((o) => o.cardUid);
  if (!options.length) return [];
  const cards = sortByKeep(game, p, options.map((o) => ({
    option: o,
    card: [...p.hand, ...["weapon", "armor", "plusMount", "minusMount"]
      .map((slot) => p.equipment[slot]).filter(Boolean)]
      .find((c) => c.uid === o.cardUid),
  })).filter((x) => x.card), (x) => x.card);
  if (cards.length < count) return [];
  // A response Attack still has a color. Into Nio Shield only a red
  // Attack lands, so spend red there and never lead with black.
  const responseTarget = need === "Attack"
    && (ctx.cardName === "Green Dragon Blade" || ctx.cardName === "Borrowed Sword")
    ? game.players[ctx.cardName === "Borrowed Sword"
      ? ctx.victimSeat : ctx.targetSeat] : null;
  const blockedOnly = !!responseTarget
    && cards.every((x) => nioBlocks(p, responseTarget, x.card));
  if (responseTarget && armorName(responseTarget) === "Nio Shield") {
    cards.sort((a, b) => (isRed(b.card) - isRed(a.card))
      || cardKeepValue(game, p, a.card) - cardKeepValue(game, p, b.card));
  }
  const source = ctx.sourceSeat != null ? game.players[ctx.sourceSeat] : null;
  const sourceAtt = source ? attitude(game, p, source) : 0;
  const damage = ctx.damage || 1;
  const lethal = p.hp <= damage;
  let commit = false;

  if (need === "Dodge") {
    if (lethal || p.hp <= 2) commit = true;
    else if (count >= 2) commit = cards.length >= 3 || p.hp <= 3;
    else if (p.hp === 3) commit = cards.length >= 2 || sourceAtt < -2;
    else if ((p.role === "Monarch" || p.role === "Minister") && p.hp <= 4) {
      commit = cards.length >= 1 && sourceAtt < -1;
    } else commit = cards.length >= 2 && sourceAtt < 0;
    if (ctx.cardName === "Raining Arrows" && p.hp >= 4 && cards.length === 1) commit = false;
    // Turncoat endgame: health entering the Monarch duel matters more
    // than one Dodge card, so spend it from four players left.
    if (p.role === "Turncoat" && p.hp <= 3
      && game.players.filter((q) => q.alive).length <= 4) commit = true;
  } else if (need === "Attack") {
    if (ctx.cardName === "Borrowed Sword") {
      const victim = ctx.victimSeat != null ? game.players[ctx.victimSeat] : null;
      const victimAtt = victim ? attitude(game, p, victim) : 0;
      const weaponValue = p.equipment.weapon ? equipmentValue(p.equipment.weapon) : 0;
      commit = victimAtt < -1.5
        || (victimAtt < 2.5 && weaponValue >= 7)
        || (p.role === "Rebel" && victim && victim.role === "Monarch");
      if (victim && victim.role === "Monarch" && p.role === "Minister") commit = false;
      if (victim && victim.role === "Monarch" && p.role === "Turncoat"
        && game.players.filter((q) => q.alive).length > 2) commit = false;
      // A black Attack into Nio Shield does nothing, but playing it
      // still keeps the weapon. Only a valuable weapon is worth the
      // wasted card; otherwise refuse and hand the weapon over.
      if (blockedOnly && weaponValue < 7.5) commit = false;
    } else if (ctx.cardName === "Barbarian Invasion") {
      commit = lethal || p.hp <= 2 || cards.length >= 2 || sourceAtt < -3;
      if (p.hp >= 4 && cards.length === 1) commit = false;
    } else if (ctx.cardName === "Green Dragon Blade") {
      const target = ctx.targetSeat != null ? game.players[ctx.targetSeat] : null;
      commit = !!target && attitude(game, p, target) < 0
        && (target.hp <= 2 || cards.length >= 2);
      // The follow-up is a fresh Attack, so Nio Shield blocks a
      // black one exactly as it would have blocked the first.
      if (blockedOnly) commit = false;
    } else {
      // Duel and similar.
      if (lethal || p.hp <= 2) commit = true;
      else if (count >= 2) commit = cards.length >= 3;
      else commit = cards.length >= 2 || sourceAtt < -2.5 || p.hp === 3;
      if (sourceAtt >= 4 && p.hp > damage) commit = false;
    }
  }
  if (!commit) return [];
  return cards.slice(0, count).map((x) => x.option);
}

export function decidePeachRescue(game, p, dying, needed, options) {
  const usable = sortByKeep(game, p, (options || []).filter((o) => o.cardUid)
    .map((o) => ({ option: o, card: [...p.hand,
      ...["weapon", "armor", "plusMount", "minusMount"]
        .map((slot) => p.equipment[slot]).filter(Boolean)]
      .find((c) => c.uid === o.cardUid) }))
    .filter((x) => x.card), (x) => x.card);
  if (!usable.length) return [];
  const att = p.seat === dying.seat ? 10 : attitude(game, p, dying);
  let willing = att >= 2.5
    || (p.role === "Monarch" && att >= 1)
    || (p.role === "Minister" && att >= 1.5);
  if (dying.role === "Monarch") {
    willing = p.role === "Minister"
      || (p.role === "Turncoat" && game.players.filter((q) => q.alive).length > 2)
      || p.seat === dying.seat;
  }
  if (p.seat === dying.seat) willing = true;
  if (!willing) return [];
  // A Minister spends every Peach on the Monarch. Others cap the spend
  // when the rescue needs many Peaches and their own health is thin.
  let cap = needed;
  if (dying.role !== "Monarch" && p.seat !== dying.seat && p.hp <= 1) cap = Math.min(cap, 1);
  return usable.slice(0, Math.min(cap, usable.length)).map((x) => x.option);
}

export function decideNegation(game, p, ctx) {
  const negations = p.hand.filter((c) => c.name === "Negation").length;
  if (!negations) return false;
  const target = game.players[ctx.targetSeat];
  const source = ctx.sourceSeat != null ? game.players[ctx.sourceSeat] : null;
  if (!target) return false;
  const att = target.seat === p.seat ? 8 : attitude(game, p, target);
  const spell = ctx.spellName;
  // Positive magnitude: spell helps the target. Negative: spell harms.
  let effect = 0;
  switch (spell) {
    case "Lightning": effect = -8; break;
    case "Acedia": effect = -6.5; break;
    case "Duel": effect = target.hp <= 1 ? -8.5 : -6; break;
    case "Steal": case "Burning Bridges": effect = -5.4; break;
    case "Borrowed Sword": effect = -5.6; break;
    case "Barbarian Invasion": case "Raining Arrows":
      effect = target.hp <= 1 ? -8 : -5.6; break;
    case "Something from Nothing": effect = 4.2; break;
    case "Bumper Harvest": effect = 3.4; break;
    case "Peach Garden": effect = target.hp < target.maxHp ? 4.6 : 0.5; break;
    default: effect = -4; break;
  }
  if (spell === "Lightning") {
    // Negating passes Lightning on. Do not pass it onto an ally.
    const next = game.nextAliveSeat(target.seat);
    const nextPlayer = game.players[next];
    if (nextPlayer && attitude(game, p, nextPlayer) >= 3 && att < 8) return false;
  }
  const value = ctx.negated ? effect * att : -effect * att;
  let threshold = negations >= 2 ? 16 : 30;
  if (effect > 0) threshold = Math.max(threshold, 44);
  if (target.role === "Monarch" && p.role === "Minister") {
    threshold = (effect <= -6 || target.hp <= 2) ? 6 : 60;
  }
  if (target.role === "Monarch" && p.role === "Turncoat" && target.hp <= 3) threshold = 10;
  if (target.role === "Monarch" && p.role === "Turncoat" && target.hp > 2
    && game.playerCount === 8 && game.turnCount < game.playerCount * 3) {
    // Camouflage: do not spend Negation shielding a healthy Monarch
    // early and read as a Minister. A frail Monarch still gets cover
    // through the rule above.
    threshold = Math.max(threshold, 44);
  }
  if (p.role === "Turncoat" && p.seat === target.seat && effect < 0
    && game.players.filter((q) => q.alive).length <= 4) threshold = 12;
  if (p.role === "Rebel" && game.playerCount === 5 && att >= 2.5) threshold = 12;
  if (p.role === "Monarch" && att >= 3 && effect <= -5.4) threshold = 12;
  if (p.role === "Minister" && att >= 3 && effect <= -6) threshold = 14;
  if (p.role === "Rebel" && target.role === "Monarch" && effect > 0) threshold = 12;
  if (p.seat === target.seat && effect < 0 && !ctx.negated) threshold = 18;
  // A caster may still deny another player a beneficial
  // per-target effect, notably after picking Negation from
  // Bumper Harvest during its own resolution.
  if (source && source.seat === p.seat && !ctx.negated &&
      !(target.seat !== p.seat &&
        (spell === "Bumper Harvest" || spell === "Peach Garden"))) {
    return false;
  }
  return value > threshold;
}

export function decideYesNo(game, p, skillName, ctx = {}) {
  const target = ctx.targetSeat != null ? game.players[ctx.targetSeat] : null;
  const att = target ? attitude(game, p, target) : 0;
  // Monarch opening restraint covers preparation skills that spend
  // cards or the draw to attack unknowns. Defensive and draw skills
  // still fire. See choosePlay for the full rule.
  const monarchOpening = game.playerCount === 8 && p.role === "Monarch"
    && game.turnCount === 0;
  if (monarchOpening && (skillName === "Bared Bodied"
    || skillName === "Assault")) return false;
  switch (skillName) {
    case "Stargazing": case "Goddess of Luo River": case "Heroic":
    case "Beauty Outshining the Moon": case "Jealousy of God":
    case "Composure": case "Legacy": case "Kirin Bow":
      return true;
    case "Bared Bodied": {
      const hasAttack = p.hand.some((c) => c.name === "Attack"
        || (hasSkill(p, "God of War") && isRed(c))
        || (hasSkill(p, "Braveheart") && c.name === "Dodge"));
      const hasDuel = p.hand.some((c) => c.name === "Duel");
      const enemyInRange = game.players.some((q) => q.alive && q.seat !== p.seat
        && attitude(game, p, q) < -1.5 && game.canAttack(p.seat, q.seat));
      return (hasAttack && enemyInRange) || hasDuel;
    }
    case "Assault": {
      const victims = game.players.filter((q) => q.alive && q.seat !== p.seat
        && q.hand.length >= 2 && attitude(game, p, q) < 0);
      return victims.length >= 1 && p.hand.length <= 5;
    }
    case "Divine Wisdom":
      return p.hp < p.maxHp && p.hand.length > p.hp
        && p.hand.every((c) => cardKeepValue(game, p, c) < 7.5);
    case "Dauntless": {
      const basic = p.hand.filter((c) => c.type === "Basic");
      if (!basic.length) return false;
      const cheap = Math.min(...basic.map((c) => cardKeepValue(game, p, c)));
      // The target is fixed: the player ending their turn, passed
      // as ctx.targetSeat. Price that player only, never a free pick.
      const victim = ctx && ctx.targetSeat != null
        ? game.players[ctx.targetSeat] : null;
      if (!victim || !victim.alive || victim.seat === p.seat) return false;
      const worthwhile = attitude(game, p, victim) < -1.5
        && (["weapon", "armor", "plusMount", "minusMount"].some((s) => victim.equipment[s])
          || victim.hp <= 1);
      return worthwhile && cheap < 7.5;
    }
    case "Retaliation": {
      if (!target) return false;
      const hasCards = target.hand.length > 0
        || ["weapon", "armor", "plusMount", "minusMount"].some((s) => target.equipment[s]);
      return hasCards && att < 3;
    }
    case "Treachery":
      return !!(ctx.causeCards && ctx.causeCards.length)
        && Math.max(...ctx.causeCards.map((c) => cardKeepValue(game, p, c))) >= 4.4;
    case "Staunchness":
      return !!target && att < 3;
    case "Cavalry":
      return !!target && att < 1 && target.hand.length >= 1;
    case "Deflection": {
      if (!ctx.redirectSeats || !ctx.redirectSeats.length) return false;
      const best = Math.min(...ctx.redirectSeats.map(
        (seat) => attitude(game, p, game.players[seat])));
      const cheap = p.hand.length
        ? Math.min(...p.hand.map((c) => cardKeepValue(game, p, c))) : 9;
      return best < 1 && cheap < 8;
    }
    case "Green Dragon Blade":
      // Only follow up with an Attack the armor lets through.
      return !!target && att < 0
        && ownAttackCards(p).some((c) => !nioBlocks(p, target, c));
    case "Rock Cleaving Axe": {
      if (!target) return false;
      const pool = [...p.hand,
        ...["armor", "plusMount", "minusMount"]
          .map((s) => p.equipment[s]).filter(Boolean)];
      if (pool.length < 2) return false;
      const cheapTwo = cheapestCards(game, p, pool, 2)
        .reduce((s, c) => s + cardKeepValue(game, p, c), 0);
      return att < 0 && (target.hp <= 1 || cheapTwo < 8.5);
    }
    case "Frost Sword": {
      if (!target) return false;
      if (att >= 2.5) return true;
      const targetCards = target.hand.length
        + ["weapon", "armor", "plusMount", "minusMount"].filter((s) => target.equipment[s]).length;
      return target.hp > 1 && targetCards >= 2 && att < 0;
    }
    case "Axe of Insanity": case "Pan Feng":
      return !!target && att < 2
        && ["weapon", "armor", "plusMount", "minusMount"].some((s) => target.equipment[s]);
    case "Prudence":
      return game.players.some((q) => q.alive && q.seat !== p.seat
        && attitude(game, p, q) >= 1.5 && q.hand.length <= 2);
    case "Entourage": case "Influencing":
      return true;
    default:
      return true;
  }
}

// Necromancy: replace the judgement card only when it flips a result the
// bot cares about, spending the cheapest card that flips it.
export function decideNecromancy(game, p, judgementCard, want, ownerSeat) {
  if (!want || !p.hand.length) return null;
  const owner = game.players[ownerSeat];
  const ownerAtt = owner.seat === p.seat ? 8 : attitude(game, p, owner);
  const currentGood = want(judgementCard);
  const wantGood = ownerAtt >= 0;
  if (currentGood === wantGood) return null;
  if (Math.abs(ownerAtt) < 1.2 && owner.seat !== p.seat) return null;
  const flipping = sortByKeep(game, p,
    p.hand.filter((c) => want(c) === wantGood), (c) => c);
  if (!flipping.length) return null;
  if (cardKeepValue(game, p, flipping[0]) > 8.6 && ownerAtt < 6) return null;
  return flipping[0];
}

export function chooseTarget(game, p, seats, purpose) {
  const candidates = (seats || []).map((seat) => game.players[seat])
    .filter((t) => t && t.alive);
  if (!candidates.length) return null;
  const score = (t) => {
    const att = t.seat === p.seat ? 8 : attitude(game, p, t);
    switch (purpose) {
      case "heal": case "give": case "prudence":
        return att * 1.2 + (t.hp <= 1 ? 5 : 0) + Math.max(0, 3 - t.hand.length)
          + (t.role === "Monarch" && p.role === "Minister" ? 5 : 0);
      case "assault": case "steal":
        return -att + t.hand.length * 0.8;
      case "deflection": case "borrowedVictim": {
        // An Attack is coming at this player with a hidden color, so
        // price armor, hand size, and conversion skills. Nio Shield
        // stops the black majority of Attacks.
        const colorFactor = armorName(t) === "Nio Shield" ? 0.32 : 1;
        const { hit } = attackHitChance(game, p, t, null);
        return hostileValue(game, p, t) * (0.3 + 0.8 * hit * colorFactor)
          + (t.hp <= 1 ? 4 * hit * colorFactor : 0);
      }
      case "sowing": case "hostile":
        return hostileValue(game, p, t);
      default:
        return -att;
    }
  };
  return pickTied(game,
    candidates.map((t) => ({ seat: t.seat, score: score(t) }))).seat;
}

export function chooseTakeCard(game, p, target, mode) {
  const att = attitude(game, p, target);
  const options = [];
  if (target.hand.length) {
    options.push({ zone: "hand", cardUid: null, value: 4.6 + Math.min(1.6, target.hand.length * 0.2) });
  }
  if (mode !== "assault") {
    for (const slot of ["weapon", "armor", "plusMount", "minusMount"]) {
      const card = target.equipment[slot];
      if (card) {
        options.push({
          zone: "equipment", cardUid: card.uid,
          value: equipmentValue(card) - 0.6 + (mode === "steal" ? 0.8 : 0),
        });
      }
    }
    for (const card of target.judgement) {
      let value = 2;
      const delayed = card.asDelayed || card.name;
      if (delayed === "Acedia") value = att >= 2 ? 9 : 0.5;
      if (delayed === "Lightning") value = att >= 2 ? 7.5 : 1;
      options.push({ zone: "judgement", cardUid: card.uid, value });
    }
  }
  if (!options.length) return null;
  const { zone, cardUid } = pickTied(game,
    options.map((o) => ({ ...o, score: o.value })));
  return { zone, cardUid };
}

export function chooseBumperCard(game, p, cards) {
  return sortByKeep(game, p, [...cards], (c) => c, true)[0];
}

export function arrangeStargazing(game, p, cards) {
  const scored = sortByKeep(game, p, [...cards], (c) => c, true);
  const mine = scored.slice(0, Math.min(2, scored.length));
  const rest = scored.slice(mine.length);
  // The next players draw what follows. Leave them the weakest cards on
  // top and bury cards that would help them at the bottom.
  const weakFirst = sortByKeep(game, p, [...rest], (c) => c);
  // Two for me, the rest stay on top weakest first, unless a card is
  // strong enough to bury at the bottom.
  const buried = weakFirst.filter((c) => cardKeepValue(game, p, c) >= 7.4);
  const kept = weakFirst.filter((c) => cardKeepValue(game, p, c) < 7.4);
  return { top: [...mine, ...kept], bottom: buried };
}

export function distributeLegacy(game, p, cards) {
  const allies = game.players.filter((q) => q.alive
    && (q.seat === p.seat || attitude(game, p, q) >= 1.5));
  const pool = allies.length ? allies : [p];
  return cards.map((card) => {
    const scored = pool.map((q) => {
      let score = (q.seat === p.seat ? 5 : attitude(game, p, q))
        + Math.max(0, 3 - q.hand.length);
      if (card.name === "Peach" && q.hp <= 1) score += 6;
      if (card.name === "Dodge" && q.hp <= 2) score += 3;
      if (card.type === "Equipment") {
        const slot = card.subtype === "Weapon" ? "weapon"
          : card.subtype === "Armor" ? "armor"
            : card.mount === "+1" ? "plusMount" : "minusMount";
        if (!q.equipment[slot]) score += 3;
      }
      return { seat: q.seat, score };
    });
    return { cardUid: card.uid, target: pickTied(game, scored).seat };
  });
}

export function chooseSuit(game, p) {
  // Zhou Yu hands over a random card. Guess the suit family his hand most
  // likely holds by deck weight; hearts and diamonds run slightly light.
  return game.rng && game.rng() < 0.5 ? "club" : "spade";
}
