// The task dialog's body (owner-approved redesign): a header that repeats the
// row's own two lines without the source, the newest activity note as a quote, a
// facts row (Started, Estimate, and Took once done) with an Issue button for a
// GitHub source, tabs that only appear with something in them (Activity first), and
// an Activity list that groups each stage's notes under its heading. Mounted in the
// DOM, so presses and the tabs' state are real.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, Fragment, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orcaTheme } from "@getpaseo/plugin/client";
import { TicketRow } from "./panel.tsx";
import { TicketDialogs, TicketStoryView } from "./ticket-dialog.tsx";
import { formatClientMinutes, formatClientTimeOfDay } from "./i18n.ts";
import { type Activity, type Dashboard, type Deliverable, type Ticket, ticketTime } from "../shared/dashboard.ts";
import { taskTitle } from "../shared/task.ts";

const colors = orcaTheme.colors;
const NOW = Date.parse("2026-11-26T12:00:00.000Z");
const at = (hour: number, minute = 0) => `2026-11-26T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`;

const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: "T01",
  title: "T01: Signed URLs",
  points: 3,
  status: "working",
  statusSince: at(10),
  workingSince: at(10),
  stage: "Build",
  stageSince: at(11),
  lastUpdateAt: at(11, 55),
  history: [],
  owner: { agentId: "pi-1", workspaceId: "w-there", claimed: true },
  ...overrides,
});

// Orca's answers: the workspace the owner works in, and the owner's live chat.
const workspaces: Record<string, { name: string; directory: string }> = {
  "w-there": { name: "renamed-worktree", directory: "/repo/worktrees/ticket-search-filters" },
};
const liveAgents: Record<string, unknown> = {
  "pi-1@w-there": {
    title: "Gear menu and indicator dropdown",
    agent: "pi",
    requiresAttention: false,
    attentionReason: null,
    status: "running",
    workspace: { id: "w-there", name: "renamed-worktree", path: "/repo/worktrees/ticket-search-filters" },
  },
};
const opened: unknown[] = [];

function dashboardFor(value: Ticket, activity: Activity[] = [], deliverables: Deliverable[] = []): Dashboard {
  return {
    run: { title: "Run", itemLabel: "Task", startedAt: at(9) },
    updatedAt: at(12),
    stale: false,
    headline: [],
    reporting: [],
    stuck: [],
    questions: { open: [], answered: [] },
    deliverables,
    activity,
    ticker: null,
    progress: { percent: 0, donePoints: 0, totalPoints: 0, forecastLeftMin: null, segments: [] },
    tickets: [value],
    issues: [],
  };
}

type Mounted = { container: HTMLElement; unmount(): Promise<void> };

async function mount(element: unknown): Promise<Mounted> {
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: any) => {
        if (name === "adapter.workspace") return workspaces[input?.workspaceId] ?? null;
        if (name === "adapter.agent") return liveAgents[`${input?.agentId}@${input?.workspaceId}`] ?? null;
        if (name === "adapter.open-workspace") {
          opened.push(input);
          return { opened: true };
        }
        return null;
      },
    },
    host: { call: async () => undefined },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  await act(async () => void root.render(h(QueryClientProvider, { client }, h(Fragment, null, element as never))));
  await settle();
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

// One row and one dialog header from the same ticket, in one tree.
function both(value: Ticket, dashboard: Dashboard) {
  return h(
    Fragment,
    null,
    h("div", { id: "row" }, h(TicketRow, { colors, ticket: value, liveness: "running", now: NOW, onOpen() {}, deliverables: 0, ownRoot: "/repo/main" })),
    h(TicketStoryView, {
      colors,
      dashboard,
      ticket: value,
      now: NOW,
      liveness: "running",
      compact: false,
      context: { workspaceId: "w-here", workspaceDirectory: "/repo/main" },
      onOpenAttachment() {},
      onOpenQuestion() {},
      onOpenAgent() {},
    }),
  );
}

const header = (container: HTMLElement) => container.querySelector('[data-testid="ticket-dialog-header"]') as HTMLElement | null;

