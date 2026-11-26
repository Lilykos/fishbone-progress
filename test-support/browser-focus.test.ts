// Browser-only focus checks: jsdom moves focus when a test calls focus(), but it has
// no sequential Tab navigation and no `inert` focus blocking. Run the adapter's real
// Modal in headless Chrome/Chromium, where those browser behaviors exist. The page is
// a local fixture on 127.0.0.1; no Orca window or network is touched.
//
// A Chrome that starts but stalls must fail the check instead of hanging the suite:
// every step waits with a timeout, the test itself is bounded, and `t.after` still
// kills Chrome, closes the fixture server and removes the temporary profile.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const fixture = fileURLToPath(new URL("./browser-focus-fixture.tsx", import.meta.url));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The whole test is bounded; the per-step waits below are bounded too. The fake
// Chrome checks in browser-focus-timeout.test.ts lower the overall timeout.
const OVERALL_TIMEOUT_MS = Number(process.env.ORCA_BROWSER_TIMEOUT_MS ?? "") || 60_000;
const bound = (ms: number) => Math.min(ms, OVERALL_TIMEOUT_MS);
const PORT_TIMEOUT_MS = bound(10_000);
const CONNECT_TIMEOUT_MS = bound(10_000);
const SEND_TIMEOUT_MS = bound(5_000);
const LOAD_TIMEOUT_MS = bound(10_000);

type Active = { id: string; label: string | null; text: string; inTopDialog: boolean; dialogs: number };

type Socket = {
  addEventListener(type: string, handler: (event: { data?: unknown }) => void): void;
  send(data: string): void;
  close(): void;
};

type CdpMessage = { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message?: string } };

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolveWork, rejectWork) => {
    const timer = setTimeout(() => rejectWork(new Error(`Timed out after ${ms}ms waiting for ${label}`)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolveWork(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        rejectWork(error);
      },
    );
  });
}

class Devtools {
  readonly socket: Socket;
  private nextId = 1;
  private pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private listeners = new Map<string, Array<(params: unknown) => void>>();

  constructor(socket: Socket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data ?? "{}")) as CdpMessage;
      if (message.id && this.pending.has(message.id)) {
        const waiting = this.pending.get(message.id)!;
        this.pending.delete(message.id);
        clearTimeout(waiting.timer);
        if (message.error) waiting.reject(new Error(message.error.message ?? "DevTools error"));
        else waiting.resolve(message.result);
      } else if (message.method) {
        for (const listener of this.listeners.get(message.method) ?? []) listener(message.params);
      }
    });
  }

  static async connect(url: string): Promise<Devtools> {
    const WebSocket = (globalThis as unknown as { WebSocket?: new (url: string) => Socket }).WebSocket;
    assert.ok(WebSocket, "Node's built-in WebSocket is needed for the browser checks");
    const socket = new WebSocket(url);
    const opened = new Promise<void>((resolveSocket, rejectSocket) => {
      socket.addEventListener("open", () => resolveSocket());
      socket.addEventListener("error", () => rejectSocket(new Error(`Could not connect to ${url}`)));
    });
    try {
      await withTimeout(opened, CONNECT_TIMEOUT_MS, "Chrome's DevTools WebSocket");
    } catch (error) {
      socket.close();
      throw error;
    }
    return new Devtools(socket);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolveSend, rejectSend) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectSend(new Error(`Timed out after ${SEND_TIMEOUT_MS}ms waiting for Chrome to answer ${method}`));
      }, SEND_TIMEOUT_MS);
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend, timer });
      try {
        this.socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        rejectSend(error as Error);
      }
    });
  }

  once(method: string): Promise<unknown> {
    const listened = new Promise<unknown>((resolveOnce) => {
      const handler = (params: unknown) => {
        this.listeners.set(method, (this.listeners.get(method) ?? []).filter((item) => item !== handler));
        resolveOnce(params);
      };
      this.listeners.set(method, [...(this.listeners.get(method) ?? []), handler]);
    });
    return withTimeout(listened, LOAD_TIMEOUT_MS, method);
  }

  close() {
    for (const waiting of this.pending.values()) clearTimeout(waiting.timer);
    this.pending.clear();
    this.socket.close();
  }
}

