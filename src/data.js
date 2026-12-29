// Standard game data: 30 generals, 108 cards, 32 card names.
// Skill text follows Jason's edited docs/GENERALS.md wording, with the three
// obvious typos fixed (obtains, player, distribute). Card text is a concise
// paraphrase of docs/GAMECARDS.md. Terminology: Basic, Spell, Equipment.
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
    "Cancel a Spell card affecting a player, or counter another Negation. It may be played outside your turn. On a multi-target Spell it cancels the effect for one player only. You may choose Skip Negation for that Spell to skip prompts for other players; you are prompted again when it reaches you."],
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
    "Weapon, range 3. You may discard 2 hand cards and treat them as an Attack. Mixed colors count as no color. A Shu helper may do this for Liu Bei through Influencing. Zhao Yun may then convert that Attack to a Dodge through Braveheart."],
  ["Rock Cleaving Axe", "Equipment", "Weapon", 3, null, false,
    "Weapon, range 3. When your Attack is met with a Dodge, you may discard 2 cards (hand or equipment zone) to force the damage through. The discarded cards cannot include this Axe."],
  ["Sky Piercing Halberd", "Equipment", "Weapon", 4, null, false,
    "Weapon, range 4. When you play an Attack as the last card in your hand, you may target up to 2 additional players, 3 targets in total. Targets resolve in seating order counterclockwise from you."],
  ["Kirin Bow", "Equipment", "Weapon", 5, null, false,
    "Weapon, range 5. When dealing Attack damage, before HP deduction, Dying resolution, and on-damage retaliation, you may discard a mount from the target's equipment zone."],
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

// Deck composition exactly per docs/GAMECARDS.md Standard section.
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

export function buildDeck() {
  const cards = [];
  let uid = 0;
  for (const [name, codes] of DECK_ROWS) {
    const info = CARD_INFO[name];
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
      });
    }
  }
  return cards;
}

export const IDENTITIES = {
  5: ["Monarch", "Minister", "Rebel", "Rebel", "Turncoat"],
  8: ["Monarch", "Minister", "Minister", "Rebel", "Rebel", "Rebel", "Rebel", "Turncoat"],
};

export const MONARCH_DRAFT_NAMES = ["Cao Cao", "Liu Bei", "Sun Quan"];

const S = (name, text, extra = {}) => ({ name, text, ...extra });
const G = (name, kingdom, gender, maxHp, skills) => ({
  id: slug(name),
  name,
  kingdom,
  gender,
  maxHp,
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
    S("Benevolence", "During the play phase, he can give any number of hand cards to others; giving away two or more also heals him 1 HP. The heal is spent even at full HP."),
    S("Influencing", "As Monarch, he can ask willing Shu allies to play Attack for him, with him counting as the damage source. A Shu helper with Serpent Spear may discard 2 hand cards to play that Attack.", { monarch: true }),
  ]),
  G("Guan Yu", "Shu", "Male", 4, [
    S("God of War", "He can treat any red-suited card (hand and equipment zone) as an Attack."),
  ]),
  G("Zhang Fei", "Shu", "Male", 4, [
    S("Battle Cry", "He has no limit on how many Attack cards he can use in a turn.", { passive: true }),
  ]),
  G("Zhuge Liang", "Shu", "Male", 3, [
    S("Stargazing", "In the preparation phase, look at the top X deck cards (X = number of alive players, max 5), then rearrange any number on top and put the rest on the bottom."),
    S("Empty Fortress Stratagem", "While he has an empty hand, he cannot be targeted by Attacks or Duels.", { passive: true }),
  ]),
  G("Zhao Yun", "Shu", "Male", 4, [
    S("Braveheart", "He can interchange hand Attacks and hand Dodges: use a hand Attack as a Dodge or a hand Dodge as an Attack. Braveheart is hand-only. With Serpent Spear equipped, he may discard 2 hand cards as an Attack and convert it to a Dodge."),
  ]),
  G("Ma Chao", "Shu", "Male", 4, [
    S("Horse Riding", "He counts distances to other players as 1 less.", { passive: true }),
    S("Cavalry", "When he Attacks a target, he may perform a Judgement; if the judgment is red, the target cannot play Dodge against that Attack."),
  ]),
  G("Huang Yueying", "Shu", "Female", 3, [
    S("Cultivation", "When she uses a normal Spell card, after choosing targets and before it resolves, she draws a card. Delayed Spell cards do not trigger this."),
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
    S("Deflection", "When targeted by an Attack, she can discard a card (hand or equipment zone) to redirect that Attack to another player in her attack range. Cannot pick the source of the Attack."),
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
    S("Triumphant", "When someone damages him with a red-suited Attack, that attacker chooses to heal 1 HP or draw a card. At full HP the attacker draws a card.", { passive: true }),
  ]),
  G("Gongsun Zan", "Qun", "Male", 4, [
    S("Militia", "While his HP is above 2, distances from him to others are reduced by 1; when his HP drops to 2 or less, distances from others to him increase by 1 instead.", { passive: true }),
  ]),
  G("Pan Feng", "Qun", "Male", 4, [
    S("Axe of Insanity", "After his Attack damages another player, he can move one equipment card from the target player's equipment zone to the discard pile or his own equipment zone."),
  ]),
];
