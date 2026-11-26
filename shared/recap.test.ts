import assert from "node:assert/strict";
import test from "node:test";
import { parseProgress, reduceProgress, type Dashboard } from "./dashboard.ts";
import { recapText } from "./show.ts";

// The handoff recap (#52): a plain-text summary another agent can read to pick
// up the work. It is built from the same dashboard the panel and `show` use, so
// it never disagrees with them, and it says what it does not know.

const T0 = Date.parse("2026-11-26T10:00:00.000Z");
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();
const NOW = T0 + 120 * 60_000;

type Line = Record<string, unknown>;

function reduce(lines: Line[], nowMinute = 120): Dashboard {
  const text = lines.map((line) => `${JSON.stringify({ v: 1, ...line })}\n`).join("");
  return reduceProgress(parseProgress(text), new Date(T0 + nowMinute * 60_000)).dashboard;
}

function recap(lines: Line[], options: Partial<Parameters<typeof recapText>[0]> = {}, nowMinute = 120): string {
  return recapText({ dashboard: reduce(lines, nowMinute), nowMs: T0 + nowMinute * 60_000, workspace: "/repo/worktree-a", ...options });
}

const event = (type: string, ts: string, body: Line = {}): Line => ({ type, ts, ...body });
const working = (id: string, title: string, estimateMin: number, ts = at(0)): Line =>
  event("ticket.add", ts, { id, title, estimateMin, status: "working" });

// One run with every kind of recorded fact: a finished ticket with a source and
// a note, a working one that went quiet, a blocked one, one waiting on it, and
// one that has not started.
const run = (): Line[] => [
  event("run.start", at(0), { title: "Recap handoff", subtitle: "Issue #52" }),
  event("ticket.add", at(0), { id: "T01", title: "Ticket 01: Schema", estimateMin: 60, status: "working", stage: "Build", source: { path: "docs/spec.md", label: "Spec" } }),
  event("ticket.update", at(40), { id: "T01", status: "done", note: "Schema landed" }),
  event("ticket.add", at(0), { id: "T02", title: "Ticket 02: Formatter", estimateMin: 30, status: "working", stage: "Build" }),
  event("ticket.update", at(0), { id: "T02", status: "working", stage: "Build", note: "Half done" }),
  event("ticket.add", at(0), { id: "T03", title: "Ticket 03: Panel action", estimateMin: 30, status: "blocked" }),
  event("ticket.update", at(0), { id: "T03", status: "blocked", note: "Needs the owner's approval" }),
  event("ticket.add", at(1), { id: "T04", title: "Ticket 04: Skill line", estimateMin: 15, status: "not_started", waitsFor: "T03" }),
  event("ticket.add", at(1), { id: "T05", title: "Ticket 05: Docs", estimateMin: 15, status: "not_started" }),
  event("question.ask", at(2), {
    id: "Q1",
    title: "Format",
    question: "CSV or JSON?",
    options: [
      { letter: "A", label: "CSV", consequence: "Excel reads it" },
      { letter: "B", label: "JSON" },
    ],
    recommend: "A",
    ticket: "T02",
  }),
  event("question.ask", at(3), {
    id: "Q2",
    title: "Scope",
    question: "Now or later?",
    options: [
      { letter: "A", label: "Now" },
      { letter: "B", label: "Later" },
    ],
    recommend: "B",
  }),
  event("question.answer", at(4), { id: "Q2", choice: "B", words: "Later is fine", changedCourse: true }),
  event("stuck.set", at(5), { id: "S1", reason: "Missing write access", ticket: "T03" }),
  event("deliverable.add", at(6), { id: "D1", title: "Recap draft", path: "drafts/recap.md", ticket: "T02" }),
  event("deliverable.add", at(6), { id: "D2", title: "Issue 52", url: "https://github.com/Lilykos/orca-progress/issues/52", kind: "link" }),
  event("ticker.set", at(119), { text: "Writing the formatter" }),
];

