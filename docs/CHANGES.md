# Changes

## v3.2.3: missing HP snapshot at deduction

- Jason ruling: "currently missing" in a damage trigger
  means missing HP at checkpoint 4 HP deduction, before
  checkpoint 5 rescue healing. The engine snapshots that
  value when HP drops and carries it through the damage
  call. Rescue Peaches no longer shrink X.
- Cao Pi Banishment uses the snapshot at checkpoint 7.
  Cao Pi at 3 of 3 HP taking 3 damage and rescued to 1 HP
  banishes for X 3. Two rescue Peaches after overkill also
  leave X at 3, capped at the full HP bar.
- Xiao Qiao Heavenly Scent queues the substitute snapshot
  with the pending draw. A 3 of 3 HP substitute taking 3
  transferred damage and rescued to 1 HP draws 3 after
  settlement.
- Family audit: Heroic Spirit and Arise Again resolve in
  Preparation and Draw phases, outside damage resolution,
  so both keep live lost HP at activation. Bot Banishment
  pricing receives the same snapshot.
- Skill text, GENERALS.md, RULEBOOK.md, and embedded
  Game Rules state the deduction-time reading.
- Verification: 694 tests pass, including 5 new v3.2.3
  tests; self-play 400 expansion and 200 Basic games
  across 5 to 8 players conserve cards.
  Cache sanguosha-v103. Installed name
  WTK v3.2.3; remove and re-add the installed app to
  refresh the name.

## v3.2.2: Breakdown tie check, Confirm order, home menu

- Dong Zhuo Breakdown verified against the tied-lowest
  case. The engine already required strictly higher HP
  than the lowest living player, so 3 HP against another
  3 HP does not trigger. Skill text now states the tie
  rule plainly in game and in GENERALS.md.
- Confirm sits left of Cancel and Decline in every
  prompt. Play Phase, target choice, Equilibrium, and
  the Bewilder declaration popup were the reversed
  families. Modal, response, setup, Stats, leave-game,
  and Yes/No pairs already agreed and are covered by a
  DOM-order audit test.
- Hamburger menu is available on the home screen. At
  home it carries Game Rules and Settings only; Home
  Page, AI Takeover, and Resume return in game. Pause,
  speed, and Game Log stay in-game only.
- Home Strategem of Warfare Expansion label is white
  under the dark background setting and dark under the
  light background setting. The On/Off state stays
  white inside the dark switch pill in both schemes.
- Verification: 689 tests pass, including 6 new v3.2.2
  tests; self-play 400 expansion and 200 Basic games
  across 5 to 8 players conserve cards.
  Cache sanguosha-v102. Installed name
  WTK v3.2.2; remove and re-add the installed app to
  refresh the name.

## v3.2.1: Undying after the rescue round

- Zhou Tai dying resolution reordered. The seat-by-seat
  Peach and Wine rescue round now runs first, so Wine in
  hand, an ally Peach, First Aid, Bewilder, and Nirvana all
  get their chance before any Scar is placed. Undying fires
  only when Zhou Tai is still dying after the round, then
  restores him to 1 HP unless the new Scar duplicates an
  existing Scar rank.
- Bots keep a Peach or Wine spend too small to raise Zhou
  Tai above 0 HP, since Undying settles him at 1 HP either
  way. A spend that saves him outright still pays, avoiding
  the duplicate-rank risk and Scar hand limit.
- Inspiring into dying follows the same order through the
  shared dying path, and its draw still lands after rescue.
- Verification: 683 tests pass, including 7 new v3.2.1
  tests; self-play 400 expansion and 200 Basic games
  across 5 to 8 players conserve cards.
- Cache sanguosha-v101. Installed name WTK v3.2.1; remove
  and re-add the installed app to refresh the name.

## v3.2.0: portrait hand card height restored

- Portrait hand cards use the full hand content box again.
  The 12px top padding is selected-card raise headroom
  outside that box, so it is no longer subtracted from
  card height a second time. Portrait dock vertical
  padding drops from 6px to 2px, matching landscape.
  At 390 by 844 with a 34px bottom safe area, the card
  returns to about 114 by 160px inside the 211px panel.
- The bottom-left skill region is fixed under the human
  tile. The tile does not move and hand-card size depends
  only on panel height, never on skill count. One or two
  buttons shrink to share the region. Three or more stack
  vertically and scroll inside it, with the bottom fade
  and thin scrollbar kept. Scroll position survives
  re-renders.
- Later acquired active skill buttons append below printed
  skills in acquisition order.
- Landscape layout is unchanged.
- Verification: 676 tests pass, including 5 new v3.2.0
  geometry and ordering tests; self-play 400 expansion
  and 200 Basic games across 5 to 8 players conserve
  cards.
- Cache sanguosha-v100. Installed name WTK v3.2.0; remove
  and re-add the installed app to refresh the name.

## v3.1.9: Relish and Stargazing bot pricing

- Bots price Liu Shan Relish as a second Basic card, not a
  flat tax. No spare Basic means the Attack has no effect and
  scores as wasted. A surplus Attack pays cheaply, the only
  Dodge or Peach pays dearly, and a card shed at the hand
  limit anyway costs little. Serpent Spear cost cards cannot
  pay their own Relish tax. Godspeed, Borrowed Sword,
  Deflection, and forced Attacks carry the same pricing.
- Fixed the Relish payment gate: the bot attacker read
  attitude toward himself and never paid. He now prices the
  cheapest Basic against the hit, paying a surplus card for
  a clear enemy and a Peach only for a likely kill.
- Bots deprioritize Acedia and Starvation on Zhuge Liang and
  awakened Jiang Wei. Stargazing runs in Preparation before
  judgement, so the heart or club is likely arranged first.
  The tax scales with cards seen, five alive sees five.
  Unawakened Jiang Wei is not taxed. A clear enemy read can
  still take the gamble; this is deprioritization, not a ban.
- Lightning audit: a Stargazing caster places it more
  safely, a Stargazing enemy next in line is less likely to
  be struck, and Negation is saved when the target can rig
  his own delayed judgement. Steal, Burning Bridges, and
  Raid price delayed-Spell removal the same way.
- Verification: 671 tests pass, including 8 new v3.1.9
  tests; self-play 400 expansion and 200 Basic games across
  5 to 8 players conserve cards.
- Cache sanguosha-v99. Installed name WTK v3.1.9; remove
  and re-add the installed app to refresh the name.

## v3.1.8: Delegation prompt collapse

- Liu Shan Delegation grant is one collapsed prompt. The
  discard card and the general are selected at the same
  time, in any order, and one Confirm discards the card
  and grants the extra turn. Decline or Cancel spends
  nothing. The old general-then-card two-step is gone.
- The Heavenly Scent card-and-target prompt generalized
  into a shared cardAndTarget prompt kind, so both skills
  render, select, and confirm through one path. AI
  Takeover answers it with the prompt purpose, friendly
  for Delegation and hostile for Heavenly Scent.
- Bots unchanged: decideYesNo gate, then target, then
  cheapest card. Balance untouched.
- Audit of similar two-step prompts: Deflection still
  asks card then substitute, and Godspeed Play skip still
  asks equipment cost then target. Both cost equipment as
  well as hand cards, so they need equipment selection in
  the collapsed prompt before they can join it.
- Verification: 663 tests pass, including 5 new v3.1.8
  tests; self-play 400 expansion and 200 Basic games
  across 5 to 8 players conserve cards.
- Cache sanguosha-v98. Installed name WTK v3.1.8; remove
  and re-add the installed app to refresh the name.

## v3.1.7: Bewilder in every card-play window

- Yu Ji may declare Bewilder whenever he is called on to
  play a card. Dying rescue now offers Bewilder as Peach for
  another player and as Peach or Wine for Yu Ji himself,
  with any hand card face down. The dock button lights in
  the rescue prompt, hand cards select while it is armed,
  and Confirm opens the declaration popup with the legal
  names. A Yu Ji holding only non-Peach cards gets the
  rescue prompt instead of auto-declining.
- The dying player never votes believe or doubt. The doubt
  round excludes every player at 0 HP or below and the
  dying seat by name, so no mark lands on their tile.
  Marks clear when the declaration finishes resolving.
- Audit of the response family: Dodge and Attack responses
  (Duel, Lust, Barbarian Invasion, Raining Arrows, Borrowed
  Sword, Provocation, Green Dragon Blade) already declared
  through Bewilder. Total Chaos forced Attack now honors a
  Bewilder declaration instead of declining. A failed
  declaration spends the card and re-prompts in rescue,
  Total Chaos, and the Negation window while hand cards
  remain. Bot Yu Ji rescues through Bewilder when no real
  Peach or Wine remains, and bot doubt pricing for a rescue
  declaration prices who gets saved.
- Verification: 658 tests pass, including 8 new v3.1.7
  tests; self-play 400 expansion and 200 Basic games across
  5 to 8 players conserve cards.
- Cache sanguosha-v97. Installed name WTK v3.1.7; remove and
  re-add the installed app to refresh the name.

## v3.1.6: active stack stage geometry

- Multi-card conversions now render inside one explicit stack
  stage exactly 1.5 card widths wide. Card one starts at the
  stage left edge and card two starts half a card width later,
  so overlap is exactly 50 percent. The stage replaces the
  fragile full-row padding and absolute offset that let Yuan
  Shao Random Attack cards sit side by side in portrait.
- Stack cascade now beats generic center-slot first-child,
  sibling-margin, and response-count card-width rules. Nested
  stack cards cannot inherit the full-width resolving row.
- The label under the stage spans the full 1.5-card stack and
  wraps instead of truncating: "[Player] as Raining Arrows"
  for Yuan Shao and "[Player] as Attack" for Serpent Spear.
  Portrait keeps the stack centred on its own row with
  responses below; landscape keeps responses beside it.
- Verification: 650 tests pass, including computed portrait
  positions at 390px; self-play 400 expansion and 200 Basic
  games across 5 to 8 players conserve cards.
- Cache sanguosha-v96. Installed name WTK v3.1.6; remove and
  re-add the installed app to refresh the name.

## v3.1.5: one arrow once, prompt collapse, stacked labels

- Animation identity audit: structured events, adapter copies,
  tagged logs, consequence-log fallbacks, prompt arrows, area
  Spell fans, and draw flights now share occurrence identity.
  Lv Bu Unrivaled, Dong Zhuo Lust, Liu Bei Benevolence and
  Influencing, Barbarian Invasion, Raining Arrows, conversion
  skills, and the wider directed-skill family draw one arrow
  once. Genuine repeats with a new identity still draw.
- Rebel-kill reward and every descriptive-log draw fly once.
  Draw identity is symmetric for log-first and event-first
  order, carries exact card identities, and expires by log
  position so a later genuine draw still animates.
- Hamburger dropdown layers in front of Settings, Game Rules,
  Stats, and the log drawer, below the corner buttons. Panel
  labels read Game Rules and Settings everywhere.
- Shuang Zhang Stabilization: with several discards, one popup
  shows every discard; select one and Confirm returns it to
  the discarding player while Shuang Zhang obtains the rest.
  One discard collapses to Confirm use and automatic return,
  with no selection popup and no second obtain prompt.
- Dying rescue: a human with no Peach option auto-declines
  with no prompt. The green border dwells for the same beat
  as every bot rescuer, then the round moves on. Holding a
  Peach or another real option keeps the prompt.
- Multi-card conversions stack at maximum 50 percent overlap
  in the active slot with one label under the stack: Serpent
  Spear reads "[Player] as Attack" and Yuan Shao Random
  Attack reads "[Player] as Raining Arrows."
- Self Select preserves scroll position in the setup panel,
  kingdom columns, choices, and detail panel when a general
  is clicked, instead of jerking to the top.
- Verification: 646 tests pass; self-play 400 expansion and
  200 Basic games across 5 to 8 players conserve cards.
- Cache sanguosha-v95. Installed name WTK v3.1.5; remove and
  re-add the installed app to refresh the name.

## v3.1.4: Yuan Shao stack, skill announcements, Dong Zhuo art

- Random Attack: the two discard cards fly from hand to one
  stacked active resolving slot in the center, portrait with
  responses in the row below. One arrow fan draws while the
  cards travel. No discard-pile lay-down first, no second
  Raining Arrows fan. Serpent Spear two-card costs share the
  stacked active slot.
- Skill announcements audited across all 61 generals and 107
  skill instances. Missing banners added for Cultivation,
  Daredevil, Triumphant, Break Captivity, Broken Heart,
  Deliverance, First Aid, Unrivaled, Dong Zhuo Lust, Relish,
  Iron Curtain on Bumper Harvest, Association Second Wind,
  Eight Trigrams, See Through, human Legacy and Stargazing,
  bot Necromancy and Dark Magic, Serpent Spear paths with
  Braveheart, and Monarch helper conversions. Owner, not
  decider, banners for Exalted, Tyrant, Yellow Sky, Hegemony,
  and Relish. Redirect banners name the chosen substitute or
  victim. Duplicate special-event, phase-skip, marker, and
  consequence-log banners removed; one structured announcement
  owns each use. Continuous distance, range, hand-limit, and
  illegal-target passives stay silent pending Jason ruling.
