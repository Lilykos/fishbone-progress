// #252: on a setup an earlier version left (an orca-progress launcher, skill
// links named orca-progress), the Setup card says what is stale and offers the
// repair: Update command, Install skill or Update skill.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { setupRows } from "./launcher.tsx";
import { messages as m } from "./i18n.ts";

test("a stale launcher (a 1.0.0 orca-progress beside no tidemark) offers Update command", () => {
  const rows = setupRows({ path: "/h/.local/bin/tidemark", state: "outdated", onPath: true }, null, null);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].action, m.updateCommand);
  assert.equal(rows[0].repair, "command");
  assert.match(rows[0].text, /orca-progress launcher beside it/);
});

test("old orca-progress skill links with no tidemark links offer Install skill again", () => {
  const rows = setupRows(null, null, {
    state: "missing",
    targets: [
      { path: "/h/.claude/skills/tidemark", state: "missing" },
      { path: "/h/.claude/skills/orca-progress", state: "outdated" },
    ],
  });
  assert.equal(rows[0].action, m.installSkill);
  assert.match(rows[0].text, /tidemark skill/);
  assert.match(rows[0].text, /\/h\/\.claude\/skills/);
});

test("an old orca-progress link left beside a current tidemark link offers Update skill, and names its earlier name", () => {
  const rows = setupRows(null, null, {
    state: "outdated",
    targets: [
      { path: "/h/.claude/skills/tidemark", state: "current" },
      { path: "/h/.claude/skills/orca-progress", state: "outdated" },
    ],
  });
  assert.equal(rows[0].action, m.updateSkill);
  assert.match(rows[0].text, /earlier name, orca-progress/);
  assert.match(rows[0].text, /in \/h\/\.claude\/skills /);
});
