import { type PluginWorkspacePanelProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, type LayoutChangeEvent, Platform, Pressable, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { ATTACHMENT_ROW, type Attachment, AttachmentList, isHostOpenable, isPreviewable } from "./attachments";
import { errorText } from "./errors";
import { folderAttachments, isFolder, isPieced, previewKind } from "../shared/attachments";
import { canOpenOnHost, previewDeliverable, readDeliverablePiece } from "../shared/rpc";
import { LoadingMark, PressScale } from "./motion";
import { imageOutline, stateInk } from "./surfaces";
import { FileChangedError, loadPieces } from "./pieces";
import { videoRatio, VideoPlayer } from "./video";
import { messages as m } from "./i18n";
import { focus, FullScreenImage } from "./preview-fullscreen";
import { BackButton, DialogButton, Stepper } from "./preview-actions";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// The other previewable files beside this one (a question's images, a ticket's
// screenshots), for Previous and Next. Only shown when there's more than one.
interface Gallery {
  items: Attachment[];
  onSelect(attachment: Attachment): void;
}

export function galleryFiles(group: Attachment[]): Attachment[] {
  return group.filter((attachment) => isPreviewable(attachment) && !isFolder(attachment));
}

type PreviewProps = {
  colors: Colors;
  attachment: Attachment;
  workspaceId: string;
  workspaceDirectory: string;
  // Reading an earlier run's file: its deliverable ids live in that run.
  runId?: number;
  onOpenOnHost(path?: string): void;
  onOpenInOrca(path?: string): void;
  onCopyPath(path?: string): void;
  onBack?(): void;
  gallery?: Gallery;
  onOpenEntry(attachment: Attachment, group: Attachment[]): void;
};

// `onLong` says when the file is too tall for the dialog, so the host turns off
// its own scrolling and the file scrolls with the actions pinned below.
export function PreviewContent({
  colors,
  attachment,
  workspaceId,
  workspaceDirectory,
  runId,
  onOpenOnHost,
  onOpenInOrca,
  onCopyPath,
  onBack,
  gallery,
  onOpenEntry,
  onLong,
  ownScroll,
  fullScreen,
  leftFullScreen,
  onFullScreen,
}: PreviewProps & {
  onLong(long: boolean): void;
  ownScroll: boolean;
  fullScreen: boolean;
  leftFullScreen: boolean;
  onFullScreen(on: boolean): void;
}) {
  const fetchPreview = useRpc(previewDeliverable);
  const readPiece = useRpc(readDeliverablePiece);
  const checkHost = useRpc(canOpenOnHost);
  const queryClient = useQueryClient();
  const canOpen =
    useQuery({
      queryKey: ["progress", "can-open", workspaceId],
      queryFn: () => checkHost({ workspaceId, workspaceDirectory }),
      staleTime: Infinity,
    }).data?.canOpen === true && isHostOpenable(attachment);
  const loadingKey = (target: Attachment) => ["progress", "preview-loading", workspaceId, runId ?? "current", target.ref, target.path, target.addedAt ?? ""];
  const previewQuery = (target: Attachment) => ({
    queryKey: ["progress", "preview", workspaceId, runId ?? "current", target.ref, target.path, target.addedAt ?? ""],
    // An image or video's shape is measured here and cached with it, not held in
    // this component: Paseo remounts it when `onLong` flips the host's scrolling,
    // and a remount that forgot the shape fell back to 16:10, flipped `long` back,
    // and so on, so a tall image made the dialog jump between two sizes until closed.
    queryFn: async () => {
      const data = await fetchPreview({ workspaceId, workspaceDirectory, ref: target.ref, ...(runId === undefined ? {} : { runId }) });
      if (data.kind === "image") return { ...data, ...(await imageSize(data.dataUri)) };
      if (data.kind !== "video") return data;
      queryClient.setQueryData(loadingKey(target), 0);
      const blob = await loadPieces({
        bytes: data.bytes,
        mimeType: data.mimeType,
        readPiece: (offset) => readPiece({ workspaceId, workspaceDirectory, ref: target.ref, offset, ...(runId === undefined ? {} : { runId }) }),
        onProgress: (loaded) => queryClient.setQueryData(loadingKey(target), loaded / data.bytes),
      });
      return { ...data, blob, ratio: await videoRatio(blob) };
    },
    staleTime: isPieced(previewKind(target.path ?? "")) ? Infinity : 30_000,
    gcTime: 30_000,
    // A file that's missing, too large or outside the worktree fails the same way
    // every time, so the reason shows at once instead of after seconds of retries.
    retry: false,
  });
  // Stepping to another file keeps this one on screen (dimmed) until the next loads,
  // so the dialog doesn't collapse to a spinner and back.
  const preview = useQuery({ ...previewQuery(attachment), placeholderData: (previous, previousQuery) =>
    previousQuery?.queryKey[2] === workspaceId && previousQuery.queryKey[3] === (runId ?? "current") ? previous : undefined });
  const stepping = preview.isPlaceholderData;
  const loading = useQuery({ queryKey: loadingKey(attachment), queryFn: () => 0, enabled: false }).data;
  // Load the next file in the direction of travel ahead of time, so stepping is
  // instant without holding both neighbors in memory.
  const items = gallery?.items ?? [];
  const index = items.findIndex((item) => item.ref === attachment.ref);
  const lastIndex = useRef(index);
  useEffect(() => {
    if (index < 0 || items.length < 2) return;
    const step = (lastIndex.current - index + items.length) % items.length === 1 ? -1 : 1;
    lastIndex.current = index;
    const next = items[(index + step + items.length) % items.length]!;
    if (!isPieced(previewKind(next.path ?? ""))) void queryClient.prefetchQuery(previewQuery(next));
  }, [attachment.ref, items.length]);
  // Previous and Next, wrapping at the ends. Left and right arrows do the same.
  const step = (offset: number) => gallery?.onSelect(items[(index + offset + items.length) % items.length]!);
  const inGallery = index >= 0;
  const canStep = inGallery && items.length > 1;
  useArrowKeys(canStep ? step : null);
  // Next has focus when the preview opens, so Enter or Space moves on too.
  const nextButton = useRef<View>(null);
  const fullScreenButton = useRef<View>(null);
  // Leaving full screen puts focus back on the Full screen button without the ring
  // Esc would draw, which read as if the arrows now acted on it. Set during render so
  // the ring never paints, and from `leftFullScreen` because leaving can remount this.
  const [quiet, setQuiet] = useState(leftFullScreen && !fullScreen);
  const [wasFullScreen, setWasFullScreen] = useState(fullScreen);
  if (wasFullScreen !== fullScreen) {
    setWasFullScreen(fullScreen);
    setQuiet(!fullScreen && leftFullScreen);
  }
  useEffect(() => {
    if (fullScreen) return;
    const restore = leftFullScreen && fullScreenButton.current !== null;
    if (!restore) setQuiet(false);
    focus(restore ? fullScreenButton : nextButton);
  }, [fullScreen]);
  // Screenshots and recordings vary from phone-tall to full-width; size to the real
  // file. While stepping, the dimmed one on screen keeps its shape until the next arrives.
  const aspectRatio = preview.data && "ratio" in preview.data && preview.data.ratio ? preview.data.ratio : 16 / 10;
  // A video fits the dialog whole, so the controls along its bottom stay in view
  // without scrolling. A tall image scrolls instead, to keep it readable.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // Phones and narrow windows get Paseo's bottom sheet, whose transforms would
  // keep the full-screen layer inside it.
  const fullScreenFits = Platform.OS === "web" && windowWidth >= COMPACT_BELOW;
  // By the file, not the data: while stepping, the data is still the last file's.
  const canFullScreen = fullScreenFits && previewKind(attachment.path ?? "") === "image" && preview.data?.kind === "image";
  // While stepping, the last image fills the layer until the next arrives. A file
  // that fails to load has no data at all, so full screen ends with it.
  const showsLayer = fullScreenFits && preview.data?.kind === "image";
  useEffect(() => {
    if (fullScreen && !preview.isPending && !showsLayer) onFullScreen(false);
  }, [fullScreen, preview.isPending, showsLayer]);
  const room = roomForContent(windowHeight);
  const maxMediaHeight = preview.data?.kind === "video" ? Math.min(640, Math.max(200, room)) : 640;
  const mediaFrame = { borderRadius: 6, ...imageOutline(colors), backgroundColor: colors.surface1, opacity: stepping ? 0.6 : 1 } as const;
  const mediaStyle = { width: "100%", aspectRatio, maxHeight: maxMediaHeight, ...mediaFrame } as const;
  // Markdown's height depends on the user's text size, which a plugin can't read,
  // so only a file far too tall for any size is long before it's drawn. Anything
  // else is measured, and once it's too tall it stays long: Paseo remounting the
  // content when the dialog stops scrolling, an image that fails and shrinks, or a
  // diagram that grows can't flip it back. Kept in the query cache to survive the remount.
  const longKey = ["progress", "preview-long", workspaceId, runId ?? "current", attachment.ref, attachment.path, attachment.addedAt ?? ""];
  const latched = useQuery({ queryKey: longKey, queryFn: () => false, enabled: false }).data === true;
  const data = preview.data;
  const markdown = data?.kind === "markdown" ? data.markdown : null;
  const floor = useMemo(() => (markdown === null ? 0 : markdownFloor(markdown)), [markdown]);
  const certainlyLong = floor > 2 * room;
  const lastLong = useRef(false);
  // A long file gets its own scroll area so the actions below it stay in view.
  // Short ones keep the dialog sized to them.
  const long = data?.kind === "markdown" ? (stepping ? lastLong.current : certainlyLong || latched) : estimatedHeight(data, aspectRatio, maxMediaHeight) > room;
  lastLong.current = long;
  useEffect(() => onLong(long), [long]);
  const measure =
    !long && !stepping
      ? (event: LayoutChangeEvent) => {
          if (event.nativeEvent.layout.height > room) queryClient.setQueryData(longKey, true);
        }
      : undefined;
  const fileKind = previewKind(attachment.path ?? "");
  const piecesLoading =
    isPieced(fileKind) && preview.isFetching && loading !== undefined && loading < 1 ? m.loadingPieces(fileKind, Math.floor(loading * 100)) : null;
  const caption = { color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 } as const;
  const loadingState = (
    <View style={{ alignItems: "center", gap: 8, padding: 24 }}>
      <LoadingMark color={colors.foregroundMuted} label={m.loadingPreview} />
      {piecesLoading ? <Text style={[caption, { fontVariant: ["tabular-nums"] }]}>{piecesLoading}</Text> : null}
    </View>
  );
  const truncatedNote = (paddingTop: number) => (
    <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, paddingTop }}>
      {m.truncatedText}
      {canOpen ? m.openRest : ""}
    </Text>
  );
  const content = (
    <>
      {preview.isPending ? loadingState : null}
      {preview.error ? (
        <Text accessibilityRole="alert" selectable style={{ color: stateInk(colors.statusDanger, colors), fontSize: 12, lineHeight: 18 }}>
          {m.previewError(preview.error instanceof FileChangedError ? m.fileChanged : errorText(preview.error, m.unknownError))}
        </Text>
      ) : null}
      {preview.data?.kind === "text" ? (
        <View style={{ padding: 10, borderRadius: 6, backgroundColor: colors.surface0, opacity: stepping ? 0.6 : 1 }}>
          <Text selectable style={{ color: colors.foreground, fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", fontSize: 12, lineHeight: 18 }}>
            {preview.data.text}
          </Text>
          {preview.data.truncated ? truncatedNote(8) : null}
        </View>
      ) : null}
      {/* Straight on the dialog: Paseo's code blocks and tables bring their own fills. */}
      {preview.data?.kind === "markdown" ? (
        certainlyLong && !ownScroll ? (
          loadingState
        ) : (
          <View onLayout={measure} style={{ gap: 12, opacity: stepping ? 0.6 : 1 }}>
            <Markdown>{preview.data.markdown}</Markdown>
            {preview.data.truncated ? truncatedNote(0) : null}
          </View>
        )
      ) : null}
      {preview.data?.kind === "folder" ? (
        <FolderList
          colors={colors}
          folder={attachment}
          entries={folderAttachments(attachment, preview.data.entries)}
          truncated={preview.data.truncated}
          dimmed={stepping}
          root={workspaceDirectory}
          onOpen={onOpenEntry}
        />
      ) : null}
      {preview.data?.kind === "image" ? (
        // The Full screen button is the keyboard's way in, so the image isn't a second tab stop.
        <Pressable
          disabled={!canFullScreen}
          focusable={false}
          onPress={() => onFullScreen(true)}
          style={{ width: "100%", cursor: canFullScreen ? ("zoom-in" as unknown as ViewStyle["cursor"]) : undefined }}
        >
          <Image accessibilityLabel={attachment.title} source={{ uri: preview.data.dataUri }} resizeMode="contain" style={mediaStyle} />
        </Pressable>
      ) : null}
      {preview.data?.kind === "video" ? <VideoPlayer blob={preview.data.blob} label={attachment.title} style={mediaStyle} /> : null}
    </>
  );
  // The path as a caption under the file, where it has the full width, with Copy
  // beside it so it can go into a message without leaving the dialog. A long
  // file scrolls above it, so it stays in view with the actions.
  const path =
    !preview.isPending && piecesLoading ? (
      <Text style={[caption, { fontVariant: ["tabular-nums"] }]}>{piecesLoading}</Text>
    ) : (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text selectable numberOfLines={1} ellipsizeMode="middle" style={[caption, { flex: 1, minWidth: 0 }]}>
          {attachment.path}
        </Text>
        {/* Optical: the 22px button centers on the 17px caption line without growing it. */}
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={m.copyItemPath(attachment.title)}
          disabled={stepping || preview.isPending}
          hitSlop={6}
          outerStyle={{ marginVertical: -3 }}
          onPress={() => onCopyPath(!stepping && preview.data && "path" in preview.data ? preview.data.path : undefined)}
          style={({ pressed, hovered }) => ({
            padding: 4,
            borderRadius: 4,
            backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
          })}
        >
          <Icon name="Copy" size={14} color={colors.foregroundMuted} />
        </PressScale>
      </View>
    );
  // Back on the left, Previous and Next in the middle, Open on the right.
  const actions = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ flex: 1, alignItems: "flex-start" }}>{onBack ? <BackButton colors={colors} onPress={onBack} /> : null}</View>
      {canStep ? <Stepper colors={colors} index={index} count={items.length} onStep={step} nextRef={nextButton} /> : null}
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
        {canFullScreen ? (
          // An inline outline beats Paseo's :focus-visible ring.
          <DialogButton
            ref={fullScreenButton}
            colors={colors}
            icon="Maximize2"
            accessibilityLabel={m.fullScreen}
            onPress={() => onFullScreen(true)}
            outerStyle={quiet ? { outlineWidth: 0 } : undefined}
            onBlur={() => setQuiet(false)}
          />
        ) : null}
        {preview.error ? (
          // #53: a missing, changed or unreadable file is explicit, and reading it
          // again is the owner's press; nothing re-reads or opens on its own.
          <DialogButton colors={colors} icon="RotateCw" label={m.refresh} accessibilityLabel={m.refreshPreview} onPress={() => void preview.refetch()} />
        ) : null}
        {preview.error && fileKind === "image" && isHostOpenable(attachment) ? (
          <DialogButton colors={colors} icon="ExternalLink" label={m.openInOrca} accessibilityLabel={m.openInOrca} onPress={() => onOpenInOrca(!stepping && preview.data && "path" in preview.data ? preview.data.path : undefined)} />
        ) : null}
        {canOpen ? <DialogButton colors={colors} icon="ExternalLink" label={m.open} accessibilityLabel={m.openDefault} onPress={() => onOpenOnHost(!stepping && preview.data && "path" in preview.data ? preview.data.path : undefined)} /> : null}
      </View>
    </View>
  );
  const layerShown = fullScreen && showsLayer;
  // An SVG stays sharp at any size, so only a bitmap stops at its own pixels. An
  // icon's SVG can say it's 24px wide.
  const fullScreenLayer =
    layerShown && preview.data?.kind === "image" ? (
      <FullScreenImage
        title={attachment.title}
        uri={preview.data.dataUri}
        ratio={aspectRatio}
        dimmed={stepping}
        onExit={() => onFullScreen(false)}
        naturalWidth={preview.data.dataUri.startsWith("data:image/svg+xml") ? null : preview.data.width}
      />
    ) : null;
  // Paseo's focus trap counts the controls under the layer, so Shift+Tab would
  // reach a hidden Open. Inert takes them out until full screen ends.
  const body = useRef<View>(null);
  useEffect(() => {
    if (!layerShown) return;
    const element = body.current as unknown as { setAttribute?(name: string, value: string): void; removeAttribute?(name: string): void } | null;
    element?.setAttribute?.("inert", "");
    return () => element?.removeAttribute?.("inert");
  }, [layerShown]);
  return (
    <>
      {long ? (
        <View ref={body} style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12 }}>
            {content}
          </ScrollView>
          <View style={{ marginTop: 8 }}>{path}</View>
          {actions}
        </View>
      ) : (
        <View ref={body} style={{ gap: 20 }}>
          <View style={{ gap: 8 }}>
            <View style={{ gap: 12 }}>{content}</View>
            {path}
          </View>
          {actions}
        </View>
      )}
      {fullScreenLayer}
    </>
  );
}

