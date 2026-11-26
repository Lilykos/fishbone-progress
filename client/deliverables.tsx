import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import React, { useState } from "react";
import { Platform, Text, View } from "react-native";
import type { Deliverable } from "../shared/dashboard";
import { opensInTab } from "../shared/attachments";
import { localLinkTarget } from "../shared/markdown";
import {
  type Attachment,
  absolutePath,
  attachmentIcon,
  deliverableAttachment,
  followPageLink,
  PageLink,
  pageLinkRef,
  shortName,
  useAttachmentOpener,
} from "./attachments";
import { formatClientAgo } from "./i18n";
import { ReviewControls } from "./review";
import { PressScale } from "./motion";
import { raised } from "./surfaces";
import { StackedDialog } from "./dialog-stack";
import { galleryFiles } from "./preview";
import { PressableRow } from "./row";
import { ShowMoreRow, usePaged } from "./show-more";
import { useProgressLanguage } from "./language";

export { absolutePath } from "./attachments";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];
type Navigation = PluginWorkspacePanelProps["navigation"];

const ROW_GAP = 8;
const BUTTON_PAIR_GAP = 4;
// The compact list draws at most three; its count says how many are waiting.
const REVIEW_STRIP_MAX = 3;
const TAP_AREA_FILL = Array(8).fill("████").join(" ");

// The Deliverables tab: newest first, 10 at a time (see usePaged).
export function DeliverablesList({
  colors,
  deliverables,
  now,
  workspaceId,
  workspaceDirectory,
  navigation,
}: {
  colors: Colors;
  now: number;
  deliverables: Deliverable[];
  workspaceId: string;
  workspaceDirectory: string;
  navigation: Navigation;
}) {
  const [previewing, setPreviewing] = useState<Attachment | null>(null);
  const { open, copyPath } = useAttachmentOpener({ workspaceId, workspaceDirectory, navigation, onPreview: setPreviewing });
  const paged = usePaged(deliverables);
  return (
    <View>
      {paged.shown.map((deliverable, index) => (
        <DeliverableRow
          key={deliverable.id}
          colors={colors}
          deliverable={deliverable}
          now={now}
          workspaceId={workspaceId}
          workspaceDirectory={workspaceDirectory}
          divider={index > 0}
          open={open}
          copyPath={copyPath}
        />
      ))}
      <ShowMoreRow colors={colors} total={deliverables.length} paged={paged} />
      <StackedDialog
        colors={colors}
        now={now}
        onClose={() => setPreviewing(null)}
        context={{ workspaceId, workspaceDirectory, navigation }}
        root={previewing ? { kind: "preview", attachment: previewing, group: galleryFiles(deliverables.map(deliverableAttachment)), fullScreen: false } : null}
      />
    </View>
  );
}

// The newest outputs still waiting for a first look (#53), near the top of the
// panel: a deliverable the owner has not seen is not something to go looking for
// in another tab. Kept out of the history card, so collapsing that card hides
// none of it. A recorded changes request leaves the strip (it is with the agent)
// and stays visible in the Deliverables tab.
export function ReviewableOutputs({
  colors,
  deliverables,
  now,
  workspaceId,
  workspaceDirectory,
  navigation,
}: {
  colors: Colors;
  now: number;
  deliverables: Deliverable[];
  workspaceId: string;
  workspaceDirectory: string;
  navigation: Navigation;
}) {
  const { messages: m } = useProgressLanguage();
  const [previewing, setPreviewing] = useState<Attachment | null>(null);
  const { open, copyPath } = useAttachmentOpener({ workspaceId, workspaceDirectory, navigation, onPreview: setPreviewing });
  const awaiting = deliverables.filter((deliverable) => deliverable.review === undefined);
  const waiting = awaiting.slice(0, REVIEW_STRIP_MAX);
  // Nothing waiting for a first look: the strip has nothing to say, so it draws nothing.
  if (!waiting.length) return null;
  return (
    <View style={{ margin: 12, marginBottom: 0, borderRadius: 6, overflow: "hidden", ...raised(colors) }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 6 }}>
        <Icon name="Package" size={13} color={colors.foregroundMuted} />
        <Text style={{ flex: 1, color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, fontWeight: "600" }}>{m.reviewHeading}</Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, fontVariant: ["tabular-nums"] }}>{awaiting.length}</Text>
      </View>
      {waiting.map((deliverable) => (
        <DeliverableRow
          key={deliverable.id}
          colors={colors}
          deliverable={deliverable}
          now={now}
          workspaceId={workspaceId}
          workspaceDirectory={workspaceDirectory}
          divider
          compact
          open={open}
          copyPath={copyPath}
        />
      ))}
      <StackedDialog
        colors={colors}
        now={now}
        onClose={() => setPreviewing(null)}
        context={{ workspaceId, workspaceDirectory, navigation }}
        root={previewing ? { kind: "preview", attachment: previewing, group: galleryFiles(waiting.map(deliverableAttachment)), fullScreen: false } : null}
      />
    </View>
  );
}

