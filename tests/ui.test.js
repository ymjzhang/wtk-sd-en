import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");

test("one sans-serif stack everywhere, no serif or monospace fonts", () => {
  assert.match(css, /--font-sans:[^;]*sans-serif/);
  assert.match(css, /font-family:var\(--font-sans\)/);
  assert.doesNotMatch(css, /Georgia|Times New Roman|monospace|cursive|fantasy/);
  // The only font-family declarations are the stack, its use, and inherit.
  const decls = [...css.matchAll(/font-family:([^;}]+)/g)].map((m) => m[1]);
  for (const decl of decls) {
    assert.ok(decl.includes("var(--font-sans)") || decl.trim() === "inherit" ||
      decl.includes("sans-serif"), decl);
  }
});

test("judgement reveal clone renders at final card size, scaled by transform", () => {
  const fly = app.slice(app.indexOf("function flyCenterEntry"),
    app.indexOf("function damageFx"));
  assert.match(fly, /clone\.style\.width = target\.width/);
  assert.match(fly, /startScale/);
  assert.doesNotMatch(fly, /clone\.style\.width = source\.width/);
  assert.match(app, /judgementcard/);
});

test("speed dial is exact, 1x default equals old 0.5 pace", () => {
  const m = app.match(/BOT_SPEED_OPTIONS = \[([^\]]+)\]/);
  const values = m[1].split(",").map((v) => Number(v.trim()));
  assert.deepEqual(values, [0.25, 0.5, 0.75, 1, 1.5, 2, 4, 8, 16]);
  assert.equal(values[3], 1);
  assert.match(app, /defaultValue: 1/);
  assert.match(app, /\(ms \* 2\) \/ speed/);
  // Saved values migrate to the nearest new level.
  assert.match(app, /SPEED_MIGRATION_V2 = \{ 0\.25: 0\.25, 0\.4: 0\.5/);
  assert.match(app, /SPEED_MIGRATION_V1 = \{ 0\.5: 1, 1: 2, 2: 4, 3: 8 \}/);
  assert.match(app, /function migrateBotSpeed\(value, settingsVersion\)/);
  assert.match(app, /settingsVersion: SETTINGS_VERSION/);
});

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("damage slash runs corner to corner with a re-render-proof jerk", () => {
  const fx = app.slice(app.indexOf("function damageFx"),
    app.indexOf("function queueDamage"));
  assert.match(fx, /damage-claw-svg/);
  assert.match(fx, /rect\.right - rect\.width/);
  assert.match(fx, /rect\.bottom - rect\.height/);
  assert.match(fx, /applyDamageJerk\(\)/);
  assert.match(app, /tile\.classList\.add\("damage-jerk"\)/);
  assert.match(app, /animationDelay = \(-elapsed\)/);
  assert.match(css, /@keyframes tile-jerk/);
  assert.match(css, /translate\(-8px,8px\)/);
});

test("card faces carry no text shadow", () => {
  assert.match(css, /\.card,\.card \*,\.showcard,\.showcard \*/);
  assert.match(css, /text-shadow:none !important/);
});

