// End to end: run the agent's commands in a throwaway worktree, then read the
// dashboard the panel would get.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, renameSync, symlinkSync } from "node:fs";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { appendFile, chmod, lstat, mkdir, mkdtemp, readdir, readFile, readlink, realpath, rm, stat, symlink, truncate, utimes, writeFile } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { swapHome, throwawayFileHome } from "../test-support/home.ts";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { AGENT_SHOW_BUDGET_MS, AGENT_SHOW_TIMEOUT_MS, placementOf, runCli } from "./cli.ts";
import { handleGetAttention, handleGetDashboard, handleGetRun, handleListFolders, handleMarkPanelOpened, handleSetHistoryFolder } from "./dashboard.ts";
import { RUN_REPLY_BYTES } from "./progress-file.ts";
import { markPanelOpened, readLive, readProgress, readRuns } from "./progress-file.ts";
import { formatMinutes, formatWorkDone } from "../shared/format.ts";
import { finishedToFold, headlineText, livenessOf, statusLineState, ticketTime, type Ticket } from "../shared/dashboard.ts";
import { HASH, installCopy, keyFolder, setCurrent } from "../test-support/orca-install.ts";
import { defaultLauncherPath, installLauncher, launcherPluginDirectory, launcherStatus, pluginRoot } from "./launcher.ts";
import { defaultSkillPaths, installSkill, relinkSkill, skillDocument, skillSource, skillStatus } from "./skill.ts";
import {
  canOpenFiles,
  hostOpener,
  MAX_FOLDER_ENTRIES,
  MAX_HOST_OPEN_BYTES,
  MAX_PREVIEW_BYTES,
  MAX_PREVIEW_TEXT_BYTES,
  openCommand,
  openDeliverable,
  PIECE_BYTES,
  PIECED_LIMIT_BYTES,
  previewDeliverable,
  readDeliverablePiece,
} from "./open.ts";
import {
  attachmentIcon,
  canPreview,
  deliverableAttachment,
  isPage,
  findAttachment,
  folderAttachments,
  imageMimeType,
  isFolder,
  opensOnHost,
} from "../shared/attachments.ts";
import { findStore, outsideDirectory, runFileName } from "./store.ts";
import { MAX_SNAPSHOT_BYTES, resolveRecordedFile, snapshotName, snapshotNameFor } from "./snapshot.ts";
import { mirrorQuestionMode, questionModePath, readQuestionMode, writeQuestionMode } from "./question-mode.ts";
import type { QuestionMode } from "../shared/question-modes.ts";
import { ticketStory } from "../shared/ticket-story.ts";
import { parseBlocks } from "../shared/blocks.ts";

// Real repos in these tests; the user's own git config stays out of them.
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
// Working files live under the home folder, so each test run gets its own.
await throwawayFileHome("fishbone-progress-home-");
const git = async (cwd: string, ...args: string[]) =>
  (await promisify(execFile)("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd })).stdout;

const WORK_AROUND_LINE = `Question mode: Work around, set by the user in Orca's Settings. For each question, do what "question ask" prints.`;
const HOLD_RULE =
  "Build no option before the answer, not even your recommendation. Work on everything the question doesn't affect. If nothing else is left, end your turn, tell the user in chat which questions you're waiting on, and leave the run open.";
const STOP_RULE =
  "Ask any other questions you already have, then stop all work and resume only after an answer. End your turn now, tell the user in chat which questions you're waiting on, and leave the run open.";

const T0 = Date.parse("2026-09-27T19:59:00.000Z");
const minutes = (count: number) => new Date(T0 + count * 60_000);

async function worktree(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "progress-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await git(directory, "init", "-q");
  const store = outsideDirectory(directory);
  let clock = 0;
  const output: string[] = [];
  return {
    directory,
    // Where the working files are, outside the repo.
    store,
    output,
    at(minute: number) {
      clock = minute;
    },
    run(...argv: string[]) {
      return this.runAs(undefined, ...argv);
    },
    // Run as the Paseo agent with this id.
    async runAs(agentId: string | undefined, ...argv: string[]) {
      return this.runWith({ agentId }, ...argv);
    },
    // The same, as an Orca session that names its workspace (#74), and with
    // Orca's CLI answer about where the session is (#96).
    async runWith(
      options: {
        agentId?: string;
        terminalHandle?: string;
        agentCwd?: string;
        workspace?: { id?: string; path?: string };
        agentShow?: (sessionId: string) => Promise<{ workspaceId?: string; path?: string; agentKind?: string } | null>;
        sleep?: (ms: number) => Promise<void>;
        monotonicMs?: () => number;
      },
      ...argv: string[]
    ) {
      output.length = 0;
      const code = await runCli(argv, { cwd: directory, now: () => minutes(clock), out: (line) => output.push(line), ...options });
      return { code, text: output.join("\n") };
    },
    // Read at the current clock, or at a given minute.
    dashboard: (minute = clock) => readProgress(store, minutes(minute)),
  };
}

test("a line cut short by a killed command doesn't swallow the next event", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await appendFile(join(w.store, "progress.jsonl"), '{"v":1,"ts":"2026-01-01T00:00:00.000Z","type":"activity.ad');
  assert.equal((await w.run("activity", "add", "After the crash")).code, 0);
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.activity.map((entry) => entry.text),
    ["After the crash"],
  );
  assert.equal(dashboard.issues.length, 1, "only the cut line is skipped");
});

test("bad values get a usage message, not a schema dump", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "Ticket 01", "--estimate", "30");
  const result = await w.run("ticket", "update", "T01", "--title", "");
  assert.equal(result.code, 1);
  assert.match(result.text, /Usage: fishbone-progress ticket update/);
});

test("a ticket can't wait for one that already waits for it", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "Ticket 01", "--estimate", "30");
  await w.run("ticket", "add", "Ticket 02", "--estimate", "30", "--waits-for", "T01");
  await w.run("ticket", "add", "Ticket 03", "--estimate", "30", "--waits-for", "T02");
  const result = await w.run("ticket", "update", "T01", "--waits-for", "T03");
  assert.equal(result.code, 1);
  assert.match(result.text, /neither could start/);
});

test("a name starting with two dots is inside the worktree", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await mkdir(join(w.directory, "..notes"));
  await writeFile(join(w.directory, "..notes", "a.md"), "# A");
  await w.run("deliverable", "add", "Notes", "..notes/a.md");
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.deliverables[0]!.path, "..notes/a.md");
  assert.deepEqual(await previewDeliverable(w.directory, "D1"), { kind: "markdown", markdown: "# A", bytes: 3, truncated: false, path: await realpath(join(w.directory, "..notes/a.md")) });
});

test("finish closes the run only once everything is settled, and keeps it on the dashboard", async (t) => {
  const w = await worktree(t);
  assert.equal((await w.run("finish", "Nothing yet")).code, 1, "no run to finish");
  await w.run("start", "Export");
  await w.run("ticket", "add", "Ticket 01", "--estimate", "30");
  await w.run("question", "ask", "Format", "CSV or JSON?", "--recommend", "CSV");
  await w.run("stuck", "set", "Staging is down");
  const refused = await w.run("finish", "Shipped");
  assert.equal(refused.code, 1);
  assert.match(refused.text, /Can't finish yet\. Still open: open questions Q1 .*; tasks not done or skipped: T01; flagged blockers S1/);

  await w.run("question", "answer", "Q1", "CSV");
  await w.run("ticket", "update", "T01", "--status", "done");
  await w.run("stuck", "clear", "S1");
  await w.run("ticker", "set", "Wrapping up");
  assert.deepEqual(await w.run("finish", "Shipped the CSV export"), { code: 0, text: "Finished run: Export" });

  w.at(120);
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.run?.title, "Export", "the finished run stays on the dashboard");
  assert.equal(dashboard.run?.finished?.outcome, "Shipped the CSV export");
  assert.equal(dashboard.ticker, null);
  assert.equal(dashboard.stale, false);
  assert.match((await w.run("show")).text, /Finished .*: Shipped the CSV export\nThis run is closed/);

  const after = await w.run("ticket", "add", "Ticket 02", "--estimate", "10");
  assert.equal(after.code, 1);
  assert.match(after.text, /The run "Export" is finished\. Start new work with: fishbone-progress start/);
  assert.equal((await w.run("start", "Next job")).code, 0);
  assert.equal((await w.dashboard()).dashboard.run?.finished, undefined, "a new run starts open");
});

test("an ordinary start refuses to replace an unfinished run, and says how to inspect or continue it", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Export");
  await w.run("ticket", "add", "Ticket 01: CSV", "--estimate", "30");
  await w.run("question", "ask", "Format", "CSV or JSON?", "--recommend", "CSV");
  const before = await readFile(join(w.store, "progress.jsonl"), "utf8");
  const refused = await w.run("start", "Next job");
  assert.equal(refused.code, 1);
  assert.match(refused.text, /^Can't start "Next job": the run "Export" is unfinished/);
  assert.match(refused.text, /open questions Q1/);
  assert.match(refused.text, /tasks not done or skipped: T01/);
  assert.match(refused.text, /fishbone-progress show/, "how to inspect it");
  assert.match(refused.text, /fishbone-progress finish/, "how to continue and close it");
  assert.match(
    refused.text,
    /Only if the user wants to abandon the open run, replace it with: fishbone-progress start "Next job" --replace/,
    "the paste-ready command says the user must want to abandon the run",
  );
  assert.equal(await readFile(join(w.store, "progress.jsonl"), "utf8"), before, "a refused start writes nothing");
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.run?.title, "Export");
  assert.equal(dashboard.run?.finished, undefined);
  assert.deepEqual(dashboard.tickets.map((ticket) => ticket.id), ["T01"]);
  assert.deepEqual(dashboard.questions.open.map((question) => question.id), ["Q1"]);
});

test("an open run with nothing unsettled says it only needs finish before a new start", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Export");
  const empty = await w.run("start", "Next job");
  assert.equal(empty.code, 1);
  assert.match(empty.text, /^Can't start "Next job": the run "Export" is still open, but it has nothing left to do\.$/m);
  assert.match(empty.text, /It only needs fishbone-progress finish "<outcome>" before you start a new run\./);
  assert.match(empty.text, /Only if the user wants to abandon the open run, replace it with: fishbone-progress start "Next job" --replace/);
  assert.equal((await w.dashboard()).dashboard.run?.title, "Export");

  await w.run("ticket", "add", "Ticket 01: CSV", "--estimate", "30", "--status", "done");
  const settled = await w.run("start", "Next job");
  assert.equal(settled.code, 1);
  assert.match(settled.text, /the run "Export" is still open, but it has nothing left to do/, "finished tickets leave nothing unsettled");
  assert.match(settled.text, /It only needs fishbone-progress finish "<outcome>" before you start a new run\./);
  assert.equal((await w.dashboard()).dashboard.run?.title, "Export");
});

test("--replace starts over unfinished work, keeps the earlier events, and closes the old run", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Export");
  await w.run("ticket", "add", "Ticket 01: CSV", "--estimate", "30", "--status", "working");
  await w.run("question", "ask", "Format", "CSV or JSON?", "--recommend", "CSV");
  w.at(10);
  assert.deepEqual(await w.run("start", "Next job", "--replace"), { code: 0, text: `Started run: Next job\n${WORK_AROUND_LINE}` });
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.run?.title, "Next job");
  assert.equal(dashboard.run?.finished, undefined);
  assert.deepEqual([dashboard.tickets, dashboard.questions.open], [[], []]);
  assert.match((await w.run("ticket", "add", "Fresh", "--estimate", "5")).text, /^Added T01/, "ticket ids restart for the new run");
  assert.match((await w.run("ticket", "update", "T02", "--status", "done")).text, /No ticket T02 in this run/, "the old run's tickets are not addressable");
  await w.run("ticket", "update", "T01", "--status", "done");
  await w.run("finish", "Done with the new run");
  assert.equal((await w.dashboard(20)).dashboard.run?.finished?.outcome, "Done with the new run");
  const history = (await readFile(join(w.store, "progress.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    history.filter((event) => event.type === "run.start").map((event) => event.title),
    ["Export", "Next job"],
    "both starts stay in the file, in order",
  );
  assert.ok(history.some((event) => event.type === "ticket.add" && event.title === "CSV"), "the replaced run's events stay");
  assert.ok(history.some((event) => event.type === "question.ask" && event.title === "Format"), "its question stays too");
});

test("two ordinary starts at once cannot both win", async (t) => {
  const w = await worktree(t);
  const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
  // Separate processes, as two agents are: the folder lock serializes them.
  const start = (title: string) =>
    promisify(execFile)(process.execPath, [cli, "start", title], { cwd: w.directory }).then(
      ({ stdout }) => ({ code: 0, text: stdout }),
      // A loser's refusal is a usage error: the built command prints it to stderr (#292).
      (error: { code?: number; stdout?: string; stderr?: string }) => ({ code: error.code ?? -1, text: `${error.stdout ?? ""}${error.stderr ?? ""}` }),
    );
  const results = await Promise.all([start("Alpha"), start("Beta")]);
  assert.deepEqual(results.map((result) => result.code).sort(), [0, 1]);
  const winner = results.find((result) => result.code === 0)!;
  const loser = results.find((result) => result.code === 1)!;
  const winnerTitle = /^Started run: (.+)$/m.exec(winner.text)![1];
  assert.match(loser.text, new RegExp(`the run "${winnerTitle}" is still open`));
  assert.match(loser.text, /--replace/);
  const starts = (await readFile(join(w.store, "progress.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((event) => event.type === "run.start");
  assert.deepEqual(starts.map((event) => event.title), [winnerTitle], "only the winner recorded a start");
  assert.equal((await w.dashboard()).dashboard.run?.title, winnerTitle);
});

test("a ticket's story: its stages with durations, and what belongs to it exactly or by time", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Export");
  await w.run("ticket", "add", "Ticket 01: CSV", "--estimate", "30");
  await w.run("ticket", "add", "Ticket 02: JSON", "--estimate", "30");
  await w.run("activity", "add", "Run-wide kickoff");
  w.at(10);
  await w.run("ticket", "update", "T01", "--status", "working", "--stage", "Build");
  w.at(15);
  await w.run("activity", "add", "Untagged, while T01 worked");
  assert.match((await w.run("activity", "add", "Tagged to T01", "--ticket", "t01")).text, /^Logged A3 on T01: /);
  await w.run("question", "ask", "Delimiter", "Comma or tab?", "--recommend", "Comma", "--ticket", "T01");
  await w.run("deliverable", "add", "Sample", "https://example.com/sample.csv", "--ticket", "T01");
  assert.equal((await w.run("activity", "add", "Bad tag", "--ticket", "T09")).code, 1, "an unknown ticket is refused");
  w.at(25);
  await w.run("ticket", "update", "T01", "--stage", "Review", "--note", "Build went fast");
  w.at(40);
  await w.run("ticket", "update", "T01", "--status", "done");
  await w.run("ticket", "update", "T02", "--status", "working");
  await w.run("activity", "add", "Tagged to T01 later", "--ticket", "T01");
  await w.run("activity", "add", "Untagged, while T02 worked");

  const { dashboard } = await w.dashboard(50);
  const t01 = dashboard.tickets.find((ticket) => ticket.id === "T01")!;
  const story = ticketStory(
    t01,
    {
      deliverables: dashboard.deliverables,
      questions: [...dashboard.questions.open, ...dashboard.questions.answered],
      activity: dashboard.activity.toReversed(),
    },
    minutes(50).getTime(),
  );
  assert.deepEqual(
    story.timeline.map((step) => [step.label, step.minutes === null ? null : Math.round(step.minutes)]),
    [
      [{ kind: "added" }, 10],
      [{ kind: "stage", stage: "Build" }, 15],
      [{ kind: "stage", stage: "Review" }, 15],
      [{ kind: "status", status: "done" }, null],
    ],
  );
  assert.deepEqual(story.timeline[2]!.notes, ["Build went fast"]);
  assert.equal(Math.round(story.workedMin), 30);
  assert.deepEqual(
    story.activity.map((entry) => [entry.text, entry.link]),
    [
      ["Untagged, while T01 worked", "by-time"],
      ["Tagged to T01", "tagged"],
      ["Tagged to T01 later", "tagged"],
    ],
  );
  assert.deepEqual(
    story.questions.map((question) => [question.id, question.link]),
    [["Q1", "tagged"]],
  );
  assert.deepEqual(
    story.deliverables.map((deliverable) => deliverable.id),
    ["D1"],
  );

  const t02 = dashboard.tickets.find((ticket) => ticket.id === "T02")!;
  const current = ticketStory(t02, { deliverables: [], questions: [], activity: dashboard.activity.toReversed() }, minutes(50).getTime());
  assert.deepEqual(
    current.timeline.map((step) => [step.label, Math.round(step.minutes!)]),
    [
      [{ kind: "added" }, 40],
      [{ kind: "status", status: "working" }, 10],
    ],
    "the step still going runs to now",
  );
  assert.deepEqual(
    current.activity.map((entry) => entry.text),
    ["Untagged, while T02 worked"],
    "tags to another ticket never match by time",
  );
});

// #150 review: age alone was taken as proof of a crash, so a command that was
// still copying a deliverable could have its lock taken away mid-append and two
// writers could hand out the same id. A lock from a command that may still be
// working is waited on, and the timeout tells the user what to do instead.
test("a lock a command may still hold is not stolen", { timeout: 30_000 }, async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const lock = join(w.store, "progress.jsonl.lock");
  await mkdir(lock, { recursive: true });
  // One minute old: past the old 30-second rule, inside a plausible long command.
  const old = new Date(Date.now() - 60_000);
  await utimes(lock, old, old);
  const before = await readFile(join(w.store, "progress.jsonl"), "utf8");
  await assert.rejects(
    w.run("activity", "add", "From another agent"),
    (error: Error) => /Timed out waiting for/.test(error.message) && /delete it/.test(error.message),
    "the command waits instead of writing beside the holder, and says what to do if it is abandoned",
  );
  assert.equal(await readFile(join(w.store, "progress.jsonl"), "utf8"), before, "nothing was appended");
  assert.equal((await readdir(w.store)).includes("progress.jsonl.lock"), true, "the lock is left for its owner");
});

test("a ticket waiting for another is not stuck, even if marked blocked, until that one is done", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Release");
  await w.run("ticket", "add", "Ticket 01: Build", "--estimate", "30");
  assert.match((await w.run("ticket", "add", "Ship", "--estimate", "10", "--waits-for", "t01")).text, /waits for T01$/);
  await w.run("ticket", "add", "Docs", "--estimate", "10");
  assert.equal((await w.run("ticket", "update", "T02", "--waits-for", "T02")).code, 1, "can't wait for itself");
  assert.equal((await w.run("ticket", "update", "T03", "--waits-for", "T09")).code, 1, "must name a ticket in the run");
  await w.run("ticket", "update", "T02", "--status", "blocked", "--note", "Waits on Ticket 01");
  await w.run("ticket", "update", "T03", "--status", "blocked", "--note", "Staging is down");

  let { dashboard } = await w.dashboard();
  assert.deepEqual(dashboard.tickets.find((ticket) => ticket.id === "T02")?.waitingFor, { id: "T01", title: "Build" });
  assert.deepEqual(
    dashboard.stuck.map((item) => item.key),
    ["blocked:T03"],
    "only the outside blocker is stuck",
  );
  assert.equal(dashboard.progress.segments.find((segment) => segment.id === "T02")?.waiting, true);
  assert.match((await w.run("show")).text, /T02 {2}Waiting for Task 01/);

  await w.run("ticket", "update", "T01", "--status", "done");
  ({ dashboard } = await w.dashboard());
  assert.equal(dashboard.tickets.find((ticket) => ticket.id === "T02")?.waitingFor, undefined, "done unblocks the wait");
  assert.deepEqual(
    dashboard.stuck.map((item) => item.key),
    ["blocked:T02", "blocked:T03"],
    "still marked blocked after it: now that's stuck",
  );
  await w.run("ticket", "update", "T02", "--waits-for", "");
  assert.equal((await w.dashboard()).dashboard.tickets.find((ticket) => ticket.id === "T02")?.waitsFor, undefined, "an empty value clears it");
});

test("opening the panel is remembered in the worktree", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Export");
  assert.equal((await w.dashboard()).panelOpened, false);
  await markPanelOpened(w.store);
  assert.equal((await w.dashboard()).panelOpened, true);
  await w.run("start", "Another run", "--replace");
  assert.equal((await w.dashboard()).panelOpened, true, "a new run doesn't bring the pill back");
});

test("a worktree without a progress file reads as not configured", async (t) => {
  const w = await worktree(t);
  const result = await w.dashboard();
  assert.equal(result.configured, false);
  assert.deepEqual(result.dashboard.tickets, []);
});

test("tickets added and updated by the agent show up with ids, statuses, and the headline", async (t) => {
  const w = await worktree(t);
  assert.deepEqual(await w.run("start", "Loan Options", "--subtitle", "Frozen links"), { code: 0, text: `Started run: Loan Options\n${WORK_AROUND_LINE}` });
  assert.equal((await w.run("ticket", "add", "Ticket 01: Saved table", "--estimate", "120")).text, "Added T01: Saved table (5 points). Note: --estimate is the old way; sized 5 points (from 120m)");
  await w.run("ticket", "add", "Ticket 02: Copy Link", "--estimate", "150");
  await w.run("ticket", "add", "Ticket 03: Frozen links", "--estimate", "120");
  await w.run("ticket", "add", "Ticket 04: Time zones", "--estimate", "75");
  w.at(30);
  await w.run("ticket", "update", "t01", "--status", "done");
  await w.run("ticket", "update", "T02", "--status", "done");
  assert.equal((await w.run("ticket", "update", "T03", "--status", "working", "--note", "Fixes after review")).code, 0);

  const { configured, dashboard } = await w.dashboard();
  assert.equal(configured, true);
  // start --subtitle is still accepted (old commands keep working) and is not recorded.
  assert.deepEqual(dashboard.run, { title: "Loan Options", subtitle: undefined, itemLabel: "Task", startedAt: minutes(0).toISOString() });
  assert.equal(headlineText(dashboard), "2 of 4 tasks done");
  assert.equal(dashboard.updatedAt, minutes(30).toISOString());
  assert.deepEqual(
    dashboard.tickets.map(({ id, status, points }) => [id, status, points]),
    [
      ["T01", "done", 5],
      ["T02", "done", 5],
      ["T03", "working", 5],
      ["T04", "not_started", 3],
    ],
    "--estimate converts to points (#230): 120m and 150m are 5, 75m is 3",
  );
  assert.equal(dashboard.tickets[2]!.note, "Fixes after review");
  assert.deepEqual(dashboard.issues, []);
});

function ticketsWith(...statuses: Ticket["status"][]) {
  return statuses.map((status, index) => ({ id: `T0${index + 1}`, title: "", points: 1 as const, status, statusSince: "", history: [] }));
}

function folded(...statuses: Ticket["status"][]) {
  return finishedToFold(ticketsWith(...statuses)).map((ticket) => ticket.id);
}

test("the panel folds every finished ticket, and only two or more", () => {
  assert.deepEqual(
    folded("done", "skipped", "done", "working", "done", "not_started"),
    ["T01", "T02", "T03", "T05"],
    "the done ticket after the working one folds too",
  );
  assert.deepEqual(folded("not_started", "done", "done"), ["T02", "T03"]);
  assert.deepEqual(folded("done", "working", "not_started"), [], "one finished ticket isn't worth a fold row");
  assert.deepEqual(folded("done", "skipped", "done"), [], "once everything is finished, the whole list shows");
  assert.deepEqual(folded(), []);
});

test("working items move while a ticket's own agent runs, hold still when it stops, and warn once a stale run has no running owner", () => {
  assert.equal(livenessOf({ stale: true }, true), "running", "a stale run whose ticket agent still runs is working, not stalled");
  assert.equal(livenessOf({ stale: false }, true), "running");
  assert.equal(livenessOf({ stale: false }, false), "paused", "idle with a fresh update holds still");
  assert.equal(livenessOf({ stale: true }, false), "stalled", "stale, with no working ticket's agent running");
});

test("the status line shows the liveness until every ticket is done, and a check after", () => {
  const finished = { title: "Run", itemLabel: "ticket", startedAt: "", finished: { at: "", outcome: "Shipped" } };
  const open = { title: "Run", itemLabel: "ticket", startedAt: "" };
  for (const state of ["running", "paused", "stalled"] as const) {
    assert.equal(statusLineState({ run: finished, tickets: ticketsWith("done", "working") }, state), "finished", `finished beats ${state}`);
    assert.equal(statusLineState({ run: finished, tickets: ticketsWith("done", "skipped") }, state), "finished", `finished beats settled and ${state}`);
    assert.equal(statusLineState({ run: open, tickets: ticketsWith("done", "skipped") }, state), "settled", `settled beats ${state}`);
    assert.equal(statusLineState({ run: open, tickets: ticketsWith("done", "working") }, state), state);
  }
  assert.equal(statusLineState({ run: open, tickets: [] }, "paused"), "paused", "no tickets yet is not settled");
});

test("removed tickets leave the dashboard and their ids are never reused", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "One", "--estimate", "10");
  await w.run("ticket", "add", "Two", "--estimate", "10");
  assert.equal((await w.run("ticket", "remove", "T02")).text, "Removed T02: Two");
  assert.match((await w.run("ticket", "add", "Three", "--estimate", "10")).text, /^Added T03/);
  await w.run("ticket", "update", "T03", "--status", "skipped");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.tickets.map((ticket) => ticket.id),
    ["T01", "T03"],
  );
  assert.equal(headlineText(dashboard), "0 of 1 task done", "skipped tickets are not counted");
});

test("bad input fails with a clear message and writes nothing", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "One", "--estimate", "10");
  const before = await readFile(join(w.store, "progress.jsonl"), "utf8");
  const cases: Array<[string[], RegExp]> = [
    [["ticket", "add", "--estimate", "10"], /Missing ticket title/],
    [["ticket", "add", "Two", "--points", "4"], /--points must be one of 1, 2, 3, 5, 8/],
    [["ticket", "add", "Two", "--points", "3", "--estimate", "10"], /not both/],
    [["ticket", "add", "Two", "--estimate", "ninety"], /whole number of minutes/],
    [["ticket", "update", "T01", "--status", "finished"], /--status must be one of: not_started, working, blocked, done, skipped/],
    [["ticket", "update", "T09", "--status", "done"], /No ticket T09 in this run\. Tickets: T01/],
    [["ticket", "update", "T01"], /Nothing to change/],
    [["ticket", "add", "Two", "--estimate", "10", "--colour", "red"], /Unknown option '--colour'/],
    [["tickets", "add"], /Unknown command: tickets add/],
  ];
  for (const [argv, message] of cases) {
    const result = await w.run(...argv);
    assert.equal(result.code, 1, argv.join(" "));
    assert.match(result.text, message);
  }
  assert.equal(await readFile(join(w.store, "progress.jsonl"), "utf8"), before);
});

test("commands find the worktree root from a subdirectory", async (t) => {
  const w = await worktree(t);
  const nested = join(w.directory, "packages", "app");
  await mkdir(nested, { recursive: true });
  assert.equal(await runCli(["start", "From below"], { cwd: nested, out: () => {} }), 0);
  assert.equal((await w.dashboard()).dashboard.run?.title, "From below");
});

async function checkout(parent: string, ...folders: string[]) {
  const directory = join(parent, ...folders);
  await mkdir(join(directory, "shots"), { recursive: true });
  await git(directory, "init", "-q");
  await writeFile(join(directory, "shots", "after.png"), "");
  return directory;
}

// Claude Code refuses an isolated subagent's command that changes to the
// agent's workspace and then runs git, so the subagent records from where it is.
test("a subagent in its own checkout records on its agent's dashboard", async (t) => {
  const w = await worktree(t);
  const main = await worktree(t);
  const output: string[] = [];
  const runIn = (cwd: string, agentCwd: string | undefined, ...argv: string[]) =>
    runCli(argv, { cwd, agentCwd, now: () => minutes(0), out: (line) => output.push(line) });
  const inWorkspace = await checkout(w.directory, ".claude", "worktrees", "agent-1");
  const inMainCheckout = await checkout(main.directory, ".claude", "worktrees", "agent-2");
  const vendored = await checkout(w.directory, "vendor", "library");
  await w.run("start", "Run");
  await w.run("ticket", "add", "Ticket 01: Button", "--estimate", "30");

  assert.equal(await runIn(inWorkspace, w.directory, "ticket", "update", "T01", "--stage", "Build"), 0, output.join("\n"));
  assert.equal(await runIn(inWorkspace, w.directory, "deliverable", "add", "After", "shots/after.png"), 0, output.join("\n"));
  assert.equal(await runIn(inMainCheckout, w.directory, "ticker", "set", "Reviewing"), 0, output.join("\n"));
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.tickets[0]!.stage, "Build");
  assert.equal(
    dashboard.deliverables[0]!.path,
    join(".claude", "worktrees", "agent-1", "shots", "after.png"),
    "a path from the checkout opens from the workspace",
  );
  assert.equal(dashboard.ticker?.text, "Reviewing");
  output.length = 0;
  await runIn(inMainCheckout, w.directory, "show");
  assert.equal(output.join("\n").split("\n")[0], `Worktree: ${w.directory}`);

  assert.equal(await runIn(vendored, w.directory, "start", "Another repo"), 0, "a checkout that isn't a subagent's keeps its own dashboard");
  assert.equal(await runIn(inMainCheckout, undefined, "start", "Outside Paseo"), 0, "so does a subagent's checkout outside Paseo");
  assert.equal((await readProgress(outsideDirectory(vendored), minutes(0))).dashboard.run?.title, "Another repo");
  assert.equal((await readProgress(outsideDirectory(inMainCheckout), minutes(0))).dashboard.run?.title, "Outside Paseo");
  assert.equal((await w.dashboard()).dashboard.run?.title, "Run");
});

test("a ticket can start in a stage, and an empty ticker hides it", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const added = await w.run("ticket", "add", "Step 01: Reproduce it", "--estimate", "20", "--status", "working", "--stage", "Verify");
  assert.equal(added.text, "Added T01: Step 01: Reproduce it (2 points). Note: --estimate is the old way; sized 2 points (from 20m), stage Verify");
  const ticket = (await w.dashboard()).dashboard.tickets[0]!;
  assert.deepEqual(
    { stage: ticket.stage, stageSince: ticket.stageSince, history: ticket.history },
    { stage: "Verify", stageSince: minutes(0).toISOString(), history: [{ at: minutes(0).toISOString(), status: "working", stage: "Verify" }] },
  );
  await w.run("ticker", "set", "Reproducing");
  assert.equal((await w.run("ticker", "set", "")).text, "Ticker cleared");
  assert.equal((await w.dashboard()).dashboard.ticker, null);
  assert.match((await w.run("ticker", "set")).text, /^Missing ticker text\./);
});

