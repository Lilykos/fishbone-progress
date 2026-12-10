// #292: argument parsing is one pass for every command. These tests pin the
// repros from the issue: the dashboard flag in either position must not steal
// a launcher/uninstall target, `show` and `recap` take no stray arguments,
// extra positionals are a usage error, `--` ends flag scanning (including
// `--help`), group `--help` prints the group's commands, usage errors go to
// the error sink (stderr in the built command) while help and results go to
// stdout, titles lose C0/C1/DEL controls, and the help text matches the flags
// the commands accept.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { runCli, type CliOptions } from "./cli.ts";
import { readProgress } from "./progress-file.ts";
import { findStore } from "./store.ts";

// Every dashboard these tests create lives under a throwaway HOME, as in
// workflow.test.ts, so the real state folder is never touched.
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
const HOME = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-cli-args-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

const BUILT = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));
const PACKAGE_VERSION = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version as string;

async function temp(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "fishbone-progress-cli-args-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await promisify(execFile)("git", ["init", "-q"], { cwd: directory });
  return directory;
}

async function cli(directory: string, argv: string[], options: Omit<CliOptions, "cwd" | "out" | "err"> = {}) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const code = await runCli(argv, {
    cwd: directory,
    out: (line) => stdout.push(line),
    err: (line) => stderr.push(line),
    ...options,
  });
  return { code, text: stdout.join("\n"), errText: stderr.join("\n") };
}

async function dashboardOf(directory: string) {
  return (await readProgress(findStore(directory).directory)).dashboard;
}

// A worktree with a run and one ticket, recorded by the command itself.
async function seeded(t: TestContext): Promise<string> {
  const directory = await temp(t);
  assert.equal((await cli(directory, ["start", "Run"])).code, 0);
  assert.equal((await cli(directory, ["ticket", "add", "Login screen", "--points", "2"])).code, 0);
  return directory;
}

test("install-launcher with --dashboard=<path> before it installs at its own target, not a file named install-launcher", async (t) => {
  const directory = await temp(t);
  const target = join(directory, "bin", "fishbone-progress");
  const result = await cli(directory, [`--dashboard=${join(directory, "elsewhere")}`, "install-launcher", target]);
  assert.equal(result.code, 0, result.errText);
  assert.equal(result.errText, "");
  assert.match(result.text, /Installed the launcher at/);
  assert.ok(existsSync(target), "the launcher is at the target the operator named");
  assert.equal(existsSync(join(directory, "install-launcher")), false, "no file literally named install-launcher in the cwd");
});

test("install-launcher with --dashboard <path> before it installs at its own target, not at the dashboard path", async (t) => {
  const directory = await temp(t);
  const dashboard = await temp(t);
  const target = join(directory, "bin", "fishbone-progress");
  const result = await cli(directory, ["--dashboard", dashboard, "install-launcher", target]);
  assert.equal(result.code, 0, result.errText);
  assert.ok(existsSync(target), "the launcher is at the target the operator named");
});

test("uninstall with --dashboard <path> before it removes the named target", async (t) => {
  const directory = await temp(t);
  const dashboard = await temp(t);
  const target = join(directory, "bin", "fishbone-progress");
  assert.equal((await cli(directory, ["install-launcher", target])).code, 0);
  assert.ok(existsSync(target));
  const result = await cli(directory, ["--dashboard", dashboard, "uninstall", target]);
  assert.equal(result.code, 0, result.errText);
  assert.equal(existsSync(target), false, "the named launcher was removed");
  assert.match(result.text, /Removed /);
});

test("install-launcher and uninstall refuse extra positionals and write nothing", async (t) => {
  const directory = await temp(t);
  const target = join(directory, "bin", "fishbone-progress");
  const installed = await cli(directory, ["install-launcher", target, "extra"]);
  assert.equal(installed.code, 1);
  assert.equal(installed.text, "");
  assert.match(installed.errText, /Usage: fishbone-progress install-launcher \[path\]/);
  assert.equal(existsSync(target), false, "a refused install writes nothing");

  const removed = await cli(directory, ["uninstall", target, "extra"]);
  assert.equal(removed.code, 1);
  assert.match(removed.errText, /Usage: fishbone-progress uninstall \[path\]/);
});

