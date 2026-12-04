// The page `npm run screenshots` photographs (#247): the whole plugin panel, mounted
// through the Orca host stand-in exactly as the browser checks mount it, showing a
// believable run of a generic project. The run is not hand-built JSON: it is a
// progress log, written as the command would write it, folded by the real reducer
// (shared/dashboard.ts), so every number, fold, Quiet mark and forecast on the page
// is the one fishbone Progress would draw. Times are relative to now, so the panel reads
// them as recent. No real names, paths or accounts appear anywhere.
//
// The fragment picks the theme: #theme=dark is the owner's own dark Orca theme
// (the values test-support/browser-header-fixture.tsx records for #245), anything
// else is a believable light theme. Both arrive as Orca's CSS variables.
// #249: `scene=` in the fragment (or the script's sessionStorage), read once at load, picks what the worker answers:
// `reviews` gives T03 a reviewed report and a screenshot with changes requested (#258);
// `setup` is a worktree with no run yet whose command and skill aren't installed
// (the empty state and the setup card with its Install buttons); `pill` is the run
// with Orca's composer pill strip on, counting its question and stuck ticket.
import { mountClient } from "../adapter/host.tsx";
import contribute from "../index.client.tsx";
import { EMPTY_DASHBOARD, parseProgress, reduceProgress } from "../shared/dashboard.ts";

// A reload drops the fragment, so the script leaves the scene in sessionStorage.
const scene = new URLSearchParams(location.hash.slice(1)).get("scene") ?? sessionStorage.getItem("scene");
const WORKSPACE = "checkout-redesign:local";
const DIRECTORY = "/work/shop/checkout-redesign";
const NAME = "checkout-redesign";

// A fixed afternoon, in the UTC zone the script sets, so every shot reads the same
// clock times whenever it is taken. Date is shifted rather than frozen: the panel's
// spinners and "ago" lines still tick.
const NOW = Date.parse("2026-11-18T16:20:00.000Z");
const RealDate = Date;
const shift = NOW - RealDate.now();
class ShiftedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(RealDate.now() + shift);
    else super(...(args as [string]));
  }
  static now() {
    return RealDate.now() + shift;
  }
}
(globalThis as Record<string, unknown>).Date = ShiftedDate;
const now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

// Four agents in their own worktrees. Their Orca session ids are what `by` records.
const AGENTS: Record<string, { title: string; agent: string; worktree: string }> = {
  "s-cart": { title: "Cart and address form", agent: "claude", worktree: "checkout-cart" },
  "s-pay": { title: "Payment step", agent: "codex", worktree: "checkout-payment" },
  "s-ship": { title: "Shipping options", agent: "claude", worktree: "checkout-shipping" },
  "s-review": { title: "Review: saved cards", agent: "claude", worktree: "checkout-review" },
};

type Line = Record<string, unknown> & { type: string };
const lines: Array<[number, Line]> = [];
const at = (minutesAgo: number, line: Line) => lines.push([minutesAgo, line]);
const claim = (minutesAgo: number, id: string, by: string) =>
  at(minutesAgo, { type: "ticket.claim", id, by, workspaceId: `${AGENTS[by].worktree}:local`, agentKind: AGENTS[by].agent, nativeAgentId: `native-${by}` });
const issue = (n: number) => ({ url: `https://github.com/example/shop/issues/${n}` });

at(184, { type: "run.start", title: "Checkout redesign", itemLabel: "Ticket" });
at(183, { type: "ticket.add", id: "T01", title: "Audit the current checkout flow", points: 2, source: issue(41) });
at(183, { type: "ticket.add", id: "T02", title: "Cart summary that updates in place", points: 3, source: issue(42) });
at(183, { type: "ticket.add", id: "T03", title: "Address form with postcode lookup", points: 5, source: issue(43) });
at(183, { type: "ticket.add", id: "T04", title: "Payment step with saved cards", points: 5, source: issue(44) });
at(183, { type: "ticket.add", id: "T05", title: "Shipping options and dates", points: 3, source: issue(45) });
at(183, { type: "ticket.add", id: "T06", title: "Promo codes and gift cards", points: 3, source: issue(46) });
at(183, { type: "ticket.add", id: "T07", title: "Apple Pay and Google Pay buttons", points: 3, source: issue(47) });
at(183, { type: "ticket.add", id: "T08", title: "Order confirmation email", points: 2, waitsFor: "T05", source: issue(48) });
at(183, { type: "ticket.add", id: "T09", title: "Keyboard and screen reader pass", points: 2, source: issue(49) });

