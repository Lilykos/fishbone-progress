import "../test-support/dom.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WorkspaceIdContext } from "./orca-workspace.ts";
import { orcaTheme } from "@getpaseo/plugin/client";
import { ProgressLanguageProvider } from "./language.tsx";
import { SendChoice } from "./send-answer.tsx";

async function show(target: unknown) {
  const requests: [string, unknown][] = [];
  (globalThis as Record<string, unknown>).orca = {
    plugin: { request: async (name: string, input: unknown) => (requests.push([name, input]), name === "adapter.answer-target" ? target : { sent: true }) },
    host: { call: async () => undefined },
    settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
    on: () => ({ dispose() {} }),
  };
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  const question = { id: "Q1", title: "Ship it" };
  await act(async () =>
    root.render(
      h(QueryClientProvider, { client: new QueryClient() }, h(WorkspaceIdContext.Provider, { value: "w" }, h(ProgressLanguageProvider, null, h(SendChoice, { question, letter: "A", colors: orcaTheme.colors })))),
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  return { element, requests, unmount: () => act(async () => root.unmount()) };
}

test("while the agent that asked is live, Send asks the worker to type that option's reply", async () => {
  const view = await show({ terminalId: "t1", title: "Porting" });
  const button = view.element.querySelector("[role=button]") as HTMLElement;
  assert.match(button.textContent ?? "", /Send Q1 A/);
  await act(async () => void button.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  assert.deepEqual(view.requests[0], ["adapter.answer-target", { workspaceId: "w", questionId: "Q1" }]);
  assert.deepEqual(view.requests.at(-1), ["adapter.send-answer", { workspaceId: "w", questionId: "Q1", letter: "A" }], "the worker builds the reply");
  await view.unmount();
});

test("with no agent to send to, there's no Send button", async () => {
  const view = await show(null);
  assert.equal(view.element.querySelector("[role=button]"), null);
  await view.unmount();
});