test("show ignores no arguments: --bogus and a stray word are usage errors on stderr", async (t) => {
  const directory = await seeded(t);
  for (const argv of [["show", "--bogus", "extra"], ["show", "extra"], ["show", "--", "--help"]]) {
    const result = await cli(directory, argv);
    assert.equal(result.code, 1, argv.join(" "));
    assert.equal(result.text, "", `${argv.join(" ")} prints nothing to stdout`);
    assert.match(result.errText, /Usage: fishbone-progress show/, argv.join(" "));
  }
  const shown = await cli(directory, ["show"]);
  assert.equal(shown.code, 0, shown.errText);
  assert.match(shown.text, /Login screen/);
});

test("recap refuses unknown flags and stray positionals on stderr", async (t) => {
  const directory = await seeded(t);
  for (const argv of [["recap", "--bogus"], ["recap", "extra"]]) {
    const result = await cli(directory, argv);
    assert.equal(result.code, 1, argv.join(" "));
    assert.equal(result.text, "");
    assert.match(result.errText, /Usage: fishbone-progress recap/, argv.join(" "));
  }
});

test("extra positionals are a usage error naming the command, and record nothing", async (t) => {
  const directory = await seeded(t);
  const removed = await cli(directory, ["ticket", "remove", "T01", "T02"]);
  assert.equal(removed.code, 1);
  assert.equal(removed.text, "");
  assert.match(removed.errText, /Usage: fishbone-progress ticket remove <id>/);
  assert.equal((await dashboardOf(directory)).tickets.length, 1, "T01 was not removed by a refused command");

  const added = await cli(directory, ["ticket", "add", "Second ticket", "extra"]);
  assert.equal(added.code, 1);
  assert.match(added.errText, /Usage: fishbone-progress ticket add/);
  assert.equal((await dashboardOf(directory)).tickets.length, 1, "no second ticket was added");

  for (const argv of [
    ["start", "Another run", "extra"],
    ["ticker", "clear", "extra"],
    ["run", "update", "--title", "Renamed", "extra"],
    ["activity", "update", "A1", "text", "extra"],
    ["finish", "Done", "extra"],
  ]) {
    const result = await cli(directory, argv);
    assert.equal(result.code, 1, argv.join(" "));
    assert.match(result.errText, /Usage: fishbone-progress/, argv.join(" "));
  }
});

test("-- ends flag scanning: --help after -- is a ticket id and activity text, not help", async (t) => {
  const directory = await seeded(t);
  const claim = await cli(directory, ["ticket", "claim", "--", "--help"], { agentId: "session-args" });
  assert.equal(claim.code, 1);
  assert.equal(claim.text, "", "the help text is not printed");
  assert.match(claim.errText, /No ticket --HELP/, "the id after -- is looked up as an id");

  const noted = await cli(directory, ["activity", "add", "--", "--help"]);
  assert.equal(noted.code, 0, noted.errText);
  assert.equal((await dashboardOf(directory)).activity[0].text, "--help");
});

test("--help as an option value (with =) is the value, not help", async (t) => {
  const directory = await seeded(t);
  const updated = await cli(directory, ["ticket", "update", "T01", "--note=--help"]);
  assert.equal(updated.code, 0, updated.errText);
  assert.match(updated.text, /Updated T01/);
});

