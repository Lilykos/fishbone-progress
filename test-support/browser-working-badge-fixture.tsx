// A real browser page for the working badge (owner report): the whole plugin panel
// mounted through the Orca host stand-in, with one working ticket whose owner is a live
// agent, so the row draws the agent's mark with its badge at the corner. The working
// style comes from sessionStorage ("spinner" by default), so a check picks a style and
// reloads the page, the way a settings change is read on the next mount.

const WORKSPACE = "identity:badge-browser:local";
const DIRECTORY = "/tmp/badge-browser-checkout";

const workspace = {
  id: WORKSPACE,
  projectId: "project",
  projectDisplayName: "repo",
  projectRootPath: DIRECTORY,
  directory: DIRECTORY,
  projectKind: "git",
  kind: "worktree",
  name: "badge-browser-checkout",
  title: null,
  status: "done",
};

const dashboard = {
  configured: true,
  dashboard: {
    run: { title: "Badge run", itemLabel: "Ticket", startedAt: "2026-11-27T09:00:00.000Z", finished: null },
    updatedAt: "2026-11-27T12:00:00.000Z",
    stale: false,
    headline: [],
    stuck: [],
    reporting: [],
    questions: { open: [], answered: [] },
    deliverables: [],
    activity: [],
    ticker: null,
    progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
    tickets: [
      {
        id: "T01",
        title: "T01: Signed URLs",
        points: 3,
        status: "working",
        stage: "Build",
        statusSince: "2026-11-27T09:00:00.000Z",
        stageSince: "2026-11-27T09:00:00.000Z",
        workingSince: "2026-11-27T09:00:00.000Z",
        lastUpdateAt: "2026-11-27T11:55:00.000Z",
        owner: { agentId: "agent-live", claimed: true },
        history: [],
      },
    ],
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

const replies: Record<string, unknown> = {
  "adapter.workspace": workspace,
  "adapter.workspaces": [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "badge-browser-checkout", status: "done" }],
  "adapter.agent": { title: "Claude", agent: "claude", requiresAttention: false, attentionReason: null, status: "running" },
  "progress.get": dashboard,
  "progress.attention": { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: true },
  "progress.whats-new.get": null,
  "progress.launcher.status": { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true },
  "progress.tools.status": { state: "unsupported" },
  "progress.skill.status": { state: "current", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "current" }] },
  "progress.skill.read": { markdown: "# fishbone-progress\n\nRecord progress for this worktree.", description: "Record progress" },
};

const settings: Record<string, unknown> = {
  "questions.mode": "work-around",
  "notifications.questions": true,
  "display.workingIndicator": sessionStorage.getItem("working-style") ?? "spinner",
};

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

const palette = document.createElement("style");
palette.textContent = `
  :root {
    --orca-background: #ffffff; --orca-card: #f8f8fa; --orca-muted: #eeeef2;
    --orca-border: #d9d9de; --orca-foreground: #18181b; --orca-muted-foreground: #6b6b74;
    --orca-primary: #2563eb; --orca-primary-foreground: #ffffff;
  }
`;
document.head.append(palette);

void Promise.all([import("../adapter/host.tsx"), import("../index.client.tsx")]).then(([host, client]) => {
  host.mountClient(client.default, document.getElementById("root")!);
});
