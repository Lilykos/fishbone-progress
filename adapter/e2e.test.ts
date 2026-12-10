// The whole port, headless: the fishbone-progress command writes a run, the bundled
// worker serves it, and upstream's index.client.tsx draws it through the host.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import { appendFile, mkdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { tempFolder } from "../test-support/cleanup.ts";
import { act } from "react";
import { runCli } from "../server/cli.ts";
import { findStore } from "../server/store.ts";
import activate, { deactivate } from "../dist/worker.mjs";
import { mountClient } from "./host.tsx";
import contribute from "../index.client.tsx";
import { orcaReply } from "../test-support/orca-transport.ts";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { WAIT_STEP_MS, waitFor } from "../test-support/wait.ts";

// Every dashboard these tests make lives under a throwaway HOME, set once for the whole
// file: two tests that set none left e2e dashboards in the owner's real state folder
// (56 found). A test that sets its own still may.
process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");

test("these tests keep their dashboards out of the real state folder", () => {
  assert.ok(findStore("/repo/x").directory.startsWith(`${process.env.HOME}/`), "the store resolves under the throwaway HOME");
});

const WORKSPACE = "identity:wt2:local:e2e";

// The panel settles on its own clock (a 3s poll), so a test waits for the state
// it is about to assert instead of for a guessed number of sleeps (#101). Each
// read settles one step under `act`, then checks; a wait ends at the first
// matching read, and its timeout only bounds a state that never arrives.
function panelWait(element: HTMLElement) {
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
  const text = async () => {
    await settle();
    return element.textContent ?? "";
  };
  const textWhen = (done: (text: string) => boolean, label: string) => waitFor(text, done, label, { step: 0 });
  const button = async (name: RegExp) => {
    await settle();
    // Buttons, and the tab strip's tabs (#59), which are how a task's dialog is read.
    // The label is matched on its own, so an anchored visible label and an
    // anchored aria-label both work.
    return [...document.querySelectorAll<HTMLElement>("[role=button],[role=tab],[role=menuitem]")].find((node) => name.test(node.textContent ?? "") || name.test(node.getAttribute("aria-label") ?? ""));
  };
  const press = async (name: RegExp) => {
    const found = await waitFor(() => button(name), (node) => Boolean(node), `a button labelled ${name}`, { step: 0 });
    await act(async () => void found!.click());
  };
  return { textWhen, press };
}

