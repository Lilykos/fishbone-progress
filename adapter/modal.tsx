// The modal dialog (#301 split of ui.tsx): portal layer, focus trap,
// inert/aria-hidden background sync, and focus restoration. Live regions
// are portalled outside the inert background (live-region.ts, toast.tsx)
// so announcements are still heard while a dialog is open.
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { orcaTheme } from "./client.tsx";
import { Icon } from "./controls.tsx";
import { liveRegionHost } from "./live-region.ts";

const colors = orcaTheme.colors;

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
          {/* A 16px icon with 4px padding was a 24px target (#301); the close
              hit area is at least 44x44, centred on the same icon. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={() => onOpenChange(false)}
            style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 4 }}
          >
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
const inertBeforeModal = new Map<HTMLElement, { inert: boolean; inertAttribute: boolean; ariaHidden: string | null }>();
let modalBodyObserver: MutationObserver | null = null;

function syncModalBackground() {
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
        const first = focusable[0]!;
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
