// Toasts and their live regions (#301 split of ui.tsx): the visible
// bubbles are presentational (aria-hidden); the polite/assertive
// announcers live in the body-level host (live-region.ts) so a modal's
// inert background cannot hide them, and stay mounted across re-renders
// so a poll announces nothing new.
import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Text, View } from "react-native";
import { orcaTheme } from "./client.tsx";
import { opaqueSurface } from "../client/surfaces.ts";
import { liveRegionHost } from "./live-region.ts";

const colors = orcaTheme.colors;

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
            // #241: opaque, so text behind a toast does not show through a see-through card.
            ...opaqueSurface(colors),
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