test("the recap names its workspace and run, and marks what is fact against what is estimate", () => {
  const text = recap(run());
  assert.match(text, /^# Handoff recap: Recap handoff$/m);
  assert.match(text, /^Workspace: \/repo\/worktree-a$/m);
  assert.match(text, /^Run: Recap handoff \(Tickets\) .*Issue #52/m);
  assert.match(text, /started .*Nov 26.*\(2h ago\)/i, "the run's start, absolutely and relatively");
  assert.match(text, /1 of 5 tickets done or skipped/, "where it stands counts what is settled");
  assert.match(text, /40% of estimated work/, "the share of estimated minutes done");
  assert.match(text, /An estimate is the agent's own guess; active time is what Progress saw/i, "the recap separates an estimate from measured active time (#85)");
  assert.match(text, /no file contents, no environment/i, "it says what it does not read");
  assert.match(text, /^Now: Writing the formatter$/m);
  assert.match(text, /No recent Progress update: T02/, "a quiet ticket is uncertainty, not a blocker");
  // Same input, same bytes: the recap is deterministic.
  assert.equal(recap(run()), text);
});

test("each ticket carries its status or stage, its source and its last note", () => {
  const text = recap(run());
  assert.match(text, /^Tickets \(5\)$/m);
  assert.match(text, /^- T01 done \(took 30m, estimated 1h\) .*Ticket 01: Schema.*source: docs\/spec\.md \(Spec\).*last note: Schema landed$/m);
  assert.match(text, /^- T02 working, Build stage \(estimate 30m\) .*last note: Half done$/m);
  assert.match(text, /^- T03 blocked \(estimate 30m\) .*last note: Needs the owner's approval$/m);
  assert.match(text, /^- T04 waiting for T03 \(estimate 15m\)/m, "waiting is the order of work, not a blocker");
  assert.match(text, /^- T05 not started \(estimate 15m\)/m);
});

test("open questions carry their options, the recommendation and any recorded answer", () => {
  const text = recap(run());
  assert.match(text, /^Open questions \(1\)$/m);
  assert.match(text, /^- Q1 \(Format\) \[T02\]: CSV or JSON\? Recommended: A \(CSV\), waiting for the answer/m);
  assert.match(text, /^ {2}A\) CSV: Excel reads it$/m);
  assert.match(text, /^ {2}B\) JSON$/m);
  assert.match(text, /^Answers recorded \(1\)$/m);
  assert.match(text, /^- Q2 \(Scope\): B \(Later\) — words: "Later is fine" — changed course — recorded by the agent$/m);
  assert.doesNotMatch(text, /Q2 \(Scope\) \[/, "an answered question is not listed as open");
});

test("blockers, deliverables and sources are listed with what was recorded", () => {
  const text = recap(run());
  assert.match(text, /^Blockers \(2\)$/m);
  assert.match(text, /^- T03 Ticket 03: Panel action .*blocked: Needs the owner's approval/m);
  assert.match(text, /^- S1 Missing write access \(T03\)/m);
  assert.match(text, /^Deliverables \(2\)$/m);
  // Newest first, as the dashboard and this recap's own deliverable list order them.
  assert.match(text, /^- D2 Issue 52: https:\/\/github\.com\/Lilykos\/orca-progress\/issues\/52$/m);
  assert.match(text, /^- D1 Recap draft: drafts\/recap\.md \(T02\)$/m);
});

test("what to do next follows the recorded state, and never invents work", () => {
  const text = recap(run());
  assert.match(text, /^What to do next$/m);
  assert.match(text, /Ask the owner to answer Q1/, "the open question comes first");
  assert.match(text, /Continue T02 \(Build stage\)/, "the working ticket is what to continue");
  assert.match(text, /Clear S1 with orca-progress stuck clear S1/, "a flagged blocker says how to clear it");
  assert.match(text, /^- T04 starts after T03\.$/m, "the held ticket's line ends cleanly, with no stray quote");
});

test("a settled run says how to close it; a finished run says how to start new work", () => {
  const settled = recap([
    event("run.start", at(0), { title: "Done run" }),
    event("ticket.add", at(0), { id: "T01", title: "Ticket 01: One", estimateMin: 10, status: "working" }),
    event("ticket.update", at(5), { id: "T01", status: "done" }),
    event("question.ask", at(6), { id: "Q1", title: "Ask", question: "Yes?", options: [{ letter: "A", label: "Yes" }], recommend: "A" }),
    event("question.answer", at(7), { id: "Q1", choice: "A" }),
  ]);
  assert.match(settled, /Every ticket is done or skipped: close the run with orca-progress finish/);

  const finished = recap([
    event("run.start", at(0), { title: "Closed run" }),
    event("ticket.add", at(0), { id: "T01", title: "Ticket 01: One", estimateMin: 10, status: "working" }),
    event("ticket.update", at(5), { id: "T01", status: "done" }),
    event("run.finish", at(9), { outcome: "Shipped it" }),
  ]);
  assert.match(finished, /^Status: finished .*Shipped it$/m);
  assert.match(finished, /[Ss]tart new work with: orca-progress start/);
  assert.doesNotMatch(finished, /Continue T01/, "a closed run has nothing to continue");
});

test("an archived run says it is read-only and finished, and a missing artifact is described honestly", () => {
  const text = recap(run(), {
    historical: true,
    files: [
      { id: "D1", state: "missing" },
      { id: "D2", state: "url" },
    ],
  });
  assert.match(text, /^Archived run: .*read-only.*nothing updates it/im);
  assert.match(text, /no file at that path any more/i, "the missing deliverable says so");
  assert.doesNotMatch(text, /present/i, "a present file is not dressed up");
});

test("a long run is summarized and the recap stays small enough to paste", () => {
  const lines: Line[] = [event("run.start", at(0), { title: "Big run" })];
  for (let index = 1; index <= 20; index++) {
    const id = `T${String(index).padStart(2, "0")}`;
    lines.push(working(id, `Ticket ${String(index).padStart(2, "0")}: A long ticket title for the recap`, 30));
    lines.push(event("ticket.update", at(index), { id, status: "working", note: "A long note about the work, with detail that a recap only needs once: what changed and why. ".repeat(3) }));
  }
  for (let index = 1; index <= 8; index++) {
    lines.push(
      event("question.ask", at(index), {
        id: `Q${index}`,
        title: `Question ${index}`,
        question: "A question with some words in it?",
        options: [
          { letter: "A", label: "One option", consequence: "and what it means" },
          { letter: "B", label: "Another option" },
        ],
        recommend: "A",
      }),
    );
  }
  for (let index = 1; index <= 8; index++) lines.push(event("question.answer", at(index), { id: `Q${index}`, choice: "A", words: "Yes, that one" }));
  for (let index = 1; index <= 12; index++) lines.push(event("deliverable.add", at(index), { id: `D${index}`, title: `Deliverable ${index}`, path: `out/output-file-${index}.html` }));

  const text = recap(lines);
  assert.match(text, /^Tickets \(20\)$/m);
  assert.match(text, /^Remaining \(20\)$/m, "a long run leads with the work still ahead");
  assert.match(text, /^- T08 working \(estimate 30m\)/m, "the first remaining tickets are described");
  assert.match(text, /\(\+\d+ more/, "the sections say what they left out");
  assert.ok(Buffer.byteLength(text, "utf8") < 4096, `the recap is ${Buffer.byteLength(text, "utf8")} bytes, under 4 KiB`);
});

test("a long run summarizes the tickets already finished instead of listing them all", () => {
  const lines: Line[] = [event("run.start", at(0), { title: "Mostly done" })];
  for (let index = 1; index <= 12; index++) {
    const id = `T${String(index).padStart(2, "0")}`;
    lines.push(event("ticket.add", at(0), { id, title: `Ticket ${String(index).padStart(2, "0")}: Work`, estimateMin: 10, status: "working" }));
    lines.push(event("ticket.update", at(index), { id, status: index <= 9 ? "done" : "working", stage: index <= 9 ? "" : "Verify", note: `Note for ${id}` }));
  }
  const text = recap(lines);
  assert.match(text, /^Remaining \(3\)$/m);
  assert.match(text, /^- T10 working, Verify stage \(estimate 10m\) .*last note: Note for T10$/m);
  assert.match(text, /^- T12 working, Verify stage /m);
  assert.match(
    text,
    /^Done or skipped \(9\): T01 Ticket 01: Work; T02 Ticket 02: Work; T03 Ticket 03: Work; T04 Ticket 04: Work; T05 Ticket 05: Work; T06 Ticket 06: Work; T07 Ticket 07: Work; T08 Ticket 08: Work; T09\.$/m,
    "completed work keeps its titles, and only the tail is ids",
  );
  assert.doesNotMatch(text, /^- T01 done /m, "a finished ticket is one line of ids, not a row");
});

test("an answer says how far it actually got: saved, typed, failed, or acknowledged (#47)", () => {
  const oneQuestion = (id: string): Line[] => [
    event("run.start", at(0), { title: "Answers" }),
    event("question.ask", at(0), { id: "Q1", title: id, question: "Ship it?", options: [{ letter: "A", label: "Yes" }], recommend: "A" }),
  ];
  const states: Array<[string, Line[], RegExp]> = [
    ["saved in the panel", [event("question.answer", at(1), { id: "Q1", choice: "A", source: "panel" })], /^- Q1 \(saved in the panel\): A \(Yes\) — saved in the panel, not yet typed into the agent's terminal$/m],
    [
      "typed into the terminal",
      [event("question.answer", at(1), { id: "Q1", choice: "A", source: "panel" }), event("question.update", at(2), { id: "Q1", delivery: { state: "accepted" } })],
      /^\- Q1 \(typed into the terminal\): A \(Yes\) — typed into the agent's terminal \(accepted by Orca, not necessarily read\)$/m,
    ],
    [
      "delivery failed",
      [
        event("question.answer", at(1), { id: "Q1", choice: "A", source: "panel" }),
        event("question.update", at(2), { id: "Q1", delivery: { state: "failed", reason: "No terminal for that agent" } }),
      ],
      /^- Q1 \(delivery failed\): A \(Yes\) — delivery to the agent's terminal failed: No terminal for that agent, so the agent may not have it$/m,
    ],
    ["recorded by the agent", [event("question.answer", at(1), { id: "Q1", choice: "A", source: "agent" })], /^- Q1 \(recorded by the agent\): A \(Yes\) — recorded by the agent$/m],
    [
      "acknowledged",
      [
        event("question.answer", at(1), { id: "Q1", choice: "A", source: "panel" }),
        event("question.update", at(2), { id: "Q1", delivery: { state: "accepted" } }),
        event("question.answer", at(3), { id: "Q1", choice: "A", source: "agent" }),
      ],
      /^- Q1 \(acknowledged\): A \(Yes\) — acknowledged by the agent$/m,
    ],
    // A log from before #47 has no source, and reads as the agent's answer.
    ["old log", [event("question.answer", at(1), { id: "Q1", choice: "A" })], /^- Q1 \(old log\): A \(Yes\) — recorded by the agent$/m],
  ];
  for (const [title, answers, expected] of states) {
    const text = recap([...oneQuestion(title), ...answers]);
    assert.match(text, expected, title);
  }
});

test("a recap with unchecked deliverables says the file presence was not checked", () => {
  const text = recap(run());
  assert.match(text, /^File presence not checked: the deliverable paths are as the progress log recorded them\.$/m);
  const checked = recap(run(), { files: [{ id: "D1", state: "present" }, { id: "D2", state: "url" }] });
  assert.doesNotMatch(checked, /File presence not checked/);
});

test("long free text is clipped instead of blowing the recap's budget", () => {
  const long = (label: string) => `${label} ${"detail ".repeat(60)}`.trim();
  const lines: Line[] = [
    event("run.start", at(0), { title: "Clipped", subtitle: long("Subtitle") }),
    event("ticket.add", at(0), { id: "T01", title: long("Ticket title"), estimateMin: 30, status: "working" }),
    event("question.ask", at(1), {
      id: "Q1",
      title: long("Question title"),
      question: long("Question text"),
      options: [{ letter: "A", label: long("Option label"), consequence: long("Consequence") }],
      recommend: "A",
    }),
    event("deliverable.add", at(2), { id: "D1", title: long("Deliverable title"), path: "reports/a.md" }),
  ];
  const text = recap(lines);
  for (const line of text.split("\n")) assert.ok(line.length < 400, `no line is unbounded (${line.length}): ${line}`);
  for (const section of [/Ticket title detail .*…$/m, /^  A\) Option label detail .*…$/m, /Deliverable title detail .*…: reports\/a\.md$/m]) assert.match(text, section);
  assert.match(text, /Subtitle detail .*…/, "the subtitle is clipped too");
  assert.ok(text.includes("Question text detail") && /Question text detail .*… Recommended/.test(text), "the question itself is clipped");
});

test("no run yet says so instead of inventing one", () => {
  const text = recap([]);
  assert.match(text, /^Workspace: \/repo\/worktree-a$/m);
  assert.match(text, /No run recorded in this workspace yet/);
  assert.match(text, /orca-progress start/);
});
