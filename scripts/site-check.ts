// `npm run site:check` (#249): checks the Pages site in docs/ the way GitHub Pages
// serves it, under /fishbone-progress/, in headless Chrome. For every page, at 360 and
// 1280 px wide, light and dark, it checks: no sideways scroll, one h1 and headings in
// order, every image with alt text and width/height matching the real file, every
// local link, image and stylesheet answering, every #anchor existing on its page, and
// text contrast of at least 4.5:1 (3:1 for large text). It writes each view as PNG slices
// to the folder given as the first argument (a temp folder otherwise) for
// a person to look at. Off the verify path: it needs Chrome and the network (fonts).
import { createServer } from "node:http";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { sleep, withBrowser, type BrowserPage } from "../test-support/browser.ts";

export const DOCS = fileURLToPath(new URL("../docs/", import.meta.url));
export const BASE = "/fishbone-progress/";
export const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };

// Like Pages: a folder serves its index.html, and anything missing serves
// 404.html with a 404. Built here, listened to only by the run below, so a
// check can serve a throwaway docs folder on an ephemeral port (#307).
export function createSiteServer(docs = DOCS, base = BASE) {
  const root = docs.endsWith(sep) ? docs : `${docs}${sep}`;
  return createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname);
    if (!path.startsWith(base)) {
      response.statusCode = 404;
      return response.end("outside the site");
    }
    let file = normalize(join(root, path.slice(base.length)));
    if (file.endsWith("/")) file = join(file, "index.html");
    try {
      if (!file.startsWith(root)) throw new Error("outside");
      const body = await readFile(file);
      response.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
      response.end(body);
    } catch {
      response.statusCode = 404;
      response.setHeader("content-type", TYPES[".html"]);
      response.end(await readFile(join(root, "404.html")));
    }
  });
}

// Where the screenshots go: the first argument, or the caller's temp folder.
export function outputFolder(argv: string[]): string | undefined {
  return argv[2];
}

export const SLICE = 2400;

// The vertical slices one tall page is photographed in: full slices, then the
// remainder, and nothing for a page with no height.
export function slices(height: number, sliceSize = SLICE): { y: number; height: number }[] {
  const out: { y: number; height: number }[] = [];
  for (let y = 0; y < height; y += sliceSize) out.push({ y, height: Math.min(sliceSize, height - y) });
  return out;
}

// A local link that did not answer is a problem — except the missing page
// this script checks on purpose, whose any status it already answered with.
export function unexpectedLinkStatus(pathname: string, status: number, missingPath: string): boolean {
  return status !== 200 && pathname !== missingPath;
}

