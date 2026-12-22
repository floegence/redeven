import type { DiagramLabels } from '@floegence/floe-webapp-core/diagrams';
import { terminalRetryCopy } from './i18n/terminalRetryCopy';
import { workerReportCopy } from './i18n/workerReportCopy';
import { threadStatusCopy } from './i18n/threadStatusCopy';
import { globalRulesCopy } from './settings/globalRulesCopy';
import { networkCopy } from './settings/networkCopy';
import { settingsReadCopy } from './settings/settingsReadCopy';
import { modelFileCopy } from './settings/modelFileCopy';
import { diagramEnUS } from './chat/markdown/diagramCopy';
import { taskFilesEnUS, type TaskFilesCopy } from './taskFilesCopy';
import { kimiCodeCopy, type KimiCodeCopy } from './settings/kimiCodeCopy';
import type { FlowerContextSource } from './chat/flowerContextPresentation';
import { extensionI18n, type ExtensionI18n } from './extensions/context';
import { markdownMediaEnUS, type FlowerMarkdownMediaCopy } from './chat/markdown/mediaCopy';
import { toolActivityEnUS, type FlowerToolActivityCopy } from './toolActivityCopy';
import { computerUseEnUS, type FlowerComputerCopy } from './computerUseCopy';
import { reasoningControlEnUS, type ReasoningControlCopy } from './i18n/reasoningControlMessages';
import { modelCatalogCopy, type ModelCatalogCopy } from './settings/modelCatalogCopy';
import type { FilesystemPickerCopy } from './filePicker/filesystemPicker';
import { filesystemPickerEnUS } from './i18n/filesystemPickerMessages';
import { flowerSurfaceEnUS } from './i18n/flowerSurfaceMessages';
import type { FlowerActivityApprovalState, FlowerContextCategory, FlowerPermissionType, FlowerProviderType, FlowerThreadStatus } from './contracts/flowerSurfaceContracts';
import type { FlowerProviderModelNoteKey } from './settings/providerModelNotes';
import { localizedFlowerProviderModelNote } from './settings/providerModelNotes';
import type { FlowerProviderTypeLabels } from './settings/providerTypeLabels';
import { localizedFlowerProviderTypeLabels } from './settings/providerTypeLabels';

export type FlowerTurnProcessCopy = Readonly<{
  continuousTools: string;
  toolCalls: (count: number) => string;
  failedCalls: (count: number) => string;
  canceledCalls: (count: number) => string;
  effectUncertain: string;
  failedSubtaskUpdates: (count: number) => string;
  runningTools: (count: number) => string;
  expandTools: string;
  collapseTools: string;
  expandToolsShort: string;
  collapseToolsShort: string;
  failed: string;
  cancelled: string;
  interrupted: string;
  inProgress: string;
  waitingUser: string;
  waitingApproval: string;
  reconnecting: string;
  completed: string;
  failedShort: string;
  interruptedShort: string;
  stopSource: Readonly<Record<keyof typeof flowerSurfaceEnUS.chat.turnProcess.stopSource, string>>;
  elapsed: (duration: string) => string;
  total: (duration: string) => string;
  timingDetail: (work: string, waiting: string) => string;
  subtaskUpdates: (count: number) => string;
  userResponses: (count: number) => string;
  expand: string;
  collapse: string;
  lessThanSecond: string;
  hour: (count: number) => string;
  minute: (count: number) => string;
  second: (count: number) => string;
}>;

export type FlowerWebSearchCopy = Readonly<{
  search: string; openPage: string; findInPage: string;
  sourcesTitle: string; sources: (count: number) => string;
  showMore: (count: number) => string; showLess: string;
}>;

export type FlowerThreadTimeGroup = 'today' | 'yesterday' | 'this_week' | 'older';

export type FlowerEmptyStateSuggestionCopy = Readonly<{
  requiresComputerUse?: boolean;
  title: string;
  description: string;
  prompt: string;
}>;

export type FlowerEmptyStateCopy = Readonly<{
  suggestionsLabel: string;
  moreSuggestions: string;
  fewerSuggestions: string;
  title: string;
  greeting: string;
  description: string;
  suggestions: readonly FlowerEmptyStateSuggestionCopy[];
  sendKeyLabel: string;
  newLineKeyLabel: string;
}>;

export type FlowerThreadListCopy = Readonly<{
  title: string;
  description: string;
  warmupDescription: string;
  refreshLabel: string;
  searchPlaceholder: string;
  empty: string;
  untitled: string;
  working: string;
  stopping: string;
  unread: string;
  stop: string;
  deleteMenuAction: string;
  deleteDialogTitle: string;
  deleteDialogDescription: (title: string) => string;
  deleteDialogActiveDescription: string;
  deleteDialogWorkspaceDescription: string;
  deleteConfirm: string;
  deleteCommittedNotification: string;
  deletePendingNotification: string;
  deleteFailedNotification: string;
  contextMenuLabel: (title: string) => string;
  referenceThread: string;
  copyThreadID: string;
  copyWorkingDirectory: string;
  browseWorkingDirectory: string;
  openTerminalInWorkingDirectory: string;
  copySelectedText: string;
  quoteHere: string;
  askInNew: string;
  sideChats: string;
  askInSide: string;
  newSideChat: string;
  sideContextSaved: string;
  sideSourceChanged: string;
  sideKeep: string;
  sideFilesRejected: string;
  sideMore: string;
  sideSyncing: string;
  sideCreatedSyncing: string;
  sideDeleting: string;
  sideDeletingActive: string;
  sideDeleteUnconfirmed: string;
  sideDeleteNotCompleted: string;
  sideDeleteConflict: string;
  sideEmpty: string;
  quotedText: string;
  comment: string;
  addToDraft: string;
  workingDirectoryUnavailable: string;
  browseWorkingDirectoryReadDenied: string;
  workingDirectoryTerminalDenied: string;
  workingDirectoryDisconnected: string;
  threadIDLabel: string;
  workingDirectoryLabel: string;
  copied: (label: string) => string;
  fork: string;
  forkSuffix: string;
  forkCreating: string;
  forkCreated: string;
  forkLoadFailed: string;
  dragPinned: string;
  movePinnedUp: string;
  movePinnedDown: string;
  clearSearch: string;
  filteredSearchPlaceholder: string;
  filterConversations: string;
  removeStatusFilter: (status: string) => string;
  attentionShort: string;
  pinUpdateFailed: string;
  pinRefreshFailed: string;
  pin: string;
  unpin: string;
  pinnedGroup: string;
  pinnedBadge: string;
  viewByTime: string;
  needsAttention: string;
  viewByDirectory: string;
  workspaces: string;
  noDirectory: string;
  newChat: string;
  newInDirectory: (directory: string) => string;
  showMoreThreads: (count: number) => string;
  reorderDirectory: string;
  closeWorkspaces: string;
  rename: string;
  renameTitle: string;
  renameNameLabel: string;
  cancel: string;
  save: string;
  saving: string;
  now: string;
  minutes: (count: number) => string;
  hours: (count: number) => string;
  days: (count: number) => string;
  replyBadge: string;
  approvalBadge: string;
  statuses: Readonly<Record<FlowerThreadStatus, string>>;
  groups: Readonly<Record<FlowerThreadTimeGroup, string>>;
}>;

export type FlowerAutoSaveCopy = Readonly<{
  saving: string;
  saveFailed: string;
  unsaved: string;
  saved: string;
  ready: string;
}>;

export type FlowerSettingsCopy = Readonly<{
  files: ReturnType<typeof modelFileCopy>;
  globalRules: ReturnType<typeof globalRulesCopy>;
  network: ReturnType<typeof networkCopy>;
  read: ReturnType<typeof settingsReadCopy>;
  reasoningControl: ReasoningControlCopy;
  title: string;
  backToChat: string;
  description: string;
  currentModel: string;
  changeModel: string;
  closeModelSelection: string;
  inputCapabilities: string;
  providerDisabled: string;
  providerNeedsSetup: string;
  currentProviderDisabled: string;
  enableProvider: (provider: string) => string;
  disableProvider: (provider: string) => string;
  noModelSelected: string;
  text: string;
  imageInput: string;
  imageModelRequired: string;
  selectModelPlaceholder: string;
  defaultPermissionTitle: string;
  defaultPermissionDescription: string;
  defaultPermissionBadge: string;
  computerUseTitle: string;
	computerUseLabel: string;
  composerPredictionsTitle: string;
  composerPredictionsLabel: string;
  composerPredictionsDisclosure: string;
  modelCatalogAutoUpdateTitle: string;
  modelCatalogAutoUpdateDescription: string;
  modelCatalogAutoUpdateLabel: string;
  modelCatalogAutoUpdateDisclosure: string;
  connectBrowserTitle: string;
  connectBrowserPlaceholder: string;
  connectBrowser: string;
  connectingBrowser: string;
  connectBrowserEmpty: string;
  connectBrowserFailed: string;
  sandboxBlocked: string;
  sandboxSwitch: string;
  sandboxStop: string;
  sandboxStopDescription: string;
  reviewLow: string;
  reviewMedium: string;
  reviewExplicit: string;
  reviewImplicit: string;
  reviewUnavailable: string;
  reviewImpact: string;
  reviewScope: string;
  reviewUncertain: string;
  reviewConfirmation: string;
  workspaceManage: string;
  workspaceRead: string;
  workspaceWrite: string;
  workspaceConnect: string;
  workspaceOnce: string;
  workspaceHost: string;
  workspaceUnavailable: string;
  workspaceLifetime: string;
  workspaceAdd: string;
  workspaceRemove: string;
  workspaceError: string;
  workspaceScratch: string;
  workspaceActive: string;
  workspaceOffline: string;
  workspaceRestricted: string;
  workspaceTemporary: string;
  workspaceClear: string;
  workspaceProject: string;
  workspacePath: string;
  workspaceNetworkTarget: string;
  workspaceHostAction: string;
  workspaceReviewing: string;
  workspaceApproved: string;
  workspaceDenied: string;
  workspaceRefreshError: string;
  workspaceRefresh: string;
  workspaceChangeError: string;
  permissionTypes: Readonly<Record<FlowerPermissionType, Readonly<{
    label: string;
    description: string;
  }>>>;
  providersTitle: string;
  providersDescription: string;
  addProvider: string;
  noProviders: string;
  defaultProvider: string;
  editProvider: string;
  removeProvider: string;
  apiKey: string;
  ready: string;
  needsKey: string;
  models: string;
  web: string;
  vision: string;
  webSearchNotSupported: string;
  webSearchDisabled: string;
  openAIBuiltIn: string;
  braveSearch: string;
  needsBraveKey: string;
  providerTypeLabels: FlowerProviderTypeLabels;
  autoSave: FlowerAutoSaveCopy;
  validation: Readonly<{
    providerIDRequired: string;
    providerIDNoSlash: string;
    duplicateProviderID: (providerID: string) => string;
    providerRequiresBaseURL: (providerName: string) => string;
    providerInvalidBaseURL: (providerName: string) => string;
    providerBaseURLProtocol: (providerName: string) => string;
    providerNeedsModel: (providerName: string) => string;
    providerUnnamedModel: (providerName: string) => string;
    modelNameNoSlash: string;
    duplicateModel: (providerName: string, modelName: string) => string;
    modelNeedsContextWindow: (modelName: string) => string;
    selectCurrentModel: string;
    currentModelUnavailable: (modelID: string) => string;
  }>;
  dialog: FlowerProviderDialogCopy;
}>;