// T01: an audit, done in half an hour, with its report reviewed.
claim(182, "T01", "s-cart");
at(182, { type: "ticket.update", id: "T01", status: "working", stage: "Build", by: "s-cart" });
at(160, { type: "ticket.update", id: "T01", stage: "Verify", by: "s-cart" });
at(154, { type: "deliverable.add", id: "D1", title: "Checkout audit: 14 steps, 6 drop-off points", path: "docs/checkout-audit.md", kind: "report", ticket: "T01", by: "s-cart" });
at(153, { type: "ticket.update", id: "T01", status: "done", by: "s-cart" });
at(140, { type: "deliverable.review", id: "D1", state: "reviewed" });

// T02 and T03 run side by side.
claim(152, "T02", "s-cart");
at(152, { type: "ticket.update", id: "T02", status: "working", stage: "Build", by: "s-cart" });
claim(150, "T03", "s-ship");
at(150, { type: "ticket.update", id: "T03", status: "working", stage: "Build", by: "s-ship" });
at(128, { type: "activity.add", id: "A1", text: "Cart totals now update without a reload", ticket: "T02", by: "s-cart" });
at(118, { type: "ticket.update", id: "T02", stage: "Verify", by: "s-cart" });
at(108, { type: "ticket.update", id: "T02", status: "done", by: "s-cart" });
at(112, { type: "ticket.update", id: "T03", stage: "Verify", note: "Lookup works offline with the cached postcode table", by: "s-ship" });
at(97, { type: "deliverable.add", id: "D2", title: "Address form at 360 px", path: "shots/address-form-360.png", kind: "screenshot", ticket: "T03", by: "s-ship" });
// `reviews` (the catalog images, #258): T03's deliverables carry both review states.
if (scene === "reviews") at(97, { type: "deliverable.add", id: "D3", title: "Postcode lookup test notes", path: "docs/postcode-tests.md", kind: "report", ticket: "T03", by: "s-ship" });
at(96, { type: "ticket.update", id: "T03", status: "done", by: "s-ship" });
if (scene === "reviews") {
  at(80, { type: "deliverable.review", id: "D2", state: "changes_requested", comment: "The Find address button wraps at 320 px; keep it on one line" });
  at(79, { type: "deliverable.review", id: "D3", state: "reviewed" });
}

// T04: built, verified, and now in review by a second agent.
claim(124, "T04", "s-pay");
at(124, { type: "ticket.update", id: "T04", status: "working", stage: "Build", by: "s-pay" });
at(88, { type: "activity.add", id: "A2", text: "Saved cards load from the vault; the CVC is asked again for each order", ticket: "T04", by: "s-pay" });
at(66, { type: "ticket.update", id: "T04", stage: "Verify", by: "s-pay" });
claim(38, "T04", "s-review");
at(38, { type: "ticket.update", id: "T04", stage: "Review", by: "s-review" });
at(6, { type: "ticket.update", id: "T04", note: "Checking card removal and the expired-card message against the spec", by: "s-review" });