test("a run recorded with the command shows on upstream's dashboard in the Orca panel", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await tempFolder("fishbone-progress-e2e-"));
  execFileSync("git", ["init", "-q", root]);
  const cli = (...argv: string[]) => runCli(argv, { cwd: root, out: () => {} });
  await cli("start", "Port Paseo Progress to Orca");
  await cli("ticket", "add", "Ticket 01: Vendor upstream", "--estimate", "30");
  await cli("ticket", "add", "Ticket 02: Draw the panel", "--estimate", "60");
  await cli("ticket", "update", "T01", "--status", "done");
  await cli("ticket", "update", "T02", "--status", "working", "--stage", "Review");
  await cli("ticker", "set", "Checking the panel in Orca");
  await cli("question", "ask", "Repo visibility", "Should the repo be public?", "--option", "A=Public | Others can install it", "--option", "B=Private | Only you", "--recommend", "A");

  // The worker, as Orca runs it, with this one workspace on this computer.
  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const row = { id: WORKSPACE, kind: "worktree" as const, name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" as const } };
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    // The test invokes the panel handler directly, as Orca does inside a panel
    // request, so the fake allows the worker's host calls.
    host: fakeOrcaHost({ workspaces: [row], allowWorkerCalls: true }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());
  assert.deepEqual(await handlers.get("progress.tools.status")!({}, {}), { state: "unsupported" });

  // The panel's `orca`, wired to that worker the way plugin.request is.
  const panelRequests: string[] = [];
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (name: string, input: unknown) => (panelRequests.push(name), orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})), { panel: "p" }))) },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));

  const panel = panelWait(element);
  const shown = await panel.textWhen((text) => /Port Paseo Progress to Orca/.test(text), "the dashboard to draw the run");
  assert.match(shown, /Port Paseo Progress to Orca/);
  assert.match(shown, /Checking the panel in Orca/, "the now line");
  assert.match(shown, /Task 02/);
  assert.match(shown, /1 of 2 tasks done/, "the headline");
  assert.doesNotMatch(shown, /tickets done, 1 question waiting for you/, "the open-question count is not repeated in the run head (#55)");
  assert.doesNotMatch(shown, /e2e · main/, "the identity line is the workspace alone: no branch (owner request)");
  assert.match(shown, /e2e[^]*Started[^]*Checking the panel in Orca/, "the workspace under the title, then the start right above the now line");
  assert.match(shown, /Updated/, "the update line says Updated");
  assert.doesNotMatch(shown, /Last updated/, "not Last updated (owner request)");
  assert.match(shown, /Q1Should the repo be public\?Waiting for you/, "the open question");
  assert.match(shown, /Questions1 waiting/, "the open-question count stays on the questions section (#55)");
  assert.match(shown, /1 question/, "the attention pill in the strip");
  assert.ok(!panelRequests.includes("adapter.workspaces"), "the focused strip does not list every workspace");
  await panel.press(/^fishbone Progress needs you$/);
  assert.match(document.querySelector("[role=dialog]")?.textContent ?? "", /Should the repo be public/, "the pill opens the question popover");
  await panel.press(/^Close$/);

  // Save to repo: the folder picker lists the repo's folders, and Use <folder>
  // starts saving the run history there.
  await mkdir(join(root, "docs"));
  // The gear menu's item, not a footer row: open the menu, then choose the item.
  await panel.press(/^fishbone Progress menu$/);
  await panel.press(/^Save to repo…/);
  await panel.press(/^docs$/);
  await panel.press(/^Use docs$/);
  const savedTo = await waitFor(
    async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
      return ((await handlers.get("progress.get")!({ workspaceId: WORKSPACE, workspaceDirectory: "x" }, {})) as { savedTo?: string }).savedTo;
    },
    Boolean,
    "the run history to be saved to docs",
    { step: 0 },
  );
  assert.equal(savedTo, "docs", "the run history is saved to docs");
});

test("a finished run's header reads the title, the workspace, the headline, Started, then Finished and its outcome", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await tempFolder("fishbone-progress-e2e-"));
  execFileSync("git", ["init", "-q", root]);
  const cli = (...argv: string[]) => runCli(argv, { cwd: root, out: () => {} });
  await cli("start", "Ship the export");
  await cli("ticket", "add", "Export button", "--estimate", "30");
  await cli("ticket", "update", "T01", "--status", "done");
  await cli("finish", "Exports ship as CSV");

  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const row = { id: WORKSPACE, kind: "worktree" as const, name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" as const } };
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: fakeOrcaHost({ workspaces: [row], allowWorkerCalls: true }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (name: string, input: unknown) => orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})), { panel: "p" })) },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));

  const shown = await panelWait(element).textWhen((text) => /Exports ship as CSV/.test(text), "the finished run to draw");
  assert.doesNotMatch(shown, /e2e · main/, "the identity line is the workspace alone: no branch");
  // The lockup leads the header: the 37px logo and the fishbone wordmark beside it, then the title and
  // the workspace's name on the line below (owner-approved wordmark).
  // #302: in the lockup the logo is decorative; found by its svg's 512 viewBox.
  const logo = [...element.querySelectorAll("svg")].find((svg) => svg.getAttribute("viewBox") === "0 0 512 512")?.parentElement;
  assert.ok(logo, "the header draws the logo");
  assert.equal((logo as HTMLElement).style.width, "37px", "15% smaller than the 48px it was, to sit beside the wordmark");
  const wordmark = element.querySelector('[role="img"][aria-label="fishbone Progress"]');
  assert.ok(wordmark && logo.compareDocumentPosition(wordmark) & Node.DOCUMENT_POSITION_FOLLOWING, "the wordmark follows the logo");
  const title = [...element.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === "Ship the export");
  const workspaceName = [...element.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === "e2e");
  assert.ok(title && workspaceName, "the title and the workspace name are drawn");
  assert.ok(wordmark.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING, "the lockup comes before the title");
  assert.ok(title.compareDocumentPosition(workspaceName) & Node.DOCUMENT_POSITION_FOLLOWING, "and the workspace name follows the title");
  assert.match(shown, /1 of 1 tasks? done[^]*Started[^]*Finished[^]*Exports ship as CSV/, "Started sits right above Finished, then the outcome");
});