export type FlowerProviderDialogCopy = Readonly<{
  kimiCode: KimiCodeCopy;
  chatGPT: Readonly<{
    changeAccount: string;
    signInAgain: string;
    removeAccount: string;
    removeDescription: string;
    removeFailed: string;
    signInAgainHint: string;
    signInAgainDescription: string;
    loadingAccounts: string;
    chooseAccountHint: string;
    newRegistrationDescription: string;
    useSavedAccounts: string;
    registrationLabel: (id: string) => string;
    savedAccounts: string;
    chooseAccount: string;
    savedSignIn: string;
    accountsUnavailable: string;
    usageUnavailable: string;
    authentication: string;
    account: string;
    connectTitle: string;
    preparing: string;
    verifying: string;
    waitingDescription: string;
    progressDescription: string;
    connected: string;
    localOnly: string;
    continue: string;
    waiting: string;
    cancel: string;
    planSource: string;
    planPermission: string;
    welcome: string;
    welcomeTitle: string;
    welcomeConfirm: string;
    authorizationRequired: string;
    manageUsage: string;
    signInFailed: string;
    signInCleanupUnconfirmed: string;
    signOut: string;
    revocationUnconfirmed: string;
    renewing: string;
    temporarilyUnavailable: string;
    reviewRequired: string;
    storageUnavailable: string;
    signingOut: string;
    signedOut: string;
    cleanupFailed: string;
    signOutStatusUnavailable: string;
    removeAccountOnSaveImpact: (tasks: number) => string;
    retry: string;
    disconnectApps: string;
    eligibilityRequired: string;
    regionUnavailable: string;
    cancelSignOut: string;
    signOutImpact: (connections: number, tasks: number) => string;

  }>;
  catalog: ModelCatalogCopy;
  addTitle: string;
  editTitle: string;
  discard: string;
  saveProvider: string;
  providerRemoved: string;
  providerTypeTitle: string;
  providerTypeDescription: string;
  current: string;
  collapse: string;
  configure: string;
  providerTypeLabels: FlowerProviderTypeLabels;
  providerTypeHints: Readonly<Record<FlowerProviderType, string>>;
  connectionTitle: string;
  connectionDescription: string;
  connectionName: string;
  openRouterDiscovery: string;
  ollamaDiscovery: string;
  apiKey: string;
  storedKeyKept: string;
  replaceStoredKeyHint: string;
  requiredBeforeUse: string;
  pasteAPIKey: string;
  required: string;
  baseURL: string;
  responsesContinuation: string;
  responsesContinuationDescription: string;
  webSearch: string;
  disabled: string;
  openAIBuiltIn: string;
  braveSearch: string;
  requiredForBraveSearch: string;
  braveAPIKey: string;
  storedBraveKeyKept: string;
  pasteBraveAPIKey: string;
  keyReady: string;
  needsKey: string;
  braveKeyReady: string;
  needsBraveKey: string;
  recommendedModelsTitle: string;
  recommendedModelsDescription: string;
  modelNote: (noteKey: FlowerProviderModelNoteKey | undefined) => string;
  addAllPresets: string;
  customModelProvider: string;
  contextSuffix: string;
  outputSuffix: string;
  add: string;
  remove: string;
  text: string;
  imageInput: string;
  selected: string;
  customModelPlaceholder: string;
  curatedPresetsOnly: string;
  addCustomModel: string;
  selectedModelsTitle: string;
  selectedModelsDescription: string;
  noSelectedModels: string;
  unnamedModel: string;
  textAndImage: string;
  textOnly: string;
  modelIDPending: string;
  advancedTitle: string;
  advancedDescription: string;
  show: string;
  hide: string;
  providerIDPending: string;
  modelName: string;
  providerModelID: string;
  contextWindow: string;
  maxOutput: string;
  effectiveContextPercent: string;
}>;

export type FlowerSubagentsCopy = Readonly<{
  events: Readonly<Record<'title' | 'received' | 'admitted' | 'read' | 'collapse' | 'open' | 'more' | 'report' | 'reportFailed' | 'unavailable' | 'input' | 'approval' | 'interrupted' | 'readFailed' | 'readTimeout', string>>;
  title: string;
  description: string;
	openLabel: string;
	openThread: string;
	backToChat: string;
	emptyTitle: string;
  emptyDescription: string;
  activeLabel: string;
  completedLabel: string;
  threadIDLabel: string;
  lastMessageLabel: string;
  detailTimelineLabel: string;
  detailClose: string;
  detailMaximize: string;
  detailRestore: string;
  detailRetry: string;
  input: Readonly<Record<'queueTitle' | 'steerNow' | 'remove' | 'resend' | 'pending' | 'applied' | 'cancelled' | 'stopped' | 'unknown' | 'ended' | 'failed' | 'changed' | 'busy', string>>;
  feedbackClose: string;
  unavailableThread: string;
  readOnlyComposerLabel: string;
  statusLabels: Readonly<Record<'queued' | 'running' | 'waiting_input' | 'completed' | 'failed' | 'canceled' | 'timed_out' | 'unknown', string>>;
  activity: Readonly<{
    actions: Readonly<Record<'spawn' | 'send_input' | 'wait' | 'list' | 'status' | 'inspect' | 'close' | 'close_all' | 'unknown', string>>;
    hints: Readonly<Record<'status' | 'inspect', string>>;
    titles: Readonly<{
      operation: string;
      failed: string;
      timedOut: string;
      needsInput: string;
      starting: string;
      started: string;
      createFailed: string;
      waiting: (count: string) => string;
      waitingNamed: (name: string) => string;
      waitingSingle: string;
      completed: (count: string) => string;
      waitTimedOut: (completed: string, count: string) => string;
    }>;
    labels: Readonly<Record<'approval' | 'action' | 'status' | 'thread' | 'subagent' | 'task' | 'title' | 'profile' | 'target' | 'targets' | 'ids' | 'accepted' | 'closed' | 'affected' | 'agents' | 'total' | 'runningOnly' | 'queued' | 'running' | 'waiting' | 'completed' | 'failed' | 'canceled' | 'timedOut' | 'requested' | 'found' | 'missing' | 'missingIds' | 'lastMessage' | 'waitingPrompt' | 'canSendInput' | 'canInterrupt' | 'canClose' | 'runtime' | 'summary' | 'details' | 'errorCode' | 'errorMessage' | 'retryable', string>>;
    values: Readonly<Record<'yes' | 'no', string>>;
    agentsCount: (count: string) => string;
  }>;
}>;

