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
// - Expansion pricing: Rattan Armor blocks ordinary Attacks and adds
//   fire damage, Silver Lion Helmet caps damage at 1, elemental hits
//   on a chained player spread through the whole chain (allies priced
//   as a cost), Wine is drunk only when the extra damage pays, flipped
//   players are deprioritised, and Points Duel cards trade rank against
//   keep value instead of always spending the highest rank.
// - Target scoring prices public defenses in expected value: armor, hand
//   count, health, conversion skills, Monarch helpers, and weapon
//   follow-ups. Disruption sequences before the Attack it serves:
//   Burning Bridges and Steal strip the Dodge pool or the blocking
//   armor first, equip still first, Wine re-prices after. Xiao Qiao
//   Heavenly Scent taxes Attack, Duel, and Flame Tactic pricing,
//   since the damage may move to an ally who then draws. A black
//   Attack into Nio Shield scores as wasted, since
//   the shield returns it before Dodge, unless a pre-shield effect such
//   as Yin-Yang Swords still pays out. Hidden hands are probabilities
//   from deck composition, never read directly.

import { SUITS, IDENTITIES } from "./data.js";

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
  const pool = (IDENTITIES[game.playerCount]
    || IDENTITIES[5]).slice(1);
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
      // 6-player: the Turncoat plays minister-like, heavily,
      // until two Rebels are dead. Shield the Monarch while
      // anyone else lives; the kill guards still apply.
      if (game.playerCount === 6
        && game.players.filter((q) => !q.alive
          && q.role === "Rebel").length < 2) {
        return target.hp <= 3 ? 9 : 6;
      }
      // Early camouflage, 8-player first three rounds only: do not
      // over-shield the Monarch and read as a Minister. Stay near
      // neutral unless the Monarch is genuinely frail. 7-player
      // games use the generic balance logic below; inheriting the
      // 8-player tuning made the Monarch side far too strong.
      if (game.playerCount === 8 && game.turnCount < game.playerCount * 3) {
        // Quiet Turncoat (iteration 2 restored): near-neutral
        // toward a healthy Monarch, shield only a frail one.
        return target.hp <= 2 ? 7 : 1;
      }
      // 7-player balance: three Rebels cannot dent a healthy
      // Monarch side alone, so the Turncoat pressures a healthy
      // Monarch and only shields a genuinely frail one. The kill
      // guards still keep the Monarch alive for the final duel.
      if (game.playerCount === 7 && alive.length >= 5) {
        return target.hp <= 2 ? 6 : target.hp >= 4 ? -1 : 1;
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
    base = game.playerCount === 5 ? s * 1.9 - 0.55
      : game.playerCount === 7 ? s * 1.7 - 0.8 : s * 1.35 - 1.1;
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
    else if (game.playerCount === 6 && rebelDeaths < 2) {
      // Minister-like, heavily: hit Rebel reads hard, spare
      // Minister reads, until two Rebels are dead. Only then
      // does the normal balance and jump-board logic below run.
      base = -s * 2.3 - 1.1;
    }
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
      // Quiet Turncoat early (iteration 2 restored): near-
      // neutral reads both ways, slight lean against clear
      // Rebel behavior since the Monarch must survive.
      base = -s * 0.65 - 0.35;
    }
    else if (game.playerCount === 8 && rebelDeaths >= 3) base = s * 1.6 - 1.4;
    else if (game.playerCount === 8 && rebelDeaths < 3 && alive.length >= 5) base = -s * 1.8 - 0.9;
    else if (game.playerCount === 7 && alive.length >= 5
      && !(monarch && monarch.hp <= 2)) {
      // 7-player balance against the Monarch side: spare Rebel
      // reads, hit Minister reads, until the field thins or the
      // Monarch is frail enough to need shielding instead.
      base = s * 0.4 - 0.95;
    }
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
  "Guding Blade": 6.6, "Feathered Fan": 7.0,
};

export function equipmentValue(card) {
  if (!card) return 0;
  if (card.subtype === "Weapon") return (WEAPON_VALUE[card.name] || 6) + (card.range || 1) * 0.25;
  if (card.subtype === "Armor") {
    if (card.name === "Eight Trigrams Formation") return 7.6;
    if (card.name === "Silver Lion Helmet") return 7.4;
    if (card.name === "Rattan Armor") return 7.2;
    return 7.0;
  }
  if (card.subtype === "Mount") return card.mount === "+1" ? 6.4 : 6.0;
  return 4;
}

function hasSkill(p, name) {
  if (!p || p.skillsLost) return false;
  if (p.lostSkills && p.lostSkills.includes(name)) return false;
  if (p.gainedSkills && p.gainedSkills.includes(name)) return true;
  if (!p.general) return false;
  const skill = p.general.skills.find((s) => s.name === name);
  if (!skill || skill.awakened) return false;
  return true;
}

// Liu Shan Relish: an Attack on him is not one card, it is the
// Attack plus the cheapest other Basic in hand, discarded before
// Dodge or damage. No other Basic means the Attack has no effect
// at all. Price the actual card a human would pay: a surplus
// Attack is cheap, the only Dodge or Peach is dear, and a card
// that would be shed at the hand limit anyway costs little.
// Duel is not an Attack and never pays this tax.
export function relishAttackTax(game, p, target, card = null) {
  if (!p || !target || !hasSkill(target, "Relish")) return 0;
  const spent = new Set(card && card.costUids ? card.costUids
    : card && card.uid ? [card.uid] : []);
  const basics = p.hand.filter((c) => c.type === "Basic"
    && !spent.has(c.uid));
  if (!basics.length) return Infinity;
  const cheapest = Math.min(...basics.map((c) =>
    cardKeepValue(game, p, c)));
  const remaining = p.hand.length - spent.size;
  const shedFactor = remaining > p.hp ? 0.35 : 1;
  return clamp(cheapest * 0.55, 1.4, 5.2) * shedFactor;
}

// Stargazing resolves in Preparation, immediately before the
// Judgement phase, so Zhuge Liang and awakened Jiang Wei see up
// to five deck cards and can put a heart or club first for
// Acedia or Starvation, or a safe card first for Lightning.
// The delayed Spell is not useless, judgement cards are finite
// and the arranged top also feeds the draw, but its expected
// harm falls hard. The tax scales with cards seen: five alive
// sees five, two alive sees two. Unawakened Jiang Wei has no
// Stargazing yet, because the printed skill stays locked until
// Legacy grants it, and hasSkill already encodes that.
export function stargazingDelayedTax(game, target, spellName) {
  if (!target || !hasSkill(target, "Stargazing")) return 0;
  const base = { Acedia: 3.6, Starvation: 3.2, Lightning: 4.2 }[spellName];
  if (!base) return 0;
  const alive = game && game.players
    ? game.players.filter((q) => q.alive).length : 5;
  const seen = Math.min(5, Math.max(1, alive));
  return base * (seen - 1) / 4;
}

// Quiet Turncoat early survival (tuning branch): at 8 players
// the first three rounds while at least six live (iteration 2,
// restored). Retains Attack and Dodge as answers to Barbarian
// Invasion and Raining Arrows and avoids proactive hostile
// plays. Lethal finishes and surplus sheds exempt in choosePlay.
export function earlyTurncoatSurvival(game, p) {
  if (!game || !p || p.role !== "Turncoat") return false;
  if (game.playerCount !== 8) return false;
  if (game.turnCount >= game.playerCount * 3) return false;
  return game.players.filter((q) => q.alive).length >= 6;
}

// 6-player Monarch early survival (tuning branch): one Minister
// against three Rebels, so for the first three rounds the Monarch
// preserves defense, equips, heals, and avoids provoking players
// without a clear Rebel read. Clear Rebel reads and lethal
// finishes stay exempt in choosePlay.
export function earlyMonarchSurvival(game, p) {
  if (!game || !p || p.role !== "Monarch") return false;
  if (game.playerCount !== 6) return false;
  if (game.turnCount >= game.playerCount * 3) return false;
  return game.players.filter((q) => q.alive).length >= 5;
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
    case "Fire Attack": case "Thunder Attack": v = 5.7; break;
    case "Wine": v = 5.6 + lowHp; break;
    case "Iron Chains": v = 5.3; break;
    case "Flame Tactic": v = 5.4; break;
    case "Starvation": v = 5.7; break;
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
  if (["Attack", "Fire Attack", "Thunder Attack"].includes(card.name)
    && p.hand.filter((c) => ["Attack", "Fire Attack", "Thunder Attack"]
      .includes(c.name)).length > 2 && !hasSkill(p, "Battle Cry")
    && !(p.equipment.weapon && p.equipment.weapon.name === "Zhuge Crossbow")) v -= (dup - 2) * 1.1;
  if (card.name === "Dodge" && dup > 2) v -= (dup - 2) * 0.9;
  if (card.name === "Negation" && dup > 2) v -= (dup - 2) * 1.4;
  if (card.type === "Equipment" && dup > 1) v -= 1.2;
  if (p.role === "Minister" && (card.name === "Peach" || card.name === "Negation")) {
    v += game.playerCount === 8 ? 0.8 : 0.6;
  }
  if (p.role === "Turncoat"
    && ["Peach", "Dodge", "Negation"].includes(card.name)) v += 1.2;
  // Early survival reserve: first two Attack-family cards and first
  // two Dodges are held as area-Spell answers, so discarding and
  // cost pricing both protect them. Surplus copies stay spendable.
  if (earlyTurncoatSurvival(game, p)) {
    const attacks = p.hand.filter((c) => ["Attack", "Fire Attack",
      "Thunder Attack"].includes(c.name)).length;
    if (["Attack", "Fire Attack", "Thunder Attack"].includes(card.name)) {
      v += attacks <= 1 ? 2.6 : attacks === 2 ? 1.7 : 0.6;
    }
    if (card.name === "Dodge") v += dup <= 1 ? 2.4 : dup === 2 ? 1.6 : 0.5;
    if (card.name === "Wine") v += 0.8;
  }
  // 6-player Monarch early survival reserve: hold Dodge, Peach,
  // Negation, and one Attack against the three-Rebel opening.
  if (earlyMonarchSurvival(game, p)) {
    if (card.name === "Dodge") v += dup <= 1 ? 1.8 : 0.9;
    if (card.name === "Peach" || card.name === "Negation") v += 1.2;
    if (["Attack", "Fire Attack", "Thunder Attack"].includes(card.name)) {
      const attacks = p.hand.filter((c) => ["Attack", "Fire Attack",
        "Thunder Attack"].includes(c.name)).length;
      v += attacks <= 1 ? 1.6 : 0.5;
    }
  }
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
  if (hasSkill(p, "Cut Supply") && !isRed(card)
    && (card.type === "Basic" || card.type === "Equipment")) v += 0.5;
  if (hasSkill(p, "Chain Stratagems") && card.suit === "club") v += 0.6;
  if (hasSkill(p, "Arson") && isRed(card)) v += 0.5;
  if (hasSkill(p, "See Through") && !isRed(card)) v = Math.max(v, 6.2);
  if (hasSkill(p, "Drunkard") && card.suit === "spade") v += 0.7;
  if (hasSkill(p, "Heavenly Scent")
    && (card.suit === "heart" || card.suit === "spade")) v += 0.8;
  if (hasSkill(p, "Bewilder")) v += 0.4;
  // Public board state reprices expansion cards. An elemental Attack
  // into a chained, Rattan-wearing enemy is a different card from the
  // same Attack with no chain on the table, and Iron Chains is worth
  // keeping while chained allies need unlinking or an elemental card
  // in hand wants a chain to spread through.
  const chainedEnemies = game.players.filter((q) => q.alive && q.chained
    && q.seat !== p.seat && attitude(game, p, q) < -1).length;
  const chainedAllies = game.players.filter((q) => q.alive && q.chained
    && (q.seat === p.seat || attitude(game, p, q) >= 2.5)).length;
  if (card.name === "Fire Attack" || card.name === "Thunder Attack") {
    if (chainedEnemies) v += 0.7 + 0.3 * chainedEnemies;
    if (chainedAllies) v -= 0.5 * chainedAllies;
    if (card.name === "Fire Attack" && game.players.some((q) => q.alive
      && q.seat !== p.seat && attitude(game, p, q) < -1
      && q.equipment && q.equipment.armor
      && q.equipment.armor.name === "Rattan Armor")) v += 0.8;
  }
  if (card.name === "Iron Chains") {
    if (chainedAllies) v += 1.1;
    if (p.hand.some((c) => c.name === "Fire Attack"
      || c.name === "Thunder Attack" || c.name === "Flame Tactic")) v += 0.8;
  }
  if (card.name === "Flame Tactic"
    && new Set(p.hand.map((c) => effectiveSuitOf(p, c))).size >= 3) v += 0.6;
  if (card.name === "Attack" && weaponName(p) === "Feathered Fan") v += 0.5;
  if (card.name === "Wine" && p.hp <= 2) v += 0.8;
  if (p.flags && p.flags.heroicDuoColor
    && isRed(card) !== (p.flags.heroicDuoColor === "red")) v += 0.8;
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
  "Xiahou Yuan": 7.4, "Cao Ren": 7.2, "Huang Zhong": 7.6,
  "Wei Yan": 7.4, "Xiao Qiao": 7.4, "Zhou Tai": 7.6,
  "Zhang Jiao": 7.4, "Yu Ji": 6.8, "Xu Huang": 7.2, "Cao Pi": 7.8,
  "Zhu Rong": 7.4, "Meng Huo": 7.2, "Sun Jian": 7.4, "Lu Su": 7.6,
  "Jia Xu": 7.8, "Dong Zhuo": 7.2, "Dian Wei": 7.4, "Xun Yu": 7.8,
  "Pang Tong": 7.8, "Wolong Zhuge": 7.8, "Taishi Ci": 7.6,
  "Pang De": 7.4, "Yan Liang & Wen Chou": 7.2, "Yuan Shao": 7.4,
  "Zhang He": 7.6, "Deng Ai": 7.6, "Jiang Wei": 7.4,
  "Liu Shan": 7.2, "Sun Ce": 7.8,
  "Zhang Zhao & Zhang Hong": 7.4, "Cai Wenji": 7.2,
};
const AGGRESSIVE = new Set(["Lv Bu", "Huang Gai", "Ma Chao", "Gan Ning", "Zhou Yu",
  "Diao Chan", "Yue Jin", "Zhang Fei", "Xu Chu", "Zhang Liao",
  "Xiahou Yuan", "Huang Zhong", "Wei Yan", "Dian Wei", "Taishi Ci",
  "Pang De", "Sun Ce", "Zhu Rong", "Jiang Wei", "Yuan Shao",
  "Yan Liang & Wen Chou", "Dong Zhuo", "Zhang Jiao"]);