// Paseo draws dialogs as bottom sheets below this window width.
const COMPACT_BELOW = 720;

// Width left for content: Paseo's 520px dialog less its 24px padding each side.
const CONTENT_WIDTH = 472;
// Characters of 12px monospace per line of the text box (10px padding each side).
const CHARS_PER_LINE = Math.floor((CONTENT_WIDTH - 20) / 7.2);

const FOLDER_ROW_HEIGHT = ATTACHMENT_ROW.lineHeight + ATTACHMENT_ROW.paddingVertical * 2 + ATTACHMENT_ROW.gap;

// Roughly how tall the preview draws, including wrapped lines.
function estimatedHeight(
  data: { kind: "image" | "video" | "pdf" } | { kind: "text"; text: string } | { kind: "folder"; entries: unknown[]; truncated: boolean } | undefined,
  aspectRatio: number,
  maxMediaHeight: number,
): number {
  if (!data) return 0;
  if (data.kind === "folder") return Math.max(1, data.entries.length + (data.truncated ? 1 : 0)) * FOLDER_ROW_HEIGHT;
  if (data.kind === "pdf") return maxMediaHeight;
  if (data.kind !== "text") return Math.min(CONTENT_WIDTH / aspectRatio, maxMediaHeight);
  const lines = data.text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0);
  return lines * 18 + 20;
}

