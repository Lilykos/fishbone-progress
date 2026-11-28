// The panel's side of recording an answer (#47): one primary action that saves
// the answer durably, then types it into the asking agent's terminal, and says
// separately that it was saved, delivered, and recorded by the agent.
import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, Fragment, createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { orcaTheme } from "@getpaseo/plugin/client";
import { WorkspaceIdContext } from "./orca-workspace.ts";
import { ToastHost } from "@getpaseo/plugin/client/ui";
import { AnswerFlow } from "./send-answer.tsx";
import { QuestionView } from "./questions.tsx";
import type { Question } from "../shared/dashboard.ts";

const colors = orcaTheme.colors;
const now = Date.parse("2026-11-26T12:00:00Z");

const question: Question = {
  id: "Q1",
  title: "Visibility",
  question: "Public or private?",
  options: [
    { letter: "A", label: "Public" },
    { letter: "B", label: "Private" },
  ],
  recommended: "A",
  state: "waiting",
  files: [],
  askedAt: "2026-11-26T11:00:00Z",
};

type Reply = (name: string, input: any) => unknown;

// The panel's worker, answered as the test scripts it.
async function panel(replies: Reply) {
  const requests: [string, any][] = [];
  (globalThis as Record<string, unknown>).orca = {
    plugin: {
      request: async (name: string, input: any) => {
        requests.push([name, input]);
        return replies(name, input);
      },
    },
    host: { call: async () => undefined },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  return requests;
}

async function mount(element: unknown) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  await act(async () => void root.render(h(QueryClientProvider, { client }, h(WorkspaceIdContext.Provider, { value: "w" }, h(Fragment, null, element as never)))));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  return {
    container,
    // The panel's poll would bring the recorded answer back; tests rerender instead.
    async rerender(next: unknown) {
      await act(async () => void root.render(h(QueryClientProvider, { client }, h(WorkspaceIdContext.Provider, { value: "w" }, h(Fragment, null, next as never)))));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    },
    unmount: () => act(async () => root.unmount()),
  };
}

const text = (node: Element | null) => node?.textContent ?? "";
const byText = (container: HTMLElement, wanted: RegExp) => [...container.querySelectorAll("[role=button]")].find((node) => wanted.test(text(node))) as HTMLElement | undefined;

// The composer with the free-text draft the test can drive, as QuestionDetail holds it.
function Draft({ draft }: { draft: Question }) {
  const [words, setWords] = useState("");
  return h(AnswerFlow, { question: draft, colors, selected: null, text: words, onText: setWords, changing: false, onChanging() {} });
}

// The composer with an option already chosen, as QuestionDetail holds it.
const chosen = (draft: Question, letter: string) => h(AnswerFlow, { question: draft, colors, selected: letter, text: "", onText() {}, changing: false, onChanging() {} });

const liveTarget = { available: true, terminalId: "t1", title: "Porting" };