- Dong Zhuo portrait regenerated: solo tyrant on a purple and
  gold throne with wine cup, no women, figure dominant at
  exact 600 by 800.
- Verification: 636 tests pass; self-play 400 expansion and
  200 Basic games conserve cards.
- Cache sanguosha-v94. Installed name WTK v3.1.4; remove and
  re-add the installed app to refresh the name.

## v3.1.3: home fit, Self Select columns, tidy marks, Turncoat bonus

- Landscape phone home: mode tiles shrink to at most 228 by 96,
  title, toggle, Confirm, Stats, and watermark fit one screen
  at 852 by 393 and shorter variants, with art showing around.
- Setup no longer prints the expansion counts line.
- Self Select tiles are square, non-overlapping, and organized
  in Wei, Shu, Wu, Qun columns with readable names and one
  scroll. Selection detail stays beside or below the columns.
- Bewilder Doubt and Believe marks clear when the declared card
  effect finishes, in animation order. Engine Bewilder state
  drops with them, and transient popup, selection, and banner
  state resets with a new game or Home.
- Hand stacking caps overlap at 50 percent of a card in both
  orientations, then scrolls.
- Turncoat win bonus scales with player count and replaces the
  flat +10: +5 at 5 players, +10 at 6, +15 at 7, +20 at 8.
  The score breakdown names the player count.
- Verification: 628 tests pass; self-play 400 expansion and
  200 Basic games conserve cards.
- Cache sanguosha-v93. Installed name WTK v3.1.3; remove and
  re-add the installed app to refresh the name.

## v3.1.2: bot tuning and cause-card duplication fix

- 5-player bots: Minister and Turncoat hunt each other, Rebels
  focus the Monarch and pile onto a wounded Monarch, and the
  Turncoat Minister hunt is stronger.
- 6-player bots: four-round Rebel Monarch grace, minister-like
  Turncoat until two Rebels die, Monarch draft nudged toward
  survival with cautious early play, and Monarch-side focus fire
  on wounded Rebel-read players.
- 7-player bots stay untuned. 8-player bots use a two-round
  Rebel grace and a quiet, survival-first early Turncoat who
  retains Attack and Dodge answers.
- Cause-card claims share one guard. Treachery, Horse Archery,
  and Giant Elephant splice the claimed card out of the discard
  pile or deck and refuse an already-claimed cause, ending the
  multi-target Attack duplication that produced 161 cards.
- Balance, expansion on, five independent 1,000-game batches per
  mode, Monarch/Rebel/Turncoat mean: 5P 55.74/27.86/16.40,
  6P 40.38/51.74/7.88, 7P 51.24/43.24/5.52,
  8P 44.64/50.84/4.52.
- Verification: 621 tests pass; self-play 800 expansion and
  400 Basic games conserve cards.
- Cache sanguosha-v92. Installed name WTK v3.1.2; remove and
  re-add the installed app to refresh the name.

## v3.1.1: Nirvana rescue reasoning and score tally

- Bot teammates asked before Pang Tong save a Peach spend that
  cannot raise him above 0 alone, reasoning from the public
  unused Nirvana. Enough Peaches to save him are still spent.
- Bot Pang Tong spends Peach or Wine first. Nirvana fires only
  if he is still dying afterward, then discards everything.
  The human prompt still offers the choice.
- Breakdown at exactly 5 HP loses HP. Borrowed Sword selection
  retains the holder and replaces the victim.
- End-game bot scores show the tally only, with no breakdown
  and no winning-streak bonus. The human breakdown remains.
  The Stats KPI strip remains.
- Liu Shan art is the approved chubby, red Shu palette portrait.
- Verification: 619 tests pass. Cache sanguosha-v91. Installed
  name WTK v3.1.1; remove and re-add the installed app to
  refresh the name.

## v3.1.0: 6 and 7 players, Self Select, naming, stats

Jason 35-item list, shipped as one release.

- Modes: Six-Player (Monarch 1, Minister 1, Rebel 3, Turncoat 1) and
  Seven-Player (1, 2, 3, 1) join Five and Eight on the home screen,
  in setup, tables, stats, and history. Home mode tiles carry no Mode
  line. Bot tuning reads the new counts, including 6-player Turncoat
  and Monarch draft behavior.
- Naming sweep across the repo: Basic is the non-expansion game, the
  Strategem of Warfare Expansion is the optional expansion, and
  Standard is the role version as opposed to Kingdom Wars. Physical
  card IDs keep their printing, as in Basic (Standard WEI 001), and
  the Standard Edition box stays the physical edition.
- The expansion toggle is remembered between sessions, default off.
  The Yu Ji Skip Negation toggle persists too, default on, and a real
  Negation in hand still prompts normally.
- Self Select: a button beside Confirm in general selection opens
  the full pool for the current game. Any pool general can be taken,
  dealt or undealt, by a Monarch or non-Monarch human. Bots draft or
  redraft the remaining generals with no duplicates. The Monarch
  general is grayed out for a non-Monarch human, and setup names the
  Monarch with seats away.
- Selection is FIFO everywhere: a new pick at the cap drops the
  earliest selection, and a cap of one replaces. Heavenly Scent and
  Serpent Spear response each collapse to one select and Confirm
  prompt. Bumper Harvest gives the last card to the human at once.
- Game Log: every phase logs, Preparation through Final and End
  Turn, entries are numbered, and skill logs land before their
  results. Skill arrows and banners cover Justice of Heaven, Sowing
  Distrust, Assault, Raid, and the other targeted skills.
- Stats: opens on All with Five to Eight tabs, points chart over all
  games with Per game and Cumulative lines per mode, Recent form
  last 40, win-rate last 20 points, roles matrix by mode, and a
  Score column with combined damage on the end-game table.
- Rulings: Points Duel cards discard for both sides and only Sun Ce
  obtains them on a win or draw. Nirvana fires inside the rescue
  round at Pang Tong own turn, and a Peach that saves him alone is
  spent first. Bots chain before an elemental Attack when spread
  adds damage, and every chained general unchains at once with the
  elemental damage. Godspeed Play skip may discard hand equipment.
  Iron Curtain reads the physical suit for Lightning, Bewilder, and
  Raid. Delayed Spells wait through a flip and resolve at the next
  Judgement Phase. Raid spends the last Farmland marker first.
  Bewilder works outside the turn, with doubt and believe marks and
  one collapsed Borrowed Sword prompt. Breakdown bots alternate
  above 5 HP and lose HP at 5 or below. Heavenly Scent text states
  the mechanic only, with total substitution ruled in the docs.
- Animation: Inspiring, Random Attack, Wine, chain lift, and flight
  origins read the true actor and destination. The flipped badge is
  liquid glass at the role badge visible size. Skill banners and
  arrows dedupe by event instance, so a genuine repeat still shows,
  and log numbering stays absolute past the 600-entry cap. A flipped
  turn logs every skipped phase.
- Balance: 8-player bot tuning (Rebel grace, Monarch opening
  restraint, Turncoat camouflage, Minister draft) no longer leaks
  into 7-player games, and the 7-player Turncoat balances against a
  healthy Monarch side. Seven-player expansion self-play, 1,000
  matched seeds: Monarch 50.0, Rebel 44.6, Turncoat 5.4.
- Verification: 609 tests pass. Cache sanguosha-v90. Installed name
  WTK v3.1.0; remove and re-add the installed app to refresh the name.

## v3.0.9: Elemental Attack, chain timing, and flight origins

- Fire Attack and Thunder Attack no longer offer a plain Attack downgrade in the Play Phase. The spurious skill-less As Attack dock button and Feathered Fan toggle without the Fan are gone, and bots keep the element, so Thunder Attack conducts through Iron Chains and unchains. Printed elemental Attacks still answer Attack needs in Duel, Barbarian Invasion, and forced Attacks.
- Dong Zhuo Lust and Lv Bu Unrivaled announce the two-Dodge requirement in the log. One Dodge against Lust now reads as 1 of 2, so damage after a played Dodge is explained.
- Frost Sword selects both discarded cards in one modal with count validation, instead of two sequential one-card prompts.
- Chain overlay display holds apart from engine state. Links settle onto a newly chained tile once and stay; elemental unchain lifts at the same time as the flame or thunderbolt, tile jerk, and chain spread.
- Flight origins read real seat hosts only. Animation clones carrying data-seat can no longer overwrite a general tile rect, which sent Flame Tactic cost cards and other flights from a random place.
- Bumper Harvest picks complete on the claim marking with no individual selected-card flight beat.
- Cache sanguosha-v89. Installed name WTK v3.0.9; remove and re-add the installed app to refresh the name.

## v3.0.8: Axe correction and dead-source trigger ruling

- Axe of Insanity deals no additional damage. After Pan Feng's
  Attack damages another player, he may move one equipment card
  from that player's equipment zone to the discard pile or his
  own equipment zone. Data, docs, bots, and tests already used
  the equipment move; the rulebook now states the correction
  explicitly.
- Dying settles at checkpoint 5 before checkpoint 6 source and
  checkpoint 7 target triggers. A choice skill fizzles when its
  owner is dead before its checkpoint: dead Pan Feng makes no
  Axe choice and dead Zhu Rong starts no Fearsome Blade duel.
  Damage continues, benefits for a dead source fizzle, and an
  automatic effect already triggered completes. A dead attacker
  in a locked multi-target Attack makes no Fearsome Archer,
  Horse Archery, Cavalry, or Relish payment choice.
- Legacy and Banishment act only after Guo Jia or Cao Pi is
  rescued above 0 HP. Cao Pi cannot Banish himself, and a
  flipped general stays flipped if Cao Pi later dies.
- Skill description audit across all 61 generals: Dauntless and
  Triumphant docs aligned to engine rulings, Benevolence, Empty
  Fortress Stratagem, Braveheart, Godspeed, Association, Iron
  Curtain, Farmsteading, and Aura in-game text completed from
  GENERALS.md, and docs typos plus the Mountain Pack count
  fixed.
- Cache sanguosha-v88. Installed name WTK v3.0.8; remove and
  re-add the home-screen app to see the new name.

## v3.0.7: Resume clears every pause hold

- Hamburger Resume is an explicit command. It clears every
  pause hold, button, panel, away, and menu alike, and closes
  any panel overlay so play never resumes behind one.
- Panel closing, outside taps, hamburger close, and Escape
  keep independent holds. The pause button toggles its own
  hold. Game Log still touches no pause state.
- Dead-source trigger behavior is unchanged pending ruling.
- Cache sanguosha-v87. Installed name WTK v3.0.7; remove and
  re-add the home-screen app to see the new name.

## v3.0.6: Feathered Fan prompt, silent Negation, audit fixes

- Feathered Fan prompts on every Attack use. The Attack prompt
  carries a clear yes or no toggle for normal play, Borrowed
  Sword, Total Chaos, Provocation, Green Dragon Blade
  follow-ups, and Godspeed. Bots decide for themselves. The
  card description is trimmed to one sentence.
- The Negation window is silent again, reversing the seat by
  seat beats. The border stays on the effect target. Points
  Duel keeps its second picker border and thinking text.
  Discard costs hold face up 900ms at 1x, scaled by the dial.
- 5-player Turncoat experiment B ships: while at least four
  players live, minister-read targets draw hostile shift +4,
  +3 more at 2 HP or less, +2 more at 1 HP. The Monarch final
  duel is intact. 8-player tuning is untouched.
- Points Duel cards count as in hand until settlement ends.
  Second Wind and Farmsteading fire once after discard or
  Sun Ce obtaining, reversing the pick timing. Farmsteading
  judges once per loss event after the operation completes.
- Legacy decline returns both revealed cards to the deck top
  in order. Iron Curtain reads the physical suit centrally, so
  Bewilder and Raid cannot bypass it. Association rejects a
  pair Lu Su cannot pay for. Thunder Strike fires on Eight
  Trigrams judgement Dodges. Exalted reads obtained black
  judgements from Goddess of Luo River, Farmsteading, and
  Heroic Duo.
- Braveheart converts Fire and Thunder Attacks to Dodge.
  Serpent Spear cost cards both transfer through Treachery and
  Horse Archery. Godspeed is colorless against armor. Green
  Dragon Blade rechecks Empty Fortress on the follow-up.
  Sky Piercing Halberd needs the Attack as sole hand card.
  Successor and Break Captivity stop after a game-ending
  death. Silver Lion Helmet and Daredevil queue while dying
  and fire only after rescue. Chain and area effects continue
  after a dead source.
- Landscape speed menu is a two-column grid with all nine
  speeds on screen. Points Duel and Sowing Distrust popups
  respect pause. Resume releases only the dropdown hold.
  Confirm while paused says so. The centre row offsets by
  measured prompt height. Portrait discard stacks keep one
  card shape, Stats rows wrap, and the banner yields to the
  Points Duel popup.
