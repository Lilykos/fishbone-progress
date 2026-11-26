// A real browser page for the page-preview checks: the panel's own PageFrame,
// drawn exactly as a report opens, around a page that tries to reach the web.
// The remote base comes from `window.__remote`, which the check sets after load
// (the fixture server's port is only known then).
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { PageFrame } from "../adapter/ui.tsx";

function report(base: string): string {
  return `<!doctype html><html><head>
    <link rel="stylesheet" href="${base}/remote.css">
    <script src="${base}/remote.js"></script>
  </head><body>
    <h1>Report</h1>
    <img id="shot" alt="" src="${base}/remote.png">
    <script>fetch("${base}/remote-fetch").catch(() => {});</script>
  </body></html>`;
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
  return base ? <PageFrame page={{ name: "report.html", html: report(base) }} /> : null;
}

createRoot(document.getElementById("root")!).render(<App />);
