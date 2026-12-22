// #90: one canonical workflow, a dashboard a worker can name from its own
// worktree, and a leaner skill whose commands really run.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { throwawayFileHome } from "../test-support/home.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { messages } from "../client/locales/en.ts";
import { QUIET_AFTER_MIN, STALE_AFTER_MIN } from "../shared/dashboard.ts";
import { POINT_SIZES } from "../shared/events.ts";
import { readProgress } from "./progress-file.ts";
import { dashboardFromEnv, dashboardRoot, runCli, type CliOptions } from "./cli.ts";
import { previewDeliverable } from "./open.ts";
import { findStore, stateRoot } from "./store.ts";

// Every dashboard these tests create lives under a throwaway HOME, so the real
// state folder (~/.local/state/fishbone-progress) is never touched.
const HOME = await throwawayFileHome("fishbone-progress-workflow-home-");

// Before this throwaway HOME (150f759), every run of this file left a
// workflow dashboard in the owner's real state folder:
// 242 of them were found there. The store must resolve under the throwaway HOME.
test("these tests keep their dashboards out of the real state folder", () => {
  assert.ok(stateRoot().startsWith(`${HOME}/`), `the state root ${stateRoot()} is under the throwaway HOME`);
});

const SKILL = fileURLToPath(new URL("../skills/fishbone-progress/SKILL.md", import.meta.url));
const WORKFLOW = fileURLToPath(new URL("../docs/workflow.md", import.meta.url));
const DISPATCH = fileURLToPath(new URL("../docs/dispatch-template.md", import.meta.url));
const CLAUDE = fileURLToPath(new URL("../CLAUDE.md", import.meta.url));

async function temp(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "fishbone-progress-workflow-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function run(directory: string, argv: string[], options: Omit<CliOptions, "cwd" | "out"> = {}) {
  const output: string[] = [];
  const code = await runCli(argv, { cwd: directory, out: (line) => output.push(line), ...options });
  return { code, text: output.join("\n") };
}

async function dashboardOf(directory: string) {
  return (await readProgress(findStore(directory).directory)).dashboard;
}

// A planner's worktree with a run and one ticket, written by the command.
async function planner(t: TestContext) {
  const directory = await temp(t);
  await run(directory, ["start", "Reliability", "--subtitle", "with Luna high"]);
  await run(directory, ["ticket", "add", "Ticket 01: Dashboard targeting", "--estimate", "30"]);
  return directory;
}

test("a worker in another worktree records on the named dashboard, and its claim keeps its own workspace", async (t) => {
  const plannerDirectory = await planner(t);
  const workerDirectory = await temp(t);
  const worker = { id: "w-worker", path: workerDirectory };
  const claimed = await run(
    workerDirectory,
    ["ticket", "claim", "T01", "--dashboard", plannerDirectory],
    { agentId: "session-worker", agentCwd: workerDirectory, workspace: worker },
  );
  assert.equal(claimed.code, 0, claimed.text);

  const dashboard = await dashboardOf(plannerDirectory);
  const ticket = dashboard.tickets[0]!;
  assert.equal(ticket.status, "working", "the claim on another worktree's ticket still starts it");
  assert.equal(ticket.owner?.agentId, "session-worker");
  assert.equal(ticket.owner?.workspaceId, "w-worker");
  assert.equal(ticket.owner?.path, workerDirectory, "the claim records where the worker really is, not the planner's path");

  const workerDashboard = await readProgress(findStore(workerDirectory).directory);
  assert.equal(workerDashboard.configured, false, "nothing was written to the worker's own dashboard");

  const target = dashboardRoot(workerDirectory, plannerDirectory);
  assert.equal(target, await realpath(plannerDirectory), "the path resolves from where the command runs");
  assert.equal(dashboardRoot(workerDirectory, undefined), undefined);
});

