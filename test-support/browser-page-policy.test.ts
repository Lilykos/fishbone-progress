// The page preview says it blocks the web, and a sandbox alone does not: a
// sandboxed frame keeps loading images, styles and scripts over the network. A
// real browser is the only place to prove the policy travels with the document,
// so this check serves a "remote" host, draws a report that tries to reach it in
// the panel's own PageFrame, and asserts nothing arrives. A control from the top
// page proves the same URL does reach the server when no policy says otherwise.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { bound, OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-page-policy-fixture.tsx", import.meta.url));

type Frame = { title: string; sandbox: string | null; policy: string; prefix: string; hasContent: boolean; ways: { scripts: number; refresh: number; hrefs: number } };

function frames(page: BrowserPage) {
  return page.evaluate<Frame[]>(`(() => [...document.querySelectorAll("iframe")].map((node) => {
    const doc = node.getAttribute("srcdoc") || "";
    const at = doc.indexOf('<meta http-equiv="Content-Security-Policy"');
    return {
      title: node.getAttribute("title") || "",
      sandbox: node.getAttribute("sandbox"),
      policy: (/Content-Security-Policy" content="([^"]*)"/.exec(doc) || [])[1] || "",
      prefix: at < 0 ? doc : doc.slice(0, at),
      hasContent: doc.includes("<h1>Report</h1>"),
      ways: {
        scripts: (doc.match(/<script/gi) || []).length,
        refresh: (doc.match(/http-equiv="?refresh/gi) || []).length,
        hrefs: (doc.match(/\shref=/gi) || []).length,
      },
    };
  }))()`);
}

test("a report's page preview cannot reach the web from the panel's frame", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const { reached, base } = await serve(t);
  const ran = await withBrowser({ fixture, title: "Progress page policy", signal: t.signal }, async (page) => {
    await page.evaluate<void>(`window.__remote = ${JSON.stringify(base)}`);
    // Every page, one at a time: a plain report with remote subresources, a fake
    // head in a comment, a script that would navigate, a refresh meta that
    // would, a plain link, a namespaced SVG link, and a doctype behind a comment.
    for (const name of ["plain.html", "comment-decoy.html", "script-navigate.html", "meta-refresh.html", "anchor-link.html", "svg-xlink.html", "doctype-decoy.html"]) {
      await page.evaluate<void>(`window.__page = ${JSON.stringify(name)}`);
      const drawn = await page.waitFor(
        async () => (await frames(page)).find((frame) => frame.title === name),
        (value) => Boolean(value),
        `the ${name} frame`,
      );
      assert.equal(drawn!.title, name);
      assert.equal(drawn!.sandbox, "", "the frame is sandboxed with nothing: no scripts, forms, popups or navigation");
      assert.match(drawn!.policy, /^default-src 'none'/, `the document carries a policy that denies everything by default (${name})`);
      assert.match(drawn!.policy, /img-src data:/);
      assert.match(
        drawn!.prefix,
        /^(?:\uFEFF|\s|<!--[\s\S]*?-->)*(?:<!doctype[^>]*>)?(?:<html>)?(?:<head>)?$/i,
        `the policy comes before any content a report can write (${name})`,
      );
      assert.deepEqual(drawn!.ways, { scripts: 0, refresh: 0, hrefs: 0 }, `no way out of the frame survives (${name})`);
      assert.ok(drawn!.hasContent || name === "anchor-link.html" || name === "svg-xlink.html", `the report itself is what the frame draws (${name})`);
    }
    // Give the frames time to try: a stylesheet, a script, an image, a fetch.
    // The frames are sandboxed opaque origins, so the parent cannot read a
    // load state inside them; the observable end-state for this negative
    // check is the network staying silent for a full load window, and the
    // elapsed window itself is the chance a broken policy would use.
    const loadWindowStart = Date.now();
    await page.waitFor(
      () => reached.slice(),
      (seen) => seen.length === 0 && Date.now() - loadWindowStart >= bound(1_500),
      "a full load window with nothing reaching the network",
      { timeout: bound(8_000) },
    );
    assert.deepEqual(await reached.slice(), [], "nothing left any frame for the network");
  });
  if (!ran) t.skip("no Chrome or Chromium installed");
});

