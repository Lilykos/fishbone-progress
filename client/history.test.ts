// The Save to repo dialog (a gear-menu item): where runs go, that the choice covers the
// whole repository, what the last save actually did, and the suggested folder (#58).
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { clientHarness } from "../test-support/client-harness.mjs";
import type { ProgressMessages } from "./i18n.ts";

const directory = fileURLToPath(new URL("..", import.meta.url));
// props is the untyped bag a loaded element carries; tests read fields off it ad hoc.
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
  let messages: ProgressMessages;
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
    },
    "@getpaseo/plugin/client": {
      useRpc:
        (contract: { name: string }) =>
        async (input: Record<string, unknown>) => {
          requests.push({ name: contract.name, input });
          if (contract.name === "progress.history.set") {
            if (input.folder === "bad") throw new Error("progress-history is a file or a link");
            return { savedTo: input.folder };
          }
          if (contract.name === "progress.folders.list") return { folder: input.folder, folders: ["docs", "src"] };
          return {};
        },
    },
    "@tanstack/react-query": {
      useQueryClient: () => ({ invalidateQueries: async () => {} }),
      useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({ data: { folder: queryKey[4] ?? "", folders: ["docs", "src"] }, isPending: false, error: null }),
      useMutation: ({ mutationFn, onSuccess, onError }: { mutationFn: (input: unknown) => Promise<unknown>; onSuccess?: (value: unknown) => void; onError?: (error: unknown) => void }) => ({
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
      Modal: Object.assign(({ open, children }: { open?: boolean; children?: React.ReactNode }) => (open ? children : null), { Content: ({ children }: { children?: React.ReactNode }) => children }),
      Icon: () => null,
      useToast: () => ({ show: (text: string) => toasts.push(text), error: (text: string) => toasts.push(text) }),
    },
  });
  messages = h.load("client/i18n.ts").messages;
  const { PressScale } = h.load("client/motion.tsx");
  const { PressableRow } = h.load("client/row.tsx");
  const { HistoryDialog, HistoryFolderPicker, useHistorySave } = h.load("client/history.tsx");
  // A save as the panel makes it: the real hook, so the dialog's retry and success are the ones shipped.
  const closes: string[] = [];
  const freshSave = () => useHistorySave({ workspaceId: "ws-1", directory: "/repo", onSaved: () => closes.push("closed") });
  const colors = {};
  // The dialog's own element, drawn as its picker: the status it states is in the tree.
  const renderRow = (props: Record<string, unknown> = {}) => {
    bank = banks.row;
    bank.at = 0;
    const dialog = HistoryDialog({ colors, workspaceId: "ws-1", directory: "/repo", savedTo: null, lastSave: null, open: true, onClose: () => {}, save: freshSave(), ...props }) as unknown as Element;
    bank = banks.picker;
    bank.at = 0;
    return HistoryFolderPicker(dialog.props);
  };
  const openedDialog = (props: Record<string, unknown> = {}) => HistoryDialog({ colors, workspaceId: "ws-1", directory: "/repo", savedTo: null, lastSave: null, open: false, onClose: () => {}, save: freshSave(), ...props }) as unknown as Element;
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
  return { messages, renderRow, openedDialog, freshSave, closes, useHistorySave, renderPicker, button, elements, texts, requests, picked, toasts, PressScale, PressableRow, settle: () => running };
}

const savedAt = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
// Values from the harness run in their own context, so compare them as data.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("the dialog names the chosen folder, the whole repo, and the last save", () => {
  const { renderRow, texts } = historyHarness();
  const dialog = renderRow({ savedTo: "progress-history", lastSave: { folder: "progress-history", ok: true, at: savedAt(5) } });
  const text = texts(dialog).join("");
  assert.match(text, /Each run is saved to progress-history for every worktree of this repo\./);
  assert.match(text, /Last saved 5m ago\./);
});

test("a failed save says what went wrong and Retry asks for the same folder", async () => {
  const { renderRow, texts, elements, button, requests, settle } = historyHarness();
  const failed = { savedTo: "progress-history", lastSave: { folder: "progress-history", ok: false, at: savedAt(1), problem: "folderUnusable" } };
  const dialog = renderRow(failed);
  const text = texts(dialog).join("");
  assert.match(text, /The last save failed: progress-history is a file or a link/);
  const alerts = elements(dialog)
    .filter((element) => element.props?.accessibilityRole === "alert")
    .map((element) => texts(element).join(""));
  assert.equal(alerts.length, 1, "the failure is announced once");
  assert.match(alerts[0]!, /The last save failed: progress-history is a file or a link/);
  assert.deepEqual(plain(requests), [], "showing a failure writes nothing");

  button(dialog, "Try again").props.onPress();
  await settle();
  assert.deepEqual(plain(requests), [
    { name: "progress.history.set", input: { workspaceId: "ws-1", workspaceDirectory: "/repo", folder: "progress-history" } },
  ]);

  // The retry's result is what the dialog shows next, not the old failure.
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

test("a closed Save to repo dialog draws nothing and writes nothing", () => {
  const { openedDialog, requests } = historyHarness();
  const closed = openedDialog({ savedTo: "docs" });
  assert.equal(closed.props.open, false, "it stays closed until the gear menu opens it");
  assert.deepEqual(plain(requests), [], "and no folder is set or written");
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

// Owner review of #174: the save stays in the dialog while it runs. A pending save says
// so; success closes the dialog; a failure keeps it open with the error and Retry.
test("a pending save shows Saving… and the dialog stays open while it runs", async () => {
  const { renderRow, texts, button, closes, freshSave, settle } = historyHarness();
  const save = freshSave();
  const dialog = renderRow({ savedTo: "progress-history", lastSave: { folder: "progress-history", ok: true, at: savedAt(1) }, save });
  button(dialog, "Stop saving").props.onPress();
  const during = renderRow({ savedTo: "progress-history", lastSave: { folder: "progress-history", ok: true, at: savedAt(1) } });
  assert.deepEqual(closes, [], "the dialog is not closed by pressing Stop saving");
  assert.match(texts(during).join(""), /Stopping…|Saving…/, "the in-flight save says so");
  await settle().catch(() => {});
});

test("a successful save closes the dialog", async () => {
  const { closes, freshSave, settle, toasts } = historyHarness();
  freshSave().mutate("docs");
  assert.deepEqual(closes, [], "nothing closes while the save runs");
  await settle();
  assert.deepEqual(closes, ["closed"], "success closes it");
  assert.ok(toasts.some((text) => /docs/.test(text)), "and says what was saved");
});

test("a failed save keeps the dialog open with the error and Retry", async () => {
  const { renderRow, texts, elements, button, closes, freshSave, settle, toasts } = historyHarness();
  const save = freshSave();
  save.mutate("bad");
  await settle().catch(() => {});
  assert.deepEqual(closes, [], "a failure does not close the dialog");
  assert.ok(toasts.some((text) => /is a file or a link/.test(text)), "the failure is named");
  const dialog = renderRow({ savedTo: "progress-history", lastSave: { folder: "progress-history", ok: false, at: savedAt(0), problem: "folderUnusable" }, save });
  const alerts = elements(dialog).filter((element) => element.props?.accessibilityRole === "alert").map((element) => texts(element).join(""));
  assert.ok(alerts.some((text) => /is a file or a link/.test(text)), "the error stays on the dialog");
  assert.ok(button(dialog, "Try again"), "and Try again is offered");
});
