// The task dialog at phone width, in a real browser (owner's redesign): the header
// repeats the row's two lines without the source, so the owner's chat title is cut
// short with an ellipsis, the Issue button stays in view under the quote, and nothing
// scrolls sideways at 360px.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OVERALL_TIMEOUT_MS, withBrowser, type BrowserPage } from "./browser.ts";

const fixture = fileURLToPath(new URL("./browser-ticket-dialog-fixture.tsx", import.meta.url));
const CHAT_TITLE = "Gear menu and indicator dropdown, with a chat title long enough to be cut short at 360px";

type Measure = {
  pageScroll: number;
  hostOverflow: number | null;
  host: { left: number; right: number } | null;
  chat: { left: number; right: number; scrollWidth: number; clientWidth: number; overflow: string } | null;
  issue: { left: number; right: number; text: string } | null;
};

function measure(page: BrowserPage) {
  return page.evaluate<Measure>(`(() => {
    const host = document.getElementById("dialog-host");
    const header = host && host.querySelector('[data-testid="ticket-dialog-header"]');
    const links = header ? [...header.querySelectorAll("[role=link]")] : [];
    const chatLink = links.find((node) => node.getAttribute("aria-label") === "Open chat");
    // The Issue button sits in the facts row, under the quote, not in the header.
    const issueLink = host ? [...host.querySelectorAll("[role=button]")].find((node) => /^Open issue/.test(node.getAttribute("aria-label") || "")) : null;
    const leaf = (link, text) => (link ? [...link.querySelectorAll("*")].find((node) => node.children.length === 0 && node.textContent === text) : null);
    const chatText = leaf(chatLink, ${JSON.stringify(CHAT_TITLE)});
    const issueText = leaf(issueLink, "Issue #829");
    const box = (node) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    };
    return {
      pageScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      hostOverflow: host ? host.scrollWidth - host.clientWidth : null,
      host: host ? box(host) : null,
      chat: chatText ? { ...box(chatText), scrollWidth: chatText.scrollWidth, clientWidth: chatText.clientWidth, overflow: getComputedStyle(chatText).textOverflow } : null,
      issue: issueText ? { ...box(issueText), text: issueText.textContent || "" } : null,
    };
  })()`);
}

test("the task dialog fits 360px: no sideways scroll, the chat title cut short, the issue in view", { timeout: OVERALL_TIMEOUT_MS }, async (t) => {
  const ran = await withBrowser({ fixture, title: "Progress task dialog checks", signal: t.signal }, async (page) => {
    await page.waitFor(() => measure(page), (drawn) => drawn.chat !== null && drawn.issue !== null, "the dialog's header to draw", 8_000);
    await page.setViewport(360, 700);
    await page.waitFor(() => page.evaluate<number>("innerWidth"), (applied) => applied === 360, "the 360px viewport to apply", { timeout: 8_000 });
    const drawn = await page.waitFor(() => measure(page), (found) => found.host !== null && found.chat !== null && found.issue !== null, "the dialog's header to lay out at 360px", { timeout: 8_000 });
    assert.ok(drawn.host && drawn.chat && drawn.issue, "the header's chat and issue are drawn at 360px");
    assert.ok(drawn.pageScroll <= 0.5, `the page does not scroll sideways at 360px (overflow ${drawn.pageScroll}px)`);
    assert.ok((drawn.hostOverflow ?? 0) <= 0.5, `the dialog body does not overflow its box at 360px (overflow ${drawn.hostOverflow}px)`);
    const { host, chat, issue } = drawn as { host: { left: number; right: number }; chat: NonNullable<Measure["chat"]>; issue: NonNullable<Measure["issue"]> };
    assert.ok(chat.scrollWidth > chat.clientWidth, `the chat title is wider than its box, so it is cut short (${chat.scrollWidth}px in ${chat.clientWidth}px)`);
    assert.equal(chat.overflow, "ellipsis", "and the cut is an ellipsis, not a silent clip");
    assert.equal(issue.text, "Issue #829", "the Issue button keeps its number");
    assert.ok(issue.right <= host.right + 1, `the Issue button is inside the dialog at 360px (button ${issue.right.toFixed(1)}px, dialog ${host.right.toFixed(1)}px)`);
    assert.ok(issue.left >= host.left - 1, "and starts inside the dialog too");
  });
  if (!ran) return t.skip("no Chrome installed");
});