// Paseo's smallest text sizes draw no line under 13px: 9px code at 1.45, 10px
// prose at 1.4. Paseo draws every line break in Markdown, so each non-blank line
// takes at least one line.
const MIN_MARKDOWN_LINE = 12;

// Exported for tests.
export function markdownFloor(markdown: string): number {
  let lines = 0;
  for (const line of markdown.split("\n")) if (line.trim()) lines++;
  return lines * MIN_MARKDOWN_LINE;
}

function FolderList({
  colors,
  folder,
  entries,
  truncated,
  dimmed,
  root,
  onOpen,
}: {
  colors: Colors;
  folder: Attachment;
  entries: Attachment[];
  truncated: boolean;
  dimmed: boolean;
  root: string;
  onOpen(attachment: Attachment, group: Attachment[]): void;
}) {
  const caption = { color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 } as const;
  if (!entries.length) return <Text style={caption}>{m.emptyFolder(folder.title)}</Text>;
  return (
    <View style={{ gap: 8, opacity: dimmed ? 0.6 : 1 }}>
      <AttachmentList colors={colors} attachments={entries} root={root} onOpen={onOpen} />
      {truncated ? <Text style={caption}>{m.firstEntries(entries.length)}</Text> : null}
    </View>
  );
}

// An image's pixel width and its width over its height, or nulls if they can't be read.
// Read from the data because onLoad doesn't report a size for data URIs on every platform.
function imageSize(uri: string): Promise<{ width: number | null; ratio: number | null }> {
  return new Promise((resolve) => {
    Image.getSize(
      uri,
      (width, height) => resolve(width && height ? { width, ratio: width / height } : { width: null, ratio: null }),
      () => resolve({ width: null, ratio: null }),
    );
  });
}

