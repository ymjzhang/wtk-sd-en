# Sanguosha user interface design

Status: design first. The game engine waits until Jason approves the table
layout and interaction flow. The playable prototype is `ui-prototype.html`.
It uses sample state only and does not change the version 0.1 engine.
Current naming: Basic is the non-expansion game, the Strategem of
Warfare Expansion is the optional expansion, and Standard is the role
version as opposed to Kingdom Wars. Modes run 5 to 8 players. Dated
entries below keep their historical scope.

## Reference

- noname project: https://github.com/libnoname/noname
- noname Progressive Web Application (PWA): https://raineggplant.github.io/noname/
- Use noname as a user experience reference only. Copy no code, art, layout
  assets, or text. Its license is the GNU General Public License version 3.

## Direction from Jason, Dec 23, 2026

- Build the user interface and user experience first. Worry about the game
  engine and code later.
- Support computer browsers and phone browsers, including iPhone and Samsung.
- Default to landscape on phones. Unlike the noname PWA, portrait play is not
  a goal. In portrait, show a clear rotate screen and ask the player to turn
  the phone sideways. The wider field gives generals and cards more room.
- Keep the game screen minimal and clean.
- In the 5-player game, the entire bottom of the screen belongs to the human
  player. General information sits at the bottom left. Hand cards fill the
  rest of the bottom row.
- Two opponents sit across the top. One opponent sits on the left side. One
  opponent sits on the right side.

## Table layout

```text
+------------------------------------------------------------------+
| Menu        Turn and phase                         Log  Full     |
|                                                                  |
|              Opponent              Opponent                      |
|  Opponent          Deck  Played card  Discard        Opponent    |
|                                                                  |
|                         Prompt and actions                       |
+-------------------+----------------------------------------------+
| Human general     | Hand cards across the full remaining width   |
| Health, identity  |                                              |
| Equipment, skills |                                              |
+-------------------+----------------------------------------------+
```

## Design rules

1. The table is the interface. No page scroll during a game.
2. Show only state that changes decisions: general, kingdom, health, hand
   count, identity when known, equipment, judgement cards, current turn, and
   current phase.
3. Keep the event log closed by default. Open it as a drawer from the top
   right.
4. Keep card text off the table until a card is selected or inspected. A
   selected card rises from the hand and shows its effect in the prompt area.
5. Highlight legal targets on the general panels. Dim illegal targets.
6. Put Confirm and Cancel beside the prompt, above the hand. The thumb never
   needs to cross the screen to finish a play.
7. Tap a general to inspect skills and equipment. Long press is not required,
   because desktop and phone behavior must match.
8. Use original portrait placeholders with kingdom color and a large Chinese
   character. Final art can replace the placeholder without changing layout.
9. Respect phone safe areas, browser chrome, and short landscape heights.
   The layout must fit a landscape phone near 844 by 390 points and a desktop
   window without separate screens.
10. A fullscreen button tries to lock landscape where the browser allows it.
    iPhone Safari limits orientation locking, so the portrait rotate screen
    is the reliable fallback.

## Correct 27-general roster

Jason corrected the roster on Dec 23, 2026. Version 0.1 data still carries
the earlier assumption and needs a later engine data correction.

- Wei, 7: Cao Cao, Sima Yi, Xiahou Dun, Zhang Liao, Xu Chu, Guo Jia, Zhen Ji.
- Shu, 7: Liu Bei, Guan Yu, Zhang Fei, Zhuge Liang, Zhao Yun, Ma Chao,
  Huang Yueying.
- Wu, 8: Sun Quan, Gan Ning, Lv Meng, Huang Gai, Zhou Yu, Da Qiao, Lu Xun,
  Sun Shangxiang.
- Qun, 5: Hua Tuo, Lv Bu, Diao Chan, Hua Xiong, Yuan Shu.

Yue Jin and Lady Gan are out. Hua Xiong and Yuan Shu are in. The English
spelling for Xu Chu needs one check against the physical card, because the
October notes recorded Xu Chu from the physical copy.

## Open design questions