test("a report a worker records from its own worktree is copied into the dashboard, so the coordinator can preview it", async (t) => {
  const coordinator = await planner(t);
  const worker = await temp(t);
  await mkdir(join(worker, "reports"));
  await writeFile(join(worker, "reports", "review.md"), "# Review of PR #870\n\nShip it.\n");
  const added = await run(worker, ["deliverable", "add", "Review of PR #870", "reports/review.md", "--ticket", "T01", "--dashboard", coordinator]);
  assert.equal(added.code, 0, added.text);
  assert.match(added.text, /copied into this dashboard's attachments/);
  const dashboard = await dashboardOf(coordinator);
  const recorded = dashboard.deliverables[0]!.path!;
  assert.ok(recorded.startsWith(join(findStore(coordinator).directory, "attachments")), recorded);
  assert.ok(!recorded.startsWith(worker), "the panel reads the copy, never the worker's path");
  assert.equal(existsSync(findStore(worker).directory), false, "nothing is copied into the worker's own dashboard");
  const preview = await previewDeliverable(coordinator, "D1");
  assert.equal(preview.kind, "markdown");
  assert.match((preview as { markdown: string }).markdown, /Ship it\./);
  // Orca removes a worker's worktree when it finishes; the review must outlive it.
  await rm(worker, { recursive: true, force: true });
  assert.match(((await previewDeliverable(coordinator, "D1")) as { markdown: string }).markdown, /Ship it\./);
});

test("FISHBONE_PROGRESS_DASHBOARD is the second way to name the dashboard", () => {
  assert.equal(dashboardFromEnv({ FISHBONE_PROGRESS_DASHBOARD: "/planner" }), "/planner");
  assert.equal(dashboardFromEnv({ FISHBONE_PROGRESS_DASHBOARD: "  " }), undefined);
  assert.equal(dashboardFromEnv({}), undefined);
});

test("--dashboard refuses a typo, a plain folder, a file and Paseo's state", async (t) => {
  const worker = await temp(t);

  const missing = join(worker, "typo");
  const typo = await run(worker, ["start", "Run", "--dashboard", missing]);
  assert.equal(typo.code, 1, typo.text);
  assert.match(typo.text, /does not exist/);
  assert.match(typo.text, /coordinator's worktree path/);
  assert.equal(existsSync(findStore(missing).directory), false, "a typo never creates an orphan dashboard");

  const plain = await temp(t);
  const notWorktree = await run(worker, ["start", "Run", "--dashboard", plain]);
  assert.equal(notWorktree.code, 1, notWorktree.text);
  assert.match(notWorktree.text, /no worktree or fishbone Progress dashboard/);
  assert.match(notWorktree.text, /where the fishbone Progress panel never looks/);
  assert.equal(existsSync(findStore(plain).directory), false, "a plain folder that never had a dashboard is refused");

  const file = join(worker, "a-file");
  await writeFile(file, "not a dashboard\n");
  const notFolder = await run(worker, ["start", "Run", "--dashboard", file]);
  assert.equal(notFolder.code, 1, notFolder.text);
  assert.match(notFolder.text, /not a folder/);

  const paseo = join(HOME, ".local", "state", "paseo-progress");
  await mkdir(paseo, { recursive: true });
  const paseoRun = await run(worker, ["start", "Run", "--dashboard", paseo]);
  assert.equal(paseoRun.code, 1, paseoRun.text);
  assert.match(paseoRun.text, /Paseo's state/);
});

test("a folder that already has a Progress dashboard is accepted from another worktree", async (t) => {
  const coordinator = await temp(t);
  await run(coordinator, ["start", "Established"]);
  const worker = await temp(t);
  const added = await run(worker, ["ticket", "add", "Ticket 01: Added from the worker", "--estimate", "30", "--dashboard", coordinator]);
  assert.equal(added.code, 0, added.text);
  assert.equal((await dashboardOf(coordinator)).tickets[0]!.title, "Added from the worker", "the stored title has no self-number (#172)");
  assert.equal(existsSync(findStore(worker).directory), false, "nothing is written to the worker's own dashboard");
});

test("FISHBONE_PROGRESS_DASHBOARD is validated through the built CLI", async (t) => {
  const built = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));
  const worker = await temp(t);
  const missing = join(worker, "typo");
  try {
    await promisify(execFile)(process.execPath, [built, "start", "Run"], {
      cwd: worker,
      env: { ...process.env, FISHBONE_PROGRESS_DASHBOARD: missing },
    });
    assert.fail("a nonexistent env dashboard must be refused");
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string };
    assert.match(`${failed.stdout ?? ""}${failed.stderr ?? ""}`, /does not exist/);
  }
  assert.equal(existsSync(findStore(missing).directory), false);
});

test("-- ends the global flags, so --dashboard can be a command's own text", async (t) => {
  const directory = await temp(t);
  await run(directory, ["start", "Run"]);
  const added = await run(directory, ["activity", "add", "--", "--dashboard"]);
  assert.equal(added.code, 0, added.text);
  assert.equal((await dashboardOf(directory)).activity[0]!.text, "--dashboard");
});

test("a stale env dashboard does not break help, only the commands that need it", async (t) => {
  const directory = await temp(t);
  const stale = join(directory, "gone");
  const env = { dashboard: stale };

  const help = await run(directory, ["--help"], env);
  assert.equal(help.code, 0, help.text);
  assert.match(help.text, /Usage: fishbone-progress/);
  assert.doesNotMatch(help.text, /does not exist/, "help never resolves the dashboard");

  const commandHelp = await run(directory, ["ticket", "update", "--help"], env);
  assert.equal(commandHelp.code, 0, commandHelp.text);
  assert.match(commandHelp.text, /Usage: fishbone-progress ticket update/);

  const showHelp = await run(directory, ["show", "--help"], env);
  assert.equal(showHelp.code, 0, showHelp.text);

  const show = await run(directory, ["show"], env);
  assert.equal(show.code, 1, show.text);
  assert.match(show.text, /FISHBONE_PROGRESS_DASHBOARD/);
  assert.match(show.text, /Unset FISHBONE_PROGRESS_DASHBOARD or pass --dashboard/);

  const start = await run(directory, ["start", "Run"], env);
  assert.equal(start.code, 1, start.text);
  assert.match(start.text, /does not exist/);

  const flag = await run(directory, ["show", "--dashboard", stale]);
  assert.equal(flag.code, 1, flag.text);
  assert.match(flag.text, /--dashboard/);
  assert.doesNotMatch(flag.text, /FISHBONE_PROGRESS_DASHBOARD/);

  const built = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));
  const builtHelp = await promisify(execFile)(process.execPath, [built, "--help"], {
    cwd: directory,
    env: { ...process.env, FISHBONE_PROGRESS_DASHBOARD: stale },
  });
  assert.match(builtHelp.stdout, /Usage: fishbone-progress/, "the built CLI also prints help with a stale env dashboard");
  try {
    await promisify(execFile)(process.execPath, [built, "show"], {
      cwd: directory,
      env: { ...process.env, FISHBONE_PROGRESS_DASHBOARD: stale },
    });
    assert.fail("the built CLI must refuse show with a stale env dashboard");
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string };
    assert.match(`${failed.stdout ?? ""}${failed.stderr ?? ""}`, /FISHBONE_PROGRESS_DASHBOARD/);
  }
});

