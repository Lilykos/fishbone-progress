// A real browser page for the panel's section order (owner request): the whole plugin
// panel mounted through the Orca host stand-in, with a question, tickets, activity and a
// deliverable, so a check reads the sections in the order the reader sees them. The palette is the shape
// test-support/orca-fakes.ts stands in for — Orca's CSS variables, not hex — so
// light, dark and a narrow pane paint what Orca would paint.
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";

const WORKSPACE = "identity:settings-browser:local";
const DIRECTORY = "/tmp/settings-browser-checkout";

const workspace = {
  id: WORKSPACE,
  projectId: "project",
  projectDisplayName: "repo",
  projectRootPath: DIRECTORY,
  directory: DIRECTORY,
  projectKind: "git",
  kind: "worktree",
  name: "settings-browser-checkout",
  title: null,
  status: "done",
};

const question = {
  id: "Q7",
  title: "Export format",
  question: "Which format should the first export support?",
  options: [
    { letter: "A", label: "CSV", consequence: "Works in every spreadsheet." },
    { letter: "B", label: "PDF", consequence: "Better for sending a report." },
  ],
  recommended: "A",
  state: "waiting" as const,
  files: [],
  askedAt: "2026-11-27T09:30:00.000Z",
};

const dashboard = {
  configured: true,
  dashboard: {
    run: {
      title: "Settings run",
      itemLabel: "Ticket",
      startedAt: "2026-11-27T09:00:00.000Z",
      finished: null,
    },
    updatedAt: "2026-11-27T12:00:00.000Z",
    stale: false,
    headline: [],
    stuck: [],
    reporting: [],
    questions: { open: [question], answered: [] },
    deliverables: [{ id: "D1", title: "Export notes", path: "notes.md", addedAt: "2026-11-27T10:00:00.000Z", kind: "file" }],
    activity: [{ id: "A1", text: "Started the export", ticketId: "T01", at: "2026-11-27T10:00:00.000Z" }],
    ticker: null,
    progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
    tickets: [
      {
        id: "T01",
        title: "T01: Signed URLs",
        points: 3,
        status: "working",
        statusSince: "2026-11-27T09:00:00.000Z",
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

// #setup=missing asks for the other real state: an install that never happened,
// so the Setup card's repair rows are what a reader sees. (A fragment, because the
// browser harness serves one page and no query strings.)
const missingSetup = location.hash.includes("setup=missing");

// Everything a Settings screen reads, answered the way Orca answers it.
const replies: Record<string, unknown> = {
  "adapter.workspace": workspace,
  "adapter.workspaces": [{ id: WORKSPACE, projectId: "project", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "repo", name: "settings-browser-checkout", status: "done" }],
  "adapter.agent": { title: "Pi", agent: "pi", requiresAttention: false, attentionReason: null, status: "running" },
  "progress.get": dashboard,
  "progress.attention": { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: true },
  "progress.whats-new.get": null,
  "progress.launcher.status": { path: "/tmp/home/.local/bin/fishbone-progress", state: "current", onPath: true },
  "progress.tools.status": { state: "unsupported" },
  "progress.skill.status": missingSetup
    ? { state: "missing", targets: [] }
    : { state: "current", targets: [{ path: "/tmp/home/.claude/skills/fishbone-progress", state: "current" }] },
  "progress.skill.read": { markdown: "# fishbone-progress\n\nRecord progress for this worktree.", description: "Record progress" },
};

if (missingSetup) replies["progress.launcher.status"] = { path: "/tmp/home/.local/bin/fishbone-progress", state: "missing", onPath: false };

const settings: Record<string, unknown> = { "questions.mode": "work-around", "notifications.questions": true, "display.workingIndicator": "spinner" };
const writes: [string, unknown][] = [];
// What the screen asked Orca's settings store to save, in order, for the checks.
(globalThis as Record<string, unknown>).__settingsWrites = writes;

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
      writes.push([key, value]);
      settings[key] = value;
    },
    onDidChange: () => ({ dispose() {} }),
  },
  on: () => ({ dispose() {} }),
};

// The palette Orca hands the panel: the same CSS variables, so every surface the
// panel aliases (surface0/1/2, border, ink, accent) resolves as it would in Orca.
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
`;
document.head.append(palette);

const root = document.getElementById("root")!;
mountClient(contribute, root);

