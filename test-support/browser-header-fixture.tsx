// A real browser page for the run header's visual checks (#207): the whole plugin
// panel is mounted through the Orca host stand-in, so the logo, title, gear, identity
// line, dated lines, Worked/Left pair, Done fold row and task rows are drawn
// exactly as the panel draws them. The state comes from the fragment:
//   #state=running  a run in progress: a working row with a stage, a Blocked row with a
//                   long reason and a waiting row; Worked and Left (the forecast exists)
//   #state=early    the same run with fewer than three tickets done: no forecast, Worked alone
//   #state=finished a finished run: Started above Finished, Took alone. Once every
//                   task is finished nothing folds (shared/dashboard.ts), so no Done row here
// The palette is Orca's CSS variables (see test-support/orca-fakes.ts), light by
// default and dark when the page's data-theme says so, so no hex reaches a component.
// data-theme="orca" is the owner's own dark theme (#245): its background, card, popover,
// muted and border values, a purple primary, and a light foreground; the status colours are
// the adapter's fallbacks, which this theme does not override.
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";

const WORKSPACE = "identity:header-browser:local";
const DIRECTORY = "/tmp/header-browser-checkout";
// A long worktree name: the identity line must truncate on one line at every width.
const WORKSPACE_NAME = "a-very-long-worktree-name-for-the-header-visual-check-branch";

const workspace = {
  id: WORKSPACE,
  projectId: "project",
  projectDisplayName: "repo",
  projectRootPath: DIRECTORY,
  directory: DIRECTORY,
  projectKind: "git",
  kind: "worktree",
  name: WORKSPACE_NAME,
  title: null,
  status: "done",
};

const finished = location.hash.includes("state=finished");
const early = location.hash.includes("state=early");
const TITLE = "Rebuild the signed-URL export flow with retries, an audit trail, a migration for the staging copies and the reviewers notes";
const BLOCKED_NOTE = "Needs the Apple ID password and the team's signing certificate before it can go on, from the release owner";
// Times are relative to now, so the panel reads them as recent (its "ago" wording).
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const doneTicket = (id: string, title: string, points: number) => ({
  id,
  title: `${id}: ${title}`,
  points,
  status: "done",
  statusSince: ago(80),
  workingSince: ago(90),
  lastUpdateAt: ago(80),
  history: [],
});

// Two finished tasks fold into the Done row (a fold needs two and an open task after
// them); the working, blocked and waiting rows follow it.
const running = {
  run: { title: TITLE, itemLabel: "Ticket", startedAt: ago(90), finished: null },
  updatedAt: ago(2),
  ticker: { text: "Verifying T03 at 320 and 430 px", since: ago(2) },
  stuck: [
    { kind: "blocked", key: "blocked:T04", ticketId: "T04", title: "T04: Notarize the app", since: ago(30), note: BLOCKED_NOTE },
  ],
  tickets: [
    doneTicket("T01", "Export schema", 2),
    doneTicket("T02", "Release notes draft", 2),
    {
      id: "T03",
      title: "T03: Signed URLs",
      points: 3,
      status: "working",
      statusSince: ago(75),
      stage: "Verifying both regressions against a narrow panel, at 320 and 430",
      stageSince: ago(60),
      workingSince: ago(75),
      lastUpdateAt: ago(2),
      owner: { agentId: "agent-live", claimed: true },
      history: [],
    },
    {
      id: "T04",
      title: "T04: Notarize the app",
      points: 2,
      status: "blocked",
      statusSince: ago(30),
      note: BLOCKED_NOTE,
      lastUpdateAt: ago(30),
      history: [],
    },
    {
      id: "T05",
      title: "T05: Publish the release",
      points: 2,
      status: "not_started",
      statusSince: ago(90),
      waitingFor: { id: "T03", title: "T03: Signed URLs" },
      waitsFor: "T03",
      history: [],
    },
  ],
  progress: {
    percent: 36,
    donePoints: 4,
    totalPoints: 11,
    forecastLeftMin: 130,
    segments: [
      { id: "T01", points: 2, status: "done" },
      { id: "T02", points: 2, status: "done" },
      { id: "T03", points: 3, status: "working" },
      { id: "T04", points: 2, status: "blocked" },
      { id: "T05", points: 2, status: "not_started", waiting: true },
    ],
  },
};