// T05: the live one, building, with a question for the owner.
claim(94, "T05", "s-ship");
at(94, { type: "ticket.update", id: "T05", status: "working", stage: "Build", by: "s-ship" });
at(52, { type: "activity.add", id: "A3", text: "Carrier rates come back in one call for all three carriers", ticket: "T05", by: "s-ship" });
at(24, {
  type: "question.ask",
  id: "Q1",
  title: "Delivery dates",
  question: "When a carrier gives no delivery date, what should the shipping step show?",
  options: [
    { letter: "A", label: "A range, like 3 to 5 working days", consequence: "Honest, and matches the carriers' own wording." },
    { letter: "B", label: "No date at all", consequence: "Cleaner, but people write in to ask where their order is." },
    { letter: "C", label: "The earliest possible date", consequence: "Looks fast, and is wrong for about one order in five." },
  ],
  recommend: "A",
  mode: "work-around",
  ticket: "T05",
  by: "s-ship",
  byWorkspaceId: "checkout-shipping:local",
  byAgentKind: "claude",
  byNativeAgentId: "native-s-ship",
});
at(3, { type: "ticket.update", id: "T05", note: "Building the date picker around the range, while the question is open", by: "s-ship" });

// T06: claimed and working, but nothing recorded for 47 minutes: Quiet.
claim(110, "T06", "s-cart");
at(105, { type: "ticket.update", id: "T06", status: "working", stage: "Build", by: "s-cart" });
at(47, { type: "ticket.update", id: "T06", note: "Gift cards and promo codes share one input", by: "s-cart" });

// T07: blocked on something only a person can give.
claim(92, "T07", "s-pay");
at(92, { type: "ticket.update", id: "T07", status: "working", stage: "Build", by: "s-pay" });
at(58, {
  type: "ticket.update",
  id: "T07",
  status: "blocked",
  note: "Needs the merchant ID from the payments team before the wallet buttons can be tested",
  by: "s-pay",
});

at(2, { type: "ticker.set", text: "Building the delivery-date picker for T05", by: "s-ship" });

const text = lines
  .sort((a, b) => b[0] - a[0])
  .map(([minutesAgo, line]) => JSON.stringify({ v: 1, ts: ago(minutesAgo), ...line }))
  .join("\n") + "\n";
const { dashboard } = reduceProgress(parseProgress(text), new Date(now));
if (dashboard.issues.length) throw new Error(`The screenshot log has bad lines: ${JSON.stringify(dashboard.issues)}`);

const workspace = {
  id: WORKSPACE,
  projectId: "shop",
  projectDisplayName: "shop",
  projectRootPath: DIRECTORY,
  directory: DIRECTORY,
  projectKind: "git",
  kind: "worktree",
  name: NAME,
  title: null,
  status: "active",
};

const reply = {
  configured: true,
  dashboard,
  panelOpened: true,
  file: `${DIRECTORY}/.progress/progress.jsonl`,
  savedTo: null,
  inRepo: true,
  lastSave: null,
  root: DIRECTORY,
  version: "v1",
};

// #249: earlier runs for Browse runs. The current run is the one above; the two
// before it are summaries, as the worker lists them, newest first.
const runs = {
  configured: true,
  truncated: false,
  runs: [
    { id: 41, title: "Checkout redesign", itemLabel: "Ticket", startedAt: dashboard.run?.startedAt ?? ago(184), finishedAt: null, outcome: null, tickets: 9, unfinished: 6, questions: 1 },
    { id: 17, title: "Faster cart page", itemLabel: "Ticket", startedAt: "2026-11-12T09:05:00.000Z", finishedAt: "2026-11-12T15:40:00.000Z", outcome: "Cart loads in under a second on a slow phone", tickets: 6, unfinished: 0, questions: 0 },
    { id: 1, title: "Payment provider spike", itemLabel: "Ticket", startedAt: "2026-11-04T13:30:00.000Z", finishedAt: null, outcome: null, tickets: 4, unfinished: 2, questions: 0 },
  ],
};

// #249: D1's report, as the worker reads a Markdown deliverable for the preview.
const auditReport = `# Checkout audit

Fourteen steps from cart to confirmation. Six of them lose people.

## Where people leave

| Step | Drop-off | Why |
| --- | --- | --- |
| Address | 18% | No postcode lookup; long form on phones |
| Shipping | 12% | No delivery date shown |
| Payment | 9% | Saved cards ask for the full number again |

## Recommendations

1. Look up the address from the postcode.
2. Show a delivery range when the carrier gives no date.
3. Keep saved cards, and ask only for the CVC.
`;