test("run update fixes a wrong title, and a run's subtitle is no longer an option", async (t) => {
  const directory = await planner(t);
  const updated = await run(directory, ["run", "update", "--title", "Reliability, honestly"]);
  assert.equal(updated.code, 0, updated.text);
  const dashboard = await dashboardOf(directory);
  assert.equal(dashboard.run?.title, "Reliability, honestly");

  const nothing = await run(directory, ["run", "update"]);
  assert.equal(nothing.code, 1);
  assert.match(nothing.text, /Nothing to change/);

  const help = await run(directory, ["--help"]);
  assert.match(help.text, /--subtitle is still accepted[^.]*ignored/, "--help documents --subtitle as accepted and ignored (#292), not as an option no longer offered silently");
});

test("no screen or text draws a run's subtitle any more (owner: it was overkill)", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const file of ["client/panel.tsx", "client/run-browser.tsx", "shared/show.ts"]) {
    assert.doesNotMatch(await readFile(new URL(`../${file}`, import.meta.url), "utf8"), /\.subtitle/, `${file} does not read run.subtitle`);
  }
});

test("a log written before run update still loads", async (t) => {
  const directory = await temp(t);
  const store = findStore(directory);
  await mkdir(store.directory, { recursive: true });
  await writeFile(
    join(store.directory, "progress.jsonl"),
    [
      { v: 1, ts: "2026-11-01T10:00:00.000Z", type: "run.start", title: "Older run", subtitle: "older subtitle" },
      { v: 1, ts: "2026-11-01T10:01:00.000Z", type: "ticket.add", id: "T01", title: "Older ticket", estimateMin: 30 },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n") + "\n",
  );
  const dashboard = await dashboardOf(directory);
  assert.equal(dashboard.run?.title, "Older run");
  assert.equal(dashboard.run?.subtitle, "older subtitle");
  assert.equal(dashboard.tickets[0]!.title, "Older ticket");
});

test("the skill states the one workflow and discovers Orca MCP tools", async () => {
  const text = await readFile(SKILL, "utf8");
  const lines = text.replace(/\n$/, "").split("\n").length;
  assert.ok(lines <= 85, `the skill stays concise at ${lines} lines`);
  assert.match(text, /given a ticket id and a dashboard path/, "the skill triggers for a dispatched single-ticket worker, not only long jobs (#308)");
  assert.match(text, /Dispatched with a ticket id/, "the skill puts the role gate before setup (#308)");
  assert.match(text, /## Working with fishbone Progress/);
  assert.match(text, /ticket claim/);
  assert.match(text, /--dashboard/);
  assert.match(text, /Prefer the available fishbone Progress MCP tools/);
  for (const name of ["progress_show", "progress_start", "progress_ticket_add", "progress_ticket_claim", "progress_ticket_update", "progress_question_ask", "progress_question_answer", "progress_deliverable_add", "progress_activity_add", "progress_ticker", "progress_finish", "fishbone_progress"])
    assert.ok(text.includes(name), `skill lists ${name}`);
  assert.match(text, /Do not write the same update through both interfaces/);
  assert.doesNotMatch(text, /Paseo|paseo-progress|ToolSearch|mcp__/);
});

test("Orca manifest exposes the supported fishbone Progress MCP server contract", async () => {
  const manifest = JSON.parse(await readFile(new URL("../orca-plugin.json", import.meta.url), "utf8"));
  assert.equal(manifest.engines.orca, ">=1.4.276");
  assert.deepEqual(manifest.contributes.mcpServers, [{ name: "fishbone-progress", command: "fishbone-progress", args: ["mcp"] }]);
});

const KNOWN = new Set(["start", "finish", "show", "recap", "ticket", "question", "deliverable", "activity", "ticker", "stuck", "run", "--help", "install-launcher", "uninstall"]);

// Every `fishbone-progress ...` line in a text, with a seed that makes it runnable.
// Prose like "the fishbone-progress command" is not an invocation: only a line that
// starts one (or follows a shell `&&`) counts, and only a real command word.
function commandsIn(text: string): string[] {
  const found: string[] = [];
  // Every occurrence is its own invocation: two commands can share a line.
  // A backticked prose mention ("the `fishbone-progress` command") has no space
  // after the word, so it is not an invocation.
  let from = 0;
  while (true) {
    const match = /\b(fishbone-progress)/g;
    match.lastIndex = from;
    const found_ = match.exec(text);
    if (!found_) break;
    from = found_.index + found_[1]!.length;
    if (!/\s/.test(text[from] ?? "")) continue;
    const lineEnd = text.indexOf("\n", from);
    const command = cutCommand(text.slice(from, lineEnd === -1 ? text.length : lineEnd).trim());
    if (KNOWN.has(words(command)[0]!)) found.push(command);
  }
  return found;
}

// The command stops where the prose resumes: an unquoted `;` or `,`, a
// trailing full stop, or prose right after a closing quote (`start "<title>"
// opens the run` — #292 makes a stray positional an error, so the extractor
// must not feed the prose to the command). A command's own quoted values are
// followed by a flag, another quoted value, or `<...>`, never a bare word.
// Known limit (#292/#308): a stray lowercase word directly after a completed
// value is cut as prose rather than flagged, so `ticket update T03 extra`
// executes as `ticket update T03` and the stray word is never seen. Telling
// that stray word from legitimate prose (`when you learn more`) is not
// possible here, so copies must not rely on the cut hiding a broken command;
// the fragment test below covers the flag-fragment shapes the cut would
// otherwise hide.
function cutCommand(text: string): string {
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const letter = text[index];
    if (letter === '"') {
      if (quoted && /^\s+[(A-Za-z]/.test(text.slice(index + 1))) return text.slice(0, index + 1).trim();
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (letter === ";" || letter === "," || letter === "`") return text.slice(0, index).trim();
    // A full stop ending the sentence, or a lowercase prose word after a
    // completed value (`<issue URL> when the step has an issue`): the prose
    // resumes. A lowercase word right after a flag is that flag's value
    // (`--run latest`), never the resumption.
    if (letter === "." && /^\s+[A-Z]/.test(text.slice(index + 1))) return text.slice(0, index).trim();
    if (letter === " ") {
      const word = /^\s+([a-z][\w-]*)/.exec(text.slice(index));
      if (!word) continue;
      const before = text.slice(0, index).trimEnd();
      const previous = before.split(/\s+/).pop() ?? "";
      const completedValue = />$/.test(before) || /(?:^|\s)(?:[A-Z]+\d+|\d+|[\w./-]+\.[\w]+)$/.test(before);
      if (!/^--[\w-]+$/.test(previous) && completedValue) return text.slice(0, index).trim();
    }
  }
  return text.replace(/[.;,]$/, "").trim();
}

function substitute(command: string, dashboard: string): string {
  const values: Record<string, string> = {
    "<what you are doing>": "Building the dashboard targeting",
    "<title>": "Workflow",
    "<text>": "Checking the claim path",
    "<step>": "Step",
    "<what changed>": "Changed the claim path",
    "<letter>": "A",
    "<minutes>": "30",
    "<n>": "3",
    "<source>": "docs/workflow.md",
    "<path or http(s) URL>": "docs/workflow.md",
    "<issue URL>": "docs/workflow.md",
    "<path>": "docs/workflow.md",
    "<id>": "T03",
    "<stage>": "Verify",
    "<name>": "Build",
    "<label>": "CSV",
    "<consequence>": "A file on disk",
    "<question>": "CSV or JSON?",
    "<outcome>": "Shipped the workflow",
    "<workspace>": "workflow",
    "<1|2|3|5|8>": "3",
    "<choice>": "A",
    "<question id>": "Q1",
  };
  const named: Record<string, string> = { ...values, "<the dashboard's path>": dashboard };
  return command
    .replace(/<[^>]+>/g, (token) => named[token] ?? "value")
    .replaceAll("{TICKET}", "T03")
    .replaceAll("{DASHBOARD}", dashboard)
    .replaceAll("{REPORT_PATH}", "docs/workflow.md");
}

const words = (command: string) => command.split(/\s+/);

// A shell-like split: quoted values stay one argument, as an agent would type
// them, so `--option "A=CSV | A file"` is one value.
function shellWords(text: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: string | undefined;
  let started = false;
  for (const letter of text) {
    if (quote) {
      if (letter === quote) quote = undefined;
      else current += letter;
    } else if (letter === '"' || letter === "'") {
      quote = letter;
      started = true;
    } else if (/\s/.test(letter)) {
      if (started) {
        out.push(current);
        current = "";
        started = false;
      }
    } else {
      current += letter;
      started = true;
    }
  }
  if (started) out.push(current);
  return out;
}

// A dashboard the command can act on: an open run, a ticket, an activity, a
// question with options, and a file to attach.
async function seed(t: TestContext, kind: "fresh" | "open" | "done" = "open") {
  const coordinator = await temp(t);
  const worker = await temp(t);
  for (const directory of [coordinator, worker]) await writeFile(join(directory, "docs-workflow.md"), "# Workflow\n");
  if (kind === "fresh") return { coordinator, worker };
  await run(coordinator, ["start", "Workflow", "--subtitle", "first draft"]);
  if (kind === "done") {
    await run(coordinator, ["ticket", "add", "Ticket 03: Skill", "--estimate", "30", "--status", "done"]);
    return { coordinator, worker };
  }
  for (const [id, title] of [["01", "Dashboard targeting"], ["02", "One workflow"], ["03", "Skill"]] as const) {
    await run(coordinator, ["ticket", "add", `Ticket ${id}: ${title}`, "--estimate", "30"]);
  }
  await run(coordinator, ["question", "ask", "Format", "CSV or JSON?", "--option", "A=CSV | A file", "--option", "B=JSON | A file", "--recommend", "A"]);
  return { coordinator, worker };
}

// A worker command must name the coordinator's dashboard: run from its own
// worktree with no env dashboard, an omitted flag is a failure (#90 fix round 1).
function needsDashboard(command: string): boolean {
  // Help prints without resolving any dashboard, so a `--help` mention is
  // documentation, not a worker action that must name one (#308).
  if (command.includes("--help")) return false;
  const parts = words(command);
  const first = parts[0] ?? "";
  const second = parts[1] ?? "";
  return (first === "finish") || (first === "ticket" && ["claim", "update", "add"].includes(second)) || (first === "question" && ["ask", "answer", "update"].includes(second)) || (["activity", "deliverable"].includes(first) && ["add", "import"].includes(second)) || (first === "ticker" && second === "set") || (first === "stuck" && second === "set");
}

function assertWorkerCommandsNameDashboard(source: string, commands: string[]) {
  for (const command of commands) {
    if (!needsDashboard(command)) continue;
    assert.match(command, /--dashboard/, `${source}: a worker command must pass --dashboard: fishbone-progress ${command}`);
  }
}

async function executesEveryCommand(t: TestContext, source: string, commands: string[]) {
  assert.ok(commands.length >= 5, `found ${commands.length} commands in ${source}`);
  assertWorkerCommandsNameDashboard(source, commands);
  for (const command of commands) {
    const first = words(command)[0];
    const kind = first === "start" ? "fresh" : first === "finish" ? "done" : "open";
    const { coordinator, worker } = await seed(t, kind);
    // Worker actions run from the worker's own worktree; the flag is what
    // points them at the coordinator's log. A setup command runs where the
    // coordinator works.
    const directory = command.includes("--dashboard") ? worker : coordinator;
    const argv = shellWords(substitute(command, coordinator));
    const result = await run(directory, argv, {
      agentId: "session-workflow",
      agentCwd: directory,
      workspace: { id: "w-workflow", path: directory },
    });
    assert.equal(result.code, 0, `${source}: fishbone-progress ${command}\n${result.text}`);
    assert.doesNotMatch(result.text, /Unknown command|Unknown option/, `${source}: fishbone-progress ${command}`);
  }
}

test("every command the skill shows runs as written against the CLI", async (t) => {
  await executesEveryCommand(t, "SKILL.md", commandsIn(await readFile(SKILL, "utf8")));
});

// The command agents actually run is the built one, and `npm test`/`verify`
// build it first (src/worker.test.ts already depends on that).
test("every command the skill shows also runs against the built CLI", async (t) => {
  const built = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));
  const commands = commandsIn(await readFile(SKILL, "utf8"));
  assert.ok(commands.length >= 5);
  for (const command of commands) {
    const first = words(command)[0];
    const kind = first === "start" ? "fresh" : first === "finish" ? "done" : "open";
    const { coordinator, worker } = await seed(t, kind);
    const directory = command.includes("--dashboard") ? worker : coordinator;
    const args = shellWords(substitute(command, coordinator));
    try {
      await promisify(execFile)(process.execPath, [built, ...args], {
        cwd: directory,
        env: {
          ...process.env,
          FISHBONE_PROGRESS_AGENT_ID: "session-workflow",
          ORCA_WORKSPACE_ID: "w-workflow",
          ORCA_WORKSPACE_ROOT: directory,
          // A failing lookup is what a machine without Orca's CLI answers.
          ORCA_CLI_COMMAND: "true",
        },
      });
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string };
      assert.fail(`SKILL.md: fishbone-progress ${command}\n${failure.stdout ?? ""}${failure.stderr ?? ""}`);
    }
  }
});

