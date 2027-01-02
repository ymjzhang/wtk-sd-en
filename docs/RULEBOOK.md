# Sanguosha English Rules Reference

Paraphrased from the WTK Standard Edition rulebook (`reference/instruction1.pdf`)
and the printed rulebook's card pages (photographed pp. 9-12).
Written in our own words for use as build reference. Terminology follows the
English edition: Attack, Dodge, Peach, Wine, Duel, Negation, Spell,
Delayed Spell, Judgement.

Naming in this build: Basic is the non-expansion game. The Strategem of
Warfare Expansion is the optional expansion. Standard is the role
version (Monarch, Minister, Rebel, Turncoat), as opposed to Kingdom
Wars. Standard Edition below names the physical box and its rulebook.

## Components

Basic is the non-expansion game. Standard is the role version, as
opposed to Kingdom Wars. The Standard Edition box, the physical
edition behind the Basic game, holds 159 cards:

- Identity cards x10: Monarch x1, Minister x3, Rebel x4, Turncoat x2
- General cards x30
- Health Point cards x11
- Game cards x104, plus EX game cards x4

## Setup

**Identities.** Deal one identity per player from this table:

| Players | Monarch | minister | Rebel | Turncoat |
|---------|------|----------|-------|-----|
| 5 | 1 | 1 | 2 | 1 |
| 6 | 1 | 1 | 3 | 1 |
| 7 | 1 | 2 | 3 | 1 |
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
Step 3 names the Monarch general and how many seats away the Monarch sits.

**Self Select.** During general selection, the human may press Self
Select beside Confirm and pick any general from the full pool for the
current game, Basic or Strategem of Warfare Expansion, dealt or
undealt. The bots draft or redraft the remaining generals, so no
general appears twice. A non-Monarch human cannot take the Monarch
general; that tile is grayed out in the picker.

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

**Game Log.** Every phase logs an entry, Preparation, Judgement, Draw,
Play, Discard, Final, and End Turn. Log entries are numbered in order.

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
4. HP Deduction: The final calculated damage is subtracted from the target's HP. Note: No skills can trigger during the exact moment HP drops unless explicitly stated as "When HP changes". A damage trigger that reads HP currently missing uses the missing HP at this deduction, before checkpoint 5 rescue healing. 
5. Dying Resolution: If the target's HP drops to 0 or lower, the game pauses the damage sequence and enters the Dying loop.
	• Players take turns (starting from the current turn player, moving counter-clockwise) deciding whether to use Peach or Wine (self-only).
	• If the target survives (HP ≥ 1), return to Step 6. If not, resolve Death, then Step 6 still resolves for the source and Step 7 is skipped because the target is dead. Jason ruling Dec 29, 2026: source after-damage triggers fire even when the target dies, unless the game has ended.
