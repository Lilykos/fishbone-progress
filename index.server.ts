import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  handleGetAttention,
  handleGetDashboard,
  handleGetRun,
  handleListFolders,
  handleListRuns,
  handleMarkPanelOpened,
  handleSetHistoryFolder,
} from "./server/dashboard";
import { handleInstallLauncher, handleLauncherStatus } from "./server/launcher";
import { handleRemoveSetup } from "./server/remove";
import { handleCanOpenOnHost, handleOpenDeliverable, handlePreviewDeliverable, handleReadDeliverablePiece } from "./server/open";
import { mirrorQuestionMode } from "./server/question-mode";
import { handleInstallSkill, handleReadSkill, handleSkillStatus, repairSkill } from "./server/skill";
import { handleToolsStatus } from "./server/tool";
import { handleDismissWhatsNew, handleGetWhatsNew } from "./server/whats-new";
import {
  canOpenOnHost,
  dismissWhatsNew,
  getAttention,
  getDashboard,
  getLauncherStatus,
  getRun,
  getSkillStatus,
  getToolsStatus,
  getWhatsNew,
  installLauncher,
  installSkill,
  listFolders,
  listRuns,
  readSkill,
  markPanelOpened,
  openDeliverable,
  previewDeliverable,
  readDeliverablePiece,
  removeSetup,
  setHistoryFolder,
} from "./shared/rpc";
import { questionSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  server.handle(getDashboard, handleGetDashboard);
  server.handle(getAttention, handleGetAttention);
  server.handle(markPanelOpened, handleMarkPanelOpened);
  server.handle(getLauncherStatus, handleLauncherStatus);
  server.handle(installLauncher, handleInstallLauncher);
  server.handle(openDeliverable, handleOpenDeliverable);
  server.handle(canOpenOnHost, handleCanOpenOnHost);
  server.handle(previewDeliverable, handlePreviewDeliverable);
  server.handle(readDeliverablePiece, handleReadDeliverablePiece);
  server.handle(getSkillStatus, handleSkillStatus);
  server.handle(installSkill, handleInstallSkill);
  server.handle(removeSetup, handleRemoveSetup);
  server.handle(readSkill, handleReadSkill);
  server.handle(listFolders, handleListFolders);
  server.handle(setHistoryFolder, handleSetHistoryFolder);
  // Orca (#50): browsing earlier runs, read-only.
  server.handle(listRuns, handleListRuns);
  server.handle(getRun, handleGetRun);
  server.handle(getToolsStatus, handleToolsStatus);
  server.handle(getWhatsNew, handleGetWhatsNew);
  server.handle(dismissWhatsNew, handleDismissWhatsNew);
  // Settles a new install before any panel opens. Opening one makes a
  // worktree folder, which would look like an earlier version's.
  void handleGetWhatsNew().catch(() => {});
  void repairSkill();
  // Orca (#83): no display-language setting is registered any more; the panel
  // always renders English and ignores a value an older build stored.
  const mirror = mirrorQuestionMode(server.registerSettings(questionSettings));
  return mirror.stop;
}