- Flexibility moves only into empty slots, delayed Spell
  duplicates included. Inspiring may target Zhou Tai himself.
  Stargazing reshuffles a short deck before revealing the
  full X cards. Hegemony decline consumes nothing: the Wu
  player may offer again, and the once per turn scope is per
  Wu player per own Play Phase, spent only by a duel.
- Stale design spec archived with current roster and terms.
  Media-generation metadata files removed from the tree.
- Cache sanguosha-v86. Installed name WTK v3.0.6; remove and
  re-add the home-screen app to see the new name.

## v3.0.5: total substitution

- Heavenly Scent substitutes the new player for Xiao Qiao
  entirely. Resolution runs source versus substitute, so
  Fearsome Blade Points Duels the substitute and Axe of
  Insanity moves substitute equipment. Source and target
  after-damage triggers key on the substitute. Chain, Rattan
  Armor, element, source, amount, and the missing-HP draw keep
  the v3.0.3 ruling.
- Da Qiao Deflection substitutes the redirect target entirely.
  Relish, Guding Blade hand count, Fearsome Archer, Horse
  Archery, Cavalry, Yin-Yang Swords, armor, Dodge, Kirin Bow,
  damage, triggers, and Green Dragon Blade follow-ups resolve
  between attacker and substitute. Captivating remains a card
  conversion only. Declining Deflection at the target step now
  pays no cost, fixing a cost paid before target choice.
- Chain conduction no longer carries Attack after-damage
  triggers to downstream chained players.
- Cache sanguosha-v85. Installed name WTK v3.0.5; remove and
  re-add the home-screen app to see the new name.

## v3.0.4: damage checkpoints, Association, collapsed prompts

- Damage resolves through the rulebook 7 checkpoints in order:
  prevent, cap, or redirect; source dealing modifiers and Kirin
  Bow; target taking modifiers and chain recording; HP
  deduction; dying; after dealing, source; after taking, target.
  Checkpoint 6 now resolves before checkpoint 7. Frenzied Bone,
  Tyrant, Triumphant, Axe of Insanity, and Fearsome Blade moved
  to the source checkpoint. Legacy, Treachery, Retaliation,
  Staunchness, Banishment, Eternal Loyalty, and Lament sit at
  the target checkpoint. Same-checkpoint skills resolve in
  seating order from the current turn player by owner seat.
  Consequence: Fearsome Blade cannot duel a 0-hand Cao Cao,
  because Treachery taking the Attack card happens after.
- Source after-damage triggers fire even when the target dies,
  per Jason ruling. Target triggers skip for a dead target.
  Triumphant draws after a lethal red Attack on Hua Xiong.
- Association: Lu Xun losing his whole hand in the swap draws
  for Second Wind, then receives the other hand. Lu Su cost X
  comes from hand counts before that draw. Empty Lu Xun hand
  draws nothing.
- Optional yes/no then selection prompts collapse into one
  select, Confirm, Decline prompt. Flame Tactic cost, Green
  Dragon Blade, Heavenly Scent, Deflection, Retaliation,
  Banishment, Eternal Loyalty, Lament, Relish, Horse Archery,
  Rock Cleaving Axe, Frost Sword, Kirin Bow, Axe of Insanity,
  Fearsome Blade, Thunder Strike, Prudence, Necromancy and
  Dark Magic, Legacy distribution, Flexibility, Godspeed,
  Heroic Spirit, Stargazing, Assault, Stabilization,
  Delegation grant, Dauntless, and Entrenched equip choice
  follow the family shape. Declining pays nothing. Bots keep
  their yes/no decision internally, so bot behavior is
  unchanged. Preparation skills with no selection keep Yes
  and No at turn start.
- Cache sanguosha-v84. Installed name WTK v3.0.4; remove and
  re-add the home-screen app to see the new name.

## v3.0.3: Jason rulings on the v3.0.2 uncertain findings

- Feathered Fan conversion now works in forced Attacks: Borrowed
  Sword and Total Chaos per Jason ruling, plus Provocation and the
  Green Dragon Blade follow-up by the same Attack-use logic. Duel,
  Lust, and Barbarian Invasion Attack responses never convert. The
  human prompt carries a Feathered Fan toggle; bots convert when
  fire helps against Rattan Armor or a hostile chain.
- Influencing in Total Chaos is optional and never automatic. The
  skill button sits in Liu Bei dock, grey when unusable. Forgetting
  it plays exactly like any other player. If nobody helps, the
  choice returns to Liu Bei personally instead of consuming his
  forced Attack.
- Bewilder declaring Iron Chains and Reforging keeps the physical
  card hidden: the log names no card, and the discard pile top
  shows face down. A doubted Bewilder card was already public and
  stays public. Normal Iron Chains Reforge stays public.
- Second Wind timing confirmed and tested: Lu Xun playing Something
  from Nothing as his last hand card draws for Second Wind first,
  then two for the Spell, ending with three. Points Duel picks
  trigger Second Wind at the pick, before the reveal.
- Xiao Qiao corrections supersede the earlier ruling. Rosy Cheeks
  locks her spades as hearts in Flame Tactic on both sides: a
  revealed spade counts as heart and the caster must discard a
  heart; Xiao Qiao casting can never match a spade reveal.
  Heavenly Scent preserves source, amount, and element. Rattan
  Armor on the new target adds fire damage, a chained new target
  triggers conduction and unchains, chained Xiao Qiao stays
  chained with no spread from her, and her own Rattan Armor adds
  nothing before the transfer. The draw lands after all damage and
  dying settlement.
- Negation windows beat seat by seat through every bot, holder or
  not, border and thinking text on each, no hand leak, speed
  scaled. The Points Duel second picker gets the same border beat
  before the reveal, hand hidden.
- Every discard cost lays face up on the public table, holds
  readable, then sweeps to the pile: Equilibrium, Serpent Spear,
  Staunchness, Rock Cleaving Axe, Yin-Yang Swords, Divine Wisdom,
  and the full audit family, including equipment-zone costs,
  replaced equipment, elimination, and Nirvana. Root cause: costs
  flew as count-only card backs, so the table never saw what was
  paid. One structured discardCost event now carries the exact
  cards and zones.
- Bots disrupt before Attacking: Burning Bridges, Steal, Ambushment
  conversion, and Raid jump the Attack when they strip the same
  target hand, blocking armor, or a range-blocking mount, and the
  take-card choice now picks the blocker over a shinier weapon.
  Lethal thin-hand kills still go first, ally delayed-Spell rescue
  never jumps, enemy Lightning is never taken, and draw Spells
  keep priority. Bots also price Heavenly Scent and Rosy Cheeks.
- Cache sanguosha-v83. Installed name WTK v3.0.3; remove and
  re-add the home-screen app to see the new name.

## v3.0.2: sequence, border, and systemic audit fixes

- Total Chaos gives the human one prompt: select an Attack and a
  nearest target, then Confirm, or Decline and lose 1 HP. Borrowed
  Sword, Lust, Duel, and Provocation prompts now name the fixed victim
  and decline cost in one consistent forced-Attack shape.
- Green border root cause: intermediate deciders were overwritten or
  coalesced, and the queue snapped back to the turn player. Every
  prompt kind now queues its decider in order with a visible dwell.
- Approved prototype assets ship in `assets/effects/`: realistic chain
  crossing near 35 percent from the top at the left edge and 35 percent
  from the bottom at the right, guohua flame, and guohua thunderbolt.
  Chained selection halo now matches unchained halo exactly. Healing
  heart is borderless dry-brush ink with a subtle green wash.
- Godspeed shows its arrow and announces the skipped phase and cost.
  Bot Play-phase Godspeed discards the cheapest equipment before the
  Attack. Human cancel pays nothing and runs the normal Play phase.
  Flexibility and Delegation cancels likewise never skip free.
- Thunder animation covers every thunder source, including Lightning
  in Basic, Thunder Attack, Zhang Jiao Thunder Strike, conversions,
  Bewilder declarations, and chain spread. Serpent Spear no longer
  borrows an element from its cost cards.
- Pause icon beside the hamburger toggles its own pause reason. Speed
  button under the hamburger displays the current speed and opens the
  exact quick dial. Game Log still touches no pause reason.
- Bots equip beneficial weapon, armor, or mount before Attacking when
  it improves range, damage, or a weapon effect. Marginal replacements
  do not jump the Attack.
- Discard-phase cards lie face up on the public table, hold for
  reading, then sweep to the discard pile. Judgement shows the delayed
  Spell leaving the tile face up, the judgement card flipping beside
  it in landscape or under it in portrait, and Negation leaving the
  hand face up beside the delayed Spell before resolution continues.
- Perfect Murder filters rescuers before the round starts. During Jia
  Xu turn, restricted players get no prompt, border beat, or bot pause.
  Only the dying player and Jia Xu may use Peaches. Wine self-heal
  remains.
- Flame Tactic stays on the table while the revealed card shows beside
  or under it face up. The caster discard flies face up to the table,
  fire damage lands, then Spell and discard sweep together as the
  revealed card returns to hand.
- Iron Chains is one action. Select one or two generals to link or
  unlink, or Confirm with none selected to Reforge. No separate
  Reforge or As button remains.
- Points Duel cards leave both hands before reveal and discard once,
  or Sun Ce obtains both once under Hegemony. Hand badges resync after
  the duel and after every flight drain. A conservation guard stops a
  cause card taken into hand from also entering discard.
- Stats points lines show the last 20 games per mode, indexed by games
  within that mode. Win-rate chart shows the last 20 games with a
  percent y-axis.

## v3.0.1: playtest fixes

- Home: the Fullscreen button is gone in portrait and landscape. The
  expansion toggle reads Strategem of Warfare Expansion Pack on one
  line, with no counts line. Landscape toggle width never exceeds the
  two mode tiles plus their gap; portrait toggle width matches a mode
  tile exactly.
- Pause root cause: the Game Log handler closed the dropdown with
  resume as the default, so it cleared the manual and away pause
  reasons and resumed the game, including behind Settings. Game Log
  now touches no pause state at all. Settings, Game Rules, and the
  leave confirmation hold their own panel pause reason, the dropdown
  holds manual and away, and only Home and a new game clear every
  reason. The log opens over any paused stack and closing it returns
  to that stack. Escape closes the log first.
- Card text root cause: card name and footer used fixed
  container-unit sizes with no wrapping room, so EQUIPMENT beside
  +1 Mount or Range 2 ran past the border, and Starvation wrapped
  mid-word. Name and footer sizes now shrink by computed fit on
  every card face, names wrap at spaces only, and Starvation stays
  on one line.
- Single-select prompts replace the previous selection when another
  card or target is tapped, in play-phase costs, hand choices such
  as Flame Tactic, modal choices, and target choices. Multi-select
  prompts keep the enough-cards guard.
- Dong Zhuo health orbs sit in one column at equal size, 8 normal
  and 9 as Monarch, shrunk to fit the tile height. The two-column
  split is gone.
- The chained mark is a layered silver chain with shadow, dark
  core, and specular shine, sloping gently from 30 percent of the
  tile height at the left edge to 30 percent from the bottom at
  the right edge.
- Chained status clears from every player who took fire or thunder
  damage after the chain spread finishes. A player who transfers
  the damage away through Heavenly Scent keeps chained status.
- Fire damage replaces the slash with a red-orange flame flipping
  left and right until the tile jerk ends. Thunder damage,
  Lightning included, sweeps a thunderbolt from the tile top edge
  to 30 percent from the bottom and repeats. Ordinary damage keeps
  the painted claw. Healing shows a Chinese ink brush heart filling
  green at the tile centre.

## v3.0.0: Strategem of Warfare Expansion

- Home toggle under the mode tiles, default off and not remembered
  at the time. Off: Basic, 108 cards, 30 generals. On: Strategem of Warfare Expansion,
  160 cards (108 plus 52), 61 generals (30 plus 31 from Wind, Forest,
  Fire, and Mountain; Zuo Ci ignored). Expansion Monarch draft is 3
  Monarch-skill generals plus 2 random; Basic keeps Cao Cao, Liu
  Bei, and Sun Quan on top. Stats are flagged by expansion with
  combined totals. Display names Hu Lang Twin and Shuang Zhang.
  Dong Zhuo has 8 HP, 9 as Monarch, health orbs split past 6.
- Full expansion mechanics: elemental Fire and Thunder damage, Iron
  Chains with global chain spread and Reforge, Wine, Flame Tactic,
  Starvation, flipped generals, Points Duel, Scar and Farmland
  markers, Rattan Armor, Silver Lion Helmet, Feathered Fan, Guding
  Blade, and Hua Liu. Every expansion general skill resolves in the
  engine, with chain, flip, marker, and Wine state on the tiles,
  elemental ink on the slash, and Points Duel and Bewilder prompts.
  Yu Ji is excluded from the bot pool; a bot dealt Yu Ji swaps him for
  an undealt general, and the human may still pick him.
