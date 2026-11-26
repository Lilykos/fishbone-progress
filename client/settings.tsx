import { type PluginSurfaceProps, useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, Modal, RadioCards, SettingsAction, SettingsCard, SettingsRow, Switch } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import React, { type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import { DEFAULT_QUESTION_MODE, QUESTION_MODES } from "../shared/question-modes";
import { readSkill } from "../shared/rpc";
import { notificationsSettings, questionSettings, workingIndicatorSettings, WORKING_INDICATORS } from "../shared/settings";
import { WorkingIndicator } from "./agent-mark";
import { parseBlocks, withoutTitle } from "../shared/blocks";
import { errorText } from "./errors";
import { useProgressLanguage } from "./language";
import { useLauncher, useSkill, useToolsState, setupRows, type SetupRow } from "./launcher";
import { BlockView } from "./blocks";

export function QuestionSettings({ theme, host }: PluginSurfaceProps) {
  return (
    <>
      <SetupSettings colors={theme.colors} hostId={host.id} />
      <WorkingIndicatorSettings colors={theme.colors} />
      <QuestionModeSettings theme={theme} />
      <NotificationSettings colors={theme.colors} />
      <SkillSettings colors={theme.colors} hostId={host.id} />
      <ToolsSettings colors={theme.colors} hostId={host.id} />
    </>
  );
}

// #57: the same checklist the panel draws, beside the settings that repair it.
// A healthy setup keeps to one quiet line and offers no buttons.
function SetupSettings({ colors, hostId }: { colors: Colors; hostId: string }) {
  const { messages: m } = useProgressLanguage();
  const launcher = useLauncher(hostId);
  const tools = useToolsState(hostId);
  const skill = useSkill(hostId);
  const rows = setupRows(launcher.status, tools, skill.status, m);
  const pending = (row: SetupRow) => (row.repair === "command" ? launcher.pending : row.repair === "skill" ? skill.pending : false);
  const failed = launcher.error ?? skill.error;
  const reload = () => void Promise.all([launcher.reload(), skill.reload()]);
  return (
    <Section colors={colors} icon="Wrench" title={m.setup}>
      {failed ? (
        <SettingsCard>
          <SettingsAction label={m.setupUnreadable(errorText(failed, m.unknownError))} actionLabel={m.reload} onPress={reload} />
        </SettingsCard>
      ) : !launcher.status || !skill.status ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>{m.loadingSettings}</Text>
      ) : (
        <SettingsCard>
          {rows.length ? (
            rows.map((row) =>
              row.action ? (
                <SettingsAction
                  key={row.id}
                  label={row.title}
                  hint={row.text}
                  actionLabel={pending(row) ? m.installing : row.action}
                  disabled={pending(row)}
                  onPress={() => (row.repair === "command" ? launcher.install() : skill.install(row.id === "sync"))}
                />
              ) : (
                <SettingsRow key={row.id} label={row.title} hint={row.text} />
              ),
            )
          ) : (
            <SettingsRow label={m.setupHealthy} />
          )}
        </SettingsCard>
      )}
    </Section>
  );
}

// Writes Orca's own `notifications.questions` setting, which the worker reads;
// it is the same switch as Orca's plugin settings, not a copy.
function NotificationSettings({ colors }: { colors: Colors }) {
  const { messages: m } = useProgressLanguage();
  const settings = useSettings(notificationsSettings);
  const muted = { color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 };
  return (
    <Section colors={colors} icon="Flag" title={m.notifications}>
      {settings.status === "loading" ? (
        <Text style={muted}>{m.loadingSettings}</Text>
      ) : settings.status !== "ready" ? (
        <SettingsRecovery colors={colors} settings={settings} resetLabel={m.resetTo(m.switchOn)} />
      ) : (
        <SettingsCard>
          <SettingsRow label={m.notifyQuestions} hint={m.notifyQuestionsHint} error={settings.saveError}>
            <Switch
              label={m.notifyQuestions}
              checked={settings.values.questions}
              disabled={settings.saving}
              onCheckedChange={(questions) => void settings.save({ questions }, settings.revision)}
            />
          </SettingsRow>
        </SettingsCard>
      )}
    </Section>
  );
}

// #103: the owner picks how a working ticket's row draws its agent. Every card
// carries a live preview of its own mark (still under reduced motion, #59), and
// the save writes Orca's own `display.workingIndicator`, the setting the panel
// reads for its rows.
function WorkingIndicatorSettings({ colors }: { colors: Colors }) {
  const { messages: m } = useProgressLanguage();
  const settings = useSettings(workingIndicatorSettings);
  const muted = { color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 };
  return (
    <Section colors={colors} icon="Activity" title={m.display}>
      {settings.status === "loading" ? (
        <Text style={muted}>{m.loadingSettings}</Text>
      ) : settings.status !== "ready" ? (
        <SettingsRecovery colors={colors} settings={settings} resetLabel={m.resetTo(m.workingIndicators.spinner.label)} />
      ) : (
        <SettingsCard>
          <View style={{ padding: 12, gap: 6 }}>
            <Text style={{ ...muted, marginBottom: 2 }}>{m.workingIndicatorHint}</Text>
            <RadioCards
              label={m.workingIndicator}
              value={settings.values.workingIndicator}
              options={WORKING_INDICATORS.map((style) => ({
                value: style,
                label: m.workingIndicators[style].label,
                description: m.workingIndicators[style].hint,
                // The preview sits in the option card: surface2 while it is the chosen one,
                // surface0 otherwise (adapter/ui.tsx RadioCards), and that card itself
                // sits on the SettingsCard's surface1 — which is what shows when the
                // card's own fill is transparent.
                preview: (
                  <WorkingIndicator
                    style={style}
                    colors={colors}
                    surface={style === settings.values.workingIndicator ? "surface2" : "surface0"}
                    restsOn="surface1"
                  />
                ),
              }))}
              disabled={settings.saving}
              onValueChange={(workingIndicator) => void settings.save({ ...settings.values, workingIndicator }, settings.revision)}
            />
            {settings.saveError ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>{settings.saveError}</Text> : null}
          </View>
        </SettingsCard>
      )}
    </Section>
  );
}