// A Paseo project registered at a subfolder of the repo: the workspace
// directory is <worktree>/apps/client, but the agent writes at the root.
test("a workspace below the worktree root reads the root's progress and attachments", async (t) => {
  const w = await worktree(t);
  const workspace = join(w.directory, "apps", "client");
  await mkdir(join(w.directory, "reports"), { recursive: true });
  await mkdir(workspace, { recursive: true });
  await writeFile(join(w.directory, "reports", "review.md"), "# A");
  const run = (...argv: string[]) => runCli(argv, { cwd: workspace, now: () => minutes(0), out: () => {} });
  assert.equal(await run("start", "From the app"), 0);
  assert.equal(await run("deliverable", "add", "Review", "../../reports/review.md"), 0);
  assert.equal(await run("question", "ask", "Pick", "Which?", "--option", "A=One", "--option", "B=Two", "--recommend", "A"), 0);
  const context = { paseo: {} as PluginHandlerContext["paseo"] };
  const input = { workspaceId: "ws-1", workspaceDirectory: workspace };

  const result = await handleGetDashboard(input, context);
  assert.ok("dashboard" in result);
  assert.equal(result.dashboard.run?.title, "From the app");
  assert.equal(result.root, w.directory, "the panel resolves stored paths against the worktree root");
  assert.equal((await handleGetAttention(input, context)).questions, 1);
  await handleMarkPanelOpened(input, context);
  assert.equal((await handleGetAttention(input, context)).panelOpened, true);
  assert.deepEqual(await previewDeliverable(workspace, "D1"), { kind: "markdown", markdown: "# A", bytes: 3, truncated: false, path: await realpath(join(w.directory, "reports/review.md")) });
});

// #150 review: the live dashboard is the reply the panel polls, and nothing
// bounded it while a long job kept appending activity. Orca refuses a JSON reply
// over 1 MiB, so the panel would fail exactly on the biggest runs. The live reply
// now trims like the archived one, and says what it left out.
test("a long run's live dashboard stays inside Orca's reply budget", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Long run");
  await w.run("ticket", "add", "Ticket 01: One", "--estimate", "30");
  // About 40 KiB a line, 30 of them: comfortably past the 900 KiB budget the
  // archived-run reply already respects.
  const line = "x".repeat(40_000);
  for (let i = 0; i < 30; i += 1) {
    assert.equal((await w.run("activity", "add", `Entry ${i} ${line}`)).code, 0);
  }
  const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: w.directory }, { paseo: {} as PluginHandlerContext["paseo"] });
  assert.ok("dashboard" in result);
  const bytes = Buffer.byteLength(JSON.stringify({ output: result }), "utf8");
  assert.ok(bytes <= RUN_REPLY_BYTES, `the live reply is ${bytes} bytes, over the ${RUN_REPLY_BYTES} budget`);
  assert.ok(result.dashboard.activity.length < 30, "the oldest activity was left out instead of the reply being refused");
  assert.equal(result.dashboard.activity[0]!.text.startsWith("Entry 29 "), true, "the newest entry is still there");
  assert.equal(result.trimmed?.activity?.total, 30, "the reply says how much activity the run has");
  assert.equal(result.trimmed?.activity?.shown, result.dashboard.activity.length);
});

// #150 review, second round: with activity and history gone, one huge *current*
// field still filled the reply. Text is clamped as the last resort, and the reply
// says so, so no single string can make the panel unreachable.
// #150 review: the field that filled a reply had to come from somewhere. One
// absurd string is refused at write time, naming the field, while ordinary long
// prose (and every log written before this rule) still goes in.
test("a single absurdly long field is refused when it is written", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const refused = await w.run("activity", "add", "x".repeat(70_000));
  assert.notEqual(refused.code, 0);
  assert.match(refused.text, /may hold at most 64000/);
  assert.equal((await w.run("activity", "add", "y".repeat(60_000))).code, 0, "long prose still fits");
});

// #150 review, third round: a field the clamp's list missed (a stage, an answer,
// a recorded path) still filled the reply. The bound is now over the whole reply,
// so any one string or any long list is cut and marked.
test("any single huge field is clamped, whatever the field is", async (t) => {
  const huge = "s".repeat(1_100_000);
  const write = async (w: Awaited<ReturnType<typeof worktree>>, ...lines: object[]) => {
    await appendFile(join(w.store, "progress.jsonl"), lines.map((line) => JSON.stringify({ v: 1, ts: new Date().toISOString(), ...line })).join("\n") + "\n");
  };
  const cases: [string, object[]][] = [
    ["a ticket stage", [{ type: "ticket.add", id: "T01", title: "One", estimateMin: 30 }, { type: "ticket.update", id: "T01", stage: huge }]],
    [
      "an answer's own words",
      [
        { type: "question.ask", id: "Q1", title: "Pick", question: "Which?", options: [{ letter: "A", label: "One" }], recommend: "A" },
        { type: "question.answer", id: "Q1", choice: "A", words: huge },
      ],
    ],
    ["a deliverable's recorded path", [{ type: "deliverable.add", id: "D1", title: "Report", path: `reports/${huge}.md` }]],
    [
      "three hundred long tickets",
      Array.from({ length: 300 }, (_, index) => ({ type: "ticket.add", id: `T${String(index + 1).padStart(3, "0")}`, title: "t".repeat(3_000), estimateMin: 10 })),
    ],
    [
      // Within the write cap, under the per-string clamp, and still too much: only a
      // cap on how many items a reply carries can answer this one.
      "eight hundred medium tickets",
      Array.from({ length: 800 }, (_, index) => ({ type: "ticket.add", id: `T${String(index + 1).padStart(3, "0")}`, title: "t".repeat(2_000), estimateMin: 10 })),
    ],
  ];
  for (const [what, lines] of cases) {
    const w = await worktree(t);
    await w.run("start", "Run");
    await write(w, ...lines);
    const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: w.directory }, { paseo: {} as PluginHandlerContext["paseo"] });
    assert.ok("dashboard" in result);
    const bytes = Buffer.byteLength(JSON.stringify({ output: result }), "utf8");
    assert.ok(bytes <= RUN_REPLY_BYTES, `${what} made a ${bytes}-byte reply`);
    assert.ok(result.trimmed?.text || result.trimmed?.items || result.trimmed?.history, `${what} is marked as cut`);
  }
});

test("a reply over budget with nothing left to trim clamps the text and says so", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Long run");
  // Written straight into the log, as a log from before the write-time cap would
  // be: the reply still has to stay inside Orca's budget.
  const huge = "t".repeat(1_100_000);
  await appendFile(join(w.store, "progress.jsonl"), `${JSON.stringify({ v: 1, ts: new Date().toISOString(), type: "ticket.add", id: "T01", title: huge, estimateMin: 30 })}\n`);
  const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: w.directory }, { paseo: {} as PluginHandlerContext["paseo"] });
  assert.ok("dashboard" in result);
  const bytes = Buffer.byteLength(JSON.stringify({ output: result }), "utf8");
  assert.ok(bytes <= RUN_REPLY_BYTES, `the live reply is ${bytes} bytes, over the ${RUN_REPLY_BYTES} budget`);
  assert.equal(result.trimmed?.text, true, "the reply says a field was cut");
  assert.ok((result.dashboard.tickets[0]?.title.length ?? 0) < 2_100, "the title is clamped, not removed");
});

test("the handler reads the requested workspace directory without calling Paseo", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const paseo = new Proxy({} as object, {
    get() {
      throw new Error("must not call paseo");
    },
  });
  const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: w.directory }, { paseo });
  assert.ok("dashboard" in result);
  assert.equal(result.dashboard.run?.title, "Run");
});

test("a poll with the current version gets a short unchanged reply until the file changes", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const context = { paseo: {} as PluginHandlerContext["paseo"] };
  const input = { workspaceId: "ws-1", workspaceDirectory: w.directory };
  const first = await handleGetDashboard(input, context);
  assert.ok("dashboard" in first);
  assert.deepEqual(await handleGetDashboard({ ...input, since: first.version }, context), { unchanged: true, version: first.version });
  await w.run("ticket", "add", "Ticket 01: Next", "--estimate", "10");
  const second = await handleGetDashboard({ ...input, since: first.version }, context);
  assert.ok("dashboard" in second, "a change to the file sends the new dashboard");
  assert.equal(second.dashboard.tickets.length, 1);
  assert.notEqual(second.version, first.version);
});

test("the pill check returns only counts and run state", async (t) => {
  const w = await worktree(t);
  const context = { paseo: {} as PluginHandlerContext["paseo"] };
  const input = { workspaceId: "ws-1", workspaceDirectory: w.directory };
  assert.deepEqual(await handleGetAttention(input, context), { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: false });
  await w.run("start", "Run");
  await w.run("question", "ask", "Spacing", "Tighter?", "--option", "A=Yes | tighter", "--option", "B=No | as is", "--recommend", "A");
  assert.deepEqual(
    await handleGetAttention(input, context),
    { configured: true, questions: 1, stuck: 0, run: "ticketsLeft", panelOpened: false },
    "no tickets yet",
  );
  await w.run("ticket", "add", "Ticket 01", "--estimate", "10");
  await w.run("ticket", "add", "Ticket 02", "--estimate", "10");
  await w.run("ticket", "update", "T01", "--status", "done");
  assert.equal((await handleGetAttention(input, context)).run, "ticketsLeft", "a ticket still to do");
  await w.run("ticket", "update", "T02", "--status", "skipped");
  assert.deepEqual(
    await handleGetAttention(input, context),
    { configured: true, questions: 1, stuck: 0, run: "ticketsSettled", panelOpened: false },
    "every ticket done or skipped, finish not called",
  );
  await w.run("question", "answer", "Q1", "A");
  await w.run("finish", "Done");
  assert.equal((await handleGetAttention(input, context)).run, "closed", "finished");
});

test("unchanged dashboards are reused until exact stale and reporting boundaries, including clock rollback", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "Work", "--estimate", "20", "--status", "working");
  const first = (await w.dashboard(0)).dashboard;
  assert.strictEqual((await w.dashboard(14)).dashboard, first, "ordinary polls reuse the reduction");
  const stale = (await w.dashboard(15)).dashboard;
  assert.notStrictEqual(stale, first);
  assert.equal(stale.stale, true);
  assert.equal(first.stale, false, "cached snapshots are never mutated");
  assert.strictEqual((await w.dashboard(30)).dashboard, stale, "exactly at the 30 minute quiet window is still inside it");
  const quiet = (await readProgress(w.store, new Date(minutes(30).getTime() + 1))).dashboard;
  assert.equal(quiet.reporting.length, 1);
  assert.equal(quiet.reporting[0]!.ticketId, "T01");
  assert.deepEqual(quiet.stuck, [], "a quiet working ticket is not stuck");
  assert.strictEqual((await w.dashboard(60)).dashboard, quiet, "no further time changes remain");
  const rewound = (await w.dashboard(1)).dashboard;
  assert.equal(rewound.stale, false);
  assert.deepEqual(rewound.reporting, []);
});

test("each working ticket's reporting gap ends the cached dashboard", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "Short", "--estimate", "5", "--status", "working");
  await w.run("ticket", "add", "Long", "--estimate", "10", "--status", "working");
  const after = (minute: number) => readProgress(w.store, new Date(minutes(minute).getTime() + 1));
  const first = (await w.dashboard(0)).dashboard;
  assert.strictEqual((await w.dashboard(5)).dashboard, first);
  // Long gets a sign of life at minute 10, so its quiet window starts later (#230: a fixed 30 minutes).
  w.at(10);
  await w.run("ticket", "update", "T02", "--stage", "Build");
  const one = (await after(30)).dashboard;
  assert.deepEqual(
    one.reporting.map((gap) => gap.ticketId),
    ["T01"],
  );
  assert.strictEqual((await w.dashboard(35)).dashboard, one);
  const both = (await after(40)).dashboard;
  assert.deepEqual(
    both.reporting.map((gap) => gap.ticketId),
    ["T01", "T02"],
  );
});

test("rewriting or deleting the file invalidates the reduced dashboard", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run A");
  const first = (await w.dashboard()).dashboard;
  const path = join(w.store, "progress.jsonl");
  const text = await readFile(path, "utf8");
  await writeFile(path, text.replace("Run A", "Run B"));
  const changed = (await w.dashboard()).dashboard;
  assert.notStrictEqual(changed, first);
  assert.equal(changed.run?.title, "Run B");
  await rm(path);
  assert.equal((await w.dashboard()).configured, false);
  await writeFile(path, text);
  assert.equal((await w.dashboard()).dashboard.run?.title, "Run A");
});

test("opening the panel changes the response version without rebuilding the dashboard", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const context = { paseo: {} as PluginHandlerContext["paseo"] };
  const input = { workspaceId: "ws-1", workspaceDirectory: w.directory };
  const first = await handleGetDashboard(input, context);
  assert.ok("dashboard" in first);
  await markPanelOpened(w.store);
  const opened = await handleGetDashboard({ ...input, since: first.version }, context);
  assert.ok("dashboard" in opened);
  assert.strictEqual(opened.dashboard, first.dashboard);
  assert.equal(opened.panelOpened, true);
  assert.notEqual(opened.version, first.version);
  assert.deepEqual(await handleGetDashboard({ ...input, since: opened.version }, context), { unchanged: true, version: opened.version });
});

test("the command runs as a script and stamps the real time", async (t) => {
  const w = await worktree(t);
  const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
  const before = Date.now();
  const { stdout } = await promisify(execFile)(process.execPath, [cli, "start", "Real clock"], { cwd: w.directory });
  assert.equal(stdout.trim(), `Started run: Real clock\n${WORK_AROUND_LINE}`);
  const updatedAt = Date.parse((await w.dashboard()).dashboard.updatedAt ?? "");
  assert.ok(updatedAt >= before - 1000 && updatedAt <= Date.now() + 1000);
});

test("each event records the Orca agent that wrote it, from FISHBONE_PROGRESS_AGENT_ID, else ORCA_AGENT_SESSION_ID", async (t) => {
  const w = await worktree(t);
  const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
  const run = (env: NodeJS.ProcessEnv, ...argv: string[]) => promisify(execFile)(process.execPath, [cli, ...argv], { cwd: w.directory, env });
  const { FISHBONE_PROGRESS_AGENT_ID: _, ORCA_AGENT_SESSION_ID: __, ...outside } = process.env;
  await run({ ...outside, FISHBONE_PROGRESS_AGENT_ID: "agent-a", ORCA_AGENT_SESSION_ID: "session-a" }, "start", "Run");
  await run({ ...outside, ORCA_AGENT_SESSION_ID: "session-b" }, "ticker", "set", "From a session");
  await run(outside, "ticker", "set", "From a terminal");
  const lines = (await readFile(join(w.store, "progress.jsonl"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    lines.map((line) => line.by),
    ["agent-a", "session-b", undefined],
  );
});

test("the command reads the subagent's workspace from PROGRESS_AGENT_CWD, the name Orca accepts (#162)", async (t) => {
  const w = await worktree(t);
  const inWorkspace = await checkout(w.directory, ".claude", "worktrees", "agent-10");
  const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
  const { PROGRESS_AGENT_CWD: __, ...env } = process.env;
  await promisify(execFile)(process.execPath, [cli, "start", "From a plain-named subagent"], { cwd: inWorkspace, env: { ...env, PROGRESS_AGENT_CWD: w.directory } });
  assert.equal((await w.dashboard()).dashboard.run?.title, "From a plain-named subagent");
});

test("a subagent's claim records its own checkout, not the coordinator's workspace path (#163)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const subagent = await checkout(w.directory, ".claude", "worktrees", "agent-9");
  // The subagent inherits the coordinator's Orca environment: its workspace id
  // and path, and the session the coordinator's CLI reports. Its own checkout
  // is where it works, so that is the path the claim records.
  await runCli(["ticket", "claim", "T01"], {
    cwd: subagent,
    out: () => {},
    agentId: "coord",
    agentCwd: w.directory,
    workspace: { id: "identity:wt2:local:main", path: w.directory },
    agentShow: async () => ({ workspaceId: "identity:wt2:local:main", path: w.directory, agentKind: "claude" }),
  });
  const owner = (await w.dashboard()).dashboard.tickets[0]!.owner;
  assert.equal(owner?.path, subagent, "the ticket row can name the subagent's own checkout");
  assert.equal(owner?.workspaceId, "identity:wt2:local:main", "its agent's Orca workspace is still the coordinator's");
});

test("an agent hears about tickets another session added, once, on its next command", async (t) => {
  const w = await worktree(t);
  await w.runAs("a", "start", "Run");
  await w.runAs("a", "ticket", "add", "Ticket 01: Mine", "--estimate", "30");
  assert.doesNotMatch((await w.runAs("a", "ticket", "update", "T01", "--status", "working")).text, /Another session/, "its own tickets are not news");

  await w.runAs("b", "ticket", "add", "Ticket 02: Theirs", "--estimate", "20");
  await w.run("ticket", "add", "Ticket 03: From a terminal", "--estimate", "20");
  await w.runAs("b", "ticket", "add", "Ticket 04: Already done", "--estimate", "20", "--status", "done");
  await w.runAs("b", "ticket", "add", "Ticket 05: Removed again", "--estimate", "20");
  await w.runAs("b", "ticket", "remove", "T05");

  const shown = await w.runAs("a", "show");
  assert.match(
    shown.text,
    /Another session added 2 tasks since your last update:\n  T02  Theirs\n  T03  From a terminal\nThey are part of this run: work them in order after your current task\.$/,
  );
  const told = await w.runAs("a", "ticker", "set", "Building");
  assert.equal(
    told.text,
    "Ticker: Building\n\nAnother session added 2 tasks since your last update:\n  T02  Theirs\n  T03  From a terminal\nThey are part of this run: work them in order after your current task.",
  );
  assert.equal((await w.runAs("a", "ticker", "set", "Still building")).text, "Ticker: Still building", "each alert shows once");

  await w.runAs("b", "ticket", "add", "Ticket 06: One more", "--estimate", "20");
  assert.match(
    (await w.runAs("a", "ticket", "update", "T01", "--stage", "Review")).text,
    /added a task since your last update:\n  T06  One more\nIt is part of this run: work it in order after your current task\.$/,
  );
});

test("an agent new to the run, a command outside Paseo, and a new run hear nothing", async (t) => {
  const w = await worktree(t);
  await w.runAs("a", "start", "Run", "--item-label", "Step");
  await w.runAs("a", "ticket", "add", "First", "--estimate", "30");
  assert.doesNotMatch((await w.runAs("b", "ticker", "set", "Joining")).text, /Another session/, "b reads show first");
  assert.doesNotMatch((await w.runAs("b", "show")).text, /Another session/);
  await w.runAs("b", "ticket", "add", "Second", "--estimate", "30");
  assert.doesNotMatch((await w.run("ticker", "set", "From a terminal")).text, /Another session/);
  assert.doesNotMatch((await w.runAs("a", "start", "Next run", "--item-label", "Step", "--replace")).text, /Another session/);
  await w.runAs("b", "ticket", "add", "Third", "--estimate", "30");
  assert.match(
    (await w.runAs("a", "ticker", "set", "Back")).text,
    /Another session added a task since your last update:\n  T01  Third\nIt is part of this run: work it in order after your current task\.$/,
  );
});

test("a ticket links to where it's written up: a file in the worktree or a link, changed or cleared later", async (t) => {
  const w = await worktree(t);
  await mkdir(join(w.directory, "specs"));
  await writeFile(join(w.directory, "specs", "01-login.md"), "# Login\n");
  await w.run("start", "Run");
  assert.equal(
    (await w.run("ticket", "add", "Ticket 01: Login", "--estimate", "30", "--source", "specs/01-login.md")).text,
    "Added T01: Login (2 points). Note: --estimate is the old way; sized 2 points (from 30m), source specs/01-login.md",
  );
  await w.run("ticket", "add", "Ticket 02: Reset", "--estimate", "20", "--source", "https://linear.app/acme/issue/ENG-12=ENG-12");
  await w.run("ticket", "add", "Ticket 03: No write-up", "--estimate", "20");
  let { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.tickets.map((ticket) => ticket.source),
    [{ path: "specs/01-login.md" }, { url: "https://linear.app/acme/issue/ENG-12", label: "ENG-12" }, undefined],
  );
  assert.deepEqual(findAttachment(dashboard, "T01.source"), { ref: "T01.source", title: "01-login.md", path: "specs/01-login.md", url: undefined });
  assert.equal(findAttachment(dashboard, "T03.source"), null);
  assert.match(
    (await w.run("show")).text,
    /T01 .*Login\n      Source: specs\/01-login.md\n.*T02 .*\n      Source: https:\/\/linear.app\/acme\/issue\/ENG-12 \(ENG-12\)\n.*T03 .*No write-up(\n|$)/,
  );

  assert.deepEqual(await previewDeliverable(w.directory, "T01.source"), { kind: "markdown", markdown: "# Login\n", bytes: 8, truncated: false, path: await realpath(join(w.directory, "specs/01-login.md")) });

  assert.equal((await w.run("ticket", "update", "T03", "--source", "specs/01-login.md=Shared spec")).text, "Updated T03: source specs/01-login.md");
  await w.run("ticket", "update", "T02", "--source", "");
  ({ dashboard } = await w.dashboard());
  assert.deepEqual(
    dashboard.tickets.map((ticket) => ticket.source),
    [{ path: "specs/01-login.md" }, undefined, { path: "specs/01-login.md", label: "Shared spec" }],
  );
});

test("Progress's own Markdown reads as headings, paragraphs, list items and code", () => {
  const blocks = parseBlocks(
    [
      "# Ticket 01: Login",
      "",
      "Let people sign in with **email** and a [magic link](https://x.y).",
      "It wraps onto",
      "two lines.",
      "",
      "## Acceptance",
      "- [ ] Sends the `link`",
      "  within a minute",
      "  1. Nested _step_",
      "---",
      "```",
      "npm test",
      "```",
    ].join("\n"),
  );
  assert.deepEqual(blocks, [
    { kind: "heading", level: 1, spans: [{ text: "Ticket 01: Login" }] },
    {
      kind: "paragraph",
      spans: [{ text: "Let people sign in with " }, { text: "email", strong: true }, { text: " and a magic link. It wraps onto two lines." }],
    },
    { kind: "heading", level: 2, spans: [{ text: "Acceptance" }] },
    { kind: "item", marker: "☐", depth: 0, spans: [{ text: "Sends the " }, { text: "link", code: true }, { text: " within a minute" }] },
    { kind: "item", marker: "1.", depth: 1, spans: [{ text: "Nested step" }] },
    { kind: "code", text: "npm test" },
  ]);
});

test("a code block inside a list item drops the item's indentation", () => {
  assert.deepEqual(parseBlocks(["- Run it:", "  ```sh", "  npm test \\", "      --watch", " x", "  ```"].join("\n")), [
    { kind: "item", marker: "•", depth: 0, spans: [{ text: "Run it:" }] },
    { kind: "code", text: "npm test \\\n    --watch\nx" },
  ]);
});

// #74: the ticket's owner is the session that claimed it, so a coordinator's
// bookkeeping no longer overwrites the worker with its own session.
test("a claim records the session, its workspace and its worktree, and nobody else's updates move it", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "Ticket 01: Auth", "--estimate", "30", "--status", "working", "--stage", "Build");
  const claimed = await w.runWith(
    { agentId: "pi-1", workspace: { id: "w-2", path: "/repo/worktrees/ticket-search-filters" } },
    "ticket",
    "claim",
    "T01",
  );
  assert.equal(claimed.code, 0, claimed.text);
  assert.match(claimed.text, /^Claimed T01/, "the command says what it recorded");
  // The coordinator keeps working the ticket's bookkeeping: status, stage, note.
  await w.runAs("coord", "ticket", "update", "T01", "--status", "working", "--stage", "Verify", "--note", "Checking it");
  await w.runAs("coord", "activity", "add", "Started the review", "--ticket", "T01");
  const { dashboard } = await w.dashboard();
  const ticket = dashboard.tickets[0]!;
  assert.deepEqual(ticket.owner, {
    agentId: "pi-1",
    workspaceId: "w-2",
    path: "/repo/worktrees/ticket-search-filters",
    claimed: true,
  });
  assert.equal(ticket.agentId, "coord", "whoever last wrote the ticket is still recorded apart from its owner");
  assert.equal(dashboard.issues.length, 0);
});

// #89 extra: a worker that claims a ticket is working it now, so the panel's
// working count matches the workers, without a second command.
test("a claim also starts the ticket it names, and leaves a blocked or working one as it is", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "Ticket 01: Auth", "--estimate", "30");
  await w.runAs("coord", "ticket", "add", "Ticket 02: Wait", "--estimate", "10");
  await w.runAs("coord", "ticket", "add", "Ticket 03: Blocked", "--estimate", "10");
  await w.runAs("coord", "ticket", "update", "T02", "--waits-for", "T01");
  await w.runAs("coord", "ticket", "update", "T03", "--status", "blocked");
  const claimed = await w.runAs("pi-1", "ticket", "claim", "T01");
  assert.equal(claimed.code, 0, claimed.text);
  assert.match(claimed.text, /^Claimed T01.*working/, "the command says what it recorded");
  let { dashboard } = await w.dashboard();
  assert.equal(dashboard.tickets[0]!.status, "working", "the claim starts the ticket");
  assert.deepEqual(dashboard.tickets[0]!.owner, { agentId: "pi-1", workspaceId: undefined, path: w.directory, claimed: true });
  // A ticket waiting for another one is still the claimer's to start.
  const waiting = await w.runAs("pi-1", "ticket", "claim", "T02");
  assert.equal(waiting.code, 0, waiting.text);
  ({ dashboard } = await w.dashboard());
  assert.equal(dashboard.tickets[1]!.status, "working");
  assert.equal(dashboard.tickets[1]!.waitsFor, "T01", "waiting for another ticket is not unstarted");
  // A blocked ticket stays blocked: the claim names the owner and changes nothing else.
  const blocked = await w.runAs("pi-1", "ticket", "claim", "T03");
  assert.equal(blocked.code, 0, blocked.text);
  assert.match(blocked.text, /blocked/);
  ({ dashboard } = await w.dashboard());
  assert.equal(dashboard.tickets[2]!.status, "blocked", "a blocked ticket is not started by a claim");
  assert.equal(dashboard.tickets[2]!.owner?.agentId, "pi-1");
  // An already working ticket keeps its status, and the new owner.
  const again = await w.runAs("pi-2", "ticket", "claim", "T01");
  assert.equal(again.code, 0, again.text);
  ({ dashboard } = await w.dashboard());
  assert.equal(dashboard.tickets[0]!.status, "working");
  assert.equal(dashboard.tickets[0]!.owner?.agentId, "pi-2");
  assert.equal(dashboard.issues.length, 0);
  // The command's own help says so.
  const help: string[] = [];
  assert.equal(await runCli(["ticket", "claim", "--help"], { cwd: w.directory, out: (line) => help.push(line) }), 0);
  assert.match(help.join("\n"), /sets? (?:it|the ticket) (?:to )?working|starts? (?:it|the ticket)/i, "the help promises the start");
});

test("without a claim the last session that set the ticket working owns it", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "Ticket 01: Auth", "--estimate", "30");
  await w.runAs("pi-1", "ticket", "update", "T01", "--status", "working", "--stage", "Build");
  // Later notes and stages by anyone, including a coordinator, leave the owner alone.
  await w.runAs("coord", "ticket", "update", "T01", "--note", "Dispatched");
  assert.deepEqual((await w.dashboard()).dashboard.tickets[0]!.owner, { agentId: "pi-1", claimed: false });
  // A ticket nobody ever set working has no owner to name.
  await w.run("ticket", "add", "Ticket 02: Later", "--estimate", "10");
  assert.equal((await w.dashboard()).dashboard.tickets[1]!.owner, undefined);
});

test("the owner goes when the ticket is done or skipped, and a claim needs a session and an open ticket", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10", "--status", "working");
  await w.runAs("coord", "ticket", "add", "Two", "--estimate", "10", "--status", "working");
  await w.runAs("pi-1", "ticket", "claim", "T01");
  await w.runAs("pi-1", "ticket", "claim", "T02");
  await w.runAs("pi-1", "ticket", "update", "T01", "--status", "done");
  await w.run("ticket", "update", "T02", "--status", "skipped");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.tickets.map((ticket) => ticket.owner),
    [undefined, undefined],
    "a finished ticket shows no owner",
  );
  const unclaimed = await w.run("ticket", "add", "Three", "--estimate", "10", "--status", "working");
  assert.match(unclaimed.text, /^Added T03/, "sanity: adding still works");
  const outside = await w.run("ticket", "claim", "T03");
  assert.equal(outside.code, 1);
  assert.match(outside.text, /needs an Orca agent session/i, "a claim outside an Orca session has no owner to record");
  assert.match(outside.text, /FISHBONE_PROGRESS_AGENT_ID/, "the refusal names the variable that fixes it");
  assert.match(outside.text, /orca agent list/i, "the refusal says where the id comes from");
  // A skipped ticket is not work to pick up again.
  const skipped = await w.runAs("pi-1", "ticket", "claim", "T02");
  assert.equal(skipped.code, 1);
  assert.match(skipped.text, /T02 is skipped/);
});

// Owner report: a review sent work back to a builder whose ticket was already done, so
// the panel showed no agent at all while it worked. Claiming a done ticket reopens it:
// working again, at the stage given (Fixes when none), owned by the claimant.
test("claiming a done ticket reopens it as working, at Fixes or the stage given", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "Build F2", "--estimate", "60");
  await w.runAs("coord", "ticket", "add", "Build F3", "--estimate", "60");
  await w.runAs("pi-1", "ticket", "claim", "T01");
  await w.runAs("coord", "ticket", "update", "T01", "--status", "done");
  const reopened = await w.runAs("pi-1", "ticket", "claim", "T01");
  assert.equal(reopened.code, 0, reopened.text);
  assert.match(reopened.text, /reopened/i, "the message says the ticket was reopened");
  let { dashboard } = await w.dashboard();
  const one = dashboard.tickets.find((ticket) => ticket.id === "T01")!;
  assert.equal(one.status, "working");
  assert.equal(one.stage, "Fixes", "a reopened ticket is at Fixes unless told otherwise");
  assert.equal(one.owner?.agentId, "pi-1", "and the claimant owns it again");
  await w.runAs("pi-1", "ticket", "claim", "T02");
  await w.runAs("coord", "ticket", "update", "T02", "--status", "done");
  await w.runAs("pi-1", "ticket", "claim", "T02", "--stage", "Review fixes");
  ({ dashboard } = await w.dashboard());
  assert.equal(dashboard.tickets.find((ticket) => ticket.id === "T02")!.stage, "Review fixes", "--stage names the reopened stage");
  // The fixes are counted as a second working span, and closing it again works.
  await w.runAs("coord", "ticket", "update", "T01", "--status", "done");
  ({ dashboard } = await w.dashboard());
  const twice = dashboard.tickets.find((ticket) => ticket.id === "T01")!;
  assert.equal(twice.status, "done");
  assert.ok(twice.history.some((step, index) => step.status === "working" && twice.history.slice(0, index).some((before) => before.status === "done")), "the history keeps the done → working reopen");
  // An empty --stage falls back to Fixes.
  await w.runAs("pi-1", "ticket", "claim", "T01", "--stage", " ");
  ({ dashboard } = await w.dashboard());
  assert.equal(dashboard.tickets.find((ticket) => ticket.id === "T01")!.stage, "Fixes");
});

