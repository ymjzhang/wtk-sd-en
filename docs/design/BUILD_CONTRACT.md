# Build contract v1.0

Two builders work in parallel against this contract. Do not change the
interface without noting it in your report.

## Files owned

- Engine builder: `src/data.js`, `src/engine.js`, `src/ai.js`,
  `tests/data.test.js`, `tests/engine.test.js`, `tools/selfplay.mjs`,
  `QUESTIONS.md` (mechanics ambiguities found while implementing).
- UI builder: `index.html`, `styles.css`, `src/app.js`,
  `manifest.webmanifest`, `sw.js`.
- Coordinator integrates, runs self-play, writes README, zips.

## Data (`src/data.js`)

Exports:

- `SUITS`: `{ spade:{symbol:"♠",red:false}, heart:{...red:true}, club, diamond }`
- `rankLabel(rank)` -> "A","2".."10","J","Q","K"
- `GENERALS`: 30 Standard generals from GENERALS.md, Jason's wording for
  skill text (fix only obvious typos: obstains->obtains, playe->player,
  distributes->distribute). Fields: `id` (slug, e.g. "cao-cao", "zu-chu"),
  `name`, `kingdom` ("Wei"|"Shu"|"Wu"|"Qun"), `gender` ("Male"|"Female"),
  `maxHp`, `art` ("assets/generals/<slug>.webp"),
  `skills`: `[{name, text, monarch?:true, passive?:true}]`.
- `CARD_INFO`: map name -> `{type:"Basic"|"Spell"|"Equipment",
  subtype?:"Weapon"|"Armor"|"Mount", range?, mount?:"+1"|"-1", delayed?:bool,
  art:"assets/cards/<slug>.webp", text}` for all 32 names in GAMECARDS.md
  Standard section. Names: Attack, Dodge, Peach, Duel, Burning Bridges,
  Steal, Negation, Barbarian Invasion, Raining Arrows, Peach Garden,
  Bumper Harvest, Borrowed Sword, Something from Nothing, Lightning,
  Acedia, Zhuge Crossbow, Yin-Yang Swords, Blue Steel Sword,
  Green Dragon Blade, Serpent Spear, Rock Cleaving Axe,
  Sky Piercing Halberd, Kirin Bow, Frost Sword,
  Eight Trigrams Formation, Nio Shield, Jue Ying, Da Wan, Red Hare,
  Lightning Hoof, Di Lu, Zi Xing.
- `buildDeck()`: 108 cards exactly per GAMECARDS.md suits/ranks.
  Card: `{uid, name, suit, rank, type, subtype, range, mount, delayed, art}`.
- `IDENTITIES`: `{5:["Monarch","Minister","Rebel","Rebel","Turncoat"],
  8:["Monarch","Minister","Minister","Rebel","Rebel","Rebel","Rebel","Turncoat"]}`
- `MONARCH_DRAFT_NAMES = ["Cao Cao","Liu Bei","Sun Quan"]`

## Engine (`src/engine.js`)

Exports `Game`, `seededRng(seed)`, `cardLabel(card)`.

`new Game({adapter, rng, playerCount=5, humanSeat=0, allBots=false})`

State the UI may read (plain objects, mutated in place):

- `game.players`: array in seat order. Seat order is counterclockwise turn
  order: next turn is `(seat+1) % n` skipping dead. Player:
  `{seat, name (general name), general (GENERALS entry), kingdom, gender,
  role, roleRevealed, hp, maxHp, hand:[cards], equipment:{weapon,armor,
  plusMount,minusMount}, judgement:[cards], alive, isHuman, attackedThisTurn}`
- `game.deck` (array, top = end), `game.discardPile` (top = end),
  `game.currentSeat`, `game.phase` (string), `game.turnCount`,
  `game.winner` (null or {side:"Monarch"|"Rebel"|"Turncoat", text}),
  `game.logLines` (strings), `game.lastPlayed` ({card, bySeat} or null),
  `game.setup` ({step, humanRole, monarchSeat, monarchGeneral} during setup)