type Colors = PluginSurfaceProps["theme"]["colors"];

// Paseo's SettingsSection has no icon slot, so this copies its layout and adds one.
function Section({ colors, icon, title, children }: { colors: Colors; icon: string; title: string; children: ReactNode }) {
  return (
    <View style={{ marginBottom: 24 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12, marginLeft: 4 }}>
        <Icon name={icon} size={14} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontWeight: "400" }}>{title}</Text>
      </View>
      <View style={{ gap: 12 }}>{children}</View>
    </View>
  );
}

function SkillSettings({ colors, hostId }: { colors: Colors; hostId: string }) {
  const { messages: m } = useProgressLanguage();
  const fetchSkill = useRpc(readSkill);
  const document = useQuery({ queryKey: ["progress", "skill-document", hostId], queryFn: () => fetchSkill({}), staleTime: 60_000 });
  const [open, setOpen] = useState(false);
  const blocks = document.data ? withoutTitle(parseBlocks(document.data.markdown)) : [];
  const muted = { color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 };
  return (
    <Section colors={colors} icon="Sparkles" title={m.agentSkill}>
      <SettingsCard>
        {/* Installing and repairing the skill live in Setup; this row only reads it. */}
        <SettingsAction label={m.skillName} hint={document.data?.description || undefined} actionLabel={m.viewSkill} onPress={() => setOpen(true)} />
      </SettingsCard>
      {/* Paseo draws the modal outside this tree, past the language context, so it only gets finished text. */}
      <Modal title={m.skillName} icon={<Icon name="Sparkles" size={16} color={colors.foregroundMuted} />} open={open} onOpenChange={setOpen}>
        <Modal.Content>
          {document.error ? (
            <Text style={muted}>{m.readError(errorText(document.error, m.unknownError))}</Text>
          ) : !document.data ? (
            <Text style={muted}>{m.loading}</Text>
          ) : (
            <View style={{ gap: 8 }}>
              {blocks.map((block, index) => (
                <BlockView key={index} colors={colors} block={block} first={index === 0} />
              ))}
            </View>
          )}
        </Modal.Content>
      </Modal>
    </Section>
  );
}

// Paseo 0.14 and later only: whether agents get the Progress tools, and how to turn them on.
function ToolsSettings({ colors, hostId }: { colors: Colors; hostId: string }) {
  const { messages: m } = useProgressLanguage();
  const tools = useToolsState(hostId);
  if (tools !== "on" && tools !== "off") return null;
  return (
    <Section colors={colors} icon="Wrench" title={m.agentTools}>
      <SettingsCard>
        <SettingsRow label={m.paseoTools} hint={tools === "on" ? m.toolsOn : m.toolsNote[1]}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>{tools === "on" ? m.toolsStateOn : m.toolsStateOff}</Text>
        </SettingsRow>
      </SettingsCard>
    </Section>
  );
}

function QuestionModeSettings({ theme }: Pick<PluginSurfaceProps, "theme">) {
  const { messages: m } = useProgressLanguage();
  const settings = useSettings(questionSettings);
  const muted = { color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19 };
  return (
    <Section colors={theme.colors} icon="MessageCircleQuestion" title={m.questions}>
      {settings.status === "loading" ? (
        <Text style={muted}>{m.loadingSettings}</Text>
      ) : settings.status !== "ready" ? (
        <SettingsRecovery colors={theme.colors} settings={settings} resetLabel={m.resetTo(m.questionModes[DEFAULT_QUESTION_MODE].label)} />
      ) : (
        <SettingsCard>
          <View style={{ padding: 12, gap: 6 }}>
            <RadioCards
              label={m.questionMode}
              value={settings.values.mode}
              options={QUESTION_MODES.map((mode) => ({ value: mode, label: m.questionModes[mode].label, description: m.questionModes[mode].hint }))}
              disabled={settings.saving}
              onValueChange={(mode) => void settings.save({ ...settings.values, mode }, settings.revision)}
            />
            {settings.saveError ? <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{settings.saveError}</Text> : null}
          </View>
        </SettingsCard>
      )}
    </Section>
  );
}

function SettingsRecovery({
  colors,
  settings,
  resetLabel,
}: {
  colors: Colors;
  settings: { status: "error" | "invalid"; error: string; reload(): Promise<void>; reset(): Promise<boolean> };
  resetLabel?: string;
}) {
  const { messages: m } = useProgressLanguage();
  return (
    <>
      <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>{settings.error}</Text>
      <SettingsCard>
        <SettingsAction label={m.tryAgain} actionLabel={m.reload} onPress={settings.reload} />
        {settings.status === "invalid" ? (
          <SettingsAction label={resetLabel ?? m.resetTo(m.systemLanguage)} actionLabel={m.reset} onPress={settings.reset} />
        ) : null}
      </SettingsCard>
    </>
  );
}
