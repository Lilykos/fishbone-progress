// On a setup an earlier version left (a launcher or skill links under the retired
// names tidemark and orca-progress), the Setup card says what is stale and offers the
// repair: Update command, Install skill or Update skill.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { setupRows } from "./launcher.tsx";
import { messages as m } from "./i18n.ts";

test("a launcher left under a retired name offers Update command, which removes it", () => {
  const rows = setupRows({ path: "/h/.local/bin/fishbone-progress", state: "outdated", onPath: true }, null, null);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].action, m.updateCommand);
  assert.equal(rows[0].repair, "command");
  assert.match(rows[0].text, /retired names \(tidemark, orca-progress\)/);
  assert.match(rows[0].text, /removes those/);
});

test("old skill links under a retired name with no fishbone-progress links offer Install skill again", () => {
  const rows = setupRows(null, null, {
    state: "missing",
    targets: [
      { path: "/h/.claude/skills/fishbone-progress", state: "missing" },
      { path: "/h/.claude/skills/orca-progress", state: "outdated" },
    ],
  });
  assert.equal(rows[0].action, m.installSkill);
  assert.match(rows[0].text, /fishbone-progress skill/);
  assert.match(rows[0].text, /\/h\/\.claude\/skills/);
});

for (const name of ["tidemark", "orca-progress"]) {
test(`an old ${name} link left beside a current fishbone-progress link offers Update skill, and says the name is retired`, () => {
  const rows = setupRows(null, null, {
    state: "outdated",
    targets: [
      { path: "/h/.claude/skills/fishbone-progress", state: "current" },
      { path: `/h/.claude/skills/${name}`, state: "outdated" },
    ],
  });
  assert.equal(rows[0].action, m.updateSkill);
  assert.match(rows[0].text, /still has a retired name \(tidemark or orca-progress\)/);
  assert.match(rows[0].text, /in \/h\/\.claude\/skills /);
});
}
