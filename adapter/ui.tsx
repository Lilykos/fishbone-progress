// Orca stand-in for `@getpaseo/plugin/client/ui`: the components upstream's
// client imports, drawn with react-native-web in Orca's theme colors.
import createDOMPurify from "dompurify";
import { marked } from "marked";
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { orcaTheme } from "./client.tsx";
import { orcaFrame } from "./client-core.ts";
import { ICONS } from "./icons.ts";

export { FlatList, ScrollView, TextInput };

const colors = orcaTheme.colors;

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
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);
  if (!open) return null;
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
      <div data-modal-backdrop="" onClick={() => onOpenChange(false)} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.45)" }} />
      <div
        role="dialog"
        aria-label={title}
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          width: "100%",
          maxWidth,
          maxHeight: "100%",
          background: colors.surface0,
          color: colors.foreground,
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
  setTimeout(() => publishToasts(toasts.filter((each) => each.id !== toast.id)), options.durationMs ?? 3_500);
}
// For code outside a component; useToast below is the same thing for components.
export const toastApi = { show: showToast, error: (message: string) => showToast(message, { variant: "error" }) };

export function useToast() {
  return toastApi;
}

// Drawn once by the panel host, below everything else.
export function ToastHost() {
  const shown = useSyncExternalStore(
    (listener) => (toastListeners.add(listener), () => void toastListeners.delete(listener)),
    () => toasts,
  );
  if (!shown.length) return null;
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 12, right: 12, bottom: 12, gap: 6, zIndex: 60 }}>
      {shown.map((toast) => (
        <View
          key={toast.id}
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
let pageOpener: ((path: string) => void) | null = null;
export function setPageOpener(opener: ((path: string) => void) | null) {
  pageOpener = opener;
}
export function openPage(path: string) {
  if (pageOpener) pageOpener(path);
  else void orcaFrame().plugin.request("adapter.open-file", { path }).catch(() => {});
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
    if (/^L\d+(?:-L?\d+)?$/i.test(fragment)) toastApi.show("The file opened, but Orca can't jump to a line yet.");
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
    return purify.sanitize(marked.parse(children ?? "", { async: false, gfm: true }) as string, {
      FORBID_TAGS: ["style", "form", "input"],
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

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
      <ActivityIndicator color={colors.foregroundMuted} />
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
}

export function SettingsCard({ children }: { children: ReactNode; testID?: string }) {
  return <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.surface1, overflow: "hidden" }}>{children}</View>;
}

export function SettingsRow({ label, hint, error, children }: SettingsRowProps) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderBottomWidth: 1, borderColor: colors.border }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.foreground, fontSize: 13 }}>{label}</Text>
        {hint ? <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{hint}</Text> : null}
        {error ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>{error}</Text> : null}
      </View>
      {children}
    </View>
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
        style={({ pressed }: { pressed: boolean }) => ({ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4, backgroundColor: colors.accent, opacity: pressed || disabled ? 0.7 : 1 })}
      >
        <Text style={{ color: colors.accentForeground, fontSize: 12, fontWeight: "600" }}>{actionLabel}</Text>
      </Pressable>
    </SettingsRow>
  );
}
