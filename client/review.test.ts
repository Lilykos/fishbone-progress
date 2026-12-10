// The panel's review of a deliverable (#53): the owner marks what the agent
// produced as reviewed, or asks for changes with a short comment. The panel only
// names the deliverable and the state; the worker checks it and records it, and
// recording never messages, starts or completes anything.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { QueryClient } from "@tanstack/react-query";
import { mount as mountTree } from "../test-support/mount.tsx";
import { fakeOrcaHost } from "../test-support/orca-fakes.ts";
import { orcaTheme } from "@getpaseo/plugin/client";
import { ReviewControls, ReviewState } from "./review.tsx";
import { MAX_REVIEW_COMMENT_CHARS } from "../shared/events.ts";
import type { DeliverableReview } from "../shared/dashboard.ts";

const colors = orcaTheme.colors;

type Reply = (name: string, input: unknown) => unknown;

// The panel's worker, answered as the test scripts it.
async function panel(replies: Reply) {
  const requests: [string, unknown][] = [];
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: unknown) => {
        requests.push([name, input]);
        return replies(name, input);
      },
    },
    // The realistic host (#90, #304): no method here is ever called, and one
    // that were refused loudly instead of answering undefined. allowWorkerCalls
    // because the mounted tree is the panel request being served.
    host: fakeOrcaHost({ workspaces: [{ id: "w", kind: "worktree", name: "w", path: "/w" }], focused: "w", allowWorkerCalls: true }).host,
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  return requests;
}

// A QueryClient whose dashboard invalidations the test can see.
async function mount(element: unknown) {
  const validated: unknown[] = [];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const invalidate = client.invalidateQueries.bind(client);
  client.invalidateQueries = (async (filters?: unknown) => {
    validated.push(filters);
    return invalidate(filters as never);
  }) as typeof client.invalidateQueries;
  const view = await mountTree(element as never, { client, settleMs: 10 });
  return {
    container: view.container,
    validated,
    text: view.text,
    unmount: view.unmount,
  };
}

const text = (node: Element | null) => node?.textContent ?? "";
const buttons = (container: HTMLElement) => [...container.querySelectorAll("[role=button]")] as HTMLElement[];
// A button's name is what it says or, when its words are short, its accessible label.
const button = (container: HTMLElement, wanted: RegExp) =>
  buttons(container).find((node) => wanted.test(`${text(node)} ${node.getAttribute("aria-label") ?? ""}`));
