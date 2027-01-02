# Mechanics questions for Jason

Each item states the ambiguity, the resolution now in the engine, and what
to confirm against the physical edition. Rulebook first, then noname
behavior, then the simplest reading of Jason's edited text.

## Setup and winning

1. Monarch health bonus. Resolution: Monarch gains +1 max HP in both
   5-player and 8-player games at the time, per the build task. Modes
   now run 5 to 8 players. The rulebook text
   supports this, since the bonus only disappears below 5 players. An older
   UI note said the bonus applies only above 5 players. Confirm the 5-player
   bonus stays.
   Jason: yes, this is correct. >=5 means a bonus health to Monarch. 
2. Draft pool. Resolution: only the chosen general leaves the pool. Unpicked
   generals return, so the same general can appear in a later player's
   options. Draft order runs counterclockwise from the Monarch. Confirm
   unpicked generals return rather than being set aside for the whole draft.
   Jason: Only unpicked generals by the Monarch returns. The rest of players pick generals all at once, so no two non-monarch players may see the same general. 
3. Monarch dies with a Minister and the Turncoat alive, and no Rebels left.
   Resolution: Rebels win, following the rulebook sentence literally. The
   Turncoat wins only when the Monarch dies with just the two of them left.
   Confirm this edge case.
   Jason: yes, this is correct. 
4. Death rewards. Resolution: anyone who eliminates a Rebel draws 3 cards,
   including a Rebel or the Turncoat. A Monarch who eliminates a Minister
   discards hand and equipment, and the judgement zone stays. Win checks run
   before rewards, so no reward draw happens after the game ends. Huang Gai
   eliminating himself through Self Sacrifice earns no reward. Confirm.
   Jason: Correct and confirm. 

## Negation and delayed spells

5. Negation timing on multi-target Spells. Resolution: the window opens per
   target as that target resolves, in turn order, and each Negation restarts
   the reaction order from the current player. A full HP target of Peach
   Garden still gets a Negation window. Confirm sequential windows rather
   than one window for all targets before resolution.
   Jason: Confirm sequential windows. From a UX perspective, if a player does not have Negation, automatically skip the prompting. If a player has a Negation, and the current spell is multi-target (e.g., Raining Arrows, Bumper Harvest, etc.), allow a third button that says "Skip Round". When the user click on Skip Round, the user does not get prompted for everybody, and only get prompted when the effect is about to take place for self. For instance, when Player A plays Raining Arrows and I have a Negation, Negation window kicks in right before Player B's turn to respond. Negation window starts with Player A and sequentially goes to me. If I click Skip Round, I will not get Negation prompts for all other players unless Raining Arrow is about to take effect on myself. When it's my turn to respond to Raining Arrow, I'd get Negation window first, then the window to play a Dodge. 
6. Delayed Spell Negation. Resolution: no window when Lightning or Acedia is
   placed. The window opens in the Judgement phase. Negated Lightning passes
   to the next player with no judgement. Negated Acedia is discarded.
   Confirm.
   Jason: correct and confirm. 
7. Lightning passing. Resolution: Lightning passes to the next living player
   who does not already have Lightning in the judgement zone. If every other
   living player has one, Lightning is discarded. Confirm the skip rule.
   Jason: correct and confirm. 
8. Bumper Harvest. Resolution: reveal one card per living player at cast
   time. A negated player skips picking. Leftover revealed cards are
   discarded. Confirm.
   Jason: Correct and confirm. 

## Attack, Duel, and weapons

9. Borrowed Sword victim. Resolution: the victim cannot be the caster or
   the weapon holder. The holder may refuse even while holding an Attack.
   Weapon effects on the forced Attack apply. Liu Bei as holder can ask Shu
   players for the Attack through Influencing. Confirm the victim limits.
   Jason: The victim can be the caster. I can play Borrowed Sword on Player B and ask B to Attack myself as well so long I am in B's range. Correct that Liu Bei can ask Shu players for the Attack. 