- Bot polish, bots only, rules untouched. Draft health value flattens
  past 4 HP, so Dong Zhuo does not win drafts on HP alone, and new
  generals carry role weights for Monarch, Minister, Rebel, and
  Turncoat. Points Duel cards trade rank against keep value, with the
  initiator needing an outright win and the defender only a non-loss.
  Chain targeting unlinks vulnerable chained allies first and chains
  low HP, Rattan-wearing, uncapped enemies; elemental attacks price
  chain spread through allies as a cost. Wine is drunk for a kill or
  a large spread gain and held at low HP as a Dying State heal.
  Flipped players are deprioritised for delayed Spells and hostile
  plays, and Banishment prices the denied turn against the cards the
  victim draws. Rattan Armor blocks ordinary Attacks in bot pricing
  and adds fire value, Silver Lion Helmet caps Wine and buffs away,
  and area Spells skip Rattan Armor and Barbarian-immune generals.
  Bewilder doubt is an expected-value bet on who the declared card
  would hit, the doubter health, and the chance the declaration is
  true. Flame Tactic pays its matching card only when the fire
  damage is worth that card.
- Balance, 1,000 bot games per mode, expansion on, matched seeds
  i times 7919, card conservation holding in every game. Five-player:
  Monarch 589 (58.9 percent), Rebel 266 (26.6), Turncoat 145 (14.5),
  average 44.4 turns. Eight-player: Monarch 479 (47.9 percent), Rebel
  470 (47.0), Turncoat 51 (5.1), average 47.2 turns. Before the bot
  polish the same seeds read five-player 47.1, 35.7, 17.2 and
  eight-player 32.5, 62.2, 5.3, so the polish mainly stopped the
  Monarch side wasting Attacks into Rattan Armor and cooking chained
  allies. Basic on the same seeds: five-player 54.5, 27.7, 17.8;
  eight-player 44.4, 50.7, 4.9. No further tuning iteration was made:
  eight-player expansion sits near even, and five-player keeps the
  Monarch lean the Basic game already had.
- Verification: 409 tests pass. Self-play 200 expansion games and 100
  Basic games hold card conservation at 160 and 108 cards.
  Embedded rules regenerated from docs/RULEBOOK.md, expansion section
  included. Service worker cache sanguosha-v80.
- Installed app name tracks the version: WTK v3.0.0.

## v2.1.5: portrait skill stack fits the panel

- Root cause of the glitch screenshot, two skill buttons
  past the panel bottom with the prompt over the tile and
  hand: buttons at min-height 28px plus gap need 61px, but
  the region under the tile is about 54px at 390x844 with
  the bottom safe area inside the 25svh panel. The self
  column minimum height forced the dock taller than its
  budget while the prompt anchors to that budget, so the
  prompt landed on the panel. Hand cards also overflowed
  by their 12px raise-headroom padding.
- The dock is pinned to its budget height and every child
  may shrink below content size, so the prompt always sits
  above the panel and grows upward as buttons wrap. The
  portrait self column is fixed height: tile, then a
  bounded skill region. One or two buttons flex-shrink in
  height and font, font scaling with region height, so two
  always fit. Three or more scroll inside the region, the
  third button peeking below a bottom fade. Landscape
  actions keep scrolling, with safe centring so the first
  button stays reachable.
- Installed app name tracks the version: WTK v2.1.5.

## v2.1.4: judgement card rank, phase text wrap

- Root cause of the Jue Ying spade Ace centre card over a
  spade 5 log and discard: mount labels read "Jue Ying
  (+1 Mount) \u26605" since the mount-type suffix landed, and
  the log label parser expected suit and rank directly after
  the name. The match failed and a spade-Ace fallback printed
  a false rank. The parser now accepts the mount suffix,
  unknown label tails return null instead of inventing a
  suit and rank, and name-only fallbacks carry no suit or
  rank. Lightning passing flies the true card from its
  judgement zone. A sweep test round-trips all 108 deck
  cards from engine label to parsed face data.
- Phase text wraps in full between the corner buttons,
  never ellipsis, so Judgement Phase reads whole in
  portrait.
- Installed app name tracks the version: WTK v2.1.4.

## v2.1.3: real-phone viewport height, 8-player portrait rows up

- Root cause of the beige strip under the home art and the
  player panel on Jason's iPhone 13 Pro: iOS standalone
  reports a layout viewport one status bar shorter than the
  physical screen while drawing from the top under the
  status bar, so height:100% and 100dvh ended short of the
  true bottom. DevTools emulation has no status bar or safe
  areas, so it never showed. Installed display modes now
  size the app to 100lvh, the full screen, with a pixel
  fallback from the screen size in app.js. Browser tabs keep
  100dvh. Table background paints on the app at that height,
  panel flush to the true bottom, safe-area padding inside
  the panel only.
- 8-player portrait rows move up: --row1-top no longer adds
  the safe-area inset inside the table, which already starts
  below it. The double count pushed the top row a status bar
  too low on real phones. Rows spread to 34px gaps, thinking
  text clear, centre piles rebalanced. 5-player rows
  unchanged apart from the flush bottom.
- Installed app name tracks the version: WTK v2.1.3.

## v2.1.2: three-round Monarch grace restored

- Revert of the v2.1.1 AI change. The eight-player
  go-easy-on-Monarch window returns to the first three
  rounds, exactly the v2.1.0 bot behavior. Jason rejected
  the two-round win rate shift measured in v2.1.1:
  Monarch 43.6 to 43.0 percent, Rebel 50.5 to 52.1,
  Turncoat 5.9 to 4.9 on 1,000 matched eight-player games.
- Role character badge sheet stays filed at
  `assets/roles/role-character-badges.webp` for future use.
- Installed app name tracks the version: WTK v2.1.2.

## v2.1.1: two-round Monarch grace, role badge sheet filed

- Eight-player go-easy-on-Monarch window shrinks from the
  first three rounds to the first two rounds. Non-adjacent
  Rebels prioritize minister-like players only while
  turnCount is below playerCount * 2; normal Monarch focus
  resumes in round three. Turncoat early camouflage keeps
  its three-round window.
- Matched seeds i*7919, 1,000 eight-player self-play games:
  before Monarch 436 (43.6 percent), Rebel 505 (50.5),
  Turncoat 59 (5.9); after Monarch 430 (43.0), Rebel 521
  (52.1), Turncoat 49 (4.9). Card conservation held.
- Role character badge sheet filed at
  `assets/roles/role-character-badges.webp` for future use.
  No UI change, and it stays out of the service worker
  offline cache list until it ships in the interface.
- Installed app name tracks the version: WTK v2.1.1.

## v2.1.0: Pan Feng HP, mount prompt type, ally elimination penalty

- Pan Feng has 4 HP, corrected in data and docs/GENERALS.md.
  All 30 Basic generals were audited against GENERALS.md;
  Monarch +1 health still applies on top.
- Mount selection prompts always name the type, for example
  Jue Ying (+1 Mount). Root cause: the app returned the plain
  engine action label before appending the mount type. Engine
  labels and the app label builder both carry the suffix now,
  including conversion and response paths.
- Scoring: Monarch and Minister eliminating each other costs
  -10 points each time, either direction, as its own breakdown
  line. Documented in the rulebook scoring section and README.
  The in-game Minister penalty stays separate.
- Installed app name tracks the version: WTK v2.1.0.

## v2.0.9: Bumper auto-skip, Game Over scroll and titles

- Auto skip Negation on beneficial Spells now covers the
  human's own Bumper Harvest pick and Peach Garden heal
  whoever cast them. Other players' windows still prompt,
  so denying an opponent stays possible. The setting label
  and description name the wider scope.
- Game Over screen scrolls in both orientations: score and
  table scroll in one column, Play again and Home stay
  pinned and reachable. The hamburger dropdown layers
  above the Game Over screen.
- Title reads Game Over, or Congratulations when the human
  side wins, with the result line under it either way.
- Installed app name tracks the version: WTK v2.0.9.

## v2.0.8: new logo, Equilibrium popup, mount prompt type

- The icons folder moved inside assets as `assets/icons/`.
  Manifest, favicon, apple-touch-icon, and the service
  worker cache list point at the new paths. Jason's four
  ink wash images joined the folder, and
  `shanshuifeiniao.jpeg` is the new game logo and app
  icon, generated at 192 and 512. Older logos stay filed
  as alternates.
- Sun Quan Equilibrium opens a popup with two rows, hand
  cards and Equipment Zone cards. Select any, the count
  shows, Confirm discards them and draws the same number,
  Cancel returns to the Play Phase. Panel selection for
  Equilibrium is gone.
- Selecting a mount in hand names its type in the prompt,
  for example Zi Xing (-1 Mount), so a stacked card still
  reads as +1 or -1 before it is played.
- Installed app name tracks the version: WTK v2.0.8.

## v2.0.7: Skip Negation wrap, area Spell auto-skip scope

- Skip Negation for a Spell wraps across at least two
  balanced lines inside a width-capped button. Confirm and
  Decline stretch to the same height with centred labels.
  In portrait the prompt text takes its own row and the
  three buttons share one aligned row below it.
- Auto skip Negation on my own Spells no longer covers
  area Spells. Raining Arrows, Barbarian Invasion, Bumper
  Harvest, and Peach Garden prompt the caster for every
  other player's window, to protect allies or deny
  opponents. Single-target beneficial own Spells still
  auto-skip, self-harming delayed Spells still prompt, and
  the restore window still prompts.
- Installed app name tracks the version: WTK v2.0.7.

## v2.0.6: hand stacking, Bumper strip, picked Negation

- Hand cards stack to at most 60 percent overlap in both
  orientations, then scroll. Step floor is 40 percent of
  card width.
- Bumper Harvest Confirm sits directly on the popup glass.
  The colored strip was the sticky footer's nested
  backdrop-filter band over the popup gradient; the footer
  now carries no background, filter, border, or shadow.
- A Negation picked from Bumper Harvest can be played in
  the same resolution. Picking it reopens later Negation
  windows for that player, clearing any earlier Skip
  Negation choice and bypassing auto-skip for the caster.
  Windows read the current hand at each chooser.
- Installed app name tracks the version: WTK v2.0.6.

## v2.0.5: Bumper footer, WTK size, selection stacking, button wrap

- Bumper Harvest footer blends into the popup glass; the
  white strip under Confirm is gone.
- WTK letters on card backs are smaller and fit inside one
  card, deck pile included.
- Selected hand cards keep their dealt stacking order in
  discard selection and Play phase alike, elevating in
  place. Root cause of the jump to the back: a selected
  rule set z-index auto with !important, overriding the
  inline dealt order layoutHand stamps on every card.
- Armor buttons such as Eight Trigrams Formation wrap
  their labels inside the button; prompt buttons wrap
  generally.
- Installed app name tracks the version: WTK v2.0.5.

## v2.0.4: seven portraits remade, Xu Chu name correction

- New original portraits in project style for Hua Xiong,
  Huang Gai, Lv Bu, Lv Meng, Ma Chao, Xu Chu, and
  Zhang Liao, from Jason's reference images.
- Name correction: Zu Chu was wrong; the general is
  Xu Chu everywhere, art file xu-chu.webp.
- Installed app name tracks the version: WTK v2.0.4.

## v2.0.4: prompt wrap, WTK backs, Bumper size, row spacing

- Portrait prompt bar wraps: text keeps a readable minimum
  width, buttons wrap inside the bar, and the Skip Negation
  label wraps within its button. The Negation window no
  longer squeezes prompt text to one letter per line.
- Every card back shows WTK: deck pile, face-down hand cards
  in the take-card popup, draw and take flights, reshuffle.
- Bumper Harvest popup is bigger and sits in the top half in
  both orientations. Cards match public table card size and
  wrap to multiple rows; Confirm stays reachable and the
  prompt bar stays frontmost.
- 8-player portrait opponent rows get 30px gaps so thinking
  text under a tile clears the row below.
- Selected hand cards elevate in place and keep stacking
  order, so multi-card discard selection never buries
  unselected cards behind a selected one.
- Installed app name tracks the version: WTK v2.0.4.

## v2.0.2: landscape panel, End Turn, portrait balance

- Landscape player panel restored to the v1 flex row: human
  tile full-size and visible at the left, hand cards right of
  it, skill buttons in the right stack, prompt above the
  panel clear of the hand. Root cause: v2.0.0 rebuilt the
  dock as a grid with display:contents, which sized the
  human column by content instead of the seat-width
  flex-basis, so hand cards slid over the tile.
- End Turn persists in game at all times, greyed and
  unclickable during a selection or non-Play prompt, never
  hidden. The prompt bar reserves its column in both
  orientations and stays a slim bar.
- 5-player portrait rows spread down the screen, top row
  lower with a wider row gap, piles and the actively
  resolving card in the freed middle. 8-player portrait
  unchanged.
- Installed app name tracks the version: WTK v2.0.2.

## v2.0.1: portrait fixes

