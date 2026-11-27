// Orca stand-in for `@getpaseo/plugin/client/ui`: the components upstream's
// client imports, drawn with react-native-web in Orca's theme colors.
import createDOMPurify from "dompurify";
import { marked } from "marked";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { orcaTheme } from "./client.tsx";
import { orcaFrame } from "./client-core.ts";
import { ICONS } from "./icons.ts";

export { FlatList, ScrollView, TextInput };

const colors = orcaTheme.colors;

// #59: a focus indicator that stays visible on every control, including the
// panel's tabs, and at 200% zoom. Inline styles still win where a view turns the
// ring off on purpose (the full-screen preview).
const FOCUS_STYLE = `
:focus-visible { outline: 2px solid Highlight; outline-offset: 2px; }
[role="tab"]:focus-visible { outline-offset: -2px; }
`;

function ensureFocusStyle() {
  if (typeof document === "undefined" || document.getElementById("orca-focus-style")) return;
  const style = document.createElement("style");
  style.id = "orca-focus-style";
  style.textContent = FOCUS_STYLE;
  document.head.append(style);
}

// #108: the panel shows content, not scrollbars. Every scroll box keeps scrolling
// by wheel, trackpad, touch and keyboard; only the bar is hidden, so nothing shifts
// sideways when content starts to overflow. The rule is document-wide on purpose:
// the panel's ScrollViews, FlatLists, horizontal tab strips, Markdown code blocks
// and portaled dialogs are different elements. A frame's own document (the
// sandboxed HTML preview, the deliverable's page) is a separate document and is
// not touched.
const SCROLLBAR_STYLE = `
* { scrollbar-width: none; }
*::-webkit-scrollbar { display: none; width: 0; height: 0; }
`;

function ensureScrollbarStyle() {
  if (typeof document === "undefined" || document.getElementById("orca-scrollbar-style")) return;
  const style = document.createElement("style");
  style.id = "orca-scrollbar-style";
  style.textContent = SCROLLBAR_STYLE;
  document.head.append(style);
}

if (typeof document !== "undefined") {
  ensureFocusStyle();
  ensureScrollbarStyle();
}

export type IconProps = { name?: string; icon?: unknown; size?: number; color?: string; strokeWidth?: number };

export function Icon({ name, size = 16, color = colors.foreground, strokeWidth }: IconProps) {
  const Glyph = name ? ICONS[name as keyof typeof ICONS] : undefined;
  if (!Glyph) return null;
  return <Glyph size={size} color={color} strokeWidth={strokeWidth} aria-hidden />;
}

export interface ModalProps {
  title: string;
  icon?: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
  /** Orca addition: narrower than the default 560px, as for the pill's popover. */
  maxWidth?: number;
}
export interface ModalContentProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  scrollable?: boolean;
}

function ModalView({ title, icon, open, onOpenChange, children, maxWidth = 560 }: ModalProps) {
  const layerRoot = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const callback = useRef(onOpenChange);
  callback.current = onOpenChange;
  useModalLayer(open, layerRoot, dialogRef, callback);
  if (!open) return null;
  return createPortal(
    <div ref={layerRoot} style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
      <div data-modal-backdrop="" onClick={() => onOpenChange(false)} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.45)" }} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-label={title}
        aria-modal="true"
        tabIndex={-1}
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          width: "100%",
          maxWidth,
          maxHeight: "100%",
          background: colors.surface0,
          color: colors.foreground,
          // The dialog receives focus when it has no control; the ring belongs
          // on its controls, not around the whole layer (#59).
          outline: "none",
          border: `1px solid ${colors.border}`,
          borderRadius: 12,
          boxShadow: "0 12px 40px rgba(0,0,0,0.35)",
          overflow: "hidden",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.border }}>
          {icon}
          <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
            {title}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => onOpenChange(false)} style={{ padding: 4, borderRadius: 4 }}>
            <Icon name="X" size={16} color={colors.foregroundMuted} />
          </Pressable>
        </View>
        {children}
      </div>
    </div>,
    document.body,
  );
}