// One deliverable wherever it is drawn: what opens it and its file actions in the
// row, and the owner's review underneath it, so a review press never opens the
// file as well. `compact` is the To review strip's calm row: the title and one
// Review press, with the file actions left to the tab (fix round 1, F3).
function DeliverableRow({
  colors,
  deliverable,
  now,
  workspaceId,
  workspaceDirectory,
  divider,
  compact = false,
  open,
  copyPath,
}: {
  colors: Colors;
  deliverable: Deliverable;
  now: number;
  workspaceId: string;
  workspaceDirectory: string;
  divider: boolean;
  compact?: boolean;
  open(attachment: Attachment): void | Promise<void>;
  copyPath(attachment: Attachment, prefix?: string): void | Promise<void>;
}) {
  const { messages: m, locale } = useProgressLanguage();
  const attachment = deliverableAttachment(deliverable);
  const tab = opensInTab(attachment, { platform: Platform.OS });
  const link = pageLinkRef(attachment);
  return (
    <View style={{ borderTopWidth: divider ? 1 : 0, borderTopColor: colors.border }}>
      <PressableRow
        colors={colors}
        accessibilityRole={deliverable.url ? "link" : "button"}
        accessibilityLabel={m.openItem(deliverable.title)}
        onPress={() => {
          if (link && !followPageLink(link)) return;
          void open(attachment);
        }}
        style={{
          flexDirection: "row",
          gap: ROW_GAP,
          paddingHorizontal: 10,
          paddingVertical: 8,
        }}
      >
        {/* Optical: centers the 14px icon on the 18px title line. */}
        <View style={{ paddingTop: 2 }}>
          <Icon name={attachmentIcon(attachment)} size={14} color={colors.foregroundMuted} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          {/* What the agent found is the headline; the row itself is what opens. */}
          <Text numberOfLines={3} style={{ color: colors.foreground, fontSize: 13, lineHeight: 18 }}>
            {deliverable.title}
          </Text>
          {/* Just the name, ticket and age. The full path is one press of Copy away. */}
          {compact ? null : (
            <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
              {[shortName(attachment), deliverable.ticketLabel ?? deliverable.ticketId, formatClientAgo(locale, deliverable.addedAt, now)]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          )}
        </View>
        {/* Under Copy, so Copy still takes its own presses. */}
        {link ? <PageLink link={link} path={absolutePath(deliverable.path!, workspaceDirectory)} /> : null}
        {tab && !compact ? (
          <TabButton colors={colors} label={m.openInTab(deliverable.title)} target={localLinkTarget(absolutePath(deliverable.path!, workspaceDirectory))} />
        ) : null}
        {compact ? null : deliverable.path ? (
          // Optical: the 22px button centers on the 18px title line.
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={m.copyItemPath(deliverable.title)}
            hitSlop={tab ? { top: 6, bottom: 6, left: BUTTON_PAIR_GAP / 2, right: 6 } : 6}
            outerStyle={{ marginTop: -2 }}
            onPress={() => void copyPath(attachment)}
            // A step above the row's own hover tint (surface1), so it reads as its own target.
            style={({ pressed, hovered }) => ({
              padding: 4,
              borderRadius: 4,
              backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
            })}
          >
            <Icon name="Copy" size={14} color={colors.foregroundMuted} />
          </PressScale>
        ) : (
          <View style={{ paddingTop: 2 }}>
            <Icon name="ExternalLink" size={14} color={colors.foregroundMuted} />
          </View>
        )}
      </PressableRow>
      {/* The owner's verdict, under the row rather than inside it: a review press
          is never also a press that opens the file. */}
      <View style={{ paddingHorizontal: 10, paddingStart: 10 + 14 + ROW_GAP, paddingBottom: 8 }}>
        <ReviewControls
          colors={colors}
          workspaceId={workspaceId}
          deliverableId={deliverable.id}
          title={deliverable.title}
          addedAt={deliverable.addedAt}
          review={deliverable.review}
          variant={compact ? "collapsed" : "inline"}
        />
      </View>
    </View>
  );
}

function keepPressFromRow() {}

// A Paseo Markdown link to a local file is the only way a plugin can open a tab.
// A browser sends touches to a clear view; iOS ignores a view under 1% opaque.
function TabButton({ colors, label, target }: { colors: Colors; label: string; target: string }) {
  const linkTakesFocus = Platform.OS === "web";
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      focusable={!linkTakesFocus}
      outerStyle={{ marginTop: -2, marginEnd: BUTTON_PAIR_GAP - ROW_GAP, alignSelf: "flex-start" }}
      onPress={keepPressFromRow}
      style={({ pressed, hovered }) => ({
        padding: 4,
        borderRadius: 4,
        overflow: "hidden",
        backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
      })}
    >
      <Icon name="Maximize2" size={14} color={colors.foregroundMuted} />
      <View style={{ position: "absolute", top: -24, start: -24, width: 72, height: 72, opacity: Platform.OS === "web" ? 0 : 0.011 }}>
        <Markdown>{`[${TAP_AREA_FILL}](${target})`}</Markdown>
      </View>
    </PressScale>
  );
}