- Portrait opponent seats sit where the prototype put them.
  Root cause of the wack tiles: the landscape side seats
  carry transform:translateY(-50%) on ID selectors, which
  outranked the portrait .seat class rule, so those seats
  anchored by their left edge, shifted up half a tile into
  the row above, and ran off the right edge. Portrait seat
  transforms are now declared at ID specificity for every
  seat, both modes, audited at 390x844 and 360x740 with no
  overlap and nothing off-screen.
- Portrait home: Fullscreen button removed, developer info
  on one line at the bottom, Confirm and Stats above it
  with no overlap. Landscape keeps three lines and the
  button.
- Own general tile 30 percent bigger in portrait, skill
  buttons below it at End Turn text size.
- Hand cards fully opaque at all times. Grey applies only
  to cards that cannot be played inside a live decision;
  off-turn the hand stays in colour.
- Installed app name tracks the version: WTK v2.0.1.

## v2.0.0: portrait table

- Portrait phones and tablets up to 1024px wide get the
  approved vertical layout. Player panel is 25 percent of
  screen height, human tile left with slimmer skill buttons
  below it at End Turn text size, hand cards filling the
  panel height, stacking to 70 percent overlap, then
  scrolling sideways. Five-player opponents form an arch,
  bottom pair at the edges and top pair inboard.
  Eight-player rows run full width, two, two, three. Deck
  and discard sit as a pair under the top tiles, the
  actively resolving card centres below them, and response
  cards take the dedicated row above the prompt, stacking
  when many resolve together.
- Rotating between portrait and landscape switches layout
  live and never pauses. The rotate prompt is gone, the
  manifest allows any orientation, and wider portrait
  desktop windows keep the landscape table composition.
- Hamburger dropdown now reads Home Page, Game Rules,
  Settings, AI Takeover, Resume, with no Menu or Fullscreen
  item. Opening it pauses the game. Resume or an outside
  tap closes it and resumes. Game Rules, Settings, and the
  leave confirmation keep the game paused and return to the
  dropdown. Returning from away opens the dropdown as the
  paused signal, replacing the Menu popup.
- Home screen mode tiles stack vertically in portrait at a
  modest size, and shrink in landscape too, leaving the
  background art room to show.
- Installed app name tracks the version: WTK v2.0.0.

## v1.33.0: Turncoat agenda

- The Turncoat bot now plays Jason's four-part design. Draft
  prioritizes self-sustaining generals, card draw, healing,
  defense, and survival skills, from its four options. Early
  camouflage in 8-player games: near-neutral attitude both
  ways for the first three rounds, no over-shielding a healthy
  Monarch, no Negation spent covering him, fewer loud plays,
  so Rebels read it less as a Minister. Jump-board after the
  first three deaths: side strength estimated from public
  suspicion reads weighted by health, whichever side is ahead
  gets hit and the trailing side is spared, alternating
  Rebel and Minister eliminations while the Monarch stays
  alive but not dominant. Endgame from four players left:
  Peach, Dodge, and Negation hoarded for the final duel,
  Attacks kept, a healthy Monarch chipped down before the
  final two and a frail Monarch protected, since the Monarch
  must be the last opponent or the Rebels win on his death.
- Matched-seed self-play, seeds i times 7919. 8-player, 1,000
  games before and after: Monarch 45.5 to 44.2 percent,
  Rebel 51.2 to 49.8, Turncoat 3.3 to 6.0. Turncoat reaches
  the final three in 27.0 percent of games, up from 20.3,
  the final two in 11.7, up from 8.5, and wins 51.3 percent
  of final duels, up from 38.8. 5-player, 1,000 games:
  Monarch 55.3 to 53.5, Rebel 25.9 to 27.8, Turncoat 18.8
  to 18.7, no Turncoat regression. A stronger jump-board
  variant was tried and reverted; it scored worse.
- Installed app name tracks the version: WTK v1.33.0.

## v1.32.0: random ties, quiet Monarch opening

- Bot target and action selection breaks near-equal scores
  randomly through the game rng instead of first seat winning.
  The human sits in seat 0 and used to win every exact tie,
  eating a disproportionate share of opening Attacks. The tie
  pool covers targets, Play phase actions, Lust pairs, Legacy
  recipients, take-card choices, and exact keep-value ties in
  discard, cost, response, rescue, Bumper Harvest, and
  Stargazing choices. A clearly better option still always wins.
- In 8-player games the Monarch now plays a quiet first turn:
  equipment into an empty slot, a Peach or heal skill when
  genuinely hurt, Equilibrium, and otherwise only shedding
  plays, where a card that would be discarded at the hand
  limit gets played for value instead. No speculative Attacks,
  Duels, or Spells into unknowns beyond that shed set, and
  Bared Bodied and Assault stay off. Later rounds and
  5-player games are unchanged.
- Matched-seed self-play, 1,000 8-player games before and
  after: Monarch 44.7 to 45.5 percent, Rebel 51.7 to 51.2,
  Turncoat 3.6 to 3.3. Monarch first-turn plays plus equips
  fell from 4.76 to 2.30 on average, and the hand kept at
  the end of that turn rose from 3.36 to 4.71 cards.
- Installed app name tracks the version: WTK v1.32.0.

## v1.31.1: the border follows the arrow

- The green active-player border no longer moves to the
  target before the arrow arrives. The logical decider and
  the displayed seat are separate now: each log line, engine
  event, and prompt commits a border job behind the card
  flight and arrow that lead to that decision. Actor
  declares, card lands, arrow points, then the border and
  thinking text move to the player who must react.
- The sequence holds across Attack and Dodge windows, Duel
  exchanges, Negation windows, Monarch helper asks, the
  dying rescue round, skill prompts, Bumper Harvest picks,
  and turn passing. Border jobs with no animation between
  them coalesce to the seat actually deciding, so the Spell
  target does not flash before the human Negation prompt.
- Border dwell still counts from the rendered landing, at
  every speed dial setting, and human prompts appear with
  the border after the arrow, never before it.
- Installed app name tracks the version: WTK v1.31.1.

## v1.31.0: counts move with the cards

- Drawn cards no longer appear in the hand before their
  deck-to-hand flight. Two early-render paths caused it: the
  animation queue released its held-back render while a draw
  flight still sat in the pending list, and auto-label events
  rendered around the animation gate. The queue now flushes
  pending flights before releasing, auto-label renders gated,
  and incoming human cards stay hidden until they land.
- Hand-count badges move with the visible cards. The count
  rises when a draw, take, Bumper Harvest pick, or kept card
  lands in the hand, and drops when a played card reaches the
  table or a discard leaves. A draw then a play reads 4, 6, 5.
  Equipment conversions, judgement reveals, and zone discards
  leave the count alone. Badges resync to the engine once the
  animation queue drains.
- Game Log opens on the newest message and freezes that
  frame. New entries append below without pushing the reading
  window up; the New entries pill jumps to the newest line.
  Scrolling to the bottom by hand resumes following it.
- End-of-game stats gain a Turns Stayed Alive column right of
  Role, counting each player's own turns taken, the same
  count scoring uses before its +10 points cap.
- Installed app name tracks the version: WTK v1.31.0.

## v1.30.3: placed cards stay placed

- Lightning, Acedia, and equipment now end their placement
  flight in the judgement or equipment zone and stay there.
  Kept center entries are owned by their flight to the tile:
  a later action sweep cannot capture them, a kept destination
  never falls through to the discard pile, and the placement
  log lines confirm the entry instead of queueing a second
  flight. Delayed Spells enter Discard only when resolution
  finishes, is negated, strikes, or has nowhere to pass.
- README version badge uses the shields.io static query
  format, which renders the dotted version string reliably.
- Installed app name tracks the version: WTK v1.30.3.

## v1.30.2: one card, one motion

- Declared and response cards no longer appear on the table
  before their flight. The static center card stays invisible
  until the flying clone lands, then takes over at the same
  position and size in the same frame. Declaration is laying
  the card down, shown once.
- Same duplication removed elsewhere: Bumper Harvest faces
  stay hidden until the deck clones land, a picked slot hides
  while its clone travels after the claim beat, unpicked
  leftovers hide as they fly to Discard, drawn and taken cards
  render into the hand only after landing, and the human
  source hand card hides while its clone flies.
- In-person order stands: sweep the old action, card lands
  face up, then the arrow names the target. Resolution still
  waits for the animation.
- Installed app name tracks the version: WTK v1.30.2.

## v1.30.1: animation destinations match engine truth

- Sowing Distrust: the revealed card beats in the middle,
  then travels into the target hand. It no longer sweeps to
  the discard pile with the next action.
- Center-row cards carry their engine destination. Equipment
  travels to the equipment zone and delayed Spells to the
  judgement zone instead of sweeping to Discard.
- Systemic audit fixes: Bumper Harvest reveal and leftovers,
  Borrowed Sword order log, Necromancy original card,
  Lightning passing and resolution, delayed Spell discard,
  Legacy source deck, Axe of Insanity equipment zone, Serpent
  Spear second card, Treachery second cause card, cost and
  phase discards, elimination and Minister-penalty cleanup,
  replaced equipment, reshuffle, Stargazing return, and the
  game-over center sweep all fly to their true destination.
- Installed app name tracks the version: WTK v1.30.1.

## v1.30.0: Menu pause cue, visible dying rescue, leaner README

- Returning from away now opens the Menu popup instead of the
  hamburger dropdown. Resume, or closing the popup, releases
  the away hold. The dropdown releases nothing. Portrait
  stays independent, the home screen stays exempt, and setup
  screens hold like gameplay.
- Dying rescue runs in the open. The green border and the
  thinking text travel seat by seat in rescue order, starting
  from the current turn player, Peach in hand or not, so the
  round never leaks who holds one. The human always gets the
  "Play [number] Peach on [player]?" prompt; with no Peach or
  First Aid, Confirm stays disabled and Decline answers. Bot
  rescuers get the same paced beat. Rescue order, counts, and
  outcomes are unchanged.
- README redundancy cut: one play link near the top, the
  repeated play block deleted, and repeated facts stated
  once.
- Installed app name tracks the version: WTK v1.30.0.

## v1.29.3: Negation prompt frontmost over public popups

- Bumper Harvest no longer buries the Negation prompt. The
  prompt bar layers above public popups and the action banner
  (layer 49, below modals). The popup stays visible behind
  the prompt, so the revealed cards remain in view while the
  Negation decision is pending. Decline and Skip Negation
  stay reachable, and the Negation card in hand is never
  covered. Sequencing is unchanged: cards reveal at cast,
  then Negation windows and picks run per chooser in turn.
- Installed app name tracks the version: WTK v1.29.3.

## v1.29.2: Dauntless fixed target

- Yue Jin Dauntless no longer asks for a target. The target is
  fixed: the player whose turn is ending. After Yue Jin discards
  a Basic card, that player discards an equipment card of Yue
  Jin's choice, per Q24, or takes 1 damage with no equipment.
  Bot Yue Jin prices the ending player only.
- False-choice audit: Pan Feng Axe of Insanity and Dauntless no
  longer prompt to pick the only equipment card. Other target,
  option, and card prompts checked are genuine choices.
- Installed app name tracks the version: WTK v1.29.2.

## v1.29.1: auto-label migration for existing players

- Auto-label roles now turns on for existing players too.
  A one-time settings migration forces it on when an older
  save is loaded, since that save may carry off only
  because off was the old default. After the migration,
  the player's own toggle choice is respected, including
  turning it off again. Other settings are untouched.
- Installed app name tracks the version: WTK v1.29.1.

## v1.29.0: Assault and Borrowed Sword in one flow each

- Zhang Liao Assault: the draw phase prompt asks "Use
  Assault?" Yes lights every opponent holding a hand card;
  pick one or two generals together, order badges shown, then
  Confirm. Cancel draws normally. The card from each target
  is grabbed at random, no manual pick popup, arrows run from
  each target to Zhang Liao, and the log names from whom,
  never the card. Assault still replaces the draw entirely.
- Winning streak bonus now starts past a streak of one: the
  bonus is the streak minus 1, times 3. A streak of 1 gives
  no bonus, 2 gives +3, 3 gives +6, 4 gives +9. Scoring,
  breakdown, Stats, README, and the rulebook scoring section
  agree. Old records keep their stored scores.
- Auto-label roles is on by default. A saved setting is
  respected, so turning it off stays off.
- Borrowed Sword is one flow. Selecting the card lights
  generals holding weapons; choosing a holder lights generals
  in that holder's range; Confirm plays the card with both
  targets set. Cancel at any stage returns the card to hand.
  No limbo where the card is spent and the victim unwanted.
  The victim may still be the caster. Bots choose as before.
- Installed app name tracks the version: WTK v1.29.0.

## v1.28.0: real holding when the game leaves the foreground

- Leaving the app, locking the screen, or switching tabs
  now pauses the game for real. An "away" reason joins Menu
  and portrait in the pause system, so bot timers, the
  animation queue, arrows, and prompts hold exactly instead
  of crawling under browser throttling and bursting on
  return. Pending delays resume from where they held.
