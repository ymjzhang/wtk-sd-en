# ARCHIVED SPEC, superseded

This design spec predates the shipped game and is kept for history
only. It is not a source of truth. Names and counts in the body
below (Lord, Loyalist, Spy, 27 generals, separate packs) are
stale and must not be used. Current names are Monarch,
Minister, Rebel, and Turncoat. Basic is the non-expansion game and
ships 30 generals and 108 cards. The Strategem of Warfare Expansion
ships 61 generals and 160 cards. Standard is the role version, as
opposed to Kingdom Wars. Modes now run 5 to 8 players. Card types
are Basic, Spell, and Equipment. For
current rules read docs/RULEBOOK.md, docs/GENERALS.md, and
docs/GAMECARDS.md, which follow Jason edited sources.

# Sanguosha Single-Player PWA: Build Specification

## 1. Vision

A single-player Progressive Web App implementing English-language Sanguosha.
The human plays against bot opponents. Scope covers the Basic game plus two
optional expansions. The app runs fully offline after install and hosts free on
GitHub Pages.

Out of scope for v1: multiplayer, God-mode generals, animations beyond simple
transitions, sound effects.

## 2. Game Setup

The setup screen offers exactly three choices, evaluated in order:

1. **Player count:** 5 or 8.
2. **Strategem of Warfare Expansion** (军争篇 cards): on or off.
3. **FSLS General Pack** (风火林山, 32 generals): on or off.

Coupling rule: enabling the FSLS pack forces the Strategem of Warfare Expansion
on. The expansion works standalone. In code:

```
battleEnabled = battleToggle || fslsToggle
```

This yields six valid configurations:

| Players | Expansion | FSLS | Deck | General pool | Identities |
|---------|--------|------|------|--------------|------------|
| 5 | off | off | Basic (~108 cards) | 27 Basic | 1 Lord, 1 Loyalist, 2 Rebels, 1 Spy |
| 5 | on | off | Basic + Expansion (~160) | 27 Basic | 1 Lord, 1 Loyalist, 2 Rebels, 1 Spy |
| 5 | on | on | Basic + Expansion | 59 (27 + 32) | 1 Lord, 1 Loyalist, 2 Rebels, 1 Spy |
| 8 | off | off | Basic | 27 Basic | 1 Lord, 2 Loyalists, 4 Rebels, 1 Spy |
| 8 | on | off | Basic + Expansion | 27 Basic | 1 Lord, 2 Loyalists, 4 Rebels, 1 Spy |
| 8 | on | on | Basic + Expansion | 59 (27 + 32) | 1 Lord, 2 Loyalists, 4 Rebels, 1 Spy |

Notes:

- The 5-player expansion rows are allowed even though the expansion targets
  larger games. The toggle stays independent.
- The Lord's identity is public. All other identities stay hidden until death.
- General draft: the Lord picks first, then counterclockwise. Each player sees 3
  random generals from the active pool and picks 1. The Lord's draft is 5
  cards: Cao Cao, Liu Bei, Sun Quan, plus 2 random (or 5 random for
  experienced players).

## 3. Tech Stack

- **Language:** TypeScript in strict mode.
- **Build:** Vite. PWA support via vite-plugin-pwa (manifest, service worker,
  offline caching).
- **Hosting:** GitHub Pages. The app is fully static. No backend exists.
- **Persistence:** localStorage for settings and mid-game snapshots.
- **Tests:** Vitest, plus a headless self-play harness (section 9).
- **UI:** plain DOM and CSS. No framework. The UI layer stays replaceable.
- **License:** MIT or Apache-2.0.

## 4. Architecture

```
/src
  /engine    Pure game logic. Zero DOM access.
  /data      Pack modules: standard cards, standard generals,
             battle cards, FSLS generals.
  /ai        Bot decision logic.
  /ui        Rendering and human input.
```

The engine exposes `createGame(config)`, `serialize` / `deserialize`, and an
action API (`playCard`, `useSkill`, `chooseTarget`, `respond`, `discard`).
The UI and the bots drive the engine through the same action API. Bots never
touch the DOM. This keeps bot logic testable headlessly.

