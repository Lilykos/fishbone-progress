// The Save to repo row: where runs go, that the choice covers the whole
// repository, what the last save actually did, and the suggested folder (#58).
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));
type Element = { type: unknown; props: Record<string, any> };

// Every string under an element tree, in order.
function texts(node: unknown): string[] {
  if (node === null || node === undefined || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  return texts((node as Element).props?.children);
}

// Every element under a tree, its root included.
function elements(node: unknown): Element[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(elements);
  return [node as Element, ...elements((node as Element).props?.children)];
}

function historyHarness() {
  // One bank of hook slots per rendered component, so rendering the row and
  // the picker in one test never mixes their state.
  const banks = { row: { slots: [] as unknown[], at: 0 }, picker: { slots: [] as unknown[], at: 0 } };
  let bank = banks.row;
  const requests: Array<{ name: string; input: Record<string, unknown> }> = [];
  const picked: string[] = [];
  const toasts: string[] = [];
  let messages: any;
  // The RPC a button started, kept so a test can wait for it.
  let running: Promise<unknown> = Promise.resolve();
  let pending: unknown = undefined;
  const h = clientHarness(directory, {
    react: {
      ...React,
      useState(initial: unknown) {
        const index = bank.at++;
        if (!(index in bank.slots)) bank.slots[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [
          bank.slots[index],
          (next: unknown) => {
            bank.slots[index] = typeof next === "function" ? next(bank.slots[index]) : next;
          },
        ];
      },
      useContext: () => ({ locale: "en", messages }),
    },
    "@getpaseo/plugin/client": {
      useRpc:
        (contract: { name: string }) =>
        async (input: Record<string, unknown>) => {
          requests.push({ name: contract.name, input });
          if (contract.name === "progress.history.set") return { savedTo: input.folder };
          if (contract.name === "progress.folders.list") return { folder: input.folder, folders: ["docs", "src"] };
          return {};
        },
    },
    "@tanstack/react-query": {
      useQueryClient: () => ({ invalidateQueries: async () => {} }),
      useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({ data: { folder: queryKey[4] ?? "", folders: ["docs", "src"] }, isPending: false, error: null }),
      useMutation: ({ mutationFn, onSuccess, onError }: any) => ({
        isPending: pending !== undefined,
        variables: pending,
        mutate: (input: unknown) => {
          pending = input;
          running = mutationFn(input).then(
            (value: unknown) => {
              pending = undefined;
              onSuccess?.(value);
              return value;
            },
            (error: unknown) => {
              pending = undefined;
              onError?.(error);
              throw error;
            },
          );
          running.catch(() => {});
          return running;
        },
      }),
    },
    "react-native": { View: "View", Text: "Text", TextInput: "TextInput", ScrollView: "ScrollView", ActivityIndicator: "ActivityIndicator", Platform: { OS: "web" } },
    "@getpaseo/plugin/client/ui": {
      Modal: Object.assign(({ open, children }: any) => (open ? children : null), { Content: ({ children }: any) => children }),
      Icon: () => null,
      useToast: () => ({ show: (text: string) => toasts.push(text), error: (text: string) => toasts.push(text) }),
    },
  });
  messages = h.load("client/i18n.ts").messagesFor("en");
  const { PressScale } = h.load("client/motion.tsx");
  const { PressableRow } = h.load("client/row.tsx");
  const { HistoryRow, HistoryFolderPicker } = h.load("client/history.tsx");
  const colors = {};
  const renderRow = (props: Record<string, unknown> = {}) => {
    bank = banks.row;
    bank.at = 0;
    return HistoryRow({ colors, workspaceId: "ws-1", directory: "/repo", savedTo: null, lastSave: null, ...props });
  };
  const renderPicker = (props: Record<string, unknown> = {}) => {
    bank = banks.picker;
    bank.at = 0;
    return HistoryFolderPicker({ colors, workspaceId: "ws-1", directory: "/repo", open: true, start: "", onClose: () => {}, onPick: (folder: string) => picked.push(folder), ...props });
  };
  // The button whose visible text is `label`.
  const button = (tree: unknown, label: string, type: unknown = PressScale) => {
    const found = elements(tree).find((element) => element.type === type && texts(element).join("").trim() === label);
    assert.ok(found, `no button labelled "${label}"`);
    return found;
  };
  return { messages, renderRow, renderPicker, button, elements, texts, requests, picked, toasts, PressScale, PressableRow, settle: () => running };
}

const savedAt = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
// Values from the harness run in their own context, so compare them as data.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("the row names the chosen folder, the whole repo, and the last save", () => {
  const { renderRow, texts } = historyHarness();
  const row = renderRow({ savedTo: "progress-history", lastSave: { folder: "progress-history", ok: true, at: savedAt(5) } });
  const text = texts(row).join("");
  assert.match(text, /Each run is saved to progress-history for every worktree of this repo\./);
  assert.match(text, /Last saved 5m ago\./);
});