- Returning keeps the game paused and opens the hamburger
  dropdown, Menu, Fullscreen, and AI Takeover, as the
  visual signal. Tapping outside, choosing an item, or
  toggling the hamburger closes it and releases the away
  hold only; Menu and portrait pauses stay independent.
- No grace period. A notification banner never hides the
  page, so it never pauses. The home screen is exempt:
  leaving and returning there shows no pause and no
  dropdown. Setup screens hold like gameplay, and AI
  Takeover answers wait while away and resume on return.
- Installed app name tracks the version: WTK v1.28.0.

## v1.27.0: full-height hand cards, Dark and Light backgrounds

- Hand cards fill the player panel. Dock vertical padding
  drops to 2px and the hand row loses its top inset, so a
  card stands at the full panel height less 4px: 117.8px at
  852 by 393, 234px on desktop, up from 103.8 and 218. The
  hand row box extends one raise above the dock, so a
  selected card rises clear with nothing clipped. Stacking
  is unchanged: fit with gaps, compress to 10, scroll beyond.
- Background setting in Setting: Dark and Light. Dark is the
  ink battlefield table and stays the default. Light is a
  beige sepia map in Chinese ink style, Jason's pick from
  four candidates, shipped as table-background-light.webp
  and cached for offline play. The choice persists and
  applies live.
- Light scheme readability: ink, muted, and gold darken for
  beige, glass panels lighten, and phase text, thinking
  text, prompt bar, dropdown, name columns, pile and centre
  labels, and empty tiles flip with the scheme. Role colors
  and card faces never change. Strips and pills that sit on
  general art keep their dark ground in both schemes.
- Installed app name tracks the version: WTK v1.27.0.

## v1.26.0: in-person animation order, End Turn strand fixed

- Bumper Harvest: the picker claims the card first, name
  marking it in the popup with a beat to read, then the card
  flies to the picker. The old order flew first and marked
  after.
- Animation sequences audited against in-person play:
  declaration before resolution, claim before taking, reveal
  before consequence, cost before effect, target named before
  impact. The declared card now lands face up in the centre
  before its arrow draws; flight and arrow no longer run in
  parallel.
- End Turn fixed. The v1.25 yield keyed on prompt buttons
  existing, and base Play Phase always has Cancel and
  Confirm, so End Turn stayed tap-transparent for the whole
  Play Phase. It now yields only during a selection in
  progress or a non-Play prompt, and the yield beats the
  inline visibility. Control-state audit: cancel, prompt
  answer, takeover toggle, pause and resume, rotate pause,
  and new game reset all restore working controls; resuming
  from pause revives a takeover answer that woke paused.
- Installed app name tracks the version: WTK v1.26.0.

## v1.25.0: prompt layering audit, Sowing Distrust pick, Final Blow

- Systemic stacking audit: one documented z-index scale in
  styles.css drives every overlay. The prompt bar moved to body
  level, frontmost over the table, dock, End Turn, skill buttons,
  centre row, and piles, with geometry that reserves the End Turn
  column and End Turn yielding while prompt buttons are present.
  Near-opaque prompt background ends centre-label text collisions.
  The action banner yields while the Sowing Distrust or Bumper
  Harvest popup is open instead of printing over it.
- Zhou Yu Sowing Distrust: after choosing a suit, the target
  picks one face-down card from Zhou Yu's hand in a hand-only
  Steal-like popup, and keeps it either way. Bots pick blind.
- Scoring: Final Blow bonus, +3 points for the game-ending
  elimination. The Turncoat never earns it.
- Installed app name tracks the version: WTK v1.25.0.

## v1.24.0: general selection panel enlarged

- The setup panel now occupies about 70 percent of the screen
  (94vw by 78svh) above the table, covering the player panel,
  which has no use during setup. It applies to role assignment,
  Monarch selection, and general selection alike.
- The hamburger and Game Log stay accessible in the top
  corners above the panel; the dropdown and log drawer open
  above it too.
- Confirm sits at the bottom of the panel content and is
  reached by scrolling. The panel scrolls as one, title,
  tiles, detail, then Confirm, so no fixed row consumes
  vertical space.
- Selection tiles grow to 25svh on phones and the detail pane
  widens, so skill descriptions read with minimal scrolling.
- Installed app name tracks the version: WTK v1.24.0.

## v1.23.0: header bar removed, selection UI back to v1.21

- The top 5 percent bar is gone. The hamburger and Game Log
  are independent floating buttons in the empty top-left and
  top-right corners, 44px tall for easy phone touch, clear of
  the top-row generals in both modes. Phase text is small
  plain centred text with no bar behind it. The table band
  reclaims the former header height.
- General selection returns to the v1.21 look: 19svh tiles,
  grid choices, v1.21 detail pane. The v1.22 stacking fix
  stays, so the panel remains topmost with Confirm reachable.
- Installed app name tracks the version: WTK v1.23.0.

## v1.22.0: setup topmost again, hamburger header

- Fixed the general selection screen being covered by the
  player panel, which made Confirm unreachable and the game
  impossible to start. The setup panel was nested inside the
  table, whose stacking context confined it below the dock.
  Setup, the action banner, and the Bumper Harvest and Sowing
  Distrust popups now live at body level and layer over seats
  and dock.
- On phones the setup panel fits the band between header and
  dock, choices run in one row, skill text scrolls inside the
  panel, and Confirm is always inside it.
- Header redesigned: the SANGUOSHA title is gone, a
  three-bar hamburger at the top left opens a dropdown with
  Menu, Fullscreen, and AI Takeover, and the top right has
  one button, Game Log. A gold dot on the hamburger shows
  when AI Takeover is on.
- Installed app name tracks the version: WTK v1.22.0.

## v1.21.1: header buttons tappable during play

- Top bar buttons (Menu, Log, Fullscreen, AI Takeover) get an
  invisible expanded tap target on phones; the visual header
  stays at 5 percent of screen height.
- Decorative and closed layers (animation, banner, centre row,
  thinking text, closed popups, off-screen log drawer) can no
  longer intercept taps, and header stacking is explicit.
- Installed app name tracks the version: WTK v1.21.1.

## v1.21.0: animation gating, arrows, balance, table polish

- Resolution waits for animation: damage, healing, HP loss, card
  takes, and prompts gate behind the arrow, card flight, claw, and
  green border dwell at every speed setting.
- Zhang Liao Assault shows arrows from each target to Zhang Liao.
  Borrowed Sword and Diao Chan Lust draw one continuous chained
  arrow. Cao Cao Entourage shows no arrows at all.
- Installed app name is now WTK v1.21.0, tracking the version.
  Already-installed apps keep their old name until re-added.
- Eight-player bots give the Monarch room in the first 3 rounds:
  non-adjacent Rebels prioritize minister-like players. In 1,000
  self-play games per mode, 8-player Monarch wins rose 39.6 to
  44.9 percent and Monarch-dies-first fell 16.8 to 8.1 percent.
  Five-player results are unchanged.
- Discard pile moved toward the centre, its right edge aligned
  with the End Turn button's left edge; Deck mirrors it.
- "Is thinking" text sits under the thinking general's tile,
  plain text with no glass box.
- Log no longer names hidden hand cards taken by Assault or
  Steal. Public, equipment, and judgement cards stay named.
- Tapping your own general tile shows equipment and judgement
  zone descriptions; tapping equipped equipment shows its text.

## v1.20.0: auto-label roles setting

- New Setting, off by default: Auto-label roles. When on, opponent
  role badges label themselves live from public behavior only.
  Attacking or damaging the Monarch, or hostile directed cards and
  skills at the Monarch, reads Rebel. Attacking a Monarch attacker,
  healing or saving the Monarch, and Negating a Spell aimed at the
  Monarch reads Minister. Attacking a Minister-labeled player or
  helping a Rebel-labeled player leans Rebel; attacking a
  Rebel-labeled player leans Minister.
- Turncoat needs strong evidence: defending the Monarch early, or
  killing the last Rebel, then turning on the Monarch or the last
  Minister. Otherwise the badge stays Unknown.
- A badge set by hand is never overwritten for the rest of that
  game. Turning the setting on mid-game labels from behavior so
  far; turning it off leaves current labels for manual editing.
  Hovering an auto-labeled badge shows the reason.
- Inference lives in src/autolabel.js and consumes the same public
  hostile and helpful observations as the bot suspicion model. No
  hidden role is read.

## v1.19.0: directional arrow policy

- Arrows mark directed person-to-person actions only.
  Cards played to the table or taken from the public
  middle get card flight animation with no arrow:
  Bumper Harvest pickup, Dodge responses, Duel and
  Barbarian Invasion Attack responses, Negation and
  restore Negation, Entourage helper Dodge, Borrowed
  Sword weapon surrender, Lightning and Acedia
  judgement resolution, Peach Garden, Something from
  Nothing, and draw effects.
- Directed actions keep arrows: Attack, Steal, Burning
  Bridges, Duel initiation, Barbarian Invasion and
  Raining Arrows initiator fan, Borrowed Sword chain,
  Deflection redirect, Acedia placement, targeted
  skills, and Peach rescue.
- Influencing: the helper card leaves the helper hand,
  then the arrow runs from Liu Bei to the target,
  because Liu Bei is the source of that Attack.

## v1.18.1: smaller role badge

- The visible role badge shrinks 30 percent at every size,
  Unknown question mark included. The tap target keeps its
  old size as an invisible hit area around the badge, so
  phone tapping does not suffer.

## v1.18.0: role badges and table geometry rebuild

- The role plate becomes a circular badge over the tile
  top-right corner: red mianguan for Monarch, amber lotus
  for Minister, green flame for Rebel, blue eye for
  Turncoat, sliced from the approved badge sheet into
  assets/roles/. Opponents start as a grey question mark;
  clicking the badge opens the same pale dropdown and swaps
  the badge to the chosen symbol. The human badge shows the
  true role and is not clickable.
- The general name box rotates 90 degrees counterclockwise
  into a column left of the tile, top-aligned, reading
  bottom to top. Kingdom banner text rotates 180 degrees
  so its letters face the same direction as the names.
  Tiles rise by the two freed plate heights.
- The player panel shrinks from 35 to 31 percent of screen
  height. The human tile does not shrink, stays equal to
  opponent tiles, and centres vertically in the panel.
  "Your hand" and the cards/hand-limit text are removed;
  hand cards fill the panel height and grow.
- Centre resolving cards grow into the freed middle and
  clear the top tiles. Deck and Discard keep their
  inside-seat positions, clear of tiles.

## v1.17.3: darker Minister colour

- Minister role text changes from #E6B422 to #D98A16 for
  stronger contrast on the pale liquid glass role mark.
  The colour remains flat text only, with identical shared
  role boxes. Monarch #C82828, Rebel #2E8B57, and Turncoat
  #2B5B84 are unchanged. The exact four role colours remain
  defined once as CSS variables and flow to role marks, the
  dropdown, setup, home mode cards, Stats, game over, log
  mentions, and scoring text.
## v1.17.2: resolution popups centred

- Bumper Harvest and Sowing Distrust suit selection now sit
  at the centre of the screen instead of the top, so they no
  longer cover the top-row generals. Both cap their height
  to the viewport and scroll internally when tall.
- Audited every other popup: Stargazing, take-card,
  choose-option, card inspection, Menu, Game Rule, Setting,
  Stats, and game over already centred. The role dropdown
  stays anchored to its tile, the log stays a drawer, and
  the action banner keeps its top slot above the popups.

## v1.17.1: pentagon banner, rotated kingdom name, orb order

- The kingdom banner is now an upside-down pentagon: flat
  top, vertical sides, bottom tapering to a center point.
  The gold rod is gone. The kingdom name reads as one
  all-caps word, WEI, SHU, WU, or QUN, rotated 90 degrees
  down the banner instead of upright letters stacked.
- Health orbs empty from the top down when health is lost.
  The last remaining health is the bottom orb above the
  hand-count badge. Orb colours by current health are
  unchanged.

## v1.17.0: kingdom banner, bottom-adjusted health orbs

- The kingdom rail is gone. Each general tile carries a
  hanging house banner over its top-left corner: a gold rod
  across the top, kingdom-coloured cloth (Wei blue, Shu
  red, Wu green, Qun grey) with WEI, SHU, WU, or QUN reading
  down it, and a notched tail. Art expands into the space
  the rail held. Selection tiles stay pure art.
- Health orbs form a bottom-adjusted column at the tile's
  bottom left, extending up from the hand-count badge
  without overlapping it. Orb colours are unchanged. Six-
  and seven-orb generals step the orb size down so the
  column fits the tile height and clears the banner.
- Equipment strips shift right of the orb column and
  delayed Spell boxes sit right of the banner, so nothing
  collides at phone tile size.

## v1.16.0: QUN rail, proportional borders, matched prompt height