// The plugin's working names from development never shipped as commands: no copy an agent
// reads may tell it to run one, since nothing answers to them.
test("no copy tells an agent to run a retired command name", async () => {
  const skill = await readFile(new URL("../skills/fishbone-progress/SKILL.md", import.meta.url), "utf8");
  const workflow = await readFile(new URL("../docs/workflow.md", import.meta.url), "utf8");
  const dispatch = await readFile(new URL("../docs/dispatch-template.md", import.meta.url), "utf8");
  const { messages } = await import("../client/locales/en.ts");
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["docs/dispatch-template.md", dispatch], ["starter prompt", messages.starterPrompt()]] as const) {
    assert.doesNotMatch(text, /\b(?:tidemark|orca-progress) [a-z-]/, `${name} runs a retired name`);
    assert.doesNotMatch(text, /TIDEMARK_|ORCA_PROGRESS_/, `${name} names a retired variable`);
  }
});

test("every command the starter prompt shows exists and parses", async (t) => {
  await executesEveryCommand(t, "starter prompt", commandsIn(messages.starterPrompt()));
});

// #308: the canonical text and the dispatch template workers copy literally
// execute too, not only the skill and the starter prompt. Bare mentions the
// executor cannot run stay bare by design (see the fragment test): the
// coordinator's own-dashboard `finish`/`run update` in the Coordinator
// section, and `deliverable import` in Report compatibility, which acts on
// an older deliverable no seed can promise.
test("every command docs/workflow.md shows runs as written against the CLI", async (t) => {
  await executesEveryCommand(t, "docs/workflow.md", commandsIn(await readFile(WORKFLOW, "utf8")));
});

