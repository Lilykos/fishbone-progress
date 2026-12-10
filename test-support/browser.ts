// The shared headless Chrome harness for the panel's browser checks (#60, #59).
// A fixture is bundled with esbuild, served from 127.0.0.1 and driven over the
// DevTools protocol. No Orca window, network or global install is touched.
//
// A Chrome that starts but stalls must fail the check instead of hanging the
// suite: every step waits with a timeout, the test itself is bounded, and the
// teardown still kills Chrome, closes the fixture server and removes the profile.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { build } from "esbuild";
import { removeFolder, tempFolder, trackChild } from "./cleanup.ts";
import { WAIT_TIMEOUT_MS, waitFor as waitForState, type WaitOptions } from "./wait.ts";

export const OVERALL_TIMEOUT_MS = Number(process.env.ORCA_BROWSER_TIMEOUT_MS ?? "") || 60_000;
export const bound = (ms: number) => Math.min(ms, OVERALL_TIMEOUT_MS);
// One launch's budget for Chrome to open its DevTools port. Measured on a loaded
// machine a cold start can pass 10s, so this is generous and the launch is retried once.
const PORT_TIMEOUT_MS = bound(25_000);
const CONNECT_TIMEOUT_MS = bound(10_000);
const SEND_TIMEOUT_MS = bound(5_000);
const LOAD_TIMEOUT_MS = bound(10_000);

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The virtual key codes Chrome needs for the keys the checks press.
const KEY_CODES: Record<string, number> = { Tab: 9, Escape: 27, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };

type Socket = {
  addEventListener(type: string, handler: (event: { data?: unknown }) => void): void;
  send(data: string): void;
  close(): void;
};

type CdpMessage = { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message?: string } };

export function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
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