test("group --help prints the group's commands and exits 0", async (t) => {
  const directory = await seeded(t);
  const groups: [string, string[]][] = [
    ["ticket", ["ticket add", "ticket claim", "ticket remove"]],
    ["run", ["run update"]],
    ["question", ["question ask", "question answer"]],
    ["deliverable", ["deliverable add", "deliverable import"]],
    ["activity", ["activity add", "activity update"]],
    ["stuck", ["stuck set", "stuck clear"]],
    ["ticker", ["ticker set", "ticker clear"]],
  ];
  for (const [group, leaves] of groups) {
    const result = await cli(directory, [group, "--help"]);
    assert.equal(result.code, 0, `${group} --help: ${result.errText}`);
    assert.equal(result.errText, "");
    for (const leaf of leaves) assert.match(result.text, new RegExp(leaf), `${group} --help lists ${leaf}`);
  }
});

test("a bare group and an unknown subcommand are usage errors on stderr with the group's commands", async (t) => {
  const directory = await seeded(t);
  const bare = await cli(directory, ["ticket"]);
  assert.equal(bare.code, 1);
  assert.equal(bare.text, "");
  assert.match(bare.errText, /ticket add/);

  const bogus = await cli(directory, ["ticket", "bogus"]);
  assert.equal(bogus.code, 1);
  assert.match(bogus.errText, /Unknown command: ticket bogus/);
  assert.match(bogus.errText, /ticket add/);
});

test("help <group> <leaf> prints that leaf, and trailing words are an error", async (t) => {
  const directory = await seeded(t);
  const leaf = await cli(directory, ["help", "ticket", "claim"]);
  assert.equal(leaf.code, 0, leaf.errText);
  assert.match(leaf.text, /^Usage: fishbone-progress ticket claim </m);

  const group = await cli(directory, ["help", "ticket"]);
  assert.equal(group.code, 0, group.errText);
  assert.match(group.text, /ticket claim/);

  const trailing = await cli(directory, ["help", "ticket", "claim", "extra"]);
  assert.equal(trailing.code, 1);
  assert.equal(trailing.text, "");
  assert.match(trailing.errText, /Unknown command: help ticket claim extra/);
});

test("every leaf --help still exits 0 on stdout", async (t) => {
  const directory = await seeded(t);
  for (const argv of [
    ["start", "--help"],
    ["finish", "--help"],
    ["show", "--help"],
    ["recap", "--help"],
    ["ticket", "add", "--help"],
    ["ticket", "claim", "--help"],
    ["question", "ask", "--help"],
    ["deliverable", "add", "--help"],
    ["activity", "add", "--help"],
    ["install-launcher", "--help"],
    ["uninstall", "--help"],
  ]) {
    const result = await cli(directory, argv);
    assert.equal(result.code, 0, `${argv.join(" ")}: ${result.errText}`);
    assert.equal(result.errText, "", argv.join(" "));
    assert.match(result.text, /^Usage: fishbone-progress/m, argv.join(" "));
  }
});

test("usage errors go to stderr and results to stdout; unknown commands exit 1", async (t) => {
  const directory = await seeded(t);
  const unknown = await cli(directory, ["bogus-command"]);
  assert.equal(unknown.code, 1);
  assert.equal(unknown.text, "");
  assert.match(unknown.errText, /Unknown command: bogus-command/);

  const missing = await cli(directory, ["ticket", "remove", "T99"]);
  assert.equal(missing.code, 1);
  assert.equal(missing.text, "");
  assert.match(missing.errText, /No ticket T99/);
  assert.match(missing.errText, /Usage: fishbone-progress ticket remove <id>/);

  const none = await cli(directory, []);
  assert.equal(none.code, 1);
  assert.equal(none.text, "");
  assert.match(none.errText, /Usage: fishbone-progress <command>/);
});

test("--version and version print the package version; a stray word after --version is an error", async (t) => {
  const directory = await seeded(t);
  for (const argv of [["--version"], ["version"]]) {
    const result = await cli(directory, argv);
    assert.equal(result.code, 0, `${argv[0]}: ${result.errText}`);
    assert.equal(result.errText, "");
    assert.ok(result.text.includes(PACKAGE_VERSION), `${argv[0]} prints ${PACKAGE_VERSION}: ${result.text}`);
  }
  const stray = await cli(directory, ["--version", "extra"]);
  assert.equal(stray.code, 1);
  assert.equal(stray.text, "");
  assert.match(stray.errText, /Usage: fishbone-progress --version/);
});