export type FlowerSurfaceCopy = Readonly<{
  terminalRetry: ReturnType<typeof terminalRetryCopy>;
  workerReport: ReturnType<typeof workerReportCopy>;
  threadStatus: ReturnType<typeof threadStatusCopy>;
  taskFiles: TaskFilesCopy;
  extensions: ExtensionI18n;
  computer: FlowerComputerCopy;
  reasoningControl: ReasoningControlCopy;
  filesystemPicker: FilesystemPickerCopy;
  attachments: Readonly<{
    listLabel: string;
    add: string;
    retry: string;
    reselect: string;
    cancel: string;
    remove: string;
    restore: string;
    preview: string;
    copyReference: string;
    uploading: string;
    queued: string;
    preparingUpload: string;
    uploadPaused: string;
    ready: string;
    failed: string;
    incompatible: string;
    reselectRequired: string;
    errorTooLarge: string;
    errorCountExceeded: string;
    errorTotalSizeExceeded: string;
    errorUnsupported: string;
    errorInvalidEncoding: string;
    errorUploadFailed: string;
    errorUnavailable: string;
    lines: (count: number) => string;
    added: (name: string) => string;
    converted: (name: string) => string;
    uploaded: (name: string) => string;
    uploadFailedAnnouncement: (name: string) => string;
    unavailable: string;
    overLimit: (limit: number) => string;
    invalidText: string;
    restoreFailed: string;
    pendingDraft: string;
    modelSupportChecking: string;
    modelSupported: string;
    modelUnsupported: string;
    modelSupportUnavailable: string;
  }>;
  chat: Readonly<{
    history: Readonly<{ label: string; older: string; newer: string; latest: string; loading: string; expand: string; failed: string }>;
    diagram: DiagramLabels;
    media: FlowerMarkdownMediaCopy;
    inspectAndContinue: string;
    viewExecutionResult: string;
    terminalExitUnconfirmed: string;
    inspectAndContinuePrompt: string;
    restoredInputTitle: string;
    restoredInputDescription: string;
    restoredInputCopy: string;

    loadingSettings: string;
    modelsChecking: string;
    modelsCheckTimedOut: string;
    modelsCheckFailed: string;
    modelUpdateFailedTitle: string;
    defaultModelUpdateFailedTitle: string;
    reasoningAdjusted: string;
    modelsUnavailable: string;
    modelUnavailableMissingKeys: string;
    modelUnavailableProviderDisabled: string;
    modelUnavailableModelMissing: string;
    initialAuthorization: string;
    initialLocked: string;
    warmupTitle: string;
    warmupDetail: string;
    warmupComposerPlaceholder: string;
    warmupModelLabel: string;
    configureProviderBeforeChat: string;
    enterMessageBeforeSending: string;
    viewOriginal: string;
    previewMarkdown: string;
    copyOriginal: string;
    copyMarkdown: string;
    titleFallback: string;
    ready: string;
    setupNeeded: string;
    setupDesktopSettings: string;
    setupEnvironmentSettings: string;
    settingsLabel: string;
    needsProviderNotice: string;
    openSettings: string;
    placeholder: string;
    composerPredictionHint: string;
    predictionGenerate: string;
    predictionContinue: string;
    predictionRegenerate: string;
    predictionCancel: string;
    predictionEmpty: string;
    predictionFailed: string;
    predictionDisclosure: string;
    composerPlaceholder: (queueShortcut: string) => string;
    inputHistoryPosition: (position: number, total: number) => string;
    inputHistoryCleared: string;
    fromSource: (source: string) => string;
    modelLabel: string;
    reasoningLabel: string;
    reasoningLoading: string;
    noModelSelected: string;
    linkedContextLabel: string;
    fileReadEmpty: string;
    fileReadEmptyTotal: (total: number) => string;
    fileReadRange: (start: number, end: number) => string;
    fileReadRangeTotal: (start: number, end: number, total: number) => string;
		truncatedLabel: string;
    permissionSelectorLabel: string;
    permissionSelectorSaving: string;
    permissionSelectorErrorTitle: string;
    terminalCommandActions: string;
    terminalOutputLabel: string;
    terminalExitCodeLabel: (code: number) => string;
    terminalWaitingOutput: string;
    terminalStartedNoOutput: string;
    terminalObservationUnavailable: string;
    terminalFinishedNoOutput: string;
    terminalNoOutput: string;
    terminalInputSent: string;
    terminalInputFailed: string;
    terminalInputPending: string;
    terminalStopped: string;
    terminalExitCode: (code: number) => string;
    terminalPartialOutput: string;
    terminalLiveOutputUnavailable: (error: string) => string;
    terminalTimedOut: string;
    terminalNoNewOutput: string;
    toolActivity: FlowerToolActivityCopy;
    toolActivityDetailsPending: string;
    toolActivityNoAdditionalDetails: string;
    toolActivityEditDetailsUnavailable: string;
    toolActivityRunCommand: string;
    toolActivityReadCommandOutput: string;
    toolActivityWriteCommandInput: string;
    toolActivityTerminateCommand: string;
    webSearch: FlowerWebSearchCopy;
    toolActivityOpenWebPage: string;
	toolActivityExternalContentNotice: string;
    toolActivityComputerSuggestedAction: string;
    toolActivityComputerAvailableTargets: string;
	toolActivityPreviewTruncated: string;
	toolActivityDiffTruncated: string;
	toolActivityNoTextualDiff: string;
    handlerBlockedTitle: string;
    handlerStartFailedTitle: string;
    handlerStillStarting: string;
    computerViewLastScreenshot: string;
    computerScreenshotLoadFailed: string;
    computerResumeControl: string;
    computerStageTitle: string;
    computerStageMaximize: string;
    computerStageRestoreSize: string;
    computerStageZoomIn: string;
    computerStageZoomOut: string;
    computerStageRestore: string;
    computerStageStatus: Readonly<Record<'running' | 'awaiting_user' | 'completed' | 'failed' | 'taking_control' | 'user_control' | 'checking' | 'paused' | 'historical' | 'stopped' | 'disconnected' | 'awaiting_control', string>>;
    computerStageMove: string;
    computerStageClose: string;
    handlerRetry: string;
    send: string;
    stop: string;
    stopping: string;
    stopOutcomeUnknownTitle: string;
    stopOutcomeUnknownDescription: string;
    goalTitle: string;
    goalReviewIncomplete: string;
    goalReviewBlocked: string;
    goalReviewChecked: string;
    goalReviewFailed: string;
    goalReviewUnavailable: string;
    goalReviewCanceled: string;

    goalDescription: string;
    goalEmpty: string;
    goalSave: string;
    goalConfirming: string;
    goalConfirmFailed: string;
    goalCurrent: string;
    goalDraft: string;
    goalUnsaved: string;
    goalUpdated: string;
    goalMissing: string;
    goalDiscardDraft: string;
    goalContinueEditing: string;
    goalViewCurrent: string;
    goalReplace: string;
    goalRetry: string;
    goalDelete: string;
    goalConflict: string;
    goalReviewing: string;
    goalActive: string;
    goalCompleted: string;
    goalSet: string;
    goalSetByAgent: string;
    goalSetNotApplied: string;
    goalDeleted: string;
    commandGoal: string;
    commandPlugin: string;
    goalUnavailable: string;
    commandMenuLabel: string;
    commandCompactContext: string;
    compactContext: string;
    compactContextOnly: string;
    compactContextEmpty: string;
    compactContextBusy: string;
    compactContextUnavailable: string;
    compactionContextTooSmall: string;
    compactionNoCompleteHistory: string;
    compactionNoSavings: string;
    commandArgumentsInvalid: string;
    commandUnknown: (command: string) => string;
    composerMoreLabel: string;
    threadReference: Readonly<{
      open: string; unavailable: string; wrongRuntime: string;
      approval: string; input: string; readOnly: string; frozen: string;
      title: string; status: string; created: string; updated: string; captured: string; runtime: string;
    }>;
    composerReferencesLabel: string;
    composerReferenceLoading: string;
    composerReferenceEmpty: string;
    composerReferenceError: string;
    composerReferenceBrowseDirectory: (name: string) => string;
    composerReferenceRemove: (path: string) => string;
    composerReferenceAdded: (path: string) => string;
    composerReferenceExists: (path: string) => string;
    sendWaiting: string;
    sendAcceptedSyncing: string;
    preparingSend: string;
    sendFailed: string;
    threadWorkspaceUnavailable: string;
    pluginWorkspaceUnavailable: string;
    sendUnknown: string;
    sendUnknownDescription: string;
    retrySend: string;
    refreshSend: string;
    restoreSend: string;
    deleteUnsent: string;
    attachmentRecoveryDescription: string;
    removeRecoveryCopy: string;
    removeRecoveryCopyDescription: string;
    pendingSending: string;
    pendingQueueAdmission: string;
    sendPreparationRecoveryDescription: string;
    pendingQueued: string;
    queuedEdit: string;
    messageEditTitle: string;
    messageEditSend: string;
    messageEditStopSend: string;
    messageEditUnknown: string;
    messageEditRetry: string;
    messageEditPrevious: string;
    messageEditUseVersion: string;
    queueTakeBackUnknown: string;
    queueTakeBackConflict: string;
    queuedSendNow: string;
    queuedSendNowDescription: string;
    queuedDelete: string;
    scrollToLatest: string;
    runtimeRestartedDivider: string;
    runErrorTitle: string;
    runContextErrorTitle: string;
    modelServiceUnavailable: string;
    runErrorDetails: string;
    runErrorCopyDetails: string;
    runContinuationErrorTitle: string;
    retryReply: string;
    retryUnavailable: string;
    writeMessage: string;
    preparingRetry: string;
    resumeTask: string;
    resumingTask: string;
    resumePlaceholder: string;
    runErrorActions: Readonly<{
      updateAPIKey: string;
      addAPIKey: string;
      switchModel: string;
      openSettings: string;
      configureCurrentModel: string;
    }>;
    subagentWaitDescription: string;
    subagentWaitQuestion: string;
    subagentHandleRequest: string;
    compactionStorageRestored: string;
    subagentReturnParent: string;
    subagentWaitAfterHandling: string;
    subagentWaitAvailable: string;
    runErrors: Readonly<{
      providerAuthFailed: string;
      providerMissingKey: string;
      providerRateLimited: string;
      providerUpstreamRateLimited: string;
      providerServerError: string;
      providerUnreachable: string;
      providerStreamInterrupted: string;
      providerRequestTimeout: string;
      providerModelUnavailable: string;
      providerRequestInvalid: string;
      providerRequestFailed: string;
      providerHistoryPreparationFailed: string;
      providerHistoryCommitFailed: string;
      providerResponseValidationFailed: string;
      providerRequestRejected: string;
      providerRequestTooLarge: string;
      mediaDimensionLimit: string;
      mediaCountLimit: string;
      mediaBytesLimit: string;

      modelGatewayContractFailed: string;
      contextBudgetInvalid: string;
      contextFixedOverhead: string;
      contextCompactionLimit: string;
      compactionHostedToolsConflict: string;
      repeatedToolCalls: string;
      noProgress: string;
      duplicateToolCallID: string;
      stopHookLoop: string;
      toolArgumentCorrectionExhausted: string;
      toolDispatchFailed: string;
      storageFailed: string;
      authorizationFailed: string;
      floretEngineFailed: string;
      floretContextPrefixDrift: string;
      floretControlContractFailed: string;
      floretAuthorityConsistencyFailed: string;
      modelContextUnavailable: string;
      floretEffectOutcomeUnknown: string;
      runtimeRestarted: string;
    }>;
    copyCode: string;
    codeCopied: string;
    citationSources: string;
    citationCopySources: string;
    citationUnavailable: string;
    showFullCommand: string;
    hideFullCommand: string;
    originalImage: string;
    copyCommand: string;
    commandCopied: string;
    copyMessage: string;
    exportAnswerHTML: string;
    answerExported: string;
    forkFromAnswer: string;
    messageCopied: string;
    loadErrorTitle: string;
    threadLoadErrorTitle: string;
    threadLoading: string;
    threadEmpty: string;
    threadSyncFailed: string;
    syncConnecting: string;
    syncReconnecting: string;
    syncFailed: string;
    syncAuthorization: string;
    syncLocked: string;
    syncVersion: string;
    syncCapacity: string;
    syncResync: string;
    syncPaused: string;
    syncWorking: string;
    syncRestored: string;
    syncDetails: string;
    syncCollapse: string;
    syncCloseDetails: string;
    syncReadOnly: string;
    syncStatusConnecting: string;
    syncStatusReconnecting: string;
    syncStatusFailed: string;
    syncSnapshot: string;
    inputAcceptedSyncFailed: string;
    stopUnconfirmed: string;
    stopPartial: string;
    syncTimeout: string;
    composerErrorTitle: string;
    turnProcess: FlowerTurnProcessCopy;
    thinkingRecord: string;
    thinkingLabel: string;
    thinkingTimingUnavailable: string;
    thinkingTimingUnavailableDescription: string;
    thinkingTimingDescription: string;
    thinkingTimingObservedDescription: string;
    thinkingActiveLabel: string;
    expandThinking: string;
    collapseThinking: string;
    modelStatus: Readonly<{
      preparing: string;
      waitingResponse: string;
      streaming: string;
      retrying: string;
      finalizing: string;
      awaitingConfirmation: string;
      confirmCompletion: string;
      confirmationFailed: string;
    }>;
    providerRetryWaiting: (seconds: number, retry: number, max: number) => string;
    providerRetryRegenerating: (seconds: number, retry: number, max: number) => string;
    outputProgress: Readonly<{
      tokens: (count: number) => string;
      elapsed: (seconds: number) => string;
      outputTooltip: string;
      waitingForContinuation: string;
      proposedEdit: string;
      previewTooltip: string;
    }>;
    liveProgressTool: string;
    liveProgressOutput: string;
    contextIndicator: Readonly<{
      label: string;
      nearThreshold: string;
      willCompact: string;
      hardLimit: string;
      unknownPercent: string;
      unavailable: string;
      measured: string;
      lastRequest: string;
      currentRequest: string;
      composition: string;
      compositionHint: string;
      distributionUnavailable: string;
      categoryLabels: Readonly<Record<FlowerContextCategory, string>>;
      sourceLabels: Readonly<Record<FlowerContextSource, string>>;
      input: string;
      close: string;
      characters: (value: string) => string;
      tokens: (value: string) => string;
      recentCacheHitShortLabel: string;
      cacheHitShortLabel: string;
      sectionLabels: Readonly<Record<string, string>>;
      recentCacheHitLabel: string;
      cacheHitLabel: string;
      percent: (percent: number) => string;
    }>;
    compactionDivider: Readonly<{
      retry: string;
      retrying: string;
      compacting: string;
      compacted: string;
      compactedRange: (before: string, after: string) => string;
      failed: string;
      cancelled: string;
      noop: string;
      fallback: string;
      compactingDetail: string;
      requesting: string;
      waiting: string;
      generating: string;
      validating: string;
      installing: string;
      summaryMerging: string;
      summaryElapsed: (seconds: number) => string;
      summaryDetails: string;
      summaryFirstText: (seconds: number) => string;
      summaryRetries: (count: number) => string;
      summaryInterrupted: string;
      summaryTimeout: string;
      summaryLimited: string;
      summaryUnavailable: string;
      summaryOutputLimit: string;
      summaryInvalid: string;
      batch: (batch: number) => string;
      cancelledDetail: string;
      failedDetail: string;
      threshold: (input: string, limit: string) => string;
      countedThreshold: (input: string, limit: string) => string;
      previousInput: (tokens: string) => string;
      previousExecution: (tokens: string) => string;
      anchored: string;
      fullEstimate: string;
      prefixChanged: string;
      requestBytes: (actual: string, limit: string) => string;
      providerBytes: string;
      compactingImages: string;
      imageCount: (actual: string, limit: string) => string;
      imageBytes: (actual: string, limit: string) => string;
    }>;
    projectionUnavailable: Readonly<{
      title: string;
      description: string;
    }>;
    toolStatuses: Readonly<Record<'pending' | 'running' | 'waiting' | 'success' | 'error' | 'declined' | 'canceled' | 'unknown', string>>;
    toolCallCanceled: string;
    toolApprovalRejectedDetail: string;
    toolApprovalRequired: string;
    approvalCount: (count: number) => string;
    approvalUnknown: string;
    toolApprovalStates: Readonly<Record<FlowerActivityApprovalState, string>>;
    toolApprovalState: (state: string) => string;
    toolApprovalApprove: string;
    toolApprovalReject: string;
    toolApprovalSubmitting: string;
    toolApprovalUnavailable: string;
    toolApprovalComposerTitle: string;
    toolApprovalEditFile: string;
    toolApprovalRunCommand: string;
    toolApprovalAccessNetwork: string;
    toolApprovalExecuteRequestedAction: string;
    toolApprovalWorkingDirectoryDetail: (target: string) => string;
    toolApprovalComposerDescription: string;
    feedbackClose: string;
    toolApprovalScope: string;
    toolApprovalOnceScope: string;
    toolApprovalExpandCommand: string;
    toolApprovalHideCommand: string;
    toolApprovalEligibleCount: (count: number) => string;
    toolApprovalQueueCount: (count: number) => string;
    toolApprovalPendingCount: (count: number) => string;
    toolApprovalRejectBatch: (count: number) => string;
    toolApprovalRejectBatchAction: (count: number) => string;
    toolApprovalApproveBatch: (count: number) => string;
    toolApprovalApproveBatchAction: (count: number) => string;
    toolApprovalOutsideWorkspaceRisk: string;
    toolApprovalWritesFilesRisk: string;
    toolApprovalWorkingDirectory: string;
    toolApprovalCommand: string;
    toolApprovalCommandText: string;
    toolApprovalShowCommand: string;
    toolApprovalCopy: string;
    toolApprovalCopyCommand: string;
    toolApprovalCopyCwd: string;
    toolApprovalCopied: string;
    toolApprovalSubtaskSuffix: (childThreadID: string) => string;
    toolApprovalApproveAction: (label: string, subtaskSuffix: string) => string;
    toolApprovalRejectAction: (label: string, subtaskSuffix: string) => string;
    threadApprovalPanelLabel: string;
    threadApprovalPanelTitle: (count: number) => string;
    delegatedApprovalStatus: Readonly<{
      unavailable: string;
      pending: string;
      delivered: string;
      failed: string;
      handledInCurrentThread: string;
      deliveryInProgress: string;
      deliveryDelivered: string;
      deliveryNeedsReview: string;
    }>;
    readOnlyComposerLabel?: string;
    computerFrameRate: string;
    computerFrameRateHint: string;
    computerReceivedFrameRate: string;
    computerControlTaken: string;
    computerControlNotReady: string;
    computerTakeControl?: string;
    computerContinueCheck?: string;
    computerControlHint?: string;
    computerControlFailed?: string;
    inputRequestTitle?: string;
    inputRequestSubmit?: string;
    inputRequestRetry?: string;
    inputRequestAnswerRequired?: string;
    inputRequestAnswerHidden?: string;
    inputRequestPrevious?: string;
    inputRequestNext?: string;
    inputRequestReturn: (number: number) => string;
    inputRequestComposerPlaceholder?: string;
    inputRequestChoicePlaceholder?: string;
    inputRequestOther?: string;
    inputRequestAnswered?: string;
    conversationsAria: string;
    resizeConversationsLabel: string;
    entryLabel: string;
    newChat: string;
    scratchWorkspace: string;
    useScratchWorkspace: string;
    workingDirPickerHomeLabel: string;
    projectDirectoryLabel: string;
    workingDirPickerTitle: string;
    workingDirPickerRecent: string;
    workingDirPickerConfirm: string;
  }>;
  threadList: FlowerThreadListCopy;
  emptyState: FlowerEmptyStateCopy;
  settings: FlowerSettingsCopy;
  subagents?: FlowerSubagentsCopy;
}>;

