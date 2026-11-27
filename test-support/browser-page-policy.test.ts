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
  const reached: string[] = [];
  const remote = createServer((request, response) => {
    reached.push(request.url ?? "");
    response.setHeader("content-type", "application/octet-stream");
    response.end("x");
  });
  await new Promise<void>((resolve) => remote.listen(0, "127.0.0.1", () => resolve()));
  t.after(() => new Promise<void>((resolve) => remote.close(() => resolve())));
  const base = `http://127.0.0.1:${(remote.address() as AddressInfo).port}`;

  const ran = await withBrowser({ fixture, title: "Progress page policy", signal: t.signal }, async (page) => {
    await page.evaluate<void>(`window.__remote = ${JSON.stringify(base)}`);
    const drawn = await page.waitFor(() => frames(page), (value) => value.length === 6, "the reports' frames");
    // A plain page, a fake head in a comment, a script that would navigate, a
    // refresh meta that would, a click that would follow a link, and a doctype
    // behind a leading comment.
    assert.deepEqual(drawn.map((frame) => frame.title), [
      "plain.html",
      "comment-decoy.html",
      "script-navigate.html",
      "meta-refresh.html",
      "link-target.html",
      "doctype-decoy.html",
    ]);
    for (const frame of drawn) {
      assert.equal(frame.sandbox, "", "the frame is sandboxed with nothing: no scripts, forms, popups or navigation");
      assert.match(frame.policy, /^default-src 'none'/, `the document carries a policy that denies everything by default (${frame.title})`);
      assert.match(frame.policy, /img-src data:/);
      // Before any content, and after nothing but the parser's own <html><head>.
      assert.match(
        frame.prefix,
        /^(?:\uFEFF|\s|<!--[\s\S]*?-->)*(?:<!doctype[^>]*>)?(?:<html>)?(?:<head>)?$/i,
        `the policy comes before any content a report can write (${frame.title})`,
      );
      assert.deepEqual(frame.ways, { scripts: 0, refresh: 0, hrefs: 0 }, `no way out of the frame survives (${frame.title})`);
      assert.ok(frame.hasContent, "the report itself is what the frame draws");
    }
    // Give the frame time to try: a stylesheet, a script, an image and a fetch.
    await new Promise((resolve) => setTimeout(resolve, bound(1_500)));
    assert.deepEqual(reached, [], "nothing left the frame for the network");
    // The control: the same server answers the top page, so the check itself works.
    await page.evaluate<void>(`(() => { const image = new Image(); image.src = ${JSON.stringify(`${base}/control.png`)}; })()`);
    const seen = await page.waitFor<string[]>(async () => reached.slice(), (urls) => urls.includes("/control.png"), "the control request to arrive");
    assert.deepEqual(seen, ["/control.png"], "a page without the policy does reach the server");
  });
  if (!ran) t.skip("no Chrome or Chromium installed");
});