- The kingdom rail reads QUN instead of NEUTRAL, and QUN
  applies wherever the kingdom shows: the tile rail, the
  inspection sheet, and the general selection detail. Rail
  text, orbs, and gaps size from the tile itself, so seven
  health orbs, Hua Xiong as Monarch included, always fit
  with the kingdom text clear of them.
- Active player, target, chosen, eligible, and selected
  card borders scale with screen height instead of a fixed
  pixel weight: thinner on phones, the established weight
  on desktop. Glow blur, spread, and alpha soften to match.
  Border colours are unchanged.
- Confirm and Decline shrink, the prompt box shrinks
  further, and End Turn matches the prompt box height
  exactly, aligned in the same band above the player panel.

## v1.15.0: equal opponent spacing, lowered piles, smaller arrowhead

- Deck and Discard piles move down, below the top-row
  stacks, so they never overlap a general tile. They stay
  inside seat 2 and seat 8 toward the centre, above the
  prompt bar and the End Turn zone, symmetric left to right.
- Seat 3 and seat 7 move toward the centre. All seven
  opponents share one equal centre step from seat 2 to
  seat 8, so adjacent gaps match along the whole arc.
  Five-player divides the same span by three. Tiles stay
  equal to the human tile.
- The action indicator arrowhead shrinks by 50 percent:
  length, spread, stroke widths, and jitter all halve.
  The brush shaft and wipe animation are unchanged.

## v1.14.0: middle-row neighbours, equal tiles, full equipment names

- Seat 2 and seat 8 occupy the middle row at the two ends,
  centred at 58 percent of the table band, in 8-player and
  5-player alike. The Deck pile sits inside the left middle
  general and the Discard pile inside the right middle
  general, toward the centre on the same row. Discard stays
  above the End Turn zone. The top row keeps its arc and
  anchor rules, respaced for the larger tiles.
- Opponent general tiles match the human general tile size
  exactly, in both modes. In 8-player the human tile caps by
  viewport width so five tiles across the top never overlap
  on narrower screens; all eight tiles stay equal. Name and
  role type grow with the tiles. Centre resolving cards
  shrink a step on touch screens to clear the taller top row.
- Equipment strips shrink their icon and text much further so
  the full equipment name shows, wrapping inside the strip
  with no ellipsis, Eight Trigrams Formation included. The
  suit-rank badge drops its space. Four strips plus a delayed
  Spell still fit the tile height.
- The role mark font matches the general name font, and the
  role box height matches the name box. Both scale with tile
  width in one aligned column, opponents and human alike.

## v1.13.0: corner piles, aligned plates, ink mountains icon

- Deck and Discard unstack to the lower corners. Discard sits
  stationary at the far right, above the End Turn button and
  below the right side general. Deck mirrors it at the far
  left. Both piles keep the 5:7 ratio, side generals anchor
  above them, and card flights target the new positions. The
  centre resolving row keeps its space.
- Equipment strips scale with tile width and stack cleanly at
  8-player phone size. Icon, suit-rank, and detail never
  shrink; the name takes the remaining width. A fully
  equipped general plus a delayed Spell fits the tile height.
- Name plate type shrinks further so the longest names,
  Sun Shangxiang included, fit inside the tile-width plate
  with no overflow and no ellipsis.
- The prompt bar is thinner again, with proportional type and
  28px Confirm and Decline buttons.
- The role mark matches the tile width, centres its text,
  uses much smaller type, and shares the name plate height.
  Role mark, name plate, and tile form one aligned column for
  opponents and the human alike.
- Eight-player top row ends move further inward. Each end
  general's outer edge sits just inside the side general's
  inner edge, the five respace evenly between those anchors,
  and the arc stays symmetric.
- The app icon becomes the ink mountains artwork, installed
  at 192 and 512. The charcoal swirl and other alternates stay
  filed in `icons/`. Installed home-screen apps may need
  removal and re-add to show the new icon.

## v1.12.0: seating arc, name plates, slimmer prompt

- End Turn is smaller and shifted left, offset inward by the
  neighbouring side tile width plus a margin, so it never
  covers that general in 5-player or 8-player, phone to
  desktop. The prompt box is slimmer with smaller type, and
  Confirm, Decline, and End Turn share the smaller scale while
  staying 32px tall for thumbs. The prompt width cap keeps it
  clear of the End Turn corner and the side tiles.
- Eight-player seating forms an arc. The top five generals sit
  at equal 20 percent spacing across the full width with the
  ends pulled inward, following a shallow curve with the
  centre highest. The two side generals sit lower at the
  edges, so all seven opponents read as one arc.
- General name plates move above the tile, below the role
  mark, at exactly tile width. Type scales with tile width so
  full names always show with no ellipsis, and names no longer
  cover the art. Delayed Spell boxes move to the tile top.
  Opponent tiles shrink slightly on touch screens to fund the
  added plate height.

## v1.11.1: card oval regression fix, panel at 35 percent

- Fixed giant blank oval hand cards. Container query units on
  the card element itself resolve against the viewport, not
  the card, so v1.11.0 padding, border, and corner radius
  ballooned to viewport scale. Card box measures now use
  bounded clamps; only card internals use container units, so
  proportional text stays and faces render normally.
- The player panel takes the bottom 35 percent of screen
  height on touch landscape, flush to the bottom edge.
  Desktop follows 35 percent capped at 262px.

## v1.11.0: proportional cards, Stargazing drag, hand stacking

- A card is one grouped unit. The card element is a container
  and every internal measure uses container query units, so
  suit, rank, name, art, type, and range scale proportionally
  with the card at hand, centre, popup, and flying sizes. Long
  names such as Something from Nothing stay inside the card.
- The role marking dropdown uses pale white liquid glass with
  black Unknown text, so every role colour reads on the table.
- Stargazing popup sizes to its content. Cards drag with the
  pointer, lift and follow, highlight the target slot, and
  swap with a glide animation. Tap then tap still works.
- Hand cards overlap with auto-adjusted spacing once they
  outgrow the panel, filling its width up to 10 cards, right
  card over left. Beyond 10 the row scrolls sideways at the
  same spacing.
- The player panel takes 30 percent of screen height on touch
  landscape, capped at the desktop dock size. The table band
  gains the freed space.

## v1.10.1: skill button text and centre row spacing

- Skill button names fit inside their buttons at every size.
  Type scales with the actions column, multi-word names wrap,
  and long single words such as Equilibrium hyphenate instead
  of extruding past the button edge. End Turn is bounded the
  same way.
- Centre resolving cards carry a clear gap between them.
  Overlap returns only when four or five responses crowd the
  row.

## v1.10.0: table layout rebuild

- End Turn sits outside the player panel, above it and
  right-aligned to the panel edge, away from the skill buttons
  stacked inside the panel on the right.
- The top panel takes 5 percent of the vertical screen, with
  smaller type, on phone and desktop alike.
- Every playing card is a realistic 5:7 ratio with uncropped
  art: hand, centre row, popups, Bumper Harvest, take-card,
  judgement reveals, and flying clones. The dock keeps its
  height, cards narrow to the ratio, and the human tile zone is
  reserved so no card overlaps it.
- The player panel sits flush to the bottom of the screen, safe
  area inside its padding.
- General selection tiles are pure art. Name, kingdom, and
  health show only in the detail panel. Step 3 adds
  "You are [Role]" beside the Monarch line.
- Opponent tiles and centre cards shrink toward professional
  reference proportions, the prompt becomes a compact line, and
  the table gains breathing room. The log stays a drawer.

## v1.9.1: adaptive layout for all phones

- The landscape layout is fully adaptive. One rule set covers
  coarse-pointer landscape at every height, small phones through
  large phones, wide foldables, and tablets, with every size a
  continuous function of viewport height or width, bounded by
  legibility and tap-target floors and desktop-size caps. No
  device dimensions are baked in, and the old 500px boundary no
  longer switches layouts.
- Sizing uses the small-viewport height unit, so browser
  toolbars showing and hiding never resize controls mid-game.
- Fixed popups pad by all four safe-area insets, so notches,
  punch-hole cameras, and gesture bars never cover controls in
  either landscape direction.

## v1.9.0: phone landscape layout

- Short landscape phones (iPhone 13 at 844x390 and similar) get a
  height-driven layout: tiles, hand cards, center cards, prompt
  bar, home screen, setup, and popups scale to the viewport
  instead of forcing desktop dimensions into it. Desktop layout
  is unchanged.
- The rotate prompt covers every screen in portrait, home
  included, and the game auto-pauses until landscape returns.
- Setup panels sit low in the empty centre between the top seats
  and the hand dock, on desktop and phone alike, with Confirm
  sticky and reachable.

## v1.8.5: role colors consistent everywhere

- Role text colors are exactly Monarch #C82828, Minister #E6B422,
  Rebel #2E8B57, and Turncoat #2B5B84, defined once as CSS
  variables. Text only; every role box shares identical styling.
  Unknown stays neutral.
- Applied on every surface: speculation tag, role popup, start
  legend and mode boxes, setup, prompt bar, banners, log,
  inspection sheet, game-over table and score breakdown, Stats
  role cards, general table, records, recent-form dot borders,
  and the Game Rule view. Stats previously colored only Minister.

## v1.8.4: Minister box matches other roles

- Minister role boxes use the identical background, border, shape,
  and shadow as Monarch, Rebel, Turncoat, and Unknown. Only the
  text color differs: flat metallic gold, #D3AF37.

## v1.8.3: Minister gold text

- Minister is flat metallic gold text, #D3AF37, on the standard dark
  glass box. The gold gradient and gold-filled box are removed.
## v1.8.0: scoring system and points chart

- Every completed game scores points under Jason's rubric, now the
  Scoring section at the end of RULEBOOK.md and the in-app Game
  Rule view: win +20, Turncoat win +10 bonus, winning streak +3
  per win in the streak, loss -10, elimination +5, elimination at
  1 HP +2 bonus, first elimination +3, being eliminated -5,
  damage dealt +1 per point, HP lost -1, HP recovered +1, save
  +2, Monarch save +4 in total, turns stayed alive +1 up to +10,
  Negations for you or an ally +1 up to +10, Attacks dodged +1
  up to +10.
- The game over screen shows the score breakdown line by line,
  the game total, and the running lifetime total above the stat
  table. AI Takeover games score like other games.
- Stats gains lifetime points, average points per game, and best
  single-game score, plus a per-mode points line chart directly
  below the overall summary. Five-Player and Eight-Player lines
  share one timeline, with a cumulative and per-game toggle.
  Games recorded before scoring sit out the points totals and
  chart, with a footnote counting them.
## v1.7.0: painted claw damage, speed dial, cross-game Stats

- Damage now rakes three tapered deep-red ink strokes across the
  tile, top-right to bottom-left, with dry-brush notched edges and
  ink flecks. The neon glow line is gone. The tile still jerks
  down-left and back, and pause and speed settings apply.
- Bot reaction speed dial is exactly 0.25x, 0.5x, 0.75x, 1x,
  1.5x, 2x, 4x, 8x, 16x. The default 1x keeps the old Slow 0.5
  pace. Saved speeds migrate to the nearest new level.
- Home page gains a Stats button between Confirm and Fullscreen.
  Completed games persist in localStorage under a versioned schema,
  recorded once per game. AI Takeover games record with takeover
  marked; games abandoned through Home do not record.
- Stats screen: mode tabs for All, Five-Player, and Eight-Player;
  games, wins, and win rate per mode; current and best win streaks;
  recent form as W/L dots; a rolling 10-game win-rate trend chart;
  role games and win rates; most played and best general
  highlights; personal records for damage, eliminations, survival,
  and saves; and a general table with times played, roles, W-L,
  win rate, damage dealt and received, HP recovered, and average
  turns before elimination or winning. Empty state invites the
  first game. Reset sits at the bottom behind a confirmation.

## v1.6.0: card-take flights, AI Takeover, auto skip Negation

- Card gains fly on a structured engine cardTaken event instead of
  log parsing. Cao Cao's Treachery card leaves the center row toward
  his hand and never appears in the discard pile or its animation.
  Sima Yi's Retaliation card flies from the damage source, face-down
  from a hand, face up from equipment or judgement zones. Steal,
  Assault, Legacy, Benevolence, Jealousy of God, Goddess of Luo
  River, Axe of Insanity equipment moves, and the Borrowed Sword
  weapon give share the same flight.
- The Pause button is now AI Takeover. Menu still pauses. While
  takeover is on, a bot plays the human seat through the same AI,
  animations, arrows, and pacing as other bots, playing the human
  role to win from public information plus his own hand and role.
  A prompt already open is answered by the bot at bot pace.
  Toggling off returns control at the next decision. A new game
  starts with takeover off.
- New Setting, on by default: Auto skip Negation on my own Spells.
  The human is not asked to Negate a beneficial Spell he played
  himself (Steal, Burning Bridges, Duel, Barbarian Invasion,
  Raining Arrows, Peach Garden, Bumper Harvest, Something from
  Nothing, Borrowed Sword). Acedia, Lightning, and Starvation
  always prompt, whoever played them, and the restore window after
  a bot Negates his Spell prompts normally.