type ModalLayer = {
  root: HTMLElement;
  dialog: HTMLElement;
  opener: HTMLElement | null;
  callback: { current: ModalProps["onOpenChange"] };
};

const modalLayers: ModalLayer[] = [];
// Whether a dialog is over the panel, so a caller can put its controls in the
// live layer instead of behind an inert one (#112 recheck).
const modalOpenListeners = new Set<() => void>();
let modalOpenSnapshot = false;
export function modalIsOpen(): boolean {
  return modalLayers.length > 0;
}
export function useModalOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      modalOpenListeners.add(listener);
      return () => void modalOpenListeners.delete(listener);
    },
    modalIsOpen,
    () => false,
  );
}
function publishModalOpen() {
  const open = modalLayers.length > 0;
  if (open === modalOpenSnapshot) return;
  modalOpenSnapshot = open;
  for (const listener of [...modalOpenListeners]) listener();
}
const inertBeforeModal = new Map<HTMLElement, { inert: boolean; inertAttribute: boolean; ariaHidden: string | null }>();
let modalBodyObserver: MutationObserver | null = null;

// Announcements must be heard while a dialog is open. #43 marks every body
// child but the top dialog's layer inert and aria-hidden, so the toast live
// regions live in this body-level layer, which syncModalBackground leaves
// alone. It is visually hidden, never display:none (#59 fix round 1).
const LIVE_REGION_HOST_ID = "orca-progress-live-regions";

function liveRegionHost(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  let host = document.getElementById(LIVE_REGION_HOST_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = LIVE_REGION_HOST_ID;
    Object.assign(host.style, {
      position: "fixed",
      width: "1px",
      height: "1px",
      padding: "0",
      margin: "-1px",
      overflow: "hidden",
      clip: "rect(0 0 0 0)",
      whiteSpace: "nowrap",
      border: "0",
      pointerEvents: "none",
    });
    document.body.append(host);
  }
  return host;
}

function syncModalBackground() {
  publishModalOpen();
  const top = modalLayers.at(-1);
  const activeRoot = top?.root;
  if (!top) {
    for (const element of [...inertBeforeModal.keys()]) restoreModalBackground(element);
    modalBodyObserver?.disconnect();
    modalBodyObserver = null;
    return;
  }
  if (!modalBodyObserver) {
    modalBodyObserver = new MutationObserver(() => syncModalBackground());
    modalBodyObserver.observe(document.body, { childList: true });
  }
  const live = liveRegionHost();
  for (const element of [...document.body.children] as HTMLElement[]) {
    if (element === activeRoot || element === live) {
      restoreModalBackground(element);
    } else {
      if (!inertBeforeModal.has(element)) {
        inertBeforeModal.set(element, { inert: element.inert, inertAttribute: element.hasAttribute("inert"), ariaHidden: element.getAttribute("aria-hidden") });
      }
      element.inert = true;
      element.setAttribute("inert", "");
      element.setAttribute("aria-hidden", "true");
    }
  }
  for (const element of [...inertBeforeModal.keys()]) {
    if (!element.isConnected || element === activeRoot || element === live) restoreModalBackground(element);
  }
}

function restoreModalBackground(element: HTMLElement) {
  const original = inertBeforeModal.get(element);
  if (!original) return;
  element.inert = original.inert;
  if (original.inertAttribute) element.setAttribute("inert", "");
  else element.removeAttribute("inert");
  if (original.ariaHidden === null) element.removeAttribute("aria-hidden");
  else element.setAttribute("aria-hidden", original.ariaHidden);
  inertBeforeModal.delete(element);
}

function focusWithoutScroll(element: HTMLElement) {
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

function modalFocusables(dialog: HTMLElement) {
  return [...dialog.querySelectorAll<HTMLElement>(
    'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, object, embed, [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
  )].filter((element) => element.isConnected && element.tabIndex >= 0 && isVisibleInModal(element, dialog) && !element.closest("[hidden], [inert], [aria-hidden='true']") && element.getAttribute("aria-hidden") !== "true");
}

function isVisibleInModal(element: HTMLElement, dialog: HTMLElement) {
  let current: HTMLElement | null = element;
  while (current) {
    if (current.hidden) return false;
    const style = window.getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || style.contentVisibility === "hidden") return false;
    if (current === dialog) break;
    current = current.parentElement;
  }
  return true;
}

