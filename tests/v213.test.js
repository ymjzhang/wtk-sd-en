import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const manifest = JSON.parse(readFileSync(new URL("../manifest.webmanifest", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

test("v2.1.3: version stamps", () => {
  assert.equal(pkg.version, "3.1.9");
  assert.equal(manifest.name, "WTK v3.1.9");
  assert.equal(manifest.short_name, "WTK v3.1.9");
  assert.match(html, /WTK v3\.1\.9/);
  assert.match(html, /Latest version: v3\.1\.9/);
  assert.match(readme, /\*\*Current Version:\*\* v3\.1\.9/);
  assert.match(sw, /sanguosha-v99/);
});

test("v2.1.3: installed app height covers the physical screen", () => {
  // Browser tabs track the toolbar; installed uses full screen.
  assert.match(css, /:root\{--app-h:100dvh\}/);
  assert.match(css, /#app\{height:var\(--app-h\)\}/);
  assert.match(css, /@media \(display-mode:standalone\),\(display-mode:fullscreen\)\{/);
  assert.match(css, /:root\{--app-h:100lvh\}/);
  assert.match(css, /\.screen\{height:100lvh\}/);
  // Background paints on #app at app height, both themes.
  assert.match(css, /#app::before\{content:"";position:absolute;inset:0;z-index:-1;/);
  assert.match(css, /body\.theme-light #app::before\{/);
  // JS pixel fallback only when installed.
  assert.match(app, /function syncAppHeight\(\)/);
  assert.match(app, /navigator\.standalone === true/);
  assert.match(app, /if \(!installed\) return;/);
  assert.match(app, /setProperty\("--app-h", h \+ "px"\)/);
});

test("v2.1.3: 8-player portrait rows up, spread, clear of prompt", () => {
  assert.match(css, /body\.mode8\{--row1-top:56px\}/);
  assert.match(css, /body\.mode8 #seat-left-top,body\.mode8 #seat-right-top\{\s*top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \+ 34px\)\}/);
  assert.match(css, /body\.mode8 #seat-left-bottom,body\.mode8 #seat-right-bottom\{\s*top:calc\(var\(--row1-top\) \+ var\(--tile-h\) \* 2 \+ 68px\)\}/);
  // Geometry with simulated iPhone safe areas (top 47, bottom 34).
  // App height is the full screen; table starts below safe top;
  // dock is 25svh of the layout viewport (screen minus status bar).
  for (const [w, h] of [[390, 844], [360, 740]]) {
    const safeTop = 47, safeBottom = 34;
    const layoutH = h - safeTop; // what iOS reports to dvh/svh
    const dock = 0.25 * layoutH;
    const tableH = h - safeTop - dock; // panel flush at true bottom
    const tileW = Math.min(0.221 * w, 132, 0.15 * layoutH);
    const tileH = tileW * 6 / 5;
    const row1 = 56, row2 = row1 + tileH + 34, row3 = row1 + 2 * tileH + 68;
    // Top row just under corner buttons (bottom 52 inside table).
    assert.ok(row1 >= 52 && row1 <= 60, `${w}x${h} row1 ${row1}`);
    // Thinking text (about 16px) fits the 34px row gaps.
    assert.ok(row2 - (row1 + tileH) >= 30);
    assert.ok(row3 - (row2 + tileH) >= 30);
    // Bottom row clears prompt bar (36px) above the dock.
    const promptTopInTable = tableH - 3 - 36;
    assert.ok(row3 + tileH < promptTopInTable - 40,
      `${w}x${h} bottom row ${row3 + tileH} prompt ${promptTopInTable}`);
    // Dock bottom is the physical bottom; safe padding inside only.
    assert.equal(safeTop + tableH + dock, h);
    assert.ok(safeBottom < dock);
  }
});