test("every command the dispatch template shows runs as written against the CLI", async (t) => {
  await executesEveryCommand(t, "docs/dispatch-template.md", commandsIn(await readFile(DISPATCH, "utf8")));
});

// #308 acceptance: the snippet alone, run from a third worktree that is
// neither the dashboard's nor a worker's known checkout, with only
// --dashboard pointing at the run, closes its ticket on the coordinator's
// dashboard and writes nothing to its own.
test("the snippet alone, from a different cwd with only --dashboard, closes its ticket", async (t) => {
  const coordinator = await planner(t);
  const elsewhere = await temp(t);
  await mkdir(join(elsewhere, "reports"));
  await writeFile(join(elsewhere, "reports", "review.md"), "# Review\n\nShip it.\n");
  const options = { agentId: "session-elsewhere", agentCwd: elsewhere, workspace: { id: "w-elsewhere", path: elsewhere } };
  const claimed = await run(elsewhere, ["ticket", "claim", "T01", "--dashboard", coordinator], options);
  assert.equal(claimed.code, 0, claimed.text);
  assert.equal((await dashboardOf(coordinator)).tickets[0]!.owner?.path, elsewhere, "the claim still records where the work really happened");
  for (const argv of [
    ["ticket", "update", "T01", "--stage", "Build", "--dashboard", coordinator],
    ["activity", "add", "Changed the claim path", "--ticket", "T01", "--dashboard", coordinator],
    ["ticket", "update", "T01", "--stage", "Verify", "--dashboard", coordinator],
    ["deliverable", "add", "Review", "reports/review.md", "--ticket", "T01", "--dashboard", coordinator],
    ["ticket", "update", "T01", "--status", "done", "--dashboard", coordinator],
  ]) {
    const result = await run(elsewhere, argv, options);
    assert.equal(result.code, 0, `${argv.slice(0, 2).join(" ")}: ${result.text}`);
  }
  const ticket = (await dashboardOf(coordinator)).tickets[0]!;
  assert.equal(ticket.status, "done", "the ticket closed on the coordinator's dashboard");
  assert.equal(existsSync(findStore(elsewhere).directory), false, "nothing was written under the different cwd");
});