Card and general definitions stay declarative. Effect logic lives in engine
registries keyed by card or skill id. Adding an expansion later means adding a
data module, not editing the engine.

## 5. Data Model

**Card**

```
{ id, name, suit, rank, type, pack, text }
type: 'basic' | 'trick' | 'equipment'
pack: 'standard' | 'battle'
```

Tricks subdivide into instant, delayed (judgment), and area-of-effect.
Equipment subdivides into weapon, armor, defensive horse, offensive horse.

**General**

```
{ id, name, kingdom, hp, pack, skills[] }
kingdom: 'wei' | 'shu' | 'wu' | 'qun'
pack: 'standard' | 'fsls'
```

**Skill**

```
{ id, name, text, kind, trigger?, limit? }
kind: 'triggered' | 'active' | 'locked' | 'lord'
```

Triggered skills name an engine event and a condition. Active skills declare
when they are usable and what they cost. Locked skills are always on. Lord
skills only function while the general's owner is the Lord.

**Pack manifest.** Each pack module exports its cards and generals. The setup
builder includes packs according to the resolved configuration.

## 6. Engine Core

**Game state.** Players (seat order, HP, hand, equipment, judgments, chain
status, identity, general, alive flag), draw deck, discard pile, current turn,
current phase, pending responses.

**Turn phases.** Start, Judge, Draw, Play, Discard, End. Each phase emits
start and end events so skills can hook them. The Judge phase resolves delayed
tricks in placement order. Draw takes 2 cards. Discard enforces the hand limit
(equal to current HP) at end of Play.

**Event and hook system.** The hook API must cover the hardest skills across
all 59 generals before any data entry begins. Required events:

- `turnStart`, `phaseStart(phase)`, `phaseEnd(phase)`
- `judge` (before and after), `draw` (count modifiable), `discardLimit`
- `cardPlayable` (legality: range, once-per-turn Sha), `cardUsed`,
  `cardTargeted`, `cardResponded`
- `damage` (modify, prevent, or redirect; carries damage type)
- `dying`, `death`, `hpChanged`
- `chainChanged`
- win-condition check after every death

**Damage pipeline.** Five trigger points in fixed order: Inflicting Damage,
Taking Damage, Deduction of HP, After Inflicting Damage, After Taking Damage.
If HP reaches 0, the Dying State settles in priority right after HP deduction,
before the damage event completes. HP deduction without a damage source does
not trigger damage skills. Conflicts resolve by priority: General Skills beat
Game Card Effects, which beat basic rules. Source, damage type (normal, fire,
thunder), base amount, modifiers (Wine, skills), prevention (armor, skills),
application, chain propagation for fire and thunder damage across chained
players, then dying checks.

**Distance.** Base distance follows seat order around the table. Offensive
horse reduces the owner's distance to others by 1. Defensive horse increases
others' distance to the owner by 1. Weapons set Sha range. Range checks apply
to Sha and single-target tricks.

**Judgments.** 乐不思蜀 (skip Play phase unless a heart is judged), 兵粮寸断
(skip Draw phase unless a club is judged), 闪电 (3 thunder damage on spade
2 through 9, otherwise passes to the next player).

## 7. Rules Notes

- Starting hand: 4 cards each. The Lord starts the game and gets +1 Max HP
  only in games with more than 5 players, so no bonus in 5-player games.
- Sha: one per Play phase by default, requires a Dodge response, needs range.
- Dying: at 0 HP the player asks for rescue in turn order. Death triggers
  on-death skills, then win-condition checks, then kill rewards.
- Kill rewards: killing a Rebel draws 3 cards. A Lord who kills a Loyalist
  discards all hand and equipment cards. (Verify both against the physical
  English rulebook.)
- Win conditions: the Lord and Loyalists win when all Rebels and the Spy are
  dead. Rebels win when the Lord dies. The Spy wins by being the last player
  alive.

**Strategem of Warfare Expansion additions** (52 cards, exact list transcribed from the physical
copy):

