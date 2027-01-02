// Game data: Basic 30 generals and 108 cards, plus the Strategem of
// Warfare Expansion: 31 generals and 52 cards, 61 generals and 160 cards
// with the expansion on. Zuo Ci is ignored. The role version is
// Standard (Monarch, Minister, Rebel, Turncoat), as opposed to
// Kingdom Wars. Skill and card text states the mechanic only;
// rulings and examples live in docs. Terminology: Basic, Spell,
// Equipment. GENERALS and CARD_INFO stay Basic-only;
// EXPANSION_GENERALS, ALL_GENERALS, and ALL_CARD_INFO carry the expansion.
// No Stratagem, no Overindulgence, no Oath prefix in card names.

export const SUITS = {
  spade: { symbol: "♠", red: false },
  heart: { symbol: "♥", red: true },
  club: { symbol: "♣", red: false },
  diamond: { symbol: "♦", red: true },
};

export function rankLabel(rank) {
  if (rank === 1) return "A";
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  return String(rank);
}

function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function cardArt(name) {
  return `assets/cards/${slug(name)}.webp`;
}

const INFO_ROWS = [
  // name, type, subtype, range, mount, delayed, text
  ["Attack", "Basic", null, null, null, false,
    "Play phase. Target another player within your Attack Range. They play a Dodge or take 1 damage. Limited to once per Play phase."],
  ["Dodge", "Basic", null, null, null, false,
    "Played in response to an Attack or Raining Arrows. It nullifies that effect on you."],
  ["Peach", "Basic", null, null, null, false,
    "Play phase on yourself if injured, or on any player in the Dying State. The target recovers 1 HP. You cannot use it on yourself at full HP."],
  ["Duel", "Spell", null, null, null, false,
    "Challenge another player. Starting with the target, you alternate playing Attacks. The first player who cannot play an Attack takes 1 damage from the other."],
  ["Burning Bridges", "Spell", null, null, null, false,
    "Target another player. Discard one card from their hand, equipment zone, or judgement zone."],
  ["Steal", "Spell", null, null, null, false,
    "Target another player within distance 1. Take one card from their hand, equipment zone, or judgement zone."],
  ["Negation", "Spell", null, null, null, false,
    "Cancel a Spell card affecting a player, or counter another Negation. It may be played outside your turn. On a multi-target Spell it cancels the effect for one player only."],
  ["Barbarian Invasion", "Spell", null, null, null, false,
    "Every other player must play an Attack or take 1 damage from you."],
  ["Raining Arrows", "Spell", null, null, null, false,
    "Every other player must play a Dodge or take 1 damage from you."],
  ["Peach Garden", "Spell", null, null, null, false,
    "Every living player, including you, recovers 1 HP."],
  ["Bumper Harvest", "Spell", null, null, null, false,
    "Reveal one card per living player. Starting with you, each player in turn picks one revealed card."],
  ["Borrowed Sword", "Spell", null, null, null, false,
    "Target another player with a weapon equipped. They must Attack a player you choose within their Attack Range, who may be you, or you take their weapon. They may refuse even if they hold an Attack."],
  ["Something from Nothing", "Spell", null, null, null, false,
    "Draw 2 cards."],
  ["Lightning", "Spell", null, null, null, true,
    "Delayed Spell. Place it in your own judgement zone. At your Judgement phase, a spade from 2 to 9 deals you 3 thunder damage with no source. Any other result passes Lightning to the next player. If Negation cancels it, it passes on without a judgement."],
  ["Acedia", "Spell", null, null, null, true,
    "Delayed Spell. Place it in another player's judgement zone. At their Judgement phase, unless the judgement card is a heart, they skip their Play phase. If Negation cancels it, it is discarded."],
  ["Zhuge Crossbow", "Equipment", "Weapon", 1, null, false,
    "Weapon, range 1. You may play any number of Attacks during your Play phase."],
  ["Yin-Yang Swords", "Equipment", "Weapon", 2, null, false,
    "Weapon, range 2. When your Attack targets a player of the opposite gender, they must discard a hand card or let you draw a card."],
  ["Blue Steel Sword", "Equipment", "Weapon", 2, null, false,
    "Weapon, range 2. Your Attacks ignore the target's armor."],
  ["Green Dragon Blade", "Equipment", "Weapon", 3, null, false,
    "Weapon, range 3. When your Attack is dodged, you may keep playing Attacks against the same target."],
  ["Serpent Spear", "Equipment", "Weapon", 3, null, false,
    "Weapon, range 3. You may discard 2 hand cards and treat them as an Attack. Mixed colors count as no color."],
  ["Rock Cleaving Axe", "Equipment", "Weapon", 3, null, false,
    "Weapon, range 3. When your Attack is met with a Dodge, you may discard 2 cards (hand or equipment zone) to force the damage through. The discarded cards cannot include this Axe."],
  ["Sky Piercing Halberd", "Equipment", "Weapon", 4, null, false,
    "Weapon, range 4. When you play an Attack as the last card in your hand, you may target up to 2 additional players, 3 targets in total."],
  ["Kirin Bow", "Equipment", "Weapon", 5, null, false,
    "Weapon, range 5. When dealing Attack damage, you may discard a mount from the target's equipment zone."],
  ["Frost Sword", "Equipment", "Weapon", 2, null, false,
    "Weapon, range 2. When your Attack deals damage, you may cancel that damage and instead discard 2 cards from the target's hand, equipment zone, or judgement zone. If they hold only 1 card, discard that card."],
  ["Eight Trigrams Formation", "Equipment", "Armor", null, null, false,
    "Armor. When you need to use or play a Dodge, you may first reveal a judgement card. If it is red, it counts as having played a Dodge."],
  ["Nio Shield", "Equipment", "Armor", null, null, false,
    "Armor. You are unaffected by black Attack cards."],
  ["Jue Ying", "Equipment", "Mount", null, "+1", false,
    "Mount, +1. Other players count distance to you as 1 more."],
  ["Da Wan", "Equipment", "Mount", null, "-1", false,
    "Mount, -1. You count distance to other players as 1 less."],
  ["Red Hare", "Equipment", "Mount", null, "-1", false,
    "Mount, -1. You count distance to other players as 1 less."],
  ["Lightning Hoof", "Equipment", "Mount", null, "+1", false,
    "Mount, +1. Other players count distance to you as 1 more."],
  ["Di Lu", "Equipment", "Mount", null, "+1", false,
    "Mount, +1. Other players count distance to you as 1 more."],
  ["Zi Xing", "Equipment", "Mount", null, "-1", false,
    "Mount, -1. You count distance to other players as 1 less."],
];