async function findChrome(): Promise<string | null> {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

async function fetchJson(url: string, label: string): Promise<unknown> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS) });
    return await response.json();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Chrome did not answer ${label} within ${CONNECT_TIMEOUT_MS}ms: ${reason}`);
  }
}

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, label: string, timeout = bound(8_000)): Promise<T> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await read();
    if (done(value)) return value;
    await sleep(50);
  }
  throw new Error(`Timed out after ${timeout}ms waiting for ${label}`);
}

test("real Tab, Shift+Tab, inert, Escape and focus restore work in a headless browser", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const chromePath = await findChrome();
  if (!chromePath) {
    t.skip("Chrome/Chromium is not installed; browser focus checks were skipped (Windows/Linux manual coverage stays #18).");
    return;
  }

  const work = await mkdtemp(join(tmpdir(), "orca-progress-browser-"));
  const profile = join(work, "profile");
  let chrome: ReturnType<typeof spawn> | undefined;
  let cdp: Devtools | undefined;
  const server = createServer(async (request, response) => {
    response.setHeader("cache-control", "no-store");
    if (request.url === "/" || request.url === "/index.html") {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(`<!doctype html><html><head><meta charset="utf-8"><title>Progress focus checks</title></head>
        <body><button id="background">Background action</button><div id="root"></div>
        <script type="module" src="/fixture.js"></script></body></html>`);
    } else if (request.url === "/fixture.js") {
      response.setHeader("content-type", "text/javascript; charset=utf-8");
      response.end(await readFile(join(work, "fixture.js")));
    } else {
      response.statusCode = 404;
      response.end("not found");
    }
  });

  t.after(async () => {
    cdp?.close();
    if (chrome && chrome.exitCode === null) chrome.kill("SIGKILL");
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });
  // The test timeout/cancellation also kills Chrome, before the after hook runs.
  t.signal.addEventListener("abort", () => {
    if (chrome && chrome.exitCode === null) chrome.kill("SIGKILL");
  });

  await build({
    entryPoints: [fixture],
    bundle: true,
    outfile: join(work, "fixture.js"),
    platform: "browser",
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    jsxImportSource: "react",
    alias: { "react-native": "react-native-web" },
    define: { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "globalThis" },
    logLevel: "silent",
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;

  chrome = spawn(chromePath, [
    "--headless=new",
    "--disable-gpu",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--metrics-recording-only",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: "ignore" });

  // Fail fast on a spawn error or a Chrome that exits before it opens its port.
  const chromeFailed = new Promise<never>((_, rejectChrome) => {
    chrome!.once("error", (error) => rejectChrome(new Error(`Chrome could not start: ${error.message}`)));
    chrome!.once("exit", (code, signal) => rejectChrome(new Error(`Chrome exited (code ${code}, signal ${signal}) before opening its DevTools port`)));
  });

  const activePort = join(profile, "DevToolsActivePort");
  const started = await Promise.race([
    waitFor(
      async () => (existsSync(activePort) ? (await readFile(activePort, "utf8")).trim().split("\n") : null),
      (value) => Boolean(value?.[0]),
      "Chrome's DevTools port",
      PORT_TIMEOUT_MS,
    ),
    chromeFailed,
  ]);
  const browserPort = started![0];
  const targets = (await fetchJson(`http://127.0.0.1:${browserPort}/json/list`, "/json/list")) as Array<{ type: string; webSocketDebuggerUrl: string }>;
  const page = targets.find((target) => target.type === "page");
  assert.ok(page, "Chrome exposes one page target");

  cdp = await Devtools.connect(page.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  const loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  await loaded;

  const evaluate = async <T>(expression: string): Promise<T> => {
    const result = (await cdp!.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as {
      result?: { value?: T };
      exceptionDetails?: { text?: string };
    };
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? "DevTools evaluation failed");
    return result.result?.value as T;
  };
  const focused = () =>
    evaluate<Active>(`(() => {
      const active = document.activeElement;
      const dialogs = [...document.querySelectorAll('[role="dialog"]')];
      const top = dialogs.at(-1) ?? null;
      return {
        id: active && active.id || "",
        label: active && active.getAttribute ? active.getAttribute("aria-label") : null,
        text: active && active.textContent || "",
        inTopDialog: Boolean(top && active && top.contains(active)),
        dialogs: dialogs.length,
      };
    })()`);
  const press = async (key: "Tab" | "Escape", shift = false) => {
    const params = { key, code: key, windowsVirtualKeyCode: key === "Tab" ? 9 : 27, nativeVirtualKeyCode: key === "Tab" ? 9 : 27, modifiers: shift ? 8 : 0 };
    await cdp!.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...params });
    await cdp!.send("Input.dispatchKeyEvent", { type: "keyUp", ...params });
  };
  // Wait for the browser (or the handler) to settle focus instead of sleeping.
  const focusedWhen = (done: (active: Active) => boolean, label: string) => waitFor(focused, done, label, bound(2_000));

  await waitFor(() => evaluate<boolean>('Boolean(document.getElementById("opener"))'), Boolean, "the fixture to mount");

  // Opening with a real click moves focus to the dialog and makes the page behind inert.
  await evaluate('document.getElementById("opener").focus(); document.getElementById("opener").click(); true');
  await waitFor(async () => (await focused()).dialogs, (count) => count === 1, "the outer dialog");
  let current = await focusedWhen((active) => active.label === "Close", "the dialog's first control to take focus");
  assert.equal(current.label, "Close", "the dialog's first control takes focus");
  assert.equal(await evaluate('document.querySelector(\'[role="dialog"]\').getAttribute("aria-modal")'), "true");
  assert.equal(await evaluate('document.getElementById("root").hasAttribute("inert")'), true, "the page behind is inert");
  assert.equal(await evaluate('document.getElementById("root").getAttribute("aria-hidden")'), "true");
  assert.notEqual(await evaluate('document.getElementById("background").focus(); document.activeElement.id'), "background", "inert blocks focus");

  // Real Tab navigation wraps instead of leaving the top layer.
  await evaluate('document.getElementById("outer-last").focus(); true');
  await press("Tab");
  current = await focusedWhen((active) => active.label === "Close", "Tab from the last control to wrap to the first");
  assert.equal(current.label, "Close", "Tab from the last control wraps to the first");
  await press("Tab");
  current = await focusedWhen((active) => active.id === "outer-first", "Tab to move forward inside the dialog");
  assert.equal(current.id, "outer-first", "Tab then moves forward inside the dialog");
  await evaluate('document.querySelector(\'[aria-label="Close"]\').focus(); true');
  await press("Tab", true);
  current = await focusedWhen((active) => active.id === "outer-last", "Shift+Tab from the first control to wrap to the last");
  assert.equal(current.id, "outer-last", "Shift+Tab from the first control wraps to the last");
  for (let step = 0; step < 5; step++) {
    await press("Tab");
    current = await focusedWhen((active) => active.inTopDialog, `Tab ${step + 1} to stay inside the dialog`);
    assert.equal(current.inTopDialog, true, `Tab ${step + 1} stays inside the dialog`);
  }

  // Escape closes the only layer and returns focus to the opener.
  await press("Escape");
  await waitFor(async () => (await focused()).dialogs, (count) => count === 0, "the outer dialog to close");
  current = await focusedWhen((active) => active.id === "opener", "focus to return to the opener");
  assert.equal(current.id, "opener", "focus returns to the opener");

  // Nested layers: Escape closes only the top one, then the remaining one.
  await evaluate('document.getElementById("opener").click(); true');
  await waitFor(async () => (await focused()).dialogs, (count) => count === 1, "the outer dialog again");
  await evaluate('document.getElementById("outer-last").focus(); document.getElementById("outer-last").click(); true');
  await waitFor(async () => (await focused()).dialogs, (count) => count === 2, "the inner dialog");
  assert.equal((await focusedWhen((active) => active.inTopDialog, "focus to move into the inner dialog")).inTopDialog, true, "focus moves into the inner dialog");
  await press("Escape");
  await waitFor(async () => (await focused()).dialogs, (count) => count === 1, "only the inner dialog to close");
  current = await focusedWhen((active) => active.id === "outer-last", "focus to return to the inner dialog's opener");
  assert.equal(current.id, "outer-last", "focus returns to the inner dialog's opener");
  await press("Escape");
  await waitFor(async () => (await focused()).dialogs, (count) => count === 0, "the outer dialog to close too");
  current = await focusedWhen((active) => active.id === "opener", "focus to return to the page opener");
  assert.equal(current.id, "opener", "focus returns to the page opener");
});