- `game.distance(fromSeat,toSeat)`, `game.attackRange(seat)`,
  `game.canAttack(fromSeat,toSeat)`

Flow: `await game.run()` runs setup then turns until winner.
Setup order: assign seats/roles (human seat fixed, Monarch seat random),
Monarch drafts first, then others. Adapter hooks during setup:

- `adapter.onSetup(info)` called at each step; info:
  `{step:1|2|3, humanRole, monarchSeat, monarchGeneral|null}`.
  Return value ignored; UI just renders. For step 2 when human is not
  Monarch, monarchGeneral is set so UI can show it by default.
- `adapter.humanPickGeneral(options, context)` -> Promise<generalId>.
  options: array of GENERALS entries. context: `{role, monarchGeneral}`.
  Monarch human gets Cao Cao/Liu Bei/Sun Quan + 2 random; Minister/Rebel 3;
  Turncoat 4. Bots pick with AI general preference. Unpicked return to pool.

All human decisions during play go through one channel:

`adapter.ask(prompt)` -> Promise<answer>. Prompt kinds:

1. `{kind:"playAction", seat, actions:[action]}` Human Play phase, repeated
   until End Turn. Action:
   `{id, label, cardUid|null, asName|null, skillName|null,
   targetSeats:[...]|null, minTargets, maxTargets, needsCards?:n,
   cardUids?:[...]}` where targetSeats lists legal targets (null = no
   target needed), asName = conversion (e.g. Dodge as Attack via
   Braveheart, black card as Burning Bridges via Ambushment).
   Skill actions (Benevolence, Equilibrium, Self Sacrifice, Prodigal
   Healer, Betrothment, Lust, Sowing Distrust, Serpent Spear conversion)
   appear as actions with skillName set; needsCards says how many extra
   hand cards to select (answer.cardUids).
   Answer: `{actionId}` or `{actionId, targets:[seats], cardUids:[...]}`,
   or `{endTurn:true}`.
   Engine re-asks after each action with fresh legal actions. Cards that
   cannot be used simply have no action (UI greys them; Peach at full HP
   has no action).
2. `{kind:"respond", seat, need:"Dodge"|"Attack"|"Peach"|"Negation",
   count, sourceSeat, cardName, options:[{cardUid, asName}]}` Answer
   `{cardUids:[...]}` (may be empty = decline; for count>1 e.g. Lv Bu,
   collect count cards across repeated asks or one ask with count).
   Include conversion options (Braveheart, God of War, Empress Dowager,
   First Aid, Eight Trigrams as option {cardUid:null,asName:"Eight Trigrams"}).
   Also Monarch-skill asks: need Dodge/Attack with `viaMonarchSkill:true`
   to same-kingdom players.
3. `{kind:"yesNo", seat, skillName, text}` preparation/final/trigger
   skills (Stargazing, Goddess of Luo River, Divine Wisdom, Beauty
   Outshining the Moon, Dauntless, Retaliation, Staunchness, Treachery,
   Legacy distribution is kind 7, Necromancy is kind 4, Jealousy of God,
   Heroic, Assault choice, Bared Bodied, Composure, weapon triggers:
   Green Dragon Blade, Rock Cleaving Axe, Kirin Bow, Frost Sword,
   Yin-Yang Swords target choice, Deflection, Cavalry, Triumphant).
   Answer `{yes:boolean}`.
4. `{kind:"chooseCards", seat, title, min, max, from:"hand"|"equipment"|
   "handOrEquipment", cardUids:[legal uids]}` discard phase, skill costs,
   Necromancy replacement card, Equilibrium, Betrothment cost, Lust cost,
   Rock Cleaving Axe cost, Deflection cost, Dauntless cost.
   Answer `{cardUids:[...]}`.