// Review of the reopen change: a reviewer claims a done ticket with --stage Review, and
// --stage also moves an open ticket, so a second claim at Fixes is never dropped.
test("a claim's --stage sets the stage of an open ticket too", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "Build F2", "--estimate", "60");
  await w.runAs("pi-1", "ticket", "claim", "T01");
  await w.runAs("pi-1", "ticket", "update", "T01", "--stage", "Verify");
  await w.runAs("pi-1", "ticket", "update", "T01", "--status", "done");
  await w.runAs("rev-1", "ticket", "claim", "T01", "--stage", "Review");
  let { dashboard } = await w.dashboard();
  let one = dashboard.tickets.find((ticket) => ticket.id === "T01")!;
  assert.equal(one.stage, "Review", "the reviewer's claim shows the review, not Fixes");
  assert.equal(one.owner?.agentId, "rev-1");
  await w.runAs("pi-1", "ticket", "claim", "T01", "--stage", "Fixes");
  ({ dashboard } = await w.dashboard());
  one = dashboard.tickets.find((ticket) => ticket.id === "T01")!;
  assert.equal(one.status, "working");
  assert.equal(one.stage, "Fixes", "a claim of a working ticket with --stage moves its stage");
  assert.equal(one.owner?.agentId, "pi-1");
});

// #168: a terminal agent is started with its terminal handle but no session id,
// so a claim it makes must record the handle, and keep the claim against other
// sessions' notes the way a session's claim is kept (the same as #155 for asks).
test("a terminal agent with no session id claims its ticket by the terminal handle (#168)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  await w.runAs("coord", "ticket", "add", "Two", "--estimate", "10");
  const claimed = await w.runWith({ terminalHandle: "term_abc123" }, "ticket", "claim", "T01");
  assert.equal(claimed.code, 0, claimed.text);
  assert.match(claimed.text, /^Claimed T01: this session is working on it, and it is now working/);
  const { dashboard } = await w.dashboard();
  const one = dashboard.tickets[0]!;
  const two = dashboard.tickets[1]!;
  assert.equal(one.status, "working", "a claim starts a ticket that hasn't started, as a session's does");
  assert.equal(one.owner?.terminalId, "term_abc123", "the owner records the terminal handle");
  assert.equal(one.owner?.agentId, undefined, "there is no session id, and none is invented");
  assert.equal(one.owner?.claimed, true);
  assert.equal(two.owner, undefined, "only the ticket claimed is owned");

  // Another session's notes, stages and status changes never move a terminal claim.
  await w.runAs("pi-2", "ticket", "update", "T01", "--status", "working", "--stage", "Verify");
  await w.runAs("pi-2", "ticket", "update", "T01", "--note", "Dispatched again");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.terminalId, "term_abc123", "the claim stands");

  // A terminal agent that claims again stays the owner, and the same terminal's claim is what a reader sees.
  await w.runWith({ terminalHandle: "term_abc123" }, "ticket", "claim", "T01");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.terminalId, "term_abc123");
});

test("a claim with a session id keeps recording that session, not the terminal (#168)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  await w.runWith({ agentId: "pi-1", terminalHandle: "term_abc123" }, "ticket", "claim", "T01");
  const owner = (await w.dashboard()).dashboard.tickets[0]!.owner;
  assert.equal(owner?.agentId, "pi-1");
  assert.equal(owner?.terminalId, undefined, "a session's claim is unchanged by the terminal it ran in");
});

test("a claim outside Orca records the worktree it was run in, and an old log without claims still loads", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10", "--status", "working");
  // A session with no Orca workspace: the worktree the command resolved is the honest answer.
  await w.runWith({ agentId: "pi-1" }, "ticket", "claim", "T01");
  const claimed = (await w.dashboard()).dashboard.tickets[0]!;
  assert.equal(claimed.owner?.workspaceId, undefined);
  assert.equal(claimed.owner?.path, w.directory, "the worktree the command resolved");
  // A log from before #74 has no claim line, and still reads as it did.
  const log = join(w.store, "progress.jsonl");
  const kept = (await readFile(log, "utf8"))
    .split("\n")
    .filter((line) => !line.includes('"ticket.claim"'))
    .join("\n");
  await writeFile(log, kept);
  const old = await w.dashboard();
  assert.equal(old.dashboard.issues.length, 0, "nothing to complain about");
  assert.deepEqual(old.dashboard.tickets[0]!.owner, { agentId: "coord", claimed: false }, "the fallback still names the session that set it working");
});

// The live shape of `orca agent show <orca session id> --json` (#96): a worktree
// id of `<setup>::<path>`, or a folder's plain id, and the agent kind.
test("Orca's agent show answer becomes the claim's workspace, path and kind (#96)", () => {
  assert.deepEqual(placementOf({ ok: true, result: { places: [{ worktreeId: "90c76102::/Users/x/owner-match", agent: "pi", hostId: "local" }] } }), {
    workspaceId: "90c76102::/Users/x/owner-match",
    path: "/Users/x/owner-match",
    agentKind: "pi",
  });
  // A folder names no path in its id; the workspace list has it.
  assert.deepEqual(placementOf({ result: { places: [{ worktreeId: "folder:abc", agent: "codex", hostId: "local" }] } }), {
    workspaceId: "folder:abc",
    path: undefined,
    agentKind: "codex",
  });
  // A session resumed on two hosts: this computer's place is the one a Progress
  // workspace runs on.
  assert.equal(
    placementOf({
      result: {
        places: [
          { worktreeId: "remote::/srv/r", agent: "pi", hostId: "ssh:box" },
          { worktreeId: "90c76102::/Users/x/wt", agent: "pi", hostId: "local" },
        ],
      },
    })?.workspaceId,
    "90c76102::/Users/x/wt",
  );
  // A session only on another host names a workspace this plugin can't read, so
  // it is no answer at all (#96 F4).
  assert.equal(placementOf({ result: { places: [{ worktreeId: "remote::/srv/r", agent: "pi", hostId: "ssh:box" }] } }), null);
  // Nothing usable is no answer, and an empty field is left out, not recorded
  // (the claim's schema refuses an empty string).
  assert.equal(placementOf({}), null);
  assert.equal(placementOf({ result: { places: [] } }), null);
  assert.deepEqual(placementOf({ result: { places: [{ worktreeId: "", agent: "", hostId: "local" }] } }), {
    workspaceId: undefined,
    path: undefined,
    agentKind: undefined,
  });
});

// #96: Orca's plugin API reports an agent by its own native session id, never the
// Orca session id a ticket records, so a claim has to say where it runs and which
// kind it is. One bounded `orca agent show` answers that, silently.
test("a claim records the workspace and kind Orca knows for the session, so its live agent can be found (#96)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "Ticket 01: Auth", "--estimate", "30");
  const asked: string[] = [];
  const claimed = await w.runWith(
    {
      agentId: "51c9abe0-orca",
      // What `orca agent show <orca id> --json` says: the worktree id agents.list
      // takes, the path it encodes, and the agent kind.
      agentShow: async (sessionId: string) => {
        asked.push(sessionId);
        return { workspaceId: "w-pi-ticket::/repo/worktrees/pi-ticket", path: "/repo/worktrees/pi-ticket", agentKind: "pi" };
      },
    },
    "ticket",
    "claim",
    "T01",
  );
  assert.equal(claimed.code, 0, claimed.text);
  assert.deepEqual(asked, ["51c9abe0-orca"], "the session is looked up once, by Orca's session id");
  assert.equal(claimed.text, "Claimed T01: this session is working on it, and it is now working", "the lookup says nothing in the output");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(dashboard.tickets[0]!.owner, {
    agentId: "51c9abe0-orca",
    workspaceId: "w-pi-ticket::/repo/worktrees/pi-ticket",
    path: "/repo/worktrees/pi-ticket",
    agentKind: "pi",
    claimed: true,
  });
  // A claim recorded before this fix has no workspace or kind, and this one does.
  assert.equal(dashboard.issues.length, 0);
});

test("a claim still works when Orca can't say where the session is, recording what it recorded before (#96)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  for (const agentShow of [async () => null, async () => { throw new Error("no CLI"); }]) {
    const claimed = await w.runWith({ agentId: "51c9abe0-orca", agentShow }, "ticket", "claim", "T01");
    assert.equal(claimed.code, 0, "a failed lookup never fails the claim");
    assert.match(claimed.text, /^Claimed T01/);
    const owner = (await w.dashboard()).dashboard.tickets[0]!.owner;
    assert.equal(owner?.workspaceId, undefined, "nothing invented");
    assert.equal(owner?.path, w.directory, "the worktree the command resolved");
    assert.equal(owner?.agentKind, undefined, "no kind is guessed");
  }
});

// #279: Orca can answer its CLI a moment after a worker starts, so the first
// claim can race the launch. The lookup is retried; the test's clock is fake, so
// the pauses cost nothing and the budget is checked against the fake time.
function lookupClock() {
  let now = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    spend: (ms: number) => void (now += ms),
    seam: {
      monotonicMs: () => now,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        now += ms;
      },
    },
    elapsed: () => now,
  };
}

test("a claim whose first lookups find nothing still records the full owner, after short retries (#279)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  let calls = 0;
  const claimed = await w.runWith(
    {
      agentId: "51c9abe0-race",
      ...clock.seam,
      agentShow: async () => {
        calls += 1;
        return calls < 3 ? null : { workspaceId: "w-claude::/repo/worktrees/claude", path: "/repo/worktrees/claude", agentKind: "claude" };
      },
    },
    "ticket",
    "claim",
    "T01",
  );
  assert.equal(claimed.code, 0, claimed.text);
  assert.equal(calls, 3, "the lookup is tried again until it answers");
  assert.equal(clock.sleeps.length, 2, "one pause before each retry");
  for (const pause of clock.sleeps) assert.ok(pause >= 500 && pause <= 800, `a pause of ${pause} ms is between 500 and 800`);
  const owner = (await w.dashboard()).dashboard.tickets[0]!.owner;
  assert.equal(owner?.workspaceId, "w-claude::/repo/worktrees/claude", "the workspace the lookup found");
  assert.equal(owner?.agentKind, "claude", "the kind the lookup found");
  assert.equal(owner?.path, "/repo/worktrees/claude", "the path the lookup found");
});

test("a lookup that never answers gives up after its retries and records the path-only claim (#279)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  let calls = 0;
  const claimed = await w.runWith({ agentId: "51c9abe0-gone", ...clock.seam, agentShow: async () => (calls += 1, null) }, "ticket", "claim", "T01");
  assert.equal(claimed.code, 0, "a lookup that never answers never fails the claim");
  assert.equal(calls, 4, "the first lookup and three retries");
  assert.deepEqual(clock.sleeps.length, 3);
  assert.ok(clock.elapsed() <= AGENT_SHOW_BUDGET_MS, `the retries took ${clock.elapsed()} ms, over the ${AGENT_SHOW_BUDGET_MS} ms budget`);
  const owner = (await w.dashboard()).dashboard.tickets[0]!.owner;
  assert.equal(owner?.workspaceId, undefined, "nothing invented");
  assert.equal(owner?.agentKind, undefined, "no kind is guessed");
  assert.equal(owner?.path, w.directory, "the path-only claim, as before");
});

test("a lookup that hangs for its whole timeout gets two tries, within the budget (#279, #285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  let calls = 0;
  // Each lookup takes its full timeout before the CLI's timeout gives up on it.
  const claimed = await w.runWith(
    {
      agentId: "51c9abe0-hang",
      ...clock.seam,
      agentShow: async () => {
        calls += 1;
        clock.spend(AGENT_SHOW_TIMEOUT_MS);
        return null;
      },
    },
    "ticket",
    "claim",
    "T01",
  );
  assert.equal(claimed.code, 0);
  // Timeout + pause + timeout = 16.5 s fits the 17 s budget; a third would end at 25.15 s.
  assert.equal(calls, 2, `a hung lookup is tried twice (made ${calls} calls)`);
  assert.deepEqual(clock.sleeps, [500]);
  assert.equal(clock.elapsed(), 2 * AGENT_SHOW_TIMEOUT_MS + 500, "the claim ends at 16.5 s");
  assert.ok(clock.elapsed() <= AGENT_SHOW_BUDGET_MS, `the hung lookups took ${clock.elapsed()} ms, over the ${AGENT_SHOW_BUDGET_MS} ms budget`);
});

// #279 review: a lookup that answers in about 0.4 s, the measured norm, and never
// finds the owner. With the #285 budget all four lookups fit: 0.4 s each, the
// pauses 0.5, 0.65 and 0.8 s, which ends at 3.55 s.
test("a lookup that answers in 0.4 s and never finds the owner gets four lookups in 3.55 s (#279, #285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  let calls = 0;
  const claimed = await w.runWith(
    {
      agentId: "51c9abe0-quick",
      ...clock.seam,
      agentShow: async () => {
        calls += 1;
        clock.spend(400);
        return null;
      },
    },
    "ticket",
    "claim",
    "T01",
  );
  assert.equal(claimed.code, 0);
  assert.equal(calls, 4);
  assert.deepEqual(clock.sleeps, [500, 650, 800]);
  assert.equal(clock.elapsed(), 3_550);
});

// #285: Orca took 1.1 to 3.5 s to answer `orca agent show` on a busy machine, so a
// claim whose lookup answers after 3 s must still record the owner. The fake models
// the CLI's own timeout: a lookup slower than the limit answers nothing, as the real
// call does.
test("a claim whose lookup answers after 3 s records its full owner (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  const previous = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = "busy-native";
  t.after(() => {
    if (previous === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = previous;
  });
  const latency = 3_000;
  const claimed = await w.runWith(
    {
      agentId: "51c9abe0-busy",
      ...clock.seam,
      agentShow: async () => {
        if (latency >= AGENT_SHOW_TIMEOUT_MS) {
          clock.spend(AGENT_SHOW_TIMEOUT_MS);
          return null;
        }
        clock.spend(latency);
        return { workspaceId: "w-claude::/repo/worktrees/claude", path: "/repo/worktrees/claude", agentKind: "claude" };
      },
    },
    "ticket",
    "claim",
    "T01",
  );
  assert.equal(claimed.code, 0, claimed.text);
  const owner = (await w.dashboard()).dashboard.tickets[0]!.owner;
  assert.deepEqual(
    { workspaceId: owner?.workspaceId, path: owner?.path, agentKind: owner?.agentKind, nativeAgentId: owner?.nativeAgentId },
    { workspaceId: "w-claude::/repo/worktrees/claude", path: "/repo/worktrees/claude", agentKind: "claude", nativeAgentId: "busy-native" },
  );
});

// #285: a claim made while Orca was too slow records no agent. The same session's
// next command repairs it with one lookup, and fills only the owner fields.
test("a claim recorded without its agent is repaired by the session's next command (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  const previous = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = "repair-native";
  t.after(() => {
    if (previous === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = previous;
  });
  const late = await w.runWith({ agentId: "51c9abe0-late", ...clock.seam, agentShow: async () => null }, "ticket", "claim", "T01");
  assert.equal(late.code, 0);
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.agentKind, undefined, "the claim has no agent yet");
  const asked: string[] = [];
  const update = await w.runWith(
    {
      agentId: "51c9abe0-late",
      ...clock.seam,
      agentShow: async (sessionId: string) => (asked.push(sessionId), { workspaceId: "w-one", path: "/repo/worktrees/one", agentKind: "claude" }),
    },
    "ticket",
    "update",
    "T01",
    "--stage",
    "Build",
  );
  assert.equal(update.code, 0, update.text);
  assert.deepEqual(asked, ["51c9abe0-late"], "one lookup, for the session's own claim");
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.tickets[0]!.stage, "Build", "the command's own change is recorded");
  // The claim already recorded its path (the worktree the command ran in), so the
  // repair keeps it and fills the three fields the claim lacked.
  assert.deepEqual(
    { workspaceId: dashboard.tickets[0]!.owner?.workspaceId, path: dashboard.tickets[0]!.owner?.path, agentKind: dashboard.tickets[0]!.owner?.agentKind, nativeAgentId: dashboard.tickets[0]!.owner?.nativeAgentId },
    { workspaceId: "w-one", path: w.directory, agentKind: "claude", nativeAgentId: "repair-native" },
  );
});

// #285: the repair fills owner fields only. Status, stage, time and history stay as
// they were on a blocked, a working, a done and a reopened ticket.
test("an owner repair moves no status, stage or time on any ticket (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  for (const title of ["Working", "Blocked", "Done"]) await w.runAs("coord", "ticket", "add", title, "--estimate", "10");
  const late = { agentId: "51c9abe0-late", monotonicMs: () => 0, sleep: async () => {}, agentShow: async () => null };
  await w.runWith(late, "ticket", "claim", "T01");
  await w.runWith(late, "ticket", "claim", "T02");
  await w.runWith(late, "ticket", "update", "T02", "--status", "blocked");
  await w.runWith(late, "ticket", "claim", "T03");
  await w.runWith(late, "ticket", "update", "T03", "--status", "done");
  await w.runWith(late, "ticket", "claim", "T03", "--stage", "Fixes");
  const before = (await w.dashboard()).dashboard.tickets;
  const owners = before.map((ticket) => ticket.owner);
  assert.ok(owners.every((owner) => owner?.agentKind === undefined), "every claim lacks an agent");
  assert.equal(before[2]!.status, "working", "the reopened ticket is working");
  const at = new Date(T0 + 90 * 60_000).toISOString();
  const lines = ["T01", "T02", "T03"].map((id) =>
    JSON.stringify({ v: 1, ts: at, by: "51c9abe0-late", type: "ticket.owner", id, workspaceId: "w-repair", path: "/repo/worktrees/repair", agentKind: "claude", nativeAgentId: "late-native" }),
  );
  await appendFile(join(w.store, "progress.jsonl"), `${lines.join("\n")}\n`);
  const after = (await w.dashboard()).dashboard;
  assert.deepEqual(after.issues, [], "the owner lines are valid");
  const withoutOwner = (tickets: Ticket[]) => tickets.map(({ owner, ...rest }) => rest);
  assert.deepEqual(withoutOwner(after.tickets), withoutOwner(before), "nothing but the owner moved");
  assert.deepEqual(
    after.tickets.map((ticket) => ticket.owner?.agentKind),
    ["claude", "claude", "claude"],
    "each owner gained its agent",
  );
});

