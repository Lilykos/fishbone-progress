// #307: the site-check driver's pure pieces and its Pages-style server. The
// per-page browser checks (contrast, headings, sideways scroll) run inside
// headless Chrome via `npm run site:check` and stay browser territory;
// importing the driver here must start no server and no browser.
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { request } from "node:http";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createSiteServer, LINKS, outputFolder, PAGES, slices, SLICE, unexpectedLinkStatus } from "./site-check.ts";

test("slices cuts a page height into full slices and a remainder, and nothing past its end", () => {
  assert.equal(SLICE, 2400);
  assert.deepEqual(slices(0), []);
  assert.deepEqual(slices(1), [{ y: 0, height: 1 }]);
  assert.deepEqual(slices(2400), [{ y: 0, height: 2400 }], "an exact multiple gets no empty trailing slice");
  assert.deepEqual(slices(2401), [
    { y: 0, height: 2400 },
    { y: 2400, height: 1 },
  ]);
  assert.deepEqual(slices(5000), [
    { y: 0, height: 2400 },
    { y: 2400, height: 2400 },
    { y: 4800, height: 200 },
  ]);
  assert.deepEqual(slices(250, 100), [
    { y: 0, height: 100 },
    { y: 100, height: 100 },
    { y: 200, height: 50 },
  ]);
});

test("outputFolder takes the first argument as the screenshots folder", () => {
  assert.equal(outputFolder(["node", "scripts/site-check.ts"]), undefined, "no argument: the caller makes a temp folder");
  assert.equal(outputFolder(["node", "scripts/site-check.ts", "/tmp/shots"]), "/tmp/shots");
  assert.equal(outputFolder(["node", "scripts/site-check.ts", "/tmp/shots", "ignored"]), "/tmp/shots", "later arguments are not folders");
});

test("unexpectedLinkStatus excuses only the missing page this script checks on purpose", () => {
  const missing = PAGES[2]!.path;
  assert.equal(missing, "/fishbone-progress/no/such/page");
  assert.equal(PAGES.length, 3);
  assert.equal(unexpectedLinkStatus("/fishbone-progress/guide.html", 200, missing), false);
  assert.equal(unexpectedLinkStatus(missing, 404, missing), false, "its 404 is the point of checking it");
  assert.equal(unexpectedLinkStatus("/fishbone-progress/guide.html", 404, missing), true);
  assert.equal(unexpectedLinkStatus("/fishbone-progress/guide.html", 500, missing), true);
});

test("LINKS includes videos and posters even before playback", () => {
  const url = "https://example.org/fishbone-progress/";
  const dom = new JSDOM(`
    <link rel="stylesheet" href="style.css"><a href="#demo">Watch</a><img src="panel.webp">
    <video preload="none" src="demo.mp4" poster="cover.webp"></video>
  `, { url, runScripts: "outside-only" });
  const links = dom.window.eval(LINKS);
  assert.ok(Array.isArray(links));
  assert.deepEqual([...links], ["style.css", "#demo", "panel.webp", "demo.mp4", "cover.webp"].map((path) => url + path));
});

async function site(t: TestContext) {
  const parent = await realpath(await mkdtemp(join(tmpdir(), "fishbone-progress-site-docs-")));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const docs = join(parent, "docs");
  await mkdir(join(docs, "sub"), { recursive: true });
  await writeFile(join(docs, "index.html"), "<h1>Home</h1>\n");
  await writeFile(join(docs, "guide.html"), "<h1>Guide</h1>\n");
  await writeFile(join(docs, "404.html"), "<h1>Lost</h1>\n");
  await writeFile(join(docs, "style.css"), "body { color: black; }\n");
  await writeFile(join(docs, "data.bin"), Buffer.from([0, 1, 2, 3]));
  await writeFile(join(docs, "sub", "index.html"), "<h1>Sub</h1>\n");
  // A secret beside the docs folder, where a traversal must never reach.
  await writeFile(join(parent, "secret.txt"), "do not serve\n");
  const server = createSiteServer(docs);
  t.after(() => server.close());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = async (path: string) => {
    const response = await fetch(origin + path);
    return { status: response.status, type: response.headers.get("content-type"), body: await response.text() };
  };
  // A raw request, so the path reaches the server exactly as written.
  const raw = (path: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      request({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, path }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
      }).on("error", reject).end();
    });
  return { docs, get, raw };
}

test("the site server serves Pages-style: a folder is its index, a file is itself, types by extension", async (t) => {
  const { get } = await site(t);
  assert.deepEqual(await get("/fishbone-progress/"), { status: 200, type: "text/html; charset=utf-8", body: "<h1>Home</h1>\n" });
  assert.deepEqual(await get("/fishbone-progress/guide.html"), { status: 200, type: "text/html; charset=utf-8", body: "<h1>Guide</h1>\n" });
  assert.deepEqual(await get("/fishbone-progress/sub/"), { status: 200, type: "text/html; charset=utf-8", body: "<h1>Sub</h1>\n" }, "a folder serves its index.html");
  assert.deepEqual(await get("/fishbone-progress/sub"), { status: 200, type: "text/html; charset=utf-8", body: "<h1>Sub</h1>\n" }, "a slashless folder serves its index.html");
  assert.deepEqual(await get("/fishbone-progress/guide.html?from=check"), {
    status: 200,
    type: "text/html; charset=utf-8",
    body: "<h1>Guide</h1>\n",
  }, "a query string is not part of the file path");
  const css = await get("/fishbone-progress/style.css");
  assert.equal(css.status, 200);
  assert.equal(css.type, "text/css");
  const bin = await get("/fishbone-progress/data.bin");
  assert.equal(bin.status, 200);
  assert.equal(bin.type, "application/octet-stream", "an unlisted extension is served as bytes, as before");
});

test("the site server answers 404 with the 404 page inside the site, and plainly outside it", async (t) => {
  const { get } = await site(t);
  assert.deepEqual(await get("/fishbone-progress/no/such/page"), { status: 404, type: "text/html; charset=utf-8", body: "<h1>Lost</h1>\n" });
  assert.deepEqual(await get("/fishbone-progress/missing.css"), { status: 404, type: "text/html; charset=utf-8", body: "<h1>Lost</h1>\n" });
  assert.deepEqual(await get("/elsewhere/"), { status: 404, type: null, body: "outside the site" });
  assert.deepEqual(await get("/fishbone-progress"), { status: 404, type: null, body: "outside the site" }, "the bare base, without its slash, is outside the site's own prefix");
});

test("the site server never serves a file that escapes the docs folder", async (t) => {
  const { raw } = await site(t);
  // An encoded dot segment is collapsed by the URL parser before the handler
  // runs, so those paths never even enter the site prefix; an encoded slash
  // survives to the handler, whose containment check refuses it. Either way
  // the secret beside docs is not served.
  for (const path of ["/fishbone-progress/%2e%2e/secret.txt", "/fishbone-progress/sub/%2e%2e/%2e%2e/secret.txt"]) {
    const { status, body } = await raw(path);
    assert.equal(status, 404, path);
    assert.equal(body, "outside the site", path);
  }
  const escaped = await raw("/fishbone-progress/..%2fsecret.txt");
  assert.equal(escaped.status, 404);
  assert.equal(escaped.body, "<h1>Lost</h1>\n", "a traversal the handler itself refuses answers with the 404 page");
});