// #17: a remote workspace says Progress isn't available there, and a workspace
// that disappears while its panel is open stops showing its old dashboard.
test("the panel for a remote workspace says so, and one whose workspace disappears drops its dashboard", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await tempFolder("fishbone-progress-e2e-"));
  execFileSync("git", ["init", "-q", root]);
  await runCli(["start", "Soon gone"], { cwd: root, out: () => {} });

  const rows = [{ id: WORKSPACE, kind: "worktree" as const, name: "e2e", path: "/remote/repo", branch: "main", hostId: "ssh-box", status: { state: "working" as const } }];
  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  // The same array is mutated below, so the fake sees the workspace come and go.
  const fake = fakeOrcaHost({ workspaces: rows, allowWorkerCalls: true });
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: fake.host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (name: string, input: unknown) => orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})), { panel: "p" })) },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const panel = panelWait(element);

  assert.match(await panel.textWhen((text) => /remote workspaces/.test(text), "the remote workspace notice"), /fishbone Progress isn't available for remote workspaces yet/);

  rows.splice(0, rows.length, { id: WORKSPACE, kind: "worktree", name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" } });
  await act(async () => void (await import("@tanstack/react-query")));
  // The panel polls; the local dashboard arrives, then the workspace goes away.
  assert.match(await panel.textWhen((text) => /Soon gone/.test(text), "the local dashboard"), /Soon gone/);
  rows.splice(0);
  // The worker's refusal and the dashboard can be drawn together for one poll: the
  // panel keeps its last dashboard beside the query error until the workspace
  // refresh drops it. So wait for the settled state (the notice with no dashboard),
  // not for the first frame that shows the notice (#206).
  const after = await panel.textWhen(
    (text) => /isn't a workspace Orca knows/.test(text) && !/Soon gone/.test(text),
    "the panel to drop the gone workspace and its old dashboard",
  );
  assert.match(after, /This isn't a workspace Orca knows on this computer/);
  assert.doesNotMatch(after, /Soon gone/, "the old dashboard is gone");
});

// #60: the fake transport is the headless Orca boundary. An over-budget reply is
// refused there, the panel's real query retries, and the next (bounded) reply draws.
test("an over-budget panel reply is refused and the next poll recovers", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await tempFolder("fishbone-progress-e2e-"));
  execFileSync("git", ["init", "-q", root]);
  await runCli(["start", "Recovered run"], { cwd: root, out: () => {} });

  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const row = { id: WORKSPACE, kind: "worktree" as const, name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" as const } };
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    // The test invokes the panel handler directly, as Orca does inside a panel
    // request, so the fake allows the worker's host calls.
    host: fakeOrcaHost({ workspaces: [row], allowWorkerCalls: true }).host,
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());

  let dashboardRequests = 0;
  let refused = 0;
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: unknown) => {
        const output = await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})), { panel: "p" });
        if (name === "progress.get") {
          dashboardRequests++;
          if (dashboardRequests === 1) {
            try {
              // The real reply plus one field over Orca's 1 MiB encoded limit: the
              // transport must refuse it before the panel ever sees the value.
              return orcaReply({ ...(output as Record<string, unknown>), ticker: "x".repeat(1024 * 1024) });
            } catch (error) {
              refused++;
              throw error;
            }
          }
        }
        return orcaReply(output);
      },
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const panel = panelWait(element);

  assert.match(await panel.textWhen((text) => /Recovered run/.test(text), "the retry after the refused reply"), /Recovered run/, "the retry after the refused reply draws the dashboard");
  assert.equal(refused, 1, "the transport refused the over-budget reply");
  assert.ok(dashboardRequests >= 2, `the panel retried (${dashboardRequests} progress.get requests)`);
});