- Portrait art style for generals and cards.
- Whether the log drawer also holds chat style bot remarks. The current
  answer is no, to keep the screen clean.
- How much animation to add after the static layout is approved.
- The 8-player table layout. It waits until the 5-player table is approved.

## What the noname reference taught us

Checked live in a landscape browser on Dec 23, 2026, in a 5-player Identity
game. Keep these ideas:

- Opponents on the table perimeter, two across the top and one on each side.
  That matches Jason's layout exactly.
- Full upright card faces in the bottom bar, with playable cards in color and
  unplayable cards greyed out.
- Legal targets glow after card selection. Response prompts grey every card
  except the eligible responses.
- Played cards appear in the table center, with a line from attacker to
  target. Skill names print across the acting general.
- Equipment sits on the general portrait. Judgement cards tab out from the
  portrait edge. Hand count and identity ride as small badges.

Fix these noname weaknesses in our version:

- The local player gets a full general panel, not a cropped portrait strip.
  Equipment stays with the general, never exiled to a clipped corner.
- Identity, health, and hand count use readable English labels and pips, not
  tiny single-character badges.
- Deck and discard stay visible in the center with counts. Turn and phase
  stay visible at the top. Distance shows on each seat when a card needs it.
- Action buttons keep fixed homes. Target selection keeps a Confirm step, so
  a stray tap never plays a card.
- Settings stay small. No dense options wall over the table, and no silent
  auto-play takeover.
- The layout reflows for short landscape phones instead of clipping at the
  edges. Portrait shows the rotate screen.

## Revision from Jason, Dec 23, 2026

- General art approved. Background art approved.
- Card art changes to Chinese traditional painting style, guohua ink wash on
  rice paper. The first card set was regenerated in that style.
- The human area floats over the background as liquid glass. It is not a
  separate solid section.
- Black suit card text is black. Red suit card text stays red.
- Role names are Monarch, Minister, Turncoat, and Rebel. Qun displays as
  Neutral.
- Each opponent tile carries a rounded role label at the top right. It starts
  as Unknown, except the Monarch label in red. Tapping the label opens four
  choices: Unknown in dark grey, Minister in metallic gold, Rebel in green, and
  Turncoat in blue. Tapping open space closes the menu and keeps the old
  label. Labels are the player's own speculation and never reveal truth.
- General tiles split 10 percent and 90 percent. The left rail carries the
  kingdom color, blue for Wei, red for Shu, green for Wu, and grey for
  Neutral. Spherical health orbs stack vertically on the rail. One health
  shows red, two health shows yellow, three or more shows green, and lost
  health shows as a hollow glass ball. Hand card count sits at the rail foot.
- The right 90 percent is general art. The English Pinyin name floats over
  the art in liquid glass, top aligned, with no Chinese characters.
- Equipment floats over the art as glass strips. Each strip shows a small
  weapon, armor, or mount logo, the suit and rank, and the name. Weapons add
  range only. Armor shows name only. Mounts add plus 1 or minus 1.

## Revision 2 from Jason, Dec 23, 2026

- Card type names are Basic, Spell, and Equipment. Do not use Stratagem in
  this game. This overrides the October terminology split for the build.
- General names are horizontal and top-left aligned in the glass pill.
- Playing cards follow the reference card face: suit and rank at the top
  left, name at the top beside them, art in the middle, and card type at the
  bottom left. The art sits on the rice paper card and its borders erode into
  the card background with a feathered mask.
- Long press or long click on a hand card opens a popup explaining the card.
  A normal tap still selects it.
- Equipment icons are white and solid: an axe pointing right for weapon, a
  shield for armor, and a chess knight for mount with the horse mouth
  pointing right.
- General art was remade zoomed out at 5:7 portrait dimensions. Sun Quan is
  a mature Wu emperor with purple-tinged beard, green eyes, and imperial
  crown, clearly distinct from Zhou Yu.

## Revision 3 from Jason, Dec 23, 2026

- Lost health orbs are grey and empty looking, not transparent.
- The mount icon is a recognizable white horse head facing right, with eye
  and mane detail cut into the solid shape.
