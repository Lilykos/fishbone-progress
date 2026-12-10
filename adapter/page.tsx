// The sandboxed report page (#301 split of ui.tsx): the static-page
// sanitizer and frame, plus where a page opens (the panel host's preview,
// set by host.tsx via setPageOpener).
import createDOMPurify from "dompurify";
import { orcaFrame } from "./client-core.ts";

// The page a report opens in is drawn **static**, on purpose. A sandbox takes
// away a frame's same-origin powers, but it cannot stop the frame from navigating
// itself: an inline script or a `<meta http-equiv=refresh>` can send the report's
// own text to any URL, and CSP has no navigation directive left to forbid it
// (subresource rules do not cover a frame's own navigation). Since the panel
// cannot enforce "no network" for a live frame, it removes the ways to navigate
// instead of claiming them sandboxed: the document is sanitized down to a
// report's parts — markup, inline CSS, `data:` media — and the frame carries a
// policy that allows nothing from the web.
export const PAGE_SANDBOX = "";
export const PAGE_POLICY = "default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'";

// What a report may keep. Anything that loads, navigates, submits or runs is
// gone: scripts, frames, plugins, forms and their controls, and the elements
// that redirect a document. `style` stays — its URLs are governed by the policy.
const PAGE_FORBID_TAGS = [
  "script",
  "base",
  "meta",
  "link",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "optgroup",
  "datalist",
  "output",
  "template",
  "portal",
  "fencedframe",
];

// Anything that can point somewhere, by its local name. The name is compared
// after the namespace prefix, so `xlink:href` is caught as `href`: an attribute
// check on the full name missed it once, and a click followed it to a remote
// host. Belt and braces with DOMPurify's URI rule, which only lets `data:` pass.
const PAGE_FORBID_ATTR = new Set([
  "href",
  "srcset",
  "action",
  "formaction",
  "ping",
  "target",
  "srcdoc",
  "data",
  "poster",
  "background",
  "longdesc",
  "cite",
  "codebase",
  "manifest",
  "download",
  "rel",
]);

const localName = (name: string) => name.slice(name.lastIndexOf(":") + 1).toLowerCase();

// The report as the panel will draw it: the browser's own parse of it, cut down
// to things that cannot load, navigate or run, with the policy as the head's
// first element. Comments, scripts' text and malformed markup cannot move it —
// the document is parsed and sanitized rather than searched.
export function pageDocument(html: string): string {
  const window = globalThis.window as unknown as Parameters<typeof createDOMPurify>[0];
  const purify = createDOMPurify(window);
  purify.addHook("uponSanitizeAttribute", (_node, data) => {
    if (PAGE_FORBID_ATTR.has(localName(data.attrName)) || /^on/i.test(data.attrName)) data.keepAttr = false;
  });
  const clean = purify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    ALLOWED_URI_REGEXP: /^data:/i,
    FORBID_TAGS: PAGE_FORBID_TAGS,
  });
  const doc = new DOMParser().parseFromString(clean, "text/html");
  const meta = doc.createElement("meta");
  meta.setAttribute("http-equiv", "Content-Security-Policy");
  meta.setAttribute("content", PAGE_POLICY);
  doc.head.prepend(meta);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

export function PageFrame({ page }: { page: { name: string; html: string } }) {
  return (
    <iframe
      title={page.name}
      sandbox={PAGE_SANDBOX}
      srcDoc={pageDocument(page.html)}
      style={{ width: "100%", height: "70vh", border: 0, background: "#fff" }}
    />
  );
}

// Where an HTML page opens: the panel host's sandboxed preview. Without a
// host (a test), a page opens like any other file.
//
// A page is named either by the path a link gives or by the deliverable it is:
// `ref` and `runId` let the worker read it through the dashboard's own verified
// lookup, so a report repaired into the dashboard's attachments (or one in a
// finished run that keeps the path it was given) is read from its copy. `path`
// is kept for the reader — what Copy copies, and what the notice names.
export type PageTarget = string | { path?: string; ref?: string; runId?: number; addedAt?: string };
let pageOpener: ((target: PageTarget) => void) | null = null;
export function setPageOpener(opener: ((target: PageTarget) => void) | null) {
  pageOpener = opener;
}
export function openPage(target: PageTarget) {
  if (pageOpener) return pageOpener(target);
  const path = typeof target === "string" ? target : target.path;
  if (path) void orcaFrame().plugin.request("adapter.open-file", { path }).catch(() => {});
}