// #53: the owner reviews what the agent produced from the task's dialog, in its
// Deliverables tab where the deliverable is drawn; the panel has no run-wide card
// for deliverables. The review is recorded in the log as theirs — no agent is
// messaged, started or credited, and no ticket moves.
test("a deliverable's review lives in its task's Deliverables tab, and marking it reviewed records the owner's own review", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await tempFolder("fishbone-progress-e2e-"));
  execFileSync("git", ["init", "-q", root]);
  const cli = (...argv: string[]) => runCli(argv, { cwd: root, out: () => {} });
  await cli("start", "Review run");
  await cli("ticket", "add", "Ticket 01: Report", "--estimate", "30", "--status", "working");
  await cli("activity", "add", "Drafted the report", "--ticket", "T01");
  await cli("deliverable", "add", "Report draft", "reports/draft.md", "--ticket", "T01", "--kind", "report");

  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const hostCalls: string[] = [];
  const row = { id: WORKSPACE, kind: "worktree" as const, name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" as const } };
  const fake = fakeOrcaHost({ workspaces: [row], allowWorkerCalls: true });
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: {
      call: (method: string, params?: unknown) => {
        hostCalls.push(method);
        return fake.host.call(method, params);
      },
    },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());
  // #101: hold the panel's next read of the log, so the test sees the strip as
  // it is before the refetch lands instead of racing that refetch.
  const held = new Set<() => void>();
  let holdDashboard = false;
  t.after(() => {
    for (const release of held) release();
    held.clear();
  });
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: unknown) => {
        if (name === "progress.get" && holdDashboard) await new Promise<void>((release) => held.add(release));
        return orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})) as never, { panel: "p" }));
      },
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const panel = panelWait(element);
  // The dialog is a portal, so its text is read from the document.
  const screen = panelWait(document.body);

  // The panel's own dashboard draws the run without the deliverable: no card,
  // no tab, and no second list of what is waiting for a first look.
  const top = await panel.textWhen((text) => /Review run/.test(text), "the dashboard to draw the run");
  assert.doesNotMatch(top, /To review/, "no second list of what is waiting for a first look");
  assert.doesNotMatch(top, /Report draft/, "the deliverable is not drawn on the panel itself");
  assert.equal(
    [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((node) => /Deliverables/.test(node.textContent ?? "")),
    undefined,
    "the panel has no Deliverables tab",
  );
  // From here on the panel's reads of the log wait, so only the review press's
  // own reread can change the row.
  holdDashboard = true;
  // The task's dialog lists its deliverables, each with its review.
  await panel.press(/^T01 details/);
  await panel.press(/Deliverables/);
  const shown = await screen.textWhen((text) => /Ready to review/.test(text), "the deliverable's review state in the task's dialog");
  assert.match(shown, /Report draft/, "the deliverable and its state are drawn together");
  // The review is one press away, where the deliverable is.
  await panel.press(/^Mark Report draft reviewed/);
  // The review is in the log, but the panel's reread is still held: the row keeps
  // the state it last read, because it is the reread that changes it.
  await waitFor(
    async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
      return held.size;
    },
    (count) => count > 0,
    "the panel to reread the log after the review",
    { step: 0 },
  );
  assert.match(document.body.textContent ?? "", /Ready to review/, "the row waits for the panel to read the log again rather than guessing");
  for (const release of held) release();
  held.clear();
  holdDashboard = false;
  // The reread is what shows the review: the press was recorded and the panel read
  // the log again rather than guessing.
  const reviewed = await screen.textWhen((text) => /Reviewed/.test(text), "the reviewed state once the log is read again");
  assert.doesNotMatch(reviewed, /Ready to review/);
  assert.doesNotMatch(reviewed, /To review/, "nothing draws a second list of the outputs");
  const dashboard = (await handlers.get("progress.get")!({ workspaceId: WORKSPACE, workspaceDirectory: "x" }, {})) as {
    dashboard: { deliverables: { review?: { state: string; at: string } }[] };
  };
  assert.equal(dashboard.dashboard.deliverables[0].review?.state, "reviewed", "the selected run shows the review");

  const text = await readFile(join(findStore(root).directory, "progress.jsonl"), "utf8");
  const lines = text.trim().split("\n").map((line) => JSON.parse(line));
  const reviews = lines.filter((event) => event.type === "deliverable.review");
  assert.deepEqual(
    reviews.map(({ id, state, by }) => ({ id, state, by })),
    [{ id: "D1", state: "reviewed", by: undefined }],
    "one line, recorded by the owner in the panel rather than by an agent",
  );
  assert.equal(lines.filter((event) => event.type === "ticket.update").length, 0, "a review completes no ticket");
  assert.ok(!hostCalls.includes("terminal.sendText") && !hostCalls.includes("terminal.focus"), "no agent is messaged or opened");
});

