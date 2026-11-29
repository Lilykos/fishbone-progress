import { type PluginWorkspacePanelProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import React, { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { previewKind } from "../shared/attachments";
import { previewDeliverable } from "../shared/rpc";
import { flattenHeadings, dropTitle, markdownExcerpt, textExcerpt } from "../shared/markdown";
import { type Attachment, absolutePath, followPageLink, PageLink, pageLinkRef } from "./attachments";
import { PressableRow } from "./row";
import { SourceLink, sourceOpens } from "./ticket-origin";
import { errorText } from "./errors";
import { messages as m } from "./i18n";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

const WRITE_UP_HEADING = 5;
const EXCERPT_CHARS = 280;

// What the ticket is: the start of its write-up in a quiet inset, with the
// rest a press away. A link or a file that isn't text shows only its name.
export function WriteUp({
  colors,
  source,
  workspaceId,
  workspaceDirectory,
  runId,
  onOpen,
}: {
  colors: Colors;
  source: Attachment;
  workspaceId: string;
  workspaceDirectory: string;
  runId?: number;
  onOpen(attachment: Attachment, group: Attachment[]): void;
}) {
  const fetchPreview = useRpc(previewDeliverable);
  const readable = Boolean(source.path && previewKind(source.path) === "text");
  // The same query as the preview dialog, so opening the file after reading here is instant.
  const preview = useQuery({
    queryKey: ["progress", "preview", workspaceId, runId ?? "current", source.ref, source.path, source.addedAt ?? ""],
    queryFn: () => fetchPreview({ workspaceId, workspaceDirectory, ref: source.ref, ...(runId === undefined ? {} : { runId }) }),
    staleTime: 30_000,
    enabled: readable,
  });
  const [all, setAll] = useState(false);
  const data = preview.data;
  const parts = useMemo(() => {
    if (data?.kind === "markdown") {
      const excerpt = markdownExcerpt(data.markdown, EXCERPT_CHARS);
      return {
        markdown: true,
        excerpt: flattenHeadings(excerpt.text, WRITE_UP_HEADING),
        whole: flattenHeadings(dropTitle(data.markdown), WRITE_UP_HEADING),
        more: excerpt.more,
        truncated: data.truncated,
      };
    }
    if (data?.kind === "text") {
      const excerpt = textExcerpt(data.text, EXCERPT_CHARS);
      return { markdown: false, excerpt: excerpt.text, whole: data.text, more: excerpt.more, truncated: data.truncated };
    }
    return null;
  }, [data]);
  const shown = parts ? (all ? parts.whole : parts.excerpt) : "";
  const link = pageLinkRef(source);
  const muted = { color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 } as const;
  return (
    <View style={{ gap: 12, padding: 14, borderRadius: 8, backgroundColor: colors.surface0 }}>
      {shown.trim() ? (
        parts?.markdown ? (
          <Markdown>{shown}</Markdown>
        ) : (
          <Text selectable style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}>
            {shown}
          </Text>
        )
      ) : null}
      {all && parts?.truncated ? <Text style={muted}>{m.truncatedText}</Text> : null}
      {preview.error ? <Text style={muted}>{m.readError(errorText(preview.error, m.unknownError))}</Text> : null}
      {/* The file on the left, opening it whole; expanding in place on the right. */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {/* The dialog's source gets #110's link treatment, drawn by the same
            component as the row's, and still opens what it always did. */}
        {source.path && !sourceOpens({ path: source.path }, workspaceDirectory) ? (
          // A file outside the workspace: named, not a link, as on the row (owner report).
          <Text selectable style={muted}>{source.title}</Text>
        ) : (
        <SourceLink
          colors={colors}
          source={source}
          label={source.title}
          onPress={() => {
            if (link && !followPageLink(link)) return;
            onOpen(source, [source]);
          }}
        >
          {link ? <PageLink link={link} path={absolutePath(source.path!, workspaceDirectory)} /> : null}
        </SourceLink>
        )}
        <View style={{ flex: 1 }} />
        {parts?.more ? <TextButton colors={colors} label={all ? m.showLess : m.readMore} onPress={() => setAll(!all)} expanded={all} /> : null}
      </View>
    </View>
  );
}

// A quiet text button for the inset's footer: muted, tinted on hover.
function TextButton({
  colors,
  icon,
  label,
  accessibilityLabel,
  onPress,
  grow = false,
  expanded,
  children,
}: {
  colors: Colors;
  icon?: string;
  label: string;
  accessibilityLabel?: string;
  onPress(): void;
  grow?: boolean;
  expanded?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <PressableRow
      colors={colors}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-expanded={expanded}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 3,
        paddingHorizontal: 6,
        marginHorizontal: -6,
        borderRadius: 4,
        flexShrink: grow ? 1 : 0,
        minWidth: 0,
      }}
    >
      {icon ? <Icon name={icon} size={12} color={colors.foregroundMuted} /> : null}
      <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17, fontWeight: "500" }}>
        {label}
      </Text>
      {children}
    </PressableRow>
  );
}