export class Devtools {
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
    if (!WebSocket) throw new Error("Node's built-in WebSocket is needed for the browser checks");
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

export async function findChrome(): Promise<string | null> {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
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

// There is no `waitFor` of this harness's own any more (#305): the one
// implementation is test-support/wait.ts's, with its 20s default, 25ms step and
// last-value failure. `BrowserPage.waitFor` below is a thin adapter over it that
// only caps the timeout at this suite's overall budget, so a check bounded by
// ORCA_BROWSER_TIMEOUT_MS still fails inside its test timeout.

export type BrowserPage = {
  cdp: Devtools;
  evaluate<T>(expression: string): Promise<T>;
  press(key: string, shift?: boolean): Promise<void>;
  /** A real left click at CSS coordinates, as a person would make it. */
  click(x: number, y: number): Promise<void>;
  /** Dispatches a real wheel event at CSS coordinates, as a trackpad or mouse would. */
  wheel(x: number, y: number, deltaX: number, deltaY: number): Promise<void>;
  /** The one wait (test-support/wait.ts), with its timeout capped at the suite's overall budget. A bare number is `{ timeout }` shorthand. */
  waitFor<T>(read: () => Promise<T> | T, done: (value: T) => boolean, label: string, options?: WaitOptions | number): Promise<T>;
  /** Layout size in CSS pixels; with a 2x factor this is what 200% zoom looks like. */
  setViewport(width: number, height: number, deviceScaleFactor?: number): Promise<void>;
  emulateReducedMotion(reduce: boolean): Promise<void>;
  reload(): Promise<void>;
};

export type BrowserOptions = {
  /** Absolute path to the .tsx fixture that mounts the app into #root. */
  fixture: string;
  title: string;
  /** Body markup; a #root div by default. */
  body?: string;
  signal?: AbortSignal;
  /** Leave fixed for a page whose content is already sized by CSS. */
  width?: number;
  height?: number;
};

type Launch = { chrome: ChildProcess; port: string };

// Starts Chrome and waits for it to open its DevTools port. A loaded machine can
// take longer than one budget to start Chrome, so a launch that never opens its
// port is relaunched once, into a fresh profile (a port file left by the stalled
// attempt must not be read as the new one's). Both failures are reported, so a
// Chrome that is really broken still fails the check with the reason.
async function launchChrome(chromePath: string, work: string): Promise<Launch> {
  try {
    return await launchOnce(chromePath, join(work, "profile-1"));
  } catch (first) {
    try {
      return await launchOnce(chromePath, join(work, "profile-2"));
    } catch (second) {
      const firstReason = first instanceof Error ? first.message : String(first);
      const secondReason = second instanceof Error ? second.message : String(second);
      throw new Error(`${secondReason} (the first launch failed too: ${firstReason})`);
    }
  }
}

// The flags every headless launch gets. The keychain flags keep Chrome away from the
// owner's login keychain: without them macOS shows "Chrome Safe Storage" prompts (#266).
export function chromeLaunchArgs(profile: string): string[] {
  return [
    "--headless=new",
    "--disable-gpu",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--metrics-recording-only",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--use-mock-keychain",
    "--password-store=basic",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "about:blank",
  ];
}

async function launchOnce(chromePath: string, profile: string): Promise<Launch> {
  const chrome = spawn(chromePath, chromeLaunchArgs(profile), { stdio: "ignore" });
  // Registered before the wait: a check cancelled at its timeout runs no teardown.
  trackChild(chrome);

  // Fail fast on a spawn error or a Chrome that exits before it opens its port.
  const chromeFailed = new Promise<never>((_, rejectChrome) => {
    chrome.once("error", (error) => rejectChrome(new Error(`Chrome could not start: ${error.message}`)));
    chrome.once("exit", (code, signal) => rejectChrome(new Error(`Chrome exited (code ${code}, signal ${signal}) before opening its DevTools port`)));
  });

  const activePort = join(profile, "DevToolsActivePort");
  try {
    const started = await Promise.race([
      waitForState(
        async () => (existsSync(activePort) ? (await readFile(activePort, "utf8")).trim().split("\n") : null),
        (value) => Boolean(value?.[0]),
        "Chrome's DevTools port",
        { timeout: PORT_TIMEOUT_MS },
      ),
      chromeFailed,
    ]);
    return { chrome, port: started![0]! };
  } catch (error) {
    if (chrome.exitCode === null) chrome.kill("SIGKILL");
    throw error;
  }
}

/** Runs `run` against a real headless Chrome; false when no Chrome is installed. */
export async function withBrowser(options: BrowserOptions, run: (page: BrowserPage) => Promise<void>): Promise<boolean> {
  const chromePath = await findChrome();
  if (!chromePath) return false;

  const work = await tempFolder("fishbone-progress-browser-");
  let chrome: ReturnType<typeof spawn> | undefined;
  let cdp: Devtools | undefined;
  const server = createServer(async (request, response) => {
    response.setHeader("cache-control", "no-store");
    if (request.url === "/" || request.url === "/index.html") {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(`<!doctype html><html><head><meta charset="utf-8"><title>${options.title}</title></head>
        <body>${options.body ?? '<div id="root"></div>'}<script type="module" src="/fixture.js"></script></body></html>`);
    } else if (request.url === "/fixture.js") {
      response.setHeader("content-type", "text/javascript; charset=utf-8");
      response.end(await readFile(join(work, "fixture.js")));
    } else {
      response.statusCode = 404;
      response.end("not found");
    }
  });

  try {
    await build({
      entryPoints: [options.fixture],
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

    const launched = await launchChrome(chromePath, work);
    chrome = launched.chrome;
    const browserPort = launched.port;
    const targets = (await fetchJson(`http://127.0.0.1:${browserPort}/json/list`, "/json/list")) as Array<{ type: string; webSocketDebuggerUrl: string }>;
    const page = targets.find((target) => target.type === "page");
    if (!page) throw new Error("Chrome exposes a page target");

    cdp = await Devtools.connect(page.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    if (options.width && options.height) await cdp.send("Emulation.setDeviceMetricsOverride", { width: options.width, height: options.height, deviceScaleFactor: 1, mobile: false });
    const navigate = async () => {
      const loaded = cdp!.once("Page.loadEventFired");
      await cdp!.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
      await loaded;
    };
    await navigate();

    const evaluate = async <T>(expression: string): Promise<T> => {
      const result = (await cdp!.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as {
        result?: { value?: T };
        exceptionDetails?: { text?: string };
      };
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? "DevTools evaluation failed");
      return result.result?.value as T;
    };
    const press = async (key: string, shift = false) => {
      const code = KEY_CODES[key] ?? 0;
      const params = { key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
      await cdp!.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...params });
      await cdp!.send("Input.dispatchKeyEvent", { type: "keyUp", ...params });
    };
    const click = async (x: number, y: number) => {
      await cdp!.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
      await cdp!.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    };
    const browser: BrowserPage = {
      cdp,
      evaluate,
      press,
      click,
      async wheel(x, y, deltaX, deltaY) {
        await cdp!.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX, deltaY, pointerType: "mouse" });
      },
      waitFor(read, done, label, options) {
        const opts = typeof options === "number" ? { timeout: options } : (options ?? {});
        return waitForState(read, done, label, { ...opts, timeout: bound(opts.timeout ?? WAIT_TIMEOUT_MS) });
      },
      async setViewport(width, height, deviceScaleFactor = 1) {
        await cdp!.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false });
      },
      async emulateReducedMotion(reduce) {
        await cdp!.send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }],
        });
      },
      reload: navigate,
    };
    if (options.signal) options.signal.addEventListener("abort", () => chrome?.exitCode === null && chrome.kill("SIGKILL"));
    await run(browser);
    return true;
  } finally {
    cdp?.close();
    if (chrome && chrome.exitCode === null) chrome.kill("SIGKILL");
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await removeFolder(work);
  }
}