const SURVIVOR = new Set(["Zhuge Liang", "Zhao Yun", "Sun Shangxiang", "Hua Tuo",
  "Lv Meng", "Zhen Ji", "Sima Yi", "Lu Xun", "Da Qiao", "Hua Xiong",
  "Zhou Tai", "Xiao Qiao", "Pang Tong", "Wolong Zhuge", "Jia Xu",
  "Cao Pi", "Liu Shan", "Cao Ren", "Deng Ai", "Zhang He"]);
// Turncoat draft weights: self-sustaining generals first. Card draw,
// healing, defense, and survival skills carry a lone player through
// the long game; pure aggression does not.
const SELF_SUSTAIN = {
  "Zhuge Liang": 3.4, "Sun Shangxiang": 3.2, "Hua Tuo": 3.2,
  "Zhao Yun": 3.0, "Zhen Ji": 3.0, "Sima Yi": 2.8, "Guo Jia": 2.8,
  "Lu Xun": 2.6, "Lv Meng": 2.6, "Da Qiao": 2.4, "Huang Yueying": 2.4,
  "Cao Cao": 2.2, "Sun Quan": 2.2, "Liu Bei": 2.0, "Lady Gan": 2.0,
  "Xiahou Dun": 1.8, "Hua Xiong": 1.8, "Gan Ning": 1.4, "Zhou Yu": 1.4,
  "Zhang Liao": 1.2, "Diao Chan": 1.2, "Zhou Tai": 3.0,
  "Pang Tong": 2.8, "Wolong Zhuge": 2.6, "Xun Yu": 2.4,
  "Lu Su": 2.4, "Cao Pi": 2.2, "Meng Huo": 1.8,
  "Wei Yan": 1.8, "Xiao Qiao": 2.0, "Jia Xu": 2.2, "Deng Ai": 2.0,
  "Zhang He": 1.8, "Cao Ren": 1.6, "Sun Jian": 1.6, "Xun Yu": 1.8,
};

const PROTECTIVE = new Set(["Hua Tuo", "Lady Gan", "Liu Bei", "Sun Shangxiang",
  "Zhuge Liang", "Guo Jia", "Sima Yi", "Cao Cao", "Sun Quan", "Da Qiao",
  "Xun Yu", "Lu Su", "Zhang Zhao & Zhang Hong", "Cao Pi", "Liu Shan",
  "Zhou Tai", "Xiao Qiao", "Wolong Zhuge", "Pang Tong"]);