// The row's own text is its title, then its two lines; the header is the two lines.
async function compareWithRow(value: Ticket, label: string) {
  const mounted = await mount(both(value, dashboardFor(value)));
  try {
    const row = mounted.container.querySelector("#row") as HTMLElement;
    const head = header(mounted.container);
    assert.ok(head, `${label}: the dialog has a header`);
    // The row's points chip (#245) sits at its right edge, after the two lines; the dialog
    // draws its chip in the title row instead, so the comparison leaves the row's chip out.
    const chip = row.querySelector('[data-testid^="points-chip-"]');
    assert.ok(chip, `${label}: the row draws its points chip`);
    const rowText = (row.textContent ?? "").slice(0, -(chip.textContent ?? "").length);
    const title = taskTitle(value);
    assert.ok(rowText.startsWith(title), `${label}: the row starts with its title`);
    assert.equal(head.textContent, rowText.slice(title.length), `${label}: the header's lines are the row's lines, word for word`);
    assert.ok(head.textContent?.length, `${label}: and they say something`);
  } finally {
    await mounted.unmount();
  }
}

test("the header's two lines are the row's line 2 and line 3 for a working task", async () => {
  await compareWithRow(ticket(), "working");
});

test("the header matches the row for a task that waits for another", async () => {
  await compareWithRow(ticket({ status: "not_started", stage: undefined, stageSince: undefined, owner: undefined, waitingFor: { id: "T02", title: "T02: Login" }, workingSince: undefined, lastUpdateAt: undefined }), "waiting");
});

test("the header matches the row for a blocked task", async () => {
  await compareWithRow(ticket({ status: "blocked", note: "Needs the signing certificate", stage: undefined, stageSince: undefined }), "blocked");
});

test("the header matches the row for a done task", async () => {
  await compareWithRow(
    ticket({
      status: "done",
      statusSince: at(11, 50),
      stage: undefined,
      stageSince: undefined,
      owner: undefined,
      lastUpdateAt: at(11, 50),
      history: [{ at: at(10), status: "working" }, { at: at(11, 50), status: "done" }],
    }),
    "done",
  );
});

test("the header matches the row when the owner's session is gone", async () => {
  // The panel saw the session live once, so its absence reads as unavailable (#96).
  const value = ticket({ owner: { agentId: "gone-1", workspaceId: "w-there", claimed: true } });
  liveAgents["gone-1@w-there"] = liveAgents["pi-1@w-there"];
  const first = await mount(both(value, dashboardFor(value)));
  await first.unmount();
  delete liveAgents["gone-1@w-there"];
  await compareWithRow(value, "unavailable owner");
});

test("the header's mark is the row's working mark, drawn larger", async () => {
  const value = ticket();
  const mounted = await mount(both(value, dashboardFor(value)));
  try {
    const rowBadge = (mounted.container.querySelector("#row") as HTMLElement).querySelector('[data-testid^="working-indicator-"]');
    const headBadge = header(mounted.container)!.querySelector('[data-testid^="working-indicator-"]');
    assert.ok(rowBadge, "the row draws the working badge");
    assert.equal(headBadge?.getAttribute("data-testid"), rowBadge.getAttribute("data-testid"), "the header draws the same badge");
  } finally {
    await mounted.unmount();
  }
});

test("the chat link in the header opens the owner's chat, as the row's line does", async () => {
  opened.length = 0;
  const value = ticket();
  const calls: unknown[] = [];
  const mounted = await mount(
    h(TicketStoryView, {
      colors,
      dashboard: dashboardFor(value),
      ticket: value,
      now: NOW,
      liveness: "running",
      compact: false,
      context: { workspaceId: "w-here", workspaceDirectory: "/repo/main" },
      onOpenAttachment() {},
      onOpenQuestion() {},
      onOpenAgent: (owner: unknown) => calls.push(owner),
    }),
  );
  try {
    const chat = [...header(mounted.container)!.querySelectorAll('[role="link"]')].find((node) => node.getAttribute("aria-label") === "Open chat") as HTMLElement | undefined;
    assert.ok(chat, "the chat is a link named Open chat");
    await act(async () => chat!.click());
    assert.equal(calls.length, 1, "pressing it opens the agent's chat");
  } finally {
    await mounted.unmount();
  }
});