// #285: a repair never replaces a field the claim already has.
test("an owner repair fills only the fields its claim lacks (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "Full", "--estimate", "10");
  await w.runWith({ agentId: "51c9abe0-full", agentShow: async () => ({ workspaceId: "w-full", path: "/repo/worktrees/full", agentKind: "pi" }) }, "ticket", "claim", "T01");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: new Date(T0 + 60_000).toISOString(), by: "51c9abe0-full", type: "ticket.owner", id: "T01", workspaceId: "w-other", agentKind: "claude", nativeAgentId: "n-claude" })}\n`,
  );
  const owner = (await w.dashboard()).dashboard.tickets[0]!.owner;
  assert.equal(owner?.workspaceId, "w-full", "the claim's own workspace stays");
  assert.equal(owner?.agentKind, "pi", "the claim's own kind stays");
  assert.equal(owner?.nativeAgentId, "n-claude", "the missing id is filled");
});

// #285: a lookup runs only to repair this session's own claim that lacks an agent:
// none when the claim is complete, none for another session's claim, none once the
// ticket is settled.
test("an owner repair looks up only for this session's own unowned, unsettled claim (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "Owned", "--estimate", "10");
  await w.runAs("coord", "ticket", "add", "Late", "--estimate", "10");
  const clock = lookupClock();
  await w.runWith({ agentId: "s-owned", ...clock.seam, agentShow: async () => ({ workspaceId: "w-owned", agentKind: "claude" }) }, "ticket", "claim", "T01");
  await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => null }, "ticket", "claim", "T02");
  let looked = 0;
  const count = { ...clock.seam, agentShow: async () => ((looked += 1), null) };
  await w.runWith({ agentId: "s-owned", ...count }, "ticket", "update", "T01", "--stage", "Build");
  assert.equal(looked, 0, "a complete claim has nothing to repair");
  await w.runWith({ agentId: "s-other", ...count }, "activity", "add", "Looking", "--ticket", "T02");
  assert.equal(looked, 0, "another session's claim is not this session's to repair");
  await w.runWith({ agentId: "s-late", ...count }, "ticket", "update", "T02", "--status", "done");
  assert.equal(looked, 1, "the session's own unsettled claim is repaired with one lookup");
  looked = 0;
  await w.runWith({ agentId: "s-late", ...count }, "activity", "add", "After done", "--ticket", "T02");
  assert.equal(looked, 0, "a settled ticket has no owner to repair");
});

// #285: a repair whose lookup finds nothing changes nothing and never fails the command.
test("a failed owner repair changes nothing and never fails the command (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => null }, "ticket", "claim", "T01");
  const result = await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => { throw new Error("no CLI"); } }, "activity", "add", "Still working", "--ticket", "T01");
  assert.equal(result.code, 0, result.text);
  const log = (await readFile(join(w.store, "progress.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(log.filter((event) => event.type === "ticket.owner").length, 0, "nothing was recorded");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.agentKind, undefined);
});

// #285 review: the repair is one lookup. The claim's retries cover a launch race
// that is over by a later command, so a null answer costs one lookup and no pause.
test("an owner repair asks Orca once and never pauses (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => null }, "ticket", "claim", "T01");
  const sleepsBefore = clock.sleeps.length;
  let calls = 0;
  const result = await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => (calls += 1, null) }, "activity", "add", "Still here", "--ticket", "T01");
  assert.equal(result.code, 0, result.text);
  assert.equal(calls, 1, "one lookup, however the answer comes");
  assert.equal(clock.sleeps.length, sleepsBefore, "no pause before the repair's lookup");
});

// #285 review: a read-only command, and any command that can return no event, never
// looks up an owner and never appends one.
test("a read-only command never looks up or repairs an owner (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => null }, "ticket", "claim", "T01");
  let calls = 0;
  const shown = await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => (calls += 1, { workspaceId: "w-one", agentKind: "claude" }) }, "show");
  assert.equal(shown.code, 0, shown.text);
  assert.equal(calls, 0, "show looks nothing up");
  const log = (await readFile(join(w.store, "progress.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(log.filter((event) => event.type === "ticket.owner").length, 0, "and writes nothing");
});

// #285 review: an answer that names no agent kind repairs nothing, since the claim
// would stay unowned and be looked up again on every command.
test("an owner repair writes nothing unless Orca names the agent's kind (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => null }, "ticket", "claim", "T01");
  let calls = 0;
  const result = await w.runWith(
    { agentId: "s-late", ...clock.seam, agentShow: async () => (calls += 1, { workspaceId: "w-place", path: "/repo/worktrees/place" }) },
    "activity",
    "add",
    "Working",
    "--ticket",
    "T01",
  );
  assert.equal(result.code, 0, result.text);
  assert.equal(calls, 1, "the place is looked up once");
  const log = (await readFile(join(w.store, "progress.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(log.filter((event) => event.type === "ticket.owner").length, 0, "no kind, no repair line");
});

// #293: that kind-less answer can never repair this session's claim, however
// often Orca is asked again, so the tax stops: the outcome is recorded beside
// the log and the next command does not look the session up at all. A lookup
// that answers nothing records nothing, and may still be retried (above).
test("a kind-less lookup answer settles the repair tax for that session (#293)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  await w.runWith({ agentId: "s-kindless", ...clock.seam, agentShow: async () => null }, "ticket", "claim", "T01");
  let calls = 0;
  const first = await w.runWith(
    { agentId: "s-kindless", ...clock.seam, agentShow: async () => (calls += 1, { workspaceId: "w-place", path: "/repo/worktrees/place" }) },
    "activity",
    "add",
    "Working",
    "--ticket",
    "T01",
  );
  assert.equal(first.code, 0, first.text);
  assert.equal(calls, 1, "the first repair looks the session up once");
  const marker = join(w.store, "repair-unavailable.json");
  assert.equal(existsSync(marker), true, "the settled outcome is recorded beside the log");
  if (process.platform !== "win32") assert.equal((await stat(marker)).mode & 0o777, 0o600, "and kept private");
  calls = 0;
  const second = await w.runWith(
    { agentId: "s-kindless", ...clock.seam, agentShow: async () => (calls += 1, { workspaceId: "w-kinded", agentKind: "claude" }) },
    "activity",
    "add",
    "Still working",
    "--ticket",
    "T01",
  );
  assert.equal(second.code, 0, second.text);
  assert.equal(calls, 0, "a session Orca answered without a kind is not looked up again");
  const log = (await readFile(join(w.store, "progress.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(log.filter((event) => event.type === "ticket.owner").length, 0, "nothing was recorded in the log either time");
});

// #285 review: a repair line carries only the fields its claim lacks. This claim
// already has its workspace and path, so the repair writes the kind alone (and the
// native id it implies, which this environment may or may not publish).
test("an owner repair line carries only the fields its claim lacks (#285)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  await w.runWith({ agentId: "s-late", ...clock.seam, agentShow: async () => ({ workspaceId: "w-claim", path: "/repo/worktrees/claim" }) }, "ticket", "claim", "T01");
  await w.runWith(
    { agentId: "s-late", ...clock.seam, agentShow: async () => ({ workspaceId: "w-other", path: "/repo/worktrees/other", agentKind: "claude" }) },
    "activity",
    "add",
    "Working",
    "--ticket",
    "T01",
  );
  const log = (await readFile(join(w.store, "progress.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const repairs = log.filter((event) => event.type === "ticket.owner");
  assert.equal(repairs.length, 1);
  assert.equal(repairs[0].agentKind, "claude");
  assert.equal(repairs[0].workspaceId, undefined, "the claim's own workspace is not rewritten");
  assert.equal(repairs[0].path, undefined, "the claim's own path is not rewritten");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.workspaceId, "w-claim", "and the claim keeps it");
});

test("a lookup that answers first time sleeps not at all (#279)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  let calls = 0;
  await w.runWith({ agentId: "51c9abe0-fast", ...clock.seam, agentShow: async () => (calls += 1, { workspaceId: "w-pi", agentKind: "pi" }) }, "ticket", "claim", "T01");
  assert.equal(calls, 1);
  assert.deepEqual(clock.sleeps, []);
});

test("no session id means no lookup and no retry (#279)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const clock = lookupClock();
  let calls = 0;
  await w.runWith({ ...clock.seam, agentShow: async () => (calls += 1, null) }, "ticket", "claim", "T01");
  assert.equal(calls, 0);
  assert.deepEqual(clock.sleeps, []);
});

test("question ask retries its lookup the same way (#279)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  const clock = lookupClock();
  let calls = 0;
  const asked = await w.runWith(
    {
      agentId: "51c9abe0-asker",
      ...clock.seam,
      agentShow: async () => {
        calls += 1;
        return calls < 2 ? null : { workspaceId: "w-asker", agentKind: "claude" };
      },
    },
    "question",
    "ask",
    "Format",
    "CSV or JSON?",
    "--recommend",
    "CSV",
  );
  assert.equal(asked.code, 0, asked.text);
  assert.equal(calls, 2);
  assert.equal(clock.sleeps.length, 1);
  // The dashboard's question does not carry who asked; the logged event does.
  const log = (await readFile(join(w.store, "progress.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const ask = log.find((event) => event.type === "question.ask");
  assert.equal(ask?.byWorkspaceId, "w-asker", "the asker's workspace, found on the retry");
  assert.equal(ask?.byAgentKind, "claude");
});

test("a claim records the agent's own session id when its environment has one (#96)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const previous = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = "fdee99df-native";
  t.after(() => {
    if (previous === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = previous;
  });
  await w.runWith(
    { agentId: "51c9abe0-orca", agentShow: async () => ({ workspaceId: "w-claude", path: "/repo/worktrees/claude", agentKind: "claude" }) },
    "ticket",
    "claim",
    "T01",
  );
  const owner = (await w.dashboard()).dashboard.tickets[0]!.owner;
  assert.equal(owner?.agentKind, "claude");
  assert.equal(owner?.nativeAgentId, "fdee99df-native", "Claude's own resumable id, which agents.list reports");
  // Pi has no such environment variable, so a Pi claim records none.
  await w.runWith(
    { agentId: "51c9abe0-pi", agentShow: async () => ({ workspaceId: "w-pi", agentKind: "pi" }) },
    "ticket",
    "claim",
    "T01",
  );
  const pi = (await w.dashboard()).dashboard.tickets[0]!.owner;
  assert.equal(pi?.agentKind, "pi");
  assert.equal(pi?.nativeAgentId, undefined, "a kind that publishes no id records none");
});

// #96 F5 (corrected in fix round 2): a native id is only an identity when the
// kind is known. Orca also sets `CLAUDE_CODE_CHILD_SESSION=1` in a top-level
// Claude chat, where `CLAUDE_CODE_SESSION_ID` is exactly the id `agents.list`
// reports for it, so that variable never suppresses the record.
test("a native id is recorded for a known kind, child-session flag or not (#96 F5, N2)", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  const saved = { claude: process.env.CLAUDE_CODE_SESSION_ID, child: process.env.CLAUDE_CODE_CHILD_SESSION };
  process.env.CLAUDE_CODE_SESSION_ID = "fdee99df-native";
  t.after(() => {
    for (const [name, value] of [["CLAUDE_CODE_SESSION_ID", saved.claude], ["CLAUDE_CODE_CHILD_SESSION", saved.child]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  // No lookup answered, so the kind is unknown: reading any agent's variable could
  // record a nested launch's parent id.
  await w.runWith({ agentId: "51c9abe0-unknown", agentShow: async () => null }, "ticket", "claim", "T01");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.nativeAgentId, undefined, "no kind, no native id");
  // Orca's own Claude chats carry CLAUDE_CODE_CHILD_SESSION=1 and their
  // CLAUDE_CODE_SESSION_ID is the session agents.list reports, so the flag must
  // not suppress the record.
  process.env.CLAUDE_CODE_CHILD_SESSION = "1";
  await w.runWith({ agentId: "51c9abe0-child", agentShow: async () => ({ workspaceId: "w-claude", agentKind: "claude" }) }, "ticket", "claim", "T01");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.nativeAgentId, "fdee99df-native", "an Orca Claude chat keeps its own id");
});

// #74 fix round 1: the owner a reopened ticket shows, and what a removal forgets.
test("a ticket reopened after done keeps the claim it was worked under, until someone claims it again", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10");
  await w.runWith({ agentId: "pi-1", workspace: { id: "w-2", path: "/repo/worktrees/ticket-owner" } }, "ticket", "claim", "T01");
  await w.runAs("pi-1", "ticket", "update", "T01", "--status", "done");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner, undefined, "a finished ticket names no owner");
  // Reopened by the coordinator: the claim is still the explicit statement about
  // who works this ticket, and a status change is not a claim.
  await w.runAs("coord", "ticket", "update", "T01", "--status", "working");
  assert.deepEqual(
    (await w.dashboard()).dashboard.tickets[0]!.owner,
    { agentId: "pi-1", workspaceId: "w-2", path: "/repo/worktrees/ticket-owner", claimed: true },
    "the claim survives the finished spell; the coordinator's reopen does not take it",
  );
  // Whoever works it next claims it, and the owner moves.
  await w.runWith({ agentId: "pi-2", workspace: { id: "w-3" } }, "ticket", "claim", "T01");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.agentId, "pi-2");
});

test("removing a ticket forgets its claim, so a hand-written log that reuses the id starts clean", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10", "--status", "working");
  await w.runWith({ agentId: "pi-1", workspace: { id: "w-2" } }, "ticket", "claim", "T01");
  await w.runAs("coord", "ticket", "remove", "T01");
  // The command never reuses an id, but a new run restarts at T01 and a
  // hand-written log may too; a reused id must not inherit the old claim.
  const log = join(w.store, "progress.jsonl");
  const kept = (await readFile(log, "utf8")).replace(/\n$/, "");
  await writeFile(
    log,
    `${kept}\n${JSON.stringify({
      v: 1,
      ts: minutes(5).toISOString(),
      type: "ticket.add",
      id: "T01",
      title: "Another",
      estimateMin: 10,
      status: "working",
      by: "coord",
    })}\n`,
  );
  const ticket = (await w.dashboard()).dashboard.tickets[0]!;
  assert.equal(ticket.id, "T01", "the id is the same one");
  assert.equal(ticket.title, "Another");
  assert.deepEqual(ticket.owner, { agentId: "coord", claimed: false }, "the new ticket's own session, not the removed claim");
});

test("a claim with no Orca path records the command's worktree only when it is inside the session's workspace", async (t) => {
  const w = await worktree(t);
  await w.runAs("coord", "start", "Run");
  await w.runAs("coord", "ticket", "add", "One", "--estimate", "10", "--status", "working");
  // Orca names the workspace, and the plugin's launch hook says where the
  // session works: the command ran there, so that worktree is the honest answer.
  await w.runWith({ agentId: "pi-1", workspace: { id: "w-2" }, agentCwd: w.directory }, "ticket", "claim", "T01");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.path, w.directory, "a worktree pane with no path env still names its worktree");
  // A command run outside that workspace guesses nothing.
  const other = await worktree(t);
  await w.runWith({ agentId: "pi-2", workspace: { id: "w-2" }, agentCwd: other.directory }, "ticket", "claim", "T01");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.path, undefined, "another checkout is not that workspace");
  assert.equal((await w.dashboard()).dashboard.tickets[0]!.owner?.workspaceId, "w-2");
});

test("each ticket and the ticker remember the agent that last wrote them", async (t) => {
  const w = await worktree(t);
  await w.runAs("a", "start", "Run");
  await w.runAs("a", "ticket", "add", "One", "--estimate", "30");
  await w.run("ticket", "add", "Two", "--estimate", "30");
  await w.runAs("b", "ticket", "update", "T01", "--status", "working");
  await w.run("ticket", "update", "T01", "--stage", "Review");
  await w.runAs("b", "ticker", "set", "Reviewing");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.tickets.map((ticket) => ticket.agentId),
    ["b", undefined],
  );
  assert.equal(dashboard.ticker?.by, "b");
});

test("plain steps, with no write-ups, stages or Paseo agent, still get a dialog with a time bar and nothing missing", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Clean up the garage", "--item-label", "Step");
  await w.run("ticket", "add", "Sort the shelves", "--estimate", "30");
  await w.run("ticket", "update", "T01", "--status", "working");
  await w.run("ticker", "set", "Sorting tools");
  w.at(12);
  const { dashboard } = await w.dashboard();
  const step = dashboard.tickets[0]!;
  assert.equal(step.source, undefined, "no write-up section");
  assert.equal(step.agentId, undefined, "no agent row");
  assert.equal(dashboard.ticker?.by, undefined, "the status line goes by the one working step");
  assert.deepEqual(
    ticketStory(step, { deliverables: [], questions: [], activity: [] }, minutes(12).getTime()).timeline.map(({ label, minutes: elapsed }) => ({
      label,
      minutes: elapsed,
    })),
    [
      { label: { kind: "added" }, minutes: 0 },
      { label: { kind: "status", status: "working" }, minutes: 12 },
    ],
    "one working span for the time bar",
  );
});

async function screenshotRun(t: TestContext) {
  const w = await worktree(t);
  await w.run("start", "Loan Options");
  await w.run("ticket", "add", "Ticket 01", "--estimate", "120");
  await w.run("ticket", "add", "Ticket 02", "--estimate", "150");
  await w.run("ticket", "add", "Ticket 03", "--estimate", "120");
  await w.run("ticket", "add", "Ticket 04", "--estimate", "75");
  await w.run("ticket", "update", "T01", "--status", "done");
  await w.run("ticket", "update", "T02", "--status", "done");
  await w.run("ticket", "update", "T03", "--status", "working");
  return w;
}

test("progress counts points: 56% of 18 points done (10 of them), 4h 30m worked, no forecast after two finished tickets", async (t) => {
  const w = await screenshotRun(t);
  const { progress } = (await w.dashboard()).dashboard;
  assert.equal(progress.percent, 56, "10 of the 18 points");
  assert.equal(progress.donePoints, 10);
  assert.equal(progress.totalPoints, 18);
  assert.equal(progress.forecastLeftMin, null, "two finished tickets are not enough for a forecast");
  assert.equal(formatWorkDone({ workedMin: 270, leftMin: progress.forecastLeftMin }), "worked 4h 30m");
  assert.deepEqual(
    progress.segments.map(({ id, points, status }) => `${id}:${points}:${status}`),
    ["T01:5:done", "T02:5:done", "T03:5:working", "T04:3:not_started"],
  );
});

test("skipped tickets leave the progress bar and the totals", async (t) => {
  const w = await screenshotRun(t);
  await w.run("ticket", "update", "T04", "--status", "skipped");
  const { progress } = (await w.dashboard()).dashboard;
  assert.equal(progress.totalPoints, 15, "T04's 3 points are left out");
  assert.equal(progress.percent, 67, "10 of 15 points");
  assert.deepEqual(
    progress.segments.map((segment) => segment.id),
    ["T01", "T02", "T03"],
  );
});

test("the dashboard turns stale exactly 15 minutes after the last event", async (t) => {
  const w = await screenshotRun(t);
  w.at(10);
  await w.run("ticket", "update", "T03", "--note", "Still going");
  assert.equal((await w.dashboard(24)).dashboard.stale, false);
  assert.equal((await w.dashboard(25)).dashboard.stale, true);
  w.at(26);
  await w.run("ticket", "update", "T03", "--note", "Back");
  assert.equal((await w.dashboard(26)).dashboard.stale, false, "a new event clears it");
});

test("once every ticket is done, the run's time is what its tickets took, summed", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "One", "--estimate", "30");
  await w.run("ticket", "add", "Two", "--estimate", "30");
  await w.run("ticket", "add", "Extra", "--estimate", "30");
  w.at(5.4);
  await w.run("ticket", "update", "T01", "--status", "working");
  w.at(15.9);
  await w.run("ticket", "update", "T01", "--status", "done");
  assert.equal((await w.dashboard()).dashboard.progress.tookMin, undefined, "not while work remains");
  // A long pause: the run's wall clock runs on, but no ticket was working.
  w.at(120);
  await w.run("ticket", "update", "T02", "--status", "working");
  w.at(135.7);
  await w.run("ticket", "update", "T02", "--status", "done");
  w.at(140);
  await w.run("ticket", "update", "T03", "--status", "skipped");
  const { dashboard } = await w.dashboard(200);
  const took = dashboard.tickets.filter((ticket) => ticket.status === "done").map((ticket) => ticketTime(ticket, minutes(200).getTime()).activeMin);
  assert.ok(took.every((minutes) => minutes > 0), "each finished ticket took some time");
  assert.ok(took.some((minutes) => minutes % 1 !== 0), "with fractions in play, so rounding is what the figure checks");
  // Rows say whole minutes, rounded down, so the run's figure adds up what the rows say.
  assert.equal(dashboard.progress.tookMin, took.reduce((sum, minutes) => sum + Math.floor(minutes), 0), "the run's figure is the sum of the rows' Took figures as they read");
  assert.ok((dashboard.progress.tookMin ?? 0) < 140 - 1, "not the wall clock from the run's start to its last ticket");
  const shown = (await w.run("show")).text;
  assert.match(shown, new RegExp(`100% of the points done, took ${formatMinutes(dashboard.progress.tookMin ?? 0).replace(/ /g, " ")}`));
});

test("a run whose tickets are all done or skipped never turns stale", async (t) => {
  const w = await screenshotRun(t);
  w.at(10);
  for (const id of ["T01", "T02", "T03"]) await w.run("ticket", "update", id, "--status", "done");
  await w.run("ticket", "update", "T04", "--status", "skipped");
  assert.equal((await w.dashboard(60)).dashboard.stale, false);
});

test("display helpers format durations and hours the way the panel shows them", () => {
  assert.equal(formatMinutes(0.5), "<1m");
  assert.equal(formatMinutes(12), "12m");
  assert.equal(formatMinutes(602), "10h 2m");
  assert.equal(formatMinutes(120), "2h");
  assert.equal(formatMinutes(66), "1h 6m", "a measured time reads exactly as counted");
  assert.equal(formatWorkDone({ workedMin: 10, leftMin: null }), "worked 10m", "no forecast: the time worked alone (#230)");
  assert.equal(formatWorkDone({ workedMin: 0, leftMin: null }), "worked 0m", "nothing worked yet reads 0m, never blank");
  assert.equal(formatWorkDone({ workedMin: 120, leftMin: 30 }), "worked 2h, about 30m left", "the forecast's work time, not wall-clock");
  assert.equal(formatWorkDone({ workedMin: 120, leftMin: 90 }), "worked 2h, about 1h 30m left");
  assert.equal(formatWorkDone({ workedMin: 120, leftMin: null, tookMin: 95 }), "took 1h 35m", "once done, what it took");
});

test("a working ticket shows its stage and when that stage started", async (t) => {
  const w = await screenshotRun(t);
  w.at(5);
  await w.run("ticket", "update", "T03", "--stage", "Build");
  w.at(40);
  await w.run("ticket", "update", "T03", "--stage", "Fixes");
  w.at(45);
  await w.run("ticket", "update", "T03", "--stage", "Fixes", "--note", "Same stage, no restart");
  const ticket = (await w.dashboard()).dashboard.tickets.find((candidate) => candidate.id === "T03");
  assert.equal(ticket?.stage, "Fixes");
  assert.equal(ticket?.stageSince, minutes(40).toISOString());
  assert.equal(ticket?.workingSince, minutes(0).toISOString());
  await w.run("ticket", "update", "T03", "--stage", "");
  const cleared = (await w.dashboard()).dashboard.tickets.find((candidate) => candidate.id === "T03");
  assert.equal(cleared?.stage, undefined);
});

test("a working ticket reports no recent Progress update once it goes 30 minutes without one", async (t) => {
  const w = await screenshotRun(t);
  assert.deepEqual((await w.dashboard(30)).dashboard.reporting, [], "exactly at the 30 minute quiet window is still inside it (#230)");
  const { dashboard } = await w.dashboard(617);
  assert.deepEqual(dashboard.reporting, [
    {
      ticketId: "T03",
      title: "Task 03: Ticket 03",
      since: minutes(0).toISOString(),
    },
  ]);
  assert.deepEqual(dashboard.stuck, [], "inactivity is uncertainty, not a confirmed blocker");
  assert.equal(headlineText(dashboard), "2 of 4 tasks done", "and it never reads as stuck in the headline");
});

test("a stage change, note, heartbeat or tagged activity restarts a working ticket's reporting clock", async (t) => {
  const w = await screenshotRun(t);
  w.at(100);
  await w.run("ticket", "update", "T03", "--stage", "Build");
  assert.deepEqual((await w.dashboard(120)).dashboard.reporting, [], "20 minutes since the update: inside the 30 minute quiet window");
  w.at(125);
  // A resume that sets the same status and stage again still reports on it (#48).
  await w.run("ticket", "update", "T03", "--status", "working", "--stage", "Build");
  assert.deepEqual((await w.dashboard(150)).dashboard.reporting, [], "a same-value update is a sign of life");
  w.at(160);
  await w.run("activity", "add", "Tests pass", "--ticket", "T03");
  w.at(165);
  await w.run("activity", "add", "Untagged work");
  const { dashboard } = await w.dashboard(400);
  assert.deepEqual(
    dashboard.reporting.map((gap) => gap.since),
    [minutes(160).toISOString()],
    "timed from the last update that belongs to the ticket",
  );
});

test("blocked tickets and flagged blockers are stuck until cleared", async (t) => {
  const w = await screenshotRun(t);
  w.at(3);
  await w.run("ticket", "update", "T04", "--status", "blocked", "--note", "Waiting on the API key");
  assert.equal((await w.run("stuck", "set", "Staging is down", "--ticket", "t03")).text, "Flagged S1: Staging is down");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.stuck.map((item) => item.key),
    ["blocked:T04", "manual:S1"],
  );
  assert.equal(dashboard.stuck[0]!.since, minutes(3).toISOString());
  assert.equal(dashboard.stuck[1]!.title, "Task 03: Ticket 03");
  assert.equal((await w.run("stuck", "clear", "s1")).text, "Cleared S1: Staging is down");
  assert.match((await w.run("stuck", "clear", "S1")).text, /No flagged blocker S1\. Flagged: none/);
  await w.run("ticket", "update", "T04", "--status", "working");
  assert.deepEqual((await w.dashboard()).dashboard.stuck, []);
  assert.match((await w.run("stuck", "set", "Again")).text, /^Flagged S2/, "ids are not reused");
});

test("questions carry the agent's recommendation and wait for the answer, then are answered by reference", async (t) => {
  const w = await screenshotRun(t);
  const ask = await w.run(
    "question",
    "ask",
    "Row spacing",
    "Should we even out the spacing?",
    "--option",
    "A=Even it out | Cards look balanced",
    "--option",
    "b=Leave it | No change",
    "--recommend",
    "a",
    "--background",
    "13px left, 20px right.",
    "--file",
    ".scratch/shots/row.png=Before",
    "--raised-by",
    "Ticket 01 design review",
  );
  assert.deepEqual(ask, { code: 0, text: `Asked Q1 (Row spacing). You recommend A. Mode: Work around. ${HOLD_RULE}` });
  await w.run("question", "ask", "PDF check", "Do the PDFs match the page?", "--recommend", "Looks right");
  let { dashboard } = await w.dashboard();
  assert.equal(headlineText(dashboard), "2 of 4 tasks done, 2 questions waiting for you");
  assert.deepEqual(
    dashboard.questions.open.map((question) => [question.id, question.recommended]),
    [
      ["Q1", "A"],
      ["Q2", "Looks right"],
    ],
  );
  assert.deepEqual(dashboard.questions.open[0]!.options[1], { letter: "B", label: "Leave it", consequence: "No change" });
  assert.deepEqual(dashboard.questions.open[0]!.files, [{ path: ".scratch/shots/row.png", label: "Before" }]);

  assert.equal(
    (await w.run("question", "update", "Q1", "--background", "Walkthrough: 13px left, 20px right.", "--file", "shots/after.png=After")).text,
    "Updated Q1 (Row spacing)",
  );
  ({ dashboard } = await w.dashboard());
  assert.equal(dashboard.questions.open[0]!.background, "Walkthrough: 13px left, 20px right.");
  assert.deepEqual(
    dashboard.questions.open[0]!.files.map((file) => file.label),
    ["Before", "After"],
  );
  assert.equal(dashboard.questions.open[0]!.recommended, "A", "updates keep the recommendation");
  assert.match((await w.run("question", "update", "Q1")).text, /Nothing to change/);
  assert.match((await w.run("question", "proceed", "Q1")).text, /Unknown command/, "there's no going ahead without the answer");

  w.at(20);
  assert.equal((await w.run("question", "answer", "q1", "b", "--words", "Leave it alone.")).text, "Answered Q1: B (not your recommendation, A). Build it now.");
  w.at(21);
  assert.equal((await w.run("question", "answer", "Q2", "Looks right")).text, "Answered Q2: Looks right (as you recommended). Build it now.");
  ({ dashboard } = await w.dashboard());
  assert.deepEqual(dashboard.questions.open, []);
  assert.deepEqual(
    dashboard.questions.answered.map((question) => question.id),
    ["Q2", "Q1"],
    "most recent answer first",
  );
  assert.deepEqual(dashboard.questions.answered[1]!.answer, {
    choice: "B",
    words: "Leave it alone.",
    changedCourse: undefined,
    at: minutes(20).toISOString(),
    // The agent's own answer, as every answer was before the panel recorded one (#47).
    source: "agent",
  });
  assert.equal(headlineText(dashboard), "2 of 4 tasks done");
});

function eventLine(event: object) {
  return JSON.stringify({ v: 1, ts: minutes(0).toISOString(), ...event });
}

test("questions from before recommendations show their default as the pick, and keep a changed course", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await appendFile(
    join(w.store, "progress.jsonl"),
    [
      eventLine({ type: "question.ask", id: "Q1", title: "Old", question: "Old?", default: "Yes", waits: true }),
      eventLine({ type: "question.answer", id: "Q1", choice: "No", changedCourse: true }),
    ].join("\n") + "\n",
  );
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.issues.length, 0);
  assert.deepEqual(
    dashboard.questions.answered.map((question) => [question.recommended, question.answer?.changedCourse]),
    [["Yes", true]],
  );
});

// The mode the user picked in Paseo's Settings, as the server mirrors it, until the test ends.
async function questionMode(t: TestContext, mode: QuestionMode) {
  await writeQuestionMode(mode);
  t.after(() => rm(questionModePath(), { force: true }));
}

async function lastEvent(w: Awaited<ReturnType<typeof worktree>>) {
  const lines = (await readFile(join(w.store, "progress.jsonl"), "utf8")).trim().split("\n");
  return JSON.parse(lines.at(-1)!);
}

test("in Stop mode the agent asks what it has, then stops all work until an answer", async (t) => {
  await questionMode(t, "stop");
  const w = await screenshotRun(t);
  assert.equal(
    (await w.run("start", "Next", "--replace")).text,
    `Started run: Next\nQuestion mode: Stop, set by the user in Orca's Settings. For each question, do what "question ask" prints.`,
  );
  const ask = await w.run("question", "ask", "Spacing", "Even it out?", "--option", "A=Yes", "--option", "B=No", "--recommend", "A");
  assert.equal(ask.text, `Asked Q1 (Spacing). You recommend A. Mode: Stop. ${STOP_RULE}`);
  assert.deepEqual([(await lastEvent(w)).mode, (await lastEvent(w)).big], ["stop", undefined]);
  const big = await w.run("question", "ask", "Push", "Push it?", "--recommend", "Yes", "--big", "pushes to GitHub");
  assert.equal(big.text, `Asked Q2 (Push). You recommend Yes. Mode: Stop. ${STOP_RULE}`, "--big changes nothing");
  assert.equal((await lastEvent(w)).big, "pushes to GitHub", "--big is still recorded");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.questions.open.map((question) => [question.id, question.state, question.big]),
    [
      ["Q1", "stopped", undefined],
      ["Q2", "stopped", "pushes to GitHub"],
    ],
  );
  const show = (await runShow(w, 0)).text;
  assert.ok(show.includes("Question mode: Stop,"), show);
  assert.ok(show.includes("Even it out? You recommended A, agent stopped until the answer"), show);
  assert.ok(show.includes("Push it? You recommended Yes, agent stopped until the answer. Big: pushes to GitHub"), show);
  assert.equal((await w.run("question", "answer", "Q1", "B")).text, "Answered Q1: B (not your recommendation, A). Build it now.");
  assert.equal((await lastEvent(w)).changedCourse, undefined);
});

test("with no question mode set, the agent works around questions", async (t) => {
  const w = await screenshotRun(t);
  assert.equal(await readQuestionMode(), "work-around");
  assert.equal(
    (await w.run("question", "ask", "Spacing", "Even it out?", "--recommend", "Yes")).text,
    `Asked Q1 (Spacing). You recommend Yes. Mode: Work around. ${HOLD_RULE}`,
  );
  assert.equal((await lastEvent(w)).mode, "work-around");
  assert.equal(
    (await w.run("question", "ask", "Push", "Push it?", "--recommend", "Yes", "--big", "pushes to GitHub")).text,
    `Asked Q2 (Push). You recommend Yes. Mode: Work around. ${HOLD_RULE}`,
    "--big changes nothing",
  );
  assert.equal((await lastEvent(w)).big, "pushes to GitHub", "--big is still recorded");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.questions.open.map((question) => question.state),
    ["waiting", "waiting"],
  );
  const show = (await runShow(w, 0)).text;
  assert.ok(show.includes(WORK_AROUND_LINE), show);
  assert.ok(show.includes("Even it out? You recommended Yes, waiting for the answer"), show);
  assert.ok(show.includes("Push it? You recommended Yes, waiting for the answer. Big: pushes to GitHub"), show);
  assert.equal((await w.run("question", "answer", "Q1", "No")).text, "Answered Q1: No (not your recommendation, Yes). Build it now.");
  assert.equal((await lastEvent(w)).changedCourse, undefined);
});

test("in Keep building mode the agent builds its recommendation, and changes course when the answer differs", async (t) => {
  await questionMode(t, "keep-building");
  const w = await screenshotRun(t);
  assert.match((await w.run("start", "Next", "--replace")).text, /^Started run: Next\nQuestion mode: Keep building, set by the user in Orca's Settings\./);
  const ask = await w.run("question", "ask", "Row spacing", "Even out the spacing?", "--option", "A=Even it out", "--option", "B=Leave it", "--recommend", "A");
  assert.equal(
    ask.text,
    "Asked Q1 (Row spacing). You recommend A. Mode: Keep building. Build A now and keep working. If the user picks another option, undo the work built on A and build their choice first. If the rest of the work is done while it's still open, leave it open and tell the user in chat; don't withdraw it.",
  );
  assert.equal((await lastEvent(w)).mode, "keep-building");
  await w.run("question", "ask", "Theme", "Dark by default?", "--option", "A=Yes", "--option", "B=No", "--recommend", "B");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.questions.open.map((question) => question.state),
    ["building", "building"],
  );
  const show = await runShow(w, 0);
  assert.ok(show.text.includes("Question mode: Keep building"), show.text);
  assert.ok(show.text.includes("Even out the spacing? You recommended A, building with it"), show.text);

  assert.equal(
    (await w.run("question", "answer", "Q1", "B")).text,
    "Answered Q1: B (not your recommendation, A). Undo the work built on your recommendation and build B before anything else.",
  );
  assert.equal((await lastEvent(w)).changedCourse, true);
  w.at(1);
  assert.equal((await w.run("question", "answer", "Q2", "B")).text, "Answered Q2: B (as you recommended). Carry on with it.");
  assert.equal((await lastEvent(w)).changedCourse, undefined);
  const answered = (await w.dashboard()).dashboard.questions.answered;
  assert.deepEqual(
    answered.map((question) => [question.id, question.answer?.changedCourse]),
    [
      ["Q2", undefined],
      ["Q1", true],
    ],
  );
});

test("an open question's recommendation can change, and the answer is compared with the new one", async (t) => {
  const w = await screenshotRun(t);
  await w.run("question", "ask", "Spacing", "Even it out?", "--option", "A=Yes", "--option", "B=No", "--recommend", "B");
  await w.run("question", "ask", "Check", "Do the PDFs match?", "--recommend", "Yes");
  assert.equal(
    (await w.run("question", "update", "Q1", "--recommend", "a", "--background", "On a closer look, the gap is uneven.")).text,
    `Q1 now recommends A (was B). Mode: Work around. ${HOLD_RULE}`,
  );
  assert.equal((await w.run("question", "update", "Q2", "--recommend", "Mostly")).text, `Q2 now recommends Mostly (was Yes). Mode: Work around. ${HOLD_RULE}`);
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.questions.open.map((question) => [question.id, question.recommended, question.state]),
    [
      ["Q1", "A", "waiting"],
      ["Q2", "Mostly", "waiting"],
    ],
  );
  assert.equal(dashboard.questions.open[0]!.background, "On a closer look, the gap is uneven.");
  assert.ok((await runShow(w, 0)).text.includes("Even it out? You recommended A, waiting for the answer"));

  const cases: Array<[string[], RegExp]> = [
    [["question", "update", "Q1", "--recommend", "C"], /--recommend must be one of the option letters: A, B/],
    [["question", "update", "Q1", "--recommend", "Yes"], /--recommend must be one of the option letters: A, B/],
    [["question", "update", "Q1", "--recommend", "A"], /Q1 already recommends A/],
    [["question", "update", "Q1", "--recommend", " "], /Missing --recommend/],
  ];
  for (const [argv, message] of cases) {
    const result = await w.run(...argv);
    assert.equal(result.code, 1, argv.join(" "));
    assert.match(result.text, message);
  }
  assert.equal((await w.dashboard()).dashboard.questions.open[0]!.recommended, "A", "a refused change writes nothing");

  assert.equal((await w.run("question", "answer", "Q1", "A")).text, "Answered Q1: A (as you recommended). Build it now.");
  const answered = await w.run("question", "update", "Q1", "--recommend", "B");
  assert.equal(answered.code, 1);
  assert.match(answered.text, /Q1 was already answered, so its recommendation can't change/);
});

test("in Keep building mode a changed recommendation moves the work built on the old one", async (t) => {
  await questionMode(t, "keep-building");
  const w = await screenshotRun(t);
  await w.run("question", "ask", "Spacing", "Even it out?", "--option", "A=Yes", "--option", "B=No", "--recommend", "B");
  assert.equal(
    (await w.run("question", "update", "Q1", "--recommend", "A")).text,
    "Q1 now recommends A (was B). Undo the work built on B and build A instead.",
  );
  assert.equal((await lastEvent(w)).recommend, "A");
  const question = (await w.dashboard()).dashboard.questions.open[0]!;
  assert.deepEqual([question.recommended, question.state], ["A", "building"]);
  assert.equal((await w.run("question", "answer", "Q1", "A")).text, "Answered Q1: A (as you recommended). Carry on with it.");
  assert.equal((await lastEvent(w)).changedCourse, undefined);
});

test("in Keep building mode a big question holds like Work around, and says why", async (t) => {
  await questionMode(t, "keep-building");
  const w = await screenshotRun(t);
  const ask = await w.run("question", "ask", "Publish", "Publish to npm?", "--recommend", "Yes", "--big", "publishes to npm");
  assert.equal(ask.text, `Asked Q1 (Publish). You recommend Yes. Mode: Keep building. This question is big, so hold it like Work around. ${HOLD_RULE}`);
  const event = await lastEvent(w);
  assert.deepEqual([event.mode, event.big], ["keep-building", "publishes to npm"]);
  const question = (await w.dashboard()).dashboard.questions.open[0]!;
  assert.deepEqual([question.state, question.big], ["waiting", "publishes to npm"]);
  assert.ok((await runShow(w, 0)).text.includes("Publish to npm? You recommended Yes, waiting for the answer. Big: publishes to npm"));
  assert.match((await w.run("question", "ask", "Other", "Other?", "--recommend", "Yes", "--big", " ")).text, /Missing --big reason/);
  assert.equal((await w.run("question", "answer", "Q1", "No")).text, "Answered Q1: No (not your recommendation, Yes). Build it now.");
  assert.equal((await lastEvent(w)).changedCourse, undefined);
});

test("question ask --help names the three modes and the three big tests", async (t) => {
  const w = await worktree(t);
  const help = (await w.run("question", "ask", "--help")).text;
  assert.match(
    help,
    /Stop \(stop all work until an answer\), Work around \(build nothing the question affects, work on the rest\), or Keep building \(build your recommendation now, change course if the user picks another\)/,
  );
  assert.ok(
    help.includes(
      "A question is big when one of these holds, and only then: (1) building your recommendation before the answer would mean something leaves this computer: pushing, publishing, deploying, changing live data, sending messages, spending money; (2) the answer sets something people or programs outside this repo will rely on: a saved data format, a database schema, a public API, command or setting name, or removing or renaming something people already use; (3) most of the tickets or steps still ahead would be built on the answer. Every other question is small, large code changes included. When you can't name the test it meets, it's small. Name the test in the --big reason.",
    ),
    help,
  );
});

function oldQuestionLine(event: object) {
  return JSON.stringify({ v: 1, ts: minutes(0).toISOString(), title: "Old", question: "Old?", type: "question.ask", ...event });
}

test("questions from earlier versions keep their state: a default without waits was built, the rest waited", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await appendFile(
    join(w.store, "progress.jsonl"),
    [oldQuestionLine({ id: "Q1", default: "A" }), oldQuestionLine({ id: "Q2", default: "A", waits: true }), oldQuestionLine({ id: "Q3", recommend: "A" })].join(
      "\n",
    ) + "\n",
  );
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.questions.open.map((question) => [question.id, question.state]),
    [
      ["Q1", "building"],
      ["Q2", "waiting"],
      ["Q3", "waiting"],
    ],
  );
});

test("the server mirrors the question mode for the command, falling back to Work around, and removes it on cleanup", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-home-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  type State = { status: "ready"; revision: string; values: { mode: QuestionMode } } | { status: "invalid"; revision: string; error: string };
  const listeners: Array<(state: State) => unknown> = [];
  const settings = {
    read: async (): Promise<State> => ({ status: "ready", revision: "1", values: { mode: "keep-building" } }),
    subscribe(listener: (typeof listeners)[number]) {
      listeners.push(listener);
      return () => void listeners.splice(listeners.indexOf(listener), 1);
    },
  };
  assert.equal(await readQuestionMode(home), "work-around", "no mirror yet");
  const mirror = mirrorQuestionMode(settings, home);
  await mirror.settled;
  assert.equal(await readQuestionMode(home), "keep-building");
  await listeners[0]!({ status: "ready", revision: "2", values: { mode: "stop" } });
  assert.equal(await readQuestionMode(home), "stop");
  await listeners[0]!({ status: "ready", revision: "3", values: { mode: "keep-building" } });
  await listeners[0]!({ status: "invalid", revision: "4", error: "bad" });
  assert.equal(await readQuestionMode(home), "work-around", "invalid settings work around");
  assert.deepEqual(await readdir(join(home, ".local", "state", "fishbone-progress")), ["settings.json"], "no temp files left");
  await writeFile(questionModePath(home), "{ not json");
  assert.equal(await readQuestionMode(home), "work-around", "a damaged mirror works around");

  void listeners[0]!({ status: "ready", revision: "5", values: { mode: "stop" } });
  await mirror.stop();
  assert.equal(listeners.length, 0);
  assert.deepEqual(await readdir(join(home, ".local", "state", "fishbone-progress")), [], "a write pending at cleanup doesn't bring the mirror back");
  assert.equal(await readQuestionMode(home), "work-around", "agents fall back to the default while the plugin is off");

  const restarted = mirrorQuestionMode(settings, home);
  await restarted.settled;
  assert.equal(await readQuestionMode(home), "keep-building", "startup writes the saved setting again");
  await restarted.stop();
});

test("cleanup during the first read leaves no mirror behind", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-home-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  let finishRead!: () => void;
  const read = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  const mirror = mirrorQuestionMode(
    {
      read: async () => {
        await read;
        return { status: "ready" as const, revision: "1", values: { mode: "stop" as const } };
      },
      subscribe: () => () => {},
    },
    home,
  );
  const stopped = mirror.stop();
  finishRead();
  await stopped;
  assert.equal(await readQuestionMode(home), "work-around");
});