function focusModal(layer: ModalLayer) {
  const focusable = modalFocusables(layer.dialog);
  const heading = layer.dialog.querySelector<HTMLElement>("h1, h2, h3, h4, [data-modal-heading]");
  const target = focusable.find((element) => element.hasAttribute("autofocus")) ?? focusable[0] ?? (heading && isVisibleInModal(heading, layer.dialog) ? heading : layer.dialog);
  if (target === heading && !heading?.hasAttribute("tabindex")) heading?.setAttribute("tabindex", "-1");
  focusWithoutScroll(target);
}

function useModalLayer(
  open: boolean,
  root: RefObject<HTMLDivElement | null>,
  dialog: RefObject<HTMLDivElement | null>,
  callback: RefObject<ModalProps["onOpenChange"]>,
) {
  useLayoutEffect(() => {
    if (!open || !root.current || !dialog.current) return;
    const layer: ModalLayer = {
      root: root.current,
      dialog: dialog.current,
      opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      callback,
    };
    modalLayers.push(layer);
    syncModalBackground();
    focusModal(layer);

    const onKey = (event: KeyboardEvent) => {
      if (modalLayers.at(-1) !== layer) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        layer.callback.current(false);
      } else if (event.key === "Tab") {
        const focusable = modalFocusables(layer.dialog);
        if (!focusable.length) {
          event.preventDefault();
          focusWithoutScroll(layer.dialog);
          return;
        }
        const first = focusable[0];
        const last = focusable.at(-1)!;
        const active = document.activeElement;
        if (!layer.dialog.contains(active)) {
          event.preventDefault();
          focusWithoutScroll(event.shiftKey ? last : first);
        } else if (event.shiftKey && (active === first || active === layer.dialog)) {
          event.preventDefault();
          focusWithoutScroll(last);
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          focusWithoutScroll(first);
        }
      }
    };
    const onFocus = (event: FocusEvent) => {
      if (modalLayers.at(-1) === layer && !layer.dialog.contains(event.target as Node)) focusModal(layer);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus, true);
      const wasTop = modalLayers.at(-1) === layer;
      const index = modalLayers.indexOf(layer);
      if (!wasTop) {
        for (const remaining of modalLayers) {
          if (remaining !== layer && remaining.opener && layer.dialog.contains(remaining.opener)) remaining.opener = layer.opener;
        }
      }
      if (index >= 0) modalLayers.splice(index, 1);
      syncModalBackground();
      if (wasTop) {
        const next = modalLayers.at(-1);
        const opener = layer.opener;
        if (opener?.isConnected && (!next || next.dialog.contains(opener))) focusWithoutScroll(opener);
        else if (next) focusModal(next);
      }
    };
  }, [open]);
}

function ModalContent({ children, style, contentContainerStyle, scrollable = true }: ModalContentProps) {
  const padded: ViewStyle = { padding: 24, gap: 16 };
  if (!scrollable) return <View style={[{ flex: 1, minHeight: 0 }, padded, style, contentContainerStyle]}>{children}</View>;
  return (
    <ScrollView style={[{ flexShrink: 1 }, style]} contentContainerStyle={[padded, contentContainerStyle]}>
      {children}
    </ScrollView>
  );
}

export const Modal = Object.assign(ModalView, { Content: ModalContent });

// Visible to a screen reader, not on screen: the live regions below carry each
// announcement while the bubbles stay presentational, so nothing is said twice.
const SCREEN_READER_ONLY = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  border: 0,
} as const;

// One live region, kept in place across renders so a new message is announced
// as a change rather than as a region that appeared. Routine feedback is polite;
// only failures interrupt.
export function Announcer({ message, tone = "polite" }: { message: string; tone?: "polite" | "assertive" }) {
  return (
    <div role={tone === "assertive" ? "alert" : "status"} aria-live={tone} aria-atomic="true" style={SCREEN_READER_ONLY}>
      {message}
    </div>
  );
}

