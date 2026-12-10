import { openExternalUrl, type PluginWorkspacePanelProps, useRpc } from "@getpaseo/plugin/client";
import { copyText, Icon, Markdown, openPage, type PageTarget, useToast } from "@getpaseo/plugin/client/ui";
import { createRef, type RefObject } from "react";
import { Platform, Text, View } from "react-native";
import { type Attachment, attachmentIcon, canPreview, isFolder, isPage, opensOnHost, previewKind, shortName } from "../shared/attachments";
import { localLinkTarget } from "../shared/markdown";
import { errorText } from "./errors";
import { PressableRow } from "./row";
import { openDeliverable } from "../shared/rpc";
import { messages as m } from "./i18n";
import { orcaFrame } from "../adapter/client-core";

export { type Attachment, attachmentIcon, deliverableAttachment, isPage, questionAttachments, shortName, ticketSourceAttachment } from "../shared/attachments";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// Shown in Paseo's preview dialog rather than handed to another app.
export function isPreviewable(attachment: Attachment): boolean {
  return canPreview(attachment, { browser: Platform.OS === "web" });
}

// An HTML page, which the panel draws in its own static preview. `isPage` also
// covers a PDF, which opens in Orca's own viewer from its row's link instead.
export function isHtmlPage(attachment: Attachment): boolean {
  return !isFolder(attachment) && previewKind(attachment.path ?? "") === "html";
}

// Whether Open hands it to the host's default app. The server makes the same
// check on the file itself.
export function isHostOpenable(attachment: Attachment): boolean {
  return Boolean(attachment.path) && !isFolder(attachment) && opensOnHost(attachment.path!);
}

// Full path on the daemon host for a stored path. `root` is the worktree
// root the dashboard was read from, not the workspace directory.
// Exported for tests.
export function absolutePath(path: string, root: string): string {
  if (path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path)) return path;
  const base = root.replace(/[\\/]+$/, "");
  return path === "./" ? `${base}/` : `${base}/${path}`;
}

export function useAttachmentOpener({
  workspaceId,
  workspaceDirectory,
  runId,
  onPreview,
}: {
  workspaceId: string;
  workspaceDirectory: string;
  // Reading an earlier run's file: its deliverable ids live in that run.
  runId?: number;
  onPreview?(attachment: Attachment): void;
}) {
  const toast = useToast();
  const openOnHostRpc = useRpc(openDeliverable);
  async function copyPath(attachment: Attachment, prefix = "") {
    try {
      await copyText(absolutePath(attachment.path!, workspaceDirectory));
      toast.show(`${prefix}${m.copyPathDone}`, { variant: prefix ? "warning" : "success" });
    } catch {
      toast.error(m.copyPathFailure);
    }
  }
  async function openOnHost(attachment: Attachment, verifiedPath?: string) {
    try {
      await openOnHostRpc({ workspaceId, workspaceDirectory, ref: attachment.ref, ...(runId === undefined ? {} : { runId }) });
      // What opens is the plugin's own copy of the validated bytes, not the file
      // the row names, so the receipt says so.
      toast.show(m.openedCopy(attachment.title), { variant: "success" });
    } catch (error) {
      await copyPath(verifiedPath ? { ...attachment, path: verifiedPath } : attachment, `${errorText(error, m.openFailure)}. `);
    }
  }
  async function openInOrca(attachment: Attachment, verifiedPath?: string) {
    try {
      // The reference, so the worker resolves the copy this dashboard owns: a
      // deliverable recorded from another worktree lives in the attachments, and
      // its recorded path is outside the workspace (#153). `path` stays as the
      // fallback for an attachment the log names no reference for.
      const result = (await orcaFrame().plugin.request("adapter.open-file", {
        ...(attachment.ref ? { ref: attachment.ref, ...(runId === undefined ? {} : { runId }), ...(attachment.addedAt ? { addedAt: attachment.addedAt } : {}) } : {}),
        path: absolutePath(verifiedPath ?? attachment.path!, workspaceDirectory),
      })) as { opened?: boolean } | null;
      if (result?.opened !== true) throw new Error(m.openFailure);
      toast.show(m.opened(attachment.title), { variant: "success" });
    } catch {
      toast.error(m.openFailure);
    }
  }
  async function open(attachment: Attachment) {
    if (attachment.url) {
      try {
        // #309: links open through the host's external opener. Upstream's
        // `navigation.openBrowser` branch is gone: the Orca host never
        // supplied it (adapter/host.tsx), so it could never run here.
        await openExternalUrl(attachment.url);
      } catch {
        toast.error(m.linkFailure);
      }
      return;
    }
    // An HTML page opens in the panel's own static preview, read by the
    // dashboard, run and reference rather than by the recorded path: a report
    // repaired into the dashboard's attachments — or one in a finished run,
    // whose record keeps the path it was given — is read from its copy (#112
    // review). A phone opens the row's own Markdown link instead. A PDF opens by
    // reference on the web and keeps its link on a phone.
    if (isHtmlPage(attachment)) {
      if (Platform.OS === "web") openPage(pageTarget(attachment, workspaceDirectory, runId));
      return;
    }
    // A PDF has no in-panel preview, so the row opens it in an Orca tab, by
    // reference, so the worker resolves a copy this dashboard owns — the row used
    // to do nothing here (#153). On a phone the row's own link does it, exactly
    // once: firing this too would open the file twice.
    if (isPage(attachment)) {
      if (Platform.OS === "web") await openInOrca(attachment);
      return;
    }
    if (onPreview && isPreviewable(attachment)) {
      onPreview(attachment);
      return;
    }
    if (isHostOpenable(attachment)) await openOnHost(attachment);
    else await copyPath(attachment, `${m.openRefused}. `);
  }
  return { open, openOnHost, openInOrca, copyPath };
}

