// Game rules text for the in-app Game Rule view. Generated from
// docs/RULEBOOK.md (Jason's edited copy) so the view works offline with no
// fetch. The build-reference preamble is omitted. Em dashes are replaced
// with commas and the identity table header capitalises Minister.
// Regenerate from docs/RULEBOOK.md when Jason edits the rules.
export const RULES_MARKDOWN = `## Components

The Standard Edition box holds 159 cards:

- Identity cards x10: Monarch x1, Minister x3, Rebel x4, Turncoat x2
- General cards x30
- Health Point cards x11
- Game cards x104, plus EX game cards x4

## Setup

**Identities.** Deal one identity per player from this table:

| Players | Monarch | minister | Rebel | Turncoat |
|---------|------|----------|-------|-----|
| 5 | 1 | 1 | 2 | 1 |
| 8 | 1 | 2 | 4 | 1 |

The Monarch reveals immediately. Everyone else keeps their identity hidden.

**Objectives.**

- Monarch: eliminate all Rebels and Turncoat.
- Minister: protect the Monarch; wins with the Monarch.
- Rebel: defeat the Monarch.
- Turncoat: outlast everyone, saving the Monarch for last, and finish as the lone
  survivor.

**Choosing generals.** The Monarch drafts from 5 cards: Cao Cao, Liu Bei, Sun
Quan, plus 2 random. Every other player receives 3 random generals, picks 1, and all reveal
simultaneously. Turncoat receives 4 random generals. Unpicked generals are set aside.

**Health.** Each player takes the Health Point card matching their general's
max HP. The Monarch gains +1 Max HP, except in games with fewer than 5 players,
where there is no bonus.

**Starting hands.** Shuffle the game cards, deal 4 to each player, and stack
the rest as the draw deck.

## Turn Structure

The Monarch takes the first turn. Play proceeds counterclockwise. Each turn has
six phases:

1. Preparation Phase
2. Judgement Phase
3. Draw Phase
4. Play Phase
5. Discard Phase
6. Final Phase

**Judgement Phase.** Skipped when the player's judgement zone is empty.
Delayed Spell cards in the Judgement zone resolve one by one, most recently placed
first. Lightning always judges first.

**Draw Phase.** Draw 2 cards from the top of the deck.

**Play Phase.** Play as many cards as you like, with two restrictions: Attack
is limited to once per Play Phase, and the same named card may not sit twice
in one player's judgement zone (e.g., one player cannot have two Acedia at the same time). 
Used cards go to the discard pile unless the card says otherwise.

**Discard Phase.** If the hand exceeds current HP, discard down to current HP.

**Preparation and Final phases.** No default action; certain general skills
trigger here.

**Deck cycling.** When the draw deck runs out, shuffle the discard pile into a
new deck.

## Use, Play, Discard

- **Use:** openly declare the card, select at least one target, wait for the
  result, then place the card in the Discard Pile.
- **Play:** declare and reveal the card you wish to play, then place it in
  the Discard Pile.
- **Discard:** place a card into the Discard Pile face up, with no
  declaration. Discarding is only allowed during the Discard Phase when
  holding more cards than current HP allows, or when a specific situation
  permits it.
- You may only use, play, or discard cards you possess.

## Distance and Range

Distance is the shortest seat path between two players, clockwise or
counterclockwise. Eliminated players leave the table, which shortens
distances. Minimum distance is 1; distance to yourself is 0.

Every player starts with Attack Range 1. Equipping a weapon sets Attack Range
to the weapon's value. Only one weapon at a time; mounting a new weapon automatically discard the current one.

Mounts adjust distance rather than range. A -1 mount reduces your distance to
others (offense). A +1 mount increases others' distance to you (defense). You
may equip one of each, never two of the same kind.

Note: some Spell cards check distance, not Attack Range. Steal, for example,
targets within distance 1 regardless of equipped weapon range. For instance, a player equiped with both a -1 mount and a 3-range weapon can attack another player 4 distance away while can only use Steal to players 2 distance away. If I have a +1 mount, the player sitting next to me cannot target me with Steal unless they have a -1 mount. 

## Suits and Colors

Each game card shows its suit and rank at the top left. "Color" means the
red or black of the suit; "the color of a card" is its suit's color. Skills
and judgements frequently test suit, color, rank, or name.

## Card Types and Anatomy

Every game card shows its values and suit (top left), card name, effect
description, and a class identifier (Basic, Spell, Equipment-Weapon,
Equipment-Armor, Equipment-Mount). Weapons also show Attack Range.

### Basic cards

**Attack.** Action window: Play Phase. Target: another player within your
Attack Range. Effect: inflicts 1 damage on the target. Notes: every player
starts with Attack Range 1; Attack may be used only once per Play Phase; Fire
Attack inflicts fire damage and Thunder Attack inflicts thunder
damage. In a Duel, each Attack played skips target selection and settlement,
since none of them function as regular Attacks.

**Attack Trigger order.** Here is the Attack usage resolves through ten checkpoints in fixed order: 
Phase 1: Targeting
(1) When using Attack: The user declares the card, selects initial target(s), and pays any required costs (e.g., discarding cards, losing HP, etc.). 
(2) When designating a target: The user triggers skills that modify or add targets (e.g., Taishi Ci's Tianyi). 
(3) When becoming a target: The target triggers reactive skills to redirect or counter the Attack (e.g., Da Qiao's Liuli / 流离). Note: If the target changes here, the timing loops back to this step for the new target. 
(4) After designating a target: The user triggers on-hit effects or locks down the target (e.g., Ma Chao's Tieji / 铁骑, weapons like Yin-Yang Swords). Note: General skills take priority over equipment effects. 
(5) After becoming a target: The target triggers post-lock skills, and armor checks happen here (e.g., Nio Shield, Rattan Armor).
Phase 2: Resolution & Damage
(6) Before the Attack takes effect: Effects that occur right before the target is asked to respond (e.g., skills that restrict card usage). 
(7) Target Response: The target decides whether to play a Dodge. If Dodged: The Dodge resolves, the Attack is canceled, and the sequence jumps straight to Step 10. If not Dodged: The Attack officially takes effect; proceed to Step 8.
(8) When dealing damage: Damage modifiers are calculated here (e.g., Xu Chu's Luoyi / 裸衣, Guding Blade / 古锭刀, Wine / 酒, or elemental bonuses/penalties). Kirin Bow also resolves at this step: the attacker may discard a mount from the target before HP deduction, Dying resolution, and on-damage retaliation, and before Pan Feng's Axe of Insanity.
(9) After dealing damage: HP is deducted, near-death (Dying / 濒死) states are resolved, and on-damage retaliation skills trigger (e.g., Xiahou Dun's Ganglie / 刚烈, Guo Jia's Yiji / 遗计).
(10) After the Attack finishes resolving: The card enters the discard pile, and end-of-action effects trigger (e.g., Rock Cleaving Axe / 贯石斧 forced hit).


**Dodge.** Action window: when an incoming Attack begins its settlement.
Target: the incoming Attack. Effect: nullifies that Attack. Note: typically
used or played only outside the holder's turn.

**Peach.** Action window: during the Play Phase or when a player is in the
Dying State. Target: yourself during the Play Phase, or a dying player as
needed. Effect: the target recovers 1 HP. Notes: a player at full HP cannot
use Peach on themselves during the Play Phase; rescuing a dying player takes
as many Peach as needed to bring them back to at least 1 HP (a player at 2 HP
struck for 3 needs 2 Peach: 2 - 3 + 2 = 1).

**Wine.** Action window: during the Play Phase or when the holder is in a
Dying State. Target: the holder, during the Play Phase or upon entering the
Dying State. Effect: +1 damage on your next Attack this turn; the holder
recovers 1 HP when used in the Dying State.

### Spell cards

One-shot effects, each marked with a Spell identifier. Two kinds:

- **Regular Spells** take effect immediately.
- **Delayed Spells** carry an hourglass mark and do not take effect
  immediately; they enter the judgement zone and resolve at a specific phase.

A Spell card shows: values and suit, effect description, class
identifier, and the Spell name.

### Equipment cards

Equipment goes into the Equipment Zone. Unlike Basic and Spell cards,
equipment is not discarded after use; it keeps a lasting effect while it
remains equipped.

**Weapons.** Marked "Equipment - Weapon". A weapon sets your Attack Range to
its listed range and may add effects. You may hold only one weapon at a tim. A weapon card shows: values
and suit, weapon name, Attack Range, class identifier, effect description.

**Armor.** Marked "Equipment - Armor". Armor boosts defense passively. You may
hold only one armor at a time. 

**Mounts.** Marked "Equipment - Mount". Mounts modify distance. All -1 mounts
share one effect (your distance to others shrinks; offense) regardless of
name, and all +1 mounts share one effect (others' distance to you grows;
defense) regardless of name. Example: with a +1 mount, attackers at base
distance 1, 2, 3 sit at modified distance 2, 3, 4 from you, while your own
outgoing distances stay unchanged; with a -1 mount, your outgoing distances
shrink (minimum 1) while incoming distances stay unchanged. You may hold one
+1 and one -1 mount, never two of the same kind.

## Skill Kinds

- **Passive skills:** permanently active, or mandatory when their condition is
  met. Skills marked "Passive" must be activated; the player has no choice.
- **Monarch skills:** function only while the general's owner is the Monarch.
  Helpers are asked starting with the player next to the Monarch, in turn
  order. A Wei helper may use Eight Trigrams Formation to play a Dodge for
  Cao Cao through Entourage. A Shu helper equipped with Serpent Spear may
  discard 2 hand cards to play an Attack for Liu Bei through Influencing.

## Judgement

Reveal the top card of the deck. Its suit, rank, and name decide the outcome
per the judging card or skill. The revealed card is the Judgement Card; it
goes to the discard pile after resolution unless stated otherwise.

The revealed card is called "the Judgement Card you triggered" or "your
Judgement Card." You neither own it nor lose it; it is not part of your hand
or any zone.

## Damage

**Source of damage.** When a card says Player A inflicts damage on Player B,
Player A is the Source of the Damage. In general, the source is the player
using the card. Delayed Spell cards are the exception; their damage
has no player source. The source of damage must be a player, never the card
itself.

**Damage versus HP deduction.** Both reduce HP, but HP deduction has no source
and therefore does not trigger skills or effects that activate on receiving
damage.

**Damage Trigger order.** the Damage Resolution Sequence is a sub-process that happens between Step 8 and Step 9 of the Attack timing. Whenever any card or skill deals damage, it resolves through 7 strict checkpoints:

1. Preventing Damage: Skills or effects that completely cancel or redirect damage before it is calculated (e.g., Silver Lion / 白银狮子 capping damage, or damage prevention skills). If prevented, the damage sequence ends immediately.
2. When Dealing Damage, Source: The damage source modifies the damage value or triggers pre-hit effects (e.g., Xu Chu's Luoyi / 裸衣, Guding Blade / 古锭刀, Wine / 酒). Kirin Bow resolves here, before HP deduction, Dying resolution, and on-damage retaliation, and before Pan Feng's Axe of Insanity.
3. When Taking Damage, Target: The target modifies the incoming damage (e.g., Rattan Armor / 藤甲 adding +1 fire damage, or damage-reduction skills). Note on Chained Targets (连环): If the target is chained and takes elemental damage (Fire/Thunder), the game records the remaining targets in the chain here to resolve sequentially after this damage finishes.
4. HP Deduction: The final calculated damage is subtracted from the target's HP. Note: No skills can trigger during the exact moment HP drops unless explicitly stated as "When HP changes". 
5. Dying Resolution: If the target's HP drops to 0 or lower, the game pauses the damage sequence and enters the Dying loop.
	• Players take turns (starting from the current turn player, moving counter-clockwise) deciding whether to use Peach or Wine (self-only).
	• If the target survives (HP ≥ 1), return to Step 6. If not, resolve Death and skip Steps 6 and 7.
6. After Dealing Damage, Source: The damage source triggers post-damage effects (e.g., Zhang Liao/Cao Pi-style post-hit triggers, or Pan Feng's Axe of Insanity). Kirin Bow has already resolved at Step 2.
7. After Taking Damage, Target: 1. The target triggers classic retaliation and card-draw skills (e.g., Guo Jia's Yiji / 遗计, Cao Cao's Jianxiong / 奸雄, Xiahou Dun's Ganglie / 刚烈, Sima Yi's Fankui / 反馈).

**Dying settles first.** If a player faces imminent defeat from damage taken,
the Dying event is settled before the Damage event finishes. Example: Xiahou
Dun at 1 HP takes damage. All players first decide whether to rescue him with
Peach. Only if he is rescued does his Staunchness skill get a chance to
activate. Engine implication: on-damage triggers wait until dying resolution
completes.

A dying player is rescued by Peach (or Wine) played by anyone, in turn order
starting from the current player. Unrescued means eliminated: reveal identity,
discard hand, equipment, and judgement zone.

## Defeat Rewards and Game End

- Anyone who eliminates a Rebel draws 3 cards.
- A Monarch who eliminates a minister discards all cards in hand and equipment zone.
- The game ends the moment a win condition is met. Monarch eliminated: if only
  the Turncoat and the Monarch remained, the Turncoat wins; otherwise the Rebels win. All
  Rebels and Turncoat eliminated: the Monarch and ministers win.

## Reactions and Settlement

One event can be a reaction to another: Dodge counters Attack, Negation
counters Spells. Reactions are offered starting from the current player
and proceeding counterclockwise. If a player chooses not to react when given
the chance, they forfeit the right to react during that settlement.

"Settlement" is the process deciding whether a card or skill takes effect.
Players may react before settlement; unless effectively countered, the card or
skill resolves normally. Negation itself can be answered with another
Negation, and it may be played outside your turn. On a multi-target Spell,
a player holding Negation may choose "Skip Negation for [Spell name]" to
skip Negation prompts for other players. The skip stays in force for later
targets of that Spell, and the player is prompted again when the effect is
about to reach them, before their own response.

## The Ultimate Principle

When card text contradicts the game rules, the card text takes precedence.
Conflicts between cards resolve by priority, highest first:

1. General Skills
2. Game Card Effects
3. Basic Game Rules

Example: Zhang Fei's Battle Cry removes the basic rule limiting Attack to
once per Play Phase. The skill wins.

## Appendix: Terminology

Terms used across card and skill text. Several carry engine implications, so
implement them as defined here.

- **Obtain a card from someone's Playing Area.** From the hand, you receive a
  random card. From the Equipment or Judgement Zone, you pick the card.
- **Lose a card.** A card leaving your hand or Equipment Zone counts as lost
  by you.
- **Use/Play X as Y.** Temporarily converts a card's properties; the card
  reverts to its original properties after settlement. Cards converted
  together as one have no suit unless they all share the same suit. A
  converted card cannot be converted again until the settlement cycle ends.
  Exception confirmed by Jason: Zhao Yun with Serpent Spear equipped may
  discard two hand cards as an Attack and then convert that Attack to a
  Dodge through Braveheart. Braveheart itself is hand-only.
- **Exhibit.** Show the named card to all players, then put it back.
- **Reveal.** Show the named card to all players; it stays displayed until
  the settlement ends.
- **Ignore.** You are not affected.
- **One Injury.** A single damage event counts as one injury no matter how
  much damage it inflicts.
- **1 Damage.** The amount of damage from one damage event. One injury can
  inflict multiple points of damage, and a skill triggering on "1 Damage"
  can trigger once per point within a single event.
- **Regarded as.** Treat an event as having occurred, or read a card's
  properties differently while a condition holds. This is not a true
  conversion: the underlying properties do not change.
- **Next Player.** The player to your right.
- **Transferring.** Ownership changes hands by giving, passing, or
  surrendering a card face down, or face up when its properties matter.
- **Substitution.** Swap the targeted card for a different one; the replaced
  card goes to the Discard Pile.
- **Shift.** Change the target of a card or the recipient of an effect.

## Scoring

Each completed game scores points for the human player. Points add up
across games in Stats. AI Takeover games score the same way.

- Winning the game: +20 points.
- Winning as Turncoat: +10 bonus points.
- Winning streak bonus: +3 points per win in the current streak
  beyond the first, counting this win. The bonus is the streak
  minus 1, times 3. A streak of 1 gives no bonus, a streak of 2
  gives +3, and a winning streak of 4 gives +9 bonus points.
- Losing the game: -10 points.
- Eliminating another player: +5 points.
- Eliminating another player while at 1 HP: +2 bonus points.
- First elimination of the game: +3 points.
- Final blow: +3 points for landing the game-ending elimination,
  such as a Rebel killing the Monarch or killing the last Rebel
  or Turncoat. The Turncoat does not earn this bonus.
- Monarch and Minister eliminating each other: -10 points each
  time, whether you are the Monarch eliminating a Minister or a
  Minister eliminating the Monarch. This scoring penalty is
  separate from the in-game penalty when the Monarch eliminates
  a Minister.
- Being eliminated: -5 points.
- Damage caused by you: +1 point per point of damage.
- Losing HP: -1 point per HP lost.
- Recovering HP: +1 point per HP recovered.
- Save someone from dying: +2 points. Saving the Monarch from dying
  gives +4 points in total.
- Every turn stayed alive: +1 point per turn you take, up to +10
  points.
- Negating a Spell aimed at you or an ally: +1 point, up to +10
  points per game. An ally shares your true faction. The Monarch and
  Ministers are allies, Rebels are allies, and the Turncoat counts
  only himself. A Negation that restores your Spell counts when the
  Spell targeted you or an ally.
- Dodging an Attack: +1 point, up to +10 points per game. A
  successful Eight Trigrams Formation judgement counts as dodging.`;
