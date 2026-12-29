# Sanguosha

**Wars of The Three Kingdoms**

A single-player English Progressive Web Application (PWA) of 三国杀, the
Standard edition. You face computer opponents at a full table, with every
general, card, and skill from the Standard set.

**[▶ Play the game now](https://ymjzhang.github.io/wtk-sd-en/)**

- **Developer:** Blazing Beaver
- **Current Version:** v2.1.4
- **Last Updated On:** Dec 28, 2026

## Table of Contents

- [About the Game](#about-the-game)
- [Run Your Own Copy](#run-your-own-copy)
- [Deploy to GitHub Pages](#deploy-to-github-pages)
- [Install on a Phone](#install-on-a-phone)
- [Features](#features)
- [How to Play](#how-to-play)
- [Scoring](#scoring)
- [Project Structure](#project-structure)
- [Development](#development)
- [Contributing](#contributing)
- [Data and Privacy](#data-and-privacy)
- [Troubleshooting](#troubleshooting)
- [Credits](#credits)

## About the Game

Each player draws a hidden role in the Identity mode. The Monarch rules in
the open. Ministers guard the throne. Rebels hunt the Monarch. The Turncoat
outlasts everyone and saves the Monarch for last. Generals from Wei, Shu,
Wu, and Qun bring distinct skills to every seat, and the deck decides the
rest.

This build covers the Standard edition in full:

- 30 generals: Wei 8, Shu 8, Wu 8, Qun 6
- The exact 108-card Standard deck: 53 Basic, 36 Spell, 19 Equipment
- Five-Player Mode: Monarch 1, Minister 1, Rebel 2, Turncoat 1
- Eight-Player Mode: Monarch 1, Minister 2, Rebel 4, Turncoat 1
- All general skills, equipment effects, delayed Spells, judgement, dying
  rescue, and death rewards and penalties
- Bots that play to win their own role, read public actions, and price
  defenses such as Nio Shield and Eight Trigrams Formation into targeting

## Run Your Own Copy

Clone the repository:

```bash
git clone https://github.com/ymjzhang/wtk-sd-en.git
cd wtk-sd-en
```

**Open the file.** Double-click `index.html`. The game runs straight from
disk.

**Serve it locally.** From the project folder:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in a browser. The npm script does the
same thing:

```bash
npm run serve
```


## Deploy to GitHub Pages

Hosting takes a few minutes and costs nothing. The steps below host
your own copy under your own account.

Text in square brackets is a placeholder. Replace the whole thing,
including the brackets, with your own value. For example,
`https://github.com/[YOUR NAME]/[REPOSITORY NAME].git` becomes
`https://github.com/ymjzhang/wtk-sd-en.git` for this project.

1. Create a new public repository on GitHub. Leave it empty, with no
   README, license, or gitignore.
2. Put the contents of this project at the repository root. `index.html`
   must sit at the top level, not inside a nested folder.
3. Commit and push to the `main` branch:

   ```bash
   git init
   git add .
   git commit -m "Sanguosha PWA"
   git branch -M main
   git remote add origin https://github.com/[YOUR NAME]/[REPOSITORY NAME].git
   git push -u origin main
   ```

4. On GitHub, open **Settings**, then **Pages**. Under **Build and
   deployment**, choose **Deploy from a branch**, branch `main`, folder
   `/ (root)`. Save.
5. Wait about a minute. Your game lives at
   `https://[YOUR NAME].github.io/[REPOSITORY NAME]/`.

Every path in the project is relative, so the game works from a repository
subpath with no configuration.

## Install on a Phone

Open the game address, [ymjzhang.github.io/wtk-sd-en](https://ymjzhang.github.io/wtk-sd-en/),
on the phone, then add the game to the home screen. It installs as an
app, plays in portrait or landscape, and plays offline after the first load.

- **iPhone and iPad:** open the address in Safari, tap **Share**, then
  **Add to Home Screen**.
- **Android:** open the address in Chrome. Accept the install prompt, or
  open the browser menu and choose **Install app** or **Add to Home
  screen**.

Updates arrive on their own. Each release bumps the service worker cache,
so the next visit or two picks up the new build.

## Features

- **Directional action indicators.** Red brush arrows extend from the
  actor to each target, then wipe away from source to target. Multi-target
  cards fan arrows to every target. Deflection and Borrowed Sword chain
  from player to player. Monarch skills point to every eligible helper.
- **Painted claw damage.** Damage rakes three tapered ink strokes across
  the general tile while the tile jerks down-left and back.
- **Portrait and landscape tables.** Portrait phones and tablets get a
  vertical table built for one hand: arch or full-width opponent rows, the
  actively resolving card centred with responses in a row above the prompt,
  and a player panel a quarter of the screen tall. Landscape keeps the wide
  table. Rotating switches layout live and never pauses the game.
- **Center resolving cards.** Landscape shows the resolving card leftmost
  with responses beside it. Portrait centres the resolving card and lines
  responses up below it. A new action sends the old cards to the discard
  pile.
- **Public popups.** Bumper Harvest reveals every card for the full
  resolution and marks who took what. Sowing Distrust shows the four
  suits, with a gold border on the chosen suit. Steal and Burning Bridges
  open a three-area picker: hand, equipment zone, judgement zone.
- **A border that follows thought.** The green border rests on whoever is
  deciding, and bots wait for animations to finish before they act. A
  dying rescue round travels seat by seat in the open, and you get the
  Peach decision whether or not you hold one.
- **Away pause.** Leaving the app or switching tabs holds the game
  exactly. Returning opens the hamburger dropdown over the paused game.
  Resume picks play back up.
- **AI Takeover.** One tap hands your seat to a bot. It plays your role to
  win through every prompt. Tap again and control returns at the next
  decision.
- **Speed dial.** Bot reaction speed runs 0.25, 0.5, 0.75, 1, 1.5, 2, 4,
  8, and 16. The default 1x sets a measured pace.
- **Auto skip Negation.** A setting stops the game asking you to Negate
  beneficial Spells, including your own Bumper Harvest pick or Peach
  Garden heal whoever cast them. Other players' windows still prompt,
  so you can protect allies or deny opponents. Self-harming delayed
  Spells such as Acedia and Lightning always prompt.
- **Auto-label roles.** An optional setting, on by default, labels role
  badges from public behavior: attacking the Monarch reads Rebel,
  defending the Monarch reads Minister. A badge you set by hand is never
  overwritten.
- **Dark and Light backgrounds.** A Setting toggle switches the table
  between the dark ink battlefield and a beige sepia map in Chinese ink
  style. Dark is the default, and the choice persists on the device.
- **End-of-game stat report.** Turns stayed alive, damage dealt and
  received, eliminations,
  health recovered, saves, Attacks landed and played, Dodges played and
  Attacks dodged, for every player.
- **Scoring and cross-game Stats.** Win rates by mode and role,
  streaks, recent form, points charts, general-level records, and
  personal records, kept across games.
- **Offline rulebook.** The hamburger dropdown, then Game Rules, renders
  the full rulebook
  with no connection needed.
- **Consistent role colors.** Monarch `#C82828`, Minister `#D98A16`,
  Rebel `#2E8B57`, Turncoat `#2B5B84`, on every surface.

## How to Play

**Setup.** Pick a mode and press Confirm. Step 1 assigns your role. Step 2
shows the Monarch general selection; the top row always holds Cao Cao,
Liu Bei, and Sun Quan. Step 3 deals every other player a general choice at
the same time. Your Confirm reveals the whole court at once. The Monarch
takes the first turn, and play runs counterclockwise.

**Roles and victory.**

| Role | Goal |
| --- | --- |
| Monarch | Eliminate every Rebel and the Turncoat |
| Minister | Protect the Monarch and win with him |
| Rebel | Defeat the Monarch |
| Turncoat | Finish as the lone survivor, Monarch last |

**Turn phases.** Preparation, Judgement, Draw, Play, Discard, Final.
Delayed Spells resolve in the Judgement Phase. You draw two cards, play
freely within the Attack limit, then discard down to your current health.

**Controls.**

- Tap a card to select it. Press Confirm to play it. A stray tap never
  spends a card.
- Long press a hand card to read its explanation.
- Tap a general to inspect kingdom, health, and skills.
- Tap the role box above an opponent to label your guess: Unknown,
  Minister, Rebel, or Turncoat. Labels stay private speculation.
- Gold outlines mark legal targets. Distance rules apply, so an Attack
  without a weapon reaches only your neighbors.
- Log stays reachable over every popup. The hamburger pauses the game and
  holds Home Page, Game Rules, Settings, AI Takeover, and Resume.
- Skill buttons glow gold when usable. Preparation skills ask Yes or No
  at the start of your turn.

## Scoring

Each completed game scores points for the human player. The game over
screen breaks the total down line by line, and Stats keeps the running
lifetime total.

| Event | Points |
| --- | ---: |
| Winning the game | +20 |
| Winning as Turncoat | +10 bonus |
| Winning streak | +3 per win beyond the first in the streak |
| Losing the game | -10 |
| Eliminating another player | +5 |
| Eliminating while at 1 health | +2 bonus |
| First elimination of the game | +3 |
| Final blow, the game-ending elimination | +3, never for the Turncoat |
| Monarch and Minister eliminating each other | -10 each |
| Being eliminated | -5 |
| Damage caused by you | +1 per point |
| Losing health | -1 per point |
| Recovering health | +1 per point |
| Save someone from dying | +2 |
| Save the Monarch from dying | +4 in total |
| Every turn stayed alive | +1, up to +10 |
| Negate a Spell aimed at you or an ally | +1, up to +10 |
| Dodge an Attack | +1, up to +10 |

An ally shares your true faction. The Monarch and Ministers are allies,
Rebels are allies, and the Turncoat counts only himself. A successful
Eight Trigrams Formation judgement counts as dodging. The full rubric sits
at the end of `docs/RULEBOOK.md`.

## Project Structure

```text
index.html          Entry page and screen markup
styles.css          All styling
manifest.webmanifest  App name, icons, any-orientation display
sw.js               Service worker for offline play
assets/
  icons/            App icons, live logo source, and alternate logos
                    (see assets/icons/README.md)
  generals/         30 general portraits, 600 by 800
  cards/            32 card arts, 512 by 512
  roles/            Role badge art
  table-background.webp
  start-art.webp
src/
  data.js           Roster, deck, and card data
  engine.js         Rules engine: phases, resolution, skills
  ai.js             Bot decision making
  app.js            Interface, animation, prompts
  history.js        Cross-game statistics and scoring
  rules.js          Embedded rulebook text, generated
  bundle.js         Generated single script, do not edit by hand
tools/
  bundle.mjs        Builds src/bundle.js
  selfplay.mjs      Headless bot self-play harness
tests/              Node test suite
docs/
  GENERALS.md       General data and skill wording, source of truth
  GAMECARDS.md      Deck composition and card data, source of truth
  RULEBOOK.md       Full rules and scoring, source of truth
  CHANGES.md        Release history
  design/           Build artifacts: spec, user interface design,
                    asset notes, mechanics questions, build contract,
                    and the approved user interface prototype
```

`index.html` loads `src/bundle.js`, one classic script. Browsers block
module imports when a page opens straight from disk, and the bundle keeps
double-click play working alongside servers and GitHub Pages.

## Development

Node serves development only: running tests and rebuilding the bundle.

```bash
npm test                  # 345 tests
npm run bundle            # rebuild src/bundle.js after src changes
node tools/selfplay.mjs 200   # 200 bot games, card conservation checked
npm run serve             # local server on port 8000
```

Working rules for a clean release:

1. Edit modules under `src/`. Never edit `src/bundle.js` by hand.
2. Run `npm run bundle` after every source change, or direct-open and
   deployed copies go stale.
3. Regenerate `src/rules.js` from `docs/RULEBOOK.md` after rulebook edits.
4. Bump the version in `package.json`, the watermark in `index.html`, and
   the cache name in `sw.js` together.
5. Run `npm test` and a self-play batch before shipping.

## Contributing

Improvements are welcome. The codebase divides cleanly by concern:

- **Rules and resolution** live in `src/engine.js`. `docs/RULEBOOK.md` governs
  every ruling, and `docs/design/QUESTIONS.md` records edge-case decisions.
- **Generals and cards** live in `src/data.js`, drawn from `docs/GENERALS.md`
  and `docs/GAMECARDS.md`. Edit the markdown first, then the data.
- **Bot play** lives in `src/ai.js`. Bots use public information only and
  play to win their own role. Balance work tunes bots, never rules.
- **Interface and animation** live in `src/app.js` and `styles.css`.
  Keep screen text minimal: labels and essential state only.
- **Statistics and scoring** live in `src/history.js`.

Planned future work includes the expansions 风火林山, 军争篇, and Kingdom
Wars. Each expansion needs its generals, deck, rulebook sections, art, and
tests before it joins the table.

Add tests for every mechanics change, keep the bundle regenerated, and
describe the player-visible effect in your pull request.

## Data and Privacy

Statistics, scores, and settings live in your browser local storage on
your device. The game has no accounts, no tracking, and no server. Data
stays per device and per site address: the local file copy and the hosted
copy keep separate histories, and clearing browser site data erases both
statistics and settings.

## Troubleshooting

- **Buttons do nothing.** You opened an old copy. Replace the folder
  wholesale with the latest release, then reopen `index.html`.
- **The hosted game looks stale after a deploy.** Hard refresh the page,
  or close and reopen the installed app. The service worker swaps caches
  on the next visit or two.
- **The layout looks wrong after rotating.** Rotation switches between the
  portrait and landscape tables without pausing. If a stale copy still asks
  you to rotate, replace it with the latest release.
- **Statistics did not follow you.** History is per device and per
  address. A new phone, browser, or site address starts fresh.
- **A card will not play.** Select it first, then press Confirm. Greyed
  cards explain themselves when tapped: Dodge and Negation wait for a
  response window, and Peach rests at full health.

## Credits

All artwork in this project is original, generated for this build in a
painted style with Chinese ink accents. Game design credit belongs to
三国杀 and its publisher. This is a fan project for personal play and
study. It is not affiliated with, sponsored by, or endorsed by the
publisher.

Open source is a core value of the developer. Play the game, study the
code, fork it, and share your improvements freely for personal and
noncommercial use, with credit to Blazing Beaver. Business and commercial
use are prohibited. Do not sell this game, charge for access to it, or
use it to promote a paid product or service.