test("the starter prompt, dispatch template, CLAUDE.md and --help agree with the canonical workflow", async () => {
  const workflow = await readFile(WORKFLOW, "utf8");
  for (const role of ["Coordinator", "Worker", "Reviewer"]) assert.match(workflow, new RegExp(role), `docs/workflow.md names the ${role}`);
  assert.match(workflow, /ticket claim/);
  assert.match(workflow, /--dashboard/);

  const dispatch = await readFile(DISPATCH, "utf8");
  assert.match(dispatch, /ticket claim/);
  assert.match(dispatch, /--dashboard/);
  assert.match(dispatch, /npm run verify/);
  assert.doesNotMatch(dispatch, /\/Users\/|ikoutsakis|\.superpowers/, "the dispatch template carries no personal paths");

  const claude = await readFile(CLAUDE, "utf8");
  assert.match(claude, /docs\/workflow\.md/);
  assert.match(claude, /ticket claim/);

  const prompt = messages.starterPrompt();
  assert.match(prompt, /ticket claim/);
  assert.match(prompt, /--dashboard/);

  const help: string[] = [];
  assert.equal(await runCli(["--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);
  assert.match(help.join("\n"), /--dashboard/);
  assert.match(help.join("\n"), /claim/);
});

// #204: the retired rules (the silence cap, the awake list, a run subtitle and the
// "Last updated" label) must not come back in any copy the agent or the owner reads.
test("no copy describes a retired rule: the silence cap, the awake list, a run subtitle, Last updated or active time", async () => {
  const retired = /ACTIVE_GAP|awake|--subtitle|Last updated|elapsed|active time/i;
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const dispatch = await readFile(DISPATCH, "utf8");
  const claude = await readFile(CLAUDE, "utf8");
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch], ["CLAUDE.md", claude], ["the starter prompt", messages.starterPrompt()]] as const)
    assert.doesNotMatch(text, retired, `${name} describes a retired rule`);
});

// Review of #209: the retired-rule check above had no hits in the old copies, so it
// passed on them too. These positive checks fail on the pre-#202 text (its "active
// time", no "time worked"): the time rule is stated in the new words wherever it is.
test("every copy that states the time rule says it in the new words: the time worked, every minute it is working", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const help: string[] = [];
  for (const command of [["ticket", "add"], ["ticket", "update"]]) {
    assert.equal(await runCli([...command, "--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);
  }
  const worked = /the time worked/;
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the starter prompt", messages.starterPrompt()], ["ticket add and ticket update --help", help.join("\n")]] as const)
    assert.match(text, worked, `${name} says the dashboard sets the time worked against the estimate`);
  // The rule itself is stated where an agent learns it: the skill and the workflow.
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow]] as const)
    assert.match(text, /every minute it is working/, `${name} says a ticket's time is every minute it is working`);
});

// #6: a real agent read Review as a stage like any other and finished a ticket
// that no one had reviewed, and its first claim had no agent to record because a
// terminal pane doesn't always export ORCA_AGENT_SESSION_ID. Both readings cost a
// worker real time, so every copy says the same thing.
test("every copy says Review is conditional and how a claim names its agent", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const dispatch = await readFile(DISPATCH, "utf8");
  const prompt = messages.starterPrompt();
  const help: string[] = [];
  assert.equal(await runCli(["--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);

  const review = /review is open|being reviewed|while a review/i;
  // #294: broad enough to catch "through Build, Verify and Review" as well as
  // "stages Build, Verify, Review" — Review is never a worker's next stage.
  const retiredStage = /Build,\s*Verify\s*(?:,|and)\s*Review/i;
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch], ["the starter prompt", prompt], ["--help", help.join("\n")]] as const) {
    assert.match(text, review, `${name} says Review is only while a review is open`);
    assert.doesNotMatch(text, retiredStage, `${name} does not list Review as a normal stage`);
  }
  // #294: the owner-facing copies get the retired-stage prohibition only (full
  // multi-copy alignment is Batch 5): they must not teach Review as a stage a
  // worker moves through either.
  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  const index = await readFile(new URL("../docs/index.html", import.meta.url), "utf8");
  const guide = await readFile(new URL("../docs/guide.html", import.meta.url), "utf8");
  for (const [name, text] of [["README.md", readme], ["docs/index.html", index], ["docs/guide.html", guide]] as const)
    assert.doesNotMatch(text, retiredStage, `${name} does not list Review as a normal stage`);
  // #168: a terminal agent's claim records its terminal, so the env var is only a fallback.
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch]] as const) {
    assert.match(text, /records the terminal it runs in/, `${name} says a terminal agent's claim works as is`);
    assert.match(text, /FISHBONE_PROGRESS_AGENT_ID/, `${name} keeps the variable as a fallback`);
    assert.match(text, /orca agent list/, `${name} says where the session id comes from`);
  }
});