export function pickGeneral(options, role, monarchGeneral, rng = Math.random, ctx = {}) {
  // Yu Ji is excluded from the bot pool entirely.
  const pool = options.filter((g) => !g.botExcluded);
  if (pool.length) options = pool;
  let best = options[0];
  let bestScore = -Infinity;
  for (const g of options) {
    // Health has diminishing draft value past 4. Dong Zhuo at 8 HP (9
    // as Monarch) is a large hand limit and a long life, not twice a
    // 4 HP general, and Breakdown taxes him every Final Phase. The
    // same curve stops Hua Xiong winning drafts on HP alone.
    const hpValue = Math.min(g.maxHp, 4) + Math.max(0, g.maxHp - 4) * 0.12;
    let score = (GENERAL_STRENGTH[g.name] || 7) + hpValue * 0.55 + rng() * 0.8;
    if (role === "Monarch") {
      if (["Cao Cao", "Liu Bei", "Sun Quan"].includes(g.name)) score += ctx.playerCount === 5 ? 1.6 : 2.8;
      // 6-player tuning branch: a nudge toward pro-survival
      // generals, not the old block. Strength and Monarch skill
      // still lead; survival breaks close calls.
      if (ctx.playerCount === 6) {
        if (PROTECTIVE.has(g.name)) score += 1.0;
        if (SURVIVOR.has(g.name)) score += 0.7;
        score += hpValue * 0.25;
      }
      // Expansion Monarch draft: a Monarch skill that actually fires
      // (Entourage, Influencing, Deliverance, Yellow Sky, Exalted,
      // Tyrant, Descent, Hegemony) outranks a plain strong general.
      if (g.skills && g.skills.some((sk) => sk.monarch)) score += 1.0;
      score += hpValue * 0.4;
    }
    if (role === "Minister") {
      if (monarchGeneral && g.kingdom === monarchGeneral.kingdom) {
        score += ctx.playerCount === 5 ? 2.3 : (ctx.expansion && ctx.playerCount !== 7 ? 1.3 : 0.7);
      }
      if (PROTECTIVE.has(g.name)) score += ctx.playerCount === 8 ? 2.2 : 0.6;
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
      score += hpValue * 0.35;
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
  if ((armorName(target) === "Eight Trigrams Formation"
      || (!armorName(target) && hasSkill(target, "Eight Trigrams")))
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
  const cards = p.hand.filter((c) => ["Attack", "Fire Attack", "Thunder Attack"].includes(c.name)
    || (hasSkill(p, "Braveheart") && c.name === "Dodge")
    || (hasSkill(p, "God of War") && isRed(c)));
  if (hasSkill(p, "God of War")) {
    cards.push(...equipCardsOf(p).filter((c) => isRed(c)
      && !cards.some((h) => h.uid === c.uid)));
  }
  return cards;
}

// Early Rebel targeting: 4-round grace at 6 players, 2-round
// grace at 8 players (tuning branch).
// 7-player games are excluded: with two Ministers and three
// Rebels the grace period starved Rebel pressure and the
// Monarch side won about three quarters of expansion games. For the first three rounds, a Rebel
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
  if ((game.playerCount !== 6 && game.playerCount !== 8) || p.role !== "Rebel") return 0;
  const graceRounds = game.playerCount === 8 ? 2 : 4;
  if (game.turnCount >= game.playerCount * graceRounds) return 0;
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

// 5-player Turncoat experiment B, shipped in v3.0.6: the
// Turncoat prioritizes killing the Minister. While at least
// four players live, a minister-read target (this Turncoat
// public suspicion at most -1.5) gains hostile shift +6, plus
// +4 more at 2 HP or less, plus +3 more at 1 HP (strengthened
// in the tuning branch). The Monarch
// is never shifted, so the final duel stays intact, and
// 8-player games are untouched.
export function turncoatMinisterShift(game, p, target) {
  if (!game || game.playerCount !== 5 || !p || !target) return 0;
  if (p.role !== "Turncoat" || target.role === "Monarch") return 0;
  if (target.seat === p.seat || !target.alive) return 0;
  if (game.players.filter((q) => q.alive).length < 4) return 0;
  if (suspicion(game, p.seat, target.seat) > -1.5) return 0;
  let shift = 6;
  if (target.hp <= 2) shift += 4;
  if (target.hp <= 1) shift += 3;
  return shift;
}

// 5-player Rebels pile onto a wounded Monarch: once the Monarch
// is at 2 HP or less, Rebel hostile value rises, more at 1 HP.
// A human Rebel table finishes a bleeding Monarch instead of
// spreading damage. Public HP only, no hidden information.
export function rebelPileShift(game, p, target) {
  if (!game || game.playerCount !== 5 || !p || !target) return 0;
  if (p.role !== "Rebel" || target.role !== "Monarch") return 0;
  if (!target.alive || target.hp > 2) return 0;
  return target.hp <= 1 ? 5 : 3;
}

// 6-player Monarch side focus fire: Monarch and Minister pile
// onto a wounded Rebel-read player (public suspicion at least
// 1.5) to take a Rebel out early instead of spreading damage.
export function monarchSideFocusShift(game, p, target) {
  if (!game || game.playerCount !== 6 || !p || !target) return 0;
  if (p.role !== "Monarch" && p.role !== "Minister") return 0;
  if (target.seat === p.seat || !target.alive) return 0;
  if (target.role === "Monarch" || target.hp > 2) return 0;
  if (suspicion(game, p.seat, target.seat) < 1.5) return 0;
  return target.hp <= 1 ? 5 : 3;
}

// 6-player Turncoat, minister-like until two Rebels die: extra
// hostile weight on Rebel reads, on top of attitude. The Monarch
// is never shifted, and the shift ends the moment the second
// Rebel falls.
export function turncoatRebelShift(game, p, target) {
  if (!game || game.playerCount !== 6 || !p || !target) return 0;
  if (p.role !== "Turncoat" || target.role === "Monarch") return 0;
  if (target.seat === p.seat || !target.alive) return 0;
  if (game.players.filter((q) => !q.alive
    && q.role === "Rebel").length >= 2) return 0;
  const s = suspicion(game, p.seat, target.seat);
  if (s < 1.5) return 0;
  let shift = 3.5;
  if (target.hp <= 2) shift += 2;
  if (target.hp <= 1) shift += 1.5;
  return shift;
}

// 5-player Minister hunts the Turncoat (tuning branch): the
// Minister knows his own role, so a player who keeps hitting
// minister-like targets instead of the Monarch reads as the
// Turncoat. In the Minister own suspicion mind that hunter sits
// in a middle band, at least 1.2 from repeated hostile acts
// against minister-like players, while a Rebel who has attacked
// the Monarch sits far higher. The Minister prioritizes that
// band, more when wounded, beefing with the Turncoat who is
// hunting him through turncoatMinisterShift.
export function ministerTurncoatShift(game, p, target) {
  if (!game || game.playerCount !== 5 || !p || !target) return 0;
  if (p.role !== "Minister" || target.role === "Monarch") return 0;
  if (target.seat === p.seat || !target.alive) return 0;
  if (game.players.filter((q) => q.alive).length < 4) return 0;
  const s = suspicion(game, p.seat, target.seat);
  if (s < 1.2 || s > 3.6) return 0;
  let shift = 4.5;
  if (target.hp <= 2) shift += 2.5;
  if (target.hp <= 1) shift += 2;
  return shift;
}

// 5-player Rebels focus the Monarch (tuning branch): extra
// hostile weight on the Monarch at any health, on top of the
// wounded pile-on, and reduced interest in everyone else while
// the Monarch lives. The Minister and Turncoat can beef with
// each other; Rebels go for the throat. A 1 HP non-Monarch
// finish stays attractive through the generic wounded bonus.
export function rebelMonarchFocusShift(game, p, target) {
  if (!game || game.playerCount !== 5 || !p || !target) return 0;
  if (p.role !== "Rebel" || !target.alive) return 0;
  const monarch = game.players.find((q) => q.role === "Monarch");
  if (!monarch || !monarch.alive) return 0;
  if (target.role === "Monarch") return 2.5;
  return target.hp <= 1 ? -0.8 : -2.2;
}

function hostileValue(game, p, target) {
  const att = attitude(game, p, target);
  let v = -att;
  if (target.role === "Monarch" && p.role === "Rebel") v += 3;
  if (target.hp <= 1) v += 2.2;
  else if (target.hp === 2) v += 1.1;
  v += Math.max(0, 3 - target.hand.length) * 0.35;
  if (target.equipment.weapon) v += 0.5;
  // A flipped general skips its next turn, so it threatens nobody
  // until it flips back. Finishing one at 1 HP still pays in full.
  if (target.flipped && target.hp > 1) v -= 0.7;
  v += earlyRebelShift(game, p, target);
  v += turncoatMinisterShift(game, p, target);
  v += turncoatRebelShift(game, p, target);
  v += rebelPileShift(game, p, target);
  v += monarchSideFocusShift(game, p, target);
  v += ministerTurncoatShift(game, p, target);
  v += rebelMonarchFocusShift(game, p, target);
  return v;
}

// Chance an Attack actually lands, before weapon follow-ups. Cavalry
// halves the Dodge chance because a red judgement forbids Dodge and
// Eight Trigrams alike; Unrivaled demands two Dodges.
function attackHitChance(game, attacker, target, card, opts = {}) {
  if (nioBlocks(attacker, target, card)) return { hit: 0, dodge: 1 };
  // Fearsome Archer condition met: undodgeable.
  if (hasSkill(attacker, "Fearsome Archer")
    && (target.hand.length >= attacker.hp
      || target.hand.length <= game.attackRange(attacker.seat))) {
    return { hit: 0.97, dodge: 0.03 };
  }
  let need = hasSkill(attacker, "Unrivaled") ? 2 : 1;
  const dongLust = (hasSkill(attacker, "Lust")
      && attacker.general && attacker.general.name === "Dong Zhuo"
      && genderOf(target) === "Female")
    || (hasSkill(target, "Lust")
      && target.general && target.general.name === "Dong Zhuo"
      && genderOf(attacker) === "Female");
  if (dongLust) need = Math.max(need, 2);
  const dodge = dodgeSupplyChance(game, attacker, target, need, opts);
  let hit = 1 - dodge;
  if (hasSkill(attacker, "Cavalry")) hit = 0.5 + 0.5 * hit;
  return { hit, dodge: 1 - hit };
}

// Element of an Attack action. The card name decides, except a
// Feathered Fan conversion, where an ordinary Attack card is played
// as a Fire Attack and the action name carries the element.
// Rosy Cheeks locks Xiao Qiao spades as hearts everywhere suit
// matters, Flame Tactic reveal and matching cost included.
function effectiveSuitOf(p, card) {
  if (card.suit === "spade" && hasSkill(p, "Rosy Cheeks")) return "heart";
  return card.suit;
}
function heartChance(p) {
  // Chance a hand holds a Heart or, for Xiao Qiao, a spade that
  // counts as one. Public hand size only.
  const n = p.hand.length;
  if (!n) return 0;
  const per = hasSkill(p, "Rosy Cheeks") ? 0.5 : 0.26;
  return 1 - Math.pow(1 - per, n);
}
function elementOf(card, asName) {
  // Printed elemental identity wins over a plain Attack label;
  // only a genuine Feathered Fan conversion changes element.
  const name = card && (card.name === "Fire Attack"
      || card.name === "Thunder Attack")
      && asName === "Attack" ? card.name
    : (asName || (card && card.name));
  if (name === "Fire Attack") return "fire";
  if (name === "Thunder Attack") return "thunder";
  return null;
}

// Damage one player actually takes from an elemental or ordinary hit,
// after armor: Rattan Armor adds 1 fire damage, Silver Lion Helmet
// caps at 1, Blue Steel Sword ignores both, Guding Blade adds 1
// against an empty hand.
function effectiveDamage(attacker, target, damage, element) {
  let amount = damage;
  if (attacker && weaponName(attacker) === "Guding Blade"
    && target.hand.length === 0) amount += 1;
  if (attacker && weaponName(attacker) === "Blue Steel Sword") return amount;
  if (element === "fire" && armorName(target) === "Rattan Armor") amount += 1;
  if (armorName(target) === "Silver Lion Helmet") amount = Math.min(amount, 1);
  return amount;
}

// Extra value when elemental damage spreads through the chain. Every
// chained player takes it in downstream seat order, the amount
// growing through each Rattan Armor and capping at each Silver Lion
// Helmet, exactly as the engine resolves it. Enemies in the chain
// add value, allies and the attacker subtract it, so a Fire Attack
// that would cook a chained Minister scores below the plain Attack.
function chainSpreadValue(game, p, primary, damage, element) {
  if (!element || !primary.chained) return 0;
  const n = game.playerCount || game.players.length;
  const order = game.players.filter((q) => q.alive && q.chained)
    .sort((a, b) => ((a.seat - primary.seat + n) % n)
      - ((b.seat - primary.seat + n) % n));
  let amount = damage;
  let value = 0;
  for (const q of order) {
    amount = effectiveDamage(p, q, amount, element);
    if (q.seat === primary.seat) continue;
    const att = q.seat === p.seat ? 8 : attitude(game, p, q);
    const kill = q.hp <= amount;
    if (att < -1) {
      value += hostileValue(game, p, q) * 0.62 + (amount - 1) * 1.8
        + (kill ? (q.role === "Monarch" ? 13 : 8.5) : 0);
      if (q.role === "Monarch" && p.role === "Turncoat"
        && game.players.filter((x) => x.alive).length > 2 && kill) value -= 40;
    } else if (att >= 1.5) {
      value -= att * 0.85 + amount * 1.7 + (kill ? 11 : 0);
      if (q.role === "Monarch") value -= kill ? 16 : 5;
    } else {
      value -= amount * 0.5;
    }
  }
  return value;
}

function attackScore(game, p, target, card, damage = 1, asName = null) {
  const att = attitude(game, p, target);
  if (att >= 2) return -30;
  const weapon = weaponName(p);
  const element = elementOf(card, asName);
  const effDamage = effectiveDamage(p, target, damage, element);
  // Rattan Armor returns an ordinary Attack before Dodge, like Nio
  // Shield returns a black one. Only the Yin-Yang Swords payout,
  // which resolves before armor, can justify spending the card.
  if (!element && armorName(target) === "Rattan Armor"
    && weapon !== "Blue Steel Sword") {
    if (weapon === "Yin-Yang Swords" && genderOf(p) && genderOf(target)
      && genderOf(p) !== genderOf(target)) {
      let s2 = 0.75 + Math.max(0, -att) * 0.08;
      if (hasSkill(p, "Battle Cry")) s2 += 0.9;
      if (ownAttackCards(p).length >= 2) s2 += 0.55;
      return s2;
    }
    return -30;
  }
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

  if (weapon === "Frost Sword" && target.hp > effDamage) {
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
  const relishTax = relishAttackTax(game, p, target, card);
  if (relishTax === Infinity) return -30;
  weaponBonus -= relishTax;
  if (hasSkill(p, "Horse Archery") && allZoneCount(target) > 0) {
    weaponBonus += equipCardsOf(target).length ? 1.8 : 0.7;
  }
  if (hasSkill(p, "Frenzied Bone") && p.hp < p.maxHp
    && game.distance(p.seat, target.seat) <= 1) {
    weaponBonus += effectiveHit * 1.6;
  }
  if (hasSkill(p, "Fearsome Blade") && target.hand.length) {
    weaponBonus += effectiveHit * 0.9;
  }

  // A dodged Attack still forces a defense spend, but a free Eight
  // Trigrams judgement or a cheap black conversion costs the target
  // far less than a real Dodge card.
  let defenseCost = 1;
  if (armorName(target) === "Eight Trigrams Formation"
    && weapon !== "Blue Steel Sword") defenseCost *= 0.45;
  if (hasSkill(target, "Empress Dowager")) defenseCost *= 0.55;
  if (hasSkill(target, "Braveheart")) defenseCost *= 0.8;
  let forced = dodge * clamp(-att, 0, 10) * 0.15 * defenseCost
    + (target.hp <= effDamage ? dodge * 0.4 : 0);
  // Rebel pressure on the Monarch also serves the Rebel team, since
  // every Dodge the Monarch spends is one the next Rebel need not beat.
  if (p.role === "Rebel" && target.role === "Monarch") forced *= 1.6;

  let score = effectiveHit * (hostileValue(game, p, target) * 1.02
    + (effDamage - 1) * 2.4
    + chainSpreadValue(game, p, target, damage, element))
    + forced + weaponBonus - followCost;
  if (target.hp <= effDamage) {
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
  // Heavenly Scent: the damage may move, element and all, to a
  // player of Xiao Qiao choosing, who then draws missing HP.
  // Price the redirect, not the printed target.
  if (hasSkill(target, "Heavenly Scent") && target.hand.length) {
    const chance = heartChance(target);
    score -= effectiveHit * chance
      * (2.6 + effDamage * 0.9 + (target.hp <= effDamage ? 6.5 : 0));
  }

  // Role bonuses scale with the chance the Attack lands, so a clear
  // read does not override a near-certain Dodge. Penalties stay whole.
  const roleScale = 0.4 + 0.6 * effectiveHit;
  if (att > 0) score -= 8;
  // 8-player only: Rebels there spread early pressure instead of
  // rushing a healthy Monarch. 7-player Rebels keep the pressure.
  if (p.role === "Rebel" && target.role === "Monarch" && target.hp >= 4
    && game.playerCount === 8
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
  if ((p.role === "Monarch" || p.role === "Minister") && game.playerCount >= 6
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
    if (target.role !== "Monarch" && target.hp <= effDamage
      && game.players.length - aliveN >= 3) score += 2.2 * roleScale;
  }
  if (p.role === "Monarch" && game.playerCount === 5
    && Math.abs(suspicion(game, p.seat, target.seat)) < 1 && target.hp > 1) score -= 2.4;
  if ((p.role === "Monarch" || p.role === "Minister") && target.hp <= 2
    && suspicion(game, p.seat, target.seat) >= 1) score += 3.0 * roleScale;
  // Keep one Attack back for Duel defense when fragile, and do not
  // fish into a near-certain Dodge without a weapon payout.
  const attacks = p.hand.filter((c) => c.name === "Attack").length;
  if (attacks <= 1 && p.hp <= 2 && target.hp > effDamage) score -= 1.6;
  if (effectiveHit < 0.15 && target.hp > effDamage && weaponBonus < 1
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
  if (hasSkill(target, "Heavenly Scent") && target.hand.length) {
    score -= survival * win * heartChance(target)
      * (gain * 0.45 + 1.6);
  }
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
  if (!late && game.playerCount >= 6 && (p.role === "Monarch" || p.role === "Minister")) threshold = 0.3;
  if (!late && game.playerCount === 8 && p.role === "Turncoat") threshold = 1.4;
  // 6-player Turncoat acts minister-like until two Rebels die.
  if (!late && game.playerCount === 6 && p.role === "Turncoat"
    && game.players.filter((q) => !q.alive && q.role === "Rebel").length < 2) threshold = 0.3;
  if (p.role === "Turncoat") {
    const aliveN = game.players.filter((q) => q.alive).length;
    const deaths = game.players.length - aliveN;
    // Camouflage early: fewer loud plays, cards preserved. Jump-board
    // and endgame: act decisively while hoarding through keep values.
    if (game.playerCount === 8 && game.turnCount < game.playerCount * 3
      && deaths < 3) threshold = Math.max(threshold, 1.9);
    else if (deaths >= 3 || aliveN <= 4) threshold = Math.min(threshold, 0.85);
  }
  // Early survival quiet play: proactive hostile plays carry a
  // penalty below, applied per candidate once targets are known.
  const quietTurncoat = earlyTurncoatSurvival(game, p);
  if (quietTurncoat) threshold = Math.max(threshold, 2.2);
  const survivalMonarch = earlyMonarchSurvival(game, p);
  if (survivalMonarch) threshold = Math.max(threshold, 1.0);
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
      if (name === "Yellow Sky" || name === "Blunt Advice") return true;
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
        // The pair is spent, so Relish cannot be paid with one
        // of its own cost cards.
        synthetic.costUids = pair.map((c) => c.uid);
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
      case "Attack": case "Fire Attack": case "Thunder Attack": {
        const damage = (p.flags && p.flags.baredBodied ? 2 : 1)
          + (p.flags && p.flags.wineBuff ? p.flags.wineBuff : 0);
        if (action.maxTargets > 1) {
          const scored = sortTied(game, targets
            .map((seat) => ({ seat, score: attackScore(game, p, game.players[seat], card, damage, name) }))
            .filter((x) => x.score > 0), (x) => x.score)
            .slice(0, action.maxTargets);
          if (scored.length) {
            consider(scored.reduce((s, x) => s + x.score, 0) - cost,
              action, scored.map((x) => x.seat));
          }
        } else {
          const bt = bestTargetScore(game, p, targets,
            (t) => attackScore(game, p, t, card, damage, name));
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
          const starvation = t.judgement.some((c) => (c.asDelayed || c.name) === "Starvation");
          const lightning = t.judgement.some((c) => (c.asDelayed || c.name) === "Lightning");
          if (att >= 2.5) {
            // Help an ally only by removing a delayed spell. A
            // Stargazing ally can rig that judgement himself, so
            // the rescue is worth less.
            if (acedia) return 7.5 - stargazingDelayedTax(game, t, "Acedia") * 0.7;
            if (starvation) return 6.8 - stargazingDelayedTax(game, t, "Starvation") * 0.7;
            if (lightning && name === "Burning Bridges") {
              return 6.5 - stargazingDelayedTax(game, t, "Lightning") * 0.6;
            }
            return -30;
          }
          // Stripping a delayed Spell rescues the enemy, but a
          // Stargazing enemy was likely to shake it off anyway.
          if (acedia) value -= 3.5 - stargazingDelayedTax(game, t, "Acedia") * 0.55;
          if (starvation) value -= 2.8 - stargazingDelayedTax(game, t, "Starvation") * 0.55;
          if (lightning) value -= 3.2 - stargazingDelayedTax(game, t, "Lightning") * 0.5;
          // Stripping armor also strips the defense it prices into
          // every later Attack, beyond the card value itself.
          if (t.equipment.armor) value += 0.7;
          let s2 = hostileValue(game, p, t) * 0.55 + value;
          if (p.role === "Minister" && game.playerCount >= 6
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
          if ((p.role === "Monarch" || p.role === "Minister") && game.playerCount >= 6
            && suspicion(game, p.seat, t.seat) >= 1.5) s += 2.2;
          // A large hand loses more to a skipped Play phase, and a
          // weapon makes the skipped turn hurt more, but a large hand
          // also holds Negation more often. Armor is irrelevant here.
          if (t.hand.length >= 4) s += 1.2;
          if (t.equipment.weapon) s += 0.6;
          if (t.role === "Monarch" && p.role === "Rebel") s += 1.6;
          // A flipped player skips the turn Acedia would ruin, and
          // the delayed Spell only resolves a full round later.
          if (t.flipped) s -= 3.2;
          // Zhuge Liang and awakened Jiang Wei arrange the top
          // of the deck before judgement, so a heart is likely
          // waiting. Deprioritize them, do not forbid them: a
          // clear enemy read can still be worth the gamble.
          s -= stargazingDelayedTax(game, t, "Acedia");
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
        // Lightning audit: Stargazing rigs the holder own
        // judgement, so a Stargazing caster places it more
        // safely, a Stargazing enemy next in line is less
        // likely to be struck, and a Stargazing ally next in
        // line passes it on more safely.
        if (hasSkill(p, "Stargazing")) score += 0.8;
        if (next && hasSkill(next, "Stargazing")) {
          score += nextAtt < -1 ? -1.2 : nextAtt >= 2 ? 0.6 : -0.4;
        }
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
          // Rattan Armor is unaffected by both area Spells, and Zhu
          // Rong and Meng Huo are immune to Barbarian Invasion.
          if (armorName(q) === "Rattan Armor") continue;
          if (name === "Barbarian Invasion"
            && (hasSkill(q, "Giant Elephant") || hasSkill(q, "Culprit"))) continue;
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
            let value = hostileValue(game, p, q) * (0.3 + 0.8 * hit * colorFactor)
              + (q.hp <= 1 ? 4 * hit * colorFactor : 0);
            // Liu Shan Relish: the holder must also discard a
            // Basic or the forced Attack does nothing. His hand
            // is hidden, so price the chance a spare Basic is
            // there from hand size alone.
            if (hasSkill(q, "Relish")) {
              const spareChance = clamp((holder.hand.length - 1) * 0.28, 0, 0.85);
              value = value * spareChance - (1 - spareChance) * 1.5;
            }
            return value;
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
      case "Wine": {
        // Wine pays only through the next Attack, and the same card
        // heals its drinker in the Dying State. Price the Attack it
        // would buff: drink for a kill the plain Attack misses, a
        // chained elemental spread, or clear value over the unbuffed
        // Attack. Hold it at low HP as a second life, and never
        // drink with no Attack or no enemy in range. A spade spent
        // through Drunkard costs its own keep value, not Wine's.
        const baseDamage = (p.flags && p.flags.baredBodied ? 2 : 1)
          + (p.flags && p.flags.wineBuff ? p.flags.wineBuff : 0);
        let bestGain = -Infinity;
        let bestBuffed = -Infinity;
        let lethalGain = false;
        for (const c of p.hand) {
          if (c.uid === card.uid) continue;
          const atkNames = ["Attack", "Fire Attack", "Thunder Attack"]
            .includes(c.name) ? [c.name]
            : (hasSkill(p, "God of War") && isRed(c)) ? ["Attack"]
            : (hasSkill(p, "Braveheart") && c.name === "Dodge") ? ["Attack"]
            : [];
          // Feathered Fan conversion is optional, so Wine prices
          // the plain Attack beside the Fire one; chained allies
          // can make plain the better drink.
          if (weaponName(p) === "Feathered Fan"
            && atkNames.includes("Attack")) atkNames.push("Fire Attack");
          if (!atkNames.length) continue;
          for (const atkName of atkNames) for (const q of game.players) {
            if (!q.alive || q.seat === p.seat
              || !game.canAttack(p.seat, q.seat)) continue;
            const plain = attackScore(game, p, q, c, baseDamage, atkName);
            if (plain <= -20) continue;
            const buffed = attackScore(game, p, q, c, baseDamage + 1, atkName);
            bestGain = Math.max(bestGain, buffed - plain);
            bestBuffed = Math.max(bestBuffed, buffed);
            const effPlain = effectiveDamage(p, q, baseDamage,
              elementOf(c, atkName));
            const effBuffed = effectiveDamage(p, q, baseDamage + 1,
              elementOf(c, atkName));
            if (q.hp > effPlain && q.hp <= effBuffed) lethalGain = true;
          }
        }
        let score;
        if (bestGain === -Infinity) score = excess > 0 ? 1.6 : -2;
        else if (lethalGain) score = 7.5;
        else score = 1.2 + bestGain * 1.6;
        // Silver Lion Helmet caps the buff away and Rattan Armor
        // already adds its fire point; both show up as a small gain
        // above, so no extra rule is needed. Low HP raises the
        // Dying State value of holding the Wine instead.
        if (p.hp <= 2 && !lethalGain) score -= 3.2;
        if (p.hp === 1 && !lethalGain) score -= 2.5;
        if (excess > 0) score += 1.1;
        // Drinking must come before the Attack it buffs, so a kill
        // or a large spread gain outranks the plain Attack action
        // sitting beside it in the same candidate list.
        if (lethalGain || bestGain >= 2.6) {
          score = Math.max(score, bestBuffed + 0.6);
        }
        consider(score - cost, action);
        break;
      }
      case "Reforge":
        consider(2.6 + excess * 0.4, action);
        break;
      case "Iron Chains": {
        // Chain value is the elemental hit it sets up. Rank enemies
        // by what a spread would do to them: low HP, Rattan Armor
        // under fire, no Silver Lion cap, real threat. Chained
        // allies, the caster included, are a liability in the same
        // chain, so unlinking a vulnerable ally outranks adding
        // enemies, and a lone chain with no elemental card in hand
        // loses to Reforge.
        const pool = targets.map((seat) => game.players[seat])
          .filter((q) => q && q.alive);
        const elemental = p.hand.filter((c) => c.uid !== card.uid
          && (c.name === "Fire Attack" || c.name === "Thunder Attack"
            || c.name === "Flame Tactic"
            || (weaponName(p) === "Feathered Fan" && c.name === "Attack")));
        const hasFire = elemental.some((c) => c.name !== "Thunder Attack");
        const chainValue = (q) => {
          let v = hostileValue(game, p, q) * 0.55;
          if (q.hp <= 2) v += 2.2;
          else if (q.hp === 3) v += 0.9;
          if (armorName(q) === "Rattan Armor") v += hasFire ? 2.4 : 0.8;
          if (armorName(q) === "Silver Lion Helmet") v -= 1.8;
          if (q.flipped) v -= 0.6;
          return v;
        };
        const enemies = pool.filter((q) => !q.chained
          && attitude(game, p, q) < -1)
          .sort((a, b) => chainValue(b) - chainValue(a));
        const chainedEnemies = pool.filter((q) => q.chained
          && attitude(game, p, q) < -1);
        const chainedAllies = pool.filter((q) => q.chained
          && (q.seat === p.seat || attitude(game, p, q) >= 2.5))
          .sort((a, b) => (a.hp - b.hp)
            || (attitude(game, p, b) - attitude(game, p, a)));
        const allyRisk = chainedAllies.reduce((sum, q) =>
          sum + (q.hp <= 2 ? 3.4 : 1.7)
          + (armorName(q) === "Rattan Armor" ? 1.2 : 0)
          + (q.role === "Monarch" ? 2.2 : 0), 0);
        // Sequencing: Iron Chains goes before a Fire or Thunder
        // Attack in hand when chaining first makes that Attack
        // deal more total damage, by spreading it to another
        // enemy. The bonus puts the chain ahead of the Attack
        // candidate in this same Play Phase decision; the Attack
        // is still there next decision. No bonus when a chained
        // ally would eat the spread too.
        const elementalAttackAction = actions.some((a) =>
          a.cardUid && a.cardUid !== card.uid
          && (a.asName === "Fire Attack" || a.asName === "Thunder Attack")
          && (a.targetSeats || []).length);
        const attackable = (q) => actions.some((a) =>
          a.cardUid && a.cardUid !== card.uid
          && (a.asName === "Fire Attack" || a.asName === "Thunder Attack")
          && (a.targetSeats || []).includes(q.seat));
        let sequenceBonus = 0;
        let sequencePair = null;
        if (elementalAttackAction && !chainedAllies.length) {
          const primary = enemies.find((q) => attackable(q));
          if (primary && enemies.length >= 2) {
            const other = enemies.find((q) => q.seat !== primary.seat);
            sequencePair = [primary, other];
            sequenceBonus = 7 + chainValue(other) * 0.4;
          } else if (primary && chainedEnemies.length) {
            sequencePair = [primary];
            sequenceBonus = 7
              + chainedEnemies.reduce((sum, q) => sum + chainValue(q), 0) * 0.3;
          } else if (!primary && enemies.length
            && chainedEnemies.some((q) => attackable(q))) {
            sequencePair = enemies.slice(0, 2);
            sequenceBonus = 7
              + sequencePair.reduce((sum, q) => sum + chainValue(q), 0) * 0.4;
          }
        }
        if (sequencePair) {
          consider(1.4 + sequencePair.reduce(
            (sum, q) => sum + chainValue(q), 0) * 0.62
            + 2.6 + sequenceBonus,
            action, sequencePair.map((q) => q.seat));
        } else if (chainedAllies.length && (allyRisk >= 3.2 || !enemies.length
          || chainedEnemies.length)) {
          consider(2.6 + allyRisk, action,
            chainedAllies.slice(0, 2).map((q) => q.seat));
        } else if (enemies.length >= 2) {
          const pair = enemies.slice(0, 2);
          consider(1.4 + pair.reduce((sum, q) => sum + chainValue(q), 0) * 0.62
            + (elemental.length ? 2.6 : 0) - allyRisk * 0.7,
            action, pair.map((q) => q.seat));
        } else if (enemies.length === 1
          && (elemental.length || chainedEnemies.length)) {
          consider(1.2 + chainValue(enemies[0]) * 0.62
            + (elemental.length ? 2.2 : 0.8) - allyRisk * 0.7,
            action, [enemies[0].seat]);
        } else if (chainedAllies.length) {
          consider(2.4 + allyRisk, action,
            chainedAllies.slice(0, 2).map((q) => q.seat));
        }
        // Zero targets is Reforge, the same action. It competes
        // with chaining on score, so a lone chain with no
        // elemental follow-up still cycles the card.
        consider(2.6 + excess * 0.4, action, []);
        break;
      }
      case "Flame Tactic": {
        // The target reveals a hand card and the caster discards a
        // matching suit for 1 fire damage. A target who can choose
        // reveals the suit the caster is least likely to hold, so
        // match chance follows suit coverage, not hand size. Damage
        // prices Rattan Armor, Silver Lion Helmet, and chain spread.
        const rest = p.hand.filter((c) => c.uid !== card.uid);
        const suits = new Set(rest.map((c) => effectiveSuitOf(p, c)));
        const matchChance = [0, 0.34, 0.55, 0.78, 0.96][suits.size] || 0.2;
        // Expected matching cost averages the cheapest card of
        // each covered suit; the global cheapest may not match.
        const suitCosts = [...suits].map((suit) => Math.min(
          ...rest.filter((c) => effectiveSuitOf(p, c) === suit)
            .map((c) => cardKeepValue(game, p, c))));
        const matchCost = suitCosts.length
          ? suitCosts.reduce((a, b) => a + b, 0) / suitCosts.length : 9;
        const bt = bestTargetScore(game, p, targets, (target) => {
          if (attitude(game, p, target) >= 2) return -30;
          const eff = effectiveDamage(p, target, 1, "fire");
          let gain = hostileValue(game, p, target) * 0.95
            + (eff - 1) * 2.4
            + chainSpreadValue(game, p, target, 1, "fire");
          if (target.hp <= eff) gain += target.role === "Monarch" ? 14 : 9.5;
          if (target.role === "Monarch" && p.role === "Turncoat"
            && target.hp <= eff
            && game.players.filter((q) => q.alive).length > 2) gain -= 40;
          // Heavenly Scent moves the fire damage onward and pays
          // the new target a draw; a revealed spade from Xiao
          // Qiao counts as heart, so heart coverage is what
          // matters against her.
          if (hasSkill(target, "Heavenly Scent")
            && target.hand.length) {
            gain = gain * (1 - heartChance(target) * 0.62) - 1.2;
          }
          const negation = clamp(1 - 0.035 * target.hand.length, 0.82, 1);
          return negation * matchChance
            * (gain - Math.max(0, matchCost - 4.6) * 0.55)
            - (target.hand.length >= 4 ? 0.4 : 0);
        });
        if (bt) consider(bt.score - cost, action, [bt.seat]);
        break;
      }
      case "Starvation": {
        const bt = bestTargetScore(game, p, targets, (target) => {
          if (attitude(game, p, target) >= 2.5) return -30;
          return hostileValue(game, p, target) * 0.85 + 2.0
            + (target.hand.length <= 2 ? 1.2 : 0)
            - (target.flipped ? 3.0 : 0)
            - stargazingDelayedTax(game, target, "Starvation");
        });
        if (bt) consider(bt.score - cost, action, [bt.seat]);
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
          // Rattan Armor blocks ordinary Attacks but adds fire
          // damage, so wearing it while chained, or into a table
          // already chained, is a liability. Silver Lion Helmet
          // gains value at low HP, where its cap and its heal on
          // leaving play both matter.
          if (card.name === "Rattan Armor" && p.chained) score -= 3.0;
          if (card.name === "Rattan Armor"
            && game.players.some((q) => q.alive && q.chained)) score -= 0.8;
          if (card.name === "Silver Lion Helmet" && p.hp <= 2) score += 1.4;
          if (current && current.name === "Rattan Armor" && p.chained
            && card.name !== "Rattan Armor") score += 2.2;
          if (card.subtype === "Mount" && card.mount === "-1") {
            const reach = game.players.some((q) => q.alive && q.seat !== p.seat
              && attitude(game, p, q) < -2 && !game.canAttack(p.seat, q.seat));
            if (reach) score += 1.4;
          }
          // No pointless replacement loops: a slot already
          // equipped this turn is not replaced again for a
          // marginal value difference. Daredevil draws on the
          // loss, so its replacements stay worthwhile.
          if (current && !hasSkill(p, "Daredevil")
            && p.flags && (p.flags.equippedSlotsThisTurn || [])
              .includes(slot)) {
            score -= 6;
          }
          consider(score, action);
        }
        break;
      }
    }
  }
  // Quiet-Turncoat penalty: spending the last Attack or Dodge, or
  // firing loud hostile Spells, breaks early survival. Exempt a
  // lethal finish on a clear enemy read (attitude at most -2.5,
  // target at 1 HP) and shedding a surplus card that would be
  // discarded at the hand limit anyway. Draw, equip, and heal
  // plays are untouched, so the Turncoat still develops.
  if (quietTurncoat) {
    const hostileNames = ["Attack", "Fire Attack", "Thunder Attack",
      "Duel", "Steal", "Burning Bridges", "Acedia", "Starvation",
      "Flame Tactic", "Borrowed Sword", "Barbarian Invasion",
      "Raining Arrows", "Lightning"];
    const attackCount = p.hand.filter((c) => ["Attack",
      "Fire Attack", "Thunder Attack"].includes(c.name)).length;
    const dodgeCount = p.hand.filter((c) => c.name === "Dodge").length;
    const shedUids2 = excess > 0
      ? new Set(cheapestCards(game, p, p.hand, excess).map((c) => c.uid))
      : new Set();
    for (const candidate of candidates) {
      if (!candidate.action) continue;
      const card = candidate.action.cardUid
        ? p.hand.find((c) => c.uid === candidate.action.cardUid) : null;
      const name = candidate.action.asName
        || (card && card.name) || candidate.action.skillName;
      const targetedChains = name === "Iron Chains"
        && (candidate.targets || []).length > 0;
      if (!hostileNames.includes(name) && !targetedChains
        && candidate.action.skillName !== "Serpent Spear") continue;
      const targets = (candidate.targets || [])
        .map((seat) => game.players[seat]).filter(Boolean);
      const lethal = targets.some((t) => t.hp <= 1
        && attitude(game, p, t) <= -2.5);
      if (lethal) continue;
      let penalty = 4.6;
      if (["Attack", "Fire Attack", "Thunder Attack"].includes(name)) {
        // Retain one Attack for Barbarian Invasion; surplus Attacks
        // above the reserve are cheaper to spend.
        penalty = attackCount <= 1 ? 5.2 : attackCount === 2 ? 3.4 : 1.6;
        if (card && card.name === "Dodge") {
          penalty = dodgeCount <= 1 ? 5.2 : 3.4;
        }
      }
      if (card && shedUids2.has(card.uid)) penalty *= 0.35;
      candidate.score -= penalty;
    }
  }
  // 6-player Monarch early survival penalty: proactive hostile
  // plays into players without a clear Rebel read provoke the
  // table and spend defense. Clear Rebel reads, lethal finishes,
  // and shed plays are exempt. Equip, draw, and heal candidates
  // are untouched, so the Monarch still develops.
  if (survivalMonarch) {
    const hostileNames = ["Attack", "Fire Attack", "Thunder Attack",
      "Duel", "Steal", "Burning Bridges", "Acedia", "Starvation",
      "Flame Tactic", "Borrowed Sword", "Barbarian Invasion",
      "Raining Arrows", "Lightning"];
    const shedUids3 = excess > 0
      ? new Set(cheapestCards(game, p, p.hand, excess).map((c) => c.uid))
      : new Set();
    for (const candidate of candidates) {
      if (!candidate.action) continue;
      const card = candidate.action.cardUid
        ? p.hand.find((c) => c.uid === candidate.action.cardUid) : null;
      const name = candidate.action.asName
        || (card && card.name) || candidate.action.skillName;
      const targetedChains = name === "Iron Chains"
        && (candidate.targets || []).length > 0;
      if (!hostileNames.includes(name) && !targetedChains
        && candidate.action.skillName !== "Serpent Spear") continue;
      const targets = (candidate.targets || [])
        .map((seat) => game.players[seat]).filter(Boolean);
      const clearRebel = targets.length
        && targets.every((t) => suspicion(game, p.seat, t.seat) >= 1.5);
      const lethal = targets.some((t) => t.hp <= 1
        && suspicion(game, p.seat, t.seat) >= 1.5);
      if (clearRebel || lethal) continue;
      let penalty = 3.2;
      if (card && shedUids3.has(card.uid)) penalty *= 0.35;
      candidate.score -= penalty;
    }
  }
  // Equip before Attack when the equipment improves the Attack
  // or the defense around it. Candidates are re-scored every
  // play-phase iteration, so without sequencing a high-scoring
  // Attack fires first and the weapon, armor, or mount that
  // would have helped it lands afterwards. Equipping first
  // costs nothing: the Attack is still available next
  // iteration, Wine included. Only beneficial equipment is
  // boosted: an empty slot, a real upgrade, a range or mount
  // that enables a new enemy, a weapon that answers the
  // target armor or mounts, Zhuge Crossbow with Attacks to
  // spend, or a Daredevil replacement draw. A marginal or
  // worse replacement never jumps the Attack, and replacing
  // Serpent Spear never jumps a Serpent Spear Attack.
  const cardOf = (candidate) => candidate.action
    && candidate.action.cardUid
    ? p.hand.find((c) => c.uid === candidate.action.cardUid) : null;
  const attackCandidates = candidates.filter((c) => c.action
    && (["Attack", "Fire Attack", "Thunder Attack"]
        .includes(c.action.asName)
      || c.action.skillName === "Serpent Spear"));
  const bestAttack = attackCandidates.length
    ? Math.max(...attackCandidates.map((c) => c.score)) : null;
  if (bestAttack != null && bestAttack > threshold) {
    const serpentAttack = attackCandidates.some(
      (c) => c.action.skillName === "Serpent Spear"
        && c.score >= bestAttack - 0.01);
    const attackTargetSeats = [...new Set(attackCandidates
      .flatMap((c) => c.targets || []))];
    for (const candidate of candidates) {
      const card = cardOf(candidate);
      if (!card || card.type !== "Equipment"
        || candidate.action.asName !== card.name) continue;
      const slot = card.subtype === "Weapon" ? "weapon"
        : card.subtype === "Armor" ? "armor"
          : card.mount === "+1" ? "plusMount" : "minusMount";
      const current = p.equipment[slot];
      if (serpentAttack && slot === "weapon"
        && current && current.name === "Serpent Spear") continue;
      if (current && p.flags
        && (p.flags.equippedSlotsThisTurn || []).includes(slot)
        && !hasSkill(p, "Daredevil")) continue;
      let beneficial = false;
      if (!current) {
        beneficial = candidate.score > threshold
          && !(card.name === "Rattan Armor" && p.chained);
      } else if (hasSkill(p, "Daredevil")) {
        beneficial = true;
      } else if (equipmentValue(card)
        > equipmentValue(current) + 0.3) {
        beneficial = true;
      }
      if (slot === "weapon" && card.range
        && card.range > (current && current.range ? current.range : 1)) {
        const enables = game.players.some((q) => q.alive
          && q.seat !== p.seat && attitude(game, p, q) < -1
          && !game.canAttack(p.seat, q.seat)
          && game.distance(p.seat, q.seat) <= card.range);
        if (enables) beneficial = true;
      }
      if (slot === "minusMount" && !current) {
        const enables = game.players.some((q) => q.alive
          && q.seat !== p.seat && attitude(game, p, q) < -1
          && !game.canAttack(p.seat, q.seat)
          && game.distance(p.seat, q.seat)
            <= game.attackRange(p.seat) + 1);
        if (enables) beneficial = true;
      }
      if (slot === "weapon") {
        const targets = attackTargetSeats
          .map((seat) => game.players[seat]).filter(Boolean);
        if (card.name === "Zhuge Crossbow"
          && p.hand.filter((c) => ["Attack", "Fire Attack",
            "Thunder Attack"].includes(c.name)).length >= 2) {
          beneficial = true;
        }
        if (card.name === "Blue Steel Sword"
          && targets.some((t) => t.equipment.armor)) beneficial = true;
        if (card.name === "Feathered Fan"
          && targets.some((t) => armorName(t) === "Rattan Armor"
            || (t.chained && attitude(game, p, t) < -1
              && !p.chained
              && !game.players.some((q) => q.alive && q.chained
                && q.seat !== p.seat && attitude(game, p, q) >= 1.5)))) {
          beneficial = true;
        }
        if (card.name === "Guding Blade"
          && targets.some((t) => t.hand.length === 0)) {
          beneficial = true;
        }
        if (card.name === "Kirin Bow"
          && targets.some((t) => t.equipment.plusMount
            || t.equipment.minusMount)) beneficial = true;
        if (["Frost Sword", "Rock Cleaving Axe",
          "Green Dragon Blade", "Yin-Yang Swords",
          "Sky Piercing Halberd"].includes(card.name)
          && (!current || equipmentValue(card)
            >= equipmentValue(current) - 0.3)) {
          beneficial = true;
        }
      }
      if (beneficial) {
        candidate.score = Math.max(candidate.score, bestAttack + 0.35);
      }
    }
  }
  // Disruption before Attack (Jason ruling): Burning Bridges,
  // Steal, and their conversions strip the target hand or the
  // blocking armor before the Attack, because a smaller hand
  // dodges less and a stripped shield lets the Attack land.
  // Equip still goes first; the boost sits under the equip
  // boost. Ally delayed-Spell rescue never jumps, a lethal
  // Attack into a thin hand still goes first so the disruption
  // survives for another target, and draw cards keep their
  // place. A blocked Attack scores far below threshold, so the
  // armor-strip case keys on the block itself, not the score.
  {
    const attackCands = candidates.filter((c) => c.action
      && ["Attack", "Fire Attack", "Thunder Attack"]
        .includes(c.action.asName));
    const drawBest = Math.max(-Infinity, ...candidates
      .filter((c) => c.action && ["Something from Nothing",
        "Bumper Harvest"].includes(c.action.asName))
      .map((c) => c.score));
    if (attackCands.length) {
      const bestAtk = Math.max(...attackCands.map((c) => c.score));
      const atkTargets = new Set(attackCands
        .flatMap((c) => c.targets || []));
      const lethalThin = attackCands.some((c) => c.score > threshold
        && (c.targets || []).some((seat) => {
          const t = game.players[seat];
          return t && t.hp <= 1 && t.hand.length <= 1;
        }));
      for (const candidate of candidates) {
        const name = candidate.action && candidate.action.asName;
        const isDisruption = ["Steal", "Burning Bridges"]
          .includes(name)
          || (candidate.action
            && candidate.action.skillName === "Raid");
        if (!isDisruption || candidate.score <= threshold) continue;
        const seat = (candidate.targets || [])[0];
        const t = seat != null ? game.players[seat] : null;
        if (!t || attitude(game, p, t) >= 1.5) continue;
        if (lethalThin && atkTargets.has(seat)) continue;
        const armor = armorName(t);
        const planned = attackCands.map((c) => ({
          name: c.action.asName,
          card: p.hand.find((h) => h.uid === c.action.cardUid),
        }));
        const blockedByArmor = planned.some((a) => a.card
          && ((armor === "Nio Shield" && !isRed(a.card)
              && weaponName(p) !== "Blue Steel Sword")
            || (armor === "Rattan Armor" && a.name === "Attack"
              && weaponName(p) !== "Blue Steel Sword")));
        const mountBlocks = name === "Burning Bridges"
          && t.equipment.plusMount
          && !game.canAttack(p.seat, t.seat)
          && game.distance(p.seat, t.seat)
            <= game.attackRange(p.seat) + 1;
        const sameTarget = atkTargets.has(seat);
        const material = t.hand.length > 0 || blockedByArmor
          || mountBlocks || armor === "Eight Trigrams Formation"
          || (armor === "Silver Lion Helmet"
            && p.flags && p.flags.wineBuff);
        if (!material) continue;
        if (!sameTarget && !blockedByArmor && !mountBlocks) continue;
        if (bestAtk <= threshold && !blockedByArmor
          && !mountBlocks) continue;
        let boost = Math.max(candidate.score,
          (bestAtk > threshold ? bestAtk : threshold + 1.6) + 0.2);
        if (drawBest > candidate.score) {
          boost = Math.min(boost, Math.max(candidate.score,
            drawBest - 0.05));
        }
        candidate.score = boost;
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
    case "Assault": {
      // Dian Wei: 1 damage in range for 1 HP or a weapon card.
      const bt = bestTargetScore(game, p, targets, (t) => {
        if (attitude(game, p, t) >= 2) return -30;
        let sc = hostileValue(game, p, t) * 1.05 + 1.2;
        if (t.hp <= 1) sc += 9;
        return sc;
      });
      const weapons = [...p.hand.filter((c) => c.subtype === "Weapon"),
        ...["weapon"].map((slot) => p.equipment[slot]).filter(Boolean)];
      const cheapWeapon = weapons.length
        ? Math.min(...weapons.map((c) => cardKeepValue(game, p, c))) : 99;
      const costScore = Math.min(p.hp >= 3 ? 3.4 : 7, cheapWeapon * 0.55);
      if (bt) consider(bt.score - costScore, action, [bt.seat]);
      break;
    }
    case "Tiger against Wolf": {
      const myBest = Math.max(0, ...p.hand.map((c) => c.rank));
      const bt = bestTargetScore(game, p, targets, (t) => {
        const winChance = clamp(0.5 + (myBest - 8) * 0.07, 0.15, 0.9);
        const victims = game.players.filter((q) => q.alive
          && q.seat !== t.seat && game.canAttack(t.seat, q.seat));
        const gain = victims.length
          ? Math.max(...victims.map((q) => hostileValue(game, p, q))) : 0;
        const loss = p.hp <= 1 ? 11 : p.hp === 2 ? 6 : 3.6;
        return winChance * (gain + 1) - (1 - winChance) * loss;
      });
      if (bt) consider(bt.score, action, [bt.seat]);
      break;
    }
    case "Justice of Heaven": {
      const myBest = Math.max(0, ...p.hand.map((c) => c.rank));
      const attacks = p.hand.filter((c) =>
        ["Attack", "Fire Attack", "Thunder Attack"].includes(c.name)).length;
      const bt = bestTargetScore(game, p, targets, (t) => {
        const winChance = clamp(0.5 + (myBest - 8) * 0.07, 0.15, 0.9);
        return winChance * (2.4 + attacks * 1.6)
          - (1 - winChance) * (attacks ? 2.6 : 0.6)
          - Math.max(0, attitude(game, p, t)) * 0.3;
      });
      if (bt) consider(bt.score, action, [bt.seat]);
      break;
    }
    case "Provocation": {
      const bt = bestTargetScore(game, p, targets, (t) => {
        const att = attitude(game, p, t);
        let sc = hostileValue(game, p, t) * 0.55 + 1.6;
        if (allZoneCount(t) === 0) sc -= 3;
        if (p.hp <= 1) sc -= 3.5;
        if (att >= 2.5) sc -= 4;
        return sc;
      });
      if (bt) consider(bt.score, action, [bt.seat]);
      break;
    }
    case "Total Chaos": {
      let net = 0;
      for (const q of game.players) {
        if (!q.alive || q.seat === p.seat) continue;
        net += -attitude(game, p, q) * 0.55 + (q.hp <= 1 ? 2.4 : 0.7);
      }
      consider(net, action);
      break;
    }
    case "Association": {
      const players = targets.map((seat) => game.players[seat])
        .filter((t) => t && t.alive);
      let best = null;
      for (const a of players) {
        for (const b of players) {
          if (a.seat >= b.seat) continue;
          const x = Math.abs(a.hand.length - b.hand.length);
          if (x > p.hand.length) continue;
          // Value the swap by who gains cards.
          const gainA = b.hand.length - a.hand.length;
          const value = attitude(game, p, a) * gainA * 0.45
            + attitude(game, p, b) * (-gainA) * 0.45
            - x * cheapValue * 0.32;
          if (!best || value > best.value) {
            best = { value, pair: [a.seat, b.seat], x };
          }
        }
      }
      if (best) {
        consider(best.value, action, best.pair,
          cheapestCards(game, p, p.hand, best.x).map((c) => c.uid));
      }
      break;
    }
    case "Blunt Advice": {
      const equipHand = p.hand.filter((c) => c.type === "Equipment");
      const bt = bestTargetScore(game, p, targets, (t) => {
        const att = attitude(game, p, t);
        if (att < 1) return -30;
        return att * 0.6 + 2.2 + excess * 0.7;
      });
      if (bt && equipHand.length) {
        const card = cheapestCards(game, p, equipHand, 1)[0];
        consider(bt.score - cardKeepValue(game, p, card) * 0.3,
          action, [bt.seat], [card.uid]);
      }
      break;
    }
    case "Random Attack": {
      let net = 0;
      for (const q of game.players) {
        if (!q.alive || q.seat === p.seat) continue;
        if (armorName(q) === "Rattan Armor") continue;
        const fail = clamp(1 - dodgeSupplyChance(game, p, q, 1), 0.03, 0.97);
        net += -attitude(game, p, q) * 0.5 * fail
          + (q.hp <= 1 && attitude(game, p, q) < 0 ? 4 * fail : 0);
      }
      const bySuit = {};
      for (const c of p.hand) {
        if (!bySuit[c.suit]) bySuit[c.suit] = [];
        bySuit[c.suit].push(c);
      }
      const suits = Object.values(bySuit).filter((list) => list.length >= 2);
      if (suits.length) {
        const pair = suits.map((list) => cheapestCards(game, p, list, 2))
          .sort((a, b) => a.reduce((x, c) => x + cardKeepValue(game, p, c), 0)
            - b.reduce((x, c) => x + cardKeepValue(game, p, c), 0))[0];
        consider(net + 0.6
          - pair.reduce((x, c) => x + cardKeepValue(game, p, c), 0) * 0.32,
          action, [], pair.map((c) => c.uid));
      }
      break;
    }
    case "Raid": {
      const bt = bestTargetScore(game, p, targets, (t) => {
        if (attitude(game, p, t) >= 2.5) {
          const delayed = t.judgement.length > 0;
          if (!delayed) return -30;
          // A Stargazing ally rigs his own judgement, so
          // Raiding his delayed Spell away rescues less.
          const worst = Math.max(...t.judgement.map((c) =>
            stargazingDelayedTax(game, t, c.asDelayed || c.name)));
          return 6.5 - worst * 0.6;
        }
        return hostileValue(game, p, t) * 0.55 + 3.4;
      });
      if (bt) consider(bt.score, action, [bt.seat]);
      break;
    }
    case "Yellow Sky": {
      const monarch = game.players[targets[0]];
      const gift = p.hand.filter((c) =>
        c.name === "Dodge" || c.name === "Lightning");
      if (monarch && gift.length) {
        const card = gift.find((c) => c.name === "Lightning") || gift[0];
        const att = attitude(game, p, monarch);
        consider(att >= 1 ? 3.6 : att >= 0 ? 1.4 : -30,
          action, [monarch.seat], [card.uid]);
      }
      break;
    }
    case "Hegemony": {
      // Sun Ce declined this turn: a bot does not re-offer in a
      // loop. The human may offer again; decline consumed
      // nothing.
      if (p.flags && p.flags.hegemonyDeclined) break;
      const monarch = game.players[targets[0]];
      const myBest = Math.max(0, ...p.hand.map((c) => c.rank));
      if (monarch) {
        const att = attitude(game, p, monarch);
        consider(myBest >= 11 && excess > 0 ? 2.2
          : att >= 2.5 && myBest >= 12 ? 1.6 : -30,
          action, [monarch.seat]);
      }
      break;
    }
    case "Bewilder": {
      // AI Takeover only; bots never draft Yu Ji. Declare a true
      // card whose effect is worth the doubt risk: draw and heal
      // first, then a targeted hit with an enemy in reach. A true
      // Heart still resolves through a doubt, so it ranks higher.
      const enemyInReach = game.players.some((q) => q.alive
        && q.seat !== p.seat && attitude(game, p, q) < -1
        && game.canAttack(p.seat, q.seat));
      const rank = (c) => {
        let v = { "Something from Nothing": 6.4, "Bumper Harvest": 5.6,
          "Peach Garden": p.hp < p.maxHp ? 5.2 : 1.5,
          Peach: p.hp <= 2 ? 7.2 : p.hp < p.maxHp ? 5.4 : -9,
          Duel: 5.0, Steal: 5.2, "Burning Bridges": 4.6,
          "Flame Tactic": 4.8, "Barbarian Invasion": 4.4,
          "Raining Arrows": 4.4, "Iron Chains": 4.2,
          Wine: enemyInReach ? 4.6 : 1.2 }[c.name];
        if (v == null) {
          v = ["Attack", "Fire Attack", "Thunder Attack"].includes(c.name)
            ? (enemyInReach ? 5.4 : -9) : -9;
        }
        if (c.suit === "heart") v += 0.9;
        return v - Math.max(0, cardKeepValue(game, p, c) - 6) * 0.35;
      };
      const useful = p.hand.filter((c) => rank(c) > 0)
        .sort((a, b) => rank(b) - rank(a));
      if (useful.length) {
        consider(rank(useful[0]) * 0.72 + excess * 0.4, action, [],
          [useful[0].uid]);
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
  // Feathered Fan adds a Fire Attack twin for the same physical
  // card; dedupe by uid so one card never counts twice, and
  // pick the variant at the end against the actual victim.
  const rawOptions = (ctx.options || []).filter((o) => o.cardUid);
  const options = [...new Map(rawOptions.map((o) => [o.cardUid,
    rawOptions.find((x) => x.cardUid === o.cardUid
      && x.asName === need) || o])).values()];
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
    && ["Green Dragon Blade", "Borrowed Sword", "Total Chaos",
      "Provocation"].includes(ctx.cardName)
    ? game.players[ctx.cardName === "Green Dragon Blade"
      ? ctx.targetSeat : ctx.victimSeat] : null;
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
    } else if (ctx.cardName === "Provocation") {
      const victim = ctx.victimSeat != null
        ? game.players[ctx.victimSeat] : null;
      commit = !!victim && attitude(game, p, victim) < 0
        && (cards.length >= 1);
      if (victim && victim.role === "Monarch" && p.role === "Minister") {
        commit = false;
      }
    } else if (ctx.cardName === "Total Chaos") {
      const victim = ctx.victimSeat != null
        ? game.players[ctx.victimSeat] : null;
      const victimAtt = victim ? attitude(game, p, victim) : 0;
      commit = lethal || p.hp <= 2 || victimAtt < -1
        || (victimAtt < 1.5 && cards.length >= 2);
      if (victim && victim.role === "Monarch" && p.role === "Minister") {
        commit = false;
      }
      if (victim && victim.role === "Monarch" && p.role === "Turncoat"
        && victim.hp <= 1
        && game.players.filter((q) => q.alive).length > 2) {
        commit = false;
      }
      // A black Attack into Nio Shield cannot land; it still
      // avoids the HP loss, so spend it only when that loss
      // matters or the card is spare.
      if (blockedOnly && !(lethal || p.hp <= 2 || cards.length >= 3)) {
        commit = false;
      }
    } else if (ctx.cardName === "Green Dragon Blade") {
      const target = ctx.targetSeat != null ? game.players[ctx.targetSeat] : null;
      commit = !!target && attitude(game, p, target) < 0
        && (target.hp <= 2 || cards.length >= 2);
      // The follow-up is a fresh Attack, so Nio Shield blocks a
      // black one exactly as it would have blocked the first.
      if (blockedOnly) commit = false;
    } else {
      // Duel and similar. Price against the other duelist, not
      // the skill source: Lust names Diao Chan as source, but
      // the Attack and the damage both face the opponent.
      const opponent = ctx.victimSeat != null
        ? game.players[ctx.victimSeat] : source;
      const opponentAtt = opponent ? attitude(game, p, opponent) : 0;
      if (lethal || p.hp <= 2) commit = true;
      else if (count >= 2) commit = cards.length >= 3;
      else commit = cards.length >= 2 || opponentAtt < -2.5 || p.hp === 3;
      if (opponentAtt >= 4 && p.hp > damage) commit = false;
    }
  }
  // Forced Attack into Liu Shan: Relish demands another Basic
  // after the Attack card itself, or the Attack has no effect.
  // With no spare Basic the play is a pure penalty dodge, worth
  // it only to keep a valuable weapon, avoid a lethal Total
  // Chaos loss, or shed a surplus card. With only a dear Basic
  // spare, a non-lethal hit on a merely suspected enemy is not
  // worth the Peach or Dodge it would also cost.
  if (commit && need === "Attack" && responseTarget
      && ["Borrowed Sword", "Total Chaos", "Provocation",
        "Green Dragon Blade"].includes(ctx.cardName)
      && hasSkill(responseTarget, "Relish")) {
    const chosenCard = cards[0] && cards[0].card;
    const tax = relishAttackTax(game, p, responseTarget, chosenCard);
    const victimAtt = attitude(game, p, responseTarget);
    const lethalHit = responseTarget.hp <= (ctx.damage || 1);
    if (tax === Infinity) {
      const weaponValue = p.equipment.weapon
        ? equipmentValue(p.equipment.weapon) : 0;
      commit = (ctx.cardName === "Borrowed Sword" && weaponValue >= 7.5)
        || (ctx.cardName === "Total Chaos" && (lethal || p.hp <= 2))
        || p.hand.length > p.hp + 1;
    } else if (tax >= 3.6 && !lethalHit && victimAtt > -3) {
      commit = ctx.cardName === "Total Chaos" && (lethal || p.hp <= 2);
    }
  }
  if (!commit) return [];
  return cards.slice(0, count).map((x) => {
    if (need === "Attack" && responseTarget
      && attitude(game, p, responseTarget) < 0) {
      const fire = rawOptions.find((o) => o.cardUid === x.card.uid
        && o.asName === "Fire Attack");
      if (fire && (armorName(responseTarget) === "Rattan Armor"
        || (responseTarget.chained
          && chainSpreadValue(game, p, responseTarget, 1, "fire") > 0))) {
        return fire;
      }
    }
    return x.option;
  });
}

// Total Chaos bot decision: pick the nearest victim and the
// Attack together, or decline and lose 1 HP. Each nearest seat
// is priced through decideResponse, so an enemy victim the bot
// would Attack beats an ally victim it would refuse for, and
// declining stays the answer when every nearest victim is an
// ally worth more than 1 HP. Returns {targetSeat, options} or
// null for decline. Serpent Spear is priced as a decline here;
// the engine requestResponse path still offers it when the bot
// is desperate, through ctx.allowSerpent.
export function decideForcedAttack(game, p, nearestSeats, ctx = {}) {
  const options = ctx.options || [];
  let best = null;
  for (const seat of nearestSeats || []) {
    const victim = game.players[seat];
    if (!victim || !victim.alive) continue;
    const chosen = decideResponse(game, p, "Attack", 1,
      { ...ctx, cardName: ctx.cardName || "Total Chaos",
        victimSeat: seat, targetSeat: p.seat, options });
    if (!chosen.length) continue;
    const att = attitude(game, p, victim);
    let score = -att * 2 + (victim.hp <= 1 ? 5 : 0)
      + (victim.hand.length === 0 ? 1.2 : 0);
    if (victim.role === "Monarch" && p.role === "Rebel") score += 4;
    // Liu Shan costs a second Basic through Relish; a nearest
    // victim without that tax wins the choice.
    const chosenCard = chosen[0] && p.hand.find((c) =>
      c.uid === chosen[0].cardUid);
    const tax = relishAttackTax(game, p, victim, chosenCard);
    score -= tax === Infinity ? 6 : tax;
    if (!best || score > best.score) {
      best = { targetSeat: seat, options: chosen, score };
    }
  }
  return best ? { targetSeat: best.targetSeat, options: best.options }
    : null;
}

export function decidePeachRescue(game, p, dying, needed, options, context = {}) {
  const usable = sortByKeep(game, p, (options || []).filter((o) => o.cardUid)
    .map((o) => ({ option: o, card: [...p.hand,
      ...["weapon", "armor", "plusMount", "minusMount"]
        .map((slot) => p.equipment[slot]).filter(Boolean)]
      .find((c) => c.uid === o.cardUid) }))
    .filter((x) => x.card), (x) => x.card);
  const bewilder = (options || []).find((o) => o.asName === "Bewilder");
  if (!usable.length && !bewilder) return [];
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
  const chosen = usable.slice(0, Math.min(cap, usable.length));
  // A bot asked before Pang Tong reasons from public state: Nirvana
  // is an unused limited skill, so a Peach spend that cannot raise
  // him above 0 alone is saved for after his own rescue turn.
  if (context.beforeDyingTurn && p.seat !== dying.seat
      && chosen.length < needed && hasSkill(dying, "Nirvana")
      && !(dying.limitedUsed && dying.limitedUsed.Nirvana)) return [];
  // Undying settles Zhou Tai at 1 HP after the rescue round.
  // A spend that cannot raise him above 0 by itself changes
  // nothing before that Scar, so bots keep the card. Enough
  // Peach or Wine to save him outright still spends, avoiding
  // the duplicate-rank risk and the Scar hand limit.
  if (chosen.length < needed && hasSkill(dying, "Undying")) return [];
  if (chosen.length) return chosen.map((x) => x.option);
  // No real Peach or Wine: Yu Ji declares one through
  // Bewilder. Real cards go first across rescue rounds, so
  // the declaration only stands in when nothing real remains.
  if (needed > 1 && hasSkill(dying, "Undying")) return [];
  return bewilder ? [bewilder] : [];
}

export function decideNegation(game, p, ctx) {
  const realNegations = p.hand.filter((c) => c.name === "Negation"
    || (hasSkill(p, "See Through") && !isRed(c))).length;
  // Yu Ji may declare Negation through Bewilder with any hand
  // card. It is a bluff, so it counts for less than a real one.
  const bewilderNegation = !realNegations && hasSkill(p, "Bewilder")
    && p.hand.length > 0;
  const negations = realNegations + (bewilderNegation ? 0.5 : 0);
  if (!negations) return false;
  const target = game.players[ctx.targetSeat];
  const source = ctx.sourceSeat != null ? game.players[ctx.sourceSeat] : null;
  if (!target) return false;
  const att = target.seat === p.seat ? 8 : attitude(game, p, target);
  const spell = ctx.spellName;
  // Positive magnitude: spell helps the target. Negative: spell harms.
  let effect = 0;
  switch (spell) {
    // A Stargazing target rigs his own judgement in
    // Preparation, so Negation spent on his delayed Spell
    // buys far less than the printed effect.
    case "Lightning":
      effect = -8 + stargazingDelayedTax(game, target, "Lightning") * 1.1;
      break;
    case "Acedia":
      effect = -6.5 + stargazingDelayedTax(game, target, "Acedia") * 1.05;
      break;
    case "Starvation":
      effect = -5.8 + stargazingDelayedTax(game, target, "Starvation") * 1.05;
      break;
    case "Flame Tactic": effect = target.hp <= 1 ? -7.5 : -5.2; break;
    case "Iron Chains": {
      // Chaining a frail or Rattan-wearing ally invites a spread
      // kill; unlinking one is worth a Negation sooner. Chaining
      // into a chain of enemies is worse than a lone link.
      const chainedFoes = game.players.filter((q) => q.alive && q.chained
        && attitude(game, p, q) < -1).length;
      let mag = 3.2 + (target.hp <= 2 ? 1.6 : 0)
        + (armorName(target) === "Rattan Armor" ? 1.1 : 0)
        + Math.min(1.6, chainedFoes * 0.55);
      if (armorName(target) === "Silver Lion Helmet") mag -= 1.0;
      effect = target.chained ? mag : -mag;
      break;
    }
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
  if (target.role === "Monarch" && p.role === "Turncoat"
    && game.playerCount === 6
    && game.players.filter((q) => !q.alive && q.role === "Rebel").length < 2) {
    // Minister-like until two Rebels die: shield the Monarch.
    threshold = Math.min(threshold, 8);
  }
  if (target.role === "Monarch" && p.role === "Turncoat" && target.hp > 2
    && game.playerCount === 8 && game.turnCount < game.playerCount * 3) {
    // Quiet Turncoat (iteration 2 restored): do not spend
    // Negation shielding a healthy Monarch early and read as
    // a Minister. A frail Monarch still gets cover above.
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

// Dong Zhuo Breakdown bot sequence. Above 5 HP the choices
// alternate with a twist on the third: turn 1 lose HP, turn 2
// lose max HP, turn 3 lose HP if at full HP else lose max HP,
// then alternate from the last choice while still above 5 HP.
// At 5 HP or below, lose HP (Jason confirmed exactly 5). State lives on the
// player (breakdownAbove5, breakdownLastMode) and resets when a
// Breakdown resolves at 5 HP or below; the engine records it.
export function decideBreakdown(game, p) {
  if (!p || p.hp <= 5) return "hp";
  const count = p.breakdownAbove5 || 0;
  if (count === 0) return "hp";
  if (count === 1) return "maxHp";
  if (count === 2) return p.hp >= p.maxHp ? "hp" : "maxHp";
  return p.breakdownLastMode === "hp" ? "maxHp" : "hp";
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
    case "Godspeed": {
      const enemy = game.players.some((q) => q.alive && q.seat !== p.seat
        && attitude(game, p, q) < -1.5);
      if (!enemy) return false;
      if (ctx.mode === "play") {
        // Any equipment card counts: equipped, or in hand,
        // freshly drawn included.
        const equip = [...["weapon", "armor", "plusMount", "minusMount"]
          .map((slot) => p.equipment[slot]).filter(Boolean),
          ...p.hand.filter((c) => c.type === "Equipment")];
        const cheap = equip.length
          ? Math.min(...equip.map((c) => equipmentValue(c))) : 99;
        const lethalTarget = game.players.some((q) => q.alive
          && q.seat !== p.seat && q.hp <= 1
          && attitude(game, p, q) < -1.5);
        return lethalTarget || (cheap < 6.4 && p.hand.length <= 2);
      }
      const lethalTarget = game.players.some((q) => q.alive
        && q.seat !== p.seat && q.hp <= 1
        && attitude(game, p, q) < -1.5);
      return lethalTarget || p.hand.length >= 5;
    }
    case "Entrenched": {
      if (ctx.mode === "equip") return true;
      // Flip cost is the skipped turn. Net cards are +3, delayed
      // Spells wait a round, and a thin hand defends poorly until
      // the draw. A full hand at full HP gains least.
      const delayed = p.judgement.some((c) =>
        ["Acedia", "Starvation", "Lightning"].includes(c.asDelayed || c.name));
      if (delayed) return p.hand.length <= 4;
      if (p.hand.length <= 2) return true;
      if (p.hand.length === 3 && p.hp <= 2) return true;
      return false;
    }
    case "Feathered Fan": {
      if (!target || att >= 2) return false;
      if (armorName(target) === "Rattan Armor") return true;
      return chainSpreadValue(game, p, target, 1, "fire") > 0.5;
    }
    case "Fearsome Archer": case "Horse Archery":
      return !!target && att < 1;
    case "Frenzied Bone": case "Fervor":
      return true;
    case "Hegemony": {
      // Obtaining both duel cards is free. Accepting a duel as
      // awakened Sun Ce needs a rank that can win or draw it.
      if (ctx.mode === "obtain") return true;
      if (ctx.mode === "accept") {
        const best = Math.max(0, ...p.hand.map((c) => c.rank || 0));
        return best >= 9 || (best >= 7 && p.hand.length >= 4);
      }
      return true;
    }
    case "Heavenly Scent": {
      const amount = ctx.damage || 1;
      const hearts = p.hand.filter((c) =>
        effectiveSuitOf(p, c) === "heart");
      if (!hearts.length) return false;
      const cheapHeart = Math.min(...hearts.map(
        (c) => cardKeepValue(game, p, c)));
      const others = game.players.filter((q) => q.alive
        && q.seat !== p.seat);
      const killable = others.some((q) => attitude(game, p, q) < -1
        && q.hp <= amount);
      if (p.hp <= amount) return true;
      if (killable && cheapHeart < 9) return true;
      // A Peach-Heart at full HP for 1 damage hands an ally a
      // large draw and spends the rescue card; decline.
      if (amount === 1 && p.hp >= p.maxHp && cheapHeart >= 8.5) {
        return false;
      }
      const enemy = others.some((q) => attitude(game, p, q) < -1);
      const allyDraw = others.some((q) => attitude(game, p, q) >= 2
        && q.maxHp - q.hp >= 1);
      return (enemy || allyDraw || p.hp <= 2)
        && cheapHeart < 9.5;
    }
    case "Inspiring":
      return !!target && (target.seat === p.seat || att >= 1.5)
        && p.hp >= 2;
    case "Thunder Strike":
      return game.players.some((q) => q.alive && q.seat !== p.seat
        && attitude(game, p, q) < -1);
    case "Banishment": {
      // The victim draws X cards and flips. X is Cao Pi's
      // missing HP at HP deduction, before rescue healing; the
      // engine passes that snapshot in ctx. A deep wound pays
      // the victim too much unless an imminent, threatening
      // enemy turn is worth denying.
      const missing = Math.max(0, ctx.missingAtDeduction != null
        ? ctx.missingAtDeduction : p.maxHp - p.hp);
      const victims = game.players.filter((q) => q.alive
        && q.seat !== p.seat && !q.flipped
        && attitude(game, p, q) < -1.5);
      if (!victims.length) return false;
      if (missing <= 1) return true;
      const n = game.playerCount || game.players.length;
      const imminent = victims.some((q) => {
        const steps = game.currentSeat != null
          ? (q.seat - game.currentSeat + n) % n : 99;
        return steps <= 2 && (q.hand.length >= 3 || q.equipment.weapon);
      });
      return missing === 2 ? imminent
        : imminent && victims.some((q) => q.hand.length <= 1);
    }
    case "Exalted":
      return !!target && att >= 1;
    case "Fearsome Blade":
      return !!target && att < 2 && p.hand.length >= 1;
    case "Arise Again":
      return p.maxHp - p.hp >= 2 || p.hp <= 2;
    case "Heroic Spirit":
      return game.players.some((q) => q.alive && q.seat !== p.seat
        && Math.abs(attitude(game, p, q)) >= 1);
    case "Altruism":
      return p.hand.length <= 4;
    case "Nirvana":
      return true;
    case "Eternal Loyalty":
      return game.players.some((q) => q.alive
        && (q.seat === p.seat || attitude(game, p, q) >= 1.5)
        && q.hand.length < q.maxHp);
    case "Heroic Duo":
      return p.hand.length >= 1;
    case "Flexibility": {
      const cheap = p.hand.length
        ? Math.min(...p.hand.map((c) => cardKeepValue(game, p, c))) : 99;
      if (cheap > 8) return false;
      if (ctx.phase === "Judgement") {
        return p.judgement.some((c) =>
          ["Acedia", "Starvation", "Lightning"]
            .includes(c.asDelayed || c.name));
      }
      if (ctx.phase === "Draw") {
        const victims = game.players.filter((q) => q.alive
          && q.seat !== p.seat && q.hand.length
          && attitude(game, p, q) < 0);
        return victims.length >= 2;
      }
      if (ctx.phase === "Play") {
        const enemyEquip = game.players.some((q) => q.alive
          && q.seat !== p.seat && attitude(game, p, q) < -1.5
          && ["weapon", "armor", "plusMount", "minusMount"]
            .some((slot) => q.equipment[slot]));
        return enemyEquip && p.hand.length <= 3;
      }
      if (ctx.phase === "PlayMove") return true;
      if (ctx.phase === "Discard") {
        return p.hand.length - Math.max(0, p.hp) >= 2;
      }
      return false;
    }
    case "Delegation": {
      const ally = game.players.some((q) => q.alive && q.seat !== p.seat
        && attitude(game, p, q) >= 2);
      if (!ally) return false;
      // Granting the extra turn costs the cheapest hand card and is
      // almost always worth it. Skipping the Play Phase is not: a
      // hand full of playable value should be played.
      if (ctx.mode === "grant" || (p.flags && p.flags.delegationSkipped)) {
        return p.hand.length >= 1
          && Math.min(...p.hand.map((c) => cardKeepValue(game, p, c))) < 8.6;
      }
      const playable = p.hand.filter((c) =>
        cardKeepValue(game, p, c) >= 5.4).length;
      return p.hand.length >= 3 && playable <= 2;
    }
    case "Stabilization": {
      if (ctx.mode === "obtain") return true;
      // Giving a card back is free value when discards remain to
      // obtain, or the discarder is an ally. With a single discard
      // from an enemy it only hands the card back.
      const discarded = game.lastDiscardPhase
        ? game.lastDiscardPhase.cards.length : 0;
      return discarded >= 2 || att >= 1.5;
    }
    case "Successor": case "Farmsteading":
      return true;
    case "Lament": {
      const pool = [...p.hand,
        ...["weapon", "armor", "plusMount", "minusMount"]
          .map((slot) => p.equipment[slot]).filter(Boolean)];
      if (!pool.length) return false;
      const cheap = Math.min(...pool.map((c) => cardKeepValue(game, p, c)));
      const attacker = ctx.attackerSeat != null
        ? game.players[ctx.attackerSeat] : null;
      const attackerAtt = attacker ? attitude(game, p, attacker) : 0;
      return cheap < 6.4 && (att >= 1 || attackerAtt < -1.5);
    }
    case "Tyrant":
      return !!target && att >= 0;
    case "Relish": {
      // The decider is the attacker; ctx.owner is Liu Shan.
      // The Attack card is already spent, so pay the cheapest
      // Basic when the hit is worth it: a surplus Attack for
      // a clear enemy, a Peach only for a likely kill. A
      // neutral read does not buy a second card.
      const owner = ctx.owner || target;
      if (!owner || owner.seat === p.seat) return false;
      const basics = p.hand.filter((c) => c.type === "Basic");
      if (!basics.length) return false;
      const tax = relishAttackTax(game, p, owner, null);
      const ownerAtt = attitude(game, p, owner);
      let value = hostileValue(game, p, owner)
        + (owner.hp <= 1 ? 7 : owner.hp === 2 ? 2 : 0);
      if (owner.role === "Monarch" && p.role === "Rebel") value += 3;
      if (ownerAtt >= 2) return false;
      return tax < value * 0.75 + 1.6;
    }
    case "Bewilder": {
      // Doubting is a bet. False: the doubter draws and the card
      // dies. True: the doubter loses 1 HP and the card still dies,
      // unless it is a Heart, which resolves anyway. Price the bet
      // by who the declared card would hit: doubt a hit aimed at me,
      // an ally, or the Monarch I guard; never doubt a hit aimed at
      // my enemy, and never risk the HP at 1 health for a small gain.
      const named = ctx.namedCard || "";
      const yu = target;
      if (!yu) return false;
      if ((named === "Dodge" || named === "Negation" || named === "Attack")
        && ctx.bewilderResponse) {
        // Outside-turn response: doubting a true Dodge lets the
        // damage land on Yu Ji; doubting a true Negation lets
        // the Spell take effect on its target; doubting a true
        // Attack response makes Yu Ji take the Duel damage.
        const pTrueR = named === "Negation" ? 0.30 : 0.42;
        let preventedR;
        if (named === "Negation") {
          const spellTarget = ctx.bewilderSpellTargetSeat != null
            ? game.players[ctx.bewilderSpellTargetSeat] : null;
          const stAtt = spellTarget
            ? (spellTarget.seat === p.seat ? 9
              : attitude(game, p, spellTarget)) : 0;
          preventedR = stAtt >= 2 ? -4.5 : stAtt < -2 ? 4.5 : 0.5;
          if (ctx.bewilderNegated) preventedR = -preventedR;
        } else {
          preventedR = att < -1.5
            ? (yu.hp <= 1 ? 7.5 : yu.hp === 2 ? 5 : 3.6)
            : att >= 2 ? -4.5 : 0.5;
        }
        const hpCostR = p.hp <= 1 ? 13 : p.hp === 2 ? 5.5 : 3.1;
        return (1 - pTrueR) * 2.1 - pTrueR * hpCostR
          + pTrueR * 0.74 * preventedR > 0.35;
      }
      if (named === "Dodge" || named === "Negation") return false;
      const pTrue = { Attack: 0.62, "Fire Attack": 0.36,
        "Thunder Attack": 0.36, Duel: 0.42, Steal: 0.46,
        "Burning Bridges": 0.46, "Barbarian Invasion": 0.42,
        "Raining Arrows": 0.42, "Flame Tactic": 0.36,
        "Borrowed Sword": 0.36, "Iron Chains": 0.42, Peach: 0.36,
        Wine: 0.32, "Peach Garden": 0.32, "Bumper Harvest": 0.36,
        "Something from Nothing": 0.32 }[named] ?? 0.45;
      const harmful = ["Attack", "Fire Attack", "Thunder Attack",
        "Duel", "Steal", "Burning Bridges", "Barbarian Invasion",
        "Raining Arrows", "Flame Tactic", "Borrowed Sword",
        "Iron Chains"];
      const seats = ctx.bewilderTargetSeats || [];
      let prevented = 0;
      if (harmful.includes(named)) {
        if (seats.length) {
          for (const seat of seats) {
            const q = game.players[seat];
            if (!q) continue;
            const qAtt = q.seat === p.seat ? 9 : attitude(game, p, q);
            // An unknown target of a clear enemy is likely a
            // friend of mine, and the reverse for an ally's target.
            prevented += qAtt >= 2 ? 4.6 + (q.hp <= 1 ? 4 : q.hp === 2 ? 1.6 : 0)
              + (q.hand.length === 0 ? 1.2 : 0)
              + (q.role === "Monarch" && p.role === "Minister" ? 4 : 0)
              : qAtt < -2 ? -4.2
              : clamp(-att * 0.38, -2.6, 3.8);
          }
        } else {
          // Area Spells hit everyone, me included.
          prevented = att < -1 ? 3.4 : -2.5;
        }
      } else if ((named === "Peach" || named === "Wine")
        && ctx.bewilderDyingSeat != null) {
        // Rescue declaration: price who gets saved, not Yu Ji.
        // Deny an enemy rescue, let an ally rescue stand. The
        // dying player himself never votes.
        const dying = game.players[ctx.bewilderDyingSeat];
        const dyingAtt = dying
          ? (dying.seat === p.seat ? 9 : attitude(game, p, dying))
          : att;
        const gain = 7.5;
        prevented = dyingAtt < -1.5 ? gain
          : dyingAtt >= 2 ? -gain : 0.5;
      } else {
        // Beneficial declarations help Yu Ji. Deny an enemy his
        // draw or heal; let an ally keep his.
        const gain = named === "Peach" && yu.hp <= 1 ? 7.5
          : named === "Something from Nothing" ? 4.6
          : named === "Peach" ? 4.2 : 3.4;
        prevented = att < -1.5 ? gain : att >= 2 ? -gain : 0.5;
      }
      const hpCost = p.hp <= 1 ? 13 : p.hp === 2 ? 5.5 : 3.1;
      const ev = (1 - pTrue) * 2.1 - pTrue * hpCost
        + pTrue * 0.74 * prevented;
      return ev > 0.35;
    }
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

export function chooseTarget(game, p, seats, purpose, opts = {}) {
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
        let value = hostileValue(game, p, t) * (0.3 + 0.8 * hit * colorFactor)
          + (t.hp <= 1 ? 4 * hit * colorFactor : 0);
        // Redirecting or borrowing an Attack onto Liu Shan
        // still owes Relish a Basic from the attacker, who may
        // not have one. The attacker hand is not priced here,
        // so a flat expected tax stands in.
        if (hasSkill(t, "Relish")) value -= 2.8;
        return value;
      }
      case "sowing": case "hostile": {
        let value = hostileValue(game, p, t);
        // Godspeed is an Attack use with no Attack card spent,
        // so every Basic in hand is a Relish candidate and the
        // cheapest one is the tax. No Basic, no effect.
        if (opts.skillName === "Godspeed") {
          const tax = relishAttackTax(game, p, t, null);
          value -= tax === Infinity ? 12 : tax;
        }
        return value;
      }
      case "heavenlyScent": {
        // Source, amount, and element carry over: Rattan Armor
        // adds fire damage at the new target, a chained target
        // spreads and unchains, and the draw lands after
        // settlement for the missing HP at deduction, before
        // any rescue healing. A kill is worth the cards; otherwise
        // prefer an ally who draws many or an enemy who draws few.
        const amount = opts.amount || 1;
        const element = opts.element || null;
        const eff = effectiveDamage(opts.source || p, t, amount,
          element);
        const missingAfter = Math.max(0,
          t.maxHp - Math.max(0, t.hp - eff));
        const spread = element && t.chained
          ? chainSpreadValue(game, p, t, amount, element) : 0;
        if (t.hp <= eff && att < 0) {
          return hostileValue(game, p, t) + 8 + spread;
        }
        if (att >= 2) {
          return att + missingAfter * 0.8 - eff * 1.1 + spread;
        }
        return hostileValue(game, p, t) + eff * 0.9
          - missingAfter * 0.9 + spread;
      }
      case "banishment": {
        // Flip value is the denied turn: imminent seats first, then
        // threat. An already flipped player gains nothing.
        if (t.flipped) return -30;
        const n = game.playerCount || game.players.length;
        const steps = game.currentSeat != null
          ? (t.seat - game.currentSeat + n) % n : 4;
        return hostileValue(game, p, t) + t.hand.length * 0.45
          + (t.equipment.weapon ? 1.1 : 0)
          + Math.max(0, 4 - steps) * 1.15
          - Math.max(0, opts.missingAtDeduction != null
            ? opts.missingAtDeduction : p.maxHp - p.hp) * 0.35;
      }
      case "eternalLoyalty": case "delegation":
        return att * 1.3 + Math.max(0, t.maxHp - t.hand.length)
          + (t.role === "Monarch" && p.role === "Minister" ? 4 : 0);
      case "heroicSpirit":
        return Math.abs(att) + (att >= 1
          ? Math.max(0, 3 - t.hand.length) : t.hand.length * 0.4);
      case "flexibilityMove":
        return att;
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
  // Pending-Attack context: disruption before Attack only pays
  // when the taken card is the one blocking the Attack, so a
  // blocking armor or mount outranks raw equipment value, and
  // Rattan Armor stays when a Fire Attack wants its bonus.
  const myAttacks = p.hand.filter((c) =>
    ["Attack", "Fire Attack", "Thunder Attack"].includes(c.name));
  const fireReady = myAttacks.some((c) => c.name === "Fire Attack"
    || (c.name === "Attack" && weaponName(p) === "Feathered Fan"));
  const armorBlocks = att < 0 && myAttacks.length
    && weaponName(p) !== "Blue Steel Sword"
    && ((armorName(target) === "Nio Shield"
        && myAttacks.every((c) => !isRed(c)))
      || (armorName(target) === "Rattan Armor" && !fireReady
        && myAttacks.every((c) => c.name === "Attack")));
  const mountBlocks = att < 0 && myAttacks.length
    && target.equipment.plusMount
    && game.canAttack && !game.canAttack(p.seat, target.seat)
    && game.distance(p.seat, target.seat)
      <= game.attackRange(p.seat) + 1;
  if (target.hand.length) {
    let handValue = 4.6 + Math.min(1.6, target.hand.length * 0.2);
    // Taking Lu Xun last hand card pays him a Second Wind draw.
    if (target.hand.length === 1 && hasSkill(target, "Second Wind")) {
      handValue -= 2.4;
    }
    options.push({ zone: "hand", cardUid: null, value: handValue });
  }
  if (mode !== "assault") {
    for (const slot of ["weapon", "armor", "plusMount", "minusMount"]) {
      const card = target.equipment[slot];
      if (card) {
        let value = equipmentValue(card) - 0.6 + (mode === "steal" ? 0.8 : 0);
        // Stripping Silver Lion Helmet heals its injured holder.
        // Stripping Rattan Armor from a chained enemy removes the
        // fire bonus a spread would have added.
        if (card.name === "Silver Lion Helmet" && att < 0
          && target.hp < target.maxHp) value -= 3.0;
        if (card.name === "Rattan Armor" && att < 0 && target.chained) {
          value -= 1.6;
        }
        if (slot === "armor" && armorBlocks) value += 6;
        if (slot === "plusMount" && mountBlocks) value += 6;
        if (card.name === "Rattan Armor" && att < 0 && fireReady) {
          value -= 4;
        }
        // Stripping Sun Shangxiang equipment pays her two cards.
        if (att < 0 && hasSkill(target, "Daredevil")) value -= 2.2;
        options.push({ zone: "equipment", cardUid: card.uid, value });
      }
    }
    for (const card of target.judgement) {
      let value = 2;
      const delayed = card.asDelayed || card.name;
      const tax = stargazingDelayedTax(game, target, delayed);
      if (delayed === "Acedia") value = att >= 2 ? 9 - tax * 0.8 : 0.5 + tax * 0.4;
      if (delayed === "Starvation") value = att >= 2 ? 8.4 - tax * 0.8 : 0.6 + tax * 0.4;
      if (delayed === "Lightning") value = att >= 2 ? 7.5 - tax * 0.7 : -3 + tax * 0.4;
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

// Points Duel card choice. Rank buys win chance against an unknown
// hand, roughly uniform over 1 to 13; keep value is the price. The
// initiator must win outright, a tie loses, while the defender only
// needs to not lose, so the same rank is worth more defending. A
// King Peach is not spent to beat a Queen Lightning by one rank,
// and a hand of junk still contests with its best junk.
export function choosePointsDuelCard(game, p, other, opts = {}) {
  if (!p.hand.length) return null;
  const initiator = !!opts.initiator;
  const stakes = opts.stakes != null ? opts.stakes
    : (opts.skillName === "Hegemony" ? 4.2 : 6.2);
  const scored = p.hand.map((card) => {
    const rank = card.rank || 1;
    const winChance = initiator ? (rank - 1) / 13 : rank / 13;
    // Sun Ce obtains both cards on a win or draw, so his card is
    // not really spent when the duel goes his way.
    const refund = hasSkill(p, "Hegemony") && p.role === "Monarch"
      ? winChance * 0.8 : 0;
    const cost = Math.max(0, cardKeepValue(game, p, card) - 3.6)
      * (0.52 - refund * 0.3);
    return { card, score: winChance * stakes - cost };
  });
  return pickTied(game, scored).card;
}

// Flame Tactic follow-through: discard the cheapest matching card
// only when the fire damage, spread included, is worth that card.
// A Peach is not spent for 1 damage on a healthy unknown.
// Bot Flame Tactic reveal: show the least informative card in a
// suit the caster is least likely to match. A Peach or Dodge
// reveal teaches the table; a cheap card in a rare suit does not.
export function chooseFlameTacticReveal(game, target, caster) {
  if (!target.hand.length) return null;
  const scored = target.hand.map((card) => {
    let score = cardKeepValue(game, target, card);
    if (["Peach", "Dodge", "Negation", "Wine"].includes(card.name)) {
      score += 3.2;
    }
    // Suit frequency in the target hand proxies how common the
    // suit is; the caster hand stays hidden.
    const suitCount = target.hand.filter((c) =>
      effectiveSuitOf(target, c) === effectiveSuitOf(target, card)).length;
    score += suitCount * 0.35;
    return { card, score };
  });
  return pickTied(game, scored).card;
}

export function decideFlameTacticCost(game, p, target, matching) {
  if (!target || !matching.length) return null;
  const att = attitude(game, p, target);
  if (att >= 1.5) return null;
  const cheap = cheapestCards(game, p, matching, 1)[0];
  const eff = effectiveDamage(p, target, 1, "fire");
  let gain = hostileValue(game, p, target) * 0.95 + (eff - 1) * 2.4
    + chainSpreadValue(game, p, target, 1, "fire");
  if (target.hp <= eff) gain += target.role === "Monarch" ? 14 : 9.5;
  // Xiao Qiao may move the fire damage onward and pay the new
  // target a draw, so the printed target is not the priced one.
  if (hasSkill(target, "Heavenly Scent") && target.hand.length) {
    gain = gain * (1 - heartChance(target) * 0.66) - 1.4;
  }
  if (target.role === "Monarch" && p.role === "Turncoat"
    && target.hp <= eff
    && game.players.filter((q) => q.alive).length > 2) return null;
  return gain > Math.max(0, cardKeepValue(game, p, cheap) - 4.2) * 1.15
    ? cheap : null;
}

export function chooseSuit(game, p) {
  // Zhou Yu hands over a random card. Guess the suit family his hand most
  // likely holds by deck weight; hearts and diamonds run slightly light.
  return game.rng && game.rng() < 0.5 ? "club" : "spade";
}