test("a question's option is chosen, then one primary action records it before anything is typed", async () => {
  const requests = await panel((name) => {
    if (name === "adapter.answer-target") return liveTarget;
    if (name === "adapter.record-answer") return { state: "recorded", answer: { choice: "A", source: "panel" } };
    if (name === "adapter.deliver-answer") return { state: "accepted" };
    return null;
  });
  const view = await mount(h(QuestionView, { colors, question, now, root: "/repo", onCopy() {}, onOpenAttachment() {} }));
  const option = view.container.querySelectorAll("[role=radio]")[0] as HTMLElement;
  assert.equal(option.getAttribute("aria-checked"), "false");
  await act(async () => void option.click());
  assert.equal(view.container.querySelectorAll("[role=radio]")[0].getAttribute("aria-checked"), "true", "the option is chosen, not sent");
  const record = byText(view.container, /Record answer/)!;
  assert.ok(record, "one primary Record answer action");
  await act(async () => void record.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(view.container.querySelectorAll("[role=button]").length > 0, true, "Copy stays beside the action");
  assert.deepEqual(
    requests.filter(([name]) => name !== "adapter.answer-target"),
    [
      ["adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "A" }],
      ["adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }],
    ],
    "the answer is recorded first, then the worker types it; the panel sends no text",
  );
  await view.unmount();
});

test("the user's own words are the answer, up to the log's limit", async () => {
  const requests = await panel((name) => (name === "adapter.answer-target" ? liveTarget : name === "adapter.record-answer" ? { state: "recorded", answer: { choice: "Friday", source: "panel" } } : { state: "accepted" }));
  const view = await mount(h(Draft, { draft: question }));
  const input = view.container.querySelector("input") as HTMLInputElement & { setValue?: (value: string) => void };
  assert.ok(input, "there is a field for the user's own answer");
  assert.equal(input.getAttribute("maxlength"), "500");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, "  Friday  ");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  const record = byText(view.container, /Record answer/)!;
  await act(async () => void record.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(
    requests.filter(([name]) => name === "adapter.record-answer"),
    [["adapter.record-answer", { workspaceId: "w", questionId: "Q1", text: "Friday" }]],
  );
  await view.unmount();
});

test("with no agent to type it into, the panel says why and still records the answer", async () => {
  const requests = await panel((name) => (name === "adapter.answer-target" ? { available: false, reason: "asker_gone" } : name === "adapter.record-answer" ? { state: "recorded", answer: { choice: "A", source: "panel" } } : { state: "unavailable", reason: "asker_gone" }));
  const view = await mount(chosen(question, "B"));
  assert.match(text(view.container), /The agent that asked isn't running in this workspace\./);
  assert.match(text(view.container), /Copy it instead\./);
  await act(async () => void byText(view.container, /Record answer/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(
    requests.filter(([name]) => name !== "adapter.answer-target").map(([name]) => name),
    ["adapter.record-answer"],
    "nothing is typed anywhere, and no other terminal is picked",
  );
  await view.unmount();
});

// #54: the agent that asked is a native chat, and no Orca plugin route puts text
// in a chat. The panel says so plainly and still records the answer, instead of
// offering a terminal button that could never work.
const chatTarget = { available: false, reason: "chat_unsupported" };

test("a question from a native chat is explained plainly, and the answer is still saved", async () => {
  const requests = await panel((name) => {
    if (name === "adapter.answer-target") return chatTarget;
    if (name === "adapter.record-answer") return { state: "recorded", answer: { choice: "B", source: "panel" } };
    return null;
  });
  const view = await mount(chosen(question, "B"));
  assert.match(text(view.container), /native chat/);
  assert.match(text(view.container), /copy the answer and send it in the chat/);
  assert.equal(byText(view.container, /Type it into the terminal/), undefined, "a chat is offered no terminal route");
  await act(async () => void byText(view.container, /Record answer/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(
    requests.filter(([name]) => name !== "adapter.answer-target").map(([name]) => name),
    ["adapter.record-answer"],
    "a chat is never asked to deliver",
  );
  await view.unmount();
});

test("a recorded chat answer reads as saved and copies the reply for the chat", async () => {
  const copied: string[] = [];
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async (value: string) => void copied.push(value) }, configurable: true });
  await panel((name) => (name === "adapter.answer-target" ? chatTarget : null));
  const saved = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(AnswerFlow, { question: saved, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  assert.match(text(view.container), /Saved here\./);
  assert.match(text(view.container), /native chat/);
  assert.doesNotMatch(text(view.container), /isn't in the agent's terminal yet/, "the terminal-delivery line is not used for a chat");
  const copy = byText(view.container, /Copy answer/);
  assert.ok(copy, "the reply is offered as copy instead of a terminal button");
  await act(async () => void copy.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(copied, ["Q1 (Visibility): A"], "the copied line is the one the worker would have typed");
  await view.unmount();
});

// #54 F3: the same copy the chat gets, for the other reason no send is possible:
// an Orca whose plugin API has no terminal route at all.
test("an Orca with no terminal route also offers the saved answer as copy", async () => {
  const copied: string[] = [];
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async (value: string) => void copied.push(value) }, configurable: true });
  await panel((name) => (name === "adapter.answer-target" ? { available: false, reason: "no_host_route" } : null));
  const saved = { ...question, answer: { choice: "B", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(AnswerFlow, { question: saved, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  assert.match(text(view.container), /no way for a plugin to type into a terminal/);
  assert.match(text(view.container), /Copy it instead\./);
  assert.doesNotMatch(text(view.container), /native chat/, "the host's gap is not blamed on the agent's surface");
  const copy = byText(view.container, /Copy answer/);
  assert.ok(copy, "the saved answer can be copied here too");
  await act(async () => void copy.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(copied, ["Q1 (Visibility): B"]);
  await view.unmount();
});

// #54 fix 3: an asker found only by its workspace and kind can't be confirmed as
// the agent that asked, so its answer is offered as copy, like the other reasons
// nothing can be typed.
test("an unconfirmed asker offers the saved answer as copy", async () => {
  const copied: string[] = [];
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async (value: string) => void copied.push(value) }, configurable: true });
  await panel((name) => (name === "adapter.answer-target" ? { available: false, reason: "unconfirmed" } : null));
  const saved = { ...question, answer: { choice: "B", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(AnswerFlow, { question: saved, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  assert.match(text(view.container), /Can't confirm this is the agent that asked\./);
  assert.match(text(view.container), /Copy it instead\./);
  assert.doesNotMatch(text(view.container), /native chat/, "an unconfirmed agent is not blamed on the surface");
  const copy = byText(view.container, /Copy answer/);
  assert.ok(copy, "the saved answer can be copied instead of typed");
  await act(async () => void copy.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(copied, ["Q1 (Visibility): B"]);
  await view.unmount();
});

test("a second click while the first is in flight records nothing twice", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const requests = await panel(async (name) => {
    if (name === "adapter.answer-target") return liveTarget;
    if (name === "adapter.record-answer") {
      await held;
      return { state: "recorded", answer: { choice: "A", source: "panel" } };
    }
    return { state: "accepted" };
  });
  const view = await mount(chosen(question, "A"));
  const record = byText(view.container, /Record answer/)!;
  await act(async () => void record.click());
  await act(async () => void record.click());
  await act(async () => {
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.equal(requests.filter(([name]) => name === "adapter.record-answer").length, 1);
  await view.unmount();
});

test("a different answer is shown as a conflict until the user replaces it deliberately", async () => {
  const requests = await panel((name, input) => {
    if (name === "adapter.answer-target") return liveTarget;
    if (name === "adapter.record-answer") return input.replace ? { state: "recorded", answer: { choice: "B", source: "panel" } } : { state: "conflict", recorded: { choice: "A", source: "panel" } };
    return { state: "accepted" };
  });
  const view = await mount(chosen(question, "B"));
  await act(async () => void byText(view.container, /Record answer/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.match(text(view.container), /Q1 already has A recorded\./);
  assert.deepEqual(requests.filter(([name]) => name === "adapter.record-answer").length, 1, "the first click changed nothing");
  const replace = byText(view.container, /Record B instead/)!;
  assert.ok(replace, "the replacement is a second, deliberate action");
  await act(async () => void replace.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(requests.filter(([name]) => name === "adapter.record-answer").at(-1), ["adapter.record-answer", { workspaceId: "w", questionId: "Q1", option: "B", replace: true }]);
  await view.unmount();
});

test("a recorded answer reads as saved, delivered, and recorded by the agent, never mixed up", async () => {
  const replies: Reply = (name) => (name === "adapter.answer-target" ? liveTarget : null);
  const saved = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(AnswerFlow, { question: saved, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  assert.match(text(view.container), /Saved here\./);
  assert.doesNotMatch(text(view.container), /Delivered/);
  await view.rerender(h(AnswerFlow, { question: { ...saved, answer: { ...saved.answer, delivery: { state: "accepted", at: "2026-11-26T11:31:00Z" } } }, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  assert.match(text(view.container), /Delivered to the agent's terminal\./);
  assert.match(text(view.container), /The agent hasn't recorded it yet\./, "Orca taking the text is not the agent acting on it");
  await view.rerender(h(AnswerFlow, { question: { ...saved, answer: { ...saved.answer, delivery: { state: "accepted", at: "2026-11-26T11:31:00Z" }, acknowledgedAt: "2026-11-26T11:35:00Z" } }, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  assert.match(text(view.container), /The agent recorded this answer/);
  await panel(replies);
  await view.unmount();
});

test("a delivery that failed keeps the reason and offers a retry that only types it again", async () => {
  const requests = await panel((name) => (name === "adapter.answer-target" ? liveTarget : name === "adapter.deliver-answer" ? { state: "failed", reason: "the terminal is gone" } : null));
  const failed = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const, delivery: { state: "failed" as const, reason: "the terminal is gone", at: "2026-11-26T11:31:00Z" } } };
  const view = await mount(h(AnswerFlow, { question: failed, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  assert.match(text(view.container), /Couldn't type it into the agent's terminal: the terminal is gone/);
  await act(async () => void byText(view.container, /Try again/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(requests.filter(([name]) => name === "adapter.deliver-answer"), [["adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }]], "a retry types it again, it does not record the answer again");
  await view.unmount();
});

// #164: Orca won't type into a terminal outside the focused workspace. That is
// not a failure of the answer or the agent: the panel says to open that agent's
// workspace and press again, and the saved answer stays offered to copy.
test("a terminal outside the focused workspace says to open its workspace and press again, and keeps the copy", async () => {
  await panel((name) => (name === "adapter.answer-target" ? liveTarget : name === "adapter.deliver-answer" ? { state: "unavailable", reason: "outside_focus" } : null));
  const answered = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(AnswerFlow, { question: answered, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  await act(async () => void byText(view.container, /Type it into the terminal/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  const shown = text(view.container);
  assert.match(shown, /Open that agent's workspace in Orca, then press Type it into the terminal again\./);
  assert.doesNotMatch(shown, /Couldn't type it into the agent's terminal/, "a refusal is not a generic delivery failure");
  assert.ok(byText(view.container, /Type it into the terminal/), "pressing it again is offered");
  assert.ok(byText(view.container, /Copy answer/), "the saved answer stays offered to copy");
  await view.unmount();
});

// #150 review: the record and the typing are two requests, and the panel reported
// both with the recording message — so a delivery that failed said "Nothing was
// saved" about an answer that was already durable.
test("a delivery request that rejects never says nothing was saved", async () => {
  const requests = await panel((name) => {
    if (name === "adapter.answer-target") return liveTarget;
    if (name === "adapter.record-answer") return { state: "recorded", answer: { choice: "A", source: "panel" } };
    if (name === "adapter.deliver-answer") throw new Error("the rpc dropped");
    return null;
  });
  const view = await mount(h(Fragment, null, h(ToastHost), h(QuestionView, { colors, question, now, root: "/repo", onCopy() {}, onOpenAttachment() {} })));
  await act(async () => void (view.container.querySelectorAll("[role=radio]")[0] as HTMLElement).click());
  await act(async () => void byText(view.container, /Record answer/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  const shown = text(view.container);
  assert.doesNotMatch(shown, /Nothing was saved/, "the answer was recorded; saying nothing was saved is false");
  assert.match(shown, /Couldn't type it into the agent's terminal/, "the failure that did happen is named");
  assert.equal(requests.filter(([name]) => name === "adapter.record-answer").length, 1, "recording happened once");
  await view.unmount();
});

// #150 review, second half: the standalone "try again" delivery had its own
// onError, still using the recording message. A rejected retry must name the
// delivery, not deny the answer that is already recorded.
test("a retried delivery that rejects also avoids the recording message", async () => {
  let attempt = 0;
  const requests = await panel((name) => {
    if (name === "adapter.answer-target") return liveTarget;
    if (name === "adapter.deliver-answer") {
      attempt += 1;
      throw new Error("the rpc dropped");
    }
    return null;
  });
  const answered = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(Fragment, null, h(ToastHost), h(AnswerFlow, { question: answered, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} })));
  await act(async () => void byText(view.container, /Type it into the terminal/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  const shown = text(view.container);
  assert.equal(attempt, 1, "the retry asked the worker once");
  assert.doesNotMatch(shown, /Nothing was saved/, "the answer is recorded; that message is false here too");
  assert.match(shown, /Couldn't type it into the agent's terminal/);
  assert.equal(requests.filter(([name]) => name === "adapter.record-answer").length, 0, "a retry never records again");
  await view.unmount();
});

// #150 review: when the target lookup itself failed, the saved answer had neither
// a Copy action nor a working retry, so the owner had no way to finish the job.
test("a target lookup that failed still offers the saved answer to copy", async () => {
  let lookup = 0;
  await panel((name) => {
    if (name === "adapter.answer-target") {
      lookup += 1;
      throw new Error("the worker didn't answer");
    }
    return null;
  });
  const answered = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(AnswerFlow, { question: answered, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  assert.ok(lookup > 0, "the lookup was tried");
  assert.ok(byText(view.container, /Copy answer/), "the answer can still be copied");
  assert.match(text(view.container), /Couldn't check where the agent runs/);
  await view.unmount();
});

test("an answer the user recorded can be changed, deliberately, until the agent confirms it", async () => {
  const requests = await panel((name) => (name === "adapter.answer-target" ? liveTarget : name === "adapter.record-answer" ? { state: "recorded", answer: { choice: "B", source: "panel" } } : { state: "accepted" }));
  const answered = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(QuestionView, { colors, question: answered, now, root: "/repo", onCopy() {}, onOpenAttachment() {} }));
  await act(async () => void byText(view.container, /Change answer/)!.click());
  const option = view.container.querySelectorAll("[role=radio]")[1] as HTMLElement;
  assert.ok(option, "the options are choices again while changing the answer");
  await act(async () => void option.click());
  await act(async () => void byText(view.container, /Record answer/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.deepEqual(requests.filter(([name]) => name === "adapter.record-answer").at(-1), [
    "adapter.record-answer",
    { workspaceId: "w", questionId: "Q1", option: "B", replace: true },
  ]);
  await view.unmount();
});

test("an answer the agent already confirmed is not offered for changing in the panel", async () => {
  const answered = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const, acknowledgedAt: "2026-11-26T11:35:00Z" } };
  const view = await mount(h(QuestionView, { colors, question: answered, now, root: "/repo", onCopy() {}, onOpenAttachment() {} }));
  assert.equal(byText(view.container, /Change answer/), undefined);
  assert.equal(view.container.querySelectorAll("[role=radio]").length, 0, "the agent built it: the answer stands");
  await view.unmount();
});

test("another panel already typing the answer is not reported as a failure", async () => {
  const requests = await panel((name) => (name === "adapter.answer-target" ? liveTarget : name === "adapter.deliver-answer" ? { state: "in_progress" } : null));
  const saved = { ...question, answer: { choice: "A", at: "2026-11-26T11:30:00Z", source: "panel" as const } };
  const view = await mount(h(AnswerFlow, { question: saved, colors, selected: null, text: "", onText() {}, changing: false, onChanging() {} }));
  await act(async () => void byText(view.container, /Type it into the terminal/)!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.doesNotMatch(text(view.container), /Couldn't type it into the agent's terminal/, "the other panel's typing is not this panel's failure");
  assert.deepEqual(requests.filter(([name]) => name === "adapter.deliver-answer"), [["adapter.deliver-answer", { workspaceId: "w", questionId: "Q1" }]]);
  await view.unmount();
});