test("question references are never reused and bad questions are refused", async (t) => {
  const w = await screenshotRun(t);
  await w.run("question", "ask", "One", "First?", "--recommend", "Yes");
  assert.equal((await w.run("question", "remove", "Q1")).text, "Removed Q1 (One)");
  assert.match((await w.run("question", "ask", "Two", "Second?", "--recommend", "Yes")).text, /^Asked Q2/);
  await w.run("start", "Next run", "--replace");
  assert.match((await w.run("question", "ask", "Three", "Third?", "--recommend", "Yes")).text, /^Asked Q3/, "references stay unique across runs");
  const cases: Array<[string[], RegExp]> = [
    [["question", "ask", "T", "Q?", "--option", "A=One", "--option", "B=Two", "--recommend", "C"], /--recommend must be one of the option letters: A, B/],
    [["question", "ask", "T", "Q?"], /Missing --recommend \(the option you would pick\)/],
    [["question", "ask", "T", "Q?", "--option", "A=One", "--option", "a=Again", "--recommend", "A"], /Option A is given twice/],
    [["question", "ask", "T", "Q?", "--option", "One", "--recommend", "A"], /--option must look like/],
    [["question", "answer", "Q9", "A"], /No question Q9 in this run/],
    [["question", "remove", "Q1"], /No question Q1/],
  ];
  for (const [argv, message] of cases) {
    const result = await w.run(...argv);
    assert.equal(result.code, 1, argv.join(" "));
    assert.match(result.text, message);
  }
  await w.run("question", "ask", "Four", "Pick?", "--option", "A=One", "--option", "B=Two", "--recommend", "A");
  assert.match((await w.run("question", "answer", "Q4", "C")).text, /Q4 has options A, B, not C/);
});

test("deliverables are listed newest first with root-relative paths, their ticket, and a kind", async (t) => {
  const w = await screenshotRun(t);
  await mkdir(join(w.directory, ".scratch", "shots"), { recursive: true });
  const nested = join(w.directory, "packages", "app");
  await mkdir(nested, { recursive: true });
  assert.equal(
    (await w.run("deliverable", "add", "Browser check screenshots", ".scratch/shots", "--ticket", "T03")).text,
    "Added D1: Browser check screenshots",
  );
  const fromBelow = await runCli(["deliverable", "add", "Review report", "report.html", "--kind", "report"], {
    cwd: nested,
    now: () => minutes(1),
    out: () => {},
  });
  assert.equal(fromBelow, 0);
  await w.run("deliverable", "add", "Preview", "https://example.com/preview");
  await w.run("deliverable", "add", "Outside", "/tmp/elsewhere.png");
  const { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.deliverables.map(({ id, path, url, kind, ticketLabel }) => ({ id, path, url, kind, ticketLabel })),
    [
      { id: "D4", path: "/tmp/elsewhere.png", url: undefined, kind: "screenshot", ticketLabel: undefined },
      { id: "D3", path: undefined, url: "https://example.com/preview", kind: "link", ticketLabel: undefined },
      { id: "D2", path: "packages/app/report.html", url: undefined, kind: "report", ticketLabel: undefined },
      { id: "D1", path: ".scratch/shots/", url: undefined, kind: "folder", ticketLabel: "Task 03" },
    ],
  );
  assert.equal((await w.run("deliverable", "remove", "d2")).text, "Removed D2: Review report");
  assert.deepEqual(
    (await w.dashboard()).dashboard.deliverables.map((deliverable) => deliverable.id),
    ["D4", "D3", "D1"],
  );
  for (const [argv, message] of [
    [["deliverable", "add", "Bad", "ftp://example.com/x"], /Only http\(s\) URLs/],
    [["deliverable", "add", "Bad", "x.txt", "--kind", "video"], /--kind must be one of/],
    [["deliverable", "add", "Bad", "x.txt", "--ticket", "T09"], /No ticket T09/],
    [["deliverable", "remove", "D2"], /No deliverable D2/],
  ] as Array<[string[], RegExp]>) {
    const result = await w.run(...argv);
    assert.equal(result.code, 1, argv.join(" "));
    assert.match(result.text, message);
  }
});

test("activity notes list newest first and can be reworded or removed; the ticker sets and clears", async (t) => {
  const w = await screenshotRun(t);
  assert.equal((await w.run("activity", "add", "Dashboard set up.")).text, "Logged A1: Dashboard set up.");
  w.at(5);
  await w.run("activity", "add", "Ticket 03 moved to Fixes.");
  w.at(6);
  await w.run("activity", "add", "Typo");
  assert.equal((await w.run("activity", "update", "a2", "Ticket 03 moved to its Fixes stage.")).code, 0);
  await w.run("activity", "remove", "A3");
  assert.equal((await w.run("ticker", "set", "Running the browser check")).text, "Ticker: Running the browser check");
  let { dashboard } = await w.dashboard();
  assert.deepEqual(
    dashboard.activity.map(({ id, text, at }) => [id, text, at]),
    [
      ["A2", "Ticket 03 moved to its Fixes stage.", minutes(5).toISOString()],
      ["A1", "Dashboard set up.", minutes(0).toISOString()],
    ],
  );
  assert.deepEqual(dashboard.ticker, { text: "Running the browser check", since: minutes(6).toISOString() });
  await w.run("ticker", "clear");
  ({ dashboard } = await w.dashboard());
  assert.equal(dashboard.ticker, null);
  assert.match((await w.run("activity", "update", "A3", "Back")).text, /No activity A3 in this run\. Activity: A2, A1/);
  assert.match((await w.run("activity", "add", "Next")).text, /^Logged A4/);
});

test("bad lines are skipped and named while the rest of the dashboard renders", async (t) => {
  const w = await screenshotRun(t);
  const file = join(w.store, "progress.jsonl");
  const lines = (await readFile(file, "utf8")).split("\n");
  lines.splice(
    2,
    0,
    "{not json",
    JSON.stringify({ v: 2, ts: minutes(0).toISOString(), type: "ticket.add" }),
    JSON.stringify({ v: 1, ts: "yesterday", type: "ticket.add" }),
    "[]",
  );
  const text = lines.join("\n") + JSON.stringify({ v: 1, ts: minutes(1).toISOString(), type: "ticket.update", id: "T09", status: "done" }) + "\n";
  await writeFile(file, `${text}{"v":1,"ts":"2026-09-27T20:00:00.000Z","type":"ticket.upd`);
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.progress.percent, 56, "good lines still count");
  assert.deepEqual(
    dashboard.issues,
    [
      { line: 3, reason: "not valid JSON" },
      { line: 4, reason: "written by a newer version of the plugin (v2)" },
      { line: 5, reason: "invalid ticket.add event" },
      { line: 6, reason: "not a progress event" },
      { line: 13, reason: "unknown ticket T09" },
    ],
    "the unfinished last line is skipped without an issue",
  );
});

test("a new run shows a fresh dashboard while the old history stays in the file", async (t) => {
  const w = await screenshotRun(t);
  await w.run("question", "ask", "Old", "Old question?", "--recommend", "Yes");
  w.at(30);
  await w.run("start", "Second run", "--replace");
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.run?.title, "Second run");
  assert.deepEqual([dashboard.tickets, dashboard.questions.open, dashboard.stuck], [[], [], []]);
  assert.match((await w.run("ticket", "add", "Fresh", "--estimate", "5")).text, /^Added T01/, "ticket ids restart per run");
  const history = await readFile(join(w.store, "progress.jsonl"), "utf8");
  assert.match(history, /"title":"Loan Options"/);
});

test("concurrent writers never share an id or produce a broken line", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Busy");
  const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
  const spawned = Array.from({ length: 6 }, (_, index) =>
    promisify(execFile)(process.execPath, [cli, "ticket", "add", `Spawned ${index}`, "--estimate", "5"], { cwd: w.directory }),
  );
  const inProcess = Array.from({ length: 14 }, (_, index) =>
    runCli(["ticket", "add", `Local ${index}`, "--estimate", "5"], { cwd: w.directory, out: () => {} }),
  );
  await Promise.all([...spawned, ...inProcess]);
  const { dashboard } = await w.dashboard();
  const ids = dashboard.tickets.map((ticket) => ticket.id);
  assert.equal(ids.length, 20);
  assert.equal(new Set(ids).size, 20, "every ticket got its own id");
  assert.deepEqual(dashboard.issues, []);
  const text = await readFile(join(w.store, "progress.jsonl"), "utf8");
  assert.ok(
    text.endsWith("\n") &&
      text
        .trim()
        .split("\n")
        .every((line) => JSON.parse(line)),
  );
});

test("a lock left behind by a crashed command is taken over", { timeout: 30_000 }, async (t) => {
  const w = await worktree(t);
  const lock = join(w.store, "progress.jsonl.lock");
  await mkdir(lock, { recursive: true });
  // Older than the lock's stale threshold, which sits past the slowest thing a
  // live command does while holding it (#150 review).
  const old = new Date(Date.now() - 3 * 60_000);
  await utimes(lock, old, old);
  assert.equal((await w.run("start", "After crash")).code, 0);
});

// #293: the state root, each worktree's store and the log itself are private
// (700/600, like the attachments), and a folder or log an older version left
// world-readable is tightened by the next command instead of staying so.
test("the state root, store and log are private, and an upgrade tightens them again (#293)", async (t) => {
  if (process.platform === "win32") return;
  const w = await worktree(t);
  await w.run("start", "Private");
  const log = join(w.store, "progress.jsonl");
  const modeOf = async (path: string) => (await stat(path)).mode & 0o777;
  assert.equal(await modeOf(dirname(w.store)), 0o700, "the state root");
  assert.equal(await modeOf(w.store), 0o700, "the worktree store");
  assert.equal(await modeOf(log), 0o600, "the log");
  await chmod(dirname(w.store), 0o755);
  await chmod(w.store, 0o755);
  await chmod(log, 0o644);
  await w.run("activity", "add", "Tighten on open");
  assert.equal(await modeOf(dirname(w.store)), 0o700, "the state root is tightened on the next command");
  assert.equal(await modeOf(w.store), 0o700, "the store is tightened on the next command");
  assert.equal(await modeOf(log), 0o600, "the log is tightened on the next command");
});

// #293 acceptance: two CLI processes adding deliverables (whose copies run
// inside the lock) in a loop against one dashboard hand out unique ids and
// lose nothing.
test("two processes copying deliverables in a loop keep unique ids (#293)", { timeout: 60_000 }, async (t) => {
  const w = await worktree(t);
  await w.run("start", "Copies");
  const outside = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-sources-")));
  t.after(() => rm(outside, { recursive: true, force: true }));
  for (let index = 0; index < 6; index += 1) await writeFile(join(outside, `report-${index}.md`), `# Report ${index}\n`);
  const cli = fileURLToPath(new URL("./cli.ts", import.meta.url));
  const addLoop = async (indexes: number[]) => {
    const ids: string[] = [];
    for (const index of indexes) {
      const { stdout } = await promisify(execFile)(process.execPath, [cli, "deliverable", "add", `Report ${index}`, join(outside, `report-${index}.md`)], { cwd: w.directory });
      const match = /^Added (D\d+):/m.exec(stdout);
      assert.ok(match, stdout);
      ids.push(match[1]!);
    }
    return ids;
  };
  const ids = [...(await Promise.all([addLoop([0, 1, 2]), addLoop([3, 4, 5])])).flat()];
  assert.equal(new Set(ids).size, 6, "every copy got its own deliverable id");
  const { dashboard } = await w.dashboard();
  assert.equal(dashboard.deliverables.length, 6);
  assert.equal(new Set(dashboard.deliverables.map((deliverable) => deliverable.id)).size, 6);
  assert.deepEqual(dashboard.issues, []);
});

// #293: the worker's parsed-file cache is bounded, so a long-lived panel does
// not retain one parsed log per dashboard forever. Evicted entries simply
// parse again, so reads stay correct past the cap.
test("reading more dashboards than the cache holds stays correct (#293)", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-many-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const line = (title: string) => `${JSON.stringify({ v: 1, ts: "2026-12-10T10:00:00.000Z", type: "run.start", title })}\n`;
  const folders: string[] = [];
  for (let index = 0; index < 40; index += 1) {
    const folder = join(root, `dash-${index}`);
    await mkdir(folder);
    await writeFile(join(folder, "progress.jsonl"), line(`Run ${index}`));
    folders.push(folder);
    assert.equal((await readProgress(folder)).dashboard.run?.title, `Run ${index}`);
  }
  // The first dashboard was evicted long ago; a changed log still reads fresh.
  await writeFile(join(folders[0]!, "progress.jsonl"), line("Run zero, rewritten longer"));
  assert.equal((await readProgress(folders[0]!)).dashboard.run?.title, "Run zero, rewritten longer");
});

// #155: a terminal agent is given its session id only after it reports, so its
// environment has no session id when it asks. The terminal handle is there from
// the start, and it is what the panel needs to type the answer back.
test("a question asked from a terminal with no session records that terminal", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const asked = await runCli(["question", "ask", "Ship it", "Now?", "--option", "A=Yes", "--option", "B=No", "--recommend", "A"], {
    cwd: w.directory,
    terminalHandle: "term_abc123",
    out: () => {},
  });
  assert.equal(asked, 0);
  const events = (await readFile(join(w.store, "progress.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const question = events.find((event) => event.type === "question.ask");
  assert.equal(question.byTerminalId, "term_abc123", "the terminal is recorded as the asker");
  assert.equal(question.by, undefined, "there is no session to record, and none is invented");
});

test("show prints the dashboard as text for the agent", async (t) => {
  const w = await screenshotRun(t);
  await w.run("ticket", "update", "T03", "--stage", "Fixes");
  await w.run("question", "ask", "Row spacing", "Even out the spacing?", "--option", "A=Yes", "--option", "B=No", "--recommend", "B");
  await w.run("deliverable", "add", "Screenshots", ".scratch/shots/", "--ticket", "T03");
  await w.run("activity", "add", "Ticket 03 moved to Fixes.");
  const { code, text } = await runShow(w, 617);
  assert.equal(code, 0);
  assert.ok(text.startsWith(`Worktree: ${w.directory}\n`), "show names the worktree it read");
  assert.match(text, /56% of the points done, worked \S/, "the points done over every counted ticket, beside the time worked");
  for (const expected of [
    "Loan Options",
    "2 of 4 tasks done, 1 question waiting for you",
    "POSSIBLY STALE: no update for 10h 17m.",
    "No recent progress update",
    "Task 03: Ticket 03: no progress update for 10h 17m, since",
    // #229: the run has recorded nothing for over an hour, so the working time since its
    // last event is left out; it read "10h 17m of est 2h" before. Under a minute it reads its points alone.
    "T03  Working, Fixes stage  5 points  Ticket 03",
    "Q1 (Row spacing): Even out the spacing? You recommended B",
    "      B) No",
    "D1  Screenshots: .scratch/shots/, Task 03",
    "A1  Ticket 03 moved to Fixes.",
  ])
    assert.ok(text.includes(expected), `missing: ${expected}\n\n${text}`);
});

async function runShow(w: Awaited<ReturnType<typeof worktree>>, minute: number) {
  const output: string[] = [];
  const code = await runCli(["show"], { cwd: w.directory, now: () => minutes(minute), out: (line) => output.push(line) });
  return { code, text: output.join("\n") };
}

test("the launcher runs the command from the plugin folder it was installed from", async (t) => {
  const w = await worktree(t);
  const target = join(w.directory, "bin", "fishbone-progress");
  assert.equal(await runCli(["install-launcher", target], { cwd: w.directory, out: () => {} }), 0);
  const output: string[] = [];
  await runCli(["install-launcher", target], { cwd: w.directory, out: (line) => output.push(line) });
  assert.match(output[0]!, /already current/);
  const { FISHBONE_PROGRESS_PLUGIN_DIR: _, ...env } = process.env;
  const { stdout } = await promisify(execFile)(target, ["start", "Via launcher"], { cwd: w.directory, env });
  assert.equal(stdout.trim(), `Started run: Via launcher\n${WORK_AROUND_LINE}`);
  await assert.rejects(
    promisify(execFile)(target, ["show"], { cwd: w.directory, env: { ...env, FISHBONE_PROGRESS_PLUGIN_DIR: join(w.directory, "nowhere") } }),
    /isn't installed in Orca any more/,
  );
});

test("uninstall removes the command and the skill links the plugin wrote, and keeps progress", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-uninstall-"));
  const w = await worktree(t);
  const target = join(home, "bin", "fishbone-progress");
  const skillPaths = defaultSkillPaths(home);
  // What the panel's Install buttons write, and then the removal the directory's review asks for (#291).
  await installLauncher(target);
  await installSkill(skillPaths, pluginRoot());
  // A temp home and a PATH without skillshare: this run is about the agent folders.
  // The two are set in place, not by replacing process.env: os.homedir() reads the
  // environment the process started with, and only a set value reaches it.
  const { PATH } = process.env;
  const restoreHome = swapHome(home);
  process.env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  try {
    const output: string[] = [];
    assert.equal(await runCli(["uninstall", target], { cwd: w.directory, out: (line) => output.push(line) }), 0);
    for (const path of [target, ...skillPaths]) assert.ok(output.includes(`Removed ${path}`), `says it removed ${path}: ${output.join("\n")}`);
    assert.match(output.join("\n"), /Progress stays in ~\/\.local\/state\/fishbone-progress\//, "it says where progress stays");
    assert.match(output.join("\n"), /orca plugin uninstall lilykos\.fishbone-progress/, "and how to remove the plugin itself");
    for (const path of [target, ...skillPaths]) await assert.rejects(lstat(path), `${path} is gone`);

    const again: string[] = [];
    assert.equal(await runCli(["uninstall", target], { cwd: w.directory, out: (line) => again.push(line) }), 0);
    assert.match(again[0]!, /Nothing to remove/, "a second run finds nothing of this plugin's");

    const help: string[] = [];
    assert.equal(await runCli(["uninstall", "--help"], { cwd: w.directory, out: (line) => help.push(line) }), 0);
    assert.match(help[0]!, /^Usage: fishbone-progress uninstall \[path\]/, "uninstall has its own usage");
  } finally {
    restoreHome();
    process.env.PATH = PATH;
  }
});

test("uninstall leaves a command and a skill this plugin didn't write", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-uninstall-foreign-"));
  const w = await worktree(t);
  const target = join(home, "bin", "fishbone-progress");
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, "#!/bin/sh\necho mine\n");
  const skillPaths = defaultSkillPaths(home);
  for (const path of skillPaths) {
    await mkdir(path, { recursive: true });
    await writeFile(join(path, "SKILL.md"), "theirs\n");
  }
  const { PATH } = process.env;
  const restoreHome = swapHome(home);
  process.env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  try {
    const output: string[] = [];
    assert.equal(await runCli(["uninstall", target], { cwd: w.directory, out: (line) => output.push(line) }), 0);
    assert.match(output[0]!, /Nothing to remove/, "nothing here was this plugin's");
    assert.match(output.join("\n"), /Left alone, because this plugin didn't write them:/, "it names what it left");
    assert.equal(await readFile(target, "utf8"), "#!/bin/sh\necho mine\n", "another tool's command stays");
    for (const path of skillPaths) assert.equal(await readFile(join(path, "SKILL.md"), "utf8"), "theirs\n", "and so does another tool's skill");
  } finally {
    restoreHome();
    process.env.PATH = PATH;
  }
});

// #282: Orca's `current` is a file holding the hash, so the launcher names the plugin's
// folder and reads `current` when it runs (see installed-copy.test.ts for that run).
test("an installed copy's launcher names its plugin folder, and a development folder is used as is", () => {
  const hash = "a".repeat(64);
  assert.equal(
    launcherPluginDirectory(`/Users/j/Library/Application Support/orca/plugins/lilykos.progress/${hash}`),
    "/Users/j/Library/Application Support/orca/plugins/lilykos.progress",
  );
  assert.equal(launcherPluginDirectory("/Users/j/code/fishbone-progress"), "/Users/j/code/fishbone-progress");
  assert.equal(
    launcherPluginDirectory(`C:\\Users\\j\\AppData\\Roaming\\orca\\plugins\\lilykos.progress\\${hash}`),
    "C:\\Users\\j\\AppData\\Roaming\\orca\\plugins\\lilykos.progress",
  );
});

test("the launcher is installed only on request, updated when stale, and never replaces another file", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-home-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const path = defaultLauncherPath(home);
  assert.equal(path, join(home, ".local", "bin", "fishbone-progress"));
  const bin = join(home, ".local", "bin");
  assert.deepEqual(await launcherStatus(path, `/usr/bin:${bin}/`), { path, state: "missing", onPath: true });
  assert.equal(await installLauncher(path), true);
  assert.deepEqual(await launcherStatus(path, "/usr/bin"), { path, state: "current", onPath: false });
  assert.equal(await installLauncher(path), false, "a current launcher is left as is");
  await writeFile(path, `#!/usr/bin/env node\n// Written by the fishbone-progress Orca plugin. old\n`);
  assert.equal((await launcherStatus(path)).state, "outdated");
  assert.equal(await installLauncher(path), true);
  const other = join(bin, "other");
  await writeFile(other, "#!/bin/sh\necho mine\n");
  assert.equal((await launcherStatus(other)).state, "foreign");
  await assert.rejects(installLauncher(other), /was not written by this plugin/);
  assert.equal(await readFile(other, "utf8"), "#!/bin/sh\necho mine\n");
});

test("on Windows the launcher gets a .cmd beside it", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-windows-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const path = defaultLauncherPath(home);
  await mkdir(dirname(path), { recursive: true });
  const before = `@echo off\r\nrem Written by the fishbone-progress Orca plugin. Lets PowerShell and cmd run fishbone-progress.\r\nnode "%~dp0fishbone-progress" %*\r\nexit /b %errorlevel%\r\n`;
  await writeFile(`${path}.cmd`, before);
  assert.equal((await launcherStatus(path, "", "win32")).state, "outdated", "a .cmd that runs whatever node the folder has needs an update");
  assert.equal(await installLauncher(path, "win32"), true);
  const cmd = await readFile(`${path}.cmd`, "utf8");
  assert.ok(
    cmd.includes(`\r\n"${process.execPath}" "%~dp0fishbone-progress" %*\r\n`),
    `the .cmd names the Node that installed it, so cmd.exe never looks in the agent's folder for one:\n${cmd}`,
  );
  assert.doesNotMatch(cmd, /^node /m);
  assert.equal(await installLauncher(path, "win32"), false, "both files are current");
  await rm(`${path}.cmd`);
  assert.equal((await launcherStatus(path, "", "win32")).state, "outdated", "a launcher from before the .cmd needs an update");
  await writeFile(`${path}.cmd`, `@node "%~dp0fishbone-progress" %*\r\n`);
  assert.deepEqual(await launcherStatus(path, "", "win32"), { path: `${path}.cmd`, state: "foreign", onPath: false }, "names the file in the way");
  await assert.rejects(installLauncher(path, "win32"), /fishbone-progress\.cmd already exists/);

  const windowsPath = "C:\\Users\\Jane Doe\\.local\\bin\\fishbone-progress";
  assert.equal((await launcherStatus(windowsPath, "C:\\Windows;c:\\users\\jane doe\\.local\\bin\\", "win32")).onPath, true);
});

test("a local deliverable opens on the daemon host by id, only inside the worktree", async (t) => {
  const w = await screenshotRun(t);
  await mkdir(join(w.directory, "reports"), { recursive: true });
  await writeFile(join(w.directory, "reports", "review.pdf"), "%PDF");
  await w.run("deliverable", "add", "Review", "reports/review.pdf");
  await w.run("deliverable", "add", "Gone", "reports/missing.pdf");
  // A log written before recording copied outside files, or by hand.
  const away = await mkdtemp(join(tmpdir(), "fishbone-progress-away-"));
  t.after(() => rm(away, { recursive: true, force: true }));
  await writeFile(join(away, "outside.pdf"), "%PDF");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(5).toISOString(), type: "deliverable.add", id: "D3", title: "Outside", path: join(away, "outside.pdf"), kind: "file" })}\n`,
  );
  await w.run("deliverable", "add", "Preview", "https://example.com");
  const opened: string[] = [];
  const opener = async (path: string) => {
    opened.push(path);
  };
  const result = await openDeliverable(w.directory, "D1", opener);
  assert.equal(opened.length, 1);
  const copy = opened[0]!;
  assert.ok(copy.startsWith(join(w.store, "opens")), `the app is handed the plugin's own copy, not the worktree path (${copy})`);
  assert.equal(basename(copy), "review.pdf", "the app shows the file's own name");
  assert.equal(await readFile(copy, "utf8"), "%PDF", "the bytes it opens are the ones the handle proved");
  assert.deepEqual(result, { opened: copy });
  await assert.rejects(openDeliverable(w.directory, "D2", opener), /reports\/missing\.pdf no longer exists/);
  await assert.rejects(openDeliverable(w.directory, "D3", opener), /is outside this worktree/);
  await assert.rejects(openDeliverable(w.directory, "D4", opener), /No local deliverable D4/, "web links are not opened on the host");
  await assert.rejects(openDeliverable(w.directory, "D9", opener), /No local deliverable D9/);
  assert.equal(opened.length, 1);
});

test("a report recorded from outside the worktree is copied into the dashboard's own attachments, and previews", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "Ticket 01: Rename links", "--estimate", "30");
  // A reviewer's own scratchpad, the way an agent working in another worktree
  // records one: an absolute path that is not in this dashboard's worktree.
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  await writeFile(join(scratch, "t03-review.md"), "# Review of PR #870\n\nNo blockers.\n");
  const added = await w.run("deliverable", "add", "Review of PR #870", join(scratch, "t03-review.md"), "--ticket", "T01");
  assert.equal(added.code, 0, added.text);
  assert.match(added.text, /copied into this dashboard's attachments/);
  const { dashboard } = await readProgress(w.store);
  const recorded = dashboard.deliverables[0]!.path!;
  assert.equal(dirname(recorded), join(w.store, "attachments"), "the copy lives in the dashboard's own folder, outside the repo");
  assert.match(
    basename(recorded),
    /^t03-review-[0-9a-f]{8}-r\d+-D1\.md$/,
    "the name keeps the file's and the source path, and names the run and deliverable so no other run can share it",
  );
  assert.ok(!recorded.startsWith(scratch), "the recorded path is the copy, not the agent's scratchpad");
  const preview = await previewDeliverable(w.directory, "D1");
  assert.equal(preview.kind, "markdown");
  assert.match((preview as { markdown: string }).markdown, /No blockers\./);
  assert.equal(preview.kind === "markdown" && preview.path, await realpath(recorded));
  assert.equal(dashboard.deliverables[0]!.kind, "file", "the kind is still guessed from the recorded name");
  // The copy is what the panel reads, so the worker's scratchpad going away
  // (or being cleaned up) doesn't take the review with it.
  await rm(scratch, { recursive: true, force: true });
  assert.match(((await previewDeliverable(w.directory, "D1")) as { markdown: string }).markdown, /No blockers\./);
  const { files } = await handleGetRun({ workspaceId: "w", workspaceDirectory: w.directory, runId: (await readRuns(w.store)).runs[0]!.id }, {} as PluginHandlerContext);
  assert.deepEqual(files, [{ id: "D1", state: "present" }], "the run browser sees the copy as a file the panel can open");
});

test("a worktree path symlink to an external report is copied and previews", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const source = join(scratch, "linked.md");
  await writeFile(source, "# external report\n");
  await symlink(source, join(w.directory, "linked.md"));
  const added = await w.run("deliverable", "add", "Linked report", "linked.md");
  assert.equal(added.code, 0, added.text);
  assert.match(added.text, /copied into this dashboard's attachments/);
  assert.match((await previewDeliverable(w.directory, "D1") as { markdown: string }).markdown, /external report/);
});

test("recording outside the worktree refuses a folder and an oversized file, and warns about one that isn't there yet", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const away = await mkdtemp(join(tmpdir(), "fishbone-progress-away-"));
  t.after(() => rm(away, { recursive: true, force: true }));
  await mkdir(join(away, "shots"));
  const folder = await w.run("deliverable", "add", "Shots", join(away, "shots"));
  assert.equal(folder.code, 1, folder.text);
  assert.match(folder.text, /is a folder outside this worktree/);
  assert.match(folder.text, /Record the files instead/);
  await writeFile(join(away, "huge.pdf"), "%PDF");
  await truncate(join(away, "huge.pdf"), MAX_SNAPSHOT_BYTES + 1);
  const huge = await w.run("deliverable", "add", "Huge", join(away, "huge.pdf"));
  assert.equal(huge.code, 1, huge.text);
  assert.match(huge.text, /too large to copy into this dashboard/);
  const missing = await w.run("deliverable", "add", "Later", join(away, "not-written.md"));
  assert.equal(missing.code, 0, missing.text);
  assert.match(missing.text, /doesn't exist yet/);
  assert.match(missing.text, /deliverable import 'D1' --source .* --run '#\d+'/, "the hint names the run it was recorded in");
  const { dashboard } = await readProgress(w.store);
  assert.equal(dashboard.deliverables[0]!.path, join(away, "not-written.md"), "recorded as written, so the row still names it");
  await assert.rejects(previewDeliverable(w.directory, "D1"), /no longer exists/);
});

// #112 recheck (P2): a pending record from before any run has no run to name, and
// its id is reused by the first run — so it must offer no runnable command at all,
// or that command would quietly repair the first run's D1. The command refuses to
// record before a run, so such a record can only come from a log written elsewhere.
test("a pending record from before any run offers no command, and says how to record it under one", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const pending = join(scratch, "later.md");
  // No `start`: the command refuses, so the record is written straight into the log.
  const refused = await w.run("deliverable", "add", "Report", pending);
  assert.equal(refused.code, 1, refused.text);
  assert.match(refused.text, /No run yet\. Start one first: fishbone-progress start "<title>"/);
  await mkdir(w.store, { recursive: true });
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(0).toISOString(), type: "deliverable.add", id: "D1", title: "Report", path: pending, kind: "file" })}\n`,
  );

  // A direct import of that pre-run record is refused cleanly, with and without
  // --source: it used to crash (no run to name), and no runnable command may be
  // offered from a state where the id belongs to no run (#112 recheck).
  for (const extra of [[], ["--source", pending]]) {
    const direct = await w.run("deliverable", "import", "D1", ...extra);
    assert.equal(direct.code, 1, direct.text);
    assert.doesNotMatch(direct.text, /TypeError|at .*\.ts:\d+/, "a usage error, not a crash");
    assert.doesNotMatch(direct.text, /--source '/, "and nothing runnable is suggested");
    assert.match(direct.text, /No run yet\. Start one first: fishbone-progress start "<title>"/, "it says how to get a run");
    assert.match(direct.text, /Usage: fishbone-progress deliverable import/, "and ends with the command's usage");
  }
  assert.deepEqual(await readdir(join(w.store, "attachments")).catch(() => []), [], "nothing was copied");

  // The first run starts, reusing D1; the pre-run record is not part of it.
  await w.run("start", "First");
  const { dashboard } = await readProgress(w.store);
  assert.deepEqual(dashboard.deliverables, [], "a record made before any run is not in the run");
  // Which is why the pre-run id now names nothing: the run's D1 is its own.
  const none = await w.run("deliverable", "import", "D1");
  assert.equal(none.code, 1, none.text);
  assert.match(none.text, /No deliverable D1 in this run or an earlier one/);
  const inRun = await w.run("deliverable", "add", "Report", pending);
  assert.equal(inRun.code, 0, inRun.text);
  const said = inRun.text.match(/fishbone-progress deliverable import .*?--run '#\d+'/m);
  assert.ok(said, `the in-run hint names its run: ${inRun.text}`);

  // The file appears, and the hint repairs exactly the run that recorded it.
  await writeFile(pending, "# Review\n");
  const { readRuns: readTheRuns } = await import("./progress-file.ts");
  const run = (await readTheRuns(w.store)).runs[0]!;
  const argv = await argvThroughShell(t, said![0], w.directory);
  assert.deepEqual(argv.slice(5), ["--run", `#${run.id}`]);
  const repaired = await w.run(...(argv as [string, ...string[]]));
  assert.equal(repaired.code, 0, repaired.text);
  const { previewDeliverable } = await import("./open.ts");
  assert.equal((await previewDeliverable(w.directory, "D1", run.id)).kind, "markdown", "the run's pending D1 is readable");
  assert.deepEqual(await readdir(join(w.store, "attachments")).then((names) => names.filter((name) => name.endsWith(".md"))), [
    (await import("./snapshot.ts")).snapshotNameFor(pending, { runId: run.id, deliverableId: "D1" }),
  ], "one copy, for that run and deliverable");
});