async function withDialog(value: Ticket, run: (container: HTMLElement) => Promise<void>, options: { activity?: Activity[]; onOpenAttachment?(attachment: unknown, group: unknown[]): void } = {}) {
  const mounted = await mount(
    h(TicketStoryView, {
      colors,
      dashboard: dashboardFor(value, options.activity),
      ticket: value,
      now: NOW,
      liveness: "running",
      compact: false,
      context: { workspaceId: "w-here", workspaceDirectory: "/repo/main" },
      onOpenAttachment: options.onOpenAttachment ?? (() => {}),
      onOpenQuestion() {},
    }),
  );
  try {
    await run(mounted.container);
  } finally {
    await mounted.unmount();
  }
}

const facts = (container: HTMLElement) => container.querySelector('[data-testid="ticket-dialog-facts"]') as HTMLElement | null;

test("there is no Details disclosure: the worktree, its path and Open workspace are not in the dialog", async () => {
  await withDialog(ticket(), async (container) => {
    const toggle = [...container.querySelectorAll("[role=button]")].find((node) => /^Details/.test(node.textContent ?? ""));
    // Boolean checks: a failing assert.equal on a DOM node tries to inspect it, which hangs.
    assert.ok(!toggle, "no Details button");
    assert.ok(!container.querySelector('[data-testid="ticket-dialog-details"]'), "no details block");
    assert.doesNotMatch(container.textContent ?? "", /Worktree/, "no Worktree label");
    const open = [...container.querySelectorAll("[role=button]")].find((node) => node.getAttribute("aria-label") === "Open workspace");
    assert.ok(!open, "no Open workspace action (the chat link still opens the workspace)");
  });
});

test("a working task's facts row shows Started and Size, and no Took (#230)", async () => {
  await withDialog(ticket(), async (container) => {
    const row = facts(container);
    assert.ok(row, "the facts row is drawn");
    const text = row!.textContent ?? "";
    assert.ok(text.includes("Started") && text.includes(formatClientTimeOfDay(at(10), NOW)), "Started is the time the task began working");
    assert.ok(text.includes("Size") && text.includes("3 points"), "Size is the ticket's points, not a minute estimate");
    assert.doesNotMatch(text, /Estimate/, "no minute estimate in the row");
    assert.doesNotMatch(text, /Took/, "Took waits for a done task");
  });
});

test("a done task's facts add Took, the same active time the row says", async () => {
  const value = ticket({
    status: "done",
    statusSince: at(11, 50),
    stage: undefined,
    stageSince: undefined,
    owner: undefined,
    lastUpdateAt: at(11, 50),
    history: [{ at: at(10), status: "working" }, { at: at(11, 50), status: "done" }],
  });
  const took = formatClientMinutes(ticketTime(value, NOW).activeMin);
  await withDialog(value, async (container) => {
    const row = facts(container);
    assert.ok(row, "the facts row is drawn");
    const text = row!.textContent ?? "";
    assert.ok(text.includes("Started") && text.includes("Size"), "Started and Size stay");
    assert.ok(text.includes("Took") && text.includes(took), "Took is the active time");
  });
  const mounted = await mount(both(value, dashboardFor(value)));
  try {
    assert.ok((mounted.container.querySelector("#row") as HTMLElement).textContent?.includes(`Took ${took}`), "the row says the same figure");
  } finally {
    await mounted.unmount();
  }
});