const press = async (node: HTMLElement | undefined) => {
  assert.ok(node, "the button is drawn");
  await act(async () => {
    node!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
};
const typeInto = async (node: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!;
    setter.call(node, value);
    // jsdom's own Event: Node has a global Event that its DOM refuses.
    node.dispatchEvent(new node.ownerDocument.defaultView!.Event("input", { bubbles: true }));
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
};
const textbox = (container: HTMLElement) => container.querySelector("input,textarea") as HTMLInputElement | HTMLTextAreaElement | null;

// The add time the panel drew, echoed back so a stale dashboard can't review a
// newer run's reused id (F2, fix round 1).
const ADDED_AT = "2026-11-26T09:00:00.000Z";

const review = (state: DeliverableReview["state"], comment?: string): DeliverableReview => ({
  state,
  ...(comment ? { comment } : {}),
  at: "2026-11-26T10:10:00.000Z",
});

test("a deliverable's review state is drawn as words, with the comment the owner asked to change", async () => {
  const ready = await mount(h(ReviewState, { colors, review: undefined }));
  assert.match(ready.text(), /Ready to review/);
  await ready.unmount();
  const reviewed = await mount(h(ReviewState, { colors, review: review("reviewed") }));
  assert.match(reviewed.text(), /Reviewed/);
  assert.doesNotMatch(reviewed.text(), /Ready to review/);
  await reviewed.unmount();
  const changes = await mount(h(ReviewState, { colors, review: review("changes_requested", "Use the Orca mark") }));
  assert.match(changes.text(), /Changes requested/);
  assert.match(changes.text(), /Use the Orca mark/, "the agent's request is readable where the state is");
  await changes.unmount();
});

test("Reviewed is one press: the panel names the deliverable and the worker records it", async () => {
  const requests = await panel((_name, input) => ({ state: "recorded", review: { state: (input as { state: string }).state, at: "2026-11-26T10:10:00.000Z" } }));
  const view = await mount(h(ReviewControls, { colors, workspaceId: "w", deliverableId: "D1", title: "Panel screenshot", addedAt: ADDED_AT, review: undefined }));
  await press(button(view.container, /Mark Panel screenshot reviewed/));
  assert.deepEqual(requests, [["adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "reviewed", expectAddedAt: ADDED_AT }]]);
  assert.ok(
    view.validated.some((filters) => JSON.stringify(filters) === JSON.stringify({ queryKey: ["progress", "dashboard"] })),
    "the dashboard is read again, so the state comes from the log",
  );
  await view.unmount();
});

test("Changes requested asks for the comment first: an empty one records nothing", async () => {
  const requests = await panel(() => ({ state: "recorded", review: review("changes_requested", "x") }));
  const view = await mount(h(ReviewControls, { colors, workspaceId: "w", deliverableId: "D1", title: "Panel screenshot", addedAt: ADDED_AT, review: undefined }));
  await press(button(view.container, /Mark Panel screenshot as needing changes/));
  assert.deepEqual(requests, [], "opening the comment field is not a review");
  const field = textbox(view.container);
  assert.ok(field, "the comment field is drawn");
  assert.equal(field!.getAttribute("maxlength"), String(MAX_REVIEW_COMMENT_CHARS), "the field is length-limited");
  assert.match(view.text(), new RegExp(`0/${MAX_REVIEW_COMMENT_CHARS}`));
  const record = button(view.container, /Record review/);
  assert.ok(record, "the primary action is drawn");
  assert.equal(record!.getAttribute("aria-disabled"), "true", "an empty request can't be recorded");
  await typeInto(field!, "   ");
  assert.equal(button(view.container, /Record review/)!.getAttribute("aria-disabled"), "true", "whitespace is not a comment");
  await view.unmount();
});

test("a comment is recorded with Changes requested, trimmed and within the limit", async () => {
  const requests = await panel(() => ({ state: "recorded", review: review("changes_requested", "Use the Orca mark") }));
  const view = await mount(h(ReviewControls, { colors, workspaceId: "w", deliverableId: "D1", title: "Panel screenshot", addedAt: ADDED_AT, review: undefined }));
  await press(button(view.container, /Mark Panel screenshot as needing changes/));
  const field = textbox(view.container)!;
  await typeInto(field, ` ${"Use the Orca mark"} `);
  assert.match(view.text(), new RegExp(`17/${MAX_REVIEW_COMMENT_CHARS}`), "the counter counts what will be sent");
  await press(button(view.container, /Record review/));
  assert.deepEqual(requests, [
    ["adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "changes_requested", comment: "Use the Orca mark", expectAddedAt: ADDED_AT }],
  ]);
  assert.ok(view.validated.some((filters) => JSON.stringify(filters) === JSON.stringify({ queryKey: ["progress", "dashboard"] })));
  await view.unmount();
});

test("a review the worker refuses says why, and nothing claims it was recorded", async () => {
  const requests = await panel(() => ({ state: "invalid", message: "D1 isn't in this run." }));
  const view = await mount(h(ReviewControls, { colors, workspaceId: "w", deliverableId: "D1", title: "Panel screenshot", addedAt: ADDED_AT, review: undefined }));
  await press(button(view.container, /Mark Panel screenshot reviewed/));
  assert.equal(requests.length, 1);
  assert.match(view.text(), /D1 isn't in this run\./);
  assert.doesNotMatch(view.text(), /Review recorded/);
  await view.unmount();
});

test("a reviewed row keeps its press quiet: the actions wait behind Change", async () => {
  await panel(() => ({ state: "recorded", review: review("reviewed") }));
  const view = await mount(h(ReviewControls, { colors, workspaceId: "w", deliverableId: "D1", title: "Panel screenshot", addedAt: ADDED_AT, review: review("reviewed") }));
  assert.match(view.text(), /Reviewed/);
  // Booleans, not the node itself: an assertion diff of a DOM node is unreadable
  // and slow to serialize.
  assert.equal(button(view.container, /Mark Panel screenshot reviewed/) === undefined, true, "a reviewed row draws no actions until asked");
  await press(button(view.container, /Change the review of Panel screenshot/));
  assert.ok(button(view.container, /Mark Panel screenshot reviewed/), "Change reveals them");
  assert.ok(button(view.container, /Mark Panel screenshot as needing changes/));
  await view.unmount();
});

test("an unreviewed row shows its actions at once: the review lives in Deliverables, with no extra Review press first", async () => {
  await panel(() => ({ state: "recorded", review: review("reviewed") }));
  const view = await mount(h(ReviewControls, { colors, workspaceId: "w", deliverableId: "D1", title: "Panel screenshot", addedAt: ADDED_AT, review: undefined }));
  assert.match(view.text(), /Ready to review/, "the state is drawn where the deliverable is");
  assert.equal(button(view.container, /^Review Panel screenshot/) === undefined, true, "there is no strip-style Review disclosure");
  assert.ok(button(view.container, /Mark Panel screenshot reviewed/), "the review itself is one press away");
  assert.ok(button(view.container, /Mark Panel screenshot as needing changes/));
  await view.unmount();
});

test("an existing review can be changed: Changes requested is reachable from Reviewed", async () => {
  const requests = await panel(() => ({ state: "recorded", review: review("changes_requested", "Rename the header") }));
  const view = await mount(h(ReviewControls, { colors, workspaceId: "w", deliverableId: "D1", title: "Panel screenshot", addedAt: ADDED_AT, review: review("reviewed") }));
  assert.match(view.text(), /Reviewed/);
  await press(button(view.container, /Change the review of Panel screenshot/));
  await press(button(view.container, /Mark Panel screenshot as needing changes/));
  await typeInto(textbox(view.container)!, "Rename the header");
  await press(button(view.container, /Record review/));
  assert.deepEqual(requests, [
    ["adapter.record-review", { workspaceId: "w", deliverableId: "D1", state: "changes_requested", comment: "Rename the header", expectAddedAt: ADDED_AT }],
  ]);
  await view.unmount();
});