10. Deflection order. Resolution: Da Qiao redirects before Yin-Yang Swords,
    Cavalry, and Dodge. The cost card may come from hand or equipment. The
    new target must sit inside Da Qiao's Attack Range and cannot be the
    attacker. She may deflect a Green Dragon Blade follow-up Attack again.
    Confirm cost zones and order.
    Jason: Da Qiao redirects before Yin-Yang Swords, Cavalry, and Dodge. Da Qiao's redirect kicks in before Attack resolution starts. The card may come from hand or equipment zone. I modified her general skill description to make this more clear: "**Deflection:** When targeted by an Attack, she can discard a card (hand or equipment zone) to redirect that Attack to another player in her attack range. Cannot pick the source of the Attack." Please help me edit and udpate her general description. When she redirects the Attack, the target of Attack is redirected. The Green Dragon Blade follow-up Attacks no longer target Da Qiao but target whoever Da Qiao redirected to. For instance, Player A equiped Green Dragon Blade and attacks Da Qiao. Da Qiao redirects to Player B; now, Player A's target is entirely changed to Player B, and all follow-up Attacks or damage resolution routes between Player A and Player B. 
11. Yin-Yang Swords and Cavalry order. Resolution: Yin-Yang Swords resolves
    on targeting, before Dodge. The target chooses discard or attacker draw.
    Cavalry judgement comes after Deflection and before Dodge. Confirm.
    Jason: Resolution order: Deflection, Cavalry, Yin-Yang Swards, then Dodge. This makes me realize that the rule book skipped out Attack resolution order. Here is the Attack usage resolves through five checkpoints in fixed order: (1) When using Attack: The user declares the card, selects initial target(s), and pays any required costs (e.g., discarding cards, losing HP, etc.). (2) When designating a target: The user triggers skills that modify or add targets (e.g., Taishi Ci's Tianyi). (3) When becoming a target: The target triggers reactive skills to redirect or counter the Strike (e.g., Da Qiao's Liuli / 流离). Note: If the target changes here, the timing loops back to this step for the new target. (4) After designating a target: The user triggers on-hit effects or locks down the target (e.g., Ma Chao's Tieji / 铁骑, weapons like Yin-Yang Swards). Note: General skills take priority over equipment effects. (5) After becoming a target: The target triggers post-lock skills, and armor checks happen here (e.g., Nio Shield, Ratton Armor).
12. Frost Sword. Resolution: the attacker may cancel damage even when the
    target holds only 1 card in total, discarding that 1 card. Cards may
    come from hand, equipment, or judgement zone. Confirm the 1-card case.
    Jason: Correct and confirm. 
13. Rock Cleaving Axe cost. Resolution: the 2 discarded cards may come from
    hand or equipment, including the Axe itself. Confirm.
    Jason: The discard cannot be the Axe itself. Add "(hand or equipment zone)" text after "you may discard 2 cards" in the Rock Cleaving Axe card description. 
14. Serpent Spear conversion. Resolution: 2 hand cards count as an Attack in
    the Play phase, in a Duel, and against Barbarian Invasion. The converted
    Attack counts as red or black only when both cards share that color, so
    Nio Shield and Triumphant read it that way. Confirm.
    Jason: correct and confirm. When the 2 hand cards are mixed color, the Attack is considered no color. 
15. Sky Piercing Halberd. Resolution: targets resolve in the order chosen.
    If Cao Cao takes the Attack card through Treachery, later targets still
    face the Attack, and the card is not discarded a second time. Confirm.
    Jason: Target should resolve in seating order, CCW from the source. It is correct that if Cao Cao takes the Attack card through Treachery, later targets still face the Attack, and the card is not discarded a second time. here is another edge case for you to build into the design: If Cao Cao took the Attack already, other heros whose skill can pick up the source card no longer activates because the source card is gone. 
16. Attack limit. Resolution: Green Dragon Blade, Borrowed Sword, Duel, and
    Barbarian Invasion Attacks do not count toward the once per Play phase
    limit. Lv Meng's Composure breaks if he plays an Attack in a Duel during
    his own turn, and stays intact when he answers Barbarian Invasion on
    another player's turn. Confirm.
    Jason: Correct and confirm. 

## Damage, dying, and on-damage skills

17. Per point or per event. Resolution: Guo Jia's Legacy triggers once per
    point of damage. Treachery, Retaliation, Staunchness, and Triumphant
    trigger once per damage event. Confirm.
    Jason: correct and confirm. 
18. Treachery cause card. Resolution: Cao Cao may take the Duel card, the
    Barbarian Invasion or Raining Arrows card, the Borrowed Sword Attack
    card, the Lightning card, or both Serpent Spear cards. Lust and skill
    damage have no cause card. Confirm the Duel and Lightning cases.
    Jason: correct and confirm. 
19. Dying rescue order. Resolution: rescuers are asked in turn order from
    the current player. Each rescuer may play several Peach cards on their
    turn to ask. Declining forfeits that rescuer for this Dying State, with
    no second pass. Confirm.
    Jason: In turn order from the dying player. No second pass. Correct and confirm.
    Jason later reversed this: the rulebook is correct, ignore the Q19
    answer. Dying rescue starts from the current turn player. Implemented
    in v1.2.
20. First Aid and Deliverance. Resolution: Hua Tuo converts red cards to
    Peach only outside his own turn, so he cannot convert while dying from
    Lightning on his own turn. Deliverance adds 1 HP only when another Wu
    player uses a Peach card or a First Aid conversion on Sun Quan, not for
    Peach Garden, Prodigal Healer, or Betrothment. The extra HP can raise
    Sun Quan above the amount needed to survive. Confirm.
    Jason: Correct and confirm. Hua Tuo can use red-suited hand or equipment zon cards. 

## General skills

21. Benevolence heal. Resolution: the heal triggers once per Play phase
    when Liu Bei has given away 2 or more cards in total that phase, even
    across several gifts. Confirm against the per-gift reading.
    Jason: correct and confirm. Liu Bei can perform several gifts but the healing is triggered once per Play Phase. 
22. Entourage and Influencing order. Resolution: the Monarch is asked first
    whether to call for help. Helpers answer in turn order from the current
    player, before the Monarch spends a personal card. Helpers must play a
    hand card, so Eight Trigrams Formation cannot answer for Cao Cao.
    Confirm.
    Jason: Entourage and Influencing are triggered by the Monarch, so the player next to Monarch is asked first and then in turn order. When no one answers, the Monarch can then spend a personal card. If the helper has Eight Trigrams Formation equipped, the helper can use Eight Trigrams Formation for Cao Cao because Eight Trigrams Formation says: "When you need to use or play a Dodge..." 
23. Assault and Bared Bodied. Resolution: Zhang Liao takes from up to two
    different players, hand cards only. Xu Chu's +1 damage applies to Attack
    and Duel damage only while he is the damage source on his own turn, so a
    Borrowed Sword Attack by Xu Chu on another player's turn deals 1.
    Confirm.
    Jason: correct and confirm. 
24. Dauntless. Resolution: Yue Jin acts after the Final phase of another
    player's turn. The target is any other living player, and the target
    chooses which equipment card to discard. No equipment means 1 damage.
    Confirm target limits.
    Jason: Yue Jin's skill acts after Discard Phase and during Final Phase. I changed the General descritpion to "At the Final Phase of another player's turn..." Help me update it. Yue Jin chooses which equipment card to discard. No equipment means 1 damage. When multiple skills can be trigger at the Final Phase, the order is by seating order. For instance, after Diao Chan discards and enters Final Phase, Beauty Outshining the Moon activates first because it's her own skill, then Yue Jin's skill can trigger. 
25. Sowing Distrust. Resolution: the target chooses a suit, then takes a
    random card from Zhou Yu's hand and keeps it either way. A suit mismatch
    deals 1 damage with Zhou Yu as source, after the card transfer. Confirm.
    Jason: correct and confirm. The suit choice is broadcasted publicly. After the target takes a card from Zhou Yu's hand, this card is displayed publicly so everyone knows what it is. 
26. Lust. Resolution: both duelists must be male and targetable by Duel, so
    an empty-hand Zhuge Liang cannot be chosen. Diao Chan picks who plays
    Attack first. Negation cannot cancel the Duel. Confirm.
    Jason: correct and confirm. From an UX perspective, rather than a separate prompt asking Diao Chen who to play attack first, let the order of selection determine it. The first male target is considered the initiator of Duel, which means the second male target needs to play Attack first. 
27. Betrothment and Prodigal Healer targets. Resolution: Sun Shangxiang
    need not be injured herself, and the male target must be another injured
    player. Hua Tuo may target himself with Prodigal Healer. Confirm.
    Jason: Correct and confirm. 
28. Cultivation timing. Resolution: Huang Yueying draws after the Spell
    resolves. For Negation she draws after the whole Negation chain ends.
    Placing Lightning or Acedia counts as using a Spell. Confirm.
    Jason: Cultivation only applies to normal Spell cards that resolves immediately. Delayed spell cards do not trigger Cultivation. The timing of Cultivation is during "When using Spell Card": after target selection and before Spell resolution. 
29. Necromancy and Jealousy of God. Resolution: Sima Yi may replace any
    player's judgement card, and the original goes to the discard pile. Guo
    Jia obtains the final judgement card when the judgement is his, including
    a Necromancy replacement. Zhen Ji keeps black Goddess of Luo River cards
    herself. Confirm judgement ownership for Cavalry, Staunchness, and Eight
    Trigrams Formation, which the engine assigns to the skill user.
    Jason: Correct that Guo Jia obtains the final judgement card, which means when Necromancy changes the judgement, Guo Jia gets what Sima Yi put out instead of the originally flipped Judgement card. Ma Chao owns Cavalry. Zhen Ji owns Goddess of Luo. Xiahou Dun owns Staunchness. The equipper owns the Judgement card from Eight Trigrams Formation (i.e., Guo Jia and Eight Trigrams Formation is a great combo).
30. Prudence and Divine Wisdom. Resolution: Prudence triggers once per HP
    Lady Gan recovers, and the draw is 2 cards when the chosen player holds
    no hand cards at that moment. Divine Wisdom compares cards discarded
    against HP before any heal. Confirm.
    Jason: Correct and confirm. 
31. Equipment loss triggers. Resolution: Daredevil draws when Sun
    Shangxiang replaces equipment, discards it through Equilibrium, or loses
    it to the Monarch and Minister penalty. Second Wind draws when Lu Xun
    plays, discards, or loses his last hand card, including through
    Equilibrium. Confirm both.
    Jason: correct and confirm. Daredevil triggers due to Steal, Burning Bridge, and other general's skills as well. It is triggered whenever Sun Shangxiang loses an equipped equipment card.
32. Empty Fortress Stratagem and Modesty. Resolution: an empty-hand Zhuge
    Liang cannot be targeted by Attack or Duel, including as a Borrowed
    Sword victim, a Lust duelist, or a Deflection redirect. Barbarian
    Invasion, Raining Arrows, and Acedia still affect him. Modesty blocks
    Steal and Acedia only, so Burning Bridges still works on Lu Xun.
    Confirm.
    Jason: correct and confirm. 
33. Militia and Horse Riding. Resolution: Gongsun Zan reduces outgoing
    distance above 2 HP and raises incoming distance at 2 HP or below,
    never both at once. Distance modifiers stack with mounts, minimum 1.
    Confirm.
    Jason: correct and confirm. 
34. Triumphant and Axe of Insanity. Resolution: Triumphant triggers only on
    a red Attack, not Duel or Barbarian Invasion damage, and the attacker
    chooses after the target's own on-damage skills. Pan Feng moves
    equipment after Kirin Bow resolves, and equipping over his own equipment
    discards the old card. Confirm order.
    Jason: correct and confirm. Hua Xiong's Triumphant is a passive skill. Hua Xiong does not get a prompt asking whether he triggers Triumphant. The attacker gets a prompt asking between recover 1 HP or draw a card. If the attacker's HP is full, automatically draw a card. Pan Feng's skill happens at step 6: "After Dealing Damage". Kirin Bow resolves at Step 2. "When Dealing Damage". 
35. Stargazing order. Resolution: the answer top list is in draw order, and
    the bottom list is in draw order within the bottom cards. If the deck
    holds fewer cards than X, the discard pile shuffles in first. Confirm
    the bottom order the UI sends.
    Jason: correct and confirm. 

## Interface notes for the UI builder

36. Variable card counts. Benevolence and Equilibrium actions carry
    needsCards 0 plus minCards and maxCards, and the engine then asks a
    chooseCards prompt for the actual selection. Confirm this flow works in
    the UI, or ask for a different encoding.
    Jason: Let me describe to you the UX I want. Benevolence and Equilibrium should have a similar feel as Braveheart. A button-like feeling indicating it's an active skill. When the player hits Benevolence, select one or multiple hand cards, then select one target, then click confirm, and the selected card(s) will be gifted to the target. Benevolence can be triggered many times in a Play Phase, and when the total gifted card is >=2, Liu Bei recovers 1 HP. For Equilibrium, the user clicks the Equilibrium skill button, select one or multiple cards (hand or equipment zone), then click confirm, and the user discards all the selected cards and draws the same number of new cards. 
37. Special response options. Eight Trigrams and Serpent Spear appear in
    respond options with cardUid null. The answer should send cardUids with
    a null entry, or asName set to the option name. The engine accepts both.
    Jason: I don't understand what you are asking here. What is cardUid and how is it used? 
38. Extra prompt fields. Actions carry viaSkill and minCards or maxCards.
    Respond prompts may carry targetSeat, victimSeat, damage, negated, and
    forSeat. Judgement zone cards converted to Acedia carry an asDelayed
    field naming what they count as, since the printed card name stays on
    the card. The UI should display asDelayed when present.
    Jason: I don't understand what you are asking here. Explain to me more so I can make a judgement. 
39. Peach Garden art. CARD_INFO points at
    assets/cards/oath-of-the-peach-garden.webp, the one art file whose slug
    differs from the card name.
    Jason: correct. Actually, I want you to change oath-of-the-peach-garden.webp to peach-garden.webp. 

## Remaining clarifying questions after v1.1

1. Q19 conflict: RULEBOOK.md says dying rescue starts from the current
   turn player; the Q19 answer says from the dying player. The game
   follows the Q19 answer. Please correct the rulebook text to match.
2. Q34 step numbering: Kirin Bow resolves before Pan Feng, both after
   dying resolution and the target's on-damage skills. Should Kirin Bow
   literally resolve before HP deduction, dying, and retaliation?
3. Q22: may a Shu helper use Serpent Spear (2 hand cards as an Attack)
   for Liu Bei through Influencing? Not implemented.
4. Braveheart has no zone wording in GENERALS.md, so it stays hand-only
   while five conversion skills now read hand and equipment zone.
   Confirm.
5. Cultivation and Lust in-game text describes the confirmed timing and
   selection order rather than the literal GENERALS.md lines. Confirm.
6. Skip Round stays in force for later targets after your own target
   resolves. Confirm.
7. Benevolence heal is spent if Liu Bei gifts 2 or more cards while at
   full health, so a later injury that Play Phase does not heal.
   Confirm.
8. Q37 and Q38 explanations: cardUid is the unique id of one physical
   card copy, so an answer names exactly which card was chosen.
   Eight Trigrams Formation and Serpent Spear are virtual responses
   with no single card, so their options carry cardUid null and the UI
   answers with a null entry or asName. Extra prompt fields carry
   conversion skill, selection counts, target and victim seats, damage,
   Negation state, and the Monarch being helped. A judgement-zone card
   converted to Acedia carries asDelayed, which the UI displays.


## Jason's answers after v1.1 (implemented in v1.2)

1. Q19: the rulebook is correct. Ignore the earlier Q19 answer. Dying
   rescue starts from the current turn player. Engine, UI, and tests
   reverted to rulebook behavior. RULEBOOK.md text unchanged on this
   point.
2. Q34: Kirin Bow resolves before HP deduction, Dying resolution, and
   on-damage retaliation, and before Pan Feng. Implemented; GAMECARDS.md
   and RULEBOOK.md updated.
3. Q22: yes, a Shu helper may use Serpent Spear (2 hand cards as an
   Attack) for Liu Bei through Influencing. Implemented for human and
   bot helpers; GENERALS.md and RULEBOOK.md updated.
4. Braveheart is hand-only. Zhao Yun equipped with Serpent Spear may
   discard 2 hand cards as an Attack and then convert that Attack to a
   Dodge through Braveheart. Implemented for human and bots; GENERALS.md,
   GAMECARDS.md, and the RULEBOOK.md conversion appendix updated.
5. Cultivation and Lust confirmed. GENERALS.md lines updated to the
   confirmed timing and selection order, matching the in-game text.
6. Skip stays in force for later targets. Button renamed to
   "Skip Negation for [Spell name]". UI, GAMECARDS.md, and RULEBOOK.md
   updated.
7. Benevolence heal spent at full HP: confirmed. No code change needed;
   GENERALS.md line now states it, and a test covers it.
8. Q37 and Q38 explanations confirmed. No code change.

Typo fixes in Jason's files: "Yin-Yang Swards" to Yin-Yang Swords,
"Ratton Armor" to Rattan Armor, GAMECARDS.md "Stratagem cards" section
heads to "Spell cards" (and matching composition wording). "Strike"
beside "Attack" in the RULEBOOK.md Attack and Damage trigger orders
clearly meant Attack, so those became Attack. The skill name
"Thunder Strike" in GENERALS.md is a proper name and stays.
