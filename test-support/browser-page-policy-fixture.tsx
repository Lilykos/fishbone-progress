// A real browser page for the page-preview checks: the panel's own PageFrame,
// drawn exactly as a report opens, around a page that tries to reach the web.
// The remote base comes from `window.__remote`, which the check sets after load
// (the fixture server's port is only known then).
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { PageFrame } from "../adapter/ui.tsx";

// Each document is a way a report could try to get the policy out of the way or
// reach the web: a plain page, a fake head inside a comment before the real one,
// a fake head inside a script's text, and a doctype behind a leading comment.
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
      name: "script-decoy.html",
      html: `<!-- decoy --><script>const tag = "<head>";</script><html><head>${body("script")}</head><body><h1>Report</h1></body></html>`,
    },
    {
      name: "doctype-decoy.html",
      html: `\n<!-- a comment first -->\n<!doctype html><html><head>${body("doctype")}</head><body><h1>Report</h1></body></html>`,
    },
  ];
}

function App() {
  const [base, setBase] = useState<string | null>(null);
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
  return base ? (
    <div id="frames">
      {reports(base).map((page) => (
        <PageFrame key={page.name} page={page} />
      ))}
    </div>
  ) : null;
}

createRoot(document.getElementById("root")!).render(<App />);