export const CARD_INFO = {};
for (const [name, type, subtype, range, mount, delayed, text] of INFO_ROWS) {
  CARD_INFO[name] = { type, subtype, range, mount, delayed, art: cardArt(name), text };
}

export const BASIC_NAME = "Basic";
export const EXPANSION_NAME = "Strategem of Warfare Expansion";
// Role version name, as opposed to Kingdom Wars. This is not the
// Basic versus expansion pack split above.
export const ROLE_VERSION_NAME = "Standard";

const EXPANSION_INFO_ROWS = [
  ["Fire Attack", "Basic", null, null, null, false,
    "Play phase. Target another player within your Attack Range. They play a Dodge or take 1 fire damage. Fire damage spreads to chained players. Limited to once per Play phase, shared with Attack and Thunder Attack."],
  ["Thunder Attack", "Basic", null, null, null, false,
    "Play phase. Target another player within your Attack Range. They play a Dodge or take 1 thunder damage. Thunder damage spreads to chained players. Limited to once per Play phase, shared with Attack and Fire Attack."],
  ["Wine", "Basic", null, null, null, false,
    "Play phase or Dying State, on yourself. One Wine per Play phase. In the Play phase it adds +1 damage to your next Attack this turn. In the Dying State it recovers 1 HP for yourself only. Wine is not a Peach."],
  ["Iron Chains", "Spell", null, null, null, false,
    "Link or unlink up to two players, including yourself. Elemental damage spreads to every chained player, then chained status clears from every player who took that damage. Instead, you may reforge: discard Iron Chains and draw a card."],
  ["Flame Tactic", "Spell", null, null, null, false,
    "Target a player with hand cards. They reveal one hand card publicly. You may discard a hand card of the same suit to deal 1 fire damage to them."],
  ["Starvation", "Spell", null, null, null, true,
    "Delayed Spell. Place it in the judgement zone of another player within distance 1. At their Judgement phase, unless the judgement card is a club, they skip their Draw phase. If Negation cancels it, it is discarded."],
  ["Guding Blade", "Equipment", "Weapon", 2, null, false,
    "Weapon, range 2. Your Attacks deal +1 damage against targets holding no hand cards."],
  ["Feathered Fan", "Equipment", "Weapon", 4, null, false,
    "Weapon, range 4. You may optionally play any Attack as a Fire Attack."],
  ["Silver Lion Helmet", "Equipment", "Armor", null, null, false,
    "Armor. Damage you take is capped at 1 point. When this armor leaves your equipment zone, you recover 1 HP."],
  ["Rattan Armor", "Equipment", "Armor", null, null, false,
    "Armor. You are unaffected by ordinary Attacks, Barbarian Invasion, and Raining Arrows. You take +1 damage from fire sources."],
  ["Hua Liu", "Equipment", "Mount", null, "+1", false,
    "Mount, +1. Other players count distance to you as 1 more."],
];