- Equipment suit and rank on the tile sit on a light badge, black for black
  suits and red for red suits, so both colors read on the dark glass strip.
- Weapon range on the tile reads as parentheses, for example (3).
- No skill text on general tiles. A judgement card shows as a small hourglass
  badge only, with its name on hover or in the inspection sheet.
- The role box sits above the general tile, left aligned with the tile, so
  it never overlaps the general name.
- Hand card count sits on a two-card fan icon overlaid at the bottom left of
  the tile, unbounded by the tile edge.
- Selection cues: selectable targets get a gold outline with thick shadow,
  the currently selected target gets a blood orange outline with thick
  shadow, and the currently active player gets a green outline with thick
  shadow.
- Distance is enforced in target highlighting. Without a weapon, Zhao Yun
  at range 1 can Attack only the two neighbors. Sun Quan and Cao Cao at
  distance 2 do not light up. Steal also reaches distance 1 only. Duel has
  no range limit. Equipping a weapon extends Attack range.
- Card art is recropped tight so the subject fills the frame, with no empty
  top half. Attack reads at a glance.
- A played card shows as the whole card face in the middle of the screen,
  with a short rise-in animation, never as text only.

## Revision 4 from Jason, Dec 23, 2026

- The mount icon is a plain white horse head silhouette facing right, in the
  style of Jason's reference image. No eye or mane detail lines.
- The role box above the tile is right aligned with the tile.
- The white suit and rank badge behind equipment suit and rank is 30 percent
  more transparent, so it sits quieter on the tile.
- The human general tile uses the same 4:5.05 aspect ratio as opponent
  tiles, so the human art area is the same 5:7 dimension and nothing extra
  is cropped.
- Outline shadows are stronger and less transparent. The active player
  outline is lawn green, #7cfc00, not neon green.
- The active player outline follows the turn. On the human turn the human
  tile lights up lawn green. Cao Cao lights up only during his mock turn.
- The card name is Something from Nothing.
- Delayed spell cards on a player, such as Acedia, Starvation, and
  Lightning, show under the general name as liquid glass boxes with the same
  look as equipment strips. They show the delayed spell name only, with no
  suit or rank. The sample shows Acedia on Diao Chan.

## Revision 5 from Jason, Dec 23, 2026

- Passive and reactive cards such as Dodge and Negation are greyed out
  during the human Play phase. They cannot be selected. Tapping one explains
  why in the prompt bar. Long press still opens the card explanation.
- A general skill that can be actively used in the Play phase, such as Zhao
  Yun's Braveheart, shows as a pastel gold extruded button. Clicking it sinks
  the button in and shifts the color deeper to show the skill is on.
- A skill that cannot be used right now shows greyed out in liquid glass.
  Braveheart takes that look during Cao Cao's mock turn.
- Braveheart conversion is wired to the grey state. Turning Braveheart on
  un-greys Dodge, because Dodge can then be played as Attack with normal
  range and target rules. Turning it off greys Dodge again and clears any
  Dodge selection. Negation stays grey during the Play phase.
- Role colors, text only, identical boxes for every role: Monarch
  #C82828, Minister #D98A16, Rebel #2E8B57, Turncoat #2B5B84.
  Defined once as --role-* variables in styles.css and applied on
  every surface: role box, labeling popup, start legend, setup,
  prompts, banners, log, inspection sheet, game-over table and
  score breakdown, Stats role cards, general table, records, and
  recent-form dot borders. Unknown stays neutral.
- Braveheart sequence: click Braveheart and every hand card greys out except
  Dodge. Select Dodge and the flow routes exactly like a selected Attack,
  with range, gold selectable targets, blood orange chosen target, and
  Confirm. Cancel steps back one stage at a time. Playing the converted
  Dodge ends Braveheart mode and restores the normal hand colors.

## Full asset set, Dec 23, 2026

Jason approved the user interface and asked for the remaining assets.