export type ToastVariant = "default" | "info" | "success" | "warning" | "error";
export interface ToastOptions {
  variant?: ToastVariant;
  durationMs?: number;
}
type Toast = { id: number; message: string; variant: ToastVariant };

let toasts: Toast[] = [];
let nextToast = 1;
const toastListeners = new Set<() => void>();
const publishToasts = (next: Toast[]) => {
  toasts = next;
  for (const listener of [...toastListeners]) listener();
};
function showToast(message: string, options: ToastOptions = {}) {
  const toast = { id: nextToast++, message, variant: options.variant ?? "default" };
  publishToasts([...toasts, toast].slice(-3));
  const timer = setTimeout(() => publishToasts(toasts.filter((each) => each.id !== toast.id)), options.durationMs ?? 3_500) as unknown as { unref?(): void };
  // The adapter also runs inside a Node process (the worker, and the tests that
  // drive the whole panel): a toast on its way out must not be the reason that
  // process stays alive. A browser's setTimeout has no `unref`.
  timer?.unref?.();
}
// For code outside a component; useToast below is the same thing for components.
export const toastApi = { show: showToast, error: (message: string) => showToast(message, { variant: "error" }) };

export function useToast() {
  return toastApi;
}

// Drawn once by the panel host, below everything else. The live regions stay
// mounted: a poll that draws nothing new leaves them untouched, so nothing is
// announced on a refresh.
export function ToastHost() {
  const shown = useSyncExternalStore(
    (listener) => (toastListeners.add(listener), () => void toastListeners.delete(listener)),
    () => toasts,
  );
  const latest = (failure: boolean) => [...shown].reverse().find((toast) => (toast.variant === "error") === failure);
  // The same message twice in a row leaves its region's text unchanged, so the
  // second is not announced again; an accepted limit, not a regression.
  const live = liveRegionHost();
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 12, right: 12, bottom: 12, gap: 6, zIndex: 60 }}>
      {live
        ? createPortal(
            <>
              <Announcer message={latest(false)?.message ?? ""} tone="polite" />
              <Announcer message={latest(true)?.message ?? ""} tone="assertive" />
            </>,
            live,
          )
        : null}
      {shown.map((toast) => (
        <View
          key={toast.id}
          aria-hidden={true}
          style={{
            padding: 10,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: toast.variant === "error" ? colors.statusDanger : colors.border,
            backgroundColor: colors.surface1,
          }}
        >
          <Text style={{ color: toast.variant === "error" ? colors.statusDanger : colors.foreground, fontSize: 12, lineHeight: 17 }}>{toast.message}</Text>
        </View>
      ))}
    </View>
  );
}

// Copies with the clipboard API, else a selected textarea; Orca's panels allow
// either only during a press.
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Fall back below.
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const copied = document.execCommand("copy");
  area.remove();
  if (!copied) throw new Error("Copying isn't available here.");
}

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

function ensureMarkdownStyle() {
  if (document.getElementById("orca-md-style")) return;
  const style = document.createElement("style");
  style.id = "orca-md-style";
  style.textContent = MARKDOWN_STYLE;
  document.head.append(style);
}

const WEB_LINK = /^(https?:|mailto:)/i;
const PAGE = /\.html?$/i;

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
      const delimiter = href[suffix];
      rawPath = href.slice(0, suffix);
      if (delimiter === "#") fragment = href.slice(suffix + 1).split("?")[0];
      else {
        const hash = href.indexOf("#", suffix);
        if (hash >= 0) fragment = href.slice(hash + 1).split("?")[0];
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
  useEffect(ensureMarkdownStyle, []);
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

// The client has one reduced-motion hook (client/motion.tsx); the adapter
// cannot import the client module, so the host's own loading view reads the
// same media query here.
function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

export function Loading() {
  const reduced = usePrefersReducedMotion();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
      {reduced ? (
        <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: colors.foregroundMuted, opacity: 0.6 }} />
      ) : (
        <ActivityIndicator accessibilityLabel="Loading" color={colors.foregroundMuted} />
      )}
    </View>
  );
}