test("a task that never started has no Started, but its size always shows (#230)", async () => {
  const waiting = ticket({ status: "not_started", stage: undefined, stageSince: undefined, owner: undefined, workingSince: undefined, lastUpdateAt: undefined, points: 2, history: [{ at: at(9), status: "not_started" }] });
  await withDialog(waiting, async (container) => {
    assert.doesNotMatch(container.textContent ?? "", /Started/, "no Started before the task has begun");
    assert.ok(facts(container)?.textContent?.includes("2 points"), "the size is always there");
  });
  await withDialog(ticket({ points: 2 }), async (container) => {
    assert.doesNotMatch(container.textContent ?? "", /Estimate/, "no minute estimate, started or not");
    assert.ok(facts(container)?.textContent?.includes("Started"), "a started task has Started");
  });
});

test("Started is the first time the task started working, not its latest resume", async () => {
  const value = ticket({
    workingSince: at(11),
    history: [
      { at: at(9), status: "not_started" },
      { at: at(9, 30), status: "working" },
      { at: at(10), status: "blocked" },
      { at: at(11), status: "working" },
    ],
  });
  await withDialog(value, async (container) => {
    const text = facts(container)?.textContent ?? "";
    assert.ok(text.includes(formatClientTimeOfDay(at(9, 30), NOW)), "the first start");
    assert.ok(!text.includes(formatClientTimeOfDay(at(11), NOW)), "not the resume");
  });
});

test("a reopened done ticket starts at its first start, and its facts say Took the sum", async () => {
  const value = ticket({
    status: "done",
    workingSince: at(11),
    history: [
      { at: at(10), status: "working" },
      { at: at(10, 20), status: "done" },
      { at: at(11), status: "working" },
      { at: at(11, 10), status: "done" },
    ],
  });
  await withDialog(value, async (container) => {
    const text = facts(container)?.textContent ?? "";
    assert.ok(text.includes(formatClientTimeOfDay(at(10), NOW)), "Started is the first start");
    assert.ok(text.includes("Took") && text.includes("30m"), "Took is the sum of both periods");
  });
});

test("a GitHub source gets an Issue button that opens the source, and a file source gets none", async () => {
  const source = { url: "https://github.com/acme/app/issues/172" };
  const opened: Array<{ url?: string }> = [];
  await withDialog(
    ticket({ source }),
    async (container) => {
      const button = [...container.querySelectorAll("[role=button]")].find((node) => node.getAttribute("aria-label") === "Open issue #172 on GitHub") as HTMLElement | undefined;
      assert.ok(button, "an Issue button named for the issue");
      assert.ok(button!.textContent?.includes("Issue #172"), "it reads Issue #172");
      await act(async () => button!.click());
      assert.equal(opened.length, 1, "pressing it opens the source once");
      assert.equal(opened[0].url, source.url, "the source itself");
    },
    { onOpenAttachment: (attachment) => opened.push(attachment as { url?: string }) },
  );
  await withDialog(ticket({ source: { path: "specs/login.md" } }), async (container) => {
    const issue = [...container.querySelectorAll("[role=button]")].find((node) => /Issue/.test(node.textContent ?? ""));
    assert.ok(!issue, "a file source has no Issue button");
  });
});