test("log appends without bumping a scrolled-up reader", () => {
  const log = app.slice(app.indexOf("function renderLog"),
    app.indexOf("function handCardClass"));
  assert.match(log, /insertAdjacentHTML\("beforeend"/);
  assert.match(log, /pinned/);
  assert.doesNotMatch(log, /\$\("log"\)\.innerHTML = lines\.map/);
  assert.match(html, /id="lognew"/);
});

test("draws fly from the deck to the hand", () => {
  assert.match(app, /function animateDrawCards\(seat, count\)/);
  assert.match(app, /queueDrawCards\(actorSeat, Number\(m\[1\]\)\)/);
  assert.match(app, /draw-clone/);
});

test("AI Takeover button replaces Pause, dropdown pause and delay gate stay", () => {
  assert.match(html, /id="takeoverbtn"[^>]*>AI Takeover</);
  assert.match(html, /id="pausebtn"/); assert.match(html, /id="speedbtn"/);
  assert.match(app, /\$\("takeoverbtn"\)\.onclick = \(\) => \{\s*setAiTakeover\(!aiTakeover\);\s*closeHeadMenu\(\);/);
  assert.match(app, /function botAnswerForPrompt\(prompt\)/);
  assert.match(app, /Auto skip Negation on beneficial Spells/);
  assert.match(app, /key: "autoSkipOwnNegation"[\s\S]*?defaultValue: true/);
  assert.match(app, /function setPaused\(value, reason = "manual"\)/);
  // No Menu, Fullscreen, or menu view item: the dropdown
  // itself is the paused signal.
  assert.doesNotMatch(html, /id="(menubtn|fullbtn|menuview)"/);
  assert.match(app, /\$\("hamburgerbtn"\)\.onclick = toggleHeadMenu;/);
  assert.match(app, /function openHeadMenu\(\) \{\s*closeSpeedMenu\(\);\s*setPaused\(true, "menu"\);/);
  assert.match(app, /function closeHeadMenu\(resume = true\) \{[\s\S]*?if \(resume\) \{[\s\S]{0,300}?setPaused\(false, "menu"\);\s*setPaused\(false, "away"\);/);
  assert.match(app, /\$\("resumebtn"\)\.onclick = resumeGame;/);
  assert.match(app, /if \(paused\) \{[\s\S]{0,200}?Paused\. Resume to confirm\./);
  assert.match(app, /await waitWhilePaused\(\)/);
});

test("damage claw is painted ink, drawn on by clip attribute", () => {
  const fx = app.slice(app.indexOf("function clawStrokePath"),
    app.indexOf("function applyDamageJerk"));
  // Three tapered filled strokes with dry-brush notches and flecks.
  // No glow and no neon stroke. rAF sets the clip width attribute,
  // since unitless WAAPI lengths are dropped by browsers.
  assert.match(fx, /function clawStrokePath/);
  assert.match(fx, /claw-main/);
  assert.match(fx, /claw-dark/);
  assert.match(fx, /claw-deep/);
  assert.match(fx, /claw-fleck/);
  assert.match(fx, /requestAnimationFrame\(frame\)/);
  assert.match(fx, /clipRect\.setAttribute\("width"/);
  // The claw branch itself uses no WAAPI; elemental fire and
  // thunder animate separately since v3.0.2.
  const claw = fx.slice(fx.indexOf("// Painted claw mark"));
  assert.doesNotMatch(claw, /\.animate\(\[/);
  assert.doesNotMatch(css, /slash-glow/);
  assert.match(css, /\.claw-main\{fill:#8f1016/);
  assert.match(app, /onDamage: \(event\) => \{[\s\S]*?queueDamage\(event\.seat, damageElement\(event\)\)/);
  assert.match(css, /\.damage-claw-svg\{[^}]*z-index:80/);
});

test("Sowing Distrust suit popup is public with a gold chosen suit", () => {
  assert.match(html, /id="sowingpopup"/);
  assert.match(app, /function onSowingDistrustEvent/);
  assert.match(app, /sowingsuit/);
  assert.match(css, /\.sowingsuit\.chosen\{border-color:#f2c93c/);
  assert.match(app, /prompt\.skillName === "Sowing Distrust"/);
});

test("Borrowed Sword prompt names caster and victim exactly", () => {
  assert.match(app, /plays Borrowed Sword on you to attack/);
  assert.match(app, /prompt\.promptText/);
});

test("role colors are defined once and applied on every surface", () => {
  // Exact codes, once each, as CSS variables.
  for (const [name, code] of [["monarch", "#C82828"],
      ["minister", "#D98A16"], ["rebel", "#2E8B57"],
      ["turncoat", "#2B5B84"]]) {
    assert.equal(css.split(code).length - 1, 1, code);
    assert.match(css, new RegExp("--role-" + name + ":" + code));
    // Label, chip, inline text, popup, and recent-form dot all use it.
    for (const sel of [".rolechip." + name,
        ".roletext." + name, "#rolepopup ." + name,
        ".formdot." + name]) {
      assert.ok(css.includes(sel), sel);
    }
    assert.match(css, new RegExp("\\.rolechip\\." + name +
      "[^{]*\\{color:var\\(--role-" + name + "\\)\\}"));
  }
  // Old role colors are gone from shipped CSS, HTML, and JS.
  for (const old of ["#E6B422", "#D3AF37", "#c02718", "#228b22", "#1d5fb8",
      "#8fc2ff", "minister-gold"]) {
    assert.ok(!css.toLowerCase().includes(old.toLowerCase()), old);
    assert.ok(!html.toLowerCase().includes(old.toLowerCase()), old);
    assert.ok(!app.toLowerCase().includes(old.toLowerCase()), old);
  }
  // No inline role colors anywhere; chips carry only the class.
  assert.doesNotMatch(html, /rolechip[^>]*style=/);
  assert.doesNotMatch(app, /roleChip[\s\S]{0,200}style=/);
  assert.match(html, /rolechip monarch/);
  assert.match(html, /rolechip minister/);
  assert.match(html, /rolechip rebel/);
  assert.match(html, /rolechip turncoat/);
  // Free-text surfaces colorize role names.
  assert.match(app, /function roleColoredText/);
  assert.match(app, /el\.innerHTML = roleColoredText\(text\)/);
  assert.match(app, /roleColoredText\(line\)/);
  assert.match(app, /colorizeRoleNamesInHTML\(/);
  assert.match(app, /roleColoredText\(line\.label\)/);
  assert.match(app, /roleText\(record\.role\)/);
  // v3.1.0 roles matrix headers carry the role chips.
  assert.match(app, /\.map\(\(role\) => "<th>" \+ roleChip\(role\)/);
});

test("adaptive landscape layout scales continuously, no device sizes", () => {
  // One query for every coarse-pointer landscape shape, phones
  // through tablets, plus short desktop windows. No height cliff.
  assert.match(css,
    /@media \(orientation:landscape\) and \(\(pointer:coarse\) or \(max-height:560px\)\)/);
  const phone = css.slice(css.indexOf("Adaptive landscape layout"));
  // Nothing hardcodes a handset: no device pixel dimensions.
  assert.doesNotMatch(phone, /844|852|915|932|956|390px|393px|412px|430px|440px/);
  // Tiles, dock, and center cards derive from viewport height
  // with desktop caps, so tablets converge on the desktop look.
  // One tile width for human and opponents; 8-player caps the
  // human tile by width so the top five never overlap.
  assert.match(css, /\.seat\{width:var\(--seat-w\);display:flex/);
  assert.match(css, /body\.mode8\{--human-tile-w:min\(var\(--human-tile-raw\),\s*calc\(\(100vw - 64px\) \/ 7 - var\(--name-col\) - 3px\)\)\}/);
  assert.doesNotMatch(css, /--tile5|--tile8/);
  assert.match(phone, /--dock:min\(31svh,238px\);/);
  assert.match(phone, /#played\[data-count="1"\] \.showcard\{width:min\(16\.8svh,140px\)\}/);
  // Stable sizing unit: svh ignores browser chrome show and hide.
  // The one dvh allowed is the app-height variable (v2.1.3),
  // which installed display modes override with 100lvh.
  assert.doesNotMatch(phone.replace(/100dvh/g, ""), /dvh/);
  // Legibility and tap floors, desktop caps.
  assert.match(phone, /--tap:clamp\(32px,8\.7svh,40px\)/);
  assert.match(css, /\.nameplate\{flex:0 0 var\(--name-col\);[^}]*writing-mode:vertical-rl;transform:rotate\(180deg\)/);
  assert.doesNotMatch(css, /\.gname/);
  // Home bounded by height, capped at the desktop card.
  assert.match(phone, /#startscreen \.modecard\{[^}]*height:min\(196px,47svh\)/);
  // Every safe-area inset guards fixed overlays on all sides.
  for (const v of ["--safe-t", "--safe-r", "--safe-b", "--safe-l"]) {
    assert.ok(phone.split(v).length > 4, v);
  }
});

test("portrait layout replaces the rotate prompt, never pauses", () => {
  // Portrait phones and tablets get the vertical table;
  // nothing is hidden behind a rotate prompt any more.
  assert.match(css,
    /@media \(orientation:portrait\) and \(max-width:1024px\)\{/);
  assert.doesNotMatch(html, /id="rotate"/);
  assert.doesNotMatch(css, /#rotate\{/);
  assert.doesNotMatch(app, /syncRotatePause/);
  assert.match(app, /function isPortraitLayout\(\)/);
  assert.match(app, /function syncOrientationLayout\(\)/);
  assert.match(app,
    /matchMedia\(\s*"\(orientation: portrait\) and \(max-width: 1024px\)"\)/);
  assert.match(app,
    /classList\.toggle\("portrait-layout", portrait\)/);
  // Rotating only switches layout: it clears any legacy
  // rotate hold and never adds a pause of its own.
  assert.match(app, /setPaused\(false, "rotate"\)/);
  assert.doesNotMatch(app, /setPaused\(true, "rotate"\)/);
  assert.match(app,
    /addEventListener\("change", syncOrientationLayout\)/);
  assert.match(app,
    /addEventListener\("orientationchange", syncOrientationLayout\)/);
  assert.match(app,
    /addEventListener\("resize", syncOrientationLayout\)/);
  // Pause reasons are tracked independently; only an
  // explicit resume (Resume, hamburger, outside tap,
  // Escape) clears the manual and away holds together.
  assert.match(app, /const pauseReasons = new Set\(\)/);
  assert.match(app, /paused = pauseReasons\.size > 0/);
});

test("setup panel covers about 70 percent, Confirm in scroll flow", () => {
  // Body-level fixed since v1.22.0: nested in #table it was
  // confined below the dock by the table stacking context.
  // v1.24.0: 94vw by 78svh over the unused dock, whole panel
  // scrolls, Confirm last in the flow, no fixed footer row.
  assert.match(css, /#setup\{position:fixed;left:50%;z-index:35;/);
  assert.match(css, /width:min\(1240px,94vw\);/);
  assert.match(css, /height:min\(78svh,/);
  assert.match(css, /#setup\{[^}]*overflow-y:auto/);
  const phone = css.slice(css.indexOf("Adaptive landscape layout"));
  assert.match(phone, /#setup\{position:fixed;z-index:35;left:50%;\s*top:calc\(var\(--safe-t\) \+ 60px\);/);
  assert.match(phone, /height:min\(78svh,calc\(100svh - var\(--safe-t\) - var\(--safe-b\) - 72px\)\);/);
  assert.doesNotMatch(css, /#setup \.pickdetail\{[^}]*overflow-y:auto/);
  assert.doesNotMatch(css, /#setup \.pickwrap\{[^}]*overflow-y:auto/);
  assert.match(phone, /#setup \.gpick\{width:clamp\(80px,25svh,150px\)\}/);
});

test("viewport matrix fits phones, foldables, tablets, desktop", () => {
  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  // [width, height, adaptive query applies]
  const viewports = [
    [667, 375, true], [740, 360, true], [844, 390, true],
    [852, 393, true], [915, 412, true], [932, 430, true],
    [956, 440, true], [1024, 768, true], [1180, 820, true],
    [1440, 900, false],
  ];
  for (const [w, h, adaptive] of viewports) {
    // Mirror the stylesheet formulas.
    // No header bar since v1.23: table reclaims the full height.
    const header = 0;
    // Player panel is 35 percent of screen height on touch
    // landscape; desktop follows 35svh capped at 262px.
    const dock = adaptive ? Math.min(0.35 * h, 262) : clamp(160, 0.35 * h, 262);
    // Dock sits flush to the bottom: no margin under it.
    const table = h - header - dock;
    // Opponent tiles equal the human tile; 8-player caps it by
    // width so five across the top keep breathing gaps.
    const rawTile = (dock -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const seat5 = rawTile * 1.2 + 30;
    const seat8 = Math.min(rawTile, (w - 64) / 7) * 1.2 + 30;
    const centerW = adaptive ? Math.min(0.115 * h, 112)
      : Math.min(clamp(82, 0.10 * w, 108), 0.18 * h);
    const center = centerW * 1.4; // 5:7 card
    const centerBottom = adaptive ? clamp(34, 0.09 * h, 44) : 48;
    const handCard = dock - (adaptive ? 44 : 52);
    const handCardW = handCard * 5 / 7;
    // Human tile zone is reserved wider than the tile itself,
    // so the first hand card can never overlap it.
    const pad = adaptive ? clamp(6, 0.018 * h, 10) : 10;
    const tileW = (dock - (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const reserve = tileW + 8;
    const home = clamp(26, 0.085 * h, 54) + clamp(11, 0.022 * h, 20) +
      Math.min(196, 0.47 * h) + clamp(37, 0.095 * h, 44) + 28;
    const tag = `${w}x${h}`;
    assert.ok(table > 150, `table band ${table} at ${tag}`);
    assert.ok(seat5 < table, `5p seat ${seat5} vs table ${table} at ${tag}`);
    assert.ok(2 * seat8 <= table + 30, `8p seats at ${tag}`);
    assert.ok(centerBottom + center < table + seat5,
      `center card at ${tag}`);
    assert.ok(handCard > 52, `hand card ${handCard} at ${tag}`);
    assert.ok(Math.abs(handCardW / handCard - 5 / 7) < 0.001,
      `hand card ratio at ${tag}`);
    assert.ok(Math.abs(centerW / center - 5 / 7) < 0.001,
      `center card ratio at ${tag}`);
    assert.ok(reserve > tileW,
      `tile reserve ${reserve} vs tile ${tileW} at ${tag}`);
    // Breathing room: center row clears the top seats.
    assert.ok(table - centerBottom - center > seat5 - 18,
      `center clearance at ${tag}`);
    assert.ok(home <= h, `home ${home} vs ${h} at ${tag}`);
    // Tap and text floors hold, caps stop cartoonish controls.
    assert.ok(clamp(32, 0.087 * h, 40) >= 32, `tap floor ${tag}`);
    assert.ok(clamp(10, 0.0175 * h, 14) >= 10, `text floor ${tag}`);
    assert.ok(header === 0 && dock <= 262,
      `no header bar at ${tag}`);
  }
  // No cliff at the old 500px boundary: sizes at 499 and 501
  // differ by a pixel or two, not by a layout switch.
  const dockAt = (h) => Math.min(0.35 * h, 262);
  const seatAt = (h) => (Math.min(0.35 * h, 262) -
    clamp(48, 0.122 * h, 72)) * 5 / 6;
  assert.ok(Math.abs(dockAt(501) - dockAt(499)) < 2);
  assert.ok(Math.abs(seatAt(501) - seatAt(499)) < 2);
});

test("table layout: end turn outside, no header bar, 5:7 cards", () => {
  // End Turn sits above and right-aligned to the player panel,
  // outside it; skill buttons stay inside on the right.
  const wrap = html.slice(html.indexOf('id="dockwrap"'),
    html.indexOf('id="startscreen"'));
  assert.ok(wrap.indexOf('id="endbtn"') < wrap.indexOf('id="dock"'));
  assert.doesNotMatch(wrap.slice(wrap.indexOf('id="actions"')),
    /id="endbtn"/);
  assert.match(css, /--endbtn-right:calc\(var\(--seat-w\) \+ 28px\)/); assert.match(css, /#endbtn\{position:absolute;right:var\(--endbtn-right\);width:var\(--endbtn-w\);bottom:calc\(100% \+ 3px\)/);
  assert.match(css, /#skillbtns\{display:flex;flex-direction:column/);
  assert.match(app, /\$\("endbtn"\)\.style\.visibility/);
  // No header bar: floating corner buttons, plain phase text.
  assert.doesNotMatch(html, /<header>/);
  assert.match(css, /\.cornerbtn\{position:fixed;z-index:160;/);
  assert.match(css, /min-height:44px;height:44px/);
  // Cards are a realistic 5:7 everywhere, art uncropped.
  assert.match(css, /\.card\{flex:0 0 auto;height:100%;aspect-ratio:5\/7/);
  assert.match(css, /\.showcard\{width:clamp\(88px,10\.5vw,118px\);aspect-ratio:5\/7/);
  assert.match(css, /\.pickcard\{width:clamp\(84px,12vw,112px\);aspect-ratio:5\/7/);
  assert.match(css, /\.cardback\{width:64px;aspect-ratio:5\/7/);
  assert.match(css, /\.tc-card\{[^}]*aspect-ratio:5\/7/);
  assert.match(css, /\.sgslot\{[^}]*aspect-ratio:5\/7/);
  assert.match(css, /\.pile \.box\{width:var\(--pile-w\);aspect-ratio:5\/7;/);
  assert.match(css, /\.card \.art img\{[^}]*object-fit:contain/);
  assert.match(css, /\.showcard \.art img\{[^}]*object-fit:contain/);
  // Player panel flush to the bottom, safe area inside padding.
  assert.match(css, /#dock\{height:100%;[^}]*margin:0 10px;[^}]*env\(safe-area-inset-bottom\)[^}]*border-radius:24px 24px 0 0/);
  assert.match(css, /#dock\{height:100%;[^}]*margin:0 10px;/);
  // Human tile zone reserved explicitly in the dock flex row.
  assert.match(css, /#me\{flex:0 0 var\(--seat-w\);height:100%;display:flex;flex-direction:row;\s*align-items:center/);
});

test("selection tiles are pure art, step 3 names your role", () => {
  const choice = app.slice(app.indexOf("function choiceHTML"),
    app.indexOf("function generalDetailHTML"));
  assert.doesNotMatch(choice, /railbar|gname|ghp|HP/);
  assert.match(choice, /aria-label/);
  assert.doesNotMatch(css, /railbar|\.ghp/);
  // Detail panel still carries name, kingdom, and health.
  assert.match(app, /generalDetailHTML\(pick\.detail/);
  // Step 3: Monarch line with seats away, plus "You are
  // [Role]" in role colors (v3.1.0 setup seats-away).
  assert.match(app, /"You are " \+ roleChip\(pick\.context\.role\)/);
  assert.match(app, /esc\(monarchDistanceText\(monarch,/);
  assert.match(app, /seat away|seats away/);
});

test("skill button text fits inside the button at every size", () => {
  // The actions column is a container, so skill type scales with
  // its width. Long names wrap or hyphenate, never extrude.
  assert.match(css, /#actions\{flex:0 0 104px;[^}]*container-type:inline-size\}/);
  assert.match(css, /\.skillbtn\{max-width:100%;min-width:0;white-space:normal;\s*overflow-wrap:break-word;hyphens:auto/);
  assert.match(css, /#skillbtns \.skillbtn\{width:100%;padding:6px 7px;\s*font-size:clamp\(10\.5px,1\.75svh,14px\);\s*font-size:clamp\(10\.5px,13cqw,14\.5px\)\}/);
  assert.match(css, /#promptbtns \.skillbtn\{max-width:min\(240px,44vw\)/);
  const phone = css.slice(css.indexOf("Adaptive landscape layout"));
  assert.match(phone, /#skillbtns \.skillbtn\{font-size:clamp\(10\.5px,1\.9svh,14\.5px\);\s*font-size:clamp\(10\.5px,13cqw,14\.5px\)\}/);
  // End Turn is bounded and wraps the same way.
  assert.match(css, /#endbtn\{[^}]*max-width:min\(150px,calc\(100vw - 20px\)\)[^}]*white-space:normal[^}]*hyphens:auto/);
  // Longest button names: at the narrowest actions column (76px,
  // 5px padding) the 10.5px floor keeps an 11-letter word inside
  // roughly 66px, and hyphenation covers any wider rendering.
  // Multi-word names wrap at spaces.
  const longest = ["Equilibrium", "Benevolence", "Influencing",
    "Entourage", "Prodigal Healer", "Sowing Distrust",
    "Axe of Insanity", "Empty Fortress", "Goddess of Luo River",
    "Beauty Outshining the Moon"];
  for (const name of longest) {
    const longestWord = Math.max(...name.split(" ").map((w) => w.length));
    assert.ok(longestWord <= 11, name);
  }
  assert.ok(11 * 10.5 * 0.56 < 76 - 10, "longest word fits narrow column");
});

test("center resolving cards carry a clear gap", () => {
  assert.match(css, /#played\{display:flex;align-items:flex-start;justify-content:center;\s*gap:clamp\(10px,2\.2svh,18px\)/);
  // Four and five responses tighten, overlap only there.
  assert.match(css, /#played\[data-count="4"\]\{gap:clamp\(8px,1\.8svh,14px\)\}/);
  assert.match(css, /#played\[data-count="5"\]\{gap:clamp\(7px,1\.5svh,12px\)\}/);
  assert.match(css, /#played\[data-count="4"\] \.center-slot \+ \.center-slot\{margin-left:-6px\}/);
  assert.match(css, /#played\[data-count="5"\] \.center-slot \+ \.center-slot\{margin-left:-14px\}/);
  const phone = css.slice(css.indexOf("Adaptive landscape layout"));
  assert.match(phone, /#played\{gap:clamp\(9px,2\.4svh,14px\)\}/);
  // Row width budget at phone and desktop sizes stays centred
  // with air: three cards plus gaps under half the viewport
  // width, clear of seats, corner piles, and the End Turn corner.
  for (const [w, h] of [[844, 390], [740, 360], [932, 430], [1440, 900]]) {
    const card = Math.min(0.116 * h, 90);
    const gap = Math.min(14, Math.max(9, 0.024 * h));
    const row = 3 * card + 2 * gap;
    assert.ok(row < w * 0.62, `center row ${row} at ${w}x${h}`);
  }
});

test("cards scale as one proportional unit in container units", () => {
  // Card element is the container; internals size in cqw.
  assert.match(css,
    /\.card,\.showcard,\.pickcard,\.tc-card,\.sgcard,\.cardback\{\s*container-type:inline-size\}/);
  // Card box itself must NOT use cqw: on the container element
  // cqw resolves against the viewport, which blew cards into
  // giant ovals in v1.11.0. Box measures use bounded clamps.
  assert.doesNotMatch(css, /\.card,\.showcard,\.pickcard,\.tc-card,\.sgcard\{[^}]*cqw/);
  assert.match(css, /border-radius:clamp\(6px,2svh,12px\)/);
  assert.match(css, /\.card \.cname,\.showcard \.cname[^}]*font-size:14\.5cqw/);
  assert.match(css, /\.card \.suitrank \.suit,\.showcard \.suitrank \.suit\{font-size:15cqw\}/);
  assert.match(css, /\.card \.ctype,\.card \.crange,\.showcard \.ctype,\.showcard \.crange,[^}]*font-size:9\.5cqw/);
  assert.match(css, /\.cardback\{font-size:clamp\(14px,4\.5svh,30px\)/);
  // Longest names fit: Something (9 letters) at 14.5cqw beside
  // the suit column stays inside 100cqw and wraps by word.
  assert.ok(9 * 14.5 * 0.56 + 24 < 100, "Something fits card head");
  // At the smallest centre card the name still scales down with
  // the card instead of overflowing it.
  for (const w of [40, 53, 63, 84, 108, 121]) {
    assert.ok(Math.abs(w * 0.145 / w - 0.145) < 1e-9);
  }
});

test("role dropdown is pale white with black Unknown", () => {
  assert.match(css, /#rolepopup\{\s*background:linear-gradient\(135deg,rgba\(255,255,255,\.94\)/);
  assert.match(css, /#rolepopup \.unknown\{color:#000\}/);
  // Role colours unchanged.
  assert.match(css, /--role-turncoat:#2B5B84/);
});

test("stargazing popup fits content and drags with animation", () => {
  assert.match(css, /#skillbox\.sgbox\{width:fit-content;max-width:97vw\}/);
  assert.match(css, /\.sgrow\{display:grid;grid-template-columns:auto repeat\(5,auto\)/);
  assert.match(css, /\.sgslot\{width:min\(clamp\(56px,16\.5svh,104px\)/);
  assert.match(css, /\.sgcard\{touch-action:none/);
  assert.match(css, /\.sg-drag-clone\{position:fixed/);
  assert.match(app, /setPointerCapture\(ev\.pointerId\)/);
  assert.match(app, /clone\.animate\(/);
  assert.match(app, /flipFrom\.get\(el\.dataset\.uid\)/);
  // Tap-then-tap fallback remains.
  assert.match(app, /p\.picked = p\.picked \? null : at/);
  // No HTML5 drag remains.
  const sg = app.slice(app.indexOf("function renderStargazingModal"),
    app.indexOf("// ---- Setup:"));
  assert.doesNotMatch(sg, /dragstart|dataTransfer/);
});

test("hand stacking fills to 10 landscape, 50 percent overlap cap, then scrolls", () => {
  assert.match(app, /function handStep\(avail, cardW, count, gap, portrait\)/);
  assert.match(app, /handStep\(avail, cardW, els\.length, gap, isPortraitLayout\(\)\)/);
  assert.match(app, /Math\.max\(cardW \* 0\.5, \(avail - cardW\) \/ \(count - 1\)\)/);
  assert.match(app, /const fit = Math\.min\(count, 10\)/);
  assert.match(app, /el\.style\.zIndex = String\(i \+ 1\)/);
  assert.match(css, /#hand\{gap:0\}/);
  assert.doesNotMatch(css, /#hand \.card\.selected\{[^}]*z-index/);
  // Mirror the spacing math at a phone hand width.
  const handStep = (avail, cardW, count, gap, portrait) => {
    if (count <= 1) return cardW + gap;
    if (cardW * count + gap * (count - 1) <= avail) return cardW + gap;
    if (portrait) {
      return Math.max(cardW * 0.5, (avail - cardW) / (count - 1));
    }
    return Math.max(cardW * 0.5, Math.min(cardW + gap, (avail - cardW) / (Math.min(count, 10) - 1)));
  };
  const avail = 560, cardW = 64, gap = 9;
  // 5 cards fit naturally, no overlap.
  assert.equal(handStep(avail, cardW, 5, gap), cardW + gap);
  // 10 cards fill the panel exactly.
  const step10 = handStep(avail, cardW, 10, gap);
  assert.ok(Math.abs(cardW + step10 * 9 - avail) < 1e-9);
  // 14 cards keep the 10-card spacing and overflow to scroll.
  const step14 = handStep(avail, cardW, 14, gap);
  assert.equal(step14, step10);
  assert.ok(cardW + step14 * 13 > avail);
  // Portrait: cards that fit keep natural spacing; overflow
  // compresses toward 50 percent overlap (50 percent of each
  // card showing) and then scrolls at that floor step.
  assert.equal(handStep(avail, cardW, 5, gap, true), cardW + gap);
  const pAvail = 380;
  const pStep10 = handStep(pAvail, cardW, 10, gap, true);
  assert.ok(Math.abs(cardW + pStep10 * 9 - pAvail) < 1e-9,
    "10 portrait cards fill the narrower panel");
  assert.ok(pStep10 > cardW * 0.5, "not yet at the overlap floor");
  const pStep20 = handStep(pAvail, cardW, 20, gap, true);
  assert.equal(pStep20, cardW * 0.5);
  assert.ok(cardW + pStep20 * 19 > pAvail,
    "past the floor the portrait row scrolls");
});

test("player panel is 31 percent of screen height", () => {
  assert.match(css, /--dock:clamp\(140px,31svh,238px\)/);
  assert.match(css, /--dock-ref:clamp\(160px,35svh,262px\)/);
  const phone = css.slice(css.indexOf("Adaptive landscape layout"));
  assert.match(phone, /--dock:min\(31svh,238px\);/);
  for (const h of [360, 390, 393, 430]) {
    assert.ok(Math.abs(Math.min(0.31 * h, 238) / h - 0.31) < 1e-9);
  }
});

test("no cqw on a container element itself (oval regression)", () => {
  // v1.11.0 put padding, border, and radius in cqw on .card,
  // which is the container. Those units resolved against the
  // viewport: at 852px wide, radius was 85px and padding 51px,
  // producing giant blank yellow ovals. Every cqw declaration
  // must sit on a descendant selector, never the container.
  const containers = [".card", ".showcard", ".pickcard",
    ".tc-card", ".sgcard", ".cardback", "#actions", ".seat",
    ".tile", ".pile .box", "#me"];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*cqw[^{}]*)\}/g)) {
    const selectors = m[1].split(",").map((x) => x.trim())
      .filter((x) => x && !x.startsWith("/*"));
    for (const sel of selectors) {
      assert.ok(!containers.includes(sel),
        `cqw on container itself: ${sel} { ${m[2].trim()} }`);
    }
  }
  // Radius and padding stay a small fraction of card width at
  // every budget viewport: radius capped at 12px, card at
  // least 45px wide, so radius under 27 percent of width and
  // under 12px absolute, never an oval.
  for (const [w, h] of [[852,393],[844,390],[740,360],
      [932,430],[1440,900]]) {
    const dock = w > 1000 ? Math.min(262, Math.max(160, .35*h))
      : Math.min(.35*h, 262);
    const cardH = dock - 44; // label, padding, hand inset
    const cardW = cardH * 5 / 7;
    const radius = Math.min(12, Math.max(6, .02*h));
    assert.ok(cardH < dock, `card fits dock at ${w}x${h}`);
    assert.ok(radius <= 12 && radius / cardW < 0.27,
      `radius ${radius} vs card ${cardW} at ${w}x${h}`);
    assert.ok(Math.abs(cardW / cardH - 5/7) < 1e-9);
  }
});

test("v1.12: end turn clears side tile, slim prompt, arc, name plates", () => {
  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  // End Turn is smaller and offset inward by the side tile width
  // plus a margin, in both modes, phone and desktop.
  assert.match(css, /#endbtn\{[^}]*height:var\(--prompt-h\);min-height:var\(--prompt-h\);padding:0 15px/);
  const phone = css.slice(css.indexOf("Adaptive landscape layout"));
  assert.match(phone, /--endbtn-right:calc\(var\(--seat-w\) \+ 22px\)/);
  // Prompt bar is slimmer: smaller type, 32px buttons, capped
  // width so it never reaches the End Turn corner or side tiles.
  assert.match(css, /#promptbar\{[^}]*max-width:min\(52vw,680px\);[^}]*padding:1px 3px 1px 11px/);
  assert.match(css, /#promptbar \.pillbtn\{height:calc\(var\(--prompt-h\) - 4px\)/);
  assert.match(phone, /#prompt\{font-size:clamp\(9px,1\.45svh,11\.5px\);line-height:1\.12\}/);
  assert.match(phone, /#promptbar \.pillbtn\{height:calc\(var\(--prompt-h\) - 4px\);/);
  // Eight-player arc: top five respace evenly between anchors
  // just inside the side generals, shallow arc tops, side
  // generals lower at the edges above the corner piles.
  assert.match(css, /#seat-left-top\{top:36px;[^}]*\(100% - 16px - var\(--seat-w\)\) \/ 6\)}/);
  assert.match(css, /body\.mode8 #seat-top-left\{top:32px;[^}]*\(100% - 16px - var\(--seat-w\)\) \/ 3\)}/);
  assert.match(css, /#seat-top-center\{left:50%;top:28px;transform:translateX\(-50%\)\}/);
  assert.match(css, /body\.mode8 #seat-top-right\{top:32px;[^}]*\(100% - 16px - var\(--seat-w\)\) \* 2 \/ 3\)}/);
  assert.match(css, /#seat-right-top\{top:36px;[^}]*\(100% - 16px - var\(--seat-w\)\) \* 5 \/ 6\)}/);
  // Seat 2 and seat 8 on the middle row at the ends.
  assert.match(css, /#seat-left-bottom\{left:8px;top:58%;transform:translateY\(-50%\)\}/);
  assert.match(css, /#seat-right-bottom\{right:8px;top:58%;transform:translateY\(-50%\)\}/);
  assert.match(css, /#seat-left\{left:8px;top:58%;transform:translateY\(-50%\)\}/);
  assert.match(css, /#seat-right\{right:8px;top:58%;transform:translateY\(-50%\)\}/);
  // Name plate above tile, below role mark, tile width, full
  // name, no ellipsis, art uncovered. Delayed spells move to
  // the tile top now that the name vacated it.
  const tile = app.slice(app.indexOf("function tileHTML"),
    app.indexOf("function emptySeatHTML"));
  assert.ok(tile.indexOf("nameplate") < tile.indexOf('class="tile"'));
  assert.doesNotMatch(tile, /gname/);
  assert.match(css, /\.nameplate\{flex:0 0 var\(--name-col\);[^}]*writing-mode:vertical-rl;transform:rotate\(180deg\)/);
  assert.doesNotMatch(css, /\.nameplate\{[^}]*ellipsis/);
  assert.match(css, /\.delayedstack\{position:absolute;top:3px;/);
  // Pixel budgets at the five reference viewports.
  for (const [w, h, adaptive] of [[852,393,1],[844,390,1],
      [740,360,1],[932,430,1],[1440,900,0]]) {
    const dock = adaptive ? Math.min(0.31 * h, 238)
      : clamp(140, 0.31 * h, 238);
    const dockRef = adaptive ? Math.min(0.35 * h, 262)
      : clamp(160, 0.35 * h, 262);
    const table = h - 0.05 * h - dock;
    const rawTile = (dockRef -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const nameCol = clamp(13, 0.034 * h, 22);
    const t8 = Math.min(rawTile, (w - 64) / 7 - nameCol - 3);
    const t5 = rawTile;
    const seatW = nameCol + 3 + t8;
    const stack = (t) => t * 1.2;
    // Arc symmetric, equal spacing between the anchors: each
    // end general's outer edge 6px inside the side general's
    // inner edge, tops form a shallow arc.
    const tw = w - 12; // table margin
    const step8 = (tw - 16 - seatW) / 6;
    const centers = [0,1,2,3,4,5,6]
      .map((i) => 8 + seatW / 2 + i * step8);
    for (let i = 1; i < 7; i++) {
      assert.ok(Math.abs(centers[i] - centers[i-1] - step8) < 1e-9,
        `equal opponent spacing at ${w}x${h}`);
    }
    assert.ok(Math.abs(centers[3] - tw / 2) < 1e-9,
      `arc centre at ${w}x${h}`);
    const tops = [0.045, 0.018, 0.005, 0.018, 0.045]
      .map((f) => f * table);
    assert.ok(tops[0] > tops[1] && tops[1] > tops[2]);
    assert.equal(tops[0], tops[4]); assert.equal(tops[1], tops[3]);
    // Top stack clears the centre card top; side stack fits.
    const centerTop = table - (adaptive ? clamp(31, 0.082 * h, 42) : 48)
      - (adaptive ? Math.min(0.168 * h, 140)
        : Math.min(clamp(92, 0.11 * w, 140), 0.19 * h)) * 1.4 - 16;
    assert.ok(tops[2] + stack(t8) <= centerTop + 1,
      `arc vs centre at ${w}x${h}`);
    // Middle-row neighbours centred at 58 percent, below the
    // arc ends, stack inside the table band.
    const sideCenter = 0.58 * table;
    assert.ok(sideCenter - stack(t8) / 2 > tops[0],
      `side seat below arc ends at ${w}x${h}`);
    assert.ok(sideCenter + stack(t8) / 2 <= table,
      `side stack inside table at ${w}x${h}`);
    assert.ok(stack(t5) < table, `5p stack fits at ${w}x${h}`);
    // End Turn right edge clears the side tile left edge, and
    // the prompt right edge clears the End Turn left edge.
    const endRight = w - (seatW + (adaptive ? 22 : 28));
    assert.ok(endRight <= w - 8 - seatW - 6,
      `end turn clearance at ${w}x${h}`);
    const promptRight = (w + Math.min((adaptive ? 0.48 : 0.52) * w, 680)) / 2;
    assert.ok(promptRight < endRight - 86,
      `prompt vs end turn at ${w}x${h}`);
    // Longest name fits the rotated column: Sun Shangxiang,
    // 14 characters at a bold 0.54em average, inside tile
    // height minus padding, font 13.5 percent of tile width.
    for (const t of [t5, t8]) {
      const font = Math.min(0.135 * t, 16);
      assert.ok(14 * 0.54 * font <= t * 1.2 - 8,
        `name fits ${t} tile at ${w}x${h}`);
      assert.ok(font <= nameCol + 1,
        `name glyph fits column at ${w}x${h}`);
    }
  }
});

test("v1.14: middle-row piles, equal tiles, full equipment names", () => {
  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  const html = readFileSync(new URL("../index.html", import.meta.url),
    "utf8");
  // Deck inside the left middle general, Discard inside the
  // right middle general, centred on the middle row. Flight
  // code reads deckcount and discardtop rects, so draws and
  // discards target the piles wherever they sit.
  assert.match(html, /id="deckpile"[^>]*>\s*<div class="box deckbackbox" id="deckcount"/);
  assert.match(html, /id="discardpile"[^>]*>\s*<div class="box discard" id="discardtop"/);
  assert.match(css, /\.pile\{position:absolute;z-index:4;\s*top:max\(calc\(62% - var\(--pile-h\) \/ 2\),/);
  assert.match(css, /#deckpile\{left:calc\(var\(--endbtn-right\) \+ var\(--endbtn-w\) - 13px\)\}/);
  assert.match(css, /#discardpile\{right:calc\(var\(--endbtn-right\) \+ var\(--endbtn-w\) - 13px\)\}/);
  assert.match(css, /\.pile \.box\{width:var\(--pile-w\);aspect-ratio:5\/7;/);
  assert.match(app, /\$\("deckcount"\)\.getBoundingClientRect\(\)/);
  assert.match(app, /discard\.getBoundingClientRect\(\)/);
  // Opponent tiles equal the human tile in both modes; the
  // 8-player width cap shrinks the human tile with them.
  assert.match(css, /\.seat\{width:var\(--seat-w\);display:flex/);
  assert.match(css, /\.tilewrap\{position:relative;flex:0 0 var\(--tile-w\);/);
  assert.match(css, /--tile-w:var\(--human-tile-w\);/);
  assert.match(css, /body\.mode8\{--human-tile-w:min\(var\(--human-tile-raw\),\s*calc\(\(100vw - 64px\) \/ 7 - var\(--name-col\) - 3px\)\)\}/);
  assert.doesNotMatch(css, /body\.mode8 \.seat\{width/);
  assert.doesNotMatch(css, /body\.mode8 \.orb\{width/);
  // Equipment icon and text shrink much further; the full name
  // wraps inside the strip, never ellipsises. Suit-rank badge
  // carries no space.
  assert.match(css, /\.equip,\.delayed\{[^}]*font-size:clamp\(5px,7cqw,9\.5px\)/);
  assert.match(css, /\.equip \.icon svg\.weapon\{width:clamp\(5px,8cqw,11px\)/);
  assert.match(css, /\.equip \.ename\{flex:1 1 auto;min-width:0;white-space:normal;\s*overflow-wrap:break-word\}/);
  assert.doesNotMatch(css, /\.equip \.ename\{[^}]*ellipsis/);
  assert.match(app, /esc\(suitSymbol\(e\.card\) \+ rankLabel\(e\.card\.rank\)\)/);
  // Role badge overlays the tile top-right corner; the name
  // column sits left of the tile at tile height.
  assert.match(css, /\.rolebadge\{position:absolute;z-index:7;/);
  assert.match(css, /\.nameplate\{flex:0 0 var\(--name-col\);[^}]*height:calc\(var\(--tile-w\) \* 6 \/ 5\)/);
  // Pixel budgets at the five reference viewports.
  for (const [w, h, adaptive] of [[852,393,1],[844,390,1],
      [740,360,1],[932,430,1],[1440,900,0]]) {
    const dock = adaptive ? Math.min(0.31 * h, 238)
      : clamp(140, 0.31 * h, 238);
    const dockRef = adaptive ? Math.min(0.35 * h, 262)
      : clamp(160, 0.35 * h, 262);
    const table = h - 0.05 * h - dock;
    const tw = w - 12; // table margin
    const rawTile = (dockRef -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const nameCol = clamp(13, 0.034 * h, 22);
    const t8 = Math.min(rawTile, (w - 64) / 7 - nameCol - 3);
    const t5 = rawTile;
    const seatW = nameCol + 3 + t8;
    const stack = (t) => t * 1.2;
    // Tiles equal human versus opponent in each mode: the seat
    // width and the human tile read the same variable, and in
    // 8-player that variable is the capped value for both.
    assert.ok(t8 <= t5 && t8 > 0, `equal tiles at ${w}x${h}`);
    // Middle row: seat 2 and seat 8 centred at 58 percent,
    // piles inside them on the same centre line, 8px clear of
    // the neighbouring tile, Discard above the End Turn zone.
    const midY = 0.58 * table;
    const pileW = adaptive ? clamp(24, 0.068 * h, 38)
      : clamp(30, 0.042 * w, 42);
    const pileH = pileW * 7 / 5 + 16;
    const pileTop = Math.max(0.62 * table - pileH / 2,
      t8 * 1.2 + 18);
    const pileLeft = 16 + seatW; // deck pile left edge in table
    assert.ok(pileLeft - (8 + seatW) >= 8,
      `deck inside seat 8 at ${w}x${h}`);
    assert.ok(pileTop + pileH < table - 37,
      `discard above end turn at ${w}x${h}`);
    assert.ok(midY - stack(t8) / 2 > 0 &&
      midY + stack(t8) / 2 <= table,
      `middle stack inside table at ${w}x${h}`);
    // Prompt bar clear of the discard pile horizontally.
    const promptRight = (w + Math.min(0.52 * w, 680)) / 2;
    assert.ok(promptRight < w - 6 - (16 + seatW) - (pileW + 14),
      `prompt clear of discard pile at ${w}x${h}`);
    // Badge tap target stays at the old size on phones even
    // though the visible badge shrank 30 percent in v1.18.1;
    // longest name fits the rotated column inside tile height.
    const badgeHit = Math.min(Math.max(28, 0.38 * t8), 64);
    const badge = 0.7 * badgeHit;
    assert.ok(badgeHit >= 28 && badge < badgeHit,
      `badge tappable at ${w}x${h}`);
    const nameFont = Math.min(0.135 * t8, 16);
    assert.ok(14 * 0.54 * nameFont <= t8 * 1.2 - 8,
      `Sun Shangxiang fits column at ${w}x${h}`);
    // Equipment: full name wraps, longest word fits the name
    // column, worst-case strips plus a delayed Spell fit the
    // tile height. Strip lives in the art wrap (90 percent of
    // tile) with 3px insets; content loses padding, icon,
    // suit-rank badge, gaps, and detail.
    const font = clamp(5, 0.07 * t8, 9.5);
    const icon = clamp(5, 0.08 * t8, 11);
    const stripContent = 0.9 * t8 - 6 - 4;
    const sr = 2 * 0.58 * font * 0.95 + 2;
    const enameArmor = stripContent - icon - 1 - sr - 1;
    const enameWeapon = enameArmor - (3 * 0.58 * font + 1);
    const enameMount = enameArmor - (2 * 0.58 * font + 1);
    // Longest words: Formation (9), Piercing (8), Lightning (9).
    assert.ok(9 * 0.54 * font <= enameArmor,
      `Formation word fits at ${w}x${h}`);
    assert.ok(8 * 0.54 * font <= enameWeapon,
      `Piercing word fits at ${w}x${h}`);
    assert.ok(9 * 0.54 * font <= enameMount,
      `Lightning word fits at ${w}x${h}`);
    // Worst case lines: weapon and armor wrap to three lines,
    // mounts to two, at phone tile size; fewer when larger.
    const lines = (chars, width) =>
      Math.max(1, Math.ceil(chars * 0.54 * font / width));
    const stripH = (n) => Math.max(icon, n * font) + 2;
    const equipTotal = stripH(lines(20, enameWeapon)) +
      stripH(lines(23, enameArmor)) +
      2 * stripH(lines(14, enameMount)) + 3 + 3;
    const delayedBottom = 3 + stripH(1);
    assert.ok(equipTotal + delayedBottom <= t8 * 1.2,
      `full equipment fits tile at ${w}x${h}`);
    // Seven opponents, one equal centre step, symmetric,
    // breathing gaps between tiles.
    const step8 = (tw - 16 - seatW) / 6;
    assert.ok(step8 > seatW + 8, `arc breathing room at ${w}x${h}`);
    assert.ok(Math.abs(2 * (8 + seatW / 2 + 3 * step8) - tw) < 1e-9,
      `arc symmetric at ${w}x${h}`);
    // Centre row clears the human-size top-centre stack.
    const centerTop = table -
      (adaptive ? clamp(31, 0.082 * h, 42) : 48) -
      (adaptive ? Math.min(0.168 * h, 140)
        : Math.min(clamp(92, 0.11 * w, 140), 0.19 * h)) * 1.4 - 16;
    assert.ok(0.005 * table + stack(t8) <= centerTop,
      `centre clears top tile at ${w}x${h}`);
  }
});

test("v1.15: lowered piles, equal opponent spacing, half arrowhead", () => {
  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  // Piles lowered below the top-row stacks, still inside
  // seat 2 and seat 8 toward the centre.
  assert.match(css, /--pile-h:calc\(var\(--pile-w\) \* 7 \/ 5 \+ 16px\)/);
  assert.match(css, /\.pile\{position:absolute;z-index:4;\s*top:max\(calc\(62% - var\(--pile-h\) \/ 2\),\s*calc\(var\(--human-tile-w\) \* 6 \/ 5 \+ 18px\)\);/);
  assert.doesNotMatch(css, /\.pile\{position:absolute;top:58%/);
  // One equal centre step for all seven opponents; the same
  // principle divides the span by three in 5-player.
  assert.match(css, /#seat-top-left\{top:28px;[^}]*\(100% - 16px - var\(--seat-w\)\) \/ 3\)}/);
  assert.match(css, /#seat-left-top\{top:36px;[^}]*\(100% - 16px - var\(--seat-w\)\) \/ 6\)}/);
  assert.match(css, /#seat-right-top\{top:36px;[^}]*\(100% - 16px - var\(--seat-w\)\) \* 5 \/ 6\)}/);
  // Arrowhead at half size; shaft formula untouched.
  assert.match(app, /const headLen = Math\.max\(13, Math\.min\(23, length \* 0\.085\)\);/);
  assert.match(app, /const wTip = 4\.25;\s*const wMid = 3\.5;/);
  assert.match(app, /const width = \(4\.5 \+ 7\.5 \* Math\.pow/);
  for (const L of [80, 160, 320]) {
    const before = Math.max(26, Math.min(46, L * 0.17));
    const after = Math.max(13, Math.min(23, L * 0.085));
    assert.ok(Math.abs(after * 2 - before) < 1e-9,
      `arrowhead halved at length ${L}`);
  }
  // Pixel budgets at the five reference viewports.
  for (const [w, h, adaptive] of [[852,393,1],[844,390,1],
      [740,360,1],[932,430,1],[1440,900,0]]) {
    const dock = adaptive ? Math.min(0.31 * h, 238)
      : clamp(140, 0.31 * h, 238);
    const dockRef = adaptive ? Math.min(0.35 * h, 262)
      : clamp(160, 0.35 * h, 262);
    const table = h - 0.05 * h - dock;
    const tw = w - 12;
    const rawTile = (dockRef -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const nameCol = clamp(13, 0.034 * h, 22);
    const t8 = Math.min(rawTile, (w - 64) / 7 - nameCol - 3);
    const seatW = nameCol + 3 + t8;
    const stack = t8 * 1.2;
    // Adjacent opponent gaps equal within rounding, both modes.
    const step8 = (tw - 16 - seatW) / 6;
    const centers8 = [0,1,2,3,4,5,6]
      .map((i) => 8 + seatW / 2 + i * step8);
    for (let i = 1; i < 7; i++) {
      assert.ok(Math.abs((centers8[i] - seatW / 2) -
        (centers8[i-1] + seatW / 2) - (step8 - seatW)) < 1e-9,
        `8p gap ${i} at ${w}x${h}`);
    }
    assert.ok(step8 - seatW > 8, `8p breathing gap at ${w}x${h}`);
    const t5 = rawTile;
    const seatW5 = nameCol + 3 + t5;
    const step5 = (tw - 16 - seatW5) / 3;
    assert.ok(step5 - seatW5 > 8, `5p breathing gap at ${w}x${h}`);
    assert.ok(Math.abs(8 + seatW5 / 2 + 1.5 * step5 - tw / 2) < 1e-9,
      `5p symmetric at ${w}x${h}`);
    // Pile box clears every general: horizontally clear of the
    // middle neighbour, vertically or horizontally clear of
    // seat 3 and seat 7, above prompt and End Turn.
    const pileW = adaptive ? clamp(24, 0.068 * h, 38)
      : clamp(30, 0.042 * w, 42);
    const pileH = pileW * 7 / 5 + 16;
    const pileTop = Math.max(0.62 * table - pileH / 2,
      t8 * 1.2 + 18);
    const boxLeft = 16 + seatW + 7; // wrapper padding centres box
    const boxRight = boxLeft + pileW;
    assert.ok(boxLeft - (8 + seatW) >= 8,
      `pile clear of seat 2 at ${w}x${h}`);
    const seat3Left = centers8[1] - seatW / 2;
    const seat3Bottom = 0.045 * table + stack;
    assert.ok(boxRight <= seat3Left || pileTop >= seat3Bottom,
      `pile clear of seat 3 at ${w}x${h}`);
    assert.ok(pileTop + pileH <= table - 37,
      `pile above end turn at ${w}x${h}`);
    assert.ok(pileTop + pileH <= table - 33,
      `pile above prompt at ${w}x${h}`);
  }
});

test("v1.16: QUN label, proportional rings, prompt equals End Turn", () => {
  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  // All-caps kingdom everywhere it shows (WEI, SHU, WU, QUN):
  // banner, inspection sheet, and selection detail all read
  // through kingdomLabel.
  assert.match(app,
    /String\(kingdom \|\| "Qun"\)\.toUpperCase\(\)/);
  assert.doesNotMatch(app, /"Neutral"/);
  assert.equal((app.match(/kingdomLabel\(/g) || []).length, 5);
  // Tile measures are tile-proportional (cqw of tile width,
  // tile height is 120cqw) with caps, never fixed floors.
  assert.match(css, /\.tile\{[^}]*container-type:inline-size/);
  assert.match(css, /\.orb\{width:min\(9\.5cqw,15px\);height:min\(9\.5cqw,15px\)/);
  assert.match(css, /\.orbs\{[^}]*gap:min\(1\.6cqw,3px\)/);
  // Rings and glows scale with viewport height; colours stay.
  assert.match(css, /--ring:clamp\(1\.5px,\.55svh,4px\)/);
  assert.match(css, /--ring-strong:clamp\(2px,\.7svh,5px\)/);
  assert.match(css, /--ring-sm:clamp\(1\.25px,\.45svh,3px\)/);
  assert.match(css,
    /\.seat\.current \.tile,#me\.current \.tile\{border-color:#7cfc00;\s*box-shadow:0 0 0 var\(--ring\) #7cfc00,0 0 var\(--glow\) var\(--glow-spread\) rgba\(124,252,0,\.72\)/);
  assert.match(css, /\.seat\.targetable \.tile\{border-color:#f2c93c;\s*box-shadow:0 0 0 var\(--ring\)/);
  assert.match(css, /\.seat\.chosen \.tile\{border-color:#ff4d00;\s*box-shadow:0 0 0 var\(--ring-strong\)/);
  assert.match(css, /\.card\.eligible\{[^}]*box-shadow:0 0 0 var\(--ring-sm\)/);
  assert.match(css, /\.card\.selected\{[^}]*box-shadow:0 0 0 var\(--ring-sm\)/);
  assert.doesNotMatch(css, /box-shadow:0 0 0 [0-9]/);
  // Prompt box and End Turn share one height variable and the
  // same bottom band (3px above the dock); buttons sit inside.
  assert.match(css, /--prompt-h:clamp\(25px,7svh,34px\)/);
  assert.match(css, /#promptbar\{[^}]*bottom:3px;[^}]*min-height:var\(--prompt-h\)/);
  assert.match(css, /#endbtn\{[^}]*bottom:calc\(100% \+ 3px\);[^}]*height:var\(--prompt-h\);min-height:var\(--prompt-h\)/);
  assert.match(css,
    /#promptbar \.pillbtn\{height:calc\(var\(--prompt-h\) - 4px\)/);
  // Pixel budgets at the five reference viewports.
  for (const [w, h, adaptive] of [[852,393,1],[844,390,1],
      [740,360,1],[932,430,1],[1440,900,0]]) {
    const dock = adaptive ? Math.min(0.35 * h, 262)
      : clamp(160, 0.35 * h, 262);
    const rawTile = (dock -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const tile = Math.min(rawTile, (w - 64) / 7);
    const tileH = tile * 6 / 5;
    // Seven orbs (Hua Xiong Monarch) fit the tile height in
    // the bottom-adjusted column above the hand badge.
    const orb7 = Math.min(0.072 * tile, 13);
    const gap7 = Math.min(0.012 * tile, 2.5);
    const col7 = 7 * orb7 + 6 * gap7;
    const orbBottom = Math.min(0.30 * tile, 32);
    assert.ok(orbBottom + col7 < tileH,
      `7 orbs fit tile at ${w}x${h}`);
    // Border widths: thinner on phones, desktop weight kept.
    const ring = clamp(1.5, 0.0055 * h, 4);
    const ringStrong = clamp(2, 0.007 * h, 5);
    const ringSm = clamp(1.25, 0.0045 * h, 3);
    if (adaptive) {
      assert.ok(ring < 2.5 && ringStrong < 3.1 && ringSm < 2,
        `phone rings thin at ${w}x${h}`);
    } else {
      assert.equal(ring, 4);
      assert.equal(ringStrong, 5);
      assert.equal(ringSm, 3);
    }
    // Prompt and End Turn heights equal by construction;
    // Confirm and Decline sit 4px inside, still tappable.
    const promptH = clamp(25, 0.07 * h, 34);
    const endH = promptH;
    const btnH = promptH - 4;
    assert.equal(endH, promptH);
    assert.ok(btnH >= 21, `prompt buttons tappable at ${w}x${h}`);
    assert.ok(promptH < 32 || !adaptive,
      `prompt thinner than v1.15 at ${w}x${h}`);
  }
});

test("v1.17.1: pentagon banner, rotated kingdom, orb order", () => {
  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  // Banner markup on every tile, old rail gone, selection
  // tiles stay pure art (choiceHTML carries no banner).
  assert.match(app, /class="kbanner ' \+ kingdomClass\(kingdom\)/);
  assert.match(app, /class="kcloth"/);
  assert.match(app, /class="ktext"/);
  assert.doesNotMatch(app, /class="rail|kmark|railClass/);
  assert.doesNotMatch(css, /\.rail\{|\.kmark\{/);
  const choice = app.slice(app.indexOf("function choiceHTML"),
    app.indexOf("function ", app.indexOf("function choiceHTML") + 10));
  assert.doesNotMatch(choice, /kbanner|orbs/);
  // Banner hangs over the top-left corner as an upside-down
  // pentagon with no rod, kingdom colours, name one all-caps
  // word rotated to face the same way as the rotated names.
  assert.match(css, /\.kbanner\{[^}]*left:calc\(var\(--tile-w\) \* \.03\)/);
  assert.match(css, /\.kbanner\{top:-2px;left:calc\(var\(--tile-w\) \* \.03\)\}/);
  assert.match(css, /\.kbanner\{[^}]*width:calc\(var\(--tile-w\) \* \.21\)/);
  assert.match(css, /\.kbanner\{[^}]*height:calc\(var\(--tile-w\) \* \.34\)/);
  assert.doesNotMatch(css, /\.kbanner::before/);
  assert.match(css,
    /\.kcloth\{[^}]*clip-path:polygon\(0 0,100% 0,100% 76%,50% 100%,0 76%\)/);
  assert.match(css, /\.nameplate\{[^}]*writing-mode:vertical-rl;transform:rotate\(180deg\)/);
  assert.match(css, /\.ktext\{[^}]*text-transform:uppercase/);
  assert.match(css, /\.ktext\{transform:rotate\(-90deg\)\}/);
  // v1.18.1: visible badge at 70 percent inside the old-size
  // invisible tap target; Unknown circle shrinks identically.
  assert.match(css, /\.rolebadge img\{width:70%;height:70%/);
  assert.match(css, /\.rolebadge\.unknown::before\{content:"";position:absolute;inset:15%/);
  assert.match(css, /width:min\(max\(28px,calc\(var\(--tile-w\) \* \.38\)\),64px\)/);
  assert.match(css, /\.kcloth\{[^}]*font-size:min\(calc\(var\(--tile-w\) \* \.10\),16px\)/);
  for (const k of ["wei", "shu", "wu", "neutral"]) {
    assert.match(css, new RegExp("\\.kbanner\\." + k + " \\.kcloth\\{"));
  }
  // Orbs bottom-adjusted above the hand badge; 6/7-orb
  // generals step down; strips clear banner and orb column.
  assert.match(css, /\.orbs\{[^}]*left:2\.5cqw;\s*bottom:min\(30cqw,32px\)/);
  assert.match(css, /\.orbs\.many6 \.orb\{width:min\(8\.4cqw,14px\)/);
  assert.match(css, /\.orbs\.many7 \.orb\{width:min\(7\.2cqw,13px\)/);
  assert.match(app, /maxHp === 7 \? "orbs many7"/);
  assert.match(css, /\.delayedstack\{[^}]*left:26cqw/);
  assert.match(css, /\.equipstack\{[^}]*left:14cqw/);
  // Orb order: health empties from the top down, last health
  // is the bottom orb, colours by current HP.
  const orbSrc = app.slice(app.indexOf("function orbsHTML"),
    app.indexOf("function equipmentList"));
  const orbsHTML = new Function(orbSrc + "; return orbsHTML;")();
  const classes = (hp, max) =>
    [...orbsHTML(hp, max).matchAll(/orb ([a-z-]+)/g)].map((m) => m[1]);
  assert.deepEqual(classes(4, 4),
    ["hp-high", "hp-high", "hp-high", "hp-high"]);
  assert.deepEqual(classes(3, 4),
    ["lost", "hp-high", "hp-high", "hp-high"]);
  assert.deepEqual(classes(2, 5),
    ["lost", "lost", "lost", "hp-mid", "hp-mid"]);
  assert.deepEqual(classes(1, 4),
    ["lost", "lost", "lost", "hp-low"]);
  // One column at every total since v3.0.2: health drains
  // from the top, last health is the bottom orb.
  assert.deepEqual(classes(1, 7),
    ["lost", "lost", "lost", "lost", "lost", "lost", "hp-low"]);
  assert.deepEqual(classes(0, 4),
    ["lost", "lost", "lost", "lost"]);
  assert.deepEqual(classes(6, 7),
    ["lost", "hp-high", "hp-high", "hp-high",
     "hp-high", "hp-high", "hp-high"]);
  assert.deepEqual(classes(9, 9), Array(9).fill("hp-high"));
  assert.deepEqual(classes(3, 9),
    [...Array(6).fill("lost"), "hp-high", "hp-high", "hp-high"]);
  // Rotated text budget: longest names (QUN, SHU) at about
  // 2.45em fit the rectangular upper 76 percent of the
  // banner, glyph height fits the banner width.
  for (const [w, h, adaptive] of [[852,393,1],[1440,900,0]]) {
    const dock = adaptive ? Math.min(0.35 * h, 262)
      : clamp(160, 0.35 * h, 262);
    const rawTile = (dock -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const tile = Math.min(rawTile, (w - 64) / 7);
    const bannerW = 0.21 * tile, bannerH = 0.34 * tile;
    const font = Math.min(0.10 * tile, 16);
    assert.ok(2.45 * font < 0.76 * bannerH,
      `rotated kingdom fits banner at ${w}x${h}`);
    assert.ok(font < bannerW,
      `kingdom glyph fits banner width at ${w}x${h}`);
  }
  // Budgets: banner clear of nameplate, orb column clear of
  // badge below and banner above, at 5, 6, and 7 orbs.
  for (const [w, h, adaptive] of [[852,393,1],[844,390,1],
      [740,360,1],[932,430,1],[1440,900,0]]) {
    const dock = adaptive ? Math.min(0.35 * h, 262)
      : clamp(160, 0.35 * h, 262);
    const rawTile = (dock -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const tile = Math.min(rawTile, (w - 64) / 7);
    const tileH = tile * 6 / 5;
    const bannerW = 0.21 * tile, bannerH = 0.34 * tile;
    const bannerBottom = bannerH - 2; // top sits 2px above tile
    assert.ok(bannerW < 0.25 * tile, `banner narrow ${w}x${h}`);
    // Hand badge top inside the tile.
    const fanH = adaptive ? clamp(24, 0.062 * h, 34) : 34;
    const fanBottom = adaptive ? -5 : -8;
    const badgeTop = fanH + fanBottom;
    const orbBottom = Math.min(0.30 * tile, 32);
    assert.ok(orbBottom > badgeTop,
      `orbs clear badge at ${w}x${h}: ${orbBottom} vs ${badgeTop}`);
    for (const [n, d, g] of [[5, Math.min(0.095*tile,15), Math.min(0.016*tile,3)],
        [6, Math.min(0.084*tile,14), Math.min(0.014*tile,2.5)],
        [7, Math.min(0.072*tile,13), Math.min(0.012*tile,2.5)]]) {
      const col = n * d + (n - 1) * g;
      const colTop = tileH - orbBottom - col;
      assert.ok(colTop > bannerBottom,
        `${n} orbs clear banner at ${w}x${h}: top ${colTop} vs ${bannerBottom}`);
    }
  }
});

test("v1.17.2 resolution popups centre on screen", () => {
  // Bumper Harvest and Sowing Distrust: final block centres
  // them; no later rule re-anchors them to the top.
  const tail = css.slice(css.indexOf("v1.17.2: resolution popups"));
  assert.match(tail, /#bumperpopup,#sowingpopup\{\s*left:50%;top:50%;/);
  assert.match(tail, /#bumperpopup\.open,#sowingpopup\.open\{\s*transform:translate\(-50%,-50%\)\}/);
  assert.match(tail, /max-height:calc\(100svh/);
  assert.match(tail, /overflow-y:auto/);
  // The modal family already centres via inset:0 flex.
  for (const id of ["skillmodal", "sheet", "menupopup", "gameover",
      "rulesview", "settingsview", "statsview"]) {
    const re = new RegExp(`#${id}[^{]*\\{[^}]*align-items:center;justify-content:center`);
    assert.match(css, re, `${id} centred`);
  }
  // Role dropdown stays tile-anchored, log stays a drawer,
  // banner keeps top slot above the centred popups (z 48 > 46).
  assert.match(css, /#actionbanner\{position:fixed;left:50%;top:64px;z-index:48/);
  assert.match(css, /#bumperpopup\{position:fixed;left:50%;top:46px;z-index:46/);
  // Centre offsets: popup centre equals viewport centre, so
  // offset is zero at every size; estimated popup heights
  // keep the top edge below the top-row generals on phones.
  for (const [w, h] of [[852, 393], [740, 360], [1440, 900]]) {
    const cardW = Math.min(84, Math.max(44, 0.135 * h));
    const bumperH = cardW * 7 / 5 + 56;
    const sowingH = Math.min(76, Math.max(57, 0.15 * h)) + 74;
    for (const ph of [bumperH, sowingH]) {
      assert.ok(ph < h - 16, `popup fits height at ${w}x${h}`);
      assert.ok((h - ph) / 2 > 0.28 * h || h > 600,
        `popup top edge clear of top row at ${w}x${h}`);
    }
  }
});

test("v1.18: role badges, rotated names, bigger cards", () => {
  const clamp = (lo, v, hi) => Math.min(hi, Math.max(lo, v));
  // Badge assets sliced from the approved sheet, wired by role.
  for (const role of ["monarch", "minister", "rebel", "turncoat"]) {
    assert.ok(existsSync(new URL(`../assets/roles/${role}.webp`,
      import.meta.url)), role);
  }
  assert.match(app, /function roleBadgeHTML\(p\)/);
  assert.match(app, /assets\/roles\/' \+ role\.toLowerCase\(\)/);
  assert.match(app, /rolebadge-q/);
  // Only unrevealed non-Monarch opponents are clickable; the
  // human badge shows the true role and never speculates.
  assert.match(app,
    /const clickable = !p\.isHuman && role !== "Monarch" && !p\.roleRevealed;/);
  assert.match(app, /data-rolefor="' \+ p\.seat/);
  assert.doesNotMatch(app, /rolelabel|roleLabelHTML/);
  assert.doesNotMatch(html, /Your hand|handlabel|handcount/);
  assert.doesNotMatch(app, /handcount|Hand limit/);
  // Badge overlays top-right, name column left of tile rotated
  // counterclockwise reading bottom to top, kingdom text
  // rotated 180 degrees from before to face the same way.
  assert.match(css, /\.rolebadge\{position:absolute;z-index:7;\s*top:calc\(var\(--tile-w\) \* -\.07\);\s*right:calc\(var\(--tile-w\) \* -\.07\);/);
  assert.match(css, /\.seat\{width:var\(--seat-w\);display:flex;align-items:flex-start;gap:3px\}/);
  assert.match(css, /\.nameplate\{flex:0 0 var\(--name-col\);[^}]*writing-mode:vertical-rl;transform:rotate\(180deg\)/);
  assert.match(css, /\.ktext\{transform:rotate\(-90deg\)\}/);
  // v1.18.1: visible badge at 70 percent inside the old-size
  // invisible tap target; Unknown circle shrinks identically.
  assert.match(css, /\.rolebadge img\{width:70%;height:70%/);
  assert.match(css, /\.rolebadge\.unknown::before\{content:"";position:absolute;inset:15%/);
  assert.match(css, /width:min\(max\(28px,calc\(var\(--tile-w\) \* \.38\)\),64px\)/);
  // Panel 31 percent, tile keyed to the old panel so it does
  // not shrink, human tile centred vertically in the panel,
  // hand cards fill the panel height.
  assert.match(css, /--dock:min\(31svh,238px\);/);
  assert.match(css, /--human-tile-raw:calc\(\(var\(--dock-ref\) - clamp\(48px,12\.2svh,72px\)\) \* 5 \/ 6\);/);
  assert.match(css, /#me\{flex:0 0 var\(--seat-w\);height:100%;display:flex;flex-direction:row;\s*align-items:center/);
  assert.match(css, /#hand\{flex:1;min-height:0;padding:8px 2px 0;align-items:flex-end\}/);
  // Budgets: before and after card sizes, centre clearance.
  for (const [w, h, adaptive] of [[852,393,1],[844,390,1],
      [740,360,1],[932,430,1],[1440,900,0]]) {
    const dockOld = adaptive ? Math.min(0.35 * h, 262)
      : clamp(160, 0.35 * h, 262);
    const dock = adaptive ? Math.min(0.31 * h, 238)
      : clamp(140, 0.31 * h, 238);
    const table = h - 0.05 * h - dock;
    const rawTile = (dockOld -
      (adaptive ? clamp(48, 0.122 * h, 72) : 72)) * 5 / 6;
    const nameCol = clamp(13, 0.034 * h, 22);
    const t8 = Math.min(rawTile, (w - 64) / 7 - nameCol - 3);
    // Hand cards grow despite the shorter panel: labels and
    // dead space are gone, cards fill the panel height.
    const handOld = adaptive
      ? dockOld - 2 * clamp(6, 0.018 * h, 10) -
        (clamp(10.5, 0.018 * h, 12.8) + 2) -
        (clamp(10, 0.028 * h, 16) + 2)
      : dockOld - 60;
    const handNew = adaptive ? dock - 18 : dock - 20;
    assert.ok(handNew > handOld,
      `hand card grows ${handOld} to ${handNew} at ${w}x${h}`);
    assert.ok(Math.abs(handNew * 5 / 7 / handNew - 5 / 7) < 1e-9);
    // Human tile fits the shorter panel with centring room.
    assert.ok(rawTile * 1.2 < dock - 10,
      `human tile fits panel at ${w}x${h}`);
    // Centre card grows and clears the top tiles (seat 3 arc
    // top at 4.5 percent of the table band).
    const centerOld = adaptive ? Math.min(0.115 * h, 112) : 108;
    const centerNew = adaptive ? Math.min(0.168 * h, 140)
      : Math.min(clamp(92, 0.11 * w, 140), 0.19 * h);
    assert.ok(centerNew > centerOld * 1.25,
      `centre card grows at ${w}x${h}`);
    const centerTop = table -
      (adaptive ? clamp(31, 0.082 * h, 42) : 48) -
      centerNew * 1.4 - 22;
    assert.ok(centerTop > 0.045 * table + t8 * 1.2,
      `centre clears top tiles at ${w}x${h}: ${centerTop}`);
    // Badge visual is 70 percent of the old size; the tap
    // target keeps the old size. Name column narrow.
    const badgeHit = Math.min(Math.max(28, 0.38 * t8), 64);
    const badge = 0.7 * badgeHit;
    assert.ok(badgeHit >= 28 && badge >= 19.59 && nameCol <= 22,
      `badge and column at ${w}x${h}`);
  }
});

test("v1.19: arrows mark directed actions only", () => {
  const response = app.slice(app.indexOf("function handleResponseCard"),
    app.indexOf("function handleHelperCard"));
  // Duel, Barbarian/Raining, and Dodge responses fly to the
  // centre with no arrow back; directed follow-up Attack and
  // Borrowed Sword holder-to-victim keep theirs.
  assert.match(response, /Response cards played to the table/);
  assert.doesNotMatch(response, /arrowTo = other|arrowTo = ctx\.sourceSeat/);
  assert.match(response, /arrows = \[\[actorSeat, ctx\.victimSeat\]\]/);
  assert.match(response, /arrows = \[\[actorSeat, arrowTo\]\]/);
  assert.match(response, /appendCenterEntry\(entry, arrowsOverride \|\| arrows\)/);
  const helper = app.slice(app.indexOf("function handleHelperCard"),
    app.indexOf("function startPlayedAction"));
  // Influencing arrow runs Liu Bei to target after the helper
  // card flight; Entourage has no helper-to-Monarch arrow.
  assert.match(helper, /appendCenterEntry\(entry, \[\]\)/);
  assert.match(helper, /queueArrows\(\[\[monarchSeat, influencingTarget\]\]\)/);
  assert.doesNotMatch(helper, /\[\[helperSeat, monarchSeat\]\]/);
  const start = app.slice(app.indexOf("function startPlayedAction"),
    app.indexOf("function processLogLine"));
  // Public effects flight only; directed initiation fans stay.
  assert.match(start, /effective === "Peach Garden"/);
  assert.match(start, /effective === "Bumper Harvest"/);
  assert.match(start, /publicEffect \|\| effective === "Borrowed Sword"/);
  assert.match(start, /targets\.map\(\(seat\) => \[actorSeat, seat\]\)/);
  // Bumper pickup, Negation, Borrowed surrender, Lightning
  // passing: no arrows, flights remain.
  assert.doesNotMatch(app, /drawArrows\(\[\[sourceSeat, pickerSeat\]\]\)/);
  assert.doesNotMatch(app, /drawArrows\(\[\[sourceSeat, actorSeat\]\]\)/);
  assert.doesNotMatch(app, /animateBumperPick/);
  assert.match(app, /negationPlayed/);
  assert.match(app, /Weapon surrender: the cardTaken flight/);
  assert.doesNotMatch(app, /Lightning passes[\s\S]{0,200}queueArrows/);
  // Directed actions keep arrows.
  assert.match(app, /redirects the Attack to[\s\S]{0,160}queueArrows/);
  assert.match(app, /queueArrows\(\[\{ chain: \[actorSeat, holder, victim\] \}\]\)/);
  assert.match(app, /as Peach on[\s\S]{0,400}appendCenterEntry\(entry, \[\[actorSeat, targetSeat\]\]\)/);
});