test("a failed save says what went wrong and Retry asks for the same folder", async () => {
  const { renderRow, texts, elements, button, requests, settle } = historyHarness();
  const row = renderRow({
    savedTo: "progress-history",
    lastSave: { folder: "progress-history", ok: false, at: savedAt(1), problem: "folderUnusable" },
  });
  const text = texts(row).join("");
  assert.match(text, /The last save failed: progress-history is a file or a link/);
  const alerts = elements(row)
    .filter((element) => element.props?.accessibilityRole === "alert")
    .map((element) => texts(element).join(""));
  assert.equal(alerts.length, 1, "the failure is announced once");
  assert.match(alerts[0], /The last save failed: progress-history is a file or a link/);
  assert.deepEqual(plain(requests), [], "showing a failure writes nothing");

  const retry = button(row, "Retry");
  retry.props.onPress();
  assert.match(texts(renderRow({ savedTo: "progress-history", lastSave: { folder: "progress-history", ok: false, at: savedAt(1), problem: "folderUnusable" } })).join(""), /Saving…/, "the button that started it says so");
  await settle();
  assert.deepEqual(plain(requests), [
    { name: "progress.history.set", input: { workspaceId: "ws-1", workspaceDirectory: "/repo", folder: "progress-history" } },
  ]);

  // The retry's result is what the row shows next, not the old failure.
  const fixed = renderRow({ savedTo: "progress-history", lastSave: { folder: "progress-history", ok: true, at: savedAt(0) } });
  assert.match(texts(fixed).join(""), /Last saved just now\./);
  assert.doesNotMatch(texts(fixed).join(""), /Retry/);
});

test("a folder with no save yet says so, and a bad write says what failed", () => {
  const { renderRow, texts } = historyHarness();
  assert.match(texts(renderRow({ savedTo: "docs" })).join(""), /No run has been saved here yet\./);
  assert.match(
    texts(renderRow({ savedTo: "docs", lastSave: { folder: "docs", ok: false, at: savedAt(2), problem: "writeFailed" } })).join(""),
    /The last save failed: nothing could be written in docs\./,
  );
  assert.match(texts(renderRow()).join(""), /Run history stays on this computer\./, "nothing chosen, nothing claimed");
});

test("Save to repo only opens the picker; no folder is set or written before the user acts", () => {
  const { renderRow, elements, button, requests } = historyHarness();
  const row = renderRow();
  assert.deepEqual(plain(requests), []);
  button(row, "Save to repo…").props.onPress();
  assert.deepEqual(plain(requests), [], "opening the picker writes nothing");
  const picker = elements(renderRow()).find((element) => typeof element.props?.onPick === "function");
  assert.equal(picker?.props.open, true, "the picker is open");
  assert.equal(picker?.props.start, "", "browsing starts at the top of the repo");
});

test("the picker offers progress-history, and browsing still only navigates", () => {
  const { renderPicker, texts, requests, picked, button, PressScale, PressableRow } = historyHarness();
  const tree = renderPicker();
  assert.match(texts(tree).join(""), /Suggested: progress-history\//);
  assert.match(texts(tree).join(""), /in every worktree of this repo/, "the picker explains the scope");

  const suggestion = elements(tree).find((element) => element.type === PressScale && texts(element).join("").includes("Suggested: progress-history/"));
  assert.ok(suggestion, "the suggestion has its own control");
  suggestion.props.onPress();
  assert.deepEqual(plain(picked), ["progress-history"], "one press picks the suggested folder");
  assert.deepEqual(plain(requests), [], "the panel only asks the worker to save when it picks");

  // A folder row still opens the folder instead of picking it.
  button(tree, "docs", PressableRow).props.onPress();
  assert.deepEqual(plain(picked), ["progress-history"]);
  const nested = renderPicker({ start: "" });
  assert.equal(button(nested, "Use docs", PressScale).props.disabled, false, "the folder being browsed can be used");
  assert.match(texts(nested).join(""), /Suggested: progress-history\//, "the suggestion stays available while browsing");
  assert.match(texts(nested).join(""), /New folder/, "custom folders are still offered");
  button(nested, "Use docs", PressScale).props.onPress();
  assert.deepEqual(plain(picked), ["progress-history", "docs"], "use picks the folder being browsed");
});
