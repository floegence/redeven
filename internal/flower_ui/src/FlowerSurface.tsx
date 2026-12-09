import { FlowerStopIcon } from './icons/FlowerStopIcon';
import { flowerLiveProgressLabel } from './flowerLiveProgressLabel';
import { createFlowerToolHeadings, formatActivityDuration } from './flowerToolHeadings';
import { belongsInReadingTail } from './flowerReadingTail';
import { deepActiveElement, composedEventTarget } from '@floegence/floe-webapp-core';
import { applyFlowerChildChange, type FlowerChildChange } from './flowerChildDirectory';
import { FlowerMessageEditor } from './composer/FlowerMessageEditor';
import { FlowerReadingMessage, FlowerReadingRangeBody, useReadingMessageOwner, type ReadingMessageOwner } from './FlowerReadingMessage';
import { readingMessage } from './flowerReadingMessageProjection';
import { FlowerReadingTimeline } from './FlowerReadingTimeline';
import { FlowerComposerEntry, FlowerComposerFooter, FlowerMessageBubble } from './chat/FlowerConversationPresentation';
import { FlowerTurnTimeline } from './FlowerTurnTimeline';
import { createFlowerReadingSession } from './flowerReadingSession';
import { readingIdentity, readingRoot } from './flowerReadingDocument';
import { createFlowerReadingProcess } from './createFlowerReadingProcess';
import { PrivateActivityScope } from './privateActivityScope';
import { createFlowerSideConversations } from './FlowerSideConversations';
import { hasSelectedRange } from './flowerSelection';
import { createFlowerPathPickerMenu, type FlowerPathPicker } from './composer/flowerPathPickerMenu';
import { FlowerGlobalRules } from './settings/FlowerGlobalRules';
import type { FlowerMessageEditDraft, FlowerMessageEditInput, FlowerMessageEditHistory } from './contracts/flowerSurfaceContracts';
import { historicalToolName } from './historicalToolName';
import { computerObservationInterruption } from './computerActivityOutcome';
import { Sparkles } from 'lucide-solid';
import { historyItemNeedsObservation } from './historyWindowRetention';
import { createFlowerHistoryGapSubscriptions, createFlowerFinalItemSubscriptions, createFlowerTurnEndSubscriptions, createFlowerValueSubscription } from './flowerPresentationSubscriptions';
import type { FlowerTaskFilePreviewContentProps } from './FlowerTaskFilePreview';
import { FlowerTaskFiles } from './FlowerTaskFiles';
import { createActivityReadQueue, type ActivityReadPriority } from './activityReadQueue';
import { createActivityFieldReader, pinnedActivityReader } from './activityFieldReader';
import { readingToolHeading, readingToolTitle, readingToolBlock, readToolFields, readingToolTargetSelection, readToolTargets } from './flowerReadingTool';
import type { ReadingNode, ReadingKey, ReadingToolPreview } from './flowerReadingDocument';
import { createHistoryHandoffQueue } from './historyHandoffQueue';
import { clampThreadRailWidth, createThreadRailResize, loadThreadRailWidth, saveThreadRailWidth, THREAD_RAIL_WIDTH_MIN, THREAD_RAIL_WIDTH_MAX, THREAD_CONTENT_MIN } from './threadRailResize';
import { createHistoryBodyLoader, createHistoryBodyVisibility, HISTORY_BODY_VIEWPORT_MARGIN_PX } from './historyBodyLoader';
import { createFlowerThreadBaseline } from './threadBaseline';
import { loadFlowerThreadList } from './threadListLoad';
import { createThreadReadSync } from './threadReadSync';
import { scheduleThreadSelectionCommit } from './threadSelectionSchedule';
import { createThreadDetailLoader } from './threadDetailLoader';
import type { FlowerConversationPreferencePatch, FlowerConversationPreferences } from './contracts/flowerSurfaceContracts';
import { ParentEventRow, createParentEventReading } from './parentEvents';
import { parentReadingInterval } from './parentEventPage';
import { createStore } from 'solid-js/store';
import { FlowerAnswerActions } from './FlowerAnswerActions';
import { FlowerSyncNotice } from './FlowerSyncNotice';
import { FlowerCompanionReadiness } from './FlowerCompanionReadiness';
import { FlowerGoalIcon } from './FlowerGoalIcon';
import { flowerAnswerHTML, downloadFlowerAnswer } from './chat/markdown/flowerAnswerExport';
import { flowerToolCallPreviewIdentity } from './toolCallPreview';
import { flowerQueuedDraftReferences } from './composer/flowerQueuedDraft';
import { flowerMessageTextForCopy } from './chat/markdown/flowerCitations';
import { flowerDraftContextAction, flowerDraftPrompt, flowerDraftReferenceIdentity, flowerDraftReferenceContextItem, flowerDraftReferenceDescription } from './composer/flowerDraftReferenceModel';
import { parseThreadReferenceSnapshot, type ThreadReferenceSnapshot } from './contextActionWire';
import { withFlowerModelDirectory } from './modelDirectory';
import { FlowerReadDeadlineError, FlowerRequestDeadlineError, withFlowerRequestDeadline, withFlowerReadDeadline } from './requestDeadline';
import { frozenStopStillApplies } from './flowerStopScope';
import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import { flowerMenuModels } from './modelMenu';
import { flowerComposerModelCatalog, type ComposerModelOption } from './composerModelOption';
import { FlowerModelOptionContent } from './composer/FlowerModelOptionContent';
import { flowerDirectoryDesktopStatus } from './modelDirectory';
import {
  Input,
  StableText,
  Button,
  ConfirmDialog,
  Dialog,
  FileOpenPicker,
  DialogPlacementProvider,
  SurfaceFloatingLayer,
  SurfaceAnchoredLayer,
  Dropdown,
  createFloatingPresence,
} from '@floegence/floe-webapp-core/ui';
import { ActivityFieldRows } from './ActivityFieldRows';
import { ActivityFieldText } from './ActivityFieldText';
import { createActivityFieldPresentation } from './activityFieldPresentation';
import { FlowerActivityRows } from './FlowerActivityRows';
import { useSettingsPanelHost } from '../../settings_ui/src/SettingsPanelHost';
import { FlowerComputerConnections, type FlowerRequestedComputerAccess } from './FlowerComputerConnections';
import { computerAssistance } from './computerAssistance';
import { desktopRepairPrompt } from './computerDesktopRepair';
import { computerFrameRate } from './computerViewer';
import type { FlowerComputerEnvironment, FlowerComputerFrameSource, FlowerComputerInputCommand, FlowerThreadPinMetadata, FlowerThreadPinPosition } from './contracts/flowerSurfaceContracts';
import { FLOE_HOT_INTERACTION_ATTR, secureRandomUUID, useOverlayMask } from '@floegence/floe-webapp-core';
import { FlowerKeyedList } from './FlowerKeyedList';
import { FlowerApprovalRow, FlowerApprovalDecisionActions } from './FlowerApprovalRow';
import { createFlowerLiveFrameQueue } from './flowerLiveFrameQueue';
import { createFlowerMotionPreference } from './flowerMotionPreference';
import { retainEqualValue, retainKeyedItems } from './presentationIdentity';
import { consumeFlowerComposerInput } from './composer/consumeFlowerComposerInput';
import { WebSearchActivity } from './WebSearchActivity';
import type { Accessor, Component, JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { For, Match, Show, Suspense, Switch, useContext, batch, createComputed, createEffect, createMemo, createResource, createSignal, createUniqueId, lazy, on, onCleanup, onMount, untrack } from 'solid-js';
import { cn, useMobileLayout, useResizeObserver, createRetainedContent } from '@floegence/floe-webapp-core';
import type { UIFirstSelectionEvent } from '@floegence/floe-webapp-core';
import { AlertCircle, AlertTriangle, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Copy, ExternalLink, Eye, FileText, Folder, Globe, GripVertical, Link, Menu, MoreHorizontal, MonitorPointer, Pencil, Plus, Refresh, Search, Send, Settings, Shield, ShieldCheck, Terminal, Trash, Unlock, Workflow, X, XCircle, Zap } from '@floegence/floe-webapp-core/icons';
import { composerAction, FlowerComposerActions, threadExecutionBlocksRecovery, type ComposerAction } from './composer/FlowerComposerActions';
import { createInputHistoryController, MarkdownMedia, type InputHistoryEntry, type MarkdownMediaProps } from '@floegence/floe-webapp-core/chat';
import { flowerInputHistoryEntries, flowerLatestUserMessageID } from './composer/flowerInputHistory';

import { FlowerContextMenu } from './FlowerContextMenu';
import { useTranscriptEditingLabels, useTranscriptLauncher } from './GlobalFlowerContextMenu';
import { captureTranscriptLink, TranscriptLinkActions, type TranscriptLink } from './chat/TranscriptLinkActions';
import { isSettledPassage, transcriptPassage } from './chat/transcriptPassage';
import { FlowerPassageQuoteDialog } from './composer/FlowerPassageQuoteDialog';
import { FlowerDirectoryMenuItems, type FlowerDirectoryMenuAction, type FlowerDirectoryMenuAvailability } from './FlowerDirectoryMenuItems';
import type { FlowerWorkingDirectoryOpenRequest } from './contracts/flowerSurfaceContracts';

import { writeTextToClipboard } from './clipboard';
import { FlowerAttachmentLane } from './attachments/FlowerAttachmentLane';
import {
  FlowerAttachmentPreviewWindow,
  type FlowerAttachmentPreviewSource,
} from './attachments/FlowerAttachmentPreviewWindow';
import {
  createFlowerAttachmentController,
  type FlowerAttachmentController,
  type FlowerAttachmentControllerSnapshot,
  type FlowerAttachmentItem,
} from './attachments/createFlowerAttachmentController';
import {
  FLOWER_INLINE_TEXT_CODE_POINT_LIMIT,
  decideFlowerTextPaste,
  flowerAttachmentIDs,
  inspectFlowerText,
  replaceFlowerTextSelection,
} from './attachments/flowerAttachmentModel';
import { FlowerQueuedMessage, formatMessageTime } from './chat/FlowerQueuedMessage';
import { FlowerUserMessageBody } from './chat/FlowerUserMessageBody';
import { hasVisibleFlowerText } from './authoredText';
import { FlowerChatContextChips } from './chat/FlowerChatContextChips';
import { FlowerChatContextPreview, type FlowerContextSnapshotPreviewProps } from './chat/FlowerChatContextPreview';
import { FlowerContextIcon } from './icons/FlowerContextIcon';
import { IslandBadgeActionGlyph, IslandGlyph, islandReferenceKind } from './icons/IslandGlyph';
import { FlowerSubagentIcon } from './icons/FlowerSubagentIcon';
import { FlowerProgressIndicator } from './chat/FlowerProgressIndicator';
import { parseChatContextAction, parseChatMessageReferences, visualCommentOriginalName } from './chat/flowerChatContextModel';
import {
  createFlowerClientRequestID,
} from './flowerRequestIdentity';
import {
  flowerTurnAdmissionError,
  flowerTurnAdmissionFailureKind,
} from './flowerTurnAdmission';
import { FlowerContextCompactionDivider } from './chat/FlowerContextCompactionDivider';
import { compactionDividerDetail, readingCompactionDisplayFacts } from './chat/flowerContextPresentation';
import { SubagentAvatar } from './SubagentAvatar';
import { FlowerSequenceHeadingPart, FlowerToolSequenceNode, useStaticFlowerToolRow } from './FlowerToolSequenceNode';
import { FlowerThinkingDisclosure } from './FlowerThinkingDisclosure';
import { FlowerReplyOutcome, FlowerTerminalExit, FlowerTurnError } from './FlowerTurnError';
import { FlowerThreadStatusCard, StatusDisclosure } from './FlowerThreadStatus';
import { FlowerFailureRetry, FlowerInlineFailure } from './FlowerInlineFailure';
import { observeHistoryBodyLayout } from './historyBodyLayout';
import { createHistoryLoadingScope, FlowerHistoryLoading, HistoryLoadingContext, HistoryReadPending } from './FlowerHistoryLoading';
import { bindReadingTitle, useFlowerActivityTitleReveal } from './flowerActivityTitleReveal';
import { createFlowerTurnDisclosureStore } from './flowerTurnDisclosure';
import type { FlowerComputerStageSessionState, FlowerComputerStageSnapshot } from './FlowerComputerStage';
import { createFlowerComputerActivities } from './flowerComputerActivities';
import { FlowerToolIcon } from './FlowerToolIcon';
import { FlowerThreadToolPreview } from './FlowerThreadToolPreview';
import { FlowerRetainedOutput } from './FlowerRetainedOutput';
import { FlowerActivityPreview } from './FlowerActivityPreview';
import { FlowerComposerContextIndicator } from './chat/FlowerComposerContextIndicator';
import { FlowerMessageImage } from './chat/FlowerMessageImage';
import { createSubmittedImages, previewUploadID } from './attachments/submittedImages';
import { FlowerEmptyState } from './chat/FlowerEmptyState';
import { FlowerWorkingDirectoryControl } from './chat/FlowerWorkingDirectoryControl';
import { FlowerSetupWelcome } from './chat/FlowerSetupWelcome';
import type { FlowerChatContextChip, FlowerChatContextSnapshotPreview } from './contracts/flowerChatContextTypes';
import { FlowerMarkdownBlock } from './chat/markdown/FlowerMarkdownBlock';
import { htmlPreviewSourceDirectory, openHtmlPreviewLink, resolveFlowerMarkdownMedia } from './chat/markdown/flowerMarkdownMedia';
import { selectFileLinkTarget } from './preview/fileLinkTarget';
import type { FlowerSubagentsCopy, FlowerSurfaceCopy } from './copy';
import { DEFAULT_FLOWER_SURFACE_COPY } from './copy';
import type {
  FlowerApprovalAction,
  FlowerActivityItem,
  FlowerActivityTimelineBlock,
  FlowerToolCallPreviewBlock,
  FlowerInputAnswer,
  FlowerInputRequest,
  FlowerInputRequestChoice,
  FlowerInputRequestQuestion,
  FlowerSettingsDraft,
  FlowerSettingsSnapshot,
  FlowerSubmitApprovalRequest,
  FlowerSubmitInputReceipt,
  FlowerSurfaceAdapter,
  FlowerStopThreadInput,
  FlowerTerminalProcessSnapshot,
  FlowerToolPreviewRequest,
  FlowerToolPreview,
  FlowerTurnLaunchFailure,
  FlowerTurnLaunchInput,
  FlowerGoalInput,
  FlowerGoalResult,
  FlowerTurnLaunchReceipt,
  FlowerRouterDecision,
  FlowerThreadListItem,
  FlowerThreadReadStatus,
  FlowerThreadStatus,
  FlowerThreadSnapshot,
  FlowerChatMessage,
  FlowerQueuedTurn,
  FlowerQueuedTurnAttachment,
  FlowerContextUsage,
  FlowerActivityStatus,
  FlowerHistoryWindow,
  FlowerForkThreadInput,
  FlowerThreadView,
  FlowerLiveStreamEnvelope,
  FlowerRuntimeCurrentItem,
  FlowerRuntimeCurrentView,
  FlowerAttachmentStagingScope,
  FlowerModelSourceStatus,
  FlowerSurfaceAction,
  FlowerPermissionType,
  FlowerReasoningSelection,
  FlowerSubagentDetail,
  FlowerSubagentInputOperation,
  FlowerSubagentSummary,
} from './contracts/flowerSurfaceContracts';
import { flowerThreadIsStopping, flowerThreadHasActiveTurnEvidence, projectFlowerThreadListItem, trimString } from './flowerSurfaceModel';
import { presentFlowerApproval } from './flowerApprovalPresentation';
import { canonicalFlowerThreadSnapshotTitle, flowerForkTitle, flowerThreadDisplayTitle } from './flowerThreadTitle';
import { sameFlowerIslandRows, type FlowerConversationAction, type FlowerIslandActions, type FlowerIslandRow } from './flowerIslandOverview';
import { projectFlowerCompanionLiveTail, type FlowerCompanionProgressKind } from './flowerCompanionLiveTail';
import {
  flowerRunProgress,
  type FlowerLiveProgress,
  type FlowerLiveProgressKind,
} from './flowerLiveProgress';
import { FlowerCompanionTailMotionController } from './flowerCompanionTailMotion';
import { FlowerCompanionRunTracker } from './flowerCompanionRunTracker';
import {
  buildFlowerTimelineEntries, contentBlocksFromMessage, createFlowerTimelineProjection,
  flowerTimelineHasUserRejectedTool,
  type FlowerRenderableMessageBlock,
  type FlowerTimelineEntry,
} from './flowerTimelineProjection';
import {
  buildFlowerSubagentPanelItems,
  presentSubagentTaskName,
  type FlowerSubagentPanelItem,
  type FlowerSubagentPanelStatus,
} from './flowerSubagentProjection';
import { projectSubagentDetailThread } from './flowerSubagentDetailThread';
import type { FlowerModelDirectory } from './contracts/flowerSurfaceContracts';
import { FLOWER_COMPACT_CONTEXT_COMMAND, FLOWER_GOAL_COMMAND, FLOWER_PLUGIN_COMMAND, parseFlowerSlashCommand } from './flowerSlashCommands';
import {
  pendingApprovalCommandForActivityItem,
  presentFlowerActivityItem,
  safeWebFetchURL,
  type FlowerActivityDetailBlock,
  computerActivityResource,
  isSavedComputerScreenshot,
  type FlowerActivityDiffFile,
  type FlowerActivityFileAction,
  type FlowerActivityPresentation,
  type FlowerActivitySubagentDetailItem,
  type FlowerActivityTitle,
  type FlowerActivityTodoStatus,
} from './flowerActivityPresentation';
import { flowerActivityIdentity } from './flowerActivityIdentity';
import { inputResponseVisibleText, submittedInputResponseBlock } from './inputResponse';
import {
  createFlowerActivityDisclosureController,
  createFlowerActivityDisclosureMotion,
} from './activityDisclosure';
import {
  createTerminalOutputViewportController,
  createTerminalVisibleOutputStore,
  terminalListeningPlaceholderVisible,
  type TerminalVisibleOutputIdentity,
} from './flowerTerminalOutput';
import { getGitPatchRenderSnapshot } from './gitPatch';
import { FlowerDiffGrid } from './FlowerDiffGrid';
import { FlowerIcon } from './icons/FlowerIcon';
import { FlowerSoftAuraIcon } from './icons/FlowerSoftAuraIcon';
import { FlowerShellCommandHighlight } from './shellCommandHighlight';
import { FlowerThreadList, type FlowerThreadMenuAction } from './threads/FlowerThreadList';
import type { FlowerDirectoryPreferenceStorage } from './threads/directoryPreferences';
import { FlowerThreadWave } from './FlowerThreadWave';
import { comparePinnedFlowerThreads } from './threads/threadListModel';
import { createFlowerFrontRows } from './threads/threadFrontRows';
import { FlowerThreadSwitcher, type FlowerThreadSwitcherCopy } from './threads/FlowerThreadSwitcher';
import {
  createThreadCache,
  createThreadCacheSignals,
  threadSnapshotRevision,
  threadSettingsRevision,
  threadSummaryNeedsDetail,
  type ThreadView,
  type ThreadObservation,
  type ThreadViewAcceptance,
} from './threadCache';
import {
  admittedMessageRequestKey,
  createTransportOutbox,
  restoreTransportOutbox,
  type TransportOutbox,
  type TransportOutboxEntry,
  type TransportAdmissionObservation,
  type TransportOutboxProvisionalThreadSettings,
} from './transportOutbox';
import { createLiveTransport, type LiveTransportState } from './liveTransport';
import { flowerThreadActivityRevision } from './flowerThreadListRefresh';
import { FlowerReasoningControl } from './ReasoningControl';
import {
  type FlowerComposerDraftCoordinator,
  hasOrdinaryFlowerDraft,
  isOrdinaryFlowerDraft,
  ordinaryFlowerDrafts,
  flowerComposerDraftAttachments,
  type FlowerComposerDraftReference,
  type FlowerComposerDraftSession,
  type FlowerComposerDraftSnapshot,
  type FlowerComposerDraftValue,
  type FlowerPageContextSnapshot,
} from './composer/createFlowerComposerDraftCoordinator';
import {
  type FlowerComposerAutosizeController,
} from './composer/createFlowerComposerAutosizeController';
import { composerQueueShortcut, FlowerComposerTextarea, submitComposerOnEnter } from './composer/FlowerComposerTextarea';
import {
  createFlowerComposerReferenceIndex,
  normalizeFlowerComposerReferencePath,
  type FlowerComposerReferenceCandidate,
  type FlowerComposerReferenceSearchState,
} from './composer/flowerComposerReferenceIndex';
import {
  findFlowerComposerReferenceToken,
  replaceFlowerComposerReferenceToken,
  type FlowerComposerReferenceToken,
} from './composer/flowerComposerReferenceToken';
import {
  CONTEXT_ACTION_SCHEMA_VERSION,
  type ContextActionEnvelope,
} from './contextActionWire';
import { flowerDisplayApprovalAction, flowerPendingApprovalActions } from './approvalAction';
import { FlowerWorkingDirPickerDialog } from './filePicker/FlowerWorkingDirPickerDialog';
import {
  projectFlowerCompanionPresence,
  type FlowerCompanionPriorityStatus,
  type FlowerCompanionPresenceProjection,
  type FlowerCompanionTerminalTransition,
  type FlowerCompanionThreadListItem,
} from './flowerCompanionPresence';
import { createFilesystemPickerDirectory, formatFilesystemPickerError, mapFilesystemPickerContext, mapFilesystemPickerEntries } from './filePicker/filesystemPicker';
import { captureFlowerLiveFailure, flowerSyncFailureDiagnostic } from './flowerSyncDiagnostics';
import { applyFlowerRuntimeContext, applyFlowerRuntimeCurrentView, FlowerTurnPresentationError } from './runtimeCurrentView';
import { threadNeedsFileActivityTargets } from './fileActivityTargets';
import { mapFlowerActivityItem, mapFlowerGoal } from './flowerLiveMapper';
import { createFlowerScrollTailController, type FlowerScrollTailController } from './flowerScrollTail';
import type { FlowerHistoryRequest } from './contracts/flowerSurfaceContracts';
import { assertAdjacentHistoryPage, createHistoryReadAhead, HISTORY_EDGE_MARGIN_PX, HISTORY_PAGE_ITEMS, historyFoldedNavigation, historyReadingKey, historyReadingRequest, historyReadingSelection, historyReadingGaps, measureHistoryGapAnchor, measureHistoryReadingHeights, historyGapRequest, historyReadingItemBytes, type HistoryReadingGap } from './historyReadingWindow';
import { recoverHistoryRequest, recoverableHistoryRead } from './historyReadRecovery';
import { createReadingObservationRecovery } from './readingObservationRecovery';
import { basenameFromAbsolutePath, normalizeAbsolutePath } from './filePicker/path';
import {
  defaultReasoningSelectionForCapability,
  normalizeFlowerReasoningSelection,
  reasoningCapabilitySupportsControl,
  reasoningCapabilityHasPresentation,
  sameFlowerReasoningSelection,
  serializeFlowerReasoningSelection,
} from './reasoning';

const FlowerInputChoices = lazy(() => import('./FlowerInputChoices'));
const SubagentDetailWindow = lazy(() => import('./SubagentDetailWindow').then((module) => ({ default: module.SubagentDetailWindow })));
const FlowerSettingsSurface = lazy(() => import('./settings/FlowerSettingsSurface').then((module) => ({ default: module.FlowerSettingsSurface })));
const FlowerExtensionsSurface = lazy(() => import('./extensions/FlowerExtensionsSurface').then((module) => ({ default: module.FlowerExtensionsSurface })));
const FlowerComputerStage = lazy(() => import('./FlowerComputerStage').then((module) => ({ default: module.FlowerComputerStage })));

type FlowerSurfacePanel = 'chat' | 'settings' | 'extensions';
type UnavailableFlowerModelSourceStatus = Exclude<FlowerModelSourceStatus, { state: 'ready' }>;
type FlowerModelSourceRecoveryActionID = 'local_settings' | 'remote_settings' | 'runtime_settings' | 'connection_center';
type FlowerInputDraft = Readonly<{
  answer_kind?: 'choice' | 'custom';
  choice_id?: string;
  text?: string;
}>;
type FlowerComposerSessionDraft = Readonly<{
  chatDraft: string;
  references: readonly FlowerComposerDraftReference[];
  inputPromptSignature: string;
  inputDrafts: Record<string, FlowerInputDraft>;
  activeInputQuestionID: string;
  modelIDOverride?: string;
  permissionTypeOverride?: FlowerPermissionType;
  reasoningOverride?: FlowerReasoningSelection;
  reasoningModelID?: string;
  workingDirDraft?: string;
}>;

type FlowerMessageAttachmentPreviewTarget = Readonly<{
  id: string;
  name: string;
  mimeType: string;
  url: string;
}>;

function runErrorNoticeVisible(thread: FlowerThreadSnapshot | null | undefined, error = thread?.error): boolean {
  const code = trimString(error?.code);
  return (Boolean(trimString(error?.message)) || thread?.status === 'failed')
    && code !== 'runtime_restarted' && code !== 'floret_turn_interrupted';
}

type FlowerComposerControlID = 'permission' | 'model_reasoning' | 'read_only';
type FlowerComposerControlLocation = 'inline' | 'overflow';
type FlowerComposerControlLayout = Readonly<{
  availableWidth: number | null;
  itemWidths: Partial<Record<FlowerComposerControlID, number>>;
}>;
type PendingPermissionPatch = Readonly<{
  threadID: string;
  requested: FlowerPermissionType;
  previous: FlowerPermissionType;
}>;
type PendingModelPatch = Readonly<{
  threadID: string;
  requested: string;
  previous: string;
}>;
type FlowerQueuedTurnReorderState = Readonly<{
  threadID: string;
  draggedQueueID: string;
  originalQueueIDs: readonly string[];
  orderedQueueIDs: readonly string[];
  phase: 'dragging';
}>;

function sameQueuedTurnIDs(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((queueID) => right.includes(queueID));
}

function moveQueuedTurnID(
  orderedQueueIDs: readonly string[],
  draggedQueueID: string,
  targetQueueID: string,
  afterTarget: boolean,
): readonly string[] {
  if (draggedQueueID === targetQueueID) return orderedQueueIDs;
  const remaining = orderedQueueIDs.filter((queueID) => queueID !== draggedQueueID);
  const targetIndex = remaining.indexOf(targetQueueID);
  if (targetIndex < 0 || remaining.length === orderedQueueIDs.length) return orderedQueueIDs;
  const insertionIndex = targetIndex + (afterTarget ? 1 : 0);
  return [
    ...remaining.slice(0, insertionIndex),
    draggedQueueID,
    ...remaining.slice(insertionIndex),
  ];
}
type FlowerHandlerResolutionState =
  | Readonly<{ status: 'starting' }>
  | Readonly<{ status: 'resolving'; decision: FlowerRouterDecision | null }>
  | Readonly<{ status: 'ready'; decision: FlowerRouterDecision }>
  | Readonly<{ status: 'blocked'; decision: FlowerRouterDecision; message: string }>
  | Readonly<{ status: 'failed'; decision: FlowerRouterDecision | null; message: string }>;
export type FlowerSurfaceWarmupState = Readonly<{
  active: boolean;
  title?: string;
  detail?: string;
  phaseLabel?: string;
  modelLabel?: string;
}>;
type FlowerFloatingPoint = Readonly<{
  x: number;
  y: number;
}>;
type SelectedThreadTailReveal = Readonly<{
  threadID: string;
  sequence: number;
  baselineReady: boolean;
}>;
type ActiveSubagentDetail = Readonly<{
  parentThreadID: string;
  childThreadID: string;
  item: FlowerSubagentPanelItem;
  generation: number;
  requestStatus: 'idle' | 'loading' | 'history';
  connectionEpoch?: number;
  summary: FlowerSubagentSummary | null;
  error: string;
}>;
type FlowerQueueDockRow = Readonly<{
  requestKey: string;
  canonical?: FlowerQueuedTurn;
  transport?: TransportOutboxEntry;
}>;
type PendingAdmissionHandoff = Readonly<{
  sessionKey: string;
  selectionSequence: number;
  scopeBinding?: { transferred: boolean; threadID?: string };
  goalEdit?: FlowerComposerDraftValue['goal_edit'];
  goalPopupAttempt?: number;
  goalFromCommand?: boolean;
  settle: (threadID: string, transferDraftScope: boolean) => void;
}>;

const SIDEBAR_STABLE_LIVE_STATUSES = new Set<FlowerThreadStatus>(['running']);
const PENDING_NEW_THREAD_ID = '__new_thread__';
const FLOWER_PERMISSION_TYPES: readonly FlowerPermissionType[] = ['readonly', 'approval_required', 'full_access'];
const FLOWER_PERMISSION_ICONS = { readonly: Eye, approval_required: ShieldCheck, full_access: Unlock } satisfies Record<FlowerPermissionType, typeof Eye>;
const FLOWER_COMPOSER_COMMAND_MENU_ID = 'flower-composer-command-menu';
const flowerComposerCommandOptionID = (command: string) => `flower-composer-command-${command.slice(1)}`;
const FLOWER_COMPOSER_CONTROL_ORDER: readonly FlowerComposerControlID[] = ['permission', 'model_reasoning', 'read_only'];
const FLOWER_COMPOSER_CONTROL_OVERFLOW_ORDER: readonly FlowerComposerControlID[] = ['model_reasoning', 'read_only', 'permission'];
const FLOWER_COMPOSER_CONTROL_GAP_PX = 6;
const MESSAGE_COPY_RESET_MS = 1600;
const THREAD_LOADING_FEEDBACK_DELAY_MS = 200;
const FLOWER_COMPOSER_REFERENCE_MENU_ID = 'flower-composer-reference-menu';
const FLOWER_COMPOSER_REFERENCE_OPTION_PREFIX = 'flower-composer-reference-option-';
const FLOWER_COMPOSER_REFERENCE_MENU_FALLBACK_HEIGHT = 240;
const FLOWER_COMPOSER_REFERENCE_MENU_GAP = 6;
const FLOWER_COMPOSER_REFERENCE_VIEWPORT_MARGIN = 8;
const FLOWER_TERMINAL_THREAD_STATUSES = new Set<FlowerThreadStatus>(['idle', 'failed', 'success', 'canceled', 'read_only']);
const FLOWER_ACTIVE_THREAD_STATUSES = new Set<FlowerThreadStatus>(['running', 'waiting_approval', 'waiting_user']);
const FLOWER_SURFACE_LAYER = {
  subagentWindow: 160,
  contextPreview: 162,
  attachmentPreview: 164,
} as const;

function sameFlowerInputDrafts(left: Record<string, FlowerInputDraft>, right: Record<string, FlowerInputDraft>): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => {
    const leftDraft = left[key] ?? {};
    const rightDraft = right[key] ?? {};
    return leftDraft.answer_kind === rightDraft.answer_kind
      && leftDraft.choice_id === rightDraft.choice_id
      && leftDraft.text === rightDraft.text;
  });
}

function sameFlowerComposerSessionDraft(left: FlowerComposerSessionDraft, right: FlowerComposerSessionDraft): boolean {
  return left.chatDraft === right.chatDraft
    && JSON.stringify(left.references) === JSON.stringify(right.references)
    && left.inputPromptSignature === right.inputPromptSignature
    && left.activeInputQuestionID === right.activeInputQuestionID
    && left.modelIDOverride === right.modelIDOverride
    && left.permissionTypeOverride === right.permissionTypeOverride
    && left.workingDirDraft === right.workingDirDraft
    && left.reasoningModelID === right.reasoningModelID
    && sameFlowerInputDrafts(left.inputDrafts, right.inputDrafts)
    && sameFlowerReasoningSelection(left.reasoningOverride, right.reasoningOverride);
}


export {
  projectFlowerThreadListItem,
} from './flowerSurfaceModel';

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const FLOWER_APPROVAL_CONFLICT_ERROR_CODE = 'AI_APPROVAL_CONFLICT';

function isFlowerApprovalConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as Record<string, unknown>;
  const code = typeof record.code === 'string' ? record.code : '';
  return trimString(code) === FLOWER_APPROVAL_CONFLICT_ERROR_CODE || Number(record.status) === 409;
}


function flowerApprovalRequest(
  thread: FlowerThreadSnapshot,
  action: FlowerApprovalAction,
  approved: boolean,
  rejectAll = false,
): FlowerSubmitApprovalRequest {
  return {
    thread_id: thread.thread_id,
    interaction_id: action.action_id,
    approved,
    ...(rejectAll ? { reject_all: true } : {}),
  };
}

function normalizeSubagentPanelStatus(value: unknown): FlowerSubagentPanelStatus {
  const raw = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? trimString(String(value)).toLowerCase()
    : '';
  switch (raw) {
    case 'queued':
      return 'queued';
    case 'running':
      return 'running';
    case 'waiting':
    case 'waiting_input':
    case 'waiting_user':
    case 'waiting_approval':
    case 'interrupted':
      return 'waiting_input';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'canceled':
    case 'cancelled':
    case 'closed':
      return 'canceled';
    case 'timed_out':
      return 'timed_out';
    default:
      return 'unknown';
  }
}

export type FlowerThreadFocusRequest = Readonly<{
  request_id: string;
  thread_id: string;
}>;

export type FlowerSurfaceNotification = Readonly<{
  tone: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  message: string;
}>;

/** Two placements over the same Flower conversation, drafts and live runtime. */
export type FlowerEmbeddedConversation = Readonly<{
  scope: string;
  allowFork?: boolean;
  tessivenCanvasID?: string;
  /** Durable conversation identity supplied by an embedding surface. */
  threadID?: string;
  /** Implicit surface context for the first turn of a new conversation only. */
  initialContextAction?: ContextActionEnvelope;
  /** Explicit references selected by the user for the current composer. */
  contextAction?: ContextActionEnvelope;
  /** Explicit host request: retain the draft, replace its page reference, then focus. */
  request?: Readonly<{ nonce: number; prompt?: string; context?: FlowerPageContextSnapshot }>;
  placeholder?: string;
  emptyContent?: JSX.Element;
  composerContext?: JSX.Element;
  /** Opt into an explicit directory-reference picker owned by the canonical draft. */
  directoryReferencePicker?: Readonly<{ label: string; confirmText: string }>;
  pathReferencePicker?: FlowerPathPicker;
  /** Render HTML source links and code when the host already owns its live canvas. */
  htmlPreviews?: boolean;
  onSubmit?: () => void;
  /** Resolve host-owned draft identity before persisting the canonical turn input. */
  prepareTurn?: (input: FlowerTurnLaunchInput) => Promise<FlowerTurnLaunchInput>;
  /** Observe whether the canonical composer contains unsubmitted work. */
  onDraftPresence?: (present: boolean) => void;
  /** Host persistence observes the canonical draft without owning staging authority. */
  onDraftChange?: (snapshot: FlowerComposerDraftSnapshot) => void;
  /** Captured at submission and invoked once after canonical admission. */
  onAccepted?: (receipt: Pick<FlowerTurnLaunchReceipt, 'client_request_id' | 'thread_id'>) => void;
  render: (parts: FlowerConversationParts) => JSX.Element;
}>;

export type { FlowerConversationAction } from './flowerIslandOverview';

export type FlowerConversationParts = Readonly<{
  conversation: JSX.Element;
  composer: JSX.Element;
  actionLayout: Accessor<'chat' | 'input_request' | 'approval'>;
  actions: Accessor<readonly FlowerConversationAction[]>;
  actionOverlays: JSX.Element;
  trailingActions?: JSX.Element;
  threadID: Accessor<string>;
  newConversation?: () => void;
  selectConversation?: (threadID: string) => void;
  conversationBusy?: Accessor<boolean>;
  /** Canonical content, including pending interactions, for an embedding surface's empty state. */
  hasConversationContent?: Accessor<boolean>;
  submit: (intent?: Readonly<{ fallbackPrompt?: string; context?: ContextActionEnvelope; submissionMode?: 'steer' | 'queue' }>) => Promise<void>;
  canSubmit: (fallbackPrompt?: string) => boolean;
  /** Replace only the visible draft text; reject a stale or already submitting draft. */
  replaceDraftText?: (expected: string, text: string, options?: { preserveFocus?: boolean }) => boolean;
  /** Queue an independent message with only its explicit context, preserving the composer. */
  submitMessage?: (input: Readonly<{ prompt: string; context?: ContextActionEnvelope; files?: readonly File[] }>) => Promise<boolean>;
  canSubmitMessage?: () => boolean;
}>;

export type FlowerDraftContent = Readonly<{ title: string; content: string; files?: readonly File[] }>;
export type FlowerDraftInsertion = (input: FlowerDraftContent) => void;

export type FlowerThreadReference = Readonly<{ threadID: string; title: string }>;

export type FlowerSurfaceProps = Readonly<{
  adapter: FlowerSurfaceAdapter;
  /** Capture a fresh exact-runtime settings owner without remounting chat. */
  createComputerSettingsAdapter?: () => FlowerSurfaceAdapter;
  embeddedConversation?: FlowerEmbeddedConversation;
  /** Read and freeze the current host page for a new draft only. */
  captureNewConversationContext?: () => FlowerPageContextSnapshot | undefined;
  /** Pull current visible thread identity without copying transcript state. */
  registerContextReader?: (read: () => Readonly<Record<string, unknown>>) => void;
  onSelectedTurnCompleted?: (threadID: string, turnID: string) => void;
  /** Capture the current draft before asynchronous host content selection. */
  registerDraftInsertion?: (capture: () => FlowerDraftInsertion) => void;
  /** Host-owned presentation shared with Ask Flower; snapshot validity stays here. */
  renderTaskFilePreviewContent?: Component<FlowerTaskFilePreviewContentProps>;
  renderContextSnapshotPreview?: Component<FlowerContextSnapshotPreviewProps>;
  filesystemScopeKey?: string;
  /** Stable host identity for local sidebar preferences. */
  threadListPreferenceScope?: string;
  /** Already restored outbox owned by this mount; required for ephemeral origins. */
  restoredTransportOutbox?: TransportOutbox;
  /** Durable renderer-local storage supplied by the host. */
  threadListPreferenceStorage?: FlowerDirectoryPreferenceStorage;
  filesystemScrollViewportProps?: JSX.HTMLAttributes<HTMLDivElement>;
  approvalScrollViewportProps?: Omit<JSX.HTMLAttributes<HTMLDivElement>, 'style'> & { style?: JSX.CSSProperties } & Readonly<Record<`data-${string}`, string>>;
  approvalReadingProps?: JSX.HTMLAttributes<HTMLDivElement> & Readonly<Record<`data-${string}`, string>>;
  notify: (notification: FlowerSurfaceNotification) => void;
  copy?: FlowerSurfaceCopy;
  draftCoordinator: FlowerComposerDraftCoordinator;
  /** External settings version used to refresh environment defaults in place. */
  settingsRevision?: Accessor<string | number>;
  warmup?: FlowerSurfaceWarmupState | null;
  focusThreadRequest?: FlowerThreadFocusRequest | null;
  focusComposerRequest?: number;
  mobileThreadsOpen?: boolean;
  onMobileThreadsOpenChange?: (open: boolean) => void;
  settingsFocusRequest?: number;
  sidebarLeadingAction?: JSX.Element;
  presentation?: 'full' | 'companion';
  /** Hide history navigation when the embedding owner provides its own selector. */
  historyNavigation?: boolean;
  modelManagement?: boolean;
  engaged?: boolean;
  transcriptVisible?: boolean;
  companionPresenceOwner?: boolean;
  companionOpen?: boolean;
  companionRegionID?: string;
  companionSummary?: Readonly<{
    visualText: string;
    accessibleText: string;
    /** Stable collapsed identity; actionable detail takes precedence over the title. */
    task?: Readonly<{ title: string; detail?: string; statusLabel: string; additionalCount: number }>;
    priorityStatus: FlowerCompanionPriorityStatus;
    progressKind?: FlowerCompanionProgressKind;
    progressIdentity?: string;
    ephemeralKind?: 'completion';
    targetThreadID?: string;
    running: boolean;
  }>;
  companionActionLabel?: string;
  companionCopy?: FlowerThreadSwitcherCopy;
  headerTrailingActions?: JSX.Element;
  onPresenceChange?: (presence: FlowerCompanionPresenceProjection) => void;
  onIslandRows?: (rows: readonly FlowerIslandRow[] | undefined, baseline?: boolean) => void;
  registerIslandActions?: (actions: FlowerIslandActions | undefined) => void;
  islandOverlay?: boolean;
  islandMessagePlaceholder?: string;
  onFocusThreadRequestConsumed?: (requestID: string) => void;
  onCompanionOpenRequest?: (threadID?: string) => void;
  /** Host-owned handoff for the single plugin creation command. */
  onOpenPluginCreation?: (reference?: FlowerThreadReference) => void;
  onThreadSelectionEvent?: (event: UIFirstSelectionEvent<string, { source: 'thread-list' }>) => void;
  class?: string;
}>;

const FlowerCompanionLiveTailText: Component<Readonly<{
  text: string;
  identity: string;
}>> = (props) => {
  let prefixRef: HTMLSpanElement | undefined;
  let viewportRef: HTMLSpanElement | undefined;
  let valueRef: HTMLSpanElement | undefined;
  let controller: FlowerCompanionTailMotionController | null = null;

  createEffect(() => {
    const projection = { text: props.text, identity: props.identity };
    controller?.update(projection);
  });

  onMount(() => {
    if (!viewportRef || !valueRef) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    controller = new FlowerCompanionTailMotionController({
      prefix: prefixRef,
      viewport: viewportRef,
      value: valueRef,
    });
    controller.update({ text: props.text, identity: props.identity });
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => controller?.resize());
    resizeObserver?.observe(viewportRef);
    const onMotionChange = () => controller?.reducedMotionChanged();
    const onVisibilityChange = () => controller?.suspend();
    media.addEventListener('change', onMotionChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    onCleanup(() => {
      resizeObserver?.disconnect();
      media.removeEventListener('change', onMotionChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      controller?.dispose();
      controller = null;
    });
  });

  return (
    <>
      <span ref={prefixRef} class="flower-companion-collapsed-tail-prefix" aria-hidden="true" hidden>&hellip;</span>
      <span
        ref={viewportRef}
        class="flower-companion-collapsed-tail-viewport"
        aria-hidden="true"
      >
        <span ref={valueRef} class="flower-companion-collapsed-tail-value" />
      </span>
    </>
  );
};

function MessageSendSpinner(props: { label: string }) {
  return <span role="status" aria-label={props.label} title={props.label} class="inline-flex items-center">
    <span class="flower-message-send-spinner flower-sync-spinner" aria-hidden="true" />
  </span>;
}

export const FlowerSurface: Component<FlowerSurfaceProps> = (props) => {
  const presentation = () => props.presentation ?? 'full';
  const [embeddedDraftKeys, setEmbeddedDraftKeys] = createSignal<Record<string, string>>({});
  const [islandNewDraft, setIslandNewDraft] = createSignal(false);
  const [ordinaryDraftKey, setOrdinaryDraftKey] = createSignal(ordinaryFlowerDrafts(props.draftCoordinator)[0]?.scope_id ?? PENDING_NEW_THREAD_ID);
  const pendingDraftKey = () => props.embeddedConversation
    ? embeddedDraftKeys()[props.embeddedConversation.scope] ?? `${PENDING_NEW_THREAD_ID}:${props.embeddedConversation.scope}`
    : islandNewDraft() ? `${PENDING_NEW_THREAD_ID}:header-island` : ordinaryDraftKey();
  const isPendingDraftKey = (key: string) => key === PENDING_NEW_THREAD_ID || key.startsWith(`${PENDING_NEW_THREAD_ID}:`);
  const isSpecializedDraftKey = (key: string) => isPendingDraftKey(key) && !isOrdinaryFlowerDraft(key);
  const embeddedThreads = new Map<string, string>();
  const mobileInteraction = useMobileLayout();
  const [surfaceElement, setSurfaceElement] = createSignal<HTMLElement>();
  const [preferredRailWidth, setThreadRailWidth] = createSignal(loadThreadRailWidth());
  const surfaceSize = useResizeObserver(surfaceElement, { preserveWhenHidden: true });
  const availableRailWidth = createMemo(() => (surfaceSize()?.width ?? (THREAD_RAIL_WIDTH_MAX + THREAD_CONTENT_MIN)) - THREAD_CONTENT_MIN);
  const maxRailWidth = createMemo(() => clampThreadRailWidth(availableRailWidth()));
  const threadRailWidth = createMemo(() => Math.min(preferredRailWidth(), maxRailWidth()));
  const historyNavigation = () => props.historyNavigation !== false && !props.embeddedConversation;
  const mobileNavigation = () => historyNavigation() && presentation() === 'full' && mobileInteraction();
  const navigationOverlay = () => historyNavigation() && presentation() === 'full' && (mobileInteraction() || availableRailWidth() < THREAD_RAIL_WIDTH_MIN);
  const [desktopThreadsOpen, setDesktopThreadsOpen] = createSignal(false);
  const [localMobileThreadsOpen, setLocalMobileThreadsOpen] = createSignal(false);
  const mobileThreadsOpen = () => props.mobileThreadsOpen ?? localMobileThreadsOpen();
  const threadNavigationOpen = () => mobileNavigation() ? mobileThreadsOpen() : desktopThreadsOpen();
  const setThreadNavigationOpen = (open: boolean) => {
    if (!open || mobileNavigation()) {
      setLocalMobileThreadsOpen(open);
      props.onMobileThreadsOpenChange?.(open);
    }
    if (!open || !mobileNavigation()) setDesktopThreadsOpen(open);
  };
  createEffect(() => { if (!navigationOverlay()) setDesktopThreadsOpen(false); });
  const [threadDrawerPresent, setThreadDrawerPresent] = createSignal(false);
  const threadDrawerOpen = () => navigationOverlay() && threadNavigationOpen();
  const companionCollapsed = () => presentation() === 'companion' && !(props.companionOpen ?? true);
  const headerIsland = () => presentation() === 'companion' && Boolean(props.registerIslandActions);
  const [islandChatBody, setIslandChatBody] = createSignal<HTMLElement>();
  const surfaceEngaged = () => props.engaged ?? true;
  const requestCompanionForEditing = () => {
    // Closing retains expanded content, but explicit editing restores engagement.
    if (presentation() === 'companion' && (companionCollapsed() || !surfaceEngaged())) {
      requestCompanionOpen();
    }
  };
  const transcriptVisible = () => props.transcriptVisible ?? true;
  const foregroundEngagementRequested = () => surfaceEngaged() && transcriptVisible() && !threadDrawerPresent() && documentVisible();
  const copy = () => props.copy ?? DEFAULT_FLOWER_SURFACE_COPY;
  const attachmentCopy = () => copy().attachments;
  const draftCoordinator = props.draftCoordinator;
  const subagentsCopy = (): FlowerSubagentsCopy => copy().subagents ?? DEFAULT_FLOWER_SURFACE_COPY.subagents!;
  const notify = (notification: FlowerSurfaceNotification) => {
    const message = trimString(notification.message);
    if (!message) return;
    const title = trimString(notification.title);
    props.notify({
      tone: notification.tone,
      message,
      ...(title ? { title } : {}),
    });
  };
  const notifyComposerError = (message: string) => notify({
    tone: 'error',
    title: copy().chat.composerErrorTitle,
    message,
  });
  const notifyPermissionError = (message: string) => notify({
    tone: 'error',
    title: copy().chat.permissionSelectorErrorTitle,
    message,
  });
  const notifyModelError = (message: string) => notify({
    tone: 'error',
    title: copy().chat.modelUpdateFailedTitle,
    message,
  });
  const notifyConversationPreferenceError = (message: string) => notify({
    tone: 'error', title: copy().settings.autoSave.saveFailed, message,
  });
  const notifyFutureDefaultModelError = (message: string) => notify({
    tone: 'error',
    title: copy().chat.defaultModelUpdateFailedTitle,
    message,
  });
  const notifyThreadActionError = (message: string) => notify({
    tone: 'error',
    message,
  });
  const notifySuccess = (message: string) => notify({
    tone: 'success',
    message,
  });
  const [settingsState, setSettingsState] = createSignal<Readonly<{ status: 'loading' | 'ready' | 'error'; error?: string }>>({ status: 'loading' });
  const settingsError = () => settingsState().error ?? '';
  const settingsReady = () => settingsState().status === 'ready';
  const [saveError, setSaveError] = createSignal('');
  const [savedAt, setSavedAt] = createSignal<number | null>(null);
  const [snapshot, setSnapshot] = createSignal<FlowerSettingsSnapshot | null>(null);
  const computerUseEnabled = () => Boolean(snapshot() && snapshot()!.defaults.computer_use_enabled !== false);
  const settingsLoading = () => settingsState().status === 'loading';
  // A preference save notifies every mounted surface. The originating surface
  // already has the authoritative response and must not reload its composer.
  let localPreferenceRefreshesPending = 0;
	const { threadCache, setThreadCache, selectedThreadID, selectedThread } = createThreadCacheSignals();
  const outboxExpirationChanged = () => setOutboxRetryTick(tick => tick + 1);
  const [transportOutbox, setTransportOutbox] = createSignal(props.restoredTransportOutbox ?? createTransportOutbox({ onExpired: outboxExpirationChanged }));
  const [admittedPreviews, setAdmittedPreview] = createStore<Record<string, TransportOutboxEntry | undefined>>({});
  type InputPreview = { entry: Extract<FlowerTimelineEntry, { type: 'message' }>; delivery: 'sending' | 'accepted' | 'unknown' | 'failed'; interruption: number };
  const [inputPreviews, setInputPreview] = createStore<Record<string, InputPreview | undefined>>({});
  const previewKey = (threadID: string, requestKey: string) => JSON.stringify([threadID, requestKey]);
  const [stoppingThreadIDs, setStoppingThreadIDs] = createSignal<ReadonlySet<string>>(new Set());
  const stopThreadRequests = new Map<string, Promise<void>>();
  const stopThreadTargets = new Map<string, FlowerStopThreadInput>();
  const updateThreadIDMembership = (
    setter: typeof setStoppingThreadIDs,
    threadID: string,
    present: boolean,
  ) => {
    const tid = trimString(threadID);
    if (!tid) return;
    setter((current) => {
      if (current.has(tid) === present) return current;
      const next = new Set(current);
      if (present) next.add(tid);
      else next.delete(tid);
      return next;
    });
  };
  const liveTransport = createLiveTransport<FlowerLiveStreamEnvelope>();
  const [liveSyncState, setLiveSyncState] = createSignal<LiveTransportState>({ status: 'stopped', connectionEpoch: 0 });
  const livePresentationConfirmed = () => !props.adapter.connectLiveStream || liveSyncState().status === 'ready';
  const [unconfirmedStops, setUnconfirmedStops] = createSignal<ReadonlySet<string>>(new Set());
  const readDetail = <T,>(read: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> => (
    withFlowerReadDeadline(read, copy().chat.syncTimeout, signal, 0)
  );
  let subagentDetailReadController: AbortController | undefined;
  const [computerObserverID, setComputerObserverID] = createSignal('');
  let historyObserverEpoch = -1;
  const historyObserverWaiters = new Set<() => void>();
  const waitForHistoryObserver = (signal: AbortSignal): Promise<void> => {
    signal.throwIfAborted();
    if (historyObserverEpoch === liveTransport.connectionEpoch()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const release = () => { historyObserverWaiters.delete(ready); signal.removeEventListener('abort', abort); };
      const ready = () => { release(); resolve(); };
      const abort = () => { release(); reject(new DOMException('Read was superseded.', 'AbortError')); };
      historyObserverWaiters.add(ready);
      signal.addEventListener('abort', abort, { once: true });
    });
  };
  const [computerLiveFrame, setComputerLiveFrame] = createSignal<FlowerLiveStreamEnvelope>();
  let computerViewerRevision = 0;
  const companionRunTracker = new FlowerCompanionRunTracker();
  const [companionRunRevision, setCompanionRunRevision] = createSignal(0);
  const [companionRunReceipt, setCompanionRunReceipt] = createSignal<FlowerCompanionTerminalTransition>();
	const outboxResendInFlight = new Set<string>();
	const pendingAdmissionHandoffs = new Map<string, PendingAdmissionHandoff>();
	const canConfirmOutboxEntry = (entry: TransportOutboxEntry): boolean => (
		entry.desktopRepair === true || !isPendingDraftKey(entry.threadId)
		|| pendingAdmissionHandoffs.has(entry.requestId)
	);
  const outboxRequestKey = (entry: TransportOutboxEntry, threadID: string) => !entry.operation && !entry.parentThreadId
    ? props.adapter.canonicalTurnRequestID?.(threadID, entry.requestId) ?? entry.requestId
    : entry.requestId;
	let transportOutboxDisposed = false;
	onMount(() => {
		if (props.restoredTransportOutbox || props.islandOverlay) return;
		void restoreTransportOutbox({ onExpired: outboxExpirationChanged }).then((restored) => {
			if (transportOutboxDisposed) {
				restored.dispose();
				return;
			}
			setTransportOutbox((current) => {
				let merged = restored;
				for (const entry of current.entries.values()) merged = merged.put(entry);
				current.dispose();
				return merged;
			});
		}).catch((error) => {
			if (!transportOutboxDisposed) notifyComposerError(getErrorMessage(error));
		});
	});
	onCleanup(() => {
		transportOutboxDisposed = true;
		pendingAdmissionHandoffs.clear();
    outboxResendInFlight.clear();
    launchChatTurnInFlight.clear();
    outboxDraftRestorers.clear();
    outboxOperations.clear();
		transportOutbox().dispose();
	});
	const threadSummaries = createMemo(() => threadCache().summaries);
	const threads = createMemo<readonly FlowerThreadSnapshot[]>((previous) => retainEqualValue(previous, [...threadSummaries().values()].filter(thread => !thread.tessiven_canvas_id)));
  // The rail may acknowledge navigation before committing the expensive conversation projection.
  const [pendingThreadSelection, setPendingThreadSelection] = createSignal('');
  const activeThreadID = () => pendingThreadSelection() || selectedThreadID();
	const setSelectedThreadID = (threadID: string) => {
		setThreadCache((cache) => cache.select(trimString(threadID) || null));
	};
  const [queuedTurnReorder, setQueuedTurnReorder] = createSignal<FlowerQueuedTurnReorderState | null>(null);
  const queuedTurnSendPending = (threadID: string, queueID?: string): boolean => transportOutbox().forThread(trimString(threadID))
    .some(entry => Boolean(entry.queuedTurn) && (!queueID || entry.queuedTurn!.queue_id === queueID));
  // Reactive state updates are batched. Keep a synchronous guard as well so
  // Enter repeat and a same-tick click cannot admit the same draft twice.
  const launchChatTurnInFlight = new Set<string>();
  const [preparingSendRevision, setPreparingSendRevision] = createSignal(0);
  const composerSendPreparing = () => {
    preparingSendRevision();
    return launchChatTurnInFlight.has(currentComposerSessionKey());
  };
  const outboxDraftRestorers = new Map<string, () => boolean>();
  const submittedImages = createMemo(() => { void props.adapter; return createSubmittedImages(); });
  const outboxOperations = new Map<string, Readonly<{ adapter: FlowerSurfaceAdapter; prepare?: () => Promise<FlowerTurnLaunchInput> }>>();
  const [settingsSaving, setSettingsSaving] = createSignal(false);
  const [modelSourceRefreshing, setModelSourceRefreshing] = createSignal(false);
  const [threadsRefreshing, setThreadsRefreshing] = createSignal(false);
  const [threadListState, setThreadListState] = createSignal<'loading' | 'ready' | 'error'>('loading');
  const [threadListError, setThreadListError] = createSignal('');
  const [historyFilter, setHistoryFilter] = createSignal('');
  const settingsHost = useSettingsPanelHost();
  const [sidePanel, setSidePanel] = createSignal<FlowerSurfacePanel>('chat');
  const visiblePanel = () => companionCollapsed() || sidePanel() === 'settings' ? 'chat' : sidePanel();
  const [settingsDialogPresent, setSettingsDialogPresent] = createSignal(false);
  let settingsRestoreFocus: HTMLElement | null = null;
  createEffect(on(companionCollapsed, (collapsed) => {
    // Shell keeps companionOpen true through closing; reset only at its final phase.
    if (collapsed) setSidePanel('chat');
  }));
  const [settingsOpened, setSettingsOpened] = createSignal(false);
  const [extensionsOpened, setExtensionsOpened] = createSignal(false);
  let consumedSettingsFocusRequest = 0;
  const [contextSnapshotPreview, setContextSnapshotPreview] = createSignal<FlowerChatContextSnapshotPreview | null>(null);
  const [attachmentPreview, setAttachmentPreview] = createSignal<FlowerAttachmentPreviewSource | null>(null);
  const [activityFolder, setActivityFolder] = createSignal<{ path: string; threadID: string; scope: string }>();
  const [workingDirectoryPickerOpen, setWorkingDirectoryPickerOpen] = createSignal(false);
  const [composerMoreOpen, setComposerMoreOpen] = createSignal(false);
  const [attachmentStateRevision, setAttachmentStateRevision] = createSignal(0);
  const [attachmentDragActive, setAttachmentDragActive] = createSignal(false);
  const [longTextPreparing, setLongTextPreparing] = createSignal(false);
  let cancelActiveLongTextSubmission: (() => void) | null = null;
  const [composerControlLayout, setComposerControlLayout] = createSignal<FlowerComposerControlLayout>({
    availableWidth: null,
    itemWidths: {},
  });
  const terminalVisibleOutputStore = createTerminalVisibleOutputStore();

  createEffect(on(
    () => selectedThreadID(),
    (threadID) => {
      setContextSnapshotPreview(null);
      const active = untrack(activeSubagentDetail);
      if (active && active.parentThreadID !== trimString(threadID)) closeSubagentOverlays();
    },
    { defer: false },
  ));
	const setSelectedThreadWithDetail = (threadID: string) => {
		const tid = trimString(threadID);
		setSelectedThreadID(tid);
	};

  const [isComposing, setIsComposing] = createSignal(false);
  const [invalidDraft, setInvalidDraft] = createSignal<{ key: string; text: string }>();
  const [composerSelection, setComposerSelection] = createSignal({ start: 0, end: 0 });
  const [composerReferenceDismissedSignature, setComposerReferenceDismissedSignature] = createSignal('');
  const [composerReferenceActiveKey, setComposerReferenceActiveKey] = createSignal('');
  const [composerReferenceAnnouncement, setComposerReferenceAnnouncement] = createSignal('');
  const [composerReferenceMutationCount, setComposerReferenceMutationCount] = createSignal(0);
  const composerReferenceMutationActive = () => untrack(composerReferenceMutationCount) > 0;
  const [composerReferenceMenuPosition, setComposerReferenceMenuPosition] = createSignal<FlowerFloatingPoint>({ x: 8, y: 8 });
  const [composerReferenceMenuWidth, setComposerReferenceMenuWidth] = createSignal(320);
  const [composerReferenceMenuHeight, setComposerReferenceMenuHeight] = createSignal(FLOWER_COMPOSER_REFERENCE_MENU_FALLBACK_HEIGHT);
  const [composerReferenceSearchState, setComposerReferenceSearchState] = createSignal<FlowerComposerReferenceSearchState>({
    status: 'idle',
    generation: 0,
  });
  const [composerReferenceLoadingVisible, setComposerReferenceLoadingVisible] = createSignal(false);
  const [handlerState, setHandlerState] = createSignal<FlowerHandlerResolutionState>({ status: 'starting' });
  const [threadLoadError, setThreadLoadError] = createSignal('');
  let historyReadingRevision = 0;
  let subagentReadingRevision = 0;
  let historyAcceptedReadingRevision = 0;
  let subagentAcceptedReadingRevision = 0;
  const historyPendingEnvelopes = createHistoryHandoffQueue();
  const subagentPendingEnvelopes = createHistoryHandoffQueue();
  const historyReadRevisions = new WeakMap<object, ThreadObservation>();
  const readingObservation = (child = false, revision = child ? subagentAcceptedReadingRevision : historyAcceptedReadingRevision): ThreadObservation | undefined =>
    computerObserverID() && revision ? { observerID: computerObserverID(), epoch: liveTransport.connectionEpoch(), revision, slot: child ? 'child' : 'root' } : undefined;
  let interruptLatestReading: (() => void) | undefined;
  const acceptHistoryReading = (revision: number, child = false) => {
    if (child) subagentAcceptedReadingRevision = revision;
    else { historyAcceptedReadingRevision = revision; interruptLatestReading = undefined; }
    const pending = child ? subagentPendingEnvelopes : historyPendingEnvelopes;
    const envelopes = pending.take();
    for (const envelope of envelopes) if (envelope.reading_revision === revision) applyObservedEnvelope(envelope, liveTransport.connectionEpoch(), true);
  };
  const rootObservationRecovery = createReadingObservationRecovery();
  const childObservationRecovery = createReadingObservationRecovery();
  onCleanup(() => { rootObservationRecovery.reset(); childObservationRecovery.reset(); });
  let historyEdgeRecoverable = false;
  let subagentEdgeRecoverable = false;
  let subagentReadingInput: import('./contracts/flowerSurfaceContracts').FlowerHistoryRequest = {};
  let historyReadingThreadID = '';
  let historyReadingInput: import('./contracts/flowerSurfaceContracts').FlowerHistoryRequest = {};
  const [historyBusy, setHistoryBusy] = createSignal(false);
  const [mainPreview, setMainPreview] = createSignal<AbortController>();
  const [childPreview, setChildPreview] = createSignal<AbortController>();
  const mainHistoryLoading = createHistoryLoadingScope(historyBusy);
  const [historyError, setHistoryError] = createSignal('');
  const [historyBodyRevision, setHistoryBodyRevision] = createSignal(0);
  const activityReads = createActivityReadQueue();
  const surfaceActivityFields = createActivityFieldReader(props.adapter, undefined, activityReads);
  const historyBodies = createHistoryBodyLoader(() => copy().chat.syncTimeout, () => setHistoryBodyRevision(value => value + 1), activityReads);
  onMount(() => {
    const recover = () => {
      historyBodies.resume();
      if (historyEdgeRecoverable) {
        historyEdgeRecoverable = false; historyEdgeKey = ''; historyReadingPending = true; scheduleHistoryReading();
      }
      if (subagentEdgeRecoverable) {
        subagentEdgeRecoverable = false; subagentHistoryEdgeKey = ''; subagentReadingPending = true; scheduleSubagentHistoryReading();
      }
    };
    window.addEventListener('online', recover);
    onCleanup(() => window.removeEventListener('online', recover));
  });
  onCleanup(() => { historyBodies.dispose(); surfaceActivityFields.dispose(); });
  const historyBodyVisibility = createHistoryBodyVisibility();
  const historyBoundaryVisibility = createHistoryBodyVisibility(HISTORY_EDGE_MARGIN_PX);
  const [threadDetailLoadingIDs, setThreadDetailLoadingIDs] = createSignal<ReadonlySet<string>>(new Set());
  const [localReadVisibilityRevision, setLocalReadVisibilityRevision] = createSignal(0);
  const [threadActionBusy, setThreadActionBusy] = createSignal<{ threadID: string; action: FlowerThreadMenuAction } | null>(null);
  const forkRequests = new Map<string, FlowerForkThreadInput>();
  const [createdForkThreadID, setCreatedForkThreadID] = createSignal('');
  type ThreadPinCommand = Readonly<{ threadID: string } & (
    | { kind: 'pin'; pinned: boolean; wasPinned: boolean; pinnedAt: number }
    | { kind: 'move'; position: FlowerThreadPinPosition }
  )>;
  const [pinMutation, setPinMutation] = createSignal<ReadonlyMap<string, FlowerThreadPinMetadata>>(new Map());
  const [pinCommands, setPinCommands] = createSignal<readonly ThreadPinCommand[]>([]);
  createEffect(() => {
    const pending = pinMutation();
    const summaries = threadCache().summaries;
    const retained = new Map([...pending].filter(([id, pin]) => {
      const summary = summaries.get(id);
      return summary && summary.settings_revision < pin.settings_revision;
    }));
    if (retained.size !== pending.size) setPinMutation(retained);
  });
  let pinMutationGeneration = 0;
  onCleanup(() => { pinMutationGeneration += 1; });
  const projectThreadPins = (summaries: readonly FlowerThreadSnapshot[]) => {
    const acknowledged = pinMutation();
    const pending = pinCommands();
    const projected = new Map(summaries.filter(thread => !thread.parent_thread_id).map(thread => {
      const pin = acknowledged.get(thread.thread_id);
      return [thread.thread_id, pin && thread.settings_revision < pin.settings_revision
        ? { ...thread, pinned_at_ms: pin.pinned_at_ms, pin_rank: pin.pin_rank } : thread] as const;
    }));
    for (const command of pending) {
      const current = projected.get(command.threadID);
      if (!current) continue;
      if (command.kind === 'pin') {
        if ((Number(current.pinned_at_ms) > 0) === command.pinned && (!command.pinned || command.wasPinned)) continue;
        if (command.pinned) {
          const ordered = [...projected.values()].filter(thread => thread.thread_id !== command.threadID && Number(thread.pinned_at_ms) > 0).sort(comparePinnedFlowerThreads);
          ordered.forEach((thread, index) => projected.set(thread.thread_id, { ...thread, pin_rank: ordered.length - index + 1 }));
        }
        const rank = command.pinned ? 1 : 0;
        projected.set(command.threadID, { ...current, pinned_at_ms: command.pinned ? command.pinnedAt : 0, pin_rank: rank });
        continue;
      }
      const ordered = [...projected.values()].filter(thread => Number(thread.pinned_at_ms) > 0).sort(comparePinnedFlowerThreads);
      const source = ordered.findIndex(thread => thread.thread_id === command.threadID);
      if (source < 0 || !ordered.some(thread => thread.thread_id === command.position.anchor_thread_id)) continue;
      const [moved] = ordered.splice(source, 1);
      const anchor = ordered.findIndex(thread => thread.thread_id === command.position.anchor_thread_id);
      ordered.splice(anchor + (command.position.placement === 'after' ? 1 : 0), 0, moved);
      ordered.forEach((thread, index) => projected.set(thread.thread_id, { ...thread, pin_rank: ordered.length - index }));
    }
    return [...projected.values()];
  };
  const [renameTarget, setRenameTarget] = createSignal<Readonly<{ threadID: string; placement: 'dialog' | 'header' }> | null>(null);
  const renameThreadID = () => renameTarget()?.threadID ?? '';
  const headerTitleEditing = () => renameTarget()?.placement === 'header' && renameThreadID() === selectedThreadID();
  const [renameDraft, setRenameDraft] = createSignal('');
  const [renameError, setRenameError] = createSignal('');
  const [renameSaving, setRenameSaving] = createSignal(false);
  const [deleteTarget, setDeleteTarget] = createSignal<Readonly<{ item: FlowerThreadListItem; restore?: HTMLElement }> | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = createSignal(false);
  const [deleteReview, setDeleteReview] = createSignal<Awaited<ReturnType<NonNullable<FlowerSurfaceAdapter['prepareThreadDeletion']>>>>();
  const [deleteReady,setDeleteReady] = createSignal(false);
  const [deleteError, setDeleteError] = createSignal('');
  const [subagentTailReveal, setSubagentTailReveal] = createSignal('');
  const subagentTailPreparing = () => Boolean(subagentTailReveal() && subagentTailReveal() === activeSubagentID());
  const [selectedThreadTailReveal, setSelectedThreadTailReveal] = createSignal<SelectedThreadTailReveal | null>(null);
  // Receipt provenance belongs to the two visible presentations, not durable
  // history. A restore revision survives batched baseline/live handoffs.
  const [selectedTimelineReceipt, setSelectedTimelineReceipt] = createSignal({ live: false, restoration: 0 });
  const [subagentTimelineReceipt, setSubagentTimelineReceipt] = createSignal({ live: false, restoration: 0 });
  const recordTimelineReceipt = (threadID: string, live: boolean) => {
    const record = (set: typeof setSelectedTimelineReceipt) => set(previous => live
      ? previous.live ? previous : { ...previous, live: true }
      : { live: false, restoration: previous.restoration + 1 });
    if (threadID === selectedThreadID()) record(setSelectedTimelineReceipt);
    if (threadID === activeSubagentID()) record(setSubagentTimelineReceipt);
  };
  const [threadSwitcherOpen, setThreadSwitcherOpen] = createSignal(false);
  const [threadSwitcherQuery, setThreadSwitcherQuery] = createSignal('');
  const [presentedSelection, setPresentedSelection] = createSignal<Readonly<{ threadID: string; sequence: number; contentRevision: number }> | null>(null);
  const [documentVisible, setDocumentVisible] = createSignal(
    typeof document === 'undefined' || document.visibilityState !== 'hidden',
  );
  const [openActivityRuns, setOpenActivityRuns] = createSignal<Record<string, boolean>>({});
  const [activityClockNow, setActivityClockNow] = createSignal(Date.now());
  const [approvalQueueAnnouncement, setApprovalQueueAnnouncement] = createSignal('');
  const [approvalErrors, setApprovalErrors] = createSignal<Readonly<Record<string, string>>>({});
  const decisionSubmissionIDs = new Set<string>();
  const [acceptedInputPrompts, setAcceptedInputPrompts] = createSignal<ReadonlyMap<string, string>>(new Map());
  const [decisionSubmissionRevision, setDecisionSubmissionRevision] = createSignal(0);
  const [copiedMessageAction, setCopiedMessageAction] = createSignal('');
  const [copiedApprovalAction, setCopiedApprovalAction] = createSignal('');
  const [transcriptLayoutRevision, setTranscriptLayoutRevision] = createSignal(0);
  const [subagentDropdownOpen, setSubagentDropdownOpen] = createSignal(false);
  const [settledSubagentsExpanded, setSettledSubagentsExpanded] = createSignal(false);
  const [permissionMenuOpen, setPermissionMenuOpen] = createSignal(false);
  const [permissionMenuActiveIndex, setPermissionMenuActiveIndex] = createSignal(0);
  const [pendingPermissionPatch, setPendingPermissionPatch] = createSignal<PendingPermissionPatch | null>(null);
  const [pendingModelPatch, setPendingModelPatch] = createSignal<PendingModelPatch | null>(null);
  const [pendingReasoningThreadIDs, setPendingReasoningThreadIDs] = createSignal<ReadonlySet<string>>(new Set());
  const [activeSubagentDetail, setActiveSubagentDetail] = createSignal<ActiveSubagentDetail | null>(null);
  const [attentionNavigation, setAttentionNavigation] = createSignal<{parentThreadID: string; childThreadID: string} | null>(null);
  const handleChildAttention = (parentThreadID: string, childThreadID: string) => {
    setAttentionNavigation({ parentThreadID, childThreadID });
    selectThread(childThreadID);
  };
  const subagentDetailOpen = createMemo(() => activeSubagentDetail() !== null);
  const activeSubagentID = createMemo(() => activeSubagentDetail()?.childThreadID ?? '');
  const retainedAttentionChildID = createMemo(() => attentionNavigation()?.childThreadID === selectedThreadID() ? selectedThreadID() : '');
  createComputed(on([activeSubagentID, retainedAttentionChildID, () => props.embeddedConversation ? selectedThreadID() : ''], (ids) => {
    setThreadCache(cache => cache.retainDetails(ids));
  }));
  const subagentDetailSummary = () => activeSubagentDetail()?.summary ?? null;
  const subagentDetailLoading = () => {
    const active = activeSubagentDetail();
    return Boolean(active && active.requestStatus !== 'idle');
  };
  const childHistoryLoading = createHistoryLoadingScope(() => activeSubagentDetail()?.requestStatus === 'history');
  const subagentDetailError = () => {
    const active = activeSubagentDetail();
    return active?.error || (active?.requestStatus === 'idle' && !threadCache().views.has(active.childThreadID) ? copy().chat.threadSyncFailed : '');
  };
  let subagentDetailGeneration = 0;
  type SubagentInputAction = FlowerSubagentInputOperation['action'];
  type SubagentInputCommand = Readonly<{ busy: boolean; error: string; action: SubagentInputAction; requestID: string; fingerprint?: string }>;
  const [subagentInputCommands, setSubagentInputCommands] = createSignal<Readonly<Record<string, SubagentInputCommand>>>({});
  const subagentInputKey = (itemID: string) => JSON.stringify([activeSubagentDetail()?.parentThreadID, activeSubagentID(), itemID]);
  const subagentInputCommand = (itemID: string) => subagentInputCommands()[subagentInputKey(itemID)];

  let threadLoadSequence = 0;
  let threadsRefreshSequence = 0;
  let threadsReadController: AbortController | undefined;
  let flowerLiveReadyCount = 0;
  let independentListRead = false;
  const cancelIndependentList = () => {
    if (!independentListRead) return;
    independentListRead = false;
    threadsReadController?.abort();
    threadsReadController = undefined;
    threadsRefreshRequest = null;
    threadsRefreshSequence++;
    setThreadsRefreshing(false);
  };
  let independentSelection: { threadID: string; signal: AbortSignal; target: string; settled: boolean; result: Promise<FlowerThreadSnapshot | null> } | undefined;
  const flowerBaseline = createFlowerThreadBaseline();
  let navigationReadController = new AbortController();
  let selectionWindowRead: { tid: string; sequence: number; epoch: number; revision: number; result: ReturnType<typeof readHistory> } | undefined;
  const releaseNavigationReads = () => {
    independentSelection = undefined;
    selectionWindowRead = undefined;
    interruptLatestReading = undefined;
    navigationReadController.abort();
    for (const controller of preparingBodyReads.values()) controller.abort();
    preparingBodyReads.clear();
    navigationReadController = new AbortController();
  };
  let startedFocusThreadRequestID = '';
  let startedFocusComposerRequest = 0;
  let composerRef: HTMLTextAreaElement | HTMLInputElement | undefined;
  let companionActionRef: HTMLButtonElement | undefined;
  let companionReadinessRef: HTMLButtonElement | undefined;
  let companionSummaryRef: HTMLButtonElement | undefined;
  let surfaceRef: HTMLElement | undefined;
  let mobileThreadsTrigger: HTMLButtonElement | undefined;

  let composerSurfaceRef: HTMLDivElement | undefined;
  let restoringCompanionFocus = false;
  let companionActivationToken = 0;
  let composerReferenceMenuRef: HTMLDivElement | undefined;
  let composerAutosizeController: FlowerComposerAutosizeController | undefined;
  const composerReferenceRemoveButtons = new Map<string, HTMLButtonElement>();
  let attachmentPickerRef: HTMLInputElement | undefined;
  let attachmentPickerButtonRef: HTMLButtonElement | undefined;
  let attachmentReselectTarget: Readonly<{ sessionKey: string; localID: string }> | null = null;
  let attachmentPickerSessionKey = '';
  let attachmentPickerLifetime: number | undefined;
  let surfaceDisposed = false;
  const [composerFocused, setComposerFocused] = createSignal(false);
  const [composerHistoryBrowsing, setComposerHistoryBrowsing] = createSignal(false);
  const [composerHistoryAnnouncement, setComposerHistoryAnnouncement] = createSignal('');
  let composerApprovalCardRef: HTMLElement | undefined;
  let previousComposerApprovalAnnouncementKey = '';
  const [modelMenuOpen, setModelMenuOpen] = createSignal(false);
  const [restoreModelMenuFocus, setRestoreModelMenuFocus] = createSignal<false | 'trigger' | 'composer'>(false);
  const [modelQuery, setModelQuery] = createSignal('');
  let modelSearchRef: HTMLInputElement | undefined;
  const [modelTrigger, setModelTrigger] = createSignal<HTMLButtonElement>();
  let modelMenuRef: HTMLDivElement | undefined;
  const [permissionTrigger, setPermissionTrigger] = createSignal<HTMLButtonElement>();
  let permissionMenuRef: HTMLDivElement | undefined;
  let reasoningMenuRef: HTMLDivElement | undefined;
  let composerControlsViewportRef: HTMLDivElement | undefined;
  let composerControlsMeasureRef: HTMLDivElement | undefined;
  const [composerMoreTrigger, setComposerMoreTrigger] = createSignal<HTMLButtonElement>();
  let composerMorePanelRef: HTMLDivElement | undefined;
  const modelMenuPresence = createFloatingPresence({ open: modelMenuOpen, element: () => modelMenuRef });
  const permissionMenuPresence = createFloatingPresence({ open: permissionMenuOpen, element: () => permissionMenuRef });
  const composerMorePresence = createFloatingPresence({ open: composerMoreOpen, element: () => composerMorePanelRef });
  let subagentTriggerRef: HTMLElement | undefined;
  let subagentDetailOpener: HTMLElement | undefined;
  let subagentDropdownRef: HTMLDivElement | undefined;
  // Floe retains the anchored panel through both enter and exit transitions.
  const subagentDropdownPresence = createFloatingPresence({ open: subagentDropdownOpen, element: () => subagentDropdownRef });
  let renameInputRef: HTMLInputElement | undefined;
  let renameRestoreRef: HTMLElement | undefined;
  let headerRenameTriggerRef: HTMLButtonElement | undefined;
  const headerTitleID = createUniqueId();
  let threadSwitcherTriggerRef: HTMLButtonElement | undefined;
  let threadSwitcherRef: HTMLDivElement | undefined;
  let threadSwitcherPanelRef: HTMLDivElement | undefined;
  const threadSwitcherPresence = createFloatingPresence({ open: threadSwitcherOpen, element: () => threadSwitcherPanelRef });
  const preparingBodyReads = new Map<string, AbortController>();
  const subagentPreparingBodyReads = new Map<string, AbortController>();
  let cancelSelectionCommit: (() => void) | undefined;
  const composerReferenceIndex = props.adapter.listWorkingDirectoryEntries
    ? createFlowerComposerReferenceIndex({
      listDirectory: (path) => props.adapter.listWorkingDirectoryEntries!({ path, showHidden: false }),
      listWorkingFiles: (root) => listComposerWorkingFiles(root),
      onStateChange: setComposerReferenceSearchState,
    })
    : null;
  onCleanup(() => composerReferenceIndex?.dispose());
  let deferredThreadSelectionToken = 0;
  let nextThreadSelectionTransactionID = 1;
  let threadSelectionTransaction: Readonly<{
    id: number;
    value: string;
    startedAt: number;
  }> | null = null;
  let threadSelectionContentFrame = 0;
  let threadSelectionContentTimer: number | undefined;
  let composerFocusToken = 0;
  type ComposerFocusRequest = Readonly<{
    token: number;
    owner: Element | null;
    identity: string;
    restoreCompanion: boolean;
  }>;
  const [composerFocusRequest, setComposerFocusRequest] = createSignal<ComposerFocusRequest | null>(null);
  type BottomActionFocusHandoff = Readonly<{
    threadID: string;
    owner: Element | null;
    approvalActionID: string;
    owned: boolean;
  }>;
  const [pendingStopFocusHandoff, setPendingStopFocusHandoff] = createSignal<BottomActionFocusHandoff | null>(null);
  const captureBottomActionFocus = (threadID: string, requestedApprovalActionID = ''): BottomActionFocusHandoff => {
    const owner = typeof document === 'undefined' ? null : deepActiveElement(document);
    const surface = owner instanceof HTMLElement && composerSurfaceRef?.contains(owner)
      ? composerSurfaceRef
      : null;
    const approvalActionID = surface && owner instanceof HTMLElement
      ? trimString(owner.closest<HTMLElement>('[data-flower-approval-action-id]')?.dataset.flowerApprovalActionId) || requestedApprovalActionID
      : '';
    return {
      threadID,
      owner,
      approvalActionID,
      owned: Boolean(surface && owner && surface.contains(owner)),
    };
  };
  const bottomActionFocusStillOwned = (handoff: BottomActionFocusHandoff): boolean => {
    if (!handoff.owned || typeof document === 'undefined') return false;
    if (!surfaceEngaged() || companionCollapsed() || surfaceRef?.closest('[inert]')) return false;
    const active = deepActiveElement(document);
    return active == null
      || active === document.body
      || active === handoff.owner;
  };
  const scheduleBottomActionFocus = (handoff: BottomActionFocusHandoff) => {
    if (!handoff.owned) return;
    queueMicrotask(async () => {
      if (bottomActionMode() === 'input_request') await FlowerInputChoices.preload();
      let attempts = 0;
      const focusNextAction = () => {
        if (!selectedThreadDetailMatches(handoff.threadID) || !bottomActionFocusStillOwned(handoff)) return;
        if (handoff.approvalActionID && handoff.owner?.isConnected && bottomActionMode() === 'approval') return;
        const target = handoff.approvalActionID && bottomActionMode() === 'approval'
          ? composerSurfaceRef?.querySelector<HTMLElement>('[data-flower-composer-approval]') ?? composerApprovalCardRef
          : bottomActionEditTarget();
        if (target?.isConnected && !target.closest('[inert]') && !target.matches(':disabled')) {
          target.focus({ preventScroll: true });
          if (deepActiveElement(document) === target) return;
        }
        if (bottomActionMode() === 'chat' && attempts++ < 3) requestTranscriptAnimationFrame(focusNextAction);
      };
      requestTranscriptAnimationFrame(focusNextAction);
    });
  };
  let threadsRefreshRequest: Promise<boolean> | null = null;
  const retiredThreadIDs = new Set<string>();
  let copiedMessageResetTimer: number | undefined;
  let copiedApprovalResetTimer: number | undefined;
  let activityClockTimer: number | undefined;
  let composerReferenceMenuPositionFrame = 0;
  let composerSelectionFrame = 0;
  let presentedSelectionFrame = 0;
  let presentedSelectionTimer: number | undefined;

  const reducedMotionPreferred = createFlowerMotionPreference();

  onMount(() => {
    activityClockTimer = window.setInterval(() => setActivityClockNow(Date.now()), 1000);
    const handleVisibilityChange = () => setDocumentVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', handleVisibilityChange);
    onCleanup(() => document.removeEventListener('visibilitychange', handleVisibilityChange));
  });

  onCleanup(() => {
    if (activityClockTimer !== undefined) {
      window.clearInterval(activityClockTimer);
      activityClockTimer = undefined;
    }
  });

  const requestTranscriptAnimationFrame = (callback: FrameRequestCallback): number => {
    if (typeof window.requestAnimationFrame === 'function') {
      return window.requestAnimationFrame(callback);
    }
    return window.setTimeout(() => callback(typeof performance !== 'undefined' ? performance.now() : Date.now()), 16);
  };

  const emitThreadSelectionEvent = (
    transaction: NonNullable<typeof threadSelectionTransaction>,
    phase: UIFirstSelectionEvent<string, { source: 'thread-list' }>['phase'],
  ) => {
    const timestamp = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
    props.onThreadSelectionEvent?.({
      phase,
      value: transaction.value,
      metadata: { source: 'thread-list' },
      transactionId: transaction.id,
      startedAt: transaction.startedAt,
      timestamp,
      elapsedMs: Math.max(0, timestamp - transaction.startedAt),
    });
  };

  const clearThreadSelectionContentSchedule = () => {
    if (threadSelectionContentFrame) {
      cancelTranscriptAnimationFrame(threadSelectionContentFrame);
      threadSelectionContentFrame = 0;
    }
    if (threadSelectionContentTimer !== undefined) {
      window.clearTimeout(threadSelectionContentTimer);
      threadSelectionContentTimer = undefined;
    }
  };

  const cancelThreadSelectionTransaction = () => {
    clearThreadSelectionContentSchedule();
    const transaction = threadSelectionTransaction;
    threadSelectionTransaction = null;
    if (transaction) emitThreadSelectionEvent(transaction, 'cancelled');
  };

  const scheduleThreadSelectionContentPresented = (threadID: string) => {
    const transaction = threadSelectionTransaction;
    if (!transaction || transaction.value !== trimString(threadID)) return;
    clearThreadSelectionContentSchedule();
    threadSelectionContentFrame = requestTranscriptAnimationFrame(() => {
      threadSelectionContentFrame = 0;
      threadSelectionContentTimer = window.setTimeout(() => {
        threadSelectionContentTimer = undefined;
        if (threadSelectionTransaction !== transaction || selectedThreadTailReveal()) return;
		if (!threadCache().views.has(transaction.value)) return;
        emitThreadSelectionEvent(transaction, 'content_presented');
        threadSelectionTransaction = null;
      }, 0);
    });
  };

  const cancelTranscriptAnimationFrame = (handle: number) => {
    if (typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(handle);
      return;
    }
    window.clearTimeout(handle);
  };
  const cancelPresentedSelectionSchedule = () => {
    if (presentedSelectionFrame) {
      cancelTranscriptAnimationFrame(presentedSelectionFrame);
      presentedSelectionFrame = 0;
    }
    if (presentedSelectionTimer !== undefined) {
      window.clearTimeout(presentedSelectionTimer);
      presentedSelectionTimer = undefined;
    }
  };
  const readPresentationVisible = () => foregroundEngagementRequested() && sidePanel() === 'chat'
    && !companionCollapsed() && !settingsDialogPresent() && !settingsHost?.present();
  const schedulePresentedSelection = (threadID: string, sequence: number, contentRevision = selectedContentRevision()) => {
    const tid = trimString(threadID);
    cancelPresentedSelectionSchedule();
    setPresentedSelection(null);
    if (!tid || !readPresentationVisible()) return;
    presentedSelectionFrame = requestTranscriptAnimationFrame(() => {
      presentedSelectionFrame = 0;
      presentedSelectionTimer = window.setTimeout(() => {
        presentedSelectionTimer = undefined;
        if (!readPresentationVisible()) return;
        if (sequence !== threadLoadSequence || selectedThreadID() !== tid || !threadCache().views.has(tid)) return;
        if (threadLoadError() || threadDetailLoadingIDs().has(tid) || pendingThreadSelection() || selectedThreadTailReveal()) return;
        if (selectedContentRevision() !== contentRevision) return;
        setPresentedSelection({ threadID: tid, sequence, contentRevision });
      }, 0);
    });
  };
  const cancelDeferredThreadSelection = () => {
    setPendingThreadSelection('');
    deferredThreadSelectionToken += 1;
    cancelSelectionCommit?.();
    cancelSelectionCommit = undefined;
  };
  const turnDisclosureChoices = createFlowerTurnDisclosureStore();
  const [expandedDetails, setExpandedDetails] = createStore<Record<string, boolean>>({});
  const detailDisclosureKey = (threadID: string, kind: string, id: string) =>
    JSON.stringify([props.adapter.runtime.runtime_id, threadID, kind, id]);
  let transcriptGutter: number | undefined;
  let pendingTranscriptGutter: number | undefined;
  const transcriptScroll = createFlowerScrollTailController({
    smoothContentGrowth: true,
    liveContentGrowing: () => selectedThreadLiveStatus() === 'running',
    preparing: () => selectedThreadTailPreparing(),
    canFollowLatest: () => !mainReading.current()?.document.hasMore(readingRoot, 'after')
      && (selectedThreadHasContent() || selectedThreadHasLiveProgress() || visibleTransportOutbox().length > 0 || composerPreviews().length > 0),
    onUserInteraction: () => {
      interruptLatestReading?.();
      if (selectedThreadTailPreparing()) cancelSelectedThreadTailReveal();
    },
    canReadBefore: () => mainReading.current()?.document.hasMore(readingRoot, 'before') === true,
    onViewportResize: viewport => {
      // Reuse the viewport's resize delivery; streamed rows never measure or
      // rewrite the horizontal layout of the status/composer column.
      // Cached Activity pages have no box while hidden. That is not a change
      // to scrollbar allocation; retain the last visible measurement.
      if (viewport.getClientRects().length === 0) return;
      const gutter = viewport.offsetWidth - viewport.clientWidth;
      if (gutter === transcriptGutter) return;
      transcriptGutter = gutter;
      pendingTranscriptGutter = gutter;
    },
    onLayout: () => {
      // Publish outside ResizeObserver delivery through the existing frame.
      if (surfaceRef && pendingTranscriptGutter !== undefined) {
        surfaceRef.style.setProperty('--flower-transcript-gutter', pendingTranscriptGutter + 'px');
        pendingTranscriptGutter = undefined;
      }
      const pending = selectedThreadTailReveal();
      if (pending) settleSelectedThreadTailReveal(pending.threadID, pending.sequence);
    },
    reducedMotionPreferred,
    requestAnimationFrame: requestTranscriptAnimationFrame,
    cancelAnimationFrame: cancelTranscriptAnimationFrame,
  });
  const subagentDetailScroll = createFlowerScrollTailController({
    smoothContentGrowth: true,
    liveContentGrowing: () => subagentDetailActiveStatus() === 'running',
    preparing: () => subagentTailPreparing(),
    canFollowLatest: () => !childReading.current()?.document.hasMore(readingRoot, 'after'),
    onUserInteraction: () => cancelSubagentTailReveal(),
    canReadBefore: () => childReading.current()?.document.hasMore(readingRoot, 'before') === true,
    onLayout: () => settleSubagentTailReveal(),
    reducedMotionPreferred,
    requestAnimationFrame: requestTranscriptAnimationFrame,
    cancelAnimationFrame: cancelTranscriptAnimationFrame,
  });
  const resetSubagentDetailScroll = (retainViewport = false) => {
    cancelSubagentTailReveal();
    const viewport = retainViewport ? subagentDetailScroll.viewport() : undefined;
    subagentDetailScroll.dispose();
    subagentDetailScroll.bind(viewport?.isConnected ? viewport : undefined);
    subagentDetailScroll.startFollowing();
  };
  const readingAuthorized = createMemo(() => ![401, 403, 423].includes(Number((liveSyncState().error as { status?: number } | undefined)?.status)));
  const readingTransport = () => readingAuthorized() ? props.adapter.reading : undefined;
  createEffect(on(() => [selectedThreadID(), props.adapter.runtime.runtime_id, props.adapter.reading, readingAuthorized()] as const, () => {
    for (const key of Object.keys(inputPreviews)) setInputPreview(key, undefined);
  }));
  createEffect(on(() => [selectedThreadID(), readingTransport(), props.adapter.runtime.runtime_id] as const, ([threadID, transport, runtimeID], previous) => {
    for (const [key, entry] of Object.entries(admittedPreviews)) {
      if (!transport || transport !== previous?.[1] || runtimeID !== previous?.[2] || entry?.threadId !== threadID) setAdmittedPreview(key, undefined);
    }
  }));
  const activeReadingExecution = (threadID: string) => {
    const current = threadCache().views.get(threadID)?.thread;
    return current?.active_run_id && current.active_run_id === current.current_execution?.run_id ? current.current_execution : undefined;
  };
  const mainReading = createFlowerReadingSession(selectedThreadID, readingTransport, transcriptScroll, () => props.adapter.runtime.runtime_id, activeReadingExecution);
  const selectedContentRevision = createMemo(() => {
    mainReading.revision();
    const view = threadCache().views.get(selectedThreadID());
    return view ? Math.max(view.contentRevision ?? 0, mainReading.current()?.document.loadedTailRevision() ?? 0) : 0;
  });
  createEffect(on(
    () => [selectedThreadID(), selectedContentRevision(), threadLoadError(), readPresentationVisible(),
      threadDetailLoadingIDs().has(selectedThreadID()), pendingThreadSelection(), selectedThreadTailReveal()] as const,
    ([threadID, contentRevision, error, engaged, loading, pending, preparing]) => {
      cancelPresentedSelectionSchedule();
      setPresentedSelection(null);
      if (engaged && threadID && contentRevision && !error && !loading && !pending && !preparing) {
        schedulePresentedSelection(threadID, threadLoadSequence, contentRevision);
      }
    },
  ));
  const childReading = createFlowerReadingSession(activeSubagentID, readingTransport, subagentDetailScroll, () => props.adapter.runtime.runtime_id, activeReadingExecution);
  const observeReading = (child: boolean, id: string, leaf: string | undefined, live: boolean) => (child ? childReading : mainReading).observe(id, leaf, live);
  const closeSubagentOverlays = () => {
    subagentDetailOpener = undefined;
    childReading.remember();
    setSubagentDropdownOpen(false);
    childObservationRecovery.reset();
    subagentDetailGeneration += 1;
    const childID = activeSubagentDetail()?.childThreadID;
    subagentReadingRevision++;
    subagentAcceptedReadingRevision = 0; subagentPendingEnvelopes.clear();
    if (childID) releaseHistoryInterest(childID, subagentReadingRevision, true);
    subagentReadingInput = {};
    subagentDetailReadController?.abort();
    setActiveSubagentDetail(null);
    setSubagentInputCommands({});
    resetSubagentDetailScroll();
  };
  const selectedThreadTailPreparing = createMemo(() => {
    const pending = selectedThreadTailReveal();
    return Boolean(pending && pending.threadID === selectedThreadID());
  });
  const selectedThreadTailRevealIsCurrent = (threadID: string, sequence: number): boolean => {
    const pending = selectedThreadTailReveal();
    return Boolean(
      !surfaceDisposed && pending
      && pending.threadID === threadID
      && pending.sequence === sequence
      && sequence === threadLoadSequence
      && selectedThreadID() === threadID,
    );
  };
  const releasePreparingBodyReads = () => {
    for (const [itemID, controller] of preparingBodyReads) {
      // A failed read keeps its local Retry state until navigation cancels it.
      const pending = selectedThreadTailReveal();
      if (!pending || historyBodies.state(historyBodyKey(pending.threadID, itemID)) !== 'failed') controller.abort();
    }
    preparingBodyReads.clear();
  };
  const settleSelectedThreadTailReveal = (threadID: string, sequence: number) => {
    if (!selectedThreadTailRevealIsCurrent(threadID, sequence)) return;
    if (threadLoadError()) { cancelSelectedThreadTailReveal(); return; }
    if (!selectedThread() || !selectedThreadTailReveal()?.baselineReady) return;
    if (mainReading.failure()) { cancelSelectedThreadTailReveal(); return; }
    if (props.adapter.reading && !mainReading.current()?.prepared) return;
    const edit = messageEdits().get(threadID);
    if (edit) {
      const viewport = transcriptScroll.viewport();
      const editor = viewport?.querySelector<HTMLElement>(`[data-flower-message-editing="${CSS.escape(edit.target.item_id)}"]`);
      if (!editor || !viewport?.clientHeight || !transcriptScroll.prepareDestination()) return;
      // The complete draft is already loaded. Reveal its source instead of the latest reply.
      releasePreparingBodyReads();
      setSelectedThreadTailReveal(null);
      transcriptScroll.stopFollowing();
      transcriptScroll.restoreReadingAnchor(editor, viewport.getBoundingClientRect().top + 16);
      scheduleThreadSelectionContentPresented(threadID);
      return;
    }
    if (!mainReading.restorePosition() && !prepareTranscriptDestination(threadID, transcriptScroll)) return;
    releasePreparingBodyReads();
    setSelectedThreadTailReveal(null);
    scheduleThreadSelectionContentPresented(threadID);
  };
  // Root and child first reveal use the same destination/body checks. The
  // existing scroll owner positions hidden content before it becomes interactive.
  const prepareTranscriptDestination = (threadID: string, scroll: FlowerScrollTailController): boolean => {
    const viewport = scroll.viewport();
    if (!viewport?.isConnected || viewport.clientHeight <= 0) return false;
    if (!scroll.prepareDestination()) return false;
    scroll.scrollToBottom({ smooth: false });
    const bounds = viewport.getBoundingClientRect();
    for (const element of viewport.querySelectorAll<HTMLElement>('[data-flower-history-body-pending]')) {
      const rect = element.getBoundingClientRect();
      if (rect.height <= 0 || rect.bottom <= bounds.top || rect.top >= bounds.bottom) continue;
      const id = element.closest<HTMLElement>('[data-flower-message-id]')?.dataset.flowerMessageId;
      if (id && historyBodies.state(historyBodyKey(threadID, id)) !== 'failed') return false;
    }
    return true;
  };
  const cancelSubagentTailReveal = () => {
    for (const [id, controller] of subagentPreparingBodyReads) {
      if (historyBodies.state(historyBodyKey(subagentTailReveal(), id)) !== 'failed') controller.abort();
    }
    subagentPreparingBodyReads.clear();
    setSubagentTailReveal('');
  };
  const settleSubagentTailReveal = () => {
    if (!subagentTailPreparing()) return;
    if (subagentDetailError()) { cancelSubagentTailReveal(); return; }
    if (childReading.failure()) { cancelSubagentTailReveal(); return; }
    if (!subagentDetailThread() || subagentDetailLoading() || (props.adapter.reading && !childReading.current()?.prepared)) return;
    if (childReading.restorePosition() || prepareTranscriptDestination(activeSubagentID(), subagentDetailScroll)) {
      cancelSubagentTailReveal();
    }
  };
  onCleanup(() => { for (const controller of subagentPreparingBodyReads.values()) controller.abort(); });
  const scheduleSelectedThreadTailReveal = (threadID: string, sequence: number) => {
    if (selectedThreadTailRevealIsCurrent(threadID, sequence)) transcriptScroll.measureAfterLayout();
  };
  const beginSelectedThreadTailReveal = (threadID: string, sequence: number, baselineReady = true) => {
    releasePreparingBodyReads();
    setSelectedThreadTailReveal({ threadID, sequence, baselineReady });
  };
  const acceptSelectedThreadBaseline = (threadID: string) => {
    const pending = selectedThreadTailReveal();
    if (!pending || pending.baselineReady || !selectedThreadTailRevealIsCurrent(threadID, pending.sequence)) return;
    setSelectedThreadTailReveal({ ...pending, baselineReady: true });
    transcriptScroll.measureAfterLayout();
  };
  const cancelSelectedThreadTailReveal = () => {
    releasePreparingBodyReads();
    const pending = selectedThreadTailReveal();
    setSelectedThreadTailReveal(null);
    if (pending && selectedThreadID() === pending.threadID) scheduleThreadSelectionContentPresented(pending.threadID);
  };

	const selectedThreadSummary = createMemo(() => {
		const threadID = trimString(selectedThreadID());
		return threadID ? threadCache().summaries.get(threadID) : undefined;
	});
  props.registerContextReader?.(() => ({ thread_id: selectedThreadID(), title: selectedThreadSummary()?.title, working_directory: selectedThreadSummary()?.working_dir }));
  createEffect(() => {
    const completed = props.onSelectedTurnCompleted;
    if (!completed) return;
    const thread = selectedThread(), turn = thread?.turns?.at(-1);
    if (thread && turn?.outcome === 'completed') completed(thread.thread_id, turn.turn_id);
  });
  const selectedThreadSettings = createMemo(() => {
    const detail = selectedThread();
    const summary = selectedThreadSummary();
    return summary && (!detail || threadSettingsRevision(summary) > threadSettingsRevision(detail))
      ? summary
      : detail;
  });
  const hasReadingTail = (window: FlowerHistoryWindow, input: FlowerHistoryRequest) => Boolean(window.leaf_id && !window.has_after && !input.anchor_id && !input.item_ids);
	const needsThreadDetail = (threadID: string, cache = threadCache()) => {
		const view = cache.views.get(threadID);
		const window = view?.thread.history_window;
		const observedTail = Boolean(window && cache.selectedId === threadID && historyReadingThreadID === threadID
			&& computerObserverID() && liveSyncState().status === 'ready' && historyObserverEpoch === liveTransport.connectionEpoch()
			&& historyAcceptedReadingRevision > 0 && historyAcceptedReadingRevision === historyReadingRevision && hasReadingTail(window, historyReadingInput));
		return threadSummaryNeedsDetail(cache.summaries.get(threadID), view?.thread, view?.contentRevision, observedTail);
	};
	const selectedThreadSummaryNeedsDetail = createMemo(() => (
		needsThreadDetail(selectedThreadID())
      || (Boolean(computerObserverID()) && !threadCache().hasCurrentDetail(selectedThreadID()))
	));
	const selectedThreadTerminalSyncing = createMemo(() => {
		const summary = selectedThreadSummary();
		const detail = selectedThread();
		return Boolean(
			summary
			&& detail
			&& selectedThreadSummaryNeedsDetail()
			&& FLOWER_TERMINAL_THREAD_STATUSES.has(summary.status)
			&& FLOWER_ACTIVE_THREAD_STATUSES.has(detail.status)
		);
	});
	const selectedThreadTitle = createMemo(() => {
		const threadID = trimString(selectedThreadID());
		if (!threadID) return copy().chat.titleFallback;
		return canonicalFlowerThreadSnapshotTitle(threadCache().summaries.get(threadID))
			|| canonicalFlowerThreadSnapshotTitle(threadCache().views.get(threadID)?.thread)
      || flowerThreadDisplayTitle({ thread_id: threadID, title: '', title_status: 'unset' }, copy().threadList.untitled);
	});
  const companionCollapsedEmptySelection = createMemo(() => (
    companionCollapsed() && !trimString(selectedThreadID())
  ));
  const selectedCanonicalQueuedTurns = createMemo<readonly FlowerQueuedTurn[]>(() => {
    const thread = selectedThread();
    return thread && trimString(thread.thread_id) === trimString(selectedThreadID())
      ? thread.queued_turns ?? []
      : [];
  });
  const selectedQueuedTurns = createMemo<readonly FlowerQueuedTurn[]>(() => {
    const canonical = selectedCanonicalQueuedTurns();
    const reorder = queuedTurnReorder();
    if (!reorder || reorder.threadID !== selectedThreadID()) return canonical;
    const canonicalIDs = canonical.map((turn) => trimString(turn.queue_id));
    if (!sameQueuedTurnIDs(canonicalIDs, reorder.orderedQueueIDs)) return canonical;
    const byID = new Map(canonical.map((turn) => [trimString(turn.queue_id), turn] as const));
    return reorder.orderedQueueIDs.map((queueID) => byID.get(queueID)).filter((turn): turn is FlowerQueuedTurn => Boolean(turn));
  });
  createEffect(() => {
    const reorder = queuedTurnReorder();
    if (!reorder) return;
    const canonicalIDs = selectedCanonicalQueuedTurns().map((turn) => trimString(turn.queue_id));
    if (reorder.threadID !== selectedThreadID() || !sameQueuedTurnIDs(canonicalIDs, reorder.originalQueueIDs)) {
      setQueuedTurnReorder(null);
    }
  });
  const selectedThreadLiveStatus = createFlowerValueSubscription(() => (
    selectedThreadTerminalSyncing()
      ? selectedThreadSummary()?.status ?? 'idle'
      : selectedThread()?.status ?? 'idle'
  ));
  const surfaceReadOnly = createMemo(() => props.adapter.canMutate === false);
  const selectedThreadReadOnlyReason = createMemo(() => {
    const reason = trimString(selectedThread()?.read_only_reason);
    return reason === 'workspace_history_only' ? copy().chat.threadReference.readOnly : reason;
  });
  const selectedThreadReadOnly = createMemo(() => Boolean(selectedThreadSummary()?.summary_unavailable) || surfaceReadOnly() || selectedThreadLiveStatus() === 'read_only' || Boolean(selectedThreadReadOnlyReason()));
  const selectedThreadReadOnlyDisplay = createMemo(() => (
    selectedThreadReadOnlyReason()
      || (selectedThreadSummary()?.summary_unavailable || selectedThreadLiveStatus() === 'read_only' ? copy().chat.threadReference.unavailable : subagentsCopy().readOnlyComposerLabel)
  ));
  const visibleInputRequest = (thread: FlowerThreadSnapshot | null | undefined): FlowerInputRequest | null => (
    thread?.status === 'waiting_user' && (!thread.input_request?.computer_assistance || computerUseEnabled()) ? thread.input_request ?? null : null
  );
  const selectedInputRequest = createMemo(() => {
    const thread = selectedThread();
    const request = visibleInputRequest(thread);
    return thread && request && acceptedInputPrompts().get(thread.thread_id) === request.prompt_id ? null : request;
  });
  const awaitingAcceptedInputView = () => acceptedInputPrompts().has(selectedThreadID());
  createEffect(() => {
    const views = threadCache().views;
    setAcceptedInputPrompts(prior => {
      const settled = [...prior].filter(([id, prompt]) => views.get(id)?.thread.input_request?.prompt_id !== prompt);
      if (!settled.length) return prior;
      const next = new Map(prior);
      for (const [id] of settled) next.delete(id);
      return next;
    });
  });
  const selectedThreadStopPending = createMemo(() => (
    stoppingThreadIDs().has(trimString(selectedThreadID())) || flowerThreadIsStopping(selectedThread())
  ));
  createEffect(() => {
    const cache = threadCache();
    for (const threadID of stoppingThreadIDs()) {
      const thread = cache.views.get(threadID)?.thread ?? cache.summaries.get(threadID);
      if (stopThreadTargets.get(threadID)?.subtree) continue;
      // Acceptance can arrive before its live observation. Keep request
      // feedback until the canonical view confirms Stop or a terminal race.
      if (thread && (thread.cancellation || !flowerThreadHasActiveTurnEvidence(thread))) {
        updateThreadIDMembership(setStoppingThreadIDs, threadID, false);
      }
    }
  });
  const selectedThreadStopLabel = createMemo(() => (
    selectedThreadStopPending() ? copy().chat.stopping : copy().chat.stop
  ));
  const selectedThreadHasActiveTurnEvidence = createMemo(() => {
    const threadID = trimString(selectedThreadID());
    if (!threadID) return false;
    return flowerThreadHasActiveTurnEvidence(selectedThread())
      || flowerThreadHasActiveTurnEvidence(selectedThreadSummary())
      || stoppingThreadIDs().has(threadID);
  });
  const selectedRootCanStop = createMemo(() => (
    !selectedThreadReadOnly()
    && Boolean(trimString(selectedThreadID()))
    && selectedThreadHasActiveTurnEvidence()
  ));
  const selectedThreadCanStop = createMemo(() => {
    const scope = selectedThread()?.stop_scope;
    return scope === undefined ? selectedRootCanStop() : !selectedThreadReadOnly() && (Boolean(scope.snapshot || scope.review) || selectedThreadStopPending());
  });

  // Quiescence of the selected root alone says nothing about a child. A
  // scoped observation can retire the frozen click but never retarget it.
  createEffect(() => {
    const cache = threadCache();
    for (const id of new Set([...stoppingThreadIDs(), ...unconfirmedStops()])) {
      const frozen = stopThreadTargets.get(id)?.subtree;
      const scope = cache.views.get(id)?.thread.stop_scope;
      if (!frozen || !scope || scope.review) continue;
      if (frozenStopStillApplies(frozen, scope)) continue;
      stopThreadTargets.delete(id);
      updateThreadIDMembership(setStoppingThreadIDs, id, false);
      updateThreadIDMembership(setUnconfirmedStops, id, false);
    }
  });
  createEffect(() => {
    const handoff = pendingStopFocusHandoff();
    if (!handoff) return;
    if (trimString(selectedThreadID()) !== handoff.threadID) {
      setPendingStopFocusHandoff(null);
      return;
    }
    if (selectedThreadHasActiveTurnEvidence()) return;
    setPendingStopFocusHandoff(null);
    scheduleBottomActionFocus(handoff);
  });
	const selectedThreadDetailPending = createMemo(() => {
		const threadID = trimString(selectedThreadID());
		return Boolean(threadID && !threadCache().views.has(threadID));
  });
  const selectedDecisionAvailable = createMemo(() => (
    !selectedThreadReadOnly() && !selectedThreadDetailPending() && !threadLoadError()
  ));
  const selectedThreadHasContent = createMemo(() => {
    mainReading.revision();
    if (mainReading.current()?.document.rows(readingRoot).length) return true;
    const thread = selectedThread();
    if (!thread) return false;
    return thread.messages.length > 0
      || (thread.parent_events ? thread.parent_events.events.length : 0) > 0
      || (thread.queued_turns?.length ?? 0) > 0
      || !!visibleInputRequest(thread)
      || (thread.approval_actions?.length ?? 0) > 0
      || trimString(thread.error?.message) !== '';
  });
  const approvalVisible = (action: FlowerApprovalAction) => computerUseEnabled() || !/^(computer_|browser_)/.test(action.tool_name);
  const selectedApprovalActions = createMemo(() => (
    selectedThread()?.approval_actions?.filter((action) => action.status === 'pending' && action.state === 'requested' && approvalVisible(action)) ?? []
  ));
  const selectedComposerApprovalActions = createMemo(() => flowerPendingApprovalActions(selectedThread()).filter(approvalVisible));
  const approvalActionIsDelegated = (action: FlowerApprovalAction): boolean => action.origin === 'delegated_subagent';
  const approvalActionIsPrimarySurface = (action: FlowerApprovalAction): boolean => (
    action.surface_role === 'primary_action'
    || !action.surface_role
  );
  const decisionSubmissionKey = (threadID: string, interactionID: string) => JSON.stringify([threadID, interactionID]);
  const decisionIsSubmitting = (threadID: string, interactionID: string): boolean => {
    decisionSubmissionRevision();
    return decisionSubmissionIDs.has(decisionSubmissionKey(threadID, interactionID));
  };
  const setDecisionSubmitting = (threadID: string, interactionID: string, submitting: boolean): boolean => {
    if (!threadID || !interactionID) return false;
    const key = decisionSubmissionKey(threadID, interactionID);
    if (submitting) {
      if (decisionSubmissionIDs.has(key)) return false;
      decisionSubmissionIDs.add(key);
    } else {
      decisionSubmissionIDs.delete(key);
    }
    setDecisionSubmissionRevision((revision) => revision + 1);
    return true;
  };
  const approvalActionIsSubmitting = (actionID: string): boolean => decisionIsSubmitting(selectedThreadID(), actionID);
  const inputRequestIsSubmitting = () => decisionIsSubmitting(selectedThreadID(), selectedInputRequest()?.prompt_id ?? '');
  const approvalActionCanDecide = (action: FlowerApprovalAction): boolean => (
    action.can_approve
    && Boolean(selectedThread()?.approval_actions?.some(candidate => candidate.action_id === action.action_id))
    && approvalActionIsPrimarySurface(action)
    && action.status === 'pending'
    && action.state === 'requested'
    && !approvalActionIsSubmitting(action.action_id)
    && selectedDecisionAvailable()
  );
  const selectedComposerApprovalAction = createMemo(() => flowerDisplayApprovalAction(selectedThread()));
  const selectedApprovalBatchActions = createMemo(() => {
    return selectedComposerApprovalActions().filter((action) => action.can_approve);
  });
  createEffect(() => {
    const keys = new Set(selectedComposerApprovalActions().map(action => decisionSubmissionKey(selectedThreadID(), action.action_id)));
    setApprovalErrors(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => keys.has(key))));
  });
  const clearApprovalError = (threadID: string, actionID: string) => setApprovalErrors(previous => {
    const next = { ...previous };
    delete next[decisionSubmissionKey(threadID, actionID)];
    return next;
  });
  const selectedComposerApprovalDisplayAction = selectedComposerApprovalAction;
  createEffect(() => {
    const actionID = trimString(selectedComposerApprovalDisplayAction()?.action_id);
    const actionCount = selectedComposerApprovalActions().length;
    const key = JSON.stringify([selectedThreadID(), actionID, actionCount]);
    if (actionCount > 0 && key !== previousComposerApprovalAnnouncementKey) {
      setApprovalQueueAnnouncement(copy().chat.toolApprovalPendingCount(actionCount));
    }
    previousComposerApprovalAnnouncementKey = key;
  });
  const selectedThreadLevelApprovalActions = createMemo(() => {
    const composerActionIDs = new Set(selectedComposerApprovalActions().map((action) => trimString(action.action_id)));
    return selectedApprovalActions().filter((action) => (
      approvalActionIsDelegated(action)
      && approvalActionIsPrimarySurface(action)
      && !composerActionIDs.has(trimString(action.action_id))
    ));
  });
  const selectedThreadLoading = createMemo(() => (
    threadDetailLoadingIDs().has(trimString(selectedThreadID()))
    && !(mainReading.hasWindow(selectedThreadID()) && mainReading.current()?.prepared)
  ));
  // Delay feedback, never data or first-paint readiness. Keep one deadline
  // through detail, visible body reads and layout; a new selection owns its own.
  const threadLoadingFeedbackKey = createMemo(() => {
    if (threadLoadError()) return null;
    if (selectedThreadTailPreparing()) return 'selection:' + selectedThreadTailReveal()!.sequence;
    return selectedThreadDetailPending() || selectedThreadTerminalSyncing() ? selectedThreadID() : null;
  });
  const [visibleThreadLoadingKey, setVisibleThreadLoadingKey] = createSignal<ReturnType<typeof threadLoadingFeedbackKey>>(null);
  createEffect(on(threadLoadingFeedbackKey, (key) => {
    setVisibleThreadLoadingKey(null);
    if (!key) return;
    const timer = window.setTimeout(() => setVisibleThreadLoadingKey(key), THREAD_LOADING_FEEDBACK_DELAY_MS);
    onCleanup(() => window.clearTimeout(timer));
  }));
  const threadLoadingFeedbackVisible = () => Boolean(threadLoadingFeedbackKey()
    && threadLoadingFeedbackKey() === visibleThreadLoadingKey());
  const attachmentBindings = new Map<FlowerAttachmentController, { setAvailable: (available: boolean) => void; release: () => void }>();
	const draftSessions = new Map<string, FlowerComposerDraftSession>();
	const draftSessionSnapshots = new Map<string, () => FlowerComposerDraftSnapshot>();
	const draftSessionUnsubscribers = new Map<string, () => void>();
  const [hydratedDraftSessionRevisions, setHydratedDraftSessionRevision] = createStore<Record<string, number>>({});
	const draftSessionFor = (rawSessionKey: string): FlowerComposerDraftSession => {
		const sessionKey = trimString(rawSessionKey) || pendingDraftKey();
		const existing = draftSessions.get(sessionKey);
		if (existing) return existing;
		const session = draftCoordinator.open(sessionKey);
		draftSessions.set(sessionKey, session);
		const [draftSnapshot, setDraftSnapshot] = createSignal(session.snapshot(), { equals: false });
		draftSessionSnapshots.set(sessionKey, draftSnapshot);
		draftSessionUnsubscribers.set(sessionKey, session.subscribe((next) => setDraftSnapshot(() => next)));
		return session;
	};
	const reactiveDraftSnapshotFor = (rawSessionKey: string): FlowerComposerDraftSnapshot => {
		const sessionKey = trimString(rawSessionKey) || pendingDraftKey();
		draftSessionFor(sessionKey);
		const draftSnapshot = draftSessionSnapshots.get(sessionKey);
		if (!draftSnapshot) throw new Error('Flower composer draft session snapshot is unavailable.');
		return draftSnapshot();
	};
  type MessageEditSession = Readonly<{ threadID: string; sessionKey: string; target: FlowerMessageEditDraft; source: FlowerMessageEditDraft;
    row: Extract<FlowerTimelineEntry, { type: 'message' }>; rowIndex: number;
    restoreKey?: string; command?: FlowerMessageEditInput; state: 'editing' | 'submitting' | 'unknown'; error?: string }>;
  const [messageEdits, setMessageEdits] = createSignal<ReadonlyMap<string, MessageEditSession>>(new Map());
  const currentMessageEdit = createMemo(() => messageEdits().get(selectedThreadID()));
  let messageEditInput: HTMLTextAreaElement | undefined;
  const [referenceEditSessionKey, setReferenceEditSessionKey] = createSignal<string>();
  const referenceMessageEdit = createMemo(() => currentMessageEdit()?.sessionKey === referenceEditSessionKey() ? currentMessageEdit() : undefined);
  const [editableMessage, setEditableMessage] = createSignal<FlowerMessageEditDraft>();
  const [messageActions, setMessageActions] = createSignal<Extract<FlowerTimelineEntry, { type: 'message' }>>();
  const [checkingMessageActions, setCheckingMessageActions] = createSignal(false);
  const [messageVersionLoading, setMessageVersionLoading] = createSignal(false);
  const [messageEditRefresh, setMessageEditRefresh] = createSignal(0);
  const [messageVersion, setMessageVersion] = createSignal<{ threadID: string; key: string; history: FlowerMessageEditHistory }>();
  let messageEditReadSequence = 0;
  let messageEditSelectionController = new AbortController();
  createEffect(on(activeThreadID, () => {
    messageEditSelectionController.abort();
    messageEditSelectionController = new AbortController();
    setMessageVersionLoading(false);
    setMessageActions(undefined);
    onCleanup(() => messageEditSelectionController.abort());
  }));
  const messageEditEligibility = createMemo(() => messageActions() && JSON.stringify([selectedThreadID(),
    flowerLatestUserMessageID(selectedThread()?.messages ?? []),
    selectedThread()?.status, selectedThreadReadOnly(), messageEditRefresh(), selectedThreadLoading(), selectedThreadTailPreparing(), pendingThreadSelection()]));
  createEffect(on([messageEditEligibility, messageActions], () => {
    const threadID = selectedThreadID();
    const item = messageActions()?.message;
    const sequence = ++messageEditReadSequence;
    setEditableMessage(undefined);
    setCheckingMessageActions(false);
    if (!item || !threadID || !props.adapter.prepareMessageEdit || selectedThreadReadOnly() || selectedThreadLoading() || selectedThreadTailPreparing() || pendingThreadSelection()) return;
    const controller = new AbortController();
    setCheckingMessageActions(true);
    void withFlowerReadDeadline(signal => props.adapter.prepareMessageEdit!(threadID, signal), copy().chat.syncTimeout, controller.signal).then(draft => {
      if (draft.item_id === item.id && !controller.signal.aborted && !surfaceDisposed && sequence === messageEditReadSequence) setEditableMessage(draft);
    }).catch(() => {}).finally(() => { if (!controller.signal.aborted) setCheckingMessageActions(false); });
    onCleanup(() => controller.abort());
  }));
  const putMessageEdit = (edit: MessageEditSession) => setMessageEdits(previous => new Map(previous).set(edit.threadID, edit));
  const closeMessageEdit = (accepted = false, target = currentMessageEdit()) => {
    if (!target || !accepted && target.state !== 'editing') return;
    if (!accepted && selectedThreadID() === target.threadID) {
      const row = surfaceRef?.querySelector<HTMLElement>(`[data-flower-message-id="${CSS.escape(target.target.item_id)}"]`);
      if (row) transcriptScroll.activateReading(row);
    }
    const focusOwner = deepActiveElement(document);
    const editOwnedFocus = focusOwner instanceof Element && focusOwner.closest('[data-flower-message-editing]')?.getAttribute('data-flower-message-editing') === target.target.item_id;
    const controller = attachmentControllerFor(target.sessionKey);
    if (accepted) controller.consumeReady(controller.snapshot().items.map(item => item.local_id));
    else if (target.state !== 'unknown') for (const item of controller.snapshot().items) controller.remove(item.local_id);
    // Unknown commands retain their uploads until the server settles or the scope expires.
    if (target.state !== 'unknown' || accepted) releaseAttachmentStagingScope(target.sessionKey);
    draftSessionFor(target.sessionKey).mutate(value => ({ ...value, text: '', references: [], attachments: [] }));
    setMessageEdits(previous => { const next = new Map(previous); next.delete(target.threadID); return next; });
    if (selectedThreadID() === target.threadID) queueMicrotask(() => {
      if (surfaceDisposed || selectedThreadID() !== target.threadID) return;
      if (accepted) {
        if ((editOwnedFocus || focusOwner === document.body) && (deepActiveElement(document) === focusOwner || deepActiveElement(document) === document.body)) focusComposerIfConnected();
      } else surfaceRef?.querySelector<HTMLButtonElement>(`[data-flower-message-edit="${CSS.escape(target.target.item_id)}"]`)?.focus({ preventScroll: true });
    });
  };
  const openMessageEdit = (source?: FlowerMessageEditDraft, restoreKey?: string) => {
    const threadID = selectedThreadID();
    // Eligibility already loaded the complete canonical input. Opening is local;
    // admission checks this exact generation, source and fingerprint on Send.
    const target = editableMessage();
    if (!threadID || !target || !props.adapter.editLastMessage || selectedThreadReadOnly() || messageVersionLoading() || currentMessageEdit()) return;
    try {
      if (surfaceDisposed) return;
      const entries = selectedTimelineEntries();
      const rowIndex = entries.findIndex(entry => entry.type === 'message' && entry.message.id === target.item_id);
      const retainedRow = entries[rowIndex] ?? messageActions();
      if (retainedRow?.type !== 'message' || retainedRow.message.id !== target.item_id) throw new Error(copy().chat.history.failed);
      const draft = source ?? target;
      const sessionKey = `message-edit:${threadID}:${createFlowerClientRequestID()}`;
      const attachments = draft.attachments.map(admitted => ({ local_id: `retained:${admitted.attachment_id}`, source: 'file' as const,
        name: admitted.name, mime_type: admitted.mime_type, size_bytes: admitted.size_bytes ?? 0, upload_request_id: '', request_id: '', attempt_state: 'staged_ready', admitted }));
      draftSessionFor(sessionKey).mutate(value => ({ ...value, text: draft.prompt, references: flowerQueuedDraftReferences(draft), attachments,
        mode: 'ordinary', goal_command: undefined, page_context_captured: true, omit_embedded_context: true }));
      attachmentControllerFor(sessionKey).hydrateDraft(attachments);
      const row = surfaceRef?.querySelector<HTMLElement>(`[data-flower-message-id="${CSS.escape(target.item_id)}"]`);
      if (row) transcriptScroll.activateReading(row);
      putMessageEdit({ threadID, sessionKey, target, source: draft, row: retainedRow, rowIndex, restoreKey, state: 'editing' });
      setMessageVersion(undefined); composerHistory.reset(); returnToChat();
      queueMicrotask(() => { if (selectedThreadID() !== threadID || !messageEditInput?.isConnected) return;
        messageEditInput.focus({ preventScroll: true });
        messageEditInput.setSelectionRange(messageEditInput.value.length, messageEditInput.value.length); });
    } catch (error) { if (selectedThreadID() === threadID) notifyComposerError(getErrorMessage(error)); }
  };
  const openMessageVersion = async (key: string) => {
    const threadID = selectedThreadID();
    if (!props.adapter.loadMessageEditHistory || messageVersionLoading()) return;
    const selection = messageEditSelectionController;
    setMessageVersionLoading(true);
    try {
      const history = await withFlowerReadDeadline(signal => props.adapter.loadMessageEditHistory!(threadID, key, signal), copy().chat.syncTimeout, selection.signal);
      if (!selection.signal.aborted && !surfaceDisposed && selectedThreadID() === threadID) setMessageVersion({ threadID, key, history });
    } catch (error) { if (!selection.signal.aborted && selectedThreadID() === threadID) notifyThreadActionError(getErrorMessage(error)); }
    finally { if (selection === messageEditSelectionController) setMessageVersionLoading(false); }
  };
  const submitMessageEdit = async () => {
    let edit = currentMessageEdit();
    if (!edit || !props.adapter.editLastMessage || edit.state === 'submitting' || selectedThreadReadOnly() || pendingThreadSelection()) return;
    const adapter = props.adapter;
    if (!edit.command) {
      const draft = draftSessionFor(edit.sessionKey).snapshot().value;
      const controller = attachmentControllerFor(edit.sessionKey);
      const snapshot = controller.snapshot();
      if (snapshot.items.some(item => item.status !== 'staged_ready')) return;
      if (!hasVisibleFlowerText(draft.text) && !snapshot.items.length && !draft.references.some(reference => reference.kind !== 'page_context')) return;
      const inspection = inspectFlowerText(draft.text);
      if (!inspection || inspection.codePoints > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT) return;
      const retained = new Map(edit.source.reference_ids.map((id, index) => [`restored:${index}`, id]));
      const added = draft.references.filter(ref => !retained.has(ref.local_id)).map(flowerDraftReferenceContextItem);
      const command: FlowerMessageEditInput = { client_request_id: createFlowerClientRequestID(),
        storage_generation: edit.target.storage_generation, item_id: edit.target.item_id, expected_input_fingerprint: edit.target.input_fingerprint,
        prompt: draft.text, stop_active: selectedRootCanStop(), restore_revision_key: edit.restoreKey,
        retained_reference_ids: draft.references.flatMap(ref => retained.has(ref.local_id) ? [retained.get(ref.local_id)!] : []),
        retained_attachment_ids: snapshot.items.flatMap(item => item.admitted ? [item.admitted.attachment_id] : []),
        attachment_ids: snapshot.items.flatMap(item => item.staged ? [item.staged.attachment_id] : []),
        ...(snapshot.staging_scope ? { staging_scope: snapshot.staging_scope } : {}),
        ...(added.length ? { context_action: { schema_version: CONTEXT_ACTION_SCHEMA_VERSION, action_id: 'assistant.ask.flower', provider: 'flower',
          target: { target_id: 'current', locality: 'auto' }, source: { surface: 'flower_composer' }, context: added,
          presentation: { label: copy().chat.titleFallback, priority: 100 } } } : {}) };
      edit = { ...edit, command };
    }
    const submitted = { ...edit, state: 'submitting' as const, error: undefined };
    const navigationSequence = threadLoadSequence;
    const interruption = transcriptScroll.userInterruptionRevision();
    putMessageEdit(submitted);
    try {
      await withFlowerRequestDeadline(() => adapter.editLastMessage!(submitted.threadID, submitted.command!), copy().chat.syncTimeout);
      closeMessageEdit(true, submitted);
      if (!surfaceDisposed && selectedThreadID() === submitted.threadID && threadLoadSequence === navigationSequence
        && transcriptScroll.userInterruptionRevision() === interruption) followLatestThread();
      setMessageEditRefresh(value => value + 1);
      if (!surfaceDisposed) await requestThreadDetail(submitted.threadID, 'background_refresh', true, true);
    } catch (error) {
      // A failed refresh after admission must never turn an accepted command into a retry.
      if (!messageEdits().has(submitted.threadID)) return;
      const unknown = flowerTurnAdmissionFailureKind(error) !== 'rejected';
      putMessageEdit({ ...submitted, state: unknown ? 'unknown' : 'editing', command: unknown ? submitted.command : undefined,
        error: unknown ? copy().chat.messageEditUnknown : getErrorMessage(error) });
    }
  };
  const currentComposerSessionKey = createMemo(() => trimString(selectedThreadID()) || pendingDraftKey());
  const bottomActionMode = createMemo<'chat' | 'input_request' | 'approval'>(() => {
    if (reactiveDraftSnapshotFor(currentComposerSessionKey()).value.goal_command) return 'chat';
    if (selectedInputRequest()) return 'input_request';
    if (selectedComposerApprovalActions().length > 0) return 'approval';
    return 'chat';
  });
  const [queueTakeBackPending, setQueueTakeBackPending] = createSignal<ReadonlyMap<string, string>>(new Map());
  const composerTakingBackQueuedTurn = () => queueTakeBackPending().has(trimString(selectedThreadID()));
  const takeBackQueuedTurn = async (turn: FlowerQueuedTurn) => {
    const threadID = trimString(selectedThreadID());
    const adapter = props.adapter;
    if (!threadID || !turn.input_fingerprint || !adapter.prepareQueuedTurnDraft || !adapter.takeBackQueuedTurn
      || queueTakeBackPending().has(threadID) || queuedTurnSendBlocked(threadID) || composerSendPreparing()
      || selectedInputRequest() || selectedComposerApprovalDisplayAction()) return;
    setQueueTakeBackPending(previous => new Map(previous).set(threadID, turn.queue_id));
    const epoch = liveTransport.connectionEpoch();
    const draftSession = draftSessionFor(threadID);
    const attachmentController = attachmentControllerFor(threadID);
    let prepared: Awaited<ReturnType<NonNullable<FlowerSurfaceAdapter['prepareQueuedTurnDraft']>>> | undefined;
    const restoreDraft = () => {
      if (!prepared) return;
      const attachments = prepared.attachments.map(staged => ({ local_id: `restored:${staged.attachment_id}`, source: staged.source,
        name: staged.name, mime_type: staged.mime_type, size_bytes: staged.size_bytes, upload_request_id: '', request_id: '', attempt_state: 'staged_ready', staged }));
      attachmentController.hydrateDraft(attachments);
      draftSession.mutate(value => ({ ...value, text: prepared!.prompt, references: flowerQueuedDraftReferences(prepared!), attachments,
        mode: 'ordinary', client_request_id: undefined, prepared_long_text_local_id: undefined, prepared_long_text_attachment_id: undefined,
        page_context_captured: true, omit_embedded_context: true }));
      if (!surfaceDisposed && selectedThreadID() === threadID) {
        composerHistory.reset();
        returnToChat(); focusComposerIfConnected();
        queueMicrotask(() => { if (selectedThreadID() === threadID && composerRef instanceof HTMLTextAreaElement) composerRef.setSelectionRange(composerRef.value.length, composerRef.value.length); });
      }
    };
    try {
      const scope = turn.attachments?.length ? await ensureAttachmentStagingScope(threadID) : undefined;
      prepared = await withFlowerRequestDeadline(() => adapter.prepareQueuedTurnDraft!(threadID, turn.queue_id, { expected_input_fingerprint: turn.input_fingerprint!, ...(scope ? { staging_scope: scope } : {}) }), copy().chat.syncTimeout);
      // Validate all references before removing the canonical message.
      flowerQueuedDraftReferences(prepared);
      if (surfaceDisposed) return;
      const current = await withFlowerRequestDeadline(() => adapter.takeBackQueuedTurn!(threadID, turn.queue_id, turn.input_fingerprint!), copy().chat.syncTimeout);
      if (epoch === liveTransport.connectionEpoch()) applyRuntimeCurrent(current);
      restoreDraft();
    } catch (error) {
      if (prepared && flowerTurnAdmissionFailureKind(error) === 'unknown') {
        restoreDraft();
        notifyThreadActionError(copy().chat.queueTakeBackUnknown);
      } else notifyThreadActionError(flowerTurnAdmissionFailureKind(error) === 'rejected' ? copy().chat.queueTakeBackConflict : getErrorMessage(error));
      try { if (epoch === liveTransport.connectionEpoch()) await requestThreadDetail(threadID, 'background_refresh', true, true); }
      catch (refreshError) { reportThreadDetailDiagnostic(threadID, 'request_or_mapping', 'background_refresh', refreshError); }
    } finally {
      setQueueTakeBackPending(previous => { const next = new Map(previous); next.delete(threadID); return next; });
    }
  };
	const [outboxRetryTick, setOutboxRetryTick] = createSignal(0);
	const visibleTransportOutbox = createMemo(() => {
    outboxRetryTick();
    return transportOutbox().forThread(trimString(selectedThreadID()) || pendingDraftKey());
  });
  const composerPreviews = createMemo(() => {
    const pending = visibleTransportOutbox().filter(entry => entry.presentation === 'composer' && !entry.operation);
    const admitted = Object.values(admittedPreviews).filter((entry): entry is TransportOutboxEntry => !!entry && entry.threadId === selectedThreadID());
    return admitted.length ? [...admitted, ...pending].sort((left, right) => left.createdAtMs - right.createdAtMs) : pending;
  });
  const selectedQueueDockRows = createMemo<readonly FlowerQueueDockRow[]>(() => {
    const promoting = new Set(visibleTransportOutbox().flatMap(entry => entry.queuedTurn ? [entry.queuedTurn.queue_id] : []));
    const canonical = selectedQueuedTurns().filter(turn => !promoting.has(turn.queue_id)).map(turn => ({ requestKey: trimString(turn.request_key) || trimString(turn.queue_id), canonical: turn }));
    const confirmed = new Set(canonical.map(row => row.requestKey));
    return [...canonical, ...visibleTransportOutbox().filter(entry => !confirmed.has(entry.requestId)
      && (entry.presentation !== 'composer' || Boolean(entry.operation)))
      .map(entry => ({ requestKey: entry.requestId, transport: entry }))];
  });
  const selectedComposerPendingSend = createMemo(() => !selectedThreadID() && visibleTransportOutbox().find(entry =>
    entry.presentation === 'composer' && !entry.terminalError
    && entry.delivery !== 'accepted' && entry.delivery !== 'failed' && entry.delivery !== 'unknown'));
  const consumeSubmittedComposerDraft = (entry: TransportOutboxEntry, scopeKey: string, restoredTextRevision?: number) => {
    const session = draftSessionFor(scopeKey);
    const snapshot = session.snapshot();
    if (snapshot.value.client_request_id !== entry.requestId && restoredTextRevision === undefined) return;
    const controller = attachmentControllerFor(scopeKey);
    controller.consumeReady(entry.draftAttachments?.map(item => item.local_id) ?? []);
    const remainingInput = consumeFlowerComposerInput(session, { revision: restoredTextRevision ?? entry.draftTextRevision,
      text: entry.draftText, references: entry.draftReferences });
    const consumed = session.mutate(value => ({ ...value,
      ...remainingInput,
      attachments: flowerComposerDraftAttachments(controller.snapshot().items),
      ...(value.client_request_id === entry.requestId ? { client_request_id: undefined,
        prepared_long_text_local_id: undefined, prepared_long_text_attachment_id: undefined, mode: 'ordinary' as const } : {}),
    }));
    updateComposerSessionDraft(scopeKey, draft => ({ ...draft,
      chatDraft: consumed.snapshot.value.text, references: consumed.snapshot.value.references }));
  };
  const composerSessionDraftFromValue = (value: FlowerComposerDraftValue): FlowerComposerSessionDraft => ({
    chatDraft: value.text,
    references: value.references,
    inputPromptSignature: value.input_prompt_signature ?? '',
    inputDrafts: { ...(value.input_drafts ?? {}) },
    activeInputQuestionID: value.active_input_question_id ?? '',
    modelIDOverride: value.model_id_override,
    permissionTypeOverride: value.permission_type_override,
    reasoningOverride: value.reasoning_selection,
    reasoningModelID: value.reasoning_model_id,
    workingDirDraft: value.working_dir_override,
  });
  const currentComposerSessionDraft = createMemo(() => (
    composerSessionDraftFromValue(reactiveDraftSnapshotFor(currentComposerSessionKey()).value)
  ));
  const newConversationDefaults = () => reactiveDraftSnapshotFor(currentComposerSessionKey()).value.inherited_defaults
    ?? snapshot()?.conversation_preferences;
  const defaultComposerPermissionType = createMemo<FlowerPermissionType>(() => snapshot()?.defaults.permission_type ?? 'approval_required');
  const selectedThreadPermissionType = createMemo<FlowerPermissionType | undefined>(() => {
    const pending = pendingPermissionPatch();
    const threadID = trimString(selectedThreadID());
    if (pending && threadID && pending.threadID === threadID) return pending.requested;
    return selectedThread()?.permission_type;
  });
  const composerPermissionType = createMemo<FlowerPermissionType | undefined>(() => {
    if (selectedThreadID()) return selectedThreadPermissionType();
    return currentComposerSessionDraft().permissionTypeOverride ?? defaultComposerPermissionType();
  });
  const acceptedComposerSettings = createMemo(() => selectedThreadID() && !selectedThreadSettings()
    ? visibleTransportOutbox().find(entry => entry.delivery === 'accepted' && entry.provisionalThreadSettings)?.provisionalThreadSettings
    : undefined);
  const displayedPermissionType = createMemo(() => composerPermissionType() ?? selectedThreadSettings()?.permission_type ?? acceptedComposerSettings()?.permission_type);
  const composerPermissionIcon = createMemo(() => {
    const permissionType = displayedPermissionType();
    return permissionType ? FLOWER_PERMISSION_ICONS[permissionType] : Shield;
  });
  const composerPermissionCopy = createMemo(() => {
    const permissionType = displayedPermissionType();
    return permissionType ? copy().settings.permissionTypes[permissionType] : undefined;
  });
  const selectedThreadPreferenceEditable = createMemo(() => {
    if (selectedThreadDetailPending()) return false;
    if (selectedThreadReadOnly()) return false;
    if (!selectedThreadID()) return true;
    return visibleTransportOutbox().length === 0 && !selectedThreadHasActiveTurnEvidence()
      && Number(selectedThread()?.queued_turn_count ?? 0) === 0
      && selectedCanonicalQueuedTurns().length === 0
      && selectedApprovalActions().length === 0
      && !selectedInputRequest();
  });
  const permissionPatchPending = createMemo(() => {
    const pending = pendingPermissionPatch();
    if (!pending) return false;
    const threadID = selectedThreadID();
    return threadID ? pending.threadID === threadID : pending.threadID === pendingDraftKey();
  });
  const permissionSelectorTitle = createMemo(() => {
    if (permissionPatchPending()) return copy().chat.permissionSelectorSaving;
    const permissionCopy = composerPermissionCopy();
    return permissionCopy
      ? `${copy().chat.permissionSelectorLabel}: ${permissionCopy.label}`
      : copy().chat.permissionSelectorLabel;
  });
  const updateComposerSessionDraft = (sessionKey: string, updater: (draft: FlowerComposerSessionDraft) => FlowerComposerSessionDraft) => {
    const key = trimString(sessionKey) || pendingDraftKey();
    if (key !== pendingDraftKey() && retiredThreadIDs.has(key)) return;
    draftSessionFor(key).mutate((value) => {
      const previous = composerSessionDraftFromValue(value);
      const next = updater(previous);
      if (sameFlowerComposerSessionDraft(previous, next)) return value;
      return {
        ...value,
        text: next.chatDraft,
        references: next.references,
        input_prompt_signature: next.inputPromptSignature || undefined,
        input_drafts: next.inputDrafts,
        active_input_question_id: next.activeInputQuestionID || undefined,
        model_id_override: next.modelIDOverride,
        permission_type_override: next.permissionTypeOverride,
        reasoning_selection: next.reasoningOverride,
        reasoning_model_id: next.reasoningModelID,
        working_dir_override: next.workingDirDraft,
      };
    });
  };
  const reconcileInputDraft = (threadID: string, request: FlowerInputRequest | null | undefined) => {
    const signature = request ? `${threadID}:${request.prompt_id}` : '';
    updateComposerSessionDraft(threadID, (draft) => ({
      ...draft,
      inputPromptSignature: signature,
      inputDrafts: draft.inputPromptSignature === signature ? draft.inputDrafts : {},
      activeInputQuestionID: request
        ? request.questions.find((question) => question.id === draft.activeInputQuestionID)?.id ?? request.questions[0]?.id ?? ''
        : '',
    }));
  };
  const updateCurrentComposerSessionDraft = (updater: (draft: FlowerComposerSessionDraft) => FlowerComposerSessionDraft) => {
    updateComposerSessionDraft(currentComposerSessionKey(), updater);
  };
  const draftSubmissionActive = (value: FlowerComposerDraftValue): boolean => (
    value.mode === 'preparing_long_text_submission'
  );
  const updateComposerSessionText = (rawSessionKey: string, text: string) => {
    const sessionKey = trimString(rawSessionKey) || pendingDraftKey();
    if (draftSubmissionActive(draftSessionFor(sessionKey).snapshot().value)) return;
    updateComposerSessionDraft(sessionKey, (draft) => (
      draft.chatDraft === text ? draft : { ...draft, chatDraft: text }
    ));
    draftSessionFor(sessionKey).mutate((draft) => (
      draft.text === text ? draft : { ...draft, text }
    ));
  };
  type ComposerAttachmentIntent =
    | Readonly<{ kind: 'add'; files: readonly File[]; source: 'file' | 'paste' | 'drop' }>
    | Readonly<{ kind: 'reselect'; localID: string; file: File }>;
  const attachmentControllerFor = (rawSessionKey: string): FlowerAttachmentController => {
    const sessionKey = trimString(rawSessionKey) || pendingDraftKey();
    const controller = draftCoordinator.attachmentController(sessionKey, () => createFlowerAttachmentController({
      stagingScope: draftCoordinator.attachmentStagingScope(sessionKey),
    }));
    if (attachmentBindings.has(controller)) return controller;
    batch(() => {
      const binding = controller.attachTransport({
        get upload() { return props.adapter.uploadAttachment; },
        get deleteStaged() { return props.adapter.deleteStagedAttachment; },
        get readStagedLongText() { return props.adapter.readStagedLongText; },
      }, !surfaceReadOnly() && settingsReady());
      const unsubscribe = controller.subscribe(() => setAttachmentStateRevision(revision => revision + 1));
      attachmentBindings.set(controller, { setAvailable: binding.setAvailable, release: () => { unsubscribe(); binding.release(); } });
    });
    return controller;
  };
  const ensureAttachmentStagingScope = async (rawSessionKey: string): Promise<FlowerAttachmentStagingScope> => {
    const sessionKey = trimString(rawSessionKey) || pendingDraftKey();
    if (!props.adapter.createAttachmentStagingScope) {
      return Promise.reject(new Error('Attachment staging is unavailable.'));
    }
    const session = draftSessionFor(sessionKey);
    const targetID = isPendingDraftKey(sessionKey)
      ? session.mutate((value) => value.client_request_id
        ? value
        : { ...value, client_request_id: createFlowerClientRequestID() }).snapshot.value.client_request_id
      : [...messageEdits().values()].find(edit => edit.sessionKey === sessionKey)?.threadID ?? sessionKey;
    if (!targetID) return Promise.reject(new Error('Attachment staging request identity is unavailable.'));
    const scope = await draftCoordinator.ensureAttachmentStagingScope(
      sessionKey,
      () => props.adapter.createAttachmentStagingScope!(targetID, { kind: isPendingDraftKey(sessionKey) ? 'draft' : 'thread' }),
      (scope) => props.adapter.releaseAttachmentStagingScope?.(scope) ?? Promise.resolve(),
    );
    if (scope.target_id === targetID || isPendingDraftKey(sessionKey)) return scope;
    if (!props.adapter.bindAttachmentStagingScope) throw new Error('Attachment staging binding is unavailable.');
    const bound = await props.adapter.bindAttachmentStagingScope(scope, targetID);
    if (bound.target_id !== targetID) throw new Error('Attachment staging binding returned a different target.');
    draftCoordinator.updateAttachmentStagingScope(sessionKey, scope, bound);
    return bound;
  };
  const releaseAttachmentStagingScope = (rawSessionKey: string) => {
    const sessionKey = trimString(rawSessionKey) || pendingDraftKey();
    draftCoordinator.releaseAttachmentStagingScope(sessionKey);
  };
  const currentAttachmentController = (): FlowerAttachmentController => attachmentControllerFor(currentComposerSessionKey());
  const currentAttachmentSnapshot = createMemo<FlowerAttachmentControllerSnapshot>(() => {
    attachmentStateRevision();
    return currentAttachmentController().snapshot();
  });
  const composerPermissionAvailable = createMemo(() => (
    !selectedThreadDetailPending()
    && !selectedThreadReadOnly()
    && (Boolean(selectedThreadID()) || snapshot() !== null)
    && (!selectedThreadID() || (threadSettingsRevision(selectedThread() ?? undefined) > 0 && selectedThreadPermissionType() !== undefined))
    && (!selectedThreadID() || typeof props.adapter.setThreadPermissionType === 'function')
  ));
  const composerPermissionInteractive = createMemo(() => (
    settingsReady()
    && composerPermissionAvailable()
    && !permissionPatchPending()
  ));
  type ComposerDraftOperation = Readonly<{
    sessionKey: string;
    session: FlowerComposerDraftSession;
    controller: FlowerAttachmentController;
  }>;
  const composerDraftOperationCurrent = (operation: ComposerDraftOperation): boolean => (
    !surfaceDisposed && currentComposerSessionKey() === operation.sessionKey
  );
  const composerDraftOperationActive = (_operation: ComposerDraftOperation): boolean => !surfaceDisposed;
  const currentComposerDraftOperation = (): ComposerDraftOperation => {
    const sessionKey = currentComposerSessionKey();
    return {
      sessionKey,
      session: draftSessionFor(sessionKey),
      controller: attachmentControllerFor(sessionKey),
    };
  };
  const loadComposerAttachmentCapability = (modelID: string) => withFlowerReadDeadline(
    () => props.adapter.loadAttachmentCapability!(modelID), attachmentCopy().errorUploadFailed,
  );
  const retryComposerAttachment = (operation: ComposerDraftOperation, localID: string,
    isCurrent = () => composerDraftOperationCurrent(operation)) => {
    const modelID = selectedComposerModelID();
    void ensureAttachmentStagingScope(operation.sessionKey).then(async () => {
      if (!isCurrent() || selectedComposerModelID() !== modelID
        || draftSubmissionActive(operation.session.snapshot().value)) return;
      if (!operation.controller.snapshot().capability && props.adapter.loadAttachmentCapability) {
        const capability = await loadComposerAttachmentCapability(modelID);
        if (!isCurrent() || selectedComposerModelID() !== modelID) return;
        if (capability.model_id !== modelID) throw new Error('Attachment capability model identity changed.');
        operation.controller.setCapability(capability);
      }
      if (!isCurrent() || selectedComposerModelID() !== modelID
        || draftSubmissionActive(operation.session.snapshot().value)) return;
      operation.controller.retry(localID);
    }).catch(() => {
      if (!isCurrent() || selectedComposerModelID() !== modelID
        || draftSubmissionActive(operation.session.snapshot().value)) return;
      operation.controller.markStagingUnavailable();
      notifyComposerError(attachmentCopy().errorUploadFailed);
    });
  };
  const capturePageContext = (sessionKey = currentComposerSessionKey(), mode: 'initial' | 'refresh' = 'initial') => {
    if (selectedThreadID() || props.embeddedConversation || !isPendingDraftKey(sessionKey)) return;
    const session = draftSessionFor(sessionKey);
    if (mode === 'initial' && session.snapshot().value.page_context_captured) return;
    const snapshot = props.captureNewConversationContext?.();
    session.mutate(value => ({
      ...value,
      page_context_captured: true,
      references: [...(snapshot ? [{
        ...snapshot, kind: 'page_context' as const, local_id: secureRandomUUID(),
      }] : []), ...value.references.filter(reference => reference.kind !== 'page_context')],
    }));
  };
  const requestCompanionOpen = (threadID?: string) => {
    setSidePanel('chat');
    if (!threadID) capturePageContext(currentComposerSessionKey(), 'refresh');
    props.onCompanionOpenRequest?.(threadID);
  };
  const queueComposerAttachmentIntent = (
    sessionKey: string,
    intent: ComposerAttachmentIntent,
  ) => {
    const operation = {
      sessionKey,
      session: draftSessionFor(sessionKey),
      controller: attachmentControllerFor(sessionKey),
    };
    if (draftSubmissionActive(operation.session.snapshot().value)) return;
    if (intent.kind === 'add' && intent.files.length > 0) capturePageContext(sessionKey);
    batch(() => {
      operation.controller.batch(() => {
        if (intent.kind === 'add') operation.controller.addFiles(intent.files, intent.source);
        else operation.controller.reselect(intent.localID, intent.file);
        operation.session.mutate((value) => ({
          ...value,
          attachments: flowerComposerDraftAttachments(operation.controller.snapshot().items),
        }));
      });
    });
    void ensureAttachmentStagingScope(sessionKey).catch(() => {
      operation.controller.markStagingUnavailable();
      notifyComposerError(attachmentCopy().errorUploadFailed);
    });
  };
  props.registerDraftInsertion?.(() => {
    const sessionKey = currentComposerSessionKey();
    const session = draftSessionFor(sessionKey);
    const captured = session.snapshot();
    let consumed = false;
    return input => {
      const current = session.snapshot();
      if (consumed || surfaceDisposed || surfaceReadOnly() || retiredThreadIDs.has(sessionKey)
        || current.text_revision !== captured.text_revision
        || current.value.client_request_id !== captured.value.client_request_id
        || current.value.references !== captured.value.references
        || draftSubmissionActive(current.value)) throw new Error(copy().attachments.unavailable);
      consumed = true;
      // The selection remains attached to its original draft after navigation.
      session.mutate(value => ({ ...value, references: [...value.references, {
        kind: 'page_context', local_id: secureRandomUUID(), label: input.title, title: input.title, content: input.content,
      }] }));
      if (input.files?.length) queueComposerAttachmentIntent(sessionKey, { kind: 'add', files: input.files, source: 'file' });
    };
  });
  createEffect(() => {
    const sessionKey = currentComposerSessionKey();
    const sharedSnapshot = reactiveDraftSnapshotFor(sessionKey);
    const sharedDraft = sharedSnapshot.value;
    const sharedStagingScope = draftCoordinator.attachmentStagingScope(sessionKey);
    if (attachmentControllerFor(sessionKey).snapshot().staging_scope !== sharedStagingScope) {
      attachmentControllerFor(sessionKey).setStagingScope(sharedStagingScope);
    }
    const sharedText = sharedDraft.text;
    updateComposerSessionDraft(sessionKey, (draft) => (
      draft.chatDraft === sharedText
        && JSON.stringify(draft.references) === JSON.stringify(sharedDraft.references)
        && draft.modelIDOverride === sharedDraft.model_id_override
        && draft.permissionTypeOverride === sharedDraft.permission_type_override
        && draft.reasoningModelID === sharedDraft.reasoning_model_id
        && sameFlowerReasoningSelection(draft.reasoningOverride, sharedDraft.reasoning_selection)
        && draft.workingDirDraft === sharedDraft.working_dir_override
        ? draft
        : {
          ...draft,
          chatDraft: sharedText,
          references: sharedDraft.references,
          modelIDOverride: sharedDraft.model_id_override,
          reasoningModelID: sharedDraft.reasoning_model_id,
          permissionTypeOverride: sharedDraft.permission_type_override,
          reasoningOverride: sharedDraft.reasoning_selection,
          workingDirDraft: sharedDraft.working_dir_override,
        }
    ));
    const attachmentController = attachmentControllerFor(sessionKey);
    const hydratedAttachments = sharedDraft.attachments.map((item) => ({
      local_id: item.local_id,
      request_id: item.upload_request_id,
      source: item.source,
      name: item.name,
      mime_type: item.mime_type,
      size_bytes: item.size_bytes,
      ...(item.staged ? { staged: item.staged } : {}),
      ...(item.admitted ? { admitted: item.admitted } : {}),
    }));
    const currentHydratedAttachments = attachmentController.snapshot().items.map((item) => ({
      local_id: item.local_id,
      request_id: item.request_id,
      source: item.source,
      name: item.name,
      mime_type: item.mime_type,
      size_bytes: item.size_bytes,
      ...(item.staged ? { staged: item.staged } : {}),
      ...(item.admitted ? { admitted: item.admitted } : {}),
    }));
    if (JSON.stringify(currentHydratedAttachments) !== JSON.stringify(hydratedAttachments)) {
      attachmentController.hydrateDraft(hydratedAttachments);
    }
    setHydratedDraftSessionRevision(sessionKey, sharedSnapshot.revision);
  });

  // Freeze inherited defaults once editing starts; hydration/projection is not
  // a selection event and must never write personal preferences.
  createEffect(() => {
    if (selectedThreadID() || !snapshot()) return;
    const sessionKey = currentComposerSessionKey();
    const value = reactiveDraftSnapshotFor(sessionKey).value;
    if (value.inherited_defaults || draftSubmissionActive(value)
      || !(value.text || value.references.length || value.attachments.length)) return;
    const modelID = selectedComposerModelID();
    const reasoning = composerReasoningSelection();
    const defaults = {
      model_id: modelID, working_dir: displayedWorkingDirectory(),
      reasoning_by_model: { ...newConversationDefaults()?.reasoning_by_model,
        ...(reasoning ? { [modelID]: reasoning } : {}) },
    };
    draftSessionFor(sessionKey).mutate(current => current.inherited_defaults ? current
      : { ...current, inherited_defaults: defaults });
  });

  createEffect(() => {
    const sessionKey = currentComposerSessionKey();
    const session = draftSessionFor(sessionKey);
    const draft = currentComposerSessionDraft();
    const attachments = currentAttachmentSnapshot().items;
    const inspection = inspectFlowerText(draft.chatDraft);
    const shared = reactiveDraftSnapshotFor(sessionKey);
    // A just-mounted peer does not yet own authoritative defaults or thread
    // settings. Publishing its temporary empty projection can undo hydration.
    if (!settingsReady() || (selectedThreadID() && selectedThreadDetailPending())) return;
    if (hydratedDraftSessionRevisions[sessionKey] !== shared.revision) return;
    if (draftSubmissionActive(shared.value)) return;
    const mode = inspection && inspection.codePoints > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT
        ? 'over_limit_editing' as const
        : 'ordinary' as const;
    if (composerReferenceMutationCount() > 0) return;
    const projectedAttachments = flowerComposerDraftAttachments(attachments);
    const projectedModelID = selectedComposerModelID();
    const projectedPermissionTypeOverride = currentComposerSessionDraft().permissionTypeOverride;
    const projectedWorkingDir = displayedWorkingDirectory();
    const projectedCapabilityRevision = currentAttachmentSnapshot().capability?.revision;
    const unchanged = shared.value.mode === mode
      && shared.value.model_id === projectedModelID
      && shared.value.permission_type_override === projectedPermissionTypeOverride
      && shared.value.working_dir === projectedWorkingDir
      && shared.value.capability_revision === projectedCapabilityRevision
      && JSON.stringify(shared.value.attachments) === JSON.stringify(projectedAttachments);
    if (unchanged) return;
    session.mutate((value) => ({
      ...value,
      text: value.text,
      references: value.references,
      attachments: projectedAttachments,
      mode,
      model_id: projectedModelID,
      permission_type_override: projectedPermissionTypeOverride,
      working_dir: projectedWorkingDir,
      capability_revision: projectedCapabilityRevision,
    }));
  });

  onCleanup(() => {
    surfaceDisposed = true;
    for (const binding of attachmentBindings.values()) binding.release();
    attachmentBindings.clear();
    releaseNavigationReads();
    detailLoader.dispose();
    referenceReadController?.abort();
    subagentDetailReadController?.abort();
    composerAutosizeController?.dispose();
    composerAutosizeController = undefined;
    for (const unsubscribe of draftSessionUnsubscribers.values()) unsubscribe();
    for (const session of draftSessions.values()) {
      const snapshot = session.snapshot();
      if (
        snapshot.value.mode === 'preparing_long_text_submission'
      ) {
        session.mutate((value) => ({
          ...value,
          mode: (inspectFlowerText(value.text)?.codePoints ?? 0) > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT
            ? 'over_limit_editing'
            : 'ordinary',
          client_request_id: undefined,
        }));
      }
    }
  });
	const selectedThreadDetailMatches = (threadID: string): boolean => {
		const tid = trimString(threadID);
		return Boolean(tid && selectedThreadID() === tid && threadCache().views.has(tid));
	};
	const composerSessionStillCurrent = (sessionKey: string): boolean => {
		const key = trimString(sessionKey) || pendingDraftKey();
		if (key === pendingDraftKey()) return !selectedThreadID();
    return key === currentComposerSessionKey() && selectedThreadDetailMatches(trimString(selectedThreadID()));
  };
  const warmupState = createMemo(() => props.warmup?.active ? props.warmup : null);
  // The first applied list page (including an empty list) admits the surface
  // once. Embedded conversations retain their own detail loading boundary.
  // Refresh and reconnect never replace an admitted surface.
  const initialConversationPending = createMemo<boolean>(pending => (
    pending && !props.embeddedConversation && threadListState() !== 'ready' && !selectedThreadDetailMatches(selectedThreadID())
  ), true);
  const initialConversationFailed = () => props.adapter.connectLiveStream
    ? liveSyncState().status === 'failed' || liveSyncState().status === 'reconnecting' && threadListState() === 'error'
    : threadListState() === 'error';
  const surfaceWarmupActive = createMemo(() => warmupState() !== null || initialConversationPending());
  createEffect(() => {
    const ordinaryComposerBlocked = Boolean(selectedInputRequest())
      || Boolean(selectedComposerApprovalDisplayAction())
      || selectedThreadReadOnly()
      || surfaceWarmupActive();
    if (longTextPreparing() && ordinaryComposerBlocked) cancelActiveLongTextSubmission?.();
  });
  const workingDirectoryPickerAvailable = createMemo(() => (
    typeof props.adapter.getWorkingDirectoryPathContext === 'function'
    && typeof props.adapter.listWorkingDirectoryEntries === 'function'
  ));
  const recentWorkingDirectories = createMemo(() => {
    if (!workingDirectoryPickerOpen()) return [];
    const recent = threads()
      .filter((thread) => !thread.parent_thread_id)
      .sort((left, right) => right.updated_at_ms - left.updated_at_ms || right.created_at_ms - left.created_at_ms);
    return [...new Set(recent.map((thread) => normalizeAbsolutePath(thread.project_dir ?? '')).filter(Boolean))].slice(0, 10);
  });
  let filesystemRevision = 0;
  const filesystemScopeKey = createMemo(() => {
    void props.adapter;
    void props.filesystemScopeKey;
    return String(++filesystemRevision);
  });
  const selectedThreadWorkingDirectory = createMemo(() => normalizeAbsolutePath(selectedThread()?.working_dir ?? ''));
  const createThreadMedia = (thread: Accessor<FlowerThreadSnapshot | null | undefined>) => {
    const threadID = createMemo(() => thread()?.thread_id ?? '');
    const workingDirectory = createMemo(() => normalizeAbsolutePath(thread()?.working_dir ?? ''));
    const valid = createMemo(() => {
      const owner = threadID();
      const parent = thread()?.parent_thread_id;
      if (!owner) return false;
      if (owner === selectedThreadID()) return true;
      if (!parent) return false;
      const active = activeSubagentDetail();
      return parent === selectedThreadID() && active?.parentThreadID === parent && active.childThreadID === owner;
    });
    return createMemo(() => {
      filesystemScopeKey();
      const adapter = props.adapter;
      const owner = threadID();
      const directory = workingDirectory();
      const available = valid();
      let lastOpen: AbortController | undefined;
      onCleanup(() => lastOpen?.abort());
      const assertCurrent = (signal: AbortSignal) => {
        signal.throwIfAborted();
        if (!available || owner !== threadID() || !valid()) throw new DOMException('Conversation changed', 'AbortError');
      };
      const resolve = (source: Parameters<NonNullable<MarkdownMediaProps['resolve']>>[0], signal: AbortSignal, itemID?: string) => {
        assertCurrent(signal);
        return resolveFlowerMarkdownMedia(source, signal, {
          adapter, threadID: owner, itemID, workingDirectory: directory, get copy() { return copy().chat.media; },
          onActionError: error => notifyThreadActionError(getErrorMessage(error)),
        });
      };
      const openLoadedFile: FlowerSurfaceAdapter['openMessageFile'] = adapter.loadMessageFile && (async input => {
        const signal = input.signal ?? new AbortController().signal;
        const load = adapter.loadMessageFile!;
        let literal: Blob | undefined;
        const target = await selectFileLinkTarget(input, async path => { literal = await load({ path, signal }); });
        assertCurrent(signal);
        captureSnapshotPreviewFocus();
        setAttachmentPreview({
          id: JSON.stringify(['message-file', filesystemScopeKey(), owner, target.path]),
          name: basenameFromAbsolutePath(target.path), mimeType: '', path: target.path, location: target.location,
          load: signal => literal ? Promise.resolve(literal) : load({ path: target.path, signal }),
        });
      });
      const openLink: NonNullable<MarkdownMediaProps['onOpenLink']> = (source, href, callerSignal) => {
        lastOpen?.abort();
        lastOpen = new AbortController();
        const signal = AbortSignal.any([lastOpen.signal, callerSignal]);
        assertCurrent(signal);
        return openHtmlPreviewLink(href, htmlPreviewSourceDirectory(source, directory), signal, {
          adapter: { openMessageURL: adapter.openMessageURL, openMessageFile: adapter.openMessageFile ?? openLoadedFile },
          get copy() { return copy().chat.media; },
        }).catch(error => { if (!signal.aborted) throw error; });
      };
      return { resolve, openLink };
    });
  };
  const draftWorkingDirectory = createMemo(() => normalizeAbsolutePath(currentComposerSessionDraft().workingDirDraft ?? ''));
  const displayedWorkingDirectory = createMemo(() => {
    if (selectedThreadDetailPending()) return '';
    if (selectedThreadID()) return selectedThreadWorkingDirectory();
    if (currentComposerSessionDraft().workingDirDraft !== undefined) return draftWorkingDirectory();
    if (props.embeddedConversation) return '';
    return normalizeAbsolutePath(newConversationDefaults()?.working_dir ?? '');
  });
  const composerReferenceRoot = displayedWorkingDirectory;
  const listComposerWorkingFiles = (root: string) => {
    const thread = selectedThread();
    if (!thread || normalizeAbsolutePath(thread.working_dir) !== root || normalizeAbsolutePath(thread.project_dir ?? '') === root) return undefined;
    return props.adapter.loadTaskFiles?.(thread.thread_id).then(files => files.working ?? []) ?? Promise.resolve([]);
  };
  const displayedWorkingDirectoryLabel = createMemo(() => (
    !displayedWorkingDirectory() ? copy().chat.scratchWorkspace : basenameFromAbsolutePath(displayedWorkingDirectory(), selectedThreadID() ? copy().threadList.workingDirectoryLabel : copy().chat.projectDirectoryLabel)
  ));
  const canPickWorkingDirectory = createMemo(() => (
    settingsReady()
    && !surfaceReadOnly()
    && !selectedThreadID()
    && workingDirectoryPickerAvailable()
    && !surfaceWarmupActive()
  ));
  const workingDirectoryPickerTitle = createMemo(() => (
    `${copy().chat.workingDirPickerTitle}: ${displayedWorkingDirectory() || copy().chat.scratchWorkspace}`
  ));
  const selectWorkingDirectory = (path: string) => {
    if (!canPickWorkingDirectory()) return;
    const sessionKey = currentComposerSessionKey();
    const adapter = props.adapter;
    updateComposerSessionDraft(sessionKey, draft => ({ ...draft, workingDirDraft: path }));
    setWorkingDirectoryPickerOpen(false);
    void rememberConversationPreference(adapter, { working_dir: path }).then(preferences => {
      if (!preferences || !preferenceAdapterCurrent(adapter)) return;
      updateComposerSessionDraft(sessionKey, draft => draft.workingDirDraft === path
        ? { ...draft, workingDirDraft: preferences.working_dir ?? '' } : draft);
    }).catch(error => {
      if (preferenceAdapterCurrent(adapter)) notifyConversationPreferenceError(modelErrorMessage(error));
    });
  };
  const openWorkingDirectoryPicker = () => {
    if (canPickWorkingDirectory()) setWorkingDirectoryPickerOpen(true);
  };
  createEffect(() => {
    if (!canPickWorkingDirectory() || props.engaged === false) setWorkingDirectoryPickerOpen(false);
  });
  const permissionOptionID = (permissionType: FlowerPermissionType) => `flower-composer-permission-${permissionType}`;
  const clampPermissionMenuIndex = (index: number): number => {
    const count = FLOWER_PERMISSION_TYPES.length;
    return ((index % count) + count) % count;
  };
  const setPermissionMenuIndexForType = (permissionType: FlowerPermissionType) => {
    const index = FLOWER_PERMISSION_TYPES.indexOf(permissionType);
    setPermissionMenuActiveIndex(index >= 0 ? index : 0);
  };
  const permissionMenuItems = () => Array.from(permissionMenuRef?.querySelectorAll<HTMLButtonElement>('.flower-permission-menu-item:not(:disabled)') ?? []);
  const focusPermissionMenuItem = (index: number) => {
    const nextIndex = clampPermissionMenuIndex(index);
    setPermissionMenuActiveIndex(nextIndex);
    queueMicrotask(() => {
      const item = permissionMenuItems().find((button) => button.dataset.permissionType === FLOWER_PERMISSION_TYPES[nextIndex]);
      item?.focus();
    });
  };
  const closePermissionMenu = (restoreFocus = false) => {
    setPermissionMenuOpen(false);
    if (restoreFocus) queueMicrotask(() => { if (!permissionMenuOpen()) permissionTrigger()?.focus({ preventScroll: true }); });
  };
  const closeModelMenu = (restoreFocus: boolean | 'composer' = false) => {
    setModelMenuOpen(false);
    setRestoreModelMenuFocus(restoreFocus === true ? 'trigger' : restoreFocus);
  };
  const openModelMenu = () => {
    if (!composerModelInteractive() || modelPatchPending()) return;
    setRestoreModelMenuFocus(false);
    if (!modelMenuPresence.mounted()) setModelQuery('');
    setModelMenuOpen(true);
  };
  createEffect(() => {
    if (!modelMenuOpen() || modelMenuPresence.state() !== 'open') return;
    void modelTrigger();
    const previousFocus = deepActiveElement(document);
    const frame = requestAnimationFrame(() => {
      const active = deepActiveElement(document);
      if (modelMenuOpen() && (!active || active === document.body || active === previousFocus || active === modelTrigger()) && !modelMenuRef?.contains(active)) {
        modelSearchRef?.focus({ preventScroll: true });
      }
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  createEffect(() => {
    if (!restoreModelMenuFocus() || modelMenuPresence.mounted() || modelPatchPending()) return;
    const trigger = modelTrigger();
    const overflow = composerOverflowControlIDs().includes('model_reasoning');
    const target = restoreModelMenuFocus() === 'composer' && !selectedProviderDisabled() ? composerRef
      : overflow && !composerMoreOpen() ? composerMoreTrigger() : trigger;
    if (!target || target.disabled) return;
    const focusOwned = () => !deepActiveElement(document) || deepActiveElement(document) === document.body || deepActiveElement(document) === trigger || modelMenuRef?.contains(deepActiveElement(document));
    if (!focusOwned()) { setRestoreModelMenuFocus(false); return; }
    // Selection can disable or relocate the trigger. Restore to its visible,
    // enabled entry after the closing surface releases focus.
    const frame = requestAnimationFrame(() => {
      if (!modelMenuOpen() && target.isConnected && !target.disabled && focusOwned()) {
        target.focus({ preventScroll: true });
      }
      setRestoreModelMenuFocus(false);
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  const modelErrorMessage = (error: unknown) => (
    (error instanceof FlowerRequestDeadlineError ? copy().settings.dialog.catalog.settingsSaveTimedOut : error instanceof FlowerReadDeadlineError ? copy().chat.syncTimeout : getErrorMessage(error)) || copy().settings.autoSave.saveFailed
  );
  const handleModelTriggerKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openModelMenu();
    }
  };
  const handleModelMenuKeyDown = (event: KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (event.target === modelSearchRef && (event.key === 'Home' || event.key === 'End')) return;
    const items = [...(modelMenuRef?.querySelectorAll<HTMLButtonElement>('.flower-model-menu-item:not(:disabled)') ?? [])];
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(deepActiveElement(document) as HTMLButtonElement);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (current + 1) % items.length : current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    items[index]?.focus();
  };
  const openPermissionMenu = () => {
    if (!composerPermissionInteractive()) return;
    const permissionType = composerPermissionType();
    if (!permissionType) return;
    if (composerOverflowControlIDs().includes('permission')) setComposerMoreOpen(true);
    setPermissionMenuIndexForType(permissionType);
    setPermissionMenuOpen(true);
    queueMicrotask(() => requestAnimationFrame(() => { if (permissionMenuOpen()) focusPermissionMenuItem(permissionMenuActiveIndex()); }));
  };
  createEffect(() => {
    const available = !surfaceReadOnly() && settingsReady();
    for (const binding of attachmentBindings.values()) binding.setAvailable(available);
  });
  const preferenceAdapterCurrent = (adapter: FlowerSurfaceAdapter) => !surfaceDisposed && props.adapter === adapter;
  const acceptSettingsSnapshot = (adapter: FlowerSurfaceAdapter, next: FlowerSettingsSnapshot) => {
    if (!preferenceAdapterCurrent(adapter)) return;
    setSnapshot(current => (current?.conversation_preferences?.revision ?? -1) > (next.conversation_preferences?.revision ?? -1)
      ? { ...next, conversation_preferences: current!.conversation_preferences } : next);
  };
  const acceptConversationPreferences = (adapter: FlowerSurfaceAdapter, preferences: FlowerConversationPreferences) => {
    if (!preferenceAdapterCurrent(adapter)) return;
    setSnapshot(current => current && (current.conversation_preferences?.revision ?? -1) <= preferences.revision
      ? { ...current, conversation_preferences: preferences }
      : current);
  };
  const rememberConversationPreference = async (adapter: FlowerSurfaceAdapter, patch: FlowerConversationPreferencePatch) => {
    if (!adapter.saveConversationPreferences) return;
    const generation = settingsRefreshGeneration;
    const revision = props.settingsRevision?.();
    if (revision !== undefined) localPreferenceRefreshesPending += 1;
    try {
      const preferences = await adapter.saveConversationPreferences(patch);
      if (generation === settingsRefreshGeneration) acceptConversationPreferences(adapter, preferences);
      return preferences;
    } finally {
      // Adapters notify before resolving. If no revision changed, this save
      // does not need to reserve a future external refresh.
      if (revision !== undefined && props.settingsRevision?.() === revision) {
        localPreferenceRefreshesPending = Math.max(0, localPreferenceRefreshesPending - 1);
      }
    }
  };
  const updateComposerModelID = async (modelID: string) => {
    const mid = trimString(modelID);
    const option = modelSelectOptions().find((item) => item.id === mid);
    if (!mid || !option || option.disabled || !composerModelInteractive() || modelPatchPending()) return;
    const adapter = props.adapter;
    const threadID = trimString(selectedThreadID());
    const sessionKey = currentComposerSessionKey();
    const previous = selectedComposerModelID();
    const repairingThread = Boolean(threadID && selectedProviderDisabled());
    setPendingModelPatch({ threadID: threadID || sessionKey, requested: mid, previous });
    try {
      if (threadID) {
        if (!adapter.setThreadModel) return;
        if (previous !== mid) {
          const requestEpoch = liveTransport.connectionEpoch();
          const live = await adapter.setThreadModel(threadID, mid);
          if (preferenceAdapterCurrent(adapter)) {
            const updated = receiveThreadView(live, 'user_action', requestEpoch).thread;
            if (selectedThreadDetailMatches(threadID)) setSelectedThreadWithDetail(updated.thread_id);
          }
        }
      } else {
        updateComposerSessionDraft(sessionKey, draft => ({ ...draft,
          modelIDOverride: mid,
          reasoningOverride: draft.reasoningModelID === mid ? draft.reasoningOverride : undefined,
          reasoningModelID: draft.reasoningModelID === mid ? mid : undefined,
        }));
      }
      if (repairingThread) return;
      // Same-value selection is still an explicit request to remember this field.
      try {
        if (adapter.saveConversationPreferences) {
          await rememberConversationPreference(adapter, { model_id: mid });
        } else if (option.source === 'model_profile' || option.source === 'platform') {
          const next = await adapter.persistDefaultModel(mid);
          if (preferenceAdapterCurrent(adapter)) {
            acceptSettingsSnapshot(adapter, next);
            if (next.model_directory) setModelDirectory(next.model_directory);
          }
        }
      } catch (error) {
        if (preferenceAdapterCurrent(adapter)) {
          notifyFutureDefaultModelError(modelErrorMessage(error));
        }
      }
    } catch (error) {
      if (preferenceAdapterCurrent(adapter) && selectedThreadDetailMatches(threadID)) {
        notifyModelError(modelErrorMessage(error));
      }
    } finally {
      setPendingModelPatch(current => current?.threadID === (threadID || sessionKey) && current.requested === mid ? null : current);
    }
  };
  const updateComposerReasoningSelection = async (selection: FlowerReasoningSelection | undefined) => {
    const normalized = serializeFlowerReasoningSelection(selection) ?? { level: 'default' as const };
    const threadID = trimString(selectedThreadID());
    const modelID = selectedComposerModelID();
    if (!modelID || !composerReasoningInteractive()) return;
    const adapter = props.adapter;
    if (!threadID) {
      updateCurrentComposerSessionDraft(draft => ({ ...draft, reasoningOverride: normalized, reasoningModelID: modelID }));
      try {
        await rememberConversationPreference(adapter, { reasoning: { model_id: modelID, selection: normalized } });
      } catch (error) {
        if (preferenceAdapterCurrent(adapter)) notifyConversationPreferenceError(modelErrorMessage(error));
      }
      return;
    }
    if (!adapter.setThreadReasoningSelection) return;
    const previous = normalizeFlowerReasoningSelection(selectedThreadSettings()?.reasoning_selection);
    setPendingReasoningThreadIDs(current => new Set(current).add(threadID));
    try {
      if (!sameFlowerReasoningSelection(previous, normalized)) {
        const requestEpoch = liveTransport.connectionEpoch();
        const live = await adapter.setThreadReasoningSelection(threadID, normalized);
        if (preferenceAdapterCurrent(adapter)) {
          const updated = receiveThreadView(live, 'user_action', requestEpoch).thread;
          if (selectedThreadDetailMatches(threadID)) setSelectedThreadWithDetail(updated.thread_id);
        }
      }
      updateComposerSessionDraft(threadID, draft => ({ ...draft, reasoningOverride: undefined, reasoningModelID: undefined }));
      try {
        await rememberConversationPreference(adapter, { reasoning: { model_id: modelID, selection: normalized } });
      } catch (error) {
        if (preferenceAdapterCurrent(adapter)) notifyConversationPreferenceError(modelErrorMessage(error));
      }
    } catch (error) {
      if (preferenceAdapterCurrent(adapter) && selectedThreadDetailMatches(threadID)) {
        notifyComposerError(modelErrorMessage(error));
      }
    } finally {
      setPendingReasoningThreadIDs(current => {
        const next = new Set(current);
        next.delete(threadID);
        return next;
      });
    }
  };
  const updateComposerPermissionType = async (permissionType: FlowerPermissionType) => {
    const threadID = trimString(selectedThreadID());
    closePermissionMenu(true);
    if (!threadID) {
      const nextOverride = permissionType === defaultComposerPermissionType()
        ? undefined
        : permissionType;
      updateCurrentComposerSessionDraft((draft) => (
        draft.permissionTypeOverride === nextOverride
          ? draft
          : { ...draft, permissionTypeOverride: nextOverride }
      ));
      return;
    }
    if (!props.adapter.setThreadPermissionType || !composerPermissionInteractive()) return;
    const previous = selectedThreadPermissionType();
    if (!previous) return;
    if (previous === permissionType) return;
    setPendingPermissionPatch({ threadID, requested: permissionType, previous });
    try {
      const requestEpoch = liveTransport.connectionEpoch();
      const live = await props.adapter.setThreadPermissionType(threadID, permissionType);
      const updated = receiveThreadView(live, 'user_action', requestEpoch).thread;
      if (selectedThreadDetailMatches(threadID)) {
        setSelectedThreadWithDetail(updated.thread_id);
      }
    } catch (error) {
      if (selectedThreadDetailMatches(threadID)) {
        notifyPermissionError(getErrorMessage(error));
      }
    } finally {
      setPendingPermissionPatch((pending) => (
        pending?.threadID === threadID && pending.requested === permissionType ? null : pending
      ));
    }
  };
  const handlePermissionTriggerKeyDown = (event: KeyboardEvent) => {
    if (!composerPermissionInteractive()) return;
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openPermissionMenu();
      if (event.key === 'ArrowUp') {
        queueMicrotask(() => focusPermissionMenuItem(FLOWER_PERMISSION_TYPES.length - 1));
      }
    }
  };
  const handlePermissionMenuKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePermissionMenu(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusPermissionMenuItem(permissionMenuActiveIndex() + 1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusPermissionMenuItem(permissionMenuActiveIndex() - 1);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      focusPermissionMenuItem(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      focusPermissionMenuItem(FLOWER_PERMISSION_TYPES.length - 1);
    }
  };
  const requestComposerFocus = (
    owner = typeof document === 'undefined' ? null : deepActiveElement(document),
    restoreCompanion = false,
  ) => {
    setComposerFocusRequest({ token: ++composerFocusToken, owner, identity: bottomActionFocusIdentity(), restoreCompanion });
  };
  const scheduleComposerFocus = (request: ComposerFocusRequest) => {
    queueMicrotask(() => {
      if (pendingThreadSelection() || request.token !== composerFocusToken || request.identity !== bottomActionFocusIdentity()) return;
      const active = deepActiveElement(document);
      if (active !== document.body && active !== request.owner && active !== composerRef) return;
      if (!surfaceRef?.isConnected || surfaceRef.closest('[inert]')) return;
      if (request.restoreCompanion ? !companionCollapsed() : companionCollapsed() || !surfaceEngaged()) return;
      // Reading-area focus is an explicit navigation intent, not an edit request.
      if (!request.restoreCompanion && request.owner === surfaceRef) return;
      const entry = companionEntry();
      const target = request.restoreCompanion
        ? initialConversationPending() ? companionReadinessRef : entry.kind === 'editor' ? composerRef : entry.kind === 'status' ? companionSummaryRef : companionActionRef
        : bottomActionEditTarget();
      if (!target?.isConnected || target.closest('[inert]') || target.matches(':disabled')) return;
      restoringCompanionFocus = request.restoreCompanion;
      try { target.focus({ preventScroll: true }); }
      finally { restoringCompanionFocus = false; }
    });
  };
  onCleanup(() => {
    composerFocusToken += 1;
    companionActivationToken += 1;
  });
  onMount(() => {
    const cancelFocusHandoff = (event: FocusEvent) => {
      const target = composedEventTarget(event);
      if (!(target instanceof Node) || surfaceRef?.contains(target)) return;
      composerFocusToken += 1;
      companionActivationToken += 1;
      setComposerFocusRequest(null);
    };
    document.addEventListener('focusin', cancelFocusHandoff);
    onCleanup(() => document.removeEventListener('focusin', cancelFocusHandoff));
  });
  const warmupCanReplaceTranscript = createMemo(() => (
    surfaceWarmupActive()
    && !selectedThreadID()
    && !selectedThreadHasContent()
    && !selectedThreadLoading()
  ));
  const warmupTitle = createMemo(() => trimString(warmupState()?.title) || copy().chat.warmupTitle);
  const warmupDetail = createMemo(() => trimString(warmupState()?.detail) || copy().chat.warmupDetail);
  const warmupPhaseLabel = createMemo(() => trimString(warmupState()?.phaseLabel) || copy().chat.loadingSettings);
  const warmupModelLabel = createMemo(() => trimString(warmupState()?.modelLabel) || copy().chat.warmupModelLabel);

  const historyFailureStage = (error: FlowerThreadSnapshot['error']): 'history_preparation' | 'history_commit' | undefined => {
    if (!trimString(error?.code).startsWith('provider_')) return;
    try {
      const diagnostic = JSON.parse(trimString(error?.detail));
      if (diagnostic.stage === 'history_preparation' && diagnostic.code === 'response_history_preparation_failed') return 'history_preparation';
      if (diagnostic.stage === 'history_commit' && diagnostic.code === 'response_history_commit_failed') return 'history_commit';
    } catch { /* Older failures may have no structured history diagnostic. */ }
  };

  const presentRunError = (
    error: FlowerThreadSnapshot['error'],
    includeUnmappedMessage = true,
  ): string => {
    const code = trimString(error?.code);
    const historyStage = historyFailureStage(error);
    if (historyStage === 'history_preparation') return copy().chat.runErrors.providerHistoryPreparationFailed;
    if (historyStage === 'history_commit') return copy().chat.runErrors.providerHistoryCommitFailed;
    if (code === 'provider_request_too_large') {
      try {
        const d = JSON.parse(trimString(error?.detail));
        if (d.code === 'image_limit_exceeded' && Number.isSafeInteger(d.actual) && Number.isSafeInteger(d.limit) && d.actual > d.limit && d.limit > 0) {
          const template = ['dimension', 'animated_dimension'].includes(d.media_kind) ? copy().chat.runErrors.mediaDimensionLimit
            : d.media_kind === 'count' ? copy().chat.runErrors.mediaCountLimit
            : ['bytes', 'total_bytes'].includes(d.media_kind) ? copy().chat.runErrors.mediaBytesLimit : '';
          if (template) return template.replace('{actual}', String(d.actual)).replace('{limit}', String(d.limit)) + ' ' + copy().chat.runErrors.providerRequestTooLarge;
        }
      } catch { /* Historical failures may have no numeric media evidence. */ }
    }
    // The backend owns message selection and redaction. Provider prose is
    // literal text; it is never rendered as Markdown or executable markup.
    if (code.startsWith('provider_') || code.startsWith('chatgpt_')) {
      try {
        const diagnostic = JSON.parse(trimString(error?.detail)) as { message?: unknown; stage?: unknown; attempt?: { terminal_event?: unknown } };
        if (diagnostic.stage === 'response_validation' && diagnostic.attempt?.terminal_event === 'response.completed') {
          return copy().chat.runErrors.providerResponseValidationFailed;
        }
        if (typeof diagnostic.message === 'string' && diagnostic.message.trim()
          && diagnostic.message !== '[redacted]'
          && !/^(provider returned error|provider error|request failed|internal server error)$/i.test(diagnostic.message.trim())) {
          return diagnostic.message.trim();
        }
      } catch { /* Historical failures may have no structured details. */ }
    }
    switch (code) {
      case 'chatgpt_review_required': return copy().settings.dialog.chatGPT.reviewRequired;
      case 'chatgpt_temporarily_unavailable': return copy().settings.dialog.chatGPT.temporarilyUnavailable;
      case 'chatgpt_storage_unavailable': return copy().settings.dialog.chatGPT.storageUnavailable;
      case 'chatgpt_usage_unavailable': return copy().settings.dialog.chatGPT.usageUnavailable;
      case 'chatgpt_authorization_required': return copy().settings.dialog.chatGPT.authorizationRequired;
      case 'chatgpt_plan_permission_required': return copy().settings.dialog.chatGPT.planPermission;
      case 'provider_auth_failed':
        return copy().chat.runErrors.providerAuthFailed;
      case 'provider_missing_key':
        return copy().chat.runErrors.providerMissingKey;
      case 'provider_rate_limited':
        return copy().chat.runErrors.providerRateLimited;
      case 'provider_upstream_rate_limited':
        return copy().chat.runErrors.providerUpstreamRateLimited;
      case 'provider_server_error':
        return copy().chat.runErrors.providerServerError;
      case 'provider_unreachable':
        return copy().chat.runErrors.providerUnreachable;
      case 'provider_request_timeout':
        return copy().chat.runErrors.providerRequestTimeout;
      case 'provider_stream_interrupted':
        return copy().chat.runErrors.providerStreamInterrupted;
      case 'provider_request_invalid': return copy().chat.runErrors.providerRequestInvalid;
      case 'provider_request_failed': return copy().chat.runErrors.providerRequestFailed;
      case 'provider_request_rejected': return copy().chat.runErrors.providerRequestRejected;
      case 'provider_request_too_large': return copy().chat.runErrors.providerRequestTooLarge;
      case 'provider_model_unavailable':
        return copy().chat.runErrors.providerModelUnavailable;
      case 'model_gateway_contract_failed':
        return copy().chat.runErrors.modelGatewayContractFailed;
      case 'model_context_unavailable': return copy().chat.runErrors.modelContextUnavailable;
      case 'context_budget_invalid':
        return copy().chat.runErrors.contextBudgetInvalid;
      case 'context_fixed_overhead':
        return copy().chat.runErrors.contextFixedOverhead;
      case 'context_compaction_limit':
        return copy().chat.runErrors.contextCompactionLimit;
      case 'floret_repeated_tool_calls': return copy().chat.runErrors.repeatedToolCalls;
      case 'floret_no_progress': return copy().chat.runErrors.noProgress;
      case 'floret_duplicate_tool_call_id': return copy().chat.runErrors.duplicateToolCallID;
      case 'floret_stop_hook_loop': return copy().chat.runErrors.stopHookLoop;
      case 'floret_tool_argument_correction_exhausted': return copy().chat.runErrors.toolArgumentCorrectionExhausted;
      case 'floret_tool_dispatch_failed': return copy().chat.runErrors.toolDispatchFailed;
      case 'floret_storage_failed': return copy().chat.runErrors.storageFailed;
      case 'floret_authorization_failed': return copy().chat.runErrors.authorizationFailed;
      case 'floret_context_prefix_drift':
        return copy().chat.runErrors.floretContextPrefixDrift;
      case 'floret_engine_failed':
        return copy().chat.runErrors.floretEngineFailed;
      case 'floret_control_contract_failed':
        return copy().chat.runErrors.floretControlContractFailed;
      case 'floret_authority_consistency_failed':
        return copy().chat.runErrors.floretAuthorityConsistencyFailed;
      case 'floret_effect_outcome_unknown':
        return copy().chat.runErrors.floretEffectOutcomeUnknown;
      case 'runtime_restarted':
        return copy().chat.runErrors.runtimeRestarted;
      default:
        return includeUnmappedMessage ? trimString(error?.message) : '';
    }
  };
  const threadItemCache = new Map<string, { item: ReturnType<typeof projectFlowerThreadListItem>; sig: string }>();
  type ThreadDetailSource =
    | 'initial_load'
    | 'goal_popup'
    | 'user_action'
    | 'background_refresh'
    | 'summary_update'
    | 'live_current';
  type ThreadDetailReceiveResult = Readonly<{
    state: ThreadViewAcceptance;
    runtimeState: ThreadViewAcceptance;
    activityState: ThreadViewAcceptance;
    settingsState: ThreadViewAcceptance;
    thread: FlowerThreadSnapshot;
  }>;
  const threadWithLocalReadVisibility = (thread: FlowerThreadSnapshot): FlowerThreadSnapshot => {
    const unread = flowerThreadActivityRevision(thread.read_status.snapshot) > Math.max(
      thread.read_status.read_state.last_seen_activity_revision, readSync.presentedRevision(thread.thread_id));
    return thread.read_status.is_unread === unread ? thread
      : { ...thread, read_status: { ...thread.read_status, is_unread: unread } };
  };
  const applyThreadReadStatus = (threadID: string, readStatus: FlowerThreadReadStatus) => {
    if (retiredThreadIDs.has(threadID)) return;
    setThreadCache(cache => cache.applyReadStatus(threadID, readStatus));
    readSync.confirm(threadID, readStatus);
  };
  const readSync = createThreadReadSync({
    send: (threadID, revision) => props.adapter.markThreadRead(threadID, { activity_revision: revision }),
    apply: applyThreadReadStatus,
    changed: () => setLocalReadVisibilityRevision(revision => revision + 1),
  });
  const [readSyncOnline, setReadSyncOnline] = createSignal(typeof navigator === 'undefined' || navigator.onLine !== false);
  onMount(() => {
    const online = () => { setReadSyncOnline(true); readSync.setAvailable(true, true); };
    const offline = () => { setReadSyncOnline(false); readSync.setAvailable(false); };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    onCleanup(() => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); });
  });
  let readSyncRuntimeID = props.adapter.runtime.runtime_id;
  createEffect(() => {
    const runtimeID = props.adapter.runtime.runtime_id;
    if (runtimeID !== readSyncRuntimeID) { readSync.reset(); readSyncRuntimeID = runtimeID; }
    readSync.setAvailable(readSyncOnline());
  });
  const threadItemSignature = (t: FlowerThreadSnapshot): string => {
    const visibleThread = threadWithLocalReadVisibility(t);
    const stableLiveSidebar = SIDEBAR_STABLE_LIVE_STATUSES.has(t.status);
    return [
      t.thread_id,
      t.status,
      JSON.stringify(t.cancellation ?? null),
		flowerThreadDisplayTitle(t, copy().threadList.untitled),
      String(Number(t.pinned_at_ms ?? 0) > 0),
      String(Number(t.pinned_at_ms ?? 0)),
      String(t.pin_rank ?? 0),
      String(t.created_at_ms),
      String(t.interaction_at_ms ?? 0),
      t.active_run_id ?? '',
      t.source_label ?? '',
      t.model_id ?? '',
      t.target_labels?.join('\x1e') ?? '',
      t.working_dir ?? '', t.project_dir ?? '',
      t.read_only_reason ?? '', t.summary_unavailable?.code ?? '',
      stableLiveSidebar ? 'live' : String(visibleThread.read_status.is_unread),
      stableLiveSidebar ? 'live' : String(flowerThreadActivityRevision(t.read_status.snapshot)),
    ].join('\x1f');
  };
  const sidebarItemSignature = (t: FlowerThreadListItem): string => [
    t.thread_id,
    t.status,
    JSON.stringify(t.cancellation ?? null),
    t.title,
    String(t.pinned),
    String(t.pinned_at_ms ?? 0),
    String(t.pin_rank ?? 0),
    String(t.created_at_ms),
    String(t.interaction_at_ms ?? 0),
    t.active_run_id ?? '',
    t.source_label,
    t.model_id,
    t.target_labels.join('\x1e'),
    t.working_dir, t.project_dir,
    t.read_only_reason ?? '', t.summary_unavailable?.code ?? '',
    SIDEBAR_STABLE_LIVE_STATUSES.has(t.status) ? 'live' : String(t.read_status.is_unread),
    SIDEBAR_STABLE_LIVE_STATUSES.has(t.status) ? 'live' : String(flowerThreadActivityRevision(t.read_status.snapshot)),
  ].join('\x1f');
  const threadItems = createMemo(() => {
    localReadVisibilityRevision();
		return projectThreadPins(threads()).map((t) => {
      const visibleThread = threadWithLocalReadVisibility(t);
      const sig = threadItemSignature(visibleThread);
      const cached = threadItemCache.get(t.thread_id);
      if (cached && cached.sig === sig) {
			return cached.item;
      }
      const item = projectFlowerThreadListItem(visibleThread, copy().threadList.untitled);
      threadItemCache.set(t.thread_id, { item, sig });
			return item;
    });
  });
  // Stable sidebar list items: only updates when sidebar-visible fields change.
  // Detail refreshes can update the selected thread transcript frequently; the
  // sidebar must not receive a new item array unless its own visible model changed.
  const [sidebarListItems, setSidebarListItems] = createSignal<ReturnType<typeof threadItems>>([]);
  let lastSidebarListSignature: string | null = null;
  createEffect(() => {
    const items = threadItems();
    const signature = items.map(sidebarItemSignature).join('\x1d');
    if (signature === lastSidebarListSignature) return;
    lastSidebarListSignature = signature;
    setSidebarListItems(items);
  });
  const [retryNow, setRetryNow] = createSignal(Date.now());
  const [viewerBaselineEpoch, setViewerBaselineEpoch] = createSignal<number>();
  const sidebarFront = createFlowerFrontRows(sidebarListItems, () => props.threadListPreferenceScope ?? props.adapter.runtime.runtime_id,
    () => props.threadListPreferenceStorage, () => viewerBaselineEpoch() !== undefined && threadListState() === 'ready');
  let publishedIslandEpoch: number | undefined;
  const islandRows = createMemo<readonly FlowerIslandRow[]>(() => {
    if (!props.onIslandRows || viewerBaselineEpoch() === undefined) return [];
    localReadVisibilityRevision();
    const recentThreads = [...threads()].sort((left, right) =>
      threadSnapshotRevision(right) - threadSnapshotRevision(left) || left.thread_id.localeCompare(right.thread_id));
    return recentThreads.map(thread => ({ id: thread.thread_id,
      title: flowerThreadDisplayTitle(thread, copy().threadList.untitled), status: thread.status,
      unread: threadWithLocalReadVisibility(thread).read_status.is_unread,
      queued: (thread.queued_turn_count ?? thread.queued_turns?.length ?? 0) > 0,
    }));
  }, [], { equals: sameFlowerIslandRows });
  createEffect(() => {
    const epoch = viewerBaselineEpoch();
    if (epoch === undefined || !props.onIslandRows) return;
    props.onIslandRows(islandRows(), publishedIslandEpoch !== epoch);
    publishedIslandEpoch = epoch;
  });
  const companionThreadItems = createMemo<readonly FlowerCompanionThreadListItem[]>(() => {
    if (!props.onPresenceChange && !threadSwitcherOpen()) return [];
    localReadVisibilityRevision();
    companionRunRevision();
    const cache = threadCache();
    return projectThreadPins(threads()).map((summary) => {
      const visibleSummary = threadWithLocalReadVisibility(summary);
      const item = projectFlowerThreadListItem(visibleSummary, copy().threadList.untitled);
      const detail = cache.views.get(summary.thread_id)?.thread;
      const activeRunID = trimString(summary.active_run_id);
      const matchingActiveDetail = detail?.status === 'running'
        && trimString(detail.active_run_id) === activeRunID
        ? detail
        : undefined;
      const matchingFailedDetail = summary.status === 'failed' && detail?.status === 'failed'
        ? detail
        : undefined;
      const liveTail = matchingActiveDetail
        ? projectFlowerCompanionLiveTail(matchingActiveDetail, liveProgressLabel)
        : null;
      const runGeneration = activeRunID
        ? companionRunTracker.generationFor(summary.thread_id, activeRunID)
        : undefined;
      const errorText = matchingFailedDetail ? presentRunError(matchingFailedDetail.error, false) : '';
      return {
        ...item,
        queued_turn_count: summary.queued_turn_count ?? summary.queued_turns?.length ?? 0,
        ...(activeRunID ? { active_run_id: activeRunID } : {}),
        ...(runGeneration !== undefined ? { run_generation: runGeneration } : {}),
        ...(liveTail ? {
          progress_text: liveTail.text,
          progress_kind: liveTail.kind,
          progress_identity: liveTail.identity,
        } : {}),
        ...(errorText ? { error_text: errorText } : {}),
      };
    });
  });
  let lastCompanionPresenceSignature = '';
  createEffect(() => {
    if (!props.onPresenceChange) return;
    const presence = projectFlowerCompanionPresence(
      companionThreadItems(),
      true,
      companionRunReceipt(),
    );
    const signature = JSON.stringify(presence);
    if (signature === lastCompanionPresenceSignature) return;
    lastCompanionPresenceSignature = signature;
    props.onPresenceChange?.(presence);
  });

  const closeThreadSwitcher = (restoreFocus = false) => {
    setThreadSwitcherOpen(false);
    setThreadSwitcherQuery('');
    if (restoreFocus) queueMicrotask(() => { if (!threadSwitcherOpen()) threadSwitcherTriggerRef?.focus({ preventScroll: true }); });
  };
  createEffect(() => {
    if (!threadSwitcherOpen() || threadSwitcherPresence.state() !== 'open') return;
    const frame = requestAnimationFrame(() => {
      if (deepActiveElement(document) === threadSwitcherTriggerRef || deepActiveElement(document) === document.body) {
        threadSwitcherPanelRef?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
      }
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  createEffect(() => {
    if (!threadSwitcherOpen()) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = composedEventTarget(event) as Node | null;
      if (!target || threadSwitcherRef?.contains(target) || threadSwitcherTriggerRef?.contains(target)) return;
      closeThreadSwitcher(false);
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    onCleanup(() => window.removeEventListener('pointerdown', handlePointerDown, true));
  });

  useOverlayMask({
    open: subagentDropdownPresence.mounted,
    root: () => subagentDropdownRef,
    containsTarget: target => target instanceof Node && Boolean(subagentTriggerRef?.contains(target) || subagentDropdownRef?.contains(target)),
    onClose: () => setSubagentDropdownOpen(false),
    onInteractOutside: () => setSubagentDropdownOpen(false),
    onEscapeOutside: () => closeSubagentDropdown(true),
    lockBodyScroll: false, trapFocus: false, autoFocus: false, restoreFocus: false,
    blockHotkeys: false, closeOnEscape: 'inside', escapeKeyPhase: 'bubble',
  });
  createEffect(() => {
    if (!subagentDropdownOpen() || subagentDropdownPresence.state() !== 'open') return;
    const focusFrame = window.requestAnimationFrame(() => {
      (subagentDropdownRows()[0] ?? subagentDropdownRef)?.focus({ preventScroll: true });
    });
    onCleanup(() => window.cancelAnimationFrame(focusFrame));
  });

  createEffect(() => {
    if (!permissionMenuOpen()) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = composedEventTarget(event) as Node | null;
      if (!target) return;
      if (permissionTrigger()?.contains(target) || permissionMenuRef?.contains(target)) return;
      closePermissionMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closePermissionMenu(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    onCleanup(() => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    });
  });

  createEffect(() => {
    if (!permissionMenuOpen()) return;
    if (!composerPermissionInteractive()) {
      closePermissionMenu(false);
    }
  });

  createEffect(() => {
    if (!modelMenuOpen()) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = composedEventTarget(event) as Node | null;
      if (!target) return;
      if (modelTrigger()?.contains(target) || modelMenuRef?.contains(target)) return;
      closeModelMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeModelMenu(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    onCleanup(() => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    });
  });

  const renameOriginalTitle = createMemo(() => threads().find((thread) => thread.thread_id === renameThreadID())?.title ?? '');
  const renameUnchanged = createMemo(() => trimString(renameDraft()) === trimString(renameOriginalTitle()));
  const [modelDirectory, setModelDirectory] = createSignal<FlowerModelDirectory | null>(null);
  const composerCatalog = createMemo(() => flowerComposerModelCatalog(modelDirectory(), copy()));
  const currentModelID = createMemo(() => trimString(modelDirectory()?.current_model_id) || trimString(snapshot()?.model_profile?.current_model_id));
  const selectedComposerModelID = createMemo(() => {
    const pending = pendingModelPatch();
    const threadID = trimString(selectedThreadID());
    if (pending && threadID && pending.threadID === threadID && !composerCatalog().providerDisabled(pending.previous)) return pending.requested;
    const thread = selectedThreadSettings();
    const threadModelID = thread?.thread_id === trimString(selectedThreadID())
      ? trimString(thread.model_id)
      : '';
    if (threadID) return threadModelID;
    return trimString(currentComposerSessionDraft().modelIDOverride)
      || trimString(newConversationDefaults()?.model_id)
      || currentModelID();
  });
  let attachmentCapabilitySequence = 0;
  createEffect(() => {
    const sessionKey = currentComposerSessionKey();
    const modelID = selectedComposerModelID();
    const controller = attachmentControllerFor(sessionKey);
    const sequence = ++attachmentCapabilitySequence;
    if (!modelID || !props.adapter.loadAttachmentCapability || !props.adapter.uploadAttachment) return;
    if (controller.snapshot().capability?.model_id !== modelID) controller.setCapability(null);
    void loadComposerAttachmentCapability(modelID).then((capability) => {
      if (
        surfaceDisposed || sequence !== attachmentCapabilitySequence
        || currentComposerSessionKey() !== sessionKey
        || selectedComposerModelID() !== modelID
      ) return;
      if (capability.model_id === modelID) controller.setCapability(capability);
      else controller.markCapabilityUnavailable();
    }).catch(() => {
      if (!surfaceDisposed && sequence === attachmentCapabilitySequence && currentComposerSessionKey() === sessionKey) {
        controller.markCapabilityUnavailable();
      }
    });
  });
  const catalogModelOptions = () => composerCatalog().options;
  const selectedProviderDisabled = createMemo(() => composerCatalog().providerDisabled(selectedComposerModelID()));
  const currentModelLabel = createMemo(() => catalogModelOptions().find(model => model.id === currentModelID())?.label || currentModelID() || copy().chat.noModelSelected);
  const reasoningControlLabel = createMemo(() => trimString(copy().chat.reasoningLabel) || DEFAULT_FLOWER_SURFACE_COPY.chat.reasoningLabel);
  const selectedThreadModelLabel = createMemo(() => {
    const threadModelID = acceptedComposerSettings()?.model_id ?? selectedComposerModelID();
    if (!threadModelID) return currentModelLabel();
    const catalogModel = catalogModelOptions().find((option) => option.id === threadModelID);
    if (catalogModel) return catalogModel.label;
    return threadModelID;
  });
  const threadSnapshotModelOption = createMemo<ComposerModelOption | null>(() => {
    const threadModelID = trimString(selectedThread()?.model_id) || selectedComposerModelID();
    if (!threadModelID || catalogModelOptions().some((option) => option.id === threadModelID)) return null;
    return {
      id: threadModelID,
      label: threadModelID,
      source: 'thread_snapshot',
      group: copy().settings.dialog.catalog.unavailableModel,
      disabled: true,
    };
  });
  const modelSelectOptions = createMemo(() => {
    const options = composerCatalog().choices;
    const threadSnapshot = threadSnapshotModelOption();
    return threadSnapshot && !composerCatalog().providerDisabled(threadSnapshot.id) ? [threadSnapshot, ...options] : options;
  });
  const selectedModelOption = createMemo(() => catalogModelOptions().find((option) => option.id === selectedComposerModelID()) ?? null);
  // Retain the closing view while the confirmed composer selection changes.
  const menuSelectedModelID = createMemo<string>(previous => modelMenuPresence.mounted() && !modelMenuOpen() && previous !== undefined ? previous : selectedComposerModelID());
  const menuModelOptions = createMemo<readonly (ComposerModelOption & { aliases: readonly string[] })[]>(previous => modelMenuPresence.mounted() && !modelMenuOpen() && previous ? previous : flowerMenuModels(modelSelectOptions(), menuSelectedModelID(), modelQuery()));
  const groupedModelOptions = createMemo(() => {
    const groups = new Map<string, ComposerModelOption[]>();
    for (const model of menuModelOptions()) {
      const key = `${model.source}/${model.group}`;
      groups.set(key, [...(groups.get(key) ?? []), model]);
    }
    return [...groups.values()].map((options) => ({ label: options[0].group, options, source: options[0].source }));
  });
  const selectedReasoningCapability = createMemo(() => {
    const thread = selectedThreadSettings();
    const model = selectedModelOption();
    if (model?.reasoningCapability) return model.reasoningCapability;
    return thread?.reasoning_capability ?? null;
  });
  const composerReasoningLoading = createMemo(() => Boolean(selectedThreadID() && !selectedThreadSettings()));
  const composerReasoningSelection = createMemo(() => {
    if (composerReasoningLoading()) return undefined;
    const draft = currentComposerSessionDraft();
    const explicit = !draft.reasoningModelID || draft.reasoningModelID === selectedComposerModelID()
      ? draft.reasoningOverride : undefined;
    const selection = selectedThreadID()
      ? selectedThreadSettings()?.reasoning_selection
      : explicit ?? newConversationDefaults()?.reasoning_by_model[selectedComposerModelID()];
    return normalizeFlowerReasoningSelection(selection)
      ?? normalizeFlowerReasoningSelection(selectedModelOption()?.defaultReasoningSelection)
      ?? defaultReasoningSelectionForCapability(selectedReasoningCapability());
  });
  const displayedReasoningCapability = createMemo(() => {
    const submitted = acceptedComposerSettings();
    return submitted ? catalogModelOptions().find(option => option.id === submitted.model_id)?.reasoningCapability : selectedReasoningCapability();
  });
  const displayedReasoningLoading = createMemo(() => composerReasoningLoading() && !acceptedComposerSettings());
  const composerReasoningVisible = createMemo(() => reasoningCapabilityHasPresentation(displayedReasoningCapability()));
  const composerReasoningEnabled = createMemo(() => reasoningCapabilitySupportsControl(selectedReasoningCapability()));
  // Preserve a new draft's inherited/explicit intent even when capability has
  // changed. Admission must reject it, not silently use a different preference.
  const composerLaunchReasoningSelection = createMemo(() => !selectedThreadID()
    ? composerReasoningSelection() ?? { level: 'default' as const }
    : composerReasoningEnabled() ? composerReasoningSelection() : undefined);
  const modelPatchPending = createMemo(() => {
    const pending = pendingModelPatch();
    if (!pending) return false;
    const threadID = selectedThreadID();
    return threadID ? pending.threadID === threadID : pending.threadID === pendingDraftKey();
  });
  const composerModelInteractive = createMemo(() => (
    settingsReady()
    && selectedThreadPreferenceEditable()
    && !pendingReasoningThreadIDs().has(trimString(selectedThreadID()))
    && (!selectedThreadID() || typeof props.adapter.setThreadModel === 'function')
  ));
  const composerReasoningInteractive = createMemo(() => (
    settingsReady()
    && composerReasoningEnabled()
    && !composerReasoningLoading()
    && !pendingReasoningThreadIDs().has(trimString(selectedThreadID()))
    && !modelPatchPending()
    && selectedThreadPreferenceEditable()
    && (!selectedThreadID() || typeof props.adapter.setThreadReasoningSelection === 'function')
  ));
  const modelSource = createMemo(() => modelDirectory() ? flowerDirectoryDesktopStatus(modelDirectory()!) ?? null : null);
  const modelOptionReady = (option: ComposerModelOption | null | undefined): boolean => Boolean(option
    && catalogModelOptions().some(model => model.id === option.id && !model.disabled && !model.pending));
  const readyForChat = createMemo(() => !modelPatchPending() && !selectedProviderDisabled() && modelOptionReady(selectedModelOption()));
  const anyModelReady = createMemo(() => composerCatalog().choices.some(option => !option.disabled));
  const selectedModelNeedsAttention = createMemo(() => Boolean(snapshot() && selectedComposerModelID()
    && !modelPatchPending() && !readyForChat() && !selectedModelOption()?.pending));
  const unavailablePlatformCatalog = createMemo(() => modelDirectory()?.sources.some(source => source.kind === 'platform' && source.state === 'unavailable') ?? false);
  const selectedModelAvailabilityMessage = createMemo(() => selectedProviderDisabled() ? copy().chat.modelUnavailableProviderDisabled : selectedModelOption()?.unavailableReason
    ?? (unavailablePlatformCatalog() && selectedComposerModelID().startsWith('platform/') ? copy().chat.modelsCheckFailed : copy().chat.modelsUnavailable));
  const unavailableModelSource = createMemo<UnavailableFlowerModelSourceStatus | null>(() => {
    const source = modelSource();
    if (source && (source.state === 'not_configured' || source.state === 'empty') && snapshot()?.model_profile) return null;
    return source && source.state !== 'ready' ? source : null;
  });
  const modelSourceStatusMessage = createMemo(() => {
    const source = unavailableModelSource();
    const recovery = props.adapter.modelSourceRecovery;
    return source && recovery ? trimString(recovery.describe(source)) : '';
  });
  const noModelProfileSetupActions = createMemo(() => {
    const recovery = props.adapter.modelSourceRecovery;
    const source = modelSource();
    if (!recovery || snapshot()?.model_profile || (source && source.state !== 'not_configured' && source.state !== 'empty')) return [];
    return [
      { id: 'local_settings' as const, action: recovery.localSettings },
      ...(recovery.remoteSettings ? [{ id: 'remote_settings' as const, action: recovery.remoteSettings }] : []),
    ];
  });
  const modelSourceRecoveryAction = (
    status: UnavailableFlowerModelSourceStatus,
  ): readonly Readonly<{ id: FlowerModelSourceRecoveryActionID; action: FlowerSurfaceAction }>[] => {
    const recovery = props.adapter.modelSourceRecovery;
    if (!recovery) return [];
    if ((status.state === 'not_configured' || status.state === 'empty') && !snapshot()?.model_profile) {
      return noModelProfileSetupActions();
    }
    if (status.state === 'unsupported') {
      return [{ id: 'runtime_settings', action: recovery.runtimeSettings }];
    }
    if (status.state === 'missing_keys') return [{ id: 'local_settings', action: recovery.localSettings }];
    return [{ id: 'connection_center', action: recovery.connectionCenter }];
  };
  const currentHandlerDecision = createMemo(() => {
    const state = handlerState();
    return 'decision' in state ? state.decision : null;
  });
  const handlerAllowsSubmitIntent = createMemo(() => {
    const state = handlerState();
    if (state.status === 'blocked' || state.status === 'failed') return false;
    if (state.status !== 'ready') return true;
    const decision = state.decision;
    return !!decision?.selected_handler && !decision.blocker && decision.route !== 'blocked';
  });
  const handlerNotice = createMemo(() => {
    const state = handlerState();
    if (state.status === 'blocked' && readyForChat()) {
      return { title: copy().chat.handlerBlockedTitle, message: state.message };
    }
    if (state.status === 'failed') {
      return { title: copy().chat.handlerStartFailedTitle, message: state.message };
    }
    return null;
  });
  const needsSetup = createMemo(() => !!snapshot() && !anyModelReady());
  const showSetupWelcome = createMemo(() => {
    const source = unavailableModelSource();
    return needsSetup() && catalogModelOptions().length === 0 && !unavailablePlatformCatalog() && !selectedThreadID() && !snapshot()?.model_profile?.providers.length
      && (!source || source.state === 'not_configured' || source.state === 'empty');
  });
  const companionCompactComposer = createMemo(() => (
    presentation() === 'companion'
    && !props.embeddedConversation
    && !companionCollapsed()
    && !selectedInputRequest()
    && !selectedThreadReadOnly()
    && !selectedComposerApprovalDisplayAction()
    && !selectedThreadDetailPending()
    && !surfaceWarmupActive()
  ));

  const composerControlIDs = createMemo<readonly FlowerComposerControlID[]>(() => {
    if (bottomActionMode() !== 'chat') return [];
    if (selectedThreadReadOnly()) return ['permission', 'read_only'];
    return [
      'permission',
      'model_reasoning',
    ];
  });
  const composerControlWidth = (ids: readonly FlowerComposerControlID[]): number => {
    if (ids.length === 0) return 0;
    const layout = composerControlLayout();
    const controlsWidth = ids.reduce((total, id) => total + Math.max(0, layout.itemWidths[id] ?? 0), 0);
    const controlGaps = Math.max(0, ids.length - 1) * FLOWER_COMPOSER_CONTROL_GAP_PX;
    return controlsWidth + controlGaps;
  };
  const composerOverflowControlIDs = createMemo<readonly FlowerComposerControlID[]>(() => {
    const ids = composerControlIDs();
    if (presentation() === 'companion' && !props.embeddedConversation) return ids;
    const availableWidth = composerControlLayout().availableWidth;
    const overflow = new Set<FlowerComposerControlID>();
    if (mobileInteraction() && ids.includes('permission')) overflow.add('permission');
    for (const id of FLOWER_COMPOSER_CONTROL_OVERFLOW_ORDER) {
      const inlineIDs = ids.filter((candidate) => !overflow.has(candidate));
      if (availableWidth === null || (availableWidth > 0 && composerControlWidth(inlineIDs) <= availableWidth)) break;
      if (ids.includes(id)) overflow.add(id);
    }
    return FLOWER_COMPOSER_CONTROL_ORDER.filter((id) => overflow.has(id));
  });
  const composerInlineControlIDs = createMemo<readonly FlowerComposerControlID[]>(() => {
    const overflow = new Set(composerOverflowControlIDs());
    return composerControlIDs().filter((id) => !overflow.has(id));
  });
  const setComposerControlLayoutIfChanged = (next: FlowerComposerControlLayout) => {
    const previous = composerControlLayout();
    const ids = FLOWER_COMPOSER_CONTROL_ORDER;
    const same = previous.availableWidth === next.availableWidth
      && ids.every((id) => (previous.itemWidths[id] ?? 0) === (next.itemWidths[id] ?? 0));
    if (!same) setComposerControlLayout(next);
  };
  const measureComposerControls = () => {
    // Hidden cached pages have no layout box. Keep their last visible toolbar
    // allocation; a visible zero-width box must still move controls into More.
    if ((composerControlLayout().availableWidth ?? 0) > 0
      && composerControlsViewportRef?.getClientRects().length === 0) return;
    const viewportWidth = Math.ceil(
      composerControlsViewportRef?.getBoundingClientRect().width
        || composerControlsViewportRef?.clientWidth
        || 0,
    );
    const itemWidths: Partial<Record<FlowerComposerControlID, number>> = {};
    for (const id of FLOWER_COMPOSER_CONTROL_ORDER) {
      const node = composerControlsMeasureRef?.querySelector<HTMLElement>(`[data-flower-composer-control-measure="${id}"]`);
      const width = Math.ceil(node?.getBoundingClientRect().width || node?.offsetWidth || 0);
      if (width > 0) itemWidths[id] = width;
    }
    setComposerControlLayoutIfChanged({
      availableWidth: viewportWidth,
      itemWidths,
    });
  };
  let composerControlMeasureFrame = 0;
  const scheduleComposerControlMeasure = () => {
    if (typeof window === 'undefined') return;
    if (composerControlMeasureFrame) return;
    composerControlMeasureFrame = window.requestAnimationFrame(() => {
      composerControlMeasureFrame = 0;
      measureComposerControls();
    });
  };
  createEffect(() => {
    currentComposerSessionKey();
    if (initialConversationPending()) return;
    scheduleComposerControlMeasure();
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => scheduleComposerControlMeasure());
    if (composerControlsViewportRef) resizeObserver?.observe(composerControlsViewportRef);
    if (composerControlsMeasureRef) resizeObserver?.observe(composerControlsMeasureRef);
    const onResize = () => scheduleComposerControlMeasure();
    window.addEventListener('resize', onResize);
    onCleanup(() => {
      if (composerControlMeasureFrame) {
        window.cancelAnimationFrame(composerControlMeasureFrame);
        composerControlMeasureFrame = 0;
      }
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
    });
  });
  createEffect(() => {
    void composerControlIDs().join('|');
    void composerPermissionType();
    void composerPermissionCopy()?.label;
    void selectedThreadModelLabel();
    void selectedModelNeedsAttention();
    void selectedProviderDisabled();
    void composerReasoningEnabled();
    void composerReasoningSelection();
    void selectedThreadReadOnlyDisplay();
    scheduleComposerControlMeasure();
  });
  createEffect(() => {
    const overflow = composerOverflowControlIDs();
    if (overflow.length === 0) setComposerMoreOpen(false);
    else if ((modelMenuOpen() && overflow.includes('model_reasoning'))
      || (permissionMenuOpen() && overflow.includes('permission'))) setComposerMoreOpen(true);
  });
  const closeComposerMore = (restoreFocus: boolean) => {
    const closingPanel = composerMorePanelRef;
    setComposerMoreOpen(false);
    if (restoreFocus) {
      queueMicrotask(() => {
        // Restore after responsive controls settle; a newer focus choice wins.
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          const active = deepActiveElement(document);
          if (!composerMoreOpen() && composerMoreTrigger()?.isConnected
            && (!active || active === document.body || closingPanel?.contains(active))) {
            composerMoreTrigger()!.focus({ preventScroll: true });
          }
        }));
      });
    }
  };
  createEffect(() => {
    if (!composerMoreOpen() || composerMorePresence.state() !== 'open') return;
    const focusFrame = requestAnimationFrame(() => {
      const panel = composerMorePanelRef;
      if (!panel || !composerMoreOpen() || modelMenuOpen() || permissionMenuOpen()) return;
      const target = panel.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? panel;
      target.focus({ preventScroll: true });
    });
    const onPointerDown = (event: PointerEvent) => {
      const target = composedEventTarget(event) as Node | null;
      if (composerMoreTrigger()?.contains(target) || composerMorePanelRef?.contains(target) || modelMenuRef?.contains(target) || permissionMenuRef?.contains(target) || reasoningMenuRef?.contains(target)) return;
      closeComposerMore(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (permissionMenuOpen() || modelMenuOpen() || (reasoningMenuRef?.isConnected && !reasoningMenuRef.inert)) return;
      event.preventDefault();
      closeComposerMore(true);
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = composedEventTarget(event) as Node | null;
      if (composerMoreTrigger()?.contains(target) || composerMorePanelRef?.contains(target) || modelMenuRef?.contains(target) || permissionMenuRef?.contains(target) || reasoningMenuRef?.contains(target)) return;
      closeComposerMore(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    onCleanup(() => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
    });
  });

  const handlerStateFromDecision = (decision: FlowerRouterDecision): FlowerHandlerResolutionState => {
    if (decision.selected_handler && !decision.blocker && decision.route !== 'blocked') {
      return { status: 'ready', decision };
    }
    return {
      status: 'blocked',
      decision,
      message: trimString(decision.blocker?.message) || trimString(decision.primary_message) || copy().chat.handlerBlockedTitle,
    };
  };

  let handlerDecisionRequest: Readonly<{ key: string; token: object; promise: Promise<FlowerRouterDecision> }> | null = null;
  const resolveHandlerDecision = (requestedHandlerID?: string, previousDecision?: FlowerRouterDecision | null): Promise<FlowerRouterDecision> => {
    const baseDecision = previousDecision ?? currentHandlerDecision();
    const key = [
      trimString(requestedHandlerID),
      trimString(baseDecision?.decision_scope.client_surface),
      trimString(baseDecision?.decision_scope.context_envelope_id),
    ].join('\x00');
    if (handlerDecisionRequest?.key === key) return handlerDecisionRequest.promise;
    setHandlerState({ status: 'resolving', decision: baseDecision });
    const token = {};
    const requestPromise = (async () => {
      try {
        const next = await props.adapter.resolveHandler({
          thread_kind: 'chat',
          client_surface: baseDecision?.decision_scope.client_surface || 'flower_surface',
          ...(baseDecision?.decision_scope.context_envelope_id ? { context_envelope_id: baseDecision.decision_scope.context_envelope_id } : {}),
          ...(trimString(requestedHandlerID) ? { requested_handler_id: trimString(requestedHandlerID) } : {}),
        });
        if (handlerDecisionRequest?.token === token) setHandlerState(handlerStateFromDecision(next));
        return next;
      } catch (error) {
        const message = getErrorMessage(error);
        if (handlerDecisionRequest?.token === token) {
          setHandlerState({ status: 'failed', decision: baseDecision, message });
        }
        throw new Error(message);
      } finally {
        if (handlerDecisionRequest?.token === token) handlerDecisionRequest = null;
      }
    })();
    handlerDecisionRequest = { key, token, promise: requestPromise };
    return requestPromise;
  };

  let pinCommandRunning = false;
  let activePinCommand: ThreadPinCommand | undefined;
  let pinRefreshRunning = false;
  let pinRefreshNeeded = false;
  let pinRefreshNotify = false;
  const reconcileThreadPins = async (saved: boolean) => {
    pinRefreshNeeded = true;
    pinRefreshNotify ||= saved;
    if (pinRefreshRunning) return;
    pinRefreshRunning = true;
    const generation = pinMutationGeneration;
    try {
      while (pinRefreshNeeded && generation === pinMutationGeneration) {
        pinRefreshNeeded = false;
        const notifyFailure = pinRefreshNotify;
        pinRefreshNotify = false;
        try {
          // Coalesce post-command reads independently of writes and interaction.
          const summaries = await loadFlowerThreadList(props.adapter);
          if (generation !== pinMutationGeneration) return;
          setThreadCache(cache => cache.replaceSummaries(summaries.filter(thread => !retiredThreadIDs.has(thread.thread_id))));
        } catch {
          if (generation === pinMutationGeneration && notifyFailure) notifyThreadActionError(copy().threadList.pinRefreshFailed);
        }
      }
    } finally {
      pinRefreshRunning = false;
    }
  };
  const drainThreadPins = async () => {
    if (pinCommandRunning) return;
    pinCommandRunning = true;
    const generation = pinMutationGeneration;
    let saved = false;
    try {
      while (pinCommands().length && generation === pinMutationGeneration) {
        const command = pinCommands()[0];
        activePinCommand = command;
        try {
          // Serialize relative moves and membership changes, never the UI or list read.
          const result = command.kind === 'pin'
            ? await props.adapter.setThreadPinned!(command.threadID, command.pinned)
            : await props.adapter.movePinnedThread!(command.threadID, command.position);
          if (generation !== pinMutationGeneration) return;
          saved = true;
          batch(() => {
            setPinMutation(previous => {
              const next = new Map(previous);
              for (const pin of result) {
                if (!next.has(pin.thread_id) || next.get(pin.thread_id)!.settings_revision < pin.settings_revision) next.set(pin.thread_id, pin);
              }
              return next;
            });
            setPinCommands(previous => previous.slice(1));
          });
        } catch (error) {
          if (generation !== pinMutationGeneration) return;
          // Remove only the failed intent, then replay later intents over current facts.
          setPinCommands(previous => previous.slice(1));
          notifyThreadActionError(copy().threadList.pinUpdateFailed + ' ' + getErrorMessage(error));
        }
      }
    } finally {
      activePinCommand = undefined;
      pinCommandRunning = false;
      if (generation === pinMutationGeneration) void reconcileThreadPins(saved);
    }
  };
  const enqueueThreadPin = (command: ThreadPinCommand) => {
    setPinCommands(previous => {
      const last = previous.at(-1);
      // Unsent adjacent toggles need only the latest requested membership.
      return command.kind === 'pin' && last?.kind === 'pin' && last !== activePinCommand && last.threadID === command.threadID
        ? [...previous.slice(0, -1), { ...command, wasPinned: last.wasPinned }]
        : [...previous, command];
    });
    void drainThreadPins();
  };
  const toggleThreadPin = (item: FlowerThreadListItem) => {
    if (!props.adapter.setThreadPinned) return;
    const current = sidebarListItems().find(thread => thread.thread_id === item.thread_id);
    if (!current) return;
    enqueueThreadPin({ kind: 'pin', threadID: item.thread_id, pinned: !current.pinned, wasPinned: current.pinned, pinnedAt: Date.now() });
  };
  const movePinnedThread = (threadID: string, input: FlowerThreadPinPosition) => {
    if (!props.adapter.movePinnedThread) return;
    const items = sidebarListItems().filter(item => item.pinned).sort(comparePinnedFlowerThreads);
    const source = items.findIndex(item => item.thread_id === threadID);
    if (source < 0 || threadID === input.anchor_thread_id || !items.some(item => item.thread_id === input.anchor_thread_id)) return;
    items.splice(source, 1);
    const anchor = items.findIndex(item => item.thread_id === input.anchor_thread_id) + (input.placement === 'after' ? 1 : 0);
    if (anchor === source) return;
    enqueueThreadPin({ kind: 'move', threadID, position: input });
  };
  const reportThreadDetailDiagnostic = (
    threadID: string,
    stage: 'request_or_mapping' | 'current_projection' | 'cache_receive' | 'detail_not_converged',
    source: ThreadDetailSource,
    error: unknown,
    viewVersion = 0,
    acceptance?: Pick<ThreadDetailReceiveResult, 'runtimeState' | 'activityState' | 'settingsState'>,
  ) => {
    const cache = threadCache();
    const normalizedThreadID = trimString(threadID);
    const summary = cache.summaries.get(normalizedThreadID);
    const detail = cache.views.get(normalizedThreadID);
    console.error('Flower thread detail convergence failed.', {
      thread_id: normalizedThreadID,
      stage,
      source,
      summary_revision: threadSnapshotRevision(summary),
      detail_activity_revision: threadSnapshotRevision(detail?.thread),
      summary_settings_revision: threadSettingsRevision(summary),
      settings_revision: threadSettingsRevision(detail?.thread),
      content_revision: detail?.contentRevision,
      summary_status: summary?.status,
      detail_status: detail?.thread.status,
      summary_run_id: summary?.active_run_id,
      detail_run_id: detail?.thread.active_run_id,
      view_version: Math.max(0, Math.floor(Number(viewVersion || detail?.version) || 0)),
      ...(acceptance ? {
        runtime_state: acceptance.runtimeState,
        activity_state: acceptance.activityState,
        settings_state: acceptance.settingsState,
      } : {}),
      error: getErrorMessage(error),
      ...(error instanceof FlowerTurnPresentationError ? { error_code: error.code } : {}),
      ...flowerSyncFailureDiagnostic(error),
    });
  };

  const threadDetailUserError = (error: unknown): string => {
    const message = getErrorMessage(error);
    if (message === copy().chat.syncTimeout) return message;
    return message.startsWith('Flower contract error:')
      ? message
      : copy().chat.threadSyncFailed;
  };

  const reconcileRuntimeObservation = (current: TransportAdmissionObservation | undefined, initialCache: ReturnType<typeof createThreadCache>, threadID: string) => {
    let currentOutbox = transportOutbox();
    const repairEntry = current && currentOutbox.matchCurrent(current, { canConfirm: canConfirmOutboxEntry, requestKey: outboxRequestKey })
      .find(entry => entry.desktopRepair && entry.threadId === (selectedThreadID() || pendingDraftKey()) && !pendingThreadSelection());
    if (current) {
      for (const entry of currentOutbox.matchCurrent(current, { canConfirm: canConfirmOutboxEntry, requestKey: outboxRequestKey })) {
        if (!entry.input.thread_id) currentOutbox = currentOutbox.bindAcceptedThread(entry.requestId, threadID);
      }
    }
    const reconciliation = current
      ? currentOutbox.reconcile(current, { canConfirm: canConfirmOutboxEntry, requestKey: outboxRequestKey })
      : { outbox: currentOutbox, admitted: [] };
    let nextCache = initialCache;
    let selectionTransferred = false;
    const admittedHandoffs = reconciliation.admitted.flatMap((entry) => {
      if (!entry.desktopRepair && isSpecializedDraftKey(entry.threadId)) embeddedThreads.set(entry.threadId, threadID);
      const handoff = pendingAdmissionHandoffs.get(entry.requestId);
      if (!handoff) {
        if (entry.presentation === 'composer') consumeSubmittedComposerDraft(entry, threadID);
        return [];
      }
      if (isSpecializedDraftKey(handoff.sessionKey)) embeddedThreads.set(handoff.sessionKey, threadID);
      const transferDraftScope = Boolean(
        !selectionTransferred
        && isPendingDraftKey(handoff.sessionKey)
        && handoff.selectionSequence === threadLoadSequence
        && !nextCache.selectedId
      );
      if (transferDraftScope) {
        nextCache = nextCache.select(threadID);
        selectionTransferred = true;
      }
      return [{ entry, handoff, transferDraftScope }];
    });
    batch(() => {
      for (const entry of reconciliation.admitted) {
        outboxDraftRestorers.delete(entry.requestId);
        outboxOperations.delete(entry.requestId);
        if (readingTransport() && nextCache.selectedId === threadID && entry.presentation === 'composer' && !entry.operation && !entry.parentThreadId) {
          const requestKey = outboxRequestKey(entry, threadID);
          if (!current?.queue?.some(turn => turn.request_key === requestKey)) {
            setAdmittedPreview(previewKey(threadID, requestKey), { ...entry, threadId: threadID, delivery: 'accepted', terminalError: undefined, deliveryError: undefined });
          }
        }
      }
      for (const { entry, handoff, transferDraftScope } of admittedHandoffs) {
        handoff.settle(threadID, transferDraftScope);
        pendingAdmissionHandoffs.delete(entry.requestId);
      }
      setTransportOutbox(reconciliation.outbox);

      const retained = nextCache.views.get(threadID)?.thread;
      if (retained) reconcileInputDraft(threadID, retained.input_request);
      if (selectionTransferred) {
        setThreadLoadError('');
        setSidePanel('chat');
      }
      if (repairEntry) {
        beginThreadDetailDisplayCycle(threadID);
        nextCache = nextCache.select(threadID);
        setThreadLoadError('');
        setSidePanel('chat');
      }
    });
    return nextCache;
  };

  createEffect(() => {
    if (!transportOutbox().entries.size) return;
    for (const session of [mainReading, childReading]) {
      session.revision();
      const owner = session.current();
      if (!owner?.document.ready()) continue;
      const publishedRows = owner.document.publishedInputs();
      untrack(() => setThreadCache(cache => reconcileRuntimeObservation({ thread_id: owner.threadID, publishedRows }, cache, owner.threadID)));
    }
  });

  type ReadingGaps = { thread: string; leaf?: string; gaps: readonly HistoryReadingGap[] };
  const [mainReadingGaps, setMainReadingGaps] = createSignal<ReadingGaps>({ thread: '', gaps: [] });
  const [childReadingGaps, setChildReadingGaps] = createSignal<ReadingGaps>({ thread: '', gaps: [] });
  const prepareReadingGaps = (tid: string, current: FlowerRuntimeCurrentView | undefined, requestID?: string) => {
    if (!current?.window) return;
    const child = tid !== selectedThreadID() && tid === activeSubagentID();
    if (!child && tid !== selectedThreadID()) return;
    const scroll = child ? subagentDetailScroll : transcriptScroll;
    const viewport = scroll.viewport();
    const previous = threadCache().readingItemIDs(tid).flatMap(id => {
      const item = threadCache().runtimeItem(tid, id); return item ? [item] : [];
    });
    const retained = child ? childReadingGaps() : mainReadingGaps();
    const leaf = current.window.leaf_id;
    const priorGaps = retained.thread === tid ? retained.leaf === leaf ? retained.gaps : retained.gaps.map(({ beforeID, afterID, first, last, height }) => ({ beforeID, afterID, first, last, height })) : [];
    const virtualAnchor = measureHistoryGapAnchor(viewport, priorGaps, current.items);
    const interruption = scroll.userInterruptionRevision();
    return (cache: ReturnType<typeof createThreadCache>) => {
      const next = cache.readingItemIDs(tid).flatMap(id => { const item = cache.runtimeItem(tid, id); return item ? [item] : []; });
      // receiveThreadDetail owns one batch: membership is accepted, but the
      // old rows remain mounted until this pre-publication measurement ends.
      const heights = measureHistoryReadingHeights(viewport, previous, next);
      const gaps = historyReadingGaps(previous, next, priorGaps, heights, current.window?.skipped_range, current.window?.sequence_gaps, requestID, current.window?.folded_ranges);
      (child ? setChildReadingGaps : setMainReadingGaps)(value => retainEqualValue(value, { thread: tid, leaf, gaps }));
      if (virtualAnchor) queueMicrotask(() => {
        if (interruption !== scroll.userInterruptionRevision() || viewport !== scroll.viewport()) return;
        const row = [...viewport!.querySelectorAll<HTMLElement>('[data-flower-row-message-id]')].find(node => node.dataset.flowerRowMessageId === virtualAnchor.id);
        if (row) scroll.restoreReadingAnchor(row, virtualAnchor.top);
      });
    };
  };
  const renderSequenceHistoryGap = (id: string, child: boolean) => {
    const subscribed = (child ? childHistoryGaps : mainHistoryGaps).subscribe(id);
    const gap = createMemo(() => {
      const value = subscribed();
      if (value?.nested && (value.gap.folded || value.gap.requestGap)) return value.gap;
    });
    return <Show when={gap()}>{value => <div data-flower-history-gap
      data-flower-history-gap-before={value().beforeID} data-flower-history-gap-after={value().afterID}
      data-flower-history-gap-first={value().first} data-flower-history-gap-last={value().last}
      style={{ height: value().height + 'px', 'flex-shrink': '0' }}>

    </div>}</Show>;
  };

  const sequenceHistoryGap = (messageID: Accessor<string>, scroll: FlowerScrollTailController) =>
    <Show when={messageID()} keyed>{id => renderSequenceHistoryGap(id, scroll === subagentDetailScroll)}</Show>;

  const threadMatchesSurface = (thread: FlowerThreadSnapshot) => !thread.tessiven_canvas_id
    || thread.tessiven_canvas_id === props.embeddedConversation?.tessivenCanvasID;

  const settlingReplyScroll = (threadID: string, runID: string | undefined, facts?: Pick<FlowerRuntimeCurrentView, 'activity' | 'last_outcome'>) => {
    if (!runID || facts?.activity !== 'idle' || facts.last_outcome !== 'completed') return;
    const previous = threadCache().views.get(threadID)?.thread ?? threadCache().summaries.get(threadID);
    if (previous?.status !== 'running' || previous.current_execution?.run_id !== runID) return;
    if (threadID === selectedThreadID()) return transcriptScroll;
    if (threadID === activeSubagentID()) return subagentDetailScroll;
  };

  const receiveThreadDetail = (
    candidate: ThreadView,
    source: ThreadDetailSource,
    current?: FlowerRuntimeCurrentView,
    canonicalTitle = true,
    observation?: ThreadObservation,
    liveReceipt = source === 'live_current',
  ): ThreadDetailReceiveResult => batch(() => {
    if (!threadMatchesSurface(candidate.thread)) throw new Error(copy().chat.threadReference.unavailable);
    const threadID = trimString(candidate.thread.thread_id);
    if (!threadID || retiredThreadIDs.has(threadID)) {
      return {
        state: 'stale',
        runtimeState: 'stale',
        activityState: 'stale',
        settingsState: 'stale',
        thread: candidate.thread,
      };
    }
    const previous = threadCache().views.get(threadID)?.thread
      ?? threadCache().summaries.get(threadID);
    const settlingScroll = settlingReplyScroll(threadID, current?.run_id, current);
    const commitReadingGaps = prepareReadingGaps(threadID, current);
    const readingScroll = observation?.slot === 'child' ? subagentDetailScroll : transcriptScroll;
    if (observation && current?.window) readingScroll.preserveLayoutAnchor();
    let result: ReturnType<ReturnType<typeof createThreadCache>['receiveView']>;
    try {
      const summary = threadCache().summaries.get(threadID);
      const cache = threadCache();
      let runtimeCurrent = current;
      if (current?.window?.reading_page) {
        const { reading_page: _readingPage, ...window } = current.window;
        runtimeCurrent = { ...current, window };
      }
      const options = {
        current: runtimeCurrent,
        observation: current?.window ? observation : undefined,
        preserveSummary: source === 'summary_update'
          && (threadSnapshotRevision(summary) > (candidate.contentRevision ?? threadSnapshotRevision(candidate.thread))
            || threadSettingsRevision(summary) > threadSettingsRevision(candidate.thread)),
      };
      result = canonicalTitle ? cache.receiveView(candidate, options) : cache.receiveCurrent(candidate, options);
    } catch (error) {
      reportThreadDetailDiagnostic(threadID, 'cache_receive', source, error, candidate.version);
      throw error;
    }
    const {
      state,
      runtimeState,
      activityState,
      settingsState,
    } = result;
    if (runtimeState === 'accepted') {
      settlingScroll?.preserveReplyPosition();
      const page = current?.window?.opening_page;
      const edge = current?.items?.[0];
      const anchor = edge && result.cache.runtimeItem(threadID, edge.id);
      if (page && anchor && page.leaf_id === current?.window?.leaf_id && page.thread_id === threadID
        && page.leaf_id === result.cache.views.get(threadID)?.thread.history_window?.leaf_id) {
        result.cache.acceptHistoryPage(threadID, page, anchor);
      }
      recordTimelineReceipt(threadID, liveReceipt);
      commitReadingGaps?.(result.cache);
    }
    const retained = result.cache.views.get(threadID)?.thread ?? candidate.thread;
    let nextCache = runtimeState === 'stale' ? result.cache : reconcileRuntimeObservation(current, result.cache, threadID);
    for (const observation of result.observations ?? []) nextCache = reconcileRuntimeObservation(observation, nextCache, threadID);
    setThreadCache(nextCache);
    if (runtimeState !== 'stale' && current?.window?.reading_page) {
      (threadID === activeSubagentID() ? childReading : mainReading).acceptOpening(current.window.reading_page, current);
    }
    if (runtimeState === 'accepted') observeReading(threadID === activeSubagentID(), threadID, current?.window?.leaf_id, liveReceipt);
    if (observation && runtimeState === 'accepted') readingScroll.flushLayout();
    if (state !== 'accepted') return {
      state,
      runtimeState,
      activityState,
      settingsState,
      thread: retained,
    };
    const detailConverged = !needsThreadDetail(threadID, nextCache);
    if (runtimeState === 'accepted' && !stopThreadTargets.get(threadID)?.subtree && (retained.cancellation || !flowerThreadHasActiveTurnEvidence(retained))) {
      updateThreadIDMembership(setUnconfirmedStops, threadID, false);
      stopThreadTargets.delete(threadID);
    }
    if (detailConverged && createdForkThreadID() === threadID) setCreatedForkThreadID('');
    if (detailConverged && threadID === selectedThreadID()) setThreadLoadError('');

    if (runtimeState === 'accepted' && (
      previous
      && previous.model_id !== retained.model_id
      && !sameFlowerReasoningSelection(previous.reasoning_selection, retained.reasoning_selection)
    )) {
      notifySuccess(copy().chat.reasoningAdjusted);
    }
    if (runtimeState === 'accepted' && threadID === selectedThreadID()) {
      setTranscriptLayoutRevision((revision) => revision + 1);
    }
    return {
      state,
      runtimeState,
      activityState,
      settingsState,
      thread: retained,
    };
  });

  const receiveThreadView = (
    live: FlowerThreadView,
    source: ThreadDetailSource,
    requestEpoch: number,
  ): ThreadDetailReceiveResult => {
    if (!threadMatchesSurface(live.thread)) {
      throw new Error(copy().chat.threadReference.unavailable);
    }
    if (requestEpoch !== liveTransport.connectionEpoch()) return {
      state: 'stale', runtimeState: 'stale', activityState: 'stale', settingsState: 'stale',
      thread: threadCache().views.get(live.thread.thread_id)?.thread ?? live.thread,
    };
    if (!historyReadRevisions.has(live) && live.current.window && computerObserverID() && props.adapter.loadHistory && selectedThreadID() === live.thread.thread_id
      && threadCache().views.get(live.thread.thread_id)?.thread.history_window) {
      setThreadCache(cache => cache.replaceSummary(live.thread));
      void requestThreadDetail(live.thread.thread_id, 'user_action', true);
      return { state: 'unchanged', runtimeState: 'unchanged', activityState: 'unchanged', settingsState: 'unchanged',
        thread: threadCache().views.get(live.thread.thread_id)!.thread };
    }
    // Validate the complete presentation contract before this view can enter
    // the cache. Rendering must never be the first place malformed history is
    // discovered.
    buildFlowerTimelineEntries(live.thread);
    readSync.setAvailable(readSyncOnline(), true);
    const navigation = attentionNavigation();
    return batch(() => {
      const observation = historyReadRevisions.get(live);
      if (observation && (observation.epoch !== liveTransport.connectionEpoch() || observation.revision !== historyReadingRevision)) {
        return { state: 'stale', runtimeState: 'stale', activityState: 'stale', settingsState: 'stale',
          thread: threadCache().views.get(live.thread.thread_id)?.thread ?? live.thread } as const;
      }
      const result = receiveThreadDetail({
        thread: { ...live.thread, ...(navigation?.childThreadID === live.thread.thread_id ? { parent_thread_id: navigation.parentThreadID } : {}) },
        version: live.current.view_version,
      }, source, live.current, true, observation);
      if (observation) { historyReadRevisions.delete(live); acceptHistoryReading(observation.revision); }
      return result;
    });
  };
  let queuedTurnReorderSequence = 0;
  const queuedTurnReorderEnabled = () => Boolean(
    props.adapter.reorderQueuedTurns
    && !selectedThreadReadOnly()
    && !queuedTurnSendPending(trimString(selectedThreadID())) && !queueTakeBackPending().has(trimString(selectedThreadID()))
    && selectedCanonicalQueuedTurns().length > 1
    && !selectedThread()?.history_window?.control_continuations?.queued
  );
  const beginQueuedTurnDrag = (event: DragEvent & { currentTarget: HTMLDivElement }, queueID: string) => {
    if (!queuedTurnReorderEnabled()) {
      event.preventDefault();
      return;
    }
    const threadID = trimString(selectedThreadID());
    const orderedQueueIDs = selectedCanonicalQueuedTurns().map((turn) => trimString(turn.queue_id));
    const draggedQueueID = trimString(queueID);
    if (!threadID || queuedTurnSendPending(threadID) || !draggedQueueID || !orderedQueueIDs.includes(draggedQueueID)) {
      event.preventDefault();
      return;
    }
    if (!event.dataTransfer) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', draggedQueueID);
    setQueuedTurnReorder({
      threadID,
      draggedQueueID,
      originalQueueIDs: orderedQueueIDs,
      orderedQueueIDs,
      phase: 'dragging',
    });
  };
  const previewQueuedTurnDrop = (
    event: DragEvent & { currentTarget: HTMLDivElement },
    targetQueueID: string,
  ) => {
    const reorder = queuedTurnReorder();
    if (!reorder || reorder.phase !== 'dragging' || reorder.threadID !== selectedThreadID()) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.dataTransfer) return;
    event.dataTransfer.dropEffect = 'move';
    const bounds = event.currentTarget.getBoundingClientRect();
    const next = moveQueuedTurnID(
      reorder.orderedQueueIDs,
      reorder.draggedQueueID,
      targetQueueID,
      event.clientY >= bounds.top + bounds.height / 2,
    );
    if (next.every((queueID, index) => queueID === reorder.orderedQueueIDs[index])) return;
    setQueuedTurnReorder({ ...reorder, orderedQueueIDs: next });
  };
  const previewQueuedTurnDropAtEnd = (event: DragEvent & { currentTarget: HTMLDivElement }) => {
    if (event.target !== event.currentTarget) return;
    const reorder = queuedTurnReorder();
    if (!reorder || reorder.phase !== 'dragging' || reorder.threadID !== selectedThreadID()) return;
    event.preventDefault();
    if (!event.dataTransfer) return;
    event.dataTransfer.dropEffect = 'move';
    const next = [
      ...reorder.orderedQueueIDs.filter((queueID) => queueID !== reorder.draggedQueueID),
      reorder.draggedQueueID,
    ];
    if (next.every((queueID, index) => queueID === reorder.orderedQueueIDs[index])) return;
    setQueuedTurnReorder({ ...reorder, orderedQueueIDs: next });
  };
  const commitQueuedTurnReorder = (event: DragEvent) => {
    const reorder = queuedTurnReorder();
    if (!reorder || reorder.phase !== 'dragging' || reorder.threadID !== selectedThreadID()) return;
    if (queuedTurnSendPending(reorder.threadID)) return;
    event.preventDefault();
    const changed = reorder.orderedQueueIDs.some((queueID, index) => queueID !== reorder.originalQueueIDs[index]);
    if (!changed || !props.adapter.reorderQueuedTurns) {
      setQueuedTurnReorder(null);
      return;
    }
    const sequence = ++queuedTurnReorderSequence;
    setQueuedTurnReorder(null);
    const requestEpoch = liveTransport.connectionEpoch();
    void withFlowerRequestDeadline(() => props.adapter.reorderQueuedTurns!(reorder.threadID, reorder.orderedQueueIDs), copy().chat.syncTimeout).then(async () => {
      if (sequence !== queuedTurnReorderSequence || requestEpoch !== liveTransport.connectionEpoch()) return;
      await requestThreadDetail(reorder.threadID, 'user_action', true, true);
    }).catch((error) => {
      if (sequence !== queuedTurnReorderSequence) return;
      notifyThreadActionError(getErrorMessage(error));
    });
  };
  const finishQueuedTurnDrag = () => {
    if (queuedTurnReorder()?.phase === 'dragging') setQueuedTurnReorder(null);
  };
  const deleteQueuedTurn = async (turn: FlowerQueuedTurn): Promise<void> => {
    if (pendingThreadSelection()) return;
    const threadID = trimString(selectedThreadID());
    const queueID = trimString(turn.queue_id);
    if (
      !props.adapter.deleteQueuedTurn
      || !threadID
      || !queueID
      || queuedTurnSendPending(threadID)
      || queueTakeBackPending().has(threadID)
    ) return;
    setQueuedTurnReorder(null);
    const requestEpoch = liveTransport.connectionEpoch();
    try {
      await withFlowerRequestDeadline(() => props.adapter.deleteQueuedTurn!(threadID, queueID), copy().chat.syncTimeout);
      if (requestEpoch === liveTransport.connectionEpoch()) await requestThreadDetail(threadID, 'user_action', true, true);
    } catch (error) {
      try {
        if (requestEpoch === liveTransport.connectionEpoch()) await requestThreadDetail(threadID, 'background_refresh', true, true);
      } catch (recoveryError) {
        reportThreadDetailDiagnostic(threadID, 'request_or_mapping', 'background_refresh', recoveryError);
      }
      notifyThreadActionError(getErrorMessage(error));
    }
  };
  const queuedTurnSendBlocked = (threadID: string): boolean => {
    return !settingsReady()
      || !!pendingThreadSelection()
      || selectedThreadReadOnly()
      || selectedThreadStopPending()
      || queuedTurnSendPending(threadID)
      || queueTakeBackPending().has(threadID)
      || transportOutbox().forThread(threadID).some((entry) => !entry.terminalError);
  };
  const sendQueuedTurnNow = async (turn: FlowerQueuedTurn): Promise<void> => {
    const threadID = trimString(selectedThreadID());
    const queueID = trimString(turn.queue_id);
    const adapter = props.adapter;
    if (!adapter.sendQueuedTurnNow || !threadID || !queueID || queuedTurnSendBlocked(threadID)) return;
    const requestID = `send-queue-now:${threadID}:${queueID}`;
    const queuedTurn = JSON.parse(JSON.stringify(turn)) as FlowerQueuedTurn;
    setQueuedTurnReorder(null);
    followLatestThread();
    setTransportOutbox(outbox => outbox.put({
      requestId: requestID, threadId: threadID, presentation: 'composer', queuedTurn,
      input: { client_request_id: requestID, thread_id: threadID, prompt: queuedTurn.prompt, submission_mode: 'steer', context_action: queuedTurn.context_action },
      attachmentLabels: turn.attachments?.map(attachment => attachment.name) ?? [],
      createdAtMs: Date.now(), delivery: 'pending',
    }));
    scrollTranscriptToBottom({ smooth: false });
    requestTranscriptAnimationFrame(() => scrollTranscriptToBottom({ smooth: false }));
    requestComposerFocus();
  };
  const setThreadDetailLoading = (threadID: string, loading: boolean) => {
    setThreadDetailLoadingIDs((current) => {
      if (current.has(threadID) === loading) return current;
      const next = new Set(current);
      if (loading) next.add(threadID);
      else next.delete(threadID);
      return next;
    });
  };

  const historyBodyKey = (threadID: string, itemID: string) => JSON.stringify([threadID, itemID]);
  const historyBodyState = (threadID: string, itemID: string) => {
    historyBodyRevision();
    return historyBodies.state(historyBodyKey(threadID, itemID));
  };
  const loadHistoryItem = (threadID: string, itemID: string, visibleSignal?: AbortSignal, viewportScope?: FlowerScrollTailController, priority?: ActivityReadPriority) => {
    const initial = threadCache().runtimeItem(threadID, itemID);
    if (!initial || (!initial.body && !initial.activity_bodies?.length) || !props.adapter.loadHistoryItem) return;
    const signal = visibleSignal ? [navigationReadController.signal, visibleSignal] : navigationReadController.signal;
    const epoch = liveTransport.connectionEpoch();
    const identity = initial.body ? JSON.stringify([initial.turn_id, initial.run_id, initial.body.run_id, initial.body.source_id, initial.body.entry_id, initial.body.field]) : initial;
    historyBodies.request(historyBodyKey(threadID, itemID), identity, signal, async readSignal => {
      const expected = threadCache().runtimeItem(threadID, itemID);
      if (!expected || !expected.body && !expected.activity_bodies?.length) return;
      const body = expected.body;
      const offset = threadCache().bodyOffset(threadID, itemID);
      const incremental = Boolean(body && offset !== undefined && props.adapter.loadHistoryBody);
      const chunk = incremental ? await props.adapter.loadHistoryBody!(threadID, { item_id: itemID, run_id: body!.run_id, source_id: body!.source_id, entry_id: body!.entry_id, field: body!.field, through_bytes: body!.bytes, offset_bytes: offset! }, readSignal) : undefined;
      if (chunk?.source_changed) {
        // The source owner sealed this live body. Wait for its authoritative
        // observation; never append canonical bytes at a live-source offset.
        return 'source_changed' as const;
      }
      const item = chunk ? undefined : await props.adapter.loadHistoryItem!(threadID, itemID, readSignal);
      readSignal.throwIfAborted();
      if (epoch !== liveTransport.connectionEpoch()) throw new DOMException('Read was superseded.', 'AbortError');
      // A stale read can be covered by newer cache progress, but a malformed
      // response must never be mistaken for normal source supersession.
      if (chunk && (chunk.thread_id !== threadID || chunk.item_id !== itemID || chunk.run_id !== body!.run_id
        || chunk.source_id !== body!.source_id || chunk.entry_id !== body!.entry_id || chunk.field !== body!.field
        || chunk.offset_bytes !== offset || chunk.through_bytes !== (body!.run_id ? body!.bytes : Math.min(body!.bytes, chunk.bytes)))) {
        throw new Error('Body response differs from its request.');
      }
      const reading = viewportScope && !viewportScope.followingLatest() ? viewportScope : undefined;
      reading?.preserveLayoutAnchor();
      const hydrated = batch(() => {
        const accepted = chunk ? threadCache().appendBody(threadID, chunk) : threadCache().hydrateItem(threadID, expected, item!) ? 'applied' : 'rejected';
        // Byte chunks extend an already admitted body; they do not restore
        // timeline membership or introduce historical title identities. Keep
        // current arrival/fold owners intact while the body catches up.
        if (accepted === 'applied' && !chunk) recordTimelineReceipt(threadID, false);
        return accepted;
      });
      if (hydrated === 'superseded') return;
      if (hydrated === 'rejected') {
        if (threadCache().runtimeItem(threadID, itemID)?.body || threadCache().runtimeItem(threadID, itemID)?.activity_bodies?.length) throw new Error('Body changed during read.');
        return;
      }
      if (hydrated === 'applied') {
        setTranscriptLayoutRevision(value => value + 1);
        if (!threadCache().runtimeItem(threadID, itemID)?.body) reading?.flushLayout(false);
      }
      const remaining = threadCache().runtimeItem(threadID, itemID);
      return Boolean(remaining?.body || remaining?.activity_bodies?.length);
    }, priority ?? (initial.live ? 'interactive' : 'visible'));
  };
  const historyBodyControl = (threadID: Accessor<string>, itemID: Accessor<string>) => {
    const state = () => historyBodyState(threadID(), itemID());
    const correctFailureLayout = () => {
      if (surfaceDisposed) return;
      const scroll = threadID() === selectedThreadID() ? transcriptScroll : threadID() === activeSubagentID() ? subagentDetailScroll : undefined;
      if (!scroll) return;
      if (scroll.followingLatest()) scroll.scrollToBottom({ smooth: false });
      else scroll.flushLayout(false);
    };
    createEffect(on(() => state() === 'failed', () => queueMicrotask(correctFailureLayout), { defer: true }));
    return <Show when={state()}><Show when={state() === 'failed'} fallback={<HistoryReadPending />}>
      <div class="flower-history-body-control" role="status" aria-busy="false">
        <span>{copy().chat.history.failed}</span>
        <Button size="xs" variant="ghost" onClick={() => historyBodies.retry(historyBodyKey(threadID(), itemID()))}>{copy().chat.handlerRetry}</Button>
      </div>
    </Show></Show>;
  };
  const releaseHistoryInterest = (threadID: string, revision: number, subagent = false) => {
    const observer = computerObserverID();
    if (threadID && observer) void props.adapter.releaseHistory?.(threadID, { observer_id: observer, reading_revision: revision, subagent }).catch(() => undefined);
  };
  const historyProseBoundary = (threadID: Accessor<string>, scroll: FlowerScrollTailController, itemID: string, direction: 'before' | 'after', request: (signal: AbortSignal) => void, handoff?: Accessor<boolean>) => {
    let marker!: HTMLDivElement;
    const [visible, setVisible] = createSignal(false);
    onMount(() => createEffect(() => {
      const viewport = scroll.viewport();
      if (viewport) onCleanup(historyBoundaryVisibility.observe(marker, viewport, setVisible));
    }));
    createEffect(() => {
      const tid = threadID();
      void liveSyncState().connectionEpoch;
      if (!tid || !(visible() || handoff?.())) return;
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      untrack(() => request(controller.signal));
    });
    return <div ref={marker} data-flower-prose-boundary={direction} data-flower-reading-boundary={direction}>{historyBodyControl(threadID, () => itemID)}</div>;
  };
  const requestReadingText = (reading: Omit<ReadingMessageOwner, 'transport'>, direction: 'before' | 'after', signal: AbortSignal, priority: ActivityReadPriority, presented?: string) => {
    const node = reading.node;
    const body = node.item?.body;
    if (!body) return;
    const reverse = direction === 'before' && (node.item?.kind === 'assistant' || node.item?.kind === 'user') && !body.run_id && body.field === 'content';
    const offset = reverse ? node.textRange?.start ?? body.bytes : node.textRange?.end ?? 0;
    const identity = JSON.stringify([readingIdentity(reading.parent), reading.document.generation(), node.revision, direction, offset]);
    historyBodies.request(historyBodyKey(reading.threadID, node.key.id), identity, signal, async interest => {
      const read = props.adapter.loadHistoryBody;
      if (!read) throw new Error('Body transport unavailable.');
      await reading.document.hydrateText(reading.parent, node, read, interest, reverse ? 'before' : 'after', presented);
    }, priority);
  };
  const readHistory = async (tid: string, input: import('./contracts/flowerSurfaceContracts').FlowerHistoryRequest, signal: AbortSignal, foreground: boolean) => {
    if (!props.adapter.loadHistory) return props.adapter.loadThread(tid, signal);
    const observer = foreground ? computerObserverID() : '';
    const revision = observer ? ++historyReadingRevision : 0;
    if (observer) historyPendingEnvelopes.clear();
    if (observer) {
      historyReadingThreadID = tid;
    }
      signal.throwIfAborted();
      const selection = !props.adapter.reading && input.anchor_id ? input : { reading_tail: true };
      const view = await props.adapter.loadHistory(tid, { ...selection, ...(observer ? { observer_id: observer, reading_revision: revision } : {}) }, signal);
      signal.throwIfAborted();
      if (view.thread.thread_id !== tid || view.current.thread_id !== tid) throw new Error('History response identity does not match its request.');
      if (observer && (revision !== historyReadingRevision || observer !== computerObserverID())) throw new DOMException('History read was superseded.', 'AbortError');
      if (observer) { historyReadingInput = input.skip_folded ? { item_ids: view.current.items?.map(item => item.id) } : input; historyReadRevisions.set(view, readingObservation(false, revision)!); }
      return view;
  };
  type ReadingHandoff = { controller: AbortController; itemIDs: ReadonlySet<string>; moved: boolean };
  let historyHandoff: ReadingHandoff | undefined;
  let subagentHandoff: ReadingHandoff | undefined;
  const protectReadingHandoff = (child = false) => {
    const pending = child ? subagentHandoff : historyHandoff;
    if (!pending || pending.moved) return pending?.moved === true;
    const scroll = child ? subagentDetailScroll : transcriptScroll;
    const tid = child ? activeSubagentID() : selectedThreadID();
    const sealedCache = Boolean(threadCache().views.get(tid)?.thread.history_window?.leaf_id);
    if (protectedHistoryItems(scroll).some(id => !pending.itemIDs.has(id)
      && !(sealedCache && threadCache().runtimeItem(tid, id) && !threadCache().runtimeItem(tid, id)!.live))) {
      pending.moved = true;
      pending.controller.abort();
    }
    return pending.moved;
  };
  const scheduleProtectedReading = () => {
    protectReadingHandoff(); protectReadingHandoff(true);
    if (historyEdgeKey) { historyReadingPending = true; scheduleHistoryReading(); }
    if (subagentHistoryEdgeKey) { subagentReadingPending = true; scheduleSubagentHistoryReading(); }
  };
  document.addEventListener('selectionchange', scheduleProtectedReading);
  document.addEventListener('focusin', scheduleProtectedReading);
  onCleanup(() => {
    document.removeEventListener('selectionchange', scheduleProtectedReading);
    document.removeEventListener('focusin', scheduleProtectedReading);
  });
  let historyEdgeKey = '';
  let historyReadingPending = false;
  let historyReadingFrame = 0;
  const scheduleHistoryReading = () => {
    if (historyReadingFrame || surfaceDisposed) return;
    historyReadingFrame = requestTranscriptAnimationFrame(() => {
      historyReadingFrame = 0;
      void continueHistoryReading();
    });
  };
  onCleanup(() => cancelTranscriptAnimationFrame(historyReadingFrame));
  let historyScrollDirection: 'before' | 'after' | undefined;
  const mainReadAhead = createHistoryReadAhead();
  const visibleHistoryAnchor = (scroll: FlowerScrollTailController) => {
    const viewport = scroll.viewport();
    if (!viewport) return;
    const bounds = viewport.getBoundingClientRect();
    return [...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id]')].find(element => {
      const rect = element.getBoundingClientRect();
      return rect.bottom > bounds.top && rect.top < bounds.bottom && rect.height > 0;
    });
  };
  // One reading gesture may cross several closed turns. Keep servicing that
  // demand while canonical bounds advance without revealing readable content.
  // Each request remains bounded; disclosure, new intent, and failed reads stop it.
  const foldedDemandEdges = new WeakMap<HTMLElement, string>();
  const foldedHistoryDemandPending = (viewport: HTMLElement, before: FlowerHistoryWindow, after: FlowerHistoryWindow | undefined,
    direction: 'before' | 'after' | 'around' | undefined, readable: ReadonlySet<string>, skippedFolded: boolean) => {
    const edgeKey = (window: FlowerHistoryWindow) => JSON.stringify([direction, window.leaf_id, window.first_item_id, window.last_item_id]);
    const bridge = foldedDemandEdges.get(viewport) === edgeKey(before);
    foldedDemandEdges.delete(viewport);
    if ((!skippedFolded && !bridge) || !after || direction !== 'before' && direction !== 'after') return false;
    const advanced = direction === 'before' ? after.has_before && after.first_item_id !== before.first_item_id
      : after.has_after && after.last_item_id !== before.last_item_id;
    if (!advanced) return false;
    const margin = HISTORY_EDGE_MARGIN_PX;
    if ((direction === 'before' ? viewport.scrollTop : viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight) >= margin) return false;
    const bounds = viewport.getBoundingClientRect();
    const pending = ![...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id]')].some(node => {
      if (readable.has(node.dataset.flowerMessageId!)) return false;
      const rect = node.getBoundingClientRect();
      return rect.height > 0 && (direction === 'before' ? rect.top < bounds.bottom : rect.bottom > bounds.top);
    });
    if (pending && skippedFolded) foldedDemandEdges.set(viewport, edgeKey(after));
    return pending;
  };
  const protectedHistoryItems = (scroll: FlowerScrollTailController, readable?: Set<string>) => {
    const viewport = scroll.viewport();
    if (!viewport) return [];
    const bounds = viewport.getBoundingClientRect();
    const selection = document.getSelection();
    const ranges = hasSelectedRange(selection) ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index)) : [];
    const focused = deepActiveElement(document);
    const edit = scroll === transcriptScroll ? currentMessageEdit() : undefined;
    return [...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id]')].filter(element => {
      const rect = element.getBoundingClientRect();
      if (rect.height > 0) readable?.add(element.dataset.flowerMessageId!);
      if (edit && element.dataset.flowerMessageId === edit.target.item_id
        && !threadCache().runtimePreviewItem(edit.threadID, edit.target.item_id)) return false;
      return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom
        || element.contains(focused)
        || element.querySelector('[data-flower-message-editing]') !== null
        || ranges.some(range => range.intersectsNode(element));
    }).map(element => element.dataset.flowerMessageId!).filter(Boolean);
  };
  const readingSelection = (tid: string, page: readonly import('./contracts/flowerSurfaceContracts').FlowerRuntimeCurrentItem[], direction: 'before' | 'after', scroll: FlowerScrollTailController) => {
    const ids = threadCache().runtimeItemIDs(tid);
    const items = new Map(ids.map(id => [id, threadCache().runtimePreviewItem(tid, id)!]));
    for (const item of page) items.set(item.id, item);
    const ordinals = new Map([...items].map(([id, item]) => [id, item.ordinal]));
    const bytes = new Map([...items].map(([id, item]) => [id, historyReadingItemBytes(item)]));
    return historyReadingSelection(ids, page.map(item => item.id), direction, protectedHistoryItems(scroll), undefined, ordinals, bytes);
  };
  const foldedReading = (tid: string, viewport: HTMLElement, input: FlowerHistoryRequest, protectedIDs: readonly string[]) =>
    historyFoldedNavigation(viewport, input, () => ({ protectedIDs, items: threadCache().readingItemIDs(tid).flatMap(id => {
      const item = threadCache().runtimePreviewItem(tid, id);
      return item ? [item] : [];
    }) })) ?? input;
  const readingPreviewRequest = (interest: FlowerHistoryRequest, input: FlowerHistoryRequest) => interest.skip_folded
    ? { ...interest, retain_item_ids: [input.anchor_id!] } : input;
  const outlinePreview = (tid: string, input: FlowerHistoryRequest, window: FlowerHistoryWindow, detail: boolean): FlowerHistoryRequest | undefined => {
    if (detail || !window.outline_supported || !window.leaf_id || !input.anchor_id || input.anchor_offset || input.direction !== 'before' && input.direction !== 'after') return;
    const anchor = threadCache().runtimeItem(tid, input.anchor_id);
    if (!anchor || anchor.live || turnDisclosureChoices.manuallyExpanded(JSON.stringify([props.adapter.runtime.runtime_id, tid, anchor.turn_id]))) return;
    if (!(anchor.kind === 'user' && input.direction === 'before') && !threadCache().views.get(tid)?.thread.turns?.some(turn => turn.turn_id === anchor.turn_id && turn.ended_at)) return;
    return { anchor_id: input.anchor_id, direction: input.direction, limit: 24, outline_leaf: window.leaf_id };
  };
  const createRequestPreview = (child: boolean) => {
    const scroll = child ? subagentDetailScroll : transcriptScroll;
    const id = child ? activeSubagentID : selectedThreadID;
    const surface = () => child ? subagentDetailThread() : selectedThread();
    type RequestPage = import('./contracts/flowerSurfaceContracts').FlowerHistoryPage;
    let slot: { key: string; controller: AbortController; page: Promise<RequestPage | null>; ready?: RequestPage } | undefined;
    let satisfied = '';
    let satisfiedUntil = 0;
    let preparedRequest: FlowerRuntimeCurrentItem | undefined;
    const clear = () => { slot?.controller.abort(); slot = undefined; };
    const prepare = (tid: string, window: FlowerHistoryWindow) => {
      const edge = window.first_item_id, leaf = window.leaf_id;
      if (!props.adapter.loadTurnRequest || !edge || !leaf || !window.has_before) return;
      const anchor = threadCache().runtimeItem(tid, edge);
      if (!anchor || anchor.live || !['tool', 'thinking', 'assistant'].includes(anchor.kind)
        || !surface()?.turns?.some(turn => turn.turn_id === anchor.turn_id && turn.ended_at)) return;
      const key = JSON.stringify([tid, leaf, edge, liveTransport.connectionEpoch()]);
      if (slot?.key !== key) {
        clear();
        const controller = new AbortController();
        const page = props.adapter.loadTurnRequest(tid, { ancestor_leaf_id: leaf, anchor_id: edge, direction: 'before', limit: 1, preview_bytes: 1024 }, controller.signal).catch(() => null);
        slot = { key, controller, page };
        void page.then(value => { if (value && slot?.controller === controller) slot.ready = value; });
      }
      return slot;
    };
    createEffect(() => {
      const tid = id(), window = surface()?.history_window, preparing = child ? subagentTailPreparing() : selectedThreadTailPreparing();
      const epoch = liveTransport.connectionEpoch();
      if (!props.adapter.loadTurnRequest || preparing || !tid || !window?.has_before || window.has_after) return;
      const frame = requestTranscriptAnimationFrame(() => {
        const viewport = scroll.viewport();
        if (!viewport || epoch !== liveTransport.connectionEpoch() || viewport.clientHeight <= 0 || viewport.scrollHeight - viewport.clientHeight >= viewport.clientHeight / 2
          || !viewport.querySelector('.flower-turn-summary-button[aria-expanded="false"]')) return;
        const owner = prepare(tid, window), anchor = window.first_item_id && threadCache().runtimeItem(tid, window.first_item_id);
        if (!owner || !anchor) return;
        void owner.page.then(page => {
          if (!page || owner.controller.signal.aborted || !scroll.followingLatest() || viewport.scrollHeight <= viewport.clientHeight
            || viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 1 || !viewport.querySelector('.flower-turn-summary-button[aria-expanded="false"]')) return;
          scroll.startFollowing();
          if (install(tid, window, anchor, page)) preparedRequest = threadCache().runtimeItem(tid, page.items[0].id);
        });
      });
      onCleanup(() => { cancelTranscriptAnimationFrame(frame); clear(); });
    });
    onCleanup(clear);
    const install = (tid: string, window: FlowerHistoryWindow, anchor: FlowerRuntimeCurrentItem, page: RequestPage) => {
      if (!page.items || page.items.length !== 1 || page.thread_id !== tid || page.leaf_id !== window.leaf_id || page.items[0].kind !== 'user'
        || page.items[0].turn_id !== anchor.turn_id || page.items[0].run_id !== anchor.run_id || page.items[0].ordinal + 1 >= anchor.ordinal
        || surface()?.history_window?.leaf_id !== page.leaf_id || surface()?.history_window?.first_item_id !== anchor.id) return false;
      const position = visibleHistoryAnchor(scroll);
      const update = prepareReadingGaps(tid, { thread_id: tid, view_version: 0, items: page.items, window }, page.first_item_id);
      scroll.preserveLayoutAnchor(position);
      const accepted = batch(() => {
        const cache = threadCache();
        if (!cache.acceptHistoryPage(tid, page, anchor)) return false;
        update?.(cache);
        setTranscriptLayoutRevision(value => value + 1);
        return true;
      });
      if (accepted) { satisfied = tid; satisfiedUntil = performance.now() + 160; scroll.flushLayout(); }
      return accepted;
    };
    return { clear, onIntent(direction: 'before' | 'after', pixels?: number) {
      const tid = id();
      if (pixels !== undefined) return direction === 'before' && satisfied === tid && performance.now() < satisfiedUntil;
      satisfied = '';
      const prepared = preparedRequest;
      preparedRequest = undefined;
      if (direction === 'before' && prepared && threadCache().runtimeItem(tid, prepared.id) === prepared) {
        satisfied = tid; satisfiedUntil = performance.now() + 160; scroll.stopFollowing(); return true;
      }
      if (direction !== 'before') { clear(); return false; }
      const window = surface()?.history_window, viewport = scroll.viewport();
      if (!slot?.ready || !window || !viewport || !window.first_item_id) return false;
      const input = { anchor_id: window.first_item_id, direction, limit: HISTORY_PAGE_ITEMS };
      const anchor = threadCache().runtimeItem(tid, input.anchor_id);
      if (!anchor || slot.key !== JSON.stringify([tid, window.leaf_id, anchor.id, liveTransport.connectionEpoch()])
        || foldedReading(tid, viewport, input, []).skip_folded !== 'turn') return false;
      scroll.stopFollowing();
      return install(tid, window, anchor, slot.ready);
    }, async consume(tid: string, window: FlowerHistoryWindow, input: FlowerHistoryRequest) {
      if (input.skip_folded !== 'turn' || input.direction !== 'before' || input.anchor_id !== window.first_item_id) return false;
      const owner = prepare(tid, window), anchor = threadCache().runtimeItem(tid, input.anchor_id!);
      if (!owner || !anchor) return false;
      const page = await owner.page;
      if (owner.controller.signal.aborted || id() !== tid || (child ? subagentHistoryDirection : historyScrollDirection) !== 'before') return true;
      return Boolean(page && install(tid, window, anchor, page));
    } };
  };
  const mainRequestPreview = createRequestPreview(false), childRequestPreview = createRequestPreview(true);
  const retainReadingPage = (tid: string, anchor: FlowerRuntimeCurrentItem | undefined, current: FlowerRuntimeCurrentView,
    window: FlowerHistoryWindow | undefined, adjuncts: Pick<FlowerThreadSnapshot, 'timeline_decorations' | 'context_compactions'>,
    scroll: FlowerScrollTailController) => {
    const cache = threadCache();
    const items = current.items ?? [];
    const leaf = window?.leaf_id;
    if (!anchor || !window || !leaf || leaf !== cache.views.get(tid)?.thread.history_window?.leaf_id
      || cache.runtimeItem(tid, anchor.id) !== anchor || current.thread_id !== tid || !items.length
      || items.some(item => historyItemNeedsObservation(item, current.turns ?? []))) return false;
    if (window.folded_ranges?.some(range => turnDisclosureChoices.manuallyExpanded(JSON.stringify([props.adapter.runtime.runtime_id, tid, range.turn_id])))) return false;
    const sealed = new Set(current.turns?.filter(turn => turn.ended_at).map(turn => turn.turn_id));
    const ids = new Set(items.map(item => item.id));
    const decorations = adjuncts.timeline_decorations?.filter(value => ids.has(value.anchor.message_id));
    if (decorations?.some(value => !sealed.has(value.compaction.turn_id!))) return false;
    const compactions = [...new Map([...(adjuncts.context_compactions ?? []), ...(decorations ?? []).map(value => value.compaction)].filter(value => sealed.has(value.turn_id!)).map(value => [value.operation_id, value])).values()];
    const position = visibleHistoryAnchor(scroll);
    scroll.preserveLayoutAnchor(position);
    const gaps = prepareReadingGaps(tid, { ...current, window });
    const accepted = batch(() => {
      if (!cache.acceptHistoryPage(tid, { ...window, leaf_id: leaf, thread_id: tid, items, turns: current.turns ?? [], timeline_decorations: decorations, context_compactions: compactions }, anchor)) return false;
      gaps?.(cache);
      setTranscriptLayoutRevision(value => value + 1);
      return true;
    });
    if (accepted) {
      scroll.flushLayout();
      requestTranscriptAnimationFrame(() => { if (position?.isConnected) scroll.finishDisclosure(position); });
    }
    return accepted;
  };
  const continueHistoryReading = async () => {
    const tid = selectedThreadID();
    const window = selectedThread()?.history_window;
    const viewport = transcriptScroll.viewport();
    if (historyBusy()) return;
    if (!historyReadingPending || !tid || !window || !viewport || !props.adapter.loadHistory || selectedThreadTailPreparing()) { mainHistoryLoading.finish(); return; }
    // Consume one coalesced demand; a folded-only page does not satisfy it.
    historyReadingPending = false;
    const gap = historyGapRequest(viewport, historyScrollDirection, window);
    const input = gap ?? historyReadingRequest(window,
      { top: viewport.scrollTop, height: viewport.scrollHeight, viewport: viewport.clientHeight },
      transcriptScroll.followingLatest(), historyScrollDirection, historyReadingInput, mainReadAhead.margin(viewport.clientHeight, performance.now()));
    if (!input) { mainHistoryLoading.finish(); return; }
    const readable = new Set<string>();
    const protectedIDs = protectedHistoryItems(transcriptScroll, readable);
    const key = historyReadingKey(tid, window, input, protectedIDs);
    if (historyEdgeKey === key) { mainHistoryLoading.finish(); return; }
    historyEdgeKey = key;
    historyEdgeRecoverable = false;
    const signal = navigationReadController.signal;
    const epoch = liveTransport.connectionEpoch();
    let release: (() => void) | undefined;
    mainHistoryLoading.read(viewport, gap ? 'gap' : historyScrollDirection ?? 'before');
    setHistoryBusy(true); setHistoryError('');
    try {
      const quiet = hasReadingTail(window, historyReadingInput);
      const outline = outlinePreview(tid, input, window, Boolean(gap));
      let interest = gap ? input : foldedReading(tid, viewport, input, protectedIDs);
      if (!outline && interest.skip_folded === 'turn' && props.adapter.loadTurnRequest && await mainRequestPreview.consume(tid, window, interest)) return;
      signal.throwIfAborted();
      if (input.anchor_id && (outline || quiet || !interest.skip_folded)) {
        // Prefetch never fences the current observer or queues its live deltas.
        const anchor = threadCache().runtimeItem(tid, input.anchor_id);
        const controller = new AbortController();
        if (quiet || outline) setMainPreview(controller);
        const pending = AbortSignal.any([signal, controller.signal]);
        const preview = outline ?? readingPreviewRequest(interest, input);
        const started = performance.now();
        const read = (readSignal: AbortSignal) => readHistory(tid, preview, readSignal, false);
        const page = await recoverHistoryRequest(read, copy().chat.syncTimeout, pending)
          .catch(error => { if (!controller.signal.aborted) throw error; })
          .finally(() => { if (mainPreview() === controller) setMainPreview(undefined); });
        if (!page || controller.signal.aborted) return;
        signal.throwIfAborted();
        if (tid !== selectedThreadID() || epoch !== liveTransport.connectionEpoch()) return;
        assertAdjacentHistoryPage(preview, anchor, page.current);
        mainReadAhead.received(performance.now() - started);
        if ((quiet || outline && page.current.window?.folded_ranges?.length) && retainReadingPage(tid, anchor, page.current, page.current.window, page.thread, transcriptScroll)) {
          if (readable && historyEdgeKey === key && foldedHistoryDemandPending(viewport, window, selectedThread()?.history_window, input.direction, readable, Boolean(interest.skip_folded || page.current.window?.folded_ranges?.length))) historyReadingPending = true;
          return;
        }
        if (!interest.skip_folded && !page.current.window?.folded_ranges?.length) {
          const ids = readingSelection(tid, page.current.items ?? [], input.direction === 'before' ? 'before' : 'after', transcriptScroll);
          if (!ids) throw new Error('History selection did not advance.');
          interest = { item_ids: ids };
        }
      }
      release = threadCache().beginRuntimeRead(tid);
      const previousInput = historyReadingInput;
      const handoffIDs = interest.item_ids ?? interest.retain_item_ids;
      const handoff = handoffIDs ? { controller: new AbortController(), itemIDs: new Set(handoffIDs), moved: false } : undefined;
      historyHandoff = handoff;
      let view: Awaited<ReturnType<typeof readHistory>>;
      try {
        const pendingSignal = handoff ? AbortSignal.any([signal, handoff.controller.signal]) : signal;
        view = await recoverHistoryRequest(readSignal => readHistory(tid, interest, readSignal, true), copy().chat.syncTimeout, pendingSignal);
        protectReadingHandoff();
        pendingSignal.throwIfAborted();
      } catch (error) {
        if (!handoff?.moved || signal.aborted) throw error;
        // The user moved outside the proposed interval. Keep the existing DOM
        // and restore its canonical interest before considering another edge.
        if (historyHandoff === handoff) historyHandoff = undefined;
        historyReadingInput = previousInput;
        view = await recoverHistoryRequest(readSignal => readHistory(tid, previousInput, readSignal, true), copy().chat.syncTimeout, signal);
        historyEdgeKey = '';
        historyReadingPending = true;
      } finally {
        if (historyHandoff === handoff) historyHandoff = undefined;
      }
      signal.throwIfAborted();
      if (tid !== selectedThreadID() || epoch !== liveTransport.connectionEpoch()) return;
      // Preserve the currently visible owner, including user movement that
      // happened while this read was pending. Never reset the viewport to a page.
      const currentAnchor = visibleHistoryAnchor(transcriptScroll);
      if (input.anchor_id && !handoff?.moved) transcriptScroll.stopFollowing();
      transcriptScroll.preserveLayoutAnchor(currentAnchor);
      receiveThreadView(view, 'user_action', epoch);
      transcriptScroll.flushLayout();
      requestTranscriptAnimationFrame(() => {
        if (!input.anchor_id) {
          const current = transcriptScroll.viewport();
          if (current && current.scrollHeight - current.scrollTop - current.clientHeight <= 2) transcriptScroll.startFollowing();
        }
        if (currentAnchor?.isConnected) transcriptScroll.finishDisclosure(currentAnchor);
        if (!handoff?.moved && historyEdgeKey === key && tid === selectedThreadID()
          && epoch === liveTransport.connectionEpoch() && readable && foldedHistoryDemandPending(viewport, window, selectedThread()?.history_window, input.direction, readable, Boolean(interest.skip_folded))) {
          historyReadingPending = true;
          scheduleHistoryReading();
        }
      });
    } catch (error) {
      if (!signal.aborted && tid === selectedThreadID()) {
        historyEdgeRecoverable = recoverableHistoryRead(error);
        setHistoryError(copy().chat.history.failed);
        if ((error as { code?: string })?.code === 'flower_live_sync_error') liveTransport.fail(error, epoch);
      }
    } finally {
      release?.();
      if (signal === navigationReadController.signal && tid === selectedThreadID()) { setHistoryBusy(false); scheduleHistoryReading(); }
    }
  };
  const [receiptCompletion, setReceiptCompletion] = createSignal({ main: false, child: false });
  createEffect(() => {
    const main = parentEventReading.completing(), child = subagentParentEventReading.completing();
    setReceiptCompletion(previous => ({ main: main && previous.main, child: child && previous.child }));
    if (!main && !child) return;
    const timer = setTimeout(() => setReceiptCompletion({ main, child }), 150);
    onCleanup(() => clearTimeout(timer));
  });
  const historyReadNotice = () => <Show when={historyError()}>
    <div class="flower-history-navigation flower-chat-notice" role="alert">
      <span>{historyError()}</span>
      <Button size="sm" variant="outline" icon={Refresh} disabled={historyBusy()} onClick={() => {
        historyEdgeKey = '';
        historyReadingPending = true;
        historyEdgeRecoverable = false;
        scheduleHistoryReading();
      }}>{copy().chat.handlerRetry}</Button>
    </div>
  </Show>;
  const threadDetailRuntimeKey = (thread: FlowerThreadSnapshot | undefined) => thread
    ? JSON.stringify([thread.status, thread.active_run_id, thread.approval_pending, thread.approval_pending_count]) : '';
  const detailLoader = createThreadDetailLoader<FlowerThreadSnapshot>({
    read: async (tid, target, signal) => {
      // A baseline revision can arrive during the initial request. Its queued
      // demand is satisfied if that response already includes the newer state.
      const cached = threadCache().views.get(tid);
      if (!target.force && cached && threadCache().hasCurrentDetail(tid) && target.epoch === liveTransport.connectionEpoch()
        && !needsThreadDetail(tid)) return cached.thread;
      const releaseRead = threadCache().beginRuntimeRead(tid);
      try {
      const foreground = tid === selectedThreadID();
      const input = foreground && historyReadingThreadID === tid ? historyReadingInput : {};
      // The coalesced demand survives transient attempts until navigation or
      // observation supersedes it. The selection owns cancellation across transport attempts.
      const read = (readSignal: AbortSignal) => {
        const opening = selectionWindowRead;
        if (foreground && opening?.tid === tid && opening.sequence === threadLoadSequence && opening.epoch === liveTransport.connectionEpoch() && opening.revision === historyReadingRevision) {
          selectionWindowRead = undefined;
          return opening.result;
        }
        return readHistory(tid, input, readSignal, foreground);
      };
      const live = target.source === 'goal_popup' && !props.adapter.loadHistory
        ? await withFlowerReadDeadline(read, copy().chat.syncTimeout, signal)
        : await recoverHistoryRequest(read, copy().chat.syncTimeout, signal);
      signal.throwIfAborted();
      if (surfaceDisposed || retiredThreadIDs.has(tid) || target.epoch !== liveTransport.connectionEpoch()) {
        throw new DOMException('Read was superseded.', 'AbortError');
      }
      const result = receiveThreadView(live, target.source as ThreadDetailSource, target.epoch);
      const latest = threadCache().summaries.get(tid);
      if (needsThreadDetail(tid)
        && threadSnapshotRevision(latest) <= target.activityRevision
        && threadSettingsRevision(latest) <= target.settingsRevision
        && threadDetailRuntimeKey(latest) === target.runtimeKey) {
        throw new Error('thread detail did not converge to the requested revision');
      }
      if (foreground) acceptSelectedThreadBaseline(tid);
      return result.thread;
      } finally { releaseRead(); }
    },
    onError: (tid, target, error) => {
      if (surfaceDisposed || retiredThreadIDs.has(tid) || target.epoch !== liveTransport.connectionEpoch()) return;
      if ((error as { code?: unknown })?.code === 'flower_live_sync_error') { liveTransport.fail(error, target.epoch); return; }
      if ((error as { name?: string })?.name === 'AbortError') return;
      // Read failure preserves the installed interest. Navigation owns release;
      // only explicit live continuity failure invalidates the connection.
      reportThreadDetailDiagnostic(tid, 'request_or_mapping', target.source as ThreadDetailSource, error);
      if (target.source !== 'goal_popup' && selectedThreadID() === tid && !pendingThreadSelection()) {
        batch(() => {
          setThreadLoadError(threadDetailUserError(error));
          if (selectedThreadTailPreparing()) cancelSelectedThreadTailReveal();
        });
      }
    },
    onLoading: (tid, loading, target) => setThreadDetailLoading(tid, loading && target?.source !== 'goal_popup'),
  });
  createEffect(() => {
    const cache = threadCache();
    detailLoader.retain([...cache.views.keys(), ...(cache.selectedId ? [cache.selectedId] : [])]);
  });
  const beginThreadDetailDisplayCycle = (threadID: string) => detailLoader.invalidate(threadID);
  const resetHistoryReading = (threadID: string, input: FlowerHistoryRequest = {}) => {
    rootObservationRecovery.reset();
    historyHandoff = undefined;
    historyAcceptedReadingRevision = 0;
    historyPendingEnvelopes.clear();
    releaseHistoryInterest(historyReadingThreadID, ++historyReadingRevision);
    historyReadingInput = input;
    historyReadingThreadID = threadID;
    historyEdgeKey = '';
    historyReadingPending = false;
    historyScrollDirection = undefined;
    mainHistoryLoading.finish();
    setHistoryBusy(false);
    setHistoryError('');
    beginThreadDetailDisplayCycle(threadID);
  };
  // Sending and explicit Latest share one reading-window transition. Merely
  // enabling scroll follow cannot advance an installed historical interest.
  const followLatestThread = () => {
    const threadID = selectedThreadID();
    const sequence = threadLoadSequence;
    if (mainReading.current()) {
      void returnToLatest(false, false);
      return;
    }
    const needsWindow = threadID && props.adapter.loadHistory && (selectedThread()?.history_window?.has_after
      || historyReadingInput.anchor_id || historyReadingInput.item_ids || historyBusy());
    if (needsWindow) {
      const previousInput = historyReadingInput;
      releaseNavigationReads();
      batch(() => {
        resetHistoryReading(threadID);
        setThreadLoadError('');
      });
      // Until the new window is installed, the user can still read/select the
      // retained document. Restore its bounded installed request, not every
      // archived row retained in the reading document.
      interruptLatestReading = () => {
        releaseNavigationReads();
        batch(() => resetHistoryReading(threadID, previousInput));
        void requestThreadDetail(threadID, 'user_action', true);
      };
    }
    transcriptScroll.startFollowing();
    transcriptScroll.measureAfterLayout();
    if (needsWindow) {
      const interruption = transcriptScroll.userInterruptionRevision();
      void requestThreadDetail(threadID, 'user_action', true).then(() => {
        if (sequence === threadLoadSequence && threadID === selectedThreadID()
          && interruption === transcriptScroll.userInterruptionRevision()) transcriptScroll.scheduleTailScroll();
      });
    }
  };
  const requestThreadDetail = (
    threadID: string,
    source: ThreadDetailSource,
    force = false,
    background = false,
    demandSignal?: AbortSignal,
  ): Promise<FlowerThreadSnapshot | null> => {
    const tid = trimString(threadID);
    if (!tid || surfaceDisposed || demandSignal?.aborted || retiredThreadIDs.has(tid)
      || (!background && (pendingThreadSelection() || tid !== selectedThreadID()))) return Promise.resolve(null);
    if (!background && props.adapter.loadHistory && liveSyncState().status === 'reconnecting' && !computerObserverID()) {
      const summary = threadCache().summaries.get(tid);
      if (summary?.summary_unavailable?.code === 'authority_corrupt') return Promise.resolve(null);
      // Losing the observer invalidates its version, not the displayed document.
      const installed = threadCache().views.get(tid);
      if (source === 'summary_update' && !force && installed && !needsThreadDetail(tid)) return Promise.resolve(installed.thread);
      const target = JSON.stringify([threadSnapshotRevision(summary), threadSettingsRevision(summary), threadDetailRuntimeKey(summary)]);
      if (independentSelection?.threadID === tid && !independentSelection.signal.aborted) {
        if (!independentSelection.settled) return independentSelection.result;
        if (!force && (independentSelection.target === target || !needsThreadDetail(tid))) return independentSelection.result;
      }
      const signal = demandSignal ? AbortSignal.any([navigationReadController.signal, demandSignal]) : navigationReadController.signal;
      const input = historyReadingThreadID === tid ? historyReadingInput : {};
      const result = recoverHistoryRequest(readSignal => readHistory(tid, input, readSignal, false), copy().chat.syncTimeout, signal).then(view => {
        if (signal.aborted || selectedThreadID() !== tid || computerObserverID() || surfaceDisposed || retiredThreadIDs.has(tid)) return null;
        const received = receiveThreadView(view, source, liveTransport.connectionEpoch());
        acceptSelectedThreadBaseline(tid);
        return received.thread;
      }).catch(error => {
        if (!signal.aborted && selectedThreadID() === tid && !surfaceDisposed) {
          setThreadLoadError(threadDetailUserError(error));
          cancelSelectedThreadTailReveal();
        }
        return null;
      }).finally(() => { if (independentSelection?.result === result) independentSelection.settled = true; });
      independentSelection = { threadID: tid, signal, target, settled: false, result };
      return result;
    }
    // A foreground bounded read installs interest on the live observer. Wait
    // for that observer once, before creating loader demand, so the ready
    // baseline and navigation share one read and the same revision fence.
    if (!background && props.adapter.loadHistory && props.adapter.connectLiveStream
      && historyObserverEpoch !== liveTransport.connectionEpoch()) {
      const signal = demandSignal ? AbortSignal.any([navigationReadController.signal, demandSignal]) : navigationReadController.signal;
      return waitForHistoryObserver(signal).then(
        () => requestThreadDetail(tid, source, force, background, signal),
        () => null,
      );
    }
    const cached = threadCache().views.get(tid);
    const summary = threadCache().summaries.get(tid);
    if (summary?.summary_unavailable?.code === 'authority_corrupt') return Promise.resolve(null);
    if (!force && cached && threadCache().hasCurrentDetail(tid) && !needsThreadDetail(tid)) return Promise.resolve(cached.thread);
    if (force) detailLoader.invalidate(tid);
    const signal = background ? demandSignal : demandSignal
      ? AbortSignal.any([navigationReadController.signal, demandSignal]) : navigationReadController.signal;
    const target = { epoch: liveTransport.connectionEpoch(), activityRevision: threadSnapshotRevision(summary),
      settingsRevision: threadSettingsRevision(summary), runtimeKey: threadDetailRuntimeKey(summary), source, force };
    return detailLoader.request(tid, target, signal);
  };

  createEffect(() => {
    const threadID = trimString(selectedThreadID());
    const summary = selectedThreadSummary();
    if (summary?.summary_unavailable?.code === 'authority_corrupt') {
      untrack(() => { detailLoader.forget(threadID); setThreadDetailLoading(threadID, false); cancelSelectedThreadTailReveal(); });
      return;
    }
    if (pendingThreadSelection() || !threadID || !summary || !selectedThreadSummaryNeedsDetail()) return;
    untrack(() => { void requestThreadDetail(threadID, 'summary_update'); });
  });

  const scrollSelectedThreadToLatestAfterLayout = (threadID: string, sequence: number) => {
    const tid = trimString(threadID);
    if (!tid) return;
    const interruptionRevision = transcriptScroll.userInterruptionRevision();
    requestTranscriptAnimationFrame(() => {
      if (sequence !== threadLoadSequence || selectedThreadID() !== tid) return;
      if (selectedThreadTailRevealIsCurrent(tid, sequence)) {
        scheduleSelectedThreadTailReveal(tid, sequence);
        return;
      }
      if (transcriptScroll.userInterruptionRevision() !== interruptionRevision) return;
      transcriptScroll.scheduleTailScroll({ smooth: false });
    });
  };

  createEffect(() => {
    const presented = presentedSelection();
    const thread = selectedThread();
    if (!presented || !thread || !readPresentationVisible()
      || threadLoadError() || pendingThreadSelection()
      || threadDetailLoadingIDs().has(thread.thread_id) || presented.threadID !== selectedThreadID()
      || presented.sequence !== threadLoadSequence
      || presented.contentRevision !== selectedContentRevision()) return;
    readSync.present(thread.thread_id, presented.contentRevision, thread.read_status.read_state.last_seen_activity_revision);
  });

  const writeClipboardText = async (value: string, label: string) => {
    const text = trimString(value);
    if (!text) return;
    await writeTextToClipboard(text);
    notifySuccess(copy().threadList.copied(label));
  };

  const openRename = (threadID: string, title: string, restore?: HTMLElement, placement: 'dialog' | 'header' = 'dialog') => {
    if (renameSaving()) return;
    setRenameDraft(title);
    setRenameError('');
    renameRestoreRef = restore;
    setRenameTarget({ threadID: trimString(threadID), placement });
    queueMicrotask(() => {
      renameInputRef?.focus();
      renameInputRef?.select();
    });
  };

  const finishRename = (target: ReturnType<typeof renameTarget>, restoreFocus: boolean) => {
    if (!target || renameTarget() !== target) return;
    const restore = target.placement === 'header' ? headerRenameTriggerRef : renameRestoreRef;
    const shouldRestoreFocus = restoreFocus && (target.placement !== 'header'
      || Boolean(headerRenameTriggerRef?.parentElement?.contains(deepActiveElement(document))));
    setRenameTarget(null);
    setRenameDraft('');
    setRenameError('');
    setRenameSaving(false);
    renameRestoreRef = undefined;
    if (shouldRestoreFocus) queueMicrotask(() => restore?.focus({ preventScroll: true }));
  };

  const closeRename = () => {
    if (!renameSaving()) finishRename(renameTarget(), true);
  };

  createEffect(() => {
    const target = renameTarget();
    if (target?.placement === 'header' && (target.threadID !== selectedThreadID()
      || presentation() !== 'full' || visiblePanel() !== 'chat' || !props.adapter.renameThread)) {
      finishRename(target, false);
    }
  });

  const prepareDeleteReview = async () => {
    const target = deleteTarget();
    if (!target || deleteSubmitting()) return;
    setDeleteError('');
    if (!props.adapter.prepareThreadDeletion && !props.adapter.sideConversations) { setDeleteReady(true); return; }
    setDeleteSubmitting(true);
    try {
      const id = target.item.thread_id;
      let review = await props.adapter.prepareThreadDeletion?.(id);
      const api = props.adapter.sideConversations;
      if (!review && api && !props.embeddedConversation && threadCache().summaries.get(id)?.persistent_side_threads) {
        const family = await api.reviewDeletion(id);
        if (family.count) {
          const text = copy().threadList;
          review = {title:text.deleteDialogTitle, description:`${text.deleteDialogDescription(target.item.title || text.untitled)} ${text.sideChats}: ${family.count}.`, confirmLabel:text.deleteConfirm,
            commit: () => api.deleteFamily(id,family.scope)};
        }
      }
      if (deleteTarget() === target) { setDeleteReview(review); setDeleteReady(true); }
    } catch (error) {
      if (deleteTarget() === target) setDeleteError(getErrorMessage(error));
    } finally {
      if (deleteTarget() === target) setDeleteSubmitting(false);
    }
  };

  const openDeleteDialog = (item: FlowerThreadListItem, restore?: HTMLElement) => {
    setDeleteTarget({ item, restore });
    setDeleteReview(undefined);
    setDeleteReady(false);
    void prepareDeleteReview();
  };

  const closeDeleteDialog = () => {
    if (deleteSubmitting()) return;
    const restore = deleteTarget()?.restore;
    setDeleteTarget(null);
    setDeleteError('');
    restoreThreadMenuFocus(restore);
  };

  const submitRename = async (restoreFocus = true) => {
    const target = renameTarget();
    if (!target || !props.adapter.renameThread || renameSaving()) return;
    if (renameUnchanged()) {
      if (target.placement === 'header') finishRename(target, restoreFocus);
      return;
    }
    if (target.placement === 'header' && !trimString(renameDraft())) return;
    setRenameSaving(true);
    setRenameError('');
    try {
      const requestEpoch = liveTransport.connectionEpoch();
      const live = await props.adapter.renameThread(target.threadID, renameDraft());
      receiveThreadView(live, 'user_action', requestEpoch);
      finishRename(target, restoreFocus);
    } catch (error) {
      if (renameTarget() === target) setRenameError(getErrorMessage(error));
      else notifyThreadActionError(getErrorMessage(error));
    } finally {
      if (renameTarget() === target) setRenameSaving(false);
    }
  };

  const restoreThreadMenuFocus = (restore?: HTMLElement) => {
    if (!restore) return;
    queueMicrotask(() => {
      if (document.contains(restore)) {
        restore.focus({ preventScroll: true });
      }
    });
  };

  const directoryMenuAvailability = createMemo<FlowerDirectoryMenuAvailability>(() => {
    const state = props.adapter.workingDirectoryActionAvailability?.();
    return {
      ...(props.adapter.openWorkingDirectoryInFileBrowser ? { browse: state?.browse ?? { enabled: true } } : {}),
      ...(props.adapter.openWorkingDirectoryInTerminal ? { terminal: state?.terminal ?? { enabled: true } } : {}),
    };
  });
  const threadDirectoryMenuAvailability = (bound: boolean): FlowerDirectoryMenuAvailability => bound ? directoryMenuAvailability() : { browse: { enabled: Boolean(props.adapter.loadTaskFiles) } };
  const workingDirectoryBrowseDisabledReason = createMemo(() => {
    if (!displayedWorkingDirectory()) return copy().threadList.workingDirectoryUnavailable;
    const availability = directoryMenuAvailability().browse;
    return availability?.enabled ? '' : availability?.reason || copy().threadList.workingDirectoryUnavailable;
  });
  const workingDirectoryBrowseTitle = createMemo(() => (
    [copy().threadList.browseWorkingDirectory, displayedWorkingDirectory(), workingDirectoryBrowseDisabledReason()]
      .filter(Boolean).join(' — ')
  ));
  const browseWorkingDirectory = async (request: FlowerWorkingDirectoryOpenRequest, origin?: HTMLElement) => {
    try {
      const path = normalizeAbsolutePath(request.path);
      const availability = directoryMenuAvailability().browse;
      if (!path || !availability?.enabled) throw new Error(availability?.reason || copy().threadList.workingDirectoryUnavailable);
      // The destination captures this origin before taking focus and owns loading errors.
      if (origin?.isConnected) origin.focus({ preventScroll: true });
      await props.adapter.openWorkingDirectoryInFileBrowser?.({ ...request, path });
    } catch (error) {
      notifyThreadActionError(getErrorMessage(error));
      restoreThreadMenuFocus(origin);
    }
  };
  const handleDirectoryMenuAction = async (
    action: FlowerDirectoryMenuAction,
    request: FlowerWorkingDirectoryOpenRequest,
    bound: boolean,
    restore?: HTMLElement,
  ) => {
    const path = normalizeAbsolutePath(request.path);
    try {
      if (!path) throw new Error(copy().threadList.workingDirectoryUnavailable);
      if (action === 'copy_workdir') {
        await writeClipboardText(path, copy().threadList.workingDirectoryLabel);
        restoreThreadMenuFocus(restore);
        return;
      }
      if (bound) {
        if (action === 'browse_workdir') return await browseWorkingDirectory(request, restore);
        if (!directoryMenuAvailability().terminal?.enabled || !props.adapter.openWorkingDirectoryInTerminal) throw new Error(copy().threadList.workingDirectoryUnavailable);
        await props.adapter.openWorkingDirectoryInTerminal(request);
        return;
      }
      if (action !== 'browse_workdir' || !request.thread_id || !props.adapter.loadTaskFiles) throw new Error(copy().threadList.workingDirectoryUnavailable);
      setTaskFilesInitialView('working');
      if (selectedThreadID() === request.thread_id) setTaskFilesOpen(true);
      else { setPendingTaskFilesThread(request.thread_id); selectThread(request.thread_id); }
    } catch (error) {
      notifyThreadActionError(getErrorMessage(error));
      restoreThreadMenuFocus(restore);
    }
  };
  const transcriptMessageCopy = new WeakMap<HTMLElement, () => string>();
  type PassageSource = (signal: AbortSignal) => string | Promise<string>;
  const sideSource = new WeakMap<HTMLElement, () => PassageSource | undefined>();
  const sideHostVisible = () => props.adapter.sideConversations && !props.embeddedConversation && sidePanel() === 'chat' && surfaceEngaged() && !companionCollapsed();
  const sideParent = () => sideHostVisible() && !pendingThreadSelection()
    && selectedThread()?.persistent_side_threads && !selectedThread()?.parent_thread_id && !selectedThread()?.tessiven_canvas_id ? selectedThreadID() || '' : '';
  const sideCanCreate = () => !!sideParent() && selectedThread()?.persistent_side_threads === 'create' && !selectedThreadReadOnly() && props.adapter.canMutate !== false;
  let sideLauncher: HTMLButtonElement | undefined;
  const sideChats = createFlowerSideConversations({ parent: sideParent, parentModel: () => selectedThread()?.model_id ?? '', canCreate: sideCanCreate, adapter: () => props.adapter, copy, presentRunError, clock: activityClockNow,
    renderTool: row => <PrivateActivityScope.Provider value={row}>{activityRow(row.messageID, () => 0, row.timeline, row.item, row.scroll, undefined, row.node ? {
      identity: detailDisclosureKey(row.threadID, 'tool', row.messageID()), node: row.node, reader: row.reader,
    } : undefined)}</PrivateActivityScope.Provider>,
    switching: () => Boolean(sideHostVisible() && pendingThreadSelection()),
    launcher: () => sideLauncher,
    openImage: source => { captureSnapshotPreviewFocus(); setAttachmentPreview(source); } });
  const selectionLauncher = useTranscriptLauncher();
  const editingLabels = useTranscriptEditingLabels();
  const canAskAboutThread = () => !props.embeddedConversation && surfaceEngaged() && props.adapter.canMutate !== false && selectionLauncher?.();
  type ThreadReferenceSource = Pick<FlowerThreadListItem, 'thread_id' | 'title' | 'status' | 'working_dir' | 'created_at_ms' | 'updated_at_ms' | 'summary_unavailable'>;
  const captureThreadReference = (item: ThreadReferenceSource): ThreadReferenceSnapshot => ({
    runtime_id: props.adapter.runtime.runtime_id, thread_id: item.thread_id, title: item.title,
    status: item.status, working_dir: item.working_dir, created_at_ms: item.created_at_ms,
    updated_at_ms: item.updated_at_ms, captured_at_ms: Date.now(),
  });
  const askAboutThread = (item: ThreadReferenceSource, x: number, y: number) => {
    const launch = canAskAboutThread();
    if (!launch || item.summary_unavailable) return;
    const thread = parseThreadReferenceSnapshot(captureThreadReference(item));
    if (!thread) return;
    launch({ context: { kind: 'thread_reference', thread }, title: copy().threadList.askInNew, x, y });
  };
  const [quoteDraft, setQuoteDraft] = createSignal<{ threadID: string; text: string; comment: string; localID?: string }>();
  const quoteView = createMemo(() => {
    const q = quoteDraft();
    return q && { owner: q.threadID, text: q.text, comment: q.comment, editing: !!q.localID };
  });
  const [transcriptMenu, setTranscriptMenu] = createSignal<Readonly<{
    target: FlowerWorkingDirectoryOpenRequest | null;
    bound: boolean;
    title: string;
    x: number;
    y: number;
    restore: HTMLElement;
    selection: string;
    passage: boolean;
    threadOrigin?: ThreadReferenceSource;
    link?: TranscriptLink;
    hasSelection: boolean;
    sourceID: string;
    readSource?: PassageSource;
    messageText: string;
  }> | null>(null);
  const closeTranscriptMenu = (restoreFocus = true) => {
    const restore = transcriptMenu()?.restore;
    setTranscriptMenu(null);
    if (restoreFocus) restore?.focus({ preventScroll: true });
  };
  const openTranscriptMenu = (event: MouseEvent | KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const viewport = event.currentTarget;
    const target = event.target;
    if (!(viewport instanceof HTMLElement) || !(target instanceof Element)) return;
    if (target.closest('input, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="menu"], [data-flower-private-transcript], [data-flower-context-menu-owner]')) return;
    const selection = window.getSelection();
    const text = selection && !selection.isCollapsed
      && selection.anchorNode && viewport.contains(selection.anchorNode)
      && selection.focusNode && viewport.contains(selection.focusNode)
      ? selection.toString() : '';
    const threadID = selectedThreadID();
    if (!threadID && !text) return;
    const anchor = event instanceof KeyboardEvent && text ? selection?.anchorNode : undefined;
    const origin = (anchor instanceof Element ? anchor : anchor?.parentElement) ?? target;
    const messageRow = origin.closest<HTMLElement>('[data-flower-message-id]');
    const passage = Boolean(text && threadID && !props.embeddedConversation && !pendingThreadSelection()
      && !selectedThreadDetailPending() && messageRow?.dataset.flowerMessageStatus === 'complete' && !messageRow.dataset.flowerPendingMessage
      && transcriptPassage(selection, origin, messageRow));
    event.preventDefault();
    event.stopPropagation();
    const link = captureTranscriptLink(target, props.adapter.messageLink, editingLabels?.());
    const restore = link?.element ?? viewport;
    const rect = restore.getBoundingClientRect();
    setTranscriptMenu({
      target: threadID ? { thread_id: threadID, path: selectedThreadDetailPending() ? '' : selectedThreadWorkingDirectory() } : null,
      bound: Boolean(selectedThreadWorkingDirectory()) && selectedThreadWorkingDirectory() === selectedThread()?.project_dir,
      title: selectedThread()?.title || copy().threadList.title,
      x: event instanceof MouseEvent ? event.clientX : rect.left + 18,
      y: event instanceof MouseEvent ? event.clientY : rect.top + 18,
      restore,
      link,
      hasSelection: !!selection && !selection.isCollapsed,
      selection: text,
      passage,
      threadOrigin: !passage
        && !props.embeddedConversation && !pendingThreadSelection() && !selectedThreadDetailPending()
        ? selectedThreadSummary() : undefined,
      sourceID: passage ? messageRow?.dataset.flowerMessageId || '' : '',
      readSource: passage && messageRow ? sideSource.get(messageRow)?.() : undefined,
      messageText: messageRow && viewport.contains(messageRow) ? transcriptMessageCopy.get(messageRow)?.() ?? '' : '',
    });
  };
  createEffect(() => {
    const menu = transcriptMenu();
    if (menu && (menu.target && menu.target.thread_id !== selectedThreadID()
      || !surfaceEngaged() || !transcriptVisible() || companionCollapsed() || sidePanel() !== 'chat')) setTranscriptMenu(null);
  });

  const forkAction = () => props.embeddedConversation?.allowFork === false ? undefined : props.adapter.forkThread;
  createEffect(() => {
    const draft = quoteDraft();
    if (draft && (draft.threadID !== selectedThreadID() || pendingThreadSelection() || !surfaceEngaged() || companionCollapsed())) setQuoteDraft(undefined);
  });
  const handleThreadMenuAction = async (action: FlowerThreadMenuAction, item: FlowerThreadListItem, restore?: HTMLElement, sourceItemID?: string) => {
    if (action === 'reference') { addThreadReference(item); return; }
    if (action === 'pin') { toggleThreadPin(item); restoreThreadMenuFocus(restore); return; }
    if (action === 'browse_workdir' || action === 'terminal_workdir' || action === 'copy_workdir') {
      await handleDirectoryMenuAction(action, { thread_id: item.thread_id, path: item.working_dir }, item.project_dir === item.working_dir, restore);
      return;
    }
    if (threadActionBusy()) {
      restoreThreadMenuFocus(restore);
      return;
    }
    let shouldRestoreFocus = action !== 'rename' && action !== 'delete';
    try {
      switch (action) {
        case 'copy_thread_id':
          await writeClipboardText(item.thread_id, copy().threadList.threadIDLabel);
          return;
        case 'rename':
          if (!props.adapter.renameThread) return;
          openRename(item.thread_id, item.title, restore);
          return;
        case 'delete':
          if (!props.adapter.deleteThread) return;
          openDeleteDialog(item, restore);
          return;
        case 'stop': {
          setThreadActionBusy({ threadID: item.thread_id, action });
          await requestThreadStop(item.thread_id);
          return;
        }
        case 'fork': {
          const fork = forkAction();
          if (!fork) return;
          setThreadActionBusy({ threadID: item.thread_id, action });
          const requestKey = JSON.stringify([item.thread_id, sourceItemID ?? '']);
          const request = forkRequests.get(requestKey) ?? {
            client_request_id: createFlowerClientRequestID(),
            title: flowerForkTitle(item.title, copy().threadList.forkSuffix),
            ...(sourceItemID ? { source_item_id: sourceItemID } : {}),
          };
          forkRequests.set(requestKey, request);
          const notifyForkAccepted = props.embeddedConversation?.onAccepted;
          const forkCanvasID = props.embeddedConversation?.tessivenCanvasID;
          const forked = await fork(item.thread_id, request);
          forkRequests.delete(requestKey);
          setThreadCache((cache) => cache.replaceSummary(forked));
          setCreatedForkThreadID(forked.thread_id);
          shouldRestoreFocus = false;
          notifySuccess(copy().threadList.forkCreated);
          notifyForkAccepted?.({ client_request_id: request.client_request_id, thread_id: forked.thread_id });
          if (forkCanvasID === props.embeddedConversation?.tessivenCanvasID) await loadAndSelectThread(forked.thread_id);
          return;
        }
        default:
          return;
      }
    } catch (error) {
      notifyThreadActionError(getErrorMessage(error));
    } finally {
      setThreadActionBusy(null);
      if (shouldRestoreFocus) {
        restoreThreadMenuFocus(restore);
      }
    }
  };

  const loadAndSelectThread = async (
    threadID: string,
    revalidateWarmDetail = false,
    claimedSequence?: number,
    focusOwner = typeof document === 'undefined' ? null : deepActiveElement(document),
  ) => {
    const tid = trimString(threadID);
    if (!tid || retiredThreadIDs.has(tid)) return;
    if (
      claimedSequence !== undefined
      && (claimedSequence !== threadLoadSequence || pendingThreadSelection() !== tid)
    ) {
      return;
    }
    const started = selectionWindowRead && selectionWindowRead.tid === tid && selectionWindowRead.sequence === claimedSequence
      && selectionWindowRead.epoch === liveTransport.connectionEpoch() && selectionWindowRead.revision === historyReadingRevision;
    if (!started) releaseNavigationReads();
    const sequence = claimedSequence ?? ++threadLoadSequence;
    const interruptionRevision = transcriptScroll.userInterruptionRevision();
    const cached = threadCache().views.get(tid);
    const detailAvailable = Boolean(cached);
    const unavailable = threadCache().summaries.get(tid)?.summary_unavailable?.code === 'authority_corrupt';
    const warm = detailAvailable && !messageEdits().has(tid) && !threadCache().summaries.get(tid)?.summary_unavailable && mainReading.hasWindow(tid);
    const refreshNeeded = !unavailable && (!cached || Boolean(props.adapter.loadHistory || revalidateWarmDetail
      || threadNeedsFileActivityTargets(cached.thread)
      || needsThreadDetail(tid)));
    if (selectedThreadID() !== tid) mainReading.remember();
    batch(() => {
      setThreadNavigationOpen(false);
      cancelDeferredThreadSelection();
      closeSubagentOverlays();
      cancelPresentedSelectionSchedule();
      setPresentedSelection(null);
      const edit = messageEdits().get(tid);
      if (!started) resetHistoryReading(tid, edit ? { anchor_id: edit.target.item_id, direction: 'around', limit: 50 } : {});
      setThreadLoadError('');
      transcriptScroll.startFollowing();
      if (warm) { releasePreparingBodyReads(); setSelectedThreadTailReveal(null); }
      else beginSelectedThreadTailReveal(tid, sequence, !refreshNeeded);
      // ThreadCache remains the single owner of the committed conversation identity.
      setSelectedThreadID(tid);
    });
	if (detailAvailable) {
		scheduleThreadSelectionContentPresented(tid);
    }
    scheduleSelectedThreadTailReveal(tid, sequence);
    returnToChat();
    if (unavailable) {
      cancelSelectedThreadTailReveal();
      scheduleThreadSelectionContentPresented(tid);
      return;
    }
    if (detailAvailable) {
      queueMicrotask(() => {
        if (warm && sequence === threadLoadSequence && selectedThreadID() === tid) {
          if (!mainReading.restorePosition()) transcriptScroll.scrollToBottom({ smooth: false });
        } else if (selectedThreadTailRevealIsCurrent(tid, sequence)) transcriptScroll.flushLayout();
      });
      if (!mobileNavigation()) requestComposerFocus(focusOwner);
      if (!refreshNeeded) return;
    }
    const accepted = await requestThreadDetail(tid, detailAvailable ? 'background_refresh' : 'initial_load', detailAvailable);
    if (sequence !== threadLoadSequence || selectedThreadID() !== tid) return;
    // A disconnected or superseded read returns null; only the replacement
    // reader may accept that baseline, never the canceled promise's cache.
    if (accepted && threadCache().hasCurrentDetail(tid)) acceptSelectedThreadBaseline(tid);
    const loaded = threadCache().views.get(tid)?.thread;
    if (loaded) {
      setSelectedThreadWithDetail(loaded.thread_id);
      scheduleThreadSelectionContentPresented(loaded.thread_id);
      if (selectedThreadTailRevealIsCurrent(loaded.thread_id, sequence)) {
        scheduleSelectedThreadTailReveal(loaded.thread_id, sequence);
      } else if (!warm && transcriptScroll.userInterruptionRevision() === interruptionRevision) {
        scrollSelectedThreadToLatestAfterLayout(loaded.thread_id, sequence);
      }
      if (!warm && !mobileNavigation()) requestComposerFocus(focusOwner);
    } else {
      if (selectedThreadTailRevealIsCurrent(tid, sequence)) {
        cancelSelectedThreadTailReveal();
      }
      cancelThreadSelectionTransaction();
    }
  };
  const scheduleThreadSelectionAfterPaint = (threadID: string, claimedSequence: number, focusOwner: Element | null) => {
    const tid = trimString(threadID);
    if (!tid) return;
    if (typeof window === 'undefined') {
      void loadAndSelectThread(tid, false, claimedSequence, focusOwner);
      return;
    }
    const token = deferredThreadSelectionToken;
    cancelSelectionCommit = scheduleThreadSelectionCommit({
      document,
      replacingTranscript: Boolean(selectedThread() && selectedThreadID() !== tid),
      requestFrame: requestTranscriptAnimationFrame,
      cancelFrame: cancelTranscriptAnimationFrame,
      presented: () => {
        if (token !== deferredThreadSelectionToken) return;
        const transaction = threadSelectionTransaction;
        if (transaction?.value === tid) emitThreadSelectionEvent(transaction, 'intent_presented');
      },
      commit: () => {
        cancelSelectionCommit = undefined;
        if (token !== deferredThreadSelectionToken) return;
        const transaction = threadSelectionTransaction;
        if (transaction?.value === tid) emitThreadSelectionEvent(transaction, 'commit_started');
        void loadAndSelectThread(tid, false, claimedSequence, focusOwner);
        if (transaction?.value === tid && threadSelectionTransaction === transaction) emitThreadSelectionEvent(transaction, 'committed');
      },
    });
  };

  const focusThreadFromRequest = async (requestID: string, threadID: string) => {
    const tid = trimString(threadID);
    if (!tid) {
      props.onFocusThreadRequestConsumed?.(requestID);
      return;
    }
    cancelThreadSelectionTransaction();
    props.onFocusThreadRequestConsumed?.(requestID);
    await loadAndSelectThread(tid, true);
  };

  const performThreadsRefresh = async (): Promise<boolean> => {
    const refreshSequence = ++threadsRefreshSequence;
    const adapter = props.adapter;
    threadsReadController?.abort();
    const controller = new AbortController();
    threadsReadController = controller;
    setThreadsRefreshing(true);
    setThreadListState('loading');
    setThreadListError('');
    try {
      const next = (await loadFlowerThreadList(adapter, page => {
        if (surfaceDisposed || controller.signal.aborted || props.adapter !== adapter || refreshSequence !== threadsRefreshSequence) return;
        setThreadCache(cache => page.reduce((next, thread) => retiredThreadIDs.has(trimString(thread.thread_id)) ? next : next.replaceSummary(thread), cache));
        setThreadListState('ready');
      }, controller.signal)).filter((thread) => !retiredThreadIDs.has(trimString(thread.thread_id)));
      if (surfaceDisposed || controller.signal.aborted || props.adapter !== adapter || refreshSequence !== threadsRefreshSequence) {
        return false;
      }
      const selectedID = selectedThreadID();
      const selectedSummary = next.find((thread) => thread.thread_id === selectedID) ?? null;
      const selectedDetailCurrent = !selectedID || threadCache().views.has(selectedID);
      const pendingSelectedMissing = Boolean(selectedID && !selectedSummary && !selectedDetailCurrent && attentionNavigation()?.childThreadID !== selectedID);
      if (pendingSelectedMissing) {
        cancelDeferredThreadSelection();
        cancelThreadSelectionTransaction();
        closeSubagentOverlays();
        setSelectedThreadID('');
      }
      setThreadCache((cache) => cache.replaceSummaries(next));
      if (!adapter.connectLiveStream) setViewerBaselineEpoch(0);
      setThreadListState('ready');
      const currentSelection = selectedThreadID();
      if (currentSelection && !next.some((thread) => thread.thread_id === currentSelection) && !threadCache().views.has(currentSelection) && attentionNavigation()?.childThreadID !== currentSelection) {
        cancelDeferredThreadSelection();
        cancelThreadSelectionTransaction();
        closeSubagentOverlays();
        setSelectedThreadID('');
      }
      if (foregroundEngagementRequested() && selectedID && selectedSummary && selectedDetailCurrent) {
        void requestThreadDetail(selectedID, 'summary_update');
      }
      return true;
    } catch (error) {
      if (surfaceDisposed || props.adapter !== adapter || controller.signal.aborted || refreshSequence !== threadsRefreshSequence) return false;
      const message = getErrorMessage(error);
      setThreadListState('error');
      setThreadListError(message);
      return false;
    } finally {
      if (threadsReadController === controller) {
        threadsReadController = undefined;
        setThreadsRefreshing(false);
      }
    }
  };

  // Summary events can arrive in bursts while a run is thinking. Coalesce the
  // list reconciliation and never allow overlapping full-list requests.
  const refreshThreads = (): Promise<boolean> => {
    if (liveSyncState().status === 'reconnecting' && !computerObserverID()) independentListRead = true;
    if (threadsRefreshRequest) return threadsRefreshRequest;
    const request = performThreadsRefresh();
    threadsRefreshRequest = request;
    void request.then(
      () => {
        if (threadsRefreshRequest === request) threadsRefreshRequest = null;
      },
      () => {
        if (threadsRefreshRequest === request) threadsRefreshRequest = null;
      },
    );
    return request;
  };
  let settingsRefreshRequest: Promise<void> | null = null;
  let settingsRefreshGeneration = 0;
  let settingsReadController: AbortController | undefined;
  const refreshSettingsForRevision = (invalidateInFlight = false): Promise<void> => {
    if (surfaceDisposed) return Promise.resolve();
    if (invalidateInFlight) {
      settingsRefreshGeneration += 1;
      settingsReadController?.abort();
      settingsRefreshRequest = null;
    }
    if (settingsRefreshRequest) return settingsRefreshRequest;
    const generation = settingsRefreshGeneration;
    const adapter = props.adapter;
    const controller = new AbortController();
    settingsReadController = controller;
    const current = () => preferenceAdapterCurrent(adapter) && generation === settingsRefreshGeneration && !controller.signal.aborted;
    setSettingsState({ status: 'loading' });
    const request = recoverHistoryRequest(signal => adapter.loadSettings(invalidateInFlight, signal), copy().chat.syncTimeout, controller.signal).then(next => {
      if (!current()) return;
      acceptSettingsSnapshot(adapter, next);
      if (next.model_directory) setModelDirectory(next.model_directory);
      setSettingsState({ status: 'ready' });
    }).catch(error => {
      if (!current()) return;
      setSettingsState({ status: 'error', error: error instanceof FlowerReadDeadlineError ? copy().chat.syncTimeout : getErrorMessage(error) || copy().chat.loadErrorTitle });
      throw error;
    }).finally(() => {
      if (settingsRefreshRequest === request) {
        settingsRefreshRequest = null;
        settingsReadController = undefined;
      }
    });
    settingsRefreshRequest = request;
    return request;
  };

  let accountRefresh: Promise<void> | null = null;
  const refreshAccounts = (): Promise<void> => {
    if (accountRefresh) return accountRefresh;
    if (!props.adapter.loadChatGPTAccounts || !snapshot()?.auth_capabilities?.openai_chatgpt.available) return Promise.resolve();
    const adapter = props.adapter;
    const generation = settingsRefreshGeneration;
    const binding = snapshot()?.auth_capabilities?.openai_chatgpt.binding_id;
    const request = props.adapter.loadChatGPTAccounts().then(result => {
      if (preferenceAdapterCurrent(adapter) && generation === settingsRefreshGeneration && snapshot()?.auth_capabilities?.openai_chatgpt.available === true && binding === snapshot()?.auth_capabilities?.openai_chatgpt.binding_id) {
        setSnapshot(previous => {
          if (!previous || JSON.stringify([previous.chatgpt_accounts, previous.saved_chatgpt_accounts, previous.account_sign_outs]) === JSON.stringify([result.accounts, result.saved_accounts, result.account_sign_outs])) return previous;
          return { ...previous, chatgpt_accounts: result.accounts, saved_chatgpt_accounts: result.saved_accounts, account_sign_outs: result.account_sign_outs };
        });
      }
    }).catch(() => undefined).finally(() => { if (accountRefresh === request) accountRefresh = null; });
    accountRefresh = request;
    return request;
  };
  const accountAction: NonNullable<FlowerSurfaceAdapter['chatGPTAuth']> = async (action, input) => {
    if (!props.adapter.chatGPTAuth) throw new Error('Account actions are unavailable.');
    try { return await props.adapter.chatGPTAuth(action, input); }
    finally { if (action !== 'status' && action !== 'start') void refreshAccounts(); }
  };
  const refreshDirectory = () => {
    const adapter = props.adapter;
    const generation = settingsRefreshGeneration;
    return adapter.loadModelDirectory?.(true).then(directory => {
      if (!preferenceAdapterCurrent(adapter) || generation !== settingsRefreshGeneration) return;
      setModelDirectory(directory);
      setSnapshot(previous => previous ? withFlowerModelDirectory(previous, directory) : previous);
    }).catch(() => undefined);
  };
  const loadSurface = async () => {
    if (!props.adapter.connectLiveStream) void refreshThreads();
    void resolveHandlerDecision().catch(() => undefined);
    try { await refreshSettingsForRevision(); } catch {
      // Configuration errors do not gate conversation history or navigation.
    }
    if (!surfaceDisposed) { void refreshDirectory(); void refreshAccounts(); }
  };

  createEffect(on(
    () => props.settingsRevision?.() ?? 0,
    (revision, previousRevision) => {
      if (revision === previousRevision) return;
      if (localPreferenceRefreshesPending > 0) {
        localPreferenceRefreshesPending = 0;
        return;
      }
      void refreshSettingsForRevision(true).then(() => { void refreshAccounts(); return refreshDirectory(); }).catch(() => undefined);
    },
    { defer: true },
  ));

  onMount(() => {
    const adapter = props.adapter;
    const unsubscribe = adapter.subscribeModelDirectory?.(directory => { if (preferenceAdapterCurrent(adapter)) { setModelDirectory(directory); setSnapshot(previous => previous ? withFlowerModelDirectory(previous, directory) : previous); } });
    onCleanup(() => unsubscribe?.());
    void loadSurface();
  });

  onCleanup(() => {
    settingsRefreshGeneration += 1;
    threadsReadController?.abort();
    settingsReadController?.abort();
    settingsRefreshRequest = null;
    accountRefresh = null;
    setSettingsSaving(false);
  });

  createEffect(() => {
    const request = props.focusThreadRequest;
    const requestID = trimString(request?.request_id);
    const focusedThreadID = trimString(request?.thread_id);
    if (!requestID || requestID === startedFocusThreadRequestID) {
      return;
    }
    startedFocusThreadRequestID = requestID;
    if (!focusedThreadID) {
      props.onFocusThreadRequestConsumed?.(requestID);
      return;
    }
    untrack(() => {
      void focusThreadFromRequest(requestID, focusedThreadID);
    });
  });

  createEffect(on(
    foregroundEngagementRequested,
    (engaged) => {
      if (!engaged) return;
      // The selected detail loader and presentation boundary already own
      // readiness. A foreground refresh must not leave a second global latch
      // behind when selection, cancellation, or a failed read supersedes it.
      const threadID = trimString(selectedThreadID());
      if (threadID) untrack(() => { void requestThreadDetail(threadID, 'background_refresh'); });
    },
    { defer: true },
  ));

  createEffect(() => {
    const request = composerFocusRequest();
    if (!request) return;
    if (request.identity !== bottomActionFocusIdentity()
      || (request.restoreCompanion && (presentation() !== 'companion' || surfaceEngaged()))) {
      setComposerFocusRequest(null);
      return;
    }
    if (request.restoreCompanion && !companionCollapsed()) return;
    setComposerFocusRequest(null);
    untrack(() => scheduleComposerFocus(request));
  });

  const applyRuntimeCurrent = (
    current: FlowerRuntimeCurrentView,
    contextUsage?: FlowerLiveStreamEnvelope['context_usage'],
    contextCompactions?: FlowerLiveStreamEnvelope['context_compactions'],
    timelineDecorations?: FlowerLiveStreamEnvelope['timeline_decorations'],
    source: ThreadDetailSource = 'user_action',
    admissionSettings?: TransportOutboxProvisionalThreadSettings,
    modelContext?: FlowerLiveStreamEnvelope['model_context'],
    restoring = false,
    observation?: ThreadObservation,
  ): boolean => {
    const threadID = trimString(current.thread_id);
    if (!threadID || retiredThreadIDs.has(threadID)) return false;
    if (source === 'live_current' && observation && threadCache().matchesObservedBaseline(current, observation)) {
      setThreadCache(cache => reconcileRuntimeObservation(current, cache, threadID));
      applyThreadContext(threadID, { model_context: modelContext, context_usage: contextUsage,
        context_compactions: contextCompactions, timeline_decorations: timelineDecorations });
      return true;
    }
    // The current reading subscription owns item membership. A command's
    // latest-page receipt must not replace an older interval underneath it.
    if (source === 'user_action' && current.window && props.adapter.loadHistory && selectedThreadID() === threadID
      && threadCache().views.get(threadID)?.thread.history_window) {
      void requestThreadDetail(threadID, 'user_action', true);
      return false;
    }
    const matchingAdmission = transportOutbox()
      .matchCurrent(current, { canConfirm: canConfirmOutboxEntry, requestKey: outboxRequestKey })
      .find((entry) => entry.provisionalThreadSettings);
    const provisionalSettings = admissionSettings ?? matchingAdmission?.provisionalThreadSettings;
    const knownThread = threadCache().views.get(threadID)?.thread ?? threadCache().summaries.get(threadID);
    // Runtime observations carry no product ownership. An existing conversation
    // needs its metadata before content can enter this surface; a local admission
    // already has frozen provisional settings from the submitted request.
    if (!knownThread && !provisionalSettings) return false;
    const now = Date.now();
    const base = knownThread ?? {
      thread_id: threadID,
		title: '',
      title_status: 'unset',
      title_generation: 0,
      model_id: selectedComposerModelID(),
      working_dir: draftWorkingDirectory(),
      created_at_ms: now,
      updated_at_ms: 0,
      status: 'idle' as const,
      source_label: props.adapter.runtime.display_name,
      target_labels: [],
      settings_revision: 0,
      messages: [],
      read_status: {
        is_unread: false,
        snapshot: {
          activity_revision: 0,
        },
        read_state: {
          last_seen_activity_revision: 0,
        },
      },
    } satisfies FlowerThreadSnapshot;
    const contextualBase = {
      ...base,
      ...(provisionalSettings ? {
        ...(provisionalSettings.tessiven_canvas_id ? { tessiven_canvas_id: provisionalSettings.tessiven_canvas_id } : {}),
        model_id: provisionalSettings.model_id || base.model_id,
        working_dir: provisionalSettings.working_dir,
        permission_type: provisionalSettings.permission_type,
        ...(provisionalSettings.reasoning_selection
          ? { reasoning_selection: provisionalSettings.reasoning_selection }
          : {}),
      } : {}),
    };
    if (!threadMatchesSurface(contextualBase)) {
      setThreadCache(cache => reconcileRuntimeObservation(current, cache, threadID));
      return false;
    }
    try {
      const projected = applyFlowerRuntimeCurrentView(contextualBase, current, {
        model_context: modelContext, context_usage: contextUsage,
        context_compactions: contextCompactions, timeline_decorations: timelineDecorations,
      });
      buildFlowerTimelineEntries(projected);
      const received = receiveThreadDetail({
        thread: projected,
        version: current.view_version,
        contentRevision: threadCache().views.get(threadID)?.contentRevision ?? 0,
      }, source, current, false, observation, source === 'live_current' && !restoring);
      if (received.runtimeState === 'unchanged') {
        applyThreadContext(threadID, {
          model_context: modelContext, context_usage: contextUsage,
          context_compactions: contextCompactions, timeline_decorations: timelineDecorations,
        });
      }
      if (received.runtimeState === 'accepted' && threadID === selectedThreadID()) {
        for (const operation of contextCompactions ?? []) {
          const prior = base.context_compactions?.find((item) => item.operation_id === operation.operation_id);
          const anchored = timelineDecorations?.some((item) => item.kind === 'context_compaction' && item.compaction.operation_id === operation.operation_id);
          if (operation.status === 'noop' && prior?.status === 'compacting' && !anchored) {
            notifySuccess(compactionDividerDetail(operation, copy()));
          }
        }
      }
      if (
        received.runtimeState === 'accepted'
        && current.turn_kind !== 'context_compaction'
        && current.last_outcome === 'completed'
        && projected.status === 'success'
        && !projected.error
        && !projected.messages.some((message) => (
          message.role === 'assistant'
          && (message.content.trim() !== '' || (message.blocks?.length ?? 0) > 0)
        ))
      ) {
        const summary = threadCache().summaries.get(threadID);
        if (summary) void requestThreadDetail(threadID, 'summary_update');
      }
      return received.runtimeState === 'accepted';
    } catch (error) {
      reportThreadDetailDiagnostic(
        threadID,
        'current_projection',
        source,
        error,
        current.view_version,
      );
      if (threadID === selectedThreadID()) {
        setThreadLoadError(threadDetailUserError(error));
      }
      if (source === 'live_current') throw error;
      return false;
    }
  };

  const applyThreadContext = (threadID: string, context: Parameters<typeof applyFlowerRuntimeContext>[1]) => {
    const base = threadCache().views.get(threadID)?.thread;
    if (!base || retiredThreadIDs.has(threadID)) return;
    const projected = applyFlowerRuntimeContext(base, context);
    if (projected === base) return;
    buildFlowerTimelineEntries(projected);
    setThreadCache(cache => cache.updateDetailAdjuncts(threadID, thread => applyFlowerRuntimeContext(thread, context)));
  };

  const acceptTurnLaunchReceipt = (receipt: FlowerTurnLaunchReceipt): boolean => {
    const requestID = trimString(receipt.client_request_id);
    const threadID = trimString(receipt.thread_id);
    if (!requestID || !threadID) {
      throw flowerTurnAdmissionError(
        'unknown',
        new Error('Flower send returned an invalid acceptance receipt.'),
      );
    }
    const currentOutbox = transportOutbox();
    const entry = currentOutbox.entries.get(requestID);
    if (!entry) return false;
    const requestedThreadID = trimString(entry.input.thread_id);
    if (requestedThreadID && requestedThreadID !== threadID) {
      throw flowerTurnAdmissionError(
        'unknown',
        new Error('Flower send returned a different thread identity.'),
      );
    }
    if (!entry.desktopRepair && isSpecializedDraftKey(entry.threadId)) embeddedThreads.set(entry.threadId, threadID);
    const handoff = pendingAdmissionHandoffs.get(requestID);
    const openRepair = entry.desktopRepair && entry.threadId === (selectedThreadID() || pendingDraftKey()) && !pendingThreadSelection();
    const transferDraftScope = Boolean(
      handoff
      && isPendingDraftKey(handoff.sessionKey)
      && handoff.selectionSequence === threadLoadSequence
      && !threadCache().selectedId
    );
    if (transferDraftScope || openRepair) beginThreadDetailDisplayCycle(threadID);
    batch(() => {
      handoff?.settle(threadID, transferDraftScope);
      if (!handoff && entry.presentation === 'composer') consumeSubmittedComposerDraft(entry, threadID);
      pendingAdmissionHandoffs.delete(requestID);
      setTransportOutbox(currentOutbox.bindAcceptedThread(requestID, threadID).put({
        ...entry, threadId: threadID, input: { ...entry.input, thread_id: threadID }, delivery: 'accepted', deliveryError: undefined,
      }));
      outboxDraftRestorers.delete(requestID);
      outboxOperations.delete(requestID);
      if (transferDraftScope || openRepair) {
        setThreadCache((cache) => cache.select(threadID));
        setThreadLoadError('');
        setSidePanel('chat');
      }
    });
    return true;
  };

  const applyAcceptedTurnLaunchReceipt = (receipt: FlowerTurnLaunchReceipt, requestEpoch: number): void => {
    const entry = transportOutbox().entries.get(trimString(receipt.client_request_id));
    if (receipt.current && requestEpoch === liveTransport.connectionEpoch()) {
      if (entry?.parentThreadId) acceptActiveSubagentCurrent(entry.parentThreadId, receipt.current);
      else applyRuntimeCurrent(
        receipt.current,
        undefined,
        undefined,
        undefined,
        'user_action',
        entry?.provisionalThreadSettings,
      );
    }
    const waitingForCanonicalDetail = acceptTurnLaunchReceipt(receipt);
    const threadID = trimString(receipt.thread_id);
    if (selectedThreadID() === threadID && (waitingForCanonicalDetail
      || threadSettingsRevision(threadCache().views.get(threadID)?.thread) === 0)) {
      void requestThreadDetail(
        threadID,
        'user_action',
        true,
      );
    }
  };

  // One ordered transport owner per thread. A current confirmation can release
  // the next request before a slow HTTP response returns; unknown outcomes pause
  // only their originating thread until the user retries the same identity.
  createEffect(() => {
    outboxRetryTick();
    const retainedIDs = new Set(transportOutbox().entries.keys());
    for (const requestID of pendingAdmissionHandoffs.keys()) if (!retainedIDs.has(requestID)) pendingAdmissionHandoffs.delete(requestID);
    for (const requestID of outboxDraftRestorers.keys()) if (!retainedIDs.has(requestID)) outboxDraftRestorers.delete(requestID);
    for (const requestID of outboxOperations.keys()) if (!retainedIDs.has(requestID)) outboxOperations.delete(requestID);
    for (const requestID of outboxResendInFlight) if (!retainedIDs.has(requestID)) outboxResendInFlight.delete(requestID);
    if (surfaceDisposed) return;
    const blockedThreads = new Set<string>();
    const activeThreads = new Set([...transportOutbox().entries.values()].filter(entry => outboxResendInFlight.has(entry.requestId) && entry.delivery !== 'accepted').map(entry => entry.threadId));
    for (const entry of transportOutbox().entries.values()) {
      if (entry.delivery === 'failed' || entry.delivery === 'accepted') continue;
      if (blockedThreads.has(entry.threadId)) continue;
      if (entry.terminalError) {
        if (entry.delivery === 'unknown') blockedThreads.add(entry.threadId);
        continue;
      }
      blockedThreads.add(entry.threadId);
      if (entry.operation === 'context_compaction' && !props.adapter.compactThreadContext) continue;
      if (entry.operation === 'goal' && !props.adapter.manageGoal) {
        if (entry.delivery !== 'unknown') setTransportOutbox(outbox => outbox.put({ ...entry, delivery: 'failed', deliveryError: copy().chat.goalUnavailable }));
        continue;
      }
      if (entry.queuedTurn && !props.adapter.sendQueuedTurnNow) continue;
      if (!entry.operation && !entry.queuedTurn && !props.adapter.launchTurn) continue;
      if ((entry.input.attachment_ids?.length ?? 0) > 0 && !trimString(entry.input.staging_scope?.capability)) continue;
      if (!entry.desktopRepair && isPendingDraftKey(entry.threadId) && !pendingAdmissionHandoffs.has(entry.requestId)) {
        pendingAdmissionHandoffs.set(entry.requestId, {
          sessionKey: entry.threadId,
          selectionSequence: entry.threadId === pendingDraftKey() ? threadLoadSequence : -1,
          settle: canonicalThreadID => {
            if (entry.operation === 'goal') draftCoordinator.moveScope(entry.threadId, canonicalThreadID);
          },
        });
      }
      if (entry.delivery === 'unknown' || activeThreads.has(entry.threadId)) continue;
      outboxResendInFlight.add(entry.requestId);
      setOutboxRetryTick(tick => tick + 1);
      const operation = outboxOperations.get(entry.requestId);
      const adapter = operation?.adapter ?? props.adapter;
      const requestEpoch = liveTransport.connectionEpoch();
      const dispatch = async () => {
        try {
          await transportOutbox().flushPersistence();
        } catch (error) {
          throw flowerTurnAdmissionError('not_sent', error);
        }
        if (surfaceDisposed || !transportOutbox().entries.has(entry.requestId)) return;
        let input = transportOutbox().entries.get(entry.requestId)!.input;
        if (entry.preparation === 'pending') {
          if (!operation?.prepare) throw flowerTurnAdmissionError('not_sent', new Error('Submission preparation is unavailable.'));
          try { input = await operation.prepare(); }
          catch (error) { throw flowerTurnAdmissionError('not_sent', error); }
          const retained = transportOutbox().entries.get(entry.requestId);
          if (surfaceDisposed || !retained) return;
          // A provisional thread may have been bound while this request waited.
          input = { ...input, thread_id: retained.input.thread_id ?? input.thread_id,
            ...(retained.input.thread_id ? { decision: null } : {}) };
          setTransportOutbox(outbox => outbox.put({ ...retained, input, preparation: undefined,
            ...(retained.provisionalThreadSettings && input.tessiven_canvas_id ? { provisionalThreadSettings: {
              ...retained.provisionalThreadSettings, tessiven_canvas_id: input.tessiven_canvas_id,
            } } : {}),
          }));
          try { await transportOutbox().flushPersistence(); }
          catch (error) { throw flowerTurnAdmissionError('not_sent', error); }
          if (surfaceDisposed || !transportOutbox().entries.has(entry.requestId)) return;
        }
        if (entry.queuedTurn) {
          await withFlowerRequestDeadline(() => adapter.sendQueuedTurnNow!(entry.threadId, entry.queuedTurn!.queue_id), copy().chat.syncTimeout);
          if (surfaceDisposed) return;
          setTransportOutbox(outbox => {
            const retained = outbox.entries.get(entry.requestId);
            return retained ? outbox.put({ ...retained, delivery: 'accepted' }) : outbox;
          });
          if (requestEpoch === liveTransport.connectionEpoch()) await requestThreadDetail(entry.threadId, 'user_action', true, true);
          return;
        }
        if (entry.operation === 'goal') {
          if (!entry.goalInput) throw flowerTurnAdmissionError('not_sent', new Error('Goal request is unavailable.'));
          const result = await withFlowerRequestDeadline(() => adapter.manageGoal!(entry.goalInput!), copy().settings.dialog.catalog.retryTimedOut);
          if (!surfaceDisposed) acceptGoalResult(entry, result, requestEpoch);
          return;
        }
        const receipt = entry.operation === 'context_compaction'
          ? await withFlowerRequestDeadline(() => adapter.compactThreadContext!(entry.threadId, { storage_generation: entry.input.storage_generation ?? '', client_request_id: entry.requestId, continue_goal: entry.continueGoal === true }), copy().settings.dialog.catalog.retryTimedOut).then(current => ({ client_request_id: entry.requestId, thread_id: entry.threadId, current }))
          : await adapter.launchTurn!(input);
        if (surfaceDisposed) return;
        if (trimString(receipt.client_request_id) !== entry.requestId) {
          throw flowerTurnAdmissionError('unknown', new Error('Flower send returned a different client request identity.'));
        }
        if (entry.operation === 'context_compaction') {
          pendingAdmissionHandoffs.get(entry.requestId)?.settle(receipt.thread_id, false);
          pendingAdmissionHandoffs.delete(entry.requestId);
          if (receipt.current?.thread_id !== entry.threadId) throw flowerTurnAdmissionError('unknown', new Error('Context recovery returned a different thread.'));
          if (requestEpoch === liveTransport.connectionEpoch()) {
            applyRuntimeCurrent(receipt.current);
            if (entry.parentThreadId) acceptActiveSubagentCurrent(entry.parentThreadId, receipt.current);
          }
          setTransportOutbox(outbox => outbox.drop(entry.requestId));
        } else applyAcceptedTurnLaunchReceipt(receipt, requestEpoch);
      };
      void dispatch().catch(error => {
        if (surfaceDisposed) return;
        const retained = transportOutbox().entries.get(entry.requestId);
        // A canonical confirmation wins over a late transport error.
        if (!retained || retained.delivery === 'accepted') return;
        const failure = error as FlowerTurnLaunchFailure;
        if (failure.fresh_decision) setHandlerState(handlerStateFromDecision(failure.fresh_decision));
        if (error && typeof error === 'object' && error.code === 'AI_STORAGE_RESTORED') {
          pendingAdmissionHandoffs.delete(entry.requestId);
          setTransportOutbox(outbox => outbox.put({ ...retained, terminalError: 'storage_restored', delivery: 'failed', deliveryError: getErrorMessage(error) }));
          return;
        }
        const unknown = error instanceof FlowerRequestDeadlineError || flowerTurnAdmissionFailureKind(error) === 'unknown';
        if (entry.operation === 'context_compaction') {
          const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
          notifyComposerError(code === 'context_compaction_busy' ? copy().chat.compactContextBusy : getErrorMessage(error));
          if (!unknown) {
            pendingAdmissionHandoffs.delete(entry.requestId);
            setTransportOutbox(outbox => outbox.drop(entry.requestId));
            return;
          }
        }
        if (!unknown && entry.presentation !== 'composer' && entry.draftReferences?.some(reference => reference.kind === 'thread')) outboxDraftRestorers.get(entry.requestId)?.();
        setTransportOutbox(outbox => outbox.put({ ...retained, delivery: unknown ? 'unknown' : 'failed', deliveryError: getErrorMessage(error),
          deliveryErrorCode: error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined }));
        if (retained.parentThreadId) {
          if (activeSubagentID() === retained.threadId) void refreshActiveSubagentDetail();
        } else if ((!entry.queuedTurn || requestEpoch === liveTransport.connectionEpoch()) && !isPendingDraftKey(retained.threadId)) void requestThreadDetail(retained.threadId, 'background_refresh', true).catch(() => undefined);
      }).finally(() => {
        outboxResendInFlight.delete(entry.requestId);
        if (!surfaceDisposed) setOutboxRetryTick(tick => tick + 1);
      });
    }
  });

  const refreshReadingObservation = (threadID: string, child = false, invalidated = true): boolean => {
    if (!props.adapter.loadHistory || !computerObserverID()
      || threadID !== (child ? activeSubagentID() : selectedThreadID())) return false;
    const epoch = liveTransport.connectionEpoch();
    const owner = child ? childObservationRecovery : rootObservationRecovery;
    const scheduled = owner.schedule(`${epoch}:${threadID}`, navigationReadController.signal, async signal => {
      if (surfaceDisposed || signal.aborted || epoch !== liveTransport.connectionEpoch()
        || threadID !== (child ? activeSubagentID() : selectedThreadID())) return;
      try {
        // Read availability already retries under its demand. A rejected
        // thread read (including authorization) stays local; it cannot prove
        // that the healthy workspace stream needs replacement.
        if (child) await refreshActiveSubagentDetail(false, subagentReadingInput, false, signal);
        else await requestThreadDetail(threadID, 'background_refresh', true, false, signal);
      } catch (error) { if (!signal.aborted) liveTransport.fail(error, epoch); }
    });
    if (scheduled && invalidated) {
      // Keep the keyed document and viewport, but never apply another delta
      // belonging to the rejected interest while its bounded repair is pending.
      if (child) {
        subagentAcceptedReadingRevision = 0; subagentReadingRevision++;
        subagentPendingEnvelopes.clear(); subagentDetailReadController?.abort();
      } else {
        historyAcceptedReadingRevision = 0; historyReadingRevision++;
        historyPendingEnvelopes.clear(); detailLoader.forget(threadID);
        historyHandoff?.controller.abort();
      }
    }
    return true;
  };

  const applyFlowerLiveStreamEnvelope = (envelope: FlowerLiveStreamEnvelope, restoring = false): void => {
    const childReading = Boolean(envelope.subagent_update || envelope.subagent_current || envelope.history_invalidated?.parent_thread_id);
    if (envelope.reading_revision !== undefined) {
      const threadID = (envelope.update ?? envelope.subagent_update ?? envelope.current ?? envelope.subagent_current)?.thread_id
        ?? envelope.history_invalidated?.thread_id;
      if (threadID && threadID !== (childReading ? activeSubagentID() : historyReadingThreadID)) return;
    }
    const readingRevision = childReading ? subagentReadingRevision : historyReadingRevision;
    const acceptedReadingRevision = childReading ? subagentAcceptedReadingRevision : historyAcceptedReadingRevision;
    if (envelope.reading_revision !== undefined && envelope.reading_revision !== acceptedReadingRevision) {
      if (envelope.reading_revision === readingRevision) {
        if (protectReadingHandoff(childReading)) return;
        const baseline = envelope.current ?? envelope.subagent_current;
        // Canonical history is published by the foreground reader only after
        // complete turn preparation. Its ordered live baseline must wait too;
        // otherwise it exposes partial groups while that HTTP read is pending.
        if (!pendingThreadSelection() && baseline && envelope.window && !envelope.window.leaf_id && threadCache().views.has(baseline.thread_id)) {
          const scroll = childReading ? subagentDetailScroll : transcriptScroll;
          const anchor = scroll.followingLatest() ? undefined : visibleHistoryAnchor(scroll);
          if (anchor) scroll.preserveLayoutAnchor(anchor);
          batch(() => {
            if (childReading) subagentAcceptedReadingRevision = readingRevision;
            else historyAcceptedReadingRevision = readingRevision;
            applyFlowerLiveStreamEnvelope(envelope, true);
            acceptHistoryReading(readingRevision, childReading);
          });
          requestTranscriptAnimationFrame(() => {
            if (anchor?.isConnected && !scroll.followingLatest()) scroll.finishDisclosure(anchor);
          });
          return;
        }
        const pending = childReading ? subagentPendingEnvelopes : historyPendingEnvelopes;
        pending.push(envelope);
      }
      return;
    }
    if (envelope.history_invalidated) {
      const invalidated = envelope.history_invalidated;
      if (!invalidated.parent_thread_id || invalidated.parent_thread_id === activeSubagentDetail()?.parentThreadID)
        refreshReadingObservation(invalidated.thread_id, Boolean(invalidated.parent_thread_id));
      return;
    }
    if (envelope.facts_only) {
      const update = envelope.update;
      if (!update || retiredThreadIDs.has(update.thread_id)
        || (threadCache().views.get(update.thread_id)?.version ?? 0) >= update.view_version) return;
      const facts = update.facts;
      const status: FlowerThreadSnapshot['status'] = facts.attention?.input_count ? 'waiting_user'
        : facts.attention?.approval_count ? 'waiting_approval' : facts.activity === 'active' ? 'running'
          : facts.last_outcome === 'failed' || facts.last_outcome === 'interrupted' ? 'failed'
            : facts.last_outcome === 'cancelled' ? 'canceled' : facts.last_outcome === 'completed' ? 'success' : 'idle';
      const summary = threadCache().summaries.get(update.thread_id);
      const adjunct = { status, active_run_id: facts.activity === 'active' ? update.run_id : undefined,
        run_progress: facts.activity === 'active' && summary && summary.active_run_id === update.run_id ? summary.run_progress : null,
        approval_pending: Boolean(facts.attention?.approval_count), approval_pending_count: facts.attention?.approval_count ?? 0,
        queued_turn_count: facts.queue_count };
      // Text growth can repeat the same facts at streaming cadence. Preserve
      // cache identity unless a sidebar-visible fact actually changes.
      if (!summary || summary.status === adjunct.status && summary.active_run_id === adjunct.active_run_id
        && summary.run_progress === adjunct.run_progress
        && summary.approval_pending === adjunct.approval_pending && summary.approval_pending_count === adjunct.approval_pending_count
        && summary.queued_turn_count === adjunct.queued_turn_count) return;
      setThreadCache(cache => cache.updateSummaryAdjuncts(update.thread_id, summary => ({ ...summary, ...adjunct })));
      return;
    }
    const update = envelope.update ?? envelope.subagent_update;
    if (update && !retiredThreadIDs.has(update.thread_id)) {
      batch(() => {
        const settlingScroll = settlingReplyScroll(update.thread_id, update.run_id, update.facts);
        const received = threadCache().receiveUpdate(update, { observation: envelope.reading_revision !== undefined ? readingObservation(childReading, envelope.reading_revision) : undefined });
        const observation = received.observation ?? {
          ...update.facts, thread_id: update.thread_id, turn_id: update.turn_id, run_id: update.run_id, view_version: update.view_version,
          items: update.items?.flatMap(change => change.item ? [change.item] : []),
          queue: update.queue?.value ?? [], interactions: update.interactions?.value ?? [],
          turns: update.turns?.value ?? [], goal: update.goal?.value ?? undefined,
        };
        if (received.accepted) {
          settlingScroll?.preserveReplyPosition();
          observeReading(childReading, update.thread_id, update.reading_leaf, !restoring);
          if (update.reading_changed) refreshReadingObservation(update.thread_id, childReading, false);
          recordTimelineReceipt(update.thread_id, !restoring);
          (childReading ? childObservationRecovery : rootObservationRecovery).healthy();
        }
        const nextCache = reconcileRuntimeObservation(observation, received.cache, update.thread_id);
        setThreadCache(nextCache);
        if (received.accepted && received.observation) {
          const retained = received.cache.views.get(update.thread_id)?.thread;
          if (retained) reconcileInputDraft(update.thread_id, retained.input_request);
          if (!stopThreadTargets.get(update.thread_id)?.subtree && (retained?.cancellation || retained && !flowerThreadHasActiveTurnEvidence(retained))) {
            updateThreadIDMembership(setUnconfirmedStops, update.thread_id, false);
            stopThreadTargets.delete(update.thread_id);
          }
          if (update.thread_id === selectedThreadID()) {
            setThreadLoadError(''); setTranscriptLayoutRevision(revision => revision + 1);
          }
          const observation = companionRunTracker.observe(received.observation);
          if (observation.changed) { setCompanionRunReceipt(observation.terminalTransition); setCompanionRunRevision(revision => revision + 1); }
        }
      });
      return;
    }
    if (envelope.kind === 'model_directory.changed') { void refreshDirectory(); void refreshAccounts(); return; }
    if (envelope.kind === 'settings.changed') { void refreshSettingsForRevision(true).catch(() => undefined); return; }
    if (envelope.kind === 'computer.frame') {
      const frame = envelope.computer_frame;
      if (envelope.thread_id !== selectedThreadID() || !frame || frame.session_id !== computerObserverID()
        || frame.target_id !== selectedComputerStage()?.targetID || !computerViewerKey()
        || frame.viewer_revision !== activeComputerViewerRevision()) return;
      if (frame.error_code) { batch(() => { setComputerViewerAssistance(frame.error_code === 'computer_control_required' ? frame.assistance_kind || 'inspection' : undefined); setComputerLiveFrame(undefined); setComputerViewFailed(true); }); return; }
      const previous = computerLiveFrame()?.computer_frame;
      if (previous?.session_id === frame.session_id && previous.sequence >= frame.sequence) return;
      setComputerLiveFrame(envelope);
      computerLastFrameAt = Date.now();
      computerRateFrames++;
      const elapsed = Date.now() - computerRateWindow;
      if (elapsed >= 1000) { setReceivedComputerFPS(Math.round(computerRateFrames * 10000 / elapsed) / 10); computerRateWindow = Date.now(); computerRateFrames = 0; }
      return;
    }
    if (envelope.kind === 'computer.status') {
      const status = envelope.computer_status;
      if (!status || envelope.thread_id !== status.thread_id || status.thread_id !== selectedThreadID() || status.interaction_id !== selectedInputRequest()?.prompt_id
        || status.target_id !== selectedComputerStage()?.targetID) return;
      const previous = computerResourceStatus();
      if (previous && previous.thread_id === status.thread_id && previous.interaction_id === status.interaction_id
        && previous.target_id === status.target_id && previous.at_unix_ms > status.at_unix_ms) return;
      setComputerResourceStatus(status);
      if (status.state === 'unavailable') {
        setComputerControlDisconnected(true);
        setComputerControlReady(false);
        computerInputGeneration++; queuedComputerText = undefined;
      } else if (status.state === 'available' || status.state === 'changed') {
        setComputerControlDisconnected(false);
        setComputerControlReady(false);
      }
      return;
    }
    if (envelope.kind === 'ready') {
      if (independentListRead || independentSelection) {
        cancelIndependentList();
        releaseNavigationReads();
        detailLoader.reset();
        setThreadCache(cache => cache.invalidateRuntimeVersions());
      }
      if (flowerLiveReadyCount > 0) void refreshSettingsForRevision(true).catch(() => undefined);
      historyBodies.resume();
      setComputerObserverID(envelope.observer_id ?? ''); setComputerLiveFrame(undefined);
      historyObserverEpoch = liveTransport.connectionEpoch();
    }
    if (envelope.kind === 'ready' || envelope.kind === 'summary.batch') {
      if (envelope.kind === 'ready') { flowerLiveReadyCount += 1; readSync.setAvailable(readSyncOnline(), true); }
      const selectedID = selectedThreadID();
      const incoming = (envelope.summaries ?? [])
        .filter((summary) => !retiredThreadIDs.has(summary.thread_id));
      setThreadCache(cache => flowerBaseline.apply(cache, envelope, incoming));
      if (incoming.length > 0 || envelope.baseline_complete === true) setThreadListState('ready');
      setThreadListError('');
      if (envelope.baseline_complete === true && selectedID && !threadCache().selectedId) {
        closeSubagentOverlays();
        setSelectedThreadID('');
      }
      if (selectedID) {
        void requestThreadDetail(selectedID, 'summary_update', envelope.kind === 'ready' && !props.adapter.loadHistory);
      }
      if (envelope.kind === 'ready') {
        for (const ready of historyObserverWaiters) ready();
        for (const threadID of unconfirmedStops()) {
          if (threadID !== selectedID) { void requestThreadDetail(threadID, 'user_action', true, true); }
        }
      }
      if (envelope.kind === 'ready' && flowerLiveReadyCount > 1 && activeSubagentDetail()) {
        void refreshActiveSubagentDetail();
      }
      return;
    }
    if (envelope.kind === 'thread.batch' && (envelope.child_change || envelope.stop_scope !== undefined)) {
      const parentThreadID = trimString(envelope.thread_id);
      if (parentThreadID && !retiredThreadIDs.has(parentThreadID)) {
        const change = envelope.child_change;
        if (change && parentThreadID === selectedThreadID()) {
          pendingChildChanges?.set(change.thread_id, change);
          const directory = childDirectory();
          if (directory?.parent === parentThreadID && directory.next && directory.items.length < change.count + (change.summary ? 0 : 1)) {
            const prior = selectedSubagentItems().slice(0, statusPreviewLimit).find(item => item.threadID === change.thread_id);
            if (prior && (!change.summary || prior.status !== change.summary.status && (prior.status === 'running' || prior.status === 'waiting_input'))) {
              setChildHighlightsStale(parentThreadID);
            }
          }
          setChildDirectory(directory => directory?.parent === parentThreadID
            ? { ...directory, items: applyFlowerChildChange(directory.items, change) } : directory);
        }
        setThreadCache(cache => {
          const counted = change && cache.acceptChildCount(parentThreadID, change.count);
          if (counted && envelope.stop_scope === undefined) return cache;
          return cache.updateDetailAdjuncts(parentThreadID, thread => ({
            ...thread,
            ...(change && !counted && (thread.history_window?.child_count !== undefined
              ? { history_window: { ...thread.history_window, child_count: change.count } }
              : { subagents: applyFlowerChildChange(thread.subagents ?? [], change) })),
            ...(envelope.stop_scope !== undefined ? { stop_scope: envelope.stop_scope } : {}),
          }));
        });
      }
    }
    if (envelope.kind === 'thread.batch' && envelope.subagent_current) {
      const parentThreadID = trimString(envelope.thread_id);
      acceptActiveSubagentCurrent(parentThreadID, envelope.window ? { ...envelope.subagent_current, window: envelope.window } : envelope.subagent_current, undefined, envelope.model_context, envelope.context_usage, envelope.context_compactions, envelope.timeline_decorations, restoring, envelope.reading_revision !== undefined ? readingObservation(true, envelope.reading_revision) : undefined);
      const navigation = attentionNavigation();
      if (navigation?.parentThreadID === parentThreadID && navigation.childThreadID === selectedThreadID() && navigation.childThreadID === envelope.subagent_current.thread_id) {
        applyRuntimeCurrent(envelope.subagent_current, envelope.context_usage, envelope.context_compactions, envelope.timeline_decorations, 'live_current', undefined, envelope.model_context, restoring);
      }
      return;
    }
    if (envelope.current) {
      const accepted = applyRuntimeCurrent(
        envelope.window ? { ...envelope.current, window: envelope.window } : envelope.current,
        envelope.context_usage,
        envelope.context_compactions,
        envelope.timeline_decorations,
        'live_current',
        undefined,
        envelope.model_context,
        restoring,
        envelope.reading_revision !== undefined ? readingObservation(false, envelope.reading_revision) : undefined,
      );
      if (accepted && envelope.kind === 'thread.batch') {
        const observation = companionRunTracker.observe(envelope.current);
        if (observation.changed) {
          setCompanionRunReceipt(observation.terminalTransition);
          setCompanionRunRevision((revision) => revision + 1);
        }
      }
      return;
    }
    if (envelope.kind === 'thread.batch') {
      applyThreadContext(trimString(envelope.thread_id), envelope);
    }
    if (envelope.kind === 'viewer.read_state') {
      const threadID = trimString(envelope.thread_id);
      if (threadID && envelope.read_status && !retiredThreadIDs.has(threadID)) {
        applyThreadReadStatus(threadID, envelope.read_status);
      }
    }
  };

  // HTTP-confirmed handoffs and ordinary frames enter the same publication
  // boundary. A rejected queued frame must recover even when no later event arrives.
  const applyObservedEnvelope = (envelope: FlowerLiveStreamEnvelope, epoch: number, restoring = false): void => {
    if (epoch !== liveTransport.connectionEpoch()) return;
    try {
      applyFlowerLiveStreamEnvelope(envelope, restoring);
      if (envelope.viewer_baseline_complete) setViewerBaselineEpoch(epoch);
    } catch (error) {
      const failure = captureFlowerLiveFailure(error, envelope, epoch);
      const threadID = (envelope.update ?? envelope.subagent_update ?? envelope.current ?? envelope.subagent_current)?.thread_id;
      if (threadID && envelope.reading_revision !== undefined
        && refreshReadingObservation(threadID, Boolean(envelope.subagent_update || envelope.subagent_current))) {
        console.warn('Flower reading observation is recovering.', flowerSyncFailureDiagnostic(failure));
        return;
      }
      throw failure;
    }
  };

  createEffect(() => {
    const connect = props.adapter.connectLiveStream;
    const keepLiveWhenHidden = props.adapter.keepLiveWhenHidden === true;
    // Desktop owns one workspace stream for the lifetime of the surface. Do
    // not subscribe this effect to document visibility when the transport is
    // explicitly allowed to remain live in the background.
    const visible = keepLiveWhenHidden ? true : documentVisible();
    if (!connect || (!visible && !keepLiveWhenHidden)) return;
    const frames = createFlowerLiveFrameQueue({
      batch,
      apply: (envelope, epoch) => applyObservedEnvelope(envelope, epoch),
      onError: (error, epoch) => liveTransport.fail(error, epoch),
      connectionEpoch: liveTransport.connectionEpoch,
      requestFrame: requestTranscriptAnimationFrame,
      cancelFrame: cancelTranscriptAnimationFrame,
      interaction: { root: document.documentElement, attribute: FLOE_HOT_INTERACTION_ATTR },

    });
    setViewerBaselineEpoch(undefined);
    const stop = liveTransport.start({
      connect,
      onCurrent: (envelope, epoch) => {
        frames.push(envelope, epoch);
        return envelope.kind === 'ready' ? frames.waitUntilIdle() : frames.waitForCapacity();
      },
      isReady: envelope => envelope.kind === 'ready',
      onState: state => {
        const previous = untrack(liveSyncState).status;
        setLiveSyncState(state);
        if (state.status === 'reconnecting' && previous !== 'reconnecting' && props.adapter.loadHistory) untrack(() => {
          if (!props.embeddedConversation && threadListState() !== 'ready') {
            void refreshThreads();
          }
          const selected = selectedThreadID();
          if (selected) void requestThreadDetail(selected, 'summary_update');
        });
      },
      onBoundary: () => {
        if (untrack(liveSyncState).status === 'reconnecting' && !untrack(computerObserverID)) return;
        setViewerBaselineEpoch(undefined);
        frames.boundary();
        rootObservationRecovery.reset(); childObservationRecovery.reset();
        historyAcceptedReadingRevision = 0; subagentAcceptedReadingRevision = 0;
        historyPendingEnvelopes.clear(); subagentPendingEnvelopes.clear();
        flowerBaseline.reset();
        releaseNavigationReads();
        referenceReadController?.abort();
        detailLoader.reset();
        subagentReadingRevision++;
        subagentDetailReadController?.abort();
        setThreadCache(cache => cache.invalidateRuntimeVersions());
        if (untrack(privateControlRequested)) setComputerControlDisconnected(true);
        computerInputGeneration++; queuedComputerText = undefined;
        setComputerResponseSubmitting(false); setComputerResponseCommitting(false);
        setComputerControlReady(false);
        setActiveComputerViewerRevision(++computerViewerRevision);
        setComputerObserverID(''); setComputerLiveFrame(undefined);
      },
      onTerminalError: error => {
        cancelIndependentList();
        if (independentSelection) releaseNavigationReads();
        const failure = error as { name?: unknown; code?: unknown; status?: unknown } | null;
        if ([401, 403, 423].includes(Number(failure?.status))) props.onIslandRows?.(undefined);
        // Never log payloads, credentials or arbitrary server error messages.
        console.error('Flower live synchronization stopped.', {
          connection_epoch: liveTransport.connectionEpoch(),
          error_name: typeof failure?.name === 'string' ? failure.name.slice(0, 80) : 'Error',
          error_code: typeof failure?.code === 'string' ? failure.code.slice(0, 80) : 'unclassified',
          http_status: Number(failure?.status) || 0,
          ...flowerSyncFailureDiagnostic(error),
        });
      },
    });
    onCleanup(() => { frames.dispose(); stop(); });
  });


  createEffect(() => {
    if (selectedThreadID()) return;
    untrack(() => {
      if (!historyReadingThreadID || !computerObserverID() || !props.adapter.loadHistory) return;
      historyReadingThreadID = ''; historyReadingInput = {}; historyReadingRevision++;
      liveTransport.restart();
    });
  });

  createEffect(() => {
    const threadID = selectedThreadID();
    const detail = threadCache().views.get(threadID);
    if (detail && !selectedThreadDetailPending()) reconcileInputDraft(threadID, detail.thread.input_request);
  });

  const saveSettingsMutation = async (mutation: () => Promise<FlowerSettingsSnapshot>) => {
    if (!settingsReady() || surfaceReadOnly() || settingsSaving()) throw new DOMException('Flower settings are unavailable.', 'NotAllowedError');
    setSaveError('');
    setSettingsSaving(true);
    const adapter = props.adapter;
    const generation = settingsRefreshGeneration;
    const current = () => preferenceAdapterCurrent(adapter) && generation === settingsRefreshGeneration;
    try {
      const next = await withFlowerRequestDeadline(mutation, copy().settings.dialog.catalog.settingsSaveTimedOut);
      if (!current()) return next;
      acceptSettingsSnapshot(adapter, next);
      if (next.model_directory) setModelDirectory(next.model_directory);
      void refreshDirectory();
      setSavedAt(Date.now());
      return next;
    } catch (error) {
      const message = getErrorMessage(error);
      if (current()) setSaveError(message);
      throw error;
    } finally {
      if (preferenceAdapterCurrent(adapter)) setSettingsSaving(false);
    }
  };

  const saveDefaultPermission = async (permissionType: FlowerPermissionType) => {
    try {
      return await saveSettingsMutation(() => props.adapter.saveDefaultPermission(permissionType));
    } catch (error) {
      notifyPermissionError(getErrorMessage(error));
      throw error;
    }
  };

  const saveAutoUpdateModelCatalog = (enabled: boolean) => (
    props.adapter.saveAutoUpdateModelCatalog
      ? saveSettingsMutation(() => props.adapter.saveAutoUpdateModelCatalog!(enabled))
      : Promise.reject(new Error('Automatic model-list updates are unavailable.'))
  );

  const saveModelProfile = (draft: FlowerSettingsDraft) => (
    saveSettingsMutation(() => props.adapter.saveModelProfile(draft))
  );

  const returnToChat = () => {
    setSidePanel('chat');
    setProviderFocusRequest(undefined);
  };

  const [providerFocusRequest, setProviderFocusRequest] = createSignal<{ providerID: string; modelName: string; sequence: number; threadID: string }>();
  const [retryingThreads, setRetryingThreads] = createSignal<ReadonlyMap<string, 'reply' | 'compaction' | 'inspect'>>(new Map());
  const replyRetryPending = (threadID: string | undefined) => retryingThreads().get(trimString(threadID)) === 'reply';
  const retryProgressLabel = () => <span class="text-xs text-muted-foreground" role="status" aria-live="polite">{copy().chat.preparingRetry}</span>;
  createEffect(() => {
    const request = providerFocusRequest();
    if (request && request.threadID !== trimString(selectedThreadID())) setProviderFocusRequest(undefined);
  });
  let providerFocusSequence = 0;
  const [configuringProviderThreadID, setConfiguringProviderThreadID] = createSignal('');
  const configureThreadProvider = async (target: FlowerThreadSnapshot | null | undefined) => {
    const threadID = trimString(target?.thread_id);
    if (!threadID || props.adapter.canMutate === false || configuringProviderThreadID() === threadID) return;
    const sequence = ++providerFocusSequence;
    const requestEpoch = liveTransport.connectionEpoch();
    setConfiguringProviderThreadID(threadID);
    setProviderFocusRequest(undefined);
    try {
      let selectionSequence = threadLoadSequence;
      const stillTargeted = () => !surfaceDisposed && sequence === providerFocusSequence
        && props.adapter.canMutate !== false
        && requestEpoch === liveTransport.connectionEpoch() && selectionSequence === threadLoadSequence
        && threadID === trimString(selectedThreadID());
      const child = activeSubagentDetail();
      if (child?.childThreadID === threadID) {
        setAttentionNavigation({ parentThreadID: child.parentThreadID, childThreadID: threadID });
        const loading = loadAndSelectThread(threadID);
        selectionSequence = threadLoadSequence;
        await loading;
        if (!stillTargeted()) return;
        // Subagent streams contain runtime facts, not editable product settings.
        await requestThreadDetail(threadID, 'user_action', true);
      }
      if (!stillTargeted()) return;
      const current = threadCache().views.get(threadID)?.thread;
      if (!current) return;
      const modelID = trimString(current.model_id) || selectedComposerModelID();
      const slash = modelID.indexOf('/');
      const request = { providerID: slash > 0 ? modelID.slice(0, slash) : '', modelName: slash > 0 ? modelID.slice(slash + 1) : '', threadID, sequence };
      await readDetail(openSettings);
      if (stillTargeted()) { if (settingsHost) settingsHost.open({ section: 'ai', resource: JSON.stringify({ providerID: request.providerID, modelName: request.modelName }) }); else if (sidePanel() === 'settings') setProviderFocusRequest(request); }
    } catch (error) {
      if (!surfaceDisposed && sequence === providerFocusSequence && requestEpoch === liveTransport.connectionEpoch()
        && threadID === trimString(selectedThreadID())) notifyThreadActionError(getErrorMessage(error));
    } finally {
      if (sequence === providerFocusSequence) setConfiguringProviderThreadID('');
    }
  };

  const openSettings = () => {
    if (settingsHost) { settingsHost.open({ section: 'ai' }); return Promise.resolve(); }
    if (sidePanel() !== 'settings') settingsRestoreFocus = deepActiveElement(document) as HTMLElement | null;
    setThreadNavigationOpen(false);
    closeSubagentOverlays();
    setSidePanel('settings');
    setSettingsOpened(true);
    return (settingsRefreshRequest ?? refreshSettingsForRevision(true)).catch(() => undefined);
  };

  createEffect(() => {
    const request = Math.max(0, Math.floor(Number(props.settingsFocusRequest ?? 0)));
    if (request <= consumedSettingsFocusRequest) return;
    consumedSettingsFocusRequest = request;
    openSettings();
  });

  const refreshModelSource = async () => {
    if (modelSourceRefreshing()) return;
    setModelSourceRefreshing(true);
    try {
      await props.adapter.recoverModelSource?.();
      const [directory] = await Promise.all([
        props.adapter.loadModelDirectory?.(true),
        settingsError() ? refreshSettingsForRevision() : undefined,
      ]);
      if (directory && !surfaceDisposed) setModelDirectory(directory);
    } catch (error) {
      notifyComposerError(getErrorMessage(error));
    } finally {
      setModelSourceRefreshing(false);
    }
  };

  const subagentDropdownRows = (): HTMLButtonElement[] => (
    Array.from(subagentDropdownRef?.querySelectorAll<HTMLButtonElement>('button[data-flower-subagent-row], button[data-flower-subagent-disclosure]') ?? [])
  );

  const closeSubagentDropdown = (restoreFocus: boolean) => {
    setSubagentDropdownOpen(false);
    if (restoreFocus) subagentTriggerRef?.focus();
  };

  const handleSubagentDropdownKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSubagentDropdown(true);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      const activeRow = subagentDropdownRows().find((row) => row === deepActiveElement(document));
      if (!activeRow) return;
      event.preventDefault();
      event.stopPropagation();
      activeRow.click();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;

    const rows = subagentDropdownRows();
    if (rows.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const activeIndex = rows.findIndex((row) => row === deepActiveElement(document));
    let nextIndex = activeIndex;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = rows.length - 1;
    if (event.key === 'ArrowDown') nextIndex = activeIndex < 0 ? 0 : (activeIndex + 1) % rows.length;
    if (event.key === 'ArrowUp') nextIndex = activeIndex < 0 ? rows.length - 1 : (activeIndex - 1 + rows.length) % rows.length;
    rows[nextIndex]?.focus();
  };

  type ChildDirectoryRead = 'first' | 'next' | 'highlights';
  const [childDirectory, setChildDirectory] = createSignal<{ parent: string; items: readonly FlowerSubagentSummary[]; next?: import('./flowerReadingDocument').ReadingChildCursor; busy: boolean; failed?: ChildDirectoryRead }>();
  const statusPreviewLimit = 4;
  const [childHighlightsStale, setChildHighlightsStale] = createSignal('');
  let childDirectoryRead: AbortController | undefined;
  let pendingChildChanges: Map<string, FlowerChildChange> | undefined;
  const readChildDirectory = async (parent: string, mode: ChildDirectoryRead) => {
    const read = props.adapter.reading?.children;
    if (!read || !parent || parent !== selectedThreadID()) return;
    const directory = childDirectory();
    const prior = directory?.parent === parent ? directory : undefined;
    if (mode === 'next' && (!prior?.next || prior.busy)) return;
    childDirectoryRead?.abort();
    const controller = new AbortController();
    childDirectoryRead = controller;
    const changes = new Map<string, FlowerChildChange>();
    pendingChildChanges = changes;
    const items = prior?.items ?? selectedThread()?.subagents?.filter(child => child.parent_thread_id === parent) ?? [];
    setChildDirectory({ parent, items, next: prior?.next, busy: true });
    try {
      const page = await read(parent, mode === 'next' ? prior?.next : undefined, controller.signal);
      if (controller.signal.aborted || parent !== selectedThreadID()) return;
      const merged = new Map((mode === 'first' ? [] : items).map(child => [child.thread_id, child]));
      for (const child of page.highlights ?? []) merged.set(child.thread_id, child);
      for (const child of page.children) merged.set(child.thread_id, child);
      let current: readonly FlowerSubagentSummary[] = [...merged.values()];
      for (const change of changes.values()) current = applyFlowerChildChange(current, change);
      setChildDirectory({ parent, items: current, next: mode === 'highlights' ? prior?.next : page.next, busy: false });
    } catch (error) {
      if (controller.signal.aborted || parent !== selectedThreadID()) return;
      setChildDirectory(current => ({ parent, items: current?.items ?? items, next: prior?.next, busy: false, failed: mode }));
      notifyThreadActionError(error instanceof Error ? error.message : String(error));
    } finally {
      if (changes === pendingChildChanges) pendingChildChanges = undefined;
    }
  };
  const [statusInventoryMounted, setStatusInventoryMounted] = createSignal(false);
  createEffect(() => {
    const parent = childHighlightsStale();
    if (!parent || parent !== selectedThreadID() || !statusInventoryMounted() || childDirectory()?.busy) return;
    const timer = window.setTimeout(() => {
      setChildHighlightsStale('');
      if (childDirectory()?.next) void readChildDirectory(parent, 'highlights');
    }, 150);
    onCleanup(() => window.clearTimeout(timer));
  });
  createEffect(on(() => (subagentDropdownOpen() || statusInventoryMounted()) && selectedThread()?.history_window?.child_count
    ? selectedThreadID() : '', parent => {
    childDirectoryRead?.abort();
    if (parent) void readChildDirectory(parent, 'first');
  }));
  onCleanup(() => childDirectoryRead?.abort());
  const openSubagents = () => {
    if (!subagentDropdownOpen()) setSettledSubagentsExpanded(false);
    setSubagentDropdownOpen((open) => !open);
  };

  const subagentSummaryFromItem = (parentThreadID: string, item: FlowerSubagentPanelItem): FlowerSubagentSummary => {
    const childThreadID = trimString(item.threadID);
    const canonical = selectedSubagentSummaries()?.find((summary) => (
      trimString(summary.parent_thread_id) === parentThreadID
      && trimString(summary.thread_id) === childThreadID
    ));
    if (canonical) return canonical;
    return {
      parent_thread_id: parentThreadID,
      thread_id: childThreadID,
      title: '', title_status: 'unset', title_generation: 0,
      task_name: trimString(item.taskName) || trimString(item.title),
      task_description: trimString(item.taskDescription),
      status: item.status,
      can_send_input: false,
      can_interrupt: false,
      can_close: false,
      created_at_ms: item.createdAtMs,
      updated_at_ms: item.updatedAtMs,
    };
  };

  const acceptActiveSubagentCurrent = (
    parentThreadID: string,
    current: FlowerSubagentDetail['current'],
    summary?: FlowerSubagentSummary,
    modelContext?: FlowerLiveStreamEnvelope['model_context'],
    contextUsage?: FlowerLiveStreamEnvelope['context_usage'],
    contextCompactions?: FlowerLiveStreamEnvelope['context_compactions'],
    timelineDecorations?: FlowerLiveStreamEnvelope['timeline_decorations'],
    restoring = false,
    observation?: ThreadObservation,
  ): boolean => {
    const childThreadID = trimString(current.thread_id);
    const viewVersion = current.view_version;
    if (!parentThreadID || !childThreadID || !Number.isSafeInteger(viewVersion) || viewVersion < 0) return false;
    const selected = untrack(activeSubagentDetail);
    if (!selected || selected.parentThreadID !== parentThreadID || selected.childThreadID !== childThreadID) return false;
    const nextSummary = summary
      && trimString(summary.parent_thread_id) === parentThreadID
      && trimString(summary.thread_id) === childThreadID
      ? summary
      : selected.summary ?? subagentSummaryFromItem(parentThreadID, selected.item);
    const projected = projectSubagentDetailThread({ summary: nextSummary, current }, untrack(subagentDetailThread), {
      model_context: modelContext, context_usage: contextUsage,
      context_compactions: contextCompactions, timeline_decorations: timelineDecorations,
    });
    if (!projected) {
      throw new Error('Subagent current view is invalid.');
    }
    buildFlowerTimelineEntries(projected);
    const cached = threadCache().views.get(childThreadID);
    if (cached && threadCache().hasCurrentDetail(childThreadID) && viewVersion < cached.version) return false;
    const result = receiveThreadDetail({ thread: projected, version: viewVersion }, 'live_current', current, true, observation, !restoring);
    if (cached?.version === viewVersion) {
      // Context supplements have independent acceptance at the same actor
      // version, exactly as the selected root detail does.
      const context = { model_context: modelContext, context_usage: contextUsage,
        context_compactions: contextCompactions, timeline_decorations: timelineDecorations };
      setThreadCache(cache => cache.updateDetailAdjuncts(childThreadID,
        thread => applyFlowerRuntimeContext(thread as FlowerThreadSnapshot, context)));
    }
    if (!threadCache().views.has(childThreadID)) {
      const error = new Error('Subagent detail did not remain available after receipt.');
      reportThreadDetailDiagnostic(childThreadID, 'detail_not_converged', 'live_current', error, viewVersion, result);
      throw error;
    }
    const accepted = result.state === 'accepted';
    setActiveSubagentDetail(active => !active || active.parentThreadID !== parentThreadID || active.childThreadID !== childThreadID ? active : {
      ...active, summary: nextSummary, connectionEpoch: liveTransport.connectionEpoch(), error: '',
    });
    if (accepted) {
      subagentDetailScroll.measureAfterLayout();
    }
    return accepted;
  };

  const refreshActiveSubagentDetail = async (scrollToBottom = false, input = subagentReadingInput, preserveReading = false, demandSignal?: AbortSignal): Promise<boolean> => {
    const active = untrack(activeSubagentDetail);
    if (!active) return false;
    subagentDetailReadController?.abort();
    const readController = new AbortController();
    subagentDetailReadController = readController;
    const cancelDemand = () => readController.abort();
    demandSignal?.addEventListener('abort', cancelDemand, { once: true });
    if (demandSignal?.aborted) readController.abort();
    const requestEpoch = liveTransport.connectionEpoch();
    const generation = ++subagentDetailGeneration;
    if (scrollToBottom) setSubagentTailReveal(active.childThreadID);
    const request: typeof active = { ...active, generation, requestStatus: preserveReading ? 'history' : 'loading', error: '' };
    setActiveSubagentDetail(request);
    if (subagentTailPreparing() && subagentDetailThread()) subagentDetailScroll.flushLayout();
    const releaseRead = threadCache().beginRuntimeRead(request.childThreadID);
    const observer = computerObserverID();
    const previousInput = subagentReadingInput;
    const handoffIDs = input.item_ids ?? input.retain_item_ids;
    const handoff = preserveReading && handoffIDs ? { controller: readController, itemIDs: new Set(handoffIDs), moved: false } : undefined;
    subagentHandoff = handoff;
    let revision = 0;
    try {
      const detail = await recoverHistoryRequest(async signal => {
        revision = ++subagentReadingRevision;
        subagentPendingEnvelopes.clear();
        const detail = await props.adapter.loadSubagentDetail(request.parentThreadID, request.childThreadID,
          { reading_tail: true, ...(observer ? { observer_id: observer, reading_revision: revision } : {}) }, signal);
        return detail;
      }, copy().chat.syncTimeout, readController.signal);
      protectReadingHandoff(true);
      readController.signal.throwIfAborted();
      if (revision !== subagentReadingRevision || observer !== computerObserverID()) return false;
      subagentReadingInput = input.skip_folded ? { item_ids: detail.current.items?.map(item => item.id) } : input;
      const parentThreadID = trimString(detail.summary.parent_thread_id);
      const childThreadID = trimString(detail.summary.thread_id);
      if (
        parentThreadID !== request.parentThreadID
        || childThreadID !== request.childThreadID
        || trimString(detail.current.thread_id) !== request.childThreadID
      ) {
        throw new Error('Subagent detail identity does not match the selected thread.');
      }
      try {
        if (!projectSubagentDetailThread(detail)) throw new Error();
      } catch {
        throw new Error('Subagent detail is invalid.');
      }
      const current = untrack(activeSubagentDetail);
      if (!current || current.generation !== generation || requestEpoch !== liveTransport.connectionEpoch()) return false;
      const readingAnchor = preserveReading ? visibleHistoryAnchor(subagentDetailScroll) : undefined;
      if (preserveReading) { subagentDetailScroll.stopFollowing(); subagentDetailScroll.preserveLayoutAnchor(readingAnchor); }
      batch(() => {
        acceptActiveSubagentCurrent(request.parentThreadID, { ...detail.current, ...(detail.window ? { window: detail.window } : {}) }, detail.summary, detail.model_context, detail.context_usage, detail.context_compactions, detail.timeline_decorations, true, observer ? readingObservation(true, revision) : undefined);
        acceptHistoryReading(revision, true);
      });
      setActiveSubagentDetail((latest) => (
        latest?.generation === generation ? { ...latest, requestStatus: 'idle', error: '' } : latest
      ));
      subagentDetailScroll.flushLayout();
      if (readingAnchor) {
        requestTranscriptAnimationFrame(() => {
          if (readingAnchor.isConnected) subagentDetailScroll.finishDisclosure(readingAnchor);
        });
      }
      if (subagentTailPreparing()) subagentDetailScroll.flushLayout();
      return true;
    } catch (error) {
      if (handoff?.moved && untrack(activeSubagentDetail)?.generation === generation && requestEpoch === liveTransport.connectionEpoch()) {
        if (subagentHandoff === handoff) subagentHandoff = undefined;
        subagentReadingInput = previousInput;
        subagentHistoryEdgeKey = '';
        subagentReadingPending = true;
        return await refreshActiveSubagentDetail(false, previousInput, false);
      }
      if ((error as { code?: unknown })?.code === 'flower_live_sync_error') liveTransport.fail(error, requestEpoch);
      if (!readController.signal.aborted && preserveReading) subagentEdgeRecoverable = recoverableHistoryRead(error);
      setActiveSubagentDetail((current) => (
        current?.generation === generation
          ? { ...current, requestStatus: 'idle', error: readController.signal.aborted ? '' : threadDetailUserError(error) }
          : current
      ));
      return false;
    } finally { demandSignal?.removeEventListener('abort', cancelDemand); if (subagentHandoff === handoff) subagentHandoff = undefined; releaseRead(); }
  };

  let subagentHistoryEdgeKey = '';
  let subagentReadingPending = false;
  let subagentHistoryDirection: 'before' | 'after' | undefined;
  const childReadAhead = createHistoryReadAhead();
  let subagentHistoryFrame = 0;
  const scheduleSubagentHistoryReading = () => {
    if (subagentHistoryFrame || surfaceDisposed) return;
    subagentHistoryFrame = requestTranscriptAnimationFrame(() => {
      subagentHistoryFrame = 0;
      void continueSubagentHistoryReading();
    });
  };
  onCleanup(() => cancelTranscriptAnimationFrame(subagentHistoryFrame));
  const continueSubagentHistoryReading = async () => {
    const active = untrack(activeSubagentDetail);
    const window = subagentDetailThread()?.history_window;
    const viewport = subagentDetailScroll.viewport();
    if (active?.requestStatus === 'history') return;
    if (!subagentReadingPending || !active || !window || !viewport || !props.adapter.loadHistory || active.requestStatus !== 'idle' || subagentTailPreparing()) { childHistoryLoading.finish(); return; }
    subagentReadingPending = false;
    const gap = historyGapRequest(viewport, subagentHistoryDirection, window);
    const input = gap ?? historyReadingRequest(window,
      { top: viewport.scrollTop, height: viewport.scrollHeight, viewport: viewport.clientHeight },
      subagentDetailScroll.followingLatest(), subagentHistoryDirection, subagentReadingInput, childReadAhead.margin(viewport.clientHeight, performance.now()));
    if (!input) { childHistoryLoading.finish(); return; }
    const readable = new Set<string>();
    const protectedIDs = protectedHistoryItems(subagentDetailScroll, readable);
    const key = historyReadingKey(active.childThreadID, window, input, protectedIDs);
    if (key === subagentHistoryEdgeKey) { childHistoryLoading.finish(); return; }
    subagentHistoryEdgeKey = key;
    subagentEdgeRecoverable = false;
    childHistoryLoading.read(viewport, gap ? 'gap' : subagentHistoryDirection ?? 'before');
    let interest = gap ? input : foldedReading(active.childThreadID, viewport, input, protectedIDs);
    const quiet = hasReadingTail(window, subagentReadingInput);
    const outline = outlinePreview(active.childThreadID, input, window, Boolean(gap));
    if (!outline && interest.skip_folded === 'turn' && props.adapter.loadTurnRequest) {
      setActiveSubagentDetail(current => current?.generation === active.generation ? { ...current, requestStatus: 'history' } : current);
      try {
        if (await childRequestPreview.consume(active.childThreadID, window, interest)) return;
        if (activeSubagentID() !== active.childThreadID) return;
      } finally {
        setActiveSubagentDetail(current => current?.generation === active.generation ? { ...current, requestStatus: 'idle' } : current);
        scheduleSubagentHistoryReading();
      }
    }
    if (input.anchor_id && (outline || quiet || !interest.skip_folded)) {
      subagentDetailReadController?.abort();
      const controller = new AbortController();
      subagentDetailReadController = controller;
      const signal = AbortSignal.any([navigationReadController.signal, controller.signal]);
      const epoch = liveTransport.connectionEpoch();
      if (quiet || outline) setChildPreview(controller);
      setActiveSubagentDetail(current => current?.generation === active.generation ? { ...current, requestStatus: 'history', error: '' } : current);
      try {
        const anchor = threadCache().runtimeItem(active.childThreadID, input.anchor_id);
        const preview = outline ?? readingPreviewRequest(interest, input);
        const started = performance.now();
        const read = (readSignal: AbortSignal) => props.adapter.loadSubagentDetail(active.parentThreadID, active.childThreadID, preview, readSignal);
        const page = await recoverHistoryRequest(read, copy().chat.syncTimeout, signal);
        signal.throwIfAborted();
        if (untrack(activeSubagentDetail)?.generation !== active.generation || epoch !== liveTransport.connectionEpoch()) return;
        if (page.current.thread_id !== active.childThreadID || page.summary.parent_thread_id !== active.parentThreadID) throw new Error('Subagent page identity differs.');
        assertAdjacentHistoryPage(preview, anchor, page.current);
        childReadAhead.received(performance.now() - started);
        if ((quiet || outline && page.window?.folded_ranges?.length) && retainReadingPage(active.childThreadID, anchor, page.current, page.window ?? page.current.window, page, subagentDetailScroll)) {
          if (readable && subagentHistoryEdgeKey === key && foldedHistoryDemandPending(viewport, window, subagentDetailThread()?.history_window, input.direction, readable, Boolean(interest.skip_folded || page.window?.folded_ranges?.length))) subagentReadingPending = true;
          scheduleSubagentHistoryReading();
          return;
        }
        if (!interest.skip_folded && !page.window?.folded_ranges?.length) {
          const ids = readingSelection(active.childThreadID, page.current.items ?? [], input.direction === 'before' ? 'before' : 'after', subagentDetailScroll);
          if (!ids) throw new Error('History selection did not advance.');
          interest = { item_ids: ids };
        }
      } catch (error) {
        if (!signal.aborted && untrack(activeSubagentDetail)?.generation === active.generation) {
          subagentEdgeRecoverable = recoverableHistoryRead(error);
          setActiveSubagentDetail(current => current?.generation === active.generation ? { ...current, error: copy().chat.history.failed } : current);
        }
        return;
      } finally {
        if (childPreview() === controller) setChildPreview(undefined);
        setActiveSubagentDetail(current => current?.generation === active.generation ? { ...current, requestStatus: 'idle' } : current);
        scheduleSubagentHistoryReading();
      }
    }
    const accepted = await refreshActiveSubagentDetail(false, interest, true);
    if (!accepted || activeSubagentID() !== active.childThreadID) { scheduleSubagentHistoryReading(); return; }
    requestTranscriptAnimationFrame(() => {
      if (subagentHistoryEdgeKey === key && activeSubagentID() === active.childThreadID
        && readable && foldedHistoryDemandPending(viewport, window, subagentDetailThread()?.history_window, input.direction, readable, Boolean(interest.skip_folded))) subagentReadingPending = true;
      scheduleSubagentHistoryReading();
    });
  };
  const updateSubagentHistoryScroll = () => {
    subagentDetailScroll.onScroll();
  };

  const operateSubagentInput = async (action: SubagentInputAction, itemID: string, fingerprint?: string): Promise<void> => {
    const selected = untrack(activeSubagentDetail);
    const operate = props.adapter.operateSubagentInput;
    if (!selected || !operate || props.adapter.canMutate === false) return;
    const key = subagentInputKey(itemID);
    const previous = subagentInputCommands()[key];
    if (previous?.busy) return;
    const requestID = previous?.action === action && previous.fingerprint === fingerprint ? previous.requestID : createFlowerClientRequestID();
    const command: SubagentInputCommand = { busy: true, error: '', action, requestID, fingerprint };
    const epoch = liveTransport.connectionEpoch();
    const stillSelected = () => {
      const active = untrack(activeSubagentDetail);
      return active?.parentThreadID === selected.parentThreadID && active.childThreadID === selected.childThreadID
        && active.generation === selected.generation && epoch === liveTransport.connectionEpoch();
    };
    setSubagentInputCommands((commands) => ({ ...commands, [key]: command }));
    try {
      const detail = await readDetail(() => operate(selected.parentThreadID, selected.childThreadID, {
        action, item_id: itemID, client_request_id: requestID,
        ...(fingerprint ? { expected_input_fingerprint: fingerprint } : {}),
      }));
      if (!stillSelected()) return;
      if (detail.summary.parent_thread_id !== selected.parentThreadID || detail.summary.thread_id !== selected.childThreadID
        || detail.current.thread_id !== selected.childThreadID) throw new Error('Subagent input response identity mismatch.');
      // Command receipts cannot replace a bounded historical reading interval.
      if (props.adapter.loadHistory) void refreshActiveSubagentDetail();
      else acceptActiveSubagentCurrent(selected.parentThreadID, detail.current, detail.summary, detail.model_context, detail.context_usage, detail.context_compactions, detail.timeline_decorations);
      setSubagentInputCommands((commands) => { const next = { ...commands }; delete next[key]; return next; });
    } catch (error) {
      if (!stillSelected()) return;
      const code = (error as { code?: string })?.code;
      const text = code === 'subagent_input_busy' ? subagentsCopy().input.busy
        : code === 'subagent_input_conflict' ? subagentsCopy().input.changed : subagentsCopy().input.failed;
      setSubagentInputCommands((commands) => ({ ...commands, [key]: { ...command, busy: false, error: text } }));
      void refreshActiveSubagentDetail();
    } finally {
      setSubagentInputCommands((commands) => commands[key] === command
        ? { ...commands, [key]: { ...command, busy: false } } : commands);
    }
  };

  const openSubagentDetail = (item: FlowerSubagentPanelItem, opener?: HTMLElement) => {
    const parentID = trimString(selectedThread()?.thread_id);
    const childID = trimString(item.threadID);
    if (!parentID || item.parentThreadID !== parentID || !selectedSubagentItems().some(child => child.parentThreadID === parentID && child.threadID === childID)) return;
    const previousChildID = activeSubagentDetail()?.childThreadID;
    if (!previousChildID) subagentDetailOpener = opener;
    if (previousChildID !== childID) childReading.remember();
    if (previousChildID && previousChildID !== childID) releaseHistoryInterest(previousChildID, ++subagentReadingRevision, true);
    subagentDetailGeneration += 1;
    childObservationRecovery.reset();
    subagentReadingInput = {};
    subagentHistoryEdgeKey = ''; subagentReadingPending = false; subagentHistoryDirection = undefined;
    childHistoryLoading.finish();
    setSubagentInputCommands({});
    resetSubagentDetailScroll(true);
    setActiveSubagentDetail({
      parentThreadID: parentID,
      childThreadID: childID,
      item,
      generation: subagentDetailGeneration,
      requestStatus: 'idle',
      summary: null,
      error: '',
    });
    setSubagentDropdownOpen(false);
    void refreshActiveSubagentDetail(true);
  };

  const launchChatTurn = async (promptInput: string, intentContext?: ContextActionEnvelope, submissionMode: 'steer' | 'queue' = 'steer') => {
    if (pendingThreadSelection()) return;
    // Preserve focus ownership while preparing this immutable submission.
    const focusOwner = typeof document === 'undefined' ? null : deepActiveElement(document);
    const focusSelectionSequence = threadLoadSequence;
    const followInterruption = transcriptScroll.userInterruptionRevision();
    if (!settingsReady()) {
      notifyComposerError(settingsError() || copy().chat.loadingSettings);
      return;
    }
    if (!readyForChat()) {
      notifyComposerError(selectedModelNeedsAttention() ? selectedModelAvailabilityMessage() : copy().chat.configureProviderBeforeChat);
      return;
    }
    if (selectedThreadReadOnly()) {
      notifyComposerError(selectedThreadReadOnlyDisplay());
      return;
    }
    if (!handlerAllowsSubmitIntent()) {
      const state = handlerState();
      notifyComposerError('message' in state ? state.message : copy().chat.handlerStillStarting);
      return;
    }
    const operation = currentComposerDraftOperation();
    if (!composerDraftOperationCurrent(operation)) return;
    const submissionDraft = operation.session.snapshot().value;
    const authoredText = flowerDraftPrompt(promptInput, submissionDraft.references);
    const submittedText = hasVisibleFlowerText(authoredText) ? authoredText : '';
    if (!submittedText && !composerHasAttachments() && !composerHasExplicitReferences()) {
      notifyComposerError(copy().chat.enterMessageBeforeSending);
      return;
    }
    const inspection = inspectFlowerText(submittedText);
    if (!inspection) {
      notifyComposerError(attachmentCopy().invalidText);
      return;
    }
    const clientRequestID = submissionDraft.client_request_id || createFlowerClientRequestID();
    const operationMode = inspection.codePoints > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT
      ? 'preparing_long_text_submission' as const
      : 'ordinary' as const;
    const selectedID = trimString(selectedThreadID());
    const embeddedContext = operation.session.snapshot().value.omit_embedded_context ? undefined : (props.embeddedConversation?.contextAction
      ?? (!selectedID ? props.embeddedConversation?.initialContextAction : undefined));
    const frozenContextAction = intentContext && embeddedContext
      ? { ...embeddedContext, context: [...embeddedContext.context, ...intentContext.context] }
      : intentContext ?? embeddedContext;
    const notifyEmbeddedAccepted = props.embeddedConversation?.onAccepted;
    const prepareEmbeddedTurn = props.embeddedConversation?.prepareTurn;
    const launchCanvasID = props.embeddedConversation?.tessivenCanvasID;
    const launchAdapter = props.adapter;
    const capturedDecision = currentHandlerDecision();
    const presentation: 'composer' | 'queue' = submissionMode === 'queue' && (selectedThreadHasActiveTurnEvidence()
      || visibleTransportOutbox().some(entry => entry.delivery !== 'failed' && !entry.terminalError)) ? 'queue' : 'composer';
    const frozenModelID = selectedComposerModelID();
    const frozenPermissionType = composerPermissionType();
    const frozenReasoningSelection = serializeFlowerReasoningSelection(composerLaunchReasoningSelection());
    const frozenWorkingDir = displayedWorkingDirectory();
    const frozenDisplayedWorkingDir = displayedWorkingDirectory();
    const frozenCapabilityRevision = currentAttachmentSnapshot().capability?.revision;
    const operationClaim = operation.session.mutate((value) => (
      value.client_request_id && value.client_request_id !== clientRequestID
        ? value
        : {
          ...value,
          text: promptInput,
          mode: operationMode,
          client_request_id: clientRequestID,
          model_id: frozenModelID,
          working_dir: frozenWorkingDir,
          capability_revision: frozenCapabilityRevision,
        }
    ));
    if (
      !operationClaim
      || operationClaim.kind !== 'committed'
      || operationClaim.snapshot.value.client_request_id !== clientRequestID
      || !composerDraftOperationCurrent(operation)
    ) return;
    props.embeddedConversation?.onSubmit?.();
    const launchController = operation.controller;
    const launchSessionKey = operation.sessionKey;
    const scopeBinding = [...pendingAdmissionHandoffs.values()].find(handoff => handoff.sessionKey === launchSessionKey)?.scopeBinding ?? { transferred: false };
    const submissionScopeKey = () => scopeBinding.transferred && scopeBinding.threadID ? scopeBinding.threadID : launchSessionKey;
    const submissionSession = () => submissionScopeKey() === launchSessionKey ? operation.session : draftSessionFor(submissionScopeKey());
    const frozenDraft = operationClaim.snapshot.value;
    const frozenTextRevision = operationClaim.snapshot.text_revision;
    const frozenAttachmentLocalIDs = new Set(frozenDraft.attachments.map(item => item.local_id));
    const draftReasoningSelection = !selectedID ? frozenReasoningSelection : undefined;
    const draftModelID = !selectedID ? frozenDraft.model_id ?? '' : '';
    const launchModelID = frozenDraft.model_id ?? frozenModelID;
    const draftPermissionType = !selectedID ? frozenDraft.permission_type_override : undefined;
    const draftWorkingDir = !selectedID ? frozenDraft.working_dir ?? '' : '';
    let cancelRequested = false;
    // Transport ownership is request-scoped. Once the immutable request has
    // been captured below, later edits to this thread's composer must not
    // cancel the request or become owned by its eventual response.
    const submissionCurrent = () => !cancelRequested && composerDraftOperationActive(operation);
    let preparedLongTextLocalID = '';
    let consumedAttachmentLocalIDs: readonly string[] = [];
    const attachmentItemsForSubmission = (snapshot: FlowerAttachmentControllerSnapshot) => snapshot.items.filter((item) => (
      frozenAttachmentLocalIDs.has(item.local_id) || item.local_id === preparedLongTextLocalID
    ));
    const cancelLongTextSubmission = () => {
      cancelRequested = true;
      if (preparedLongTextLocalID) launchController.cancel(preparedLongTextLocalID);
      setLongTextPreparing(false);
    };
    cancelActiveLongTextSubmission = cancelLongTextSubmission;
    const settleAcceptedComposerDraft = (canonicalThreadID: string) => {
      const canonicalSessionKey = trimString(canonicalThreadID);
      scopeBinding.threadID = canonicalSessionKey;
      // A peer can already be editing the canonical thread when this response
      // arrives. Keep both drafts in that case; do not overwrite its controller.
      const destinationOccupied = canonicalSessionKey && hasOrdinaryFlowerDraft(draftCoordinator.read(canonicalSessionKey).value);
      if (!scopeBinding.transferred && !destinationOccupied && isPendingDraftKey(launchSessionKey) && canonicalSessionKey && canonicalSessionKey !== launchSessionKey) {
        scopeBinding.transferred = true;
        if (launchChatTurnInFlight.has(launchSessionKey)) {
          launchChatTurnInFlight.add(canonicalSessionKey);
          setPreparingSendRevision(revision => revision + 1);
        }
        // A refreshed origin belongs only to first-turn intent, not to the
        // newer user edits carried into an accepted conversation.
        draftSessionFor(launchSessionKey).mutate(value => ({
          ...value, references: value.references.filter(reference => reference.kind !== 'page_context'),
        }));
        draftCoordinator.moveScope(launchSessionKey, canonicalSessionKey);
      }
      const submitted = transportOutbox().entries.get(clientRequestID);
      if (submitted && (presentation === 'composer' || restoredSubmissionSnapshot)) {
        consumeSubmittedComposerDraft(submitted, submissionScopeKey(), restoredSubmissionSnapshot?.text_revision);
      }
      const controller = attachmentControllerFor(submissionScopeKey());
      const stagingScopeID = controller.snapshot().staging_scope?.staging_scope_id;
      const scopeStillPending = stagingScopeID && [...transportOutbox().entries.values()].some(entry => entry.requestId !== clientRequestID && entry.input.staging_scope?.staging_scope_id === stagingScopeID);
      if (controller.snapshot().items.length === 0 && !scopeStillPending) releaseAttachmentStagingScope(submissionScopeKey());
      notifyEmbeddedAccepted?.({ client_request_id: clientRequestID, thread_id: canonicalThreadID });
    };
    let restoredSubmissionSnapshot: FlowerComposerDraftSnapshot | undefined;
    let handedToOutbox = false;
    try {
      let attachmentSnapshot = launchController.snapshot();
      let attachmentItems = attachmentItemsForSubmission(attachmentSnapshot);
      if (attachmentItems.length !== attachmentSnapshot.items.length || attachmentItems.length !== frozenAttachmentLocalIDs.size
        || flowerAttachmentIDs(attachmentItems) === null) return;
      let launchStagingScope = attachmentSnapshot.staging_scope;
      if (launchStagingScope && selectedID && launchStagingScope.target_id !== selectedID) {
        launchStagingScope = await ensureAttachmentStagingScope(submissionScopeKey());
        attachmentSnapshot = launchController.snapshot();
      }
      if (attachmentItems.length > 0 || inspection.codePoints > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT) {
        if (
          !launchModelID
          || !props.adapter.loadAttachmentCapability
          || !props.adapter.createAttachmentStagingScope
          || !props.adapter.uploadAttachment
        ) {
          notifyComposerError(attachmentCopy().unavailable);
          return;
        }
        if (attachmentSnapshot.capability?.model_id !== launchModelID) {
          const capabilitySequence = ++attachmentCapabilitySequence;
          try {
            const capability = await loadComposerAttachmentCapability(launchModelID);
            if (!submissionCurrent() || capabilitySequence !== attachmentCapabilitySequence) return;
            if (capability.model_id !== launchModelID) throw new Error('Attachment capability model identity changed.');
            launchController.setCapability(capability);
          } catch {
            if (submissionCurrent() && capabilitySequence === attachmentCapabilitySequence) {
              launchController.markCapabilityUnavailable();
              notifyComposerError(attachmentCopy().errorUploadFailed);
            }
            return;
          }
        }
        if (!launchStagingScope) {
          try { launchStagingScope = await ensureAttachmentStagingScope(submissionScopeKey()); }
          catch { notifyComposerError(attachmentCopy().errorUploadFailed); return; }
        }
        attachmentSnapshot = launchController.snapshot();
        attachmentItems = attachmentItemsForSubmission(attachmentSnapshot);
      }
      if (!submissionCurrent()) return;
      if (attachmentItems.filter((item) => frozenAttachmentLocalIDs.has(item.local_id)).length !== frozenAttachmentLocalIDs.size) return;
      if (attachmentItems.some((item) => item.status !== 'staged_ready')) return;
      if (inspection.codePoints > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT) {
        if (!attachmentSnapshot.capability?.supports_long_text) {
          notifyComposerError(attachmentCopy().unavailable);
          return;
        }
        setLongTextPreparing(true);
        const preparedLongText = launchController.addLongText(submittedText);
        if (preparedLongText.kind !== 'accepted') {
          notifyComposerError(attachmentCopy().unavailable);
          return;
        }
        preparedLongTextLocalID = preparedLongText.local_id;
        await launchController.waitForIdle();
        if (!submissionCurrent()) {
          launchController.remove(preparedLongTextLocalID);
          preparedLongTextLocalID = '';
          return;
        }
        attachmentSnapshot = launchController.snapshot();
        attachmentItems = attachmentItemsForSubmission(attachmentSnapshot);
        const prepared = attachmentItems.find((item) => item.local_id === preparedLongTextLocalID);
        if (prepared?.status !== 'staged_ready') {
          launchController.remove(preparedLongTextLocalID);
          preparedLongTextLocalID = '';
          notifyComposerError(attachmentCopy().unavailable);
          return;
        }
        const transitioned = submissionSession().mutate((value) => (
          value.client_request_id === clientRequestID
            ? {
              ...value,
              mode: 'ordinary',
              attachments: attachmentItems.map((item) => ({
                local_id: item.local_id,
                source: item.source,
                name: item.name,
                mime_type: item.mime_type,
                size_bytes: item.size_bytes,
                upload_request_id: item.request_id,
                attempt_state: item.status,
                ...(item.staged ? { staged: item.staged } : {}),
                ...(item.admitted ? { admitted: item.admitted } : {}),
              })),
              prepared_long_text_local_id: prepared.local_id,
              prepared_long_text_attachment_id: prepared.staged?.attachment_id,
            }
            : value
        ));
        if (
          transitioned.kind !== 'committed'
          || transitioned.snapshot.value.client_request_id !== clientRequestID
          || !submissionCurrent()
        ) {
          launchController.remove(preparedLongTextLocalID);
          preparedLongTextLocalID = '';
          return;
        }
        setLongTextPreparing(false);
      }
      const prompt = inspection.codePoints > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT ? '' : submittedText;
      attachmentSnapshot = launchController.snapshot();
      const readyItems = attachmentItemsForSubmission(attachmentSnapshot);
      const attachmentIDs = flowerAttachmentIDs(readyItems);
      if (!attachmentIDs || readyItems.length !== frozenAttachmentLocalIDs.size + (preparedLongTextLocalID ? 1 : 0)) return;
      launchStagingScope = attachmentSnapshot.staging_scope ?? launchStagingScope;
      if (attachmentIDs.length > 0 && !launchStagingScope) {
        notifyComposerError(attachmentCopy().unavailable);
        return;
      }
      const frozenReferences = frozenDraft.references;
      if (!prompt && readyItems.length === 0 && !frozenReferences.some(reference => reference.kind !== 'page_context')) {
        notifyComposerError(copy().chat.enterMessageBeforeSending);
        return;
      }
      consumedAttachmentLocalIDs = readyItems.map((item) => item.local_id);
      if (!submissionCurrent() || !settingsReady() || surfaceReadOnly()) return;
      try {
        const contextAction = flowerDraftContextAction(frozenReferences, copy().chat.titleFallback, frozenContextAction ?? undefined);
        const admittedThreadID = selectedID || scopeBinding.threadID;
        const launchInput: FlowerTurnLaunchInput = {
          submission_mode: submissionMode,
          client_request_id: clientRequestID,
          thread_id: admittedThreadID || undefined,
          ...(!admittedThreadID && launchCanvasID ? { tessiven_canvas_id: launchCanvasID } : {}),
          ...(launchStagingScope ? { staging_scope: launchStagingScope } : {}),
          prompt,
          ...(attachmentIDs.length > 0 ? { attachment_ids: attachmentIDs } : {}),
          ...(contextAction ? { context_action: contextAction } : {}),
          decision: admittedThreadID ? null : capturedDecision,
          ...(!admittedThreadID && draftPermissionType ? { permission_type: draftPermissionType } : {}),
          ...(!admittedThreadID && draftModelID ? { model_id: draftModelID } : {}),
          ...(!admittedThreadID && draftReasoningSelection ? { reasoning_selection: draftReasoningSelection } : {}),
          ...(!admittedThreadID ? { working_dir: draftWorkingDir } : {}),
        };
        const provisionalThreadSettings = !admittedThreadID && frozenPermissionType
          ? {
            ...(launchCanvasID ? { tessiven_canvas_id: launchCanvasID } : {}),
            model_id: launchModelID,
            working_dir: frozenDisplayedWorkingDir,
            permission_type: frozenPermissionType,
            ...(draftReasoningSelection ? { reasoning_selection: draftReasoningSelection } : {}),
          } satisfies TransportOutboxProvisionalThreadSettings
          : undefined;
        let storageGenerationRequest = launchAdapter.resolveStorageGeneration?.();
        // A paused predecessor may delay awaiting this captured request.
        void storageGenerationRequest?.catch(() => undefined);
        outboxOperations.set(clientRequestID, {
          adapter: launchAdapter,
          prepare: async () => {
            const decision = capturedDecision ?? await launchAdapter.resolveHandler({ thread_kind: 'chat', client_surface: 'flower_surface' });
            if (!decision.selected_handler || decision.blocker || decision.route === 'blocked') {
              throw new Error(decision.blocker?.message || copy().chat.handlerStillStarting);
            }
            // Resolve once for this explicit submission; retries retain the frozen generation.
            storageGenerationRequest ??= launchAdapter.resolveStorageGeneration?.();
            let storageGeneration: string | undefined;
            try { storageGeneration = await storageGenerationRequest; }
            catch (error) { storageGenerationRequest = undefined; throw error; }
            const preparedInput = { ...launchInput, decision: admittedThreadID ? null : decision,
              ...(storageGeneration ? { storage_generation: storageGeneration } : {}) };
            return prepareEmbeddedTurn ? prepareEmbeddedTurn(preparedInput) : preparedInput;
          },
        });
        pendingAdmissionHandoffs.set(clientRequestID, {
          sessionKey: launchSessionKey,
          selectionSequence: focusSelectionSequence,
          scopeBinding,
          settle: settleAcceptedComposerDraft,
        });
        if (threadLoadSequence === focusSelectionSequence
          && transcriptScroll.userInterruptionRevision() === followInterruption) followLatestThread();
        let durableOutbox = transportOutbox();
        const submittedFiles = launchController.localFiles().filter(file => consumedAttachmentLocalIDs.includes(file.local_id));
        submittedImages().capture(clientRequestID, readyItems, submittedFiles);
        setTransportOutbox((outbox) => {
          durableOutbox = outbox.put({
            presentation, preparation: 'pending',
            requestId: clientRequestID,
            threadId: admittedThreadID || launchSessionKey,
            input: launchInput,
            attachmentLabels: readyItems.map((attachment) => attachment.name),
            draftReferences: frozenDraft.references,
            draftText: promptInput,
            draftTextRevision: frozenTextRevision,
            draftAttachments: flowerComposerDraftAttachments(readyItems),
            createdAtMs: Date.now(),
            delivery: 'pending',
            ...(provisionalThreadSettings ? { provisionalThreadSettings } : {}),
          });
          return durableOutbox;
        });
        // The outbox owns frozen submission contents before request preparation.
        // Presentation hands off immediately. Dispatch still waits for durable
        // storage; the frozen outbox owns recovery and never owns later edits.
        handedToOutbox = true;
        const submittedAttachments = flowerComposerDraftAttachments(readyItems);
        outboxDraftRestorers.set(clientRequestID, () => {
          const sessionKey = transportOutbox().entries.get(clientRequestID)?.threadId ?? launchSessionKey;
          const value = draftSessionFor(sessionKey).snapshot().value;
          if (value.text || value.attachments.length || value.references.length) return false;
          const controller = attachmentControllerFor(sessionKey);
          const localFileIDs = new Set(submittedFiles.map(file => file.local_id));
          batch(() => {
            controller.hydrateDraft(submittedAttachments.map(item => ({
              local_id: item.local_id, request_id: item.upload_request_id, source: item.source,
              name: item.name, mime_type: item.mime_type, size_bytes: item.size_bytes,
              ...(!localFileIDs.has(item.local_id) && item.staged ? { staged: item.staged } : {}),
            })));
            controller.restoreLocalFiles(submittedFiles);
            restoredSubmissionSnapshot = draftSessionFor(sessionKey).mutate(current => ({ ...current, text: promptInput, references: frozenDraft.references,
              attachments: flowerComposerDraftAttachments(controller.snapshot().items), mode: 'ordinary', client_request_id: undefined })).snapshot;
            updateComposerSessionDraft(sessionKey, draft => ({ ...draft, chatDraft: promptInput, references: frozenDraft.references }));
          });
          return true;
        });
        consumeSubmittedComposerDraft(durableOutbox.entries.get(clientRequestID)!, submissionScopeKey());
        // Do not wait for IndexedDB or HTTP in the preparation guard.
        // Dispatch waits for durable storage in the sole owner above.
        void durableOutbox.flushPersistence().catch(() => undefined);
      } catch (error) {
        if (!handedToOutbox) {
          pendingAdmissionHandoffs.delete(clientRequestID);
          if (preparedLongTextLocalID) launchController.remove(preparedLongTextLocalID);
          if (composerSessionStillCurrent(launchSessionKey)) notifyComposerError(getErrorMessage(error));
        }
      }
    } finally {
      if (scopeBinding.transferred && scopeBinding.threadID) launchChatTurnInFlight.delete(scopeBinding.threadID);
      if (cancelActiveLongTextSubmission === cancelLongTextSubmission) cancelActiveLongTextSubmission = null;
      setLongTextPreparing(false);
      if (composerDraftOperationActive(operation)) {
        const shared = submissionSession().snapshot();
        if (!handedToOutbox && shared.value.client_request_id === clientRequestID) {
          submissionSession().mutate((value) => ({
            ...value,
            mode: inspection.codePoints > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT ? 'over_limit_editing' : 'ordinary',
            client_request_id: undefined,
            prepared_long_text_local_id: undefined,
            prepared_long_text_attachment_id: undefined,
          }));
        }
      }
      if (threadLoadSequence === focusSelectionSequence
        && transcriptScroll.userInterruptionRevision() === followInterruption) {
        requestComposerFocus(focusOwner);
      }
    }
  };

  const requestThreadStop = (threadID: string): Promise<void> => {
    const stoppingThreadID = trimString(threadID);
    if (!stoppingThreadID) return Promise.resolve();
    const existing = stopThreadRequests.get(stoppingThreadID);
    if (existing) return existing;
    if (stoppingThreadIDs().has(stoppingThreadID)) return Promise.resolve();
    const clicked = threadCache().views.get(stoppingThreadID)?.thread ?? threadCache().summaries.get(stoppingThreadID);
    if (!clicked?.stop_scope && flowerThreadIsStopping(clicked)) return Promise.resolve();
    const clickedRunID = clicked?.active_run_id ?? clicked?.current_execution?.run_id;
    let target = stopThreadTargets.get(stoppingThreadID);
    const resolveScope = !target && clicked?.stop_scope?.review;
    if (resolveScope && !props.adapter.reading?.reviewStop) return Promise.resolve();
    if (!target && clicked?.stop_scope && !resolveScope) {
      if (!clicked.stop_scope.snapshot) return Promise.resolve();
      target = { subtree: clicked.stop_scope.snapshot, client_request_id: createFlowerClientRequestID() };
      stopThreadTargets.set(stoppingThreadID, target);
    }
    if (!target && !resolveScope && clicked?.current_execution?.turn_id && clicked.current_execution.run_id) {
      target = { expected_turn_id: clicked.current_execution.turn_id, expected_run_id: clicked.current_execution.run_id,
        client_request_id: createFlowerClientRequestID() };
      stopThreadTargets.set(stoppingThreadID, target);
    }
    updateThreadIDMembership(setStoppingThreadIDs, stoppingThreadID, true);
    const request = (async () => {
      const requestEpoch = liveTransport.connectionEpoch();
      let awaitingTreeObservation = false;
      try {
        if (resolveScope) {
          const signal = navigationReadController.signal;
          const selection = threadLoadSequence;
          const scope = await props.adapter.reading!.reviewStop!(stoppingThreadID, signal);
          if (signal.aborted || surfaceDisposed || selectedThreadID() !== stoppingThreadID || selection !== threadLoadSequence || requestEpoch !== liveTransport.connectionEpoch()) return;
          const current = threadCache().views.get(stoppingThreadID)?.thread;
          if (!current || clickedRunID !== (current.active_run_id ?? current.current_execution?.run_id)) return;
          if (!scope.snapshot) {
            setThreadCache(cache => cache.updateDetailAdjuncts(stoppingThreadID, thread => ({ ...thread, stop_scope: scope })));
            return;
          }
          if (!current.stop_scope?.review && (!current.stop_scope || !frozenStopStillApplies(scope.snapshot, current.stop_scope))) return;
          target = { subtree: scope.snapshot, client_request_id: createFlowerClientRequestID() };
          stopThreadTargets.set(stoppingThreadID, target);
        }
        if (target?.subtree) {
          const frozen = target;
          const receipt = await withFlowerRequestDeadline(() => props.adapter.stopThread(stoppingThreadID, frozen), copy().chat.stopUnconfirmed);
          if (surfaceDisposed || stopThreadTargets.get(stoppingThreadID) !== frozen) return;
          if (receipt?.status === 'partial') {
            updateThreadIDMembership(setUnconfirmedStops, stoppingThreadID, true);
            notifyThreadActionError(copy().chat.stopPartial);
            return;
          }
          if (!receipt?.ok || requestEpoch !== liveTransport.connectionEpoch()) throw new Error('Subtree Stop was not fully acknowledged.');
          updateThreadIDMembership(setUnconfirmedStops, stoppingThreadID, false);
          awaitingTreeObservation = receipt.status === 'stopping';
          if (!awaitingTreeObservation) stopThreadTargets.delete(stoppingThreadID);
          return;
        }
        if (unconfirmedStops().has(stoppingThreadID) || !target) {
          const current = await requestThreadDetail(stoppingThreadID, 'user_action', true, true);
          if (!current || surfaceDisposed || requestEpoch !== liveTransport.connectionEpoch()) return;
          const execution = current.current_execution;
          if (current.cancellation || !flowerThreadHasActiveTurnEvidence(current)
            || !execution?.turn_id || !execution.run_id
            || (target ? execution.turn_id !== target.expected_turn_id || execution.run_id !== target.expected_run_id
              : !clickedRunID || execution.run_id !== clickedRunID)) {
            stopThreadTargets.delete(stoppingThreadID);
            updateThreadIDMembership(setUnconfirmedStops, stoppingThreadID, false);
            return;
          }
          if (!target) {
            target = { expected_turn_id: execution.turn_id, expected_run_id: execution.run_id, client_request_id: createFlowerClientRequestID() };
            stopThreadTargets.set(stoppingThreadID, target);
          }
        }
        const frozenTarget = target;
        await withFlowerRequestDeadline(() => props.adapter.stopThread(stoppingThreadID, frozenTarget), copy().chat.stopUnconfirmed);
        if (surfaceDisposed || requestEpoch !== liveTransport.connectionEpoch()) return;
        const confirmed = await requestThreadDetail(stoppingThreadID, 'user_action', true, true);
        if (!confirmed || (!confirmed.cancellation && flowerThreadHasActiveTurnEvidence(confirmed)
          && confirmed.current_execution?.turn_id === frozenTarget.expected_turn_id
          && confirmed.current_execution?.run_id === frozenTarget.expected_run_id)) {
          updateThreadIDMembership(setUnconfirmedStops, stoppingThreadID, true);
        } else {
          stopThreadTargets.delete(stoppingThreadID);
          updateThreadIDMembership(setUnconfirmedStops, stoppingThreadID, false);
        }
        if (selectedThreadDetailMatches(stoppingThreadID)) {
          returnToChat();
        }
      } catch (error) {
        const handoff = pendingStopFocusHandoff();
        if (handoff?.threadID === stoppingThreadID) {
          setPendingStopFocusHandoff(null);
        }
        console.error('Flower stop request failed.', { threadID: stoppingThreadID, error });
        updateThreadIDMembership(setStoppingThreadIDs, stoppingThreadID, false);
        const current = threadCache().views.get(stoppingThreadID)?.thread;
        if (!surfaceDisposed && (target?.subtree ? stopThreadTargets.get(stoppingThreadID) === target : requestEpoch === liveTransport.connectionEpoch()
          && !current?.cancellation && (!current || flowerThreadHasActiveTurnEvidence(current)))) {
          updateThreadIDMembership(setUnconfirmedStops, stoppingThreadID, true);
          notifyThreadActionError(copy().chat.stopUnconfirmed);
        }
      } finally {
        if (!awaitingTreeObservation) updateThreadIDMembership(setStoppingThreadIDs, stoppingThreadID, false);
        stopThreadRequests.delete(stoppingThreadID);
      }
    })();
    stopThreadRequests.set(stoppingThreadID, request);
    return request;
  };

  const stopSelectedThreadFromComposer = (): Promise<void> => {
    if (pendingThreadSelection()) return Promise.resolve();
    const stoppingThreadID = trimString(selectedThreadID());
    if (!stoppingThreadID) return Promise.resolve();
    if (!stopThreadRequests.has(stoppingThreadID)) {
      setPendingStopFocusHandoff(captureBottomActionFocus(stoppingThreadID));
    }
    return requestThreadStop(stoppingThreadID);
  };

  const submitChat = async (intent?: Readonly<{ fallbackPrompt?: string; context?: ContextActionEnvelope; submissionMode?: 'steer' | 'queue' }>) => {
    if (pendingThreadSelection()) return;
    if (composerTakingBackQueuedTurn()) return;
    composerHistory.reset();
    const draftText = composerRef?.value ?? currentComposerSessionDraft().chatDraft;
    const promptInput = draftText.trim() || !intent?.fallbackPrompt ? draftText : intent.fallbackPrompt;
    const prompt = promptInput;
    const promptInspection = inspectFlowerText(promptInput);
    const promptOverLimit = (promptInspection?.codePoints ?? 0) > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT;
    if (selectedThreadReadOnly()) {
      notifyComposerError(selectedThreadReadOnlyDisplay());
      return;
    }
    if (selectedInputRequest()) {
      await submitInputRequest();
      return;
    }
    if (prompt.length && !hasVisibleFlowerText(prompt) && !composerHasAttachments() && !composerHasExplicitReferences()) {
      setInvalidDraft({ key: currentComposerSessionKey(), text: draftText });
      return;
    }
    if (selectedThreadCanStop() && !promptOverLimit && !prompt && !composerHasAttachments() && !composerHasReferences()) {
      await stopSelectedThreadFromComposer();
      return;
    }
    if (threadLoadError() && selectedThreadID()) return;
    if (composerHasSubmissionBlockingAttachments()) return;
    const sessionKey = currentComposerSessionKey();
    if (selectedComposerPendingSend() || launchChatTurnInFlight.has(sessionKey)
      || !selectedThreadID() && (goalPreparingScopes().includes(sessionKey) || transportOutbox().forThread(sessionKey).some(entry => entry.operation === 'goal' && !entry.terminalError))) return;
    if (!prompt && !composerHasReadyAttachments() && !composerHasExplicitReferences()) return;
    if (modelPatchPending()) return;
    if (selectedProviderDisabled() && composerModelInteractive()) { openModelMenu(); return; }
    const retained = visibleTransportOutbox().find(entry => entry.presentation === 'composer'
      && (entry.delivery === 'failed' || entry.delivery === 'unknown'));
    if (retained) {
      const sameDraft = (retained.draftText ?? retained.input.prompt) === promptInput
        && JSON.stringify(retained.draftReferences ?? []) === JSON.stringify(currentComposerSessionDraft().references)
        && JSON.stringify(retained.draftAttachments?.map(item => item.local_id) ?? [])
          === JSON.stringify(currentAttachmentSnapshot().items.map(item => item.local_id));
      if (sameDraft) {
        if (retained.delivery === 'failed' && !retained.terminalError) retryOutboxEntry(retained);
        else notifyComposerError(retained.terminalError ? copy().chat.sendPreparationRecoveryDescription : copy().chat.sendUnknownDescription);
        return;
      }
      // Editing a known rejection replaces that unadmitted request. An unknown
      // request retains its identity and pauses later transport dispatch.
      if (retained.delivery === 'failed' && !retained.terminalError) discardUnsentOutboxEntry(retained);
      draftSessionFor(sessionKey).mutate(value => value.client_request_id === retained.requestId
        ? { ...value, client_request_id: undefined } : value);
    }
    launchChatTurnInFlight.add(sessionKey);
    setPreparingSendRevision(revision => revision + 1);
    try {
      await launchChatTurn(promptInput, intent?.context, intent?.submissionMode);
    } finally {
      launchChatTurnInFlight.delete(sessionKey);
      setPreparingSendRevision(revision => revision + 1);
    }
  };

  const [independentMessagePreparing, setIndependentMessagePreparing] = createSignal(false);
  let independentAttachmentController: FlowerAttachmentController | undefined;
  onCleanup(() => independentAttachmentController?.dispose());
  const canSubmitMessage = () => !independentMessagePreparing() && Boolean(selectedThreadID()) && bottomActionMode() === 'chat'
    && !pendingThreadSelection() && !selectedThreadReadOnly()
    && !selectedThreadStopPending() && !composerSendPreparing() && !selectedComposerPendingSend()
    && settingsReady() && readyForChat() && handlerAllowsSubmitIntent()
    && !threadLoadError() && !visibleTransportOutbox().some(entry => entry.delivery !== 'accepted');
  const submitMessage = async (input: Readonly<{ prompt: string; context?: ContextActionEnvelope; files?: readonly File[] }>): Promise<boolean> => {
    if (!canSubmitMessage() || !hasVisibleFlowerText(input.prompt) && !input.files?.length) return false;
    const inspection = inspectFlowerText(input.prompt);
    if (!inspection || inspection.codePoints > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT) return false;
    const threadID = selectedThreadID();
    const requestID = createFlowerClientRequestID();
    const adapter = props.adapter;
    const capturedDecision = currentHandlerDecision();
    const modelID = selectedComposerModelID();
    const selectionSequence = threadLoadSequence;
    const submissionCurrent = () => !surfaceDisposed && props.adapter === adapter && selectedThreadID() === threadID
      && threadLoadSequence === selectionSequence && selectedComposerModelID() === modelID;
    let attachmentController: FlowerAttachmentController | undefined;
    let stagingScope: FlowerAttachmentStagingScope | undefined;
    let handedToOutbox = false;
    setIndependentMessagePreparing(true);
    try {
      if (input.files?.length) {
        if (!adapter.createAttachmentStagingScope || !adapter.loadAttachmentCapability || !adapter.uploadAttachment) throw new Error(attachmentCopy().unavailable);
        const capability = await adapter.loadAttachmentCapability(modelID);
        if (!submissionCurrent() || capability.model_id !== modelID) throw new Error(attachmentCopy().unavailable);
        stagingScope = await adapter.createAttachmentStagingScope(threadID, { kind: 'thread' });
        if (stagingScope.target_id !== threadID) throw new Error(attachmentCopy().unavailable);
        attachmentController = createFlowerAttachmentController({ capability, stagingScope, upload: adapter.uploadAttachment, deleteStaged: adapter.deleteStagedAttachment });
        independentAttachmentController = attachmentController;
        if (!submissionCurrent()) throw new Error(copy().chat.sendPreparationRecoveryDescription);
        attachmentController.addFiles(input.files, 'file');
        await attachmentController.waitForIdle();
        if (attachmentController.snapshot().items.length !== input.files.length || attachmentController.snapshot().items.some(item => item.status !== 'staged_ready')) throw new Error(attachmentCopy().unavailable);
        if (!submissionCurrent()) throw new Error(copy().chat.sendPreparationRecoveryDescription);
      }
      const readyItems = attachmentController?.snapshot().items ?? [];
      const launchInput: FlowerTurnLaunchInput = {
        client_request_id: requestID, thread_id: threadID, prompt: input.prompt,
        ...(input.context ? { context_action: input.context } : {}),
        ...(stagingScope ? { staging_scope: stagingScope, attachment_ids: readyItems.map(item => item.staged!.attachment_id) } : {}),
        decision: null,
      };
      let storageGenerationRequest = adapter.resolveStorageGeneration?.();
      void storageGenerationRequest?.catch(() => undefined);
      outboxOperations.set(requestID, { adapter, prepare: async () => {
        const decision = capturedDecision ?? await adapter.resolveHandler({ thread_kind: 'chat', client_surface: 'flower_surface' });
        if (!decision.selected_handler || decision.blocker || decision.route === 'blocked') {
          throw new Error(decision.blocker?.message || copy().chat.handlerStillStarting);
        }
        storageGenerationRequest ??= adapter.resolveStorageGeneration?.();
        let storageGeneration: string | undefined;
        try { storageGeneration = await storageGenerationRequest; }
        catch (error) { storageGenerationRequest = undefined; throw error; }
        return { ...launchInput, ...(storageGeneration ? { storage_generation: storageGeneration } : {}) };
      } });
      // The existing durable outbox owns dispatch, uncertainty and recovery. No
      // composer request identity, text, attachment or reference is consumed.
      submittedImages().capture(requestID, readyItems, attachmentController?.localFiles() ?? []);
      setTransportOutbox(outbox => outbox.put({
        presentation: 'queue', preparation: 'pending', requestId: requestID, threadId: threadID,
        input: launchInput, attachmentLabels: readyItems.map(item => item.name), draftAttachments: flowerComposerDraftAttachments(readyItems), createdAtMs: Date.now(), delivery: 'pending',
      }));
      handedToOutbox = true;
      if (stagingScope) {
        const scope = stagingScope;
        pendingAdmissionHandoffs.set(requestID, { sessionKey: threadID, selectionSequence: threadLoadSequence,
          settle: () => { void adapter.releaseAttachmentStagingScope?.(scope).catch(() => undefined); } });
      }
      followLatestThread();
      await transportOutbox().flushPersistence();
      return true;
    } finally {
      attachmentController?.dispose();
      if (independentAttachmentController === attachmentController) independentAttachmentController = undefined;
      if (stagingScope && !handedToOutbox) void adapter.releaseAttachmentStagingScope?.(stagingScope).catch(() => undefined);
      setIndependentMessagePreparing(false);
    }
  };

  const resetCompose = () => {
    releaseNavigationReads();
    setThreadNavigationOpen(false);
    const requestID = trimString(props.focusThreadRequest?.request_id);
    if (requestID) props.onFocusThreadRequestConsumed?.(requestID);
    cancelDeferredThreadSelection();
    cancelThreadSelectionTransaction();
    threadLoadSequence += 1;
    cancelPresentedSelectionSchedule();
    setPresentedSelection(null);
    transcriptScroll.startFollowing();
    cancelSelectedThreadTailReveal();
    closeSubagentOverlays();
    sideChats.dismiss();
    setSelectedThreadID('');
    if (props.embeddedConversation) {
      const scope = props.embeddedConversation.scope;
      setEmbeddedDraftKeys(keys => ({ ...keys, [scope]: `${PENDING_NEW_THREAD_ID}:${scope}:${createFlowerClientRequestID()}` }));
    }
	// A new chat must not inherit a slash command or transient input state
	// from the previously selected thread.
    if (!isOrdinaryFlowerDraft(pendingDraftKey())) updateComposerSessionDraft(pendingDraftKey(), (draft) => ({
		...draft,
    modelIDOverride: undefined,
    reasoningOverride: undefined,
    reasoningModelID: undefined,
    workingDirDraft: undefined,
		chatDraft: '',
		references: [],
		inputPromptSignature: '',
		inputDrafts: {},
		activeInputQuestionID: '',
	}));
    if (!isOrdinaryFlowerDraft(pendingDraftKey())) draftSessionFor(pendingDraftKey()).mutate(value => ({ ...value, page_context_captured: false, inherited_defaults: undefined }));
		setThreadLoadError('');
    requestComposerFocus();
    void resolveHandlerDecision();
    returnToChat();
  };

  const draftDirectory = (value: FlowerComposerDraftValue) => normalizeAbsolutePath(value.working_dir_override ?? value.inherited_defaults?.working_dir ?? value.working_dir ?? '');
  const draftBusy = (key: string) => launchChatTurnInFlight.has(key) || goalPreparingScopes().includes(key)
    || transportOutbox().forThread(key).some(entry => entry.delivery !== 'accepted');
  const openOrdinaryDraft = (key: string, path?: string) => batch(() => {
    setOrdinaryDraftKey(key);
    resetCompose();
    if (path !== undefined) updateComposerSessionDraft(key, draft => ({ ...draft, workingDirDraft: path }));
    if (!hasOrdinaryFlowerDraft(draftCoordinator.read(key).value)) capturePageContext(key, 'refresh');
  });
  const freshOrdinaryKey = () => `${PENDING_NEW_THREAD_ID}:ordinary:${createFlowerClientRequestID()}`;
  const navigateOrdinaryDraft = (path?: string) => {
    const current = ordinaryDraftKey();
    const value = draftCoordinator.read(current).value;
    if (path === undefined && !selectedThreadID() && draftBusy(current) && !hasOrdinaryFlowerDraft(value)) {
      openOrdinaryDraft(freshOrdinaryKey(), path); return;
    }
    if (!selectedThreadID() && !pendingThreadSelection() && (path === undefined || path === displayedWorkingDirectory())
      && (hasOrdinaryFlowerDraft(value) || (!draftBusy(current) && presentation() === 'full'))) {
      setThreadNavigationOpen(false); returnToChat(); requestComposerFocus(); return;
    }
    const match = ordinaryFlowerDrafts(draftCoordinator).find(item => path === undefined || path === draftDirectory(item.value));
    if (match) { openOrdinaryDraft(match.scope_id); return; }
    const key = !hasOrdinaryFlowerDraft(value) && !draftBusy(current) ? current : freshOrdinaryKey();
    openOrdinaryDraft(key, path);
  };
  const startCompose = () => {
    if (props.islandOverlay) setIslandNewDraft(true);
    if (isOrdinaryFlowerDraft(pendingDraftKey())) { navigateOrdinaryDraft(); return; }
    resetCompose();
    capturePageContext(currentComposerSessionKey(), 'refresh');
  };

  createEffect(() => {
    const register = props.registerIslandActions;
    if (register) register({ compose: surfaceReadOnly() || surfaceWarmupActive() ? undefined : startCompose,
      resume: () => { requestCompanionOpen(); requestComposerFocus(); },
      threadID: selectedThreadID,
      title: () => selectedThreadID() ? selectedThreadTitle() : '',
      draftBody: () => !selectedThreadID() && !pendingThreadSelection() && !showSetupWelcome() && !surfaceWarmupActive()
        && !composerCommandMenuVisible() && sidePanel() === 'chat' ? islandChatBody() : undefined,
      tools: () => conversationHeaderActions(),
    });
    onCleanup(() => register?.(undefined));
  });
  const startComposeInDirectory = (path: string) => {
    if (!props.islandOverlay && isOrdinaryFlowerDraft(pendingDraftKey())) { navigateOrdinaryDraft(normalizeAbsolutePath(path)); return; }
    startCompose();
    updateComposerSessionDraft(pendingDraftKey(), draft => ({ ...draft, workingDirDraft: path }));
  };

  const retireThreadLocally = (threadID: string) => {
    const tid = trimString(threadID);
    if (!tid || retiredThreadIDs.has(tid)) return;

	const retiringSelected = selectedThreadID() === tid;
    retiredThreadIDs.add(tid);
    if (pendingThreadSelection() === tid) {
      cancelDeferredThreadSelection();
      cancelThreadSelectionTransaction();
    }
    threadsRefreshSequence += 1;
    threadsReadController?.abort();
    threadsRefreshRequest = null;

    mainReading.forget(tid); childReading.forget(tid);
    detailLoader.forget(tid);
    setThreadDetailLoading(tid, false);
    readSync.retire(tid);
    releaseAttachmentStagingScope(tid);

    setThreadCache((cache) => cache.evict(tid));
    setTransportOutbox((outbox) => outbox.dropThread(tid));
    draftSessionFor(tid).clear();
    setPendingPermissionPatch((current) => current?.threadID === tid ? null : current);
    setPendingModelPatch((current) => current?.threadID === tid ? null : current);

    if (retiringSelected) {
      resetCompose();
    } else {
      requestComposerFocus();
    }
    void refreshThreads();
  };

  const submitDeleteThread = async () => {
    const target = deleteTarget();
    if (!target || deleteSubmitting() || !deleteReady() || !props.adapter.deleteThread) return;
    const threadID = trimString(target.item.thread_id);
    if (!threadID) return;

    setDeleteSubmitting(true);
    setDeleteError('');
    setThreadActionBusy({ threadID, action: 'delete' });
    try {
      const review = deleteReview();
      if (review) await review.commit(); else await props.adapter.deleteThread(threadID);
      retireThreadLocally(threadID);
      setDeleteTarget(null);
      notifySuccess(copy().threadList.deleteCommittedNotification);
    } catch (error) {
      if (props.adapter.sideConversations && deleteTarget() === target) { setDeleteReview(undefined); setDeleteReady(false); }
      setDeleteError(getErrorMessage(error));
    } finally {
      setDeleteSubmitting(false);
      setThreadActionBusy(null);
    }
  };

	const deleteTargetTitle = () => trimString(deleteTarget()?.item.title);
  const deleteTargetHasActiveWork = () => {
    const item = deleteTarget()?.item;
    if (!item) return false;
    return item.status === 'running'
      || item.status === 'waiting_user'
      || item.status === 'waiting_approval';
  };

  createEffect(() => {
    const request = Math.max(0, Math.floor(Number(props.focusComposerRequest ?? 0)));
    if (!request || request === startedFocusComposerRequest) return;
    startedFocusComposerRequest = request;
    untrack(() => requestComposerFocus(deepActiveElement(document), presentation() === 'companion' && !surfaceEngaged()));
  });

  const threadRailResize = createThreadRailResize({
    width: threadRailWidth, maxWidth: maxRailWidth, setWidth: setThreadRailWidth, save: saveThreadRailWidth,
  });
  createEffect(() => {
    if (navigationOverlay() || presentation() !== 'full' || props.embeddedConversation || !surfaceEngaged()) threadRailResize.stop();
  });
  onCleanup(threadRailResize.stop);

  const selectThread = (threadID: string) => batch(() => {
    const focusOwner = typeof document === 'undefined' ? null : deepActiveElement(document);
    const requestID = trimString(props.focusThreadRequest?.request_id);
    if (requestID) props.onFocusThreadRequestConsumed?.(requestID);
    const tid = trimString(threadID);
    if (!tid || retiredThreadIDs.has(tid)) return;
    setThreadNavigationOpen(false);
    cancelDeferredThreadSelection();
    cancelThreadSelectionTransaction();
    releaseNavigationReads();
    const claimedSequence = ++threadLoadSequence;
    if (tid === selectedThreadID() && (!props.adapter.loadHistory || historyReadingThreadID === tid) && threadCache().views.has(tid) && !threadLoadError()
      && selectedThreadTailReveal()?.baselineReady !== false) {
      returnToChat();
      if (selectedThreadSummaryNeedsDetail()) {
        beginThreadDetailDisplayCycle(tid);
        void requestThreadDetail(tid, 'summary_update');
      }
      if (selectedThreadTailPreparing()) {
        beginSelectedThreadTailReveal(tid, claimedSequence);
        scheduleSelectedThreadTailReveal(tid, claimedSequence);
      }
      schedulePresentedSelection(tid, claimedSequence);
      if (!mobileNavigation()) requestComposerFocus(focusOwner);
      return;
    }
    if (props.onThreadSelectionEvent) {
      const startedAt = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
      const transaction = {
        id: nextThreadSelectionTransactionID,
        value: tid,
        startedAt,
      };
      nextThreadSelectionTransactionID += 1;
      threadSelectionTransaction = transaction;
      emitThreadSelectionEvent(transaction, 'requested');
    }
    closeSubagentOverlays();
    closeTranscriptMenu();
    closePermissionMenu(false);
    closeModelMenu(false);
    closeComposerMore(false);
    setPendingThreadSelection(tid);
    if (props.adapter.loadHistory && computerObserverID() && historyObserverEpoch === liveTransport.connectionEpoch()
      && !threadCache().summaries.get(tid)?.summary_unavailable && !messageEdits().has(tid)) {
      resetHistoryReading(tid);
      const result = readHistory(tid, {}, navigationReadController.signal, true);
      void result.catch(() => undefined);
      selectionWindowRead = { tid, sequence: claimedSequence, epoch: liveTransport.connectionEpoch(), revision: historyReadingRevision, result };
    }
    if (mainReading.hasWindow(tid) && threadCache().views.has(tid) && !threadCache().summaries.get(tid)?.summary_unavailable) {
      const transaction = threadSelectionTransaction;
      if (transaction?.value === tid) emitThreadSelectionEvent(transaction, 'commit_started');
      void loadAndSelectThread(tid, false, claimedSequence, focusOwner);
      if (transaction?.value === tid && threadSelectionTransaction === transaction) emitThreadSelectionEvent(transaction, 'committed');
    } else scheduleThreadSelectionAfterPaint(tid, claimedSequence, focusOwner);
  });
  const [threadListRevealID, setThreadListRevealID] = createSignal('');

  let embeddedSessionKey = '';
  createEffect(() => {
    const sessionKey = props.embeddedConversation ? pendingDraftKey() : '';
    if (!sessionKey || sessionKey === embeddedSessionKey) return;
    untrack(() => {
      if (embeddedSessionKey && selectedThreadID()) embeddedThreads.set(embeddedSessionKey, selectedThreadID());
      embeddedSessionKey = sessionKey;
      const threadID = embeddedThreads.get(sessionKey) ?? (embeddedDraftKeys()[props.embeddedConversation!.scope] ? '' : trimString(props.embeddedConversation?.threadID));
      if (threadID) selectThread(threadID);
      else {
        cancelDeferredThreadSelection();
        cancelThreadSelectionTransaction();
        threadLoadSequence += 1;
        cancelPresentedSelectionSchedule();
        setPresentedSelection(null);
        closeSubagentOverlays();
        releaseNavigationReads();
        setSelectedThreadID('');
        setThreadLoadError('');
        returnToChat();
      }
    });
  });
  createEffect(on(() => props.embeddedConversation?.threadID, (id, previous) => {
    if (!id || id === previous || id === selectedThreadID()) return;
    untrack(() => selectThread(id));
  }, { defer: true }));
  let consumedEmbeddedRequest: { scope: string; nonce: number } | undefined;
  createEffect(() => {
    const embedded = props.embeddedConversation;
    const request = embedded?.request;
    if (!embedded || !request?.nonce || (consumedEmbeddedRequest?.scope === embedded.scope && consumedEmbeddedRequest.nonce === request.nonce)
      || !surfaceEngaged() || pendingThreadSelection()) return;
    const operation = currentComposerDraftOperation();
    if (draftSubmissionActive(reactiveDraftSnapshotFor(operation.sessionKey).value)) return;
    consumedEmbeddedRequest = { scope: embedded.scope, nonce: request.nonce };
    untrack(() => {
      if (request.context) {
        const reference = { ...request.context, kind: 'page_context' as const, local_id: secureRandomUUID() };
        const result = operation.session.mutate(value => ({ ...value,
          references: [...value.references.filter(item => item.kind !== 'page_context'), reference],
        }));
        updateComposerSessionDraft(operation.sessionKey, draft => ({ ...draft, references: result.snapshot.value.references }));
      }
      if (request.prompt !== undefined) updateComposerSessionText(operation.sessionKey, request.prompt);
      returnToChat();
      requestComposerFocus();
    });
  });

  const updateTranscriptNearBottom = () => {
    transcriptScroll.onScroll();
  };
  const scrollTranscriptToBottom = (options: Readonly<{ smooth?: boolean }> = {}) => transcriptScroll.scrollToBottom(options);
  const returnToLatest = async (child = false, smooth = true) => {
    const scroll = child ? subagentDetailScroll : transcriptScroll;
    const session = child ? childReading : mainReading, owner = session.current();
    const moved = scroll.userInterruptionRevision();
    const stillRequested = () => session.current() === owner && moved === scroll.userInterruptionRevision();
    try {
      if (owner) await owner.document.latest(activeReadingExecution(owner.threadID), stillRequested);
      if (stillRequested()) scroll.scrollToBottom({ smooth });
    } catch (error) { if (session.current() === owner && !(error instanceof DOMException && error.name === 'AbortError')) notifyThreadActionError(getErrorMessage(error)); }
  };

  const measureTranscriptNearBottomAfterLayout = () => transcriptScroll.measureAfterLayout();
  onCleanup(() => {
    cancelDeferredThreadSelection();
    cancelThreadSelectionTransaction();
    cancelPresentedSelectionSchedule();
    releasePreparingBodyReads();
    transcriptScroll.dispose();
    subagentDetailScroll.dispose();
    setThreadCache(cache => cache.retainDetails([]));
    readSync.dispose();
    if (copiedMessageResetTimer !== undefined) {
      window.clearTimeout(copiedMessageResetTimer);
      copiedMessageResetTimer = undefined;
    }
    if (copiedApprovalResetTimer !== undefined) {
      window.clearTimeout(copiedApprovalResetTimer);
      copiedApprovalResetTimer = undefined;
    }
  });

  const receiptInterval = (thread: FlowerThreadSnapshot | null | undefined) => {
    const cache = untrack(threadCache);
    return parentReadingInterval(thread, (threadID, id) => cache.runtimeItem(threadID, id)?.ordinal);
  };
  const parentEventReading = createParentEventReading({
    scroll: transcriptScroll,
    get threadID() { return selectedThreadID(); },
    get page() { return selectedThread()?.parent_events; },
    get interval() { const interval = receiptInterval(selectedThread()); return interval && { ...interval, get revision() { return historyAcceptedReadingRevision; } }; },
    get read() { return props.adapter.readParentEvents; },
    get connectionEpoch() { return liveSyncState().connectionEpoch; },
    get timeoutMessage() { return subagentsCopy().events.readTimeout; },
  });
  const projectSelectedTimeline = createFlowerTimelineProjection();
  const selectedTimelineDocument = createMemo<{ threadID: string; thread: FlowerThreadSnapshot | null | undefined; entries: readonly FlowerTimelineEntry[] }>(previous => {
    const thread = selectedThread();
    if (!parentEventReading.initialReady() && previous && previous.threadID === thread?.thread_id) return previous;
    const entries = projectSelectedTimeline(thread, parentEventReading.events());
    return previous?.thread === thread && previous.entries === entries ? previous : { threadID: thread?.thread_id ?? '', thread, entries };
  });
  const selectedTimelineEntries = createMemo(() => selectedTimelineDocument().entries);
  const [computerDialog, setComputerDialog] = createSignal<'settings' | 'connection' | 'installation' | 'desktop_setup' | null>(null);
  const [settingsComputerThreadID, setSettingsComputerThreadID] = createSignal('');
  const [computerSettingsAdapter, setComputerSettingsAdapter] = createSignal<FlowerSurfaceAdapter>();
  createEffect(on(computerDialog, (value, previous) => {
    if (value && !previous) setComputerSettingsAdapter(props.createComputerSettingsAdapter?.() ?? props.adapter);
  }));
  createEffect(on(computerDialog, value => { if (value) setSettingsComputerThreadID(trimString(selectedThreadID())); }));
  createEffect(on(selectedThreadID, threadID => { if (computerDialog() && trimString(threadID) !== settingsComputerThreadID()) setComputerDialog(null); }));
  createEffect(on(computerDialog, kind => {
    if (!computerUseEnabled()) { setComputerDialog(null); return; }
    if (!kind || !props.adapter.openComputerSettings) return;
    const threadID = selectedThreadID(), promptID = selectedInputRequest()?.prompt_id;
    setComputerDialog(null);
    void props.adapter.openComputerSettings(threadID, kind).then(async () => {
      if (surfaceDisposed || selectedThreadID() !== threadID || selectedInputRequest()?.prompt_id !== promptID) return;
      const request = selectedInputRequest();
      if ((kind === 'connection' || kind === 'installation') && request && isToolOriginComputerInput(request)) {
        const question = request.questions[0], choice = question?.choices?.[0];
        if (question && choice) { selectInputChoice(question,choice); await submitInputRequest(); }
      }
    }).catch(error => { if (!surfaceDisposed && selectedThreadID()===threadID) notifyComposerError(error instanceof Error ? error.message : String(error)); });
  }));
  const [desktopRepairReading, setDesktopRepairReading] = createSignal(false);
  const desktopRepairPending = () => transportOutbox().forThread(selectedThreadID() || pendingDraftKey()).some(entry => entry.desktopRepair);
  const startDesktopRepair = async (environment: FlowerComputerEnvironment) => {
    const threadID = trimString(selectedThreadID()) || pendingDraftKey();
    if (pendingThreadSelection() || desktopRepairPending() || !settingsReady() || !readyForChat()
      || surfaceReadOnly() || !handlerAllowsSubmitIntent()) throw new Error(copy().computer.desktopRepairUnavailable);
    const requestID = createFlowerClientRequestID();
    const capturedDecision = currentHandlerDecision();
    const source = selectedThreadSettings();
    const contextAction: ContextActionEnvelope | undefined = source ? {
      schema_version: CONTEXT_ACTION_SCHEMA_VERSION, action_id: 'assistant.ask.flower', provider: 'flower',
      target: { target_id: 'current', locality: 'current_runtime' }, source: { surface: 'flower_composer' },
      context: [{ kind: 'thread_reference', thread: { runtime_id: props.adapter.runtime.runtime_id,
        thread_id: source.thread_id, title: source.title, status: source.status, working_dir: source.working_dir,
        created_at_ms: source.created_at_ms, updated_at_ms: source.updated_at_ms, captured_at_ms: Date.now() } }],
      presentation: { label: copy().computer.desktopInstallWithFlower, priority: 100 },
    } : undefined;
    const input: FlowerTurnLaunchInput = {
      client_request_id: requestID,
      prompt: desktopRepairPrompt(copy().computer.desktopFlowerPrompt, copy().computer.desktopFlowerObservation, environment),
      ...(contextAction ? { context_action: contextAction } : {}),
      model_id: selectedComposerModelID(),
      permission_type: composerPermissionType(),
      working_dir: selectedThreadID() ? selectedThread()?.project_dir ?? '' : displayedWorkingDirectory(),
      ...(serializeFlowerReasoningSelection(composerLaunchReasoningSelection()) ? { reasoning_selection: serializeFlowerReasoningSelection(composerLaunchReasoningSelection()) } : {}),
      decision: capturedDecision,
    };
    const adapter = props.adapter;
    outboxOperations.set(requestID, { adapter, prepare: async () => {
      const decision = capturedDecision ?? await adapter.resolveHandler({ thread_kind: 'chat', client_surface: 'flower_surface' });
      if (!decision.selected_handler || decision.blocker || decision.route === 'blocked') throw new Error(decision.blocker?.message || copy().chat.handlerStillStarting);
      const storageGeneration = await adapter.resolveStorageGeneration?.();
      return { ...input, decision, ...(storageGeneration ? { storage_generation: storageGeneration } : {}) };
    } });
    setTransportOutbox(outbox => outbox.put({
      desktopRepair: true, presentation: 'queue', preparation: 'pending', requestId: requestID, threadId: threadID,
      input, attachmentLabels: [], createdAtMs: Date.now(), delivery: 'pending',
    }));
  };
  const installDesktopFromTask = async () => {
    if (desktopRepairReading() || desktopRepairPending() || surfaceReadOnly()) return;
    const adapter = props.adapter;
    const source = selectedThreadID();
    setDesktopRepairReading(true);
    try {
      if (!adapter.computerManagement?.loadEnvironment) throw new Error(copy().computer.desktopRepairUnavailable);
      const environment = await adapter.computerManagement.loadEnvironment();
      if (surfaceDisposed || props.adapter !== adapter || selectedThreadID() !== source || pendingThreadSelection()) return;
      await startDesktopRepair(environment);
    } catch { if (!surfaceDisposed) notifyComposerError(copy().computer.desktopRepairUnavailable); }
    finally { if (!surfaceDisposed) setDesktopRepairReading(false); }
  };
  createEffect(on([activeThreadID, () => selectedInputRequest()?.prompt_id], () => setComputerDialog(null), { defer: true }));
  const [computerStageOpen, setComputerStageOpen] = createSignal(false);
  const [computerStageRestoreFocus, setComputerStageRestoreFocus] = createSignal<HTMLElement>();
  const restoreComputerStage = (source: HTMLElement) => {
    if (!computerStageOpen()) setComputerStageRestoreFocus(source);
    setComputerStageOpen(true);
  };
  const [computerStageBoundary, setComputerStageBoundary] = createSignal<HTMLElement>();
  const [computerLauncherBoundary, setComputerLauncherBoundary] = createSignal<HTMLElement>();
  const [viewerFPS, setViewerFPS] = createSignal(computerFrameRate(props.adapter.computerFrameRate?.read()));
  const [privateControlRequested, setPrivateControlRequested] = createSignal(false);
  const [computerControlDisconnected, setComputerControlDisconnected] = createSignal(false);
  const [computerResourceStatus, setComputerResourceStatus] = createSignal<FlowerLiveStreamEnvelope['computer_status']>();
  const [computerControlReady, setComputerControlReady] = createSignal(false);
  const [computerResponseSubmitting, setComputerResponseSubmitting] = createSignal(false);
  const [computerResponseCommitting, setComputerResponseCommitting] = createSignal(false);
  const [computerResponseError, setComputerResponseError] = createSignal('');
  const [computerViewFailed, setComputerViewFailed] = createSignal(false);
  const [computerViewerAssistance, setComputerViewerAssistance] = createSignal<string>();
  const [computerViewerRetry, setComputerViewerRetry] = createSignal(0);
  const [activeComputerViewerRevision, setActiveComputerViewerRevision] = createSignal(0);
  const [receivedComputerFPS, setReceivedComputerFPS] = createSignal(0);
  let computerRateWindow = 0, computerRateFrames = 0, computerLastFrameAt = 0;
  let computerRateChanging = false;
  let computerRateRevision = 0;
  const applyComputerFrameRate = (fps: number | undefined) => {
    const next = computerFrameRate(fps);
    if (next === viewerFPS() && !computerRateChanging) return;
    const revision = ++computerRateRevision;
    computerRateChanging = true;
    // IMPORTANT: Preference updates wait for queued input but never request
    // control or open the viewer. Later preferences supersede older callbacks.
    void computerInputQueue.then(() => {
      if (surfaceDisposed || revision !== computerRateRevision) return;
      setViewerFPS(next); computerRateChanging = false;
    });
  };
  const changeComputerFrameRate = (fps: number) => {
    const next = computerFrameRate(fps);
    props.adapter.computerFrameRate?.write(next);
    applyComputerFrameRate(next);
  };
  createEffect(on(() => props.adapter.computerFrameRate, preference => {
    let current = true;
    applyComputerFrameRate(preference?.read());
    const unsubscribe = preference?.subscribe?.(fps => { if (current) applyComputerFrameRate(fps); });
    onCleanup(() => { current = false; unsubscribe?.(); computerRateRevision++; computerRateChanging = false; });
  }));
  const computerCurrentVerified = () => threadCache().hasCurrentDetail(selectedThreadID());
  const resumeComputerViewer = () => batch(() => {
    if (computerControlDisconnected() && (!computerObserverID() || !computerCurrentVerified())) return;
    setComputerControlDisconnected(false);
    setComputerControlError(false); setComputerViewFailed(false); setComputerViewerAssistance(undefined);
    setComputerControlReady(false); setComputerViewerRetry(value => value + 1);
  });
  const takeComputerControl = (source: HTMLElement) => batch(() => {
    restoreComputerStage(source); setPrivateControlRequested(true); resumeComputerViewer();
  });
  const [computerControlError, setComputerControlError] = createSignal(false);
  const isComputerInput = (request: FlowerInputRequest | null | undefined) => Boolean(request?.computer_assistance?.target_id && request.computer_assistance.kind !== 'desktop_setup');
  const isDesktopSetupInput = (request: FlowerInputRequest | null | undefined) => request?.computer_assistance?.kind === 'desktop_setup';
  const isBrowserConnectionInput = (request: FlowerInputRequest | null | undefined) => request?.computer_assistance?.kind === 'connection';
  const isBrowserInstallInput = (request: FlowerInputRequest | null | undefined) => request?.computer_assistance?.kind === 'installation';
  const isComputerAssistanceInput = (request: FlowerInputRequest | null | undefined) => Boolean(request?.computer_assistance);
  const isToolOriginComputerInput = (request: FlowerInputRequest | null | undefined) => isComputerAssistanceInput(request) && Boolean(request?.prompt_id.startsWith('tool-input:'));
  let computerInputQueue = Promise.resolve();
  let computerInputCount = 0;
  let computerInputGeneration = 0;
  let queuedComputerText: { action: 'type'; text: string } | undefined;
  const inputComputerControl = (input: FlowerComputerInputCommand) => {
    const request = selectedInputRequest();
    const thread_id = selectedThreadID();
    const control = props.adapter.inputComputerControl;
    if (!thread_id || !request || !isComputerInput(request) || !control) return;
    if (computerControlDisconnected() || computerRateChanging || computerControlError() || computerViewFailed() || computerResponseSubmitting() || !computerControlReady()) return;
    if (input.action === 'type' && queuedComputerText && queuedComputerText.text.length + (input.text?.length ?? 0) <= 4000) {
      queuedComputerText.text += input.text ?? '';
      return;
    }
    if (computerInputCount >= 32) {
      computerInputGeneration++; queuedComputerText = undefined; setComputerControlError(true);
      return;
    }
    const queued = input.action === 'type' ? { action: 'type' as const, text: input.text ?? '' } : input;
    queuedComputerText = queued.action === 'type' ? queued as { action: 'type'; text: string } : undefined;
    const interaction_id = request.prompt_id;
    const generation = computerInputGeneration;
    computerInputCount++;
    computerInputQueue = computerInputQueue.then(async () => {
      if (queuedComputerText === queued) queuedComputerText = undefined;
      if (generation !== computerInputGeneration || thread_id !== selectedThreadID() || selectedInputRequest()?.prompt_id !== interaction_id) return;
      await control({ ...queued, thread_id, interaction_id, observer_id: computerObserverID(), viewer_revision: activeComputerViewerRevision() });
      if (generation !== computerInputGeneration || thread_id !== selectedThreadID() || selectedInputRequest()?.prompt_id !== interaction_id) return;
      setComputerControlError(false);
    }).catch(() => {
      if (generation === computerInputGeneration && thread_id === selectedThreadID() && selectedInputRequest()?.prompt_id === interaction_id) {
        computerInputGeneration++; queuedComputerText = undefined; setComputerControlError(true);
      }
    }).finally(() => {
      computerInputCount--;
    });
  };
  createEffect(() => {
    activeThreadID();
    void selectedInputRequest()?.prompt_id;
    computerInputGeneration++;
    queuedComputerText = undefined;
    setComputerControlDisconnected(false);
    setComputerResourceStatus(undefined);
    setPrivateControlRequested(false); setComputerControlReady(false); setComputerControlError(false);
    setComputerResponseSubmitting(false); setComputerResponseCommitting(false); setComputerResponseError(''); setComputerViewFailed(false);
  });
  const computerActivities = createFlowerComputerActivities(selectedTimelineEntries);
  const selectedComputerStage = createMemo<FlowerComputerStageSnapshot | null>(() => {
    if (!computerUseEnabled()) return null;
    const activities = computerActivities();
    const candidates: FlowerComputerStageSnapshot[] = [];
    for (let index = activities.length - 1; index >= 0; index--) {
      const { item, runID, turnID } = activities[index];
      const detail = computerActivityResource(item);
      if (!detail.target_id && !detail.frame) continue;
      const presentation = presentFlowerActivityItem(item, { tools: copy().chat.toolActivity });
      candidates.push({ item, runID, turnID, target: detail.target, action: presentation.label,
        ...(detail.target_id ? { targetID: detail.target_id } : {}),
        ...(detail.frame ? { frame: detail.frame } : {}), status: item.status });
    }
    const pending = selectedInputRequest();
    if (isComputerInput(pending)) {
      const execution = selectedThread()?.current_execution;
      const control = candidates.find(candidate => candidate.turnID === execution?.turn_id && candidate.item.tool_id === pending?.computer_assistance?.tool_call_id);
      if (control) return control;
    }
    const execution = selectedThread()?.current_execution;
    const active = candidates.find(candidate => candidate.turnID === execution?.turn_id
      && candidate.runID === execution?.run_id && Boolean(candidate.targetID));
    if (active && (execution?.status === 'running' || execution?.status === 'waiting_user' || execution?.status === 'waiting_approval')) return { ...active, frame: active.frame ?? candidates.find(candidate => candidate.frame && candidate.runID === active.runID && candidate.targetID === active.targetID)?.frame };
    const latest = candidates.find(candidate => Boolean(candidate.targetID)) ?? candidates[0] ?? null;
    if (latest?.runID === selectedThread()?.active_run_id && selectedThread()?.status === 'running') return latest;
    // A later semantic observation has no image of its own. Completed viewing
    // resolves the last canonical capture of this run and target, not live media.
    return candidates.find(candidate => candidate.frame && candidate.runID === latest?.runID && candidate.targetID === latest?.targetID)
      ?? latest;
  });
  const computerStageExecution = createMemo(() => {
    const stage = selectedComputerStage(), execution = selectedThread()?.current_execution;
    return stage?.turnID && stage?.runID && stage.turnID === execution?.turn_id && stage.runID === execution.run_id ? execution : undefined;
  });
  const computerStageHistorical = createMemo(() => {
    const status = computerStageExecution()?.status;
    return (status !== 'running' && status !== 'waiting_user' && status !== 'waiting_approval');
  });
  const selectedComputerAssistance = createMemo(() => {
    if (isDesktopSetupInput(selectedInputRequest())) return computerAssistance(undefined, copy().computer, { kind: 'desktop_setup' });
    if (isBrowserInstallInput(selectedInputRequest())) return computerAssistance(undefined, copy().computer, { kind: 'installation' });
    if (isBrowserConnectionInput(selectedInputRequest())) return computerAssistance(undefined, copy().computer, { kind: 'connection' });
    return computerAssistance(selectedComputerStage()?.item, copy().computer, undefined, selectedThread()?.permission_type === 'full_access');
  });
  const selectedComputerAssistanceInstruction = createMemo(() => computerResourceStatus()?.state === 'unavailable'
    ? copy().chat.computerControlNotReady
    : selectedComputerAssistance().instruction);
  const requestedComputerAccess = createMemo<FlowerRequestedComputerAccess>(() => selectedComputerAssistance().requested);
  const computerExecutionMode = () => {
    const mode = selectedComputerStage()?.item.chips?.find(chip => chip.kind === 'execution_mode')?.value;
    return mode === 'foreground' ? copy().computer.usingDesktop : mode === 'background' ? copy().computer.background : '';
  };
  const computerStageSessionState = createMemo<FlowerComputerStageSessionState>(() => {
    if (computerStageHistorical()) {
      switch (computerStageExecution()?.status) {
        case 'success': return 'completed';
        case 'canceled': return 'stopped';
        case 'failed': return 'failed';
        default: return 'historical';
      }
    }
    if (computerControlDisconnected()) return 'disconnected';
    if (computerResponseSubmitting()) return 'checking';
    if (computerViewFailed() || computerControlError()) return 'paused';
    if (privateControlRequested() && isComputerInput(selectedInputRequest())) return computerControlReady() ? 'user_control' : 'taking_control';
    if (isComputerInput(selectedInputRequest())) return 'awaiting_control';
    return computerStageExecution()?.status === 'running' ? 'running' : 'awaiting_user';
  });
  const computerStageEntryLabel = createMemo(() => {
    if (computerStageHistorical()) return copy().chat.computerViewLastScreenshot;
    if (isComputerAssistanceInput(selectedInputRequest())) return selectedComputerAssistance().title;
    const state = computerStageSessionState();
    if (state === 'running') {
      const mode = computerExecutionMode();
      if (mode) return mode;
    }
    return copy().chat.computerStageStatus[state];
  });
  createEffect(() => {
    selectedThreadID();
    setComputerLiveFrame(undefined);
    setComputerStageRestoreFocus(undefined);
    setComputerStageOpen(false);
  });
  let previousComputerThread = '';
  let previousComputerLive = false;
  createEffect(() => {
    const thread = selectedThreadID(), status = selectedThread()?.current_execution?.status;
    const live = status === 'running' || status === 'waiting_user' || status === 'waiting_approval';
    if (thread === previousComputerThread && previousComputerLive && !live) {
      setComputerStageOpen(false); setComputerViewFailed(false);
    }
    previousComputerThread = thread; previousComputerLive = live;
  });
  const computerViewScope = createMemo(() => JSON.stringify([selectedThreadID(), selectedThread()?.active_run_id, selectedComputerStage()?.targetID]));
  createEffect(() => {
    if (!computerUseEnabled() || headerIsland()) {
      setComputerDialog(null);
      setComputerStageOpen(false);
      setPrivateControlRequested(false);
    }
  });
  createEffect(() => {
    computerViewScope();
    // A failed preview pauses this execution only. A later run still waits for
    // its own observation before starting a fresh sampler.
    setComputerViewFailed(false); setComputerViewerAssistance(undefined);
  });
  const computerViewerKey = createMemo(() => {
    const stage = selectedComputerStage();
    if (!computerCurrentVerified() || computerStageHistorical() || computerControlDisconnected() || computerResourceStatus()?.state === 'unavailable' || !computerStageOpen() || !documentVisible() || !computerObserverID() || !stage?.targetID || computerResponseCommitting() || computerViewFailed()) return '';
    const interaction = privateControlRequested() && isComputerInput(selectedInputRequest()) ? selectedInputRequest()?.prompt_id : '';
    if (!interaction && (!stage.runID || stage.runID !== selectedThread()?.active_run_id || selectedThread()?.status !== 'running')) return '';
    return JSON.stringify([computerObserverID(), selectedThreadID(), stage.targetID, interaction || '', viewerFPS(), computerViewerRetry()]);
  });
  createEffect(() => {
    const key = computerViewerKey();
    setComputerLiveFrame(undefined); setComputerControlReady(false);
    setReceivedComputerFPS(0); computerRateWindow = Date.now(); computerLastFrameAt = computerRateWindow; computerRateFrames = 0;
    const update = props.adapter.setComputerViewer;
    if (!key || !update) return;
    const [observer_id, thread_id, target_id, interaction_id, fps] = JSON.parse(key) as [string,string,string,string,number,number];
    const revision = ++computerViewerRevision;
    setActiveComputerViewerRevision(revision);
    const resource_ref = interaction_id ? undefined : untrack(() => selectedComputerStage()?.frame);
    let disposed = false;
    const watchdog = setInterval(() => {
      if (Date.now() - computerLastFrameAt > 10000) { setReceivedComputerFPS(0); setComputerViewFailed(true); }
    }, 1000);
    void update({ observer_id, revision, thread_id, target_id, resource_ref, ...(interaction_id ? { interaction_id } : {}), fps })
      .catch(() => { if (!disposed) setComputerViewFailed(true); });
    onCleanup(() => {
      disposed = true; clearInterval(watchdog);
      computerInputGeneration++; queuedComputerText = undefined;
      void update({ observer_id, revision: ++computerViewerRevision }).catch(() => undefined);
    });
  });
  const computerStageFrame = createMemo<FlowerComputerFrameSource | undefined>(() => {
    const stage = selectedComputerStage();
    if (!stage?.targetID || computerViewFailed() || computerControlDisconnected()) return;
    const thread_id = selectedThreadID(), target_id = stage.targetID;
    const live = computerLiveFrame()?.computer_frame;
    if (privateControlRequested() && isComputerInput(selectedInputRequest())) {
      if (live?.interaction_id && live.interaction_id === selectedInputRequest()?.prompt_id && live.frame_id) return { thread_id, target_id, private_frame: {
        observer_id: live.session_id, viewer_revision: live.viewer_revision, interaction_id: live.interaction_id, frame_id: live.frame_id,
      } };
      return;
    }
    const resource_ref = computerViewerKey() && live?.resource_ref ? live.resource_ref : stage.frame;
    const sha256 = /^computer:\/\/[^/]+\/([a-f0-9]{64})$/u.exec(resource_ref ?? '')?.[1];
    return resource_ref && sha256 ? { thread_id, target_id, resource_ref, sha256, ...(computerViewerKey() && live ? { viewer_revision: live.viewer_revision, sequence: live.sequence } : {}) } : undefined;
  });
  const computerStageAvailable = createMemo(() => {
    if (headerIsland()) return false;
    const stage = selectedComputerStage();
    return Boolean(stage?.targetID && (stage.frame || privateControlRequested() || !computerStageHistorical()));
  });
  createEffect(() => {
    const preview = contextSnapshotPreview();
    if (!preview) return;
    if (!selectedThreadID() || preview.thread_id !== selectedThreadID()) {
      setContextSnapshotPreview(null);
      return;
    }
    const sourceEntry = selectedTimelineEntries().find((entry) => (
      entry.type === 'message' && entry.message.id === preview.message_id
    ));
    if (preview.canonical_reference) {
      const scope = preview.canonical_reference;
      const references = scope.queue_id
        ? selectedCanonicalQueuedTurns().find(turn => turn.queue_id === scope.queue_id)?.references
        : selectedTimelineEntries().flatMap(entry => entry.type === 'message' && entry.message.turn_id === scope.turn_id ? entry.message.references ?? [] : []);
      if (!references?.some(reference => reference.reference_id === scope.reference_id)) setContextSnapshotPreview(null);
      return;
    }
    const queuedSource = selectedQueueDockRows().find(row => `queued:${row.canonical?.queue_id ?? row.requestKey}` === preview.message_id);
    const queuedTurn = queuedSource?.canonical;
    const display = sourceEntry?.type === 'message'
      ? parseChatMessageReferences(sourceEntry.message.references)
      : parseChatMessageReferences(queuedTurn?.references) ?? parseChatContextAction(queuedTurn?.context_action ?? queuedSource?.transport?.input.context_action);
    const sourceAction = preview.source_action ?? preview.action;
    const currentAction = display?.chips.find((chip) => (
      chip.action
      && 'context_index' in chip.action
      && 'context_index' in sourceAction
      && chip.action.context_index === sourceAction.context_index
      && chip.action.type === sourceAction.type
    ))?.action;
    if (!currentAction || JSON.stringify(currentAction) !== JSON.stringify(sourceAction)) {
      setContextSnapshotPreview(null);
    }
  });
  const selectedSubagentSummaries = createMemo(() => {
    const directory = childDirectory();
    const live = selectedThread()?.subagents?.filter(summary => trimString(summary.parent_thread_id) === selectedThreadID());
    return directory?.parent === selectedThreadID() ? directory.items : live;
  });
  const selectedChildCount = () => selectedThread()?.history_window?.child_count ?? selectedThread()?.subagents?.length ?? selectedSubagentItems().length;
  const selectedSubagentItems = createMemo<readonly FlowerSubagentPanelItem[]>((previous) => {
    const threadID = selectedThreadID();
    const subagents = selectedSubagentSummaries();
    const projected = untrack(() => buildFlowerSubagentPanelItems(selectedThread() ? { ...selectedThread()!, thread_id: threadID, subagents } : null));
    return retainKeyedItems(previous, projected, (item) => JSON.stringify([item.parentThreadID, item.threadID]));
  });
  const subagentStatusIsActive = (status: FlowerSubagentPanelStatus): boolean => (
    status === 'waiting_input' || status === 'running' || status === 'queued' || status === 'unknown'
  );
  const selectedActiveSubagentItems = createMemo(() => selectedSubagentItems().filter((item) => subagentStatusIsActive(item.status)));
  const subagentRowPositions = createMemo(() => new Map(selectedSubagentItems().map((item, index) => [item.threadID, index])));
  const selectedSettledSubagentItems = createMemo(() => selectedSubagentItems().filter((item) => !subagentStatusIsActive(item.status)));
  const selectedRunningSubagentItems = createMemo(() => selectedSubagentItems().filter((item) => item.status === 'running'));
  // Navigation follows immutable creation identity, not the dropdown's live priority.
  const subagentSwitcherItems = createMemo(() => [...selectedSubagentItems()].sort((left, right) => (
    left.createdAtMs - right.createdAtMs || left.threadID.localeCompare(right.threadID)
  )));
  const selectedActiveSubagentCount = createMemo(() => selectedActiveSubagentItems().length);
  const selectedSettledSubagentCount = createMemo(() => selectedSettledSubagentItems().length);
  const selectedFailedSubagentCount = createMemo(() => selectedSettledSubagentItems().filter((item) => item.status === 'failed' || item.status === 'timed_out').length);
  const activeSubagentItem = createMemo(() => {
    const active = activeSubagentDetail();
    if (!active) return null;
    return selectedSubagentItems().find((item) => trimString(item.threadID) === active.childThreadID) ?? active.item;
  });
  const subagentDetailThread = createFlowerValueSubscription(() => threadCache().views.get(activeSubagentID())?.thread ?? null);
  const subagentParentEventReading = createParentEventReading({
    scroll: subagentDetailScroll,
    get threadID() { return subagentDetailOpen() ? activeSubagentID() : ''; },
    get page() { return subagentDetailOpen() ? subagentDetailThread()?.parent_events : undefined; },
    get interval() { const interval = receiptInterval(subagentDetailThread());
      return interval && { ...interval, get revision() { return subagentAcceptedReadingRevision; } }; },
    get read() { return props.adapter.readParentEvents; },
    get connectionEpoch() { return liveSyncState().connectionEpoch; },
    get timeoutMessage() { return subagentsCopy().events.readTimeout; },
  });
  createEffect(() => {
    subagentTailPreparing(); subagentDetailLoading(); subagentDetailError(); subagentDetailThread();
    subagentParentEventReading.events(); subagentParentEventReading.initialReady(); historyBodyRevision(); documentVisible();
    if (subagentTailPreparing()) subagentDetailScroll.measureAfterLayout();
  });
  const selectedThreadMedia = createThreadMedia(selectedThread);
  const subagentThreadMedia = createThreadMedia(subagentDetailThread);
  const subagentDetailRunProgress = createMemo(() => flowerRunProgress(subagentDetailThread()));

  const subagentDetailActiveStatus = createMemo<FlowerSubagentPanelStatus>(() => {
    const itemStatus = activeSubagentItem()?.status ?? 'unknown';
    const detailStatus = normalizeSubagentPanelStatus(subagentDetailThread()?.status ?? subagentDetailSummary()?.status);
    if (detailStatus !== 'unknown') return detailStatus;
    return itemStatus;
  });

  const visibleTimelineEntries = createMemo((previous: readonly FlowerTimelineEntry[] = []): readonly FlowerTimelineEntry[] => {
    const selected = selectedTimelineEntries().filter(entry => entry.type !== 'queued_turn');
    const edit = currentMessageEdit();
    // A live replacement may precede its HTTP receipt. Keep only the local editor
    // until explicit submission settles; never install its old row in ThreadCache.
    if (edit && !selected.some(entry => entry.key === edit.row.key)) {
      selected.splice(Math.min(edit.rowIndex, selected.length), 0, edit.row);
    }
    const canonical = props.adapter.reading ? selected.filter(belongsInReadingTail) : selected;
    const outbox = composerPreviews();
    for (const preview of Object.values(inputPreviews)) {
      if (preview?.entry.message.thread_id === selectedThreadID() && !canonical.some(row => row.key === preview.entry.key)) canonical.push(preview.entry);
    }
    if (!outbox.length) return canonical.length === previous.length && canonical.every((entry, index) => entry === previous[index]) ? previous : canonical;
    const keys = new Set(canonical.map(entry => entry.key));
    const prior = new Map(previous.map(entry => [entry.key, entry]));
    const pending = outbox.filter(entry => {
      const requestKey = selectedThreadID() ? outboxRequestKey(entry, selectedThreadID()) : entry.requestId;
      return !keys.has(`message:user:${requestKey}`) && !keys.has(`message:steer:${requestKey}`);
    }).map(entry => {
      const id = `user:${entry.requestId}`;
      const key = `message:${id}`;
      const retained = prior.get(key);
      const content = entry.input.prompt;
      if (retained?.type === 'message' && !retained.message.turn_id && retained.message.content === content) return retained;
      const attachments = entry.queuedTurn?.attachments?.map(attachment => ({ ...attachment, admitted: attachment, staged: undefined })) ?? entry.draftAttachments;
      const blocks: FlowerRenderableMessageBlock[] = attachments?.map((attachment, index) => {
        const url = attachment.admitted?.url ?? (attachment.staged ? `staged:${attachment.staged.attachment_id}` : undefined);
        const key = `${id}:block:${index}`;
        if (attachment.mime_type.startsWith('image/')) return {
          type: 'image', key, block_index: index, src: url ?? '', alt: attachment.name,
        };
        return { type: 'file', key, block_index: index, url,
          name: attachment.name, mimeType: attachment.mime_type, size: attachment.size_bytes };
      }) ?? [];
      if (content) blocks.push({ type: 'content', key: `${id}:content`, block_index: blocks.length, block_type: 'markdown', content });
      return { type: 'message', key, blocks, message: { id, role: 'user', content, status: 'sending',
        created_at_ms: entry.createdAtMs, context_action: entry.input.context_action, references: entry.queuedTurn?.references } } satisfies FlowerTimelineEntry;
    });
    const next = [...canonical, ...pending];
    return next.length === previous.length && next.every((entry, index) => entry === previous[index]) ? previous : next;
  });


  const shouldSubmitOnEnterKeydown = (event: KeyboardEvent): boolean => {
    if (event.isComposing || isComposing() || event.keyCode === 229) {
      return false;
    }
    return event.key === 'Enter' && !event.shiftKey;
  };

  type GoalEdit = NonNullable<FlowerComposerDraftValue['goal_edit']>;
  const goalCommand = createMemo(() => reactiveDraftSnapshotFor(currentComposerSessionKey()).value.goal_command);
  const [goalPopupScope, setGoalPopupScope] = createSignal('');
  const goalPopupOpen = () => Boolean(goalPopupScope()) && goalPopupScope() === currentComposerSessionKey();
  const goalEditor = createMemo(() => reactiveDraftSnapshotFor(currentComposerSessionKey()).value.goal_edit);
  // A discarded draft cannot inherit a pending edit's successful write version.
  const goalEditOrigins = new WeakMap<GoalEdit, GoalEdit>();
  const goalEditOrigin = (edit: GoalEdit) => goalEditOrigins.get(edit) ?? edit;
  const storeGoalEditor = (sessionKey: string, editor: GoalEdit | null, previous?: GoalEdit) => {
    if (editor && previous) goalEditOrigins.set(editor, goalEditOrigin(previous));
    draftSessionFor(sessionKey).mutate(value => ({ ...value, goal_edit: editor ?? undefined }));
  };
  const [goalPreparingScopes, setGoalPreparingScopes] = createSignal<readonly string[]>([]);
  const selectedGoal = createMemo(() => selectedThread()?.goal);
  const [goalPopupLoad, setGoalPopupLoad] = createSignal<'loading' | 'ready' | 'error'>('loading');
  const [goalRequestedView, setGoalPopupView] = createSignal<'current' | 'draft'>('current');
  const goalPopupView = () => goalEditor() ? goalRequestedView() : 'current';
  const [goalEditing, setGoalEditing] = createSignal(false);
  const [goalReviewedVersion, setGoalReviewedVersion] = createSignal<number>();
  const [goalCurrentVersionSeen, setGoalCurrentVersionSeen] = createSignal<number>();
  const [goalDeleteConflict, setGoalDeleteConflict] = createSignal(false);
  const [goalComposing, setGoalComposing] = createSignal(false);
  const goalDraftStale = () => Boolean(goalEditor() && goalEditor()!.version !== (selectedGoal()?.version ?? 0));
  const goalVersionReviewed = () => !goalDraftStale() || goalReviewedVersion() === (selectedGoal()?.version ?? 0);
  const goalCanSave = () => goalPopupLoad() === 'ready' && goalEditing() && Boolean(goalEditor()?.text.trim()) && goalVersionReviewed();
  const goalPopupID = createUniqueId();
  let goalReadController: AbortController | undefined;
  onCleanup(() => goalReadController?.abort());
  let goalPopupAttempt = 0;
  let goalPopupEpoch = 0;
  const goalDraftSelections = new Map<string, { start: number; end: number; direction: 'forward' | 'backward' | 'none'; scroll: number }>();
  let goalInputRef: HTMLTextAreaElement | undefined;
  let goalTriggerRef: HTMLButtonElement | undefined;
  let goalPanelRef: HTMLDivElement | undefined;
  const [goalPopupPosition, setGoalPopupPosition] = createSignal({ x: 8, y: 8 });
  const [goalPopupSize, setGoalPopupSize] = createSignal({ width: 352, height: 220 });
  const rememberGoalSelection = () => {
    if (goalPopupView() !== 'draft' || !goalInputRef) return;
    goalDraftSelections.set(goalPopupScope(), { start: goalInputRef.selectionStart, end: goalInputRef.selectionEnd,
      direction: goalInputRef.selectionDirection, scroll: goalInputRef.scrollTop });
  };
  const showGoalView = (view: 'current' | 'draft', edit = false) => {
    if (goalComposing()) return;
    rememberGoalSelection();
    setGoalPopupView(view);
    setGoalEditing(edit);
    const attempt = goalPopupAttempt;
    requestAnimationFrame(() => {
      if (surfaceDisposed || attempt !== goalPopupAttempt || !goalPopupOpen() || !goalInputRef) return;
      const selection = goalDraftSelections.get(currentComposerSessionKey());
      if (view === 'draft' && selection) {
        goalInputRef.setSelectionRange(selection.start, selection.end, selection.direction);
        goalInputRef.scrollTop = selection.scroll;
      } else goalInputRef.scrollTop = 0;
      if (edit) goalInputRef.focus();
    });
  };
  const closeGoalEditor = (discard = false, restoreFocus = true) => {
    goalReadController?.abort();
    goalReadController = undefined;
    rememberGoalSelection();
    if (discard) storeGoalEditor(currentComposerSessionKey(), null);
    goalPopupAttempt++;
    setGoalPopupScope('');
    setGoalComposing(false);
    if (restoreFocus) (goalTriggerRef ?? composerRef)?.focus();
  };
  const confirmGoalPopup = async () => {
    goalReadController?.abort();
    const controller = new AbortController();
    goalReadController = controller;
    const attempt = ++goalPopupAttempt;
    const sessionKey = currentComposerSessionKey();
    const threadID = selectedThreadID();
    goalPopupEpoch = liveTransport.connectionEpoch();
    const epoch = goalPopupEpoch;
    const sequence = threadLoadSequence;
    setGoalPopupLoad('loading');
    setGoalReviewedVersion(undefined);
    const cached = threadCache().views.get(threadID);
    // A confirmed live reading already carries canonical Goal facts. Opening
    // an auxiliary editor must neither sample another window nor replace it.
    const confirmed = props.adapter.loadHistory && cached?.thread.history_window && threadCache().hasCurrentDetail(threadID)
      && liveSyncState().status === 'ready' && historyObserverEpoch === epoch
      && historyAcceptedReadingRevision > 0 && historyAcceptedReadingRevision === historyReadingRevision
      && !needsThreadDetail(threadID);
    const result = confirmed ? cached.thread : await requestThreadDetail(threadID, 'goal_popup', true, false, controller.signal);
    if (surfaceDisposed || attempt !== goalPopupAttempt || !goalPopupOpen() || sessionKey !== currentComposerSessionKey()
      || sequence !== threadLoadSequence || epoch !== liveTransport.connectionEpoch()) return;
    setGoalPopupLoad(result ? 'ready' : 'error');
    if (result) {
      const editable = !goalEditor();
      setGoalEditing(editable);
      requestAnimationFrame(() => {
        if (!surfaceDisposed && attempt === goalPopupAttempt && goalPopupOpen() && editable) goalInputRef?.focus();
      });
    }
  };
  const openGoalEditor = () => {
    goalPopupEpoch = liveTransport.connectionEpoch();
    setGoalPopupLoad('loading');
    setGoalPopupView('current');
    setGoalEditing(false);
    setGoalDeleteConflict(false);
    setGoalCurrentVersionSeen(undefined);
    setGoalPopupScope(currentComposerSessionKey());
    void confirmGoalPopup();
    const attempt = goalPopupAttempt;
    requestAnimationFrame(() => {
      if (!surfaceDisposed && attempt === goalPopupAttempt && goalPopupOpen() && deepActiveElement(document) === goalTriggerRef)
        goalPanelRef?.querySelector<HTMLButtonElement>('.flower-goal-popup-controls button:last-child')?.focus();
    });
  };
  const continueGoalEditing = () => {
    if (goalPopupLoad() !== 'ready' || goalDraftStale() && goalPopupView() !== 'current') return;
    setGoalReviewedVersion(selectedGoal()?.version ?? 0);
    showGoalView('draft', true);
  };
  const discardGoalDraft = () => {
    storeGoalEditor(currentComposerSessionKey(), null);
    goalDraftSelections.delete(currentComposerSessionKey());
    setGoalReviewedVersion(undefined);
    showGoalView('current', goalPopupLoad() === 'ready');
  };
  createEffect(() => {
    if (goalPopupOpen() && goalPopupLoad() === 'ready' && goalPopupView() === 'current') setGoalCurrentVersionSeen(selectedGoal()?.version ?? 0);
  });
  const enterGoalCommand = (text = '') => {
    draftSessionFor(currentComposerSessionKey()).mutate(value => ({ ...value, goal_command: { text } }));
    requestAnimationFrame(() => { if (!surfaceDisposed) composerRef?.focus(); });
  };
  const exitGoalCommand = () => {
    draftSessionFor(currentComposerSessionKey()).mutate(value => ({ ...value, goal_command: undefined }));
    requestAnimationFrame(() => { if (!surfaceDisposed) composerRef?.focus(); });
  };
  createEffect(() => {
    const epoch = liveSyncState().connectionEpoch;
    if (goalPopupScope() && (goalPopupScope() !== currentComposerSessionKey() || epoch !== goalPopupEpoch || !selectedGoal()?.text && !goalEditor())) closeGoalEditor(false, false);
  });
  createEffect(() => {
    if (selectedGoal()?.status === 'completed' && goalPopupScope()) closeGoalEditor(false, false);
  });
  createEffect(() => {
    if (!goalPopupOpen()) return;
    const measure = () => {
      if (!goalTriggerRef || !goalPanelRef) return;
      const anchor = goalTriggerRef.getBoundingClientRect();
      const panel = goalPanelRef.parentElement!.getBoundingClientRect();
      setGoalPopupSize(previous => previous.width === panel.width && previous.height === panel.height ? previous : { width: panel.width, height: panel.height });
      setGoalPopupPosition(previous => previous.x === anchor.right - panel.width && previous.y === anchor.top - panel.height - 8 ? previous : { x: anchor.right - panel.width, y: anchor.top - panel.height - 8 });
    };
    const observer = new ResizeObserver(measure);
    if (goalTriggerRef) observer.observe(goalTriggerRef);
    if (goalPanelRef) observer.observe(goalPanelRef);
    if (surfaceRef) observer.observe(surfaceRef);
    const frame = requestAnimationFrame(measure);
    const outside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (goalPanelRef && path.includes(goalPanelRef) || goalTriggerRef && path.includes(goalTriggerRef)) return;
      closeGoalEditor(false, false);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || goalComposing()) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeGoalEditor(); }
      if (event.key === 'Tab' && goalPanelRef) {
        const items = [...goalPanelRef.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), textarea:not(:disabled)')];
        if (event.shiftKey && deepActiveElement(document) === items[0] || !event.shiftKey && deepActiveElement(document) === items.at(-1)) { event.preventDefault(); closeGoalEditor(); }
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', keydown, true);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    onCleanup(() => { cancelAnimationFrame(frame); observer.disconnect(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', keydown, true); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); });
  });
  const goalPending = createMemo(() => goalPreparingScopes().includes(currentComposerSessionKey())
    || transportOutbox().forThread(currentComposerSessionKey()).some(entry => (entry.operation === 'goal' || !selectedThreadID()) && !entry.terminalError)
    || !selectedThreadID() && composerSendPreparing());
  const enqueueGoal = async (operation: 'set' | 'delete', text: string, fromCommand = false) => {
    if (pendingThreadSelection()) return;
    const adapter = props.adapter;
    if (adapter.canMutate === false || selectedThreadReadOnly() || !adapter.manageGoal) {
      notifyComposerError(copy().chat.goalUnavailable); return;
    }
    const sessionKey = currentComposerSessionKey();
    if (goalPending()) return;
    if (operation === 'set' && !text.trim()) return;
    const session = draftSessionFor(sessionKey);
    const frozen = session.snapshot();
    const threadID = selectedThreadID();
    if (operation === 'delete' && !threadID) {
      if (fromCommand) exitGoalCommand();
      closeGoalEditor(); return;
    }
    const selectionSequence = threadLoadSequence;
    const requestID = createFlowerClientRequestID();
    const editor = frozen.value.goal_edit;
    if (!fromCommand && (goalPopupLoad() !== 'ready' || goalComposing() || operation === 'set' && !goalCanSave())) return;
    const expectedVersion = !fromCommand && operation === 'delete' ? goalCurrentVersionSeen()
      : !fromCommand && editor ? (goalDraftStale() ? goalReviewedVersion()! : editor.version) : selectedGoal()?.version ?? 0;
    if (expectedVersion === undefined) return;
    const popupAttempt = !fromCommand ? goalPopupAttempt : undefined;
    const reasoning = serializeFlowerReasoningSelection(composerLaunchReasoningSelection());
    const notifyGoalAccepted = props.embeddedConversation?.onAccepted;
    const prepareGoalTurn = props.embeddedConversation?.prepareTurn;
    const notifyGoalSubmitted = props.embeddedConversation?.onSubmit;
    const newSettings = { ...(props.embeddedConversation?.tessivenCanvasID ? { tessiven_canvas_id: props.embeddedConversation.tessivenCanvasID } : {}), model_id: selectedComposerModelID(), working_dir: displayedWorkingDirectory(),
      permission_type: composerPermissionType() || defaultComposerPermissionType(),
      ...(reasoning ? { reasoning_selection: reasoning } : {}) };
    setGoalPreparingScopes(scopes => [...scopes, sessionKey]);
    try {
      if (!threadID && prepareGoalTurn) notifyGoalSubmitted?.();
      const generation = await withFlowerRequestDeadline(() => adapter.resolveStorageGeneration?.() ?? Promise.resolve(''), copy().settings.dialog.catalog.retryTimedOut);
      if (surfaceDisposed) return;
      if (!threadID && prepareGoalTurn) {
        const prepared = await prepareGoalTurn({ client_request_id: requestID, storage_generation: generation, prompt: text });
        if (surfaceDisposed) return;
        if (prepared.tessiven_canvas_id) newSettings.tessiven_canvas_id = prepared.tessiven_canvas_id;
      }
      const goalInput: FlowerGoalInput = { storage_generation: generation, client_request_id: requestID,
        ...(threadID ? { thread_id: threadID } : { new_thread: newSettings }),
        operation: operation === 'set' && fromCommand ? 'submit' : operation, expected_version: expectedVersion, ...(operation === 'set' ? { text } : {}) };
      outboxOperations.set(requestID, { adapter });
      pendingAdmissionHandoffs.set(requestID, { sessionKey, selectionSequence, goalEdit: editor, goalPopupAttempt: popupAttempt, goalFromCommand: fromCommand, settle: (canonicalThreadID) => {
        notifyGoalAccepted?.({ client_request_id: requestID, thread_id: canonicalThreadID });
        if (fromCommand && frozen.value.goal_command && session.snapshot().value.goal_command === frozen.value.goal_command) session.mutate(value => ({ ...value, goal_command: undefined }));
        else if (fromCommand && !frozen.value.goal_command && session.snapshot().text_revision === frozen.text_revision) updateComposerSessionText(sessionKey, '');
        if (!fromCommand && operation === 'set' && session.snapshot().value.goal_edit === frozen.value.goal_edit) session.mutate(value => ({ ...value, goal_edit: undefined }));
        if (isPendingDraftKey(sessionKey)) {
          draftCoordinator.moveScope(sessionKey, canonicalThreadID);
          if (isSpecializedDraftKey(sessionKey)) embeddedThreads.set(sessionKey, canonicalThreadID);
        }
      } });
      setTransportOutbox(outbox => outbox.put({ operation: 'goal', goalInput,
        requestId: requestID, threadId: threadID || sessionKey,
        input: { client_request_id: requestID, ...(threadID ? { thread_id: threadID } : {}), storage_generation: generation, prompt: '' },
        ...(!threadID ? { provisionalThreadSettings: newSettings } : {}),
        attachmentLabels: [], createdAtMs: Date.now(), delivery: 'pending' }));
    } catch (error) { notifyComposerError(getErrorMessage(error)); }
    finally { setGoalPreparingScopes(scopes => scopes.filter(key => key !== sessionKey)); }
  };
  const acceptGoalResult = (entry: TransportOutboxEntry, result: FlowerGoalResult, requestEpoch: number) => {
    if (!result || result.client_request_id !== entry.requestId || !result.thread_id || !result.current || result.current.thread_id !== result.thread_id
      || (entry.goalInput?.thread_id && entry.goalInput.thread_id !== result.thread_id)) throw flowerTurnAdmissionError('unknown', new Error('Goal response identity differs from the request.'));
    let goal, currentGoal;
    try { goal = mapFlowerGoal(result.goal); currentGoal = mapFlowerGoal(result.current.goal); }
    catch (error) { throw flowerTurnAdmissionError('unknown', error); }
    if (currentGoal.version < goal.version || typeof result.conflict !== 'boolean'
      || result.replayed !== undefined && typeof result.replayed !== 'boolean'
      || currentGoal.version === goal.version && (currentGoal.text !== goal.text || currentGoal.actor !== goal.actor)) {
      throw flowerTurnAdmissionError('unknown', new Error('Goal response state is inconsistent.'));
    }
    const handoff = pendingAdmissionHandoffs.get(entry.requestId);
    const transfer = Boolean(handoff && isPendingDraftKey(handoff.sessionKey) && handoff.selectionSequence === threadLoadSequence && !selectedThreadID());
    batch(() => {
      if (!result.conflict) handoff?.settle(result.thread_id, transfer);
      else if (handoff && isPendingDraftKey(handoff.sessionKey)) draftCoordinator.moveScope(handoff.sessionKey, result.thread_id);
      if (!entry.goalInput?.thread_id) setTransportOutbox(outbox => outbox.bindAcceptedThread(entry.requestId, result.thread_id));
      if (transfer) {
        beginThreadDetailDisplayCycle(result.thread_id);
        setThreadCache(cache => cache.select(result.thread_id));
        setThreadLoadError(''); setSidePanel('chat');
      }
      if (requestEpoch === liveTransport.connectionEpoch()) applyRuntimeCurrent(result.current, undefined, undefined, undefined, 'user_action', entry.provisionalThreadSettings);
      const editorScope = handoff?.sessionKey ?? entry.threadId;
      const editor = draftSessionFor(result.thread_id).snapshot().value.goal_edit
        ?? draftSessionFor(editorScope).snapshot().value.goal_edit;
      const retainedText = editor?.text ?? entry.goalInput?.text ?? result.goal.text ?? '';
      if (result.conflict) {
        const command = draftSessionFor(result.thread_id).snapshot().value.goal_command;
        if (entry.goalInput?.operation === 'submit' || handoff?.goalFromCommand) {
          draftSessionFor(result.thread_id).mutate(value => ({ ...value, goal_command: { text: command?.text ?? entry.goalInput?.text ?? '', error: copy().chat.goalConflict } }));
        } else {
          if (entry.goalInput?.operation === 'set' && !editor && !handoff) storeGoalEditor(result.thread_id, { text: retainedText, version: entry.goalInput.expected_version });
          if (selectedThreadID() === result.thread_id && goalPopupOpen() && handoff?.goalPopupAttempt === goalPopupAttempt) {
            setGoalReviewedVersion(undefined);
            if (entry.goalInput?.operation === 'delete') setGoalDeleteConflict(true);
          }
        }
      } else if (entry.goalInput?.operation === 'set' && editor && handoff?.goalEdit
        && goalEditOrigin(editor) === goalEditOrigin(handoff.goalEdit) && editor.version === handoff.goalEdit.version) {
        storeGoalEditor(result.thread_id, { ...editor, version: goal.version }, editor);
      }
      if (!result.conflict && !draftSessionFor(result.thread_id).snapshot().value.goal_edit && selectedThreadID() === result.thread_id && goalPopupOpen() && handoff?.goalPopupAttempt === goalPopupAttempt) closeGoalEditor(false, false);
      pendingAdmissionHandoffs.delete(entry.requestId);
      outboxOperations.delete(entry.requestId);
      setTransportOutbox(outbox => outbox.drop(entry.requestId));
    });
    void requestThreadDetail(result.thread_id, 'user_action', true).catch(() => undefined);
  };
  const openPluginFromComposer = () => {
    if (!props.onOpenPluginCreation) return;
    const threadID = selectedThreadID();
    props.onOpenPluginCreation(threadID ? { threadID, title: selectedThreadTitle() } : undefined);
    updateComposerText('');
  };
  const executeComposerCommand = (suggested?: '/compact' | '/goal' | '/plugin') => {
    const navigation = suggested ?? composerSlashCommand();
    const opensPlugin = navigation === '/plugin' || typeof navigation !== 'string' && navigation.kind === 'intent' && navigation.command === '/plugin';
    if (opensPlugin) {
      openPluginFromComposer();
      return;
    }
    if (!settingsReady()) return;
    if (goalCommand()) {
      const text = goalCommand()!.text.trim();
      if (text) void enqueueGoal(text === 'clear' ? 'delete' : 'set', text === 'clear' ? '' : text, true);
      return;
    }
    const command = composerSlashCommand();
    const choice = suggested ?? composerCommandSuggested();
    const parsed = suggested || command.kind === 'suggest' ? parseFlowerSlashCommand(choice) : command;
    if (parsed.kind !== 'intent') return;
    if (parsed.command === '/compact') { void executeCompactContextCommand(); return; }
    if (parsed.command === FLOWER_PLUGIN_COMMAND) {
      openPluginFromComposer();
      return;
    }
    if (parsed.operation === 'open') {
      if (command.kind === 'intent' || command.kind === 'suggest') updateComposerText('');
      enterGoalCommand();
    } else void enqueueGoal(parsed.operation, parsed.text ?? '', true);
  };

  const executeCompactContextCommand = async (target = selectedThread(), stillTargeted = () => true, continueGoal = true) => {
    const mutationAllowed = () => props.adapter.canMutate !== false;
    const threadID = trimString(target?.thread_id);
    const child = trimString(target?.parent_thread_id);
    const fromComposer = threadID === selectedThreadID();
    const requestEpoch = liveTransport.connectionEpoch();
    const selectionSequence = threadLoadSequence;
    const childGeneration = activeSubagentDetail()?.generation;
    const targetCurrent = () => !surfaceDisposed && requestEpoch === liveTransport.connectionEpoch()
      && selectionSequence === threadLoadSequence
      && (fromComposer ? selectedThreadID() === threadID
        : activeSubagentID() === threadID && activeSubagentDetail()?.generation === childGeneration);
    if (!threadID) { notifyComposerError(copy().chat.compactContextEmpty); return; }
    if (!mutationAllowed() || (fromComposer && (threadLoadError() || selectedThreadReadOnly()))) return;
    if (!props.adapter.compactThreadContext) { notifyComposerError(copy().chat.compactContextUnavailable); return; }
    const thread = target;
    if (thread?.active_run_id || thread?.queued_turn_count || thread?.input_request || thread?.approval_pending) {
      notifyComposerError(copy().chat.compactContextBusy);
      return;
    }
    const pendingOperation = transportOutbox().forThread(threadID).find(entry => entry.operation === 'context_compaction' && !entry.terminalError);
    if (pendingOperation) {
      notifyComposerError(pendingOperation.delivery === 'unknown' ? copy().chat.sendUnknownDescription : copy().chat.compactContextBusy);
      return;
    }
    const sessionKey = fromComposer ? currentComposerSessionKey() : threadID;
    if (launchChatTurnInFlight.has(sessionKey)) return;
    launchChatTurnInFlight.add(sessionKey);
    setPreparingSendRevision(revision => revision + 1);
    const session = draftSessionFor(sessionKey);
    const frozen = session.snapshot();
    const frozenCommand = parseFlowerSlashCommand(frozen.value.text);
    const requestID = createFlowerClientRequestID();
    const selectionSignal = !fromComposer && subagentDetailReadController
      ? AbortSignal.any([navigationReadController.signal, subagentDetailReadController.signal]) : navigationReadController.signal;
    try {
      if (outboxResendInFlight.has(requestID)) return;
      const storageGeneration = await withFlowerRequestDeadline(() => props.adapter.resolveStorageGeneration?.() ?? Promise.resolve(''), copy().settings.dialog.catalog.retryTimedOut, selectionSignal);
      if (!targetCurrent() || !stillTargeted() || !mutationAllowed()) return;
      outboxOperations.set(requestID, { adapter: props.adapter });
      if (fromComposer) pendingAdmissionHandoffs.set(requestID, { sessionKey, selectionSequence: threadLoadSequence, settle: () => {
        if (session.snapshot().text_revision === frozen.text_revision && (frozenCommand.kind === 'intent' || frozenCommand.kind === 'suggest')) updateComposerSessionText(sessionKey, '');
      } });
      setTransportOutbox(outbox => outbox.put({
        operation: 'context_compaction', continueGoal, requestId: requestID, threadId: threadID,
        ...(child ? { parentThreadId: child } : {}),
        input: { client_request_id: requestID, thread_id: threadID, storage_generation: storageGeneration, prompt: '' },
        attachmentLabels: [], createdAtMs: Date.now(), delivery: 'pending',
      }));
    } catch (error) {
      if (targetCurrent() && stillTargeted()) notifyComposerError(getErrorMessage(error));
    } finally {
      launchChatTurnInFlight.delete(sessionKey);
      setPreparingSendRevision(revision => revision + 1);
    }
  };

  const handleComposerKeyDown = (event: KeyboardEvent) => {
    if (pendingThreadSelection()) { event.preventDefault(); return; }
    if (event.defaultPrevented) return;
    if (event.isComposing || isComposing() || event.keyCode === 229) return;
    if (goalCommand()) {
      if (event.key === 'Escape' || event.key === 'Backspace' && !goalCommand()!.text) { event.preventDefault(); exitGoalCommand(); return; }
      if (shouldSubmitOnEnterKeydown(event)) { event.preventDefault(); executeComposerCommand(); return; }
      return;
    }
    if ((event.key === ' ' || event.key === 'Tab') && composerTextValue().trim() === '/goal') {
      event.preventDefault(); updateComposerText(''); enterGoalCommand(); return;
    }
    if (composerTakingBackQueuedTurn() || composerReferenceMutationActive()) {
      if (event.key === 'Enter') event.preventDefault();
      return;
    }
    if (pathPickerMenu.keydown(event)) return;
    if (composerReferenceMenuVisible()) {
      const candidates = composerReferenceCandidates();
      const active = composerReferenceActiveCandidate();
      if (event.key === 'Escape') {
        event.preventDefault();
        setComposerReferenceDismissedSignature(composerReferenceTokenSignature());
        composerReferenceIndex?.softAbort();
        return;
      }
      if (!event.altKey && !event.ctrlKey && !event.metaKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        if (candidates.length > 0) {
          event.preventDefault();
          const activeIndex = Math.max(0, candidates.findIndex((candidate) => (
            composerReferenceCandidateKey(candidate) === composerReferenceCandidateKey(active ?? candidates[0]!)
          )));
          const delta = event.key === 'ArrowDown' ? 1 : -1;
          const nextIndex = Math.max(0, Math.min(candidates.length - 1, activeIndex + delta));
          setComposerReferenceActiveKey(composerReferenceCandidateKey(candidates[nextIndex]!));
        }
        return;
      }
      if (!event.shiftKey && event.key === 'Tab' && active) {
        event.preventDefault();
        completeComposerReference(active);
        return;
      }
      if (
        !event.altKey
        && !event.ctrlKey
        && !event.metaKey
        && event.key === 'ArrowRight'
        && active?.kind === 'directory'
      ) {
        event.preventDefault();
        completeComposerReference(active);
        return;
      }
      if (!event.shiftKey && event.key === 'Enter') {
        if (active) {
          event.preventDefault();
          void commitComposerReference(active);
          return;
        }
        if (composerReferenceSearchState().status === 'loading') {
          event.preventDefault();
          return;
        }
      }
    }
    if (threadLoadError() && selectedThreadID() && !composerPrimaryActionIsStop() && shouldSubmitOnEnterKeydown(event)) {
      event.preventDefault();
      return;
    }
    if (
      event.currentTarget instanceof HTMLTextAreaElement
      && !composerCommandMenuVisible()
      && composerHistory.handleKeyDown(event, event.currentTarget)
    ) {
      syncComposerSelection(event.currentTarget);
      return;
    }
    const command = composerSlashCommand();
    if (command.kind === 'intent' && shouldSubmitOnEnterKeydown(event)) {
      event.preventDefault();
      executeComposerCommand(composerCommandMenuVisible() ? composerCommandSuggested() : undefined);
      return;
    }
    if (command.kind === 'suggest' || composerCommandMenuVisible()) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const choices = composerCommandChoices();
        const index = choices.indexOf(composerCommandSuggested());
        setComposerCommandIndex((index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        updateComposerText('');
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        executeComposerCommand(composerCommandSuggested());
        return;
      }
    }
    if (command.kind === 'invalid' && shouldSubmitOnEnterKeydown(event)) {
      event.preventDefault();
      notifyComposerError(command.reason === 'arguments'
        ? copy().chat.commandArgumentsInvalid
        : copy().chat.commandUnknown(command.command));
      return;
    }
    submitComposerOnEnter(event, submissionMode => void submitChat({ submissionMode }));
  };

  const runErrorActionLabel = (code: string): string => {
    switch (code) {
      case 'provider_auth_failed':
        return copy().chat.runErrorActions.updateAPIKey;
      case 'provider_missing_key':
        return copy().chat.runErrorActions.addAPIKey;
      case 'provider_request_invalid': return copy().chat.runErrors.providerRequestInvalid;
      case 'provider_request_failed': return copy().chat.runErrors.providerRequestFailed;
      case 'provider_request_rejected': return copy().chat.runErrors.providerRequestRejected;
      case 'provider_request_too_large': return copy().chat.runErrors.providerRequestTooLarge;
      case 'provider_model_unavailable':
      case 'model_gateway_contract_failed':
        return copy().chat.runErrorActions.switchModel;
      default:
        return copy().chat.runErrorActions.openSettings;
    }
  };

  const errorNotice = (title: string, message: string, action: JSX.Element) => (
    <FlowerInlineFailure label={title} detailsLabel={copy().chat.runErrorDetails} action={action}>
      <div class="flower-error-message">{message}</div>
    </FlowerInlineFailure>
  );

  const runtimeRestartedDivider = () => (
    <div class="flower-runtime-restart-divider" role="separator">
      <span class="flower-runtime-restart-divider-rule" aria-hidden="true" />
      <span class="flower-runtime-restart-divider-label">{copy().chat.runtimeRestartedDivider}</span>
      <span class="flower-runtime-restart-divider-rule" aria-hidden="true" />
    </div>
  );

  const queuedTurnDisplayLabel = (turn: FlowerQueuedTurn): string => {
    const prompt = turn.prompt ?? '';
    if (prompt) return prompt;
    const attachments = (turn.attachments ?? []).map((attachment) => trimString(attachment.name)).filter(Boolean);
    return attachments.join(', ') || copy().chat.pendingQueued;
  };
  const discardUnsentOutboxEntry = (entry: TransportOutboxEntry) => {
    if ((entry.delivery === 'unknown' && !entry.terminalError && entry.operation !== 'goal') || entry.delivery === 'accepted' || outboxResendInFlight.has(entry.requestId)) return;
    draftSessionFor(entry.threadId).mutate(value => value.client_request_id === entry.requestId
      ? { ...value, client_request_id: undefined, prepared_long_text_local_id: undefined, prepared_long_text_attachment_id: undefined } : value);
    pendingAdmissionHandoffs.delete(entry.requestId);
    outboxDraftRestorers.delete(entry.requestId);
    outboxOperations.delete(entry.requestId);
    setTransportOutbox(outbox => outbox.drop(entry.requestId));
  };
  const restoreUnsentOutboxEntry = (entry: TransportOutboxEntry) => {
    if ((entry.delivery === 'unknown' && !entry.terminalError) || entry.delivery === 'accepted' || outboxResendInFlight.has(entry.requestId)) return;
    const draft = draftSessionFor(entry.threadId).snapshot().value;
    if (draft.text || draft.references.length || draft.attachments.length) return;
    const restore = !entry.terminalError && outboxDraftRestorers.get(entry.requestId);
    if (restore) {
      if (!restore()) return;
    } else {
      if (!entry.terminalError && (entry.input.attachment_ids?.length ?? 0) > 0) return;
      batch(() => {
        draftSessionFor(entry.threadId).mutate(value => ({ ...value, text: entry.draftText ?? entry.input.prompt, references: entry.draftReferences ?? [], mode: 'ordinary', client_request_id: undefined }));
        updateComposerSessionDraft(entry.threadId, value => ({ ...value, chatDraft: entry.draftText ?? entry.input.prompt, references: entry.draftReferences ?? [] }));
      });
    }
    if (entry.delivery !== 'unknown') discardUnsentOutboxEntry(entry);
    focusComposerIfConnected();
  };
  const retryOutboxEntry = (entry: TransportOutboxEntry) => {
    if (entry.terminalError || outboxResendInFlight.has(entry.requestId)) return;
    setTransportOutbox(outbox => outbox.put({ ...entry, delivery: 'pending', deliveryError: undefined, deliveryErrorCode: undefined }));
    setOutboxRetryTick(tick => tick + 1);
  };
  const refreshOutboxEntry = (entry: TransportOutboxEntry) => {
    if (isPendingDraftKey(entry.threadId)) { void refreshDirectory(); return; }
    if (entry.parentThreadId && activeSubagentID() === entry.threadId) { void refreshActiveSubagentDetail(); return; }
    void requestThreadDetail(entry.threadId, 'user_action', true).catch(error => notifyThreadActionError(getErrorMessage(error)));
  };
  const outboxRecoveryActions = (entry: Accessor<TransportOutboxEntry>) => {
    const unknown = () => entry().delivery === 'unknown';
    const failed = () => entry().delivery === 'failed';
    const settled = () => entry().delivery === 'accepted';
    const recoveryCopy = () => Boolean(entry().terminalError);
    const localRecoveryCopy = () => recoveryCopy() || Boolean(entry().queuedTurn) || unknown() && entry().operation === 'goal';
    const mutableUnsent = () => { outboxRetryTick(); return (!unknown() || recoveryCopy() || entry().operation === 'goal') && !settled() && !outboxResendInFlight.has(entry().requestId); };
    const emptyDraft = () => { const value = reactiveDraftSnapshotFor(entry().threadId).value; return !value.text && !value.references.length && !value.attachments.length; };
    return <>
      <Show when={(failed() || unknown()) && !recoveryCopy()}><button type="button" class="flower-queued-turn-action" aria-label={copy().chat.retrySend} title={copy().chat.retrySend}
        onClick={() => retryOutboxEntry(entry())}><Refresh aria-hidden="true" /></button></Show>
      <Show when={unknown() || settled() || recoveryCopy()}><button type="button" class="flower-queued-turn-action" aria-label={copy().chat.refreshSend} title={copy().chat.refreshSend}
        onClick={() => refreshOutboxEntry(entry())}><Refresh aria-hidden="true" /></button></Show>
      <Show when={(failed() || unknown()) && !entry().operation}><button type="button" class="flower-queued-turn-action" aria-label={copy().chat.restoredInputCopy} title={copy().chat.restoredInputCopy}
        onClick={() => void writeClipboardText(entry().draftText ?? entry().input.prompt, copy().chat.restoredInputCopy).catch(error => notifyThreadActionError(getErrorMessage(error)))}><Copy aria-hidden="true" /></button></Show>
      <Show when={mutableUnsent()}>
        <Show when={!entry().operation && !entry().desktopRepair && !entry().queuedTurn}><button type="button" class="flower-queued-turn-action" aria-label={copy().chat.restoreSend} title={copy().chat.restoreSend}
          disabled={!emptyDraft()}
          onClick={() => restoreUnsentOutboxEntry(entry())}><Pencil aria-hidden="true" /></button></Show>
        <button type="button" class="flower-queued-turn-action flower-queued-turn-delete" aria-label={localRecoveryCopy() ? copy().chat.removeRecoveryCopy : copy().chat.deleteUnsent}
          title={localRecoveryCopy() ? copy().chat.removeRecoveryCopyDescription : copy().chat.deleteUnsent}
          onClick={() => discardUnsentOutboxEntry(entry())}><Trash aria-hidden="true" /></button>
      </Show>
    </>;
  };
  const outboxDeliveryDescription = (entry: TransportOutboxEntry) => entry.terminalError === 'attachments_unavailable_after_restart' ? copy().chat.attachmentRecoveryDescription
    : entry.terminalError === 'storage_restored' ? copy().chat.restoredInputDescription
    : entry.terminalError === 'preparation_unavailable_after_restart' ? copy().chat.sendPreparationRecoveryDescription
    : entry.delivery === 'unknown' ? copy().chat.sendUnknownDescription
    : entry.deliveryErrorCode === 'THREAD_WORKSPACE_UNAVAILABLE' ? copy().chat.threadWorkspaceUnavailable
    : entry.deliveryErrorCode === 'PLUGIN_WORKSPACE_UNAVAILABLE' ? copy().chat.pluginWorkspaceUnavailable
    : entry.deliveryError;
  const canonicalReferencePreviewAvailable = () => Boolean(props.adapter.openCanonicalReference || props.adapter.resolveCanonicalReference);
  const openFilesystemFilePreview = (path: string, name: string, id: string) => {
    const loadFile = props.adapter.loadMessageFile;
    if (!loadFile) return;
    captureSnapshotPreviewFocus();
    setAttachmentPreview({ id, name, mimeType: '', load: signal => loadFile({ path, signal }) });
  };
  const openQueuedPathPreview = async (
    target: Readonly<{ kind: 'file' | 'directory'; label: string; path: string }>,
    source: Omit<FlowerChatContextSnapshotPreview, 'title' | 'action'>,
  ) => {
    const selection = threadLoadSequence;
    if (target.kind === 'file' && props.adapter.loadMessageFile) {
      openFilesystemFilePreview(target.path, target.label, `reference:${source.thread_id}:${source.message_id}:${target.path}`);
    } else if (target.kind === 'directory' && props.adapter.listWorkingDirectoryEntries) {
      captureSnapshotPreviewFocus();
      const entries = await props.adapter.listWorkingDirectoryEntries({ path: target.path, showHidden: true });
      if (surfaceDisposed || selection !== threadLoadSequence) return;
      setContextSnapshotPreview({ ...source, title: target.label,
        action: { type: 'open_text_preview', title: target.label, context_index: 0, subtitle: target.path, body: entries.map(entry => entry.name + (entry.isDirectory ? '/' : '')).join('\n') || copy().filesystemPicker.empty } });
    }
  };
  const openCanonicalReferencePreview = async (request: Parameters<NonNullable<FlowerSurfaceAdapter['openCanonicalReference']>>[0]) => {
    if (!props.adapter.resolveCanonicalReference) return props.adapter.openCanonicalReference?.(request);
    const selection = threadLoadSequence;
    const target = await props.adapter.resolveCanonicalReference(request);
    if (surfaceDisposed || selection !== threadLoadSequence) return;
    await openQueuedPathPreview(target, { thread_id: request.thread_id, message_id: request.queue_id || request.turn_id || '', canonical_reference: request });
  };
  const queuedContextDisplay = (turn: FlowerQueuedTurn) => (parseChatMessageReferences(turn.references) ?? parseChatContextAction(turn.context_action));
  const activateQueuedContextChip = async (turn: FlowerQueuedTurn, chip: FlowerChatContextChip) => {
    const action = chip.action;
    if (!action) return;
    const threadID = trimString(selectedThreadID());
    if (action.type === 'open_text_preview' || action.type === 'open_process_preview' || action.type === 'open_thread_preview') {
      captureSnapshotPreviewFocus(); setContextSnapshotPreview({ title: chip.label, action, thread_id: threadID, message_id: `queued:${turn.queue_id}` }); return;
    }
    try {
      if (action.type === 'open_canonical_reference') {
        await openCanonicalReferencePreview({ thread_id: threadID, queue_id: turn.queue_id, reference_id: action.reference_id }); return;
      }
      const display = queuedContextDisplay(turn);
      if (display?.authority !== 'queued_context_action') return;
      if ((action.type === 'open_linked_file_preview' && props.adapter.loadMessageFile)
        || (action.type === 'open_linked_directory_browser' && props.adapter.listWorkingDirectoryEntries)) {
        await openQueuedPathPreview({ kind: action.type === 'open_linked_file_preview' ? 'file' : 'directory', label: chip.label, path: action.path },
          { thread_id: threadID, message_id: `queued:${turn.queue_id}`, source_action: action });
        return;
      }
      const request = { path: action.path, thread_id: threadID, message_id: `queued:${turn.queue_id}`, context_index: action.context_index, source_surface: display.surface, target: display.target };
      if (action.type === 'open_linked_file_preview') await props.adapter.openLinkedFilePreview?.(request);
      else await props.adapter.openLinkedDirectoryBrowser?.(request);
    } catch (error) { notifyThreadActionError(getErrorMessage(error)); }
  };
  const queuedReferenceCanOpen = (chip: FlowerChatContextChip) => {
    const action = chip.action;
    if (!action) return false;
    if (action.type === 'open_canonical_reference') return canonicalReferencePreviewAvailable();
    if (action.type === 'open_linked_file_preview') return Boolean(props.adapter.loadMessageFile || props.adapter.openLinkedFilePreview);
    if (action.type === 'open_linked_directory_browser') return Boolean(props.adapter.listWorkingDirectoryEntries || props.adapter.openLinkedDirectoryBrowser);
    return true;
  };
  const queuedContentPreviews = (turn: Accessor<FlowerQueuedTurn>, transport: Accessor<TransportOutboxEntry | undefined>) => {
    const attachments = createMemo(() => turn().attachments ?? transport()?.draftAttachments?.flatMap(item => item.staged ? [{ ...item.staged, url: `staged:${item.staged.attachment_id}` }] : []) ?? []);
    const load = (attachment: FlowerQueuedTurnAttachment, signal: AbortSignal) => {
      const entry = transport(), staged = entry?.draftAttachments?.find(item => item.staged?.attachment_id === attachment.attachment_id)?.staged;
      const local = entry && submittedImages().get(entry.requestId, attachment.attachment_id);
      if (local && attachment.url?.startsWith('staged:')) return Promise.resolve(local);
      if (attachment.url?.startsWith('staged:') && staged && entry?.input.staging_scope && props.adapter.loadStagedAttachmentPreview) {
        return props.adapter.loadStagedAttachmentPreview(staged, entry.input.staging_scope, signal);
      }
      return loadMessageAttachmentBlob(attachment.url ?? '', signal);
    };
    type Preview = Readonly<{ id: string; label: string; attachment?: FlowerQueuedTurnAttachment; chip?: FlowerChatContextChip }>;
    const previews = createMemo<readonly Preview[]>(previous => retainKeyedItems(previous, [
      ...attachments().map(attachment => ({ id: `attachment:${attachment.attachment_id}`, label: attachment.name, attachment })),
      ...(queuedContextDisplay(turn())?.chips ?? []).map(chip => ({ id: `reference:${chip.id}`, label: chip.label, chip })),
    ], preview => preview.id));
    const available = (preview: Preview) => preview.attachment ? Boolean(preview.attachment.url) : Boolean(preview.chip && queuedReferenceCanOpen(preview.chip));
    const open = (preview: Preview) => {
      if (preview.attachment) {
        const attachment = preview.attachment;
        captureSnapshotPreviewFocus();
        setAttachmentPreview({ id: preview.id, name: attachment.name, mimeType: attachment.mime_type, load: signal => load(attachment, signal) });
      } else if (preview.chip) void activateQueuedContextChip(turn(), preview.chip);
    };
    const icon = (preview: Preview) => preview.attachment ? <Show when={preview.attachment.mime_type.startsWith('image/') && preview.attachment.url}
      fallback={<FileItemIcon size={18} item={{ name: preview.label, type: 'file' }} />}>
      <FlowerMessageImage src={preview.attachment.url!} alt="" name={preview.label} unavailableLabel={copy().chat.media.unavailable} thumbnail
        load={(_url, signal) => load(preview.attachment!, signal)} onOpen={() => open(preview)} />
    </Show> : <FlowerContextIcon tone={preview.chip!.tone} name={preview.label} />;
    return <Show when={previews().length}><div class="flower-queue-previews">
      <For each={previews().slice(0, 3)}>{preview => <button type="button" class="flower-queue-preview" disabled={!available(preview)}
        data-flower-queued-attachment={preview.attachment?.attachment_id} data-flower-queued-reference={preview.chip?.id}
        aria-label={`${attachmentCopy().preview}: ${preview.label}`} title={preview.label} onClick={() => open(preview)}>{icon(preview)}</button>}</For>
      <Show when={previews().length > 3}><Dropdown trigger={<span aria-hidden="true">+{previews().length - 3}</span>}
        triggerClass="flower-queue-preview" triggerAriaLabel={copy().chat.linkedContextLabel} align="end"
        items={() => previews().slice(3).map(preview => ({ id: preview.id, label: preview.label, disabled: !available(preview), icon: () => icon(preview) }))}
        onSelect={id => { const preview = previews().find(item => item.id === id); if (preview) open(preview); }} /></Show>
    </div></Show>;
  };
  const controlMore = (set: import('./flowerReadingDocument').ReadingControlSet, source = selectedThread) => {
    const [busy, setBusy] = createSignal(false);
    let request: AbortController | undefined;
    onCleanup(() => request?.abort());
    const cursor = () => source()?.history_window?.control_continuations?.[set];
    async function more() {
      const input = cursor(), api = props.adapter.reading?.controls;
      if (!input || !api || busy()) return;
      const id = source()?.thread_id;
      if (!id || id !== input.thread_id) return;
      request = new AbortController();
      setBusy(true);
      try {
        const page = await api(id, input, request.signal);
        if (!request.signal.aborted && source()?.thread_id === id) threadCache().acceptControls(input, page);
      } catch (error) {
        if (!request.signal.aborted) notifyThreadActionError(getErrorMessage(error));
      } finally { setBusy(false); }
    }
    return <Show when={cursor() && props.adapter.reading?.controls}><button type="button" class="flower-history-body-control" disabled={busy()} onClick={() => void more()}>{copy().chat.media.more}</button></Show>;
  };
  const queuedTurnsDock = () => (
    <Show when={selectedQueueDockRows().length > 0}>
      <div class="flower-queued-turn-dock" role="list" aria-label={copy().chat.pendingQueued}
        onDragOver={previewQueuedTurnDropAtEnd} onDrop={commitQueuedTurnReorder}>
        <FlowerKeyedList scope={trimString(selectedThreadID()) || pendingDraftKey()} focusFallback={focusComposerIfConnected}
          each={selectedQueueDockRows()} identity={row => row.requestKey}>
          {row => {
            const transport = () => row().transport;
            const turn = (): FlowerQueuedTurn => row().canonical ?? {
              queue_id: row().requestKey, prompt: transport()?.input.prompt ?? '',
              created_at_ms: transport()?.createdAtMs ?? 0, context_action: transport()?.input.context_action,
            };
            const queueID = () => trimString(turn().queue_id);
            const label = () => transport()?.operation === 'goal' ? copy().chat.goalTitle : transport()?.operation === 'context_compaction' ? transport()?.continueGoal === true ? copy().chat.compactContext : copy().chat.compactContextOnly
              : transport()?.draftText || transport()?.input.prompt || transport()?.attachmentLabels.join(', ') || queuedTurnDisplayLabel(turn());
            const dragging = () => queuedTurnReorder()?.draggedQueueID === queueID();
            const failed = () => transport()?.delivery === 'failed' || Boolean(transport()?.terminalError && transport()?.delivery !== 'unknown' && transport()?.delivery !== 'accepted');
            const unknown = () => transport()?.delivery === 'unknown';
            const status = () => transport() ? failed() ? copy().chat.sendFailed : unknown() ? copy().chat.sendUnknown
              : transport()?.operation ? copy().chat.sendWaiting : copy().chat.pendingQueueAdmission : copy().chat.pendingQueued;
            const deliveryDescription = () => transport()?.terminalError === 'attachments_unavailable_after_restart' ? copy().chat.attachmentRecoveryDescription
              : transport()?.terminalError === 'storage_restored' ? transport()?.operation === 'context_compaction' ? copy().chat.compactionStorageRestored : copy().chat.restoredInputDescription
              : transport()?.terminalError === 'preparation_unavailable_after_restart' ? copy().chat.sendPreparationRecoveryDescription
              : unknown() ? copy().chat.sendUnknownDescription : '';
            return <div class="flower-queued-turn-item" role="listitem" aria-label={`${status()}: ${label()}`} aria-description={deliveryDescription() || undefined}
              draggable={!transport() && queuedTurnReorderEnabled()}
              data-flower-queued-turn-dock-id={queueID()}
              data-flower-transport-outbox-id={transport()?.requestId}
              data-flower-transport-delivery={transport()?.delivery}
              data-flower-delivery-explanation={deliveryDescription() ? 'true' : undefined}
              data-flower-queued-turn-dragging={dragging() && queuedTurnReorder()?.phase === 'dragging' ? 'true' : undefined}
              title={deliveryDescription() || transport()?.deliveryError}
              onDragStart={event => { if (!transport()) beginQueuedTurnDrag(event, queueID()); }}
              onDragOver={event => { if (!transport()) previewQueuedTurnDrop(event, queueID()); }}
              onDrop={event => { event.stopPropagation(); commitQueuedTurnReorder(event); }} onDragEnd={finishQueuedTurnDrag}>
              <Show when={!transport()} fallback={<Show when={failed() || unknown()} fallback={<Clock class="flower-queued-turn-handle" aria-hidden="true" />}><AlertCircle class="flower-queued-turn-handle" aria-hidden="true" /></Show>}>
                <GripVertical class="flower-queued-turn-handle" aria-hidden="true" />
              </Show>
              <div class="flower-queued-turn-content">
                <span class="flower-queued-turn-label" title={label()}>{label()}</span>
                <Show when={transport()}><span class="flower-queued-turn-compact-meta" role="status">{status()}</span></Show>
                <Show when={failed() && transport()?.deliveryError}><span class="flower-send-error-detail">{outboxDeliveryDescription(transport()!)}</span></Show>
                {queuedContentPreviews(turn, transport)}
              </div>
              <div class="flower-queued-turn-actions">
                <Show when={transport()} fallback={<>
                  <Show when={props.adapter.prepareQueuedTurnDraft && props.adapter.takeBackQueuedTurn && turn().input_fingerprint}><button type="button" class="flower-queued-turn-action"
                    disabled={queuedTurnSendBlocked(trimString(selectedThreadID())) || composerSendPreparing() || Boolean(selectedInputRequest()) || Boolean(selectedComposerApprovalDisplayAction())}
                    data-flower-queued-turn-edit={queueID()} aria-label={copy().chat.queuedEdit} title={copy().chat.queuedEdit}
                    aria-busy={queueTakeBackPending().get(trimString(selectedThreadID())) === queueID() ? 'true' : undefined}
                    onClick={event => { event.stopPropagation(); void takeBackQueuedTurn(turn()); }}><Show when={queueTakeBackPending().get(trimString(selectedThreadID())) !== queueID()} fallback={<Refresh class="motion-safe:animate-spin" aria-hidden="true" />}><Pencil aria-hidden="true" /></Show></button></Show>
                  <Show when={props.adapter.sendQueuedTurnNow}><button type="button" class="flower-queued-turn-action flower-queued-turn-send"
                    disabled={queuedTurnSendBlocked(trimString(selectedThreadID()))}
                    aria-busy={queuedTurnSendPending(trimString(selectedThreadID()), queueID()) ? 'true' : undefined}
                    aria-label={copy().chat.queuedSendNow} title={copy().chat.queuedSendNowDescription}
                    onClick={event => { event.stopPropagation(); void sendQueuedTurnNow(turn()); }}>
                    <Show when={!queuedTurnSendPending(trimString(selectedThreadID()), queueID())} fallback={<Refresh class="motion-safe:animate-spin" aria-hidden="true" />}><Send aria-hidden="true" /></Show>
                  </button></Show>
                  <Show when={props.adapter.deleteQueuedTurn}><button type="button" class="flower-queued-turn-action flower-queued-turn-delete"
                    disabled={queuedTurnSendPending(trimString(selectedThreadID())) || queueTakeBackPending().has(trimString(selectedThreadID()))} aria-label={copy().chat.queuedDelete} title={copy().chat.queuedDelete}
                    data-flower-queued-turn-delete={queueID()} onClick={event => { event.stopPropagation(); void deleteQueuedTurn(turn()); }}><Trash aria-hidden="true" /></button></Show>
                </>}>
                  {entry => outboxRecoveryActions(entry)}
                </Show>
              </div>

            </div>;
          }}
        </FlowerKeyedList>
      </div>
    </Show>
  );

  const permissionContents = () => <>
    <Dynamic component={composerPermissionIcon()} class="flower-permission-icon" aria-hidden="true" />
    <span class="flower-permission-label">{composerPermissionCopy()?.label ?? copy().chat.permissionSelectorLabel}</span>
    <span class="flower-permission-saving-dot" aria-hidden="true" />
  </>;
  const permissionSelector = () => {
    const canUseMenu = createMemo(() => composerPermissionAvailable());
    const interactive = createMemo(() => composerPermissionInteractive());
    return (
      <div
        class="flower-permission-selector"
        data-permission-type={displayedPermissionType()}
        data-permission-pending={permissionPatchPending() ? 'true' : 'false'}
      >
        <Show
          when={canUseMenu()}
          fallback={(
            <span
              class="flower-permission-trigger flower-permission-trigger-static"
              data-permission-type={displayedPermissionType()}
              title={permissionSelectorTitle()}
              aria-label={permissionSelectorTitle()}
            >
              {permissionContents()}
            </span>
          )}
        >
          <button
            ref={setPermissionTrigger}
            type="button"
            class={cn('flower-permission-trigger', !interactive() && 'flower-permission-trigger-readonly')}
            data-permission-type={displayedPermissionType()}
            aria-label={permissionSelectorTitle()}
            aria-haspopup="listbox"
            aria-expanded={permissionMenuOpen()}
            aria-controls="flower-composer-permission-menu"
            title={permissionSelectorTitle()}
            disabled={!interactive()}
            onClick={() => {
              if (permissionMenuOpen()) {
                closePermissionMenu(false);
                return;
              }
              openPermissionMenu();
            }}
            onKeyDown={handlePermissionTriggerKeyDown}
          >
            {permissionContents()}
          </button>
        </Show>
      </div>
    );
  };

  const latestExecutionCompaction = (thread: FlowerThreadSnapshot | null | undefined) =>
    thread?.context_compactions?.filter(item => item.run_id === thread.current_execution?.run_id)
      .reduce<NonNullable<FlowerThreadSnapshot['context_compactions']>[number] | undefined>((last, item) =>
        !last || item.canonical_ordinal >= last.canonical_ordinal ? item : last, undefined);
  const isCompactionRecovery = (thread: FlowerThreadSnapshot | null | undefined) => {
    if (!thread || thread.current_execution?.turn_kind !== 'context_compaction' || thread.active_run_id) return false;
    const operation = latestExecutionCompaction(thread);
    return operation ? operation.status === 'failed' || operation.status === 'cancelled'
      : thread.status === 'failed' || thread.status === 'canceled';
  };
  const compactionRecoveryPending = (thread: FlowerThreadSnapshot | null | undefined) => {
    preparingSendRevision();
    outboxRetryTick();
    const threadID = trimString(thread?.thread_id);
    return retryingThreads().has(threadID) || launchChatTurnInFlight.has(threadID)
      || (threadID === selectedThreadID() && launchChatTurnInFlight.has(currentComposerSessionKey()))
      || transportOutbox().forThread(threadID).some(entry => !entry.terminalError
        && (entry.delivery === 'pending' || outboxResendInFlight.has(entry.requestId)));
  };
  const threadRecoveryBlocked = (thread: FlowerThreadSnapshot | null | undefined, ownsPreflight = false) =>
    !thread || !settingsReady() || props.adapter.canMutate === false
    || (!thread.parent_thread_id && Boolean(trimString(thread.read_only_reason)))
    || threadExecutionBlocksRecovery(thread)
    || transportOutbox().forThread(thread.thread_id).some(entry => !entry.terminalError && entry.delivery !== 'accepted')
    || (!ownsPreflight && compactionRecoveryPending(thread));
  const latestCompactionRecovery = (thread: FlowerThreadSnapshot | null | undefined) => {
    if (!isCompactionRecovery(thread)) return undefined;
    const latest = latestExecutionCompaction(thread);
    return latest && (latest.status === 'failed' || latest.status === 'cancelled') ? latest : undefined;
  };
  const retryThreadContinuation = async (targetThread: Accessor<FlowerThreadSnapshot | null | undefined>, expectedCompactionRunID?: string) => {
    const threadID = trimString(targetThread()?.thread_id);
    const execution = targetThread()?.current_execution;
    if (!threadID || threadRecoveryBlocked(targetThread())) return;
    setRetryingThreads(previous => new Map(previous).set(threadID, expectedCompactionRunID === undefined ? 'reply' : 'compaction'));
    const requestEpoch = liveTransport.connectionEpoch();
    const selectionSequence = threadLoadSequence;
    const childSelection = activeSubagentDetail();
    const child = childSelection?.childThreadID === threadID ? childSelection : null;
    const selectionSignal = child && subagentDetailReadController
      ? AbortSignal.any([navigationReadController.signal, subagentDetailReadController.signal]) : navigationReadController.signal;
    let releaseTailExtent: (() => void) | undefined;
    const stillTargeted = () => !surfaceDisposed && requestEpoch === liveTransport.connectionEpoch()
        && selectionSequence === threadLoadSequence
        && (child ? activeSubagentDetail()?.childThreadID === threadID && activeSubagentDetail()?.parentThreadID === child.parentThreadID && activeSubagentDetail()?.generation === child.generation
          : selectedThreadID() === threadID);
    try {
      let current: FlowerThreadSnapshot | null;
      if (child) {
        const detail = await withFlowerRequestDeadline(() => props.adapter.loadSubagentDetail(child.parentThreadID, threadID), copy().settings.dialog.catalog.retryTimedOut, selectionSignal);
        if (!stillTargeted()) return;
        if (detail.summary.thread_id !== threadID || detail.summary.parent_thread_id !== child.parentThreadID || detail.current.thread_id !== threadID) throw new Error('Subagent recovery returned a different thread.');
        current = projectSubagentDetailThread(detail);
        acceptActiveSubagentCurrent(child.parentThreadID, detail.current, detail.summary, detail.model_context, detail.context_usage, detail.context_compactions, detail.timeline_decorations);
      } else {
        current = await requestThreadDetail(threadID, 'user_action', true);
      }
      if (!current || !stillTargeted() || (current.status !== 'failed' && !isCompactionRecovery(current)) || current.error?.code === 'floret_effect_outcome_unknown'
        || current.current_execution?.turn_id !== execution?.turn_id || current.current_execution?.run_id !== execution?.run_id
        || (expectedCompactionRunID !== undefined && (!isCompactionRecovery(current) || current.current_execution?.run_id !== expectedCompactionRunID))
        || threadRecoveryBlocked(current, true)) return;
      if (current.current_execution?.turn_kind === 'context_compaction') {
        if (!isCompactionRecovery(current)) return;
        await executeCompactContextCommand(current, () => stillTargeted()
          && !threadRecoveryBlocked(targetThread(), true)
          && targetThread()?.current_execution?.run_id === current.current_execution?.run_id, false);
        return;
      }
      releaseTailExtent = (child ? subagentDetailScroll : transcriptScroll).retainTailExtent();
      await withFlowerRequestDeadline(() => props.adapter.retryThread(threadID), copy().settings.dialog.catalog.retryTimedOut, selectionSignal);
      if (!stillTargeted()) return;
      if (child) {
        await refreshActiveSubagentDetail();
      } else await requestThreadDetail(threadID, 'user_action', true, true);
    } catch (error) {
      releaseTailExtent?.();
      if (selectionSignal.aborted) return;
      reportThreadDetailDiagnostic(threadID, 'request_or_mapping', 'user_action', error);
      if (stillTargeted()) notifyThreadActionError(getErrorMessage(error));
    } finally {
      setRetryingThreads(previous => { const next = new Map(previous); next.delete(threadID); return next; });
    }
  };

  const retainedRunError = (threadID: string, turnID: string, runID: string) => <FlowerTurnError
    load={signal => props.adapter.loadTurnError!(threadID, turnID, runID, signal)} summary={presentRunError}
    evidence={error => <Show when={error.code === 'floret_effect_outcome_unknown' && error.terminal_exits?.length}>
      <p>{copy().chat.terminalExitUnconfirmed}</p>
      <For each={error.terminal_exits}>{exit => <FlowerTerminalExit threadID={threadID} runID={runID} exit={exit} read={props.adapter.readTerminalProcess} copy={copy().chat} />}</For>
    </Show>}
    loadingLabel={copy().chat.history.loading} failedLabel={copy().chat.toolActivity.detailUnavailable} retryLabel={copy().chat.toolActivity.reloadDetails}
    copyLabel={copy().chat.runErrorCopyDetails} copiedLabel={copy().chat.messageCopied} onCopyError={cause => notifyThreadActionError(getErrorMessage(cause))} />;
  const historicalRunError = (threadID: string, turnID: string, runID: string, label: string) => <FlowerReplyOutcome
    label={label} detailsLabel={copy().chat.runErrorDetails} closeLabel={copy().computer.close}>{() => retainedRunError(threadID, turnID, runID)}</FlowerReplyOutcome>;
  const runErrorNotice = (error: FlowerThreadSnapshot['error'], targetThread: Accessor<FlowerThreadSnapshot | null | undefined>) => {
    const code = trimString(error?.code);
    const correctionFailure = code === 'floret_tool_argument_correction_exhausted';
    const contextFailure = code === 'context_budget_invalid' || code === 'context_fixed_overhead' || code === 'context_compaction_limit';
    const settingsAtFailure = savedAt();
    const capacitySettingsChanged = () => savedAt() !== settingsAtFailure;
    const retryPending = () => retryingThreads().has(trimString(targetThread()?.thread_id));
    const retryBlocked = () => threadRecoveryBlocked(targetThread())
      || (isCompactionRecovery(targetThread()) && !props.adapter.compactThreadContext);
    const configureBlocked = () => props.adapter.canMutate === false || configuringProviderThreadID() === trimString(targetThread()?.thread_id);
    const [detailsCopied, setDetailsCopied] = createSignal(false);
    const stoppedUnknown = () => code === 'floret_effect_outcome_unknown' && targetThread()?.cancellation?.source === 'user_stop';
    const continuationFailure = createMemo(() => {
      const thread = targetThread();
      return code === 'floret_control_contract_failed'
        || Boolean(thread && flowerTimelineHasUserRejectedTool(buildFlowerTimelineEntries(thread))
          && (code === 'provider_unreachable' || code === 'provider_stream_interrupted'));
    });
    const actionable = code === 'chatgpt_review_required' || code === 'chatgpt_storage_unavailable' || code === 'chatgpt_authorization_required' || code === 'chatgpt_plan_permission_required' || code === 'provider_auth_failed'
      || code === 'provider_missing_key'
      || code === 'provider_request_failed'
      || code === 'provider_request_timeout'
      || code === 'provider_model_unavailable'
      || code === 'provider_unreachable'
      || code === 'provider_stream_interrupted'
      || code === 'model_gateway_contract_failed';
    const retryContinuation = () => retryThreadContinuation(targetThread, isCompactionRecovery(targetThread()) ? targetThread()?.current_execution?.run_id : undefined);
    const inspectPending = () => retryPending() || transportOutbox().forThread(trimString(targetThread()?.thread_id)).some(entry => entry.delivery !== 'accepted');
    const inspectBlocked = () => !settingsReady() || props.adapter.canMutate === false || inspectPending()
      || (Boolean(targetThread()?.parent_thread_id) && !subagentDetailSummary()?.can_send_input)
      || !props.adapter.launchTurn || (!targetThread()?.parent_thread_id && Boolean(trimString(targetThread()?.read_only_reason)))
      || ['running', 'waiting_approval', 'waiting_user'].includes(targetThread()?.status ?? '')
      || (trimString(targetThread()?.thread_id) === selectedThreadID() && selectedThreadReadOnly());
    const inspectAndContinue = async () => {
      const threadID = trimString(targetThread()?.thread_id);
      if (!threadID || inspectBlocked()) return;
      const execution = targetThread()?.current_execution;
      setRetryingThreads(previous => new Map(previous).set(threadID, 'inspect'));
      const requestEpoch = liveTransport.connectionEpoch();
      const selectionSequence = threadLoadSequence;
      const child = activeSubagentDetail()?.childThreadID === threadID ? activeSubagentDetail() : null;
      const stillTargeted = () => !surfaceDisposed && requestEpoch === liveTransport.connectionEpoch()
        && selectionSequence === threadLoadSequence
        && (child ? activeSubagentDetail()?.childThreadID === threadID && activeSubagentDetail()?.generation === child.generation : selectedThreadID() === threadID);
      try {
        let current: FlowerThreadSnapshot | null;
        if (child) {
          const detail = await withFlowerRequestDeadline(() => props.adapter.loadSubagentDetail(child.parentThreadID, threadID), copy().settings.dialog.catalog.retryTimedOut);
          if (!stillTargeted()) return;
          if (detail.current.thread_id !== threadID || detail.summary.thread_id !== threadID || detail.summary.parent_thread_id !== child.parentThreadID) throw new Error('Recovery returned a different thread.');
          current = projectSubagentDetailThread(detail);
          acceptActiveSubagentCurrent(child.parentThreadID, detail.current, detail.summary, detail.model_context, detail.context_usage, detail.context_compactions, detail.timeline_decorations);
        } else current = await requestThreadDetail(threadID, 'user_action', true);
        if (!current || !stillTargeted() || current.status !== 'failed' || current.error?.code !== 'floret_effect_outcome_unknown'
          || current.current_execution?.turn_id !== execution?.turn_id || current.current_execution?.run_id !== execution?.run_id
          || current.active_run_id || current.input_request || current.approval_pending || current.queued_turn_count) return;
        const storageGeneration = await withFlowerRequestDeadline(() => props.adapter.resolveStorageGeneration?.() ?? Promise.resolve(''), copy().settings.dialog.catalog.retryTimedOut);
        const latest = targetThread();
        if (!stillTargeted() || props.adapter.canMutate === false || !latest || latest.thread_id !== threadID
          || latest.status !== 'failed' || latest.error?.code !== 'floret_effect_outcome_unknown'
          || latest.current_execution?.turn_id !== execution?.turn_id || latest.current_execution?.run_id !== execution?.run_id
          || latest.active_run_id || latest.input_request || latest.approval_pending || latest.queued_turn_count
          || (!child && trimString(latest.read_only_reason))
          || (child && (!props.adapter.loadSubagentDetail || !subagentDetailSummary()?.can_send_input))
          || transportOutbox().forThread(threadID).some(entry => entry.delivery !== 'accepted')) return;
        const requestID = createFlowerClientRequestID();
        outboxOperations.set(requestID, { adapter: props.adapter });
        setTransportOutbox(outbox => outbox.put({
          presentation: 'queue', requestId: requestID, threadId: threadID,
          ...(child ? { parentThreadId: child.parentThreadID } : {}),
          input: { client_request_id: requestID, thread_id: threadID, storage_generation: storageGeneration,
            prompt: copy().chat.inspectAndContinuePrompt, decision: null },
          attachmentLabels: [], createdAtMs: Date.now(), delivery: 'pending',
        }));
      } catch (failure) { notifyThreadActionError(getErrorMessage(failure)); }
      finally { setRetryingThreads(previous => { const next = new Map(previous); next.delete(threadID); return next; }); }
    };
    const runtimeFailure = code.startsWith('floret_') && code !== 'floret_effect_outcome_unknown';
    const retryableRuntimeFailure = ['floret_engine_failed', 'floret_context_prefix_drift', 'floret_control_contract_failed', 'floret_repeated_tool_calls', 'floret_no_progress', 'floret_duplicate_tool_call_id', 'floret_stop_hook_loop', 'floret_tool_dispatch_failed', 'floret_storage_failed', 'floret_authorization_failed'].includes(code);
    const providerFailure = code.startsWith('provider_') || code.startsWith('chatgpt_');
    const hasDiagnostics = (contextFailure || providerFailure || runtimeFailure || code === 'model_context_unavailable') && Boolean(trimString(error?.detail));
    const diagnostics = () => hasDiagnostics ? (
      <>
        <pre class="flower-turn-error-detail">{error?.detail}</pre>
        <Button size="sm" variant="ghost" icon={Copy} onClick={() => {
          void writeTextToClipboard(error?.detail ?? '').then(() => setDetailsCopied(true)).catch((cause) => notifyThreadActionError(getErrorMessage(cause)));
        }}><StableText reserve={[copy().chat.messageCopied, copy().chat.runErrorCopyDetails]}>{detailsCopied() ? copy().chat.messageCopied : copy().chat.runErrorCopyDetails}</StableText></Button>
      </>
    ) : undefined;
    const hasCompactionRecoveryDivider = () => {
      const operation = latestCompactionRecovery(targetThread());
      return operation && targetThread()?.timeline_decorations?.some(item => item.compaction.operation_id === operation.operation_id);
    };
    const retryAction = () => <Show when={!hasCompactionRecoveryDivider()
      && (targetThread()?.current_execution?.turn_kind !== 'context_compaction' || isCompactionRecovery(targetThread()))}>
      <FlowerFailureRetry loading={retryPending()} disabled={retryBlocked()}
        onClick={() => void retryContinuation()}>{isCompactionRecovery(targetThread())
          ? compactionRecoveryPending(targetThread()) ? copy().chat.compactionDivider.retrying : copy().chat.compactionDivider.retry
          : copy().chat.retryReply}</FlowerFailureRetry>
    </Show>;
    const configureProvider = (close?: () => void) => <Button size="sm" variant="ghost" disabled={configureBlocked()} onClick={() => { close?.(); void configureThreadProvider(targetThread()); }}>{code === 'chatgpt_authorization_required' ? copy().settings.dialog.chatGPT.signInAgain : copy().settings.dialog.catalog.searchConfigure}</Button>;
    const historyStage = historyFailureStage(error);
    const serviceFailure = !historyStage && ['provider_server_error', 'provider_unreachable', 'chatgpt_temporarily_unavailable'].includes(code);
    const configInDetails = serviceFailure || code === 'provider_stream_interrupted' || code === 'provider_request_failed';
    const recovery = () => code === 'floret_effect_outcome_unknown' ? (
      <>
        <Button size="sm" variant="ghost" disabled={inspectBlocked()} onClick={() => void inspectAndContinue()}>{copy().chat.inspectAndContinue}</Button>
      </>
    ) : correctionFailure ? (
      <>
        {retryAction()}
        <Button size="sm" variant="ghost" disabled={configureBlocked()} onClick={() => void configureThreadProvider(targetThread())}>{copy().chat.runErrorActions.configureCurrentModel}</Button>
      </>
    ) : providerFailure ? (
      <>
        <Show when={!historyStage && !configInDetails}>{configureProvider()}</Show>
        <Show when={code !== 'provider_request_too_large' || capacitySettingsChanged()}>{retryAction()}</Show>
        <Show when={code === 'chatgpt_usage_unavailable'}><a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">{copy().settings.dialog.chatGPT.manageUsage}</a></Show>
      </>
    ) : code === 'model_context_unavailable' || retryableRuntimeFailure ? (
      retryAction()
    ) : contextFailure ? (
      <>
        <Button size="sm" variant="ghost" onClick={openSettings}>{copy().chat.runErrorActions.openSettings}</Button>
        {retryAction()}
      </>
    ) : continuationFailure()
      ? retryAction()
      : actionable
      ? (
        <Button size="sm" variant="ghost" onClick={openSettings}>
          {runErrorActionLabel(code)}
        </Button>
      )
      : undefined;
    const label = () => continuationFailure() ? copy().chat.runContinuationErrorTitle
      : stoppedUnknown() ? copy().chat.stopOutcomeUnknownTitle
      : code === 'floret_effect_outcome_unknown' ? copy().chat.toolActivity.effectUncertain
      : contextFailure ? copy().chat.runContextErrorTitle
      : serviceFailure ? copy().chat.modelServiceUnavailable
      : !historyStage && code === 'provider_stream_interrupted' ? copy().chat.turnProcess.interrupted
      : copy().chat.runErrorTitle;
    const message = createMemo(() => stoppedUnknown() ? copy().chat.stopOutcomeUnknownDescription : presentRunError(error));
    const execution = () => code === 'floret_effect_outcome_unknown' && props.adapter.loadTurnError && targetThread()?.current_execution;
    return <FlowerReplyOutcome current class={`flower-error-card flower-run-error${continuationFailure() ? ' flower-continuation-error' : ''}`}
      label={label()} detailsLabel={execution() ? copy().chat.viewExecutionResult : copy().chat.runErrorDetails} closeLabel={copy().computer.close} action={<>{recovery()}
        <Show when={targetThread()?.parent_thread_id && replyRetryPending(targetThread()?.thread_id)}>{retryProgressLabel()}</Show></>}
      children={message() || hasDiagnostics || execution() || configInDetails && !historyStage ? close => <>
        <div class="flower-error-message">{message()}</div>
        {diagnostics()}
        <Show when={execution()}>{value => retainedRunError(targetThread()!.thread_id, value().turn_id, value().run_id)}</Show>
        <Show when={configInDetails && !historyStage}>{configureProvider(close)}</Show>
      </> : undefined} />;
  };

  const chatCopyValue = (
    key: 'inputRequestTitle'
      | 'readOnlyComposerLabel'
      | 'inputRequestSubmit'
      | 'inputRequestRetry'
      | 'inputRequestAnswerRequired'
      | 'inputRequestAnswerHidden'
      | 'inputRequestPrevious'
      | 'inputRequestNext'
      | 'inputRequestComposerPlaceholder'
      | 'inputRequestChoicePlaceholder'
      | 'inputRequestOther'
      | 'inputRequestAnswered',
    fallback: string,
  ): string => trimString(copy().chat[key]) || trimString(DEFAULT_FLOWER_SURFACE_COPY.chat[key]) || fallback;

  const selectedRunProgress = createMemo<FlowerLiveProgress | null>((previous) => retainEqualValue(
    previous, !livePresentationConfirmed() || selectedThreadTerminalSyncing() ? null : flowerRunProgress(selectedThread()),
  ));
  const selectedContextUsage = createMemo<FlowerContextUsage | null>((previous) => {
    const thread = selectedThread();
    const usage = thread?.context_usage ?? null;
    if (!thread || !usage) return null;
    if (!usage.confirmed && !usage.estimate) return null;
    return retainEqualValue(previous, usage);
  });
  const selectedThreadHasLiveProgress = createMemo(() => selectedRunProgress() != null);
  createEffect(() => {
    const retrying = selectedRunProgress()?.retry != null
      || (subagentDetailOpen() && subagentDetailThread()?.run_progress?.retry != null)
      || [...threadCache().views.values()].some(view => view.thread.status === 'running' && view.thread.run_progress?.retry != null);
    if (!retrying) return;
    setRetryNow(Date.now());
    const timer = window.setInterval(() => setRetryNow(Date.now()), 250);
    onCleanup(() => window.clearInterval(timer));
  });

  const showScrollToLatestButton = createMemo(() => (
    (selectedThreadHasContent() || selectedThreadHasLiveProgress())
    && !selectedThreadTailPreparing()
    && transcriptScroll.showLatest()
  ));
  createEffect(() => {
    selectedThreadID();
    selectedThreadHasContent();
    parentEventReading.events();
    parentEventReading.initialReady();
    selectedThreadHasLiveProgress();
    transcriptLayoutRevision();
    if (selectedThreadTailPreparing()) {
      historyBodyRevision();
      threadLoadError();
      documentVisible();
    }
    measureTranscriptNearBottomAfterLayout();
  });
  function liveProgressLabel(kind: FlowerLiveProgressKind, retry?: FlowerLiveProgress['retry']): string {
    return flowerLiveProgressLabel(copy(), retry ? retryNow() : 0, kind, retry);
  }
  const messageCopyText = (message: FlowerChatMessage, blocks: readonly FlowerRenderableMessageBlock[]): string => {
    if (message.role === 'user' && message.content && !blocks.some(block => block.type === 'input_response')) return message.content;
    const blockText = blocks
      .flatMap((block) => (
        block.type === 'content' && block.block_type !== 'thinking'
          ? [message.role === 'user' ? block.content : trimString(block.content)]
          : block.type === 'input_response'
            ? [inputResponseVisibleText(block.block, chatCopyValue('inputRequestAnswerHidden', 'Answer hidden'))]
          : []
      ))
      .filter(Boolean)
      .join('\n\n');
    const text = blockText || message.content;
    return message.role === 'assistant' ? trimString(flowerMessageTextForCopy(text)) : text;
  };

  const messageCopyActionKey = (message: FlowerChatMessage): string => `message:${message.id}:copy`;

  const readActionMessage = async (owner: ReadingMessageOwner, signal: AbortSignal, includeSources: boolean) => {
    const { parent, node, threadID, document, transport } = owner;
    const item = node.item;
    if (!item || !props.adapter.loadHistoryBody) throw new Error('Reading source is unavailable.');
    const generation = document.generation();
    const text = await document.textForAction(parent, node, props.adapter.loadHistoryBody, signal);
    const details = includeSources && item.deferred?.sources ? await transport.details(threadID, {
      parent, item_id: node.key.id, revision: node.revision, generation, sha256: item.deferred.sha256,
    }, signal) : undefined;
    signal.throwIfAborted();
    if (owner.node.revision !== node.revision || owner.document !== document || document.generation() !== generation) throw new Error('Reading source changed.');
    const result = readingMessage(threadID, { ...node, item: { ...item, ...details, text, body: undefined } });
    if (!result) throw new Error('Reading message is unavailable.');
    return result;
  };


  const copyMessageText = async (message: FlowerChatMessage, text: string) => {
    const value = text;
    if (!value) return;
    const key = messageCopyActionKey(message);
    try {
      await writeTextToClipboard(value);
      if (copiedMessageResetTimer !== undefined) {
        window.clearTimeout(copiedMessageResetTimer);
      }
      setCopiedMessageAction(key);
      copiedMessageResetTimer = window.setTimeout(() => {
        if (copiedMessageAction() === key) {
          setCopiedMessageAction('');
        }
        copiedMessageResetTimer = undefined;
      }, MESSAGE_COPY_RESET_MS);
    } catch (error) {
      notifyThreadActionError(getErrorMessage(error));
    }
  };

  const MessageCopyButton: Component<{
    message: FlowerChatMessage;
    text: string;
    pending?: boolean;
    placement: 'assistant' | 'user';
  }> = (buttonProps) => {
    const value = () => buttonProps.text;
    const owner = useReadingMessageOwner();
    const [loading, setLoading] = createSignal(false);
    const lifetime = new AbortController();
    onCleanup(() => lifetime.abort());
    const copied = () => copiedMessageAction() === messageCopyActionKey(buttonProps.message);
    const label = () => copied() ? copy().chat.messageCopied : buttonProps.placement === 'user' ? copy().chat.copyOriginal : copy().chat.copyMessage;
    return (
      <Show when={buttonProps.pending || Boolean(value())}>
        <button
          type="button"
          class={cn('flower-message-action', 'flower-message-copy-button', `flower-message-copy-button-${buttonProps.placement}`)}
          data-copied={copied() ? 'true' : 'false'}
          disabled={loading() || buttonProps.pending && !owner?.node.item?.body}
          aria-busy={loading()}
          aria-label={label()}
          title={label()}
          onClick={async (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (loading()) return;
            setLoading(true);
            try {
              const full = owner?.node.item?.body ? await readActionMessage(owner, lifetime.signal, false) : undefined;
              lifetime.signal.throwIfAborted();
              await copyMessageText(buttonProps.message, full ? messageCopyText(full.message, full.blocks) : value());
            } catch (error) { if (!lifetime.signal.aborted) notifyThreadActionError(getErrorMessage(error)); }
            finally { if (!lifetime.signal.aborted) setLoading(false); }
          }}
        >
          <Copy class="flower-message-copy-icon flower-message-copy-icon-idle h-3.5 w-3.5" />
          <Check class="flower-message-copy-icon flower-message-copy-icon-copied h-3.5 w-3.5" />
        </button>
      </Show>
    );
  };

  const questionMode = (question: FlowerInputRequestQuestion): NonNullable<FlowerInputRequestQuestion['response_mode']> => {
    return question.response_mode;
  };

  const questionAllowsText = (question: FlowerInputRequestQuestion): boolean => {
    const mode = questionMode(question);
    return mode === 'write' || mode === 'select_or_write';
  };

  const questionDraft = (questionID: string): FlowerInputDraft => currentComposerSessionDraft().inputDrafts[questionID] ?? {};

  const setQuestionDraft = (questionID: string, next: FlowerInputDraft) => {
    updateCurrentComposerSessionDraft((draft) => {
      const current = draft.inputDrafts[questionID] ?? {};
      const nextDraft = {
        ...(next.answer_kind ? { answer_kind: next.answer_kind } : {}),
        ...(trimString(next.choice_id) ? { choice_id: trimString(next.choice_id) } : {}),
        ...(next.text !== undefined ? { text: next.text } : {}),
      };
      const nextInputDrafts = {
        ...draft.inputDrafts,
        [questionID]: nextDraft,
      };
      if (sameFlowerInputDrafts({ [questionID]: current }, { [questionID]: nextDraft })) {
        return draft;
      }
      return { ...draft, inputDrafts: nextInputDrafts };
    });
  };

  const selectInputChoice = (question: FlowerInputRequestQuestion, choice: FlowerInputRequestChoice) => {
    setQuestionDraft(question.id, {
      answer_kind: 'choice',
      choice_id: choice.choice_id,
      text: questionDraft(question.id).text,
    });
  };

  const selectInputCustomAnswer = (question: FlowerInputRequestQuestion) => {
    if (!questionAllowsText(question)) return;
    setQuestionDraft(question.id, {
      answer_kind: 'custom',
      text: questionDraft(question.id).text ?? '',
    });
    queueMicrotask(() => composerRef?.focus());
  };

  const updateInputText = (question: FlowerInputRequestQuestion, text: string) => {
    if (!questionAllowsText(question)) return;
    setQuestionDraft(question.id, {
      answer_kind: questionMode(question) === 'select_or_write' ? 'custom' : undefined,
      choice_id: questionDraft(question.id).choice_id,
      text,
    });
  };

  const updateComposerText = (value: string) => {
    if (goalCommand()) {
      draftSessionFor(currentComposerSessionKey()).mutate(draft => ({ ...draft, goal_command: { text: value } }));
      return;
    }
    const waitingQuestion = activeInputQuestion();
    if (selectedInputRequest() && waitingQuestion) {
      updateInputText(waitingQuestion, value);
      return;
    }
    if (value) capturePageContext();
    updateComposerSessionText(currentComposerSessionKey(), value);
  };

  const composerAttachmentItems = createMemo(() => currentAttachmentSnapshot().items);
  const composerHasAttachments = createMemo(() => composerAttachmentItems().length > 0);
  const composerHasReadyAttachments = createMemo(() => (
    composerAttachmentItems().some((item) => item.status === 'staged_ready')
  ));
  const composerHasSubmissionBlockingAttachments = createMemo(() => (
    flowerAttachmentIDs(composerAttachmentItems()) === null
  ));
  const composerAttachmentCapabilityEnabled = createMemo(() => (
    currentAttachmentSnapshot().capability?.enabled === true
    && currentAttachmentSnapshot().capability?.model_id === selectedComposerModelID()
    && typeof props.adapter.createAttachmentStagingScope === 'function'
    && typeof props.adapter.uploadAttachment === 'function'
  ));
  const composerAttachmentEditingAllowed = createMemo(() => (
    !composerTakingBackQueuedTurn()
    && (!selectedComposerApprovalDisplayAction() && !selectedInputRequest())
    && !selectedThreadDetailPending()
    && !selectedThreadReadOnly()
    && !surfaceWarmupActive()
    && !longTextPreparing()
  ));
  const composerCanQueueAttachmentIntent = createMemo(() => (
    composerAttachmentEditingAllowed()
    && composerAttachmentCapabilityEnabled()
  ));
  const composerCanAddAttachments = createMemo(() => (
    composerAttachmentEditingAllowed()
    && composerAttachmentCapabilityEnabled()
  ));
  const composerTextInspection = createMemo(() => inspectFlowerText(currentComposerSessionDraft().chatDraft));
  const composerTextOverLimit = createMemo(() => (
    (composerTextInspection()?.codePoints ?? 0) > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT && hasVisibleFlowerText(currentComposerSessionDraft().chatDraft)
  ));
  const scheduleComposerSelection = (
    start: number,
    end = start,
    expectedSessionKey = currentComposerSessionKey(),
    expectedValue?: string,
    expectedCurrentSelection?: Readonly<{ start: number; end: number }>,
    focusOwnerAtRequest = typeof document === 'undefined' ? null : deepActiveElement(document),
  ) => {
    if (composerSelectionFrame) cancelTranscriptAnimationFrame(composerSelectionFrame);
    composerSelectionFrame = requestTranscriptAnimationFrame(() => {
      composerSelectionFrame = 0;
      if (surfaceDisposed || currentComposerSessionKey() !== expectedSessionKey) return;
      if (!(composerRef instanceof HTMLTextAreaElement)) return;
      if (expectedValue !== undefined && composerRef.value !== expectedValue) return;
      if (
        expectedCurrentSelection
        && (composerRef.selectionStart !== expectedCurrentSelection.start
          || composerRef.selectionEnd !== expectedCurrentSelection.end)
      ) return;
      if (typeof document !== 'undefined') {
        const activeElement = deepActiveElement(document);
        const focusStillOwned = activeElement == null
          || activeElement === document.body
          || activeElement === focusOwnerAtRequest
          || activeElement === composerRef;
        if (!focusStillOwned) return;
      }
      composerRef.focus();
      composerRef.setSelectionRange(start, end);
    });
  };
  onCleanup(() => {
    if (!composerSelectionFrame) return;
    cancelTranscriptAnimationFrame(composerSelectionFrame);
    composerSelectionFrame = 0;
  });
  const handleComposerPaste = (event: ClipboardEvent & { currentTarget: HTMLTextAreaElement }) => {
    composerHistory.reset();
    // Goal text stays text; long-paste attachment conversion belongs to chat drafts.
    if (goalCommand()) return;
    if (composerReferenceMutationActive()) {
      event.preventDefault();
      event.currentTarget.value = composerTextValue();
      return;
    }
    if (isComposing()) return;
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length > 0) {
      if (!composerCanQueueAttachmentIntent()) return;
      event.preventDefault();
      queueComposerAttachmentIntent(currentComposerSessionKey(), { kind: 'add', files, source: 'paste' });
      return;
    }
    if (!composerCanAddAttachments()) return;
    const payload = event.clipboardData?.getData('text/plain') ?? '';
    if (!payload) return;
    const target = event.currentTarget;
    const retainedPaste = replaceFlowerTextSelection(
      target.value,
      payload,
      target.selectionStart,
      target.selectionEnd,
    );
    const decision = decideFlowerTextPaste({
      value: target.value,
      payload,
      selectionStart: target.selectionStart,
      selectionEnd: target.selectionEnd,
    });
    if (decision.kind === 'reject_ill_formed') {
      event.preventDefault();
      notifyComposerError(attachmentCopy().invalidText);
      return;
    }
    event.preventDefault();
    if (decision.kind === 'attach_payload') {
      const retainedSessionKey = currentComposerSessionKey();
      const focusOwner = typeof document === 'undefined' ? null : deepActiveElement(document);
      updateComposerText(retainedPaste.value);
      scheduleComposerSelection(
        retainedPaste.selectionStart,
        retainedPaste.selectionEnd,
        retainedSessionKey,
        retainedPaste.value,
      );
      void (async () => {
        const operation = currentComposerDraftOperation();
        if (operation.sessionKey !== retainedSessionKey || !composerDraftOperationCurrent(operation)) return;
        if (currentComposerSessionDraft().chatDraft !== retainedPaste.value) return;
        const retained = operation.session.mutate((value) => ({
          ...value,
          text: retainedPaste.value,
          ...(operation.sessionKey === pendingDraftKey() && !value.client_request_id
            ? { client_request_id: createFlowerClientRequestID() }
            : {}),
        }));
        if (retained.kind !== 'committed' || !composerDraftOperationCurrent(operation)) return;
        if (currentComposerSessionDraft().chatDraft !== retainedPaste.value) return;
        try {
          await ensureAttachmentStagingScope(operation.sessionKey);
        } catch {
          if (composerDraftOperationCurrent(operation)) notifyComposerError(attachmentCopy().unavailable);
          return;
        }
        const beforeAdd = operation.session.snapshot();
        if (
          !composerDraftOperationCurrent(operation)
          || beforeAdd.revision !== retained.snapshot.revision
          || draftSubmissionActive(beforeAdd.value)
          || beforeAdd.value.text !== retainedPaste.value
          || currentComposerSessionDraft().chatDraft !== retainedPaste.value
        ) return;
        const capability = operation.controller.snapshot().capability;
        const added = capability?.supports_long_text
          ? operation.controller.addLongText(decision.payload)
          : { kind: 'rejected' as const };
        if (added.kind !== 'accepted') {
          notifyComposerError(attachmentCopy().unavailable);
          return;
        }
        await operation.controller.waitForIdle();
        const afterUpload = operation.session.snapshot();
        if (!composerDraftOperationCurrent(operation) || draftSubmissionActive(afterUpload.value)) {
          operation.controller.cancel(added.local_id);
          return;
        }
        const item = operation.controller.snapshot().items.find((candidate) => candidate.local_id === added.local_id);
        if (item?.status !== 'staged_ready') {
          if (item?.source === 'long_text') {
            operation.controller.cancel(added.local_id);
          }
          return;
        }
        const unchanged = composerDraftOperationCurrent(operation)
          && !draftSubmissionActive(afterUpload.value)
          && currentComposerSessionDraft().chatDraft === retainedPaste.value
          && afterUpload.value.text === retainedPaste.value
          && (!(composerRef instanceof HTMLTextAreaElement) || composerRef.value === retainedPaste.value);
        if (unchanged) {
          updateComposerText(decision.value);
          scheduleComposerSelection(
            decision.selectionStart,
            decision.selectionEnd,
            retainedSessionKey,
            decision.value,
            undefined,
            focusOwner,
          );
          return;
        }
        if (composerDraftOperationActive(operation) && !draftSubmissionActive(operation.session.snapshot().value)) {
          operation.session.mutate((value) => ({
            ...value,
            attachments: value.attachments.filter((attachment) => attachment.local_id !== added.local_id),
          }));
        }
        operation.controller.cancel(added.local_id);
      })();
      return;
    }
    updateComposerText(decision.value);
    scheduleComposerSelection(decision.selectionStart, decision.selectionEnd, currentComposerSessionKey(), decision.value);
  };
  const handleComposerTextInput = (event: InputEvent & { currentTarget: HTMLTextAreaElement }) => {
    composerHistory.reset();
    if (composerTakingBackQueuedTurn() || composerReferenceMutationActive()) {
      event.currentTarget.value = composerTextValue();
      return;
    }
    requestCompanionForEditing();
    const value = event.currentTarget.value;
    if (!goalCommand() && /^\/goal\s/.test(value)) {
      updateComposerText('');
      enterGoalCommand(value.slice(6));
      // A paste may produce the same canonical value as the prior empty draft.
      // Synchronize the native edit even when the value memo does not change.
      event.currentTarget.value = composerTextValue();
      return;
    }
    if (!inspectFlowerText(value)) {
      event.currentTarget.value = composerTextValue();
      notifyComposerError(attachmentCopy().invalidText);
      return;
    }
    updateComposerText(value);
    syncComposerSelection(event.currentTarget);
    setComposerReferenceDismissedSignature('');
    pathPickerMenu.input(event);
  };
  const restoreLongTextAttachment = async (localID: string) => {
    const focusOwner = typeof document === 'undefined' ? null : deepActiveElement(document);
    try {
      const operation = currentComposerDraftOperation();
      if (!composerDraftOperationCurrent(operation)) return;
      const shared = operation.session.snapshot();
      if (draftSubmissionActive(shared.value)) return;
      const attachment = shared.value.attachments.find((item) => item.local_id === localID);
      if (!attachment || attachment.source !== 'long_text') throw new Error('attachment_restore_failed');
      const current = shared.value.text;
      const start = composerRef instanceof HTMLTextAreaElement ? composerRef.selectionStart : current.length;
      const end = composerRef instanceof HTMLTextAreaElement ? composerRef.selectionEnd : current.length;
      const text = await operation.controller.restoreLongText(localID);
      const afterRestore = operation.session.snapshot();
      if (
        !composerDraftOperationCurrent(operation)
        || afterRestore.revision !== shared.revision
        || draftSubmissionActive(afterRestore.value)
        || afterRestore.value.text !== current
        || !afterRestore.value.attachments.some((item) => item.local_id === localID && item.source === 'long_text')
      ) return;
      const restored = replaceFlowerTextSelection(current, text, start, end);
      const committed = operation.session.mutate((value) => (
        draftSubmissionActive(value)
          || value.text !== current
          || !value.attachments.some((item) => item.local_id === localID && item.source === 'long_text')
          ? value
          : {
              ...value,
              text: restored.value,
              attachments: value.attachments.filter((item) => item.local_id !== localID),
            }
      ));
      if (
        committed.kind !== 'committed'
        || committed.snapshot.revision === afterRestore.revision
        || draftSubmissionActive(committed.snapshot.value)
        || !composerDraftOperationCurrent(operation)
      ) return;
      updateComposerSessionDraft(operation.sessionKey, (draft) => ({ ...draft, chatDraft: restored.value }));
      operation.controller.remove(localID);
      scheduleComposerSelection(
        restored.selectionStart,
        restored.selectionEnd,
        operation.sessionKey,
        restored.value,
        undefined,
        focusOwner,
      );
    } catch {
      notifyComposerError(attachmentCopy().restoreFailed);
    }
  };
  const previewStagedAttachment = async (item: FlowerAttachmentItem, scope = currentAttachmentSnapshot().staging_scope) => {
    if (item.admitted?.url) { openMessageAttachmentPreview({ id: item.local_id, name: item.name, mimeType: item.mime_type, url: item.admitted.url }); return; }
    if (!item.staged && item.preview_url) {
      setAttachmentPreview({
        id: `local:${item.local_id}`,
        name: item.name,
        mimeType: item.mime_type,
        load: async (signal) => {
          const response = await fetch(item.preview_url!, { signal });
          if (!response.ok) throw new Error(copy().chat.media.unavailable);
          return response.blob();
        },
      });
      return;
    }
    if (!item.staged) return;
    if (!scope) return;
    if (props.adapter.loadStagedAttachmentPreview) {
      const attachment = item.staged;
      setAttachmentPreview({
        id: `staged:${attachment.attachment_id}`,
        name: attachment.name,
        mimeType: attachment.mime_type,
        load: (signal) => props.adapter.loadStagedAttachmentPreview!(attachment, scope, signal),
      });
      return;
    }
    if (!props.adapter.previewStagedAttachment) return;
    try {
      await props.adapter.previewStagedAttachment(item.staged, scope);
    } catch (error) {
      notifyComposerError(getErrorMessage(error));
    }
  };
  const reselectAttachment = (localID: string) => {
    attachmentPickerSessionKey = currentComposerSessionKey();
    attachmentPickerLifetime = draftCoordinator.read(attachmentPickerSessionKey).lifetime;
    attachmentReselectTarget = { sessionKey: attachmentPickerSessionKey, localID };
    attachmentPickerRef?.click();
  };

  const inputTextQuestions = createMemo(() => selectedInputRequest()?.questions.filter(questionAllowsText) ?? []);

  const activeInputQuestion = createMemo(() => {
    const questions = selectedInputRequest()?.questions ?? [];
    const activeID = trimString(currentComposerSessionDraft().activeInputQuestionID);
    return questions.find((question) => question.id === activeID) ?? questions[0] ?? null;
  });
  const inputRequestQuestionIndex = createMemo(() => {
    const questions = selectedInputRequest()?.questions ?? [];
    const activeID = activeInputQuestion()?.id;
    const index = activeID ? questions.findIndex((question) => question.id === activeID) : -1;
    return index >= 0 ? index : 0;
  });
  const setActiveInputQuestionByOffset = (offset: number) => {
    const questions = selectedInputRequest()?.questions ?? [];
    if (questions.length < 2) return;
    const nextIndex = Math.max(0, Math.min(questions.length - 1, inputRequestQuestionIndex() + offset));
    const nextQuestion = questions[nextIndex];
    if (!nextQuestion || nextQuestion.id === activeInputQuestion()?.id) return;
    updateCurrentComposerSessionDraft((draft) => ({ ...draft, activeInputQuestionID: nextQuestion.id }));
  };
  const activeInputQuestionIsSecret = createMemo(() => !goalCommand() && !!selectedInputRequest() && !!activeInputQuestion()?.is_secret);

  const composerTextValue = createMemo(() => {
    if (goalCommand()) return goalCommand()!.text;
    if (!selectedInputRequest()) {
      return currentComposerSessionDraft().chatDraft;
    }
    const question = activeInputQuestion();
    return question ? questionDraft(question.id).text ?? '' : '';
  });
  const activeInputQuestionUsesTextEditor = createMemo(() => {
    if (goalCommand()) return true;
    const question = activeInputQuestion();
    if (!question) return false;
    if (questionMode(question) === 'write') return true;
    return questionMode(question) === 'select_or_write' && questionDraft(question.id).answer_kind === 'custom';
  });
  const bottomActionFocusIdentity = () => JSON.stringify([
    selectedThreadID(), bottomActionMode(), selectedInputRequest()?.prompt_id,
    selectedInputRequest()?.tool_id, activeInputQuestion()?.id,
    selectedComposerApprovalActions().map((action) => action.action_id),
  ]);
  const composerTextareaDisabled = createMemo(() => {
    if (selectedThreadReadOnly()) return true;
    if (goalCommand()) return false;
    if (!selectedInputRequest()) return false;
    return !activeInputQuestion() || !activeInputQuestionUsesTextEditor();
  });
  const composerReferences = createMemo(() => currentComposerSessionDraft().references);
  const composerHasReferences = createMemo(() => composerReferences().length > 0);
  const composerHasExplicitReferences = createMemo(() => composerReferences().some(reference => reference.kind !== 'page_context'));
  const [composerSnapshotPreviewID, setComposerSnapshotPreviewID] = createSignal<{ sessionKey: string; localID: string }>();
  const composerSnapshotPreview = createMemo(() => {
    const target = composerSnapshotPreviewID();
    return target ? reactiveDraftSnapshotFor(target.sessionKey).value.references.find((reference): reference is Extract<FlowerComposerDraftReference, { kind: 'page_context' | 'thread' | 'snapshot' }> => reference.local_id === target.localID && (reference.kind === 'page_context' || reference.kind === 'thread' || reference.kind === 'snapshot')) : undefined;
  });
  createEffect(() => { if (composerSnapshotPreviewID() && !composerSnapshotPreview()) setComposerSnapshotPreviewID(undefined); });
  createEffect(on(selectedThreadID, () => setComposerSnapshotPreviewID(undefined), { defer: true }));

  type CompanionEntry = Readonly<{
    kind: 'pending' | 'status' | 'editor' | 'inspect';
    targetThreadID: string;
    text: string;
  }>;
  const companionEntry = createMemo<CompanionEntry>(() => {
    const targetThreadID = selectedThreadID();
    const actionLabel = props.companionActionLabel || copy().chat.placeholder;
    if (bottomActionMode() !== 'chat') {
      const question = activeInputQuestion();
      const publicQuestion = bottomActionMode() === 'input_request' && question && !question.is_secret
        && !isToolOriginComputerInput(selectedInputRequest());
      return { kind: 'pending', targetThreadID, text: publicQuestion
        ? trimString(selectedInputRequest()?.public_summary) || trimString(question.question) || actionLabel
        : actionLabel };
    }
    const editing = composerFocused() || isComposing() || Boolean(trimString(composerTextValue()))
      || composerHasAttachments() || composerHasReferences();
    if (!editing && trimString(props.companionSummary?.visualText)) {
      return { kind: 'status', targetThreadID: props.companionSummary?.targetThreadID || targetThreadID,
        text: props.companionSummary!.visualText };
    }
    return { kind: composerTextareaDisabled() || selectedThreadDetailPending() ? 'inspect' : 'editor',
      targetThreadID, text: actionLabel };
  });
  const companionActionVisible = () => companionCollapsed()
    && (companionEntry().kind === 'pending' || companionEntry().kind === 'inspect');
  const companionSummaryVisible = () => companionCollapsed() && companionEntry().kind === 'status';
  const companionTaskEntry = () => companionSummaryVisible() && Boolean(props.companionSummary?.task);
  const companionCompactThreadSwitcher = () => companionTaskEntry() && (
    companionCollapsedEmptySelection()
    || (Boolean(selectedThreadID()) && props.companionSummary?.targetThreadID === selectedThreadID()
      && !props.companionSummary?.task?.detail)
  );
  createEffect(() => {
    composerTextValue();
    currentComposerSessionKey();
    if (companionCollapsed()) composerAutosizeController?.suspend();
    else {
      composerAutosizeController?.resume();
      composerAutosizeController?.schedule();
    }
  });

  const currentQuestionFocusTarget = () => {
    const surface = composerSurfaceRef;
    const region = surface?.querySelector<HTMLElement>('.flower-input-request-surface');
    if (isToolOriginComputerInput(selectedInputRequest())) return region;
    return surface?.querySelector<HTMLElement>('textarea:not(:disabled), input:not([type="radio"]):not(:disabled)')
      ?? surface?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]:not(:disabled), input[role="radio"]:checked:not(:disabled)')
      ?? surface?.querySelector<HTMLElement>('[role="radio"]:not(:disabled)')
      ?? region;
  };
  const bottomActionEditTarget = () => {
    if (bottomActionMode() === 'input_request') return currentQuestionFocusTarget();
    if (bottomActionMode() === 'chat') return composerRef;
    return composerSurfaceRef?.querySelector<HTMLElement>('.flower-composer-approval-decision:not(:disabled)')
      ?? composerSurfaceRef?.querySelector<HTMLElement>('.flower-composer-stop-thread:not(:disabled)')
      ?? composerApprovalCardRef;
  };
  const activateCompanionEntry = (event: MouseEvent) => {
    if (!companionCollapsed() || event.defaultPrevented || event.button !== 0) return;
    const entry = companionEntry();
    const identity = bottomActionFocusIdentity();
    const token = ++companionActivationToken;
    const owner = deepActiveElement(document);
    // Cancel an earlier editing request before navigation claims focus.
    composerFocusToken += 1;
    setComposerFocusRequest(null);
    requestCompanionOpen(entry.kind === 'status' ? entry.targetThreadID : undefined);
    queueMicrotask(async () => {
      const stillOwned = () => deepActiveElement(document) === owner || deepActiveElement(document) === document.body
        || deepActiveElement(document) === surfaceRef;
      const available = () => token === companionActivationToken && surfaceEngaged() && !companionCollapsed()
        && surfaceRef?.isConnected && !surfaceRef.closest('[inert]') && stillOwned()
        && (entry.kind === 'status' || identity === bottomActionFocusIdentity());
      if (!available()) return;
      surfaceRef?.focus({ preventScroll: true });
      if (entry.kind === 'editor') {
        composerRef?.focus({ preventScroll: true });
        return;
      }
      if (event.detail !== 0 || entry.kind !== 'pending') return;
      if (bottomActionMode() === 'input_request' && !isToolOriginComputerInput(selectedInputRequest())) {
        try { await FlowerInputChoices.preload(); }
        catch { return; } // The existing lazy surface owns load-error presentation; keep reading focus.
      }
      requestTranscriptAnimationFrame(() => {
        if (!available() || identity !== bottomActionFocusIdentity()) return;
        const target = bottomActionMode() === 'input_request' ? currentQuestionFocusTarget() : composerApprovalCardRef;
        target?.focus({ preventScroll: true });
      });
    });
  };
  createEffect(on(
    () => [companionCollapsed(), surfaceEngaged(), presentation()] as const,
    ([collapsed, engaged, placement]) => {
      if (collapsed || !engaged || placement !== 'companion') companionActivationToken += 1;
    },
    { defer: true },
  ));
  const companionDescriptionID = createMemo(() => (
    props.companionRegionID ? `${props.companionRegionID}-status` : undefined
  ));
  const companionSummaryAnnounces = createMemo(() => (
    props.companionSummary?.ephemeralKind === 'completion'
    || props.companionSummary?.priorityStatus === 'failed'
    || (
      (props.companionSummary?.priorityStatus === 'running' || props.companionSummary?.priorityStatus === 'queued')
      && props.companionSummary?.progressKind !== 'tool'
      && props.companionSummary?.progressKind !== 'output'
    )
  ));

  const composerHistoryEntries = createMemo<readonly InputHistoryEntry[]>((previous) => (
    retainKeyedItems(previous, flowerInputHistoryEntries(selectedThread()?.messages ?? []), (entry) => entry.id)
  ));
  const composerHistoryEnabled = createMemo(() => (
    Boolean(selectedThreadID())
    && Boolean(selectedThread())
    && !selectedThreadDetailPending()
    && !threadLoadError()
    && bottomActionMode() === 'chat'
    && !composerTextareaDisabled()
    && composerReferenceMutationCount() === 0
    && reactiveDraftSnapshotFor(currentComposerSessionKey()).value.mode === 'ordinary'
    && surfaceEngaged() && transcriptVisible() && documentVisible()
    && !companionCollapsed() && sidePanel() === 'chat'
  ));
  const composerHistory = createInputHistoryController({
    read: () => ({
      scope: currentComposerSessionKey(),
      value: currentComposerSessionDraft().chatDraft,
      revision: reactiveDraftSnapshotFor(currentComposerSessionKey()).revision,
      entries: composerHistoryEntries(),
      enabled: composerHistoryEnabled(),
    }),
    write: (text) => {
      // Suppress completion before the shared draft publishes recalled tokens.
      batch(() => {
        setComposerHistoryBrowsing(true);
        updateComposerSessionText(currentComposerSessionKey(), text);
      });
      composerAutosizeController?.schedule();
    },
    onChange: (state, reason) => {
      setComposerHistoryBrowsing(state !== null);
      setComposerHistoryAnnouncement(reason === 'navigate'
        ? state ? copy().chat.inputHistoryPosition(state.position, state.total) : copy().chat.inputHistoryCleared
        : '');
    },
  });
  createEffect(on(
    () => [
      currentComposerSessionKey(),
      reactiveDraftSnapshotFor(currentComposerSessionKey()).revision,
      composerHistoryEntries(),
      composerHistoryEnabled(),
    ] as const,
    () => composerHistory.synchronize(),
  ));

  const resumeTarget = () => {
    const thread = selectedThread();
    const execution = thread?.current_execution;
    if (!thread || !execution?.can_resume || !props.adapter.resumeThread || thread.thread_id !== selectedThreadID()
      || !livePresentationConfirmed() || pendingThreadSelection() || threadLoadError() || selectedThreadReadOnly()
      || unconfirmedStops().has(thread.thread_id) || selectedThreadStopPending() || selectedThreadCanStop()
      || selectedInputRequest() || selectedComposerApprovalDisplayAction() || threadRecoveryBlocked(thread, true)
      || currentComposerSessionDraft().chatDraft.length || composerHasAttachments() || composerHasReferences()) return;
    return { threadID: thread.thread_id, turn_id: execution.turn_id, run_id: execution.run_id, expected_settings_revision: threadSettingsRevision(selectedThreadSettings() ?? undefined) };
  };
  type ResumeTarget = NonNullable<ReturnType<typeof resumeTarget>>;
  const [resumingThreads, setResumingThreads] = createSignal<ReadonlySet<string>>(new Set());
  const resumeSelectionReady = () => settingsReady() && readyForChat() && !pendingReasoningThreadIDs().has(selectedThreadID());
  const resumeConversation = async (target: ResumeTarget | undefined) => {
    const current = resumeTarget();
    if (!target || !current || current.threadID !== target.threadID || current.turn_id !== target.turn_id || current.run_id !== target.run_id
      || current.expected_settings_revision !== target.expected_settings_revision || !resumeSelectionReady()
      || resumingThreads().has(target.threadID) || !props.adapter.resumeThread) return;
    const { threadID, ...input } = target;
    const signal = navigationReadController.signal;
    setResumingThreads(previous => new Set(previous).add(threadID));
    try {
      await withFlowerRequestDeadline(() => props.adapter.resumeThread!(threadID, input), copy().chat.syncTimeout, signal);
    } catch (error) {
      if (!signal.aborted && selectedThreadID() === threadID) notifyThreadActionError(getErrorMessage(error));
    } finally {
      try {
        if (!signal.aborted && selectedThreadID() === threadID) await requestThreadDetail(threadID, 'user_action', true, true);
      } finally { setResumingThreads(previous => { const next = new Set(previous); next.delete(threadID); return next; }); }
    }
  };
  const composerContextPlaceholder = createMemo(() => {
    if (bottomActionMode() === 'chat' && props.embeddedConversation?.placeholder != null) return props.embeddedConversation.placeholder;
    if (goalCommand()) return copy().chat.goalEmpty;
    if (selectedThreadReadOnly()) return selectedThreadReadOnlyDisplay();
    if (surfaceWarmupActive() && !selectedInputRequest()) return copy().chat.warmupComposerPlaceholder;
    if (resumeTarget()) return copy().chat.resumePlaceholder;
    if (!selectedInputRequest() && headerIsland() && props.islandMessagePlaceholder) return props.islandMessagePlaceholder;
    if (!selectedInputRequest()) return undefined;
    const question = activeInputQuestion();
    if (!question || !questionAllowsText(question)) {
      return chatCopyValue('inputRequestChoicePlaceholder', 'Choose an option to continue.');
    }
    return trimString(question.write_placeholder)
      || chatCopyValue('inputRequestComposerPlaceholder', 'Reply to continue this conversation.');
  });
  const composerPlaceholder = createMemo(() => composerContextPlaceholder()
    ?? copy().chat.composerPlaceholder(composerQueueShortcut()));

  const composerTextareaReadOnly = createMemo(() => (
    composerTakingBackQueuedTurn() || composerReferenceMutationCount() > 0
  ));

  const handleComposerBlankClick = (event: MouseEvent & { currentTarget: HTMLDivElement }) => {
    if (event.button !== 0 || event.defaultPrevented) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('textarea, input, label, button, a, select, [role="button"], [role="option"], [contenteditable="true"], .flower-composer-context-indicator')) return;
    if (companionCollapsed()) {
      activateCompanionEntry(event);
      return;
    }
    const field = composerRef;
    if (
      !(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)
      || field.disabled
      || !field.isConnected
      || !event.currentTarget.contains(field)
    ) return;
    const alreadyFocused = deepActiveElement(document) === field;
    event.preventDefault();
    field.focus({ preventScroll: true });
    if (!alreadyFocused && field instanceof HTMLTextAreaElement) {
      const end = field.value.length;
      field.setSelectionRange(end, end);
      syncComposerSelection(field);
    }
  };

  const composerReferenceRemovalAllowed = createMemo(() => composerAttachmentEditingAllowed() && !composerTextareaDisabled() && !composerSendPreparing());
  const threadReferenceDisabledReason = createMemo(() => {
    const labels = copy().chat.threadReference;
    if (pendingThreadSelection()) return labels.frozen;
    if (selectedThreadReadOnly()) return labels.readOnly;
    const edit = referenceMessageEdit();
    if (edit) return edit.state !== 'editing' || !settingsReady() ? labels.frozen : '';
    if (selectedComposerApprovalDisplayAction()) return labels.approval;
    if (selectedInputRequest()) return labels.input;
    if (!composerReferenceRemovalAllowed() || draftSubmissionActive(currentComposerDraftOperation().session.snapshot().value)) return labels.frozen;
    return '';
  });
  const addThreadReference = (item: FlowerThreadListItem) => {
    if (threadReferenceDisabledReason()) return;
    const edit = referenceMessageEdit();
    const operation = edit ? { sessionKey: edit.sessionKey, session: draftSessionFor(edit.sessionKey) } : currentComposerDraftOperation();
    const reference: FlowerComposerDraftReference = {
      local_id: createComposerReferenceLocalID(), kind: 'thread', label: item.title || copy().chat.titleFallback,
      thread: captureThreadReference(item),
    };
    const identity = flowerDraftReferenceIdentity(reference);
    const existing = operation.session.snapshot().value.references.some(item => flowerDraftReferenceIdentity(item) === identity);
    const result = operation.session.mutate(value => ({ ...value,
      references: existing ? value.references : [...value.references, reference],
    }));
    updateComposerSessionDraft(operation.sessionKey, draft => ({ ...draft, references: result.snapshot.value.references }));
    setComposerReferenceAnnouncement(existing ? copy().chat.composerReferenceExists(reference.label) : copy().chat.composerReferenceAdded(reference.label));
    setThreadNavigationOpen(false);
    returnToChat();
    if (edit) requestAnimationFrame(() => {
      if (currentMessageEdit()?.sessionKey === edit.sessionKey && messageEditInput?.isConnected) messageEditInput.focus({ preventScroll: true });
    });
    else focusComposerAt(composerSelection().start, true);
  };
  let snapshotPreviewOpener: HTMLElement | null = null;
  const quoteUnavailable = () => Boolean(threadReferenceDisabledReason() || currentMessageEdit() || goalCommand() || bottomActionMode() !== 'chat');
  const addQuote = () => {
    const draft = quoteDraft();
    if (!draft || draft.threadID !== selectedThreadID() || quoteUnavailable() || !draft.comment.trim()) return;
    const label = copy().threadList.quotedText;
    const reference: FlowerComposerDraftReference = { local_id: draft.localID ?? createComposerReferenceLocalID(), kind: 'snapshot', label,
      quoteComment: draft.comment, snapshot: { kind: 'text', label, text: draft.text } };
    const result = draftSessionFor(draft.threadID).mutate(current => ({ ...current, references: draft.localID
      ? current.references.map(item => item.local_id === draft.localID ? reference : item)
      : [...current.references, reference] }));
    updateComposerSessionDraft(draft.threadID, current => ({ ...current, references: result.snapshot.value.references }));
    setQuoteDraft(undefined);
    setComposerReferenceAnnouncement(copy().chat.composerReferenceAdded(label));
    requestAnimationFrame(() => { if (selectedThreadID() === draft.threadID) focusComposerIfConnected(); });
  };
  const [referenceOpenBusy, setReferenceOpenBusy] = createSignal(false);
  const [referenceOpenError, setReferenceOpenError] = createSignal('');
  let referencePreviewGeneration = 0;
  let referenceReadController: AbortController | undefined;
  const captureSnapshotPreviewFocus = () => {
    referenceReadController?.abort();
    referenceReadController = undefined;
    referencePreviewGeneration++;
    snapshotPreviewOpener = deepActiveElement(document) as HTMLElement | null;
    setReferenceOpenError(''); setReferenceOpenBusy(false);
  };
  const closeSnapshotPreview = () => {
    referenceReadController?.abort();
    referenceReadController = undefined;
    referencePreviewGeneration++;
    const restore = snapshotPreviewOpener;
    setComposerSnapshotPreviewID(undefined); setContextSnapshotPreview(null);
    setReferenceOpenBusy(false); setReferenceOpenError('');
    queueMicrotask(() => { if (restore?.isConnected) restore.focus({ preventScroll: true }); });
  };
  const threadSnapshotBody = (thread: ThreadReferenceSnapshot): string => {
    const labels = copy().chat.threadReference;
    const statuses = copy().threadList.statuses;
    const date = (ms: number) => new Date(ms).toLocaleString();
    return [
      `${labels.title}: ${thread.title || copy().chat.titleFallback}`,
      `${copy().threadList.threadIDLabel}: ${thread.thread_id}`,
      `${labels.status}: ${Object.hasOwn(statuses, thread.status) ? statuses[thread.status as keyof typeof statuses] : thread.status}`,
      `${copy().threadList.workingDirectoryLabel}: ${thread.working_dir}`,
      `${labels.created}: ${date(thread.created_at_ms)}`, `${labels.updated}: ${date(thread.updated_at_ms)}`,
      `${labels.captured}: ${date(thread.captured_at_ms)}`, `${labels.runtime}: ${thread.runtime_id}`,
    ].join('\n');
  };
  const referencedThreadUnavailable = (thread: ThreadReferenceSnapshot): string => (
    thread.runtime_id !== props.adapter.runtime.runtime_id ? copy().chat.threadReference.wrongRuntime
      : retiredThreadIDs.has(thread.thread_id) ? copy().chat.threadReference.unavailable : ''
  );
  const openReferencedThread = async (thread: ThreadReferenceSnapshot) => {
    if (referenceOpenBusy() || referencedThreadUnavailable(thread)) return;
    const generation = referencePreviewGeneration, selectedID = selectedThreadID();
    const epoch = liveTransport.connectionEpoch();
    referenceReadController?.abort();
    const controller = new AbortController();
    referenceReadController = controller;
    setReferenceOpenBusy(true); setReferenceOpenError('');
    try {
      const detail = await requestThreadDetail(thread.thread_id, 'user_action', true, true, controller.signal);
      if (surfaceDisposed || generation !== referencePreviewGeneration || selectedID !== selectedThreadID() || epoch !== liveTransport.connectionEpoch()) return;
      if (!detail || detail.thread_id !== thread.thread_id || retiredThreadIDs.has(thread.thread_id)) throw new Error('Referenced conversation unavailable');
      closeSnapshotPreview();
      await loadAndSelectThread(thread.thread_id);
    } catch {
      if (generation === referencePreviewGeneration && !surfaceDisposed) setReferenceOpenError(copy().chat.threadReference.unavailable);
    } finally {
      if (generation === referencePreviewGeneration && !surfaceDisposed) setReferenceOpenBusy(false);
    }
  };
  const composerReferenceEditingAllowed = createMemo(() => (
    !goalCommand() && composerReferenceRemovalAllowed()
    && Boolean(displayedWorkingDirectory())
    && composerReferenceIndex !== null
  ));
  const [directoryReferenceRequest, setDirectoryReferenceRequest] = createSignal<{
    operation: ComposerDraftOperation;
    filesystemScope: string;
  }>();
  const canPickDirectoryReference = createMemo(() => (
    Boolean(props.embeddedConversation?.directoryReferencePicker)
    && workingDirectoryPickerAvailable()
    && composerReferenceRemovalAllowed()
    && !goalCommand() && !pendingThreadSelection()
    && composerReferenceMutationCount() === 0
  ));
  createEffect(() => {
    const request = directoryReferenceRequest();
    if (request && (!canPickDirectoryReference() || props.engaged === false
      || !composerDraftOperationCurrent(request.operation) || request.filesystemScope !== filesystemScopeKey())) {
      setDirectoryReferenceRequest(undefined);
    }
  });
  const addDirectoryReference = (selectedPath: string) => {
    const request = directoryReferenceRequest();
    const path = normalizeAbsolutePath(selectedPath);
    if (!request || !path || !canPickDirectoryReference()
      || !composerDraftOperationCurrent(request.operation) || request.filesystemScope !== filesystemScopeKey()
      || draftSubmissionActive(request.operation.session.snapshot().value)) return;
    const reference: FlowerComposerDraftReference = {
      local_id: createComposerReferenceLocalID(), kind: 'directory', path,
      label: basenameFromAbsolutePath(path, path),
    };
    const identity = flowerDraftReferenceIdentity(reference);
    const existing = request.operation.session.snapshot().value.references.some(item => flowerDraftReferenceIdentity(item) === identity);
    const result = request.operation.session.mutate(value => ({ ...value,
      references: existing ? value.references : [...value.references, reference],
    }));
    updateComposerSessionDraft(request.operation.sessionKey, draft => ({ ...draft, references: result.snapshot.value.references }));
    setComposerReferenceAnnouncement(existing ? copy().chat.composerReferenceExists(path) : copy().chat.composerReferenceAdded(path));
    setDirectoryReferenceRequest(undefined);
    focusComposerAt(composerSelection().start);
  };
  const composerReferenceToken = createMemo<FlowerComposerReferenceToken | undefined>(() => {
    if (props.embeddedConversation?.pathReferencePicker || !composerReferenceEditingAllowed() || isComposing() || composerHistoryBrowsing()) return undefined;
    const selection = composerSelection();
    return findFlowerComposerReferenceToken({
      text: currentComposerSessionDraft().chatDraft,
      selectionStart: selection.start,
      selectionEnd: selection.end,
      isComposing: isComposing(),
    });
  });
  const composerReferenceTokenSignature = createMemo(() => {
    const token = composerReferenceToken();
    if (!token) return '';
    return [
      currentComposerSessionKey(),
      displayedWorkingDirectory(),
      token.range.start,
      token.range.end,
      token.query,
    ].join('\0');
  });
  createEffect(() => {
    if (bottomActionMode() === 'chat') return;
    setWorkingDirectoryPickerOpen(false);
    closePermissionMenu(false);
    closeModelMenu(false);
    closeComposerMore(false);
    setComposerReferenceDismissedSignature(composerReferenceTokenSignature());
    setComposerReferenceActiveKey('');
    composerReferenceIndex?.softAbort();
  });
  const composerReferenceCandidateKey = (candidate: FlowerComposerReferenceCandidate): string => (
    `${candidate.kind}\0${normalizeFlowerComposerReferencePath(candidate.path)}`
  );
  const composerReferenceCandidates = createMemo(() => {
    const state = composerReferenceSearchState();
    return state.status === 'idle' ? [] : state.candidates;
  });
  const composerReferenceMenuVisible = createMemo(() => {
    const signature = composerReferenceTokenSignature();
    const state = composerReferenceSearchState();
    const hasStableContent = state.status === 'ready'
      || state.status === 'empty'
      || state.status === 'error'
      || (state.status !== 'idle' && state.candidates.length > 0)
      || composerReferenceLoadingVisible();
    return Boolean(
      composerFocused()
      && signature
      && signature !== composerReferenceDismissedSignature()
      && state.status !== 'idle'
      && hasStableContent
      && composerReferenceMutationCount() === 0
      && (!selectedInputRequest() && !selectedComposerApprovalDisplayAction()),
    );
  });
  const composerReferenceActiveCandidate = createMemo(() => {
    const candidates = composerReferenceCandidates();
    const activeKey = composerReferenceActiveKey();
    return candidates.find((candidate) => composerReferenceCandidateKey(candidate) === activeKey) ?? candidates[0];
  });
  const syncComposerSelection = (target: HTMLTextAreaElement | HTMLInputElement) => {
    pathPickerMenu.selection(target);
    setComposerSelection({
      start: Math.max(0, target.selectionStart ?? 0),
      end: Math.max(0, target.selectionEnd ?? 0),
    });
  };
  const focusComposerAt = (cursor: number, preserveExternalFocus = false) => {
    requestAnimationFrame(() => {
      const target = composerRef;
      if (!(target instanceof HTMLTextAreaElement) || target.disabled) return;
      if (
        preserveExternalFocus
        && deepActiveElement(document) !== target
        && deepActiveElement(document) !== document.body
      ) return;
      target.focus({ preventScroll: true });
      target.setSelectionRange(cursor, cursor);
      setComposerSelection({ start: cursor, end: cursor });
    });
  };
  let composerReferenceLoadingTimer: number | undefined;
  const createComposerReferenceLocalID = (): string => {
    return `flower_ref_${secureRandomUUID()}`;
  };
  const beginComposerReferenceMutation = (): boolean => {
    if (composerReferenceMutationActive()) return false;
    setComposerReferenceMutationCount(1);
    return true;
  };
  const finishComposerReferenceMutation = () => {
    setComposerReferenceMutationCount((count) => Math.max(0, count - 1));
  };
  const commitComposerReference = async (candidate: Pick<FlowerComposerReferenceCandidate, 'kind' | 'path' | 'label'>, pickedCursor?: number) => {
    if (!beginComposerReferenceMutation()) return;
    try {
      capturePageContext();
      const localDraft = currentComposerSessionDraft();
      const selection = composerRef instanceof HTMLTextAreaElement
        ? { start: composerRef.selectionStart, end: composerRef.selectionEnd }
        : composerSelection();
      const token = pickedCursor === undefined ? findFlowerComposerReferenceToken({
        text: localDraft.chatDraft,
        selectionStart: selection.start,
        selectionEnd: selection.end,
      }) : undefined;
      const text = localDraft.chatDraft;
      const replacement = token ? replaceFlowerComposerReferenceToken(text, token.range)
        : pickedCursor !== undefined && text[pickedCursor - 1] === '@'
          ? { text: text.slice(0, pickedCursor - 1) + text.slice(pickedCursor), cursor: pickedCursor - 1 } : undefined;
      if (!replacement) return;
      const operation = currentComposerDraftOperation();
      if (!composerDraftOperationCurrent(operation)) return;
      if (draftSubmissionActive(operation.session.snapshot().value)) return;
      if (currentComposerSessionDraft().chatDraft !== localDraft.chatDraft) return;
      const normalizedPath = normalizeFlowerComposerReferencePath(candidate.path);
      const kind = candidate.kind;
      const identity = `${kind}\0${normalizedPath}`;
      const newReference: FlowerComposerDraftReference = {
        local_id: createComposerReferenceLocalID(),
        kind,
        path: normalizedPath,
        label: basenameFromAbsolutePath(normalizedPath, candidate.label),
      };
      const before = operation.session.snapshot();
      if (before.value.text !== localDraft.chatDraft) return;
      const existing = before.value.references.some((reference) => (
        flowerDraftReferenceIdentity(reference) === identity
      ));
      const result = operation.session.mutate((value) => {
        if (value.text !== localDraft.chatDraft) return value;
        const alreadyExists = value.references.some((reference) => (
          flowerDraftReferenceIdentity(reference) === identity
        ));
        return {
          ...value,
          text: replacement.text,
          references: alreadyExists ? value.references : [...value.references, newReference],
        };
      });
      if (!composerDraftOperationCurrent(operation)) return;
      if (result.snapshot.value.text !== replacement.text) return;
      updateComposerSessionDraft(operation.sessionKey, (draft) => ({
        ...draft,
        chatDraft: result.snapshot.value.text,
        references: result.snapshot.value.references,
      }));
      setComposerReferenceAnnouncement(existing
        ? copy().chat.composerReferenceExists(normalizedPath)
        : copy().chat.composerReferenceAdded(normalizedPath));
      setComposerReferenceDismissedSignature('');
      composerReferenceIndex?.softAbort();
      if (pickedCursor !== undefined) queueMicrotask(() => {
        if (!composerDraftOperationCurrent(operation) || !(composerRef instanceof HTMLTextAreaElement) || composerRef.value !== replacement.text) return;
        composerRef.setSelectionRange(replacement.cursor, replacement.cursor);
        syncComposerSelection(composerRef);
      });
      focusComposerAt(replacement.cursor, true);
    } finally {
      finishComposerReferenceMutation();
    }
  };
  const pathPickerMenu = createFlowerPathPickerMenu({
    picker: () => props.embeddedConversation?.pathReferencePicker,
    scope: () => {
      if (!props.embeddedConversation?.pathReferencePicker || !surfaceEngaged() || pendingThreadSelection() || !composerReferenceRemovalAllowed()
        || isComposing() || goalCommand() || bottomActionMode() !== 'chat' || composerReferenceMutationCount()) return undefined;
      const key = currentComposerSessionKey(), draft = reactiveDraftSnapshotFor(key);
      if (draftSubmissionActive(draft.value)) return undefined;
      return [props.embeddedConversation.scope, filesystemScopeKey(), key, draft.text_revision].join('\0');
    },
    label: () => copy().chat.composerReferencesLabel, root: composerReferenceRoot,
    accept: (kind, path, cursor) => { void commitComposerReference({ kind, path, label: basenameFromAbsolutePath(path, path) }, cursor); },
  });
  const completeComposerReference = (candidate: FlowerComposerReferenceCandidate) => {
    const target = composerRef;
    if (!(target instanceof HTMLTextAreaElement) || composerReferenceMutationActive()) return;
    const draft = currentComposerSessionDraft().chatDraft;
    const token = findFlowerComposerReferenceToken({
      text: draft,
      selectionStart: target.selectionStart,
      selectionEnd: target.selectionEnd,
    });
    if (!token) return;
    const root = normalizeFlowerComposerReferencePath(composerReferenceRoot());
    const path = normalizeFlowerComposerReferencePath(candidate.path);
    const rootPrefix = root === '/' ? '/' : `${root}/`;
    const relative = path.startsWith(rootPrefix) ? path.slice(rootPrefix.length) : candidate.label;
    const completedToken = `@${relative}${candidate.kind === 'directory' ? '/' : ''}`;
    const nextText = `${draft.slice(0, token.range.start)}${completedToken}${draft.slice(token.range.end)}`;
    const cursor = token.range.start + completedToken.length;
    updateComposerText(nextText);
    setComposerReferenceDismissedSignature('');
    setComposerReferenceActiveKey('');
    scheduleComposerSelection(cursor, cursor, currentComposerSessionKey(), nextText);
  };
  const removeComposerReference = async (reference: FlowerComposerDraftReference, index: number) => {
    if (!composerReferenceRemovalAllowed() || !beginComposerReferenceMutation()) return;
    const focusOwner = deepActiveElement(document);
    const removeButton = composerReferenceRemoveButtons.get(reference.local_id);
    const restoreComposerFocus = (
      focusOwner === composerRef
      || focusOwner === removeButton
      || focusOwner === document.body
    );
    try {
      const operation = currentComposerDraftOperation();
      if (!composerDraftOperationCurrent(operation)) return;
      if (draftSubmissionActive(operation.session.snapshot().value)) return;
      const result = operation.session.mutate((value) => ({
        ...value,
        references: value.references.filter((item) => item.local_id !== reference.local_id),
      }));
      if (!composerDraftOperationCurrent(operation)) return;
      updateComposerSessionDraft(operation.sessionKey, (draft) => ({
        ...draft,
        references: result.snapshot.value.references,
      }));
      requestAnimationFrame(() => {
        if (!restoreComposerFocus) return;
        const activeElement = deepActiveElement(document);
        if (
          activeElement !== focusOwner
          && activeElement !== removeButton
          && activeElement !== document.body
        ) return;
        const next = result.snapshot.value.references[index] ?? result.snapshot.value.references[index - 1];
        const button = next ? composerReferenceRemoveButtons.get(next.local_id) : undefined;
        if (button) button.focus({ preventScroll: true });
        else focusComposerAt(composerSelection().start, true);
      });
    } finally {
      finishComposerReferenceMutation();
    }
  };

  createEffect(() => {
    const token = composerReferenceToken();
    const signature = composerReferenceTokenSignature();
    const rootPath = composerReferenceRoot();
    if (!composerReferenceIndex || !token || !signature || signature === composerReferenceDismissedSignature() || !rootPath) {
      composerReferenceIndex?.softAbort();
      return;
    }
    void composerReferenceIndex.search({
      cacheKey: props.adapter.runtime.runtime_id,
      rootPath,
      query: token.query,
    });
  });
  createEffect(() => {
    const state = composerReferenceSearchState();
    if (composerReferenceLoadingTimer !== undefined) {
      window.clearTimeout(composerReferenceLoadingTimer);
      composerReferenceLoadingTimer = undefined;
    }
    if (state.status !== 'loading' || state.candidates.length > 0) {
      setComposerReferenceLoadingVisible(false);
      return;
    }
    composerReferenceLoadingTimer = window.setTimeout(() => {
      composerReferenceLoadingTimer = undefined;
      if (composerReferenceSearchState().generation === state.generation) {
        setComposerReferenceLoadingVisible(true);
      }
    }, 140);
  });
  onCleanup(() => {
    if (composerReferenceLoadingTimer !== undefined) window.clearTimeout(composerReferenceLoadingTimer);
  });
  createEffect(() => {
    const candidates = composerReferenceCandidates();
    const activeKey = composerReferenceActiveKey();
    if (candidates.some((candidate) => composerReferenceCandidateKey(candidate) === activeKey)) return;
    setComposerReferenceActiveKey(candidates[0] ? composerReferenceCandidateKey(candidates[0]) : '');
  });
  const composerReferenceActiveOptionID = createMemo(() => {
    const active = composerReferenceActiveCandidate();
    const index = active ? composerReferenceCandidates().findIndex((candidate) => (
      composerReferenceCandidateKey(candidate) === composerReferenceCandidateKey(active)
    )) : -1;
    return index >= 0 ? `${FLOWER_COMPOSER_REFERENCE_OPTION_PREFIX}${index}` : undefined;
  });
  const updateComposerReferenceMenuPosition = () => {
    if (composerReferenceMenuPositionFrame) return;
    composerReferenceMenuPositionFrame = requestAnimationFrame(() => {
      composerReferenceMenuPositionFrame = 0;
      const anchor = composerRef?.closest<HTMLElement>('.flower-composer');
      const rect = anchor?.getBoundingClientRect();
      if (!rect) return;
      const measuredHeight = composerReferenceMenuRef?.parentElement?.getBoundingClientRect().height;
      const height = measuredHeight && measuredHeight > 0
        ? measuredHeight
        : composerReferenceMenuHeight();
      const visualViewport = window.visualViewport;
      const viewportTop = visualViewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (visualViewport?.height ?? window.innerHeight);
      const aboveY = rect.top - height - FLOWER_COMPOSER_REFERENCE_MENU_GAP;
      const belowY = rect.bottom + FLOWER_COMPOSER_REFERENCE_MENU_GAP;
      const fitsAbove = aboveY >= viewportTop + FLOWER_COMPOSER_REFERENCE_VIEWPORT_MARGIN;
      const fitsBelow = belowY + height <= viewportBottom - FLOWER_COMPOSER_REFERENCE_VIEWPORT_MARGIN;
      const y = fitsAbove || !fitsBelow
        ? Math.max(viewportTop + FLOWER_COMPOSER_REFERENCE_VIEWPORT_MARGIN, aboveY)
        : belowY;
      const width = Math.max(240, Math.min(480, rect.width));
      setComposerReferenceMenuWidth(width);
      if (measuredHeight && measuredHeight > 0) setComposerReferenceMenuHeight(measuredHeight);
      setComposerReferenceMenuPosition({ x: rect.left, y });
    });
  };
  const retryComposerReferenceSearch = () => {
    const token = composerReferenceToken();
    const rootPath = composerReferenceRoot();
    if (!composerReferenceIndex || !token || !rootPath) return;
    composerReferenceIndex.invalidate(props.adapter.runtime.runtime_id);
    void composerReferenceIndex.search({
      cacheKey: props.adapter.runtime.runtime_id,
      rootPath,
      query: token.query,
    });
  };
  createEffect(() => {
    if (!composerReferenceMenuVisible()) return;
    const searchState = composerReferenceSearchState();
    const candidateCount = composerReferenceCandidates().length;
    if (searchState.status === 'idle' && candidateCount === 0) return;
    updateComposerReferenceMenuPosition();
    const target = composerRef?.closest<HTMLElement>('.flower-composer');
    const observer = typeof ResizeObserver === 'function' && target
      ? new ResizeObserver(updateComposerReferenceMenuPosition)
      : null;
    if (target) observer?.observe(target);
    if (composerReferenceMenuRef) observer?.observe(composerReferenceMenuRef);
    const menuObserverFrame = requestAnimationFrame(() => {
      if (composerReferenceMenuRef) observer?.observe(composerReferenceMenuRef);
      updateComposerReferenceMenuPosition();
    });
    let settleFrame = 0;
    const firstSettleFrame = requestAnimationFrame(() => {
      settleFrame = requestAnimationFrame(updateComposerReferenceMenuPosition);
    });
    const visualViewport = window.visualViewport;
    window.addEventListener('resize', updateComposerReferenceMenuPosition);
    window.addEventListener('scroll', updateComposerReferenceMenuPosition, true);
    visualViewport?.addEventListener('resize', updateComposerReferenceMenuPosition);
    visualViewport?.addEventListener('scroll', updateComposerReferenceMenuPosition);
    onCleanup(() => {
      cancelAnimationFrame(menuObserverFrame);
      cancelAnimationFrame(firstSettleFrame);
      if (settleFrame) cancelAnimationFrame(settleFrame);
      observer?.disconnect();
      if (composerReferenceMenuPositionFrame) {
        cancelAnimationFrame(composerReferenceMenuPositionFrame);
        composerReferenceMenuPositionFrame = 0;
      }
      window.removeEventListener('resize', updateComposerReferenceMenuPosition);
      window.removeEventListener('scroll', updateComposerReferenceMenuPosition, true);
      visualViewport?.removeEventListener('resize', updateComposerReferenceMenuPosition);
      visualViewport?.removeEventListener('scroll', updateComposerReferenceMenuPosition);
    });
  });
  createEffect(() => {
    const optionID = composerReferenceMenuVisible() ? composerReferenceActiveOptionID() : undefined;
    if (!optionID) return;
    requestAnimationFrame(() => document.getElementById(optionID)?.scrollIntoView({ block: 'nearest' }));
  });

  const composerChatDraftText = createMemo(() => trimString(currentComposerSessionDraft().chatDraft));
  const composerChatDraftHasRawText = createMemo(() => currentComposerSessionDraft().chatDraft.length > 0);
  createEffect(() => {
    const snapshot = reactiveDraftSnapshotFor(currentComposerSessionKey());
    const notify = props.embeddedConversation?.onDraftChange;
    untrack(() => notify?.(snapshot));
  });
  createEffect(() => props.embeddedConversation?.onDraftPresence?.(composerChatDraftHasRawText() || composerHasAttachments() || composerHasReferences()));
  const composerSlashCommand = createMemo(() => {
    if (goalCommand()) return { kind: 'intent' as const, command: '/goal' as const, operation: 'set' as const, text: goalCommand()!.text };
    if (composerHistoryBrowsing()) return { kind: 'none' as const };
    const parsed = parseFlowerSlashCommand(composerTextValue().trim());
    if (selectedInputRequest() || selectedComposerApprovalDisplayAction()) {
      return parsed.kind === 'intent' && parsed.command === '/goal' || parsed.kind === 'suggest' && 'goal'.startsWith(parsed.query)
        ? parsed : { kind: 'none' as const };
    }
    return parsed;
  });
  const [composerCommandIndex, setComposerCommandIndex] = createSignal(0);
  const composerCommandChoices = createMemo(() => {
    const parsed = composerSlashCommand();
    const query = parsed.kind === 'suggest' ? parsed.query : parsed.kind === 'intent' ? parsed.command.slice(1) : '';
    return ([FLOWER_COMPACT_CONTEXT_COMMAND, FLOWER_GOAL_COMMAND, FLOWER_PLUGIN_COMMAND] as const).filter(command => command.slice(1).startsWith(query) && (!(selectedInputRequest() || selectedComposerApprovalDisplayAction()) || command === FLOWER_GOAL_COMMAND));
  });
  createEffect(() => { composerChatDraftText(); setComposerCommandIndex(0); });
  const composerCommandSuggested = createMemo(() => composerCommandChoices()[composerCommandIndex()] ?? FLOWER_COMPACT_CONTEXT_COMMAND);
  const composerCommandMenuVisible = createMemo(() => (
    !composerReferenceMenuVisible()
    && composerFocused()
    && (composerSlashCommand().kind === 'suggest' || composerSlashCommand().kind === 'intent' && 'command' in composerSlashCommand() && (composerSlashCommand() as { command: string }).command === '/compact')
  ));
  const composerPrimaryActionIsCommand = createMemo(() => {
    const command = composerSlashCommand();
    return command.kind === 'intent' || command.kind === 'suggest';
  });
  const composerPrimaryActionKind = createMemo(() => {
    const slash = composerSlashCommand();
    const command = slash.kind === 'intent' ? slash.command : composerCommandSuggested();
    return composerAction({
      occupied: composerChatDraftHasRawText() || composerHasAttachments() || composerHasReferences(),
      canStop: !!selectedThreadID() && selectedThreadCanStop() && !composerTextOverLimit() && !goalCommand(),
      canResume: !!resumeTarget(), preparingLongText: longTextPreparing(),
      command: composerPrimaryActionIsCommand() ? (command === '/goal' ? 'goal' : 'compact') : undefined,
    });
  });
  const composerPrimaryActionIsStop = () => ['stop', 'cancel_long_text'].includes(composerPrimaryActionKind());
  const composerPrimaryActionDisabled = createMemo(() => {
    if (awaitingAcceptedInputView() && !composerPrimaryActionIsStop()) return true;
    if (resumingThreads().has(selectedThreadID())) return true;
    if (goalCommand()) return !settingsReady() || !goalCommand()!.text.trim() || goalPending() || !props.adapter.manageGoal || props.adapter.canMutate === false || selectedThreadReadOnly();
    if (composerTakingBackQueuedTurn()) return true;
    if (composerReferenceMutationCount() > 0) return true;
    if (longTextPreparing()) return false;
    if ((composerSendPreparing() || selectedComposerPendingSend()) && !composerPrimaryActionIsStop()) return true;
    if (selectedThreadStopPending()) return true;
    if (selectedThreadReadOnly()) return true;
    // A detail-sync error belongs to the selected conversation. New chats
    // have no detail to recover and must remain admissible through the same
    // workspace transport while it reconnects.
    if (threadLoadError() && selectedThreadID() && !composerPrimaryActionIsStop()) return true;
    if (composerSlashCommand().kind === 'invalid') return true;
    if (!selectedThreadID() && goalPending()) return true;
    if (composerPrimaryActionIsCommand() && composerCommandSuggested() === '/plugin') return !props.onOpenPluginCreation;
    if (!composerPrimaryActionIsStop() && !settingsReady()) return true;
    if (composerPrimaryActionIsCommand()) {
      const parsed = composerSlashCommand();
      if (parsed.kind === 'intent' && parsed.command === '/goal') return !props.adapter.manageGoal;
      return !readyForChat();
    }
    if (composerHasSubmissionBlockingAttachments()) return true;
    if (composerPrimaryActionKind() === 'resume') return !resumeSelectionReady();
    if (composerTextOverLimit() && !currentAttachmentSnapshot().capability?.supports_long_text) return true;
    if (composerPrimaryActionIsStop()) return false;
    const hasSendableText = hasVisibleFlowerText(currentComposerSessionDraft().chatDraft);
    return !readyForChat() || !handlerAllowsSubmitIntent() || (!hasSendableText && !composerHasReadyAttachments() && !composerHasExplicitReferences());
  });
  const canSubmitConversation = (fallbackPrompt?: string): boolean => {
    if (bottomActionMode() !== 'chat' || pendingThreadSelection() || selectedThreadReadOnly() || selectedInputRequest()
      || composerTakingBackQueuedTurn() || composerReferenceMutationCount() > 0 || longTextPreparing()
      || composerSendPreparing() || selectedComposerPendingSend() || selectedThreadStopPending()
      || selectedThreadCanStop() || !settingsReady() || !readyForChat() || !handlerAllowsSubmitIntent()
      || composerHasSubmissionBlockingAttachments() || threadLoadError() && selectedThreadID()
      || composerSlashCommand().kind !== 'none') return false;
    return !composerPrimaryActionDisabled() || Boolean(hasVisibleFlowerText(fallbackPrompt ?? '') && selectedThreadID());
  };

  const composerActionTarget = (action: ComposerAction) => {
    if (action === 'resume') return JSON.stringify(resumeTarget());
    if (action === 'stop') {
      const thread = selectedThread();
      return JSON.stringify([selectedThreadID(), thread?.current_execution?.turn_id, thread?.current_execution?.run_id, thread?.stop_scope]);
    }
    return currentComposerSessionKey();
  };
  const executeComposerPrimaryAction = (action: ComposerAction) => {
    switch (action) {
      case 'resume':
        void resumeConversation(resumeTarget());
        return;
      case 'cancel_long_text':
        cancelActiveLongTextSubmission?.();
        return;
      case 'stop':
        void stopSelectedThreadFromComposer();
        return;
      case 'goal':
      case 'compact':
        executeComposerCommand();
        return;
      default:
        void submitChat();
    }
  };

  const questionAnswer = (question: FlowerInputRequestQuestion): FlowerInputAnswer | null => {
    const draft = questionDraft(question.id);
    const choiceID = trimString(draft.choice_id);
    const choiceValue = question.choices?.find((choice) => choice.choice_id === choiceID)?.value;
    const text = trimString(draft.text);
    const mode = questionMode(question);

    if (mode === 'write') return text ? { text } : null;
    if (mode === 'select') return choiceValue ? { choice_id: choiceValue } : null;
    if (mode === 'select_or_write' && draft.answer_kind === 'custom' && text) {
      return { text };
    }
    if (mode === 'select_or_write' && draft.answer_kind === 'choice' && choiceValue) {
      return { choice_id: choiceValue };
    }
    return null;
  };

  const inputRequestAnswers = (): Record<string, FlowerInputAnswer> | null => {
    const request = selectedInputRequest();
    if (!request) return null;
    const answers: Record<string, FlowerInputAnswer> = {};
    for (const question of request.questions) {
      const answer = questionAnswer(question);
      if (!answer) {
        return null;
      }
      answers[question.id] = answer;
    }
    return answers;
  };

  const inputRequestReadyToSubmit = createMemo(() => !!selectedInputRequest() && inputRequestAnswers() !== null);

  const submitInputRequest = async (grant?: FlowerRequestedComputerAccess) => {
    if (pendingThreadSelection()) return;
    const thread = selectedThread();
    const request = selectedInputRequest();
    if (!selectedDecisionAvailable()) return;
    if (!thread || !request || inputRequestIsSubmitting()) return;
    const threadID = trimString(thread.thread_id);
    const answers = inputRequestAnswers();
    if (!answers) {
      notifyComposerError(chatCopyValue('inputRequestAnswerRequired', 'Answer every question before continuing.'));
      return;
    }
    const focusHandoff = captureBottomActionFocus(threadID);
    if (!setDecisionSubmitting(threadID, request.prompt_id, true)) return;
    const computer = isComputerInput(request);
    const requestEpoch = liveTransport.connectionEpoch();
    const selectionSequence = threadLoadSequence;
    const stillTargeted = () => !surfaceDisposed && requestEpoch === liveTransport.connectionEpoch()
      && selectionSequence === threadLoadSequence && !pendingThreadSelection()
      && threadID === selectedThreadID() && selectedInputRequest()?.prompt_id === request.prompt_id;
    let accessSaved = !grant;
    let dispatched = false;
    const messageID = `interaction:${request.prompt_id}`;
    const key = previewKey(threadID, messageID);
    const block = submittedInputResponseBlock(request, answers);
    const message: FlowerChatMessage = { id: messageID, thread_id: threadID, role: 'user', status: 'sending',
      created_at_ms: Date.now(), content: inputResponseVisibleText(block), blocks: [block] };
    const interruption = transcriptScroll.userInterruptionRevision();
    setInputPreview(key, { entry: { type: 'message', key: `message:${messageID}`, message, blocks: contentBlocksFromMessage(threadID, message) },
      delivery: 'sending', interruption });
    const submittedPreview = inputPreviews[key]?.entry;
    queueMicrotask(() => {
      if (surfaceDisposed || selectedThreadID() !== threadID || inputPreviews[key]?.entry !== submittedPreview
        || transcriptScroll.userInterruptionRevision() !== interruption) return;
      transcriptScroll.scrollToBottom({ smooth: false });
      if (!transcriptScroll.followingLatest()) {
        const viewport = transcriptScroll.viewport();
        const row = viewport?.querySelector<HTMLElement>(`[data-flower-message-id="${CSS.escape(messageID)}"]`);
        if (viewport && row) transcriptScroll.restoreReadingAnchor(row, viewport.getBoundingClientRect().top + 16);
      }
      followLatestThread();
    });
    const updateDelivery = (delivery: InputPreview['delivery']) => {
      if (submittedPreview && inputPreviews[key]?.entry === submittedPreview) setInputPreview(key, 'delivery', delivery);
    };
    try {
      if (computer) {
        setComputerResponseSubmitting(true); setComputerResponseError('');
        await computerInputQueue;
        if (!stillTargeted()) return;
        if (grant) {
          const management = props.adapter.computerManagement;
          if (!management) throw new Error('computer access unavailable');
          const access = await management.loadAccess(threadID);
          if (!stillTargeted()) return;
          await management.saveAccess(threadID, {
            origins: [...new Set([...(access.origins ?? []), ...(grant.origin ? [grant.origin] : [])])],
            apps: [...new Set([...(access.apps ?? []), ...(grant.app ? [grant.app] : [])])],
            allow_foreground: access.allow_foreground || grant.foreground === true,
          });
          accessSaved = true;
          if (!stillTargeted()) return;
        }
        setComputerResponseCommitting(true);
      }
      dispatched = true;
      const receipt: FlowerSubmitInputReceipt = await props.adapter.submitInput({
        thread_id: thread.thread_id,
        prompt_id: request.prompt_id,
        answers,
      });
      if (
        trimString(receipt.thread_id) !== threadID
        || trimString(receipt.consumed_prompt_id) !== trimString(request.prompt_id)
      ) {
        throw new Error('Flower input response did not confirm prompt consumption.');
      }
      updateDelivery('accepted');
      if (requestEpoch !== liveTransport.connectionEpoch()) return;
      if (threadCache().views.get(threadID)?.thread.input_request?.prompt_id === request.prompt_id) {
        setAcceptedInputPrompts(prior => new Map(prior).set(threadID, request.prompt_id));
      }
      if (receipt.current?.thread_id === threadID && Number.isSafeInteger(receipt.current.view_version) && receipt.current.view_version > 0) {
        applyRuntimeCurrent(receipt.current);
      } else if (selectedThreadDetailMatches(threadID) && acceptedInputPrompts().has(threadID)) {
        setThreadLoadError(copy().chat.syncStatusFailed);
        await requestThreadDetail(threadID, 'user_action', true);
      }
      if (selectedThreadDetailMatches(threadID)) {
        scheduleBottomActionFocus(focusHandoff);
      }
    } catch (error) {
      updateDelivery('unknown');
      if (requestEpoch !== liveTransport.connectionEpoch()) return;
      // A lost response is not a rejected answer. Keep the submission lock
      // while reconciling with the owner; this path must never replay the POST.
      if (dispatched && selectedThreadDetailMatches(threadID) && selectedInputRequest()?.prompt_id === request.prompt_id) {
        const refreshed = await requestThreadDetail(threadID, 'user_action', true);
        if (!refreshed && stillTargeted() && !threadLoadError()) setThreadLoadError(copy().chat.syncStatusFailed);
      }
      if (selectedThreadDetailMatches(threadID) && selectedInputRequest()?.prompt_id === request.prompt_id) {
        if (computer) {
          setComputerResponseError(!accessSaved ? copy().computer.accessFailed : copy().chat.computerControlFailed ?? '');
        }
        else notifyComposerError(getErrorMessage(error));
      }
    } finally {
      if (!dispatched) updateDelivery('failed');
      if (computer && stillTargeted()) { setComputerResponseSubmitting(false); setComputerResponseCommitting(false); }
      setDecisionSubmitting(threadID, request.prompt_id, false);
    }
  };

  const submitApprovalAction = async (
    action: FlowerApprovalAction,
    approved: boolean,
  ) => {
    if (pendingThreadSelection()) return;
    const focusHandoff = captureBottomActionFocus(selectedThreadID(), action.action_id);
    let thread: FlowerThreadSnapshot | null = null;
    let submittedAction: FlowerApprovalAction | null = null;
    batch(() => {
      thread = selectedThread();
      const currentAction = thread?.approval_actions?.find((candidate) => (
        candidate.action_id === action.action_id
        && candidate.status === 'pending'
        && candidate.state === 'requested'
      ));
      if (!thread || !currentAction || !approvalActionCanDecide(currentAction) || !setDecisionSubmitting(thread.thread_id, currentAction.action_id, true)) {
        thread = null;
        return;
      }
      submittedAction = currentAction;
      clearApprovalError(thread.thread_id, currentAction.action_id);
      const threadID = trimString(thread.thread_id);
      if (!threadID) return;
      setApprovalQueueAnnouncement(copy().chat.toolApprovalSubmitting);
    });
    const submittedThread = thread as FlowerThreadSnapshot | null;
    const submittedApproval = submittedAction as FlowerApprovalAction | null;
    if (!submittedThread || !submittedApproval) {
      notifyComposerError(copy().chat.toolApprovalUnavailable);
      return;
    }
    const threadID = trimString(submittedThread.thread_id);
    let focusAfterSubmit = false;
    try {
      const requestEpoch = liveTransport.connectionEpoch();
      const result = await props.adapter.submitApproval(flowerApprovalRequest(submittedThread, submittedApproval, approved));
      if (requestEpoch !== liveTransport.connectionEpoch()) return;
      applyRuntimeCurrent(result.current);
      focusAfterSubmit = true;
    } catch (error) {
      if (isFlowerApprovalConflict(error)) {
        notifyThreadActionError(copy().chat.toolApprovalUnavailable);
        void requestThreadDetail(threadID, 'user_action', true);
      }
      if (selectedThreadDetailMatches(threadID) && !isFlowerApprovalConflict(error)) {
        if (selectedComposerApprovalActions().some(candidate => candidate.action_id === submittedApproval.action_id)) {
          setApprovalErrors(previous => ({ ...previous, [decisionSubmissionKey(threadID, submittedApproval.action_id)]: getErrorMessage(error) }));
        } else {
          notifyComposerError(getErrorMessage(error));
        }
      }
    } finally {
      setDecisionSubmitting(threadID, submittedApproval.action_id, false);
      if (focusAfterSubmit && selectedThreadDetailMatches(threadID)) {
        scheduleBottomActionFocus(focusHandoff);
      }
    }
  };

  const copyApprovalCommand = async (actionID: string, rawCommand: string) => {
    const command = rawCommand;
    if (!command.trim()) return;
    const key = `approval:${actionID}:command`;
    try {
      await writeTextToClipboard(command);
      setCopiedApprovalAction(key);
      if (copiedApprovalResetTimer !== undefined) {
        window.clearTimeout(copiedApprovalResetTimer);
      }
      copiedApprovalResetTimer = window.setTimeout(() => {
        if (copiedApprovalAction() === key) {
          setCopiedApprovalAction('');
        }
        copiedApprovalResetTimer = undefined;
      }, 1600);
    } catch (error) {
      notifyThreadActionError(getErrorMessage(error));
    }
  };

  const submitApprovalBatchDecision = async (approved: boolean) => {
    if (pendingThreadSelection()) return;
    const thread = selectedThread();
    const pending = selectedApprovalBatchActions();
    if (!thread || pending.length < 2 || pending.some((action) => !approvalActionCanDecide(action))) return;
    const threadID = trimString(thread.thread_id);
    const focusHandoff = captureBottomActionFocus(threadID, pending[0]?.action_id);
    const submissionIDs = pending.map((action) => action.action_id);
    batch(() => submissionIDs.forEach((id) => { clearApprovalError(threadID, id); setDecisionSubmitting(threadID, id, true); }));
    setApprovalQueueAnnouncement(copy().chat.toolApprovalSubmitting);
    try {
      const requestEpoch = liveTransport.connectionEpoch();
      const result = await props.adapter.submitApproval({ thread_id: threadID, interaction_ids: submissionIDs, approved });
      if (requestEpoch !== liveTransport.connectionEpoch()) return;
      applyRuntimeCurrent(result.current);
      if (selectedThreadDetailMatches(threadID)) scheduleBottomActionFocus(focusHandoff);
    } catch (error) {
      if (isFlowerApprovalConflict(error)) {
        notifyThreadActionError(copy().chat.toolApprovalUnavailable);
        void requestThreadDetail(threadID, 'user_action', true);
      }
      if (selectedThreadDetailMatches(threadID) && !isFlowerApprovalConflict(error)) {
        setApprovalErrors(previous => ({ ...previous, ...Object.fromEntries(submissionIDs.map(id => [decisionSubmissionKey(threadID, id), getErrorMessage(error)])) }));
      }
    } finally {
      batch(() => submissionIDs.forEach((id) => setDecisionSubmitting(threadID, id, false)));
    }
  };

  const focusComposerIfConnected = () => { if (composerRef?.isConnected) composerRef.focus({ preventScroll: true }); };

  const isSubagentAttention = (request: FlowerInputRequest) => historicalToolName(request.tool_name ?? '') === 'subagent_manage' && request.questions.some(question => question.id === 'subagent_attention');
  const subagentAttentionChoice = (label: string) => label === 'Continue after handling the child thread' ? copy().chat.subagentWaitAfterHandling : label === 'Continue using available results' ? copy().chat.subagentWaitAvailable : label;

  const inputRequestPrompt = (
    request: Accessor<FlowerInputRequest | null | undefined>,
    options: Readonly<{ surface?: 'history' | 'composer' }> = {},
  ) => {
    const composerSurface = options.surface === 'composer';
    const visibleQuestions = (inputRequest: FlowerInputRequest) => (
      composerSurface
        ? inputRequest.questions.filter((question) => question.id === activeInputQuestion()?.id)
        : inputRequest.questions
    );
    return (
    <Show when={request()}>
      {(inputRequest) => (
        <section
          class={cn('flower-input-request-panel', composerSurface && 'flower-input-request-surface', isComputerAssistanceInput(inputRequest()) && 'flower-computer-control-panel')}
          data-flower-input-request-prompt
          tabIndex={composerSurface ? -1 : undefined}
          aria-label={chatCopyValue('inputRequestTitle', 'Waiting for your reply')}
        >
          <Show when={isSubagentAttention(inputRequest())}>
            <div class="flower-input-request-description">{copy().chat.subagentWaitDescription}</div>
            <div class="flower-error-actions">
              <For each={selectedSubagentItems().filter(item => item.status === 'waiting_input')}>
                {(item) => <Button size="sm" variant="ghost" class="flower-attention-child" onClick={() => handleChildAttention(item.parentThreadID, item.threadID)}>{item.displayName || item.taskName || item.threadID}</Button>}
              </For>
            </div>
          </Show>
          <Show when={!isToolOriginComputerInput(inputRequest())}>
          <Show when={!composerSurface}>
          <div class="flower-input-request-heading">
            <span class="flower-input-request-heading-icon" aria-hidden="true">
              <Clock class="flower-input-request-icon h-4 w-4" />
            </span>
            <div class="flower-input-request-heading-copy">
              <div class="flower-input-request-title">{chatCopyValue('inputRequestTitle', 'Waiting for your reply')}</div>
            </div>
          </div>
          </Show>
          <div class="flower-input-request-questions" {...(composerSurface ? props.approvalScrollViewportProps : {})}>
            <FlowerKeyedList scope={selectedThreadID()} focusFallback={focusComposerIfConnected} each={visibleQuestions(inputRequest())} identity={(question) => JSON.stringify([selectedThreadID(), inputRequest().prompt_id, inputRequest().tool_id, question.id])}>
              {(question) => {
                const selectedChoiceID = () => questionDraft(question().id).answer_kind === 'choice'
                  ? trimString(questionDraft(question().id).choice_id)
                  : '';
                const customSelected = () => questionDraft(question().id).answer_kind === 'custom';
                const showCustomChoice = () => questionMode(question()) === 'select_or_write';
                const summary = () => isSubagentAttention(inputRequest()) ? '' : trimString(inputRequest().public_summary);
                const questionText = () => trimString(question().question);
                const showSummary = () => summary().length > 0 && summary() !== questionText() && summary() !== trimString(question().header) && question().id === inputRequest().questions[0]?.id;
                return (
                  <div
                    class={cn(
                      'flower-input-request-question',
                      activeInputQuestion()?.id === question().id && 'flower-input-request-question-active',
                    )}
                  >
                    <div class="flower-input-request-question-copy">
                      <Show when={trimString(question().header) && question().header !== question().question}>
                        <div class="flower-input-request-question-header">{question().header}</div>
                      </Show>
                      <div class="flower-input-request-question-text">{isSubagentAttention(inputRequest()) ? copy().chat.subagentWaitQuestion : question().question}</div>
                      <Show when={showSummary()}>
                        <div class="flower-input-request-description">{summary()}</div>
                      </Show>
                    </div>
                    <Show when={(question().choices?.length ?? 0) > 0 || showCustomChoice()}>
                      <Suspense fallback={<div class="h-20 animate-pulse rounded-md bg-muted/40" aria-hidden="true" />}>
                        <FlowerInputChoices
                          threadID={selectedThreadID()}
                          question={isSubagentAttention(inputRequest()) ? { ...question(), choices: question().choices?.map(choice => ({ ...choice, label: subagentAttentionChoice(choice.label) })) } : question()}
                          selectedChoiceID={selectedChoiceID()}
                          customSelected={customSelected()}
                          showCustomChoice={showCustomChoice()}
                          customLabel={trimString(question().write_label) || chatCopyValue('inputRequestOther', 'None of the above / Other')}
                          disabled={selectedThreadReadOnly()}
                          onSelectChoice={(choice) => selectInputChoice(question(), choice)}
                          onSelectCustom={() => selectInputCustomAnswer(question())}
                          focusFallback={focusComposerIfConnected}
                        />
                      </Suspense>
                    </Show>
                  </div>
                );
              }}
            </FlowerKeyedList>
          </div>
          <Show when={!composerSurface && inputTextQuestions().length > 1}>
            <div class="flower-input-request-text-targets" role="tablist" aria-label={chatCopyValue('inputRequestComposerPlaceholder', 'Reply to continue this conversation.')}>
              <FlowerKeyedList scope={selectedThreadID()} focusFallback={focusComposerIfConnected} each={inputTextQuestions()} identity={(question) => JSON.stringify([inputRequest().prompt_id, question.id])}>
                {(question) => (
                  <button
                    type="button"
                    class={cn(
                      'flower-input-request-text-target',
                      activeInputQuestion()?.id === question().id && 'flower-input-request-text-target-active',
                    )}
                    aria-selected={activeInputQuestion()?.id === question().id}
                    onClick={() => updateCurrentComposerSessionDraft((draft) => (draft.activeInputQuestionID === question().id ? draft : { ...draft, activeInputQuestionID: question().id }))}
                  >
                    {question().write_label || question().header}
                  </button>
                )}
              </FlowerKeyedList>
            </div>
          </Show>
          <Show when={composerSurface && inputRequest().questions.length > 1}>
            <nav class="flower-input-request-navigation" aria-label={chatCopyValue('inputRequestTitle', 'Waiting for your reply')}>
              <button
                type="button"
                class="flower-input-request-navigation-button"
                aria-label={chatCopyValue('inputRequestPrevious', 'Previous question')}
                title={chatCopyValue('inputRequestPrevious', 'Previous question')}
                disabled={inputRequestQuestionIndex() <= 0}
                onClick={() => setActiveInputQuestionByOffset(-1)}
              >
                <ChevronLeft class="h-4 w-4" aria-hidden="true" />
              </button>
              <span class="flower-input-request-navigation-count" aria-live="polite">
                {inputRequestQuestionIndex() + 1} / {inputRequest().questions.length}
              </span>
              <button
                type="button"
                class="flower-input-request-navigation-button"
                aria-label={chatCopyValue('inputRequestNext', 'Next question')}
                title={chatCopyValue('inputRequestNext', 'Next question')}
                disabled={inputRequestQuestionIndex() >= inputRequest().questions.length - 1}
                onClick={() => setActiveInputQuestionByOffset(1)}
              >
                <ChevronRight class="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          </Show>
          </Show>
          <Show when={isComputerAssistanceInput(inputRequest())}>
            <div class="flower-computer-control-heading">
              <span class="flower-computer-control-icon" aria-hidden="true"><MonitorPointer class="h-4 w-4" /></span>
              <div class="flower-computer-control-copy">
                <div class="flower-computer-control-title">{selectedComputerAssistance().title}</div>
                <p class="flower-computer-control-hint">{selectedComputerAssistanceInstruction()}</p>
                <Show when={requestedComputerAccess().origin || requestedComputerAccess().app || requestedComputerAccess().foreground}>
                  <p class="flower-computer-control-resource">{[requestedComputerAccess().origin, requestedComputerAccess().app, requestedComputerAccess().foreground ? copy().computer.foreground : ''].filter(Boolean).join(' · ')}</p>
                </Show>
                <Show when={selectedComputerStage()?.target}><p class="flower-computer-control-hint">{selectedComputerStage()?.target}</p></Show>
              </div>
            </div>
            <Show when={computerControlError() || computerViewFailed() || computerResponseError()}>
              <div class="flower-computer-control-notice" role="alert">
                <AlertCircle class="h-4 w-4" aria-hidden="true" />
                <p>{(computerControlError() || computerViewFailed()) ? copy().chat.computerControlNotReady : computerResponseError()}</p>
              </div>
            </Show>
            <div class="flower-computer-control-footer">
              <Show when={composerSurface && isToolOriginComputerInput(inputRequest())}>
                <Button variant="ghost" icon={FlowerStopIcon} class="flower-composer-stop flower-computer-control-stop"
                  aria-label={selectedThreadStopLabel()} title={selectedThreadStopLabel()}
                  disabled={!selectedThreadCanStop() || selectedThreadStopPending()} loading={selectedThreadStopPending()}
                  onClick={() => void stopSelectedThreadFromComposer()}>{selectedThreadStopLabel()}</Button>
              </Show>
              <Show when={selectedThreadReadOnly()}><span class="flower-decision-readonly-status" role="status">{selectedThreadReadOnlyDisplay()}</span></Show>
              <div class="flower-computer-control-actions">
              <Show when={!headerIsland() && props.adapter.computerManagement && (selectedComputerAssistance().kind === 'access' || selectedComputerAssistance().kind === 'target')}><Button variant="secondary" disabled={inputRequestIsSubmitting()} onClick={() => setComputerDialog('settings')}>{copy().computer.title}</Button></Show>
              <Show when={selectedComputerAssistance().kind === 'desktop_setup'}><Button variant="primary" icon={Sparkles} loading={desktopRepairReading()} disabled={surfaceReadOnly() || inputRequestIsSubmitting() || desktopRepairPending() || desktopRepairReading()} onClick={() => void installDesktopFromTask()}>{copy().computer.desktopInstallWithFlower}</Button><Button variant="secondary" disabled={inputRequestIsSubmitting()} onClick={() => setComputerDialog('desktop_setup')}>{copy().computer.diagnostics}</Button></Show>
              <Show when={!headerIsland() && selectedComputerAssistance().kind !== 'desktop_setup' && selectedComputerAssistance().kind !== 'connection' && selectedComputerAssistance().kind !== 'installation' && selectedComputerAssistance().kind !== 'access' && selectedComputerAssistance().kind !== 'authorized' && selectedComputerAssistance().kind !== 'target' && computerResourceStatus()?.state !== 'unavailable'}>
              <Button variant="secondary" data-computer-control-action="take" disabled={computerResponseSubmitting() || !computerObserverID() || !computerCurrentVerified() || !props.adapter.inputComputerControl || (privateControlRequested() && computerStageOpen() && computerControlReady() && !computerControlError() && !computerViewFailed())} onClick={(event) => takeComputerControl(event.currentTarget)}>{computerControlDisconnected() ? copy().chat.computerResumeControl : privateControlRequested() && computerControlReady() && !computerControlError() && !computerViewFailed() ? copy().chat.computerControlTaken : copy().chat.computerTakeControl}</Button>
              </Show>
              <Show when={selectedComputerAssistance().kind === 'installation'}><Button variant="primary" disabled={!selectedDecisionAvailable() || inputRequestIsSubmitting()} onClick={() => setComputerDialog('installation')}>{copy().computer.browserInstallTitle}</Button></Show>
              <Show when={selectedComputerAssistance().kind === 'connection'}><Button variant="primary" disabled={!selectedDecisionAvailable() || inputRequestIsSubmitting()} onClick={() => setComputerDialog('connection')}>{copy().computer.connectionTitle}</Button></Show>
              <Show when={isToolOriginComputerInput(inputRequest()) && selectedComputerAssistance().kind !== 'desktop_setup' && selectedComputerAssistance().kind !== 'connection' && selectedComputerAssistance().kind !== 'installation'}><Button variant="primary" icon={selectedComputerAssistance().kind === 'access' || selectedComputerAssistance().kind === 'authorized' ? Check : Refresh} data-computer-control-action={selectedComputerAssistance().kind === 'access' ? 'grant' : 'return'} disabled={!selectedDecisionAvailable() || inputRequestIsSubmitting() || (selectedComputerAssistance().kind === 'access' && !props.adapter.computerManagement)} loading={inputRequestIsSubmitting()} onClick={() => {
                const question = inputRequest().questions.find((question) => question.id === 'computer_control');
                const choice = question?.choices?.[0];
                if (!question || !choice) return;
                selectInputChoice(question, choice);
                void submitInputRequest(selectedComputerAssistance().kind === 'access' ? requestedComputerAccess() : undefined);
              }}>{selectedComputerAssistance().kind === 'access' ? copy().computer.allowContinue : selectedComputerAssistance().kind === 'authorized' ? copy().computer.continueTask : copy().chat.computerContinueCheck}</Button></Show>
              </div>
            </div>
          </Show>
        </section>
      )}
    </Show>
    );
  };

  const approvalActionCard = (
    actionID: string,
    action: Accessor<FlowerApprovalAction>,
    composerSurface = false,
  ) => {
    const canDecide = () => approvalActionCanDecide(action());
    const disabled = () => !canDecide();

    const submitting = () => approvalActionIsSubmitting(actionID);
    const statusID = `flower-approval-status-${actionID}`;
    const presentation = createMemo(() => presentFlowerApproval(action(), {
      title: copy().chat.toolApprovalComposerTitle,
      editFile: copy().chat.toolApprovalEditFile,
      runCommand: copy().chat.toolApprovalRunCommand,
      accessNetwork: copy().chat.toolApprovalAccessNetwork,
      outsideWorkspaceRisk: copy().chat.toolApprovalOutsideWorkspaceRisk,
      writesFilesRisk: copy().chat.toolApprovalWritesFilesRisk,
      executeRequestedAction: copy().chat.toolApprovalExecuteRequestedAction,
      workingDirectory: copy().chat.toolApprovalWorkingDirectoryDetail,
    }));
    const actionLabel = createMemo(() => presentation().operationLabel || copy().chat.toolApprovalRequired);
    const scopedThreadID = createMemo(() => (
      action().origin === 'delegated_subagent' && action().scope?.startsWith('thread:')
        ? action().scope!.slice('thread:'.length)
        : ''
    ));
    const subtaskLabel = createMemo(() => scopedThreadID() ? copy().chat.toolApprovalSubtaskSuffix(scopedThreadID()) : '');
    const commandText = createMemo(() => presentation().command ?? '');
    const commandCopyKey = `approval:${actionID}:command`;
    const commandCopied = () => copiedApprovalAction() === commandCopyKey;
    const operationIcon = () => {
      switch (presentation().operationKind) {
        case 'file':
          return <Pencil class="h-4 w-4" />;
        case 'terminal':
          return <Terminal class="h-4 w-4" />;
        case 'network':
          return <Globe class="h-4 w-4" />;
        default:
          return <Shield class="h-4 w-4" />;
      }
    };
    const unavailableCopy = createMemo(() => {
      if (selectedThreadDetailPending()) return copy().chat.threadLoading;
      if (selectedThreadReadOnly()) return selectedThreadReadOnlyDisplay();
      return action().read_only_reason || copy().chat.toolApprovalUnavailable;
    });
    const statusCopy = createMemo(() => submitting() ? '' : !canDecide() ? unavailableCopy() : '');
    const describedBy = createMemo(() => statusCopy() ? statusID : '');
    if (composerSurface) return <FlowerApprovalRow action={action()} presentation={presentation()} copy={copy().chat}
      disabled={disabled()} submitting={submitting()} status={statusCopy()}
      error={approvalErrors()[decisionSubmissionKey(selectedThreadID(), actionID)] || ''}
      copied={commandCopied()} subtaskLabel={subtaskLabel()} readingProps={props.approvalReadingProps}
      onCopy={() => void copyApprovalCommand(actionID, commandText())}
      onDecide={approved => void submitApprovalAction(action(), approved)} />;
    return (
      <section
        class="flower-approval-card"
        data-flower-approval-action-id={actionID}
        data-flower-approval-origin={action().origin}
        data-flower-approval-surface-role={action().surface_role || 'primary_action'}
        data-flower-approval-submitting={submitting() ? 'true' : undefined}
        aria-busy={submitting() ? 'true' : undefined}
      >
        <div class="flower-approval-body">
          <div class="flower-approval-header">
            <p class="flower-approval-intro">{presentation().title}</p>
            <Show when={commandText()}>
              <button
                type="button"
                class="flower-approval-copy-btn"
                data-copied={commandCopied() ? 'true' : 'false'}
                aria-label={`${copy().chat.toolApprovalCopyCommand}${subtaskLabel()}`}
                title={commandCopied() ? copy().chat.toolApprovalCopied : copy().chat.toolApprovalCopyCommand}
                onClick={() => void copyApprovalCommand(actionID, commandText())}
              >
                <Copy class="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Show>
          </div>
          <div class="flower-approval-operation" data-flower-approval-operation-kind={presentation().operationKind}>
            <span class="flower-approval-operation-icon" aria-hidden="true">{operationIcon()}</span>
            <div class="flower-approval-operation-copy">
              <div class="flower-approval-operation-heading">
                <strong class="flower-approval-operation-label">{presentation().operationLabel}</strong>
                <Show when={presentation().description}>
                  {(description) => (
                    <span class="flower-approval-operation-description" title={description()}>
                      <span aria-hidden="true">·</span> {description()}
                    </span>
                  )}
                </Show>
              </div>
              <Show when={presentation().targets.length > 0}>
                <div class="flower-approval-targets">
                  <For each={presentation().targets}>
                    {(target) => <span class="flower-approval-target">{target}</span>}
                  </For>
                </div>
              </Show>
            </div>
          </div>
          <Show when={commandText()}>
            {(command) => (
              <pre class="flower-approval-command-text"><FlowerShellCommandHighlight command={command()} /></pre>
            )}
          </Show>
          <Show when={presentation().details.length > 0}>
            <div class="flower-approval-context">
              <div class="flower-approval-targets">
                <For each={presentation().details}>
                  {(detail) => <span class="flower-approval-target">{detail}</span>}
                </For>
              </div>
            </div>
          </Show>
          <Show when={presentation().risk}>
            {(note) => <p class="flower-approval-risk"><AlertCircle class="h-3.5 w-3.5" aria-hidden="true" /><span>{note()}</span></p>}
          </Show>
          <Show when={statusCopy()}>
            {(message) => <p id={statusID} class="flower-approval-status">{message()}</p>}
          </Show>
        </div>
        <div class="flower-approval-actions">
          <Show when={canDecide()} fallback={<div class="flower-approval-unavailable">{unavailableCopy()}</div>}>
            <Button
              variant="outline"
              size="sm"
              class="flower-composer-continue rounded-full"
              disabled={disabled()}
              aria-label={copy().chat.toolApprovalRejectAction(actionLabel(), subtaskLabel())}
              aria-describedby={describedBy() || undefined}
              onClick={() => void submitApprovalAction(action(), false)}
            >
              {copy().chat.toolApprovalReject}
            </Button>
            <Button
              variant="primary"
              size="sm"
              class="flower-composer-continue rounded-full"
              disabled={disabled()}
              aria-label={copy().chat.toolApprovalApproveAction(actionLabel(), subtaskLabel())}
              aria-describedby={describedBy() || undefined}
              onClick={() => void submitApprovalAction(action(), true)}
            >
              {copy().chat.toolApprovalApprove}
            </Button>
          </Show>
        </div>
      </section>
    );
  };

  const threadLevelApprovalPanel = () => (
    <Show when={selectedThreadLevelApprovalActions().length > 0}>
      <section class="flower-thread-approval-panel" data-flower-thread-approval-panel aria-label={copy().chat.threadApprovalPanelLabel} aria-live="polite">
        <div class="flower-thread-approval-heading">
          <div class="flower-thread-approval-title">{copy().chat.threadApprovalPanelTitle(selectedThreadLevelApprovalActions().length)}</div>
        </div>
        <FlowerKeyedList scope={selectedThreadID()} focusFallback={focusComposerIfConnected} each={selectedThreadLevelApprovalActions()} identity={(action) => JSON.stringify([selectedThreadID(), action.turn_id, action.run_id, action.action_id])}>
          {(action) => approvalActionCard(action().action_id, action)}
        </FlowerKeyedList>
      </section>
    </Show>
  );

  const todoStatusLabel = (status: FlowerActivityTodoStatus): string => {
    switch (status) {
      case 'completed':
        return 'Completed';
      case 'in_progress':
        return 'In progress';
      case 'cancelled':
        return 'Cancelled';
      case 'pending':
        return 'Pending';
    }
  };

  const todoStatusIcon = (status: FlowerActivityTodoStatus) => {
    switch (status) {
      case 'completed':
        return <Check class="h-3 w-3" />;
      case 'in_progress':
        return <Terminal class="h-3 w-3" />;
      case 'cancelled':
        return <AlertTriangle class="h-3 w-3" />;
      case 'pending':
        return <Clock class="h-3 w-3" />;
    }
  };

  const activityItemAwaitingApproval = (item: Pick<FlowerActivityItem, 'status' | 'requires_approval' | 'approval_state'>): boolean => (
    item.requires_approval === true
    && item.approval_state === 'requested'
    && item.status === 'waiting'
  );

  const activityItemKey = (messageID: string, timeline: FlowerActivityTimelineBlock, item: FlowerActivityItem): string => flowerActivityIdentity({
    threadID: timeline.thread_id,
    runID: timeline.run_id,
    turnID: timeline.turn_id,
    itemID: item.kind === 'tool' && item.tool_id ? item.tool_id : item.item_id,
  });

  const activityItemHasVisiblePayload = (item: FlowerActivityItem): boolean => {
    const label = trimString(item.label);
    const toolName = trimString(item.tool_name);
    const kind = trimString(item.kind);
    if (label && label !== toolName && label !== kind) return true;
    if (trimString(item.description)) return true;
    if (item.payload && Object.keys(item.payload).length > 0) return true;
    if ((item.chips ?? []).length > 0 || (item.target_refs ?? []).length > 0) return true;
    return item.status !== 'success';
  };
  const activityItemVisible = (item: FlowerActivityItem): boolean => {
    if (
      item.kind === 'control'
      && historicalToolName(trimString(item.tool_name) ?? '') === 'user_ask'
      && (item.status === 'pending' || item.status === 'running' || item.status === 'waiting')
    ) return false;
    if (activityItemAwaitingApproval(item) && !activityItemHasVisiblePayload(item)) return false;
    return true;
  };

  const presentTool = (item: FlowerActivityItem, summaries = selectedSubagentSummaries() ?? []) => presentFlowerActivityItem(item, {
    tools: copy().chat.toolActivity,
    webSearch: copy().chat.webSearch,
    statuses: copy().chat.toolStatuses,
    subagents: subagentsCopy(),
    goal: copy().chat,
    subagentSummaries: summaries,
    terminal: {
      runCommand: copy().chat.toolActivityRunCommand,
      readCommandOutput: copy().chat.toolActivityReadCommandOutput,
      writeCommandInput: copy().chat.toolActivityWriteCommandInput,
      terminateCommand: copy().chat.toolActivityTerminateCommand,
    },
  });
  const activityItemAriaLabel = (item: FlowerActivityItem): string => (
    [
      presentTool(item).label,
      computerObservationInterruption(item) ? ({not_dispatched:copy().chat.toolActivity.computerNotDispatched,output:copy().chat.toolActivity.computerOutputLimitReached,budget:copy().chat.toolActivity.computerBudgetExhausted,read_failed:copy().chat.toolActivity.computerActionReadFailed,effect_confirmed:copy().chat.toolActivity.computerActionObservedUnavailable,prepared:copy().chat.toolActivity.computerPreparedOnly,partial_input:copy().chat.toolActivity.computerInputIncomplete,unavailable:copy().chat.toolActivity.computerObservationUnavailable}[computerObservationInterruption(item)!]) : copy().chat.toolStatuses[item.status],
    ].filter(Boolean).join('. ')
  );

  const attachmentPreviewTargetForActivity = (
    item: FlowerActivityItem,
    timeline: FlowerActivityTimelineBlock,
    displayName: string,
  ): FlowerMessageAttachmentPreviewTarget | null => {
    if (historicalToolName(trimString(item.tool_name) ?? '') !== 'attachment_read') return null;
    const turnID = trimString(timeline.turn_id);
    const expectedName = trimString(displayName) || trimString(item.label);
    const candidates: FlowerMessageAttachmentPreviewTarget[] = [];
    for (const message of selectedThread()?.messages ?? []) {
      if (message.role !== 'user' || (turnID && trimString(message.turn_id) !== turnID)) continue;
      for (const [index, block] of (message.blocks ?? []).entries()) {
        if (block.type === 'file' && trimString(block.url)) {
          candidates.push({
            id: `${message.id}:attachment:${index}`,
            name: trimString(block.name) || expectedName || attachmentCopy().preview,
            mimeType: trimString(block.mimeType),
            url: trimString(block.url),
          });
        } else if (block.type === 'image' && trimString(block.src)) {
          candidates.push({
            id: `${message.id}:attachment:${index}`,
            name: trimString(block.alt) || expectedName || attachmentCopy().preview,
            mimeType: 'image/*',
            url: block.src,
          });
        }
      }
    }
    return candidates.find((candidate) => trimString(candidate.name) === expectedName)
      ?? (candidates.length === 1 ? candidates[0] : null);
  };

  const pendingActivityFileOpens = new Set<string>();
  const activityFolderCurrent = (folder: { threadID: string; scope: string }) => !surfaceDisposed && props.engaged !== false
    && folder.threadID === selectedThreadID() && folder.scope === filesystemScopeKey();
  createEffect(() => {
    const folder = activityFolder();
    if (folder && !activityFolderCurrent(folder)) setActivityFolder(undefined);
  });
  const previewActivityPath = (path: string) => openFilesystemFilePreview(path, basenameFromAbsolutePath(path),
    JSON.stringify(['activity-file', filesystemScopeKey(), selectedThreadID(), path]));
  const openActivityFile = (action: FlowerActivityFileAction, preview: boolean) => {
    const path = normalizeAbsolutePath(action.path);
    if (selectedThreadDetailPending() || !path) return;
    if (!props.adapter.openMessageFile) {
      if (preview) previewActivityPath(path);
      else if (workingDirectoryPickerAvailable()) setActivityFolder({ path: action.target_kind === 'directory' ? path : path.slice(0, path.lastIndexOf('/')) || '/',
        threadID: selectedThreadID(), scope: filesystemScopeKey() });
      return;
    }
    const key = JSON.stringify([action.path, preview, action.target_kind]);
    if (pendingActivityFileOpens.has(key)) return;
    pendingActivityFileOpens.add(key);
    void props.adapter.openMessageFile({
      path: action.path,
      action: preview ? 'preview' : 'reveal',
      kind: action.target_kind === 'directory' ? 'directory' : 'file',
    }).catch(error => notifyThreadActionError(getErrorMessage(error)))
      .finally(() => pendingActivityFileOpens.delete(key));
  };

  const fileActionButtons = (
    action: Accessor<FlowerActivityFileAction | null>,
    attachmentTarget: Accessor<FlowerMessageAttachmentPreviewTarget | null> = () => null,
  ) => {
    if (useContext(PrivateActivityScope)) return null;
    const targetPath = () => normalizeAbsolutePath(action()?.path ?? '');
    const canPreview = () => Boolean(
      attachmentTarget()
      || (action()?.can_preview && targetPath() && (props.adapter.openMessageFile || props.adapter.loadMessageFile)),
    );
    const canBrowseDirectory = () => Boolean(
      action()?.can_browse_directory
      && targetPath()
      && (props.adapter.openMessageFile || (props.adapter.loadMessageFile && workingDirectoryPickerAvailable())),
    );
    const displayName = () => trimString(attachmentTarget()?.name) || trimString(action()?.display_name) || copy().chat.toolActivity.file;
    return (
      <Show when={canPreview() || canBrowseDirectory()}>
        <div class="flower-activity-file-actions" aria-label={copy().chat.toolActivity.fileActions}>
          <Show when={canPreview()}>
            <button
              type="button"
              class="flower-activity-file-action-button"
              title={copy().chat.toolActivity.previewFile}
              aria-label={`${copy().chat.toolActivity.previewFile}: ${displayName()}`}
              disabled={!attachmentTarget() && selectedThreadDetailPending()}
              onClick={(event) => {
                event.stopPropagation();
                if (attachmentTarget()) {
                  openMessageAttachmentPreview(attachmentTarget()!);
                  return;
                }
                if (action()) openActivityFile(action()!, true);
              }}
            >
              <FileItemIcon size={14} item={{ name: displayName(), type: 'file' }} class="size-3.5" />
            </button>
          </Show>
          <Show when={canBrowseDirectory() && action()}>
            <button
              type="button"
              class="flower-activity-file-action-button"
              title={copy().chat.toolActivity.browseFolder}
              aria-label={`${copy().chat.toolActivity.browseFolder}: ${displayName()}`}
              disabled={selectedThreadDetailPending()}
              onClick={(event) => {
                event.stopPropagation();
                openActivityFile(action()!, false);
              }}
            >
              <FileItemIcon size={14} item={{ name: displayName(), type: 'folder' }} open class="size-3.5" />
            </button>
          </Show>
        </div>
      </Show>
    );
  };

  const detailLinesBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'structured' }>>) => (
    <>
      <For each={block().lines}>
        {(line) => (
          <div class="flower-activity-inline-detail-line">
            <span class="flower-activity-inline-detail-key">{line.label}</span>
            <span class={cn('flower-activity-inline-detail-value', line.tone === 'code' && 'flower-activity-inline-detail-value-code')}>{line.value}</span>
          </div>
        )}
      </For>
    </>
  );

  const normalizeTerminalSnapshotStatus = (raw: unknown): FlowerActivityStatus | '' => {
    const value = String(raw ?? '').trim().toLowerCase();
    if (value === 'success' || value === 'succeeded' || value === 'complete' || value === 'completed') return 'success';
    if (value === 'error' || value === 'failed' || value === 'timeout' || value === 'timed_out') return 'error';
    if (value === 'canceled' || value === 'cancelled' || value === 'aborted') return 'canceled';
    if (value === 'unknown') return 'unknown';
    if (value === 'pending') return 'pending';
    if (value === 'running') return 'running';
    return '';
  };

  const terminalSnapshotOutput = (snapshot: FlowerTerminalProcessSnapshot): string => (
    String(snapshot.output).replace(/\r\n?/g, '\n')
  );

  type FlowerTerminalOutputContext = Readonly<{
    ownerThreadID: string;
    renderThreadID: string;
    runID: string;
    turnID: string;
    messageID: string;
    blockIndex: number;
    itemID: string;
    toolID: string;
  }>;

  type FlowerTerminalOutputBlockProps = Readonly<{
    reader: typeof surfaceActivityFields;
    context: Accessor<FlowerTerminalOutputContext>;
    block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'terminal_output' }>>;
    canonicalStatus: Accessor<FlowerActivityStatus>;
    approvalState: Accessor<FlowerActivityItem['approval_state']>;
    failureDetailPresent: Accessor<boolean>;
    outputField?: Accessor<import('./contracts/flowerSurfaceContracts').FlowerActivityField | undefined>;
    deferredOutput?: Accessor<boolean>;
    pendingOutput?: Accessor<boolean>;
    outputFieldLastSeq?: Accessor<number>;
    detailActive?: Accessor<boolean>;
    outputRequest: Accessor<FlowerToolPreviewRequest | undefined>;
  }>;
  type FlowerNonTerminalDetailBlock = Exclude<FlowerActivityDetailBlock, { kind: 'terminal_output' }>;

  const TerminalOutputBlock: Component<FlowerTerminalOutputBlockProps> = (detailProps) => {
    const privateRow = useContext(PrivateActivityScope);
    const terminal = createMemo(() => detailProps.block().terminal);
    const [commandExpanded, setCommandExpanded] = createSignal(false);
    const [outputExpanded, setOutputExpanded] = createSignal(false);
    const [outputClipped, setOutputClipped] = createSignal(false);
    const bindTerminalText = (node: HTMLPreElement) => {
      outputViewport.bindOutput(node);
      let frame = 0;
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => setOutputClipped(node.offsetHeight > parseFloat(getComputedStyle(node).lineHeight) * 5 + 1));
      });
      observer.observe(node);
      onCleanup(() => { observer.disconnect(); cancelAnimationFrame(frame); });
    };
    const [commandCopied, setCommandCopied] = createSignal(false);
    const [liveLastSeq, setLiveLastSeq] = createSignal(0);
    const [processHasMore, setProcessHasMore] = createSignal(false);
    const [liveError, setLiveError] = createSignal('');
    const [observationUnavailable, setObservationUnavailable] = createSignal(false);
    const [outputRetention, setOutputRetention] = createSignal<FlowerTerminalProcessSnapshot['retention']>();
    const [restoredProcessStatus, setRestoredProcessStatus] = createSignal<FlowerActivityStatus | ''>('');
    const outputViewport = createTerminalOutputViewportController({
      interaction: { root: document.documentElement, attribute: FLOE_HOT_INTERACTION_ATTR },
    });
    let commandCopyResetTimer: number | undefined;
    const command = () => trimString(terminal().command);
    const commandPanelID = () => `flower-terminal-command-${flowerActivityIdentity({
      threadID: detailProps.context().ownerThreadID,
      runID: detailProps.context().runID,
      turnID: detailProps.context().turnID,
      itemID: detailProps.context().itemID,
    }).replace(/[^a-zA-Z0-9_-]+/g, '-')}`;
    const processID = createMemo(() => trimString(terminal().process_id));
    const liveRunID = createMemo(() => detailProps.context().runID);
    const liveExecutionIdentity = createMemo(() => {
      const context = detailProps.context();
      return JSON.stringify([context.ownerThreadID, context.renderThreadID, context.turnID, context.runID, context.itemID, context.toolID]);
    });
    const terminalIdentity = (): TerminalVisibleOutputIdentity => {
      const context = detailProps.context();
      return {
        surface_scope: 'flower-surface',
        owner_thread_id: context.ownerThreadID,
        render_thread_id: context.renderThreadID,
        run_id: context.runID,
        turn_id: context.turnID,
        message_id: context.messageID,
        block_index: context.blockIndex,
        item_id: context.itemID,
        tool_id: context.toolID,
        process_id: processID(),
        command: terminal().command,
      };
    };
    const payloadOutput = () => String(terminal().output).replace(/\r\n?/g, '\n');
    const deferredOutput = createMemo(() => detailProps.deferredOutput?.() ?? false);
    const pendingOutput = createMemo(() => detailProps.pendingOutput?.() ?? false);
    const [fieldAtEnd, setFieldAtEnd] = createSignal(false);
    const [fieldHandoff, setFieldHandoff] = createSignal<AbortSignal>();
    // Deferred bytes have a sequence watermark, not an empty canonical frame.
    // Only subsequent process deltas enter the visible output store.
    const snapshotFrame = () => ({
      output: deferredOutput() ? '' : payloadOutput(),
      first_seq: deferredOutput() ? 0 : terminal().first_seq,
      last_seq: terminal().last_seq,
      truncated: terminal().truncated,
    });
    const releaseTerminalOutput = terminalVisibleOutputStore.retain(terminalIdentity());
    onCleanup(releaseTerminalOutput);
    const initialOutput = terminalVisibleOutputStore.get(terminalIdentity());
    const [liveOutput, setLiveOutput] = createSignal(initialOutput);
    outputViewport.setOutput(initialOutput);
    const canReadLiveOutput = createMemo(() => (
      !liveError() && (detailProps.detailActive?.() ?? true) && !pendingOutput() && !fieldHandoff() && (!deferredOutput() || fieldAtEnd()) &&
      terminal().operation !== 'write' && terminal().operation !== 'read' &&
      !privateRow && !!props.adapter.readTerminalProcess &&
      detailProps.context().runID !== '' &&
      processID() !== '' &&
      (detailProps.canonicalStatus() === 'running' || detailProps.canonicalStatus() === 'pending'
        || processHasMore() || terminal().latest_seq > liveLastSeq()
        || terminal().has_more && liveLastSeq() <= terminal().last_seq)
    ));
    const displayStatus = () => restoredProcessStatus() || detailProps.canonicalStatus();
    const displayCanceled = () => displayStatus() === 'canceled';
    const displayUserRejected = () => detailProps.approvalState() === 'rejected';
    const visibleOutput = liveOutput;
    const resultNotice = () => {
      if (displayStatus() === 'unknown' || observationUnavailable() && !restoredProcessStatus()) return copy().chat.terminalObservationUnavailable;
      if (displayUserRejected()) return copy().chat.toolApprovalRejectedDetail;
      if (displayCanceled()) return copy().chat.toolCallCanceled;
      if (terminal().operation === 'write') {
        if (displayStatus() === 'success') return copy().chat.terminalInputSent;
        if (displayStatus() === 'error') return detailProps.failureDetailPresent() ? '' : copy().chat.terminalInputFailed;
        return copy().chat.terminalInputPending;
      }
      if (terminal().timed_out) return copy().chat.terminalTimedOut;
      if (terminal().terminated) return copy().chat.terminalStopped;
      const exitCode = terminal().exit_code;
      if (exitCode != null && exitCode !== 0) return copy().chat.terminalExitCode(exitCode);
      return '';
    };
    const emptyOutputNotice = () => {
      if (resultNotice() || liveError() || detailProps.failureDetailPresent()) return '';
      if (terminalListeningPlaceholderVisible(visibleOutput(), displayStatus())) {
        return copy().chat.terminalWaitingOutput;
      }
      if (terminal().operation === 'read') return copy().chat.terminalNoNewOutput;
      if (terminal().exit_code === 0) return copy().chat.terminalFinishedNoOutput;
      if (terminal().operation === 'exec' && displayStatus() === 'success') return copy().chat.terminalStartedNoOutput;
      return copy().chat.terminalNoOutput;
    };
    const copyTerminalCommand = async () => {
      const value = command();
      if (!value) return;
      try {
        await writeTextToClipboard(value);
        setCommandCopied(true);
        if (commandCopyResetTimer !== undefined) {
          window.clearTimeout(commandCopyResetTimer);
        }
        commandCopyResetTimer = window.setTimeout(() => {
          setCommandCopied(false);
          commandCopyResetTimer = undefined;
        }, MESSAGE_COPY_RESET_MS);
      } catch (error) {
        setCommandCopied(false);
        notifyThreadActionError(getErrorMessage(error));
      }
    };

    const applyTerminalSnapshot = (snapshot: FlowerTerminalProcessSnapshot) => {
      if (snapshot.process_id !== processID()) throw new Error('Terminal output process changed.');
      setOutputRetention(snapshot.retention);
      const output = terminalSnapshotOutput(snapshot);
      const mergedOutput = terminalVisibleOutputStore.appendDelta(terminalIdentity(), {
        output,
        first_seq: snapshot.first_seq,
        last_seq: snapshot.last_seq,
        truncated: snapshot.truncated,
      });
      if (mergedOutput !== liveOutput()) {
        setLiveOutput(mergedOutput);
      }
      batch(() => {
        setProcessHasMore(Boolean(snapshot.has_more));
        setLiveLastSeq(Math.max(0, Math.floor(snapshot.last_seq)));
      });
    };

    const prepareOutputSource = async (_field: import('./contracts/flowerSurfaceContracts').FlowerActivityField, signal: AbortSignal) => {
      const through = detailProps.outputFieldLastSeq?.() ?? terminal().last_seq;
      setFieldHandoff(signal);
      const abandon = () => setFieldHandoff(current => current === signal ? undefined : current);
      signal.addEventListener('abort', abandon, { once: true });
      try {
        const publish = await terminalVisibleOutputStore.acknowledgeDeferred(terminalIdentity(), through, async after => {
          if (privateRow || !props.adapter.readTerminalProcess) throw new Error('Terminal output source is unavailable.');
          const result = await props.adapter.readTerminalProcess({ thread_id: detailProps.context().ownerThreadID, run_id: liveRunID(), process_id: processID(), after_seq: after }, signal);
          return { output: terminalSnapshotOutput(result), first_seq: result.first_seq, last_seq: result.last_seq, truncated: result.truncated };
        }, signal);
        signal.throwIfAborted();
        return {
          publish: () => {
            setLiveOutput(publish());
            setLiveLastSeq(current => Math.max(current, through));
          },
          release: () => {
            signal.removeEventListener('abort', abandon);
            abandon();
          },
        };
      } catch (error) {
        signal.removeEventListener('abort', abandon);
        abandon();
        throw error;
      }
    };

    const applyCanonicalOutput = () => {
      if (pendingOutput() || deferredOutput() || terminal().operation === 'write') return;
      try {
        const canonicalOutput = terminalVisibleOutputStore.replaceSnapshot(terminalIdentity(), snapshotFrame());
        if (canonicalOutput !== untrack(liveOutput)) setLiveOutput(canonicalOutput);
        setLiveLastSeq(current => Math.max(current, terminal().last_seq));
      } catch {
        setLiveError(copy().chat.history.failed);
      }
    };
    createEffect(on([terminal, liveExecutionIdentity, processID, pendingOutput, deferredOutput], applyCanonicalOutput));

    createEffect(on([canReadLiveOutput, liveRunID, processID, liveExecutionIdentity], ([enabled, runID, process]) => {
      if (!enabled) return;
      let disposed = false;
      const request = new AbortController();
      let timer: number | undefined;
      const poll = async () => {
        if (disposed || !canReadLiveOutput() || !props.adapter.readTerminalProcess) return;
        try {
          const snapshot = await props.adapter.readTerminalProcess({
            thread_id: detailProps.context().ownerThreadID,
            run_id: runID,
            process_id: process,
            after_seq: untrack(() => liveLastSeq()),
          }, request.signal);
          if (disposed) return;
          setLiveError('');
          applyTerminalSnapshot(snapshot);
          setObservationUnavailable(snapshot.observation === 'unavailable' || snapshot.observation === 'source_thread');
          setRestoredProcessStatus(normalizeTerminalSnapshotStatus(snapshot.status));
          const processStatus = normalizeTerminalSnapshotStatus(snapshot.status);
          // Process exit and output consumption are independent. A completed
          // process can still have more bounded pages after this response.
          if ((snapshot.observation === 'unavailable' || snapshot.observation === 'source_thread' || processStatus && processStatus !== 'running' && processStatus !== 'pending') && !snapshot.has_more) {
            outputViewport.setOutput(untrack(liveOutput), true);
            return;
          }
        } catch {
          // Optional output failures stop this reader, never the live stream.
          if (!disposed) setLiveError(copy().chat.history.failed);
        }
        if (!disposed && canReadLiveOutput()) {
          timer = window.setTimeout(() => {
            void poll();
          }, 200);
        }
      };
      void poll();
      onCleanup(() => {
        disposed = true;
        request.abort();
        if (timer !== undefined) {
          window.clearTimeout(timer);
        }
      });
    }));



    createEffect(() => {
      const status = displayStatus();
      outputViewport.setOutput(visibleOutput(), (status !== 'running' && status !== 'pending')
        || Boolean(liveError()) || detailProps.failureDetailPresent());
    });

    onCleanup(() => {
      outputViewport.dispose();
      if (commandCopyResetTimer !== undefined) {
        window.clearTimeout(commandCopyResetTimer);
      }
    });

    return (
      <section
        class={cn('flower-activity-terminal-panel', `flower-activity-terminal-panel-${displayStatus()}`)}
        data-flower-activity-terminal-panel
      >
        <Show when={command()}>
          <div class="flower-activity-terminal-header">
            <span class="flower-activity-terminal-prompt" aria-hidden="true">$</span>
            <span
              id={commandPanelID()}
              class={cn('flower-activity-terminal-command', commandExpanded() && 'flower-activity-terminal-command-expanded')}
            >
              <FlowerShellCommandHighlight
                command={terminal().command}
                class="flower-activity-terminal-command-code"
                tokenClassPrefix="flower-activity-terminal-command-token"
              />
            </span>
            <div class="flower-activity-terminal-actions" aria-label={copy().chat.terminalCommandActions}>
              <button
                type="button"
                class={cn('flower-activity-terminal-action-button', commandExpanded() && 'flower-activity-terminal-action-button-active')}
                aria-label={commandExpanded() ? copy().chat.hideFullCommand : copy().chat.showFullCommand}
                title={commandExpanded() ? copy().chat.hideFullCommand : copy().chat.showFullCommand}
                aria-expanded={commandExpanded()}
                aria-controls={commandPanelID()}
                onClick={(event) => {
                  event.stopPropagation();
                  setCommandExpanded((open) => !open);
                }}
              >
                <Show when={commandExpanded()} fallback={<ChevronRight class="h-3.5 w-3.5" />}>
                  <ChevronDown class="h-3.5 w-3.5" />
                </Show>
              </button>
              <button
                type="button"
                class={cn('flower-activity-terminal-action-button', commandCopied() && 'flower-activity-terminal-action-button-copied')}
                aria-label={commandCopied() ? copy().chat.commandCopied : copy().chat.copyCommand}
                title={commandCopied() ? copy().chat.commandCopied : copy().chat.copyCommand}
                data-copied={commandCopied() ? 'true' : 'false'}
                onClick={(event) => {
                  event.stopPropagation();
                  void copyTerminalCommand();
                }}
              >
                <Show when={commandCopied()} fallback={<Copy class="h-3.5 w-3.5" />}>
                  <Check class="h-3.5 w-3.5" />
                </Show>
              </button>
            </div>
          </div>
        </Show>
        <Show when={terminal().operation !== 'write' && detailProps.outputField?.()}>{field =>
          <ActivityFieldText reader={detailProps.reader} threadID={detailProps.context().renderThreadID}
            itemID={detailProps.context().messageID} field={field()} label={copy().chat.terminalOutputLabel}
            loadingLabel={copy().chat.history.loading} failedLabel={copy().chat.history.failed}
            viewportClass="flower-activity-terminal-output" onEndVisible={setFieldAtEnd} tail={visibleOutput()}
            prepareSource={privateRow ? undefined : prepareOutputSource}
            active={detailProps.detailActive?.() ?? true} connection={privateRow?.connection() ?? liveSyncState().connectionEpoch} />
        }</Show>
        <Show when={!pendingOutput() && !deferredOutput()}><Show when={terminal().operation !== 'write' && visibleOutput().trim()} fallback={
          <Show when={emptyOutputNotice()}>
            {(notice) => <p class="flower-activity-terminal-notice">{notice()}</p>}
          </Show>
        }>
          <div class="flower-activity-terminal-output-heading">
            <span>{copy().chat.terminalOutputLabel}</span>
            <Show when={terminal().exit_code === 0 && displayStatus() === 'success' && !terminal().timed_out && !terminal().terminated && !displayUserRejected()}>
              <span class="flower-activity-terminal-exit">
                <Check class="h-3 w-3" aria-hidden="true" />
                {copy().chat.terminalExitCodeLabel(0)}
              </span>
            </Show>
          </div>
          <div
            ref={outputViewport.bind}
            id={`${commandPanelID()}-output`}
            class="flower-activity-terminal-output" classList={{ 'flower-output-expanded': outputExpanded() }}
            onScroll={outputViewport.onScroll}
            onWheel={outputViewport.onWheel}
          >
            <pre ref={bindTerminalText} />
          </div>
          <Show when={outputClipped() && !['pending', 'running', 'waiting'].includes(displayStatus())}><div class="flower-output-actions flower-local-output-toggle">
            <button type="button" aria-expanded={outputExpanded()} aria-controls={`${commandPanelID()}-output`}
              onClick={() => setOutputExpanded(value => !value)}>{outputExpanded() ? copy().chat.toolActivity.outputCollapse : copy().chat.toolActivity.outputExpand}</button>
          </div></Show>
        </Show>
        </Show>
        <Show when={resultNotice()}>
          {(notice) => <p class={cn('flower-activity-terminal-notice', (displayCanceled() || terminal().timed_out || displayStatus() === 'error') && 'flower-activity-terminal-notice-error')}>{notice()}</p>}
        </Show>
        <Show when={terminal().operation !== 'write' && (terminal().has_more || terminal().truncated)}>
          <p class="flower-activity-terminal-notice">{copy().chat.terminalPartialOutput}</p>
        </Show>
        <Show when={detailProps.outputRequest() && terminal().operation !== 'write' && !pendingOutput()}>
          <FlowerRetainedOutput request={detailProps.outputRequest()!} load={props.adapter.loadToolPreview!}
            active={detailProps.detailActive?.() ?? true} copy={copy().chat} retention={outputRetention()}
            prefixBytes={!deferredOutput() && terminal().first_seq === 1 && !terminal().truncated && visibleOutput() === payloadOutput()
              ? new TextEncoder().encode(terminal().output).length : undefined}
            terminalBytes={(detailProps.outputField?.()?.bytes ?? 0) + new TextEncoder().encode(visibleOutput() === payloadOutput() ? terminal().output : visibleOutput()).length} />
        </Show>
        <Show when={liveError()}>
          <div class="flower-activity-detail-recovery" role="status">
            <span>{copy().chat.history.failed}</span>
            <Button size="sm" variant="ghost" onClick={() => batch(() => { setLiveError(''); applyCanonicalOutput(); })}>{copy().chat.handlerRetry}</Button>
          </div>
        </Show>
      </section>
    );
  };

  const webEntryList = (label: string, entries: Accessor<readonly { title: string; url: string; snippet: string; source: string }[]>) => (
    <Show when={entries().length > 0}>
      <div class="flower-activity-web-section">
        <div class="flower-activity-detail-heading">{label}</div>
        <div class="flower-activity-web-list" role="list">
          <For each={entries()}>
            {(entry) => (
              <div class="flower-activity-web-entry" role="listitem">
                <div class="flower-activity-web-entry-title">{entry.title}</div>
                <Show when={entry.snippet}>
                  {(snippet) => <div class="flower-activity-web-entry-snippet">{snippet()}</div>}
                </Show>
                <Show when={entry.url || entry.source}>
                  <div class="flower-activity-web-entry-meta">{[entry.source, entry.url].filter(Boolean).join(' · ')}</div>
                </Show>
              </div>
            )}
          </For>
        </div>
      </div>
    </Show>
  );

  const webSearchBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'web_search' }>>) => {
    const search = () => block().search;
    const resultCount = () => search().count === 1 ? '1 result' : `${search().count} results`;
    return (
      <section class="flower-activity-web-panel">
        <div class="flower-activity-web-summary">
          <Show when={search().query}>
            {(query) => <span class="flower-activity-web-query">{query()}</span>}
          </Show>
          <Show when={search().provider}>
            {(provider) => <span class="flower-activity-web-chip">{provider()}</span>}
          </Show>
          <Show when={search().count !== undefined}>
            <span class="flower-activity-web-chip">{resultCount()}</span>
          </Show>
        </div>
        {webEntryList('Results', () => search().results)}
        {webEntryList('Matches', () => search().matches)}
        {webEntryList('Sections', () => search().sections)}
        {webEntryList('Sources', () => search().sources)}
      </section>
    );
  };

  const formatWebFetchBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const webFetchBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'web_fetch' }>>) => {
    const fetch = () => block().fetch;
    const openURL = () => safeWebFetchURL(fetch().final_url || fetch().url);
    const redirected = () => fetch().url && fetch().final_url && fetch().url !== fetch().final_url;
    return (
      <section class="flower-activity-web-fetch-panel">
        <div class="flower-activity-web-fetch-route">
          <Show when={fetch().url}>
            {(url) => <span class="flower-activity-web-fetch-url" title={url()}>{url()}</span>}
          </Show>
          <Show when={redirected()}>
            <span class="flower-activity-web-fetch-arrow" aria-hidden="true">→</span>
            <span class="flower-activity-web-fetch-url" title={fetch().final_url}>{fetch().final_url}</span>
          </Show>
          <Show when={openURL()}>
            {(url) => (
              <a
                class="flower-activity-web-fetch-open"
                href={url()}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={copy().chat.toolActivityOpenWebPage}
                title={copy().chat.toolActivityOpenWebPage}
                onClick={(event) => event.stopPropagation()}
              >
                <ExternalLink class="h-3.5 w-3.5" />
              </a>
            )}
          </Show>
        </div>
        <div class="flower-activity-web-summary">
          <Show when={fetch().status_code !== undefined}>
            <span class="flower-activity-web-chip">HTTP {fetch().status_code}</span>
          </Show>
          <Show when={fetch().content_type}>
            {(contentType) => <span class="flower-activity-web-chip">{contentType()}</span>}
          </Show>
          <Show when={fetch().format}>
            {(format) => <span class="flower-activity-web-chip">{format()}</span>}
          </Show>
          <Show when={fetch().bytes_read !== undefined}>
            <span class="flower-activity-web-chip">{formatWebFetchBytes(fetch().bytes_read ?? 0)}</span>
          </Show>
          <Show when={fetch().truncated}>
            <span class="flower-activity-web-chip flower-activity-web-fetch-truncated">{copy().chat.truncatedLabel}</span>
          </Show>
        </div>
        <Show when={fetch().content_preview}>
          {(preview) => (
            <div class="flower-activity-web-fetch-preview-section">
              <div class="flower-activity-web-fetch-untrusted" role="note">
                {copy().chat.toolActivityExternalContentNotice}
              </div>
              <div class="flower-activity-web-fetch-preview" data-format={fetch().format || 'text'}>
                <Show
                  when={fetch().format === 'markdown'}
                  fallback={<pre>{preview()}</pre>}
                >
                  <FlowerMarkdownBlock diagramLabels={copy().chat.diagram}
                    content={preview()}
                    streaming={false}
                    copyCodeLabel={copy().chat.copyCode}
                    codeCopiedLabel={copy().chat.codeCopied}
                    class="flower-activity-web-fetch-preview-markdown"
                  />
                </Show>
              </div>
              <Show when={fetch().preview_truncated}>
                <div class="flower-activity-web-fetch-preview-truncated">{copy().chat.toolActivityPreviewTruncated}</div>
              </Show>
            </div>
          )}
        </Show>
      </section>
    );
  };

  const questionBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'question' }>>) => (
    <section class="flower-activity-question-panel">
      <Show when={block().question.reason}>
        {(reason) => <div class="flower-activity-question-reason">{reason()}</div>}
      </Show>
      <Show when={block().question.required.length > 0}>
        <div class="flower-activity-question-required">
          <For each={block().question.required}>
            {(required) => <span class="flower-activity-question-chip">{required}</span>}
          </For>
        </div>
      </Show>
      <For each={block().question.questions}>
        {(question) => {
          const answer = () => block().question.answers.find((candidate) => candidate.question_id === question.id);
          return (
          <div class="flower-activity-question-item">
            <div class="flower-activity-question-text">{question.question}</div>
            <Show
              when={answer()}
              fallback={<Show when={question.choices.length > 0 || question.write_label}>
                <div class="flower-activity-question-choices">
                  <For each={question.choices}>
                    {(choice) => (
                      <span class="flower-activity-question-choice">
                        <span>{choice.label}</span>
                        <Show when={choice.description}>
                          {(description) => <small>{description()}</small>}
                        </Show>
                      </span>
                    )}
                  </For>
                  <Show when={question.write_label}>
                    {(label) => <span class="flower-activity-question-choice">{label()}</span>}
                  </Show>
                </div>
              </Show>}
            >
              {(resolved) => (
              <div class="flower-activity-question-choices">
                <span class="flower-activity-question-choice flower-activity-question-answer">
                  {resolved().redacted
                    ? chatCopyValue('inputRequestAnswerHidden', 'Answer hidden')
                    : resolved().values.join(', ')}
                </span>
              </div>
              )}
            </Show>
          </div>
          );
        }}
      </For>
      <Show when={block().question.questions.length === 0}>
        <div class="flower-activity-question-empty">{copy().chat.inputRequestTitle}</div>
      </Show>
    </section>
  );

  const fileReadBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'file_read' }>>) => {
    const lineSummary = () => {
      const start = Math.max(1, Math.floor(Number(block().line_offset || 1)));
      const count = Math.max(0, Math.floor(Number(block().line_count || 0)));
      const total = Math.max(0, Math.floor(Number(block().total_lines || 0)));
      if (count <= 0) return total > 0 ? copy().chat.fileReadEmptyTotal(total) : copy().chat.fileReadEmpty;
      const end = start + count - 1;
      return total > 0 ? copy().chat.fileReadRangeTotal(start, end, total) : copy().chat.fileReadRange(start, end);
    };
    return (
      <div class="flower-activity-file-read">
        <div class="flower-activity-file-toolbar">
          <span class="flower-activity-file-meta">
            {(block().line_count || !block().content) ? lineSummary() : undefined}
            <Show when={block().truncated}>
              <span class="flower-activity-file-truncated"> · {copy().chat.truncatedLabel}</span>
            </Show>
          </span>
          {fileActionButtons(() => block().action)}
        </div>
        <Show when={block().content}><pre class="flower-activity-file-read-content"><code>{block().content}</code></pre></Show>
      </div>
    );
  };

  const fileDiffBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'file_diff' }>>, showHeader: Accessor<boolean>) => (
    <div class="flower-activity-file-diff-list">
      <FlowerKeyedList scope={selectedThreadID()} focusFallback={focusComposerIfConnected} each={block().files} identity={(file) => file.action.path || file}>
        {(file) => fileDiffFile(file, () => showHeader() || block().files.length > 1)}
      </FlowerKeyedList>
    </div>
  );

  const fileDiffFile = (file: Accessor<FlowerActivityDiffFile>, showFileHeader: Accessor<boolean>) => (
    <section class="flower-activity-file-diff-file">
      <Show when={showFileHeader()}>
        <div class="flower-activity-file-toolbar">
          <span class="flower-activity-file-path">{file().display_name}</span>
          <Show when={file().additions || file().deletions}>
            <span class="flower-activity-file-change">
              <span class="flower-activity-file-stat-add">+{file().additions}</span>
              {' / '}
              <span class="flower-activity-file-stat-del">-{file().deletions}</span>
            </span>
          </Show>
          <Show when={file().truncated}>
            <span class="flower-activity-file-truncated">{copy().chat.toolActivityDiffTruncated}</span>
          </Show>
          {fileActionButtons(() => file().action)}
        </div>
      </Show>
      <FlowerDiffGrid lines={getGitPatchRenderSnapshot(file().patch_text).renderedLines} emptyLabel={copy().chat.toolActivityNoTextualDiff} />
    </section>
  );

  const openSubagentMessages = (agent: FlowerActivitySubagentDetailItem) => {
    const action = agent.open_messages;
    if (!action?.thread_id) return;
    const item = selectedSubagentItems().find(child => child.threadID === action.thread_id);
    if (item) openSubagentDetail(item);
  };

  const errorDetailBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'error' }>>) => (
    <Show when={block().error.observation_interruption} fallback={errorDiagnosticBlock(block)}>
      <details class="flower-activity-observation-diagnostic">
        <summary>{block().error.budget_interruption ? copy().chat.toolActivity.computerBudgetExhausted : copy().chat.toolActivity.computerObservationDetails}</summary>
        <div class="flower-activity-observation-message">{block().error.message}</div>
        <Show when={block().error.code}><code>{block().error.code}</code></Show>
      </details>
    </Show>
  );

  const errorDiagnosticBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'error' }>>) => (
    <section class="flower-activity-error-panel" aria-label={copy().chat.toolStatuses.error}>
      <div class="flower-activity-error-message">{block().error.message}</div>
      <Show when={block().error.code || block().error.target_state || block().error.repair_action}>
        <div class="flower-activity-error-recovery" role="status">
          <Show when={block().error.code}>
            <span class="flower-activity-error-chip">{block().error.code}</span>
          </Show>
          <Show when={block().error.target_state}>
            <span class="flower-activity-error-state">{block().error.target_state}</span>
          </Show>
          <Show when={block().error.repair_action}>
            <span class="flower-activity-error-repair">{copy().chat.toolActivityComputerSuggestedAction.replace('{action}', block().error.repair_action!)}</span>
          </Show>
        </div>
      </Show>
      <Show when={block().error.suggested_targets && block().error.suggested_targets!.length > 0}>
        <div class="flower-activity-error-targets">
          {copy().chat.toolActivityComputerAvailableTargets.replace('{targets}', block().error.suggested_targets!.join(', '))}
        </div>
      </Show>
    </section>
  );

  const subagentsDetailBlock = (block: Accessor<Extract<FlowerActivityDetailBlock, { kind: 'subagents' }>>) => (
    <section class="flower-activity-subagents-panel" aria-label={subagentsCopy().title}>
      <div class="flower-activity-subagents-list" role="list">
        <FlowerKeyedList scope={selectedThreadID()} focusFallback={focusComposerIfConnected} each={block().subagents.items} identity={(agent) => agent.thread_id || agent}>
          {(agent) => {
            const privateRow = useContext(PrivateActivityScope);
            const current = createMemo(() => privateRow ? undefined : selectedSubagentItems().find((item) => item.threadID === agent().open_messages?.thread_id));
            const status = () => normalizeSubagentPanelStatus(agent().raw_status);
            const title = () => [agent().name, subagentStatusLabel(status()), subagentsCopy().openThread].join('. ');
            const identity = <>
              <Show when={agent().thread_id}><SubagentAvatar threadID={agent().thread_id} class="flower-subagent-capsule-avatar" /></Show>
              <span class="flower-subagent-capsule-name">{presentSubagentTaskName(agent().name)}</span>
              <Show when={agent().thread_id}><span class="flower-subagent-capsule-status" aria-hidden="true">{subagentStatusIndicator(status(), current()?.status === 'running')}</span></Show>
            </>;
            return <div class="flower-activity-subagents-item" role="listitem">
              <Show when={agent().open_messages && current()} fallback={
                <span class={cn('flower-subagent-capsule flower-subagent-capsule-static', !agent().thread_id && 'flower-subagent-capsule-name-only')}
                  data-flower-subagent-identity={agent().thread_id || undefined}
                  title={[agent().name, subagentStatusLabel(status()), agent().description].filter(Boolean).join('\n')}>
                  {identity}
                </span>
              }>
                <button type="button" class="flower-subagent-capsule"
                  data-flower-subagent-identity={agent().thread_id}
                  data-flower-subagent-capsule={agent().open_messages?.thread_id}
                  data-flower-subagent-status={status()}
                  aria-label={title()} title={[title(), agent().description].filter(Boolean).join('\n')}
                  aria-pressed={activeSubagentID() === agent().open_messages?.thread_id}
                  onClick={() => openSubagentMessages(agent())}>
                  {identity}
                </button>
              </Show>
            </div>;
          }}
        </FlowerKeyedList>
      </div>
    </section>
  );

  const ActivityDetailBlock: Component<{
    media?: ReturnType<ReturnType<typeof createThreadMedia>>;
    itemID?: string;
    fileHeader?: boolean;
    block: FlowerNonTerminalDetailBlock;
  }> = (detailProps) => {
    const privateRow = useContext(PrivateActivityScope);
    const imageResolver = createMemo(() => {
      if (!detailProps.media) return;
      const { resolve } = detailProps.media;
      const id = detailProps.itemID;
      return id ? (source: Parameters<typeof resolve>[0], signal: AbortSignal) => resolve(source, signal, id) : resolve;
    });
    const blockOfKind = <K extends FlowerNonTerminalDetailBlock['kind']>(_kind: K) =>
      () => detailProps.block as Extract<FlowerNonTerminalDetailBlock, { kind: K }>;
    return <Switch>
      <Match when={detailProps.block.kind === 'parent_report'}>
        <FlowerActivityRows block={{ kind: 'structured_rows', section: 'results', rows: [],
          notice: blockOfKind('parent_report')().accepted ? copy().chat.toolActivity.parentReportRecorded : undefined }} copy={copy().chat} />
        <Show when={!privateRow && blockOfKind('parent_report')().accepted && blockOfKind('parent_report')().parentThreadID === selectedThreadID()
          && parentEventReading.events().some(event => event.id === blockOfKind('parent_report')().eventID)}>
          <button type="button" class="flower-parent-event-action" onClick={() => {
            const eventID = blockOfKind('parent_report')().eventID;
            const event = parentEventReading.events().find(event => event.id === eventID);
            if (event?.parent_turn_id) turnDisclosureChoices.reveal(JSON.stringify([
              props.adapter.runtime.runtime_id, selectedThreadID(), event.parent_turn_id,
            ]));
            closeSubagentOverlays();
            requestTranscriptAnimationFrame(() => {
              const row = [...(transcriptScroll.viewport()?.querySelectorAll<HTMLElement>('[data-parent-event]') ?? [])].find(row => row.dataset.parentEvent === eventID);
              if (!row) return;
              transcriptScroll.stopFollowing();
              const disclosure = row.querySelector<HTMLButtonElement>('.flower-parent-event-disclosure');
              if (disclosure?.getAttribute('aria-expanded') === 'false') disclosure.click();
              row.scrollIntoView({ block: 'nearest' });
              disclosure?.focus({ preventScroll: true });
            });
          }}>{copy().chat.toolActivity.parentReportView}<ExternalLink class="h-3 w-3" aria-hidden="true" /></button>
        </Show>
        <FlowerActivityRows block={{ kind: 'structured_rows', section: 'inputs', rows: blockOfKind('parent_report')().message
          ? [{ title: copy().chat.toolActivity.parentReportContent, content: blockOfKind('parent_report')().message, meta: '', format: 'text' }] : [] }} copy={copy().chat} />
      </Match>
      <Match when={detailProps.block.kind === 'goal'}>
        <div class="flower-goal-review-body">
          <Show when={blockOfKind('goal')().text}><p class="flower-goal-review-text">{blockOfKind('goal')().text}</p></Show>
          <Show when={blockOfKind('goal')().evidence}><p class="flower-goal-review-evidence">{blockOfKind('goal')().evidence}</p></Show>
        </div>
      </Match>
      <Match when={detailProps.block.kind === 'error'}>{errorDetailBlock(blockOfKind('error'))}</Match>
      <Match when={detailProps.block.kind === 'structured_rows'}>
        <Show when={blockOfKind('structured_rows')().preview} fallback={<FlowerActivityRows block={blockOfKind('structured_rows')()} copy={copy().chat} renderTargetActions={target => fileActionButtons(() => ({ path: target.path ?? '', target_kind: target.kind, display_name: target.label, can_preview: target.kind === 'file', can_browse_directory: true }))} />}>
          <FlowerActivityPreview block={blockOfKind('structured_rows')()} copy={copy().chat} />
        </Show>
      </Match>
      <Match when={detailProps.block.kind === 'image' && privateRow}>{privateRow?.renderImage(blockOfKind('image')().resource_ref, blockOfKind('image')().name, privateRow.messageID())}</Match>
      <Match when={detailProps.block.kind === 'image'}><MarkdownMedia class="flower-activity-image-thumbnail" source={{ kind: 'image', src: blockOfKind('image')().resource_ref, title: blockOfKind('image')().name }} labels={{ ...copy().chat.media, unavailable: blockOfKind('image')().resource_ref.startsWith('computer://') ? copy().chat.computerScreenshotLoadFailed : copy().chat.media.unavailable }} resolve={imageResolver()} loadTimeoutMs={15_000} /></Match>
      <Match when={detailProps.block.kind === 'subagents'}>{subagentsDetailBlock(blockOfKind('subagents'))}</Match>
      <Match when={detailProps.block.kind === 'web_search'}>{webSearchBlock(blockOfKind('web_search'))}</Match>
      <Match when={detailProps.block.kind === 'web_fetch'}>{webFetchBlock(blockOfKind('web_fetch'))}</Match>
      <Match when={detailProps.block.kind === 'question'}>{questionBlock(blockOfKind('question'))}</Match>
      <Match when={detailProps.block.kind === 'structured'}>{detailLinesBlock(blockOfKind('structured'))}</Match>
      <Match when={detailProps.block.kind === 'file_read'}>{fileReadBlock(blockOfKind('file_read'))}</Match>
      <Match when={detailProps.block.kind === 'file_diff'}>{fileDiffBlock(blockOfKind('file_diff'), () => Boolean(detailProps.fileHeader))}</Match>
      <Match when={detailProps.block.kind === 'web_operation'}><WebSearchActivity search={(detailProps.block as Extract<FlowerActivityDetailBlock, { kind: 'web_operation' }>).search} copy={copy().chat.webSearch} openLabel={copy().chat.toolActivityOpenWebPage} /></Match>
      <Match when={detailProps.block.kind === 'todos'}>
        <div class="flower-activity-todo-list" role="list" aria-label={copy().chat.toolActivity.todos}>
          <For each={(detailProps.block as Extract<FlowerActivityDetailBlock, { kind: 'todos' }>).items}>
            {(todo) => (
              <div
                class={cn('flower-activity-todo-item', `flower-activity-todo-item-${todo.status}`)}
                role="listitem"
                data-status={todo.status}
              >
                <span class="flower-activity-todo-marker" aria-hidden="true">{todoStatusIcon(todo.status)}</span>
                <span class="flower-activity-todo-copy">
                  <span class={cn('flower-activity-todo-content', todo.status === 'completed' && 'flower-activity-todo-content-completed')}>
                    {todo.content}
                  </span>
                </span>
                <span class={cn('flower-activity-todo-badge', `flower-activity-todo-badge-${todo.status}`)}>
                  {todoStatusLabel(todo.status)}
                </span>
              </div>
            )}
          </For>
        </div>
</Match>
    </Switch>;
  };

  const FieldCollectionValue: Component<{
    value: unknown; path: string; item: FlowerActivityItem; media?: ReturnType<ReturnType<typeof createThreadMedia>>;
    subagentSummaries: readonly FlowerSubagentSummary[];
  }> = fieldProps => {
    const blocks = createMemo(() => {
      const item = fieldProps.item;
      // Target and action are independent existing reads. Keep the target's
      // reserved slot until its operation can pass the canonical validator.
      if (item.renderer === 'subagent_operation' && !item.payload?.action) return [];
      const key = fieldProps.path.slice('/payload/'.length);
      const selected = mapFlowerActivityItem({ ...item, label: undefined, description: undefined, renderer: undefined, chips: undefined, target_refs: undefined, payload: undefined,
        presentation: { label: item.label, description: item.description, renderer: item.renderer, chips: item.chips, target_refs: item.target_refs,
          payload: { ...item.payload, [key]: [fieldProps.value] } } });
      if (!selected) throw new Error('Activity collection has no display owner.');
      const presented = presentFlowerActivityItem(selected, { tools: copy().chat.toolActivity, webSearch: copy().chat.webSearch,
        statuses: copy().chat.toolStatuses, subagents: subagentsCopy(), goal: copy().chat, subagentSummaries: fieldProps.subagentSummaries });
      const kind = key === 'mutations' ? 'file_diff' : key === 'targets' ? 'subagents'
        : key === 'items' && item.renderer === 'todos' ? 'todos' : key === 'questions' ? 'question'
        : key === 'results' && item.renderer === 'web_search' ? historicalToolName(item.tool_name ?? '').startsWith('okf_') ? 'web_search' : 'web_operation' : '';
      return presented.detailBlocks.filter(block => block.kind === kind) as FlowerNonTerminalDetailBlock[];
    });
    return <For each={blocks()}>{block => <ActivityDetailBlock block={block} media={fieldProps.media} fileHeader={block.kind === 'file_diff'} />}</For>;
  };

  const { activityTitle, changeStats, argumentPreviewHeading, argumentPreviewRow, thinkingHeading, renderToolHeading: toolHeading } = createFlowerToolHeadings(copy, livePresentationConfirmed, reducedMotionPreferred, activityClockNow);

  // Floating-window resize callbacks read this accessor outside a reactive
  // owner. Create its computation here, not inside a compiled JSX getter.
  const subagentViewportLeftInset = createMemo(() => historyNavigation() && presentation() === 'full' && !navigationOverlay() && threadNavigationOpen() ? threadRailWidth() + 12 : 12);

  const activityRow = (
    messageID: Accessor<string>,
    blockIndex: Accessor<number>,
    timeline: Accessor<FlowerActivityTimelineBlock>,
    item: Accessor<FlowerActivityItem>,
    viewportScope: FlowerScrollTailController,
    media: ReturnType<typeof createThreadMedia> | undefined,
    committed?: { identity: string; reader: typeof surfaceActivityFields; node: Accessor<ReadingNode>; bindTitle?: (element: HTMLElement) => void },
  ) => {
    const privateRow = useContext(PrivateActivityScope);
    const confirmed = privateRow?.confirmed ?? livePresentationConfirmed;
    const connection = () => privateRow?.connection() ?? liveSyncState().connectionEpoch;
    const summaries = () => !privateRow && timeline().thread_id === selectedThreadID() ? selectedSubagentSummaries() ?? [] : [];
    const title = item;
    const activityFields = committed?.reader ?? privateRow?.reader ?? surfaceActivityFields;
    const disclosureKey = createMemo(() => committed?.identity ?? activityItemKey(messageID(), timeline(), title()));
    const staticTool = useStaticFlowerToolRow();
    const [visible, setVisible] = createSignal(false);
    let activityNode!: HTMLDivElement;
    const disclosureControl = createFlowerActivityDisclosureController({
      manualOpen: () => openActivityRuns()[disclosureKey()],
      defaultOpen: () => !committed && isSavedComputerScreenshot(item()),
      onManualOpenChange: (open) => {
        const key = disclosureKey();
        setOpenActivityRuns((current) => ({ ...current, [key]: open }));
      },
    });
    const [selectedTool, setSelectedTool] = createSignal<FlowerActivityItem>();
    const [toolReadError, setToolReadError] = createSignal(false);
    const [toolRetry, setToolRetry] = createSignal(0);
    createEffect(() => {
      if (!committed) return;
      const node = committed.node();
      const thread = timeline().thread_id;
      toolRetry(); setSelectedTool(undefined); setToolReadError(false);
      if (!disclosureControl.open() || !thread) return;
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      void readToolFields(activityFields, thread, node, controller.signal).then(value => {
        if (!controller.signal.aborted) setSelectedTool(value);
      }, () => { if (!controller.signal.aborted) setToolReadError(true); });
    });
    const [targetHover, setTargetHover] = createSignal(false);
    const [targetFocus, setTargetFocus] = createSignal(false);
    const [toolTargets, setToolTargets] = createSignal<FlowerActivityItem['target_refs']>();
    const [targetsFailed, setTargetsFailed] = createSignal(false);
    const targetRequested = createMemo(() => targetFocus() || disclosureControl.open() ? 'now' : targetHover() ? 'hover' : undefined);
    createEffect(() => {
      if (!committed || !targetRequested() || untrack(toolTargets)) return;
      const node = committed.node();
      const selection = node.tool && readingToolTargetSelection(node.tool);
      const thread = timeline().thread_id;
      if (!thread || !selection) return;
      toolRetry();
      setTargetsFailed(false);
      const controller = new AbortController();
      const load = () => void readToolTargets(activityFields, thread, node, selection, controller.signal).then(targets => {
        if (!controller.signal.aborted) setToolTargets(targets);
      }, () => { if (!controller.signal.aborted) setTargetsFailed(true); });
      const timer = targetRequested() === 'hover' ? setTimeout(load, 180) : undefined;
      if (!timer) load();
      onCleanup(() => { clearTimeout(timer); controller.abort(); });
    });
    item = createMemo(() => {
      const source = selectedTool() ?? title();
      const targets = toolTargets();
      return targets?.length ? { ...source, target_refs: targets } : source;
    });
    const subagentOperation = () => item().renderer === 'subagent' || item().renderer === 'subagent_operation';
    const compactReports = () => historicalToolName(item().tool_name ?? '') === 'subagent_read_events';
    const needsVisibility = createMemo(() => disclosureControl.open() || !committed && Boolean(item().field_summary && (subagentOperation() || compactReports())));
    // Template refs run before adoption into the live document. Chromium can
    // retain observers registered against that inert template document even
    // after disconnect; observe only once the row has mounted.
    onMount(() => createEffect(() => {
      if (!needsVisibility()) return;
      let active = true;
      const observer = new IntersectionObserver(entries => {
        if (active) setVisible(entries.at(-1)?.isIntersecting ?? false);
      });
      observer.observe(activityNode);
      onCleanup(() => { active = false; observer.disconnect(); setVisible(false); });
    }));
    const fieldPresentation = createActivityFieldPresentation({ reader: activityFields, item, itemID: messageID,
      threadID: () => timeline().thread_id ?? '',
      execution: () => [timeline().run_id ?? '', timeline().turn_id ?? ''],
      active: visible,
      connection: () => connection(),
    });
    const presentation = createMemo<FlowerActivityPresentation>((previous) => retainEqualValue(previous, presentTool(fieldPresentation.item(), summaries())));
    const pendingApprovalCommand = createMemo(() => privateRow ? undefined : pendingApprovalCommandForActivityItem(item(), selectedApprovalActions()));
    const displayTitle = createMemo<FlowerActivityTitle>(() => {
      const command = pendingApprovalCommand();
      return command && item().renderer !== 'terminal' && presentation().title.kind !== 'command'
        ? { kind: 'command', command }
        : presentation().title;
    });
    const terminalDisclosure = createMemo(() => presentation().detailBlocks.some((block) => block.kind === 'terminal_output'));
    const awaitingImageTarget = createMemo(() => committed && historicalToolName(title().tool_name ?? '') === 'image_read' && !toolTargets());
    const detailKeys = createMemo(() => presentation().detailBlocks.filter(block => !(awaitingImageTarget() && block.kind === 'structured_rows'
      && block.section === 'results' && !block.rows.length && !item().field_summary?.has_error)).map((block) => `${disclosureKey()}:${block.kind}:${block.kind === 'structured_rows' ? block.section ?? '' : ''}`));
    const detailsByKey = createMemo(() => {
      const blocks = presentation().detailBlocks;
      return new Map<string, FlowerActivityDetailBlock>(blocks.map((block) => [`${disclosureKey()}:${block.kind}:${block.kind === 'structured_rows' ? block.section ?? '' : ''}`, block]));
    });
    const fieldCollections = createMemo(() => item().field_summary?.fields.filter(field => field.kind === 'array'
      && (field.path === '/payload/rows' || field.path === '/payload/inputs') && (field.count ?? 0) > 0) ?? []);
    const otherFieldCollections = createMemo(() => item().field_summary?.fields.filter(field => field.kind === 'array'
      && ['/payload/results', '/payload/mutations', '/payload/items', '/payload/questions', '/payload/targets'].includes(field.path)
      && (field.count ?? 0) > 0) ?? []);
    const fieldGoal = createMemo(() => historicalToolName(item().tool_name ?? '') === 'goal_manage'
      && Boolean(item().field_summary?.fields.some(field => field.path === '/payload/goal' && field.kind === 'object')));
    const hasDetails = createMemo(() => presentation().detailBlocks.length > 0 || fieldCollections().length > 0 || otherFieldCollections().length > 0 || fieldGoal());
    // The field summary fixes placement before either request completes. Keep
    // one reader mounted here as its target and parent membership arrive.
    const inlineSubagentField = createMemo(() => subagentOperation()
      ? otherFieldCollections().find(field => field.path === '/payload/targets' && field.count === 1) : undefined);
    const renderFieldCollections = (inline = false) => <For each={otherFieldCollections()
      .filter(field => (field.path === inlineSubagentField()?.path) === inline).map(field => field.path)}>{path => {
      const field = createMemo(() => otherFieldCollections().find(value => value.path === path)!);
      return <ActivityFieldRows reader={activityFields} threadID={timeline().thread_id ?? ''} itemID={messageID()}
        item={fieldPresentation.item()} field={field()} section="results" copy={copy().chat} revision={item().field_summary?.version} inline={inline}
        active={visible() && (open() || subagentOperation() || compactReports())} connection={connection()}
        renderValue={value => <FieldCollectionValue value={value} path={path} item={fieldPresentation.item()} media={media?.()}
          subagentSummaries={summaries()} />} />;
    }}</For>;

    const inlineSubagent = createMemo(() => presentation().detailBlocks.find((block) => (
      block.kind === 'subagents' && block.subagents.items.length === 1
    )));
    const subagentReadHint = () => {
      const rawAction = item().payload?.action;
      const action = typeof rawAction === 'string' ? rawAction : '';
      return subagentOperation() && (action === 'status' || action === 'inspect') ? subagentsCopy().activity.hints[action] : undefined;
    };
    const expandable = createMemo(() => Boolean(committed) || !staticTool() && (item().body_pending || !compactReports() && !subagentOperation() && ((presentation().suppressEmptyDisclosure
      || item().renderer === 'web_search' && !historicalToolName(item().tool_name ?? '').startsWith('okf_')) ? hasDetails() : item().kind === 'tool' || hasDetails())));
    const open = () => expandable() && disclosureControl.open();
    createEffect(() => {
      void connection();
      if (privateRow || !visible() || !open() || !item().body_pending) return;
      const tid = timeline().thread_id ?? '';
      const id = messageID();
      const controller = new AbortController();
      untrack(() => loadHistoryItem(tid, id, controller.signal, viewportScope));
      onCleanup(() => controller.abort());
    });
    const threadPreviewTool = () => !privateRow && item().status === 'success' && ['thread_query', 'content_read', 'thread_read', 'threads.aggregate'].includes(historicalToolName(item().tool_name ?? '')) && Boolean(props.adapter.loadToolPreview);
    const savedOutputRequest = createMemo(() => {
      if (privateRow || !props.adapter.loadToolPreview || !['success', 'error', 'unknown', 'canceled'].includes(item().status) || !item().tool_name) return undefined;
      const request = { thread_id: trimString(timeline().thread_id), turn_id: trimString(timeline().turn_id), run_id: trimString(timeline().run_id), tool_call_id: trimString(item().tool_id) };
      return Object.values(request).every(Boolean) ? request : undefined;
    }, undefined, { equals: (a, b) => a?.thread_id === b?.thread_id && a?.turn_id === b?.turn_id && a?.run_id === b?.run_id && a?.tool_call_id === b?.tool_call_id });
    const [previewRequest, setPreviewRequest] = createSignal<FlowerToolPreviewRequest>();
    const [retainedToolPreview, setRetainedToolPreview] = createSignal<{ request: FlowerToolPreviewRequest; value: FlowerToolPreview }>();
    let previewLoad = 0;
    const [toolPreview, { refetch: reloadToolPreview }] = createResource(previewRequest, async request => {
      const attempt = ++previewLoad;
      const value = await props.adapter.loadToolPreview!(request);
      if (attempt === previewLoad && request === untrack(previewRequest)) setRetainedToolPreview({ request, value });
      return value;
    });
    createEffect(on(disclosureKey, () => setPreviewRequest(undefined)));
    createEffect(() => {
      if (!visible() || !open() || !threadPreviewTool()) return;
      const request = {
        thread_id: trimString(timeline().thread_id),
        turn_id: trimString(timeline().turn_id), run_id: trimString(timeline().run_id), tool_call_id: trimString(item().tool_id),
      };
      if (!Object.values(request).every(Boolean)) return;
      if (JSON.stringify(untrack(previewRequest)) !== JSON.stringify(request)) setPreviewRequest(request);
    });

    let toggleButtonRef: HTMLButtonElement | undefined;
    let detailPanelRef: HTMLDivElement | undefined;
    const staticActivityRef = (node: HTMLDivElement) => {
      const focused = deepActiveElement(document);
      if (focused !== toggleButtonRef && !detailPanelRef?.contains(focused)) return;
      queueMicrotask(() => {
        if (node.isConnected && (deepActiveElement(document) === focused || deepActiveElement(document) === document.body)) node.focus({ preventScroll: true });
      });
    };
    onCleanup(() => { if (toggleButtonRef) viewportScope.releaseDisclosure(toggleButtonRef); });
    const toggleDisclosure = () => {
      if (toggleButtonRef) viewportScope.activateDisclosure(toggleButtonRef);
      disclosureControl.toggle();
    };
    const disclosure = createFlowerActivityDisclosureMotion(open, {
      reducedMotion: () => viewportScope.isPreparing() || reducedMotionPreferred(),
      onLayoutFrame: viewportScope.measureAfterLayout,
      onMotionEnd: () => { if (toggleButtonRef) viewportScope.finishDisclosure(toggleButtonRef); },
      onBeforeClose: () => {
        if (detailPanelRef?.contains(deepActiveElement(document))) toggleButtonRef?.focus({ preventScroll: true });
      },
    });
    const rowFileAction = createMemo(() => presentation().primaryAction ?? null);
    const rowAttachmentPreviewTarget = createMemo(() => {
      const title = presentation().title;
      return title.kind === 'file' && title.verb === 'Read'
        ? attachmentPreviewTargetForActivity(item(), timeline(), title.display_name)
        : null;
    });
    const webOperation = createMemo(() => {
      const title = presentation().title;
      return title.kind === 'web_search' ? title.operation : undefined;
    });
    const displayStatus = createMemo(() => item().status);
    const progressShimmer = createMemo(() => {
      const value = item();
      const subagentWait = subagentOperation() && value.payload?.action === 'wait'
        && (value.status === 'running' || value.status === 'waiting');
      return confirmed() && (value.status === 'running' || subagentWait);
    });
    const controlError = createMemo(() => (
      item().kind === 'control'
      && trimString(item().metadata?.control_error_code) === 'control_error'
    ));
    const duration = createMemo(() => {
      const value = item();
      if (historicalToolName(value.tool_name ?? '') === 'goal_manage') return '';
      const start = value.started_at_unix_ms;
      if (!start) return '';
      const end = value.ended_at_unix_ms;
      if (end) return formatActivityDuration(end - start);
      if (value.status !== 'running' && value.status !== 'waiting') return '';
      return formatActivityDuration(activityClockNow() - start);
    });
    // Keep the title and its arrival animation when results make the row expandable.
    const Icon = () => <span class="flower-activity-inline-icon"><FlowerToolIcon toolName={item().tool_name} source={item().metadata?.source} webOperation={webOperation()} running={confirmed() && displayStatus() === 'running'} reducedMotion={reducedMotionPreferred()} /></span>;
    const Title = () => {
      const reveal = useFlowerActivityTitleReveal(disclosureKey, () => !['pending', 'running', 'success'].includes(item().status) || Boolean(item().requires_approval || item().approval_state));
      return <span ref={element => { reveal.bind(element); committed?.bindTitle?.(element); }} class="flower-activity-inline-title" data-floe-progress-shimmer={progressShimmer() && !reveal.revealing() ? 'text' : undefined}>{activityTitle(displayTitle(), presentation().fileVerbLabel)}</span>;
    };
    const Duration = () => <Show when={duration()}>{value => <span class="flower-activity-inline-duration">{value()}</span>}</Show>;
    const activityRowContent = (
      <>
        <FlowerSequenceHeadingPart><Icon /></FlowerSequenceHeadingPart>
        <div class="flower-activity-inline-copy">
          <FlowerSequenceHeadingPart><Title /></FlowerSequenceHeadingPart>
          <Show when={item().requires_approval || item().approval_state}>
            <span class="flower-activity-inline-detail">{copy().chat.toolApprovalState(item().approval_state ? copy().chat.toolApprovalStates[item().approval_state!] : copy().chat.approvalUnknown)}</span>
          </Show>
          <Show when={presentation().subagentThreadIDs?.length}>
            <span class="flower-activity-report-sources">
              <For each={presentation().subagentThreadIDs}>{threadID => {
                const name = () => summaries().find(child => child.thread_id === threadID)?.task_name || threadID;
                return <span class="flower-activity-report-source" data-flower-report-source={threadID} role="img" aria-label={name()} title={name()}>
                  <SubagentAvatar threadID={threadID} />
                </span>;
              }}</For>
            </span>
          </Show>
          <Show when={inlineSubagent()}>{(block) => (
            <ActivityDetailBlock media={media?.()} block={block() as FlowerNonTerminalDetailBlock} />
          )}</Show>
          {renderFieldCollections(true)}
          <Show when={!subagentOperation() && presentation().meta}>
            {(meta) => <span class="flower-activity-inline-detail">{meta()}</span>}
          </Show>
          <Show when={displayStatus() === 'unknown' && (subagentOperation() || presentation().meta !== copy().chat.toolStatuses.unknown)}>
            <span class="flower-activity-inline-detail">{copy().chat.toolStatuses.unknown}</span>
          </Show>
          <Show when={displayStatus() === 'canceled' && (subagentOperation() || presentation().meta !== copy().chat.toolStatuses.canceled)}>
            <FlowerSequenceHeadingPart><span class="flower-activity-inline-detail">{copy().chat.toolStatuses.canceled}</span></FlowerSequenceHeadingPart>
          </Show>
          <FlowerSequenceHeadingPart>{changeStats(() => item().argument_preview ?? presentation().changeStats, () => item().argument_preview !== undefined)}</FlowerSequenceHeadingPart>
        </div>
        <FlowerSequenceHeadingPart><Duration /></FlowerSequenceHeadingPart>
        <Show when={expandable()}>
          <ChevronRight class="flower-activity-inline-chevron h-3.5 w-3.5" aria-hidden="true" />
        </Show>
      </>
    );
    return (
      <div
        ref={activityNode}
        class={cn('flower-activity-inline-row', historicalToolName(item().tool_name ?? '') === 'goal_manage' && 'flower-activity-inline-row-goal', `flower-activity-inline-row-${computerObservationInterruption(item()) ? 'interrupted' : displayStatus()}`, historicalToolName(item().tool_name ?? '') === 'subagent_read_events' && 'flower-activity-inline-row-reports', item().renderer === 'web_search' && 'flower-activity-inline-row-web-search', subagentOperation() && 'flower-activity-inline-row-subagents', (inlineSubagent() || inlineSubagentField()) && 'flower-activity-inline-row-single-subagent')}
        data-flower-activity-item-id={item().item_id}
        data-flower-file-read={presentation().title.kind === 'file' && historicalToolName(item().tool_name ?? '') === 'file_read' ? 'true' : undefined}
        title={subagentReadHint()}
        aria-description={subagentReadHint()}
        data-flower-activity-status={displayStatus()}
        data-flower-activity-presentation={computerObservationInterruption(item()) ? 'observation_interrupted' : undefined}
        data-flower-activity-active={progressShimmer() ? 'true' : undefined}
        data-flower-activity-approval-state={item().approval_state}
        data-flower-control-error={controlError() ? 'true' : undefined}
        data-state={disclosure.state()}
        aria-label={subagentOperation() ? presentation().label : historicalToolName(item().tool_name ?? '') === 'goal_manage' ? presentation().label + (presentation().meta ? ': ' + presentation().meta : '') : compactReports() ? presentation().label + ': ' + copy().chat.toolStatuses[displayStatus()] : privateRow ? [presentation().label, copy().chat.toolStatuses[displayStatus()]].join('. ') : activityItemAriaLabel(item())}
      >
        <div class="flower-activity-inline-line" onPointerEnter={() => setTargetHover(true)} onPointerLeave={() => setTargetHover(false)}
          onFocusIn={() => setTargetFocus(true)} onFocusOut={() => setTargetFocus(false)}>
          <Show
            when={expandable()}
            fallback={<div ref={staticActivityRef} tabindex={-1} class="flower-activity-inline-button flower-activity-inline-button-static">{activityRowContent}</div>}
          >
            <button
              ref={toggleButtonRef}
              data-flower-disclosure-trigger
              type="button"
              class="flower-activity-inline-button"
              aria-expanded={open()}
              data-flower-manual-open={openActivityRuns()[disclosureKey()] === true ? 'true' : undefined}
              aria-controls={`flower-activity-detail-${disclosureKey()}`}
              onClick={toggleDisclosure}
            >
              {activityRowContent}
            </button>
          </Show>
          {fileActionButtons(rowFileAction, rowAttachmentPreviewTarget)}
        </div>
        <Show when={!committed && (subagentOperation() || compactReports())}>
          {renderFieldCollections()}
          <For each={detailKeys().filter((key) => detailsByKey().get(key) !== inlineSubagent())}>{(key) => {
            const block = createMemo(() => detailsByKey().get(key)!);
            return <ActivityDetailBlock media={media?.()} block={block() as FlowerNonTerminalDetailBlock} />;
          }}</For>
        </Show>
        <Show when={disclosure.mounted()}>
          <div
            ref={(node) => {
              detailPanelRef = node;
              disclosure.bindViewport(node);
            }}
            id={`flower-activity-detail-${disclosureKey()}`}
            class="flower-activity-inline-details"
            data-state={disclosure.state()}
            style={{ height: disclosure.height() }}
          >
            <div class="flower-activity-inline-details-clip">
              <div
                ref={disclosure.bindContent}
                class={cn(
                  'flower-activity-inline-details-content',
                  terminalDisclosure() && 'flower-activity-inline-details-content-terminal',
                )}
              >
                <Show when={committed && !selectedTool()}><Show when={toolReadError()} fallback={<HistoryReadPending />}><Button size="sm" variant="ghost" onClick={() => setToolRetry(value => value + 1)}>{copy().chat.handlerRetry}</Button></Show></Show>
                <Show when={item().body_pending}>{historyBodyControl(() => timeline().thread_id ?? '', messageID)}</Show>
                <Show when={targetsFailed()}><Button size="sm" variant="ghost" onClick={() => setToolRetry(value => value + 1)}>{copy().chat.toolActivity.reloadDetails}</Button></Show>
                <Show when={selectedTool() && awaitingImageTarget() && !targetsFailed()}><HistoryReadPending /></Show>
                <Show when={fieldPresentation.failed()}><div class="flower-activity-detail-recovery" role="status">
                  <span>{item().renderer === 'file' ? copy().chat.toolActivity.detailUnavailable : copy().chat.history.failed}</span>
                  <Show when={fieldPresentation.failed() === 'retryable'}><Button size="sm" variant="ghost" disabled={fieldPresentation.loading()} onClick={fieldPresentation.retry}>{item().renderer === 'file' ? copy().chat.toolActivity.reloadDetails : copy().chat.handlerRetry}</Button></Show>
                </div></Show>
                <Show when={item().approval_state === 'rejected' && !terminalDisclosure()}>
                  <div class="flower-activity-approval-rejected-detail">
                    {copy().chat.toolApprovalRejectedDetail}
                  </div>
                </Show>
                <Show when={threadPreviewTool() && previewRequest()} fallback={null}>
                  <FlowerThreadToolPreview preview={retainedToolPreview()?.request === previewRequest() ? retainedToolPreview()?.value : undefined} loading={toolPreview.loading}
                    failed={Boolean(toolPreview.error)} retry={() => { void reloadToolPreview(); }} copy={copy().chat} />
                </Show>
                <Show when={!threadPreviewTool() || !previewRequest()}>
                  <Show when={(!committed || selectedTool()) && !hasDetails() && !item().body_pending && !(item().renderer === 'file' && item().field_summary && (!fieldPresentation.sourcePayload() || fieldPresentation.failed()))}>
                    <div class="flower-activity-empty-detail">
                      <p>{trimString(item().description) || presentation().label}</p>
                      <p>{copy().chat.toolStatuses[item().status]}</p>
                      <p class="flower-activity-empty-detail-hint">
                        {item().status === 'pending' || item().status === 'running' || item().status === 'waiting'
                          ? copy().chat.toolActivityDetailsPending
                          : item().renderer === 'patch' && item().status === 'success'
                          ? copy().chat.toolActivityEditDetailsUnavailable
                          : copy().chat.toolActivityNoAdditionalDetails}
                      </p>
                    </div>
                  </Show>
                  {renderFieldCollections()}
                  <Show when={fieldGoal()}>
                    <div class="flower-goal-review-body">
                      <For each={['text', 'evidence']}>{name => <Show when={fieldPresentation.field('/payload/goal/' + name)}>{field =>
                        <ActivityFieldText reader={activityFields} threadID={timeline().thread_id ?? ''} itemID={messageID()}
                          field={field()} label={copy().chat.goalTitle} loadingLabel={copy().chat.history.loading}
                          failedLabel={copy().chat.history.failed} active={visible() && open()}
                          connection={connection()} viewportClass={'flower-goal-review-' + name} />
                      }</Show>}</For>
                    </div>
                  </Show>
                  <For each={['results', 'inputs'] as const}>{section => {
                    const field = createMemo(() => section === 'inputs' && historicalToolName(item().tool_name ?? '') === 'file_read_many'
                      && fieldCollections().some(value => value.path === '/payload/rows') ? undefined
                      : fieldCollections().find(value => value.path === (section === 'inputs' ? '/payload/inputs' : '/payload/rows')));
                    return <Show when={field()}>{selected => <ActivityFieldRows reader={activityFields}
                      threadID={timeline().thread_id ?? ''} itemID={messageID()} item={item()} field={selected()}
                      section={section} copy={copy().chat} revision={item().field_summary?.version}
                      active={visible() && open()} connection={connection()}
                      renderTargetActions={target => fileActionButtons(() => ({ path: target.path ?? '', target_kind: target.kind,
                        display_name: target.label, can_preview: target.kind === 'file', can_browse_directory: true }))} />}</Show>;
                  }}</For>
                  {/* Keep the script input in a stable section when new results arrive. */}
                  <For each={['results', 'inputs', 'error'] as const}>{section => <div class="flower-activity-detail-section"><For each={detailKeys().filter(key => {
                    const block = detailsByKey().get(key);
                    return (block?.kind === 'error' ? 'error' : block?.kind === 'structured_rows' && block.section === 'inputs' ? 'inputs' : 'results') === section;
                  })}>
                    {(detailKey) => {
                      const block = createMemo(() => detailsByKey().get(detailKey)!);
                      const terminalBlock = createMemo(() => (
                        block().kind === 'terminal_output'
                          ? block() as Extract<FlowerActivityDetailBlock, { kind: 'terminal_output' }>
                          : null
                      ));
                      return (
                        <>
                          <Show when={terminalBlock()}>
                            {(value) => (
                              <TerminalOutputBlock
                                reader={activityFields}
                                context={() => ({
                                  ownerThreadID: privateRow?.threadID ?? trimString(selectedThreadID()),
                                  renderThreadID: privateRow?.threadID ?? (trimString(timeline().thread_id) || trimString(selectedThreadID())),
                                  runID: trimString(timeline().run_id),
                                  turnID: trimString(timeline().turn_id),
                                  messageID: messageID(),
                                  blockIndex: blockIndex(),
                                  itemID: trimString(item().item_id),
                                  toolID: trimString(item().tool_id),
                                })}
                                block={value}
                                canonicalStatus={() => item().status}
                                approvalState={() => item().approval_state}
                                failureDetailPresent={() => presentation().detailBlocks.some(block => block.kind === 'error')}
                                outputField={() => fieldPresentation.field('/payload/output')}
                                outputFieldLastSeq={() => Number(fieldPresentation.sourcePayload()?.last_seq ?? 0)}
                                pendingOutput={() => fieldPresentation.sourcePayload() === undefined && Boolean(item().field_summary)}
                                deferredOutput={() => Boolean(fieldPresentation.field('/payload/output'))}
                                detailActive={() => visible() && open()}
                                outputRequest={savedOutputRequest}
                              />
                            )}
                          </Show>
                          <Show when={!terminalBlock()}>
                            <ActivityDetailBlock media={media?.()} itemID={committed?.node().key.id} block={block() as FlowerNonTerminalDetailBlock} />
                          </Show>
                        </>
                      );
                    }}
                  </For></div>}</For>
                  <Show when={!terminalDisclosure() && savedOutputRequest()} keyed>{request =>
                    <FlowerRetainedOutput request={request} load={props.adapter.loadToolPreview!} active={visible() && open()} copy={copy().chat} />
                  }</Show>
                </Show>
              </div>
            </div>
          </div>
        </Show>
      </div>
    );
  };

  const activityBlock = (
    messageID: Accessor<string>,
    blockIndex: Accessor<number>,
    block: Accessor<FlowerActivityTimelineBlock | null>,
    preview: Accessor<FlowerToolCallPreviewBlock | null>,
    viewportScope: FlowerScrollTailController,
    media: ReturnType<typeof createThreadMedia>,
  ) => {
    const visibleItems = createMemo(() => block()?.items.filter(activityItemVisible) ?? []);
    const visibleItemsByKey = createMemo(() => new Map(visibleItems().map(item => [activityItemKey(messageID(), block()!, item), item])));
    const visibleItemKeys = createMemo(() => preview()
      ? [flowerToolCallPreviewIdentity(preview()!.call)] : [...visibleItemsByKey().keys()]);
    return (
      <Show when={visibleItemKeys().length > 0}>
        <div class={cn("flower-activity-inline", visibleItems().length > 0 && visibleItems().every(item => historicalToolName(item.tool_name ?? "") === "goal_manage") && "flower-activity-inline-goal")} data-flower-activity-run-id={block()?.run_id ?? preview()?.call.run_id}>
          <For each={visibleItemKeys()}>
            {(itemKey) => {
              const visibleItem = createMemo(() => visibleItemsByKey().get(itemKey) ?? null);
              return <FlowerToolSequenceNode nodeKey={itemKey} tool={visibleItem()?.kind === 'tool' || visibleItem()?.kind === 'hosted_tool' || Boolean(preview())}>
                <Show when={visibleItemKeys()[0] === itemKey}>{sequenceHistoryGap(messageID, viewportScope)}</Show>
                <Show when={visibleItem()} fallback={<Show when={preview()}>{argumentPreviewRow}</Show>}>
                  {(item) => activityRow(messageID, blockIndex, () => block()!, item, viewportScope, media)}
                </Show>
              </FlowerToolSequenceNode>;
            }}
          </For>
        </div>
      </Show>
    );
  };

  const selectedTurnEnds = createFlowerTurnEndSubscriptions(selectedThread);
  const childTurnEnds = createFlowerTurnEndSubscriptions(subagentDetailThread);
  const messageContentBubble = (
    message: Accessor<FlowerChatMessage>,
    block: Accessor<Extract<FlowerRenderableMessageBlock, { type: 'content' }>>,
    streaming: Accessor<boolean>,
    showAnswerFooter: Accessor<boolean>,
    copyText: Accessor<string>,
    thread: Accessor<FlowerThreadSnapshot | null | undefined>,
    media: ReturnType<typeof createThreadMedia>,
    viewportScope: FlowerScrollTailController,
    bindThinkingElement: (element: HTMLDivElement | undefined) => void,
    formattedUser?: Accessor<boolean>,
  ) => {
    const markdown = createMemo(() => block().block_type === 'markdown');
    const thinking = createMemo(() => block().block_type === 'thinking');
    const thinkingLive = createMemo(() => thinking() && message().live === true);
    const thinkingElapsed = createMemo(() => {
      const timing = message().thinking_timing;
      if (!timing) return thinkingLive() ? '' : copy().chat.thinkingTimingUnavailable;
      const endedAt = timing.ended_at_ms ?? (thinkingLive() ? activityClockNow() : undefined);
      if (endedAt === undefined) return copy().chat.thinkingTimingUnavailable;
      const elapsed = Math.max(0, endedAt - timing.started_at_ms);
      return elapsed < 1 ? '<1ms' : formatActivityDuration(elapsed);
    });
    const reading = useReadingMessageOwner();
    const turnEnd = createMemo(() => reading ? () => reading.document.turn(reading.parent, reading.node.turn_id ?? '')?.ended_at : (viewportScope === transcriptScroll ? selectedTurnEnds : childTurnEnds)(thread()?.thread_id, message().turn_id));
    const lifetime = new AbortController();
    onCleanup(() => lifetime.abort());
    const answerTime = createMemo(() => {
      const timestamp = turnEnd()();
      const ended = timestamp ? Date.parse(timestamp) : NaN;
      return Number.isFinite(ended) ? ended : message().created_at_ms;
    });
    const AnswerFooter: Component = () => <Show when={showAnswerFooter()}>
      <FlowerAnswerActions
        copyButton={<MessageCopyButton message={message()} text={copyText()} pending={Boolean(message().body_pending)} placement="assistant" />}
        timestamp={answerTime()}
        exportLabel={copy().chat.exportAnswerHTML} exportedLabel={copy().chat.answerExported}
        forkLabel={copy().chat.forkFromAnswer} forkBusyLabel={copy().threadList.forkCreating}
        settled={message().status === 'complete' && message().live !== true}
        bodyPending={Boolean(message().body_pending) && !reading?.node.item?.body}
        forkBusy={threadActionBusy() !== null}
        onExport={async () => {
          try {
            const full = reading && (reading.node.item?.body || reading.node.item?.deferred?.sources) ? await readActionMessage(reading, lifetime.signal, true) : undefined;
            lifetime.signal.throwIfAborted();
            const answer = full?.message ?? message();
            await downloadFlowerAnswer(flowerAnswerHTML({ content: answer.content, blocks: answer.blocks, sources: answer.sources ?? block().sources ?? [], title: thread()?.title || 'Flower', timestamp: answerTime(), sourcesLabel: copy().chat.citationSources, unavailableLabel: copy().chat.citationUnavailable }), answerTime(), props.adapter.exportFile);
            return true;
          } catch (error) { if (!lifetime.signal.aborted) notifyThreadActionError(getErrorMessage(error)); return false; }
        }}
        onFork={forkAction() && thread() && thread()?.status !== 'read_only' ? () => {
          const current = thread();
          const item = current ? projectFlowerThreadListItem(current, copy().threadList.untitled) : undefined;
          if (item) void handleThreadMenuAction('fork', item, undefined, message().id);
        } : undefined}
      />
    </Show>;
    const assistantCopyLayout = createMemo(() => message().role === 'assistant' && block().block_type !== 'thinking');
    const RangeBody: Component = () => {
      const boundary = (direction: 'before' | 'after') => historyProseBoundary(() => reading!.threadID, viewportScope, reading!.node.key.id, direction,
        signal => requestReadingText(reading!, direction, signal, 'visible'));
      return <FlowerReadingRangeBody markdown={message().role !== 'user' && markdown()} formatLabel={copy().chat.history.expand}
        boundary={boundary} footer={<Show when={assistantCopyLayout()}><AnswerFooter /></Show>} />;
    };
    const ContentBody: Component = () => (
      <Show when={reading?.node.textRange} fallback={<CompleteContentBody />}><RangeBody /></Show>
    );
    const CompleteContentBody: Component = () => (
      <Show when={thinking() && message().body_pending?.kind === 'text' && !message().live && !message().body_pending?.retained}
        fallback={<MarkdownBody />}>
        {historyBodyControl(() => thread()?.thread_id ?? '', () => message().id)}
      </Show>
    );
    const MarkdownBody: Component = () => (
      <Show
        when={markdown() && (message().role !== 'user' || formattedUser?.())}
        fallback={<><span class="flower-message-plain-text">{block().content}</span><AnswerFooter /></>}
      >
        <FlowerMarkdownBlock diagramLabels={copy().chat.diagram}
          content={block().content}
          userLineBreaks={message().role === 'user'}
          textSource={message().text_source}
          footer={assistantCopyLayout() ? <AnswerFooter /> : undefined}
          sources={message().role === 'assistant' ? block().sources : undefined}
          citationLabels={message().role === 'assistant' ? { sources: copy().chat.citationSources, unavailable: copy().chat.citationUnavailable } : undefined}
          streaming={streaming()}
          mediaLabels={message().role === 'assistant' ? copy().chat.media : undefined}
          mediaEnabled={message().role === 'assistant'}
          linkDirectory={thread()?.working_dir}
          messageLink={assistantCopyLayout() ? props.adapter.messageLink : undefined}
          htmlPreviews={props.embeddedConversation?.htmlPreviews}
          resolveSourceIcon={props.adapter.resolveSourceIcon}
          resolveMedia={media().resolve}
          onOpenMediaLink={media().openLink}
          onOpenMediaLinkError={error => notifyThreadActionError(getErrorMessage(error))}
          copyCodeLabel={copy().chat.copyCode}
          codeCopiedLabel={copy().chat.codeCopied}
        />
      </Show>
    );

    const StableContentBody: Component = () => (
      <Show
        when={assistantCopyLayout()}
        fallback={<ContentBody />}
      >
        <div class="flower-message-assistant-copy-line">
          <div class="flower-message-assistant-copy-body">
            <ContentBody />
          </div>
        </div>
      </Show>
    );

    return (
      <Show
        when={thinking()}
        fallback={(
          <FlowerMessageBubble data-flower-selectable-passage={viewportScope === transcriptScroll && isSettledPassage(message(), reading?.node) ? '' : undefined}
            user={message().role === 'user'} streaming={streaming()}>
            <StableContentBody />
          </FlowerMessageBubble>
        )}
      >
        <FlowerToolSequenceNode nodeKey={block().key}>
          {!reading && sequenceHistoryGap(() => message().id, viewportScope)}
          <FlowerThinkingDisclosure
            bindElement={bindThinkingElement}
            scroll={viewportScope}
            reducedMotion={reducedMotionPreferred}
            contentID={block().key}
            manualExpanded={() => expandedDetails[detailDisclosureKey(message().thread_id ?? '', 'thinking', block().key)]}
            onManualExpanded={expanded => setExpandedDetails(detailDisclosureKey(message().thread_id ?? '', 'thinking', block().key), expanded)}
            content={() => block().content}
            live={thinkingLive}
            liveConfirmed={livePresentationConfirmed}
            elapsed={thinkingElapsed}
            elapsedTitle={() => message().thinking_timing?.source === 'runtime' ? copy().chat.thinkingTimingDescription
              : message().thinking_timing ? copy().chat.thinkingTimingObservedDescription : copy().chat.thinkingTimingUnavailableDescription}
            label={() => thinkingLive() && livePresentationConfirmed() ? copy().chat.thinkingActiveLabel : copy().chat.thinkingLabel}
            expandLabel={() => copy().chat.expandThinking}
            collapseLabel={() => copy().chat.collapseThinking}
            contentBody={ContentBody}
            bodyBusy={message().body_pending?.kind === 'text' && !message().live && !message().body_pending?.retained && historyBodyState(thread()?.thread_id ?? '', message().id) === 'loading'}
          />
        </FlowerToolSequenceNode>
      </Show>
    );
  };

  const answerFooterBlockKey = (blocks: readonly FlowerRenderableMessageBlock[], pendingText: boolean): string => {
    for (let index = blocks.length - 1; index >= 0; index -= 1) {
      const block = blocks[index];
      if (block?.type === 'content' && block.block_type !== 'thinking' && (pendingText || trimString(block.content))) return block.key;
    }
    return '';
  };

  const lastContentBlockKey = (blocks: readonly FlowerRenderableMessageBlock[]): string => {
    for (let index = blocks.length - 1; index >= 0; index -= 1) {
      const block = blocks[index];
      if (block?.type === 'content') return block.key;
    }
    return '';
  };

  const formatAttachmentSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024;
    let unit = units[0];
    for (let index = 1; index < units.length && value >= 1024; index += 1) {
      value /= 1024;
      unit = units[index];
    }
    return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
  };

  const loadMessageAttachmentBlob = async (url: string, signal: AbortSignal): Promise<Blob> => {
    try {
      if (url.startsWith('staged:')) {
        const id = url.slice('staged:'.length);
        for (const entry of transportOutbox().entries.values()) {
          const attachment = entry.draftAttachments?.find(item => item.staged?.attachment_id === id)?.staged;
          const local = attachment && submittedImages().get(entry.requestId, id);
          if (local) return local;
          if (attachment && entry.input.staging_scope && props.adapter.loadStagedAttachmentPreview) {
            return await props.adapter.loadStagedAttachmentPreview(attachment, entry.input.staging_scope, signal);
          }
        }
        throw new Error('Staged attachment is unavailable.');
      }
      if (!props.adapter.loadMessageAttachment) throw new Error('Attachment loader is unavailable.');
      return await props.adapter.loadMessageAttachment({ url, signal });
    } catch (error) {
      if (signal.aborted) throw error;
      const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
      throw Object.assign(new Error(copy().chat.media.unavailable), { status });
    }
  };

  const openMessageAttachmentPreview = (input: Readonly<{
    id: string;
    name: string;
    mimeType: string;
    url: string;
    local?: Blob;
  }>) => {
    const url = trimString(input.url);
    if (!url) return;
    setAttachmentPreview({
      id: input.id,
      name: trimString(input.name) || attachmentCopy().preview,
      mimeType: trimString(input.mimeType),
      load: (signal) => input.local ? Promise.resolve(input.local) : loadMessageAttachmentBlob(url, signal),
    });
  };

  const messageAttachmentBlock = (block: Accessor<Extract<FlowerRenderableMessageBlock, { type: 'image' | 'file' }>>, request?: Accessor<string>) => (
    <Show
      when={block().type === 'image' ? block() as Extract<FlowerRenderableMessageBlock, { type: 'image' }> : null}
      fallback={(
        <a
          class="flower-message-file flower-message-resource"
          title={(block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).name}
          href={(block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).url || undefined}
          download={(block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).url
            ? (block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).name
            : undefined}
          aria-disabled={!(block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).url ? 'true' : undefined}
          onClick={(event) => {
            const file = block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>;
            if (!file.url) {
              event.preventDefault();
              return;
            }
            event.preventDefault();
            openMessageAttachmentPreview({
              id: file.key,
              name: file.name,
              mimeType: file.mimeType,
              url: file.url ?? '',
            });
          }}
        >
          <FileItemIcon size={24} item={{ name: (block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).name, type: 'file' }} class="size-6 shrink-0" />
          <span class="flower-message-file-copy">
            <span class="flower-message-file-name">{(block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).name}</span>
            <span class="flower-message-file-meta">
              <Show when={(block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).size !== undefined}>
                {formatAttachmentSize((block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).size ?? 0)}{' · '}
              </Show>
              {(block() as Extract<FlowerRenderableMessageBlock, { type: 'file' }>).mimeType}
            </span>
          </span>
        </a>
      )}
    >
      {(imageBlock) => (
        <FlowerMessageImage
          src={imageBlock().src}
          alt={imageBlock().alt ?? ''}
          name={imageBlock().alt || attachmentCopy().preview}
          unavailableLabel={copy().chat.media.unavailable}
          retryLabel={attachmentCopy().retry}
          localImage={submittedImages().get(request?.() ?? '', previewUploadID(imageBlock().src))}
          staged={imageBlock().src.startsWith('staged:')}
          onDecoded={() => submittedImages().release(request?.() ?? '', previewUploadID(imageBlock().src))}
          load={loadMessageAttachmentBlob}
          onOpen={local => openMessageAttachmentPreview({
            id: imageBlock().key,
            name: trimString(imageBlock().alt) || attachmentCopy().preview,
            mimeType: 'image/*',
            url: imageBlock().src,
            local,
          })}
        />
      )}
    </Show>
  );

  const messageInputResponseBlock = (
    block: Accessor<Extract<FlowerRenderableMessageBlock, { type: 'input_response' }>>,
    message: Accessor<FlowerChatMessage>,
    viewportScope: FlowerScrollTailController,
  ) => {
    const reading = useReadingMessageOwner();
    const delivery = () => message().status === 'sending' && inputPreviews[previewKey(message().thread_id ?? '', message().id)]?.delivery;
    const label = () => {
      switch (delivery()) {
        case 'sending': return copy().chat.pendingSending;
        case 'accepted': return copy().chat.sendAcceptedSyncing;
        case 'unknown': return copy().chat.sendUnknown;
        case 'failed': return copy().chat.sendFailed;
        default: return chatCopyValue('inputRequestAnswered', 'Answered');
      }
    };
    const handoff = (element: HTMLElement) => {
      if (viewportScope !== transcriptScroll || props.adapter.reading && !reading) return;
      createEffect(() => {
        const current = message();
        if (current.status !== 'complete') return;
        const key = previewKey(current.thread_id ?? '', current.id);
        const preview = inputPreviews[key];
        if (!preview) return;
        setInputPreview(key, undefined);
        queueMicrotask(() => {
          const viewport = transcriptScroll.viewport();
          if (!element.isConnected || !viewport || transcriptScroll.userInterruptionRevision() !== preview.interruption) return;
          const rect = element.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
          if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) {
            transcriptScroll.stopFollowing();
            transcriptScroll.restoreReadingAnchor(element, bounds.top + 16);
          }
        });
      });
    };
    return <section
      ref={handoff}
      class="flower-message-bubble flower-message-bubble-framed flower-message-bubble-user flower-input-response-receipt"
      data-flower-input-response
      aria-label={label()}
    >
      <div class="flower-input-response-status">
        <Show when={delivery() === 'sending'} fallback={<span role="status" class={delivery() === 'accepted' ? 'sr-only' : 'contents'}>
          <span class="flower-input-response-status-icon" aria-hidden="true"><Show when={delivery()} fallback={<Check />}><Clock /></Show></span>
          {label()}
        </span>}><MessageSendSpinner label={label()} /></Show>
      </div>
      <dl class="flower-input-response-list">
        <For each={block().block.questions}>
          {(question) => (
            <div class="flower-input-response-row" data-flower-input-response-question={question.question_id}>
              <dt class="flower-input-response-question">{question.question}</dt>
              <dd class={cn('flower-input-response-answer', question.redacted && 'flower-input-response-answer-redacted')}>
                {question.redacted
                  ? chatCopyValue('inputRequestAnswerHidden', 'Answer hidden')
                  : question.answer}
              </dd>
            </div>
          )}
        </For>
      </dl>
    </section>;
  };

  const messageBlockView = (
    message: Accessor<FlowerChatMessage>,
    block: Accessor<FlowerRenderableMessageBlock>,
    streamingBlockKey: Accessor<string>,
    copyText: Accessor<string>,
    footerBlockKey: Accessor<string>,
    viewportScope: FlowerScrollTailController,
    thread: Accessor<FlowerThreadSnapshot | null | undefined>,
    media: ReturnType<typeof createThreadMedia>,
    formattedUser?: Accessor<boolean>,
  ) => {
    const reading = useReadingMessageOwner();
    const activity = createMemo(() => block().type === 'activity' || block().type === 'tool_preview' ? block() as Extract<FlowerRenderableMessageBlock, { type: 'activity' | 'tool_preview' }> : null);
    const content = createMemo(() => block().type === 'content' ? block() as Extract<FlowerRenderableMessageBlock, { type: 'content' }> : null);
    const inputResponse = createMemo(() => block().type === 'input_response' ? block() as Extract<FlowerRenderableMessageBlock, { type: 'input_response' }> : null);
    const attachment = createMemo(() => (
      block().type === 'image' || block().type === 'file'
        ? block() as Extract<FlowerRenderableMessageBlock, { type: 'image' | 'file' }>
        : null
    ));
    return (
      <Show
        when={activity()}
        fallback={(
          <Show
            when={content()}
            fallback={(
              <Show when={inputResponse()} fallback={<Show when={attachment()}>{part => messageAttachmentBlock(part, () => message().id.replace(/^(?:user|steer):/u, ''))}</Show>}>
                {response => messageInputResponseBlock(response, message, viewportScope)}
              </Show>
            )}
          >
            {(contentBlock) => {
                const showAnswerFooter = () => contentBlock().key === footerBlockKey();
                const streaming = () => streamingBlockKey() === contentBlock().key;
                let shell!: HTMLDivElement;
                const [thinkingElement, setThinkingElement] = createSignal<HTMLDivElement>();
                const isThinking = createMemo(() => contentBlock().block_type === 'thinking');
                // Sequence placement moves thinking out of its original shell.
                // Observe the same displayed node across grouping and folding.
                const readElement = () => isThinking() ? thinkingElement() : shell;
                onMount(() => observeHistoryBodyLayout(() => contentBlock().block_type !== 'thinking'
                  && message().body_pending?.kind === 'text' && !message().body_pending?.retained && !message().live, viewportScope));
                const [visible, setVisible] = createSignal(false);
                const hasPendingText = createMemo(() => message().body_pending?.kind === 'text');
                const needsBody = createMemo(() => hasPendingText() && (!isThinking() || message().live === true
                  || expandedDetails[detailDisclosureKey(message().thread_id ?? '', 'thinking', contentBlock().key)] === true));
                const observesBody = createMemo(() => message().live === true || needsBody());
                onMount(() => createEffect(() => {
                  if (!observesBody()) return;
                  const element = readElement();
                  const viewport = viewportScope.viewport();
                  if (element && viewport) {
                    onCleanup(historyBodyVisibility.observe(element, viewport, setVisible));
                    onCleanup(() => setVisible(false));
                  }
                }));
                // Read ownership changes only on visibility/navigation/connection,
                // never on a new byte extent. Slow reads can finish during growth.
                const readOwner = createMemo(() => JSON.stringify([thread()?.thread_id, message().id, liveSyncState().connectionEpoch]));
                const readController = createMemo(() => {
                  readOwner();
                  if (!visible() || !observesBody()) return;
                  const controller = new AbortController();
                  onCleanup(() => controller.abort());
                  return controller;
                });
                let verifiedLiveReader: AbortController | undefined;
                createEffect(() => {
                  const pending = message().body_pending;
                  void pending?.bytes;
                  void message().live;
                  void message().canonical_ordinal;
                  const tid = thread()?.thread_id ?? '';
                  const itemID = message().id;
                  // Reconnection establishes new read authority even when the same
                  // retained message stays mounted. Failed reads wait for Retry.
                  void liveSyncState().connectionEpoch;
                  const node = reading?.node;
                  if (!visible() || !needsBody() || pending?.kind !== 'text' || node?.textRange
                    || !reading && (viewportScope === transcriptScroll && selectedThreadTailPreparing()
                    || viewportScope === subagentDetailScroll && subagentTailPreparing())) return;
                  // Hydration can move a previously intersecting placeholder
                  // offscreen before the observer delivers its next notification.
                  const controller = readController();
                  if (!controller) return;
                  if (!message().live || verifiedLiveReader !== controller) {
                    const viewport = viewportScope.viewport();
                    const element = readElement();
                    if (!element || !viewport) return;
                    const bounds = viewport.getBoundingClientRect();
                    const rect = element.getBoundingClientRect();
                    if (rect.height <= 0 || rect.bottom <= bounds.top - HISTORY_BODY_VIEWPORT_MARGIN_PX || rect.top >= bounds.bottom + HISTORY_BODY_VIEWPORT_MARGIN_PX) return;
                    verifiedLiveReader = message().live ? controller : undefined;
                  }
                  untrack(() => {
                    const priority = contentBlock().block_type === 'thinking' ? 'interactive' : 'visible';
                    if (!reading || !node) { loadHistoryItem(tid, itemID, controller.signal, viewportScope, priority); return; }
                    requestReadingText(reading, 'after', controller.signal, priority);
                  });
                });
                return <div ref={shell} class="flower-history-message" data-flower-history-body-pending={!reading?.node.textRange && contentBlock().block_type !== 'thinking' && message().body_pending?.kind === 'text' && !message().body_pending?.retained && !message().live ? '' : undefined}><div class="flower-history-message-content">
                  {messageContentBubble(message, contentBlock, streaming, showAnswerFooter, copyText, thread, media, viewportScope, setThinkingElement, formattedUser)}
                  <Show when={!reading?.node.textRange && contentBlock().block_type !== 'thinking' && message().body_pending?.kind === 'text' && !message().body_pending?.retained && !message().live}>
                    {historyBodyControl(() => thread()?.thread_id ?? '', () => message().id)}
                  </Show>
                  <Show when={message().body_pending?.kind === 'text' && (message().body_pending?.retained || message().live) && historyBodyState(thread()?.thread_id ?? '', message().id) === 'failed'}>
                    {historyBodyControl(() => thread()?.thread_id ?? '', () => message().id)}
                  </Show>
                </div></div>;
              }}
          </Show>
        )}
      >
        {(activityBlockValue) => activityBlock(
          () => message().id,
          () => activityBlockValue().block_index,
          () => { const value = activityBlockValue(); return value.type === 'activity' ? value.block : null; },
          () => { const value = activityBlockValue(); return value.type === 'tool_preview' ? value.block : null; },
          viewportScope,
          media,
        )}
      </Show>
    );
  };

  const selectedFinalItems = createFlowerFinalItemSubscriptions(selectedThread);
  const childFinalItems = createFlowerFinalItemSubscriptions(subagentDetailThread);
  const messageEntry = (
    entry: Accessor<Extract<FlowerTimelineEntry, { type: 'message' }>>,
    viewportScope: FlowerScrollTailController,
    thread: Accessor<FlowerThreadSnapshot | null | undefined>,
    media: ReturnType<typeof createThreadMedia>,
  ) => {
    const message = createMemo(() => entry().message);
    const [formattedUser, setFormattedUser] = createSignal(false);
    const [userActionsOpen, setUserActionsOpen] = createSignal(false);
    const reading = useReadingMessageOwner();
    const activeCursor = createMemo(() => (
      message().role === 'assistant' && message().active_cursor === true && livePresentationConfirmed()
      && (viewportScope === transcriptScroll ? selectedThreadLiveStatus() : subagentDetailActiveStatus()) === 'running'
    ));
    const hasRenderableBlock = createMemo(() => entry().blocks.length > 0);
    const contextDisplay = createMemo(() => {
      const msg = message();
      if (msg.role !== 'user') return null;
      return parseChatMessageReferences(msg.references) ?? (!msg.turn_id ? parseChatContextAction(msg.context_action) : null);
    });
    const visible = createMemo(() => Boolean(message().goal) || hasRenderableBlock() || Boolean(contextDisplay()) || activeCursor());
    const blocks = createMemo(() => entry().blocks);
    const blockKeys = createMemo(() => blocks().map((block) => block.key));
    const blocksByKey = createMemo(() => new Map(blocks().map((block) => [block.key, block] as const)));
    const streamingBlockKey = createMemo(() => activeCursor() ? lastContentBlockKey(blocks()) : '');
    const messageTime = createMemo(() => formatMessageTime(message().created_at_ms));
    const pendingDelivery = createMemo(() => !reading && message().role === 'user' && !message().turn_id
      ? composerPreviews().find(value => `user:${value.requestId}` === message().id) : undefined);
    const finalItem = createMemo(() => {
      if (reading) return () => reading.node.item?.final === true;
      const current = message();
      return (viewportScope === transcriptScroll ? selectedFinalItems : childFinalItems)(thread()?.thread_id, current.turn_id, current.run_id, current.id);
    });
    // Copy normalization belongs to the visible action boundary, not each delta.
    const copyText = () => message().body_pending && finalItem()() ? '' : messageCopyText(message(), blocks());
    const footerBlockKey = createMemo(() => message().role === 'assistant' && finalItem()()
      ? answerFooterBlockKey(blocks(), message().body_pending?.kind === 'text') : '');
    const canActivateContextChip = (chip: FlowerChatContextChip): boolean => {
      const action = chip.action;
      if (!action) return false;
      if (action.type === 'open_canonical_reference') {
        return contextDisplay()?.authority === 'canonical_references'
          && canonicalReferencePreviewAvailable()
          && Boolean(trimString(thread()?.thread_id))
          && Boolean(trimString(message().turn_id));
      }
      if (action.type === 'open_linked_file_preview') return Boolean(props.adapter.openLinkedFilePreview);
      if (action.type === 'open_linked_directory_browser') return Boolean(props.adapter.openLinkedDirectoryBrowser);
      return true;
    };
    const activateContextChip = async (chip: FlowerChatContextChip): Promise<void> => {
      const action = chip.action;
      const display = contextDisplay();
      if (!action || !display) return;
      if (action.type === 'open_text_preview' || action.type === 'open_process_preview' || action.type === 'open_thread_preview') {
        captureSnapshotPreviewFocus();
        setContextSnapshotPreview({
          title: chip.label,
          action,
          thread_id: thread()?.thread_id ?? '',
          message_id: message().id,
        });
        return;
      }

      setContextSnapshotPreview(null);
      if (action.type === 'open_canonical_reference') {
        if (display.authority !== 'canonical_references') return;
        const threadID = trimString(thread()?.thread_id);
        const turnID = trimString(message().turn_id);
        const referenceID = trimString(action.reference_id);
        if (!threadID || !turnID || !referenceID) return;
        try {
          await openCanonicalReferencePreview({
            thread_id: threadID,
            turn_id: turnID,
            reference_id: referenceID,
          });
        } catch (error) {
          notifyThreadActionError(getErrorMessage(error));
        }
        return;
      }
      if (display.authority !== 'queued_context_action') return;
      const request = {
        path: action.path,
        thread_id: thread()?.thread_id || undefined,
        message_id: message().id,
        context_index: action.context_index,
        source_surface: display.surface,
        target: display.target,
      };
      if (!request.source_surface || !request.target) return;
      try {
        if (action.type === 'open_linked_file_preview') {
          await props.adapter.openLinkedFilePreview?.(request);
          return;
        }
        await props.adapter.openLinkedDirectoryBrowser?.(request);
      } catch (error) {
        notifyThreadActionError(getErrorMessage(error));
      }
    };
    return (
      <Show when={visible()}>
        <Show when={!message().goal} fallback={<details class="flower-goal-history" data-flower-goal-change={message().goal?.operation} onToggle={() => viewportScope.measureAfterLayout()}>
          <summary>
            <FlowerGoalIcon class="flower-goal-history-icon" size={16} strokeWidth={1.65} aria-hidden="true" />
            <span class="flower-goal-history-label">{message().goal?.operation === 'completed' ? copy().chat.goalCompleted : message().goal?.operation === 'delete' ? copy().chat.goalDeleted : message().goal?.actor === 'model' ? copy().chat.goalSetByAgent : copy().chat.goalSet}</span>
            <span class="flower-goal-history-preview">{message().goal?.goal.text || message().goal?.reason}</span>
            <ChevronRight class="flower-goal-history-chevron" aria-hidden="true" />
          </summary>
          <div class="flower-goal-history-body">
            <p class="flower-goal-history-text">{message().goal?.goal.text || message().goal?.reason}</p>
          </div>
        </details>}>
        <div
          class={cn(
            'flower-message-row',
            message().role === 'user' ? 'flower-message-row-user' : 'flower-message-row-assistant',
          )}
          data-flower-message-id={message().id}
          ref={element => {
            transcriptMessageCopy.set(element, copyText);
            if (reading && viewportScope === transcriptScroll) createEffect(() => {
              const item = reading.node;
              const requestKey = admittedMessageRequestKey(item.item?.kind, item.key.id);
              if (!requestKey) return;
              const key = previewKey(reading.threadID, requestKey);
              if (admittedPreviews[key]) setAdmittedPreview(key, undefined);
            });
            if (viewportScope === transcriptScroll) sideSource.set(element, () => {
              const msg = message(), node = reading?.node;
              if (!isSettledPassage(msg,node)) return;
              if (!reading || !node?.item?.body) { const text = msg.content; return () => text; }
              const doc = reading.document, parent = reading.parent, generation = doc.generation(), load = props.adapter.loadHistoryBody;
              if (load) return signal => {
                // Hydration replaces a row object without changing its published
                // identity. Never follow it across a revision or a new document.
                const current = reading.node;
                if (doc !== reading.document || doc.generation() !== generation || current.key.kind !== node.key.kind || current.key.id !== node.key.id || current.revision !== node.revision) throw new Error('Reading source changed.');
                return doc.textForAction(parent,current,load,signal);
              };
            });
          }}
          data-flower-message-role={message().role}
          data-flower-message-status={message().status}
          data-flower-pending-message={pendingDelivery()?.requestId}
        >
          <Show
            when={message().role === 'user'}
            fallback={
              <div class="flower-message-block-stack flower-message-block-stack-assistant">
                <For each={blockKeys()}>
                  {(blockKey) => {
                    const block = createMemo(() => blocksByKey().get(blockKey) ?? null);
                    return (
                      <Show when={block()}>
                        {(value) => messageBlockView(
                          message,
                          value,
                          streamingBlockKey,
                          copyText,
                          footerBlockKey,
                          viewportScope,
                          thread,
                          media,
                        )}
                      </Show>
                    );
                  }}
                </For>
              </div>
            }
          >
            <Show when={viewportScope === transcriptScroll && thread()?.thread_id === currentMessageEdit()?.threadID
              && message().id === currentMessageEdit()?.target.item_id} fallback={(
            <div class="flower-message-block-stack flower-message-block-stack-user">
              <FlowerUserMessageBody
                blocks={blocks()}
                pendingText={message().body_pending?.kind === 'text'}
                originalImageName={visualCommentOriginalName(message().references)}
                originalImageLabel={copy().chat.originalImage}
                renderBlock={(block) => messageBlockView(message, block, streamingBlockKey, copyText, footerBlockKey, viewportScope, thread, media, formattedUser)}
                references={(
                  <Show when={contextDisplay()}>
                    {(display) => <FlowerChatContextChips
                      contextDisplay={display()}
                      truncatedLabel={copy().chat.truncatedLabel}
                      canActivateChip={canActivateContextChip}
                      onChipClick={activateContextChip}
                    />}
                  </Show>
                )}
                hasReferences={Boolean(contextDisplay())}
              />
              <Show when={copyText() || messageTime()}>
                <Show when={message().rule_sources?.length}><details class="text-xs text-muted-foreground"><summary>{copy().settings.globalRules.turn}</summary>
                  <ul><For each={message().rule_sources}>{doc => <li class="break-words"><code>{doc.source}</code> · {doc.scope === 'personal' ? copy().settings.globalRules.title : doc.scope} · {doc.status === 'complete' ? copy().settings.globalRules.complete : doc.status === 'unreadable' ? copy().settings.globalRules.unreadable : copy().settings.globalRules.pending}</li>}</For></ul>
                </details></Show>
                <div class="flower-message-action-row flower-message-action-row-user">
                  <Show when={messageTime()}>
                    {(value) => <time class="flower-message-time" datetime={new Date(message().created_at_ms).toISOString()}>{value()}</time>}
                  </Show>
                  <MessageCopyButton message={message()} text={copyText()} pending={Boolean(message().body_pending)} placement="user" />
                  <Show when={copyText() || message().body_pending?.kind === 'text' || viewportScope === transcriptScroll && props.adapter.prepareMessageEdit && !selectedThreadReadOnly()}>
                    <button type="button" class="flower-message-action" aria-label={copy().chat.media.more} title={copy().chat.media.more}
                      data-flower-message-actions={message().id} aria-expanded={userActionsOpen()}
                      onClick={() => {
                        const open = !userActionsOpen();
                        setUserActionsOpen(open);
                        if (viewportScope === transcriptScroll && message().status !== 'sending' && !pendingDelivery() && !selectedThreadReadOnly()) setMessageActions(open ? entry() : undefined);
                      }}>
                      <MoreHorizontal class="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </Show>
                  <Show when={messageActions()?.message.id === message().id && checkingMessageActions()}><HistoryReadPending /></Show>
                  <Show when={userActionsOpen() && blocks().some(block => block.type === 'content' && block.block_type === 'markdown')}>
                    <button type="button" class="flower-message-action" aria-pressed={formattedUser()} disabled={Boolean(reading?.node.textRange && (reading.node.textRange.start !== 0 || reading.node.textRange.end !== reading.node.textRange.extent))}
                      aria-label={formattedUser() ? copy().chat.viewOriginal : copy().chat.previewMarkdown} title={formattedUser() ? copy().chat.viewOriginal : copy().chat.previewMarkdown}
                      onClick={() => {
                        if (reading?.node.textRange) reading.document.formatText(reading.parent, reading.node);
                        setFormattedUser(value => !value);
                      }}><Show when={formattedUser()} fallback={<Eye class="h-3.5 w-3.5" aria-hidden="true" />}><FileText class="h-3.5 w-3.5" aria-hidden="true" /></Show></button>
                  </Show>
                  <Show when={editableMessage()?.item_id === message().id && !pendingDelivery() && !selectedThreadReadOnly()}>
                    <button type="button" class="flower-message-action" aria-label={copy().chat.messageEditTitle} title={copy().chat.messageEditTitle}
                      data-flower-message-edit={message().id} disabled={messageVersionLoading() || Boolean(currentMessageEdit())} onClick={() => openMessageEdit()}>
                      <Pencil class="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <Show when={editableMessage()?.revision_request_key}>{key => <button type="button" class="flower-message-action"
                      aria-label={copy().chat.messageEditPrevious} title={copy().chat.messageEditPrevious} disabled={messageVersionLoading()}
                      onClick={() => void openMessageVersion(key())}><Clock class="h-3.5 w-3.5" aria-hidden="true" /></button>}</Show>
                  </Show>
                  <Show when={pendingDelivery()}>{pending => <Switch fallback={<MessageSendSpinner label={copy().chat.pendingSending} />}>
                    <Match when={pending().delivery === 'accepted'}><span role="status" class="sr-only">{copy().chat.sendAcceptedSyncing}</span></Match>
                    <Match when={pending().delivery === 'failed' || pending().delivery === 'unknown'}><span role="status" title={pending().deliveryError}>
                      {pending().delivery === 'failed' ? copy().chat.sendFailed : copy().chat.sendUnknown}
                    </span></Match>
                  </Switch>}</Show>
                  <Show when={message().steering?.status !== 'applied' && message().steering}>{(steering) => <span class="flower-message-steering-status" data-flower-steering-status={steering().status}>
                    <Show when={steering().status === 'pending'} fallback={<span role="status">{subagentsCopy().input[steering().status]}</span>}>
                      <span role="status" aria-label={subagentsCopy().input.pending} title={subagentsCopy().input.pending}><Clock class="size-3.5" aria-hidden="true" /></span>
                    </Show>
                    <Show when={steering().status === 'cancelled'}>
                      <span>{steering().reason === 'effect_outcome_unknown' ? subagentsCopy().input.unknown
                        : steering().reason === 'stopped' ? subagentsCopy().input.stopped : subagentsCopy().input.ended}</span>
                      <Show when={steering().reason === 'stopped' && activeSubagentID() === thread()?.thread_id && props.adapter.canMutate !== false && props.adapter.operateSubagentInput}>
                        <Button size="sm" variant="outline" disabled={subagentInputCommand(message().id)?.busy}
                          aria-busy={subagentInputCommand(message().id)?.busy}
                          onClick={() => void operateSubagentInput('resend_steering', message().id)}>{subagentsCopy().input.resend}</Button>
                      </Show>
                    </Show>
                    <Show when={activeSubagentID() === thread()?.thread_id && subagentInputCommand(message().id)?.error}>
                      <span role="alert">{subagentInputCommand(message().id)?.error}</span>
                    </Show>
                  </span>}</Show>
                </div>
              </Show>
              <Show when={pendingDelivery() && (pendingDelivery()!.delivery === 'failed' || pendingDelivery()!.delivery === 'unknown' || pendingDelivery()!.terminalError) ? pendingDelivery() : undefined}>{pending =>
                <div class="flower-send-recovery" data-flower-transport-outbox-id={pending().requestId}
                  data-flower-transport-delivery={pending().delivery} aria-description={outboxDeliveryDescription(pending())}>
                  <Show when={outboxDeliveryDescription(pending())}>{description => <span class="flower-send-error-detail">{description()}</span>}</Show>
                  <div class="flower-send-recovery-actions">{outboxRecoveryActions(pending)}</div>
                </div>
              }</Show>
            </div>
            )}>{(() => {
              const edit = untrack(currentMessageEdit)!;
              return <FlowerMessageEditor session={draftSessionFor(edit.sessionKey)} controller={attachmentControllerFor(edit.sessionKey)}
                itemID={edit.target.item_id} state={currentMessageEdit()?.state ?? 'submitting'} error={currentMessageEdit()?.error}
                copy={copy()} adapter={props.adapter} workingDirectory={composerReferenceRoot()} listWorkingFiles={listComposerWorkingFiles} reducedMotion={reducedMotionPreferred()}
                capability={currentAttachmentSnapshot().capability} readOnly={selectedThreadReadOnly() || !settingsReady() || Boolean(pendingThreadSelection())} canStop={selectedRootCanStop()}
                inputRef={input => { messageEditInput = input; }} onFocus={() => setReferenceEditSessionKey(edit.sessionKey)} onCancel={() => closeMessageEdit()} onSubmit={() => void submitMessageEdit()}
                ensureStaging={() => ensureAttachmentStagingScope(edit.sessionKey)}
                onAttachFiles={(files, source, localID) => queueComposerAttachmentIntent(edit.sessionKey,
                  localID ? { kind: 'reselect', localID, file: files[0]! } : { kind: 'add', files, source })}
                onRetryAttachment={localID => retryComposerAttachment({ sessionKey: edit.sessionKey, session: draftSessionFor(edit.sessionKey), controller: attachmentControllerFor(edit.sessionKey) }, localID,
                  () => !surfaceDisposed && currentMessageEdit()?.sessionKey === edit.sessionKey && currentMessageEdit()?.state === 'editing' && !selectedThreadReadOnly())}
                onPreviewAttachment={item => void previewStagedAttachment(item, attachmentControllerFor(edit.sessionKey).snapshot().staging_scope)}
                loadAdmittedPreview={loadMessageAttachmentBlob}
                onPreviewReference={reference => { captureSnapshotPreviewFocus(); setComposerSnapshotPreviewID({ sessionKey: edit.sessionKey, localID: reference.local_id }); }}
                notifyError={notifyComposerError} />;
            })()}</Show>
          </Show>
        </div>
        </Show>
      </Show>
    );
  };

  function queuedTurnEntry(entry: Accessor<Extract<FlowerTimelineEntry, { type: 'queued_turn' }>>) {
    const turn = createMemo<FlowerQueuedTurn>(() => entry().turn);
    const contextDisplay = createMemo(() => parseChatContextAction(turn().context_action));
    const canActivateContextChip = (chip: FlowerChatContextChip): boolean => {
      const action = chip.action;
      if (!action) return false;
      if (action.type === 'open_canonical_reference') return false;
      if (action.type === 'open_linked_file_preview') return Boolean(props.adapter.openLinkedFilePreview);
      if (action.type === 'open_linked_directory_browser') return Boolean(props.adapter.openLinkedDirectoryBrowser);
      return true;
    };
    const activateContextChip = async (chip: FlowerChatContextChip): Promise<void> => {
      const action = chip.action;
      const display = contextDisplay();
      if (!action || !display) return;
      const entryID = `queued:${turn().queue_id}`;
      if (action.type === 'open_text_preview' || action.type === 'open_process_preview' || action.type === 'open_thread_preview') {
        captureSnapshotPreviewFocus();
        setContextSnapshotPreview({
          title: chip.label,
          action,
          thread_id: selectedThreadID(),
          message_id: entryID,
        });
        return;
      }
      setContextSnapshotPreview(null);
      if (action.type === 'open_canonical_reference') return;
      if (display.authority !== 'queued_context_action') return;
      const request = {
        path: action.path,
        thread_id: selectedThreadID() || undefined,
        message_id: entryID,
        context_index: action.context_index,
        source_surface: display.surface,
        target: display.target,
      };
      try {
        if (action.type === 'open_linked_file_preview') {
          await props.adapter.openLinkedFilePreview?.(request);
          return;
        }
        await props.adapter.openLinkedDirectoryBrowser?.(request);
      } catch (error) {
        notifyThreadActionError(getErrorMessage(error));
      }
    };
    return <FlowerQueuedMessage entry={entry()} label={copy().chat.pendingQueued} renderAttachment={messageAttachmentBlock}
      hasReferences={Boolean(contextDisplay())} references={<Show when={contextDisplay()}>{display =>
        <FlowerChatContextChips contextDisplay={display()} truncatedLabel={copy().chat.truncatedLabel}
          canActivateChip={canActivateContextChip} onChipClick={activateContextChip} />
      }</Show>} />;
  }


  const compactionDividerEntry = (entry: Accessor<Extract<FlowerTimelineEntry, { type: 'context_compaction' }>>, target: Accessor<FlowerThreadSnapshot | null | undefined>, visible: Accessor<boolean>) => {
    const decoration = createMemo(() => entry().decoration);
    const retryable = () => latestCompactionRecovery(target())?.operation_id === decoration().compaction.operation_id
      && props.adapter.canMutate !== false && Boolean(props.adapter.compactThreadContext)
      && (Boolean(target()?.parent_thread_id) || !trimString(target()?.read_only_reason));
    return <FlowerContextCompactionDivider decoration={decoration()} copy={copy()} visible={visible()}
      retrying={compactionRecoveryPending(target())} retryDisabled={threadRecoveryBlocked(target())}
      onRetry={retryable() ? () => void retryThreadContinuation(target, decoration().compaction.run_id) : undefined} />;
  };

  const inputRequestEntry = (entry: Accessor<FlowerTimelineEntry>, thread: Accessor<FlowerThreadSnapshot | null | undefined>) => {
    const request = createMemo(() => {
      const value = entry();
      if (value.type !== 'input_request') return null;
      return trimString(visibleInputRequest(thread())?.prompt_id) === trimString(value.request.prompt_id)
        ? null
        : value.request;
    });
    return (
      <Show when={request()}>
        {(value) => <Show when={thread()?.thread_id === selectedThreadID()} fallback={
          <section class="flower-input-request-panel" aria-label={copy().chat.inputRequestTitle}>
            <For each={value().questions}>{question => <div class="flower-input-request-question-copy">
              <div class="flower-input-request-question-text">{isSubagentAttention(value()) ? copy().chat.subagentWaitQuestion : question.question}</div>
              <For each={question.choices}>{choice => <p>{isSubagentAttention(value()) ? subagentAttentionChoice(choice.label) : choice.label}</p>}</For>
            </div>}</For>
          </section>
        }>{inputRequestPrompt(value)}</Show>}
      </Show>
    );
  };

  const errorEntry = (entry: Accessor<FlowerTimelineEntry>, thread: Accessor<FlowerThreadSnapshot | null | undefined>) => {
    const error = createMemo(() => {
      const value = entry();
      return value.type === 'error' ? value.error : null;
    });
    return (
      <Show when={error()}>
        {(value) => {
          const code = trimString(value().code);
          if (code === 'runtime_restarted') return runtimeRestartedDivider();
          if (!runErrorNoticeVisible(thread(), value())) return null;
          return runErrorNotice(value(), thread);
        }}
      </Show>
    );
  };

  const timelineEntry = (
    entry: Accessor<FlowerTimelineEntry>,
    viewportScope: FlowerScrollTailController,
    thread: Accessor<FlowerThreadSnapshot | null | undefined>,
    media: ReturnType<typeof createThreadMedia>,
    visible: Accessor<boolean> = () => true,
    receiptReading: ReturnType<typeof createParentEventReading> = parentEventReading,
  ) => {
    switch (entry().type) {
      case 'message':
        return messageEntry(() => entry() as Extract<FlowerTimelineEntry, { type: 'message' }>, viewportScope, thread, media);
      case 'queued_turn':
        return queuedTurnEntry(() => entry() as Extract<FlowerTimelineEntry, { type: 'queued_turn' }>);
      case 'context_compaction':
        return compactionDividerEntry(() => entry() as Extract<FlowerTimelineEntry, { type: 'context_compaction' }>, thread, visible);
      case 'input_request':
        return inputRequestEntry(entry, thread);
      case 'error':
        return errorEntry(entry, thread);
      case 'parent_event': {
        const event = () => (entry() as Extract<FlowerTimelineEntry, { type: 'parent_event' }>).event;
        const source = () => event().parent_thread_id === selectedThreadID()
          ? selectedSubagentItems().find(item => item.threadID === event().source_thread_id) : undefined;
        return <ParentEventRow loadingLabel={copy().chat.history.loading} visible={visible()} connection={liveSyncState().connectionEpoch} retainBody={receiptReading.retainBody} bodyState={receiptReading.bodyState(event().id)} event={event()} copy={subagentsCopy()} sourceName={source() ? subagentRowTitle(source()!) : event().source_thread_id}
          expanded={expandedDetails[detailDisclosureKey(thread()?.thread_id ?? event().parent_thread_id, 'report', event().id)] === true}
          onExpandedChange={expanded => setExpandedDetails(detailDisclosureKey(thread()?.thread_id ?? event().parent_thread_id, 'report', event().id), expanded)}
          canOpenSource={Boolean(source())} onOpenSource={() => { const item = source(); if (item) openSubagentDetail(item); }}
          onDisclosureClick={title => {
            viewportScope.activateDisclosure(title);
            requestTranscriptAnimationFrame(() => viewportScope.finishDisclosure(title));
          }} />;
      }
    }
  };

  const readingTimeline = (child: boolean) => {
    const session = child ? childReading : mainReading;
    const scroll = child ? subagentDetailScroll : transcriptScroll;
    const thread = child ? subagentDetailThread : selectedThread;
    const media = child ? subagentThreadMedia : selectedThreadMedia;
    const events = child ? subagentParentEventReading : parentEventReading;
    const visible = () => documentVisible() && surfaceEngaged() && !companionCollapsed();
    const liveEntries = createMemo(() => {
      if (!child) return visibleTimelineEntries();
      const entries = subagentDetailTimelineEntries();
      return props.adapter.reading ? entries.filter(belongsInReadingTail) : entries;
    });
    const { rootRows, publishedRuns, tail, remainingTail, timelineProps } = createFlowerReadingProcess(session, thread, liveEntries, activeReadingExecution);
    type AssistantRow = Extract<FlowerTimelineEntry, { type: 'message' }>;
    const failureNotice = createMemo(() => {
      const current = thread();
      const entry = remainingTail().find(entry => entry.type === 'error');
      if (current?.current_execution && entry && runErrorNoticeVisible(current, entry.error)) return { execution: current.current_execution, entry };
    });
    const publishedFailure = createMemo(() => {
      const notice = failureNotice(), owner = session.current();
      if (!notice || !owner || owner.threadID !== thread()?.thread_id) return;
      const { turn_id, run_id } = notice.execution;
      if (rootRows()?.some(node => node.key.kind === 'process' && node.turn_id === turn_id && node.run_id === run_id)) {
        return { turn_id, run_id, entry: notice.entry, render: () => runErrorNotice(notice.entry.error, thread) };
      }
    });
    const unpublishedTail = createMemo(() => {
      const published = publishedFailure();
      return published ? remainingTail().filter(entry => entry !== published.entry) : remainingTail();
    });
    return <div class="flower-transcript-flow">
      <Show when={session.failure()}><button type="button" class="flower-history-gap-button" onClick={() => void session.open()}>{copy().chat.history.failed}</button></Show>
      <Show when={session.current()} keyed>{owner => {
        const bindTitle = (element: HTMLElement, id: Accessor<string>) => bindReadingTitle(element, id, owner.document.claimTitle,
          () => visible() && livePresentationConfirmed() && !reducedMotionPreferred());
        const render = (parent: ReadingKey, node: Accessor<ReadingNode>) => {
          if (node().receipt) return timelineEntry(() => ({ type: 'parent_event', key: readingIdentity(node().key), event: node().receipt! }), scroll, thread, media, visible, events);
          if (node().compaction) {
            const retry = () => latestCompactionRecovery(thread())?.operation_id === node().key.id && props.adapter.canMutate !== false && props.adapter.compactThreadContext && !thread()?.read_only_reason;
            return <FlowerContextCompactionDivider decoration={{ decoration_id: node().key.id, compaction: readingCompactionDisplayFacts(node().compaction!) }}
              copy={copy()} visible={visible()} retrying={compactionRecoveryPending(thread())} retryDisabled={threadRecoveryBlocked(thread())}
              onRetry={retry() ? () => void retryThreadContinuation(thread, node().run_id) : undefined} />;
          }
          if (node().tool) {
            const title = createMemo(() => readingToolTitle(node()));
            const block = createMemo(() => readingToolBlock(owner.threadID, node(), title()));
            const version = createMemo(() => node().revision);
            return <Show when={version()} keyed>{revision => activityRow(() => node().key.id, () => 0, block, title, scroll, media, {
              identity: detailDisclosureKey(owner.threadID, 'tool', node().key.id), node,
              bindTitle: element => bindTitle(element, () => node().key.id),
              reader: pinnedActivityReader(surfaceActivityFields, { parent, generation: owner.document.generation(), revision }),
            })}</Show>;
          }
          return <FlowerReadingMessage threadID={owner.threadID} document={owner.document} parent={parent} node={node()} transport={owner.api} copy={copy().chat} scroll={scroll}
            render={entry => messageEntry(entry, scroll, thread, media)} />;
        };
        const bodyBoundary = (parent: ReadingKey, node: ReadingNode, direction: 'before' | 'after') => {
          const presented = createMemo(() => tail().find((entry): entry is AssistantRow => entry.type === 'message' && entry.message.role === 'assistant'
            && entry.message.id === node.key.id && entry.message.run_id === node.run_id && entry.message.turn_id === node.turn_id)?.message.content);
          return historyProseBoundary(() => owner.threadID, scroll, node.key.id, direction,
            signal => requestReadingText({ threadID: owner.threadID, parent, node, document: owner.document }, direction, signal, 'visible', presented()),
            () => visible() && Boolean(presented()));
        };
        const renderToolHeading = (heading: Accessor<FlowerActivityItem>) => toolHeading(heading, item => presentTool(item, child ? [] : selectedSubagentSummaries() ?? []), bindTitle);
        const renderToolPreview = (heading: Accessor<ReadingToolPreview>) => renderToolHeading(createMemo(() => {
          const tool = heading();
          return { ...readingToolHeading(tool.item_id, tool), started_at_unix_ms: tool.started_at_unix_ms, ended_at_unix_ms: tool.ended_at_unix_ms };
        }));
        const activity = timelineProps({ thought: thinkingHeading, preview: argumentPreviewHeading, tool: renderToolHeading,
          entry: entry => timelineEntry(entry, scroll, thread, media, visible, events) });
        return <FlowerReadingTimeline document={owner.document} revision={session.revision} activeExecution={activeReadingExecution(owner.threadID)} currentFailure={publishedFailure()} {...activity} renderNode={render} renderBodyBoundary={bodyBoundary} renderToolPreview={renderToolPreview}
          renderFailure={props.adapter.loadTurnError && ((turnID, runID, label) => historicalRunError(owner.threadID, turnID, runID, label))} scroll={scroll} copy={copy().chat} />;
      }}</Show>
      <FlowerTurnTimeline entries={unpublishedTail()} thread={thread()} publishedRuns={publishedRuns()} scope={child ? 'subagent' : 'main'}
        runtimeID={props.adapter.runtime.runtime_id} choices={turnDisclosureChoices} reducedMotion={reducedMotionPreferred} scroll={scroll} clock={activityClockNow}
        copy={copy().chat.turnProcess} visible={visible} liveConfirmed={livePresentationConfirmed} failureNoticeVisible={!!failureNotice()}
        receipt={child ? subagentTimelineReceipt() : selectedTimelineReceipt()} errorStatusLabel={copy().chat.toolStatuses.error}
        renderError={props.adapter.loadTurnError && ((turnID, runID, label) => historicalRunError(thread()!.thread_id, turnID, runID, label))}
        renderEntry={(entry, shown) => timelineEntry(entry, scroll, thread, media, shown, events)} />
    </div>;
  };

  const subagentStatusLabel = (status: FlowerSubagentPanelStatus): string => subagentsCopy().statusLabels[status] ?? subagentsCopy().statusLabels.unknown;
  const subagentElapsedDuration = (item: FlowerSubagentPanelItem): string => {
    const startedAt = item.startedAtMs || item.createdAtMs || 0;
    if (!startedAt) return '';
    const endedAt = subagentStatusIsActive(item.status)
      ? activityClockNow()
      : item.updatedAtMs || startedAt;
    return formatActivityDuration(Math.max(0, endedAt - startedAt));
  };
  const subagentRunningDot = (working: boolean) => (
    <span class="flower-subagent-status-indicator flower-subagent-status-indicator-running" aria-hidden="true"
      data-working={working && livePresentationConfirmed() ? 'true' : undefined} />
  );
  const subagentStatusIndicator = (status: FlowerSubagentPanelStatus, working = true) => {
    switch (status) {
      case 'queued':
        return <Clock class="flower-subagent-status-indicator flower-subagent-status-indicator-queued h-3.5 w-3.5" aria-hidden="true" />;
      case 'running':
        return subagentRunningDot(working);
      case 'waiting_input':
        return <AlertCircle class="flower-subagent-status-indicator flower-subagent-status-indicator-waiting h-3.5 w-3.5" aria-hidden="true" />;
      case 'completed':
        return <Check class="flower-subagent-status-indicator flower-subagent-status-indicator-completed h-3.5 w-3.5" aria-hidden="true" />;
      case 'failed':
      case 'timed_out':
        return <AlertTriangle class="flower-subagent-status-indicator flower-subagent-status-indicator-failed h-3.5 w-3.5" aria-hidden="true" />;
      case 'canceled':
        return <XCircle class="flower-subagent-status-indicator flower-subagent-status-indicator-canceled h-3.5 w-3.5" aria-hidden="true" />;
      default:
        return <Clock class="flower-subagent-status-indicator flower-subagent-status-indicator-unknown h-3.5 w-3.5" aria-hidden="true" />;
    }
  };
  const subagentRowTitle = (item: FlowerSubagentPanelItem): string => (
    trimString(item.displayName) || trimString(item.title) || trimString(item.taskName) || subagentsCopy().activity.labels.subagent
  );
  const activeSubagentTitle = createMemo(() => {
    const item = activeSubagentItem();
    if (item) return subagentRowTitle(item);
    const summary = subagentDetailSummary();
    const taskName = trimString(summary?.task_name);
    return taskName ? presentSubagentTaskName(taskName) : subagentsCopy().activity.labels.subagent;
  });
  const subagentSummaryStatus = createMemo(() => {
    return subagentStatusLabel(subagentDetailActiveStatus());
  });
  const subagentDetailMeta = createMemo(() => {
    const summary = subagentDetailSummary();
    const item = activeSubagentItem();
    return trimString(summary?.task_description || item?.taskDescription || summary?.task_name || item?.taskName || '');
  });
  const subagentDetailElapsedLabel = createMemo(() => {
    const summary = subagentDetailSummary();
    const item = activeSubagentItem();
    const startedAtMs = Math.max(0, Number(summary?.created_at_ms || item?.startedAtMs || item?.createdAtMs || 0));
    if (!startedAtMs) return '';
    const status = subagentDetailActiveStatus();
    const terminal = status === 'completed' || status === 'failed' || status === 'canceled' || status === 'timed_out';
    const endedAtMs = terminal
      ? Math.max(startedAtMs, Number(summary?.updated_at_ms || item?.updatedAtMs || startedAtMs))
      : activityClockNow();
    return formatActivityDuration(Math.max(0, endedAtMs - startedAtMs));
  });
  const subagentList = (
    kind: 'active' | 'completed' | 'status',
    label: Accessor<string>,
    items: Accessor<readonly FlowerSubagentPanelItem[]>,
  ) => (
    <ul
      class="flower-subagents-dropdown-group-list"
      data-flower-subagent-group={kind}
      aria-label={label()}
    >
      <FlowerKeyedList scope={selectedThreadID()} focusFallback={() => (subagentDropdownRows()[0] ?? subagentDropdownRef)?.focus()} each={items()} identity={(value) => JSON.stringify([selectedThreadID(), value.threadID])}>
        {(item) => {
          const title = () => subagentRowTitle(item());
          const description = () => trimString(item().taskDescription);
          const elapsed = () => subagentElapsedDuration(item());
          return (
            <li class="flower-subagents-dropdown-list-item">
              <button
                type="button"
                class={cn(
                  'flower-subagent-dropdown-row',
                  `flower-subagent-dropdown-row-${item().status}`,
                  activeSubagentID() === trimString(item().threadID) && 'flower-subagent-dropdown-row-active',
                )}
                data-flower-subagent-row={subagentRowPositions().get(item().threadID)}
                data-flower-subagent-status={item().status}
                aria-label={`${title()}. ${subagentStatusLabel(item().status)}. ${subagentsCopy().openThread}`}
                title={kind === 'status' ? `${title()} · ${subagentStatusLabel(item().status)}` : [title(), description(), subagentsCopy().openThread].filter(Boolean).join('\n')}
                onClick={event => openSubagentDetail(item(), kind === 'status' ? event.currentTarget : subagentTriggerRef)}
              >
                <SubagentAvatar threadID={item().threadID} />
                <span class="flower-subagent-dropdown-copy">
                  <span class="flower-subagent-dropdown-name">{title()}</span>
                  <Show when={kind !== 'status' && description()}>
                    {(value) => <span class="flower-subagent-dropdown-description">{value()}</span>}
                  </Show>
                </span>
                <span class="flower-subagent-dropdown-meta">
                  <span class="flower-subagent-dropdown-status-label">
                    {subagentStatusIndicator(item().status)}
                    <Show when={kind !== 'status' && item().status !== 'running' && item().status !== 'completed'}>
                      <span>{subagentStatusLabel(item().status)}</span>
                    </Show>
                  </span>
                  <Show when={kind !== 'status' && elapsed()}>
                    {(value) => <span class="flower-subagent-dropdown-duration">{value()}</span>}
                  </Show>
                </span>
              </button>
            </li>
          );
        }}
      </FlowerKeyedList>
    </ul>
  );
  const childDirectoryAction = () => <Show when={childDirectory()?.parent === selectedThreadID() && (childDirectory()?.next || childDirectory()?.failed)}>
    <button type="button" disabled={childDirectory()?.busy} onClick={() => void readChildDirectory(selectedThreadID(), childDirectory()?.failed ?? 'next')}>
      {childDirectory()?.failed ? copy().taskFiles.retry : copy().threadStatus.moreSubagents}
    </button>
  </Show>;
  const StatusSubagents = () => {
    const [expanded, setExpanded] = createSignal(false);
    const groupID = createUniqueId();
    const preview = createMemo(() => selectedSubagentItems().slice(0, statusPreviewLimit));
    const remainder = createMemo(() => selectedSubagentItems().slice(statusPreviewLimit));
    const hiddenCount = () => Math.max(0, selectedChildCount() - preview().length);
    const canExpand = () => preview().length > 0 && selectedChildCount() > statusPreviewLimit;
    const showRemainder = () => canExpand() && expanded();
    createEffect(on(selectedThreadID, () => setExpanded(false)));
    const toggleExpanded = () => {
      if (setExpanded(value => !value) && childDirectory()?.next) void readChildDirectory(selectedThreadID(), 'next');
    };
    onMount(() => setStatusInventoryMounted(true));
    onCleanup(() => setStatusInventoryMounted(false));
    return <Show when={selectedChildCount() > 0}>
      <section class="flower-status-subagents" data-flower-subagent-count={selectedChildCount()}>
        <h3>{subagentsCopy().title}<small>{selectedChildCount()}</small></h3>
        {subagentList('status', () => subagentsCopy().title, preview)}
        <Show when={!selectedSubagentItems().length && childDirectory()?.busy}><p role="status">{copy().chat.history.loading}</p></Show>
        <Show when={canExpand()}>
          <button type="button" class="flower-status-overflow" aria-controls={groupID} aria-expanded={expanded()} onClick={toggleExpanded}>
            <ChevronRight aria-hidden="true"/>{expanded() ? copy().chat.webSearch.showLess : copy().chat.webSearch.showMore(hiddenCount())}
          </button>
          <div id={groupID}><StatusDisclosure open={showRemainder()}>
            {subagentList('status', () => subagentsCopy().title, remainder)}
            {childDirectoryAction()}
          </StatusDisclosure></div>
        </Show>
        <Show when={!canExpand() || (!expanded() && childDirectory()?.failed)}>{childDirectoryAction()}</Show>
      </section>
    </Show>;
  };
  const subagentDropdown = () => (
    <Show when={subagentDropdownPresence.mounted()}>
      <SurfaceAnchoredLayer
        anchor={subagentTriggerRef}
        gap={6}
        onAnchorDisconnect={() => setSubagentDropdownOpen(false)}
        style={{ 'z-index': 'var(--flower-layer-subagent-dropdown, 120)' }}
        class="flower-subagents-dropdown-layer"
        data-flower-floating-layer="true"
      >
        <div
          ref={subagentDropdownRef}
          id="flower-subagents-dropdown"
          data-floe-surface="floating"
          class="flower-subagents-dropdown floe-floating-presence floe-floating-menu"
          data-floating-presence={subagentDropdownPresence.state()}
          inert={subagentDropdownPresence.exiting()}
          aria-hidden={subagentDropdownPresence.exiting() ? 'true' : undefined}
          role="dialog"
          aria-label={subagentsCopy().title}
          aria-modal="false"
          tabIndex={-1}
          onKeyDown={handleSubagentDropdownKeyDown}
        >
          <div class="flower-subagents-dropdown-header">
            <div class="flower-subagents-dropdown-title">
              <span>{subagentsCopy().title}</span>
              <Show when={selectedChildCount() > 0}><span class="flower-subagents-dropdown-count">{selectedChildCount()}</span></Show>
            </div>
            <Show when={selectedActiveSubagentCount() > 0}>
              <span class="flower-subagents-dropdown-active-count">
                {subagentRunningDot(selectedRunningSubagentItems().length > 0)}
                {selectedActiveSubagentCount()} {subagentsCopy().activeLabel}
              </span>
            </Show>
          </div>
          <div class="flower-subagents-dropdown-content" {...props.approvalScrollViewportProps}>
            {childDirectoryAction()}
            <Show
              when={selectedSubagentItems().length > 0}
              fallback={(
                <div class="flower-subagents-dropdown-empty">
                  <span>{subagentsCopy().emptyTitle}</span>
                </div>
              )}
            >
              <div class="flower-subagents-dropdown-list">
                <Show when={selectedActiveSubagentCount() > 0}>
                  {subagentList('active', () => subagentsCopy().activeLabel, selectedActiveSubagentItems)}
                </Show>
                <Show when={selectedSettledSubagentCount() > 0}>
                  <section class="flower-subagents-dropdown-ended">
                    <button
                      type="button"
                      class="flower-subagents-dropdown-disclosure"
                      data-flower-subagent-disclosure="true"
                      aria-expanded={settledSubagentsExpanded()}
                      aria-controls="flower-subagents-ended-list"
                      onClick={() => setSettledSubagentsExpanded((expanded) => !expanded)}
                    >
                      <ChevronRight class="flower-subagents-dropdown-disclosure-chevron h-3 w-3" aria-hidden="true" />
                      <span>{subagentsCopy().completedLabel}</span>
                      <span class="flower-subagents-dropdown-count">{selectedSettledSubagentCount()}</span>
                      <Show when={selectedFailedSubagentCount() > 0}>
                        <span class="flower-subagents-dropdown-failed-count">
                          {subagentStatusIndicator('failed')}
                          {selectedFailedSubagentCount()} {subagentStatusLabel('failed')}
                        </span>
                      </Show>
                      <Show when={!settledSubagentsExpanded()}>
                        <span class="flower-subagents-dropdown-avatar-summary" aria-hidden="true">
                          <For each={selectedSettledSubagentItems().slice(0, 2)}>{(item) => (
                            <SubagentAvatar threadID={item.threadID} class="flower-subagent-summary-avatar" />
                          )}</For>
                          <Show when={selectedSettledSubagentCount() > 2}>
                            <span class="flower-subagents-dropdown-overflow">+{selectedSettledSubagentCount() - 2}</span>
                          </Show>
                        </span>
                      </Show>
                    </button>
                    <div id="flower-subagents-ended-list" hidden={!settledSubagentsExpanded()}>
                      <Show when={settledSubagentsExpanded()}>
                        {subagentList('completed', () => subagentsCopy().completedLabel, selectedSettledSubagentItems)}
                      </Show>
                    </div>
                  </section>
                </Show>
              </div>
            </Show>
          </div>
        </div>
      </SurfaceAnchoredLayer>
    </Show>
  );

  const receiptReadNotice = (reading: ReturnType<typeof createParentEventReading>) => <Show when={reading.recovering()}>
    <div class="flower-parent-event-reading flower-chat-notice" role="status">
      <span>{reading.timedOut() ? subagentsCopy().events.readTimeout : subagentsCopy().events.readFailed}</span>
    </div>
  </Show>;

  const projectSubagentTimeline = createFlowerTimelineProjection();
  const subagentTimelineDocument = createMemo<{ threadID: string; thread: FlowerThreadSnapshot | null | undefined; entries: readonly FlowerTimelineEntry[] }>(previous => {
    const thread = subagentDetailThread();
    if (!subagentParentEventReading.initialReady() && previous && previous.threadID === thread?.thread_id) return previous;
    const next = projectSubagentTimeline(thread, subagentParentEventReading.events()).filter(entry => entry.type !== 'queued_turn');
    const entries = previous && next.length === previous.entries.length && next.every((entry, index) => entry === previous.entries[index]) ? previous.entries : next;
    return previous?.thread === thread && previous.entries === entries ? previous : { threadID: thread?.thread_id ?? '', thread, entries };
  });
  const subagentDetailTimelineEntries = createMemo(() => subagentTimelineDocument().entries);
  const mainHistoryGaps = createFlowerHistoryGapSubscriptions(visibleTimelineEntries, () => mainReadingGaps().thread === selectedThreadID() ? mainReadingGaps().gaps : []);
  const childHistoryGaps = createFlowerHistoryGapSubscriptions(subagentDetailTimelineEntries, () => childReadingGaps().thread === activeSubagentID() ? childReadingGaps().gaps : []);
  const subagentDetailWindowTitle = createMemo(() => activeSubagentTitle());
  const showSubagentDetailScrollToLatestButton = createMemo(() => (
    Boolean(subagentDetailThread())
    && !subagentTailPreparing()
    && subagentDetailScroll.showLatest()
  ));
  const retrySubagentDetailLoad = () => {
    if (subagentHistoryEdgeKey && subagentDetailThread() && subagentDetailError()) {
      subagentHistoryEdgeKey = ''; subagentReadingPending = true; scheduleSubagentHistoryReading(); return;
    }
    void refreshActiveSubagentDetail(true);
  };
  const bindSubagentDetailViewport = (node: HTMLDivElement) => {
    subagentDetailScroll.bind(node);
  };
  // Keep the detail panel mounted after first use so closing preserves its
  // animation and scroll state without loading it during ordinary chat startup.
  const subagentDetailMounted = createMemo<boolean>((mounted) => mounted || subagentDetailOpen(), false);
  const subagentDetailDialog = () => (
    <SubagentDetailWindow
      agentSwitcher={<Show when={selectedSubagentItems().length > 1}>
        <nav class="flower-subagent-switcher" data-flower-subagent-switcher aria-label={subagentsCopy().title}>
          <FlowerKeyedList scope={selectedThreadID()} each={subagentSwitcherItems()} identity={(item) => item.threadID}>
            {(item) => <button type="button" class="flower-subagent-switch" data-flower-subagent-switch={item().threadID}
              aria-pressed={activeSubagentID() === item().threadID}
              aria-label={[subagentRowTitle(item()), subagentStatusLabel(item().status), subagentsCopy().openThread].join('. ')}
              title={[subagentRowTitle(item()), subagentStatusLabel(item().status)].join(' · ')}
              onClick={() => void openSubagentDetail(item())}>
              <SubagentAvatar threadID={item().threadID} class="flower-subagent-switch-avatar" />
            </button>}
          </FlowerKeyedList>
        </nav>
      </Show>}
      syncNotice={workspaceSyncNotice()}
      progressDock={<Show when={subagentDetailRunProgress()}>{(progress) => (
        <div class="flower-subagent-detail-progress">
          <FlowerProgressIndicator progress={progress()} label={liveProgressLabel(progress().kind, progress().retry)} outputCopy={copy().chat.outputProgress} />
        </div>
      )}</Show>}
      open={subagentDetailOpen()}
      onOpenChange={(open) => {
        if (open) return;
        const opener = subagentDetailOpener;
        closeSubagentOverlays();
        if (opener?.isConnected) opener.focus({ preventScroll: true });
      }}
      threadID={activeSubagentID()}
      title={subagentDetailWindowTitle()}
      status={subagentDetailActiveStatus()}
      statusLabel={subagentSummaryStatus()}
      statusIndicator={subagentStatusIndicator(subagentDetailActiveStatus())}
      elapsedLabel={subagentDetailElapsedLabel()}
      description={subagentDetailMeta()}
      loading={subagentDetailLoading()}
      historyLoading={childHistoryLoading.visible() || receiptCompletion().child}
      preparing={subagentTailPreparing()}
      preparationNotice={receiptReadNotice(subagentParentEventReading)}
      error={subagentDetailError()}
      detailAvailable={Boolean(subagentDetailThread())}
      hasTimeline={Boolean((childReading.revision(), childReading.current()?.document.rows(readingRoot).length) || childReading.failure() || subagentDetailTimelineEntries().length)}
      inputControls={<>
      <Show when={subagentDetailThread()?.status === 'waiting_user' || subagentDetailThread()?.status === 'waiting_approval'}>
        <Button size="sm" variant="outline" onClick={() => { const active = activeSubagentDetail(); if (active) handleChildAttention(active.parentThreadID, active.childThreadID); }}>{copy().chat.subagentHandleRequest}</Button>
      </Show>
      <For each={transportOutbox().forThread(activeSubagentID())}>{entry => (
        <div class="flower-error-card" role="status" data-flower-child-compaction-delivery={entry.operation === 'context_compaction' ? entry.delivery : undefined} data-flower-child-send-delivery={entry.operation ? undefined : entry.delivery}>
          <div class="flower-error-copy"><p>{entry.terminalError === 'storage_restored' ? entry.operation === 'context_compaction' ? copy().chat.compactionStorageRestored : copy().chat.restoredInputDescription : entry.delivery === 'unknown' ? copy().chat.sendUnknownDescription : entry.operation === 'context_compaction' ? entry.continueGoal === true ? copy().chat.compactContext : copy().chat.compactContextOnly : entry.input.prompt}</p>
            <div class="flower-queued-turn-actions">{outboxRecoveryActions(() => entry)}</div>
          </div>
        </div>
      )}</For>
      <Show when={subagentDetailThread()?.queued_turns?.length}>
        <section class="flower-subagent-inputs" aria-label={subagentsCopy().input.queueTitle}>
          <h3>{subagentsCopy().input.queueTitle}</h3>
          <For each={subagentDetailThread()?.queued_turns}>{(item) => <div class="flower-subagent-input-row" data-flower-subagent-input-id={item.queue_id}>
            <p>{item.prompt}</p>
            <Show when={item.attachments?.length}><p>{item.attachments?.map(file => file.name).join(', ')}</p></Show>
            <Show when={item.references?.length}><p>{item.references?.map(ref => ref.label).join(', ')}</p></Show>
            <Show when={props.adapter.canMutate !== false && props.adapter.operateSubagentInput}>
              <div class="flower-subagent-input-actions">
                <Button size="sm" variant="outline" disabled={subagentInputCommand(item.queue_id)?.busy || !item.input_fingerprint}
                  aria-busy={subagentInputCommand(item.queue_id)?.busy}
                  onClick={() => void operateSubagentInput('steer_queue', item.queue_id, item.input_fingerprint)}>{subagentsCopy().input.steerNow}</Button>
                <Button size="sm" variant="ghost" disabled={subagentInputCommand(item.queue_id)?.busy || !item.input_fingerprint}
                  onClick={() => void operateSubagentInput('remove_queue', item.queue_id, item.input_fingerprint)}>{subagentsCopy().input.remove}</Button>
              </div>
            </Show>
            <Show when={subagentInputCommand(item.queue_id)?.error}><p role="alert">{subagentInputCommand(item.queue_id)?.error}</p></Show>
          </div>}</For>
          {controlMore('queued', subagentDetailThread)}
        </section>
      </Show></>}

      contextIndicator={<Show when={subagentDetailThread()?.context_usage ?? subagentDetailThread()?.model_context}><FlowerComposerContextIndicator placement="below-start" usage={subagentDetailThread()?.context_usage ?? {}} copy={copy()} /></Show>}
      renderTimeline={() => <HistoryLoadingContext.Provider value={childHistoryLoading.retain}>{readingTimeline(true)}</HistoryLoadingContext.Provider>}
      bindScroll={bindSubagentDetailViewport}
      onScroll={updateSubagentHistoryScroll}
      onWheel={subagentDetailScroll.onWheel}
      onPointerDown={subagentDetailScroll.onPointerDown}
      onTouchMove={subagentDetailScroll.onTouchMove}
      onKeyDown={subagentDetailScroll.onKeyDown}
      latestPointerBlocked={subagentDetailScroll.latestPointerBlocked()}
      showScrollToLatest={showSubagentDetailScrollToLatestButton()}
      onScrollToLatest={() => returnToLatest(true)}
      onRetryLoad={retrySubagentDetailLoad}
      viewportLeftInset={subagentViewportLeftInset()}
      zIndex={FLOWER_SURFACE_LAYER.subagentWindow}
      threadLoadingLabel={copy().chat.history.loading}
      loadFailureLabel={copy().chat.threadLoadErrorTitle} detailsLabel={copy().chat.runErrorDetails}
      scrollToLatestLabel={copy().chat.scrollToLatest}
      copy={subagentsCopy()}
    />
  );

  // A failed initial read owns recovery in the transcript, before detail exists.
  const selectedThreadLoadFailed = () => Boolean(selectedThreadID() && !selectedThread() && threadLoadError());

  const threadEmptyState = () => (
    <div class="flower-thread-empty" role="status">
      <div class="flower-thread-loading-panel">
        <div class="flower-thread-loading-eyebrow" aria-hidden="true" data-label="Flower" />
        <div class="flower-thread-empty-message">{copy().chat.threadEmpty}</div>
      </div>
    </div>
  );

  const retrySelectedThreadDetail = () => {
    if (props.adapter.loadHistory && props.adapter.connectLiveStream && liveSyncState().status === 'failed') { liveTransport.restart(); return; }
    const threadID = trimString(selectedThreadID());
    if (!threadID || retiredThreadIDs.has(threadID)) return;
    void requestThreadDetail(
      threadID,
      'user_action',
      true,
    );
  };

  const workspaceSyncMessage = () => {
    if (unconfirmedStops().size > 0) return copy().chat.stopUnconfirmed;
    const state = liveSyncState();
    if (state.status === 'connecting') return copy().chat.syncConnecting;
    if (state.status === 'reconnecting') return copy().chat.syncReconnecting;
    const error = state.error as { status?: number; code?: string } | undefined;
    if (Number(error?.status) === 423) return copy().chat.syncLocked;
    if (Number(error?.status) === 426 || error?.code === 'flower_live_version_error') return copy().chat.syncVersion;
    if (Number(error?.status) === 429) return copy().chat.syncCapacity;
    if ([401, 403].includes(Number(error?.status))) return copy().chat.syncAuthorization;
    if (error?.code === 'flower_live_handshake_timeout') return copy().chat.syncTimeout;
    return copy().chat.syncFailed;
  };
  const resyncWorkspace = () => {
    if (props.adapter.connectLiveStream) { liveTransport.restart(); return; }
    for (const threadID of unconfirmedStops()) {
      void requestThreadDetail(threadID, 'user_action', true, true);
    }
  };
  const [confirmingFinish, setConfirmingFinish] = createSignal('');
  const [unconfirmedFinish, setUnconfirmedFinish] = createSignal('');
  const selectedFinish = createMemo(() => {
    const thread = selectedThread();
    const progress = thread?.run_progress;
    return thread && progress?.phase === 'awaiting_confirmation' && progress.run_id === thread.active_run_id
      ? { threadID: thread.thread_id, turnID: progress.turn_id, runID: progress.run_id, key: JSON.stringify([thread.thread_id, progress.turn_id, progress.run_id]) } : null;
  });
  const confirmSelectedFinish = async () => {
    const target = selectedFinish();
    if (!target || confirmingFinish() || !props.adapter.confirmTurnFinish) return;
    setConfirmingFinish(target.key);
    setUnconfirmedFinish('');
    try {
      await withFlowerRequestDeadline(() => props.adapter.confirmTurnFinish!(target.threadID, { turn_id: target.turnID, run_id: target.runID }), copy().chat.modelStatus.confirmationFailed);
    } catch {
      setUnconfirmedFinish(target.key);
    } finally {
      setConfirmingFinish('');
      if (!surfaceDisposed && selectedThreadID() === target.threadID) void requestThreadDetail(target.threadID, 'user_action', true, true);
    }
  };
  const workspaceSyncNotice = () => (<>
    <Show when={selectedFinish()}>{target => (
      <div class="flower-chat-notice" role="status">
        <span>{unconfirmedFinish() === target().key ? copy().chat.modelStatus.confirmationFailed : copy().chat.modelStatus.awaitingConfirmation}</span>
        <Show when={props.adapter.confirmTurnFinish}>
          <Button size="sm" variant="ghost" disabled={Boolean(confirmingFinish())} onClick={() => void confirmSelectedFinish()}>{copy().chat.modelStatus.confirmCompletion}</Button>
        </Show>
      </div>
    )}</Show>
    <Show when={props.adapter.connectLiveStream || unconfirmedStops().size > 0}>
      <FlowerSyncNotice state={liveSyncState()} stopUnconfirmed={unconfirmedStops().size > 0}
        explainFailure={Boolean(selectedThreadID()) && !selectedThreadHasContent()}
        confirmed={!selectedThreadID() || !threadLoadError() && !awaitingAcceptedInputView() && !selectedThreadDetailPending()
          && threadCache().hasCurrentDetail(selectedThreadID()) && !selectedThreadSummaryNeedsDetail()}
        message={workspaceSyncMessage()} copy={copy().chat} onResync={resyncWorkspace} />
    </Show>
  </>);

  const threadSyncErrorNotice = () => (
    <Show when={selectedThread() ? threadLoadError() : ''}>
      {(message) => (
        <div class="flower-thread-sync-error flower-chat-notice">
          {errorNotice(
            acceptedInputPrompts().has(selectedThreadID()) ? copy().chat.inputAcceptedSyncFailed
              : threadCache().hasCurrentDetail(selectedThreadID()) ? copy().chat.syncStatusFailed : copy().chat.threadLoadErrorTitle,
            message(),
            <FlowerFailureRetry onClick={retrySelectedThreadDetail}>{copy().chat.handlerRetry}</FlowerFailureRetry>,
          )}
        </div>
      )}
    </Show>
  );

  const initialThreadErrorNotice = () => <Show when={selectedThreadLoadFailed()}>
    <div class="flower-thread-load-error flower-chat-notice">
      {errorNotice(
        createdForkThreadID() === selectedThreadID() ? copy().threadList.forkLoadFailed : copy().chat.threadLoadErrorTitle,
        threadLoadError(),
        <FlowerFailureRetry class="flower-thread-load-retry" onClick={retrySelectedThreadDetail}>{copy().chat.handlerRetry}</FlowerFailureRetry>,
      )}
    </div>
  </Show>;

  const selectedThreadFallbackState = () => {
    if (selectedThreadLoadFailed()) return null;
    if (selectedThread()) return threadEmptyState();
    if (selectedThreadLoading() || selectedThreadID()) return null;
    if (props.embeddedConversation?.emptyContent && !needsSetup() && !surfaceWarmupActive()) return props.embeddedConversation.emptyContent;
    if (showSetupWelcome()) return (
      <FlowerSetupWelcome copy={copy()} actions={noModelProfileSetupActions()} onOpenSettings={openSettings}
        onAction={(action) => void action.run().catch((error) => notifyComposerError(getErrorMessage(error)))} />
    );
    if (headerIsland() && !warmupCanReplaceTranscript()) return null;
    return warmupCanReplaceTranscript()
      ? warmupPanel()
      : (
          <FlowerEmptyState
            computerUseEnabled={computerUseEnabled()}
            copy={copy().emptyState}
            disabled={!readyForChat()}
            showSuggestions={presentation() !== 'companion'}
            workingDirectory={(
              <Show when={presentation() !== 'companion' && workingDirectoryPickerAvailable()}>
                <div class="flower-new-working-directory">
                  <span class="flower-new-working-directory-label">{copy().chat.projectDirectoryLabel}</span>
                  <FlowerWorkingDirectoryControl
                    variant="select"
                    name={displayedWorkingDirectoryLabel()}
                    title={workingDirectoryPickerTitle()}
                    disabled={!canPickWorkingDirectory()}
                    expanded={workingDirectoryPickerOpen()}
                    onClick={openWorkingDirectoryPicker}
                  />
                  <Show when={displayedWorkingDirectory()}>
                    <button type="button" class="flower-working-directory-control flower-working-directory-clear" aria-label={copy().chat.useScratchWorkspace}
                      title={copy().chat.useScratchWorkspace} disabled={!canPickWorkingDirectory()}
                      onClick={() => selectWorkingDirectory('')}><X class="h-3.5 w-3.5" aria-hidden="true" /></button>
                  </Show>
                </div>
              </Show>
            )}
            onSuggestionClick={(prompt) => {
              updateComposerSessionText(currentComposerSessionKey(), prompt);
              focusComposerAt(prompt.length);
            }}
          />
        );
  };

  const initialConversationFailureMessage = () => {
    const error = liveSyncState().error as { status?: number; code?: string } | undefined;
    if (props.adapter.connectLiveStream) {
      if ([401, 403].includes(Number(error?.status))) return copy().chat.initialAuthorization;
      if (Number(error?.status) === 423) return copy().chat.initialLocked;
      if (Number(error?.status) === 426 || error?.code === 'flower_live_version_error') return copy().chat.syncVersion;
      if (Number(error?.status) === 429) return copy().chat.syncCapacity;
      if (error?.code === 'flower_live_handshake_timeout') return copy().chat.syncTimeout;
    }
    return copy().chat.history.failed;
  };
  const warmupPanel = (initial = false) => {
    const failed = () => initial && initialConversationFailed();
    const title = () => failed() ? copy().threadList.title : warmupTitle();
    return (
      <Show when={initial && companionCollapsed()} fallback={<>
        <Show when={initial && props.headerTrailingActions}>
          <div class="flower-readiness-header-actions">{props.headerTrailingActions}</div>
        </Show>
      <div class={cn('flower-warmup', initial && 'h-full col-span-full')} role="status" aria-live="polite" aria-label={title()} aria-busy={!failed()}>
        <div class="flower-warmup-panel">
          <FlowerSoftAuraIcon class="redeven-flower-soft-aura-lg h-14 w-14" />
          <div class="flower-warmup-copy">
            <Show when={!initial}><div class="flower-warmup-eyebrow">{warmupPhaseLabel()}</div></Show>
            <h2>{title()}</h2>
            <p>{failed() ? initialConversationFailureMessage() : initial ? copy().chat.threadLoading : warmupDetail()}</p>
          </div>
          <Show when={!failed()} fallback={
            <Button size="sm" variant="outline" icon={Refresh} onClick={() => {
              if (props.adapter.connectLiveStream && liveSyncState().status !== 'reconnecting') liveTransport.restart();
              else void refreshThreads();
            }}>{copy().chat.handlerRetry}</Button>
          }>
            <div class="flower-warmup-indicator" aria-hidden="true"><div class="flower-warmup-indicator-bar" /></div>
          </Show>
        </div>
      </div>
      </>}>
        <FlowerCompanionReadiness ref={element => { companionReadinessRef = element; }}
          label={failed() ? initialConversationFailureMessage() : copy().chat.threadLoading}
          busy={!failed()} regionID={props.companionRegionID} onOpen={() => {
            const owner = deepActiveElement(document);
            props.onCompanionOpenRequest?.();
            queueMicrotask(() => {
              if (!companionCollapsed() && surfaceEngaged() && surfaceRef?.isConnected && !surfaceRef.closest('[inert]')
                && (deepActiveElement(document) === owner || deepActiveElement(document) === document.body)) surfaceRef.focus({ preventScroll: true });
            });
          }} />
      </Show>
    );
  };

  const modelMenuItem = (option: ComposerModelOption) => {
    const selected = () => option.id === menuSelectedModelID();
    const unavailableReason = () => option.unavailableReason ?? (option.pending ? copy().chat.modelsChecking : copy().settings.dialog.catalog.unavailableModel);
    return (
      <button
        type="button"
        class={cn('flower-model-menu-item', selected() && 'flower-model-menu-item-active')}
        data-model-source={option.source}
        role="option"
        aria-selected={selected()}
        aria-description={option.disabled ? unavailableReason() : undefined}
        title={option.disabled ? `${option.label} · ${unavailableReason()}` : option.label}
        disabled={option.disabled}
        onClick={() => {
          if (option.disabled) return;
          closeModelMenu(selectedProviderDisabled() ? 'composer' : true);
          void updateComposerModelID(option.id);
        }}
      >
        <FlowerModelOptionContent option={option} selected={selected()} pendingLabel={copy().chat.modelsChecking} unavailableLabel={copy().settings.dialog.catalog.unavailableModel} />
      </button>
    );
  };

  const modelSourceStatusRow = (placement: 'footer' | 'menu') => (
    <Show when={unavailableModelSource()?.state !== 'connecting' && unavailableModelSource()} keyed>
      {(status) => {
        const recoveryActions = modelSourceRecoveryAction(status);
        return (
          <div
            class={cn('flower-model-source-status', `flower-model-source-status-${placement}`)}
            classList={{ 'flower-model-source-status-setup': recoveryActions.length > 1 }}
            data-state={status.state}
            data-placement={placement}
          >
            <AlertTriangle class="flower-model-source-status-icon" aria-hidden="true" />
            <span class="flower-model-source-status-message" title={modelSourceStatusMessage()}>
              {modelSourceStatusMessage()}
            </span>
            <span class="flower-model-source-status-actions">
              <button
                type="button"
                class="flower-model-source-status-action flower-model-source-status-refresh"
                aria-label={copy().threadList.refreshLabel}
                title={copy().threadList.refreshLabel}
                aria-busy={modelSourceRefreshing() ? 'true' : undefined}
                disabled={modelSourceRefreshing()}
                onClick={() => void refreshModelSource()}
              >
                <Refresh class="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <For each={recoveryActions}>
                {(value) => (
                  <button
                    type="button"
                    class="flower-model-source-status-action"
                    data-model-source-action={value.id}
                    aria-label={value.action.label}
                    title={value.action.label}
                    classList={{ 'flower-model-source-status-action-text': recoveryActions.length > 1 }}
                    onClick={() => {
                      void value.action.run().catch((error) => notifyComposerError(getErrorMessage(error)));
                    }}
                  >
                    {recoveryActions.length > 1 ? value.action.label : value.id === 'connection_center'
                      ? <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />
                      : <Settings class="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                )}
              </For>
            </span>
          </div>
        );
      }}
    </Show>
  );

  const permissionMenu = () => (
    <Show when={permissionMenuPresence.mounted()}>
      <SurfaceAnchoredLayer anchor={permissionTrigger()} gap={8} class="flower-permission-menu-layer"
        style={{ 'z-index': 'calc(var(--flower-layer-subagent-dropdown, 120) + 2)' }}
        onAnchorDisconnect={() => closePermissionMenu(false)} data-flower-floating-layer="true">
        <div
          id="flower-composer-permission-menu"
          ref={permissionMenuRef}
          class="flower-permission-menu floe-floating-presence floe-floating-menu"
          data-floe-surface="floating"
          data-floating-presence={permissionMenuPresence.state()}
          aria-hidden={permissionMenuPresence.exiting() ? 'true' : undefined}
          inert={permissionMenuPresence.exiting()}
          data-floe-local-interaction-surface="true"
          role="listbox"
          aria-label={copy().chat.permissionSelectorLabel}
          aria-activedescendant={permissionOptionID(FLOWER_PERMISSION_TYPES[permissionMenuActiveIndex()] ?? composerPermissionType() ?? 'readonly')}
          onKeyDown={handlePermissionMenuKeyDown}
        >
          <div class="flower-permission-menu-caption" aria-hidden="true">{copy().chat.permissionSelectorLabel}</div>
          <For each={FLOWER_PERMISSION_TYPES}>
            {(permissionType, index) => {
              const itemCopy = createMemo(() => copy().settings.permissionTypes[permissionType]);
              const selected = createMemo(() => composerPermissionType() === permissionType);
              return (
                <div class="flower-permission-menu-entry">
                  <button
                    id={permissionOptionID(permissionType)}
                    type="button"
                    role="option"
                    tabIndex={permissionMenuActiveIndex() === index() ? 0 : -1}
                    data-permission-type={permissionType}
                    aria-selected={selected()}
                    aria-describedby={`${permissionOptionID(permissionType)}-description`}
                    class={cn('flower-permission-menu-item', selected() && 'flower-permission-menu-item-active')}
                    onMouseEnter={() => setPermissionMenuActiveIndex(index())}
                    onFocus={() => setPermissionMenuActiveIndex(index())}
                    onClick={() => void updateComposerPermissionType(permissionType)}
                  >
                    <span class="flower-permission-menu-row">
                      <Dynamic component={FLOWER_PERMISSION_ICONS[permissionType]} class="flower-permission-menu-icon" aria-hidden="true" />
                      <span class="flower-permission-menu-label">{itemCopy().label}</span>
                      <Show when={selected()}>
                        <Check class="flower-permission-menu-check" aria-hidden="true" />
                      </Show>
                    </span>
                  </button>
                  <span id={`${permissionOptionID(permissionType)}-description`} class="flower-permission-menu-description">{itemCopy().description}</span>
                </div>
              );
            }}
          </For>
        </div>
      </SurfaceAnchoredLayer>
    </Show>
  );

  const modelMenu = () => (
    <Show when={modelMenuPresence.mounted()}>
      <SurfaceAnchoredLayer anchor={modelTrigger()} align="start" gap={8}
        class="flower-model-menu-layer" style={{ 'z-index': 'calc(var(--flower-layer-subagent-dropdown, 120) + 2)' }} onAnchorDisconnect={() => { if (modelMenuOpen()) closeModelMenu(false); }}
        data-flower-floating-layer="true">
        <div
          ref={modelMenuRef}
          class="flower-model-menu floe-floating-presence floe-floating-menu"
          data-floe-surface="floating"
          data-floating-presence={modelMenuPresence.state()}
          aria-hidden={modelMenuPresence.exiting() ? 'true' : undefined}
          inert={modelMenuPresence.exiting()}
          role="dialog"
          aria-label={copy().settings.dialog.catalog.search}
          onKeyDown={handleModelMenuKeyDown}
        >
          <div class="flower-model-menu-header">
            <span class="flower-model-menu-heading" title={copy().settings.selectModelPlaceholder}>{copy().settings.selectModelPlaceholder}</span>
            <div class="flower-model-menu-search-field">
              <Input ref={modelSearchRef} class="flower-model-menu-search" leftIcon={<Search class="flower-model-menu-search-icon" aria-hidden="true" />} value={modelQuery()} onInput={(event) => setModelQuery(event.currentTarget.value)} placeholder={copy().settings.dialog.catalog.search} aria-label={copy().settings.dialog.catalog.search} size="sm" />
            </div>
            <button type="button" class="flower-model-menu-close" aria-label={copy().settings.closeModelSelection} title={copy().settings.closeModelSelection} onClick={() => closeModelMenu(true)}><X aria-hidden="true" /></button>
          </div>
          <div class="flower-model-menu-list" role="listbox" aria-label={copy().settings.dialog.catalog.search}>
            <Show when={menuModelOptions().length} fallback={<p class="flower-model-menu-empty">{composerCatalog().allProvidersDisabled ? copy().settings.dialog.catalog.noEnabledProviders : copy().settings.dialog.catalog.empty}</p>}>
              <For each={groupedModelOptions()}>{(group, index) => (
                <div class={cn('flower-model-menu-group', index() > 0 && 'flower-model-menu-group-separated')} data-model-source-group={group.source} role="group" aria-label={group.label}>
                  <div class="flower-model-menu-group-label">{group.label}</div>
                  <For each={group.options}>{modelMenuItem}</For>
                </div>
              )}</For>
            </Show>
          </div>
          <Show when={modelAvailabilityChecking() || modelDirectory()?.error || selectedModelNeedsAttention()}>
            <p class={modelAvailabilityChecking() ? "flower-visually-hidden" : "flower-model-menu-status"} role="status">{modelAvailabilityChecking() ? copy().chat.modelsChecking
              : modelDirectory()?.error === 'directory_timeout' ? copy().chat.modelsCheckTimedOut
              : modelDirectory()?.error ? copy().chat.modelsCheckFailed : selectedModelAvailabilityMessage()}</p>
          </Show>
          <div class="flower-model-menu-footer">
            <Button class="flower-model-menu-action" size="xs" variant="ghost" icon={Refresh} loading={modelAvailabilityChecking()} onClick={() => void refreshModelSource()}>{copy().settings.dialog.catalog.refresh}</Button>
            <Show when={props.modelManagement !== false}><Button class="flower-model-menu-action flower-model-menu-manage" size="xs" variant="ghost" icon={Settings} onClick={() => { closeModelMenu(false); openSettings(); }}>{copy().settings.dialog.catalog.manage}</Button></Show>
          </div>
          {modelSourceStatusRow('menu')}
        </div>
      </SurfaceAnchoredLayer>
    </Show>
  );

  const composerModelLoading = () => !surfaceWarmupActive() && settingsLoading();
  const composerNotices = () => (
    <Show when={bottomActionMode() === 'chat' && !companionCollapsed()}>
      <div class="flower-composer-notices">
        <Show when={!selectedProviderDisabled() && (needsSetup() || selectedModelNeedsAttention()) && !composerModelLoading() && !modelAvailabilityChecking() && (presentation() !== 'companion' || !unavailableModelSource())}>
          <div class="flower-setup-inline" role="status">{modelAvailabilityChecking() ? copy().chat.modelsChecking : selectedModelNeedsAttention() ? selectedModelAvailabilityMessage() : unavailablePlatformCatalog() ? copy().chat.modelsCheckFailed : selectedComposerModelID() ? copy().chat.modelsUnavailable : copy().chat.configureProviderBeforeChat}</div>
        </Show>
        <Show when={!anyModelReady() || selectedComposerModelID().startsWith('desktop:')}>{modelSourceStatusRow('footer')}</Show>
        <Show when={handlerNotice()}>
          {(notice) => <div role="alert" class="flower-handler-error-card">
            <div class="flower-handler-error-icon"><AlertTriangle class="h-3.5 w-3.5" /></div>
            <div class="flower-handler-error-copy">
              <div class="flower-handler-error-title">{notice().title}</div>
              <div class="flower-handler-error-message">{notice().message}</div>
            </div>
            <button type="button" class="flower-handler-retry" onClick={() => void resolveHandlerDecision().catch(() => undefined)}>
              {copy().chat.handlerRetry}
            </button>
          </div>}
        </Show>
      </div>
    </Show>
  );
  const modelAvailabilityChecking = () => Boolean(modelSourceRefreshing() || modelDirectory()?.checking || modelDirectory()?.models.some(model => model.state === 'pending') || modelDirectory()?.sources.some(source => source.state === 'pending'));
  const composerReasoningSegment = (measure = false) => (
    <Show when={composerReasoningVisible() || displayedReasoningLoading()}>
      <span class="flower-model-reasoning-divider" aria-hidden="true" />
      <Show when={!displayedReasoningLoading()} fallback={
        <span class="flower-reasoning-loading" role="status" aria-label={copy().chat.reasoningLoading} title={copy().chat.reasoningLoading}><span aria-hidden="true">…</span></span>
      }>
        <FlowerReasoningControl copy={copy().reasoningControl} compact variant="segment"
          capability={displayedReasoningCapability()} selection={acceptedComposerSettings()?.reasoning_selection ?? composerReasoningSelection()}
          label={reasoningControlLabel()} readOnly={measure || !composerReasoningInteractive()}
          onMenuElement={measure ? undefined : element => { reasoningMenuRef = element; }}
          onChange={measure ? undefined : selection => { void updateComposerReasoningSelection(selection); }} />
      </Show>
    </Show>
  );
  const composerModelTriggerContents = () => (<>
    <Show when={selectedModelNeedsAttention() && !selectedProviderDisabled()}><AlertTriangle class="flower-model-reasoning-warning" aria-hidden="true" /></Show>
    <span class="flower-model-reasoning-model-label">{selectedThreadModelLabel()}</span>
    <Show when={selectedProviderDisabled()}><span class="flower-model-provider-disabled">{copy().settings.providerDisabled}</span></Show>
    <ChevronDown class="flower-model-reasoning-chevron" aria-hidden="true" />
  </>);
  const modelReasoningSelector = (location: FlowerComposerControlLocation = 'inline') => (
    <Show
      when={!surfaceWarmupActive()}
      fallback={(
        <span class={cn('flower-model-chip', `flower-composer-control-${location}`, surfaceWarmupActive() && 'flower-model-chip-warmup')}>
          {warmupModelLabel()}
        </span>
      )}
    >
      <div
        class={cn('flower-model-reasoning-control', `flower-composer-control-${location}`)}
        data-flower-composer-control="model_reasoning"
        data-has-reasoning={composerReasoningVisible() || displayedReasoningLoading() ? 'true' : 'false'}
        data-model-pending={modelPatchPending() ? 'true' : 'false'}
      >
        <button
          ref={setModelTrigger}
          type="button"
          class="flower-model-reasoning-model-trigger"
          disabled={!composerModelInteractive() || modelPatchPending()}
          aria-haspopup="dialog"
          aria-expanded={modelMenuOpen()}
          aria-label={selectedModelNeedsAttention()
            ? `${copy().chat.modelLabel}: ${selectedThreadModelLabel()}. ${selectedModelAvailabilityMessage()}`
            : `${copy().chat.modelLabel}: ${selectedThreadModelLabel()}`}
          title={selectedModelNeedsAttention()
            ? `${selectedThreadModelLabel()}. ${selectedModelAvailabilityMessage()}`
            : `${copy().chat.modelLabel}: ${selectedThreadModelLabel()}`}
          onClick={() => { if (modelMenuOpen()) { closeModelMenu(false); return; } openModelMenu(); }}
          onKeyDown={handleModelTriggerKeyDown}
        >
          {composerModelTriggerContents()}
        </button>
        {composerReasoningSegment()}
      </div>
    </Show>
  );

  const readOnlyComposerChip = (location: FlowerComposerControlLocation = 'inline') => (
    <div
      class={cn('flower-composer-readonly-chip', `flower-composer-control-${location}`)}
      data-flower-composer-control="read_only"
      title={selectedThreadReadOnlyReason()}
    >
      {selectedThreadReadOnlyDisplay()}
    </div>
  );

  const composerControlLabel = (id: FlowerComposerControlID): string => {
    switch (id) {
      case 'permission':
        return copy().chat.permissionSelectorLabel;
      case 'model_reasoning':
        return composerReasoningEnabled()
          ? `${copy().chat.modelLabel} / ${reasoningControlLabel()}`
          : copy().chat.modelLabel;
      case 'read_only':
        return selectedThreadReadOnlyDisplay();
      default:
        return '';
    }
  };

  const composerControlMeasure = (id: FlowerComposerControlID) => {
    switch (id) {
      case 'permission':
        return (
          <span class="flower-permission-trigger flower-composer-control-measure" data-permission-type={displayedPermissionType()}>
            {permissionContents()}
          </span>
        );
      case 'model_reasoning':
        return (
          <span
            class="flower-model-reasoning-control flower-composer-control-measure"
            data-has-reasoning={composerReasoningVisible() || displayedReasoningLoading() ? 'true' : 'false'}
          >
            <span class="flower-model-reasoning-model-trigger">
              {composerModelTriggerContents()}
            </span>
            {composerReasoningSegment(true)}
          </span>
        );
      case 'read_only':
        return (
          <span class="flower-composer-readonly-chip flower-composer-control-measure">
            {selectedThreadReadOnlyDisplay()}
          </span>
        );
      default:
        return null;
    }
  };

  const composerControl = (id: FlowerComposerControlID, location: FlowerComposerControlLocation) => {
    switch (id) {
      case 'permission':
        return permissionSelector();
      case 'model_reasoning':
        return modelReasoningSelector(location);
      case 'read_only':
        return readOnlyComposerChip(location);
      default:
        return null;
    }
  };

  const composerMorePanel = () => (
    <Show when={composerMorePresence.mounted() && composerOverflowControlIDs().length > 0}>
      <SurfaceAnchoredLayer
        anchor={composerMoreTrigger()}
        gap={8}
        onAnchorDisconnect={() => closeComposerMore(false)}
        style={{ 'z-index': 'var(--flower-layer-subagent-dropdown, 120)' }}
        class="flower-composer-more-layer"
        data-flower-floating-layer="true"
      >
        <div
          ref={composerMorePanelRef}
          class="flower-composer-more-panel floe-floating-presence floe-floating-menu"
          data-floe-surface="floating"
          data-floating-presence={composerMorePresence.state()}
          aria-hidden={composerMorePresence.exiting() ? 'true' : undefined}
          inert={composerMorePresence.exiting()}
          role="dialog"
          aria-label={copy().chat.composerMoreLabel}
          tabIndex={-1}
          data-flower-composer-more-panel="true"
        >
          <For each={composerOverflowControlIDs()}>
            {(id) => (
              <div class="flower-composer-more-row" data-flower-composer-more-item={id}>
                <span class="flower-composer-more-label">{composerControlLabel(id)}</span>
                <span class="flower-composer-more-control">{composerControl(id, 'overflow')}</span>
              </div>
            )}
          </For>
        </div>
      </SurfaceAnchoredLayer>
    </Show>
  );

  const composerMoreButton = () => (
    <Show when={composerOverflowControlIDs().length > 0}>
      <div class="flower-composer-more-anchor">
        <button
          ref={setComposerMoreTrigger}
          type="button"
          class="flower-composer-more-button"
          aria-label={copy().chat.composerMoreLabel}
          title={copy().chat.composerMoreLabel}
          aria-haspopup="dialog"
          aria-expanded={composerMoreOpen()}
          onClick={() => {
            if (!composerMoreOpen()) {
              setComposerMoreOpen(true);
              return;
            }
            closeComposerMore(true);
          }}
        >
          <MoreHorizontal class="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </Show>
  );

  const composerControls = () => (
    <div
      ref={composerControlsViewportRef}
      class="flower-composer-controls-viewport"
      data-flower-composer-controls="true"
      aria-live="polite"
    >
      <div class="flower-composer-controls-inline">
        <For each={composerInlineControlIDs()}>
          {(id) => (
            <span class="flower-composer-control-slot" data-flower-composer-inline-item={id}>
              {composerControl(id, 'inline')}
            </span>
          )}
        </For>
      </div>
      <div ref={composerControlsMeasureRef} class="flower-composer-controls-measure" aria-hidden="true">
        <For each={composerControlIDs()}>
          {(id) => (
            <span data-flower-composer-control-measure={id}>
              {composerControlMeasure(id)}
            </span>
          )}
        </For>
      </div>
    </div>
  );

  const composerReferencePresence = createFloatingPresence({ open: composerReferenceMenuVisible, element: () => composerReferenceMenuRef });
  const composerReferenceMenu = () => (
    <Show when={composerReferencePresence.mounted()}>
      <SurfaceFloatingLayer
        owner={composerRef}
        position={composerReferenceMenuPosition()}
        estimatedSize={{
          width: composerReferenceMenuWidth(),
          height: composerReferenceMenuHeight(),
        }}
        class="flower-composer-reference-layer"
        data-flower-floating-layer="true"
      >
        <div
          ref={composerReferenceMenuRef}
          id={FLOWER_COMPOSER_REFERENCE_MENU_ID}
          class="flower-composer-reference-menu floe-floating-presence floe-floating-menu"
          data-floe-surface="floating"
          data-floating-presence={composerReferencePresence.state()}
          aria-hidden={composerReferencePresence.exiting() ? 'true' : undefined}
          inert={composerReferencePresence.exiting()}
          style={{ '--flower-composer-reference-width': `${composerReferenceMenuWidth()}px` } as JSX.CSSProperties}
          role="listbox"
          aria-label={copy().chat.composerReferencesLabel}
          aria-busy={composerReferenceSearchState().status === 'loading' ? 'true' : 'false'}
        >
          <Show when={composerReferenceLoadingVisible()}>
            <div class="flower-composer-reference-status" role="status" aria-live="polite">
              <Refresh class="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>{copy().chat.composerReferenceLoading}</span>
            </div>
          </Show>
          <Show when={composerReferenceSearchState().status === 'empty'}>
            <div class="flower-composer-reference-status" role="status" aria-live="polite">
              <FileText class="h-4 w-4" aria-hidden="true" />
              <span>{copy().chat.composerReferenceEmpty}</span>
            </div>
          </Show>
          <Show when={composerReferenceSearchState().status === 'error'}>
            <div class="flower-composer-reference-status flower-composer-reference-status-error" role="status" aria-live="polite">
              <AlertCircle class="h-4 w-4" aria-hidden="true" />
              <span>{copy().chat.composerReferenceError}</span>
              <button
                type="button"
                class="flower-composer-reference-retry"
                aria-label={attachmentCopy().retry}
                title={attachmentCopy().retry}
                onPointerDown={(event) => event.preventDefault()}
                onClick={retryComposerReferenceSearch}
              >
                <Refresh class="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </Show>
          <Show when={composerReferenceCandidates().length > 0}>
            <For each={composerReferenceCandidates()}>
              {(candidate, index) => {
                const key = () => composerReferenceCandidateKey(candidate);
                const active = () => key() === composerReferenceCandidateKey(composerReferenceActiveCandidate() ?? candidate);
                return (
                  <div
                    class="flower-composer-reference-option"
                    data-active={active() ? 'true' : 'false'}
                    data-kind={candidate.kind}
                    onPointerEnter={() => setComposerReferenceActiveKey(key())}
                  >
                    <button
                      id={`${FLOWER_COMPOSER_REFERENCE_OPTION_PREFIX}${index()}`}
                      type="button"
                      class="flower-composer-reference-option-main"
                      role="option"
                      tabIndex={-1}
                      disabled={composerReferenceMutationCount() > 0}
                      aria-selected={active() ? 'true' : 'false'}
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => void commitComposerReference(candidate)}
                    >
                      <span class="flower-composer-reference-option-icon" aria-hidden="true">
                        <FileItemIcon size={18} item={{ name: candidate.label, type: candidate.kind === 'directory' ? 'folder' : 'file' }} class="size-[18px] shrink-0" />
                      </span>
                      <span class="flower-composer-reference-option-copy">
                        <span class="flower-composer-reference-option-name">{candidate.label}</span>
                        <Show when={candidate.relativeParent}>
                          <span class="flower-composer-reference-option-path">{candidate.relativeParent}</span>
                        </Show>
                      </span>
                    </button>
                    <Show
                      when={candidate.kind === 'directory'}
                      fallback={<span class="flower-composer-reference-option-hint" aria-hidden="true">Tab</span>}
                    >
                      <button
                        type="button"
                        class="flower-composer-reference-enter"
                        aria-label={copy().chat.composerReferenceBrowseDirectory(candidate.label)}
                        title={copy().chat.composerReferenceBrowseDirectory(candidate.label)}
                        disabled={composerReferenceMutationCount() > 0}
                        onPointerDown={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                        }}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          completeComposerReference(candidate);
                        }}
                      >
                        <ChevronRight class="h-4 w-4" aria-hidden="true" />
                      </button>
                    </Show>
                  </div>
                );
              }}
            </For>
          </Show>
        </div>
      </SurfaceFloatingLayer>
    </Show>
  );

  const companionHeaderIdentity = () => (
    <div class="flower-companion-thread-switcher-anchor" ref={threadSwitcherRef}>
      <button
        ref={threadSwitcherTriggerRef}
        type="button"
        class="flower-companion-thread-trigger"
        aria-label={props.companionCopy?.label}
        title={companionCollapsedEmptySelection()
          ? props.companionCopy?.label || selectedThreadTitle()
          : selectedThreadTitle()}
        data-flower-companion-empty-selection={companionCollapsedEmptySelection() ? 'true' : undefined}
        data-flower-companion-compact-switcher={companionCompactThreadSwitcher() ? 'true' : undefined}
        aria-haspopup="listbox"
        aria-expanded={threadSwitcherOpen()}
        onClick={() => {
          if (companionCollapsed() || !surfaceEngaged()) {
            requestCompanionOpen();
            setThreadSwitcherOpen(true);
            return;
          }
          setThreadSwitcherOpen((open) => !open);
        }}
      >
        <FlowerIcon class="flower-companion-thread-trigger-icon h-4 w-4 shrink-0 text-primary" />
        <Show when={!companionCollapsedEmptySelection() || companionTaskEntry()}>
          <Show when={!companionCompactThreadSwitcher()}><span class="truncate">{selectedThreadTitle()}</span></Show>
          <ChevronDown class="flower-companion-thread-trigger-chevron h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Show>
      </button>
      <Show when={threadSwitcherPresence.mounted() && props.companionCopy}>
        {(switcherCopy) => (
          <div ref={threadSwitcherPanelRef} class="flower-companion-thread-switcher-popover floe-floating-presence floe-floating-menu"
            data-floating-presence={threadSwitcherPresence.state()}
            aria-hidden={threadSwitcherPresence.exiting() ? 'true' : undefined} inert={threadSwitcherPresence.exiting()}>
            <FlowerThreadSwitcher
              front={sidebarFront()}
              items={companionThreadItems()}
              activeThreadID={activeThreadID()}
              query={threadSwitcherQuery()}
              copy={switcherCopy()}
              onQueryChange={setThreadSwitcherQuery}
              onNewConversation={() => {
                closeThreadSwitcher(false);
                startCompose();
              }}
              onSelect={(threadID) => {
                closeThreadSwitcher(false);
                selectThread(threadID);
              }}
              onEscape={() => closeThreadSwitcher(true)}
            />
          </div>
        )}
      </Show>
    </div>
  );

  const composerTextEditor = () => (
    <Show
      when={activeInputQuestionIsSecret()}
      fallback={(
        <FlowerComposerTextarea
          bindEditor={(el, autosize) => {
            composerRef = el;
            composerAutosizeController?.dispose();
            composerAutosizeController = autosize;
            if (companionCollapsed()) autosize.suspend();
          }}
          placeholder={composerPlaceholder()}
          data-flower-shortcut-hint={composerContextPlaceholder() === undefined ? '' : undefined}
          value={composerTextValue()}
          disabled={composerTextareaDisabled()}
          readOnly={composerTextareaReadOnly()}
          aria-label={copy().chat.placeholder}
          data-flower-input-custom-answer={selectedInputRequest() && questionMode(activeInputQuestion()!) === 'select_or_write' ? 'true' : undefined}
          aria-autocomplete={composerReferenceEditingAllowed() || props.embeddedConversation?.pathReferencePicker || composerCommandMenuVisible() ? 'list' : undefined}
          aria-haspopup="listbox"
          aria-expanded={pathPickerMenu.visible() || composerReferenceMenuVisible() || composerCommandMenuVisible() ? 'true' : undefined}
          aria-controls={pathPickerMenu.visible() ? pathPickerMenu.id : composerReferenceMenuVisible()
            ? FLOWER_COMPOSER_REFERENCE_MENU_ID
            : composerCommandMenuVisible()
              ? FLOWER_COMPOSER_COMMAND_MENU_ID
              : companionCollapsed()
                ? props.companionRegionID
                : undefined}
          aria-activedescendant={pathPickerMenu.visible() ? pathPickerMenu.activeID() : composerReferenceMenuVisible()
            ? composerReferenceActiveOptionID()
            : composerCommandMenuVisible()
              ? flowerComposerCommandOptionID(composerCommandSuggested())
              : undefined}
          aria-describedby={companionCollapsed() ? companionDescriptionID() : undefined}
          onFocus={(event) => {
            setComposerFocused(true);
            const target = event.currentTarget;
            syncComposerSelection(target);
            if (!restoringCompanionFocus) requestCompanionForEditing();
          }}
          onBlur={() => {
            pathPickerMenu.dismissMenu();
            composerHistory.reset();
            setComposerFocused(false);
          }}
          onPointerDown={() => composerHistory.reset()}
          onClick={requestCompanionForEditing}
          onInput={handleComposerTextInput}
          onSelect={(event) => syncComposerSelection(event.currentTarget)}
          onKeyUp={(event) => syncComposerSelection(event.currentTarget)}
          onPaste={handleComposerPaste}
          onCompositionStart={() => {
            composerHistory.reset();
            setIsComposing(true);
            composerReferenceIndex?.softAbort();
            requestCompanionForEditing();
          }}
          onCompositionEnd={(event) => {
            setIsComposing(false);
            if (composerReferenceMutationActive()) {
              event.currentTarget.value = composerTextValue();
              return;
            }
            updateComposerText(event.currentTarget.value);
            syncComposerSelection(event.currentTarget);
            setComposerReferenceDismissedSignature('');
            composerAutosizeController?.schedule();
          }}
          onEditorKeyDown={handleComposerKeyDown}
        />
      )}
    >
      <input
        ref={(el) => {
          composerRef = el;
        }}
        type="password"
        class="w-full flower-body-copy leading-6 text-foreground placeholder:text-muted-foreground"
        placeholder={composerPlaceholder()}
        value={composerTextValue()}
        disabled={composerTextareaDisabled()}
        readOnly={composerTextareaReadOnly()}
        aria-label={copy().chat.placeholder}
        aria-haspopup="listbox"
        data-flower-input-custom-answer={selectedInputRequest() && questionMode(activeInputQuestion()!) === 'select_or_write' ? 'true' : undefined}
        onInput={(event) => updateComposerText(event.currentTarget.value)}
        onCompositionStart={() => setIsComposing(true)}
        onCompositionEnd={(event) => {
          setIsComposing(false);
          updateComposerText(event.currentTarget.value);
        }}
        onKeyDown={handleComposerKeyDown}
      />
    </Show>
  );

  const goalPresence = createFloatingPresence({ open: goalPopupOpen, element: () => goalPanelRef });
  let composerCommandMenuRef: HTMLDivElement | undefined;
  const commandPresence = createFloatingPresence({ open: composerCommandMenuVisible, element: () => composerCommandMenuRef });
  const showGoalControl = createMemo(() => Boolean(selectedGoal()?.status !== 'completed' && (selectedGoal()?.text || goalEditor())));
  const goalControls = () => (
    <Show when={showGoalControl()}>
      <button ref={goalTriggerRef} type="button" class="flower-goal-tag" aria-label={copy().chat.goalTitle}
        title={selectedGoal()?.text || copy().chat.goalDraft} aria-haspopup="dialog" aria-expanded={goalPopupOpen()}
        data-goal-status={selectedGoal()?.status} onClick={() => goalPopupOpen() ? closeGoalEditor() : openGoalEditor()}>
        <FlowerGoalIcon size={13} strokeWidth={1.65} aria-hidden="true" />{copy().chat.goalTitle}
        <Show when={selectedGoal()?.reviewing}><span class="flower-visually-hidden" role="status">{copy().chat.goalReviewing}</span></Show>
      </button>
      <Show when={goalPresence.mounted()}>
        <SurfaceFloatingLayer owner={goalTriggerRef} position={goalPopupPosition()} estimatedSize={goalPopupSize()} class="flower-goal-layer" data-flower-floating-layer="true">
          <div ref={goalPanelRef} role="dialog" aria-label={copy().chat.goalTitle} class="flower-goal-popup floe-floating-presence floe-floating-menu" data-floe-surface="floating"
            data-floating-presence={goalPresence.state()} aria-hidden={goalPresence.exiting() ? 'true' : undefined} inert={goalPresence.exiting()}>
            <div class="flower-goal-popup-header"><span class="flower-goal-popup-title"><FlowerGoalIcon size={15} strokeWidth={1.65} aria-hidden="true" />{copy().chat.goalTitle}</span>
              <div class="flower-goal-popup-controls">
                <button type="button" aria-label={copy().chat.goalDelete} title={copy().chat.goalDelete} disabled={goalPopupLoad() !== 'ready' || goalCurrentVersionSeen() === undefined || !selectedGoal()?.text || goalPending() || goalComposing() || props.adapter.canMutate === false || selectedThreadReadOnly()} onClick={() => void enqueueGoal('delete', '')}><Trash class="h-3.5 w-3.5" /></button>
                <button type="button" aria-label={copy().computer.close} title={copy().computer.close} onClick={() => closeGoalEditor()}><X class="h-3.5 w-3.5" /></button>
              </div>
            </div>
            <Show when={goalEditor()}>
              <div class="flower-goal-tabs" role="tablist" aria-label={copy().chat.goalTitle}>
                <For each={['current', 'draft'] as const}>{view => (
                  <button type="button" role="tab" id={goalPopupID + '-' + view} data-goal-view={view} aria-controls={goalPopupID}
                    aria-selected={goalPopupView() === view} tabIndex={goalPopupView() === view ? 0 : -1}
                    disabled={goalComposing()} onClick={() => showGoalView(view)}
                    onKeyDown={event => {
                      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                        event.preventDefault();
                        const next = event.key === 'Home' ? 'current' : event.key === 'End' ? 'draft' : view === 'current' ? 'draft' : 'current';
                        showGoalView(next);
                        event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[data-goal-view="' + next + '"]')?.focus();
                      }
                    }}>
                    {view === 'current' ? copy().chat.goalCurrent : copy().chat.goalDraft}
                    <Show when={view === 'draft'}><span class="flower-goal-unsaved">{copy().chat.goalUnsaved}</span></Show>
                  </button>
                )}</For>
              </div>
            </Show>
            <div id={goalPopupID} role={goalEditor() ? 'tabpanel' : undefined} aria-labelledby={goalEditor() ? goalPopupID + '-' + goalPopupView() : undefined} class="flower-goal-body" aria-busy={goalPopupLoad() === 'loading'}>
              <Show when={goalPopupLoad() === 'loading'}>
                <p class="flower-goal-loading" role="status"><StableText reserve={[copy().chat.goalConfirming]}>{copy().chat.goalConfirming}</StableText></p>
              </Show>
              <Show when={goalPopupLoad() === 'error'}><p class="flower-goal-notice" role="alert">{copy().chat.goalConfirmFailed}</p></Show>
              <Show when={goalPopupLoad() === 'ready' || goalPopupView() === 'draft' && goalEditor()}>
                <Show when={goalPopupLoad() === 'ready' && (goalDraftStale() || goalDeleteConflict())}>
                  <p class="flower-goal-notice" role="status">{copy().chat.goalUpdated}</p>
                </Show>
                <Show when={goalPopupView() === 'draft' || selectedGoal()?.text} fallback={<p class="flower-goal-notice">{copy().chat.goalMissing}</p>}>
                  <textarea ref={goalInputRef} aria-label={goalPopupView() === 'draft' ? copy().chat.goalDraft : copy().chat.goalTitle}
                    value={goalPopupView() === 'draft' ? goalEditor()?.text ?? '' : selectedGoal()?.text ?? ''} rows={4}
                    class="flower-goal-input" readOnly={!goalEditing() && Boolean(goalEditor()) || goalPopupLoad() !== 'ready' || props.adapter.canMutate === false || selectedThreadReadOnly()}
                    onCompositionStart={() => setGoalComposing(true)} onCompositionEnd={() => setGoalComposing(false)}
                    onInput={event => {
                      if (!goalEditing() && goalEditor() || goalPopupLoad() !== 'ready') return;
                      const editor = goalEditor();
                      if (!editor && event.currentTarget.value === (selectedGoal()?.text ?? '')) return;
                      batch(() => {
                        storeGoalEditor(currentComposerSessionKey(), { text: event.currentTarget.value, version: editor?.version ?? selectedGoal()?.version ?? 0 }, editor);
                        setGoalEditing(true);
                        setGoalPopupView('draft');
                      });
                    }}
                    onKeyDown={event => {
                      if (!event.isComposing && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                        event.preventDefault();
                        if (goalCanSave()) void enqueueGoal('set', goalEditor()?.text ?? '');
                      }
                    }} />
                </Show>
              </Show>
            </div>
            <Show when={goalPopupLoad() === 'error' || goalEditor()}>
              <div class="flower-goal-actions" inert={goalPopupLoad() === 'loading'} aria-busy={goalPopupLoad() === 'loading'}>
                <Show when={goalEditor()}><Button size="xs" class="flower-goal-discard" variant="ghost" disabled={goalComposing()} onClick={discardGoalDraft}>{copy().chat.goalDiscardDraft}</Button></Show>
                <Show when={goalPopupLoad() === 'error'} fallback={
                  <Show when={goalPopupView() === 'current' || !goalEditing() && !goalDraftStale()} fallback={
                    <Show when={goalEditing() && goalVersionReviewed()} fallback={<Button size="xs" class="flower-goal-primary" onClick={() => showGoalView('current')}>{copy().chat.goalViewCurrent}</Button>}>
                      <Button size="xs" class="flower-goal-primary" aria-label={goalDraftStale() ? copy().chat.goalReplace : copy().chat.goalSave} disabled={!goalCanSave() || goalPending() || goalComposing() || props.adapter.canMutate === false || selectedThreadReadOnly()} onClick={() => void enqueueGoal('set', goalEditor()?.text ?? '')}>
                        <StableText reserve={[copy().chat.goalSave, copy().chat.goalReplace]}>{goalDraftStale() ? copy().chat.goalReplace : copy().chat.goalSave}</StableText>
                      </Button>
                    </Show>
                  }>
                    <Button size="xs" class="flower-goal-primary" disabled={goalComposing() || props.adapter.canMutate === false || selectedThreadReadOnly()} onClick={continueGoalEditing}>{copy().chat.goalContinueEditing}</Button>
                  </Show>
                }><Button size="xs" class="flower-goal-primary" onClick={() => void confirmGoalPopup()}>{copy().chat.goalRetry}</Button></Show>
              </div>
            </Show>
          </div>
        </SurfaceFloatingLayer>
      </Show>
    </Show>
  );

  const progressLane = (conversation = false) => (
    <div class={cn('flower-model-status-lane', conversation && 'flower-model-status-lane--conversation')} data-flower-goal-visible={showGoalControl() ? '' : undefined}>
      <Show when={selectedThreadStopPending()} fallback={
        <Show when={!replyRetryPending(selectedThreadID()) || selectedRunProgress()} fallback={retryProgressLabel()}>
          <Show when={!props.adapter.connectLiveStream || livePresentationConfirmed()}>
            <FlowerProgressIndicator
              progress={selectedRunProgress()}
              outputCopy={copy().chat.outputProgress}
              label={selectedRunProgress() ? liveProgressLabel(selectedRunProgress()!.kind, selectedRunProgress()!.retry) : ''}
            />
          </Show>
        </Show>
      }><span class="flower-turn-stopping text-xs text-muted-foreground" role="status" aria-live="polite">{copy().chat.stopping}</span></Show>
      {goalControls()}
    </div>
  );

  // Keep the ordinary input mounted; inline revisions own a separate editor instance.
  const composerInputSurface = () => (
              <div
                data-floe-input-surface={!companionCollapsed() && (bottomActionMode() === 'chat' || (bottomActionMode() === 'input_request' && activeInputQuestionUsesTextEditor())) ? '' : undefined}
                data-floe-surface={companionCollapsed() ? 'flat' : 'inset'}
                class={cn(
                  'flower-composer p-3',
                  bottomActionMode() !== 'chat' && 'flower-decision-surface',
                )}
                aria-busy={composerReferenceMutationCount() > 0 ? 'true' : undefined}
                data-flower-bottom-mode={bottomActionMode()}
                data-flower-companion-compact={companionCompactComposer() ? 'true' : undefined}
                data-flower-attachment-drag={attachmentDragActive() ? 'true' : undefined}
                data-flower-text-entry={(bottomActionMode() === 'chat' || (bottomActionMode() === 'input_request' && activeInputQuestionUsesTextEditor())) && !composerTextareaDisabled() ? 'true' : undefined}
                ref={composerSurfaceRef}
                onFocusIn={() => setReferenceEditSessionKey(undefined)}
                onClick={handleComposerBlankClick}
                onDragEnter={(event) => {
                  if (!event.dataTransfer?.types.includes('Files')) return;
                  event.preventDefault();
                  if (composerCanQueueAttachmentIntent()) setAttachmentDragActive(true);
                }}
                onDragOver={(event) => {
                  if (!event.dataTransfer?.types.includes('Files')) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = composerCanQueueAttachmentIntent() ? 'copy' : 'none';
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setAttachmentDragActive(false);
                }}
                onDrop={(event) => {
                  setAttachmentDragActive(false);
                  if (!event.dataTransfer?.types.includes('Files')) return;
                  event.preventDefault();
                  const files = Array.from(event.dataTransfer?.files ?? []);
                  if (files.length === 0) return;
                  if (!composerCanQueueAttachmentIntent()) {
                    notifyComposerError(attachmentCopy().unavailable);
                    return;
                  }
                  queueComposerAttachmentIntent(currentComposerSessionKey(), { kind: 'add', files, source: 'drop' });
                }}
              >
                <Show when={companionCollapsed()}>{settingsReadNotice(true)}</Show>
                <Show when={companionCollapsed() && !props.companionCopy && !companionSummaryVisible()}>
                  <span
                    class={cn(
                      'flower-companion-collapsed-icon',
                      livePresentationConfirmed() && props.companionSummary?.running && 'flower-companion-collapsed-icon-running',
                    )}
                    aria-hidden="true"
                  >
                    <FlowerIcon />
                  </span>
                  <span
                    class={cn(
                      'flower-companion-collapsed-status',
                      `flower-companion-collapsed-status-${props.companionSummary?.priorityStatus ?? 'idle'}`,
                    )}
                    aria-hidden="true"
                  />
                </Show>
                <Show when={companionCollapsed() && props.companionCopy}>
                  <div
                    class="flower-companion-collapsed-thread-switcher"
                    data-flower-companion-empty-selection={companionCollapsedEmptySelection() ? 'true' : undefined}
                    data-flower-companion-compact-switcher={companionCompactThreadSwitcher() ? 'true' : undefined}
                  >
                    {companionHeaderIdentity()}
                  </div>
                </Show>
                <Show when={companionActionVisible()}>
                  <button
                    ref={companionActionRef}
                    type="button"
                    class="flower-companion-collapsed-action"
                    aria-controls={props.companionRegionID}
                    aria-expanded="false"
                    aria-label={companionEntry().text}
                    title={companionEntry().text}
                    onClick={activateCompanionEntry}
                  >
                    <span class="truncate">
                      {companionEntry().text}
                    </span>
                  </button>
                </Show>
                <Show when={companionSummaryVisible()}>
                  <button
                    type="button"
                    class={cn(
                      'flower-companion-collapsed-summary',
                      livePresentationConfirmed() && props.companionSummary?.running
                        && 'flower-companion-collapsed-summary-running',
                      props.companionSummary?.priorityStatus === 'failed'
                        && 'flower-companion-collapsed-summary-failed',
                      props.companionSummary?.ephemeralKind === 'completion'
                        && 'flower-companion-collapsed-summary-completion',
                    )}
                    data-flower-companion-status={props.companionSummary?.priorityStatus}
                    data-flower-companion-ephemeral-kind={props.companionSummary?.ephemeralKind}
                    data-flower-companion-task-entry={companionTaskEntry() ? 'true' : undefined}
                    title={props.companionSummary?.accessibleText}
                    aria-label={props.companionSummary?.accessibleText}
                    aria-controls={props.companionRegionID}
                    aria-expanded="false"
                    ref={companionSummaryRef}
                    onClick={activateCompanionEntry}
                  >
                    <Show when={!props.companionSummary?.task}><span
                      class={cn(
                        'flower-companion-collapsed-status',
                        `flower-companion-collapsed-status-${props.companionSummary?.priorityStatus ?? 'idle'}`,
                      )}
                      aria-hidden="true"
                    /></Show>
                    <span
                      class="flower-companion-collapsed-summary-text"
                      data-flower-companion-progress-kind={props.companionSummary?.task ? undefined : props.companionSummary?.progressKind}
                    >
                      <Show
                        when={!props.companionSummary?.task && props.companionSummary?.progressKind === 'output'}
                        fallback={props.companionSummary?.task?.detail || props.companionSummary?.task?.title || props.companionSummary?.visualText}
                      >
                        <FlowerCompanionLiveTailText
                          text={props.companionSummary?.visualText ?? ''}
                          identity={props.companionSummary?.progressIdentity ?? ''}
                        />
                      </Show>
                    </span>
                    <Show when={props.companionSummary?.task}>
                      {(task) => <>
                        <Show when={task().additionalCount > 0}>
                          <span class="flower-companion-task-count" aria-hidden="true">+{task().additionalCount}</span>
                        </Show>
                        <span class="flower-companion-task-status" aria-hidden="true">
                          <span class={`flower-companion-collapsed-status flower-companion-collapsed-status-${props.companionSummary?.priorityStatus}`} />
                          <span>{task().statusLabel}</span>
                        </span>
                      </>}
                    </Show>
                  </button>
                </Show>
                <Show when={companionCollapsed() && !companionActionVisible() && companionDescriptionID()}>
                  <span
                    id={companionDescriptionID()}
                    class="flower-visually-hidden"
                    role={companionSummaryAnnounces() ? 'status' : undefined}
                    aria-live={companionSummaryAnnounces() ? 'polite' : undefined}
                    aria-atomic={companionSummaryAnnounces() ? 'true' : undefined}
                  >
                    {props.companionSummary?.accessibleText}
                  </span>
                </Show>
                <Show when={bottomActionMode() === 'chat'}>{props.embeddedConversation?.composerContext}</Show>
                <div
                  class="flower-composer-content"
                  aria-hidden={companionActionVisible() || companionSummaryVisible() ? 'true' : undefined}
                  inert={companionActionVisible() || companionSummaryVisible()}
                >
                <Switch>
                  <Match when={bottomActionMode() === 'approval'}>
                    <Show when={selectedComposerApprovalActions().length > 0}>
                      <span class="flower-visually-hidden" role="status" aria-live="polite" aria-atomic="true">{approvalQueueAnnouncement()}</span>
                      <section
                        ref={(element) => { composerApprovalCardRef = element; }}
                        class="flower-approval-surface"
                        tabIndex={-1}
                        data-flower-approval-layout={selectedComposerApprovalActions().length === 1 ? 'single' : 'multi'}
                        aria-label={selectedComposerApprovalActions().length === 1
                          ? copy().chat.toolApprovalComposerTitle
                          : copy().chat.toolApprovalPendingCount(selectedComposerApprovalActions().length)}
                      >
                        <div class="flower-approval-queue-header">
                          <span class="flower-approval-queue-progress">{copy().chat.toolApprovalPendingCount(selectedComposerApprovalActions().length)}</span>
                          <Show when={selectedApprovalBatchActions().length !== selectedComposerApprovalActions().length}>
                            <span class="flower-approval-eligible-count">{copy().chat.toolApprovalEligibleCount(selectedApprovalBatchActions().length)}</span>
                          </Show>
                        </div>
                        <div class="flower-approval-queue-list" {...props.approvalScrollViewportProps}>
                          <FlowerKeyedList scope={selectedThreadID()} focusFallback={focusComposerIfConnected}
                            focusTarget={element => element}
                            each={selectedComposerApprovalActions()} identity={action => JSON.stringify([selectedThreadID(), action.turn_id, action.run_id, action.action_id])}>
                            {approval => {
                              const actionID = untrack(() => approval().action_id);
                              return approvalActionCard(actionID, approval, true);
                            }}
                          </FlowerKeyedList>
                        </div>
                        <div class="flower-composer-approval-actions flower-approval-queue-footer">
                          <div class="flower-approval-controls">
                            <Button variant="secondary" icon={FlowerStopIcon} size="icon" class="flower-composer-stop-thread rounded-full"
                              aria-label={selectedThreadStopLabel()} title={selectedThreadStopLabel()}
                              disabled={!selectedThreadCanStop() || selectedThreadStopPending()} loading={selectedThreadStopPending()}
                              onClick={() => void stopSelectedThreadFromComposer()} />
                            {permissionSelector()}
                          </div>
                          <span class="flower-approval-scope" title={copy().chat.toolApprovalScope}>{copy().chat.toolApprovalOnceScope}</span>
                          <Show when={selectedComposerApprovalActions().length > 1}>
                            <FlowerApprovalDecisionActions
                              label={copy().chat.toolApprovalPendingCount(selectedApprovalBatchActions().length)}
                              rejectLabel={copy().chat.toolApprovalRejectBatch(selectedApprovalBatchActions().length)}
                              approveLabel={copy().chat.toolApprovalApproveBatch(selectedApprovalBatchActions().length)}
                              rejectAriaLabel={copy().chat.toolApprovalRejectBatchAction(selectedApprovalBatchActions().length)}
                              approveAriaLabel={copy().chat.toolApprovalApproveBatchAction(selectedApprovalBatchActions().length)}
                              disabled={selectedApprovalBatchActions().length < 2 || selectedApprovalBatchActions().some(candidate => !approvalActionCanDecide(candidate))}
                              onReject={() => void submitApprovalBatchDecision(false)} onApprove={() => void submitApprovalBatchDecision(true)} />
                          </Show>
                        </div>
                      </section>
                    </Show>
                  </Match>
                  <Match when={bottomActionMode() === 'input_request'}>
                    {inputRequestPrompt(selectedInputRequest, { surface: 'composer' })}
                    <Show when={activeInputQuestionUsesTextEditor()}>
                      {composerTextEditor()}
                    </Show>
                    <Show when={!isToolOriginComputerInput(selectedInputRequest())}><div class="flower-decision-actions flower-input-request-actions">
                      <Show when={selectedThreadReadOnly()}>
                        <span class="flower-decision-readonly-status flower-composer-readonly-chip" role="status">
                          {selectedThreadReadOnlyDisplay()}
                        </span>
                      </Show>
                      <Button
                        variant="secondary"
                        icon={FlowerStopIcon}
                        size="icon"
                        class="flower-composer-stop rounded-full"
                        aria-label={selectedThreadStopLabel()}
                        title={selectedThreadStopLabel()}
                        disabled={!selectedThreadCanStop() || selectedThreadStopPending()}
                        loading={selectedThreadStopPending()}
                        onClick={() => void stopSelectedThreadFromComposer()}
                      />
                      <Button
                        variant="primary"
                        icon={ArrowUp}
                        size="icon"
                        class="flower-composer-continue flower-input-request-submit rounded-full"
                        aria-label={chatCopyValue('inputRequestSubmit', 'Continue')}
                        title={chatCopyValue('inputRequestSubmit', 'Continue')}
                        disabled={!selectedDecisionAvailable() || inputRequestIsSubmitting() || !inputRequestReadyToSubmit()}
                        loading={inputRequestIsSubmitting()}
                        onClick={() => void submitChat()}
                      />
                    </div></Show>
                  </Match>
                  <Match when={bottomActionMode() === 'chat'}>
                <input
                  ref={attachmentPickerRef}
                  class="flower-visually-hidden"
                  type="file"
                  multiple
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = '';
                    const pickerSessionKey = attachmentPickerSessionKey || currentComposerSessionKey();
                    const stale = attachmentPickerSessionKey && attachmentPickerLifetime !== draftCoordinator.read(pickerSessionKey).lifetime;
                    attachmentPickerSessionKey = '';
                    const target = attachmentReselectTarget;
                    attachmentReselectTarget = null;
                    if (stale || retiredThreadIDs.has(pickerSessionKey)) return;
                    if (pickerSessionKey && currentComposerSessionKey() === pickerSessionKey) {
                      scheduleComposerSelection(
                        composerRef instanceof HTMLTextAreaElement ? composerRef.selectionStart : 0,
                        composerRef instanceof HTMLTextAreaElement ? composerRef.selectionEnd : 0,
                        pickerSessionKey,
                      );
                    }
                    if (target) {
                      if (files[0] && pickerSessionKey === target.sessionKey) {
                        queueComposerAttachmentIntent(target.sessionKey, {
                          kind: 'reselect',
                          localID: target.localID,
                          file: files[0],
                        });
                      }
                      return;
                    }
                    if (files.length === 0) return;
                    queueComposerAttachmentIntent(pickerSessionKey, { kind: 'add', files, source: 'file' });
                  }}
                  onCancel={() => {
                    const pickerSessionKey = attachmentPickerSessionKey;
                    attachmentPickerSessionKey = '';
                    attachmentReselectTarget = null;
                    if (pickerSessionKey && currentComposerSessionKey() === pickerSessionKey) {
                      scheduleComposerSelection(
                        composerRef instanceof HTMLTextAreaElement ? composerRef.selectionStart : 0,
                        composerRef instanceof HTMLTextAreaElement ? composerRef.selectionEnd : 0,
                        pickerSessionKey,
                      );
                    }
                  }}
                />
                <span class="flower-visually-hidden" aria-live="polite" aria-atomic="true">
                  {composerReferenceAnnouncement()}
                </span>
                <span class="flower-visually-hidden" aria-live="polite" aria-atomic="true" data-flower-input-history-announcement>
                  {composerHistoryAnnouncement()}
                </span>
                <div class="flower-composer-badges">
                <Show when={composerHasReferences()}>
                  <div class="flower-composer-reference-lane" role="list" aria-label={copy().chat.composerReferencesLabel}>
                    <For each={composerReferences()}>
                      {(reference, index) => {
                        const contextTone = reference.kind === 'snapshot' ? reference.snapshot.kind === 'text' ? 'snapshot' : reference.snapshot.kind : reference.kind === 'thread' ? 'thread' : 'page_context';
                        return (
                        <div
                          class="flower-composer-reference-chip"
                          role="listitem"
                          title={flowerDraftReferenceDescription(reference)}
                          data-reference-kind={reference.kind}
                        >
                          <Show when={reference.kind === 'page_context' || reference.kind === 'thread' || reference.kind === 'snapshot'} fallback={<>
                            <span class="flower-composer-reference-chip-icon" aria-hidden="true">
                              <Show when={headerIsland()} fallback={<FileItemIcon size={18} item={{ name: reference.label, type: reference.kind === 'directory' ? 'folder' : 'file' }} class="size-[18px] shrink-0" />}><IslandGlyph kind={reference.kind === 'directory' ? 'folder' : 'file'} name={reference.label}/></Show>
                            </span>
                            <span class="flower-composer-reference-chip-label">{reference.label}</span>
                          </>}>
                            <button type="button" class="flower-composer-reference-chip-preview" title={reference.kind === 'snapshot' && reference.quoteComment || reference.label}
                              onClick={() => {
                                if (reference.kind === 'snapshot' && reference.quoteComment) {
                                  if (!quoteUnavailable()) setQuoteDraft({ threadID: selectedThreadID(), text: reference.snapshot.text, comment: reference.quoteComment, localID: reference.local_id });
                                  return;
                                }
                                captureSnapshotPreviewFocus(); setComposerSnapshotPreviewID({ sessionKey: currentComposerSessionKey(), localID: reference.local_id });
                              }}>
                              <Show when={headerIsland()} fallback={<FlowerContextIcon tone={contextTone} name={reference.label} />}><IslandGlyph kind={islandReferenceKind(contextTone)} name={reference.label}/></Show>
                              <span class="flower-composer-reference-chip-label">{reference.kind === 'snapshot' && reference.quoteComment || reference.label}</span>
                            </button>
                          </Show>
                          <button
                            ref={(el) => {
                              composerReferenceRemoveButtons.set(reference.local_id, el);
                              onCleanup(() => composerReferenceRemoveButtons.delete(reference.local_id));
                            }}
                            type="button"
                            class="flower-composer-reference-chip-remove"
                            aria-label={copy().chat.composerReferenceRemove(flowerDraftReferenceDescription(reference))}
                            title={copy().chat.composerReferenceRemove(flowerDraftReferenceDescription(reference))}
                            disabled={composerReferenceMutationCount() > 0 || !composerReferenceRemovalAllowed()}
                            onClick={() => void removeComposerReference(reference, index())}
                          >
                            {headerIsland() ? <IslandBadgeActionGlyph action="remove"/> : <XCircle class="h-3.5 w-3.5" aria-hidden="true" />}
                          </button>
                        </div>
                      ); }}
                    </For>
                  </div>
                </Show>
                <Show when={composerHasAttachments()}>
                  <FlowerAttachmentLane
                    items={composerAttachmentItems()}
                    island={headerIsland()}
                    loadAdmittedPreview={loadMessageAttachmentBlob}
                    copy={attachmentCopy()}
                    disabled={!composerAttachmentEditingAllowed()}
                    onRetry={localID => retryComposerAttachment(currentComposerDraftOperation(), localID)}
                    onReselect={reselectAttachment}
                    onCancel={(localID) => currentAttachmentController().cancel(localID)}
                    onRemove={(localID) => { if (composerAttachmentEditingAllowed()) currentAttachmentController().remove(localID); }}
                    onRestore={(localID) => void restoreLongTextAttachment(localID)}
                    onPreview={props.adapter.loadMessageAttachment || props.adapter.loadStagedAttachmentPreview || props.adapter.previewStagedAttachment ? previewStagedAttachment : undefined}
                    onFocusFallback={() => attachmentPickerButtonRef?.focus()}
                  />
                </Show>
                </div>
                <Show when={!goalCommand() && composerTextOverLimit()}>
                  <div class="flower-composer-over-limit" role="status">
                    {attachmentCopy().overLimit(FLOWER_INLINE_TEXT_CODE_POINT_LIMIT)}
                  </div>
                </Show>
                <Show when={invalidDraft()?.key === currentComposerSessionKey() && invalidDraft()?.text === currentComposerSessionDraft().chatDraft && !composerHasAttachments() && !composerHasExplicitReferences()}>
                  <div class="flower-composer-over-limit" role="status">{copy().chat.enterMessageBeforeSending}</div>
                </Show>
                <Show when={goalCommand()?.error}><p class="flower-goal-error" role="alert">{goalCommand()?.error}</p><p class="flower-goal-current">{selectedGoal()?.text}</p></Show>
                <FlowerComposerEntry goal={!!goalCommand()}>
                  <Show when={goalCommand()}>
                    <span class="flower-goal-command-chip"><FlowerGoalIcon size={13} strokeWidth={1.65} aria-hidden="true" />/goal<button type="button" aria-label={copy().computer.close} title={copy().computer.close} onClick={exitGoalCommand}><X class="h-3 w-3" /></button></span>
                  </Show>
                  {composerTextEditor()}
                </FlowerComposerEntry>
                <FlowerComposerFooter>
                    <div class="flower-model-stack">
                      {/* Readiness changes interactivity, never the toolbar's attachment entry. */}
                      <button
                        ref={attachmentPickerButtonRef}
                        type="button"
                        class="flower-composer-attachment-button"
                        aria-label={composerCanAddAttachments() ? attachmentCopy().add : attachmentCopy().unavailable}
                        title={composerCanAddAttachments() ? attachmentCopy().add : attachmentCopy().unavailable}
                        disabled={!composerCanAddAttachments()}
                        onClick={() => {
                          attachmentPickerSessionKey = currentComposerSessionKey();
                          attachmentPickerLifetime = draftCoordinator.read(attachmentPickerSessionKey).lifetime;
                          attachmentReselectTarget = null;
                          attachmentPickerRef?.click();
                        }}
                      >
                        <Show when={headerIsland()} fallback={<Plus aria-hidden="true" />}><IslandGlyph kind="attach"/></Show>
                      </button>
                      <Show when={props.embeddedConversation?.directoryReferencePicker}>
                        {picker => <button type="button" class="flower-composer-directory-reference"
                          title={picker().label} aria-label={picker().label} aria-haspopup="dialog"
                          disabled={!canPickDirectoryReference()}
                          onClick={() => {
                            if (canPickDirectoryReference()) setDirectoryReferenceRequest({
                              operation: currentComposerDraftOperation(), filesystemScope: filesystemScopeKey(),
                            });
                          }}>
                          <Folder aria-hidden="true" /><span>{picker().label}</span>
                        </button>}
                      </Show>
                      {composerControls()}
                    </div>
                    <div class="flower-composer-actions">
                  {composerMoreButton()}
                {composerMorePanel()}
                      <Show when={selectedContextUsage() ?? (selectedThread()?.model_context ? {} : undefined)}>
                        {(contextUsage) => (
                          <FlowerComposerContextIndicator
                            usage={contextUsage()}
                            modelContext={selectedThread()?.model_context}
                            copy={copy()}
                          />
                        )}
                      </Show>
                      <FlowerComposerActions action={composerPrimaryActionKind()} chat={copy().chat} disabled={composerPrimaryActionDisabled()}
                        sending={!!selectedComposerPendingSend()} preparingSend={composerSendPreparing()} resuming={resumingThreads().has(selectedThreadID())}
                        commandLabel={goalCommand() || composerCommandSuggested() === '/goal' ? copy().chat.goalTitle : composerCommandSuggested() === '/plugin' ? '/plugin' : copy().chat.compactContext}
                        canStop={selectedThreadCanStop()} stopLabel={selectedThreadStopLabel()} stopping={selectedThreadStopPending()}
                        target={composerActionTarget} activate={executeComposerPrimaryAction} />
                    </div>
                </FlowerComposerFooter>
                  </Match>
                </Switch>
              </div>
            </div>
  );

  const composerPanel = () => (
        <div class="flower-chat-bottom-dock" data-flower-action-layout={bottomActionMode()}>
          <Show when={showScrollToLatestButton()}>
            <div class="flower-scroll-to-latest-float">
              <button
                type="button"
                class="flower-scroll-to-latest-button"
                data-flower-scroll-to-latest
                data-pointer-blocked={transcriptScroll.latestPointerBlocked() ? 'true' : undefined}
                onPointerDown={transcriptScroll.onPointerDown}
                onKeyDown={transcriptScroll.onKeyDown}
                aria-label={copy().chat.scrollToLatest}
                title={copy().chat.scrollToLatest}
                onClick={() => returnToLatest()}
              >
                <ChevronDown class="h-4 w-4" />
              </button>
            </div>
          </Show>
          <div class="flower-chat-bottom-dock-track">
            <Show when={!props.embeddedConversation}>{progressLane()}</Show>
            <div class="flower-composer-anchor">
              <Show when={bottomActionMode() !== 'approval'}>
                {pathPickerMenu.render()}
                {composerReferenceMenu()}
                <Show when={commandPresence.mounted()}>
                  <div
                    id={FLOWER_COMPOSER_COMMAND_MENU_ID}
                    data-floe-surface="floating"
                    class="flower-composer-command-menu floe-floating-presence floe-floating-menu"
                    ref={composerCommandMenuRef}
                    data-floating-presence={commandPresence.state()}
                    aria-hidden={commandPresence.exiting() ? 'true' : undefined}
                    inert={commandPresence.exiting()}
                    role="listbox"
                    aria-label={copy().chat.commandMenuLabel}
                    aria-activedescendant={flowerComposerCommandOptionID(composerCommandSuggested())}
                  >
                    <For each={composerCommandChoices()}>{command => <button
                      id={flowerComposerCommandOptionID(command)}
                      type="button"
                      role="option"
                      aria-selected={composerCommandSuggested() === command}
                      class="flower-composer-command-item"
                      disabled={command === '/plugin' && !props.onOpenPluginCreation}
                      onPointerDown={(event) => event.preventDefault()}
                      onPointerMove={() => setComposerCommandIndex(composerCommandChoices().indexOf(command))}
                      onClick={() => executeComposerCommand(command)}
                    >
                      <Switch>
                        <Match when={command === '/goal'}><FlowerGoalIcon class="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" /></Match>
                        <Match when={command === '/plugin'}><Workflow class="h-3.5 w-3.5" aria-hidden="true" /></Match>
                        <Match when={command === '/compact'}><Clock class="h-3.5 w-3.5" aria-hidden="true" /></Match>
                      </Switch>
                      <span class="flower-composer-command-content">
                        <span class="flower-composer-command-token">{command}</span>
                        <span class="flower-composer-command-description">{command === '/compact' ? copy().chat.commandCompactContext : command === '/goal' ? copy().chat.commandGoal : copy().chat.commandPlugin}</span>
                      </span>
                    </button>}</For>
                  </div>
                </Show>
                <Show when={(selectedThread()?.restored_inputs?.length ?? 0) > 0}>
                  <section class="flower-restored-inputs" aria-label={copy().chat.restoredInputTitle}>
                    <h4>{copy().chat.restoredInputTitle}</h4>
                    <p>{copy().chat.restoredInputDescription}</p>
                    <For each={selectedThread()?.restored_inputs}>{(item) => {
                      const text = () => [item.input.text ?? '', ...(item.input.attachments ?? []).map((attachment) => attachment.name), ...(item.input.references ?? []).map((reference) => ('text' in reference ? reference.text : '') || reference.label)].filter(Boolean).join('\n');
                      return <div class="flower-restored-input" data-flower-restored-input-id={item.id}>
                        <pre>{text()}</pre>
                        <button type="button" class="flower-copy-input" onClick={() => void writeClipboardText(text(), copy().chat.restoredInputCopy).catch((error) => notifyThreadActionError(getErrorMessage(error)))}>{copy().chat.restoredInputCopy}</button>
                      </div>;
                    }}</For>
                  </section>
                </Show>
                {queuedTurnsDock()}
                {controlMore('queued')}
                {controlMore('restored')}
              </Show>
              {controlMore('pending')}
              {composerNotices()}
              {composerInputSurface()}
            </div>
          </div>
        </div>
  );

  const computerHeaderLabel = () => isBrowserInstallInput(selectedInputRequest()) || isBrowserConnectionInput(selectedInputRequest())
    ? selectedComputerAssistance().title
    : `${computerStageHistorical() ? copy().chat.computerViewLastScreenshot : copy().chat.computerStageRestore}. ${copy().chat.computerStageStatus[computerStageSessionState()]}`;
  const subagentHeaderLabel = () => {
    const items = selectedSubagentItems();
    if (!items.length) return selectedChildCount() ? `${subagentsCopy().openLabel} · ${subagentsCopy().activity.agentsCount(String(selectedChildCount()))}` : subagentsCopy().openLabel;
    const statuses = [...new Set(items.map(item => item.status))];
    return `${subagentsCopy().openLabel} · ${statuses.map(status => (
      `${subagentStatusLabel(status)}: ${subagentsCopy().activity.agentsCount(String(items.filter(item => item.status === status).length))}`
    )).join(' · ')}`;
  };
  const [taskFilesOpen, setTaskFilesOpen] = createSignal(false);
  const [taskFilesInitialView, setTaskFilesInitialView] = createSignal<'files' | 'working'>('files');
  const [pendingTaskFilesThread, setPendingTaskFilesThread] = createSignal('');
  createEffect(() => {
    const target = pendingTaskFilesThread();
    if (!target) return;
    const pending = pendingThreadSelection();
    if (pending && pending !== target) { setPendingTaskFilesThread(''); return; }
    if (!pending && selectedThreadID() === target && !selectedThreadDetailPending()) {
      setPendingTaskFilesThread('');
      setTaskFilesOpen(true);
    }
  });
  const showTaskMaterialSource = async (itemID: string) => {
    const owner = mainReading.current();
    if (!owner) return;
    setTaskFilesOpen(false);
    transcriptScroll.stopFollowing();
    setHistoryBusy(true); setHistoryError('');
    try {
      if (!await mainReading.reveal({ kind: 'item', id: itemID }) && mainReading.current() === owner) setHistoryError(copy().chat.history.failed);
    } catch (error) { if (mainReading.current() === owner && !(error instanceof DOMException && error.name === 'AbortError')) setHistoryError(copy().chat.history.failed); }
    finally { if (mainReading.current() === owner) setHistoryBusy(false); }
  };

  const taskMaterialSourceAction = createMemo(() => mainReading.current() ? showTaskMaterialSource : undefined);
  const openThreadFiles = () => { setTaskFilesInitialView('files'); setTaskFilesOpen(true); };
  const openThreadSubagents = (source: HTMLElement) => { subagentTriggerRef = source; openSubagents(); };
  const connectionAction = { id: 'connections', visible: () => Boolean(!headerIsland() && computerUseEnabled() && selectedThreadID() && props.adapter.computerManagement),
    label: () => copy().computer.title, icon: () => <Link class="h-4 w-4" aria-hidden="true" />,
    run: () => setComputerDialog('settings') };
  const settingsAction = { id: 'settings', visible: () => props.modelManagement !== false, label: () => copy().chat.settingsLabel,
    icon: () => headerIsland() ? <IslandGlyph kind="settings"/> : <Settings class="h-4 w-4" aria-hidden="true" />, run: openSettings };
  const headerMoreActions = createMemo(() => presentation() === 'full' && selectedThreadID() && !props.embeddedConversation
    ? [connectionAction, settingsAction].filter(action => action.visible()) : []);
  const headerActionDefinitions: readonly (Omit<FlowerConversationAction, 'label' | 'disabled'> & {
    visible: Accessor<boolean>;
    label: Accessor<string>;
    disabled?: Accessor<boolean>;
  })[] = [
    { id: 'task-files', visible: () => Boolean(props.embeddedConversation && props.adapter.loadTaskFiles && selectedThreadID()), label: () => copy().taskFiles.title,
      icon: () => <Folder class="h-4 w-4" aria-hidden="true" />, run: openThreadFiles },
    connectionAction,
    { id: 'computer-stage', visible: () => Boolean(computerStageAvailable() && selectedComputerStage()),
      label: computerHeaderLabel, icon: () => <MonitorPointer size={15} aria-hidden="true" />,
      run: source => {
        if (isBrowserInstallInput(selectedInputRequest())) { setComputerDialog('installation'); return; }
        if (isBrowserConnectionInput(selectedInputRequest())) { setComputerDialog('connection'); return; }
        restoreComputerStage(source);
      } },
    { id: 'new-conversation', visible: () => presentation() === 'companion' && !props.embeddedConversation,
      label: () => copy().chat.newChat, icon: () => headerIsland() ? <IslandGlyph kind="compose"/> : <Plus class="h-4 w-4" aria-hidden="true" />,
      disabled: surfaceWarmupActive, run: startCompose },
    { id: 'subagents', visible: () => Boolean(props.embeddedConversation && !headerIsland()), label: subagentHeaderLabel,
      icon: () => <FlowerSubagentIcon class="h-4 w-4" />, run: openThreadSubagents },
    settingsAction,
  ];
  const conversationHeaderActions = createMemo<readonly FlowerConversationAction[]>(() => headerActionDefinitions
    .filter(action => action.visible()).map(action => ({
      id: action.id, label: action.label(), icon: action.icon, disabled: action.disabled?.(), run: action.run,
    })));

  const threadStatusCard = () => (
    <Show when={!props.embeddedConversation && surfaceEngaged() && transcriptVisible() && !companionCollapsed() && sidePanel() === 'chat' && !pendingThreadSelection() && selectedThreadID()} keyed>{thread =>
      <FlowerThreadStatusCard thread={thread} busy={selectedThreadLiveStatus() === 'running'} writable={props.adapter.canMutate !== false && !selectedThreadReadOnly()} adapter={props.adapter} copy={copy()}>
        <Show when={sideParent()}>
          <div class="flower-status-side-actions">
            <button ref={sideLauncher} type="button" class="flower-status-shortcut flower-side-trigger" aria-label={copy().threadList.sideChats} aria-expanded={sideChats.active()}
              onClick={event => sideChats.openList(event.currentTarget)}>
              <Workflow aria-hidden="true"/><span>{copy().threadList.sideChats}</span>
              <Show when={sideChats.count()}><small>{sideChats.count()}</small></Show>
            </button>
            <Show when={sideCanCreate()}>
              <button type="button" class="flower-header-icon-button" aria-label={copy().threadList.newSideChat} title={copy().threadList.newSideChat}
                onClick={event => sideChats.openDraft(undefined, event.currentTarget)}><Plus class="h-3.5 w-3.5" aria-hidden="true"/></button>
            </Show>
          </div>
        </Show>
        <Show when={props.adapter.loadTaskFiles}>
          <button type="button" class="flower-status-shortcut" aria-label={copy().taskFiles.title} aria-haspopup="dialog" onClick={openThreadFiles}>
            <Folder aria-hidden="true"/><span>{copy().taskFiles.title}</span>
          </button>
        </Show>
        <StatusSubagents/>
      </FlowerThreadStatusCard>
    }</Show>
  );

  const chatHeaderActions = () => (
          <div class="flower-chat-header-actions">

            <Show when={displayedWorkingDirectory() && (!selectedThreadID() || selectedThread()?.project_dir === displayedWorkingDirectory()) && !props.embeddedConversation && presentation() !== 'companion'}><FlowerWorkingDirectoryControl
              variant="browse"
              name={displayedWorkingDirectoryLabel()}
              title={workingDirectoryBrowseTitle()}
              disabled={Boolean(workingDirectoryBrowseDisabledReason())}
              onClick={(event) => {
                const path = displayedWorkingDirectory();
                if (workingDirectoryBrowseDisabledReason()) return;
                const threadID = selectedThreadID();
                void browseWorkingDirectory({ path, ...(threadID ? { thread_id: threadID } : {}) }, event.currentTarget);
              }}
            /></Show>
            <For each={headerActionDefinitions}>{action => <Show when={action.visible() && !headerMoreActions().some(item => item === action)}><Show when={action.id === 'computer-stage'} fallback={
              <button type="button" class="flower-header-icon-button" aria-label={action.label()} title={action.label()}
                disabled={action.disabled?.()} aria-haspopup={action.id === 'connections' ? 'dialog' : undefined}
                aria-expanded={action.id === 'connections' ? computerDialog() !== null : undefined}
                onClick={event => action.run(event.currentTarget)}>{action.icon()}</button>
            }>
              <button type="button" class="flower-computer-entry" aria-expanded={isBrowserInstallInput(selectedInputRequest()) || isBrowserConnectionInput(selectedInputRequest()) ? computerDialog() !== null : computerStageOpen()}
                data-session-state={computerStageSessionState()}
                data-floe-progress-shimmer={livePresentationConfirmed() && computerStageSessionState() === 'running' ? 'surface' : undefined}
                title={isBrowserInstallInput(selectedInputRequest()) || isBrowserConnectionInput(selectedInputRequest()) ? selectedComputerAssistance().title : `${computerStageHistorical() ? copy().chat.computerViewLastScreenshot : copy().chat.computerStageRestore} — ${copy().chat.computerStageStatus[computerStageSessionState()]}`}
                aria-label={action.label()}
                onClick={event => action.run(event.currentTarget)}>
                {action.icon()}
                <span class="flower-computer-entry-label" role="status" data-floe-progress-shimmer={livePresentationConfirmed() && computerStageSessionState() === 'running' ? 'text' : undefined}>{computerStageEntryLabel()}</span>
              </button>
            </Show></Show>}</For>
            <Show when={headerMoreActions().length > 0}>
              <Dropdown align="end" triggerClass="flower-header-icon-button" triggerAriaLabel={copy().chat.media.more}
                trigger={<span class="inline-flex" title={copy().chat.media.more}><MoreHorizontal aria-hidden="true" /></span>}
                items={() => headerMoreActions().map(action => ({ id: action.id, label: action.label(), icon: action.icon }))}
                onSelect={id => headerMoreActions().find(action => action.id === id)?.run()} />
            </Show>
            <Show when={sidePanel() === 'chat'}>{props.headerTrailingActions}</Show>
          </div>
  );

  const chatPanel = () => (
    <div class="flower-chat-shell flower-chat-shell">
      <Show when={!props.embeddedConversation && !headerIsland()}>
      <div
        class="flower-chat-header border-b border-border/80"
        data-quiet={presentation() === 'full' ? '' : undefined}
        aria-hidden={companionCollapsed() ? 'true' : undefined}
        inert={companionCollapsed()}
      >
        <div class="flower-chat-header-row" data-title-editing={headerTitleEditing() ? 'true' : undefined}>
          <Show
            when={presentation() === 'companion'}
            fallback={(
              <div class="flex min-w-0 items-center gap-1.5">
                <Show when={historyNavigation()}><button
                  type="button"
                  class="flower-mobile-navigation-button flower-header-icon-button"
                  ref={mobileThreadsTrigger}
                  aria-label={copy().chat.conversationsAria}
                  title={copy().chat.conversationsAria}
                  aria-haspopup="dialog"
                  aria-expanded={threadNavigationOpen()}
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    setThreadNavigationOpen(true);
                  }}
                >
                  <span aria-hidden="true"><Menu class="h-5 w-5" /></span>
                </button></Show>
                <FlowerIcon class="h-3.5 w-3.5 shrink-0 text-primary" />
                <div class="flower-chat-header-identity min-w-0" data-editing={headerTitleEditing() ? 'true' : undefined}
                  onFocusOut={(event) => {
                    if (!headerTitleEditing() || renameSaving() || event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    if (!trimString(renameDraft())) finishRename(renameTarget(), false);
                    else void submitRename(false);
                  }}
                >
                  <Show when={headerTitleEditing()}>
                    <div class="flower-chat-header-title-field" aria-busy={renameSaving() ? 'true' : undefined}>
                      <input ref={renameInputRef} class="flower-chat-header-title-input"
                        aria-label={copy().threadList.renameTitle}
                        value={renameDraft()} readOnly={renameSaving()}
                        aria-invalid={renameError() ? 'true' : undefined}
                        aria-describedby={renameError() ? 'flower-header-rename-error' : undefined}
                        onInput={(event) => { setRenameDraft(event.currentTarget.value); setRenameError(''); }}
                        onKeyDown={(event) => {
                          if (event.isComposing) return;
                          if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void submitRename(); }
                          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRename(); }
                        }}
                      />
                      <Show when={renameError()}>{message => <p id="flower-header-rename-error" class="flower-chat-header-title-error" role="alert">{message()}</p>}</Show>
                    </div>
                  </Show>
                  <Show when={props.adapter.renameThread && selectedThreadID()} fallback={<div class="flower-chat-header-title truncate" title={selectedThreadTitle()}>{selectedThreadTitle()}</div>}>
                    <button
                      ref={headerRenameTriggerRef}
                      type="button"
                      class="flower-chat-header-rename flower-header-icon-button"
                      aria-label={headerTitleEditing() ? (renameSaving() ? copy().threadList.saving : copy().threadList.save) : copy().threadList.renameTitle}
                      aria-describedby={headerTitleEditing() ? undefined : headerTitleID}
                      title={headerTitleEditing() ? copy().threadList.save : copy().threadList.renameTitle}
                      aria-disabled={headerTitleEditing() && (renameSaving() || !trimString(renameDraft())) ? 'true' : undefined}
                      onClick={(event) => headerTitleEditing() ? void submitRename() : openRename(
                        selectedThreadID(),
                        canonicalFlowerThreadSnapshotTitle(selectedThreadSummary()) || canonicalFlowerThreadSnapshotTitle(selectedThread()),
                        event.currentTarget,
                        'header',
                      )}
                    >
                      <Show when={headerTitleEditing()} fallback={<><span id={headerTitleID} class="flower-chat-header-title truncate" title={selectedThreadTitle()}>{selectedThreadTitle()}</span><Pencil class="h-3 w-3 shrink-0" aria-hidden="true" /></>}>
                        <Show when={renameSaving()} fallback={<Check class="h-3.5 w-3.5" aria-hidden="true" />}>
                          <Refresh class="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
                        </Show>
                      </Show>
                    </button>
                    <Show when={headerTitleEditing()}>
                      <button type="button" class="flower-chat-header-rename-cancel flower-header-icon-button"
                        aria-label={copy().threadList.cancel} title={copy().threadList.cancel}
                        disabled={renameSaving()} onClick={closeRename}><X class="h-3.5 w-3.5" aria-hidden="true" /></button>
                    </Show>
                  </Show>
                </div>
              </div>
            )}
          >
            <Show when={!companionCollapsed()}>{companionHeaderIdentity()}</Show>
          </Show>
          {chatHeaderActions()}
        </div>
      </div>
      </Show>
      <FlowerTaskFiles diagramLabels={copy().chat.diagram} onSource={taskMaterialSourceAction()} open={taskFilesOpen()} initialView={taskFilesInitialView()} onOpenChange={setTaskFilesOpen} threadID={selectedThreadID()} adapter={props.adapter} copy={copy().taskFiles}
        renderPreviewContent={props.renderTaskFilePreviewContent}
        onOpenFolder={!props.adapter.openLinkedDirectoryBrowser && props.adapter.listWorkingDirectoryEntries ? path => openQueuedPathPreview(
          { kind: 'directory', label: path, path }, { thread_id: selectedThreadID(), message_id: '' }) : undefined} />
 <Show when={subagentDetailMounted()}><Suspense>{subagentDetailDialog()}</Suspense></Show>
      <FlowerComputerConnections open={computerUseEnabled() && !props.adapter.openComputerSettings && computerDialog() !== null} onOpenChange={open => { if (!open) setComputerDialog(null); }}
        continuationKey={`${activeThreadID()}:${selectedInputRequest()?.prompt_id ?? ''}`}
        desktopSetup={computerDialog() === 'desktop_setup'}
        desktopRepairPending={desktopRepairPending()} onInstallDesktopWithFlower={startDesktopRepair}
        connectionOnly={computerDialog() === 'connection'} installationOnly={computerDialog() === 'installation'} onContinue={async (enabled) => {
          if (pendingThreadSelection()) return;
          const request = selectedInputRequest();
          if ((!isBrowserConnectionInput(request) && !isBrowserInstallInput(request)) || !request) return;
          setComputerDialog(null);
          if (!isToolOriginComputerInput(request)) return;
          const question = request.questions[0], choice = question.choices?.[isBrowserInstallInput(request) && enabled === false ? 1 : 0];
          if (!choice) return;
          selectInputChoice(question, choice);
          setComputerDialog(null);
          await submitInputRequest();
        }}
        permissionLabel={composerPermissionCopy()?.label} onEditPermissionMode={() => { queueMicrotask(() => openPermissionMenu()); }}
        threadID={settingsComputerThreadID()} fullAccess={selectedThread()?.permission_type === 'full_access'} adapter={computerSettingsAdapter() ?? props.adapter} copy={copy().computer} requested={requestedComputerAccess()} />
      <Show when={composerSnapshotPreview()} keyed>{reference => (
        <Dynamic component={props.renderContextSnapshotPreview ?? FlowerChatContextPreview}
          title={reference.label} subtitle={reference.kind === 'page_context' ? reference.title : ''}
          body={reference.kind === 'thread' ? threadSnapshotBody(reference.thread) : reference.kind === 'snapshot' ? reference.snapshot.text : reference.content}
          truncated={reference.kind === 'snapshot' && reference.snapshot.truncated}
          actionLabel={reference.kind === 'thread' ? copy().chat.threadReference.open : undefined}
          onAction={reference.kind === 'thread' ? () => void openReferencedThread(reference.thread) : undefined}
          actionDisabled={referenceOpenBusy() || (reference.kind === 'thread' && !!referencedThreadUnavailable(reference.thread))}
          statusMessage={referenceOpenError() || (reference.kind === 'thread' ? referencedThreadUnavailable(reference.thread) : '')}
          truncatedLabel={copy().chat.truncatedLabel} zIndex={FLOWER_SURFACE_LAYER.contextPreview}
          onClose={closeSnapshotPreview} />
      )}</Show>
      <Show when={contextSnapshotPreview()} keyed>{preview => (
        <Dynamic component={props.renderContextSnapshotPreview ?? FlowerChatContextPreview}
          title={preview.title} subtitle={preview.action.subtitle}
          body={preview.action.type === 'open_thread_preview' ? threadSnapshotBody(preview.action.thread) : preview.action.body}
          actionLabel={preview.action.type === 'open_thread_preview' ? copy().chat.threadReference.open : undefined}
          onAction={preview.action.type === 'open_thread_preview' ? () => { if (preview.action.type === 'open_thread_preview') void openReferencedThread(preview.action.thread); } : undefined}
          actionDisabled={referenceOpenBusy() || (preview.action.type === 'open_thread_preview' && !!referencedThreadUnavailable(preview.action.thread))}
          statusMessage={referenceOpenError() || (preview.action.type === 'open_thread_preview' ? referencedThreadUnavailable(preview.action.thread) : '')}
          sourcePath={preview.action.type === 'open_text_preview' ? preview.action.source_path : preview.action.type === 'open_process_preview' ? `process://${preview.action.pid}` : undefined}
          truncated={preview.action.truncated} truncatedLabel={copy().chat.truncatedLabel}
          zIndex={FLOWER_SURFACE_LAYER.contextPreview} onClose={closeSnapshotPreview} />
      )}</Show>
      <FlowerAttachmentPreviewWindow
        source={attachmentPreview()}
        copy={copy().taskFiles}
        renderContent={props.renderTaskFilePreviewContent}
        zIndex={FLOWER_SURFACE_LAYER.attachmentPreview}
        loadingLabel={attachmentCopy().uploading}
        unavailableLabel={copy().chat.media.unavailable}
        onClose={() => setAttachmentPreview(null)}
      />
      <Show when={activityFolder()} keyed>{folder => <FileOpenPicker open
        initialPath={folder.path} scopeKey={folder.scope} copy={copy().filesystemPicker}
        scrollViewportProps={props.filesystemScrollViewportProps}
        title={copy().chat.toolActivity.browseFolder} confirmText={copy().chat.toolActivity.previewFile}
        loadPathContext={async () => mapFilesystemPickerContext(await props.adapter.getWorkingDirectoryPathContext!(), () => copy().filesystemPicker)}
        loadDirectory={async (path, options) => mapFilesystemPickerEntries(await props.adapter.listWorkingDirectoryEntries!({ path, showHidden: options.showHidden }))}
        formatError={error => formatFilesystemPickerError(error, copy().filesystemPicker)}
        onOpenChange={open => { if (!open) setActivityFolder(undefined); }}
        onSelect={paths => { if (paths[0] && activityFolderCurrent(folder)) previewActivityPath(paths[0]); }}
      />}</Show>
      <div ref={setIslandChatBody} class="flower-chat-main" data-flower-action-layout={bottomActionMode()} data-setup-welcome={showSetupWelcome() && !companionCollapsed() ? 'true' : undefined}>
        <div class="flower-chat-notices">
          <Show when={!selectedThreadLoadFailed() || unconfirmedStops().size > 0}>{workspaceSyncNotice()}</Show>
          <Show when={!companionCollapsed()}>{settingsReadNotice(true)}</Show>
          {initialThreadErrorNotice()}
          {threadSyncErrorNotice()}
          {historyReadNotice()}
          {receiptReadNotice(parentEventReading)}
          <Show when={attentionNavigation() && selectedThreadID() === attentionNavigation()?.childThreadID}>
            <div class="flower-chat-notice flower-error-actions"><Button size="sm" variant="ghost" onClick={() => { const navigation = attentionNavigation(); if (navigation) { selectThread(navigation.parentThreadID); setAttentionNavigation(null); } }}>{copy().chat.subagentReturnParent}</Button></div>
          </Show>
          <Show when={!threadLoadError() && !historyError() && !parentEventReading.recovering() && settingsReady()
            && (!props.adapter.connectLiveStream || livePresentationConfirmed())
            && (threadLoadingFeedbackVisible() || !selectedThreadTailPreparing() && (mainHistoryLoading.visible() || receiptCompletion().main || !parentEventReading.initialReady()))}>
            <FlowerHistoryLoading label={copy().chat.history.loading} />
          </Show>
        </div>
        <div class="flower-transcript-region">
        {threadStatusCard()}
        <div
          ref={(node) => {
            setComputerLauncherBoundary(node);
            transcriptScroll.bind(node);
          }}
          class="flower-chat-transcript" data-flower-transcript-menu=""
          data-computer-launcher={computerStageAvailable() && !computerStageHistorical() && !computerStageOpen() ? 'true' : undefined}
          aria-hidden={companionCollapsed() ? 'true' : undefined}
          inert={companionCollapsed()}
          onPointerDown={transcriptScroll.onPointerDown}
          onContextMenu={openTranscriptMenu}
          onKeyDown={(event) => {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openTranscriptMenu(event);
            if (!event.defaultPrevented) transcriptScroll.onKeyDown(event);
          }}
          tabIndex={0}
          data-flower-tail-preparing={selectedThreadTailPreparing() ? 'true' : undefined}
          aria-busy={selectedThreadTailPreparing() ? 'true' : undefined}
          onScroll={updateTranscriptNearBottom}
          onWheel={(event) => {
            if (transcriptMenu()) closeTranscriptMenu();
            transcriptScroll.onWheel(event);
          }}
          onTouchMove={(event) => {
            if (transcriptMenu()) closeTranscriptMenu();
            transcriptScroll.onTouchMove(event);
          }}
        >
          <div class="flower-transcript-stack" inert={selectedThreadTailPreparing()}>
            <Show
              when={selectedThreadHasContent() || selectedThreadHasLiveProgress() || visibleTransportOutbox().length > 0 || composerPreviews().length > 0}
              fallback={selectedThreadFallbackState()}
            >
              <HistoryLoadingContext.Provider value={mainHistoryLoading.retain}>{readingTimeline(false)}</HistoryLoadingContext.Provider>
              {threadLevelApprovalPanel()}
            </Show>
          </div>
        </div>
        </div>
        <Show when={props.embeddedConversation}>{progressLane(true)}</Show>
        <Show when={!props.embeddedConversation}>{composerPanel()}</Show>
      </div>
    </div>
  );

  const ThreadRail = createRetainedContent(() => (
      <aside class="flower-component-thread-rail" aria-label={copy().chat.conversationsAria}
        inert={settingsDialogPresent() || (navigationOverlay() && !threadNavigationOpen())}
        aria-hidden={settingsDialogPresent() || (navigationOverlay() && !threadNavigationOpen()) ? 'true' : undefined}>
        <div class="flower-mobile-drawer-handle" aria-hidden="true" />
        <div class="flower-sidebar-actions">
          <h2 class="flower-mobile-drawer-title">{copy().chat.conversationsAria}</h2>
          <button
            data-floe-autofocus={mobileNavigation() ? "" : undefined}
            type="button"
            class="flower-mobile-navigation-button flower-header-icon-button"
            aria-label={copy().settings.backToChat}
            title={copy().settings.backToChat}
            onClick={() => {
              setThreadNavigationOpen(false);
            }}
          >
            <ChevronDown class="h-4 w-4" />
          </button>
          {props.sidebarLeadingAction}
          <button
            type="button"
            class="flower-new-chat-button"
            aria-label={copy().chat.newChat}
            title={copy().chat.newChat}
            disabled={surfaceWarmupActive()}
            onClick={startCompose}
          >
            <Plus class="h-4 w-4 shrink-0" />
            <span class="flower-new-chat-label">{copy().chat.newChat}</span>
          </button>
          <Show when={props.adapter.extensions}>
            <button type="button" class="flower-sidebar-secondary-button flower-sidebar-extensions-button" aria-current={sidePanel() === 'extensions' ? 'page' : undefined}
              onClick={() => { if (settingsHost) { settingsHost.open({ section: 'extensions' }); return; } setExtensionsOpened(true); setSidePanel('extensions'); setThreadNavigationOpen(false); }}>
              <Zap class="h-4 w-4 shrink-0" aria-hidden="true" /><span>{copy().extensions.t('title')}</span><ChevronRight class="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Show>
        </div>
        <FlowerThreadList
          loadHistoryPage={props.adapter.loadHistoryPage}
          front={sidebarFront()}
          statusReady={viewerBaselineEpoch() !== undefined && threadListState() === 'ready'}
          items={sidebarListItems()}
          preferenceScope={props.threadListPreferenceScope ?? props.adapter.runtime.runtime_id}
          preferenceStorage={props.threadListPreferenceStorage}
          activeThreadID={pendingThreadSelection() || (sidePanel() === 'chat' ? selectedThreadID() : '')}
          query={historyFilter()}
          refreshing={threadsRefreshing()}
          loading={threadListState() === 'loading'}
          error={threadListError()}
          errorTitle={copy().chat.loadErrorTitle}
          errorRetryLabel={copy().threadList.refreshLabel}
          warmup={surfaceWarmupActive()}
          copy={copy().threadList}
          onQueryChange={setHistoryFilter}
          onRefresh={() => void refreshThreads()}
          onSelect={threadID => { setThreadListRevealID(''); selectThread(threadID); }}
          onSelectFromWorkspace={threadID => { setThreadListRevealID(threadID); selectThread(threadID); }}
          revealThreadID={threadListRevealID()}
          onRevealComplete={threadID => { if (threadListRevealID() === threadID) setThreadListRevealID(''); }}
          navigationVisible={!navigationOverlay() || threadDrawerOpen()}
          onNewInDirectory={startComposeInDirectory}
          onDirectoryMenuAction={(action, path, restore) => void handleDirectoryMenuAction(action, { source: 'directory_group', path }, true, restore)}
          onAskInNew={canAskAboutThread() ? askAboutThread : undefined}
          referenceDisabledReason={threadReferenceDisabledReason()}
          canFork={!!forkAction()}
          canRename={!!props.adapter.renameThread}
          canPin={!!props.adapter.setThreadPinned}
          onMovePinned={props.adapter.movePinnedThread ? movePinnedThread : undefined}
          showStopAction
          showDeleteAction={typeof props.adapter.deleteThread === 'function'}
          busyThreadID={threadActionBusy()?.threadID}
          busyAction={threadActionBusy()?.action}
          actionsBusy={threadActionBusy() !== null}
          directoryActions={threadDirectoryMenuAvailability(false)}
          boundDirectoryActions={threadDirectoryMenuAvailability(true)}
          visible={surfaceEngaged() && transcriptVisible()}
          onMenuAction={(action, item, restore) => void handleThreadMenuAction(action, item, restore)}
        />
      </aside>
  ));

  const settingsReadNotice = (floating = false) => (
    <Show when={!settingsReady() && (!floating || settingsError() || !props.adapter.connectLiveStream
      || liveSyncState().status !== 'connecting' && liveSyncState().status !== 'reconnecting')}>
      <div class={cn('flower-settings-read-status', floating && 'flower-chat-notice', !floating && !settingsError() && 'flower-visually-hidden')} role={settingsError() ? 'alert' : 'status'} aria-busy={settingsLoading()}>
        <Show when={floating}><Show when={settingsError()} fallback={<FlowerThreadWave />}><AlertCircle class="size-3.5 shrink-0" aria-hidden="true" /></Show></Show>
        <span>{settingsError() || (floating ? copy().chat.history.loading : copy().chat.loadingSettings)}</span>
        <Show when={settingsError()}>
          <Button size="sm" variant="ghost" icon={Refresh} disabled={settingsLoading()} onClick={() => void refreshSettingsForRevision().catch(() => undefined)}>{copy().chat.handlerRetry}</Button>
        </Show>
      </div>
    </Show>
  );

  const SettingsContent = createRetainedContent(() => (
    <div class="flower-settings-content min-h-0" data-flower-panel="settings" hidden={!settingsDialogPresent() && sidePanel() !== 'settings'}
      inert={!settingsDialogPresent()} aria-hidden={!settingsDialogPresent()}>
      <Show when={settingsOpened()}>
        {settingsReadNotice()}
        <Show when={props.adapter.globalRules} keyed>{store => <FlowerGlobalRules store={store} copy={copy().settings} editable={settingsDialogPresent() && !surfaceReadOnly()} />}</Show>
        <Suspense fallback={<div class="flower-settings-skeleton flower-loading-rows" aria-hidden="true"><span /><span /><span /><span /></div>}>
          <div inert={!settingsReady() || surfaceReadOnly()} aria-busy={settingsLoading()}>
          <FlowerSettingsSurface
            modelFile={props.adapter.modelFile ? async command => { const result = await props.adapter.modelFile!(command); if (command.action === 'apply') await refreshSettingsForRevision(true); return result; } : undefined}
            onDiscoverModels={props.adapter.discoverProviderModels}
            chatGPTAuth={props.adapter.chatGPTAuth ? accountAction : undefined}
            loadChatGPTAccounts={props.adapter.loadChatGPTAccounts}
            snapshot={snapshot()}
            providerFocusRequest={providerFocusRequest()}
            onProviderRecoveryFinished={() => {
              if (providerFocusRequest()?.threadID === trimString(selectedThreadID())) returnToChat();
              setProviderFocusRequest(undefined);
            }}
            copy={copy().settings}
            onSaveDefaultPermission={saveDefaultPermission}
            onSaveAutoUpdateModelCatalog={props.adapter.saveAutoUpdateModelCatalog ? saveAutoUpdateModelCatalog : undefined}
            onSaveModelProfile={saveModelProfile}
            saveError={saveError()}
            savedAt={savedAt()}
            saving={settingsSaving()}
            dialog
            headerTrailingActions={sidePanel() === 'settings' ? props.headerTrailingActions : undefined}
          />
          </div>
        </Suspense>
      </Show>
    </div>
  ));

  const guardConversationNavigation = (element: HTMLElement) => {
    // Native inert on the transcript restyles its entire history before the
    // rail can paint. Block old interactions at this fixed boundary instead.
    const events = ['click', 'dblclick', 'contextmenu', 'pointerdown', 'mousedown', 'keydown', 'beforeinput', 'input', 'submit', 'dragstart', 'drop', 'paste', 'cut'];
    const guard = (event: Event) => {
      if (!untrack(pendingThreadSelection)) return;
      if (event instanceof KeyboardEvent && event.key === 'Tab') {
        const threadID = untrack(pendingThreadSelection);
        const rows = surfaceRef?.querySelectorAll<HTMLElement>('[data-flower-thread-card]');
        const row = Array.from(rows ?? []).find(candidate => candidate.dataset.threadId === threadID);
        row?.querySelector<HTMLElement>('.flower-thread-card-select-button')?.focus({ preventScroll: true });
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    for (const type of events) element.addEventListener(type, guard, true);
    onCleanup(() => { for (const type of events) element.removeEventListener(type, guard, true); });
  };
  const conversationPanel = () => (
      <section ref={guardConversationNavigation} class="flower-component-main" data-side-open={sideChats.active() ? 'true' : undefined}
        inert={threadDrawerPresent() || settingsDialogPresent()}
        aria-hidden={threadDrawerPresent() || settingsDialogPresent() ? 'true' : undefined}>
        <div class="h-full min-h-0" data-flower-panel="chat" hidden={visiblePanel() !== 'chat'}
          aria-hidden={visiblePanel() !== 'chat'} inert={visiblePanel() !== 'chat'}>
          {chatPanel()}
        </div>
        <Show when={sideChats.active()}>{sideChats.body()}</Show>
        <div class="h-full min-h-0" data-flower-panel="extensions" hidden={visiblePanel() !== 'extensions'}
          aria-hidden={visiblePanel() !== 'extensions'} inert={visiblePanel() !== 'extensions'}>
          <Show when={extensionsOpened() && props.adapter.extensions}>{adapter => <Suspense fallback={<div class="p-6" role="status">{copy().extensions.t('loading')}</div>}>
            <FlowerExtensionsSurface adapter={adapter()} i18n={copy().extensions} onBack={returnToChat}
              headerTrailingActions={visiblePanel() === 'extensions' ? props.headerTrailingActions : undefined} />
          </Suspense>}</Show>
        </div>
      </section>
  );

  return (
    <main
      id={props.islandOverlay ? 'redeven-flower-island-surface' : 'redeven-flower-surface'}
      ref={(node) => {
        surfaceRef = node;
        setSurfaceElement(node);
        setComputerStageBoundary(node);
      }}
      tabIndex={-1}
      class={cn(
        'flower-component-shell flower-surface',
        presentation() === 'companion' && 'flower-surface-companion',
        companionCollapsed() && 'flower-surface-companion-collapsed',
        props.embeddedConversation && 'flower-surface-embedded',
        props.class,
      )}
      data-floe-dialog-surface-host={navigationOverlay() ? "true" : undefined}
      data-floe-surface-portal-layer={navigationOverlay() ? "true" : undefined}
      data-flower-presentation={presentation()}
      data-flower-interaction-mode={mobileInteraction() ? 'mobile' : 'desktop'}
      data-flower-sidebar-presentation={navigationOverlay() ? 'overlay' : 'inline'}
      data-flower-mobile-pane={mobileNavigation() ? (mobileThreadsOpen() ? 'threads' : 'detail') : undefined}
      data-flower-companion-open={presentation() === 'companion' ? (!companionCollapsed() ? 'true' : 'false') : undefined}
      data-flower-engaged={surfaceEngaged() ? 'true' : 'false'}
      data-flower-transcript-visible={transcriptVisible() ? 'true' : 'false'}
      data-flower-selected-thread-id={selectedThreadID()}
      data-flower-pending-thread-id={pendingThreadSelection() || undefined}
      data-flower-selected-thread-status={selectedThreadLiveStatus()}
      data-flower-selected-thread-loading={selectedThreadLoading() ? 'true' : 'false'}
      data-flower-warmup={surfaceWarmupActive() ? 'true' : 'false'}
      data-flower-side-panel={sidePanel()}
      style={{
        'grid-template-columns': !historyNavigation() ? 'minmax(0, 1fr)' : presentation() === 'full' && !navigationOverlay() ? `${threadRailWidth()}px 0 minmax(0, 1fr)` : undefined,
        '--flower-thread-drawer-width': navigationOverlay() && !mobileNavigation() ? `${Math.min(preferredRailWidth(), 380)}px` : undefined,
      }}
    >
      {modelMenu()}
      {permissionMenu()}
      <Show when={!initialConversationPending()} fallback={warmupPanel(true)}>
      <Show when={!settingsDialogPresent()}><div hidden inert aria-hidden="true"><SettingsContent /></div></Show>
      <DialogPlacementProvider mode="global">
        <Dialog open={sidePanel() === 'settings' && !companionCollapsed() && surfaceEngaged()}
          onOpenChange={open => { if (!open) returnToChat(); }}
          onPresenceChange={present => {
            setSettingsDialogPresent(present);
            if (!present) queueMicrotask(() => {
              if (sidePanel() === 'settings' || !surfaceEngaged() || companionCollapsed()) return;
              if (deepActiveElement(document) === document.body || deepActiveElement(document) === surfaceRef) settingsRestoreFocus?.focus({ preventScroll: true });
            });
          }}
          presentation="dialog"
          title={<span class="inline-flex items-center gap-2">{copy().settings.title}<span class="inline-flex size-4 items-center" aria-hidden="true"><Show when={settingsLoading()}><Refresh class="size-3.5 animate-spin motion-reduce:animate-none" /></Show></span></span>}
          closeLabel={copy().computer.close}
          escapeKeyPhase="bubble"
          onKeyDown={event => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            returnToChat();
          }}
          class="flower-settings-dialog"
          contentClass="flower-settings-dialog-content">
          <SettingsContent />
        </Dialog>
      </DialogPlacementProvider>
      <Show when={historyNavigation()}><Show when={navigationOverlay()} fallback={<ThreadRail />}>
        <DialogPlacementProvider mode="auto">
          <Dialog open={threadDrawerOpen() && surfaceEngaged()}
            onOpenChange={setThreadNavigationOpen}
            onPresenceChange={(present) => {
              const wasPresent = untrack(threadDrawerPresent);
              setThreadDrawerPresent(present);
              if (wasPresent && !present) {
                queueMicrotask(() => {
                  if (!navigationOverlay() || !surfaceEngaged()) return;
                  const active = deepActiveElement(document);
                  if (!active || active === document.body || active === surfaceRef) mobileThreadsTrigger?.focus({ preventScroll: true });
                });
              }
            }}
            title={copy().chat.conversationsAria}
            header={mobileNavigation() ? null : undefined}
            presentation={mobileNavigation() ? 'bottom-drawer' : 'side-drawer'} drawerSide="left" escapeKeyPhase="bubble"
            class={mobileNavigation() ? 'flower-mobile-thread-drawer' : 'flower-desktop-thread-drawer'} contentClass="flex min-h-0 flex-col overflow-hidden p-0">
            <ThreadRail />
          </Dialog>
        </DialogPlacementProvider>
      </Show>
      </Show>
      <Show when={transcriptMenu()}>
        {(menu) => (
          <FlowerContextMenu
            x={menu().x}
            y={menu().y}
            label={copy().threadList.contextMenuLabel(menu().title)}
            localActionsOnly
            resolveRestore={() => menu().restore}
            onClose={closeTranscriptMenu}
          >
            <Show when={menu().link}>{link => <TranscriptLinkActions link={link()} copyPathLabel={copy().threadList.copyWorkingDirectory} close={() => closeTranscriptMenu()} onError={error => notifyThreadActionError(getErrorMessage(error))}/>}</Show>
            <Show when={menu().threadOrigin}>{item => <>
              <Show when={canAskAboutThread() && !item().summary_unavailable}>
                <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => {
                  const origin = menu(); const source = item(); setTranscriptMenu(null);
                  if (source.thread_id !== selectedThreadID()) return;
                  if (origin.hasSelection) selectionLauncher?.()?.({ title: copy().threadList.askInNew, x: origin.x, y: origin.y });
                  else askAboutThread(source, origin.x, origin.y);
                }}><ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />{copy().threadList.askInNew}</button>
              </Show>
              <Show when={sideCanCreate()}>
                <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => {
                  const origin = menu(); setTranscriptMenu(null);
                  if (origin.target?.thread_id === sideParent() && sideCanCreate()) sideChats.openDraft(undefined, origin.restore);
                }}><Workflow class="h-3.5 w-3.5" aria-hidden="true" />{copy().threadList.askInSide}</button>
              </Show>
            </>}</Show>
            <Show when={menu().passage}>
              <button type="button" role="menuitem" class="flower-thread-menu-item" disabled={quoteUnavailable()} onClick={() => {
                const origin = menu();
                if (!origin.target || origin.target.thread_id !== selectedThreadID() || quoteUnavailable()) return;
                setTranscriptMenu(null); setQuoteDraft({ threadID: origin.target.thread_id, text: origin.selection, comment: '' });
              }}><Pencil class="h-3.5 w-3.5" aria-hidden="true" />{copy().threadList.quoteHere}</button>
              <Show when={selectionLauncher?.()}>{launch => <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => {
                const origin = menu(); setTranscriptMenu(null);
                if (origin.target?.thread_id === selectedThreadID()) launch()({ context: { kind: 'text_snapshot', content: origin.selection, title: copy().threadList.quotedText }, title: copy().threadList.askInNew, x: origin.x, y: origin.y });
              }}><ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />{copy().threadList.askInNew}</button>}</Show>
              <Show when={sideCanCreate() && !!menu().sourceID && menu().readSource}>{read => {
                const controller = new AbortController(); onCleanup(() => controller.abort());
                const [loading,setLoading] = createSignal(false);
                const open = async () => {
                  const origin = menu(), host = props.adapter;
                  if (loading() || origin.target?.thread_id !== sideParent()) return;
                  setLoading(true);
                  try {
                    const source = await read()(controller.signal);
                    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source)));
                    if (controller.signal.aborted || transcriptMenu() !== origin || host !== props.adapter || origin.target?.thread_id !== sideParent() || !sideCanCreate()) return;
                    setTranscriptMenu(null);
                    sideChats.openDraft({itemID:origin.sourceID, sourceSHA256:Array.from(digest,n=>n.toString(16).padStart(2,'0')).join(''), text:origin.selection, label:copy().threadList.quotedText},origin.restore);
                  } catch (error) { if (!controller.signal.aborted) notifyThreadActionError(getErrorMessage(error)); }
                  finally { setLoading(false); }
                };
                return <button type="button" role="menuitem" class="flower-thread-menu-item" aria-disabled={loading()} aria-busy={loading()} onClick={() => void open()}><Workflow class="h-3.5 w-3.5" aria-hidden="true"/>{copy().threadList.askInSide}</button>;
              }}</Show>
            </Show>
            <Show when={props.adapter.manageGoal && props.adapter.canMutate !== false && !selectedThreadReadOnly()}>
              <button type="button" role="menuitem" class="flower-thread-menu-item" title={copy().chat.commandGoal} onClick={() => { setTranscriptMenu(null); enterGoalCommand(); }}>
                <FlowerGoalIcon class="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" /><span>/goal</span>
              </button>
            </Show>
            <Show when={menu().selection || menu().messageText}>
              <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => {
                const state = menu();
                setTranscriptMenu(null);
                void writeTextToClipboard(state.selection || state.messageText)
                  .catch((error) => notifyThreadActionError(getErrorMessage(error)))
                  .finally(() => restoreThreadMenuFocus(state.restore));
              }}>
                <Copy class="h-3.5 w-3.5" />
                <span>{menu().selection ? copy().threadList.copySelectedText : copy().chat.copyMessage}</span>
              </button>
            </Show>
            <Show when={menu().target}>
              {(target) => (
                <FlowerDirectoryMenuItems
                  path={target().path}
                  copy={copy().threadList}
                  availability={threadDirectoryMenuAvailability(transcriptMenu()?.bound === true)}
                  onAction={(action) => {
                    const state = menu();
                    const request = target();
                    setTranscriptMenu(null);
                    void handleDirectoryMenuAction(action, request, state.bound, state.restore);
                  }}
                />
              )}
            </Show>
          </FlowerContextMenu>
        )}
      </Show>
      <FlowerPassageQuoteDialog copy={copy()} owner={selectedThreadID()} quote={quoteView()} disabled={quoteUnavailable()}
        onSave={addQuote} onComment={comment => setQuoteDraft(draft => draft && {...draft, comment})} onClose={() => setQuoteDraft(undefined)} />
      <ConfirmDialog
        open={deleteTarget() !== null}
        onOpenChange={(open) => {
          if (!open) closeDeleteDialog();
        }}
        title={deleteReview()?.title ?? copy().threadList.deleteDialogTitle}
        confirmText={!deleteReady() && deleteError() ? copy().chat.handlerRetry : deleteReview()?.confirmLabel ?? copy().threadList.deleteConfirm}
        variant="destructive"
        loading={deleteSubmitting()}
        onConfirm={() => void (deleteReady() ? submitDeleteThread() : prepareDeleteReview())}
      >
        <div class="flower-thread-delete-copy">
          <p>{deleteReview()?.description ?? copy().threadList.deleteDialogDescription(deleteTargetTitle())}</p>
          <p
            class="flower-thread-delete-active-warning"
            data-active={deleteTargetHasActiveWork() ? 'true' : 'false'}
          >
            {copy().threadList.deleteDialogActiveDescription}
          </p>
          <Show when={!deleteReview()}><p class="flower-thread-delete-workspace-note">{copy().threadList.deleteDialogWorkspaceDescription}</p></Show>
          <Show when={deleteError()}>
            {(message) => <p class="flower-thread-delete-error" role="alert">{message()}</p>}
          </Show>
        </div>
      </ConfirmDialog>
      <DialogPlacementProvider mode="global">
        <Dialog open={Boolean(messageVersion()) && messageVersion()?.threadID === selectedThreadID()} onOpenChange={open => { if (!open) setMessageVersion(undefined); }}
          title={copy().chat.messageEditPrevious} closeLabel={copy().computer.close} presentation="dialog" class="flower-message-version-dialog"
          footer={<Button variant="primary" disabled={!editableMessage() || selectedThreadReadOnly() || Boolean(currentMessageEdit()) || messageVersionLoading()}
            onClick={() => { const version = messageVersion(); if (version) openMessageEdit(version.history.draft, version.key); }}>{copy().chat.messageEditUseVersion}</Button>}>
          <Show when={messageVersion()}>{version => <div class="flower-message-version-content">
            <For each={version().history.items.filter(item => item.turn_id === version().history.draft.turn_id && (item.kind === 'user' || item.kind === 'assistant'))}>{item =>
              <article data-message-version-kind={item.kind}><p>{item.text}</p><For each={item.attachments}>{attachment => <span>{attachment.name}</span>}</For></article>
            }</For>
          </div>}</Show>
        </Dialog>
      </DialogPlacementProvider>
      <DialogPlacementProvider mode="global">
        <Dialog
          open={renameTarget()?.placement === 'dialog'}
          onOpenChange={open => { if (!open) closeRename(); }}
          onPresenceChange={present => {
            if (present) queueMicrotask(() => { renameInputRef?.focus(); renameInputRef?.select(); });
          }}
          title={copy().threadList.renameTitle}
          closeLabel={copy().computer.close}
          presentation="dialog"
          class="flower-rename-dialog"
          footer={<>
            <button type="button" class="flower-rename-secondary" disabled={renameSaving()} onClick={closeRename}>{copy().threadList.cancel}</button>
            <button
              type="button"
              class="flower-rename-primary"
              disabled={renameSaving() || renameUnchanged()}
              onClick={() => void submitRename()}
            >
              <StableText reserve={[copy().threadList.saving, copy().threadList.save]}>{renameSaving() ? copy().threadList.saving : copy().threadList.save}</StableText>
            </button>
          </>}
        >
          <label>
            <span>{copy().threadList.renameNameLabel}</span>
            <input
              ref={renameInputRef}
              data-floe-autofocus
              class="flower-rename-input"
              value={renameDraft()}
              disabled={renameSaving()}
              aria-invalid={renameError() ? 'true' : undefined}
              aria-describedby={renameError() ? 'flower-thread-rename-error' : undefined}
              onInput={(event) => {
                setRenameDraft(event.currentTarget.value);
                setRenameError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.isComposing) {
                  event.preventDefault();
                  void submitRename();
                }
              }}
            />
          </label>
          <Show when={renameError()}>
            {(message) => <p id="flower-thread-rename-error" class="flower-rename-error" role="alert">{message()}</p>}
          </Show>
        </Dialog>
      </DialogPlacementProvider>
      <Show when={!props.embeddedConversation}>
        <button
          type="button"
        class="flower-component-rail-resizer"
        role="separator"
        aria-label={copy().chat.resizeConversationsLabel}
        aria-orientation="vertical"
        aria-valuemin={THREAD_RAIL_WIDTH_MIN}
        aria-valuemax={maxRailWidth()}
        aria-valuenow={threadRailWidth()}
        title={copy().chat.resizeConversationsLabel}
        onPointerDown={threadRailResize.start}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            threadRailResize.nudge(-16);
          }
          if (event.key === 'ArrowRight') {
            event.preventDefault();
            threadRailResize.nudge(16);
          }
        }}
      >
        <GripVertical class="h-3.5 w-3.5" />
        </button>
      </Show>
      <Show when={props.embeddedConversation} fallback={conversationPanel()}>
        {embedded => embedded().render({ conversation: conversationPanel(), composer: composerPanel(), submit: submitChat, canSubmit: canSubmitConversation, submitMessage, canSubmitMessage, actionLayout: bottomActionMode, actions: conversationHeaderActions,
          actionOverlays: subagentDropdown(), get trailingActions() { return props.headerTrailingActions; },
          threadID: selectedThreadID, newConversation: startCompose, selectConversation: selectThread,
          hasConversationContent: selectedThreadHasContent,
          replaceDraftText: (expected, text, options) => {
            const operation = currentComposerDraftOperation(), value = operation.session.snapshot().value;
            if (!surfaceEngaged() || pendingThreadSelection() || draftSubmissionActive(value) || value.text !== expected) return false;
            updateComposerSessionText(operation.sessionKey, text);
            if (!options?.preserveFocus) requestComposerFocus();
            return true;
          },
          conversationBusy: () => selectedThreadHasActiveTurnEvidence() || selectedActiveSubagentItems().length > 0 || Boolean(selectedThread()?.queued_turn_count || selectedThread()?.input_request || selectedThread()?.approval_pending) || visibleTransportOutbox().some(entry => entry.delivery !== 'failed' && !entry.terminalError) })}
      </Show>
      <Show when={props.embeddedConversation?.directoryReferencePicker}>
        {picker => <FlowerWorkingDirPickerDialog
          open={Boolean(directoryReferenceRequest())}
          onOpenChange={open => { if (!open) setDirectoryReferenceRequest(undefined); }}
          scopeKey={filesystemScopeKey()}
          scrollViewportProps={props.filesystemScrollViewportProps}
          initialPath={displayedWorkingDirectory() || undefined}
          directoryFavorites={props.adapter.directoryFavorites?.(() => copy().filesystemPicker.favoritesLoadFailed)}
          loadPathContext={async () => mapFilesystemPickerContext(await props.adapter.getWorkingDirectoryPathContext!(), () => copy().filesystemPicker)}
          loadDirectory={async (path, options) => mapFilesystemPickerEntries(await props.adapter.listWorkingDirectoryEntries!({ path, showHidden: options.showHidden }))}
          copy={copy().filesystemPicker}
          formatError={error => formatFilesystemPickerError(error, copy().filesystemPicker)}
          title={picker().label}
          confirmText={picker().confirmText}
          onSelect={addDirectoryReference}
        />}
      </Show>
      <FlowerWorkingDirPickerDialog
        open={workingDirectoryPickerOpen() && canPickWorkingDirectory()}
        onOpenChange={(open) => {
          if (!open) setWorkingDirectoryPickerOpen(false);
        }}
        scopeKey={filesystemScopeKey()}
        scrollViewportProps={props.filesystemScrollViewportProps}
        initialPath={draftWorkingDirectory() || undefined}
        directoryFavorites={props.adapter.directoryFavorites?.(() => copy().filesystemPicker.favoritesLoadFailed)}
        suggestedPaths={recentWorkingDirectories()}
        suggestedPathsLabel={copy().chat.workingDirPickerRecent}
        loadPathContext={async () => {
          if (!props.adapter.getWorkingDirectoryPathContext) throw new Error('Filesystem context unavailable');
          return mapFilesystemPickerContext(await props.adapter.getWorkingDirectoryPathContext(), () => copy().filesystemPicker);
        }}
        loadDirectory={async (path, options) => {
          if (!props.adapter.listWorkingDirectoryEntries) throw new Error('Filesystem connection unavailable');
          return mapFilesystemPickerEntries(await props.adapter.listWorkingDirectoryEntries({ path, showHidden: options.showHidden }));
        }}
        onCreateFolder={props.adapter.canMutate !== false && props.adapter.createWorkingDirectory
          ? (parent, name) => createFilesystemPickerDirectory(parent, name, props.adapter.createWorkingDirectory!)
          : undefined}
        copy={copy().filesystemPicker}
        formatError={(error) => formatFilesystemPickerError(error, copy().filesystemPicker)}
        title={copy().chat.workingDirPickerTitle}
        class="flower-working-dir-picker"
        confirmText={copy().chat.workingDirPickerConfirm}
        onSelect={selectWorkingDirectory}
      />
      <Show when={computerStageAvailable() && selectedComputerStage()}>
        {(stage) => {
          return (
            <FlowerComputerStage
              snapshot={stage()}
              revealLabel={copy().computer.reveal}
              onReveal={props.adapter.canMutate !== false && props.adapter.computerManagement?.revealTarget && stage().item.chips?.some(chip => chip.kind === 'browser_source' && chip.value === 'browser.connected') ? () => {
                void props.adapter.computerManagement!.revealTarget!(selectedThreadID(), stage().targetID!).catch(() => notifyComposerError(copy().computer.revealFailed));
              } : undefined}
              historical={computerStageHistorical()}
              frame={computerStageFrame()}
              retainLiveFrame={!computerViewerKey()}
              loading={Boolean(computerViewerKey()) && !computerViewFailed()}
              blocked={Boolean((computerViewerAssistance() || isComputerInput(selectedInputRequest())) && !privateControlRequested())}
              emptyMessage={computerViewerAssistance() && !privateControlRequested() ? computerAssistance(undefined, copy().computer, { kind: computerViewerAssistance()! }).title : computerViewFailed() ? copy().computer.frameDisconnected : computerViewerKey() ? copy().computer.frameConnecting : copy().computer.noFrame}
              staleLabel={!computerViewerKey() && !privateControlRequested() ? copy().computer.frameStale : undefined}
              privateInteractionID={privateControlRequested() ? selectedInputRequest()?.prompt_id : undefined}
              frameRate={viewerFPS()} receivedFrameRate={receivedComputerFPS()} onFrameRateChange={changeComputerFrameRate}
              onFrameReady={(frame) => {
                const privateFrame = frame.private_frame;
                if (computerStageOpen() && privateControlRequested() && !computerControlDisconnected() && !computerViewFailed()
                  && privateFrame?.observer_id === computerObserverID() && privateFrame?.viewer_revision === activeComputerViewerRevision()
                  && privateFrame?.interaction_id === selectedInputRequest()?.prompt_id) setComputerControlReady(true);
              }}
              onFrameError={() => setComputerViewFailed(true)} onRetry={resumeComputerViewer}
              onInput={!computerStageHistorical() && !computerControlDisconnected() && computerStageOpen() && computerControlReady() && privateControlRequested() && !computerResponseSubmitting() && !computerControlError() && !computerViewFailed() && isComputerInput(selectedInputRequest()) ? inputComputerControl : undefined}
              boundary={computerStageBoundary()}
              launcherBoundary={computerLauncherBoundary()}
              threadID={selectedThreadID()}
              open={computerStageOpen()}
              sessionState={computerStageSessionState()}
              restoreFocus={computerStageRestoreFocus()}
              onRestore={restoreComputerStage}
              loadFrame={props.adapter.loadComputerFrame}
              copy={{
                title: computerStageHistorical() ? copy().chat.computerStageStatus.historical : copy().chat.computerStageTitle,
                resumeControl: copy().chat.computerResumeControl,
                frameRate: copy().chat.computerFrameRate,
                frameRateHint: copy().chat.computerFrameRateHint,
                receivedFrameRate: copy().chat.computerReceivedFrameRate,
                // Closing the Stage only hides the panel; it must never read
                // like the destructive Stop action.
                close: copy().chat.computerStageClose,
                maximize: copy().chat.computerStageMaximize,
                restoreSize: copy().chat.computerStageRestoreSize,
                zoomIn: copy().chat.computerStageZoomIn,
                zoomOut: copy().chat.computerStageZoomOut,
                restore: copy().chat.computerStageRestore,
                state: copy().chat.computerStageStatus,
                move: copy().chat.computerStageMove,
                noFrame: copy().computer.noFrame,
                loading: copy().computer.frameLoading,
                retry: copy().chat.handlerRetry,
              }}
              onClose={() => { setComputerStageOpen(false); }}
            />
          );
        }}
      </Show>
      </Show>
    </main>
  );
};