5. `{kind:"chooseTarget", seat, title, targetSeats:[...]}` Deflection
   redirect, Prodigal Healer target if not in playAction, Legacy is kind 7,
   Borrowed Sword victim, Lust pair is two asks, Assault targets,
   Retaliation is kind 6, Pan Feng equipment move choice is kind 8.
   Answer `{target:seat}`.
6. `{kind:"takeCard", seat, targetSeat, title, mode:"steal"|"discard"|"take"|
   "assault"}` Steal/Burning Bridges/Retaliation/Assault popup: UI shows
   target hand face-down (count only), equipment zone, judgement zone.
   Answer `{zone:"hand"|"equipment"|"judgement", cardUid}` where cardUid
   is null for hand (engine picks random) and the chosen uid otherwise.
7. `{kind:"distribute", seat, title, cards:[card...], targetSeats:[...]}`
   Guo Jia Legacy. Answer `{assignments:[{cardUid, target}]}`.
8. `{kind:"chooseOption", seat, title, options:[{id,label}]}` suit choice
   (Sowing Distrust), Yin-Yang Swords choice, Triumphant heal-or-draw,
   Pan Feng discard-or-equip, Bumper Harvest pick (options carry cardUid),
   Frost Sword zone picks reuse kind 6 twice.
   Answer `{optionId}`.
9. `{kind:"stargazing", seat, cards:[card...]}` 2x5 popup per prototype.
   Answer `{top:[cardUids in draw order], bottom:[cardUids]}`.
10. `{kind:"revealSuit"...}` not needed; Sowing Distrust uses kind 8.

`adapter.onState(game)` after every visible change.
`adapter.delay(ms)` pacing between bot actions (skipped when allBots).
`adapter.onGameOver(winner)` optional.

Bots: all decisions internal, using `src/ai.js` heuristics. In allBots mode
adapter.ask is never called and delay is skipped. Self-play must finish
200 games fast (no timers).

Rules: RULEBOOK.md + GENERALS.md + GAMECARDS.md are ground truth.
Monarch +1 maxHp in 5p and 8p. Counterclockwise from Monarch.
Negation chains per target for multi-target spells (Peach Garden, Bumper
Harvest, Barbarian Invasion, Raining Arrows negatable per player);
delayed spell Negation: Lightning negated passes to next player without
judgement; Acedia negated is discarded. Dying: Peach rescue asked in turn
order starting current player; Hua Tuo First Aid red as Peach outside own
turn; Wine not in Standard deck. Death rewards/penalties per rulebook.
Win checks immediate.

## AI (`src/ai.js`)

Original heuristics in the spirit of noname (study, do not copy):
identity suspicion from public actions (attacking Monarch, healing,
Negation use, kills), attitude values, card keep-values, target scoring,
response saving (Dodge/Peach/Negation thresholds by HP and role),
equipment/distance awareness, kill setup, Turncoat balance play,
Minister protection, Rebel focus. Export whatever engine needs; document
the model briefly at top of file.

## UI (`src/app.js`, `index.html`, `styles.css`)

Reuse ui-prototype.html layout/CSS/start/setup/table as the visual base.
Import Game from ./engine.js. Implement adapter: onSetup renders setup
steps in center panel (empty tiles, Waiting, Monarch marked), humanPick
renders 3-per-row picker with detail right and Confirm, ask renders each
prompt kind (playAction: hand click highlights legal targets gold,
selected blood orange, Confirm/Cancel, grey unusable incl. Peach at full
HP and reactive cards; respond: prompt bar + eligible cards glow;
takeCard: three-area popup; stargazing: prototype 2x5; others: modal
choices). Role speculation labels, equipment strips, delayed spell boxes,
health orbs, hand-count fan, log drawer, menu with home warning, rotate
prompt, fullscreen button. Bots paced ~700ms per action via delay.
Game over overlay with winner text and Play again (back to start screen).
Register service worker. Relative paths only.

## Verification

- `npm test` passes.
- `node tools/selfplay.mjs 200` prints games, win split, avg turns,
  asserts card conservation and termination.
- No em dashes in user-facing text. Spell out acronyms on first use in docs.