export const ATTACHMENT_ROW = { gap: 2, paddingVertical: 3, lineHeight: 17 };

const PAGE_LINK_FILL = Array(200).fill("████").join(" ");

// A Paseo Markdown link to a local file is the only way a plugin can open a tab,
// so a page's row holds a link to the page. On a phone the link covers the row,
// almost clear, because iOS ignores a view under 1% opaque. In a browser it stays
// hidden and the row clicks it, so the row stays one keyboard stop.
function PageLink({ link, path }: { link: RefObject<View | null>; path: string }) {
  const target = localLinkTarget(path);
  if (Platform.OS === "web") {
    return (
      <View ref={link} style={{ display: "none" }}>
        <Markdown>{`[page](${target})`}</Markdown>
      </View>
    );
  }
  return (
    <View style={{ position: "absolute", top: 0, bottom: 0, start: 0, end: 0, overflow: "hidden", opacity: 0.011 }}>
      <Markdown>{`[${PAGE_LINK_FILL}](${target})`}</Markdown>
    </View>
  );
}

// The page a row opens: its recorded path (what a notice names and Copy copies)
// and the reference the worker reads it by.
export function pageTarget(attachment: Attachment, root: string, runId?: number): PageTarget {
  return {
    ...(attachment.path ? { path: absolutePath(attachment.path, root) } : {}),
    ref: attachment.ref,
    ...(runId === undefined ? {} : { runId }),
    ...(attachment.addedAt ? { addedAt: attachment.addedAt } : {}),
  };
}

// The plugin compiles without the DOM's types.
type LinkElement = { querySelector(selector: string): { click(): void } | null };
let clickingPageLink = false;

// Opens a page row's link from the row's press, and is false for the press that
// click sends back to the row, which the first one already handled. On a phone
// the press landed on the link itself.
// Exported for tests.
export function followPageLink(link: RefObject<View | null>): boolean {
  if (Platform.OS !== "web") return true;
  if (clickingPageLink) return false;
  clickingPageLink = true;
  try {
    (link.current as unknown as LinkElement | null)?.querySelector("a")?.click();
  } finally {
    clickingPageLink = false;
  }
  return true;
}

function pageLinkRef(attachment: Attachment): RefObject<View | null> | null {
  // A browser opens an HTML page through `openPage`, which carries the reference
  // the worker reads; only a phone needs the row's own link. A PDF on a browser
  // asks the worker by reference too now (#153): its row used to click a link to
  // the recorded path, which for a deliverable copied into this dashboard's
  // attachments is outside the workspace and was refused, so the row did nothing.
  const needed = isPage(attachment) && Platform.OS !== "web";
  return needed ? createRef<View>() : null;
}

// A question's attachments as pressable rows.
// Drawn in dialogs and the popover (surface1) unless `onSurface1` is false.
// `onOpen` also gets the whole list, so a preview can step through its siblings.
// `root` is the worktree root their paths are relative to.
export function AttachmentList({
  colors,
  attachments,
  root,
  onOpen,
  onSurface1 = true,
}: {
  colors: Colors;
  attachments: Attachment[];
  root: string;
  onOpen(attachment: Attachment, group: Attachment[]): void;
  onSurface1?: boolean;
}) {
  if (!attachments.length) return null;
  return (
    <View style={{ gap: ATTACHMENT_ROW.gap }}>
      {attachments.map((attachment) => {
        const link = pageLinkRef(attachment);
        return (
          <PressableRow
            key={attachment.ref}
            colors={colors}
            onSurface1={onSurface1}
            accessibilityRole={attachment.url ? "link" : "button"}
            accessibilityLabel={m.openItem(attachment.title)}
            onPress={() => {
              if (link && !followPageLink(link)) return;
              onOpen(attachment, attachments);
            }}
            style={{
              flexDirection: "row",
              gap: 6,
              alignItems: "center",
              paddingVertical: ATTACHMENT_ROW.paddingVertical,
              paddingHorizontal: 4,
              marginHorizontal: -4,
              borderRadius: 4,
            }}
          >
            {/* A 14px slot, like a section icon, so the title lines up with the heading above. */}
            <View style={{ width: 14, alignItems: "center" }}>
              <Icon name={attachmentIcon(attachment)} size={12} color={colors.foregroundMuted} />
            </View>
            {/* The row is the target, so nothing in it is styled as a link. */}
            <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foreground, fontSize: 12, lineHeight: ATTACHMENT_ROW.lineHeight }}>
              {attachment.title}
            </Text>
            {shortName(attachment) !== attachment.title ? (
              <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: colors.foregroundMuted, fontSize: 11, lineHeight: 16 }}>
                {shortName(attachment)}
              </Text>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            {link ? <PageLink link={link} path={absolutePath(attachment.path!, root)} /> : null}
          </PressableRow>
        );
      })}
    </View>
  );
}