test("a click on a report's SVG link follows it raw and does nothing sanitized", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const { reached, base } = await serve(t);
  // The link Luna's check followed: an SVG `a` with a namespaced `xlink:href`,
  // filled across the frame. The raw page is drawn once unsandboxed, so the check
  // can measure exactly where the link's text is; the sanitized page is then
  // drawn at the same size and clicked at the same point.
  const page = `<body style="margin:0"><svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="${base}/nav-raw"><rect width="100%" height="100%" fill="#eeeeee"></rect><text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" font-size="64" font-weight="bold">OPEN</text></a></svg></body>`;
  const ran = await withBrowser({ fixture, title: "Progress page clicks", signal: t.signal }, async (browser) => {
    await browser.evaluate<void>(`window.__remote = ${JSON.stringify(base)}`);
    await browser.waitFor(() => browser.evaluate<boolean>('Boolean(document.getElementById("frames"))'), Boolean, "the fixture to mount");
    // A stage of our own: React's tree is detached, so nothing re-renders over it.
    await browser.evaluate<void>(`document.getElementById("root").remove()`);
    const stage = async (html: string, sandbox: string | null) => {
      await browser.evaluate<void>(`(() => {
        const old = document.getElementById("stage");
        if (old) old.remove();
        const frame = document.createElement("iframe");
        frame.id = "stage";
        if (${JSON.stringify(sandbox)} !== null) frame.setAttribute("sandbox", ${JSON.stringify(sandbox)});
        frame.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;border:0;background:#fff";
        frame.srcdoc = ${JSON.stringify(html)};
        document.body.append(frame);
      })()`);
      // The unsandboxed (control) frame's page can be read, so wait for its
      // text; a sandboxed frame is opaque, and its full-viewport box is all
      // the parent can observe — enough, since the sanitizer removed the
      // link whether or not its page has painted yet.
      await browser.waitFor(
        () =>
          browser.evaluate<boolean>(
            `(() => { const frame = document.getElementById("stage"); if (!frame) return false; const box = frame.getBoundingClientRect(); if (box.width < 100 || box.height < 100) return false; const doc = frame.contentDocument; return doc === null || Boolean(doc.querySelector("text")); })()`,
          ),
        Boolean,
        "the staged frame to load its page",
        { timeout: bound(8_000) },
      );
    };
    // The control: the raw page, unsandboxed so its text can be measured, and
    // clicked on the glyphs of its link.
    await stage(page, null);
    const at = await browser.evaluate<{ x: number; y: number } | null>(`(() => {
      const frame = document.getElementById("stage");
      const text = frame.contentDocument && frame.contentDocument.querySelector("text");
      if (!text) return null;
      const glyphs = text.getBoundingClientRect();
      return { x: glyphs.left + glyphs.width / 2, y: glyphs.top + glyphs.height / 2 };
    })()`);
    assert.ok(at, "the raw page's link text can be measured");
    await browser.click(at!.x, at!.y);
    await browser.waitFor(() => reached.slice(), (seen) => seen.includes("/nav-raw"), "the raw page's click to reach the server", { timeout: bound(8_000) });
    assert.deepEqual(await reached.slice(), ["/nav-raw"], "a click on the raw page follows its link");
    // The same page as the panel draws it, at the same size, clicked in the same
    // place: the sanitizer removed the link, so nothing happens.
    const clean = await browser.evaluate<string>(`window.__pageDocument(${JSON.stringify(page)})`);
    assert.doesNotMatch(clean, /href/i, "no link target survives the sanitizer");
    assert.match(clean, /<text/, "the report's own glyphs stay");
    await stage(clean, "");
    await browser.click(at!.x, at!.y);
    // Negative: the click either follows a link in the render it schedules or
    // never does, so two painted frames after it are the observable end-state.
    await browser.waitFor(
      () => browser.evaluate<boolean>(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`),
      Boolean,
      "the sanitized click to come to nothing",
      { timeout: bound(8_000) },
    );
    assert.deepEqual(await reached.slice(), ["/nav-raw"], "the sanitized page has nothing to follow");
  });
  if (!ran) t.skip("no Chrome or Chromium installed");
});

// The local host the reports try to reach, and a way to know a request arrived.
async function serve(t: test.TestContext) {
  const reached: string[] = [];
  const remote = createServer((request, response) => {
    reached.push(request.url ?? "");
    response.setHeader("content-type", "application/octet-stream");
    response.end("x");
  });
  await new Promise<void>((resolve) => remote.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => new Promise<void>((resolve) => remote.close(() => resolve())));
  const base = `http://127.0.0.1:${(remote.address() as AddressInfo).port}`;
  return { reached, base };
}