// Height the dialog has for the preview before it must scroll: Paseo caps the card
// at 85% of the window (inside a 24px margin), less its header and padding, the
// path caption (17px after an 8px gap) and the footer (30px after a 20px gap).
// Exported for tests.
export function roomForContent(windowHeight: number): number {
  return (windowHeight - 48) * 0.85 - 57 - 48 - (8 + 17) - (20 + 30);
}

// Calls `onStep` with -1 or 1 for the left and right arrow keys, in the desktop
// app. Not while typing, nor on a focused video, whose controls seek with them.
function useArrowKeys(onStep: ((offset: number) => void) | null) {
  const latest = useRef(onStep);
  latest.current = onStep;
  const listening = Platform.OS === "web" && onStep !== null;
  useEffect(() => {
    if (!listening) return;
    const window = globalThis as unknown as {
      addEventListener(type: "keydown", listener: (event: KeyEvent) => void): void;
      removeEventListener(type: "keydown", listener: (event: KeyEvent) => void): void;
    };
    const onKeyDown = (event: KeyEvent) => {
      const offset = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      if (!offset || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (/^(VIDEO|INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? "") || event.target?.isContentEditable) return;
      event.preventDefault();
      latest.current?.(offset);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [listening]);
}

type KeyEvent = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
  target: { tagName?: string; isContentEditable?: boolean } | null;
  preventDefault(): void;
};
