import type { AnswerUnavailable } from "../adapter/client-core";
import type { PiecedKind } from "../shared/attachments";
import type { TicketStatus } from "../shared/events";
import type { QuestionMode } from "../shared/question-modes";
import type { WorkingIndicatorStyle } from "../shared/settings";
import type { NoteKind } from "../shared/whats-new";

// Text before and after a value the UI draws in its own style.
export type Around = readonly [before: string, after: string];

export interface ProgressMessages {
  status: Record<TicketStatus, string>;
  questionModes: Record<QuestionMode, { label: string; hint: string }>;
  // #103: the Display section's working indicator, one name per style in its dropdown.
  workingIndicator: string;
  workingIndicators: Record<WorkingIndicatorStyle, string>;
  noteKinds: Record<NoteKind, string>;
  loading: string;
  loadingProgress: string;
  productName: string;
  readProgressHint: string;
  noWorkspaceTitle: string;
  noWorkspaceBody: string;
  unknownError: string;
  noProgress: string;
  // Orca (#57): one line under the starter prompt before an agent's first run.
  emptyIntroLead: string;
  // Paseo 0.14 can hand agents the Progress tools. The note offers it while the host's setting is off.
  toolsOn: string;
  emptyIntroTools: string;
  toolsNote: readonly [lead: string, body: string];
  agentTools: string;
  paseoTools: string;
  toolsStateOn: string;
  toolsStateOff: string;
  finished: string;
  lastUpdated: string;
  activity: string;
  answered: string;
  deliverables: string;
  noActivity: string;
  noDeliverables: string;
  // #53: the owner's review of a deliverable: its three states, the two actions,
  // the short comment a changes request carries, and what the panel says after.
  reviewReady: string;
  // How many deliverables are waiting for a first look, said on the Deliverables
  // tab so the cue is available without its own list (#53 review).
  reviewReviewed: string;
  reviewChanges: string;
  // The one quiet disclosure: Change on a reviewed row.
  reviewChange: string;
  reviewChangeFor: (title: string) => string;
  reviewMarkReviewed: string;
  reviewRequestChanges: string;
  reviewRecord: string;
  reviewRecording: string;
  reviewRecorded: string;
  reviewFailure: string;
  reviewFailureWith: (error: string) => string;
  reviewAsReviewed: (title: string) => string;
  reviewAsChanges: (title: string) => string;
  reviewComment: (title: string) => string;
  reviewCommentPlaceholder: string;
  cancelReviewComment: (title: string) => string;
  workDoneSpoken: (percent: number) => string;
  stuck: string;
  waiting: string;
  possiblyStalled: string;
  paused: string;
  flagged: string;
  questions: string;
  copyFailure: string;
  changedCourse: string;
  answerRecorded: string;
  buildingWith: string;
  recommended: string;
  agentStopped: string;
  waitingForYou: string;
  big: string;
  colon: string;
  parenthetical: (text: string) => string;
  listSeparator: string;
  sentenceBreak: string;
  yourAnswer: string;
  // Orca: answering in the panel (#47). One action records the answer, then the
  // worker types it; saved, delivered and acknowledged are said apart.
  recordAnswer: string;
  recordingAnswer: string;
  answerOther: string;
  answerYourOwn: string;
  answerPlaceholder: string;
  answerTarget: (agent: string) => string;
  answerSaved: string;
  answerSavedToast: (id: string, choice: string) => string;
  answerNotDelivered: string;
  answerDelivering: string;
  answerDelivered: string;
  answerWaitingForAgent: string;
  answerAcknowledged: string;
  answerDeliverFailed: (reason: string) => string;
  answerFailure: string;
  answerDeliveryUnknown: string;
  answerTargetUnknown: string;
  answerRetry: string;
  answerDeliver: string;
  answerChange: string;
  answerConflict: (id: string, choice: string) => string;
  answerReplace: (choice: string) => string;
  answerCopyInstead: string;
  // #54: a native chat answer is saved here and copied, not typed anywhere.
  answerChatNoSend: string;
  answerCopy: string;
  // #164: Orca refused to type into a terminal outside the focused workspace.
  answerOpenWorkspace: string;
  // Why there is no terminal to type the answer into.
  answerNoTarget: Record<AnswerUnavailable, string>;
  chooseAnswer: (id: string, letter: string) => string;
  agent: string;
  asked: string;
  openProgress: string;
  needsYou: string;
  nothingNeedsYou: string;
  questionPosition: (total: number) => Around;
  previousQuestion: string;
  nextQuestion: string;
  // The agent recorded on a ticket, kept apart from Progress reporting (#48).
  agentWorking: string;
  agentIdle: string;
  agentUnavailable: string;
  waitingForPermission: string;
  // The task row's second and third lines (owner request): the chat and the state in words.
  rowAgentUnavailable: string;
  rowWaitingForPermission: string;
  chatNamed: (title: string) => string;
  skippedReason: (reason: string) => string;
  // The names of Orca's agent kinds, for the mark and its spoken label (#74).
  agentNames: { claude: string; codex: string; pi: string; opencode: string; other: string };
  // What the owner is doing, in words, with the ticket it is doing it on.
  ownerWorkingOn: (agent: string, title: string) => string;
  ownerWaitingPermissionOn: (agent: string, title: string) => string;
  ownerIdleOn: (agent: string, title: string) => string;
  // A working ticket's one meta line and the same facts with clock times (#74).
  metaSeparator: string;
  // Line 3's labels (small, uppercase) and the "ago" of its update value (owner's design).
  factRunning: string;
  factUpdated: string;
  factQuiet: string;
  factDone: string;
  factAgo: (duration: string) => string;
  stageClock: (stage: string, clock: string, duration: string) => string;
  workingClock: (clock: string, duration: string) => string;
  updateClock: (clock: string, duration: string) => string;
  // A ticket's real time, always labelled (#85, #230: no minute estimate any more).
  tookTime: (took: string) => string;
  workedTime: (worked: string) => string;
  // The forecast's left time, read aloud (#231): "about 2h 10m left".
  leftAbout: (left: string) => string;
  workedPoints: (worked: string, points: string) => string;
  tookPoints: (took: string, points: string) => string;
  pointsCount: (points: number) => string;
  // A task's size alone, for a row with no time to say.
  sizePoints: (points: string) => string;
  // Where a ticket is worked (#74).
  workingIn: (workspace: string) => string;
  openWorkspace: string;
  workspaceGone: string;
  openSource: (label: string) => string;
  // The source link's own name (#110).
  openIssueOnGitHub: (number: string) => string;
  openPullOnGitHub: (number: string) => string;
  openChat: string;
  // The task dialog's folded details, and the chat that holds the current step.
  // The dialog's facts row under its quote, and the Issue button that opens the source.
  factStarted: string;
  factSize: string;
  factTook: string;
  factWorked: string;
  // The header's forecast fact, beside WORKED once three tickets are done (#231).
  factLeft: string;
  issueButton: (number: string) => string;
  noteMore: string;
  noteLess: string;
  pullButton: (number: string) => string;
  claimedBy: (chat: string) => string;
  byTime: string;
  added: string;
  resetStatus: string;
  copyPathDone: string;
  copyPathFailure: string;
  openFailure: string;
  openRefused: string;
  linkFailure: string;
  showFewer: string;
  seeWhatsNew: string;
  dismissWhatsNew: string;
  whatsNewAll: string;
  gotIt: string;
  loadingPreview: string;
  truncatedText: string;
  openRest: string;
  open: string;
  openDefault: string;
  openInOrca: string;
  back: string;
  previousFile: string;
  nextFile: string;
  fullScreen: string;
  exitFullScreen: string;
  fitToWidth: string;
  fitToScreen: string;
  fileChanged: string;
  // #53: read the file again after a failure, without opening anything.
  refresh: string;
  refreshPreview: string;
  localHistory: string;
  historyStopped: string;
  historyFailure: string;
  saving: string;
  stopSaving: string;
  stopping: string;
  saveToRepo: string;
  historyFolderTitle: string;
  historyFolderHint: string;
  repoTop: string;
  loadingFolders: string;
  noFolders: string;
  listFoldersFailure: string;
  newFolder: string;
  newFolderName: string;
  useNewFolder: string;
  pickFolderHint: string;
  cancel: string;
  useFolder: string;
  installCommand: string;
  updateCommand: string;
  installCommandFailure: string;
  installSkill: string;
  updateSkill: string;
  skillForeign: string;
  skillInstalled: string;
  installSkillFailure: string;
  // #291: the one removal path for what Install wrote outside the plugin.
  removeSetup: string;
  removeSetupHint: string;
  remove: string;
  removing: string;
  removeSetupFailure: string;
  setupRemoved: (count: number) => string;
  setupNothingRemoved: string;
  agentSkill: string;
  skillName: string;
  viewSkill: string;
  installing: string;
  loadingSettings: string;
  reload: string;
  reset: string;
  questionMode: string;
  // Compact Settings: saves are immediate, so the screen says so once; and what the Questions
  // group covers.
  savesOnTheirOwn: string;
  questionsHint: string;
  display: string;
  readProgressError: (error: string) => string;
  savedOutside: Around;
  staleWarning: (duration: string) => string;
  itemHeading: (label: string) => string;
  noItems: (label: string) => string;
  skippedLines: (count: number, file: string) => string;
  issueLine: (line: number, reason: string) => string;
  issueList: (items: string[], more: number) => string;
  blockedSince: (note: string | undefined, narrow: boolean) => string;
  doneCount: (count: number) => string;
  skippedCount: (count: number) => string;
  toggleFinished: (shown: boolean, label: string) => string;
  tookFor: (duration: string) => string;
  details: (id: string) => string;
  waitsFor: (title: string) => string;
  hasDeliverables: (count: number) => string;
  questionCount: (count: number) => string;
  shortQuestions: (count: number) => string;
  stuckCount: (count: number) => string;
  // #49: the status bar's counts for waits outside the focused workspace.
  permissionCount: (count: number) => string;
  elsewhereCount: (count: number) => string;
  readFailedCount: (count: number) => string;
  // #49: the Needs you view across local workspaces.
  needsYouHeading: string;
  // #55: the scope the stacked section covers.
  needsYouScope: string;
  needsYouChecking: string;
  needsYouUnavailable: string;
  needsYouReadError: string;
  needsYouTruncated: string;
  needsYouPermission: string;
  needsYouRemote: (count: number) => string;
  needsYouOpen: (workspace: string) => string;
  workContinuing: string;
  workStopped: string;
  waitingCount: (count: number) => string;
  headlineDone: (done: number, total: number, label: string) => string;
  copiedChoice: (id: string, letter: string) => string;
  copiedQuestion: (id: string) => string;
  copyQuestion: (id: string) => string;
  questionChoices: (id: string) => string;
  raisedBy: (name: string) => string;
  copyChoice: (id: string, letter: string) => string;
  copyChoiceForAgent: (id: string, letter: string) => string;
  blockedAside: (note: string | undefined) => string;
  waitingForTicket: (id: string) => string;
  // #237: the progress bar's tooltip, a segment's start and its time taken.
  tooltipStarted: (clock: string) => string;
  tooltipTook: (took: string) => string;
  openItem: (title: string) => string;
  byTimeHint: (id: string, label: string) => string;
  stageLabel: (stage: string) => string;
  opened: (title: string) => string;
  openedCopy: (title: string) => string;
  copyItemPath: (title: string) => string;
  readError: (error: string) => string;
  showOlder: (count: number) => string;
  newVersion: (version: string) => string;
  updatedTo: (version: string) => string;
  whatsNewTitle: (version: string) => string;
  loadingPieces: (kind: PiecedKind, percent: number) => string;
  previewError: (error: string) => string;
  emptyFolder: (title: string) => string;
  firstEntries: (count: number) => string;
  galleryPosition: (index: number, count: number) => string;
  historySaved: (path: string) => string;
  historyInRepo: Around;
  useNamedFolder: (name: string) => string;
  launcherMissing: (path: string) => string;
  launcherOutdated: (path: string) => string;
  launcherForeign: (path: string) => string;
  launcherOffPath: (path: string) => string;
  launcherInstalled: (path: string) => string;
  skillSkipped: (paths: string) => string;
  skillMissing: (paths: string, skipped: string) => string;
  skillOutdated: (paths: string, skipped: string) => string;
  // Orca (#1): the skill through skillshare.
  // Orca: the desktop notification for a new question.
  questionForYouIn: (workspace: string) => string;
  skillshareMissing: (source: string) => string;
  skillshareOutdated: (source: string) => string;
  skillshareForeign: (source: string) => string;
  // Orca (#57): one setup checklist for the command, the skill source and its sync.
  setup: string;
  setupHealthy: string;
  setupUnreachable: string;
  setupUnreadable: (error: string) => string;
  commandRow: string;
  skillRow: string;
  syncRow: string;
  skillshareUnsynced: (source: string, targets: string) => string;
  syncSkill: string;
  skillSynced: string;
  // The empty state's starter prompt and the raw commands/paths behind it.
  starterCopy: string;
  starterCopied: string;
  starterCopyFailed: string;
  starterPrompt: () => string;
  setupDetails: string;
  // Orca (#57): the panel's Notifications setting, over Orca's notifications.questions.
  notifyQuestions: string;
  notifyQuestionsHint: string;
  switchOn: string;
  resetTo: (label: string) => string;
  ago: (duration: string) => string;
  justNow: string;
  lessThanMinute: string;
  zeroMinutes: string;
  minutes: (minutes: number) => string;
  hours: (hours: number) => string;
  hoursMinutes: (hours: number, minutes: number) => string;
  // The ticket list's search and status filters.
  searchItems: (label: string) => string;
  searchPlaceholder: string;
  allItems: string;
  clear: string;
  clearFilters: string;
  noFilteredItems: (query: string, filter: string, label: string) => string;
  // Orca (#58): what the last save into the repo's chosen folder actually did.
  historySaveOk: (when: string) => string;
  historySaveFailed: (folder: string) => string;
  historySaveFailedFolder: (folder: string) => string;
  historySaveFailedWrite: (folder: string) => string;
  historyNotSavedYet: string;
  retry: string;
  suggestedFolder: (folder: string) => string;
  // Orca (#50): browsing earlier runs and their tickets, decisions and deliverables.
  browseRuns: string;
  // Orca (#52): copying a handoff recap for another agent.
  copyRecap: string;
  // Owner request: the gear menu's items and their one-line hints.
  progressMenu: string;
  settingsItem: string;
  gearRecapHint: string;
  gearRunsHint: string;
  gearSaveHint: string;
  recapCopied: string;
  recapCopyFailed: string;
  runsTitle: string;
  runsIntro: string;
  noRuns: string;
  runsTruncated: (count: number) => string;
  runsFailure: string;
  currentRun: string;
  runStarted: (when: string) => string;
  runFinished: (when: string) => string;
  runOutcome: string;
  runUnfinishedLabel: string;
  runTickets: (unfinished: number, total: number, label: string) => string;
  readOnly: string;
  runReadOnlyNote: string;
  allRuns: string;
  runFailure: string;
  runActivityShown: (shown: number, total: number) => string;
  runFileMissing: (path: string) => string;
  runFileOutside: (path: string) => string;
  // A question the run left open: a record here, not something to answer.
  runNoAnswer: string;
  runHistoryTrimmed: (shown: number, total: number) => string;
}