// The page preview's own path, not the Markdown one: an HTML report a worker
// recorded from its own worktree is copied into the dashboard's attachments, and
// the panel's sandboxed page reads the copy instead of saying it is outside the
// focused workspace (the popover a page outside the workspace drew).
test("an HTML report recorded from another worktree previews in the panel's sandboxed page", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await tempFolder("fishbone-progress-e2e-"));
  execFileSync("git", ["init", "-q", root]);
  const worker = await realpath(await tempFolder("fishbone-progress-e2e-worker-"));
  await mkdir(join(worker, "reports"));
  await writeFile(join(worker, "reports", "review.html"), "<h1>Review of PR 870</h1>");
  const cli = (cwd: string, ...argv: string[]) => runCli(argv, { cwd, out: () => {} });
  await cli(root, "start", "Page run");
  await cli(root, "ticket", "add", "Write review", "--estimate", "30");
  await cli(root, "activity", "add", "Wrote the review", "--ticket", "T01");
  await cli(worker, "deliverable", "add", "Review page", "reports/review.html", "--ticket", "T01", "--dashboard", root);

  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const row = { id: WORKSPACE, kind: "worktree" as const, name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" as const } };
  const fake = fakeOrcaHost({ workspaces: [row], focused: WORKSPACE, allowWorkerCalls: true });
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: { call: (method: string, params?: unknown) => fake.host.call(method, params) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: unknown) => orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})) as never, { panel: "p" })),
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const panel = panelWait(element);

  await panel.press(/^T01 details/);
  await panel.press(/Deliverables/);
  await panel.press(/Review page/);
  // The frame itself is what proves the preview: the row already carries the
  // file's name, so waiting for the name would race the read.
  const frame = await waitFor(
    async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
      // The copy is named for its run and deliverable: one run's report is
      // never another run's file.
      return [...document.querySelectorAll("iframe")].find((node) => /^review-[0-9a-f]{8}-r\d+-D1\.html$/.test(node.getAttribute("title") ?? "")) ?? null;
    },
    (node) => Boolean(node),
    "the copied page's preview",
    { step: 0 },
  );
  // The dialog is a portal, so the preview's text is read from the document.
  const shown = document.body.textContent ?? "";
  assert.doesNotMatch(shown, /isn't in the focused workspace/, "the copy is read, not refused as outside the workspace");
  assert.equal(frame!.getAttribute("sandbox"), "", "the page is drawn static: no scripts, no way out");
  const srcdoc = frame!.getAttribute("srcdoc") ?? "";
  assert.match(srcdoc, /Content-Security-Policy" content="default-src 'none'/, "the frame's policy travels with the page");
  assert.match(srcdoc, /<h1>Review of PR 870<\/h1>/, "the copy's own content is what the panel draws");
});