- All 27 generals now have portraits at exact 3:4 vertical dimensions, 600
  by 800, with the person as the dominant centered object. Poses and props
  closely evoke noname and the original general art in the current painting
  style. The tile aspect ratio changed to 5:6 so the 10 percent rail plus
  90 percent art area displays the 3:4 art without cropping.
- All 32 unique Basic card names now have art. Card subjects are
  center-adjusted with balanced background. Peach, Duel, Something from
  Nothing, and Negation were redrawn. Negation is a gate guardian stone
  lion, following the original card art.
- Contact sheets are archived outside the repository.

## Asset redraw pass, Dec 23, 2026

- Redrawn generals: all Wei generals, Liu Bei, Ma Chao, Huang Yueying,
  Sun Quan, and Gan Ning. Framing is zoomed out to three-quarter body,
  matching Guan Yu, Zhang Fei, Zhuge Liang, and Zhao Yun. Huang Yueying
  has a rounder youthful face and practical bun, distinct from Zhen Ji's
  mature refined face.
- Redrawn cards: Nio Shield as a black pentagon shield with silver
  filigree, all nine weapons shown whole from tip to pommel with margin,
  Steal as a hand leading away a sheep, Barbarian Invasion as armored war
  elephants with no humans, Eight Trigrams Formation with an octagonal
  outer border, and Negation with the stone lion exactly centered.
- Whole weapons sit on rice paper side margins inside the square card art
  so no tip or detail is cropped.

## Second asset correction pass, Dec 23, 2026

- Sun Quan has natural dark eyes and a natural black beard. No blue eyes,
  no purple beard.
- Huang Yueying follows Jason's reference: wide black and red conical hat,
  black veil, silver-streaked hair, black robe with red trim, green
  fireflies in a bamboo grove, and no crossbow.
- Da Qiao wears green armor with a gold cape.
- Left-edge contamination was cropped out of Zhou Yu and Sun Shangxiang.
  Huang Yueying was redrawn, which removed hers.
- All card art is a true 1:1 square composition at 512 by 512. Weapons are
  drawn diagonally across the square, whole and uncropped, with no side
  margins. Attack, Dodge, and Steal were redrawn square.
- Lightning has a much smaller pine and a dominant bolt. Raining Arrows
  carries feather fletching only at the tail end. Rock Cleaving Axe points
  its handle up with the axe head breaking the rock below.

## Third asset correction pass, Dec 23, 2026

- Zhou Yu and Sun Shangxiang left edges were filled in and repainted to
  continue their own art. They were not cropped.
- Huang Yueying was redrawn in the same rich painterly style as the rest of
  the roster, zoomed out with more body shown, keeping the veiled hat look.
- Da Qiao was redrawn zoomed out with more body shown, keeping green armor
  and the gold cape.
- Dodge now shows a warrior dodging a swinging blade, with no arrow.
- Yin-Yang Swords shows two complete steel blades with black and white
  hilts and tassels.
- Serpent Spear follows Jason's reference: long black shaft, large red
  tassel at the head, wavy serrated serpent blade with forked tip.
- Something from Nothing was redrawn zoomed out: centered open scroll with
  clear margin offset from every border, sword, peach, cup, and coins
  materializing above it in a centered arrangement.
- Dodge was redrawn after Jason's reference card as inspiration: armored
  warrior recoiling left, face turned away, blade sweeping past with
  radiating ink speed lines, in the guohua style.

## Start, selection, and 8-player UI, Dec 23, 2026

Jason approved the asset set and added 8-player Identity beside 5-player.

- Start screen: title over the table background, two liquid glass mode
  cards. 5 players is Monarch, Minister, 2 Rebels, Turncoat. 8 players is
  Monarch, 2 Ministers, 4 Rebels, Turncoat.
- General selection: the player's identity is dealt and shown first, then
  all 27 generals browse in a grid with kingdom filters, a detail panel
  with art, health, and skills, a Random button, and Start game.
- The Monarch gains +1 health and is revealed. Other identities stay
  hidden behind Unknown labels the player can tag.