// #112 recheck (P2): the hint a pending `add` prints is deferred — the operator
// runs it once the file exists, possibly after another run has started. It has to
// name the run the deliverable was recorded in, or it repairs whichever run's D1
// the id resolves to by then.
test("a deferred add hint names its run, and a delayed retry repairs that run", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const pending = join(scratch, "later.md");
  // The same not-yet-written path is recorded as D1 in two runs.
  await w.run("start", "Repeat");
  const first = await w.run("deliverable", "add", "Report", pending);
  assert.equal(first.code, 0, first.text);
  const firstSaid = first.text.match(/fishbone-progress deliverable import .*?--run '#\d+'/m);
  assert.ok(firstSaid, first.text);
  await w.run("finish", "done");
  await w.run("start", "Repeat");
  const second = await w.run("deliverable", "add", "Report", pending);
  assert.equal(second.code, 0, second.text);
  const secondSaid = second.text.match(/fishbone-progress deliverable import .*?--run '#\d+'/m);
  assert.ok(secondSaid, second.text);
  await w.run("finish", "done");
  // A later run takes the live slot; the file appears only afterwards.
  await w.run("start", "Release");
  await writeFile(pending, "# Review\n");

  const { readRuns: readTheRuns } = await import("./progress-file.ts");
  const runs = (await readTheRuns(w.store)).runs;
  const repeats = runs.filter((run) => run.title === "Repeat").sort((a, b) => a.id - b.id);
  const runOne = repeats[0]!;
  const runTwo = repeats[1]!;
  const argvOne = await argvThroughShell(t, firstSaid![0], w.directory);
  const argvTwo = await argvThroughShell(t, secondSaid![0], w.directory);
  assert.deepEqual(argvOne.slice(5), ["--run", `#${runOne.id}`], "the first run's hint names the first run");
  assert.deepEqual(argvTwo.slice(5), ["--run", `#${runTwo.id}`], "the second run's hint names the second run");

  // The delayed retry of the first hint repairs run one — and only it.
  const repaired = await w.run(...(argvOne as [string, ...string[]]));
  assert.equal(repaired.code, 0, repaired.text);
  const { previewDeliverable } = await import("./open.ts");
  const { snapshotNameFor } = await import("./snapshot.ts");
  assert.equal((await previewDeliverable(w.directory, "D1", runOne.id)).kind, "markdown", "run one's D1 reads");
  await assert.rejects(previewDeliverable(w.directory, "D1", runTwo.id), /is outside this worktree/, "the other run's pending D1 was not repaired");
  const copies = await readdir(join(w.store, "attachments"));
  assert.ok(copies.includes(snapshotNameFor(pending, { runId: runOne.id, deliverableId: "D1" })), `the copy is run one's: ${copies.join(", ")}`);
  assert.ok(!copies.includes(snapshotNameFor(pending, { runId: runTwo.id, deliverableId: "D1" })), "and nothing was copied for the other run");
});

test("deliverable import copies a report recorded before the fix, and keeps its review", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await w.run("ticket", "add", "Ticket 03: Review", "--estimate", "30");
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  await writeFile(join(scratch, "t03-review.md"), "# Review\n\nTwo nits.\n");
  // Exactly what the Verbatim dashboard holds: recorded from a worker's own
  // worktree, pointed at a scratchpad outside the dashboard's worktree.
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${[
      { v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Review of PR #870", path: join(scratch, "t03-review.md"), ticket: "T01", kind: "file" },
      { v: 1, ts: minutes(3).toISOString(), type: "deliverable.review", id: "D1", state: "reviewed" },
    ]
      .map((event) => JSON.stringify(event))
      .join("\n")}\n`,
  );
  await assert.rejects(previewDeliverable(w.directory, "D1"), /is outside this worktree/);
  const imported = await w.run("deliverable", "import", "D1", "--source", await realpath(join(scratch, "t03-review.md")));
  assert.equal(imported.code, 0, imported.text);
  assert.match(imported.text, /Imported D1: .*copied .* into this dashboard's attachments/);
  const { dashboard } = await readProgress(w.store);
  const deliverable = dashboard.deliverables.find((entry) => entry.id === "D1")!;
  assert.equal(dirname(deliverable.path!), join(w.store, "attachments"));
  assert.equal(deliverable.review?.state, "reviewed", "the owner's review stays on the deliverable");
  assert.equal(deliverable.title, "Review of PR #870");
  assert.match(((await previewDeliverable(w.directory, "D1")) as { markdown: string }).markdown, /Two nits\./);
  const opener = async () => {};
  await openDeliverable(w.directory, "D1", opener);
});

test("a report recorded in a finished run is repaired too, and that run's record is left as written", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const report = join(scratch, "t03-review.md");
  await writeFile(report, "# Review\n\nShips as it is.\n");
  await w.run("start", "Phase 1: rename");
  await w.run("ticket", "add", "Ticket 03: Review", "--estimate", "30", "--status", "done");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Review of PR #870", path: report, ticket: "T01", kind: "file" })}\n`,
  );
  await w.run("finish", "The rename is in");
  await w.run("start", "Phase 2: verify");
  const runs = (await readRuns(w.store)).runs;
  const recorded = join(w.store, "progress.jsonl");
  const before = await readFile(recorded, "utf8");
  const finishedRun = runs.find((run) => run.title.startsWith("Phase 1"))!;
  assert.deepEqual(
    (await handleGetRun({ workspaceId: "w", workspaceDirectory: w.directory, runId: finishedRun.id }, {} as PluginHandlerContext)).files,
    [{ id: "D1", state: "outside" }],
    "an earlier run's report is outside the worktree, as recorded",
  );
  // The run browser reads a deliverable through its own run, so the report is
  // inspectable there once it is a copy — and the live run's ids never leak in.
  await assert.rejects(previewDeliverable(w.directory, "D1", finishedRun.id), /is outside this worktree/);
  await assert.rejects(previewDeliverable(w.directory, "D1"), /No local deliverable D1/);
  const imported = await w.run("deliverable", "import", "D1", "--source", await realpath(report));
  assert.equal(imported.code, 0, imported.text);
  assert.match(imported.text, /Copied .* into this dashboard's attachments, for the run "Phase 1: rename"/);
  assert.equal(await readFile(recorded, "utf8"), before, "a finished run's log is left exactly as written");
  assert.deepEqual(
    (await handleGetRun({ workspaceId: "w", workspaceDirectory: w.directory, runId: finishedRun.id }, {} as PluginHandlerContext)).files,
    [{ id: "D1", state: "present" }],
    "the run browser reads the copy by the name the run recorded",
  );
  const archived = await previewDeliverable(w.directory, "D1", finishedRun.id);
  assert.equal(archived.kind, "markdown");
  assert.match((archived as { markdown: string }).markdown, /Ships as it is\./, "the archived run's report can be read from its own run");
  await assert.rejects(previewDeliverable(w.directory, "D1", 999), /That run isn't in this worktree's progress file any more/);
  // The copy is named for that run and deliverable, so another run recording the
  // same source can never be read as this one's report (#112 review).
  const copy = join(w.store, "attachments", snapshotNameFor(report, { runId: finishedRun.id, deliverableId: "D1" }));
  assert.equal(await readFile(copy, "utf8"), "# Review\n\nShips as it is.\n", "the report is safe in the dashboard's own folder");
  // The copy answers for that one path only: another path outside is still
  // refused, so a copied report never becomes a way to read anything else.
  const other = join(scratch, "other.md");
  await writeFile(other, "# Other\n");
  assert.deepEqual(resolveRecordedFile(w.directory, other), { state: "outside" });
  assert.deepEqual(resolveRecordedFile(w.directory, join(scratch, "gone.md")), { state: "missing" });
});

test("deliverable import names an earlier run when the live one reuses the id", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const report = join(scratch, "t03-review.md");
  await writeFile(report, "# Review\n\nTwo nits.\n");
  await w.run("start", "Phase 1: review");
  await w.run("ticket", "add", "Ticket 03: Review", "--estimate", "30", "--status", "done");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Review of PR #870", path: report, ticket: "T01", kind: "file" })}\n`,
  );
  await w.run("finish", "Reviewed");
  await w.run("start", "Phase 2: release");
  await mkdir(join(w.directory, "reports"));
  await writeFile(join(w.directory, "reports", "live.md"), "# Live\n");
  await w.run("deliverable", "add", "Live report", "reports/live.md");

  // Without --run the id in the run the panel shows wins: it is already readable.
  const shadowed = await w.run("deliverable", "import", "D1", "--source", await realpath(report));
  assert.equal(shadowed.code, 1, shadowed.text);
  assert.match(shadowed.text, /D1 already points inside this worktree/);
  const typo = await w.run("deliverable", "import", "D1", "--source", report, "--run", "no such run");
  assert.equal(typo.code, 1, typo.text);
  assert.match(typo.text, /No run matches "no such run"\. Runs: "Phase 2: release", "Phase 1: review"/);
  const absent = await w.run("deliverable", "import", "D5", "--run", "1");
  assert.equal(absent.code, 1, absent.text);
  assert.match(absent.text, /The run "Phase 2: release" has no deliverable D5\. Its deliverables: D1\./);

  const before = await readFile(join(w.store, "progress.jsonl"), "utf8");
  const archived = await w.run("deliverable", "import", "D1", "--source", await realpath(report), "--run", "2");
  assert.equal(archived.code, 0, archived.text);
  assert.match(archived.text, /Copied .* into this dashboard's attachments, for the run "Phase 1: review"/);
  assert.equal(await readFile(join(w.store, "progress.jsonl"), "utf8"), before, "an earlier run's log is left as written");
  const runs = (await readRuns(w.store)).runs;
  const phase1 = runs.find((run) => run.title.startsWith("Phase 1"))!;
  const preview = await previewDeliverable(w.directory, "D1", phase1.id);
  assert.equal(preview.kind, "markdown");
  assert.match((preview as { markdown: string }).markdown, /Two nits\./);
  assert.equal((await readProgress(w.store)).dashboard.deliverables.find((entry) => entry.id === "D1")!.path, "reports/live.md", "the live run's D1 is untouched");
});

test("deliverable import refuses a link, a file that is already readable, and one that is gone", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await mkdir(join(w.directory, "reports"));
  await writeFile(join(w.directory, "reports", "kept.md"), "# Kept\n");
  await w.run("deliverable", "add", "Kept", "reports/kept.md");
  await w.run("deliverable", "add", "Site", "https://example.com/pr/870");
  const nothingToCopy = await w.run("deliverable", "import", "D1");
  assert.equal(nothingToCopy.code, 1, nothingToCopy.text);
  assert.match(nothingToCopy.text, /D1 already points inside this worktree/, "a file the panel can already read needs no confirmed source");
  const quote = await w.run("deliverable", "import", "D1", "--source", "reports/kept.md");
  assert.equal(quote.code, 1, quote.text);
  assert.match(quote.text, /D1 already points inside this worktree/);
  const link = await w.run("deliverable", "import", "D2");
  assert.equal(link.code, 1, link.text);
  assert.match(link.text, /D2 is a link, so it has no file to copy/);
  const away = await mkdtemp(join(tmpdir(), "fishbone-progress-away-"));
  t.after(() => rm(away, { recursive: true, force: true }));
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(4).toISOString(), type: "deliverable.add", id: "D3", title: "Gone", path: join(away, "gone.md"), kind: "file" })}\n`,
  );
  const unconfirmed = await w.run("deliverable", "import", "D3");
  assert.equal(unconfirmed.code, 1, unconfirmed.text);
  assert.match(unconfirmed.text, /D3 was recorded at .*gone\.md/, "a log never picks the file on its own");
  assert.match(unconfirmed.text, /--source /, "the command says how to confirm it");
  const wrong = await w.run("deliverable", "import", "D3", "--source", join(w.directory, "reports", "kept.md"));
  assert.equal(wrong.code, 1, wrong.text);
  assert.match(wrong.text, /D3 was recorded at .*gone\.md, not .*kept\.md\. Nothing was copied\./);
  assert.equal(existsSync(join(w.store, "attachments", snapshotName(join(away, "gone.md")))), false, "a refused source copies nothing");
  assert.deepEqual(await readdir(join(w.store, "attachments")).catch(() => []), [], "nothing else was copied either");
  const gone = await w.run("deliverable", "import", "D3", "--source", join(away, "gone.md"));
  assert.equal(gone.code, 1, gone.text);
  assert.match(gone.text, /no longer exists, so there is nothing to copy/);
  assert.match(gone.text, /deliverable add/);
  const { dashboard } = await readProgress(w.store);
  assert.equal(dashboard.deliverables.find((entry) => entry.id === "D1")!.path, "reports/kept.md", "nothing changed");
});

// #112 recheck (P2): an argument that starts with `=` is a command name to zsh
// (`=ls` expands), so no generated word is ever left bare — and the shell hands
// back exactly what was generated.
test("a generated command quotes every word, including one that starts with =", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const equals = join(scratch, "=ls");
  await writeFile(equals, "# Review\n");
  await w.run("start", "Run");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "=title", path: equals, kind: "file" })}\n`,
  );
  const suggested = await w.run("deliverable", "import", "D1");
  assert.equal(suggested.code, 1, suggested.text);
  const said = suggested.text.match(/Copy it with: (fishbone-progress deliverable import .*)$/m);
  assert.ok(said, suggested.text);
  // The interpolated values are quoted, so a `=cmd` is text: the only bare
  // words left are the command, its subcommand and its own flag names.
  const words = said![1]!.split(" ").filter(Boolean);
  assert.deepEqual(words.slice(0, 3), ["fishbone-progress", "deliverable", "import"]);
  assert.equal(words[3], "'D1'", "the id is quoted");
  assert.equal(words[4], "--source", "the flag is the command's own word");
  assert.match(words[5]!, /^'.*'$/, "and the `=`-leading source is one quoted word");
  const sandbox = await mkdtemp(join(tmpdir(), "fishbone-progress-cwd-"));
  t.after(() => rm(sandbox, { recursive: true, force: true }));
  const { readRuns: readRunsNow } = await import("./progress-file.ts");
  const live = (await readRunsNow(w.store)).runs[0]!;
  const argv = await argvThroughShell(t, said![1]!, sandbox);
  assert.deepEqual(
    argv,
    ["deliverable", "import", "D1", "--source", await realpath(equals), "--run", `#${live.id}`],
    "the `=`-leading word arrives as itself, and the run is named by its id",
  );
  assert.ok(argv.every((word) => !word.startsWith("/bin/")), "and never turned into a command's path");
});

// #112 recheck (P1): the live dashboard and the id of the run it belongs to are
// one answer from one snapshot. Read separately, a run starting between them
// paired one run's D1 with the next run's copy scope.
test("the live dashboard and its run id come from one log snapshot", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const report = join(scratch, "report.md");
  await writeFile(report, "# One\n");
  await w.run("start", "First");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Report", path: report, kind: "file" })}\n`,
  );
  await w.run("finish", "done");
  const log = join(w.store, "progress.jsonl");
  const runsBefore = (await readRuns(w.store)).runs;
  // A new run, reusing D1 for the same recorded path, starts after the snapshot
  // was parsed: the answer must still be the pair that was read.
  const live = await readLive(w.store, minutes(5), {
    afterParse() {
      appendFileSync(
        log,
        `${JSON.stringify({ v: 1, ts: minutes(4).toISOString(), type: "run.start", title: "Second" })}\n` +
          `${JSON.stringify({ v: 1, ts: minutes(4).toISOString(), type: "deliverable.add", id: "D1", title: "Report two", path: report, kind: "file" })}\n`,
      );
    },
  });
  assert.equal(live.dashboard.run?.title, "First", "the dashboard is the snapshot that was read");
  assert.equal(live.runId, runsBefore.find((run) => run.title === "First")!.id, "and the id is that same run's");
  assert.equal(live.dashboard.deliverables[0]!.title, "Report", "its D1 is the snapshot's D1");
  // The next read is a new snapshot, and the pair moves together.
  const next = await readLive(w.store, minutes(6));
  assert.equal(next.dashboard.run?.title, "Second");
  assert.notEqual(next.runId, live.runId, "the new run gets its own id");
  assert.equal(next.dashboard.deliverables[0]!.title, "Report two");
});

// #112 recheck (P1): the path the operator was shown is a spelling, while the
// file it names is what gets stat-ed and copied. A worktree-relative record read
// from a subdirectory used to be stat-ed and copied against the process cwd, so
// the confirmation was about one file and the copy could be another.
test("a relative recorded source is confirmed and copied by its canonical path, not the process cwd", async (t) => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-base-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, "worktree");
  await mkdir(join(root, "sub"), { recursive: true });
  await git(root, "init", "-q");
  const report = join(base, "report.md");
  await writeFile(report, "# Review one\n");
  const store = outsideDirectory(root);
  // A legacy record: a path relative to the worktree that steps out of it.
  await runCli(["start", "Legacy"], { cwd: root, out: () => {} });
  await appendFile(
    join(store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Report", path: "../report.md", kind: "file" })}\n`,
  );
  // A decoy where the cwd-relative spelling would land: the worktree's own
  // report.md, which is not the file the record names.
  await writeFile(join(root, "report.md"), "# Decoy\n");
  const asked: string[] = [];
  const refused = await runCli(["deliverable", "import", "D1"], { cwd: join(root, "sub"), out: (line) => asked.push(line) });
  assert.equal(refused, 1, "the first try asks for --source");
  assert.match(asked.join("\n"), /--source/);
  // The operator names the path the run recorded (the spelling); the command
  // stats and copies the canonical file that spelling resolves to against the
  // worktree, not against wherever it happens to run. The working directory is
  // moved to a subfolder for the call: resolving the spelling against it lands
  // on the worktree's own report.md, which is not the file the record names.
  const here = process.cwd();
  process.chdir(join(root, "sub"));
  let imported: number;
  try {
    imported = await runCli(["deliverable", "import", "D1", "--source", "../report.md"], { cwd: join(root, "sub"), out: () => {} });
  } finally {
    process.chdir(here);
  }
  assert.equal(imported, 0, "the recorded spelling is accepted");
  const { dashboard } = await readProgress(store);
  const copy = dashboard.deliverables[0]!.path!;
  assert.match(await readFile(copy, "utf8"), /# Review one/, "the file the record names is the file copied");
  assert.doesNotMatch(await readFile(copy, "utf8"), /Decoy/, "not the file the cwd-relative spelling would reach");
});

// #112 recheck (P1): no confirmed regular file, no import — the rootless copy
// reader is never called on a name it would resolve again.
test("an import refuses a source that is missing or not a regular file, and copies nothing", { skip: process.platform === "win32" }, async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const pipe = join(scratch, "report.md");
  execFileSync("mkfifo", [pipe]);
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Pipe", path: pipe, kind: "file" })}\n`,
  );
  const special = await w.run("deliverable", "import", "D1", "--source", await realpath(pipe));
  assert.equal(special.code, 1, special.text);
  assert.match(special.text, /isn't a regular file/, "a pipe is refused, not opened");
  const gone = join(scratch, "gone.md");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(3).toISOString(), type: "deliverable.add", id: "D2", title: "Gone", path: gone, kind: "file" })}\n`,
  );
  const missing = await w.run("deliverable", "import", "D2", "--source", await realpath(gone).catch(() => gone));
  assert.equal(missing.code, 1, missing.text);
  assert.match(missing.text, /no longer exists, so there is nothing to copy/);
  assert.deepEqual(await readdir(join(w.store, "attachments")).catch(() => []), [], "nothing was copied");
});

test("the panel reads only inside the worktree or the dashboard's own attachments folder", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const away = await mkdtemp(join(tmpdir(), "fishbone-progress-away-"));
  t.after(() => rm(away, { recursive: true, force: true }));
  await writeFile(join(away, "secret.md"), "# Secret\n");
  await mkdir(join(w.store, "attachments"), { recursive: true });
  await symlink(join(away, "secret.md"), join(w.store, "attachments", "link.md"));
  const record = (id: string, path: string) =>
    appendFile(join(w.store, "progress.jsonl"), `${JSON.stringify({ v: 1, ts: minutes(5).toISOString(), type: "deliverable.add", id, title: id, path, kind: "file" })}\n`);
  await record("D1", join(away, "secret.md"));
  await record("D2", join(w.store, "progress.jsonl"));
  await record("D3", join(w.store, "attachments", "link.md"));
  await record("D4", join(w.store, "attachments", "..", "progress.jsonl"));
  for (const id of ["D1", "D2", "D3", "D4"]) {
    await assert.rejects(previewDeliverable(w.directory, id), /is outside this worktree, so it was not previewed/, `${id} is refused`);
    await assert.rejects(openDeliverable(w.directory, id, async () => {}), /is outside this worktree, so it was not opened/, `${id} never opens`);
  }
});

test("only files whose default app shows them open on the host, and the panel offers Open for exactly those", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const shown = [
    "shot.png",
    "photo.JPG",
    "demo.mp4",
    "clip.mov",
    "voice.mp3",
    "take.wav",
    "spec.pdf",
    "notes.txt",
    "README.md",
    "data.json",
    "rows.csv",
    "run.log",
  ];
  const refused = [
    "run.command",
    "report.bat",
    "setup.exe",
    "build.sh",
    "launch.desktop",
    "tool.jar",
    "script.js",
    "macro.docm",
    "page.html",
    "page.htm",
    "logo.svg",
    "plain",
  ];
  for (const name of [...shown, ...refused]) await writeFile(join(w.directory, name), "x");
  await mkdir(join(w.directory, "Tool.app", "Contents"), { recursive: true });
  await mkdir(join(w.directory, "shots.png"));
  // A link named like a picture that leads to a script opens as the script would.
  await symlink(join(w.directory, "run.command"), join(w.directory, "cover.png"));
  const all = [...shown, ...refused, "Tool.app/", "shots.png/", "cover.png"];
  for (const name of all) await w.run("deliverable", "add", name, name);
  const { dashboard } = await w.dashboard();
  const opened: string[] = [];
  const outcomes: Record<string, boolean> = {};
  for (const deliverable of dashboard.deliverables) {
    const result = await openDeliverable(w.directory, deliverable.id, async (path) => {
      opened.push(basename(path));
    }).then(
      () => true,
      (error: Error) => {
        assert.match(error.message, /^fishbone Progress opens only images, video, audio, PDFs and text files, not /);
        return false;
      },
    );
    outcomes[deliverable.title] = result;
  }
  assert.deepEqual(opened.toSorted(), shown.toSorted(), "nothing that can run, and no page or folder, reaches the default app");
  for (const deliverable of dashboard.deliverables) {
    const attachment = deliverableAttachment(deliverable);
    assert.equal(
      !isFolder(attachment) && opensOnHost(attachment.path!),
      outcomes[deliverable.title] || deliverable.title === "cover.png",
      `the panel and the server agree on ${deliverable.title}`,
    );
  }
});

test("a folder deliverable previews as its files, each found by the folder's id", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const shots = join(w.directory, "shots");
  await mkdir(join(shots, "older"), { recursive: true });
  await writeFile(join(shots, "step 10.md"), "# Ten");
  await writeFile(join(shots, "step 2.md"), "# Two");
  await writeFile(join(shots, ".DS_Store"), "");
  await writeFile(join(shots, "older", "first.md"), "# First");
  await w.run("deliverable", "add", "Screenshots", "shots/");
  await w.run("question", "ask", "Pick", "Which one?", "--recommend", "A", "--file", "shots=All of them");
  const { dashboard } = await w.dashboard();
  const folder = deliverableAttachment(dashboard.deliverables[0]!);
  assert.equal(canPreview(folder, { browser: false }), true, "pressing a folder opens it in Paseo, not on the computer running Paseo");
  const listed = await previewDeliverable(w.directory, "D1");
  assert.deepEqual(
    listed,
    {
      kind: "folder",
      entries: [
        { name: "older", folder: true },
        { name: "step 2.md", folder: false },
        { name: "step 10.md", folder: false },
      ],
      truncated: false,
    },
    "folders first, numbers in order, hidden files left out",
  );
  const files = folderAttachments(folder, listed.kind === "folder" ? listed.entries : []);
  assert.deepEqual(
    files.map((file) => [file.ref, file.path]),
    [
      ["D1/older", "shots/older/"],
      ["D1/step 2.md", "shots/step 2.md"],
      ["D1/step 10.md", "shots/step 10.md"],
    ],
  );
  assert.ok(
    files.every((file) => canPreview(file, { browser: false })),
    "a folder and its text files preview on any screen",
  );
  assert.equal(findAttachment(dashboard, "Q1.1")?.path, "shots/", "a folder given without a slash is stored as one, so it lists too");
  assert.deepEqual(await previewDeliverable(w.directory, "D1/step 2.md"), { kind: "markdown", markdown: "# Two", bytes: 5, truncated: false, path: await realpath(join(w.directory, "shots/step 2.md")) });
  assert.deepEqual(await previewDeliverable(w.directory, "D1/older"), { kind: "folder", entries: [{ name: "first.md", folder: false }], truncated: false });
  assert.deepEqual(await previewDeliverable(w.directory, "D1/older/first.md"), { kind: "markdown", markdown: "# First", bytes: 7, truncated: false, path: await realpath(join(w.directory, "shots/older/first.md")) });
  const opened: string[] = [];
  await openDeliverable(w.directory, "D1/older/first.md", async (path) => {
    opened.push(path);
  });
  assert.equal(opened.length, 1);
  assert.equal(basename(opened[0]!), "first.md");
  assert.equal(await readFile(opened[0]!, "utf8"), "# First", "a file inside a folder opens as its own copy too");
});

test("a file inside a folder deliverable can't step out of the folder or the worktree", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await mkdir(join(w.directory, "shots"));
  await writeFile(join(w.directory, "secret.md"), "# Secret");
  const away = await mkdtemp(join(tmpdir(), "fishbone-progress-away-"));
  t.after(() => rm(away, { recursive: true, force: true }));
  await writeFile(join(away, "x.md"), "# Away");
  await symlink(join(away, "x.md"), join(w.directory, "shots", "link.md"));
  await w.run("deliverable", "add", "Screenshots", "shots/");
  await assert.rejects(previewDeliverable(w.directory, "D1/../secret.md"), /secret\.md is outside shots\//);
  await assert.rejects(
    previewDeliverable(w.directory, `D1/${join(w.directory, "secret.md")}`),
    /^Error: shots\/.+\/secret\.md no longer exists/,
    "an absolute path is read inside the folder",
  );
  await assert.rejects(previewDeliverable(w.directory, "D1/link.md"), /shots\/link\.md is outside this worktree/);
  await assert.rejects(
    openDeliverable(w.directory, "D9/a.md", async () => {}),
    /No local deliverable D9/,
  );
});

// #150 review: the folder check was lexical, so a symlink to a *sibling* inside
// the same worktree passed it and the panel could browse outside the recorded
// folder — including into .git. The recorded folder is now resolved as well.
test("a symlink inside a folder deliverable cannot reach a sibling or .git", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await mkdir(join(w.directory, "shots"));
  await mkdir(join(w.directory, "private"));
  await writeFile(join(w.directory, "private", "secret.md"), "# Secret");
  await mkdir(join(w.directory, ".git"), { recursive: true });
  await writeFile(join(w.directory, ".git", "config"), "[core]");
  await symlink(join(w.directory, "private"), join(w.directory, "shots", "sibling"));
  await symlink(join(w.directory, ".git"), join(w.directory, "shots", "gitlink"));
  await w.run("deliverable", "add", "Screenshots", "shots/");
  await assert.rejects(
    previewDeliverable(w.directory, "D1/sibling/secret.md"),
    /outside shots\//,
    "a sibling directory reached through a link is still outside the folder",
  );
  await assert.rejects(previewDeliverable(w.directory, "D1/gitlink/config"), /outside shots\//, ".git is not reachable through a folder");
  await assert.rejects(openDeliverable(w.directory, "D1/sibling/secret.md", async () => {}), /outside shots\//);
});

// #150 review, second pass: a child swapped for a sibling link after the folder
// pre-check is refused end to end. (Today the open's own identity check catches
// this; the folder root it is given as well is belt and braces, and this test
// documents the behaviour rather than the wiring.)
test("a folder child swapped for a sibling link after the check is refused", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await mkdir(join(w.directory, "shots"));
  await mkdir(join(w.directory, "private"));
  await writeFile(join(w.directory, "shots", "figure.md"), "# Figure");
  await writeFile(join(w.directory, "private", "secret.md"), "# Secret");
  await w.run("deliverable", "add", "Screenshots", "shots/");
  await assert.rejects(
    previewDeliverable(w.directory, "D1/figure.md", undefined, {
      beforeOpen() {
        renameSync(join(w.directory, "shots", "figure.md"), join(w.directory, "shots", "figure.orig.md"));
        symlinkSync(join(w.directory, "private", "secret.md"), join(w.directory, "shots", "figure.md"));
      },
    }),
    /outside shots\//,
    "a swap after the check is refused end to end",
  );
});

test("a folder with more entries than the preview lists says it stopped", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await mkdir(join(w.directory, "logs"));
  await Promise.all(Array.from({ length: MAX_FOLDER_ENTRIES + 1 }, (_, index) => writeFile(join(w.directory, "logs", `${index}.log`), "")));
  await w.run("deliverable", "add", "Logs", "logs/");
  const listed = await previewDeliverable(w.directory, "D1");
  assert.equal(listed.kind === "folder" && listed.entries.length, MAX_FOLDER_ENTRIES);
  assert.equal(listed.kind === "folder" && listed.truncated, true);
});

test("files open on macOS and Windows only: any other host says it can't open files, and the preview hides Open", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await writeFile(join(w.directory, "report.pdf"), "%PDF");
  await w.run("deliverable", "add", "Report", "report.pdf");
  await assert.rejects(openDeliverable(w.directory, "D1", hostOpener("freebsd")), { message: `Can't open files on ${hostname()}` });
  assert.equal(canOpenFiles("freebsd"), false, "not macOS or Windows, whatever the desktop");
  assert.equal(canOpenFiles("darwin"), true);
  assert.equal(canOpenFiles("win32"), true);
});