export function DocumentFrame({ url }: { url: string }) {
  return <iframe src={url} title="Document" style={{ flex: 1, width: "100%", height: "100%", border: 0 }} />;
}

export interface SettingsRowProps {
  label: string;
  hint?: string;
  error?: string | null;
  children?: ReactNode;
  testID?: string;
  // Compact Settings: a card's rows are separated by a hairline above each row but the
  // first, so a card's last row never doubles its own border.
  first?: boolean;
}

export function SettingsCard({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View testID={testID} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface1, overflow: "hidden" }}>
      {children}
    </View>
  );
}

// Compact Settings: a labelled row: what it is and one short line about it on the left, the
// control beside it on the right. The padding is the reference plugin's, so a
// card of rows stays short.
export function SettingsRow({ label, hint, error, children, first = false }: SettingsRowProps) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderTopWidth: first ? 0 : 1,
        borderColor: colors.border,
      }}
    >
      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
        <Text style={{ color: colors.foreground, fontSize: 13 }}>{label}</Text>
        {hint ? <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{hint}</Text> : null}
        {error ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>{error}</Text> : null}
      </View>
      {children}
    </View>
  );
}

// Orca (#83): a sliding on/off switch, for a boolean host setting. The panel's
// own reduced-motion hook lives in client/motion.tsx, which is app code this
// SDK stand-in shouldn't import, so read the same platform preference here.
function prefersReducedMotion(): boolean {
  try {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return typeof globalThis.matchMedia === "function" ? globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches : false;
  } catch {
    return false;
  }
}

function useReducedMotionPreference(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    let match: MediaQueryList | null = null;
    try {
      match =
        typeof window !== "undefined" && typeof window.matchMedia === "function"
          ? window.matchMedia("(prefers-reduced-motion: reduce)")
          : typeof globalThis.matchMedia === "function"
            ? (globalThis.matchMedia("(prefers-reduced-motion: reduce)") as MediaQueryList)
            : null;
    } catch {
      match = null;
    }
    if (!match) return;
    const update = () => setReduced(match!.matches);
    update();
    if (typeof match.addEventListener === "function") {
      match.addEventListener("change", update);
      return () => match!.removeEventListener("change", update);
    }
    match.addListener(update);
    return () => match!.removeListener(update);
  }, []);
  return reduced;
}

export interface SwitchProps {
  checked: boolean;
  onCheckedChange(checked: boolean): void;
  label: string;
  disabled?: boolean;
}

export function Switch({ checked, onCheckedChange, label, disabled = false }: SwitchProps) {
  const reduced = useReducedMotionPreference();
  const [focused, setFocused] = useState(false);
  const toggle = () => {
    if (!disabled) onCheckedChange(!checked);
  };
  return (
    <div
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      data-orca-switch=""
      onClick={toggle}
      onKeyDown={(event) => {
        if (event.key !== " " && event.key !== "Spacebar" && event.key !== "Enter") return;
        event.preventDefault();
        toggle();
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        width: 34,
        height: 20,
        padding: 3,
        boxSizing: "border-box",
        borderRadius: 999,
        cursor: disabled ? "default" : "pointer",
        backgroundColor: checked ? colors.accent : colors.surface2,
        opacity: disabled ? 0.6 : 1,
        outline: focused ? `2px solid ${colors.accent}` : "none",
        outlineOffset: 2,
        transition: reduced ? "none" : "background-color 150ms ease",
      }}
    >
      <span
        aria-hidden
        data-orca-switch-knob=""
        style={{
          display: "block",
          width: 14,
          height: 14,
          borderRadius: 999,
          backgroundColor: checked ? colors.accentForeground : colors.foregroundMuted,
          transform: `translateX(${checked ? 14 : 0}px)`,
          transition: reduced ? "none" : "transform 150ms ease",
        }}
      />
    </div>
  );
}

