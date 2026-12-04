// Browsing earlier runs (#50): every run in the worktree's progress file is
// listed as a small summary, and one run at a time opens with its own tickets,
// questions and deliverables, read-only and unaffected by the current run.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { runCli } from "./cli.ts";
import { previewDeliverable } from "./open.ts";
import { handleGetDashboard, handleGetRun, handleListRuns } from "./dashboard.ts";
import { MAX_RUNS, RUN_ACTIVITY_LIMIT, RUN_REPLY_BYTES, readRun, readRuns } from "./progress-file.ts";
import { outsideDirectory } from "./store.ts";
import { EVENT_VERSION, PROGRESS_FILE_NAME } from "../shared/events.ts";
import { orcaReply } from "../test-support/orca-transport.ts";

// Real repos in these tests; the user's own git config stays out of them.
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
// Working files live under the home folder, so each test run gets its own.
const HOME = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-runs-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

const T0 = Date.parse("2026-11-26T10:00:00.000Z");
const minutes = (count: number) => new Date(T0 + count * 60_000);
const context = { paseo: {} as PluginHandlerContext["paseo"] };

async function worktree(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "fishbone-progress-runs-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@t", "init", "-q"], { cwd: directory });
  const store = outsideDirectory(directory);
  let clock = 0;
  return {
    directory,
    store,
    file: join(store, PROGRESS_FILE_NAME),
    at(minute: number) {
      clock = minute;
    },
    async run(...argv: string[]) {
      return { code: await runCli(argv, { cwd: directory, now: () => minutes(clock), out: () => {} }) };
    },
    // The stored text as it is now.
    text: () => readFile(join(store, PROGRESS_FILE_NAME), "utf8"),
  };
}

// One event as the command writes it, for files built by hand.
function event(ts: string, type: string, body: Record<string, unknown>): string {
  return `${JSON.stringify({ v: EVENT_VERSION, ts, ...body, type })}`;
}

async function writeEvents(w: { store: string }, lines: string[]) {
  await mkdir(w.store, { recursive: true });
  await writeFile(join(w.store, PROGRESS_FILE_NAME), `${lines.join("\n")}\n`);
}

test("every run is listed newest first with its title, date, outcome and unfinished work", async (t) => {
  const w = await worktree(t);
  await w.run("start", "First job");
  await w.run("ticket", "add", "Ticket 01: A", "--estimate", "30");
  await w.run("ticket", "add", "Ticket 02: B", "--estimate", "15");
  await w.run("ticket", "update", "T01", "--status", "done");
  await w.run("ticket", "update", "T02", "--status", "skipped");
  await w.run("question", "ask", "Format", "CSV or JSON?", "--recommend", "CSV");
  await w.run("question", "answer", "Q1", "CSV");
  assert.equal((await w.run("finish", "Shipped A")).code, 0);
  w.at(60);
  await w.run("start", "Second job");
  await w.run("ticket", "add", "Ticket 01: C", "--estimate", "20", "--status", "working");
  await w.run("question", "ask", "Layout", "A sidebar?", "--recommend", "Yes");

  const listed = await readRuns(w.store);
  assert.equal(listed.configured, true);
  assert.equal(listed.truncated, false);
  assert.deepEqual(
    listed.runs.map((run) => run.title),
    ["Second job", "First job"],
    "newest first, one summary per start",
  );
  const [second, first] = listed.runs;
  assert.deepEqual(
    {
      title: first.title,
      itemLabel: first.itemLabel,
      startedAt: first.startedAt,
      finishedAt: first.finishedAt,
      outcome: first.outcome,
      tickets: first.tickets,
      unfinished: first.unfinished,
      questions: first.questions,
    },
    {
      title: "First job",
      itemLabel: "Task",
      startedAt: minutes(0).toISOString(),
      finishedAt: minutes(0).toISOString(),
      outcome: "Shipped A",
      tickets: 2,
      unfinished: 0,
      questions: 0,
    },
    "a closed run keeps its outcome and the unfinished count is the tickets not done or skipped",
  );
  assert.deepEqual(
    { title: second.title, finishedAt: second.finishedAt, outcome: second.outcome, tickets: second.tickets, unfinished: second.unfinished, questions: second.questions },
    { title: "Second job", finishedAt: null, outcome: null, tickets: 1, unfinished: 1, questions: 1 },
  );
  assert.ok(second.id > first.id, "a run is named by the line its start event sits on");
});