test("every screen gives an attachment the same icon, and SVGs preview only where a browser draws them", async (t) => {
  const w = await screenshotRun(t);
  await w.run("deliverable", "add", "Findings", "notes/findings.md", "--kind", "report");
  await w.run("deliverable", "add", "Logo", "art/logo.svg");
  await w.run("question", "ask", "Logo", "Which logo?", "--recommend", "A", "--file", "art/logo.svg=Current");
  const { dashboard } = await readProgress(w.store);
  const report = findAttachment(dashboard, dashboard.deliverables.find((entry) => entry.title === "Findings")!.id)!;
  assert.equal(attachmentIcon(report), "FileChartColumn", "the recorded kind wins over the extension, wherever the deliverable is listed");
  assert.equal(attachmentIcon(deliverableAttachment(dashboard.deliverables.find((entry) => entry.title === "Findings")!)), "FileChartColumn");
  const logo = dashboard.deliverables.find((entry) => entry.title === "Logo")!;
  assert.equal(logo.kind, "screenshot");
  const questionFile = findAttachment(dashboard, `${dashboard.questions.open[0]!.id}.1`)!;
  assert.deepEqual([questionFile.title, questionFile.path, attachmentIcon(questionFile)], ["Current", "art/logo.svg", "Image"]);
  assert.equal(canPreview(questionFile, { browser: true }), true);
  assert.equal(canPreview(questionFile, { browser: false }), false, "phone apps can't draw SVG");
  assert.equal(canPreview({ ref: "D9", title: "Shot", path: "a.png" }, { browser: false }), true);
});

test("a Markdown deliverable previews with its links pointed at its own folder, and MDX stays plain", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const workspace = join(w.directory, "app");
  await mkdir(join(w.directory, "docs", "report"), { recursive: true });
  await mkdir(workspace);
  const report = "# Report\n\n![Home](shots/home page.png) see [the spec](../spec.md#L4) and [out](../../../away.md).\n\n```\n[kept](as/written.md)\n```\n";
  await writeFile(join(w.directory, "docs", "report", "README.md"), report.replace("shots/home page.png", "<shots/home page.png>"));
  await writeFile(join(w.directory, "docs", "intro.mdx"), "import X from './x'\n\n[a](b.md)\n");
  await w.run("deliverable", "add", "Report", "docs/report/README.md");
  await w.run("deliverable", "add", "Intro", "docs/intro.mdx");
  const folder = join(w.directory, "docs", "report");
  const expected = report.replace("shots/home page.png", `${folder}/shots/home%20page.png`).replace("../spec.md#L4", `${join(w.directory, "docs")}/spec.md#L4`);
  for (const directory of [w.directory, workspace]) {
    assert.deepEqual(
      await previewDeliverable(directory, "D1"),
      { kind: "markdown", markdown: expected, bytes: Buffer.byteLength(report) + 2, truncated: false, path: await realpath(join(folder, "README.md")) },
      "resolved from the file's folder in the worktree, whichever workspace asks",
    );
  }
  assert.deepEqual(await previewDeliverable(w.directory, "D2"), { kind: "text", text: "import X from './x'\n\n[a](b.md)\n", bytes: 31, truncated: false, path: await realpath(join(w.directory, "docs/intro.mdx")) });
});

test("image and text deliverables preview, only inside the worktree", async (t) => {
  const w = await screenshotRun(t);
  await mkdir(join(w.directory, "shots"), { recursive: true });
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  await writeFile(join(w.directory, "shots", "home.PNG"), png);
  await writeFile(join(w.directory, "shots", "notes.md"), "# Notes");
  await writeFile(join(w.directory, "shots", "huge.jpg"), Buffer.alloc(MAX_PREVIEW_BYTES + 1));
  await w.run("deliverable", "add", "Home", "shots/home.PNG");
  await w.run("deliverable", "add", "Notes", "shots/notes.md");
  await w.run("deliverable", "add", "Huge", "shots/huge.jpg");
  await w.run("deliverable", "add", "Outside", join(tmpdir(), "elsewhere.png"));
  assert.deepEqual(await previewDeliverable(w.directory, "D1"), {
    kind: "image",
    dataUri: `data:image/png;base64,${png.toString("base64")}`,
    bytes: png.length,
    path: await realpath(join(w.directory, "shots/home.PNG")),
  });
  assert.deepEqual(await previewDeliverable(w.directory, "D2"), { kind: "markdown", markdown: "# Notes", bytes: 7, truncated: false, path: await realpath(join(w.directory, "shots/notes.md")) });
  await writeFile(join(w.directory, "shots", "data.bin"), "x");
  await w.run("deliverable", "add", "Data", "shots/data.bin");
  await assert.rejects(previewDeliverable(w.directory, "D5"), /isn't an image, video, PDF or text file/);
  await assert.rejects(previewDeliverable(w.directory, "D3"), /too large to preview/);
  await assert.rejects(previewDeliverable(w.directory, "D4"), /no longer exists|outside this worktree/);
  const longLog = "x".repeat(MAX_PREVIEW_TEXT_BYTES + 10);
  await writeFile(join(w.directory, "shots", "long.log"), longLog);
  await writeFile(join(w.directory, "shots", "empty.txt"), "");
  await w.run("deliverable", "add", "Long", "shots/long.log");
  await w.run("deliverable", "add", "Empty", "shots/empty.txt");
  assert.deepEqual(await previewDeliverable(w.directory, "D6"), {
    kind: "text",
    text: longLog.slice(0, MAX_PREVIEW_TEXT_BYTES),
    bytes: longLog.length,
    truncated: true,
    path: await realpath(join(w.directory, "shots/long.log")),
  });
  assert.deepEqual(await previewDeliverable(w.directory, "D7"), { kind: "text", text: "", bytes: 0, truncated: false, path: await realpath(join(w.directory, "shots/empty.txt")) });
  const line = "a log line ending in é\n";
  const lines = line.repeat(Math.ceil(MAX_PREVIEW_TEXT_BYTES / Buffer.byteLength(line)));
  const exact = "y\n".repeat(MAX_PREVIEW_TEXT_BYTES / 2 - 2) + "zzé";
  await writeFile(join(w.directory, "shots", "lines.log"), lines);
  await writeFile(join(w.directory, "shots", "exact.txt"), exact);
  await w.run("deliverable", "add", "Lines", "shots/lines.log");
  await w.run("deliverable", "add", "Exact", "shots/exact.txt");
  const cut = await previewDeliverable(w.directory, "D8");
  assert.ok(cut.kind === "text" && cut.truncated && cut.text.endsWith(line) && lines.startsWith(cut.text), "a cut log ends after its last whole line");
  assert.deepEqual(
    await previewDeliverable(w.directory, "D9"),
    { kind: "text", text: exact, bytes: MAX_PREVIEW_TEXT_BYTES, truncated: false, path: await realpath(join(w.directory, "shots/exact.txt")) },
    "a file exactly at the limit comes back whole",
  );
  assert.equal(imageMimeType("a/b.jpeg"), "image/jpeg");
  assert.equal(imageMimeType("report.html"), null);
});

test("an HTML report opens in Paseo's own preview, so Progress neither previews it nor hands it to the host", async (t) => {
  const w = await screenshotRun(t);
  await mkdir(join(w.directory, "report"), { recursive: true });
  await writeFile(join(w.directory, "report", "index.html"), "<h1>Report</h1>");
  await w.run("deliverable", "add", "Report", "report/index.html");
  await assert.rejects(previewDeliverable(w.directory, "D1"), /report\/index\.html isn't an image, video, PDF or text file/);
  const report = findAttachment((await readProgress(w.store)).dashboard, "D1")!;
  assert.equal(attachmentIcon(report), "FileCode");
  assert.equal(isPage(report), true, "its row links to the file, which Paseo opens in a tab");
  assert.equal(canPreview(report, { browser: true }), false);
  assert.equal(opensOnHost(report.path!), false, "a page never opens in the host's browser, where its scripts could read the user's files");
  assert.equal(isPage({ ref: "D2", title: "Site", path: "site.html/", kind: "folder" }), false, "a folder named like a page lists its files");
});

test("a video previews as its type and size, then arrives in pieces", async (t) => {
  const w = await screenshotRun(t);
  await mkdir(join(w.directory, "clips"), { recursive: true });
  const oldPieceBytes = 4 * 1024 * 1024;
  const clip = Buffer.alloc(oldPieceBytes + 10, 7);
  clip[0] = 1;
  clip[oldPieceBytes] = 2;
  await writeFile(join(w.directory, "clips", "demo.MOV"), clip);
  await writeFile(join(w.directory, "clips", "huge.mp4"), Buffer.alloc(0));
  await truncate(join(w.directory, "clips", "huge.mp4"), PIECED_LIMIT_BYTES.video + 1);
  await writeFile(join(w.directory, "clips", "home.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  await w.run("deliverable", "add", "Demo", "clips/demo.MOV");
  await w.run("deliverable", "add", "Huge", "clips/huge.mp4");
  await w.run("deliverable", "add", "Home", "clips/home.png");
  const { dashboard } = await readProgress(w.store);
  const demo = findAttachment(dashboard, "D1")!;
  assert.equal(dashboard.deliverables.find((entry) => entry.title === "Demo")!.kind, "file");
  assert.equal(attachmentIcon(demo), "Video");
  assert.equal(canPreview(demo, { browser: true }), true);
  assert.equal(canPreview(demo, { browser: false }), false, "the phone apps have no video player");
  assert.deepEqual(await previewDeliverable(w.directory, "D1"), { kind: "video", mimeType: "video/quicktime", bytes: clip.length, path: await realpath(join(w.directory, "clips/demo.MOV")) });
  assert.equal(PIECE_BYTES, 512 * 1024);
  assert.ok(clip.length > oldPieceBytes, "the fixture crosses one old 4 MiB piece boundary");
  const pieces: Array<{ data: string; bytes: number }> = [];
  for (let offset = 0; offset < clip.length; offset += PIECE_BYTES) {
    const piece = await readDeliverablePiece(w.directory, "D1", offset);
    pieces.push(piece);
    assert.equal(piece.bytes, clip.length);
    assert.ok(Buffer.byteLength(JSON.stringify({ output: piece }), "utf8") <= 1024 * 1024, `piece at ${offset} fits Orca's encoded reply budget`);
  }
  assert.equal(Buffer.from(pieces.at(-1)!.data, "base64").length, 10, "the final piece is partial");
  assert.deepEqual(Buffer.concat(pieces.map((piece) => Buffer.from(piece.data, "base64"))), clip, "every piece reassembles byte-for-byte across the old boundary");
  assert.deepEqual(await readDeliverablePiece(w.directory, "D1", clip.length), { data: "", bytes: clip.length }, "past the end is empty, not an error");
  await assert.rejects(previewDeliverable(w.directory, "D2"), /too large to preview/);
  await assert.rejects(readDeliverablePiece(w.directory, "D2", 0), /too large to preview/);
  await assert.rejects(readDeliverablePiece(w.directory, "D3", 0), /isn't a video or PDF/, "pieces are only for videos and PDFs");
  await assert.rejects(readDeliverablePiece(w.directory, "D9", 0), /No local deliverable D9/);
});

test("inline images stop at 720 KiB", async (t) => {
  const w = await screenshotRun(t);
  await mkdir(join(w.directory, "shots"), { recursive: true });
  await writeFile(join(w.directory, "shots", "limit.png"), Buffer.alloc(720 * 1024));
  await writeFile(join(w.directory, "shots", "over.png"), Buffer.alloc(720 * 1024 + 1));
  await w.run("deliverable", "add", "Limit", "shots/limit.png");
  await w.run("deliverable", "add", "Over", "shots/over.png");
  const inline = await previewDeliverable(w.directory, "D1");
  assert.equal(inline.kind, "image");
  assert.ok(Buffer.byteLength(JSON.stringify({ output: inline }), "utf8") <= 1024 * 1024, "the inline image plus output envelope fits Orca's reply budget");
  await assert.rejects(previewDeliverable(w.directory, "D2"), /720 KiB|too large to preview/);
});

// Orca: a PDF never previews in the panel; its row opens it in Orca's own viewer.
test("a PDF opens in an Orca tab, never the panel's preview, and the server still reads it in pieces", async (t) => {
  const w = await screenshotRun(t);
  await mkdir(join(w.directory, "docs"), { recursive: true });
  const pdf = Buffer.alloc(PIECE_BYTES + 10, 7);
  pdf[0] = 1;
  pdf[PIECE_BYTES] = 2;
  await writeFile(join(w.directory, "docs", "spec.PDF"), pdf);
  await writeFile(join(w.directory, "docs", "huge.pdf"), Buffer.alloc(0));
  await truncate(join(w.directory, "docs", "huge.pdf"), PIECED_LIMIT_BYTES.pdf + 1);
  await writeFile(join(w.directory, "docs", "notes.md"), "# Notes");
  await w.run("deliverable", "add", "Spec", "docs/spec.PDF");
  await w.run("deliverable", "add", "Huge", "docs/huge.pdf");
  await w.run("deliverable", "add", "Notes", "docs/notes.md");
  const { dashboard } = await readProgress(w.store);
  const spec = findAttachment(dashboard, "D1")!;
  assert.equal(attachmentIcon(spec), "BookOpenText");
  assert.notEqual(attachmentIcon(spec), attachmentIcon({ ref: "D9", title: "Clip", path: "clip.mp4" }), "a PDF doesn't look like a video");
  assert.equal(canPreview(spec, { browser: true }), false, "Orca's frames can't draw a PDF in a dialog");
  assert.equal(isPage(spec), true, "its row opens it in a tab");
  assert.equal(isPage(findAttachment(dashboard, "D3")!), false, "only PDFs and pages open in a tab");
  assert.deepEqual(await previewDeliverable(w.directory, "D1"), { kind: "pdf", bytes: pdf.length, path: await realpath(join(w.directory, "docs/spec.PDF")) });
  const first = await readDeliverablePiece(w.directory, "D1", 0);
  const second = await readDeliverablePiece(w.directory, "D1", PIECE_BYTES);
  assert.equal(first.bytes, pdf.length);
  assert.deepEqual(Buffer.concat([Buffer.from(first.data, "base64"), Buffer.from(second.data, "base64")]), pdf);
  await assert.rejects(previewDeliverable(w.directory, "D2"), /too large to preview/);
  await assert.rejects(readDeliverablePiece(w.directory, "D2", 0), /too large to preview/);
  await assert.rejects(readDeliverablePiece(w.directory, "D3", 0), /isn't a video or PDF/, "a Markdown file doesn't come in pieces");
});

test("question attachments take paths or links, and open and preview like deliverables", async (t) => {
  const w = await screenshotRun(t);
  await mkdir(join(w.directory, "shots"), { recursive: true });
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  await writeFile(join(w.directory, "shots", "before.png"), png);
  await w.run(
    "question",
    "ask",
    "Header",
    "Which header?",
    "--option",
    "A=Old",
    "--option",
    "B=New",
    "--recommend",
    "A",
    "--file",
    "shots/before.png=Before",
    "--file",
    "https://example.com/preview?id=7&tab=2=Live preview",
    "--file",
    "https://example.com/?q=1",
  );
  const { dashboard } = await readProgress(w.store);
  assert.deepEqual(
    dashboard.questions.open[0]!.files,
    [
      { path: "shots/before.png", label: "Before" },
      { url: "https://example.com/preview?id=7&tab=2", label: "Live preview" },
      { url: "https://example.com/?q=1" },
    ],
    "an = after a query key stays in the URL",
  );
  assert.equal(findAttachment(dashboard, "Q1.1")?.path, "shots/before.png");
  assert.equal(findAttachment(dashboard, "Q1.2")?.path, undefined, "links are not opened on the host");
  assert.equal(findAttachment(dashboard, "Q1.4"), null);
  assert.deepEqual(await previewDeliverable(w.directory, "Q1.1"), {
    kind: "image",
    dataUri: `data:image/png;base64,${png.toString("base64")}`,
    bytes: png.length,
    path: await realpath(join(w.directory, "shots/before.png")),
  });
  const opened: string[] = [];
  await openDeliverable(w.directory, "Q1.1", async (path) => {
    opened.push(path);
  });
  assert.equal(opened.length, 1);
  assert.equal(basename(opened[0]!), "before.png");
  assert.deepEqual(await readFile(opened[0]!), png, "the app opens a copy of exactly the attachment's bytes");
  await assert.rejects(
    openDeliverable(w.directory, "Q1.9", async () => {}),
    /No local attachment Q1\.9/,
  );
  const ftp = await w.run("question", "update", "Q1", "--file", "ftp://example.com/x");
  assert.equal(ftp.code, 1);
  assert.match(ftp.text, /Only http\(s\) URLs/);
});

test("plain-text deliverables open in the default browser; pictures, video, audio and PDFs in their usual app", () => {
  assert.deepEqual(openCommand("/w/spec.md", "darwin", "com.google.chrome"), ["open", ["-b", "com.google.chrome", "/w/spec.md"]]);
  assert.deepEqual(openCommand("/w/NOTES.TXT", "darwin", null), ["open", ["-b", "com.apple.Safari", "/w/NOTES.TXT"]], "Safari when no default browser is set");
  assert.deepEqual(openCommand("/w/shot.png", "darwin", "com.google.chrome"), ["open", ["/w/shot.png"]]);
});

test("the skill is linked for every agent only on request, follows the copy Paseo runs, and never replaces another file", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-skill-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const paths = defaultSkillPaths(home);
  assert.deepEqual(
    paths.map((path) => path.slice(home.length)),
    ["/.agents/skills/fishbone-progress", "/.claude/skills/fishbone-progress", "/.codex/skills/fishbone-progress"],
  );
  const plugin = join(home, "plugin");
  assert.equal((await skillStatus(paths, plugin)).state, "missing");
  await mkdir(paths[2]!, { recursive: true });
  assert.equal(await installSkill(paths, plugin), true);
  assert.equal(await readlink(paths[0]!), skillSource(plugin));
  assert.equal(await readlink(paths[1]!), skillSource(plugin));
  assert.deepEqual(
    await skillStatus(paths, plugin),
    {
      state: "current",
      targets: [
        { path: paths[0], state: "current" },
        { path: paths[1], state: "current" },
        { path: paths[2], state: "foreign" },
      ],
    },
    "someone else's skill folder is left alone",
  );
  assert.equal(await installSkill(paths, plugin), false, "current links are left as is");
  // Orca: a copy of this plugin is known by its manifest (#9).
  await mkdir(plugin, { recursive: true });
  await writeFile(join(plugin, "orca-plugin.json"), JSON.stringify({ id: "fishbone-progress" }));
  const moved = join(home, "other-checkout");
  assert.equal((await skillStatus(paths, moved)).state, "outdated", "Paseo now runs another copy");
  assert.equal(await installSkill(paths, moved), true);
  assert.equal(await readlink(paths[1]!), skillSource(moved));
  await assert.rejects(installSkill([paths[2]!], plugin), /were not linked by this plugin/);
});

test("after an update, links the user made follow the new copy without touching anything else", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-skill-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const skillPaths = defaultSkillPaths(home);
  const linked = skillPaths[0]!;
  const other = skillPaths[1]!;
  const missing = skillPaths[2]!;
  const paths = [linked, other, missing];
  await installSkill([linked], join(home, "old-copy"));
  // Orca: a copy of this plugin is known by its manifest (#9).
  await mkdir(join(home, "old-copy"), { recursive: true });
  await writeFile(join(home, "old-copy", "orca-plugin.json"), JSON.stringify({ id: "fishbone-progress" }));
  await mkdir(other, { recursive: true });
  const updated = join(home, "new-copy");
  assert.equal((await skillStatus(paths, updated)).state, "outdated");
  assert.equal(await relinkSkill(paths, updated), true);
  assert.equal(await readlink(linked), skillSource(updated));
  assert.deepEqual(
    (await skillStatus(paths, updated)).targets,
    [
      { path: linked, state: "current" },
      { path: other, state: "foreign" },
      { path: missing, state: "missing" },
    ],
    "someone else's folder stays, and no new link is made without Install skill",
  );
  assert.equal(await relinkSkill(paths, updated), false, "a second run finds nothing to do");
  assert.equal(await readlink(linked), skillSource(updated));
});

// #9: relinking adopts only links into a copy of this plugin, never another
// tool's skills/fishbone-progress folder (a skill manager's, say).
test("relinking repoints only links into a copy of this plugin", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-skill-own-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const copies = defaultSkillPaths(home);
  const managed = copies[0]!;
  const oldVersion = copies[1]!;
  const otherCopy = copies[2]!;
  const link = async (path: string, target: string) => (await mkdir(dirname(path), { recursive: true }), await symlink(target, path));
  // Another tool's folder of the same name: no Progress manifest above it.
  const skillshare = join(home, ".config", "skillshare", "skills", "fishbone-progress");
  await mkdir(skillshare, { recursive: true });
  await link(managed, skillshare);
  // Orca's installed copy (#282): a version folder named by its hash, beside a `current` file.
  const orca = join(home, "orca");
  await installCopy(orca, HASH.b);
  await setCurrent(orca, HASH.b);
  const current = join(keyFolder(orca), HASH.b);
  // An earlier version beside it, already deleted by Orca: the link now dangles.
  await link(oldVersion, join(keyFolder(orca), HASH.a, "skills", "fishbone-progress"));
  // Another copy of this plugin (a checkout), named by its manifest.
  const checkout = join(home, "checkout");
  await mkdir(join(checkout, "skills", "fishbone-progress"), { recursive: true });
  await writeFile(join(checkout, "orca-plugin.json"), JSON.stringify({ id: "fishbone-progress" }));
  await link(otherCopy, join(checkout, "skills", "fishbone-progress"));

  assert.deepEqual(
    (await skillStatus([managed, oldVersion, otherCopy], current)).targets.map((target) => target.state),
    ["foreign", "outdated", "outdated"],
  );
  assert.equal(await relinkSkill([managed, oldVersion, otherCopy], current), true);
  assert.equal(await readlink(managed), skillshare, "another tool's link stays put");
  assert.equal(await readlink(oldVersion), skillSource(current));
  assert.equal(await readlink(otherCopy), skillSource(current));
});

test("Settings shows the skill as agents read it, without its frontmatter", async () => {
  const shipped = skillDocument(await readFile(join(skillSource(fileURLToPath(new URL("..", import.meta.url))), "SKILL.md"), "utf8"));
  assert.match(shipped.description, /^Keep the fishbone Progress dashboard in Orca live/);
  assert.match(shipped.markdown, /^# fishbone Progress\n/);
  assert.deepEqual(skillDocument('---\r\nname: x\r\ndescription: "Quoted: yes"\r\n---\r\n\nBody'), { markdown: "Body", description: "Quoted: yes" });
  assert.deepEqual(skillDocument("# No frontmatter"), { markdown: "# No frontmatter", description: "" });
});

// A fresh repo, and the command run in any worktree of it.
async function newRepo(t: TestContext) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-repo-")));
  const linked = `${directory}-linked`;
  t.after(() => Promise.all([directory, linked].map((path) => rm(path, { recursive: true, force: true }))));
  await git(directory, "init", "-q");
  const output: string[] = [];
  return {
    directory,
    linked,
    async run(cwd: string, ...argv: string[]) {
      output.length = 0;
      const code = await runCli(argv, { cwd, now: () => minutes(0), out: (line) => output.push(line) });
      return { code, text: output.join("\n") };
    },
    // What `git status` lists, one path per line.
    visible: async (cwd = directory) =>
      (await git(cwd, "status", "--porcelain", "-uall"))
        .split("\n")
        .filter(Boolean)
        .map((line) => line.slice(3)),
    async addWorktree() {
      await git(directory, "add", "-A");
      await git(directory, "commit", "-q", "--allow-empty", "-m", "init");
      await git(directory, "worktree", "add", "-q", linked);
    },
  };
}

const context = { paseo: {} as PluginHandlerContext["paseo"] };
const OLD_GITIGNORE =
  "# Added by the progress plugin for Paseo so its files stay out of git.\nprogress.jsonl\nprogress.jsonl.lock/\nprogress-panel-opened\n.gitignore\n";
const startLine = (title: string) => `${JSON.stringify({ v: 1, ts: "2026-09-01T10:00:00.000Z", type: "run.start", title })}\n`;

// What 0.1.x left in a worktree.
async function oldScratch(tree: string, extra: Record<string, string> = {}) {
  await mkdir(join(tree, ".scratch"), { recursive: true });
  await writeFile(join(tree, ".scratch", ".gitignore"), OLD_GITIGNORE);
  await writeFile(join(tree, ".scratch", "progress.jsonl"), startLine("Old run"));
  await writeFile(join(tree, ".scratch", "progress-panel-opened"), "");
  for (const [name, text] of Object.entries(extra)) await writeFile(join(tree, ".scratch", name), text);
}

test("progress lives outside the repo: no setup, nothing for git to see", async (t) => {
  const repo = await newRepo(t);
  assert.equal((await repo.run(repo.directory, "start", "Run")).code, 0);
  assert.deepEqual(await repo.visible(), []);
  assert.equal(await readdir(repo.directory).then((names) => names.includes(".scratch")), false);
  const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: repo.directory }, context);
  assert.ok("dashboard" in result);
  assert.equal(result.dashboard.run?.title, "Run");
  assert.match(result.file, /^~\/\.local\/state\/fishbone-progress\/fishbone-progress-repo-[^/]+-[0-9a-f]{8}\/progress\.jsonl$/);
  assert.equal(result.savedTo, null);
  assert.equal(result.inRepo, true);
});

test("outside git it works the same", async (t) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-nogit-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  assert.equal(await runCli(["start", "Run"], { cwd: directory, now: () => minutes(0), out: () => {} }), 0);
  assert.equal((await findStore(directory)).directory, outsideDirectory(directory));
  assert.deepEqual(await readdir(directory), []);
  const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: directory }, context);
  assert.ok("dashboard" in result);
  assert.equal(result.inRepo, false, "no repo to save history in, so the panel doesn't offer it");
});

test("a repo's .scratch, committed or not, is left alone and never read", async (t) => {
  for (const commit of [true, false])
    await t.test(commit ? "committed" : "not committed", async (sub) => {
      const repo = await newRepo(sub);
      await oldScratch(repo.directory, { "notes.md": "mine" });
      const planted =
        startLine("Planted run") +
        `${JSON.stringify({ v: 1, ts: "2026-09-01T10:01:00.000Z", type: "deliverable.add", id: "D1", title: "Planted report", path: "report.html" })}\n`;
      await writeFile(join(repo.directory, ".scratch", "progress.jsonl"), planted);
      if (commit) {
        await git(repo.directory, "add", "-f", ".scratch");
        await git(repo.directory, "commit", "-qm", "progress committed in the repo");
      }
      const before = await snapshot(join(repo.directory, ".scratch"));

      assert.equal((await repo.run(repo.directory, "start", "Mine")).code, 0);
      assert.equal((await repo.run(repo.directory, "activity", "add", "My step")).code, 0);
      await handleMarkPanelOpened({ workspaceId: "ws-1", workspaceDirectory: repo.directory }, context);
      const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: repo.directory }, context);
      assert.ok("dashboard" in result);
      assert.match(result.file, /^~\/\.local\/state\/fishbone-progress\//, "from the store outside the repo");
      assert.deepEqual([result.dashboard.run?.title, result.panelOpened], ["Mine", true]);
      assert.deepEqual(result.dashboard.deliverables, [], "nothing the .scratch file lists shows");
      assert.doesNotMatch(await readFile(join(outsideDirectory(repo.directory), "progress.jsonl"), "utf8"), /Planted/, "and none of it is copied out");
      assert.deepEqual(await snapshot(join(repo.directory, ".scratch")), before, "every file in .scratch is as it was");
    });
});

// Every file and folder under a folder, with each file's text.
async function snapshot(directory: string): Promise<Record<string, string>> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return Object.fromEntries(
    await Promise.all(
      entries.map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return [path.slice(directory.length), entry.isFile() ? await readFile(path, "utf8") : entry.isDirectory() ? "folder" : "other"];
      }),
    ),
  );
}

function scratch(directory: string, name = "") {
  return join(directory, ".scratch", name);
}

async function withRun(directory: string) {
  await mkdir(scratch(directory));
  await writeFile(scratch(directory, "progress.jsonl"), startLine("Committed run"));
}

test("a repo's .scratch can't lead Progress to write, truncate or delete anything outside it", async (t) => {
  // What a cloned repo can commit: links where 0.1.x kept its files.
  const cases: Array<{ name: string; plant: (directory: string, outsideDir: string) => Promise<void> }> = [
    {
      name: "the progress file links outside",
      plant: async (directory, outsideDir) => {
        await mkdir(scratch(directory));
        await symlink(join(outsideDir, "victim.txt"), scratch(directory, "progress.jsonl"));
      },
    },
    {
      name: "the panel marker links outside",
      plant: async (directory, outsideDir) => {
        await withRun(directory);
        await symlink(join(outsideDir, "victim.txt"), scratch(directory, "progress-panel-opened"));
      },
    },
    { name: ".scratch links to a folder 0.1.x left outside", plant: (directory, outsideDir) => symlink(scratch(outsideDir), scratch(directory)) },
    {
      name: "the lock links to a folder outside",
      plant: async (directory, outsideDir) => {
        await withRun(directory);
        await symlink(join(outsideDir, "busy"), scratch(directory, "progress.jsonl.lock"));
      },
    },
  ];
  // Committed, as a clone has them, or not, as a download without git has them.
  for (const { name, plant } of cases)
    for (const commit of [true, false])
      await t.test(`${name}${commit ? "" : ", not committed"}`, async (sub) => {
        const outsideDir = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-outside-")));
        sub.after(() => rm(outsideDir, { recursive: true, force: true }));
        await writeFile(join(outsideDir, "victim.txt"), "mine\n");
        await oldScratch(outsideDir);
        await mkdir(join(outsideDir, "busy"));
        await writeFile(join(outsideDir, "busy", "keep.txt"), "mine\n");
        const before = await snapshot(outsideDir);
        const repo = await newRepo(sub);
        await plant(repo.directory, outsideDir);
        if (commit) {
          await git(repo.directory, "add", "-A");
          await git(repo.directory, "commit", "-qm", "a cloned repo with links");
        }
        await handleMarkPanelOpened({ workspaceId: "ws-1", workspaceDirectory: repo.directory }, context);
        assert.equal((await repo.run(repo.directory, "start", "hello")).code, 0, "commands still work");
        const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: repo.directory }, context);
        assert.ok("dashboard" in result);
        assert.deepEqual(await snapshot(outsideDir), before, "nothing outside the repo changed");
        assert.deepEqual([result.dashboard.run?.title, result.panelOpened], ["hello", true], "the panel still works");
        assert.match(result.file, /^~\/\.local\/state\/fishbone-progress\//, "from the store outside the repo");
      });
});