## v1.5.1: Yin-Yang Swords activation

- Zhen Ji attacking Cao Cao with Yin-Yang Swords appeared to do
  nothing. Gender data for all 30 generals was correct and the
  engine branch existed, but a bot target resolved instantly with
  only a log line: no banner, no arrow, no pause, and the discard
  branch had no animation. Activation now logs explicitly, paces
  the bot choice, and the UI shows a directional arrow and a
  banner naming the choice before the Dodge decision. The gender
  check also falls back to the general record. Regression tests
  cover both branches, male versus female, same-gender silence,
  and gender data against GENERALS.md.

## v1.5.0: end-of-game stat report

- The game over screen reveals every role and shows a stat table, one
  row per player with general and role, the human row highlighted.
  Columns: damage dealt, damage received, eliminations, HP recovered,
  saves, Attacks landed/played, and Dodges dodged/played. Play again
  starts a fresh game in the same mode. Home returns to the start
  screen. The table scrolls so 8-player fits a landscape phone.
- Stats track from engine events for bots and the human alike and
  reset each game. Definitions: self-inflicted and sourceless damage
  credit no dealer; HP loss counts as received, never dealt; HP
  recovered is actual HP regained, capped at max; a save is each
  Peach or First Aid card played on a dying player, rescue or not;
  Attacks played includes converted, Serpent Spear, Borrowed Sword,
  Duel, Barbarian Invasion, and Influencing Attacks, with a
  multi-target Attack counting once and landing once if any target
  takes damage; a successful Eight Trigrams Formation judgement
  counts as a Dodge played and, against an Attack, an Attack dodged.
  Entourage and Influencing credit the helper who played the card.

## v1.4.4: fifth playtest round

- Damage slash root cause found: it animated strokeDashoffset through
  element.animate with numeric keyframes. Browsers drop unitless
  lengths for that property, so the offset stayed at full length and
  the slash never appeared. It now draws on by requestAnimationFrame
  setting the attribute, thicker with a glow and light edge, visible
  over a second at 1x, tile jerking at the same time. Damage also
  fires from a structured engine event instead of log parsing.
- Sowing Distrust shows a public popup with the four suits. The
  chosen suit gets a gold border and holds briefly before the
  revealed card resolves, for human and bot choosers alike.
- Borrowed Sword prompt reads "[Caster] plays Borrowed Sword on you
  to attack [Victim]. Play an Attack?" with select-then-Confirm and
  Decline. The log line matches.

## v1.4.3: fourth playtest round

- Damage animation rebuilt: a steep dark red slash runs from the
  top-right corner of the general tile to the bottom-left corner,
  and the tile jerks down-left and back at the same time. The jerk
  re-applies across seat re-renders, which used to wipe it within a
  frame on bot tiles. Self Sacrifice now slashes too.
- Card faces carry no text shadow. The center row inherited one from
  its container; hand, center, and popup cards are clean now.
- The log appends new entries without moving a scrolled-up reader.
  It auto-scrolls only when pinned to the bottom, and a New entries
  pill offers the jump back down.
- Drawn cards fly face-down from the deck into the hand or tile:
  Something from Nothing, draw phase, and skill draws.
- Pause button at the top right. Opening Menu pauses too. Bots,
  animations, and pacing timers hold while paused, and human
  prompts wait. Resume from the pause button or Menu Resume.

## v1.4.2: third playtest round

- One sans-serif font stack across the whole game: start screen, setup,
  table, prompts, popups, log, menu, rules, settings, cards, and tiles.
  The old Georgia serif and the monospace rules code font are gone.
- Judgement reveals look like a normal card pulled from the deck. The
  flying clone now renders at final center-card size and scales by
  transform; before, it rendered at deck-pile width with fixed font
  sizes, so rank and suit ballooned as it grew. Covers delayed Spells,
  Eight Trigrams Formation, Cavalry, Staunchness, Goddess of Luo
  River, and Necromancy replacement. Take-card flights got the same fix.
- Bot reaction speed rebalanced to nine levels: 0.25x, 0.4x, 0.6x,
  0.8x, 1x, 1.25x, 1.6x, 2.5x, 4x. The new default 1x is the old
  Slow 0.5 pace. Old saved choices migrate to the nearest new level.
  The setting drives bot pacing, border dwell, arrows, card flights,
  and CSS card animation consistently.

## v1.4.1: second playtest round

- Step 1 Role Assignment holds on a Confirm button again.
- Monarch selection always shows Cao Cao, Liu Bei, and Sun Quan on the
  top row in that order, with the 2 drawn generals below.
- Step 3 general selection is simultaneous. Bots choose silently from
  disjoint options, and every general reveals at once after the human
  confirms.
- Prompt and skill description text wraps in full. No ellipsis.
- Stolen and taken cards fly from the target straight into the
  receiving hand. They never enter the center resolving row.
- Bots wait for animations to finish, with a minimum green-border
  dwell on each decider before he acts.
- Directional brush arrows fixed. Resetting the effects layer deleted
  the SVG arrow layer, and the clip path resolved in screen
  coordinates. Both are fixed, with a defensive recreation.
- Damage slash runs at once in parallel, larger and longer, instead
  of queueing behind card flights.
- Lust text in GENERALS.md and in game now states hand or Equipment
  Zone explicitly.
- Center card row moved down above the prompt bar and bounded by
  viewport height, clear of the top generals in 5-player and
  8-player layouts.

## v1.4.0: playtest fixes

- Kingdom Wars documents removed from the bundle and archived outside the project.
- Response prompts select first, Confirm plays. Skip Negation for the named Spell remains.
- Green active border follows the current decider. Red brush directional arrows show actor to target, including multi-target, chained, and Monarch-skill actions. Damage shows a slash and tile nudge. Played cards fly to a multi-card center row; deck and discard stack vertically at the side. Log stays reachable during popups.
- Benevolence and other active-skill selection flows fixed. Bumper Harvest shows all revealed cards and every pick in one popup.
- Eight Trigrams Formation triggers once per Dodge instance; a failed judgement then requires a real Dodge.
- Bots price defenses when targeting: no black Attack into Nio Shield without a genuine payout, Eight Trigrams and hand size and conversion skills factored into expected value.
- Skill audit across all 30 generals; prompt data and conversion labeling fixed.

# Changes in v1.3

Bot balance tuning only. No rules, card data, skills, or rulebook text
changed. Jason approved three levers: smarter Minister and Turncoat
bots, better Rebel identification, and role and seat aware drafting.

- Ministers focus the most suspected Rebel, avoid likely allies, save
  Peach and Negation for the Monarch, and spend Negation only on
  serious Spells against a healthy Monarch. Monarch and Minister bots
  press harder in 8-player games and finish low-health suspected
  Rebels. The Monarch rescues a likely Minister more readily.
- The Turncoat shields a weak Monarch, hunts Rebels while the Monarch
  is pressured in 8-player games, conserves cards for the endgame, and
  turns on the Minister side once Rebels thin out. In 5-player games
  the Turncoat pressures a strong Monarch instead of shielding him.
- Suspicion weights rose: attacking the Monarch, rescuing a Rebel,
  Negation patterns, and kills all read louder, so the Monarch side
  wastes fewer cards on wrong targets. Rebels recognize each other
  faster in 5-player games and burst a low Monarch instead of
  declaring early against a healthy one.
- Drafting reads role and seat: a Rebel beside the Monarch takes an
  aggressive general, a Minister takes a protective general and
  avoids matching the Monarch kingdom in 8-player games where the
  match reveals him, the Turncoat takes a survivor, and the Monarch
  favors a Monarch-skill general.
- Negation discipline and Lightning placement improved for all bots.

Self-play, 1000 games per mode, standard seed set. Baseline v1.2:
5-player Monarch 56.4, Rebel 27.6, Turncoat 16.0; 8-player Monarch
30.1, Rebel 65.4, Turncoat 4.5. v1.3: 5-player Monarch 56.2, Rebel
26.3, Turncoat 17.5; 8-player Monarch 39.2, Rebel 57.1, Turncoat
3.7. The 8-player Rebel dominance eased but did not fully close, and
5-player still leans Monarch. Further gains likely need either
deeper bot search or a house-rule option, which Jason has not
approved.

# Changes in v1.2

Jason's answers to the remaining v1.1 clarifying questions, applied to
code and to GAMECARDS.md, GENERALS.md, and RULEBOOK.md.

- Dying rescue starts from the current turn player, per the rulebook.
  Jason reversed his Q19 answer (item 1).
- Kirin Bow resolves when dealing damage, before HP deduction, Dying
  resolution, and on-damage retaliation, and before Pan Feng (item 2).
- A Shu helper may use Serpent Spear for Liu Bei through Influencing,
  human and bot (item 3).
- Braveheart is hand-only. Zhao Yun with Serpent Spear may discard 2
  hand cards as an Attack and convert it to a Dodge through Braveheart,
  human and bot (item 4).
- Cultivation and Lust GENERALS.md lines now state the confirmed timing
  and selection order (item 5).
- The Negation skip button reads "Skip Negation for [Spell name]" and
  stays in force for later targets (item 6).
- Benevolence heal spent at full HP confirmed and stated in
  GENERALS.md (item 7). Q37 and Q38 confirmed (item 8).
- Typo fixes: Yin-Yang Swords, Rattan Armor, Spell cards section heads,
  and Attack in place of Strike in the trigger orders. Thunder Strike
  skill name unchanged.
- In-app rules regenerated from RULEBOOK.md. Service worker cache
  bumped to sanguosha-v3.

# Changes in v1.1

Jason's answered QUESTIONS.md and edited GAMECARDS.md, GENERALS.md, and
RULEBOOK.md are now the project source of truth. Every answer was checked
against the code; the items below changed behavior. Answers not listed
already matched v1.0.

## Rules and engine

- Draft: only the Monarch's unpicked generals return to the pool.
  Non-Monarch option sets are dealt disjoint, so no two non-Monarch
  players see the same general (Q2).
- Negation: multi-target Spells offer a Skip Round button. After Skip
  Round, no Negation prompts for other targets; the prompt returns when
  the effect reaches you, before your Dodge or Attack response (Q5).
- Borrowed Sword: the victim may be the caster (Q9).
- Attack order: Deflection, Cavalry, Yin-Yang Swords, armor check, Dodge.
  Green Dragon Blade follow-ups target the redirected player (Q10, Q11).
- Rock Cleaving Axe: the 2-card cost comes from hand or equipment zone
  and cannot include the Axe itself (Q13).
- Sky Piercing Halberd: targets resolve in seating order
  counterclockwise from the source (Q15).
- Dying rescue order starts from the dying player (Q19).
- Conversion skills read hand and equipment zone: First Aid, Empress
  Dowager, God of War, Ambushment, Captivating (Q20, GENERALS.md).
- Entourage and Influencing: helpers are asked starting next to the
  Monarch; a Wei helper may use Eight Trigrams Formation for Cao Cao
  (Q22).
- Dauntless triggers in the Final Phase, after the turn player's own
  Final Phase skill, and Yue Jin chooses the equipment discarded (Q24).
- Sowing Distrust: suit choice and the taken card are shown publicly
  (Q25).
- Lust: selection order decides the Duel initiator; the second selected
  male plays Attack first. No separate prompt (Q26).
- Cultivation: normal Spells only, drawn when using the Spell after
  target selection and before resolution. Delayed Spells do not trigger
  it (Q28).
- Triumphant: attacker at full health auto-draws with no prompt. Kirin
  Bow resolves before Pan Feng. Pan Feng's Axe of Insanity now actually
  triggers; v1.0 checked the wrong skill name (Q34).
- Benevolence and Equilibrium: gold skill buttons like Braveheart.
  Benevolence selects cards, then a target, then Confirm, repeatable.
  Equilibrium selects hand or equipment cards, then Confirm (Q36).
- Peach Garden art renamed to assets/cards/peach-garden.webp (Q39).
- Skill and card text synced to Jason's wording, including Retaliation
  zones, Deflection, Dauntless, Rock Cleaving Axe, and Kirin Bow.

## Menu

- Game Rule button opens the full rulebook in the app, scrollable and
  offline, including the Attack and Damage trigger orders.
- Setting button opens settings. First control: Bot reaction speed
  (Slow, Normal, Fast, Very fast), saved on the device and applied live.

## Verification

- 37 tests pass, including 18 new audit tests for the answers above.
- 200 self-play games (100 per mode) all end with a winner and conserve
  all 108 cards. Monarch 41.5%, Rebel 49.0%, Turncoat 9.5%.
  8-player Rebels still run strong at 71%; balance tuning is open.

## v1.3.1: direct-open fix

index.html now loads one classic script, src/bundle.js, generated from the
module sources by tools/bundle.mjs. ES module imports are blocked when a
page is opened from disk, which left every button dead. The game now runs
by double-clicking index.html, from a local server, and on GitHub Pages.