test("the dialog's header line drops the source, which the Issue button carries, while the row keeps it", async () => {
  const value = ticket({ source: { url: "https://github.com/acme/app/issues/172" } });
  const mounted = await mount(both(value, dashboardFor(value)));
  try {
    assert.match((mounted.container.querySelector("#row") as HTMLElement).textContent ?? "", /#172/, "the row still names the issue");
    const head = header(mounted.container)?.textContent ?? "";
    assert.doesNotMatch(head, /#172/, "the header does not");
    assert.match(head, /Gear menu and indicator dropdown/, "but keeps the chat");
  } finally {
    await mounted.unmount();
  }
});

// #185 review: `ticket update --note main` lands in the history, which feeds the list.
// Owner request: the quote only repeated the newest Activity note, so there is none.
test("there is no quote under the header, even with a note and activity", async () => {
  await withDialog(
    ticket({ note: "Menu renders under the gear" }),
    async (container) => {
      assert.equal(container.querySelector('[data-testid="ticket-dialog-note"]'), null, "no quote");
      const text = container.textContent ?? "";
      assert.equal(text.split("Read the spec").length - 1, 1, "the newest note appears once, in Activity");
    },
    { activity: [{ id: "A1", text: "Read the spec", ticketId: "T01", at: at(10, 30) }] },
  );
});

// Owner request: a long note folds after about 30 words behind More, and Less folds it back.
test("an Activity note over about 30 words folds behind More, and Less folds it back", async () => {
  const long = Array.from({ length: 45 }, (_, index) => `word${index + 1}`).join(" ");
  await withDialog(
    ticket(),
    async (container) => {
      const note = () => container.querySelector('[data-testid="activity-text"]')?.textContent ?? "";
      assert.match(note(), /word30/, "the first 30 words show");
      assert.doesNotMatch(note(), /word31\b/, "the rest is folded");
      const more = [...container.querySelectorAll('[role="button"]')].find((node) => node.textContent === "More") as HTMLElement | undefined;
      assert.ok(more, "a More press follows the cut");
      await act(async () => void more!.click());
      assert.match(note(), /word45/, "More shows the whole note");
      const less = [...container.querySelectorAll('[role="button"]')].find((node) => node.textContent === "Less") as HTMLElement | undefined;
      assert.ok(less, "and Less folds it back");
      await act(async () => void less!.click());
      assert.doesNotMatch(note(), /word31\b/);
      // From the keyboard too: Enter unfolds it, Space folds it back.
      const press = () => [...container.querySelectorAll('[role="button"]')].find((node) => node.textContent === "More" || node.textContent === "Less") as HTMLElement;
      await act(async () => void press().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
      assert.match(note(), /word45/, "Enter unfolds the note");
      await act(async () => void press().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })));
      assert.doesNotMatch(note(), /word31\b/, "Space folds it back");
    },
    { activity: [{ id: "A1", text: long, ticketId: "T01", at: at(10, 30) }] },
  );
  await withDialog(
    ticket(),
    async (container) => {
      assert.equal([...container.querySelectorAll('[role="button"]')].filter((node) => node.textContent === "More").length, 0, "a short note has no More");
    },
    { activity: [{ id: "A1", text: "Short note", ticketId: "T01", at: at(10, 30) }] },
  );
});

test("a worktree-name note in the history is not listed", async () => {
  await withDialog(
    ticket({ history: [{ at: at(10), status: "working" }, { at: at(10, 5), note: "main" }] }),
    async (container) => {
      assert.doesNotMatch(container.textContent ?? "", /\bmain\b/, "and it is not an Activity note either");
    },
  );
});

test("the body has no status pill, time-vs-estimate figure, time bar or active-time sentence", async () => {
  await withDialog(ticket(), async (container) => {
    const body = (container.textContent ?? "").replace(header(container)?.textContent ?? "", "");
    assert.doesNotMatch(body, /of est/, "no time-against-estimate figure");
    assert.doesNotMatch(body, /active \d/, "no active-time sentence");
    assert.doesNotMatch(body, /heard from it within/, "no rule sentence");
    assert.equal(container.querySelector('[data-testid="time-bar"]'), null, "no time bar");
    // The pill is a bordered, rounded badge; its status text sits in none of the body's text leaves.
    const pill = [...container.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === "Working" && !node.closest('[data-testid="activity-list"]'));
    assert.equal(pill, undefined, "no status pill outside the Activity list");
  });
});

test("the tabs are Activity and Deliverables in that order, with no Write-up tab even with a source, and Activity selected", async () => {
  const value = ticket({
    source: { path: "spec.txt" },
    history: [{ at: at(9), status: "not_started" }, { at: at(10), status: "working" }],
  });
  const activity: Activity[] = [{ id: "A1", text: "Read the spec", ticketId: "T01", at: at(10, 30) }];
  const deliverables: Deliverable[] = [{ id: "D1", title: "Report", path: "report.md", ticketId: "T01", addedAt: at(11) }];
  const mounted = await mount(h(TicketStoryView, { colors, dashboard: dashboardFor(value, activity, deliverables), ticket: value, now: NOW, liveness: "running", compact: false, context: { workspaceId: "w-here", workspaceDirectory: "/repo/main" }, onOpenAttachment() {}, onOpenQuestion() {} }));
  try {
    const tabs = [...mounted.container.querySelectorAll('[role="tab"]')] as HTMLElement[];
    assert.deepEqual(tabs.map((tab) => tab.getAttribute("aria-label") ?? tab.textContent?.replace(/\d+$/, "")), ["Activity", "Deliverables"]);
    assert.doesNotMatch(mounted.container.textContent ?? "", /Write-up/, "no write-up in the dialog");
    assert.equal(tabs[0].getAttribute("aria-selected"), "true", "Activity is selected by default");
    assert.equal(tabs.filter((tab) => tab.getAttribute("aria-selected") === "true").length, 1);
  } finally {
    await mounted.unmount();
  }
});