// Orca (#83): radio cards for a small set of choices, each with a one-line
// explanation. Standard radio-group semantics: one tab stop, arrow keys move
// the selection and the focus, Space/Enter pick the focused card.
export interface RadioCardOption<Value extends string> {
  value: Value;
  label: string;
  description?: string;
  // #103: a small live mark beside the label (the working indicator's preview).
  // It is drawn aria-hidden, so the card's accessible name stays its label.
  preview?: React.ReactNode;
}

// Compact Settings: how a radio group is drawn. "cards" is one tall card per option, with its
// description under the label; "chips" packs the same choices into a row of
// small tiles that can carry a preview and keep their description for screen
// readers; "rows" puts each label and its one-line hint on a row of a settings
// card, with the control at the end. The group semantics — one radiogroup, one
// tab stop, arrow keys, Space/Enter — are the same in all three.
export type RadioCardsVariant = "cards" | "chips" | "rows";

export interface RadioCardsProps<Value extends string> {
  value: Value;
  label: string;
  options: readonly RadioCardOption<Value>[];
  onValueChange(value: Value): void;
  disabled?: boolean;
  variant?: RadioCardsVariant;
}

export function RadioCards<Value extends string>({ value, label, options, onValueChange, disabled = false, variant = "cards" }: RadioCardsProps<Value>) {
  const [focused, setFocused] = useState<number | null>(null);
  const cards = useRef<Array<HTMLDivElement | null>>([]);
  const descriptionPrefix = useId();
  const checkedIndex = options.findIndex((option) => option.value === value);
  // An unknown stored value (settings report invalid upstream) keeps the first
  // card as the group's single tab stop, without claiming it is checked.
  const tabStop = checkedIndex >= 0 ? checkedIndex : 0;
  const pick = (index: number) => {
    const option = options[index];
    if (!disabled && option) onValueChange(option.value);
  };
  const move = (index: number, step: number) => {
    const target = (index + step + options.length) % options.length;
    pick(target);
    cards.current[target]?.focus();
  };
  const onKeyDown = (index: number, event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      move(index, 1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      move(index, -1);
    } else if (event.key === "Home") {
      event.preventDefault();
      pick(0);
      cards.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      pick(options.length - 1);
      cards.current[options.length - 1]?.focus();
    } else if (event.key === " " || event.key === "Spacebar" || event.key === "Enter") {
      event.preventDefault();
      pick(index);
    }
  };
  const dot = (selected: boolean) => (
    <span
      aria-hidden
      data-orca-radio-dot=""
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 14,
        height: 14,
        boxSizing: "border-box",
        borderRadius: 999,
        border: `1px solid ${selected ? colors.accent : colors.border}`,
        flexShrink: 0,
      }}
    >
      {selected ? <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: colors.accent }} /> : null}
    </span>
  );
  const preview = (option: RadioCardOption<Value>) =>
    option.preview ? (
      <span aria-hidden style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 16, height: 16, flexShrink: 0 }}>
        {option.preview}
      </span>
    ) : null;
  const groupStyle: React.CSSProperties =
    variant === "chips"
      ? { display: "flex", flexWrap: "wrap", alignItems: "stretch", gap: 6 }
      : variant === "rows"
        ? { display: "flex", flexDirection: "column" }
        : { display: "grid", gap: 8 };
  return (
    <div role="radiogroup" aria-label={label} data-orca-radio-variant={variant} style={groupStyle}>
      {options.map((option, index) => {
        const selected = index === checkedIndex;
        const isTabStop = index === tabStop;
        const descriptionId = option.description ? `${descriptionPrefix}-${index}` : undefined;
        // What every variant has in common: it is one radio, one tab stop, and it
        // answers the pointer and the arrow keys through the group's handlers.
        const common = {
          ref: (element: HTMLDivElement | null) => {
            cards.current[index] = element;
          },
          role: "radio" as const,
          "aria-checked": selected,
          "aria-label": option.label,
          "aria-describedby": descriptionId,
          "aria-disabled": disabled || undefined,
          tabIndex: disabled ? -1 : isTabStop ? 0 : -1,
          onClick: () => pick(index),
          onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => onKeyDown(index, event),
          onFocus: () => setFocused(index),
          onBlur: () => setFocused(null),
        };
        const focus = { outline: focused === index ? `2px solid ${colors.accent}` : "none", outlineOffset: 2 };
        const cursor = disabled ? "default" : "pointer";
        const opacity = disabled ? 0.6 : 1;

        if (variant === "chips") {
          return (
            <div
              {...common}
              key={option.value}
              data-orca-radio-chip=""
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                flex: "1 1 92px",
                minWidth: 92,
                maxWidth: "100%",
                padding: "6px 8px",
                // The basis is the whole chip, not its content: without this a
                // narrower pane fits one chip per row instead of two.
                boxSizing: "border-box",
                border: `1px solid ${selected ? colors.accent : colors.border}`,
                borderRadius: 6,
                backgroundColor: selected ? colors.surface2 : colors.surface0,
                cursor,
                opacity,
                ...focus,
              }}
            >
              {preview(option)}
              <span style={{ color: colors.foreground, fontSize: 12, fontWeight: selected ? 600 : 400, minWidth: 0 }}>{option.label}</span>
              {/* The hint keeps a chip one line tall; it is still the radio's description. */}
              {option.description ? (
                <span id={descriptionId} data-radio-hint="" style={SCREEN_READER_ONLY}>
                  {option.description}
                </span>
              ) : null}
            </div>
          );
        }

        if (variant === "rows") {
          return (
            <div
              {...common}
              key={option.value}
              data-orca-radio-row=""
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "9px 12px",
                // The card's first row never doubles its own border.
                borderTop: index === 0 ? undefined : `1px solid ${colors.border}`,
                cursor,
                opacity,
                ...focus,
              }}
            >
              <span style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
                <span style={{ color: colors.foreground, fontSize: 13, fontWeight: selected ? 600 : 400 }}>{option.label}</span>
                {option.description ? (
                  <span id={descriptionId} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: "17px" }}>
                    {option.description}
                  </span>
                ) : null}
              </span>
              {dot(selected)}
            </div>
          );
        }

        return (
          <div
            {...common}
            key={option.value}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "10px 12px",
              border: `1px solid ${selected ? colors.accent : colors.border}`,
              borderRadius: 8,
              backgroundColor: selected ? colors.surface2 : colors.surface0,
              cursor,
              opacity,
              ...focus,
            }}
          >
            <span style={{ display: "flex", marginTop: 2 }}>{dot(selected)}</span>
            <span style={{ display: "grid", gap: 2 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {preview(option)}
                <span style={{ color: colors.foreground, fontSize: 13, fontWeight: selected ? 600 : 400 }}>{option.label}</span>
              </span>
              {option.description ? (
                <span id={descriptionId} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: "17px" }}>
                  {option.description}
                </span>
              ) : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function SettingsSelect<Value extends string>({
  value,
  options,
  onValueChange,
  disabled,
  ...row
}: SettingsRowProps & { value: Value; options: readonly { label: string; value: Value }[]; onValueChange(value: Value): void; disabled?: boolean }) {
  return (
    <SettingsRow {...row}>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onValueChange(event.target.value as Value)}
        style={{ color: colors.foreground, background: colors.surface0, border: `1px solid ${colors.border}`, borderRadius: 6, padding: "4px 6px", font: "inherit", fontSize: 12 }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </SettingsRow>
  );
}

export function SettingsAction({ actionLabel, onPress, disabled, ...row }: SettingsRowProps & { actionLabel: string; onPress(): void; disabled?: boolean }) {
  return (
    <SettingsRow {...row}>
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }: { pressed: boolean }) => ({
          paddingHorizontal: 9,
          paddingVertical: 4,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: pressed || disabled ? colors.surface2 : colors.surface0,
          opacity: disabled ? 0.6 : 1,
        })}
      >
        <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>{actionLabel}</Text>
      </Pressable>
    </SettingsRow>
  );
}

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
