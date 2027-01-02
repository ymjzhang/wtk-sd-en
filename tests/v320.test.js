import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const css = read("styles.css");
const app = read("src/app.js");
const portrait = css.slice(css.indexOf("/* v2.1.5:"),
  css.indexOf("/* v3.0.0 Strategem"));

function geometry(skillCount) {
  const width = 390, height = 844, safeBottom = 34;
  const panel = height * 0.25;
  const content = panel - 1 - 2 - (2 + safeBottom);
  const handContent = content - 12;
  const tileW = Math.min(width * 0.226, 99, height * 0.1235);
  const tileH = tileW * 6 / 5;
  const skillRegion = content - tileH - 5;
  const buttonH = skillCount <= 2
    ? Math.min(38, (skillRegion - 5 * Math.max(0, skillCount - 1))
      / Math.max(1, skillCount))
    : Math.max(24, Math.min(38, (skillRegion - 10) * 0.42));
  const stackH = skillCount * buttonH + Math.max(0, skillCount - 1) * 5;
  return { panel, content, cardH: handContent,
    cardW: handContent * 5 / 7, tileW, tileH, skillRegion,
    buttonH, stackH, scrolls: stackH > skillRegion };
}

test("v3.2.3: portrait hand card restores to 160px", () => {
  const g = geometry(2);
  assert.equal(g.panel, 211);
  assert.equal(g.content, 172);
  assert.equal(g.cardH, 160);
  assert.ok(Math.abs(g.cardW - 114.2857) < 0.001);
  assert.match(css, /#dock\{display:flex;gap:8px;margin:0;\s*padding:2px 8px calc\(2px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(portrait, /#hand \.card\{height:100%\}/);
  assert.doesNotMatch(portrait, /#hand \.card\{height:calc\(100% - 12px\)\}/);
});

test("v3.2.3: skill count cannot move tile or hand", () => {
  const base = geometry(0);
  for (let count = 0; count <= 8; count++) {
    const g = geometry(count);
    assert.equal(g.cardH, base.cardH);
    assert.equal(g.cardW, base.cardW);
    assert.equal(g.tileW, base.tileW);
    assert.equal(g.tileH, base.tileH);
    assert.equal(g.skillRegion, base.skillRegion);
  }
  assert.match(portrait, /#selfcol\{height:100%;min-height:0;overflow:hidden\}/);
  assert.match(portrait, /#me\{flex:0 0 auto\}/);
  assert.match(portrait, /#actions\{flex:1 1 0;min-height:0;overflow:hidden/);
});

test("v3.2.3: two buttons shrink to fit, later buttons scroll", () => {
  const two = geometry(2);
  assert.ok(two.buttonH > 28 && two.buttonH < 28.2);
  assert.equal(two.scrolls, false);
  const three = geometry(3);
  assert.equal(three.buttonH, 24);
  assert.equal(three.scrolls, true);
  assert.match(portrait, /#skillbtns\{flex:1 1 auto;min-height:0;height:100%;\s*overflow-y:auto;overscroll-behavior:contain;\s*-webkit-overflow-scrolling:touch;scrollbar-width:thin/);
  assert.match(portrait, /#skillbtns \.skillbtn\{flex:1 1 0;min-height:0;max-height:38px;/);
  assert.match(portrait, /#skillbtns:has\(>\.skillbtn:nth-child\(3\)\)\{\s*mask-image:linear-gradient\(180deg,#000 calc\(100% - 14px\)/);
  assert.match(portrait, /#skillbtns:has\(>\.skillbtn:nth-child\(3\)\) \.skillbtn\{\s*flex:0 0 calc\(\(100% - 10px\) \* \.42\);/);
});

test("v3.2.3: acquired active skills append in acquisition order", () => {
  assert.match(app, /b\.dataset\.skillName = skillName/);
  assert.match(app, /const gainedSkills = \(human && human\.gainedSkills\) \|\| \[\]/);
  assert.match(app, /acquired: gainedSkills\.indexOf\(button\.dataset\.skillName\)/);
  assert.match(app, /\(a\.acquired < 0 \? 0 : 1\) - \(b\.acquired < 0 \? 0 : 1\)/);
  assert.match(app, /wrap\.scrollTop = previousSkillScroll/);
  const gained = ["Raid", "Heroic Spirit"];
  const buttons = ["Raid", "Farmsteading", "Heroic Spirit", "Pathfinder"];
  const ordered = buttons.map((name, index) => ({ name, index,
    acquired: gained.indexOf(name) }))
    .sort((a, b) => (a.acquired < 0 ? 0 : 1) - (b.acquired < 0 ? 0 : 1)
      || (a.acquired < 0 ? 0 : a.acquired)
        - (b.acquired < 0 ? 0 : b.acquired)
      || a.index - b.index)
    .map(({ name }) => name);
  assert.deepEqual(ordered,
    ["Farmsteading", "Pathfinder", "Raid", "Heroic Spirit"]);
});

test("v3.2.3: version stamps and landscape dock unchanged", () => {
  assert.equal(JSON.parse(read("package.json")).version, "3.2.3");
  assert.match(read("sw.js"), /sanguosha-v103/);
  assert.match(read("index.html"), /WTK v3\.2.3/);
  assert.match(read("manifest.webmanifest"), /"name":"WTK v3\.2.3"/);
  assert.match(css, /@media \(orientation:landscape\) and \(\(pointer:coarse\) or \(max-height:560px\)\)\{\s*:root\{--hand-raise:8px\}\s*#dock\{padding:2px clamp\(6px,1\.8svh,10px\)\s*calc\(2px \+ var\(--safe-b\)\)\}/);
});