// #5: the click path, not just the mechanism. A Markdown deliverable's preview
// draws its links as links; pressing one asks the bundled worker to open the
// file, and the worker hands Orca the path relative to the workspace.
test("a local link in a Markdown deliverable's preview opens that file in an Orca tab", async (t) => {
  const previous = process.env.HOME;
  process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await tempFolder("fishbone-progress-e2e-"));
  execFileSync("git", ["init", "-q", root]);
  await mkdir(join(root, "docs"));
  await writeFile(join(root, "docs", "spec.md"), "# Spec");
  await writeFile(join(root, "docs", "report.md"), "# Report\n\nSee [the spec](spec.md).");
  const cli = (cwd: string, ...argv: string[]) => runCli(argv, { cwd, out: () => {} });
  await cli(root, "start", "Link run");
  await cli(root, "ticket", "add", "Write up", "--estimate", "30");
  await cli(root, "activity", "add", "Wrote up the report", "--ticket", "T01");
  await cli(root, "deliverable", "add", "Report", "docs/report.md", "--ticket", "T01");

  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const opened: unknown[] = [];
  const row = { id: WORKSPACE, kind: "worktree" as const, name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" as const } };
  // The panel's requests reach the worker's handler directly, as Orca does
  // inside a panel request, so the fake allows the worker's host calls.
  const fake = fakeOrcaHost({ workspaces: [row], focused: WORKSPACE, allowWorkerCalls: true });
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: { call: async (method: string, params?: unknown) => (method === "editor.open" ? (opened.push(params), { opened: true }) : fake.host.call(method, params)) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: unknown) => orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})) as never, { panel: "p" })),
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const panel = panelWait(element);

  await panel.press(/^T01 details/);
  await panel.press(/Deliverables/);
  await panel.press(/^Open Report$/);
  const link = await waitFor(
    async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
      return [...document.querySelectorAll("a")].find((node) => node.textContent === "the spec") ?? null;
    },
    (node) => Boolean(node),
    "the preview's link",
    { step: 0 },
  );
  await act(async () => void link!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
  await waitFor(
    async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
      return opened;
    },
    (calls) => calls.length > 0,
    "the editor.open call",
    { step: 0 },
  );
  assert.deepEqual(opened, [{ workspaceId: WORKSPACE, path: join("docs", "spec.md") }]);
});

// #112 review (P1) and recheck (P2): a finished run's HTML report is opened
// from the panel's static preview through its own run and reference. The
// recorded path stays the scratchpad it came from (an earlier run's record is
// never rewritten), so the read has to find the copy the repair made — with the
// live run reusing D1 — and its recovery actions have to be pressable while the
// run browser is still open.
async function archivedPagePanel(t: test.TestContext, html: string, extension = "html") {
  const previous = process.env.HOME;
  process.env.HOME = await tempFolder("fishbone-progress-e2e-home-");
  t.after(() => (process.env.HOME = previous));
  const root = await realpath(await tempFolder("fishbone-progress-e2e-"));
  execFileSync("git", ["init", "-q", root]);
  const scratch = await realpath(await tempFolder("fishbone-progress-e2e-scratch-"));
  await mkdir(join(scratch, "reports"));
  const report = join(scratch, "reports", `review.${extension}`);
  await writeFile(report, html);
  const cli = (cwd: string, ...argv: string[]) => runCli(argv, { cwd, out: () => {} });
  await cli(root, "start", "Phase 1: review");
  // A report recorded before recording copied files in: the record keeps the
  // scratchpad path, so the panel can only read it once it is repaired.
  await appendFile(
    join(findStore(root).directory, "progress.jsonl"),
    `${JSON.stringify({ v: 1, ts: new Date().toISOString(), type: "deliverable.add", id: "D1", title: "Review page", path: report, kind: "file" })}\n`,
  );
  await cli(root, "finish", "Reviewed");
  await cli(root, "start", "Phase 2: release");
  const imported = await runCli(["deliverable", "import", "D1", "--source", report, "--run", "2"], { cwd: root, out: () => {} });
  assert.equal(imported, 0, "the repair succeeds");

  const handlers = new Map<string, (input: unknown, context: unknown) => unknown>();
  const row = { id: WORKSPACE, kind: "worktree" as const, name: "e2e", path: root, branch: "main", hostId: "local", status: { state: "working" as const } };
  const fake = fakeOrcaHost({ workspaces: [row], focused: WORKSPACE, allowWorkerCalls: true });
  activate({
    panels: { handle: (name: string, handler: (input: unknown, context: unknown) => unknown) => (handlers.set(name, handler), { dispose() {} }) },
    host: { call: (method: string, params?: unknown) => fake.host.call(method, params) },
    settings: { get: async () => undefined, onDidChange: () => ({ dispose() {} }) },
    log: () => {},
  });
  t.after(() => deactivate());
  const pageRequests: unknown[] = [];
  // One failure can be injected into the next page read, as a transient one is.
  const injection = { failNext: false };
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: unknown) => {
        if (name === "adapter.read-page") {
          pageRequests.push(JSON.parse(JSON.stringify(input ?? {})));
          if (injection.failNext) {
            injection.failNext = false;
            return orcaReply({ error: "missing" });
          }
        }
        return orcaReply(await handlers.get(name)!(JSON.parse(JSON.stringify(input ?? {})) as never, { panel: "p" }));
      },
    },
    host: { call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : undefined) },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  let unmount!: () => void;
  await act(async () => void (unmount = mountClient(contribute, element)));
  t.after(() => act(async () => unmount()));
  const panel = panelWait(element);
  const sheet = () => document.body.textContent ?? "";
  const sheetWhen = (done: (text: string) => boolean, label: string) =>
    waitFor(
      async () => {
        await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
        return sheet();
      },
      done,
      label,
      { step: 0 },
    );
  return { root, scratch, report, cli, panel, element, pageRequests, injection, sheet, sheetWhen };
}

