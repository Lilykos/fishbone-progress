import { type PluginWorkspacePanelProps, useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useState, type ReactNode } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { LoadingMark, PressScale } from "./motion";
import { PressableRow } from "./row";
import { listFolders, setHistoryFolder, type SaveStatus } from "../shared/rpc";
import { errorText } from "./errors";
import { formatClientAgo, messages as m } from "./i18n";
import { stateInk } from "./surfaces";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

// Orca (#58): the folder the picker suggests first. Picking it is one press;
// the repo is only written once the user picks something.
const SUGGESTED_FOLDER = "progress-history";

// The save itself, for the panel: the gear's Save to repo item and its dialog share one
// save, so the item can show it is busy. The dialog closes only when a save succeeds;
// a failure keeps it open with the error and Retry.
export function useHistorySave({ workspaceId, directory, onSaved }: { workspaceId: string; directory: string; onSaved(): void }) {
  const set = useRpc(setHistoryFolder);
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (folder: string | null) => set({ workspaceId, workspaceDirectory: directory, folder }),
    onSuccess: ({ savedTo: next }) => {
      queryClient.invalidateQueries({ queryKey: ["progress", "dashboard"] });
      toast.show(next ? m.historySaved(next) : m.historyStopped, { variant: "success" });
      onSaved();
    },
    onError: (error) => toast.error(errorText(error, m.historyFailure)),
  });
}

type HistorySave = ReturnType<typeof useHistorySave>;