export const EXPANSION_CARD_INFO = {};
for (const [name, type, subtype, range, mount, delayed, text] of EXPANSION_INFO_ROWS) {
  EXPANSION_CARD_INFO[name] = { type, subtype, range, mount, delayed,
    art: cardArt(name), text, pack: EXPANSION_NAME };
}
export const ALL_CARD_INFO = { ...CARD_INFO, ...EXPANSION_CARD_INFO };

// Deck composition exactly per docs/GAMECARDS.md Basic section.
// Codes: S spade, H heart, C club, D diamond; A 1, J 11, Q 12, K 13.
const SUIT_OF = { S: "spade", H: "heart", C: "club", D: "diamond" };
const RANK_OF = { A: 1, J: 11, Q: 12, K: 13 };

const DECK_ROWS = [
  ["Attack", "S7 S8 S8 S9 S9 S10 S10 C2 C3 C4 C5 C6 C7 C8 C8 C9 C9 C10 C10 CJ CJ H10 H10 HJ D6 D7 D8 D9 D10 DK"],
  ["Dodge", "H2 H2 HK D2 D2 D3 D4 D5 D6 D7 D8 D9 D10 DJ DJ"],
  ["Peach", "H3 H4 H6 H7 H8 H9 HQ DQ"],
  ["Duel", "SA CA DA"],
  ["Burning Bridges", "S3 S4 SQ C3 C4 HQ"],
  ["Steal", "S3 S4 SJ D3 D4"],
  ["Negation", "SJ CQ CK DQ"],
  ["Barbarian Invasion", "S7 SK C7"],
  ["Raining Arrows", "HA"],
  ["Peach Garden", "HA"],
  ["Bumper Harvest", "H3 H4"],
  ["Borrowed Sword", "CQ CK"],
  ["Something from Nothing", "H7 H8 H9 HJ"],
  ["Lightning", "SA HQ"],
  ["Acedia", "S6 C6 H6"],
  ["Zhuge Crossbow", "CA DA"],
  ["Yin-Yang Swords", "S2"],
  ["Blue Steel Sword", "S6"],
  ["Green Dragon Blade", "S5"],
  ["Serpent Spear", "SQ"],
  ["Rock Cleaving Axe", "D5"],
  ["Sky Piercing Halberd", "DQ"],
  ["Kirin Bow", "H5"],
  ["Frost Sword", "S2"],
  ["Eight Trigrams Formation", "S2 C2"],
  ["Nio Shield", "C2"],
  ["Jue Ying", "S5"],
  ["Da Wan", "SK"],
  ["Red Hare", "H5"],
  ["Lightning Hoof", "HK"],
  ["Di Lu", "C5"],
  ["Zi Xing", "DK"],
];

// Strategem of Warfare Expansion deck: 52 cards, exact suit and rank per
// docs/GAMECARDS.md. Notation A, J, Q, K for ranks 1, 11, 12, 13.
const EXPANSION_DECK_ROWS = [
  ["Thunder Attack", "S4 S5 S6 S7 S8 C5 C6 C7 C8"],
  ["Dodge", "H8 H9 HJ HQ D6 D7 D8 D10 DJ"],
  ["Fire Attack", "H4 H7 H10 D4 D5"],
  ["Wine", "D9 S3 S9 C3 C9"],
  ["Peach", "H5 H6 D2 D3"],
  ["Iron Chains", "SJ SQ C10 CJ CQ CK"],
  ["Negation", "HA HK SK"],
  ["Flame Tactic", "H2 H3 DQ"],
  ["Starvation", "S10 C4"],
  ["Guding Blade", "SA"],
  ["Feathered Fan", "DA"],
  ["Silver Lion Helmet", "CA"],
  ["Rattan Armor", "S2 C2"],
  ["Hua Liu", "DK"],
];

export function cardElement(name) {
  if (name === "Fire Attack" || name === "Flame Tactic") return "fire";
  if (name === "Thunder Attack" || name === "Lightning") return "thunder";
  return null;
}

// buildDeck() and buildDeck(false) build the 108-card Basic deck.
// buildDeck(true) and buildDeck({ expansion: true }) add the 52
// Strategem of Warfare Expansion cards for a 160-card deck.
export function buildDeck(expansion = false) {
  const withExpansion = expansion === true
    || !!(expansion && expansion.expansion);
  const cards = [];
  let uid = 0;
  const rows = withExpansion
    ? [...DECK_ROWS.map((r) => [...r, BASIC_NAME]),
      ...EXPANSION_DECK_ROWS.map((r) => [...r, EXPANSION_NAME])]
    : DECK_ROWS.map((r) => [...r, BASIC_NAME]);
  for (const [name, codes, pack] of rows) {
    const info = ALL_CARD_INFO[name];
    for (const code of codes.split(" ")) {
      const suit = SUIT_OF[code[0]];
      const rankText = code.slice(1);
      const rank = RANK_OF[rankText] || Number(rankText);
      cards.push({
        uid: `card-${uid++}`,
        name,
        suit,
        rank,
        type: info.type,
        subtype: info.subtype,
        range: info.range,
        mount: info.mount,
        delayed: info.delayed,
        art: info.art,
        pack,
        element: cardElement(name),
      });
    }
  }
  return cards;
}