// The panel's run-wide Deliverables card is gone, so this dialog is the only place a
// task's deliverables and their reviews show (#53): each row names its review, and a
// reviewed one keeps its Change press behind one control.
test("a task's Deliverables tab lists its own deliverables with their reviews", async () => {
  const value = ticket();
  const deliverables: Deliverable[] = [
    { id: "D1", title: "Report", path: "report.md", ticketId: "T01", addedAt: at(11) },
    { id: "D2", title: "Notes", path: "notes.md", ticketId: "T01", addedAt: at(11, 5), review: { state: "reviewed", at: at(12) } },
  ];
  const activity: Activity[] = [{ id: "A1", text: "Read the spec", ticketId: "T01", at: at(10, 30) }];
  const mounted = await mount(h(TicketStoryView, { colors, dashboard: dashboardFor(value, activity, deliverables), ticket: value, now: NOW, liveness: "running", compact: false, context: { workspaceId: "w-here", workspaceDirectory: "/repo/main" }, onOpenAttachment() {}, onOpenQuestion() {} }));
  try {
    const tab =[...mounted.container.querySelectorAll('[role="tab"]')].find((node) => (node.getAttribute("aria-label") ?? node.textContent ?? "").startsWith("Deliverables")) as HTMLElement | undefined;
    assert.ok(tab, "the Deliverables tab is drawn for a task with deliverables");
    await act(async () => void tab.click());
    const text = mounted.container.textContent ?? "";
    assert.ok(text.includes("Report") && text.includes("Notes"), "both deliverables are listed under the task");
    assert.ok(text.includes("Ready to review"), "an unreviewed deliverable says Ready to review");
    assert.ok(text.includes("Reviewed"), "a reviewed one says Reviewed");
  } finally {
    await mounted.unmount();
  }
});

test("a tab with nothing in it is not drawn, and Timeline is gone", async () => {
  // A task with no source, no deliverables and no questions: only the Activity content, no tab strip.
  const value = ticket({ history: [{ at: at(10), status: "working" }] });
  await withDialog(value, async (container) => {
    assert.equal(container.querySelectorAll('[role="tab"]').length, 0, "one kind of content, so no tabs");
    assert.doesNotMatch(container.textContent ?? "", /Timeline/, "the separate Timeline tab is removed");
    assert.ok(container.querySelector('[data-testid="activity-list"]'), "and its content is the Activity list");
  });
});

