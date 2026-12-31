import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("corner buttons stacking and pointer events win during play", () => {
  assert.match(css, /\.cornerbtn\{position:fixed;z-index:160;/);
  assert.match(css, /body\.ingame \.cornerbtn\{display:flex\}/);
  assert.match(css, /#table\{position:relative;z-index:1\}/);
  // Header drops backdrop-filter so iOS Safari layering cannot
  // swallow taps on the nested glass buttons.
  assert.match(css, /\.cornerbtn\{[^}]*backdrop-filter:none/);
  for (const id of ["hamburgerbtn", "headmenu", "homebtn",
    "rulesbtn", "settingsbtn", "logbtn", "takeoverbtn",
    "resumebtn"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.doesNotMatch(html, /id="(menubtn|fullbtn|menuview)"/);
});

test("v1.21.1: decorative and closed layers never intercept taps", () => {
  assert.match(css, /#center,#center \*,#actionbanner,#fxlayer,#fxlayer \*,/);
  assert.match(css, /\.damage-claw-svg,\.damage-claw-svg \*,\.fx-clone,\.sg-drag-clone,/);
  assert.match(css, /\.thinking,\.kbanner,\.handfan,\.targetorder,\.deadtag\{\s*pointer-events:none !important\}/);
  assert.match(css, /#skillmodal:not\(\.open\),#sheet:not\(\.open\),#menupopup:not\(\.open\),/);
  assert.match(css, /#rolepopup:not\(\.open\),\.screen:not\(\.open\)\{\s*pointer-events:none !important\}/);
  assert.match(css, /#logdrawer:not\(\.open\)\{pointer-events:none;visibility:hidden\}/);
  assert.match(css, /#logdrawer\.open\{pointer-events:auto;visibility:visible;/);
});

test("corner buttons are at least 44px tall for phone touch", () => {
  assert.doesNotMatch(html, /<header>/);
  assert.match(css, /\.cornerbtn\{[^}]*min-height:44px;height:44px/);
  assert.match(css, /#hamburgerbtn\{left:calc\(env\(safe-area-inset-left\) \+ 8px\);width:52px/);
  assert.match(css, /#logbtn\{right:calc\(env\(safe-area-inset-right\) \+ 8px\)/);
});