export const IDENTITIES = {
  5: ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"],
  6: ["Monarch", "Minister", "Rebel", "Rebel", "Rebel", "Turncoat"],
  7: ["Monarch", "Minister", "Minister", "Rebel", "Rebel", "Rebel", "Turncoat"],
  8: ["Monarch", "Minister", "Minister", "Rebel", "Rebel", "Rebel", "Rebel", "Turncoat"],
};

export const MONARCH_DRAFT_NAMES = ["Cao Cao", "Liu Bei", "Sun Quan"];

const S = (name, text, extra = {}) => ({ name, text, ...extra });
const G = (name, kingdom, gender, maxHp, skills, extra = {}) => ({
  id: slug(name),
  name,
  displayName: extra.displayName || name,
  kingdom,
  gender,
  maxHp,
  pack: extra.pack || BASIC_NAME,
  botExcluded: !!extra.botExcluded,
  art: `assets/generals/${slug(name)}.webp`,
  skills,
});

export const GENERALS = [
  // Wei, 8
  G("Cao Cao", "Wei", "Male", 4, [
    S("Treachery", "After taking damage, he may take the card that caused the damage."),
    S("Entourage", "As Monarch, he can ask willing Wei players to use or play a Dodge for him; it counts as him using or playing it.", { monarch: true }),
  ]),
  G("Sima Yi", "Wei", "Male", 3, [
    S("Retaliation", "After taking damage, he may take one card (hand, equipment zone, and judgement zone) from the source of the damage."),
    S("Necromancy", "When a Judgment card is revealed, he can play a hand card on top of the Judgement card. This card then becomes the Judgement card."),
  ]),
  G("Xiahou Dun", "Wei", "Male", 4, [
    S("Staunchness", "After taking damage, he may trigger a judgment; if the result is not a heart, the damage source must discard two hand cards or take 1 damage from Xiahou Dun."),
  ]),
  G("Zhang Liao", "Wei", "Male", 4, [
    S("Assault", "During his draw phase, he can skip drawing from the deck to instead take one hand card from each of up to two other players. Cannot target player without hand card."),
  ]),
  G("Xu Chu", "Wei", "Male", 4, [
    S("Bared Bodied", "During the draw phase, he may draw one fewer card; if he does, his Attacks and Duels deal +1 damage this turn."),
  ]),
  G("Guo Jia", "Wei", "Male", 3, [
    S("Jealousy of God", "After your judgment card resolves, you can obtain it."),
    S("Legacy", "After you take 1 damage, you look at the top two deck cards and distribute them among any players (including yourself)."),
  ]),
  G("Zhen Ji", "Wei", "Female", 3, [
    S("Empress Dowager", "She can use or play any black-suited card (hand and equipment zone) as a Dodge."),
    S("Goddess of Luo River", "In the preparation phase she may perform a Judgement; if the judgment card is black she obtains it and may keep performing Judgements as long as the Judgement card is black-suited."),
  ]),
  G("Yue Jin", "Wei", "Male", 4, [
    S("Dauntless", "At the Final Phase of another player's turn, he can discard a basic card to force that player to discard an equipment card of Yue Jin's choice; if they cannot, he deals 1 damage to them instead."),
  ]),
  // Shu, 8
  G("Liu Bei", "Shu", "Male", 4, [
    S("Benevolence", "During the play phase, he can give any number of hand cards to others; giving away two or more also heals him 1 HP once per Play Phase."),
    S("Influencing", "As Monarch, he can ask willing Shu allies to play Attack for him, with him counting as the damage source.", { monarch: true }),
  ]),
  G("Guan Yu", "Shu", "Male", 4, [
    S("God of War", "He can treat any red-suited card (hand and equipment zone) as an Attack."),
  ]),
  G("Zhang Fei", "Shu", "Male", 4, [
    S("Battle Cry", "He has no limit on how many Attack cards he can use in a turn.", { passive: true }),
  ]),
  G("Zhuge Liang", "Shu", "Male", 3, [
    S("Stargazing", "In the preparation phase, look at the top X deck cards (X = number of alive players, max 5; a short deck reshuffles the discard pile first), then rearrange any number on top and put the rest on the bottom."),
    S("Empty Fortress Stratagem", "While he has an empty hand, he cannot be targeted by Attacks or Duels.", { passive: true }),
  ]),
  G("Zhao Yun", "Shu", "Male", 4, [
    S("Braveheart", "He can interchange hand Attacks and hand Dodges: use a hand Attack as a Dodge or a hand Dodge as an Attack. A hand Fire Attack or Thunder Attack also converts to a Dodge."),
  ]),
  G("Ma Chao", "Shu", "Male", 4, [
    S("Horse Riding", "He counts distances to other players as 1 less.", { passive: true }),
    S("Cavalry", "When he Attacks a target, he may perform a Judgement; if the judgment is red, the target cannot play Dodge against that Attack."),
  ]),
  G("Huang Yueying", "Shu", "Female", 3, [
    S("Cultivation", "When she uses a normal Spell card, she draws a card before it resolves."),
    S("Wizardry", "Her spell cards ignore range limits.", { passive: true }),
  ]),
  G("Lady Gan", "Shu", "Female", 3, [
    S("Divine Wisdom", "At Preparation Phase, she may discard her whole hand; if she discarded more cards than her current HP, she heals 1 HP."),
    S("Prudence", "Whenever she heals 1 HP, she can let another player draw a card. Two cards if that player has an empty hand."),
  ]),
  // Wu, 8
  G("Sun Quan", "Wu", "Male", 4, [
    S("Equilibrium", "Once per play phase, discard any number of cards (hand and equipment zone) to draw that many replacements."),
    S("Deliverance", "When another Wu player uses a Peach on him, he heals 1 extra HP.", { monarch: true, passive: true }),
  ]),
  G("Gan Ning", "Wu", "Male", 4, [
    S("Ambushment", "He can use any black-suited card (hand and equipment zone) as the spell card Burning Bridges."),
  ]),
  G("Lv Meng", "Wu", "Male", 4, [
    S("Composure", "If he did not use or play any Attack during his turn, he may skip his discard phase."),
  ]),
  G("Huang Gai", "Wu", "Male", 4, [
    S("Self Sacrifice", "During the play phase, he can voluntarily lose 1 HP to draw two cards."),
  ]),
  G("Zhou Yu", "Wu", "Male", 3, [
    S("Heroic", "During the draw phase, he may draw one extra card."),
    S("Sowing Distrust", "Once per play phase, pick a player to choose a suit. The target player draws and reveals a card from Zhou Yu's hand; if the revealed suit differs from the chosen one, the target player takes 1 damage (they keep the card either way)."),
  ]),
  G("Da Qiao", "Wu", "Female", 3, [
    S("Captivating", "She can play a diamond-suited card (hand and equipment zone) as the delayed spell Acedia."),
    S("Deflection", "When targeted by an Attack, she can discard a card (hand or equipment zone) to redirect that Attack to another player in her attack range, other than the source."),
  ]),
  G("Lu Xun", "Wu", "Male", 3, [
    S("Modesty", "He cannot be targeted by Steal or Acedia.", { passive: true }),
    S("Second Wind", "Whenever he loses his last hand card, he draws one card."),
  ]),
  G("Sun Shangxiang", "Wu", "Female", 3, [
    S("Betrothment", "Once per play phase, discard two hand cards and pick an injured male player; both heal 1 HP."),
    S("Daredevil", "When she loses an equipped equipment card, she draws two cards."),
  ]),
  // Qun, 6
  G("Hua Tuo", "Qun", "Male", 3, [
    S("First Aid", "Outside his own turn, he can use red-suited cards (hand or equipment zone) as Peaches."),
    S("Prodigal Healer", "Once per play phase, discard a hand card to heal an injured player for 1 HP."),
  ]),
  G("Lv Bu", "Qun", "Male", 4, [
    S("Unrivaled", "His Attacks require two Dodges to offset, and opponents in a Duel with him must play two Attacks each time the Duel demands one.", { passive: true }),
  ]),
  G("Diao Chan", "Qun", "Female", 3, [
    S("Lust", "Once per play phase, discard a card from your hand or Equipment Zone to force two male players to Duel each other. The first chosen male is the Duel initiator, so the second chosen male plays Attack first. It cannot be negated."),
    S("Beauty Outshining the Moon", "In the final phase, she may draw a card."),
  ]),
  G("Hua Xiong", "Qun", "Male", 6, [
    S("Triumphant", "When someone damages him with a red-suited Attack, that attacker chooses to heal 1 HP or draw a card.", { passive: true }),
  ]),
  G("Gongsun Zan", "Qun", "Male", 4, [
    S("Militia", "While his HP is above 2, distances from him to others are reduced by 1; when his HP drops to 2 or less, distances from others to him increase by 1 instead.", { passive: true }),
  ]),
  G("Pan Feng", "Qun", "Male", 4, [
    S("Axe of Insanity", "After his Attack damages another player, he can move one equipment card from the target player's equipment zone to the discard pile or his own equipment zone."),
  ]),
];