// The archived run browser open on the page's row is where its Retry lives.
async function openArchivedPage(spot: Awaited<ReturnType<typeof archivedPagePanel>>) {
  const { panel, sheetWhen } = spot;
  await panel.textWhen((text) => /Phase 2: release/.test(text), "the live run");
  await panel.press(/^fishbone Progress menu$/);
  await panel.press(/^Browse runs/);
  await sheetWhen((text) => /Phase 1: review/.test(text), "the run list");
  await panel.press(/^Open Phase 1: review$/);
  await sheetWhen((text) => /Review page/.test(text), "the archived run's deliverable");
}

test("an archived run's repaired HTML report opens in the panel's page preview", async (t) => {
  const spot = await archivedPagePanel(t, "<h1>Archived review</h1><script>window.__ran = true</script>");
  const { element, pageRequests, injection, panel, sheetWhen } = spot;
  await openArchivedPage(spot);
  // A transient failure first: the notice's Retry has to be a live control, not
  // one left inert behind the run browser's dialog (#112 recheck).
  injection.failNext = true;
  await panel.press(/^Open Review page$/);
  await sheetWhen((text) => /This page couldn't be read/.test(text), "the transient failure's notice");
  const retry = [...document.querySelectorAll<HTMLElement>("[role=button]")].find((node) => /Try again/.test(node.textContent ?? ""));
  assert.ok(retry, "the failure offers Try again");
  assert.equal(retry!.closest("[inert]"), null, "and it is not behind an inert layer");
  assert.equal(retry!.closest("[aria-hidden='true']"), null, "nor hidden from a screen reader");
  await act(async () => void retry!.click());
  const frame = await waitFor(
    async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
      return [...document.querySelectorAll("iframe")].find((node) => (node.getAttribute("srcdoc") ?? "").includes("Archived review")) ?? null;
    },
    (node) => Boolean(node),
    "the archived page after the retry",
    { step: 0 },
  );
  assert.equal(frame!.getAttribute("sandbox"), "", "the archived page is drawn static too");
  assert.doesNotMatch(frame!.getAttribute("srcdoc") ?? "", /<script/i, "its script is dropped like any other page's");
  assert.doesNotMatch(element.textContent ?? "", /isn't in the focused workspace/, "the copy is read, not refused as outside");
  // The read named the run and the reference, not the recorded path.
  const last = pageRequests[pageRequests.length - 1] as { ref?: string; runId?: number; path?: string };
  assert.equal(last.ref, "D1", `the page request names the deliverable: ${JSON.stringify(last)}`);
  assert.equal(typeof last.runId, "number", "and the run it belongs to");
});

test("a repaired archived Markdown report copies the existing snapshot path", async (t) => {
  const spot = await archivedPagePanel(t, "# Archived review\n", "md");
  await unlink(spot.report);
  await openArchivedPage(spot);
  await spot.panel.press(/^Open Review page$/);
  await spot.sheetWhen((text) => /Archived review/.test(text), "the recovered Markdown preview");
  const copied: string[] = [];
  const original = document.execCommand;
  document.execCommand = ((command: string) => {
    copied.push(document.querySelector("textarea")?.value ?? "");
    return command === "copy";
  }) as typeof document.execCommand;
  try {
    await spot.panel.press(/^Copy.*path/i);
    assert.equal(copied.length, 1);
    assert.notEqual(copied[0], spot.report);
    assert.ok(copied[0].startsWith(await realpath(join(findStore(spot.root).directory, "attachments"))));
    assert.equal(await readFile(copied[0], "utf8"), "# Archived review\n");
  } finally {
    document.execCommand = original;
  }
});

// #112 recheck (P2): a ref-based page whose JSON reply is over the budget still
// names the copy the worker read, so Copy offers a file that exists.
test("an oversized archived page's Copy names the copy, not the recorded path", async (t) => {
  // 600 KiB of quotes: under the raw-file budget, past it once JSON escapes them.
  const spot = await archivedPagePanel(t, "<h1>Big review</h1>" + '"'.repeat(600 * 1024));
  const { element, injection, sheet, sheetWhen, root } = spot;
  await openArchivedPage(spot);
  const copied: string[] = [];
  const exec = document.execCommand;
  document.execCommand = ((command: string) => {
    copied.push(document.querySelector("textarea")?.value ?? "");
    return command === "copy";
  }) as typeof document.execCommand;
  try {
    await openArchivedRow(spot);
    await sheetWhen((text) => /too large to preview here, and a copy outside the workspace/.test(text), "the oversized copy's notice");
    const copy = [...document.querySelectorAll<HTMLElement>("[role=button]")].find((node) => /Copy path/.test(node.textContent ?? ""));
    assert.ok(copy, "the notice offers its path");
    assert.equal(copy!.closest("[inert]"), null, "and it is pressable above the run browser");
    await act(async () => void copy!.click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
    const verified = await realpath(join(findStore(root).directory, "attachments"));
    assert.equal(copied.length, 1, "one path was copied");
    assert.ok(copied[0].startsWith(verified), `the copy is the file the worker read: ${copied[0]}`);
    assert.match(copied[0].split("/").pop() ?? "", /^review-[0-9a-f]{8}-r\d+-D1\.html$/, "the repaired copy, by its own name");
    assert.doesNotMatch(copied[0], /scratch|reports\/review\.html$/, "not the recorded scratchpad path");
    assert.match(sheet(), /Copied this page's path/);
    // The recovery dialog is gone once the copy is made: the reader is back on
    // the archived run, with no dead Copy control left in a dialog
    // (#112 recheck, P3).
    assert.equal(copy!.isConnected, false, "the recovery dialog closed");
    const dialogs = [...document.querySelectorAll<HTMLElement>("[role=dialog]")].map((node) => node.getAttribute("aria-label"));
    assert.ok(dialogs.includes("Runs"), `the archived run is back: ${JSON.stringify(dialogs)}`);
    assert.ok(!dialogs.includes("Page preview"), "and the recovery dialog is not");
    // The receipt is a live region the open dialog doesn't silence: a polite
    // region inside the panel would be inert and aria-hidden behind the run
    // browser (#112 recheck).
    const receipts = [...document.querySelectorAll<HTMLElement>("[role=status], [aria-live=polite]")].filter((node) =>
      /Copied this page's path/.test(node.textContent ?? ""),
    );
    assert.ok(receipts.length, "the receipt is announced");
    for (const node of receipts) {
      assert.equal(node.closest("[inert]"), null, "and not behind an inert layer");
      assert.equal(node.closest("[aria-hidden='true']"), null, "nor hidden from a screen reader");
    }
  } finally {
    document.execCommand = exec;
    assert.ok(element);
    void injection;
  }
});

async function openArchivedRow(spot: Awaited<ReturnType<typeof archivedPagePanel>>) {
  await spot.panel.press(/^Open Review page$/);
  await act(async () => new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS)));
}
