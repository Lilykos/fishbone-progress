// A real browser page for the bar tooltip's stacking check (#243): the whole plugin panel is
// mounted through the Orca host stand-in, so the header's Presence, the bar's Presence and the
// sections below it are the panel's own layers, not a fixture's. The dashboard is a running run
// with five tasks in five states (a finished pair, a working task, a blocked one and a waiting
// one), so the bar has a first, a middle and a last segment, and the sections below it have
// rows for a tooltip to cover. The palette is Orca's CSS variables, light by default and dark
// under data-theme="dark" (see test-support/orca-fakes.ts).
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";

const WORKSPACE = "identity:tooltip-stacking-browser:local";
const DIRECTORY = "/tmp/tooltip-stacking-checkout";
const WORKSPACE_NAME = "tooltip-stacking-check";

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

const TITLE = "Rebuild the signed-URL export flow with retries, an audit trail, a migration for the staging copies and the reviewers notes";
const BLOCKED_NOTE = "Needs the Apple ID password and the team's signing certificate before it can go on, from the release owner";
// Times are relative to now, so the panel reads them as recent.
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

const dashboard = {
  configured: true,
  dashboard: {
    run: { title: TITLE, itemLabel: "Ticket", startedAt: ago(90), finished: null },
    updatedAt: ago(2),
    ticker: { text: "Verifying T03 at 320 and 430 px", since: ago(2) },
    stale: false,
    headline: [],
    reporting: [],
    questions: { open: [], answered: [] },
    deliverables: [],
    activity: [],
    issues: [],
    stuck: [{ kind: "blocked", key: "blocked:T04", ticketId: "T04", title: "T04: Notarize the app", since: ago(30), note: BLOCKED_NOTE }],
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
      { id: "T04", title: "T04: Notarize the app", points: 2, status: "blocked", statusSince: ago(30), note: BLOCKED_NOTE, lastUpdateAt: ago(30), history: [] },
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
  },
  panelOpened: true,
  file: "/tmp/home/.local/state/fishbone-progress/workspaces/x.jsonl",
  savedTo: null,
  inRepo: true,
  lastSave: null,
  root: DIRECTORY,
  version: "v1",
};

// Everything the panel reads, answered the way Orca answers it.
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

// Orca's palette as CSS variables: light by default, dark under data-theme="dark".
const palette = document.createElement("style");
palette.textContent = `
  :root {
    --orca-background: #ffffff; --orca-card: #f8f8fa; --orca-muted: #eeeef2;
    --orca-border: #d9d9de; --orca-foreground: #18181b; --orca-muted-foreground: #6b6b74;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
    --fb-warning: #b45309; --orca-destructive: #b91c1c;
  }
  :root[data-theme="dark"] {
    --orca-background: #121216; --orca-card: #1a1a20; --orca-muted: #26262e;
    --orca-border: #35353f; --orca-foreground: #ededef; --orca-muted-foreground: #a6a6b0;
    --orca-primary: #7aa2ff; --orca-primary-foreground: #101014;
    --fb-warning: #f59e0b; --orca-destructive: #f87171;
  }
`;
document.head.append(palette);

mountClient(contribute, document.getElementById("root")!);