// Strategem of Warfare Expansion generals: 31, Wind 8, Forest 8, Fire 8,
// Mountain 7. Zuo Ci is ignored. Skill text follows Jason's edited
// docs/GENERALS.md and his Dec 29, 2026 rulings. General skills resolve in
// stage 2; stage 1 carries the data and clean engine hooks.
export const EXPANSION_GENERALS = [
  // Wind, 8
  G("Xiahou Yuan", "Wei", "Male", 4, [
    S("Godspeed", "He can forgo turn phases to count as using a distance-ignoring Attack: skip judgement and draw phases, and/or skip the play phase while discarding an equipment card. He can do both in one turn."),
  ], { pack: "Wind" }),
  G("Cao Ren", "Wei", "Male", 4, [
    S("Entrenched", "In the final phase, flip his general face-down to draw four cards then discard one; if the discarded card is equipment, he may equip it instead. A flipped general flips back up on the upcoming turn and skips that whole turn."),
  ], { pack: "Wind" }),
  G("Huang Zhong", "Shu", "Male", 4, [
    S("Fearsome Archer", "During your Play Phase, after you target a character with an Attack: if the target player's hand card count is greater than or equal to your current Health, OR less than or equal to your Attack Range, you may make that Attack undodgeable."),
  ], { pack: "Wind" }),
  G("Wei Yan", "Shu", "Male", 4, [
    S("Frenzied Bone", "After you deal 1 damage to a character within a distance of 1, you recover 1 point of Health."),
  ], { pack: "Wind" }),
  G("Xiao Qiao", "Wu", "Female", 3, [
    S("Heavenly Scent", "Discard a Heart card to transfer damage to another alive player by total substitution: same source, amount, and element, after-damage triggers against them. After settlement, they draw for HP missing at HP deduction, before rescue healing."),
    S("Rosy Cheeks", "Her spade cards count as hearts.", { passive: true }),
  ], { pack: "Wind" }),
  G("Zhou Tai", "Wu", "Male", 4, [
    S("Undying", "After the dying rescue round fails, place the top deck card as a Scar on his general. If there is no other Scar with the same rank as this card, your health is restored to 1 point; when two Scars share the same rank, Zhou Tai dies. His hand limit equals his Scar count while he has Scars.", { passive: true }),
    S("Inspiring", "At the end of a player's final phase, if they have no hand cards, Zhou Tai can lose 1 HP to let them draw two cards. He may target himself."),
  ], { pack: "Wind" }),
  G("Zhang Jiao", "Qun", "Male", 3, [
    S("Thunder Strike", "When he uses or plays a Dodge, he can force a player to perform a Judgement. If the Judgement card is a Spade, you deal 2 thunder damage to that target. If the judgment result is a Club, you recover 1 HP and then deal 1 thunder damage to that target."),
    S("Dark Magic", "Before a judgment resolves, he may swap it with a black-suited card (hand and equipment zone), obtaining the revealed Judgement card."),
    S("Yellow Sky", "Once per play phase of each other Qun player, that player may hand you one Dodge or Lightning card.", { monarch: true }),
  ], { pack: "Wind" }),
  G("Yu Ji", "Qun", "Male", 3, [
    S("Bewilder", "You may name any basic or non-delayed Spell card, then use or play one hand card face down. Other players with more than 0 HP decide in turn whether to doubt it. If nobody doubts, the card takes effect as named. If anyone doubts, flip the card over: if true, each doubter loses 1 HP; if false, each doubter draws 1 card. Discard the flipped card either way, unless it is both true and a Heart, in which case it still resolves."),
  ], { pack: "Wind", botExcluded: true }),
  // Forest, 8
  G("Xu Huang", "Wei", "Male", 4, [
    S("Cut Supply", "He can play a black basic or equipment card as Starvation; if the target has at least as many hand cards as him, range limit is ignored."),
  ], { pack: "Forest" }),
  G("Cao Pi", "Wei", "Male", 3, [
    S("Successor", "When another general is eliminated, you may take all of their cards (hand and equipment zone)."),
    S("Banishment", "After taking damage, force a target to draw X cards and flip their general face-down (X is the amount of HP Cao Pi was missing at HP deduction, before rescue healing)."),
    S("Exalted", "When another Wei player's black judgment takes effect, they can let him draw a card.", { monarch: true }),
  ], { pack: "Forest" }),
  G("Zhu Rong", "Shu", "Female", 4, [
    S("Giant Elephant", "Barbarian Invasion does not affect her; when others' Barbarian Invasions resolve, she takes the card.", { passive: true }),
    S("Fearsome Blade", "After you deal damage to a target using Attack, she can initiate a Points Duel against the target; winning lets her take one of the target's cards."),
  ], { pack: "Forest" }),
  G("Meng Huo", "Shu", "Male", 4, [
    S("Culprit", "He is immune to Barbarian Invasion and counts as the damage source when others play it.", { passive: true }),
    S("Arise Again", "During your draw phase, if you are wounded, you may give up drawing cards and instead reveal the top X cards of the deck (where X is the amount of Health you have lost). You recover 1 Health for each Heart card revealed and place those Heart cards into the discard pile, then you take the remaining revealed cards into your hand."),
  ], { pack: "Forest" }),
  G("Sun Jian", "Wu", "Male", 4, [
    S("Heroic Spirit", "In the preparation phase while injured, pick another player to either draw X then discard 1, or draw 1 then discard X (X = his lost HP)."),
    S("Break Captivity", "When he kills someone or is eliminated, all players draw X cards (X = times this skill has been used, including now)."),
  ], { pack: "Forest" }),
  G("Lu Su", "Wu", "Male", 3, [
    S("Altruism", "During his draw phase, he may draw two extra cards; if his hand exceeds 5, he must give half (rounded down) to the player with the fewest hand cards."),
    S("Association", "Once per play phase, he may pick two other players and discard X cards to make them exchange their entire hands (X = the difference in their hand count). Lu Su must be able to pay X in full."),
  ], { pack: "Forest" }),
  G("Jia Xu", "Qun", "Male", 3, [
    S("Perfect Murder", "During his turn, only the dying player and Jia Xu himself may use Peaches on someone in dying state.", { passive: true }),
    S("Total Chaos", "In the play phase, force all other players in turn to either Attack the nearest player or lose 1 HP.", { limited: true }),
    S("Iron Curtain", "He cannot be targeted by black-suited Spell cards.", { passive: true }),
  ], { pack: "Forest" }),
  G("Dong Zhuo", "Qun", "Male", 8, [
    S("Drunkard", "He can treat any Spade hand card as Wine."),
    S("Lust", "Whenever you target a female character with an Attack, or a female character targets you with one, 2 Dodge cards are needed to cancel it.", { passive: true, id: "dong-zhuo-lust" }),
    S("Breakdown", "In the final phase, if his HP is higher than another living player's HP, he loses 1 HP or reduces his max HP by 1. Tied for lowest HP does not trigger this skill.", { passive: true }),
    S("Tyrant", "When another Qun player deals damage, they may perform a Judgement; if the result is a Spade, Dong Zhuo recovers 1 Health.", { monarch: true }),
  ], { pack: "Forest" }),
  // Fire, 8
  G("Dian Wei", "Wei", "Male", 4, [
    S("Assault", "Once per play phase, he can lose 1 HP or discard a weapon card to deal 1 damage to anyone in his attack range.", { id: "dian-wei-assault" }),
  ], { pack: "Fire" }),
  G("Xun Yu", "Wei", "Male", 3, [
    S("Tiger against Wolf", "Once per play phase, he can initiate a Points Duel with a player whose current HP is greater than his. If Xun Yu wins, that target player deals 1 damage to another player of Xun Yu's choice within the target player's attack range. If Xun Yu does not win, the target player deals 1 damage to him."),
    S("Eternal Loyalty", "Whenever he takes 1 point of damage, you may choose a player to draw cards until their hand card count equals their maximum HP (up to 5 cards)."),
  ], { pack: "Fire" }),
  G("Pang Tong", "Shu", "Male", 3, [
    S("Chain Stratagems", "Club hand cards can be played as Iron Chains (or reforge)."),
    S("Nirvana", "When you are in a dying state, discard everything (hand, equipment zone, and judgement zone), reset your hero card, draw 3 cards, and heal back to 3 HP.", { limited: true }),
  ], { pack: "Fire" }),
  G("Wolong Zhuge", "Shu", "Male", 3, [
    S("Eight Trigrams", "Without armor equipped, he is treated as having Eight Trigrams armor.", { passive: true }),
    S("Arson", "Red-suited hand cards can be used as Flame Tactic."),
    S("See Through", "Black-suited hand cards can be used as Negation."),
  ], { pack: "Fire" }),
  G("Taishi Ci", "Wu", "Male", 4, [
    S("Justice of Heaven", "Once per play phase, he may initiate a Points Duel with another player. If he wins, he gains the following effects until the end of the turn: (1) He can use 1 additional Attack. (2) His Attacks have unlimited range. (3) Each Attack can target 1 additional player. If he loses, you cannot use Attack for the rest of this turn."),
  ], { pack: "Fire" }),
  G("Pang De", "Qun", "Male", 4, [
    S("Horse Riding", "Distances from him to others are reduced by 1.", { passive: true }),
    S("Horse Archery", "When he Attacks a target, he can discard one of the target's cards (hand, equipment zone, and judgement zone); if it was equipment, the target cannot Dodge the Attack, otherwise the target gains the Attack card."),
  ], { pack: "Fire" }),
  G("Yan Liang & Wen Chou", "Qun", "Male", 4, [
    S("Heroic Duo", "During the draw phase, you may choose to forgo drawing cards and perform a judgment instead. You obtain the judgment card, and for the rest of this turn, you may use any hand card of a different color from that judgment card as a Duel spell card."),
  ], { pack: "Fire", displayName: "Hu Lang Twin" }),
  G("Yuan Shao", "Qun", "Male", 4, [
    S("Random Attack", "In the play phase, he can use two hand cards of the same suit as a Raining Arrows."),
    S("Descent", "His hand limit increases by two for every living Qun player in the game.", { monarch: true, passive: true }),
  ], { pack: "Fire" }),
  // Mountain, 7
  G("Zhang He", "Wei", "Male", 4, [
    S("Flexibility", "You may discard a hand card to skip one of your phases (except the Preparation and Final phases). If you skip your Draw phase this way, you may take one hand card from up to two other characters. If you skip your Play phase this way, you may move one card on the field to the corresponding empty area of another player."),
  ], { pack: "Mountain" }),
  G("Deng Ai", "Wei", "Male", 4, [
    S("Farmsteading", "After you lose cards outside your turn, you can perform a Judgment. If the result is not Hearts, place the judgement card on your general card as a Farmland. Your distance to other characters is reduced by X, the number of your Farmlands."),
    S("Pathfinder", "At the beginning of your Preparation phase, if the number of your Farmlands is greater than or equal to 3, you lose 1 max HP limit, then you gain Raid.", { awakening: true }),
    S("Raid", "You can use a Farmland as a Steal.", { awakened: true }),
  ], { pack: "Mountain" }),
  G("Jiang Wei", "Shu", "Male", 4, [
    S("Provocation", "Once per play phase, you can choose a player who has you within their attack range. Unless that player uses an Attack on you, you discard one of their cards (hand, equipment, or judgement zone)."),
    S("Legacy", "During the preparation phase, if you have no hand cards, you either recover 1 Health or draw two cards. Then, reduce your maximum Health by 1 and gain Zhuge Liang's Stargazing skill.", { awakening: true, id: "jiang-wei-legacy" }),
    S("Stargazing", "In the preparation phase, look at the top X deck cards (X = number of alive players, max 5; a short deck reshuffles the discard pile first), then rearrange any number on top and put the rest on the bottom.", { awakened: true }),
  ], { pack: "Mountain" }),
  G("Liu Shan", "Shu", "Male", 3, [
    S("Relish", "When Liu Shan is the target of an Attack, the source of the Attack must discard a basic card or the Attack has no effect.", { passive: true }),
    S("Delegation", "Liu Shan may skip the play phase. His hand limit then becomes his max HP, and in the final phase he can discard a hand card to grant another player an extra turn."),
  ], { pack: "Mountain" }),
  G("Sun Ce", "Wu", "Male", 4, [
    S("Fervor", "When you use a red-suited Duel or Attack, or being targeted by them, you can draw a card."),
    S("Aura", "In the preparation phase at 2 or less HP, lose 1 max HP to gain Zhou Yu's Heroic (During your Draw Phase, you draw 1 additional card.) and Sun Jian's Heroic Spirit (During your Preparation Phase, if you are wounded, you may choose another player and select one option: 1. They draw X cards, then discard 1 card. Or 2. They draw 1 card, then discard X cards. X equals your missing HP).", { awakening: true }),
    S("Hegemony", "Once per other Wu player's play phase, they can perform a Points Duel against Sun Ce. If the target does not win, Sun Ce can obtain the two cards used in the Points Duel.", { monarch: true }),
  ], { pack: "Mountain" }),
  G("Zhang Zhao & Zhang Hong", "Wu", "Male", 3, [
    S("Blunt Advice", "During your Play Phase, you may place an Equipment card from your hand into another player's Equipment area, then draw a card."),
    S("Stabilization", "At the end of another player's Discard Phase, you may give a card they discarded to that player, then you may obtain the remaining cards discarded during this phase."),
  ], { pack: "Mountain", displayName: "Shuang Zhang" }),
  G("Cai Wenji", "Qun", "Female", 3, [
    S("Lament", "After a player takes Attack damage, you can discard a card to make them perform a Judgement. Heart lets that player heal 1 HP, Diamond lets that player draw 2 cards, Club makes the attacker discard 2 cards (hand or equipment zone), Spade flips the attacker's general."),
    S("Broken Heart", "When you die, you cause the player who killed you to lose all general skills, Monarch and awakened skills included, permanently.", { passive: true }),
  ], { pack: "Mountain" }),
];

export const ALL_GENERALS = [...GENERALS, ...EXPANSION_GENERALS];

// General pool for a game. Basic drafts from the 30 Basic generals.
// The Strategem of Warfare Expansion drafts from all 61.
export function generalPool(expansion = false) {
  const withExpansion = expansion === true
    || !!(expansion && expansion.expansion);
  return withExpansion ? [...ALL_GENERALS] : [...GENERALS];
}

export function hasMonarchSkill(general) {
  return !!(general && general.skills.some((s) => s.monarch));
}