6. After Dealing Damage, Source: The damage source triggers post-damage effects (e.g., Zhang Liao/Cao Pi-style post-hit triggers, or Pan Feng's Axe of Insanity). Kirin Bow has already resolved at Step 2.
7. After Taking Damage, Target: The target triggers classic retaliation and card-draw skills (e.g., Guo Jia's Yiji / 遗计, Cao Cao's Jianxiong / 奸雄, Xiahou Dun's Ganglie / 刚烈, Sima Yi's Fankui / 反馈).

When several skills resolve at the same checkpoint, they resolve in seating order from the current turn player, counterclockwise, by skill owner seat. Checkpoint 6 always resolves before checkpoint 7. Example: Fearsome Blade at checkpoint 6 cannot Points Duel a 0-hand Cao Cao, because Treachery taking the Attack card is checkpoint 7 and happens after.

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

## Strategem of Warfare Expansion

The Strategem of Warfare Expansion is optional. Its toggle defaults to
off and the choice is remembered between sessions. With the expansion
on, the deck holds 160 cards (108 Basic plus 52 expansion) and the
general pool holds 61 generals (30 Basic plus 31 expansion; Zuo Ci is
ignored).
Yan Liang & Wen Chou displays as Hu Lang Twin and Zhang Zhao & Zhang Hong
displays as Shuang Zhang. Yu Ji is excluded from the bot pool. Wolong Zhuge
and Zhuge Liang may both be in the same game. Dong Zhuo has 8 HP, and 9 HP
as Monarch. Stats are flagged Basic against Strategem of Warfare
Expansion, with combined totals.

**Monarch draft.** With the expansion on, the Monarch drafts from 3 random
generals with a Monarch skill plus 2 random disjoint generals. Unpicked
generals return to the pool for the other players.

**Elemental damage and chain.** Fire Attack and Flame Tactic deal fire
damage. Thunder Attack and Lightning deal thunder damage. Chained status is
one global shared state: when a chained player takes elemental damage,
every chained player takes elemental damage of that type, resolving in
downstream seating order from the first target. The amount grows by each
target's own modifiers as it spreads. Example: A with Rattan Armor takes a
Wine-buffed Fire Attack for 3 damage. B, chained with Rattan Armor, takes
4. C, downstream, takes 4. After the spread finishes, chained status
clears from every player who took the fire or thunder damage. Iron Chains
links or unlinks up to two players,
including the caster, resolving counterclockwise from the initiator.
Reforge is exclusive with chaining: discard Iron Chains and draw a card
instead. Rattan Armor blocks ordinary Attacks, Barbarian Invasion, and
Raining Arrows, and adds 1 to fire damage taken. Silver Lion Helmet caps
damage taken at 1 and heals 1 HP when it leaves the equipment zone.

**Flame Tactic and Rosy Cheeks.** Suits read at their effective value on
both sides. Xiao Qiao spades count as hearts, so a spade she reveals counts
as heart and the caster must discard a heart to deal damage. Xiao Qiao
casting cannot match a spade reveal, because her own spades are hearts and
she holds no true spade to discard.

**Total substitution.** Heavenly Scent and Da Qiao Deflection substitute
the target entirely. Resolution then runs between the source and the
substitute. Captivating is a card conversion and never substitutes anyone.

**Heavenly Scent.** The new player replaces Xiao Qiao entirely. Source,
amount, and element carry over, and source and target after-damage
triggers key on the substitute: Fearsome Blade Points Duels the
substitute, and Axe of Insanity moves the substitute equipment. Rattan
Armor at the new target adds fire damage, and a chained new target
triggers conduction and then unchains. Xiao Qiao chained stays chained
and starts no conduction from herself, and her own Rattan Armor adds
nothing before the transfer. The new target draws after all damage and dying settlement
finish, for the HP missing at HP deduction before rescue healing.

**Deflection.** The substitute replaces Da Qiao entirely. Relish, Guding
Blade hand count, Fearsome Archer, Horse Archery, Cavalry, Yin-Yang
Swords, armor, Dodge, Kirin Bow, damage, after-damage triggers, and Green
Dragon Blade follow-ups all resolve between the attacker and the
substitute.

**Discard costs.** Discard costs lay face up on the public table, hold
readable, then sweep to the discard pile. Equilibrium, Serpent Spear,
Staunchness, Rock Cleaving Axe, Yin-Yang Swords, and Divine Wisdom follow
the same rule as every other discard cost.

**Negation window and Points Duel picker.** The Negation window is
silent: the border stays on the effect target and bots give no seat by
seat beats. In a Points Duel the second picker gets the border and
thinking text before the reveal, hand hidden.

**Second Wind timing.** Losing the last hand card draws at once, before
the played card effect resolves. Lu Xun playing Something from Nothing as
his last hand card draws for Second Wind, then draws two for the Spell,
and ends with three cards. Points Duel picks do not: the picked card counts as in hand until
settlement ends, and loss triggers fire after it is discarded.

**Association and Second Wind.** Exchanging hands makes Lu Xun lose his
whole hand, so Second Wind draws before he receives the other hand.
Lu Su cost X comes from hand counts before that draw. An empty Lu Xun
hand loses nothing and draws nothing.

**Optional skill prompts.** An optional skill followed by a selection
uses one prompt: select, Confirm, or Decline. Flame Tactic cost and
Green Dragon Blade follow this shape. Preparation skills with no
selection keep Yes and No at turn start.

**Bewilder Reforge.** An undoubted Bewilder declared as Iron Chains with
no targets reforges face down. The physical card identity stays hidden in
the log and in the discard pile.

**Influencing in Total Chaos.** Influencing is an optional skill button.
Liu Bei may click it to ask Shu players, and forgetting it plays exactly
like any other player. It never fires on its own.

**Wine.** One Wine per Play Phase. In the Play Phase it adds 1 damage to
the next Attack that turn. In the Dying State Wine heals only the player
who plays it. Wine is not a Peach.

**Delayed Spells.** Lightning always resolves first in the Judgement Phase.
Other delayed Spells resolve last placed first, in stack order. Starvation
sits in another player's judgement zone within distance 1; unless the
judgement card is a club, that player skips the Draw Phase.

**Flipped generals.** A flipped player stays targetable, keeps skills, and
may be rescued with Peach. Only the flipped player's own turn is skipped:
on that turn the general flips face up, the whole turn is skipped, and
delayed Spells in the judgement zone do not resolve until the Judgement
Phase of the following turn.

**Points Duel.** Both players pick a hand card and reveal at the same time.
The higher rank wins; Ace is 1 and King is 13. A tie means the initiator
does not win. A player with no hand card cannot be the target. Both cards
are discarded after, except that Sun Ce obtains both cards when he wins or
draws. Each picked card counts as still in hand until settlement ends.
Loss triggers such as Second Wind and Farmsteading fire once after the
card is discarded or obtained by Sun Ce, never at the pick.

**Farmsteading.** Deng Ai judges once per loss event outside his turn.
One operation that takes several hand or equipment cards is one event,
judged after that operation completes and the cards have fully left
their zones. Separate later losses judge again.

**Godspeed and armor.** The Godspeed Attack is colorless. Rattan Armor
blocks it unless Feathered Fan converts it to a Fire Attack or Blue
Steel Sword ignores the armor. Nio Shield does not block it. Feathered
Fan prompts on Godspeed like every other Attack use.

**Braveheart and Serpent Spear.** Zhao Yun may convert a Fire Attack or
Thunder Attack in hand to a Dodge through Braveheart. When a Serpent
Spear Attack is taken by Treachery or answered through Horse Archery,
both cost cards transfer.

**Iron Curtain.** The physical card suit decides. A black card declared
as a Spell through Bewilder, or a black Farmland marker used as Steal
through Raid, cannot target Jia Xu.

**Empty Fortress Stratagem.** It blocks Attack and Duel targeting only.
Damage skills that read Attack range, such as Dian Wei Assault and
Tiger against Wolf, still reach an empty-handed Zhuge Liang.

**Sky Piercing Halberd.** The Attack must be the sole hand card. An
equipment card converted to Attack never counts.

**Death skills.** Successor and Break Captivity do not fire when the
death ends the game. A Monarch who kills a Minister still discards
under the penalty, and refill skills trigger on those losses.

**Association.** Lu Su must pay the full difference. A pair he cannot
pay for cannot be chosen, and the attempt does not spend the skill.

**Axe of Insanity.** Axe of Insanity deals no additional damage. After
Pan Feng's Attack damages another player, he may move one equipment card
from that player's equipment zone to the discard pile or his own
equipment zone.

**Legacy and Banishment.** Legacy and Banishment are checkpoint 7
triggers. Dying settles at checkpoint 5 first, so Guo Jia and Cao Pi act
only after rescue above 0 HP. Banishment X is Cao Pi missing HP at
checkpoint 4 deduction, before rescue healing, so rescue Peaches do not
shrink X. Guo Jia is never dying while Legacy is
mid-resolution. Cao Pi cannot Banish himself. A flipped general stays
flipped independently if Cao Pi later dies. Declining Legacy after the
two deck cards are revealed returns both to the deck top in their
original order.

**Silver Lion Helmet and Daredevil.** Losing either while dying queues
its heal or draw. It fires only if the owner is rescued back above
0 HP, in the order the equipment was lost. Death discards the queue.

**Dead sources and new declarations.** Chain damage and area effects
continue after their source dies. A choice skill fizzles when its owner
is dead before its trigger checkpoint, so dead Pan Feng makes no Axe of
Insanity choice and dead Zhu Rong starts no Fearsome Blade Points Duel.
Benefits for a dead source fizzle. An automatic effect already triggered
completes. A new Attack declaration rechecks legality:
Green Dragon Blade cannot follow up on a Zhuge Liang left empty-handed
by his Dodge. Effects already declared resolve as locked.

**Flexibility moves.** Zhang He moves a field card only into an
empty slot. Equipment needs the matching slot empty, and a delayed
Spell cannot land where the same delayed Spell already sits.

**Inspiring.** Zhou Tai may target himself at the end of his own
Final Phase when his hand is empty.

**Undying.** The dying rescue round runs first. Zhou Tai may drink
Wine, receive a Peach, or be rescued by a conversion before any Scar
is placed. Only if he is still dying after the round does Undying
place the top deck card as a Scar and restore him to 1 HP, unless
the new Scar duplicates the rank of an existing Scar, in which case
he dies. A rescue spend too small to raise him above 0 HP does not
change the Undying result.

**Stargazing.** A short deck reshuffles the discard pile in before
any card is revealed, so the full X cards are seen and arranged.

**Hegemony.** Once per turn means once per Wu player in that
player own Play Phase. Sun Ce declining consumes nothing: that
player may offer again later in the same Play Phase and again
next turn. The offer is spent only when a duel happens.

**Markers.** Scar and Farmland markers sit face up on the general as
Scar x[count] and Farm x[count] chips. The general detail popup shows the
marker card identities. Markers are immune to steal and discard unless a
skill says otherwise. Zhou Tai's hand limit equals his Scar count while he
has Scars.

**Equipment.** Guding Blade has range 2 and deals 1 extra Attack damage to
targets holding no hand cards. Feathered Fan has range 4; its holder may
optionally play any Attack as a Fire Attack. Hua Liu
is a +1 mount.

## Scoring

Each completed game scores points for the human player. Points add up
across games in Stats. AI Takeover games score the same way.

- Winning the game: +20 points.
- Winning as Turncoat: bonus points by player count, +5 in a
  5-player game, +10 in 6-player, +15 in 7-player, and +20 in
  8-player. This replaces the old flat +10 bonus.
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
  successful Eight Trigrams Formation judgement counts as dodging.

**Stats.** The Stats screen opens on All games, with Five, Six, Seven,
and Eight-Player tabs beside it. The points chart covers all games,
one line per mode, and toggles between Per game and Cumulative.
Recent form shows the last 40 games. The win-rate chart shows the
last 20 points on a percent axis. A roles matrix breaks each mode
down by Monarch, Minister, Rebel, and Turncoat.