test("an earlier run opens with its own tickets, questions and deliverables, never the current run's", async (t) => {
  const w = await worktree(t);
  await mkdir(join(w.directory, "reports"));
  await mkdir(join(w.directory, "notes"));
  await writeFile(join(w.directory, "reports", "a.md"), "# A\n");
  await writeFile(join(w.directory, "notes", "b.md"), "# B\n");
  await w.run("start", "First job");
  await w.run("ticket", "add", "Ticket 01: A", "--estimate", "30", "--status", "working", "--stage", "Build");
  await w.run("question", "ask", "Format", "CSV or JSON?", "--option", "A=CSV", "--option", "B=JSON", "--recommend", "A");
  await w.run("deliverable", "add", "Report", "reports/a.md");
  await w.run("question", "answer", "Q1", "A");
  await w.run("ticket", "update", "T01", "--status", "done");
  assert.equal((await w.run("finish", "Shipped A")).code, 0);
  w.at(60);
  await w.run("start", "Second job");
  await w.run("ticket", "add", "Ticket 01: Other", "--estimate", "10");
  await w.run("deliverable", "add", "Report", "notes/b.md");

  const listed = await readRuns(w.store);
  const firstId = listed.runs.find((run) => run.title === "First job")!.id;
  const found = await readRun(w.store, firstId);
  assert.equal(found?.summary.title, "First job");
  assert.equal(found?.dashboard.run?.title, "First job");
  assert.equal(found?.dashboard.run?.finished?.outcome, "Shipped A");
  assert.deepEqual(
    found?.dashboard.tickets.map((ticket) => [ticket.id, ticket.title, ticket.stage]),
    [["T01", "A", "Build"]],
    "the archived run's own tickets",
  );
  assert.deepEqual(
    found?.dashboard.questions.answered.map((question) => [question.id, question.answer?.choice]),
    [["Q1", "A"]],
    "the decision as it was recorded in that run",
  );
  assert.deepEqual(
    found?.dashboard.deliverables.map((deliverable) => deliverable.path),
    ["reports/a.md"],
    "D1 means that run's D1, not the current run's",
  );

  const input = { workspaceId: "ws-1", workspaceDirectory: w.directory };
  const fromHandler = await handleGetRun({ ...input, runId: firstId }, context);
  assert.equal(fromHandler.run.title, "First job");
  assert.equal(fromHandler.dashboard.run?.title, "First job", "the current run stays the dashboard's main view");
  assert.deepEqual(fromHandler.files, [{ id: "D1", state: "present" }]);
  assert.equal(fromHandler.activityTotal, fromHandler.dashboard.activity.length);

  const current = await handleGetRun({ ...input, runId: listed.runs[0].id }, context);
  assert.deepEqual(
    current.dashboard.deliverables.map((deliverable) => deliverable.path),
    ["notes/b.md"],
    "the current run still reads its own deliverable",
  );
});

test("a deliverable whose file was removed or moved says so instead of failing", async (t) => {
  const w = await worktree(t);
  await mkdir(join(w.directory, "reports"));
  const reportPath = "reports/a.md";
  await writeFile(join(w.directory, reportPath), "# A\n");
  await w.run("start", "Run");
  await w.run("deliverable", "add", "Report", reportPath);
  await w.run("deliverable", "add", "Docs", "https://example.com/progress");
  const input = { workspaceId: "ws-1", workspaceDirectory: w.directory };
  const runId = (await readRuns(w.store)).runs[0].id;
  assert.deepEqual((await handleGetRun({ ...input, runId }, context)).files, [
    { id: "D2", state: "url" },
    { id: "D1", state: "present" },
  ]);

  await unlink(join(w.directory, reportPath));
  const missing = await handleGetRun({ ...input, runId }, context);
  assert.deepEqual(missing.files, [
    { id: "D2", state: "url" },
    { id: "D1", state: "missing" },
  ]);
  assert.equal(missing.dashboard.deliverables.find((deliverable) => deliverable.id === "D1")?.path, reportPath, "the recorded path is kept for the explanation");

  // Moved out of the worktree: the link still exists, but it leads outside.
  const elsewhere = await mkdtemp(join(tmpdir(), "fishbone-progress-outside-"));
  t.after(() => rm(elsewhere, { recursive: true, force: true }));
  await writeFile(join(elsewhere, "a.md"), "# A\n");
  await symlink(join(elsewhere, "a.md"), join(w.directory, reportPath));
  const outside = await handleGetRun({ ...input, runId }, context);
  assert.deepEqual(outside.files.find((file) => file.id === "D1"), { id: "D1", state: "outside" });
});