// Run as a script it checks the site; imported by a check it only lends its
// pure pieces (#307), as scripts/verify.mjs and server/cli.ts guard theirs.
function isMain(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

export const PAGES = [
  { name: "index", path: `${BASE}` },
  { name: "guide", path: `${BASE}guide.html` },
  { name: "404", path: `${BASE}no/such/page` },
];
const problems: string[] = [];
const fixture = fileURLToPath(new URL("./site-check-fixture.ts", import.meta.url));

async function open(page: BrowserPage, url: string) {
  const loaded = page.cdp.once("Page.loadEventFired");
  await page.cdp.send("Page.navigate", { url });
  await loaded;
  await page.evaluate("document.fonts.ready.then(() => true)");
  await sleep(1200);
}

// The page's own checks, run inside it. Returns lines describing each problem.
const IN_PAGE = String.raw`(async () => {
  const found = [];
  const root = document.documentElement;
  if (root.scrollWidth > innerWidth + 1) {
    const wide = [...document.querySelectorAll("body *")].filter((n) => n.getBoundingClientRect().right > innerWidth + 1 && !n.closest("pre, .table-wrap")).slice(0, 3).map((n) => n.tagName + "." + n.className);
    found.push("sideways scroll: " + root.scrollWidth + " > " + innerWidth + " " + wide.join(", "));
  }
  const h1 = document.querySelectorAll("h1").length;
  if (h1 !== 1) found.push(h1 + " h1 elements");
  let last = 1;
  for (const h of document.querySelectorAll("main h1, main h2, main h3, main h4, main h5, main h6")) {
    const level = Number(h.tagName[1]);
    if (level > last + 1) found.push("heading skips from h" + last + " to h" + level + ": " + h.textContent.trim().slice(0, 50));
    last = level;
  }
  for (const img of document.images) {
    if (!img.hasAttribute("alt")) found.push("image without alt: " + img.src);
    if (!img.complete) await new Promise((r) => { img.onload = img.onerror = r; img.loading = "eager"; });
    if (!img.naturalWidth) found.push("image did not load: " + img.src);
    else if (img.getAttribute("width") && (Number(img.getAttribute("width")) !== img.naturalWidth || Number(img.getAttribute("height")) !== img.naturalHeight))
      found.push("image size " + img.getAttribute("width") + "x" + img.getAttribute("height") + " but the file is " + img.naturalWidth + "x" + img.naturalHeight + ": " + img.src);
  }
  if (!document.title) found.push("no <title>");
  if (!document.querySelector("meta[name=description]")) found.push("no description");
  // Contrast: every visible element with its own text, against the first opaque background up the tree.
  const parse = (c) => {
    let m = c.match(/rgba?\(([^)]+)\)/);
    if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    m = c.match(/color\(srgb ([^)]+)\)/);
    if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1]; }
    return null;
  };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bg = (n) => {
    const stack = [];
    for (let e = n; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== "none" && !e.matches("html, body")) return null;
      const c = parse(s.backgroundColor);
      if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; }
    }
    let out = [255, 255, 255];
    for (const c of stack.reverse()) out = [0, 1, 2].map((i) => c[i] * c[3] + out[i] * (1 - c[3]));
    return out;
  };
  const seen = new Set();
  for (const n of document.querySelectorAll("body *")) {
    if (![...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
    const r = n.getBoundingClientRect();
    const s = getComputedStyle(n);
    if (!r.width || !r.height || s.visibility === "hidden" || Number(s.opacity) === 0 || n.closest("[aria-hidden=true], .skip")) continue;
    const fg = parse(s.color); const back = bg(n);
    if (!fg || !back) continue;
    const a = lum(fg.slice(0, 3).map((v, i) => v * fg[3] + back[i] * (1 - fg[3]))), b = lum(back);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    const key = s.color + "|" + back.join(",") + "|" + need;
    if (ratio < need && !seen.has(key)) { seen.add(key); found.push("contrast " + ratio.toFixed(2) + " < " + need + " for " + n.tagName + " '" + n.textContent.trim().slice(0, 40) + "' (" + s.color + " on rgb(" + back.map(Math.round) + "))"); }
  }
  return found;
})()`;

// Every local link, image and stylesheet on a page: where it points.
export const LINKS = `[...document.querySelectorAll("a[href], img[src], link[href]")].map((n) => n.href || n.src)`;

if (isMain()) {
  const server = createSiteServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const out = outputFolder(process.argv) ?? (await mkdtemp(join(tmpdir(), "fishbone-progress-site-")));
  const ran = await withBrowser({ fixture, title: "site check" }, async (page) => {
    const targets = new Set<string>();
    for (const { name, path } of PAGES) {
      for (const width of [360, 1280]) {
        for (const theme of ["light", "dark"] as const) {
          await page.setViewport(width, 900, 1);
          await page.cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
          await open(page, origin + path);
          for (const line of await page.evaluate<string[]>(IN_PAGE)) problems.push(`${name} ${width} ${theme}: ${line}`);
          // In slices: one shot of a long page at once is more than Chrome answers in time.
          const height = await page.evaluate<number>("document.documentElement.scrollHeight");
          for (const [index, slice] of slices(height).entries()) {
            const clip = { x: 0, y: slice.y, width, height: slice.height, scale: 1 };
            const shot = (await page.cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip })) as { data: string };
            await writeFile(join(out, `${name}-${width}-${theme}-${index + 1}.png`), Buffer.from(shot.data, "base64"));
          }
        }
      }
      for (const url of await page.evaluate<string[]>(LINKS)) if (url.startsWith(origin)) targets.add(url);
    }
    // Each target answers, and each #anchor exists in the page it names.
    const anchors = new Map<string, Set<string>>();
    for (const url of targets) {
      const { pathname, hash } = new URL(url);
      const response = await fetch(origin + pathname);
      // The missing page answers 404 on purpose; only its anchors are checked.
      if (unexpectedLinkStatus(pathname, response.status, PAGES[2].path)) problems.push(`link ${pathname}: ${response.status}`);
      if (hash) {
        if (!anchors.has(pathname)) {
          await open(page, origin + pathname);
          anchors.set(pathname, new Set(await page.evaluate<string[]>(`[...document.querySelectorAll("[id]")].map((n) => n.id)`)));
        }
        if (!anchors.get(pathname)!.has(decodeURIComponent(hash.slice(1)))) problems.push(`anchor ${pathname}${hash} does not exist`);
      }
    }
    console.log(`checked ${PAGES.length} pages x 2 widths x 2 themes, ${targets.size} local links`);
  });
  server.close();
  if (!ran) throw new Error("No Chrome or Chromium found; set CHROME_PATH to one");
  console.log(`screenshots in ${out}`);
  if (problems.length) {
    console.log(problems.join("\n"));
    process.exitCode = 1;
  } else console.log("no problems found");
}