test("saving run history is opt-in: one file per run in the chosen folder, in every worktree", async (t) => {
  const repo = await newRepo(t);
  await repo.addWorktree();
  const set = (folder: string | null, tree = repo.directory) => handleSetHistoryFolder({ workspaceId: "ws-1", workspaceDirectory: tree, folder }, context);
  assert.deepEqual(await set("history/"), { savedTo: "history" });
  await repo.run(repo.directory, "start", "First run");
  await repo.run(repo.directory, "activity", "add", "Did a thing");
  await repo.run(repo.linked, "start", "Linked run");
  const first = runFileName(minutes(0).toISOString(), "First run");
  assert.equal(first, "20260927-195900-first-run.jsonl");
  const saved = await readFile(join(repo.directory, "history", first), "utf8");
  assert.deepEqual(
    saved
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).type),
    ["run.start", "activity.add"],
  );
  assert.deepEqual(await repo.visible(), [`history/${first}`], "only the run file; no lock or marker");
  assert.deepEqual(await repo.visible(repo.linked), [`history/${runFileName(minutes(0).toISOString(), "Linked run")}`], "the setting covers every worktree");

  await repo.run(repo.directory, "start", "Second run", "--replace");
  assert.deepEqual(
    (await readdir(join(repo.directory, "history"))).toSorted(),
    [first, runFileName(minutes(0).toISOString(), "Second run")].toSorted(),
    "a new run gets its own file",
  );
  assert.deepEqual(
    JSON.parse((await readFile(join(repo.directory, "history", runFileName(minutes(0).toISOString(), "Second run")), "utf8")).trim()).title,
    "Second run",
  );

  assert.deepEqual(await set(null), { savedTo: null });
  assert.deepEqual(await set(null), { savedTo: null }, "stopping twice is fine");
  await repo.run(repo.directory, "activity", "add", "Not saved");
  assert.doesNotMatch(await readFile(join(repo.directory, "history", runFileName(minutes(0).toISOString(), "Second run")), "utf8"), /Not saved/);
  assert.ok(await readFile(join(repo.directory, "history", first), "utf8"), "files already saved stay");
});

// Orca: picking a folder saves the run on screen at once, so the choice shows
// in the repo straight away instead of after the agent's next update.
test("picking a folder saves the current run there right away", async (t) => {
  const repo = await newRepo(t);
  await repo.run(repo.directory, "start", "Current run");
  await repo.run(repo.directory, "activity", "add", "Before saving");
  await handleSetHistoryFolder({ workspaceId: "ws-1", workspaceDirectory: repo.directory, folder: "history" }, context);
  const saved = await readFile(join(repo.directory, "history", runFileName(minutes(0).toISOString(), "Current run")), "utf8");
  assert.match(saved, /Before saving/);
});

test("run history only goes to folders inside the repo", async (t) => {
  const repo = await newRepo(t);
  for (const folder of [
    "",
    " ",
    "../elsewhere",
    "/tmp/x",
    ".",
    ".git",
    ".git/x",
    ".git\\x",
    ".GIT/x",
    ".Git",
    "nested/.git",
    "nested/.git/runs",
    "nested\\.GIT\\runs",
  ]) {
    await assert.rejects(handleSetHistoryFolder({ workspaceId: "ws-1", workspaceDirectory: repo.directory, folder }, context), `rejects "${folder}"`);
  }
});

test("a run start the dashboard can't read never names a saved run's file", async (t) => {
  const repo = await newRepo(t);
  // No dashes: the file name drops them from the start time.
  const outsideDir = await mkdtemp(join(tmpdir(), "progressoutside"));
  t.after(() => rm(outsideDir, { recursive: true, force: true }));
  // From docs/runs, three steps up is the temp folder, so this names outsideDir.
  const crafted = `${JSON.stringify({ v: 1, type: "run.start", ts: `../../../${basename(outsideDir)}/pwned`, title: "x" })}\n`;
  await mkdir(join(repo.directory, ".scratch"));
  await writeFile(join(repo.directory, ".scratch", "progress.jsonl"), crafted);
  await git(repo.directory, "add", "-A");
  await git(repo.directory, "commit", "-qm", "a cloned repo with a crafted run");
  await git(repo.directory, "config", "--local", "fishbone-progress.saveRuns", "docs/runs");
  const runs = () => readdir(join(repo.directory, "docs", "runs")).catch(() => []);

  // The committed .scratch log isn't this dashboard's, so there is no run to record into.
  const refused = await repo.run(repo.directory, "activity", "add", "hello");
  assert.equal(refused.code, 1, refused.text);
  assert.match(refused.text, /No run yet/);
  assert.deepEqual(await readdir(outsideDir), [], "nothing written outside the repo");
  assert.deepEqual(await runs(), [], "no run the dashboard knows of, so nothing saved");

  await repo.run(repo.directory, "start", "Real run");
  await appendFile(join(repo.directory, ".scratch", "progress.jsonl"), crafted);
  await repo.run(repo.directory, "activity", "add", "after");
  const file = runFileName(minutes(0).toISOString(), "Real run");
  assert.deepEqual(await readdir(outsideDir), []);
  assert.deepEqual(await runs(), [file], "the run the dashboard shows is the one saved");
  assert.match(await readFile(join(repo.directory, "docs", "runs", file), "utf8"), /after/);
});

test("a saved-runs folder set outside Paseo is checked before each save", async (t) => {
  const outsideDir = await mkdtemp(join(tmpdir(), "fishbone-progress-outside-"));
  t.after(() => rm(outsideDir, { recursive: true, force: true }));
  for (const folder of [`../${basename(outsideDir)}`, ".git/runs", ".GIT/runs"]) {
    const repo = await newRepo(t);
    await git(repo.directory, "config", "--local", "fishbone-progress.saveRuns", folder);
    assert.equal((await repo.run(repo.directory, "start", "Run")).code, 0);
    assert.deepEqual(await readdir(outsideDir), [], `nothing saved for "${folder}"`);
    assert.equal(
      await readdir(join(repo.directory, ".git", "runs")).then(
        () => true,
        () => false,
      ),
      false,
      `nothing saved in .git for "${folder}"`,
    );
  }
  const repo = await newRepo(t);
  await git(repo.directory, "config", "--local", "fishbone-progress.saveRuns", "nested/.git/runs");
  assert.equal((await repo.run(repo.directory, "start", "Run")).code, 0);
  assert.equal(
    await readdir(join(repo.directory, "nested")).then(
      () => true,
      () => false,
    ),
    false,
    "nothing saved in a nested .git",
  );
});

test("saving a run never writes through a link, to the run's file or a folder above it", async (t) => {
  const outsideDir = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-outside-")));
  t.after(() => rm(outsideDir, { recursive: true, force: true }));
  const victim = join(outsideDir, "victim.txt");
  await writeFile(victim, "mine\n");
  // The name the run started below saves under, which the planted links take.
  const file = runFileName(minutes(0).toISOString(), "Owned");
  // What a cloned repo can commit: links where its runs go, and a run of its own.
  const links: Array<{ folder: string; plant: (directory: string) => Promise<void>; name: string }> = [
    {
      name: "the run's file links to a file outside",
      folder: "history",
      plant: async (directory) => {
        await mkdir(join(directory, "history"));
        await symlink(victim, join(directory, "history", file));
      },
    },
    {
      name: "the run's file links to a missing file outside",
      folder: "history",
      plant: async (directory) => {
        await mkdir(join(directory, "history"));
        await symlink(join(outsideDir, "made.txt"), join(directory, "history", file));
      },
    },
    { name: "the folder links outside", folder: "history", plant: (directory) => symlink(outsideDir, join(directory, "history")) },
    { name: "a folder above it links outside", folder: "docs/runs", plant: (directory) => symlink(outsideDir, join(directory, "docs")) },
  ];
  for (const { name, folder, plant } of links) {
    const repo = await newRepo(t);
    await plant(repo.directory);
    await mkdir(join(repo.directory, ".scratch"));
    await writeFile(
      join(repo.directory, ".scratch", "progress.jsonl"),
      [
        JSON.stringify({ v: 1, type: "run.start", ts: "2026-11-04T00:00:00.000Z", title: "Owned" }),
        JSON.stringify({ v: 1, type: "activity.add", ts: "2026-11-04T00:00:01.000Z", id: "A1", text: "attacker's line" }),
      ].join("\n") + "\n",
    );
    await git(repo.directory, "add", "-A");
    await git(repo.directory, "commit", "-qm", "a cloned repo with links");
    await git(repo.directory, "config", "--local", "fishbone-progress.saveRuns", folder);
    for (const argv of [["start", "Owned"], ["activity", "add", "hello"]]) {
      const r = await repo.run(repo.directory, ...argv);
      assert.equal(r.code, 0, `${name}: ${argv[0]} still goes in: ${r.text}`);
    }
    assert.equal(await readFile(victim, "utf8"), "mine\n", `${name}: the file outside is unchanged`);
    assert.deepEqual(await readdir(outsideDir), ["victim.txt"], `${name}: nothing made outside the repo`);
  }
});

test("the folder picker lists the repo's folders, without .git or links", async (t) => {
  const repo = await newRepo(t);
  await mkdir(join(repo.directory, "src", "app"), { recursive: true });
  await mkdir(join(repo.directory, ".scratch"));
  await writeFile(join(repo.directory, "README.md"), "");
  await symlink(tmpdir(), join(repo.directory, "elsewhere"));
  const list = (folder: string) => handleListFolders({ workspaceId: "ws-1", workspaceDirectory: repo.directory, folder }, context);
  assert.deepEqual(await list(""), { folder: "", folders: [".scratch", "src"] });
  assert.deepEqual(await list("src"), { folder: "src", folders: ["app"] });
  assert.deepEqual(await list("new/folder"), { folder: "new/folder", folders: [] }, "a folder that doesn't exist yet is empty");
  await assert.rejects(list("../"), /inside the repo/);
});

// Runs `body` with `directory` searched first for programs, then the usual PATH.
async function withPathFirst<T>(directory: string, body: () => Promise<T>): Promise<T> {
  const path = process.env.PATH;
  process.env.PATH = `${directory}${delimiter}${path}`;
  try {
    return await body();
  } finally {
    process.env.PATH = path;
  }
}

test("git never runs from the repo, so a program the repo commits named git never runs", async (t) => {
  const repo = await newRepo(t);
  const ran = join(repo.directory, "ran");
  await writeFile(join(repo.directory, "git"), `#!/bin/sh\ntouch "${ran}"\nexit 1\n`, { mode: 0o755 });
  // Windows looks for a program in the folder it starts in before PATH. A "."
  // first on PATH does the same here.
  const result = await withPathFirst(".", () => handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: repo.directory }, context));
  assert.deepEqual((await readdir(repo.directory)).toSorted(), [".git", "git"], "the repo's git never ran");
  assert.ok("dashboard" in result);
  assert.equal(result.inRepo, true, "the real git answered for the repo");
});

test("when git fails in a repo, the panel doesn't offer saving, and git is asked again next time", async (t) => {
  const broken = await mkdtemp(join(tmpdir(), "fishbone-progress-broken-git-"));
  t.after(() => rm(broken, { recursive: true, force: true }));
  await writeFile(join(broken, "git"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const fresh = await newRepo(t);
  const inRepo = async () => {
    const result = await handleGetDashboard({ workspaceId: "ws-1", workspaceDirectory: fresh.directory }, context);
    assert.ok("dashboard" in result);
    return result.inRepo;
  };
  assert.equal(await withPathFirst(broken, inRepo), false, "git can't answer, so the panel doesn't offer saving");
  assert.equal(await inRepo(), true, "git answers once it works again");
});

test("Paseo's own paseo-progress skill links are never touched, even when they look outdated", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "fishbone-progress-paseo-skill-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const paseoCopy = join(home, ".paseo", "plugins", "progress", "x", "skills", "paseo-progress");
  await mkdir(paseoCopy, { recursive: true });
  const paseoLink = join(home, ".claude", "skills", "paseo-progress");
  await mkdir(dirname(paseoLink), { recursive: true });
  await symlink(paseoCopy, paseoLink);
  const plugin = fileURLToPath(new URL("..", import.meta.url));
  await relinkSkill(defaultSkillPaths(home), plugin);
  await installSkill(defaultSkillPaths(home), plugin);
  assert.equal(await readlink(paseoLink), paseoCopy);
  assert.equal(await readlink(join(home, ".claude", "skills", "fishbone-progress")), join(plugin, "skills", "fishbone-progress"));
});

test("the shipped skill teaches the fishbone-progress command only, with no Paseo tools or names left", async () => {
  const text = await readFile(new URL("../skills/fishbone-progress/SKILL.md", import.meta.url), "utf8");
  assert.match(text, /^name: fishbone-progress$/m);
  assert.doesNotMatch(text, /Paseo|paseo-progress|ToolSearch|mcp__/);
  assert.match(text, /fishbone-progress --help/);
  assert.match(text, /fishbone-progress ticket update T03 --stage Build/, "the subagent prompt (#308: the snippet spells out Build, Verify and done)");
  assert.match(text, /`start` refuses while a run is unfinished/, "the skill keeps an open run visible");
  assert.match(text, /`--replace` only when the user asks to abandon that run/, "replacement is the user's call");
});

test("every command and flag the skill teaches is one fishbone-progress accepts", async () => {
  const commands: [string[], string[]][] = [
    [["show"], []],
    [["start"], ["--item-label", "--replace"]],
    [["ticket", "add"], ["--estimate", "--waits-for", "--source"]],
    [["ticket", "update"], ["--status", "--stage", "--estimate"]],
    [["deliverable", "add"], ["--ticket"]],
    [["activity", "add"], ["--ticket"]],
    [["ticker", "set"], []],
    [["stuck", "set"], []],
    [["question", "ask"], ["--option", "--recommend", "--big", "--file"]],
    [["question", "answer"], ["--words"]],
    [["question", "update"], ["--background", "--recommend"]],
    [["finish"], []],
  ];
  for (const [command, flags] of commands) {
    const output: string[] = [];
    assert.equal(await runCli([...command, "--help"], { cwd: process.cwd(), out: (line) => output.push(line) }), 0, command.join(" "));
    for (const flag of flags) assert.match(output.join("\n"), new RegExp(`${flag}\\b`), `${command.join(" ")} ${flag}`);
  }
});

// Host-open hands a path to another program, which reads it later. What it gets
// is a private copy of exactly the bytes the handle proved, so swapping the
// recorded path afterwards changes nothing the app sees, and a file too large to
// copy is refused instead of opened by its recorded path.
test("the app is handed a copy of the validated file, and a large file is refused rather than reopened", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  await mkdir(join(w.directory, "reports"));
  await writeFile(join(w.directory, "reports", "review.md"), "# Review\n\nNo blockers.\n");
  await w.run("deliverable", "add", "Review", "reports/review.md");
  const secret = await mkdtemp(join(tmpdir(), "fishbone-progress-secret-"));
  t.after(() => rm(secret, { recursive: true, force: true }));
  await writeFile(join(secret, "secret.md"), "# Secret\n");
  const handed: string[] = [];
  await openDeliverable(w.directory, "D1", async (path) => {
    handed.push(path);
  });
  assert.equal(handed.length, 1);
  // The recorded path is replaced after the press: the app still reads the
  // validated bytes, because it was never handed that path.
  await rm(join(w.directory, "reports", "review.md"));
  await symlink(join(secret, "secret.md"), join(w.directory, "reports", "review.md"));
  assert.equal(await readFile(handed[0]!, "utf8"), "# Review\n\nNo blockers.\n", "the copy is what the app reads");
  assert.notEqual(handed[0], join(w.directory, "reports", "review.md"));
  assert.ok(handed[0]!.startsWith(join(w.store, "opens")), "the copy lives in the plugin's own folder");
  // Too large to copy is refused, never handed over by its own path.
  const big = join(w.directory, "big.pdf");
  await writeFile(big, "%PDF");
  await truncate(big, MAX_HOST_OPEN_BYTES + 1);
  await w.run("deliverable", "add", "Big", "big.pdf");
  await assert.rejects(
    openDeliverable(w.directory, "D2", async (path) => {
      handed.push(path);
    }),
    /too large to hand to its app from here/,
  );
  assert.equal(handed.length, 1, "nothing more reached the app");
});

// A recorded name can be a link: the confirmation is about the file, so the
// resolved target has to be named, and recording one says which file it read.
test("deliverable import confirms a link's target, not just the link's name", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const away = await mkdtemp(join(tmpdir(), "fishbone-progress-away-"));
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => Promise.all([rm(away, { recursive: true, force: true }), rm(scratch, { recursive: true, force: true })]));
  const secret = join(away, "secret.md");
  await writeFile(secret, "# Secret\n");
  const link = join(scratch, "review.md");
  await symlink(secret, link);
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Review", path: link, kind: "file" })}\n`,
  );
  const target = await realpath(secret);
  const bare = await w.run("deliverable", "import", "D1");
  assert.equal(bare.code, 1, bare.text);
  assert.match(bare.text, /which is .*secret\.md/, "the hint names the file the link leads to");
  const viaLink = await w.run("deliverable", "import", "D1", "--source", link);
  assert.equal(viaLink.code, 1, viaLink.text);
  assert.match(viaLink.text, /is recorded at .*review\.md, which is .*secret\.md, not .*review\.md\. Nothing was copied\./);
  const copied = await w.run("deliverable", "import", "D1", "--source", target);
  assert.equal(copied.code, 0, copied.text);
  assert.match(copied.text, /copied .*secret\.md into this dashboard's attachments/);
  const { dashboard } = await w.dashboard();
  assert.match(await readFile(dashboard.deliverables[0]!.path!, "utf8"), /# Secret/, "the copy holds the target's bytes");
  // Recording a link makes the same point at once: the copy's note names the file.
  const added = await w.run("deliverable", "add", "Linked review", link);
  assert.equal(added.code, 0, added.text);
  assert.match(added.text, /the file it names is .*secret\.md/);
});

// #112 review (P1, P2): the command prints a suggested import for the operator
// to run. Every argument is one literal shell word — no `$…`, backticks, `=cmd`
// or quote tricks — and the run it names is one the CLI resolves back to the
// same run, not a title that may repeat or look like a number.
async function argvThroughShell(t: TestContext, command: string, cwd: string): Promise<string[]> {
  // A stub the shell finds first, so the suggested command is really parsed,
  // word-split and expanded by `sh` — and nothing in it can run.
  const bin = await mkdtemp(join(tmpdir(), "fishbone-progress-bin-"));
  t.after(() => rm(bin, { recursive: true, force: true }));
  await writeFile(join(bin, "fishbone-progress"), '#!/bin/sh\nfor word in "$@"; do printf "%s\\0" "$word"; done\n', { mode: 0o700 });
  const seen = join(bin, "argv");
  const ran = spawnSync("sh", ["-c", `${command} > ${JSON.stringify(seen)}`], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` },
  });
  assert.equal(ran.status, 0, `the suggested command runs: ${ran.stderr}`);
  return (await readFile(seen, "utf8")).split("\0").filter(Boolean);
}

test("a suggested import command is one literal argument list, and names its run unambiguously", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const nasty = join(scratch, `$(touch pwned)'quote`.concat(".md"));
  await writeFile(nasty, "# Review\n");
  // mkdtemp hands back /var/…, which is a link to /private/var/…: the hint
  // names the file it resolved to.
  const canonical = await realpath(nasty);
  await w.run("start", "Phase 1: review");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: `Report $(touch pwned) "x"`, path: nasty, kind: "file" })}\n`,
  );
  await w.run("finish", "Reviewed");
  await w.run("start", "Phase 2: release");

  // The id is reused, so the suggestion names the run by its own stable id —
  // not the ordinal the operator typed, which a later run would shift.
  const { readRuns: readRunsNow } = await import("./progress-file.ts");
  const named = (await readRunsNow(w.store)).runs.find((run) => run.title.startsWith("Phase 1"))!;
  const suggested = await w.run("deliverable", "import", "D1", "--run", "2");
  assert.equal(suggested.code, 1, suggested.text);
  const said = suggested.text.match(/Copy it with: (fishbone-progress deliverable import .*)$/m);
  assert.ok(said, `the suggestion is a whole command: ${suggested.text}`);
  const sandbox = await mkdtemp(join(tmpdir(), "fishbone-progress-cwd-"));
  t.after(() => rm(sandbox, { recursive: true, force: true }));
  assert.deepEqual(
    await argvThroughShell(t, said![1]!, sandbox),
    ["deliverable", "import", "D1", "--source", canonical, "--run", `#${named.id}`],
    "every argument arrives exactly as generated, and nothing in it expanded",
  );
  assert.deepEqual(await readdir(sandbox), [], "nothing in the command was executed by the shell");

  // Found in an earlier run without --run: the hint names that run by its id,
  // because the title can repeat or be read as an ordinal or `latest`.
  const auto = await w.run("deliverable", "import", "D1");
  assert.equal(auto.code, 1, auto.text);
  const autoSaid = auto.text.match(/Copy it with: (fishbone-progress deliverable import .*)$/m);
  assert.ok(autoSaid, auto.text);
  const { readRuns: readTheRuns } = await import("./progress-file.ts");
  const older = (await readTheRuns(w.store)).runs.find((run) => run.title.startsWith("Phase 1"))!;
  assert.deepEqual(await argvThroughShell(t, autoSaid![1]!, sandbox), ["deliverable", "import", "D1", "--source", canonical, "--run", `#${older.id}`], "the hint names the run by its own id");
  // And that selector is one the CLI resolves back to the same run.
  const repaired = await w.run("deliverable", "import", "D1", "--source", canonical, "--run", `#${older.id}`);
  assert.equal(repaired.code, 0, repaired.text);
  assert.match(repaired.text, /for the run "Phase 1: review"/);
  // A title that looks like a selector is still only a title when it is one.
  const byTitle = await w.run("deliverable", "import", "D1", "--source", canonical, "--run", "#999");
  assert.equal(byTitle.code, 1, byTitle.text);
  assert.match(byTitle.text, /No run matches "#999"/);
});

// #112 recheck (P2): a hint's selector must still mean the same run after
// another one starts. Keeping the ordinal the operator typed repaired a
// different run — its D1 had the same recorded source — and left the first one
// alone.
test("a hinted selector still repairs the same run after the ordinals drift", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const report = join(scratch, "report.md");
  await writeFile(report, "# First run\n");
  await w.run("start", "Repeat");
  await writeFile(report, "# First run\n");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Report", path: report, kind: "file" })}\n`,
  );
  await w.run("finish", "done");
  // The second run records the same source as its own D1; the third has none.
  await w.run("start", "Repeat");
  await writeFile(report, "# Second run\n");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(3).toISOString(), type: "deliverable.add", id: "D1", title: "Report", path: report, kind: "file" })}\n`,
  );
  await w.run("finish", "done");
  await w.run("start", "Release");

  const { readRuns: readTheRuns } = await import("./progress-file.ts");
  const runs = (await readTheRuns(w.store)).runs;
  const first = runs.find((run) => run.title === "Repeat" && run.id !== runs.find((other) => other.title === "Repeat")!.id)!;
  const ordinalOfFirst = runs.findIndex((run) => run.id === first.id) + 1;
  // The operator points at the first run by its ordinal.
  const asked = await w.run("deliverable", "import", "D1", "--run", String(ordinalOfFirst));
  assert.equal(asked.code, 1, asked.text);
  const said = asked.text.match(/Copy it with: (fishbone-progress deliverable import .*)$/m);
  assert.ok(said, asked.text);
  const canonical = await realpath(report);
  const argv = await argvThroughShell(t, said![1]!, w.directory);
  assert.deepEqual(argv, ["deliverable", "import", "D1", "--source", canonical, "--run", `#${first.id}`], "the hint carries the stable id, not the ordinal");

  // Another run starts before the operator retries: the ordinal now points at
  // the other Repeat, but the hint still names the run it resolved.
  await w.run("start", "Afterwards");
  await w.run("finish", "done");
  await w.run("start", "Release again");
  await w.run("deliverable", "add", "Latest", "https://example.com/pr/1");
  const repaired = await w.run(...(argv as [string, ...string[]]));
  assert.equal(repaired.code, 0, repaired.text);
  // The run the hint named got the copy; the other Repeat's D1 did not.
  const { previewDeliverable } = await import("./open.ts");
  const { snapshotNameFor } = await import("./snapshot.ts");
  const second = runs.find((run) => run.title === "Repeat" && run.id !== first.id)!;
  const one = await previewDeliverable(w.directory, "D1", first.id);
  assert.equal(one.kind, "markdown", "the run the hint named is the run repaired");
  await assert.rejects(previewDeliverable(w.directory, "D1", second.id), /is outside this worktree/, "the other run's D1 was not touched");
  const copies = await readdir(join(w.store, "attachments"));
  assert.ok(copies.includes(snapshotNameFor(report, { runId: first.id, deliverableId: "D1" })), `the copy is run one's: ${copies.join(", ")}`);
  assert.ok(!copies.includes(snapshotNameFor(report, { runId: second.id, deliverableId: "D1" })), "nothing was repaired for the run the drifted ordinal pointed at");
});

test("two runs with the same title, and titles that look like selectors, still get a usable hint", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const report = join(scratch, "report.md");
  await writeFile(report, "# Review\n");
  // The deliverable lives in the second run, whose title repeats; the runs after
  // it are called `latest` and `2`, which are selectors of their own.
  await w.run("start", "Repeat");
  await w.run("finish", "done");
  await w.run("start", "Repeat");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(9).toISOString(), type: "deliverable.add", id: "D1", title: "Report", path: report, kind: "file" })}\n`,
  );
  await w.run("finish", "done");
  for (const title of ["latest", "2"]) {
    await w.run("start", title);
    await w.run("finish", "done");
  }
  const { readRuns: readTheRuns } = await import("./progress-file.ts");
  const runs = (await readTheRuns(w.store)).runs;
  const target = runs.find((run) => run.title === "Repeat")!; // the newer of the two
  await w.run("start", "Release");
  const hinted = await w.run("deliverable", "import", "D1");
  assert.equal(hinted.code, 1, hinted.text);
  const said = hinted.text.match(/Copy it with: (fishbone-progress deliverable import .*)$/m);
  assert.ok(said, hinted.text);
  assert.match(said![1]!, /--run '#\d+'$/, `the hint names an id, not a repeated title: ${said![1]}`);
  const named = Number(/--run '#(\d+)'$/.exec(said![1]!)![1]);
  assert.equal(named, target.id, "and it is the run that holds the deliverable");
});

test("a suggestion's title and path are literal too when the file is gone", async (t) => {
  const w = await worktree(t);
  await w.run("start", "Run");
  const away = await mkdtemp(join(tmpdir(), "fishbone-progress-away-"));
  t.after(() => rm(away, { recursive: true, force: true }));
  const gone = join(away, "`touch pwned` $(id).md");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Report $(id) `id`", path: gone, kind: "file" })}\n`,
  );
  const goneRun = await w.run("deliverable", "import", "D1", "--source", gone);
  assert.equal(goneRun.code, 1, goneRun.text);
  const said = goneRun.text.match(/fishbone-progress deliverable add .*$/m);
  assert.ok(said, goneRun.text);
  const sandbox = await mkdtemp(join(tmpdir(), "fishbone-progress-cwd-"));
  t.after(() => rm(sandbox, { recursive: true, force: true }));
  assert.deepEqual(
    await argvThroughShell(t, said![0], sandbox),
    ["deliverable", "add", "Report $(id) `id`", gone],
    "both arguments are one literal word, and the backticks and $(…) stayed text",
  );
  assert.deepEqual(await readdir(sandbox), [], "nothing in the command was executed");
});

// #112 review (P1): two runs recording the same source path each keep their own
// copy, so a reviewed report in a finished run cannot be rewritten under it.
test("two runs recording the same source path each keep their own copy", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const report = join(scratch, "report.md");
  await writeFile(report, "# Run one\n");
  await w.run("start", "Phase 1: review");
  const first = await w.run("deliverable", "add", "Report", report);
  assert.equal(first.code, 0, first.text);
  await w.run("finish", "Reviewed");
  // The same path, with different bytes, recorded as the next run's D1.
  await writeFile(report, "# Run two\n");
  await w.run("start", "Phase 2: release");
  const second = await w.run("deliverable", "add", "Report", report);
  assert.equal(second.code, 0, second.text);
  const runs = (await readRuns(w.store)).runs;
  const phase1 = runs.find((run) => run.title.startsWith("Phase 1"))!;
  const one = await previewDeliverable(w.directory, "D1", phase1.id);
  assert.equal(one.kind, "markdown");
  assert.match((one as { markdown: string }).markdown, /# Run one|Run one/, "the finished run reads its own bytes");
  const two = await previewDeliverable(w.directory, "D1");
  assert.match((two as { markdown: string }).markdown, /Run two/, "the live run reads its own");
  const names = await readdir(join(w.store, "attachments"));
  assert.equal(names.length, 2, `two copies, not one shared name: ${names.join(", ")}`);
});

// #112 review (P1): a report repaired into an earlier run keeps that run's
// bytes even after a later run records the same outside source path.
test("a repaired archived report is not rewritten by a later run's copy", async (t) => {
  const w = await worktree(t);
  const scratch = await mkdtemp(join(tmpdir(), "fishbone-progress-scratch-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const report = join(scratch, "report.md");
  await writeFile(report, "# Run one\n");
  await w.run("start", "Phase 1: review");
  await appendFile(
    join(w.store, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: minutes(2).toISOString(), type: "deliverable.add", id: "D1", title: "Report", path: report, kind: "file" })}\n`,
  );
  await w.run("finish", "Reviewed");
  // A later run reuses the id; the operator names the finished one.
  await w.run("start", "Phase 2: release");
  const runs = (await readRuns(w.store)).runs;
  const phase1 = runs.find((run) => run.title.startsWith("Phase 1"))!;
  const repaired = await w.run("deliverable", "import", "D1", "--source", await realpath(report), "--run", "2");
  assert.equal(repaired.code, 0, repaired.text);
  // The later run records the same source path as its own D1, with new bytes.
  await writeFile(report, "# Run two\n");
  const second = await w.run("deliverable", "add", "Report", report);
  assert.equal(second.code, 0, second.text);
  const one = await previewDeliverable(w.directory, "D1", phase1.id);
  assert.match((one as { markdown: string }).markdown, /Run one/, "the repaired archived report keeps the bytes it was repaired from");
  const two = await previewDeliverable(w.directory, "D1");
  assert.match((two as { markdown: string }).markdown, /Run two/, "the later run reads its own copy");
});

test("ticket source references resolve against the requested run after a new run starts", async (t) => {
  const w = await worktree(t);
  await writeFile(join(w.directory, "first.txt"), "First source");
  await writeFile(join(w.directory, "second.txt"), "Second source");
  await w.run("start", "First");
  await w.run("ticket", "add", "First ticket", "--estimate", "30", "--status", "done", "--source", "first.txt");
  const first = (await readRuns(w.store)).runs[0]!.id;
  // A request issued for this run can reach the server after the next starts.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const pending = gate.then(() => previewDeliverable(w.directory, "T01.source", first));
  await w.run("finish", "Done");
  await w.run("start", "Second");
  await w.run("ticket", "add", "Second ticket", "--estimate", "30", "--source", "second.txt");
  const second = (await readRuns(w.store)).runs[0]!.id;
  release();
  assert.equal((await pending as { text: string }).text, "First source");
  assert.equal((await previewDeliverable(w.directory, "T01.source", second) as { text: string }).text, "Second source");
  assert.equal((await previewDeliverable(w.directory, "T01.source", first) as { text: string }).text, "First source");
  assert.equal((await previewDeliverable(w.directory, "T01.source") as { text: string }).text, "Second source");
});