// Owner report (Verbatim): a review sent fixes back in chat to a worker whose ticket
// was done, so the panel showed no agent at work. Every copy says the work goes back
// on a ticket: the worker claims the done ticket again, which reopens it at Fixes.
test("every copy says a review that sends work back reopens the ticket by claiming it", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const dispatch = await readFile(DISPATCH, "utf8");
  const prompt = messages.starterPrompt();
  const help: string[] = [];
  assert.equal(await runCli(["ticket", "claim", "--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch], ["the starter prompt", prompt], ["ticket claim --help", help.join("\n")]] as const) {
    assert.match(text, /sends work back/i, `${name} says what happens when a review sends work back`);
    assert.match(text, /reopens/i, `${name} says claiming a done ticket reopens it`);
    assert.match(text, /Fixes/, `${name} names the Fixes stage`);
  }
  // A reviewer's claim on a done ticket would otherwise reopen it at Fixes (review of this change).
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow]] as const)
    assert.match(text, /ticket claim <id> --stage Review/, `${name} has the reviewer claim with --stage Review`);
});

// The worktree names are the panel's own: no copy asks a worker to put its workspace
// name in each ticket's note, since the panel shows each task's chat and worktree itself.
test("no copy asks for the workspace name in each ticket's note", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const dispatch = await readFile(DISPATCH, "utf8");
  const prompt = messages.starterPrompt();
  const help: string[] = [];
  assert.equal(await runCli(["--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);
  const rule = /workspace'?s? name|tell the worktrees apart|--note "<workspace>"/i;
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch], ["the starter prompt", prompt], ["--help", help.join("\n")]] as const) {
    assert.doesNotMatch(text, rule, `${name} does not carry the workspace-name note rule`);
  }
});

