// Markdown rendering and link handling (#301 split of ui.tsx): sanitized
// report Markdown, heading ids, and where a link press goes (web through
// Orca, local files through the worker, HTML pages through the page
// preview in page.tsx).
import createDOMPurify from "dompurify";
import { marked } from "marked";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { orcaTheme } from "./client.tsx";
import { orcaFrame } from "./client-core.ts";
import { openPage } from "./page.tsx";
import { ensurePageStyle } from "./styles.ts";
import { toastApi } from "./toast.tsx";

const colors = orcaTheme.colors;

const MARKDOWN_STYLE = `
.orca-md{color:${colors.foreground};font-size:13px;line-height:1.5;overflow-wrap:anywhere}
.orca-md>:first-child{margin-top:0}.orca-md>:last-child{margin-bottom:0}
.orca-md p,.orca-md ul,.orca-md ol,.orca-md pre,.orca-md table,.orca-md blockquote{margin:0 0 8px}
.orca-md h1,.orca-md h2,.orca-md h3,.orca-md h4{font-size:13px;margin:12px 0 6px}
.orca-md a{color:${colors.accent};text-decoration:underline;cursor:pointer}
.orca-md code{font-family:var(--orca-font-mono,ui-monospace,monospace);font-size:12px;background:${colors.surface2};padding:1px 4px;border-radius:4px}
.orca-md pre{background:${colors.surface2};padding:8px;border-radius:6px;overflow:auto}.orca-md pre code{background:none;padding:0}
.orca-md img{max-width:100%}.orca-md table{border-collapse:collapse}.orca-md td,.orca-md th{border:1px solid ${colors.border};padding:3px 6px}
.orca-md blockquote{border-left:3px solid ${colors.border};padding-left:8px;color:${colors.foregroundMuted}}
`;

const WEB_LINK = /^(https?:|mailto:)/i;
const PAGE = /\.html?$/i;

// A link press: the web opens through Orca, a local file in an Orca tab (the
// worker checks it is inside the workspace), as Paseo's Markdown does.
// A relative link is resolved by the worker against the focused workspace.
async function openLink(href: string) {
  if (WEB_LINK.test(href)) return orcaFrame().host.call("shell.openExternal", { url: href });
  if (href.startsWith("#")) return;
  let rawPath = href;
  let fragment = "";
  if (href.startsWith("file:")) {
    const url = new URL(href);
    if (url.host && url.host !== "localhost") throw new Error("remote file URL");
    rawPath = url.pathname;
    fragment = url.hash.slice(1);
  } else {
    const suffix = href.search(/[?#]/);
    if (suffix >= 0) {
      const delimiter = href.charAt(suffix);
      rawPath = href.slice(0, suffix);
      if (delimiter === "#") fragment = href.slice(suffix + 1).split("?")[0] ?? "";
      else {
        const hash = href.indexOf("#", suffix);
        if (hash >= 0) fragment = href.slice(hash + 1).split("?")[0] ?? "";
      }
    }
  }
  const path = decodeURIComponent(rawPath);
  if (PAGE.test(path)) {
    openPage(path);
    if (/^L\d+(?:-L?\d+)?$/i.test(fragment)) toastApi.show("Orca can't jump to a line in HTML pages.");
    return;
  }
  const answer = (await orcaFrame().plugin.request("adapter.open-file", { path })) as { opened?: boolean } | null;
  if (answer?.opened === false) throw new Error("refused");
  if (/^L\d+(?:-L?\d+)?$/i.test(fragment)) toastApi.show("The file opened, but Orca can't jump to a line yet.");
}

function headingSlug(text: string): string {
  return text.trim().toLowerCase().replace(/<[^>]*>/g, "").replace(/[^\p{L}\p{N}_ -]/gu, "").replace(/\s+/g, "-");
}

export function Markdown({ children }: { children: string }) {
  const container = useRef<HTMLDivElement>(null);
  const html = useMemo(() => {
    const purify = createDOMPurify(window as unknown as Parameters<typeof createDOMPurify>[0]);
    // A button and the command/popover attributes (allowed by DOMPurify 3.5) could show or close a dialog by id.
    return purify.sanitize(marked.parse(children ?? "", { async: false, gfm: true }) as string, {
      FORBID_TAGS: ["style", "form", "input", "button"],
      FORBID_ATTR: ["command", "commandfor", "popovertarget", "popovertargetaction"],
      ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|file):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
    });
  }, [children]);
  // Through the one injection helper (styles.ts), under its long-standing id.
  useEffect(() => ensurePageStyle("orca-md-style", MARKDOWN_STYLE), []);
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const used = new Set<string>();
    for (const heading of root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")) {
      const base = heading.id || headingSlug(heading.textContent ?? "") || "heading";
      let id = base;
      let suffix = 1;
      while (used.has(id)) id = `${base}-${suffix++}`;
      heading.id = id;
      used.add(id);
    }
  }, [html]);
  return (
    <div
      ref={container}
      className="orca-md"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(event) => {
        const link = (event.target as HTMLElement).closest?.("a");
        const href = link?.getAttribute("href");
        if (!href) return;
        event.preventDefault();
        if (href.startsWith("#")) {
          let id = href.slice(1);
          try { id = decodeURIComponent(id); } catch { /* keep the literal fragment */ }
          const target = [...event.currentTarget.querySelectorAll<HTMLElement>("[id]")].find((element) => element.id === id);
          target?.scrollIntoView?.({ block: "start" });
          return;
        }
        // A malformed link throws while decoding; say so either way (#12).
        void Promise.resolve()
          .then(() => openLink(href))
          .catch(() => toastApi.error(`Couldn't open ${href}`));
      }}
    />
  );
}