test("the Activity list groups notes under the stage they were logged in, newest first, and a stage with no notes is one line", async () => {
  const value = ticket({
    history: [
      { at: at(9), status: "not_started" },
      { at: at(10), status: "working" },
      { at: at(10, 20), note: "Scoping the menu" },
      { at: at(11), stage: "Build" },
      { at: at(11, 40), stage: "Verify" },
    ],
  });
  const activity: Activity[] = [
    { id: "A1", text: "Read the spec", ticketId: "T01", at: at(10, 30) },
    { id: "A2", text: "Menu renders under the gear", ticketId: "T01", at: at(11, 10) },
    { id: "A3", text: "Keyboard tests pass", ticketId: "T01", at: at(11, 20) },
  ];
  const mounted = await mount(h(TicketStoryView, { colors, dashboard: dashboardFor(value, activity), ticket: value, now: NOW, liveness: "running", compact: false, context: { workspaceId: "w-here", workspaceDirectory: "/repo/main" }, onOpenAttachment() {}, onOpenQuestion() {} }));
  try {
    const list = mounted.container.querySelector('[data-testid="activity-list"]') as HTMLElement | null;
    assert.ok(list, "the Activity list is drawn");
    // Each heading and each note carries its own text leaf, so the order reads straight off the page.
    const sequence = [...list!.querySelectorAll('[data-testid="activity-step"],[data-testid="activity-note"]')].map((node) => {
      const kind = node.getAttribute("data-testid") === "activity-step" ? "step" : "note";
      const leaf = node.querySelector('[data-testid="activity-label"],[data-testid="activity-text"]');
      return `${kind}:${leaf?.textContent ?? ""}`;
    });
    assert.deepEqual(sequence, [
      "step:Verify",
      "step:Build",
      "note:Keyboard tests pass",
      "note:Menu renders under the gear",
      "step:Working",
      "note:Read the spec",
      "note:Scoping the menu",
      "step:Added",
    ], "newest stage first; each stage's notes under it, newest first");
    // A stage with no notes is one line: the next heading comes straight after it.
    const verify = list!.querySelector('[data-testid="activity-step"]') as HTMLElement;
    assert.equal(verify.parentElement?.children.length, 1, "Verify's group is its heading alone: one line, no guide line");
  } finally {
    await mounted.unmount();
  }
});

// #245: the row's size as a chip, tinted by its state, and the same chip beside the dialog's title.
test("a task row draws its points chip at the right edge, before the chevron, hidden from screen readers", async () => {
  for (const [status, tone, points] of [["working", "working", 5], ["done", "done", 1], ["blocked", "blocked", 8], ["not_started", "muted", 2]] as const) {
    const value = ticket({ status, points, ...(status === "working" ? {} : { stage: undefined, stageSince: undefined, owner: undefined }) });
    const mounted = await mount(h(TicketRow, { colors, ticket: value, liveness: "running", now: NOW, onOpen() {}, deliverables: 0, ownRoot: "/repo/main" }));
    try {
      const row = mounted.container.querySelector("[role='button']") as HTMLElement;
      const chip = row.querySelector(`[data-testid="points-chip-${tone}"]`) as HTMLElement | null;
      assert.ok(chip, `${status}: the ${tone} chip is drawn`);
      assert.equal(chip.textContent, String(points), `${status}: it reads the points`);
      assert.equal(chip.getAttribute("aria-hidden"), "true", `${status}: the chip is decorative`);
      assert.match(row.getAttribute("aria-label") ?? "", new RegExp(`size ${points} points?`), `${status}: the row's spoken label still says the size`);
      const chevron = row.querySelector("svg.lucide-chevron-right");
      assert.ok(chevron, `${status}: the chevron is drawn on a wide panel`);
      assert.ok(chip.compareDocumentPosition(chevron) & Node.DOCUMENT_POSITION_FOLLOWING, `${status}: the chip comes before the chevron`);
    } finally {
      await mounted.unmount();
    }
  }
});

test("the task dialog's title row carries the points chip beside the title", async () => {
  const value = ticket({ points: 5 });
  const mounted = await mount(
    h(TicketDialogs, { colors, dashboard: dashboardFor(value), openId: "T01", setOpenId() {}, now: NOW, liveness: "running", compact: false, context: { workspaceId: "w-here", workspaceDirectory: "/repo/main" } }),
  );
  try {
    const dialog = document.querySelector("[role='dialog']") as HTMLElement | null;
    assert.ok(dialog, "the dialog is open");
    const chip = dialog.querySelector('[data-testid="points-chip-working"]') as HTMLElement | null;
    assert.ok(chip, "the chip is in the dialog");
    assert.equal(chip.textContent, "5");
    const title = [...dialog.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === taskTitle(value));
    assert.ok(title, "the title is drawn");
    assert.equal(chip.parentElement, title.parentElement, "the chip shares the title's row");
  } finally {
    await mounted.unmount();
  }
});