- Elemental Sha: Fire Sha and Thunder Sha. Fire and thunder damage trigger
  chain propagation.
- Wine: usable in the Play Phase or while in the Dying State. In the Play Phase
  it adds +1 damage to your next Attack this turn. In the Dying State it
  recovers 1 HP, like a Peach.
- Fire Attack: target reveals a hand card; discard a card of the same suit to
  deal 1 fire damage.
- Iron Chain: chain or unchain up to two players. Discard it to draw 1
  (reforge).
- Grain Taxation: delayed trick, skips the target's Draw phase unless a club
  is judged.
- Chained status: a chained player who takes fire or thunder damage spreads
  the same damage to all other chained players.

## 8. Bot AI

Rule-based, no model calls at runtime. One decision function per action type:

- **Suspicion tracking.** Each bot scores every other player on
  rebel-leaning versus loyalist-leaning evidence from observed actions:
  attacking the Lord suggests rebel, attacking a known rebel suggests
  loyalist, healing the Lord suggests loyalist. The Spy plays opportunistically
  and keeps a low profile.
- **Card play.** Sha when a hostile target is in range. Dodge and Tao held
  defensively. Tao used at low HP or to rescue a likely ally. Equipment played
  immediately. Area tricks used when two or more hostile targets are in range.
  Single-target tricks aimed at the highest-suspicion hostile in range.
- **Skills.** Each general's skill gets a small heuristic (usually: use when
  the trigger condition holds and the target scores hostile). Default to
  conservative use when no heuristic is written.
- **Judgment and response prompts.** Bots answer engine prompts through the
  same action API as the UI.

Ship one difficulty level for v1. Structure the AI so per-general heuristics
are easy to tune later.

## 9. Self-Play Test Harness

`npm run sim -- --games 1000 --config <name>` runs headless bot games for any
of the six configurations. It logs winner identity distribution, average
turns, errors, illegal-action attempts, and stalls (games exceeding a turn
cap, which always indicate a rules bug).

Acceptance gates: zero crashes, every game terminates, win rates per identity
sit inside sanity bands (for example, rebels must not win 90 percent of
8-player games). Run the harness after every engine change. This replaces most
human playtesting during development.

## 10. UI and PWA

**Screens.** Setup (the three choices), general draft, game table, game over.
The game table shows seats around the table, the human hand at the bottom, HP
tokens, equipment and chain indicators, pending judgments, and a scrolling
event log. Human input flows through the same action API as the bots, with
legal targets highlighted.

**PWA.** Web manifest with name, icons, and theme. The service worker caches
all assets so the game runs fully offline after first install.

**Art.** Original simple card art (geometric or generated). No Yoka Games
assets. No verbatim flavor text from the published game.

## 11. Build Phases

1. Repo scaffold, engine skeleton, hook API reviewed against all 59 generals.
2. Basic card and general data, transcribed from the physical English copy.
3. Turn engine, damage pipeline, judgments, win conditions. Self-play passes
   on 5-player Basic.
4. Bot AI v1.
5. UI table and PWA shell. Deploy to GitHub Pages.
6. Strategem of Warfare Expansion cards: elemental damage, chains, Wine, new tricks.
7. FSLS 32 generals: data plus skill effects.
8. 8-player mode config and balance simulations.
9. Polish: settings persistence, mid-game save and resume, optional
   animations.

## 12. Licensing and IP

- Do not copy code from noname or QSanguosha. Both are GPLv3, and copying
  would force that license onto this project. Use them as rules references
  only.
- Do not ship Yoka Games art or card text. Write original rules text. General
  names are historical figures and are fine.
- Keep the project non-commercial.

## 13. Verify Against the Physical Copy

- Exact 52-card Strategem of Warfare Expansion list with suits and ranks.
- Kill-reward rules confirmed: anyone who defeats a Rebel draws 3 cards; a
  Lord who eliminates a Loyalist discards all hand and equipment cards.
- The box lists 30 General cards but 27 Basic generals; identify the 3
  extra cards.
- Any 军争 deck changes beyond additions (removed or altered standard cards).