test("--dashboard before the command still works, but a bare command word is not swallowed as its path", async (t) => {
  const coordinator = await seeded(t);
  const worker = await temp(t);
  const claimed = await cli(worker, ["--dashboard", coordinator, "ticket", "claim", "T01"], { agentId: "session-args" });
  assert.equal(claimed.code, 0, claimed.errText);
  assert.equal((await dashboardOf(coordinator)).tickets[0].status, "working");

  const eaten = await cli(worker, ["--dashboard", "ticket", "claim", "T01"]);
  assert.equal(eaten.code, 1);
  assert.equal(eaten.text, "");
  assert.match(eaten.errText, /--dashboard needs a worktree path/);
  assert.doesNotMatch(eaten.errText, /Unknown command: claim/);
});

test("a ticket title with C1 and DEL controls loses them before it is stored or shown", async (t) => {
  const directory = await seeded(t);
  // U+0085 (NEL, C1), U+007F (DEL) and U+0005 (C0) inside a title.
  const added = await cli(directory, ["ticket", "add", "Cl\u0085ean\u007fup\u0005 plan", "--points", "1"]);
  assert.equal(added.code, 0, added.errText);
  const title = (await dashboardOf(directory)).tickets[1].title;
  assert.equal(title, "Cleanup plan");
  const [shown] = [await cli(directory, ["show"])];
  assert.equal(shown.code, 0, shown.errText);
  for (const control of ["\u0085", "\u007f", "\u0005"]) assert.ok(!shown.text.includes(control), `show carries no ${JSON.stringify(control)}`);
  assert.match(shown.text, /Cleanup plan/);
});

test("help lists --estimate in ticket add and update usage, documents --subtitle as ignored, and claim promises attribution only", async (t) => {
  const directory = await seeded(t);
  for (const argv of [["ticket", "add", "--help"], ["ticket", "update", "--help"]]) {
    const result = await cli(directory, argv);
    assert.equal(result.code, 0, result.errText);
    const usage = result.text.split("\n")[0];
    assert.match(usage, /--estimate/, `${argv.join(" ")} usage lists --estimate: ${usage}`);
  }
  const start = await cli(directory, ["start", "--help"]);
  assert.match(start.text, /--subtitle is still accepted[^.]*ignored/, "start --help says --subtitle is accepted and ignored");

  const claim = await cli(directory, ["ticket", "claim", "--help"]);
  assert.doesNotMatch(claim.text, /never move it/, "claim no longer promises immunity from other sessions' updates");
  assert.match(claim.text, /can still move the ticket/, "claim says another session's changes can still move the ticket");
});

// The built command is what agents run: its stdout/stderr split and exit codes
// are the contract, not only runCli's sinks. `npm test` builds it first.
test("the built command splits stdout and stderr and keeps exit codes", async (t) => {
  assert.ok(existsSync(BUILT), "dist/server/cli.js is built (npm test builds first)");
  const directory = await seeded(t);
  const run = (args: string[]) => spawnSync(process.execPath, [BUILT, ...args], { cwd: directory, encoding: "utf8" });

  const shown = run(["show", "--bogus", "extra"]);
  assert.equal(shown.status, 1);
  assert.equal(shown.stdout, "");
  assert.match(shown.stderr, /Usage: fishbone-progress show/);

  const help = run(["--help"]);
  assert.equal(help.status, 0);
  assert.equal(help.stderr, "");
  assert.match(help.stdout, /Usage: fishbone-progress <command>/);

  const unknown = run(["bogus-command"]);
  assert.equal(unknown.status, 1);
  assert.equal(unknown.stdout, "");
  assert.match(unknown.stderr, /Unknown command: bogus-command/);

  const version = run(["--version"]);
  assert.equal(version.status, 0);
  assert.ok(version.stdout.includes(PACKAGE_VERSION), version.stdout);
  assert.equal(version.stderr, "");
});