// Owner request: Save to repo is a gear-menu item that opens this dialog, not a row
// in the footer. Run history stays on this computer unless the repo opts in; the
// dialog says where runs go and what the last save did, and it is the only place
// that changes it. Nothing in the repo changes until a folder is picked.
export function HistoryDialog({
  colors,
  workspaceId,
  directory,
  savedTo,
  lastSave,
  open,
  save,
  onClose,
}: {
  colors: Colors;
  workspaceId: string;
  directory: string;
  savedTo: string | null;
  lastSave: SaveStatus | null;
  open: boolean;
  save: HistorySave;
  onClose(): void;
}) {
  // The result the dialog shows is the one for the folder now chosen: a status
  // from an older folder says nothing about this one.
  const last = savedTo && lastSave?.folder === savedTo ? lastSave : null;
  const busyStop = save.isPending && save.variables === null;
  const saveText = !savedTo
    ? null
    : !last
      ? m.historyNotSavedYet
      : last.ok
        ? m.historySaveOk(formatClientAgo(last.at, Date.now()))
        : last.problem === "folderUnusable"
          ? m.historySaveFailedFolder(savedTo)
          : last.problem === "writeFailed"
            ? m.historySaveFailedWrite(savedTo)
            : m.historySaveFailed(savedTo);
  // A failed attempt in this session shows its error here until the next try; the
  // saved status above is the file's, and only a success updates it.
  const failed = save.isError && !save.isPending;
  const retryable = Boolean(savedTo) && (failed || Boolean(last && !last.ok));
  const status = (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
        {savedTo ? (
          <>
            {m.historyInRepo[0]}
            <Text style={{ color: colors.foreground }}>{savedTo}</Text>
            {m.historyInRepo[1]}
          </>
        ) : (
          m.localHistory
        )}
      </Text>
      {save.isPending ? (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
          {busyStop ? m.stopping : m.saving}
        </Text>
      ) : failed ? (
        <Text accessibilityRole="alert" style={{ color: stateInk(colors.statusDanger, colors), fontSize: 12, lineHeight: 17 }}>
          {errorText(save.error, m.historyFailure)}
        </Text>
      ) : saveText ? (
        <Text
          accessibilityRole={last && !last.ok ? "alert" : undefined}
          style={{ color: last && !last.ok ? stateInk(colors.statusDanger, colors) : colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}
        >
          {saveText}
        </Text>
      ) : null}
      {savedTo ? (
        <View style={{ flexDirection: "row", gap: 4 }}>
          {retryable ? (
            <PressScale
              accessibilityRole="button"
              disabled={save.isPending}
              onPress={() => save.mutate(savedTo)}
              style={({ pressed, hovered }) => ({ alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, opacity: save.isPending ? 0.7 : 1, backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent" })}
            >
              <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.retry}</Text>
            </PressScale>
          ) : null}
          <PressScale
            accessibilityRole="button"
            disabled={save.isPending}
            onPress={() => save.mutate(null)}
            style={({ pressed, hovered }) => ({ alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, opacity: save.isPending ? 0.7 : 1, backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent" })}
          >
            <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.stopSaving}</Text>
          </PressScale>
        </View>
      ) : null}
    </View>
  );

  return (
    <HistoryFolderPicker
      key={open ? "open" : "closed"}
      colors={colors}
      workspaceId={workspaceId}
      directory={directory}
      open={open}
      start={savedTo ?? ""}
      status={status}
      onClose={onClose}
      onPick={(folder) => save.mutate(folder)}
    />
  );
}

function parentOf(path: string): string {
  return path.split("/").slice(0, -1).join("/");
}

// Browses the repo's folders on the daemon host. A new folder only needs a
// name: it's made the first time a run is saved there. The suggested folder
// is offered above the list, so a user can take it with one press without
// browsing; folder rows still only open folders.
// Exported for tests.
export function HistoryFolderPicker({
  colors,
  workspaceId,
  directory,
  open,
  start,
  status,
  onClose,
  onPick,
}: {
  colors: Colors;
  workspaceId: string;
  directory: string;
  open: boolean;
  // The folder chosen so far; browsing starts in the folder that holds it.
  start: string;
  // What the dialog says about the current choice, drawn above the folders.
  status?: ReactNode;
  onClose(): void;
  onPick(folder: string): void;
}) {
  const [at, setAt] = useState(() => parentOf(start));
  const [naming, setNaming] = useState<string | null>(null);
  const list = useRpc(listFolders);
  const listed = useQuery({
    queryKey: ["progress", "folders", workspaceId, directory, at],
    queryFn: () => list({ workspaceId, workspaceDirectory: directory, folder: at }),
    enabled: open,
  });
  const join = (name: string) => (at ? `${at}/${name}` : name);
  const crumbs = at ? at.split("/") : [];
  const close = () => {
    setNaming(null);
    setAt(parentOf(start));
    onClose();
  };
  const newName = naming?.trim().replace(/\/+$/, "") ?? "";

  return (
    <Modal
      title={m.historyFolderTitle}
      icon={<Icon name="FolderOpen" size={16} color={colors.foregroundMuted} />}
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      {/* Paseo sizes a non-scrolling dialog to 85% of the window, so let it size to
          its content; the list's own height cap keeps the buttons in view. */}
      <Modal.Content>
          {status}
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.historyFolderHint}</Text>
          {at === SUGGESTED_FOLDER ? null : (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={m.useNamedFolder(SUGGESTED_FOLDER)}
              onPress={() => onPick(SUGGESTED_FOLDER)}
              style={({ pressed, hovered }) => ({
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 8,
                paddingVertical: 5,
                borderRadius: 6,
                backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
              })}
            >
              <Icon name="FolderPlus" size={14} color={colors.foreground} />
              <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.suggestedFolder(`${SUGGESTED_FOLDER}/`)}</Text>
            </PressScale>
          )}
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2, paddingHorizontal: 4 }}>
            {[m.repoTop, ...crumbs].map((crumb, index) => (
              <React.Fragment key={index}>
                {index ? <Icon name="ChevronRight" size={12} color={colors.foregroundMuted} /> : null}
                <PressScale
                  accessibilityRole="button"
                  disabled={index === crumbs.length}
                  onPress={() => {
                    setNaming(null);
                    setAt(crumbs.slice(0, index).join("/"));
                  }}
                  style={({ pressed, hovered }) => ({
                    paddingHorizontal: 4,
                    paddingVertical: 2,
                    borderRadius: 4,
                    backgroundColor: index === crumbs.length ? "transparent" : pressed ? colors.border : hovered ? colors.surface2 : "transparent",
                  })}
                >
                  <Text
                    style={{
                      color: index === crumbs.length ? colors.foreground : colors.foregroundMuted,
                      fontSize: 12,
                      lineHeight: 16,
                      fontWeight: index === crumbs.length ? "600" : "400",
                    }}
                  >
                    {crumb}
                  </Text>
                </PressScale>
              </React.Fragment>
            ))}
          </View>

          {/* Only the list scrolls, so Use and Cancel stay in view in a big repo. */}
          <ScrollView style={{ maxHeight: 320, flexGrow: 0 }} contentContainerStyle={{ gap: 2 }}>
            {listed.isPending ? (
              <LoadingMark color={colors.foregroundMuted} label={m.loadingFolders} style={{ alignSelf: "flex-start", padding: 8 }} />
            ) : null}
            {listed.data?.folders.map((name) => (
              <PressableRow
                key={name}
                colors={colors}
                accessibilityRole="button"
                accessibilityLabel={m.openItem(name)}
                onPress={() => {
                  setNaming(null);
                  setAt(join(name));
                }}
                style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6 }}
              >
                <Icon name="Folder" size={14} color={colors.foregroundMuted} />
                <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, color: colors.foreground, fontSize: 12, lineHeight: 16 }}>
                  {name}
                </Text>
                <Icon name="ChevronRight" size={14} color={colors.foregroundMuted} />
              </PressableRow>
            ))}
            {listed.data && !listed.data.folders.length ? (
              <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16, paddingHorizontal: 8, paddingVertical: 6 }}>{m.noFolders}</Text>
            ) : null}
            {listed.error ? (
              <Text accessibilityRole="alert" style={{ color: stateInk(colors.statusDanger, colors), fontSize: 12, lineHeight: 17, paddingHorizontal: 8 }}>
                {errorText(listed.error, m.listFoldersFailure)}
              </Text>
            ) : null}
          </ScrollView>

          {naming === null ? (
            <PressScale
              accessibilityRole="button"
              onPress={() => setNaming("")}
              style={({ pressed, hovered }) => ({
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 8,
                paddingVertical: 5,
                borderRadius: 6,
                backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
              })}
            >
              <Icon name="FolderPlus" size={14} color={colors.foreground} />
              <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.newFolder}</Text>
            </PressScale>
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <TextInput
                autoFocus
                value={naming}
                onChangeText={setNaming}
                onSubmitEditing={() => {
                  if (newName) onPick(join(newName));
                }}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                accessibilityLabel={m.newFolderName}
                placeholder="progress-history"
                placeholderTextColor={colors.foregroundMuted}
                style={{
                  flex: 1,
                  color: colors.foreground,
                  fontSize: 12,
                  lineHeight: 16,
                  paddingHorizontal: 8,
                  paddingVertical: 6,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface1,
                }}
              />
              <PressScale
                accessibilityRole="button"
                disabled={!newName}
                onPress={() => onPick(join(newName))}
                style={({ pressed, hovered }) => ({
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 6,
                  backgroundColor: colors.accent,
                  opacity: !newName ? 0.5 : pressed ? 0.7 : hovered ? 0.85 : 1,
                })}
              >
                <Text style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.useNewFolder}</Text>
              </PressScale>
            </View>
          )}

          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 8 }}>
            {at ? null : <Text style={{ flex: 1, minWidth: 140, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{m.pickFolderHint}</Text>}
            <PressScale
              accessibilityRole="button"
              onPress={close}
              style={({ pressed, hovered }) => ({
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 6,
                backgroundColor: pressed ? colors.border : hovered ? colors.surface2 : "transparent",
              })}
            >
              <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.cancel}</Text>
            </PressScale>
            <PressScale
              accessibilityRole="button"
              disabled={!at}
              onPress={() => onPick(at)}
              outerStyle={{ flexShrink: 1 }}
              style={({ pressed, hovered }) => ({
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 6,
                backgroundColor: colors.accent,
                opacity: !at ? 0.5 : pressed ? 0.7 : hovered ? 0.85 : 1,
              })}
            >
              <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>
                {at ? m.useNamedFolder(crumbs[crumbs.length - 1]!) : m.useFolder}
              </Text>
            </PressScale>
          </View>
      </Modal.Content>
    </Modal>
  );
}