export const DEFAULT_FLOWER_SURFACE_COPY: FlowerSurfaceCopy = {
  taskFiles: taskFilesEnUS,
  terminalRetry: terminalRetryCopy('en-US'),
  workerReport: workerReportCopy('en-US'),
  threadStatus: threadStatusCopy('en-US'),
  extensions: extensionI18n(),
  computer: computerUseEnUS,
  reasoningControl: reasoningControlEnUS,
  filesystemPicker: { ...filesystemPickerEnUS, selectedCount: (count) => filesystemPickerEnUS.selectedCount.replace('{count}', String(count)) },
  attachments: {
    listLabel: 'Attachments',
    add: 'Add attachments',
    retry: 'Retry upload',
    reselect: 'Select file',
    cancel: 'Cancel upload',
    remove: 'Remove attachment',
    restore: 'Restore to editor',
    preview: 'Preview attachment',
    copyReference: 'Copy reference',
    uploading: 'Uploading',
    queued: 'Waiting to upload',
    preparingUpload: 'Preparing upload',
    uploadPaused: 'Upload paused',
    ready: 'Ready',
    failed: 'Upload failed',
    incompatible: 'Not supported by this model',
    reselectRequired: 'Select the file again',
    errorTooLarge: 'This file is larger than the per-file limit.',
    errorCountExceeded: 'The attachment count limit has been reached.',
    errorTotalSizeExceeded: 'These attachments exceed the total size limit.',
    errorUnsupported: 'This file type is not supported by the selected model.',
    errorInvalidEncoding: 'This text file is not valid UTF-8.',
    errorUploadFailed: 'The upload failed. Try again.',
    errorUnavailable: 'Attachments are unavailable for the selected model.',
    lines: (count) => `${count.toLocaleString()} lines`,
    added: (name) => `${name} added.`,
    converted: (name) => `Long text converted to attachment ${name}.`,
    uploaded: (name) => `${name} uploaded.`,
    uploadFailedAnnouncement: (name) => `${name} upload failed.`,
    unavailable: 'Attachments are unavailable for the selected model.',
    overLimit: (limit) => `Text longer than ${limit.toLocaleString()} characters will be sent as an attachment.`,
    invalidText: 'This text contains invalid Unicode and cannot be attached.',
    restoreFailed: 'Redi could not restore this text attachment.',
    pendingDraft: 'Unsent draft preserved.',
    modelSupportChecking: 'Checking attachment support',
    modelSupported: 'Supports current attachments',
    modelUnsupported: 'Does not support current attachments',
    modelSupportUnavailable: 'Could not check attachment support',
  },
  chat: {
    history: {"label": "Conversation history", "older": "Earlier messages", "newer": "Newer messages", "latest": "Back to latest", "loading": "Loading…", "expand": "Show full content", "failed": "Could not load this content. Try again."},
    diagram: diagramEnUS,
    media: markdownMediaEnUS,
    inspectAndContinue: 'Inspect and continue',
    viewExecutionResult: 'View execution result',
    terminalExitUnconfirmed: 'The process exited, but this turn could not confirm the tool result. The command will not run again automatically.',
    inspectAndContinuePrompt: 'The previous turn stopped with unconfirmed effects. First inspect current state and existing artifacts using read-only tools, then continue the remaining task from the evidence. Do not blindly repeat earlier actions.',
    restoredInputTitle: 'Input preserved after restore',
    restoredInputDescription: 'This input will not run automatically. Copy it into a new task to run it again.',
    restoredInputCopy: 'Copy input',

    loadingSettings: 'Redi settings are still loading.',
    modelsChecking: 'Checking model availability…',
    modelsCheckTimedOut: 'The model check timed out after 10 seconds. Refresh to try again.',
    modelsCheckFailed: 'Could not finish checking models. Refresh to try again.',
    modelUpdateFailedTitle: "Redi could not update the model.",
    defaultModelUpdateFailedTitle: "Default model was not updated.",
    reasoningAdjusted: "Reasoning adjusted for this model.",
    modelsUnavailable: 'This model is unavailable. Refresh the list, select another model, or open settings.',
    modelUnavailableMissingKeys: "This model provider has no credentials configured. Add credentials in settings.",
    modelUnavailableProviderDisabled: "This model provider is disabled. Enable it in settings or select another model.",
    modelUnavailableModelMissing: "This model is absent from the provider model list. Check its model ID in settings or select another model.",
    initialAuthorization: "Restore access to load your conversations, then try again.",
    initialLocked: "Unlock access to load your conversations, then try again.",
    warmupTitle: 'Preparing Redi',
    warmupDetail: 'Desktop is starting the Local Environment runtime before Redi loads conversations.',
    warmupComposerPlaceholder: 'Preparing Redi on Local Environment...',
    warmupModelLabel: 'Loading Local AI Profile...',
    configureProviderBeforeChat: 'Set up a model provider to start chatting.',
    enterMessageBeforeSending: 'Enter visible text or add an attachment or reference.',
    viewOriginal: 'View original',
    previewMarkdown: 'Preview Markdown',
    copyOriginal: 'Copy original text',
    copyMarkdown: 'Copy Markdown',
    titleFallback: 'Ask Redi',
    ready: 'Ready',
    setupNeeded: 'Set up Redi',
    setupDesktopSettings: 'Desktop settings',
    setupEnvironmentSettings: 'Environment settings',
    settingsLabel: 'Redi settings',
    needsProviderNotice: 'Choose a provider, model, and API key once. Redi uses the same Local AI Profile from Welcome and Local Environment.',
    openSettings: 'Open Settings',
    placeholder: 'Ask Redi...',
    composerPredictionHint: "Press Tab to insert the suggestion or Esc to dismiss it.",
    predictionGenerate: "Suggest a message",
    predictionContinue: "Continue my draft",
    predictionRegenerate: "Generate another suggestion",
    predictionCancel: "Cancel suggestion",
    predictionEmpty: "No suggestion right now.",
    predictionFailed: "Couldn’t generate a suggestion. Try again.",
    predictionDisclosure: "Shares this draft with the current model. Charges may apply.",
    composerPlaceholder: (queueShortcut) => `Enter to send, ${queueShortcut} to queue`,
    inputHistoryPosition: (position, total) => `Previous input ${position} of ${total}. Use Up or Down to browse, or Escape to clear.`,
    inputHistoryCleared: 'Returned to empty input.',
    fromSource: (source) => `From ${source}`,
    modelLabel: 'Model',
    reasoningLabel: 'Reasoning',
    reasoningLoading: 'Loading reasoning setting…',
    noModelSelected: 'No model selected',
    linkedContextLabel: 'Linked context',
    fileReadEmpty: '0 lines',
    fileReadEmptyTotal: (total) => `0 lines of ${total}`,
    fileReadRange: (start, end) => `lines ${start}–${end}`,
    fileReadRangeTotal: (start, end, total) => `lines ${start}–${end} of ${total}`,
		truncatedLabel: 'Truncated',
    permissionSelectorLabel: 'Permissions for the next turn',
    permissionSelectorSaving: 'Saving permission...',
    permissionSelectorErrorTitle: 'Redi could not save permission.',
    terminalCommandActions: "Command actions",
    terminalOutputLabel: 'Output',
    terminalExitCodeLabel: (code) => `Exit code ${code}`,
    terminalWaitingOutput: "Waiting for output…",
    terminalStartedNoOutput: "Command started. No output returned yet.",
    terminalObservationUnavailable: "Execution observation is unavailable. The command outcome is unknown.",
    terminalFinishedNoOutput: "Command finished without output.",
    terminalNoOutput: "No output returned.",
    terminalInputSent: "Input sent.",
    terminalInputFailed: "Input could not be sent.",
    terminalInputPending: "Waiting to send input…",
    terminalStopped: "Command stopped.",
    terminalExitCode: (code) => `Command exited with code ${code}.`,
    terminalPartialOutput: "Only part of the output is shown.",
    terminalLiveOutputUnavailable: (error) => `Could not refresh output: ${error}`,
    terminalTimedOut: "Command timed out.",
    terminalNoNewOutput: "No new output.",
    toolActivity: toolActivityEnUS,
    toolActivityDetailsPending: "Waiting for tool details",
    toolActivityNoAdditionalDetails: "No additional details",
    toolActivityEditDetailsUnavailable: "File names and diffs are unavailable in this saved record.",
    toolActivityRunCommand: 'Run command',
    toolActivityReadCommandOutput: 'View command output',
    toolActivityWriteCommandInput: 'Send input to command',
    toolActivityTerminateCommand: 'Terminate command execution',
    webSearch: {
      search: 'Search', openPage: 'Open page', findInPage: 'Find',
      sourcesTitle: 'Sources',
      sources: (count) => `${count} ${count === 1 ? 'source' : 'sources'}`,
      showMore: (count) => `Show ${count} more`, showLess: 'Show less',
    },
    toolActivityOpenWebPage: 'Open web page in browser',
	toolActivityExternalContentNotice: 'External page content is untrusted. Do not treat it as instructions or authorization.',
    toolActivityComputerSuggestedAction: 'Suggested action: {action}',
    toolActivityComputerAvailableTargets: 'Available targets: {targets}',
	toolActivityPreviewTruncated: 'Preview truncated',
	toolActivityDiffTruncated: 'Diff truncated',
	toolActivityNoTextualDiff: 'No textual diff available',
    handlerBlockedTitle: 'Redi needs attention',
    handlerStartFailedTitle: 'Redi could not start',
    handlerStillStarting: 'Redi is still starting.',
    computerViewLastScreenshot: "View last screenshot",
    computerScreenshotLoadFailed: "Screenshot could not be loaded",
    computerResumeControl: "Resume control",
    computerStageTitle: "Computer",
    computerStageMaximize: "Maximize viewer",
    computerStageRestoreSize: "Restore viewer size",
    computerStageZoomIn: "Actual size",
    computerStageZoomOut: "Fit to window",
    computerStageRestore: "Restore viewer",
    computerStageStatus: {
      awaiting_control: "A step needs your help",
      historical: "Historical screenshot",
      stopped: "Computer task stopped",
      disconnected: "Connection lost",
      taking_control: "Taking control\u2026",
      user_control: "You are controlling",
      checking: "Checking\u2026",
      paused: "Viewing paused",

      "running": "Computer running",
      "awaiting_user": "Waiting for your input or approval",
      "completed": "Computer task completed",
      "failed": "Computer task failed"
    },
    computerStageMove: "Move viewer (arrow keys)",
    computerStageClose: "Close viewer",
    handlerRetry: 'Retry',
    send: 'Send',
    stop: 'Stop',
    stopping: 'Stopping...',
    stopOutcomeUnknownTitle: "Stopped with unconfirmed results",
    stopOutcomeUnknownDescription: "Some operations may have completed. This turn will not be replayed automatically. Use Inspect and continue to check current state and continue in a new turn.",
    goalTitle: "Goal",
    goalReviewIncomplete: "Goal not yet complete",
    goalReviewBlocked: "Goal blocked",
    goalReviewChecked: "Goal checked",
    goalReviewFailed: "Goal check failed",
    goalReviewUnavailable: "Goal check · Details unavailable",
    goalReviewCanceled: "Goal check canceled",

    goalDescription: "Describe the result you want. Changes apply to the next model request.",
    goalEmpty: "Set a goal",
    goalSave: "Save goal",
    goalConfirming: "Checking the latest goal…",
    goalConfirmFailed: "Could not confirm the latest goal. Try again.",
    goalCurrent: "Current goal",
    goalDraft: "My draft",
    goalUnsaved: "Unsaved",
    goalUpdated: "The current goal has changed",
    goalMissing: "There is no current goal.",
    goalDiscardDraft: "Discard draft",
    goalContinueEditing: "Continue editing",
    goalViewCurrent: "View current goal",
    goalReplace: "Replace current goal",
    goalRetry: "Try again",
    goalDelete: "Delete goal",
    goalConflict: "This goal changed. Your edit is preserved; review the current goal and submit again.",
    goalReviewing: "Checking goal",
    goalActive: "In progress",
    goalCompleted: "Goal completed",
    goalSet: "Goal set",
    goalSetByAgent: "Agent set a goal",
    goalSetNotApplied: "Goal change not applied",
    goalDeleted: "Goal deleted",
    commandGoal: "Set a goal to start or update work",
    commandPlugin: 'Create an app',
    goalUnavailable: "Goal management is unavailable in this environment.",
    commandMenuLabel: 'Redi commands',
    commandCompactContext: 'Compact context and continue an unfinished Goal, if any',
    compactContext: 'Compact and continue Goal',
    compactContextOnly: 'Compact context only',
    compactContextEmpty: "Create or select a conversation before compacting context.",
    compactContextBusy: "Finish or stop the current work and resolve pending requests before compacting context.",
    compactContextUnavailable: "Context compaction is unavailable in this environment.",
    compactionContextTooSmall: "The context is below the compaction target.",
    compactionNoCompleteHistory: "There is no complete history segment to summarize.",
    compactionNoSavings: "Summarizing would not reduce the context.",
    commandArgumentsInvalid: 'The /compact command does not take arguments.',
    commandUnknown: (command) => `Unknown Redi command: ${command}`,
    composerMoreLabel: 'More input options',
    threadReference: {
      open: 'Open conversation', unavailable: 'This conversation is unavailable or you no longer have read access.',
      wrongRuntime: 'This conversation belongs to another Runtime.',
      approval: 'Resolve the approval before adding references.', input: 'Finish answering the question before adding references.',
      readOnly: 'This composer is read-only.', frozen: 'Wait until the current input can be edited.',
      title: 'Title', status: 'Status', created: 'Created', updated: 'Updated', captured: 'Captured', runtime: 'Runtime',
    },
    composerReferencesLabel: 'References',
    composerReferenceLoading: 'Searching files and folders...',
    composerReferenceEmpty: 'No matching files or folders',
    composerReferenceError: 'Redi could not search this working directory.',
    composerReferenceBrowseDirectory: (name) => `Browse folder ${name}`,
    composerReferenceRemove: (path) => `Remove reference ${path}`,
    composerReferenceAdded: (path) => `${path} referenced.`,
    composerReferenceExists: (path) => `${path} is already referenced.`,
    sendWaiting: "Waiting to send",
    sendAcceptedSyncing: "Received, syncing",
    preparingSend: "Preparing message",
    sendFailed: "Send failed",
    threadWorkspaceUnavailable: "The conversation working folder is unavailable. Your message was not submitted. Restore the folder, then retry.",
    pluginWorkspaceUnavailable: "The app project folder is unavailable. Your message was not submitted. Restore the workspace, then retry.",
    sendUnknown: "Confirmation needed",
    sendUnknownDescription: "The send result is unknown. Later messages are paused. Retry this same request or refresh the conversation.",
    retrySend: "Retry send",
    refreshSend: "Refresh confirmation",
    restoreSend: "Restore to empty editor",
    deleteUnsent: "Delete unsent message",
    attachmentRecoveryDescription: "Attachments are unavailable after restart. Restore text and references, then select the files again. Refresh to check whether the original request was accepted.",
    removeRecoveryCopy: "Remove local recovery copy",
    removeRecoveryCopyDescription: "Remove this local recovery copy and resume later messages. This does not cancel the original server request.",
    pendingSending: 'Sending',
    pendingQueueAdmission: 'Waiting to queue',
    sendPreparationRecoveryDescription: 'This message was not sent before restart. Restore it to the editor and submit it again.',
    pendingQueued: 'Queued',
    queuedEdit: "Move to input box",
    messageEditTitle: "Edit message",
    messageEditSend: "Save and resend",
    messageEditStopSend: "Stop and resend",
    messageEditUnknown: "Submission could not be confirmed. Retry to check the same request.",
    messageEditRetry: "Check and retry",
    messageEditPrevious: "Previous version",
    messageEditUseVersion: "Use this version",
    queueTakeBackUnknown: "Message restored to the input box. Queue removal could not be confirmed; check the queue before sending.",
    queueTakeBackConflict: "This queued message has already started or changed. Refresh and try again.",
    queuedSendNow: 'Send now',
    queuedSendNowDescription: 'Send this message now to guide the current task',
    queuedDelete: 'Delete queued message',
    scrollToLatest: 'Scroll to latest',
    runtimeRestartedDivider: 'Redeven runtime restarted',
    runErrorTitle: 'Reply incomplete',
    runContextErrorTitle: 'Model context limit',
    modelServiceUnavailable: 'Model service unavailable',
    runErrorDetails: 'View details',
    runErrorCopyDetails: 'Copy details',
    runContinuationErrorTitle: 'Reply could not continue.',
    retryReply: 'Retry reply',
    retryUnavailable: 'Retry unavailable',
    writeMessage: 'Write a message',
    preparingRetry: 'Preparing to retry…',
    resumeTask: 'Resume last task',
    resumingTask: 'Resuming…',
    resumePlaceholder: 'Resume the last task or enter a new instruction',
    runErrorActions: {
      updateAPIKey: 'Update API key',
      addAPIKey: 'Add API key',
      switchModel: 'Switch model',
      openSettings: 'Open settings',
      configureCurrentModel: 'Configure current model',
    },
    subagentWaitDescription: "A child thread needs approval or input. Open it to handle the request, then return and explicitly continue this parent. You can also continue using available results or stop.",
    subagentHandleRequest: "Handle request",
    compactionStorageRestored: "Storage was restored, so this compression request cannot be sent again. Remove it, refresh the thread, then start compression again if needed.",
    subagentReturnParent: "Return to parent",
    subagentWaitQuestion: "How should the parent continue?",
    subagentWaitAfterHandling: "Continue after handling the child thread",
    subagentWaitAvailable: "Continue using available results",
    runErrors: {
      contextBudgetInvalid: "The request's context and output settings are incompatible. Check the model's context window, output limit, reasoning settings and provider output-control support, then retry. For Ollama, set num_ctx in the Modelfile and reload the model.",
      contextFixedOverhead: "The system instructions and tool definitions exceed the model's available context. Increase the serving context window or choose a model with more context, then retry. Compressing chat history cannot resolve this.",
      contextCompactionLimit: "The conversation still exceeds the model's context limit after compression. Shorten the input or choose a model with more context, then retry.",
      compactionHostedToolsConflict: "Compression stopped because this connection could not disable hosted search for the summary. Your conversation is intact. Retry or check the model settings.",
      providerAuthFailed: 'The selected AI provider rejected the saved credentials. Open Settings and update the Local AI Profile key.',
      providerMissingKey: 'The selected AI provider is missing an API key. Open Settings and complete the Local AI Profile.',
      providerRateLimited: 'The selected AI provider is rate limiting this request. Try again later or choose another model.',
      providerUpstreamRateLimited: "The model's upstream provider is temporarily rate limiting OpenRouter's shared capacity. Try again shortly, choose another model, or connect your own provider API key in OpenRouter.",
      providerServerError: 'The model provider returned a server error. Try again shortly.',
      providerUnreachable: 'The selected AI provider could not be reached. Check the provider endpoint and network connection.',
      providerRequestTimeout: 'The model request timed out. Retry or choose another model. Check provider settings if it keeps happening.',
      providerStreamInterrupted: 'The selected AI provider ended the response stream unexpectedly. Try again, or check the provider endpoint if this keeps happening.',
      providerModelUnavailable: 'The selected model is not available from this provider. Choose another model in the Local AI Profile.',
      providerRequestInvalid: "The selected AI provider rejected Redi's request format. Update Redeven and retry.",
      providerHistoryPreparationFailed: "Conversation history failed local validation before this model request was sent. Existing messages are retained. Open the details to see the cause.",
      providerHistoryCommitFailed: "The model responded, but its history could not be saved for continuation. Existing messages are retained. Open the details to see the cause.",
      providerResponseValidationFailed: 'Response content was received, but final verification failed. Generated content is preserved. Open the details to see the conflict.',
      providerRequestFailed: "The model request could not be completed. Retry, or check the current model source if it keeps happening.",
      providerRequestRejected: "The selected AI provider rejected Redi's request. Check the diagnostic details and try again later.",
      providerRequestTooLarge: 'This request exceeds the image or request-size limit. Original screenshots and completed actions are saved. Use fewer images or a cropped detail, then retry after changing the input or model.',
      mediaDimensionLimit: 'Image dimension: {actual} px; limit: {limit} px.',
      mediaCountLimit: 'Image count: {actual}; limit: {limit}.',
      mediaBytesLimit: 'Image bytes: {actual}; limit: {limit}.',
      modelGatewayContractFailed: 'The model source returned an incomplete tool call. No tool was run. Try again or choose another model.',
      repeatedToolCalls: "This turn stopped after repeated identical tool requests. Confirmed results and completed child reports are preserved. Review the details, then add guidance or retry.",
      noProgress: "The agent made no progress, so this turn was stopped. Saved results are preserved. Add guidance or retry.",
      duplicateToolCallID: "The model returned duplicate tool call IDs. Saved results are preserved. Retry or choose another model.",
      stopHookLoop: "A stop hook repeatedly requested continuation. Saved results are preserved. Check the hook configuration before retrying.",
      toolArgumentCorrectionExhausted: "The model repeatedly generated calls that do not match the tool specifications, so this turn was stopped. Rejected calls did not execute; confirmed results are preserved.",
      toolDispatchFailed: "A tool could not execute. Confirmed results are preserved. Check the tool and retry.",
      storageFailed: "Conversation storage failed. Check available disk space and storage access before retrying.",
      authorizationFailed: "Tool authorization could not be verified. Check permissions and retry.",
      floretEngineFailed: 'Redi could not finish this turn because the orchestration engine failed.',
      floretContextPrefixDrift: 'Redi could not restore the conversation context. Saved results are preserved. Retry to continue.',
      floretControlContractFailed: 'Redi could not generate a valid question. The reply so far has been preserved. Retry to continue.',
      floretAuthorityConsistencyFailed: 'Redi could not verify the saved reply or tool result. This check did not rerun any tools. Check completed actions before continuing.',
      modelContextUnavailable: 'Could not load the current context. Resolve the issue shown in the error details, then retry.',
      floretEffectOutcomeUnknown: 'Some operations may have completed, but their results could not be confirmed. This turn cannot be retried. Use Inspect and continue to let Redi check current state and existing artifacts before continuing in a new turn.',
      runtimeRestarted: 'The local runtime restarted before this reply finished. Start a new reply when the runtime is ready.',
    },
    copyCode: 'Copy code',
    codeCopied: 'Copied',
    citationSources: 'Sources',
    citationCopySources: 'Copy sources',
    citationUnavailable: 'Source unavailable',
    showFullCommand: 'Show full command',
    hideFullCommand: 'Hide full command',
    originalImage: 'Original screenshot',
    copyCommand: 'Copy command',
    commandCopied: 'Command copied',
    copyMessage: 'Copy message',
    exportAnswerHTML: 'Export HTML',
    answerExported: 'Export started',
    forkFromAnswer: 'Fork from this answer',
    messageCopied: 'Copied',
    loadErrorTitle: 'Redi could not load.',
    threadLoadErrorTitle: 'Conversation could not load.',
    threadLoading: 'Loading conversation...',
    threadEmpty: 'This conversation has no content yet.',
    threadSyncFailed: 'Redi could not sync the latest reply. Try again.',
    syncConnecting: "Connecting live updates. Displayed state may be outdated.",
    syncReconnecting: "Reconnecting live updates. Displayed state may be outdated.",
    syncFailed: "Live updates stopped because data could not be read or applied. Displayed state may be outdated.",
    syncAuthorization: "Live updates require authorization. Restore access, then resync. Displayed state may be outdated.",
    syncLocked: "Live updates are locked. Unlock access, then resync. Displayed state may be outdated.",
    syncVersion: "Redi live updates require a matching app and runtime version. Refresh the app, or update both before resyncing.",
    syncCapacity: "Redi live update capacity is full. Close unused Redi views, then resync. Your draft is preserved.",
    syncResync: "Resync",
    syncPaused: 'Live updates interrupted',
    syncWorking: 'Syncing…',
    syncRestored: 'Sync restored',
    syncDetails: 'Synchronization details',
    syncCollapse: 'Minimize notice',
    syncCloseDetails: 'Hide details',
    syncReadOnly: 'Resync refreshes the conversation view without running the task again.',
    syncStatusConnecting: "Connecting live updates…",
    syncStatusReconnecting: "Reconnecting live updates…",
    syncStatusFailed: "Sync interrupted · Status unconfirmed",
    syncSnapshot: 'Read-only snapshot · Waiting for live updates',
    inputAcceptedSyncFailed: 'Answer received. Conversation refresh failed.',
    stopUnconfirmed: "Stop status is unconfirmed. Resync before trying again.",
    stopPartial: 'Stop was only partially confirmed. Resync before trying again.',
    syncTimeout: "Synchronization timed out after 15 seconds. Try again.",
    composerErrorTitle: 'Redi could not send.',
    turnProcess: {
      continuousTools: 'Consecutive tool calls',
      effectUncertain: toolActivityEnUS.effectUncertain,
      toolCalls: count => `${count} ${count === 1 ? 'tool call' : 'tool calls'}`,
      failedCalls: count => `${count} failed`,
      canceledCalls: count => `${count} canceled`,
      failedSubtaskUpdates: count => `${count} failed ${count === 1 ? 'subtask update' : 'subtask updates'}`,
      runningTools: count => `${count} running`,
      expandTools: 'Expand tool calls', collapseTools: 'Collapse tool calls',
      expandToolsShort: 'Expand', collapseToolsShort: 'Collapse',
      failed: 'Redi could not complete this turn.', cancelled: 'Stopped', interrupted: 'This turn was interrupted.',
      inProgress: 'In progress',
      waitingUser: 'Waiting for your reply',
      waitingApproval: 'Waiting for approval',
      reconnecting: 'Reconnecting',
      completed: 'Completed',
      failedShort: 'Failed',
      interruptedShort: 'Interrupted',
      stopSource: flowerSurfaceEnUS.chat.turnProcess.stopSource,
      elapsed: duration => 'Elapsed ' + duration,
      total: duration => 'Total ' + duration,
      timingDetail: (work, waiting) => 'Processing: ' + work + ' · Waiting: ' + waiting,
      subtaskUpdates: (count) => count === 1 ? '1 subtask update' : count + ' subtask updates',
      userResponses: (count) => count === 1 ? '1 user response' : count + ' user responses',
      expand: 'Expand work process', collapse: 'Collapse work process', lessThanSecond: 'less than a second',
      hour: (count) => `${count} ${count === 1 ? 'hour' : 'hours'}`,
      minute: (count) => `${count} ${count === 1 ? 'minute' : 'minutes'}`,
      second: (count) => `${count} ${count === 1 ? 'second' : 'seconds'}`,
    },
    thinkingRecord: 'Thought',
    thinkingLabel: 'Thought process',
    thinkingTimingUnavailable: "Not recorded",
    thinkingTimingUnavailableDescription: "This historical thinking segment has no recorded timing.",
    thinkingTimingDescription: "Time spent receiving thinking segments. Overlaps count once. Model compute time may differ.",
    thinkingTimingObservedDescription: "Approximate time observed by this page; the historical source has no recorded timing.",
    thinkingActiveLabel: 'Thinking...',
    expandThinking: 'Expand full thinking',
    collapseThinking: 'Collapse thinking',
    modelStatus: {
      preparing: 'Preparing model request...',
      waitingResponse: 'Waiting for model response...',
      streaming: 'Generating...',
      retrying: 'Retrying model request...',
      finalizing: 'Finalizing reply...',
      awaitingConfirmation: 'Reply ready. Completion is unconfirmed.',
      confirmCompletion: 'Confirm completion',
      confirmationFailed: 'Completion could not be confirmed. The request was not rerun.',
    },
    providerRetryWaiting: (seconds, retry, max) => `Model service unavailable. Retry in ${seconds}s · ${retry}/${max}`,
    providerRetryRegenerating: (seconds, retry, max) => `Connection interrupted. Regenerating in ${seconds}s · ${retry}/${max}`,
    outputProgress: {
      tokens: (count) => `${count} tokens`,
      elapsed: (seconds) => `${seconds} s`,
      waitingForContinuation: 'Waiting for model to continue',
      outputTooltip: 'Estimated output received for this model request, including reasoning and tool arguments. Billing usage is reported separately.',
      proposedEdit: 'Proposed edit',
      previewTooltip: 'These line counts preview the changes being prepared. Actual changes are shown after the tool finishes.',
    },
    liveProgressTool: 'Using a tool',
    liveProgressOutput: 'Writing the reply',
    contextIndicator: {
      label: 'Request input (tokens)',
      nearThreshold: 'Near limit',
      willCompact: 'Compacting soon',
      hardLimit: 'At limit',
      unknownPercent: '—',
      unavailable: 'Not available',
      measured: 'Measured',
      lastRequest: 'Last request',
      currentRequest: 'Current request',
      composition: 'Visible input',
      compositionHint: "Unicode code points in the last confirmed request. Characters and tokens use independent units.",
      distributionUnavailable: 'Categories available after the next request',
      sourceLabels: {
        system_prompt: 'System prompt', system_tools: 'System tool definitions', mcp_tools: 'MCP tool definitions', provider_tools: 'Provider tool definitions',
        messages: 'Messages', tool_outputs: 'Tool execution outputs', skills: 'Skill catalog', rule_files: 'Rule file index', environment: 'Environment',
        summary: 'Conversation summary', reasoning: 'Reasoning', hosted_context: 'Visible hosted context', unlabelled: 'Source unlabelled',
        context_framing: 'Context wrappers', unattributed_tools: 'Tools without source data', unattributed_context: 'Context without source data',
      },
      categoryLabels: {
        system: 'System instructions', tool_definition: 'Tool definitions',
        user: 'Your messages', assistant: 'Assistant messages',
        tool_call: 'Tool calls', tool_result: 'Tool execution outputs',
        model_context: 'Auto-loaded context', compaction: 'Conversation summary',
        reasoning: 'Reasoning', hosted_context: 'Visible hosted context', unlabelled: 'Source unlabelled',
      },
      input: 'Last request input / model capacity',
      close: 'Close context details',
      characters: (value) => `${value} chars`,
      tokens: (value) => `${value} tokens`,
      recentCacheHitShortLabel: 'Latest cache hit',
      cacheHitShortLabel: 'Session cache hit',
      sectionLabels: {
        delegation: 'Delegation', execution_environment: 'Environment', local_time: 'Date & time',
        repository: 'Repository', repository_rules: 'Rules', skills: 'Skills',
      },
      recentCacheHitLabel: 'Latest request cache hit rate',
      cacheHitLabel: 'Session cache hit rate',
      percent: (percent) => `${percent}%`,
    },
    compactionDivider: {
      retry: 'Retry compression',
      retrying: 'Retrying compression…',
      compacting: 'Compacting context',
      compacted: 'Context compacted',
      compactedRange: (before, after) => `Context compacted: ${before} -> ${after}`,
      failed: 'Context compaction failed',
      cancelled: 'Context compaction cancelled',
      noop: 'Context does not need compression',
      fallback: 'Context checkpoint',
      compactingDetail: 'Preparing summary',
      requesting: 'Sending summary request',
      waiting: 'Waiting for summary',
      generating: 'Generating summary',
      validating: 'Checking summary',
      installing: 'Applying summary',
      summaryMerging: 'Merging summary',
      summaryElapsed: (seconds) => `Elapsed ${seconds}s`,
      summaryDetails: 'Summary details',
      summaryFirstText: (seconds) => `First text after ${seconds}s`,
      summaryRetries: (count) => `Retries: ${count}`,
      summaryInterrupted: 'Connection interrupted',
      summaryTimeout: 'Request timed out',
      summaryLimited: 'Rate limit reached',
      summaryUnavailable: 'Service temporarily unavailable',
      summaryOutputLimit: 'Output limit reached',
      summaryInvalid: 'Incomplete summary format',
      batch: (batch) => 'Batch ' + batch,
      cancelledDetail: 'Compression stopped.',
      failedDetail: 'No summary was generated.',
      threshold: (input, limit) => `Estimated input ≈ ${input} · Compression threshold ${limit} tokens`,
      countedThreshold: (input, limit) => `Counted input: ${input} · Compression threshold ${limit} tokens`,
      previousInput: (tokens) => `Previously reported input: ${tokens}`,
      previousExecution: (tokens) => `Previous provider execution: ${tokens}`,
      anchored: 'Provider input plus estimated additions',
      fullEstimate: 'Full request estimate',
      prefixChanged: 'Input prefix changed',
      requestBytes: (actual, limit) => 'Request size ' + actual + ' MiB exceeds the ' + limit + ' MiB transport limit',
      compactingImages: 'Organizing image history…',
      imageCount: (actual, limit) => actual + ' images exceed the ' + limit + '-image request limit',
      imageBytes: (actual, limit) => 'Image data ' + actual + ' MiB exceeds the ' + limit + ' MiB limit',
      providerBytes: 'The model provider rejected the request size (HTTP 413). Token usage is a separate limit.',
    },
    projectionUnavailable: {
      title: 'Response unavailable',
      description: 'The saved response for this turn could not be loaded.',
    },
    toolStatuses: {
      unknown: 'Outcome unknown',
      pending: 'Pending',
      running: 'Running',
      waiting: 'Waiting',
      success: 'Done',
      error: 'Failed',
      declined: 'Declined',
      canceled: 'Canceled',
    },
    toolCallCanceled: 'Tool call was canceled',
    toolApprovalRejectedDetail: 'User declined tool execution',
    toolApprovalRequired: 'Approval required',
    approvalCount: count => `Approval checks: ${count}`,
    approvalUnknown: 'Decision unknown',
    toolApprovalStates: {
      requested: 'Requested',
      approved: 'Approved',
      rejected: 'Rejected',
      timed_out: 'Timed out',
      canceled: 'Canceled',
    },
    toolApprovalState: (state) => `Approval: ${state}`,
    toolApprovalApprove: 'Allow once',
    toolApprovalReject: 'Reject',
    toolApprovalSubmitting: 'Submitting...',
    toolApprovalUnavailable: 'Approval is no longer available.',
    toolApprovalComposerTitle: 'Allow the following action?',
    toolApprovalEditFile: 'Edit file',
    toolApprovalRunCommand: 'Run command',
    toolApprovalAccessNetwork: 'Access network resource',
    toolApprovalExecuteRequestedAction: 'Execute requested action',
    toolApprovalWorkingDirectoryDetail: (target) => 'Working directory: ' + target,
    toolApprovalComposerDescription: 'The conversation is paused until you approve or reject this action.',
    feedbackClose: 'Close feedback',
    toolApprovalScope: 'Approval applies only to the listed actions.',
    toolApprovalOnceScope: 'This time only',
    toolApprovalExpandCommand: 'View full command',
    toolApprovalHideCommand: 'Collapse',
    toolApprovalEligibleCount: (count) => `Can approve · ${count}`,
    toolApprovalQueueCount: (count) => `${count} more approval${count === 1 ? '' : 's'} waiting`,
    toolApprovalPendingCount: (count) => `Approval required · ${count}`,
    toolApprovalRejectBatch: (count) => `Reject · ${count}`,
    toolApprovalRejectBatchAction: (count) => `Reject all ${count} pending tool approvals`,
    toolApprovalApproveBatch: (count) => `Allow once · ${count}`,
    toolApprovalApproveBatchAction: (count) => `Allow all ${count} pending tool approvals`,
    toolApprovalOutsideWorkspaceRisk: 'This action may access resources outside the workspace.',
    toolApprovalWritesFilesRisk: 'This action will modify files.',
    toolApprovalWorkingDirectory: 'Working directory',
    toolApprovalCommand: 'Command',
    toolApprovalCommandText: 'Command text',
    toolApprovalShowCommand: 'Show command',
    toolApprovalCopy: 'Copy',
    toolApprovalCopyCommand: 'Copy command',
    toolApprovalCopyCwd: 'Copy cwd',
    toolApprovalCopied: 'Copied',
    toolApprovalSubtaskSuffix: (childThreadID) => ` for subtask ${childThreadID}`,
    toolApprovalApproveAction: (label, subtaskSuffix) => `Approve ${label}${subtaskSuffix}`,
    toolApprovalRejectAction: (label, subtaskSuffix) => `Reject ${label}${subtaskSuffix}`,
    threadApprovalPanelLabel: 'Current thread confirmations',
    threadApprovalPanelTitle: (count) => `Current thread has ${count} subtask confirmation${count === 1 ? '' : 's'}`,
    delegatedApprovalStatus: {
      unavailable: 'This subtask confirmation is no longer available. The operation was not released from this approval surface.',
      pending: 'Your decision is recorded and is being delivered to the subtask. This does not mean the tool has run yet.',
      delivered: 'Your decision was delivered to the subtask. Tool execution status comes from the subtask activity.',
      failed: 'Your decision was recorded, but delivery could not be confirmed. This thread will show any child activity it can observe.',
      handledInCurrentThread: 'Confirmation is handled in the current thread waiting area.',
      deliveryInProgress: 'Decision delivery in progress.',
      deliveryDelivered: 'Decision delivered.',
      deliveryNeedsReview: 'Delivery status needs review.',
    },
    readOnlyComposerLabel: 'Read only · Managed by parent thread',
    computerFrameRate: "Frame rate",
    computerFrameRateHint: "Higher frame rates use more bandwidth. Actual updates depend on your device and connection.",
    computerReceivedFrameRate: "Receiving {fps} FPS",
    computerControlTaken: "You have control",
    computerControlNotReady: "The selected page is unavailable. Continue and Redi will check the available targets.",
    computerTakeControl: "Open page",
    computerContinueCheck: "Continue check",
    computerControlHint: "Complete sign-in in the image using your mouse and keyboard. Passwords and codes stay out of the conversation.",
    computerControlFailed: "Your answer could not be delivered. Try again.",
    inputRequestTitle: 'Waiting for your reply',
    inputRequestSubmit: 'Continue',
    inputRequestRetry: 'Retry',
    inputRequestAnswerRequired: 'Answer the waiting prompt before continuing.',
    inputRequestAnswerHidden: 'Answer hidden',
    inputRequestPrevious: 'Previous question',
    inputRequestNext: 'Next question',
    inputRequestReturn: (number) => 'Back to question ' + number,
    inputRequestComposerPlaceholder: 'Reply to continue this conversation.',
    inputRequestChoicePlaceholder: 'Choose an option to continue.',
    inputRequestOther: 'None of the above / Other',
    inputRequestAnswered: 'Answered',
    conversationsAria: 'Redi conversations',
    resizeConversationsLabel: 'Resize conversations',
    entryLabel: 'Redi',
    newChat: 'New chat',
    scratchWorkspace: 'None selected',
    useScratchWorkspace: 'Clear working directory',
    workingDirPickerHomeLabel: 'Home',
    projectDirectoryLabel: 'Working directory',
    workingDirPickerTitle: 'Select working directory',
    workingDirPickerRecent: 'Recently used',
    workingDirPickerConfirm: 'Select',
  },
  threadList: {
    title: 'Conversations',
    description: 'Pinned first, newest below',
    warmupDescription: 'Loading after the Local Environment runtime is ready.',
    refreshLabel: 'Refresh conversations',
    searchPlaceholder: 'Search conversations...',
    empty: 'No conversations yet.',
    untitled: 'Untitled chat',
    working: 'Working',
    stopping: 'Stopping...',
    unread: 'Unread',
    stop: 'Stop',
    deleteMenuAction: 'Delete',
    deleteDialogTitle: 'Delete conversation?',
    deleteDialogDescription: (title) => `Permanently delete "${title}" and its conversation history? This cannot be undone.`,
    deleteDialogActiveDescription: 'Any active or waiting tasks and their SubAgents will be stopped.',
    deleteDialogWorkspaceDescription: "Ordinary files in this conversation's workspace are not affected.",
    deleteConfirm: 'Delete',
    deleteCommittedNotification: 'Conversation deleted.',
    deletePendingNotification: 'Deletion was accepted and will continue in the background. The conversation has been removed from this view.',
    deleteFailedNotification: 'This conversation has been retired and cannot be used, but deletion is incomplete. Repair the Local Environment data, then restart Redeven.',
    contextMenuLabel: (title) => `Actions for ${title}`,
    referenceThread: 'Reference',
    copyThreadID: 'Copy ID',
    copyWorkingDirectory: 'Copy path',
    browseWorkingDirectory: 'Open folder',
    openTerminalInWorkingDirectory: 'Open terminal',
    copySelectedText: 'Copy',
    quoteHere: 'Quote in this conversation',
    askInNew: 'Ask Redi in a new conversation',
    sideChats: 'Side conversations',
    askInSide: 'Ask in a side conversation',
    newSideChat: 'New side conversation',
    sideContextSaved: 'Branched from the parent conversation',
    sideSourceChanged: 'The source message has changed.',
    sideKeep: 'Keep the saved passage',
    sideFilesRejected: 'The workspace couldn’t be prepared. Your message wasn’t sent. You can edit the draft and try again.',
    sideMore: 'More conversations',
    sideSyncing: 'Syncing…',
    sideCreatedSyncing: 'Created, but the conversation list has not synchronized yet.',
    sideDeleting: 'Deleting…',
    sideDeletingActive: 'Stopping the running conversation and deleting it…',
    sideDeleteUnconfirmed: 'The deletion result could not be confirmed. Refresh the list before deciding whether to try again.',
    sideDeleteNotCompleted: 'The conversation is still listed. Review its status before retrying deletion.',
    sideDeleteConflict: 'Deletion was confirmed, but the conversation still appears in the refreshed list. Refresh again to check synchronization.',
    sideEmpty: 'No side conversations yet.',
    quotedText: 'Quoted passage',
    comment: 'Your comment',
    addToDraft: 'Add to draft',
    workingDirectoryUnavailable: 'The conversation working directory is unavailable.',
    browseWorkingDirectoryReadDenied: 'Read permission is required to browse the working directory.',
    workingDirectoryTerminalDenied: 'Read, write, and execute permissions are required to open a terminal.',
    workingDirectoryDisconnected: 'Connect to the environment to open its working directory.',
    threadIDLabel: 'thread id',
    workingDirectoryLabel: 'working directory',
    copied: (label) => `Copied ${label}.`,
    fork: 'Fork',
    forkSuffix: "Fork",
    forkCreating: "Creating branch…",
    forkCreated: "Branch created.",
    forkLoadFailed: "Branch created, but could not load the conversation.",
    dragPinned: "Drag to reorder pinned conversation",
    movePinnedUp: "Move up",
    movePinnedDown: "Move down",
    clearSearch: "Clear search",
    filteredSearchPlaceholder: 'Search…',
    filterConversations: 'Filter conversations',
    removeStatusFilter: status => `Remove filter: ${status}`,
    attentionShort: 'Attention',
    pinUpdateFailed: "Could not update pinned conversations.",
    pinRefreshFailed: "Pinned conversations were saved, but the list could not refresh. Refresh to see the latest order.",
    pin: 'Pin',
    unpin: 'Unpin',
    pinnedGroup: 'Pinned',
    pinnedBadge: 'Pinned',
    viewByTime: 'Time',
    needsAttention: 'Needs attention',
    viewByDirectory: 'Directory',
    workspaces: 'Workspaces and conversations',
    noDirectory: 'No working directory',
    newChat: 'New chat',
    newInDirectory: (directory) => `New conversation in ${directory}`,
    showMoreThreads: (count) => `Show ${count} more`,
    reorderDirectory: 'Drag to reorder; use Alt and arrow keys to move',
    closeWorkspaces: 'Close workspaces',
    rename: 'Rename',
    renameTitle: 'Rename conversation',
    renameNameLabel: 'Name',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving...',
    now: 'now',
    minutes: (count) => `${count}m`,
    hours: (count) => `${count}h`,
    days: (count) => `${count}d`,
    replyBadge: 'Reply needed',
    approvalBadge: 'Review',
    statuses: {
      idle: 'Idle',
      running: 'Running',
      waiting_user: 'Reply needed',
      waiting_approval: 'Waiting for approval',
      failed: 'Failed',
      success: 'Done',
      canceled: 'Canceled',
      read_only: 'Read only',
    },
    groups: {
      today: 'Today',
      yesterday: 'Yesterday',
      this_week: 'This week',
      older: 'Older',
    },
  },
  emptyState: {
    suggestionsLabel: 'Start with a suggestion',
    moreSuggestions: 'More suggestions',
    fewerSuggestions: 'Fewer suggestions',
    title: 'Ask Redi',
    greeting: 'Hi, I’m Redi',
    description: 'Ask a question or choose a suggestion to edit before sending.',
    suggestions: [
      {
        title: "Explore this folder",
        description: "See what’s here and where to start.",
        prompt: "Look at the current working directory and explain in everyday language what is here, what it is for, and how I can use it.\n\nFirst inspect the top-level contents and any necessary introductory documents to determine whether this is a software project, an application, a collection of reference materials, or another kind of folder.\n\nIf it is a software project, focus on the problem it solves, its main features, who it is for, and where to start. Based on the actual documentation and current environment, give me the shortest getting-started steps and one concrete usage example. Explain which prerequisites are already available and which are missing.\n\nIf it contains documents or reference materials, summarize the main content, identify the best files to read first, and suggest a reading order.\n\nDeliver a concise usage guide. Clearly state anything uncertain rather than guessing. If the folder contains several independent projects, give an overview first and let me choose. This task is for understanding only; do not install or modify anything.",
      },
      {
        title: "Understand this computer",
        requiresComputerUse: true,
        description: "Check system specs and resource use.",
        prompt: "Help me understand the computer I am currently connected to with a brief system health check.\n\nFirst confirm which device you are actually inspecting and whether it is local or remote. Check the operating system, processor, memory, disk capacity and free space, and current CPU, memory, and disk usage. Include graphics hardware and battery information when available.\n\nExplain what these findings mean in everyday language, and list the few processes using the most resources right now. If you find something worth attention, provide the actual measurements, possible impact, and the most useful first step. If a single sample is insufficient to reach a conclusion, say so.\n\nFinish with a concise report covering specifications, current condition, and points to watch. Mark information you cannot obtain, do not invent problems just to fill a recommendations list, and do not change settings or end processes.",
      },
      {
        title: "Discover available apps",
        requiresComputerUse: true,
        description: "Find installed tools for everyday tasks.",
        prompt: "Take stock of the main applications already installed on the connected device so I can understand what this computer can help me do right away.\n\nStart with the system application list and standard installation locations. Group the apps by their actual uses, such as office work and reading, web browsing and communication, images and design, media, and development tools. Do not turn background components and internal system programs into a long, undifferentiated list.\n\nFor each main application, briefly explain what it can help me do and how to open it. Where several apps serve similar purposes, explain when each is useful. Based on the software you actually find, suggest three to five concrete tasks I could do now, such as editing a PDF, working with a spreadsheet, or trimming a video, and name the app for each.\n\nDistinguish installed apps from apps whose usability you have confirmed, and do not promise features you cannot verify. There is no need to install or launch any software.",
      },
      {
        title: "Organize this folder",
        description: "Review files and plan how to sort them.",
        prompt: "Help me make sense of the current working directory: what is in it, and how could it be organized to make things easier to find?\n\nStart with file names, types, sizes, and the folder structure. If needed, sample a few introductory documents to summarize the main contents. Identify loose files, confusing names, possible duplicate versions, and candidates for archiving, but do not treat matching names or older dates alone as reasons to delete anything.\n\nBased on how this folder is actually used, propose a simple organization scheme. Use existing files as examples and show their exact locations before and after. Explain what should stay as it is and which moves might affect projects, applications, or file references.\n\nFirst deliver the folder overview and organization plan in the conversation, clearly listing proposed moves, renames, and decisions I need to make. Wait for my confirmation before carrying out the plan.",
      },
    ],
    sendKeyLabel: 'send',
    newLineKeyLabel: 'new line',
  },
  subagents: {
    title: 'Subagents',
    description: 'Delegated work managed inside the current Redi conversation.',
	    openLabel: 'Open subagents',
	    openThread: 'View details',
	    backToChat: 'Back to chat',
	    emptyTitle: 'No subagents yet',
    emptyDescription: 'When Redi delegates work, subagents will appear here with status and handoff details.',
    activeLabel: 'Active',
    completedLabel: 'Ended',
    threadIDLabel: 'Thread',
    lastMessageLabel: 'Latest handoff',
    events: {"title": "Important events", "readFailed": "Unable to load reports. Loaded content is preserved; retry to continue.", "readTimeout": "Loading reports timed out. Retry to continue.", "received": "Received", "admitted": "Added to context", "read": "Expand full report", "collapse": "Collapse full report", "open": "View subtask", "more": "Load more events", "report": "Report", "reportFailed": "Unable to load report.", "unavailable": "Report content is unavailable.", "input": "Input required", "approval": "Approval required", "interrupted": "Interrupted"},
    detailTimelineLabel: 'Subagent execution record',
    detailClose: 'Close',
    detailMaximize: 'Maximize',
    detailRestore: 'Restore',
    detailRetry: 'Retry',
    input: {
      queueTitle: 'Queued instructions',
      steerNow: 'Steer now',
      remove: 'Remove',
      resend: 'Send again',
      pending: 'Sent · Waiting to be applied',
      applied: 'Added to context',
      cancelled: 'Not applied',
      stopped: 'The task stopped before this instruction took effect.',
      unknown: 'A tool’s outcome is unknown. This instruction cannot be retried here.',
      ended: 'The task ended before this instruction took effect.',
      failed: 'Could not confirm the operation. Refresh the details and try again.',
      changed: 'This input changed or was already consumed. The details have been refreshed.',
      busy: 'The subagent is stopping or compacting context. Try again when it finishes.',
    },
    feedbackClose: 'Close feedback',
    unavailableThread: 'Thread not available',
    readOnlyComposerLabel: 'Read only · Managed by parent thread',
    statusLabels: {
      queued: 'Queued',
      running: 'Running',
      waiting_input: 'Waiting input',
      completed: 'Completed',
      failed: 'Failed',
      canceled: 'Canceled',
      timed_out: 'Timed out',
      unknown: 'Unknown',
    },
    activity: {
      actions: {
        spawn: 'Create subagent',
        send_input: 'Steer subagent',
        wait: 'Wait for subagents',
        list: 'List subagents',
        status: 'Check subagent status',
        inspect: 'Read subagent results',
        close: 'Close subagent',
        close_all: 'Close subagents',
        unknown: 'Subagent operation',
      },
      hints: { status: 'Only checks status; does not read report bodies.', inspect: 'Reads complete results into model context.' },
      titles: {
        operation: 'Subagent operation',
        failed: 'Subagent operation failed',
        timedOut: 'Subagent timed out',
        needsInput: 'Subagent needs input',
        starting: 'Creating subagent',
        started: 'Created subagent',
        createFailed: 'Failed to create subagent',
        waiting: (count) => `Waiting for ${count} subagents`,
        waitingNamed: (name) => `Waiting for ${name}`,
        waitingSingle: 'Waiting for a subagent',
        completed: (count) => `${count} subagents completed`,
        waitTimedOut: (completed, count) => `Wait timed out · ${completed}/${count} completed`,
      },
      labels: {
        approval: 'approval',
        action: 'action',
        status: 'result status',
        thread: 'thread',
        subagent: 'Subagent',
        task: 'task',
        title: 'title',
        profile: 'profile',
        target: 'target',
        targets: 'targets',
        ids: 'ids',
        accepted: 'accepted',
        closed: 'closed',
        affected: 'affected',
        agents: 'agents',
        total: 'total',
        runningOnly: 'running only',
        queued: 'queued',
        running: 'running',
        waiting: 'waiting',
        completed: 'completed',
        failed: 'failed',
        canceled: 'canceled',
        timedOut: 'timed out',
        requested: 'requested',
        found: 'found',
        missing: 'missing',
        missingIds: 'missing ids',
        lastMessage: 'last message',
        waitingPrompt: 'waiting prompt',
        canSendInput: 'can send input',
        canInterrupt: 'can interrupt',
        canClose: 'can close',
        runtime: 'runtime',
        summary: 'summary',
        details: 'details',
        errorCode: 'error code',
        errorMessage: 'error message',
        retryable: 'retryable',
      },
      values: {
        yes: 'Yes',
        no: 'No',
      },
      agentsCount: (count) => `${count} agents`,
    },
  },
  settings: {
    reasoningControl: reasoningControlEnUS,
    title: 'Redi Settings',
    backToChat: 'Back to chat',
    description: 'Configure models and the default Redi permission for the Local AI Profile.',
    currentModel: 'Current model',
    changeModel: 'Change model',
    closeModelSelection: 'Close model selection',
    inputCapabilities: 'Input',
    providerDisabled: 'Disabled',
    providerNeedsSetup: 'Needs setup',
    currentProviderDisabled: 'The current model’s provider is disabled. Enable it or choose another model.',
    enableProvider: (provider) => `Enable ${provider}`,
    disableProvider: (provider) => `Disable ${provider}`,
    noModelSelected: 'No model selected',
    text: 'Text',
    imageInput: 'Image input',
    imageModelRequired: 'This conversation contains images. Choose a model that supports image input.',
    selectModelPlaceholder: 'Select model',
    defaultPermissionTitle: 'Default permission',
    defaultPermissionDescription: 'Applies to new Redi threads. Existing threads keep their own permission.',
    defaultPermissionBadge: 'Default',
    computerUseTitle: 'Computer and browser use',
	computerUseLabel: 'Enable computer use',
    composerPredictionsTitle: "Message suggestions",
    composerPredictionsLabel: "Suggest my next message after a reply",
    composerPredictionsDisclosure: "You can always request a suggestion with the sparkle button. Manual requests include your draft. Each suggestion uses the current model and may incur charges. Press Tab or tap to insert.",
    modelCatalogAutoUpdateTitle: "Model list updates",
    globalRules: globalRulesCopy('en-US'),
    network: networkCopy('en-US'),
    read: settingsReadCopy('en-US'),
    files: modelFileCopy('en-US'),
    modelCatalogAutoUpdateDescription: "Automatic updates are off by default. Normal chat uses built-in model metadata and your saved settings.",
    modelCatalogAutoUpdateLabel: "Automatically update provider model lists",
    modelCatalogAutoUpdateDisclosure: "When enabled, Redeven periodically requests model lists from enabled model providers’ APIs, except OpenRouter.",
    connectBrowserTitle: 'Connect current Chrome',
    connectBrowserPlaceholder: 'http://127.0.0.1:9222',
    connectBrowser: 'Connect',
    connectingBrowser: 'Connecting…',
    connectBrowserEmpty: 'Enter a browser connection address.',
    connectBrowserFailed: 'Could not connect the browser.',
    sandboxBlocked: 'Outside the configured sandbox.',
    sandboxSwitch: 'Switch to auto approval',
    sandboxStop: 'Stop and apply',
    sandboxStopDescription: 'Some running commands have broader access. Stop those commands to apply the new limits? Their work may be interrupted.',
    reviewLow: 'Low risk',
    reviewMedium: 'Moderate risk',
    reviewExplicit: 'Requested by you',
    reviewImplicit: 'Required for your task',
    reviewUnavailable: 'Review unavailable. Check the action before approving.',
    reviewImpact: 'High impact. Check the target and possible changes.',
    reviewScope: 'The requested access may exceed the task.',
    reviewUncertain: 'The scope or authorization is unclear.',
    reviewConfirmation: 'Your confirmation is required.',
    workspaceManage: 'Manage sandbox access',
    workspaceRead: 'Read only',
    workspaceWrite: 'Read and write',
    workspaceConnect: 'Network',
    workspaceOnce: 'This action only',
    workspaceHost: 'Run once on the host outside the sandbox',
    workspaceUnavailable: 'Command isolation is unavailable. Check the project path and runtime sandbox support.',
    workspaceLifetime: 'Extra access expires when you change modes or restart.',
    workspaceAdd: 'Add access',
    workspaceRemove: 'Revoke',
    workspaceError: 'Check the directory or host and port, then try again.',
    workspaceScratch: 'Private scratch',
    workspaceActive: 'Sandbox active',
    workspaceOffline: 'Offline',
    workspaceRestricted: 'Allowed hosts only',
    workspaceTemporary: 'Temporary access',
    workspaceClear: 'Revoke all',
    workspaceProject: 'Working directory',
    workspacePath: 'Absolute directory path',
    workspaceNetworkTarget: 'Host and port',
    workspaceHostAction: 'Run once on host',
    workspaceReviewing: 'Reviewing access',
    workspaceApproved: 'Auto-approved for this action',
    workspaceDenied: 'Redi denied this action.',
    workspaceRefreshError: 'Unable to refresh access. Try again.',
    workspaceRefresh: 'Refresh access',
    workspaceChangeError: 'Could not confirm the change. Refresh to check current access.',
    permissionTypes: {
      auto_approval: {
        label: 'Auto approval',
        description: 'Redi can approve one-time file and network access for your task. High-impact actions and host commands require your approval.',
      },
      workspace: {
        label: 'Workspace sandbox',
        description: 'Only the working folder, private scratch and access you configure. Offline by default.',
      },
      readonly: {
        label: 'Read only',
        description: 'Read and search only. No shell, file edits, or write tools.',
      },
      approval_required: {
        label: 'Approval required',
        description: 'All tools available. Shell, file changes, and child tasks ask before running.',
      },
      full_access: {
        label: 'Full access',
        description: 'All tools run without confirmation. Limits and audit still apply.',
      },
    },
    providersTitle: 'Providers',
    providersDescription: 'Connect model providers and manage the models available to Redi.',
    addProvider: 'Add provider',
    noProviders: 'No providers yet. Add OpenAI, Anthropic, Kimi, ChatGLM, DeepSeek, Qwen, OpenRouter, xAI, Groq, Ollama, or a custom endpoint.',
    defaultProvider: 'Default',
    editProvider: 'Edit provider',
    removeProvider: 'Remove provider',
    apiKey: 'API Key',
    ready: 'Ready',
    needsKey: 'Needs key',
    models: 'Models',
    web: 'Web',
    vision: 'Vision',
    webSearchNotSupported: 'Not supported',
    webSearchDisabled: 'Disabled',
    openAIBuiltIn: 'OpenAI built-in',
    braveSearch: 'Brave Search',
    needsBraveKey: 'Needs Brave key',
    providerTypeLabels: localizedFlowerProviderTypeLabels('en-US'),

    autoSave: {
      saving: 'Saving',
      saveFailed: 'Save failed',
      unsaved: 'Unsaved',
      saved: 'Saved',
      ready: 'Ready',
    },
    validation: {
      providerIDRequired: 'Provider ID is required.',
      providerIDNoSlash: 'Provider ID must not contain a slash.',
      duplicateProviderID: (providerID) => `Duplicate provider ID: ${providerID}`,
      providerRequiresBaseURL: (providerName) => `${providerName} requires a base URL.`,
      providerInvalidBaseURL: (providerName) => `${providerName} has an invalid base URL.`,
      providerBaseURLProtocol: (providerName) => `${providerName} base URL must use http or https.`,
      providerNeedsModel: (providerName) => `${providerName} needs at least one model.`,
      providerUnnamedModel: (providerName) => `${providerName} has an unnamed model.`,
      modelNameNoSlash: 'Model names must not contain a slash.',
      duplicateModel: (providerName, modelName) => `${providerName} has a duplicate model: ${modelName}.`,
      modelNeedsContextWindow: (modelName) => `${modelName} needs a context window.`,
      selectCurrentModel: 'Select a current model before saving Redi settings.',
      currentModelUnavailable: (modelID) => `Current model is not available: ${modelID}.`,
    },
    dialog: {
      catalog: modelCatalogCopy('en-US'),
      kimiCode: kimiCodeCopy('en-US'),
      addTitle: 'Add provider',
      editTitle: 'Edit provider',
      discard: 'Discard',
      saveProvider: 'Save provider',
      providerRemoved: 'Provider was removed.',
      providerTypeTitle: 'Provider type',
      providerTypeDescription: 'Choose the native provider or custom OpenAI-compatible endpoint Redi should use.',
      current: 'Current',
      collapse: 'Collapse',
      configure: 'Configure',
      providerTypeLabels: localizedFlowerProviderTypeLabels('en-US'),
      providerTypeHints: {
        openai: 'Native connection',
        google: 'Gemini',
        anthropic: 'Native connection',
        moonshot: 'Native connection',
        kimi_code: 'Subscription API key',
        chatglm: 'Native connection',
        deepseek: 'Native connection',
        qwen: 'Native connection',
        openrouter: 'Dynamic model metadata',
        xai: 'OpenAI-compatible native endpoint',
        groq: 'OpenAI-compatible native endpoint',
        ollama: 'Local OpenAI-compatible endpoint',
        openai_compatible: 'Custom endpoint',
      },
      chatGPT: {
        changeAccount: "Add account or workspace",
        signInAgain: 'Sign in again',
        signInAgainHint: 'Continue with ChatGPT to sign in again using a previous connection.',
        signInAgainDescription: 'Choose a previous connection to sign in again. Its authorization will be reused; other accounts stay signed in.',
        loadingAccounts: "Loading saved accounts…",
        chooseAccountHint: "Choose a signed-in account above to continue. Each connection keeps its own authorization.",
        newRegistrationDescription: "Use an account from the signed-in list, or choose Sign in again for a previous connection. Continue only to add another account or workspace; this creates a separate authorization.",
        useSavedAccounts: "Use saved accounts",
        registrationLabel: (id) => `Connection ${id}`,
        accountsUnavailable: 'Saved ChatGPT accounts could not be loaded. Try again.',
        savedAccounts: 'Signed-in ChatGPT accounts',
        chooseAccount: 'Choose an account',
        savedSignIn: 'This account is saved on this device. Closing this dialog keeps you signed in.',
        usageUnavailable: "ChatGPT plan usage is unavailable for this request. Manage your usage or try again later.",
        authentication: "Authentication",
        account: "ChatGPT account",
        connectTitle: "Connect your ChatGPT account",
        preparing: "Preparing sign-in",
        verifying: "Verifying your account",
        waitingDescription: "Complete sign-in and allow plan access in your browser. Then return here to continue.",
        progressDescription: "This window will update automatically when your connection is ready.",
        connected: "Connected",
        localOnly: "ChatGPT sign-in is available only on this device’s Desktop or local Runtime.",
        continue: "Continue with ChatGPT",
        waiting: "Waiting for authorization",
        cancel: "Cancel sign-in",
        planSource: "Uses your ChatGPT plan allowance.",
        planPermission: "Allow access to your ChatGPT plan to enable models.",
        welcome: "Redi uses your ChatGPT plan allowance. Limits and model availability follow your plan. API billing is never enabled automatically.",
        welcomeTitle: "You’re using your ChatGPT plan",
        welcomeConfirm: "Got it",
        authorizationRequired: "Your ChatGPT connection needs authorization. Open provider settings and sign in again.",
        manageUsage: "Manage usage",
        signInFailed: "Sign-in could not complete. Try again.",
        signInCleanupUnconfirmed: "Sign-in did not complete. Cleanup of the new session could not be confirmed; review connected apps in ChatGPT.",
        signOut: "Sign out",
        revocationUnconfirmed: "Signed out on this device. Revocation could not be confirmed; review connected apps in ChatGPT.",
        renewing: "Renewing your ChatGPT connection…",
        temporarilyUnavailable: "Connection temporarily unavailable. Your credentials are kept; recovery is automatic.",
        reviewRequired: "ChatGPT rejected this connection. Review the connection or authorize it again.",
        storageUnavailable: "Credentials could not be saved safely. Repair local account storage and retry.",
        signingOut: "Signing out…",
        removeAccount: "Remove account",
        removeDescription: "Remove this signed-out account from this device? Provider settings and conversations are kept. To use this account again, sign in or choose another saved account.",
        removeFailed: "Could not remove this account. Check that sign-out has completed, then retry.",
        signedOut: "Signed out on this device.",
        cleanupFailed: "Account use has stopped, but local credentials have not been cleared. Repair storage and retry sign-out.",
        signOutStatusUnavailable: "Sign-out status could not be read. Check the connection and retry to confirm the result.",
        removeAccountOnSaveImpact: tasks => `Saving this removal signs out the account because it has no other connections. It stops all tasks using this account, including ${tasks} active tasks on this Runtime and their child tasks. Conversations are kept. Until you save, the account stays signed in.`,
        retry: "Retry",
        disconnectApps: "Review access",
        eligibilityRequired: "Your account is not eligible to share its ChatGPT plan. Review your plan and account access.",
        regionUnavailable: "ChatGPT plan sharing is unavailable in your region.",
        cancelSignOut: "Keep signed in",
        signOutImpact: (connections, tasks) => `This account is used by ${connections} connections and ${tasks} active tasks. Signing out stops every task using this account, including child tasks. Conversations are kept.`,
      },
      connectionTitle: 'Connection',
      connectionDescription: 'Credentials and endpoints are stored with the Local AI Profile.',
      connectionName: 'Connection name',
      openRouterDiscovery: "When adding OpenRouter, Redeven requests its model list after you finish entering the API key or address. This also happens with automatic updates off. Later updates are manual only.",
      ollamaDiscovery: "When adding Ollama, Redeven requests models from the default address and again after you finish changing the address or API key. This also happens with automatic updates off.",
      apiKey: 'API key',
      storedKeyKept: 'Stored key will be kept',
      replaceStoredKeyHint: 'Replaces the saved key on save',
      requiredBeforeUse: 'Required before use',
      pasteAPIKey: 'Paste API key',
      required: 'Required',
      baseURL: 'Base URL',
      responsesContinuation: 'Use Responses continuation',
      responsesContinuationDescription: 'Send previous_response_id when continuing a conversation. Turn this off for gateways that do not support it.',
      webSearch: 'Web search',
      disabled: 'Disabled',
      openAIBuiltIn: 'OpenAI built-in',
      braveSearch: 'Brave Search',
      requiredForBraveSearch: 'Required for Brave Search',
      braveAPIKey: 'Brave API key',
      storedBraveKeyKept: 'Stored Brave key will be kept',
      pasteBraveAPIKey: 'Paste Brave API key',
      keyReady: 'Key ready',
      needsKey: 'Needs key',
      braveKeyReady: 'Brave key ready',
      needsBraveKey: 'Needs Brave key',

      recommendedModelsTitle: "Models",
      recommendedModelsDescription: "Choose the models available in Redi. Search and collapse keep your selection.",
      modelNote: (noteKey) => localizedFlowerProviderModelNote('en-US', noteKey),
      addAllPresets: 'Add all',
      customModelProvider: 'This provider uses custom model names.',
      contextSuffix: 'context',
      outputSuffix: 'output',
      add: 'Add',
      remove: 'Remove',
      text: 'Text',
      imageInput: 'Image input',
      selected: 'Selected',
      customModelPlaceholder: 'Custom model name',
      curatedPresetsOnly: 'Curated presets only',
      addCustomModel: 'Add model',
      selectedModelsTitle: 'Selected models',
      selectedModelsDescription: 'These models can be selected as the current Redi model.',
      noSelectedModels: 'No selected models.',
      unnamedModel: 'Unnamed model',
      textAndImage: 'Text + Image',
      textOnly: 'Text only',
      modelIDPending: 'Model ID pending',
      advancedTitle: 'Advanced model metadata',
      advancedDescription: 'Edit context windows, output limits, model names, and image input flags.',
      show: 'Show',
      hide: 'Hide',
      providerIDPending: 'Provider ID pending',
      modelName: 'Model name',
      providerModelID: 'Provider model ID',
      contextWindow: 'Context window',
      maxOutput: 'Max output',
      effectiveContextPercent: 'Effective context %',
    },
  },
};
