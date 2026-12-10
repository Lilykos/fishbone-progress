// Orca stand-in for `@getpaseo/plugin/client/ui`: the components upstream's
// client imports, drawn with react-native-web in Orca's theme colors.
//
// #301: this file is only a barrel. Each concern lives in its own module —
// modal.tsx (dialog, focus trap, inert background), toast.tsx (toasts,
// announcer/live regions, copyText), markdown.tsx, controls.tsx (Icon,
// settings controls, Switch/RadioCards, BorderedButton), page.tsx
// (sanitized page preview) — over the shared styles.ts (the one style
// injection helper), live-region.ts and reduced-motion.ts (the canonical
// reduced-motion hook; client/motion.tsx re-exports it, sibling T03).
// Import sites keep coming here, so nothing churns.
import "./styles.ts";

export { FlatList, ScrollView, TextInput } from "react-native";

export { Icon, SettingsCard, SettingsRow, Switch, RadioCards, SettingsAction, BorderedButton, borderedButtonStyle } from "./controls.tsx";
export type { IconProps, SettingsRowProps, SwitchProps, RadioCardOption, RadioCardsVariant, RadioCardsProps, BorderedButtonProps, BorderedButtonStyleOptions } from "./controls.tsx";

export { Modal } from "./modal.tsx";
export type { ModalProps, ModalContentProps } from "./modal.tsx";

export { Announcer, ToastHost, toastApi, useToast, copyText } from "./toast.tsx";
export type { ToastVariant, ToastOptions } from "./toast.tsx";

export { Markdown } from "./markdown.tsx";

export { PAGE_SANDBOX, PAGE_POLICY, pageDocument, PageFrame, setPageOpener, openPage } from "./page.tsx";
export type { PageTarget } from "./page.tsx";

export { ensurePageStyle, FOCUS_STYLE, SCROLLBAR_STYLE } from "./styles.ts";
export { useReducedMotion } from "./reduced-motion.ts";