// #172: titles carry no numbering, because the panel numbers every task from its
// id. Each copy says so, and no copy shows a numbered title as its example.
// A dispatched worker adds no tickets, so the dispatch template leaves this out (instruction review).
test("every copy that adds tickets says titles carry no numbering and the panel numbers tasks", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const prompt = messages.starterPrompt();
  const help: string[] = [];
  assert.equal(await runCli(["ticket", "add", "--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);
  const numbering = /the panel shows each task as Task NN from its id/i;
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the starter prompt", prompt], ["ticket add --help", help.join("\n")]] as const) {
    assert.match(text, numbering, `${name} says the panel numbers tasks`);
  }
});

// Instruction review: agents are asked only for what the panel uses, and every copy
// agrees on who closes a ticket. A claim starts the ticket, so no copy asks for
// --status working; the worker closes after Verify (no copy says the coordinator does);
// activity and deliverables always carry --ticket, since the panel shows them only in
// their task's dialog; and every copy asks for a record at least every 10 minutes, so the
// panel can tell a quiet worker from a stopped one (its time counts either way).
test("every copy asks only for what the panel uses, and agrees on who closes a ticket", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const dispatch = await readFile(DISPATCH, "utf8");
  const prompt = messages.starterPrompt();
  const help: string[] = [];
  assert.equal(await runCli(["--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch], ["the starter prompt", prompt], ["--help", help.join("\n")]] as const) {
    assert.doesNotMatch(text, /--status working --stage/, `${name} does not ask for --status working after a claim`);
    assert.doesNotMatch(text, /coordinator closes it|Do not mark the ticket done/i, `${name} lets the worker close its ticket`);
    assert.match(text, /every 10\s+minutes/, `${name} says how often to record`);
    assert.match(text, /--status done|then done/, `${name} says the worker marks the ticket done`);
  }
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the starter prompt", prompt]] as const)
    assert.match(text, /always pass `?--ticket/i, `${name} says to always pass --ticket`);
  // Who closes a ticket, said positively: the reviewer after a pass, never the
  // coordinator, who sends returned work back to the worker (review of this change).
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["--help", help.join("\n")]] as const) {
    assert.match(text, /done if the review passes|review that passes: `(?:fishbone-progress )?ticket update <id> --status done/i, `${name} says the reviewer closes a passing review`);
    assert.match(text, /leave workers' status and stage/i, `${name} says the coordinator leaves status and stage alone`);
    assert.match(text, /dispatch the worker again/i, `${name} says the coordinator relays work a review sends back`);
  }
});

// Story points 3 (#232): the rubric is the same in every copy, sizes 1, 2, 3, 5 and 8,
// and no copy still tells an agent to estimate minutes. Each copy is read for both.
test("every copy states the points rubric identically and none asks for minute estimates", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const dispatch = await readFile(DISPATCH, "utf8");
  const prompt = messages.starterPrompt();
  const help: string[] = [];
  assert.equal(await runCli(["--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);
  const copies = [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch], ["the starter prompt", prompt], ["--help", help.join("\n")]] as const;
  const rubric = /1 = a few edits; 2 = one or two files with tests; 3 = several files; 5 = large, with review rounds; 8 = too big/;
  for (const [name, text] of copies) {
    assert.match(text, rubric, `${name} states the rubric for sizes 1, 2, 3, 5 and 8`);
    assert.match(text, /--points/, `${name} sizes tickets with --points`);
    // `--estimate <minutes> is the old way` in --help is a compat note, not an instruction to estimate.
    // #292: the bracketed `[--estimate <minutes>]` in ticket add/update usage lists the deprecated
    // flag the commands still accept; listing it (with its compat note) is not asking for estimates.
    assert.doesNotMatch(text, /--estimate <minutes>(?! is the old way|\])|estimates? honest|honest guesses|honest `?--estimate|re-estimate|Suggested estimate|minute estimates?|estimate in minutes/i, `${name} asks for no minute estimate`);
    assert.match(text, /for over 30 minutes/, `${name} says quiet is for over 30 minutes`);
    assert.doesNotMatch(text, /longer than its estimate/, `${name} does not tie quiet to an estimate`);
  }
});

// #308: prose numbers drift independently of the code unless the test reads
// both. Every copy that states Quiet, the stale warning or the point sizes
// must state the numbers the constants carry, so changing a constant breaks
// the copies' test until the prose follows.
test("prose numbers agree with QUIET_AFTER_MIN, STALE_AFTER_MIN and POINT_SIZES", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const dispatch = await readFile(DISPATCH, "utf8");
  const prompt = messages.starterPrompt();
  const help: string[] = [];
  assert.equal(await runCli(["--help"], { cwd: process.cwd(), out: (line) => help.push(line) }), 0);
  const quiet = new RegExp(`over ${QUIET_AFTER_MIN} minutes`);
  const stale = new RegExp(`${STALE_AFTER_MIN} minutes`);
  const sizes = `${POINT_SIZES.slice(0, -1).join(", ")} or ${POINT_SIZES.at(-1)}`;
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch], ["the starter prompt", prompt], ["--help", help.join("\n")]] as const) {
    assert.match(text, quiet, `${name} says Quiet is over ${QUIET_AFTER_MIN} minutes`);
    assert.match(text, stale, `${name} says the stale warning is ${STALE_AFTER_MIN} minutes`);
    assert.match(text, /possibly stale/, `${name} names the stale warning`);
    assert.ok(text.includes(sizes), `${name} lists the point sizes as ${sizes}`);
  }
});

// #308: a worker who copies a flag-only fragment literally (`then
// `--stage Verify``, a bare `--status done`, a resize with no prefix or
// dashboard) records nothing or records on the wrong dashboard. Worker
// action forms in these copies are full; the intentional bare mentions are
// the coordinator's own-dashboard `finish`/`start`/`run update` in
// docs/workflow.md's Coordinator section, `deliverable import` in Report
// compatibility (above), SKILL §3's second `question answer`/`question
// update` mentions (the full --dashboard forms are shown once in §3), and
// CLAUDE.md's "In short" summary prose, which this test does not read.
test("no worker copy shows a flag-only fragment a literal reader would run", async () => {
  const skill = await readFile(SKILL, "utf8");
  const workflow = await readFile(WORKFLOW, "utf8");
  const dispatch = await readFile(DISPATCH, "utf8");
  const prompt = messages.starterPrompt();
  for (const [name, text] of [["SKILL.md", skill], ["docs/workflow.md", workflow], ["the dispatch template", dispatch], ["the starter prompt", prompt]] as const) {
    assert.doesNotMatch(text, /then `--(?:stage|status)/, `${name} shows no "then --stage/--status" fragment`);
    assert.doesNotMatch(text, /`--(?:stage (?:Build|Verify|Fixes)|status (?:done|blocked))`/, `${name} shows no bare backticked stage/status fragment`);
    assert.doesNotMatch(text, /`ticket (?:claim|update) <id>/, `${name} shows no bare ticket claim/update fragment`);
    assert.doesNotMatch(text, /`ticket update <id> --points/, `${name} shows no bare resize fragment`);
  }
});

// Before publishing 1.0.0: a record with no run used to open an untitled run that the next
// `start` then hid, so the work silently left the dashboard. Every recording command now asks
// for a run first; only `start` makes one.
test("with no run yet, recording refuses and says to start one; start still works", async (t) => {
  const directory = await temp(t);
  for (const argv of [
    ["ticket", "add", "Login screen", "--points", "3"],
    ["activity", "add", "Looked around"],
    ["ticker", "set", "Reading the code"],
    ["stuck", "set", "The staging server is down"],
    ["question", "ask", "Scope", "Include the admin screens?", "--option", "A=Yes | More work", "--option", "B=No | Later", "--recommend", "B"],
  ]) {
    const refused = await run(directory, argv);
    assert.equal(refused.code, 1, `${argv.slice(0, 2).join(" ")} is refused: ${refused.text}`);
    assert.match(refused.text, /No run yet\. Start one first: fishbone-progress start "<title>"/);
  }
  assert.equal(existsSync(join(findStore(directory).directory, "progress.jsonl")), false, "no progress was recorded");
  assert.equal((await run(directory, ["start", "Checkout"])).code, 0);
  assert.equal((await run(directory, ["ticket", "add", "Login screen", "--points", "3"])).code, 0, "with a run, it records");
  assert.equal((await dashboardOf(directory)).tickets.length, 1);
});

// A title is one line: a line break or a run of spaces in a run, task, question or deliverable
// title folds into one space, so every view draws it on one line.
test("titles fold onto one line: line breaks and repeated spaces become one space", async (t) => {
  const directory = await temp(t);
  await run(directory, ["start", "Checkout\nredesign  "]);
  await run(directory, ["ticket", "add", "Payment\n  step", "--points", "3"]);
  await run(directory, ["ticket", "update", "T01", "--title", "Payment\r\nstep with saved cards"]);
  await run(directory, ["question", "ask", "Delivery\ndates", "What to show?", "--option", "A=A range | Safe", "--option", "B=Nothing | Simple", "--recommend", "A", "--ticket", "T01"]);
  await writeFile(join(directory, "report.md"), "# Report\n");
  await run(directory, ["deliverable", "add", "Payment\treport\n", "report.md", "--ticket", "T01"]);
  await run(directory, ["run", "update", "--title", "Checkout\n\nredesign, phase 2"]);
  const dashboard = await dashboardOf(directory);
  assert.equal(dashboard.run?.title, "Checkout redesign, phase 2");
  assert.equal(dashboard.tickets[0]!.title, "Payment step with saved cards");
  assert.equal(dashboard.questions.open[0]!.title, "Delivery dates");
  assert.equal(dashboard.deliverables[0]!.title, "Payment report");
});
