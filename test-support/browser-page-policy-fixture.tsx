// A real browser page for the page-preview checks: the panel's own PageFrame,
// drawn exactly as a report opens, around a page that tries to reach the web or
// leave the frame. The remote base comes from `window.__remote` and the page to
// draw from `window.__page`, which the check sets after load (the fixture
// server's port is only known then). One frame at a time, so a click can be
// aimed at it.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { PageFrame, pageDocument } from "../adapter/ui.tsx";

// The production sanitizer, for the check that draws the same document twice:
// once as it is (the control, which must navigate) and once sanitized (which
// must not).
(window as unknown as { __pageDocument?: typeof pageDocument }).__pageDocument = pageDocument;

// Every way a report could try to reach the web or leave the frame: remote
// subresources, a fake head in a comment, a namespaced SVG link, a plain link, a
// script that would navigate, a refresh meta that would, and a click that would
// follow a link.
function reports(base: string): Array<{ name: string; html: string }> {
  const body = (tag: string) => `
    <link rel="stylesheet" href="${base}/remote-css-${tag}">
    <script src="${base}/remote-js-${tag}"></script>
    <img alt="" src="${base}/remote-img-${tag}">
    <script>fetch("${base}/remote-fetch-${tag}").catch(() => {});</script>`;
  return [
    { name: "plain.html", html: `<!doctype html><html><head>${body("plain")}</head><body><h1>Report</h1></body></html>` },
    {
      name: "comment-decoy.html",
      html: `<!-- <head> --><html><head>${body("comment")}</head><body><h1>Report</h1></body></html>`,
    },
    {
      name: "script-navigate.html",
      html: `<!doctype html><html><body><h1>Report</h1><script>location.href = "${base}/nav-script";</script></body></html>`,
    },
    {
      name: "meta-refresh.html",
      html: `<!doctype html><html><head><meta http-equiv="refresh" content="0; url=${base}/nav-refresh"></head><body><h1>Report</h1></body></html>`,
    },
    {
      name: "anchor-link.html",
      html: `<!doctype html><html><body><a href="${base}/nav-anchor" style="display:block;padding:120px;font-size:40px">open the report</a></body></html>`,
    },
    {
      name: "svg-xlink.html",
      html: `<!doctype html><html><body><svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="${base}/nav-svg"><rect width="100%" height="100%" fill="#eeeeee"></rect><text x="50%" y="50%" text-anchor="middle" font-size="48">open the chart</text></a></svg></body></html>`,
    },
    {
      name: "doctype-decoy.html",
      html: `\n<!-- a comment first -->\n<!doctype html><html><head>${body("doctype")}</head><body><h1>Report</h1></body></html>`,
    },
  ];
}

function App() {
  const [base, setBase] = useState<string | null>(null);
  const [name, setName] = useState("plain.html");
  useEffect(() => {
    const timer = setInterval(() => {
      const value = (window as unknown as { __remote?: unknown }).__remote;
      if (typeof value === "string" && value) {
        setBase(value);
        clearInterval(timer);
      }
    }, 20);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => {
      const pick = (window as unknown as { __page?: unknown }).__page;
      if (typeof pick === "string" && pick) setName(pick);
    }, 20);
    return () => clearInterval(timer);
  }, []);
  if (!base) return null;
  const pages = reports(base);
  const page = pages.find((candidate) => candidate.name === name) ?? pages[0]!;
  return (
    <div id="frames">
      {/* Keyed by page: switching pages gives a fresh frame, as the panel does
          for a freshly opened page. */}
      <PageFrame key={page.name} page={page} />
      {/* A control the check clicks to prove a click reaches a server: this one
          is in the top page, with nothing removed. */}
      <a id="control" href={`${base}/nav-control`}>
        control
      </a>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