test("local sibling and pending paths under a symlinked worktree stay local", async (t) => {
  const w = await worktree(t);
  const parent = await mkdtemp(join(tmpdir(), "fishbone-progress-alias-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const alias = join(parent, "linked-parent");
  await symlink(w.directory, alias);
  await mkdir(join(w.directory, "sub"));
  await mkdir(join(w.directory, "reports"));
  await writeFile(join(w.directory, "reports", "a.md"), "original");
  await symlink(join(w.directory, "reports"), join(w.directory, "local-link"));
  const external = join(parent, "external");
  await mkdir(external);
  await writeFile(join(external, "outside.md"), "external content");
  await symlink(external, join(w.directory, "external-link"));
  const cwd = join(alias, "sub");
  const run = (...argv: string[]) => runCli(argv, { cwd, now: () => minutes(0), out: () => {} });
  assert.equal(await run("start", "Run"), 0);
  assert.equal(await run("deliverable", "add", "Sibling", join(alias, "reports", "a.md")), 0);
  assert.equal(await run("deliverable", "add", "Pending", join(alias, "reports", "pending.md")), 0);
  assert.equal(await run("deliverable", "add", "Relative", "../reports/a.md"), 0);
  assert.equal(await run("deliverable", "add", "Pending folder", `${join(alias, "reports", "future")}/`), 0);
  assert.equal(await run("deliverable", "add", "Local parent link", join(alias, "local-link", "a.md")), 0);
  assert.equal(await run("deliverable", "add", "External parent link", join(alias, "external-link", "outside.md")), 0);
  const runId = (await readRuns(w.store)).runs[0].id;
  const input = { workspaceId: "ws-1", workspaceDirectory: w.directory, runId };
  const dashboard = (await handleGetRun(input, context)).dashboard;
  const paths = dashboard.deliverables.map((d) => d.path!);
  assert.equal(await readFile(paths[0], "utf8"), "external content");
  assert.deepEqual(paths.slice(1), ["local-link/a.md", "reports/future/", "reports/a.md", "reports/pending.md", "reports/a.md"]);
  await unlink(join(w.directory, "reports", "a.md"));
  assert.deepEqual((await handleGetRun(input, context)).files.map((f) => f.state), ["present", "missing", "missing", "missing", "missing", "missing"]);
  await mkdir(join(w.directory, "reports", "future"));
  await writeFile(join(w.directory, "reports", "future", "report.md"), "# Ready");
  assert.equal((await handleGetRun(input, context)).files.find((f) => f.id === "D4")?.state, "present");
  assert.deepEqual(await previewDeliverable(w.directory, "D4", runId), {
    kind: "folder", entries: [{ name: "report.md", folder: false }], truncated: false,
  });
  const preview = await previewDeliverable(w.directory, "D4/report.md", runId);
  assert.equal(preview.kind, "markdown");
  if (preview.kind === "markdown") assert.equal(preview.markdown, "# Ready");
});

test("a malformed line is an issue of the run it sits in, and hides no run", async (t) => {
  const w = await worktree(t);
  await w.run("start", "First job");
  await w.run("ticket", "add", "Ticket 01: A", "--estimate", "30");
  w.at(60);
  assert.equal((await w.run("start", "Second job", "--replace")).code, 0);
  await w.run("ticket", "add", "Ticket 01: B", "--estimate", "10");

  const lines = (await w.text()).split("\n").filter(Boolean);
  const starts = lines.flatMap((text, index) => (JSON.parse(text).type === "run.start" ? [index] : []));
  assert.equal(starts.length, 2);
  // One cut line inside the first run, one inside the second.
  lines.splice(starts[1], 0, '{"v":1,"ts":"2026-11-26T10:30:00.000Z","type":"ticket.ad');
  lines.push('{"half":');
  await writeFile(w.file, `${lines.join("\n")}\n`);

  const listed = await readRuns(w.store);
  assert.deepEqual(
    listed.runs.map((run) => run.title),
    ["Second job", "First job"],
    "a bad line hides no run",
  );
  const [second, first] = listed.runs;
  const firstRun = await readRun(w.store, first.id);
  const secondRun = await readRun(w.store, second.id);
  assert.deepEqual(
    firstRun?.dashboard.issues.map((issue) => issue.reason),
    ["not valid JSON"],
    "the cut line inside the first run is its issue",
  );
  assert.deepEqual(
    secondRun?.dashboard.issues.map((issue) => issue.reason),
    ["not valid JSON"],
    "its own half-written last line",
  );
  assert.equal(firstRun?.dashboard.tickets.length, 1, "the readable events still derive");
  assert.equal(secondRun?.dashboard.tickets.length, 1);
});

test("a bad line before the first run still shows on the current run", async (t) => {
  const w = await worktree(t);
  await writeEvents(w, ['{"half":', event(minutes(0).toISOString(), "run.start", { title: "Run" })]);
  const listed = await readRuns(w.store);
  assert.equal(listed.runs.length, 1);
  assert.deepEqual((await readRun(w.store, listed.runs[0].id))?.dashboard.issues.map((issue) => issue.line), [1]);
  assert.equal((await handleListRuns({ workspaceId: "ws-1", workspaceDirectory: w.directory }, context)).runs.length, 1);
});

test("an earlier run reads the same while the current run keeps changing", async (t) => {
  const w = await worktree(t);
  await w.run("start", "First job");
  await w.run("ticket", "add", "Ticket 01: A", "--estimate", "30");
  w.at(60);
  assert.equal((await w.run("start", "Second job", "--replace")).code, 0);
  const firstId = (await readRuns(w.store)).runs.find((run) => run.title === "First job")!.id;
  const before = await readRun(w.store, firstId);
  const input = { workspaceId: "ws-1", workspaceDirectory: w.directory };
  const fromHandler = await handleGetRun({ ...input, runId: firstId }, context);

  // The current run carries on, as a poll sees it.
  await w.run("ticket", "add", "Ticket 01: Later", "--estimate", "10", "--status", "working");
  await w.run("ticket", "add", "Ticket 02: More", "--estimate", "10");

  const after = await readRun(w.store, firstId);
  assert.deepEqual(after, before, "the archived run's dashboard and summary are unchanged");
  assert.deepEqual((await handleGetRun({ ...input, runId: firstId }, context)), fromHandler, "so is the whole reply");
  const listed = await readRuns(w.store);
  assert.equal(listed.runs.find((run) => run.title === "Second job")?.unfinished, 2, "the current run's own count moved");
  assert.equal(listed.runs.find((run) => run.id === firstId)?.unfinished, 1, "the archived run's own count is unchanged");
});

test("an unknown run id, or no progress file, says so clearly", async (t) => {
  const w = await worktree(t);
  assert.deepEqual(await readRuns(w.store), { configured: false, runs: [], truncated: false });
  assert.equal(await readRun(w.store, 1), null);
  const input = { workspaceId: "ws-1", workspaceDirectory: w.directory };
  assert.deepEqual(await handleListRuns(input, context), { configured: false, runs: [], truncated: false });
  await assert.rejects(handleGetRun({ ...input, runId: 1 }, context), /isn't in this worktree's progress file/);

  await w.run("start", "Run");
  await assert.rejects(handleGetRun({ ...input, runId: 999 }, context), /isn't in this worktree's progress file any more/);
});

test("a run with a long history is trimmed to its newest activity and stays inside the reply budget", async (t) => {
  const w = await worktree(t);
  const long = "x".repeat(30 * 1024);
  const lines = [event(minutes(0).toISOString(), "run.start", { title: "Long run" })];
  for (let index = 1; index <= 60; index++) lines.push(event(minutes(index).toISOString(), "activity.add", { id: `A${index}`, text: `${index} ${long}` }));
  await writeEvents(w, lines);

  const runId = (await readRuns(w.store)).runs[0].id;
  const result = await handleGetRun({ workspaceId: "ws-1", workspaceDirectory: w.directory, runId }, context);
  assert.equal(result.activityTotal, 60, "the panel can say how much was left out");
  assert.ok(result.dashboard.activity.length > 0, "the newest updates are kept");
  assert.ok(result.dashboard.activity.length < RUN_ACTIVITY_LIMIT, "the reply shrank below the first trim");
  assert.equal(result.dashboard.activity[0].id, "A60", "newest first");
  const bytes = Buffer.byteLength(JSON.stringify({ output: result }), "utf8");
  assert.ok(bytes <= RUN_REPLY_BYTES, `the reply is ${bytes} bytes, under the ${RUN_REPLY_BYTES}-byte budget`);
  // The worker hands Orca plain JSON (adapter/server.ts), so check that shape.
  assert.deepEqual(orcaReply(JSON.parse(JSON.stringify(result))), JSON.parse(JSON.stringify(result)), "plain JSON Orca can carry");
});

test("a run whose ticket histories alone are too long keeps the newest updates and says what it left out", async (t) => {
  const w = await worktree(t);
  const note = "y".repeat(1024);
  const lines = [event(minutes(0).toISOString(), "run.start", { title: "Long histories" })];
  for (let index = 1; index <= 6; index++) {
    const id = `T${String(index).padStart(2, "0")}`;
    lines.push(event(minutes(0).toISOString(), "ticket.add", { id, title: `${id}: Work`, estimateMin: 30 }));
    for (let update = 1; update <= 300; update++) lines.push(event(minutes(update % 60).toISOString(), "ticket.update", { id, note: `${id} update ${update} ${note}` }));
  }
  await writeEvents(w, lines);

  const runId = (await readRuns(w.store)).runs[0].id;
  const result = await handleGetRun({ workspaceId: "ws-1", workspaceDirectory: w.directory, runId }, context);
  const bytes = Buffer.byteLength(JSON.stringify({ output: result }), "utf8");
  assert.ok(bytes <= RUN_REPLY_BYTES, `the reply is ${bytes} bytes, under the ${RUN_REPLY_BYTES}-byte budget`);
  assert.ok(result.trimmed?.history, "the reply says what it left out");
  const shown = result.dashboard.tickets.reduce((sum, ticket) => sum + ticket.history.length, 0);
  assert.equal(result.trimmed!.history.shown, shown, "the counts match what was sent");
  assert.equal(result.trimmed!.history.total, 6 * 301, "and what the run has: each ticket's add plus its 300 updates");
  assert.ok(shown < 6 * 301, "histories were trimmed");
  for (const ticket of result.dashboard.tickets) {
    assert.ok(ticket.history.length > 0, `${ticket.id} keeps at least its latest change`);
    assert.match(ticket.history.at(-1)!.note ?? "", /update 300 /, "the newest change first to go is kept");
  }
  assert.equal(result.dashboard.tickets[0].history[0].note?.includes("update 1 "), false, "the oldest updates are the ones left out");
  assert.deepEqual(orcaReply(JSON.parse(JSON.stringify(result))).trimmed, JSON.parse(JSON.stringify(result)).trimmed, "plain JSON Orca can carry");
});

test(`only the newest ${MAX_RUNS} runs are listed, with a flag that older ones exist`, async (t) => {
  const w = await worktree(t);
  const lines: string[] = [];
  for (let index = 1; index <= MAX_RUNS + 1; index++) lines.push(event(minutes(index).toISOString(), "run.start", { title: `Run ${index}` }));
  await writeEvents(w, lines);
  const listed = await readRuns(w.store);
  assert.equal(listed.runs.length, MAX_RUNS);
  assert.equal(listed.truncated, true);
  assert.equal(listed.runs[0].title, `Run ${MAX_RUNS + 1}`);
  assert.equal(listed.runs.at(-1)?.title, "Run 2");
});

test("a workspace below the worktree root lists the root's runs", async (t) => {
  const w = await worktree(t);
  const workspace = join(w.directory, "apps", "client");
  await mkdir(workspace, { recursive: true });
  await w.run("start", "From the app");
  const listed = await handleListRuns({ workspaceId: "ws-1", workspaceDirectory: workspace }, context);
  assert.deepEqual(
    listed.runs.map((run) => run.title),
    ["From the app"],
  );
});


test("dashboard returns the identity of its own live run", async (t) => {
  const w = await worktree(t);
  await w.run("start", "First");
  const first = await handleGetDashboard({ workspaceId: "w", workspaceDirectory: w.directory }, context);
  assert.ok("dashboard" in first);
  assert.equal(first.runId, (await readRuns(w.store)).runs[0].id);
  await w.run("finish", "Done");
  await w.run("start", "Second");
  const second = await handleGetDashboard({ workspaceId: "w", workspaceDirectory: w.directory }, context);
  assert.ok("dashboard" in second);
  assert.equal(second.dashboard.run?.title, "Second");
  assert.equal(second.runId, (await readRuns(w.store)).runs[0].id);
  assert.notEqual(first.runId, second.runId);
});