- 8-player table: seven opponents around the perimeter, two on each side
  and three across the top, with smaller tiles. Distances run 1, 2, 3, 4
  around the table, so range 1 reaches only the two neighbors.
- Menu in the header returns to the start screen.

## Start art and four-step setup, Dec 23, 2026

- Start screen art is flat, traditional, Three Kingdoms inspired, with no
  human face: ink mountains, river junks, fortress, banners, cranes, sun.
  File: assets/start-art.webp.
- Two liquid glass boxes read Five-Player Mode and Eight-Player Mode with
  role counts only. No explanation text. No Identity word.
- Tagline reads War of The Three Kingdoms. The button reads Confirm.
- Confirm goes to the game board with empty general tiles. Setup runs in
  the middle of the screen in four steps: seat order assignment, random
  role assignment, Monarch general selection, non-Monarch general
  selection.
- A Monarch user picks from Cao Cao, Liu Bei, Sun Quan, and 2 drawn
  generals. The 4 unpicked return to the pool.
- Ministers and Rebels draw 3 generals and pick 1. The Turncoat draws 4.
- A non-Monarch user sees the Monarch first, with seat, kingdom, and
  distance, before choosing, so a Minister can match the kingdom and a
  neighboring Rebel can pick an aggressive general.

## Mode tiles and setup refinements, Dec 23, 2026

- Five-Player and Eight-Player tiles are the same size. The count sits on
  the first line, Mode on the second, and role distribution shows in a
  2 by 2 grid.
- Turns run counterclockwise from the Monarch.
- Seat arrangement happens in the background and is not shown. Setup is
  three steps: role assignment, Monarch general selection, non-Monarch
  general selection.
- General selection shows three generals per row. Clicking a general shows
  its detail on the right side. Only Confirm locks the general in.
- No reveal-the-court step. After the user confirms, the board
  auto-populates.
- Monarch +1 health applies only above 5 players, per the rulebook.

## Setup text, turns, log, and menu, Dec 23, 2026

- Skill and End Turn buttons stay hidden during setup. Each new game
  resets hand, skill state, and generals, so no skill carries over.
- Setup text is minimal. Step 1 shows Role Assignment and the role only.
- A non-Monarch user can click the revealed Monarch general to read its
  kingdom, health, and skills.
- The Monarch takes the first turn. Play then rotates counterclockwise.
- Log closes with Close or by clicking open space outside it.
- Menu opens a popup with Home page and Resume.
- Home page asks first: a warning states the current game progress will
  be lost, with Go to home page and Cancel.
- Tagline reads Wars of The Three Kingdoms.
- Monarch reveal shows kingdom, health, and skills by default.
- Peach greys out at full health. Sun Shangxiang has 3 health, with the
  Monarch bonus labeled separately in 8-player games.
- Roster is the Basic 30 from Jason's edited GENERALS.md: Yue Jin,
  Lady Gan, Gongsun Zan, and Pan Feng added with new portraits, Yuan Shu
  removed, Xu Chu spelling from Jason's file. Skill text in game follows
  Jason's edited wording. His edited GAMECARDS.md is in the project too.
- Lady Gan redrawn older, seated by a garden pond holding a swaddled
  baby, after Jason's reference image.
- Pan Feng redrawn after Jason's reference: wild red hair, fur-trimmed
  armor, huge axe raised, mounted on a white horse.
- Gongsun Zan redrawn after Jason's reference: black armor, ornate
  helmet, armored white stallion, hand reaching toward the viewer.
- Yue Jin redrawn after Jason's reference: blue plume cape, spiked mace
  raised, armored horse charging through shallow water.
- Preparation-phase skill hook: at the start of the human turn the system
  asks Activate skill? with Yes and No buttons. Skills register in
  PREP_SKILLS by general name.
- Stargazing popup: 2 rows by 5 columns. Top row is top of deck, bottom
  row is bottom of deck, left to right is draw order. Cards move by drag
  or tap-to-pick then tap a slot, swapping with any card there. Confirm
  sets the deck order, then the draw phase draws the first two top cards.
  X equals alive players, capped at 5.