const replies: Record<string, unknown> = {
  "adapter.workspace": workspace,
  "adapter.workspaces": [{ id: WORKSPACE, projectId: "shop", projectRootPath: DIRECTORY, directory: DIRECTORY, projectDisplayName: "shop", name: NAME, status: "active" }],
  "progress.get": scene === "setup" ? { ...reply, configured: false, dashboard: EMPTY_DASHBOARD, runId: null, file: "~/.local/state/fishbone-progress/checkout-redesign-3f9c2a1e/progress.jsonl" } : reply,
  // The composer pill is Orca's, not the panel's: left out so the shot is the panel
  // alone, except in the pill scene, where it counts the run's question and stuck ticket.
  "progress.attention":
    scene === "pill"
      ? { configured: true, questions: 1, stuck: 1, run: "ticketsLeft", panelOpened: true }
      : { configured: false, questions: 0, stuck: 0, run: "closed", panelOpened: true },
  "progress.runs": runs,
  "progress.host.can-open": { canOpen: true },
  "progress.deliverable.preview": { kind: "markdown", path: "docs/checkout-audit.md", markdown: auditReport, bytes: auditReport.length, truncated: false },
  // The worker has looked at the other workspaces, and nothing there needs the owner.
  "progress.needs-you": { at: new Date(now).toISOString(), count: 0, remote: 0, workspaces: [] },
  "progress.whats-new.get": null,
  "progress.launcher.status":
    scene === "setup"
      ? { path: "/Users/you/.local/bin/fishbone-progress", state: "missing", onPath: true }
      : { path: "/Users/you/.local/bin/fishbone-progress", state: "current", onPath: true },
  "progress.tools.status": { state: "unsupported" },
  "progress.skill.status":
    scene === "setup"
      ? {
          state: "missing",
          targets: [".agents", ".claude", ".codex"].map((folder) => ({ path: `/Users/you/${folder}/skills/fishbone-progress`, state: "missing" })),
        }
      : { state: "current", targets: [{ path: "/Users/you/.claude/skills/fishbone-progress", state: "current" }] },
  "progress.skill.read": { markdown: "# fishbone-progress", description: "Record progress" },
};

// Each ticket's agent, as the worker answers for it: live and working, in its own worktree.
function agentReply(input: { agentId?: string }) {
  const known = input.agentId ? AGENTS[input.agentId] : undefined;
  if (!known) return null;
  return {
    title: known.title,
    agent: known.agent,
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: `${known.worktree}:local`, name: known.worktree, path: `/work/shop/${known.worktree}` },
  };
}

const settings: Record<string, unknown> = { "questions.mode": "work-around", "notifications.questions": true, "display.workingIndicator": "spinner" };

(globalThis as Record<string, unknown>).orca = {
  plugin: {
    request: async (name: string, input?: unknown) => {
      if (name === "adapter.agent") return agentReply((input ?? {}) as { agentId?: string });
      if (name === "adapter.open-workspace") return { opened: true };
      if (name in replies) return replies[name];
      return null;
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
// Only CSS variables change with the theme, so the fragment can switch it on a live page.
function paint() {
  const dark = location.hash.includes("theme=dark");
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  palette.textContent = (dark
    ? `:root {
        --orca-background: #282a36; --orca-card: #343746; --orca-popover: #282a36; --orca-muted: #343746;
        --orca-border: #44475a; --orca-foreground: #f8f8f2; --orca-muted-foreground: #a9abc0;
        --orca-primary: #bd93f9; --orca-primary-foreground: #282a36;
      }
      html, body { background: #282a36; }`
    : `:root {
        --orca-background: #ffffff; --orca-card: #f7f7f9; --orca-popover: #ffffff; --orca-muted: #eeeef2;
        --orca-border: #dcdce2; --orca-foreground: #1b1b20; --orca-muted-foreground: #62626c;
        --orca-primary: #5b4bd6; --orca-primary-foreground: #ffffff;
      }
      html, body { background: #ffffff; }`) +
    `html, body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }`;
}
paint();
addEventListener("hashchange", paint);
document.head.append(palette);

mountClient(contribute, document.getElementById("root")!);
