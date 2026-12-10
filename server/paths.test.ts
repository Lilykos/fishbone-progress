// Characterization of path containment (#296): the behaviour the fragmented
// `outside(relative(root, path))` call sites had before `isInside` existed.
// These pin what production code did -- inside, outside, the root itself, a
// `..notes` name, `..` escapes and symlinks -- so unifying the predicate can
// be checked against them instead of against a redesign.
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { test, type TestContext } from "node:test";
import {
  canonicalForCompare,
  dashboardRoot,
  expandHome,
  findRoot,
  hasGitEntry,
  inGitFolder,
  isInside,
  outside,
  paseoStateRoot,
  progressRoot,
  rootedPath,
  subagentCheckoutOf,
} from "./paths.ts";

// The composition every call site used before #296.
function wasInside(root: string, path: string): boolean {
  return !outside(relative(root, path));
}

// A throwaway HOME so the Paseo-state refusal below never touches the real
// ~/.local/state/paseo-progress, the same guard the other server tests use.
const HOME = realpathSync(await mkdtemp(join(tmpdir(), "fishbone-progress-paths-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));

async function temp(t: TestContext): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-paths-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test("inside: children, deep children and the root itself are inside", () => {
  const root = join(sep, "work", "root");
  assert.equal(wasInside(root, root), true, "the root itself");
  assert.equal(wasInside(root, join(root, "file.md")), true);
  assert.equal(wasInside(root, join(root, "a", "b", "c.md")), true);
  assert.equal(wasInside(`${root}${sep}`, join(root, "file.md")), true, "a trailing separator on the root");
  assert.equal(wasInside(sep, join(sep, "anything")), true, "the filesystem root contains everything");
  assert.equal(wasInside(sep, sep), true);
});

test("inside: a `..notes` name and a `..` that stays in are not escapes", () => {
  const root = join(sep, "work", "root");
  assert.equal(wasInside(root, join(root, "..notes")), true, "`..notes` is a name, not a step out");
  assert.equal(wasInside(root, join(root, "..notes", "file.md")), true);
  assert.equal(wasInside(root, join(root, "sub", "..", "file.md")), true, "climbing but staying in");
});

test("outside: parents, siblings with the root as a prefix, and `..` escapes", () => {
  const root = join(sep, "work", "root");
  assert.equal(wasInside(root, join(sep, "work")), false, "the parent");
  assert.equal(wasInside(root, join(sep, "work", "root-other", "file.md")), false, "a sibling whose name starts with the root's");
  assert.equal(wasInside(root, `${root}2`), false, "the root's name extended");
  assert.equal(wasInside(root, join(root, "sub", "..", "..", "escape.md")), false, "climbing out");
  assert.equal(wasInside(root, join(sep, "elsewhere", "file.md")), false, "an unrelated absolute path");
  assert.equal(outside(".."), true);
  assert.equal(outside(`..${sep}up`), true);
  assert.equal(outside(""), false, "an empty relative path is the root itself");
});

test("a symlink inside the root pointing out resolves outside; one pointing in stays in", { skip: process.platform === "win32" }, async (t) => {
  const root = await temp(t);
  const outsideDir = await temp(t);
  await writeFile(join(outsideDir, "secret.md"), "# Secret\n");
  await writeFile(join(root, "report.md"), "# Report\n");
  symlinkSync(outsideDir, join(root, "out-link"));
  symlinkSync(join(root, "report.md"), join(root, "in-link.md"));
  assert.equal(wasInside(root, realpathSync(join(root, "out-link", "secret.md"))), false, "resolved through the link, it leaves the root");
  assert.equal(wasInside(root, realpathSync(join(root, "in-link.md"))), true, "resolved through the link, it stays in the root");
});

test("dashboardRoot refuses Paseo's state, in whatever case the folder was typed", async (t) => {
  const worker = await temp(t);
  // On a case-insensitive volume a differently-cased spelling is the same
  // folder, so the refusal has to match it; on a case-sensitive one it is a
  // different folder and the (empty) dashboard is accepted as a root.
  const paseo = join(HOME, ".local", "state", process.platform === "linux" ? "paseo-progress" : "Paseo-Progress");
  mkdirSync(paseo, { recursive: true });
  writeFileSync(join(paseo, "keep"), "x\n");
  if (process.platform === "darwin" || process.platform === "win32") {
    assert.throws(() => dashboardRoot(worker, paseo), /Paseo's state/);
  } else {
    assert.equal(dashboardRoot(worker, paseo), await realpath(paseo));
  }
});

test("dashboardRoot accepts a folder outside Paseo's state", async (t) => {
  const worker = await temp(t);
  const coordinator = await temp(t);
  await mkdir(join(coordinator, ".git"));
  assert.equal(dashboardRoot(worker, coordinator), coordinator);
});

// The unified predicate (#296) gives the answers the characterization above
// pinned for the old composition, plus the case-folding only the Paseo check
// used to do: on a volume that ignores case, a differently-cased spelling of
// the root is the same folder; on one that distinguishes case, it is not.
const foldsCase = process.platform === "darwin" || process.platform === "win32";
const folded = (path: string): string => (foldsCase ? path.toLowerCase() : path);

test("isInside: the characterization answers, through the one predicate", () => {
  const root = join(sep, "work", "root");
  assert.equal(isInside(root, root), true, "the root itself");
  assert.equal(isInside(root, join(root, "a", "b.md")), true);
  assert.equal(isInside(root, join(root, "..notes")), true, "`..notes` is a name, not a step out");
  assert.equal(isInside(root, join(root, "sub", "..", "file.md")), true, "climbing but staying in");
  assert.equal(isInside(root, join(sep, "work")), false, "the parent");
  assert.equal(isInside(root, join(sep, "work", "root-other", "file.md")), false, "a sibling whose name starts with the root's");
  assert.equal(isInside(root, join(root, "sub", "..", "..", "escape.md")), false, "climbing out");
});

test("isInside: case differences follow the platform's filesystem", () => {
  const root = join(sep, "Work", "Root");
  const inside = join(sep, "work", "root", "file.md");
  const sibling = join(sep, "WORK", "ROOT-other", "file.md");
  assert.equal(isInside(root, inside), foldsCase);
  assert.equal(isInside(root, sibling), false, "a sibling is outside in any case");
});

test("isInside: a resolved symlink spelling keeps the characterization answers", { skip: process.platform === "win32" }, async (t) => {
  const root = await temp(t);
  const outsideDir = await temp(t);
  await writeFile(join(outsideDir, "secret.md"), "# Secret\n");
  await writeFile(join(root, "report.md"), "# Report\n");
  symlinkSync(outsideDir, join(root, "out-link"));
  symlinkSync(join(root, "report.md"), join(root, "in-link.md"));
  assert.equal(isInside(root, realpathSync(join(root, "out-link", "secret.md"))), false);
  assert.equal(isInside(root, realpathSync(join(root, "in-link.md"))), true);
});

test("canonicalForCompare: realpath, trailing separators gone, platform case-folded", { skip: process.platform === "win32" }, async (t) => {
  const root = await temp(t);
  await mkdir(join(root, "Reports"));
  const reports = join(root, "Reports");
  assert.equal(canonicalForCompare(reports), folded(await realpath(reports)));
  assert.equal(canonicalForCompare(`${reports}${sep}`), folded(await realpath(reports)), "a trailing separator compares the same");
  symlinkSync(reports, join(root, "alias"));
  assert.equal(canonicalForCompare(join(root, "alias")), folded(await realpath(reports)), "a symlink spelling resolves to the same folder");
  assert.equal(canonicalForCompare(sep), sep, "the filesystem root stays the root");
});

test("canonicalForCompare: a missing path compares by its folded spelling, and is not cached", { skip: process.platform === "win32" }, async (t) => {
  const root = await temp(t);
  const real = join(root, "real");
  await mkdir(real);
  const link = join(root, "link-to-real");
  // Probed before it exists -- through the spelling that will be a symlink --
  // the comparison can only be the lexical one.
  assert.equal(canonicalForCompare(link), folded(link));
  // Creating it must re-resolve: a cached lexical fallback would keep
  // comparing the link as its own folder and never meet the real one (#296).
  symlinkSync(real, link);
  assert.equal(canonicalForCompare(link), canonicalForCompare(real));
});

test("expandHome: only a bare `~` or `~/` expands", () => {
  const home = join(sep, "home", "tester");
  assert.equal(expandHome("~", home), home);
  assert.equal(expandHome("~/docs/x.md", home), `${home}/docs/x.md`);
  assert.equal(expandHome("~other/docs", home), "~other/docs", "another user's home is left alone");
  assert.equal(expandHome("~~", home), "~~");
  assert.equal(expandHome("./~/x", home), "./~/x");
  assert.equal(expandHome("relative/path", home), "relative/path");
  assert.equal(expandHome("~"), homedir());
});

test("rootedPath: a target in the root is rooted at the root's canonical spelling", { skip: process.platform === "win32" }, async (t) => {
  const root = await temp(t);
  const cwd = join(root, "sub");
  await mkdir(cwd);
  assert.equal(rootedPath(root, cwd, join("reports", "x.md")), join(root, "sub", "reports", "x.md"));
  assert.equal(rootedPath(root, cwd, join("..", "reports", "x.md")), join(root, "reports", "x.md"));
});

test("rootedPath: a cwd reached through a symlink spelling still roots at the canonical root", { skip: process.platform === "win32" }, async (t) => {
  const root = await temp(t);
  const elsewhere = await temp(t);
  await mkdir(join(root, "sub"));
  const spelling = join(elsewhere, "spelling");
  symlinkSync(root, spelling);
  const cwd = join(spelling, "sub");
  assert.equal(rootedPath(root, cwd, join("..", "reports", "x.md")), join(root, "reports", "x.md"));
});

test("rootedPath: outside the root it roots at the cwd, and an absolute target is itself", { skip: process.platform === "win32" }, async (t) => {
  const root = await temp(t);
  const cwd = await temp(t);
  await mkdir(join(root, "sub"));
  assert.equal(rootedPath(root, cwd, "x.md"), resolve(cwd, "x.md"));
  const absolute = join(root, "reports", "x.md");
  assert.equal(rootedPath(root, cwd, absolute), absolute);
  assert.equal(rootedPath(root, join(root, "sub"), join("..", "..", "escape.md")), resolve(join(root, "sub"), join("..", "..", "escape.md")), "climbing out of the root is rooted where it lands, for the caller to refuse");
});

// #307 gap-fill: `docs/workflow.md`'s dashboard-targeting rules, at the module
// that decides them. The CLI-level refusals are pinned in workflow.test.ts (a
// typo, a plain folder, a file and Paseo's state through `runCli`); these pin
// the same answers where the path is resolved, plus the root walks above it.
test("dashboardRoot: no dashboard named is no dashboard, however it is blanked", async (t) => {
  const worker = await temp(t);
  assert.equal(dashboardRoot(worker, undefined), undefined);
  assert.equal(dashboardRoot(worker, ""), undefined);
  assert.equal(dashboardRoot(worker, "   "), undefined, "a whitespace-only flag names nothing");
});

test("dashboardRoot refuses a path that does not exist, and says where to get one", async (t) => {
  const worker = await temp(t);
  const missing = join(worker, "no-such-dashboard");
  assert.throws(
    () => dashboardRoot(worker, missing),
    (error: Error) => error.message === `No dashboard at "${missing}": that path does not exist. Give the coordinator's worktree path.`,
  );
});

test("dashboardRoot refuses a file, not only a missing path", async (t) => {
  const worker = await temp(t);
  const file = join(worker, "not-a-folder.md");
  await writeFile(file, "# Not a dashboard\n");
  assert.throws(
    () => dashboardRoot(worker, file),
    (error: Error) => error.message === `No dashboard at "${file}": it is not a folder. Give the coordinator's worktree path.`,
  );
});

test("dashboardRoot walks from a subfolder to the worktree root, and expands `~`", async (t) => {
  const worker = await temp(t);
  const coordinator = await temp(t);
  await mkdir(join(coordinator, ".git"));
  await mkdir(join(coordinator, "deep", "nested"), { recursive: true });
  assert.equal(dashboardRoot(worker, join(coordinator, "deep", "nested")), coordinator, "a subfolder names its worktree");
  const named = join(HOME, "named-dash");
  await mkdir(named);
  await mkdir(join(named, ".git"));
  assert.equal(dashboardRoot(worker, "~/named-dash"), named, "a leading `~` is the throwaway HOME’s folder");
});

test("findRoot: the nearest `.git` entry wins, a `.git` file counts, and no repo means the folder itself", async (t) => {
  const root = await temp(t);
  await mkdir(join(root, "a", "b", "c"), { recursive: true });
  assert.equal(findRoot(join(root, "a", "b", "c")), resolve(join(root, "a", "b", "c")), "outside any repo, the folder stands for itself");
  await writeFile(join(root, "a", ".git"), "gitdir: elsewhere\n");
  assert.equal(findRoot(join(root, "a", "b", "c")), join(root, "a"), "a linked worktree’s `.git` file is its root");
  await mkdir(join(root, "a", "b", ".git"));
  assert.equal(findRoot(join(root, "a", "b", "c")), join(root, "a", "b"), "the nearer checkout shadows the outer one");
});

test("inGitFolder and hasGitEntry: `.git` as a path step in any case, `.gitignore` is not one", async (t) => {
  assert.equal(inGitFolder(".git"), true);
  assert.equal(inGitFolder(join("a", ".git", "config")), true);
  assert.equal(inGitFolder(join("a", ".GIT", "config")), true, "Windows and macOS match names in any case");
  assert.equal(inGitFolder("a\\.git\\config"), true, "Windows writes either separator");
  assert.equal(inGitFolder(".gitignore"), false);
  assert.equal(inGitFolder(join("a", "git", "config")), false);
  assert.equal(inGitFolder(""), false);
  const root = await temp(t);
  assert.equal(hasGitEntry(root), false);
  await writeFile(join(root, ".git"), "gitdir: elsewhere\n");
  assert.equal(hasGitEntry(root), true);
});

test("paseoStateRoot is the one Paseo folder this plugin never touches", () => {
  assert.equal(paseoStateRoot(join(sep, "home", "tester")), join(sep, "home", "tester", ".local", "state", "paseo-progress"));
});

test("subagentCheckoutOf and progressRoot: only a `.claude/worktrees` checkout records on the agent’s dashboard", async (t) => {
  const repo = await temp(t);
  const checkout = join(repo, ".claude", "worktrees", "worker-1");
  await mkdir(join(checkout, "src"), { recursive: true });
  assert.equal(subagentCheckoutOf(checkout), checkout, "the shape alone decides, `.git` entry or not: findRoot falls back to the folder itself");
  const agent = await temp(t);
  await mkdir(join(agent, ".git"));
  await writeFile(join(checkout, ".git"), "gitdir: ../../.git/worktrees/worker-1\n");
  assert.equal(subagentCheckoutOf(join(checkout, "src")), checkout);
  assert.equal(progressRoot(join(checkout, "src"), agent), agent, "a subagent’s progress goes to the agent’s workspace");
  assert.equal(progressRoot(join(checkout, "src"), undefined), checkout, "with no agent folder named, the checkout stands");
  assert.equal(progressRoot(agent, join(checkout, "src")), agent, "an ordinary checkout ignores the agent folder");
  const plain = join(repo, "elsewhere");
  await mkdir(plain);
  await mkdir(join(plain, ".git"), { recursive: true });
  assert.equal(subagentCheckoutOf(plain), undefined, "a checkout anywhere else is not a subagent’s");
});