const finishedRun = {
  run: { title: TITLE, itemLabel: "Ticket", startedAt: ago(90), finished: { at: ago(20), outcome: "All four tasks done" } },
  updatedAt: ago(20),
  ticker: null,
  stuck: [],
  tickets: [doneTicket("T01", "Export schema", 2), doneTicket("T02", "Release notes draft", 2), doneTicket("T03", "Signed URLs", 3), doneTicket("T04", "Notarize the app", 2), doneTicket("T05", "Publish the release", 2)],
  progress: {
    percent: 100,
    donePoints: 11,
    totalPoints: 11,
    forecastLeftMin: null,
    tookMin: 142,
    segments: [
      { id: "T01", points: 2, status: "done" },
      { id: "T02", points: 2, status: "done" },
      { id: "T03", points: 3, status: "done" },
      { id: "T04", points: 2, status: "done" },
      { id: "T05", points: 2, status: "done" },
    ],
  },
};

// Fewer than three finished tickets: the forecast is null, so the header has no LEFT (#231).
const earlyRun = { ...running, progress: { ...running.progress, forecastLeftMin: null } };
const state = finished ? finishedRun : early ? earlyRun : running;
const dashboard = {
  configured: true,
  dashboard: {
    ...state,
    stale: false,
    headline: [],
    reporting: [],
    questions: { open: [], answered: [] },
    deliverables: [],
    activity: [],
    issues: [],
  },
  panelOpened: true,
  file: "/tmp/home/.local/state/fishbone-progress/workspaces/x.jsonl",
  savedTo: null,
  inRepo: true,
  lastSave: null,
  root: DIRECTORY,
  version: "v1",
};

// Everything the header reads, answered the way Orca answers it.
const replies: Record<string, unknown> = {
  "adapter.workspace": workspace,
  "adapter.workspaces": [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: WORKSPACE_NAME, status: "done" }],
  "adapter.agent": { title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" },
  "progress.get": dashboard,
  "progress.attention": { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: true },
  "progress.whats-new.get": null,
  "progress.launcher.status": { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true },
  "progress.tools.status": { state: "unsupported" },
  "progress.skill.status": { state: "current", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "current" }] },
  "progress.skill.read": { markdown: "# fishbone-progress", description: "Record progress" },
};

const settings: Record<string, unknown> = { "questions.mode": "work-around", "notifications.questions": true, "display.workingIndicator": "spinner" };

(globalThis as Record<string, unknown>).orca = {
  plugin: {
    request: async (name: string) => {
      if (name in replies) return replies[name];
      throw new Error(`Unexpected RPC ${name}`);
    },
  },
  host: {
    call: async (method: string) => (method === "workspace.readContext" ? { workspaceId: WORKSPACE } : method === "agents.list" ? { agents: [] } : undefined),
  },
  settings: {
    get: async (key: string) => settings[key],
    set: async (key: string, value: unknown) => {
      settings[key] = value;
    },
    onDidChange: () => ({ dispose() {} }),
  },
  on: () => ({ dispose() {} }),
};

// Orca's palette as CSS variables: light by default, dark under data-theme="dark", the owner's theme under "orca".
const palette = document.createElement("style");
palette.textContent = `
  :root {
    --orca-background: #ffffff; --orca-card: #f8f8fa; --orca-muted: #eeeef2;
    --orca-border: #d9d9de; --orca-foreground: #18181b; --orca-muted-foreground: #6b6b74;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
  }
  :root[data-theme="dark"] {
    --orca-background: #121216; --orca-card: #1a1a20; --orca-muted: #26262e;
    --orca-border: #35353f; --orca-foreground: #ededef; --orca-muted-foreground: #a6a6b0;
    --orca-primary: #7aa2ff; --orca-primary-foreground: #101014;
  }
  :root[data-theme="orca"] {
    --orca-background: #282a36; --orca-card: #343746; --orca-popover: #282a36; --orca-muted: #343746;
    --orca-border: #44475a; --orca-foreground: #f8f8f2; --orca-muted-foreground: #a9abc0;
    --orca-primary: #bd93f9; --orca-primary-foreground: #282a36;
  }
`;
document.head.append(palette);

mountClient(contribute, document.getElementById("root")!);
