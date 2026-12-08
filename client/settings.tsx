import { type PluginSurfaceProps, useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, Modal, RadioCards, SettingsAction, SettingsCard, SettingsRow, Switch } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import React, { type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import { DEFAULT_QUESTION_MODE, QUESTION_MODES } from "../shared/question-modes";
import { readSkill } from "../shared/rpc";
import { notificationsSettings, questionSettings, workingIndicatorSettings, WORKING_INDICATORS, type WorkingIndicatorStyle } from "../shared/settings";
import { parseBlocks, withoutTitle } from "../shared/blocks";
import { errorText } from "./errors";
import { messages as m } from "./i18n";
import { useLauncher, useSetupRemoval, useSkill, useToolsState, setupInstalled, setupRows, type SetupRow } from "./launcher";
import { BlockView } from "./blocks";
import { ownerMark, WorkingIndicator } from "./agent-mark";
import { Dropdown } from "./dropdown";

// Compact Settings: the screen is grouped like Orca's own plugin settings: a heading with one
// line of purpose, then a card of labelled rows with the control beside the label.
// Every choice is still here, and it still saves the moment it changes.
export function QuestionSettings({ theme, host }: PluginSurfaceProps) {
  return (
    <>
      <SavedNote colors={theme.colors} />
      <SetupSettings colors={theme.colors} hostId={host.id} />
      <WorkingIndicatorSettings colors={theme.colors} />
      <QuestionsSettings colors={theme.colors} />
      <AgentSettings colors={theme.colors} hostId={host.id} />
    </>
  );
}

type Colors = PluginSurfaceProps["theme"]["colors"];

const mutedText = (colors: Colors) => ({ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 });

// Luna's review of cb78b48: a group's title is a heading, so a screen reader can
// move from group to group by heading instead of reading the screen. react-native
// web draws `accessibilityRole="header"` as a heading element and takes its level
// from `aria-level` — an h1 without it — and react-native's own types don't declare
// that prop, which is why the level is spread in rather than passed directly. The
// dialog's title is the screen's accessible name, not a heading, so the groups are
// the second level.
const SECTION_HEADING = { "aria-level": 2 } as const;

// Saves happen on change, so the screen says so once — the reference plugin's one
// quiet line instead of a Save button that would only add a click.
function SavedNote({ colors }: { colors: Colors }) {
  return (
    <Text testID="settings-saves" style={{ alignSelf: "flex-end", marginTop: -8, marginBottom: 2, color: colors.foregroundMuted, fontSize: 11.5 }}>
      {m.savesOnTheirOwn}
    </Text>
  );
}

// One group: a small heading, one line about what the group does, and its card.
// The icon stays, because it is how the rest of Settings was found before.
function Section({
  colors,
  id,
  icon,
  title,
  hint,
  children,
}: {
  colors: Colors;
  id: string;
  icon: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <View testID={`settings-group-${id}`} style={{ marginBottom: 18 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginLeft: 2 }}>
        <Icon name={icon} size={13} color={colors.foregroundMuted} />
        <Text accessibilityRole="header" {...SECTION_HEADING} style={{ color: colors.foreground, fontSize: 12.5, fontWeight: "600" }}>
          {title}
        </Text>
      </View>
      {hint ? (
        <Text style={{ ...mutedText(colors), marginTop: 1, marginBottom: 6, marginLeft: 2 }}>{hint}</Text>
      ) : (
        <View style={{ height: 6 }} />
      )}
      <SettingsCard testID="settings-panel">{children}</SettingsCard>
    </View>
  );
}

// #57: the same checklist the panel draws, beside the settings that repair it.
// A healthy setup keeps to one quiet line, and #291 adds the one action that
// takes back what Install wrote outside the plugin.
function SetupSettings({ colors, hostId }: { colors: Colors; hostId: string }) {
  const launcher = useLauncher(hostId);
  const tools = useToolsState(hostId);
  const skill = useSkill(hostId);
  const removal = useSetupRemoval(hostId);
  const rows = setupRows(launcher.status, tools, skill.status, m);
  const pending = (row: SetupRow) => (row.repair === "command" ? launcher.pending : row.repair === "skill" ? skill.pending : false);
  const failed = launcher.error ?? skill.error;
  const reload = () => void Promise.all([launcher.reload(), skill.reload()]);
  // Nothing installed is nothing to remove: the rows above offer Install instead.
  const installed = launcher.status && skill.status ? setupInstalled(launcher.status, skill.status) : false;
  return (
    <Section colors={colors} id="setup" icon="Wrench" title={m.setup}>
      {failed ? (
        <SettingsAction first label={m.setupUnreadable(errorText(failed, m.unknownError))} actionLabel={m.reload} onPress={reload} />
      ) : !launcher.status || !skill.status ? (
        <SettingsRow first label={m.loadingSettings} />
      ) : rows.length ? (
        rows.map((row, index) =>
          row.action ? (
            <SettingsAction
              key={row.id}
              first={index === 0}
              label={row.title}
              hint={row.text}
              actionLabel={pending(row) ? m.installing : row.action}
              disabled={pending(row)}
              onPress={() => (row.repair === "command" ? launcher.install() : skill.install(row.id === "sync"))}
            />
          ) : (
            <SettingsRow key={row.id} first={index === 0} label={row.title} hint={row.text} />
          ),
        )
      ) : (
        <SettingsRow first label={m.setupHealthy} />
      )}
      {installed ? (
        <SettingsAction
          label={m.removeSetup}
          hint={m.removeSetupHint}
          actionLabel={removal.removing ? m.removing : m.remove}
          disabled={removal.removing}
          onPress={removal.remove}
        />
      ) : null}
    </Section>
  );
}

// #103, owner request: the working indicator is one line, a label and a dropdown. The
// closed button shows the style it has now; opened, each style is listed with a live
// preview (an agent mark wearing that style's badge). Picking one saves at once, to
// Orca's own `display.workingIndicator`, the setting the panel reads for its rows.
// A saved value this build does not offer (#276) reads as the spinner, so it shows there too.
const PREVIEW_AGENT = "claude";

function IndicatorPreview({ colors, style }: { colors: Colors; style: WorkingIndicatorStyle }) {
  return ownerMark({
    colors,
    agentKind: PREVIEW_AGENT,
    size: 14,
    badge: <WorkingIndicator style={style} colors={colors} surface="surface1" />,
  });
}

function WorkingIndicatorSettings({ colors }: { colors: Colors }) {
  const settings = useSettings(workingIndicatorSettings);
  return (
    <Section colors={colors} id="display" icon="Activity" title={m.display}>
      {settings.status === "loading" ? (
        <SettingsRow first label={m.loadingSettings} />
      ) : settings.status !== "ready" ? (
        <SettingsRecovery settings={settings} resetLabel={m.resetTo(m.workingIndicators.spinner)} />
      ) : (
        <SettingsRow first label={m.workingIndicator} error={settings.saveError}>
          <Dropdown
            colors={colors}
            role="listbox"
            testID="working-indicator-select"
            triggerLabel={m.workingIndicator}
            align="right"
            disabled={settings.saving}
            selected={settings.values.workingIndicator}
            items={WORKING_INDICATORS.map((style) => ({ value: style, label: m.workingIndicators[style], preview: <IndicatorPreview colors={colors} style={style} /> }))}
            onSelect={(style) => void settings.save({ ...settings.values, workingIndicator: style }, settings.revision)}
            trigger={() => (
              <>
                <IndicatorPreview colors={colors} style={settings.values.workingIndicator} />
                <Text style={{ color: colors.foreground, fontSize: 12.5, lineHeight: 17 }}>{m.workingIndicators[settings.values.workingIndicator]}</Text>
                <Icon name="ChevronDown" size={12} color={colors.foregroundMuted} />
              </>
            )}
          />
        </SettingsRow>
      )}
    </Section>
  );
}

// The question mode and the notifications switch are one group: what agents do
// while a question waits, and how the owner hears about it. Two settings stores,
// two rows, one card.
function QuestionsSettings({ colors }: { colors: Colors }) {
  const modes = useSettings(questionSettings);
  const notifications = useSettings(notificationsSettings);
  return (
    <Section colors={colors} id="questions" icon="MessageCircleQuestion" title={m.questions} hint={m.questionsHint}>
      {modes.status === "loading" ? (
        <SettingsRow first label={m.loadingSettings} />
      ) : modes.status !== "ready" ? (
        <SettingsRecovery settings={modes} first resetLabel={m.resetTo(m.questionModes[DEFAULT_QUESTION_MODE].label)} />
      ) : (
        <>
          <RadioCards
            variant="rows"
            label={m.questionMode}
            value={modes.values.mode}
            options={QUESTION_MODES.map((mode) => ({ value: mode, label: m.questionModes[mode].label, description: m.questionModes[mode].hint }))}
            disabled={modes.saving}
            onValueChange={(mode) => void modes.save({ ...modes.values, mode }, modes.revision)}
          />
          {/* A rejected save keeps the old selection, so it has to say why, as
              the working indicator and the notifications switch do. */}
          {modes.saveError ? (
            <Text testID="settings-mode-error" style={{ color: colors.statusDanger, fontSize: 12, lineHeight: 17, paddingHorizontal: 12, paddingBottom: 8 }}>
              {modes.saveError}
            </Text>
          ) : null}
        </>
      )}
      {notifications.status === "loading" ? (
        <SettingsRow label={m.loadingSettings} />
      ) : notifications.status !== "ready" ? (
        <SettingsRecovery settings={notifications} resetLabel={m.resetTo(m.switchOn)} />
      ) : (
        <SettingsRow label={m.notifyQuestions} hint={m.notifyQuestionsHint} error={notifications.saveError}>
          <Switch
            label={m.notifyQuestions}
            checked={notifications.values.questions}
            disabled={notifications.saving}
            onCheckedChange={(questions) => void notifications.save({ questions }, notifications.revision)}
          />
        </SettingsRow>
      )}
    </Section>
  );
}

// The agent side of Settings: the skill agents read (with its document), and how
// Paseo 0.14 and later hand agents the Progress tools, when the host reports it.
function AgentSettings({ colors, hostId }: { colors: Colors; hostId: string }) {
  const fetchSkill = useRpc(readSkill);
  const document = useQuery({ queryKey: ["progress", "skill-document", hostId], queryFn: () => fetchSkill({}), staleTime: 60_000 });
  const [open, setOpen] = useState(false);
  const blocks = document.data ? withoutTitle(parseBlocks(document.data.markdown)) : [];
  const tools = useToolsState(hostId);
  return (
    <>
      <Section colors={colors} id="agent" icon="Sparkles" title={m.agentSkill}>
        {/* Installing and repairing the skill live in Setup; this row only reads it. */}
        <SettingsAction first label={m.skillName} hint={document.data?.description || undefined} actionLabel={m.viewSkill} onPress={() => setOpen(true)} />
        {tools === "on" || tools === "off" ? (
          <SettingsRow label={m.paseoTools} hint={tools === "on" ? m.toolsOn : m.toolsNote[1]}>
            <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{tools === "on" ? m.toolsStateOn : m.toolsStateOff}</Text>
          </SettingsRow>
        ) : null}
      </Section>
      {/* Paseo draws the modal outside this tree, past the language context, so it only gets finished text. */}
      <Modal title={m.skillName} icon={<Icon name="Sparkles" size={16} color={colors.foregroundMuted} />} open={open} onOpenChange={setOpen}>
        <Modal.Content>
          {document.error ? (
            <Text style={mutedText(colors)}>{m.readError(errorText(document.error, m.unknownError))}</Text>
          ) : !document.data ? (
            <Text style={mutedText(colors)}>{m.loading}</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {blocks.map((block, index) => (
                <BlockView key={index} colors={colors} block={block} first={index === 0} />
              ))}
            </View>
          )}
        </Modal.Content>
      </Modal>
    </>
  );
}

// A setting that cannot be read or does not hold what this version understands:
// the reason on the row, and the two repairs beside it.
function SettingsRecovery({
  settings,
  resetLabel,
  first = false,
}: {
  settings: { status: "error" | "invalid"; error: string; reload(): Promise<void>; reset(): Promise<boolean> };
  resetLabel: string;
  first?: boolean;
}) {
  return (
    <>
      <SettingsAction first={first} label={settings.error} actionLabel={m.reload} onPress={() => void settings.reload()} />
      {settings.status === "invalid" ? (
        <SettingsAction label={resetLabel} actionLabel={m.reset} onPress={() => void settings.reset()} />
      ) : null}
    </>
  );
}
