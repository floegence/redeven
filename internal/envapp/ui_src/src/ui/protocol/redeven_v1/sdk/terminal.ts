import type {
  TerminalExecutionContextInfo,
  TerminalForegroundCommandInfo,
  TerminalOutputActivityInfo,
  TerminalSessionInfo as FloetermTerminalSessionInfo,
  TerminalWorkStateInfo,
} from '@floegence/floeterm-terminal-web';
import type {
  SemanticHistoryChunk,
  SemanticHistoryChunkRequest,
} from '@floegence/floeterm-terminal-web/semantic';
import type { TerminalGroupLauncher } from '../terminalGroupLaunchers';

export type TerminalSessionInfo = FloetermTerminalSessionInfo & {
  customTitle?: string;
  conversation?: TerminalAgentConversation;
  groupId: string;
  localPathCapability?: {
    workingDir: string;
  };
};

export type TerminalSessionCreateRequest = {
  projectId?: string;
  useGroupLauncher?: boolean;
  name?: string;
  workingDir?: string;
  groupId?: string;
};

export type TerminalSessionCreateResponse = {
  session: TerminalSessionInfo;
};

export type TerminalSemanticHistoryRequest = {
  sessionId: string;
  connectionId: string;
  transportGeneration: number;
} & SemanticHistoryChunkRequest;

export type TerminalSemanticHistoryResponse = SemanticHistoryChunk;

export type TerminalSemanticClearRequest = {
  sessionId: string;
  connectionId: string;
  transportGeneration: number;
};

export type TerminalSemanticClearResponse = {
  presentationSequence: number;
  contentEpoch: number;
};

export type TerminalSessionDeleteRequest = {
  projectId?: string;
  sessionId: string;
};

export type TerminalSessionDeleteResponse = {
  ok: boolean;
};

export type { TerminalGroupLauncher };
export type TerminalAgentConversation = Readonly<{ agent: Exclude<TerminalGroupLauncher, ''>; title: string; windowTitle?: string; preview?: string; phase: 'unknown' | 'idle' | 'working' | 'waiting_user'; revision: number; contextRevision?: number }>;
export type TerminalGroup = Readonly<{
  shell?: string;
  claudeNaming?: boolean;
  agentLabels?: boolean;
  agentPreview?: boolean;
  launcher?: TerminalGroupLauncher;
  id: string;
  projectId?: string;
  name: string;
  defaultWorkingDir: string;
  sortOrder: number;
  createdAtMs: number;
  updatedAtMs: number;
  isDefault: boolean;
  pending?: boolean;
}>;

export type TerminalGroupCatalogSnapshot = Readonly<{
  projectId?: string;
  shellInventory?: TerminalShellInventory;
  revision: number;
  groups: readonly TerminalGroup[];
}>;

export type TerminalShellInventory = Readonly<{ default: string; choices: readonly {name: string; path: string}[]; installedAgents?: readonly string[] }>;

export type TerminalGroupCreateRequest = Readonly<{
  projectId?: string;
  shell?: string;
  claudeNaming?: boolean;
  agentLabels?: boolean;
  agentPreview?: boolean;
  launcher?: TerminalGroupLauncher;
  name: string;
  defaultWorkingDir: string;
}>;

export type TerminalGroupUpdateRequest = Readonly<{
  projectId?: string;
  shell?: string;
  claudeNaming?: boolean;
  agentLabels?: boolean;
  agentPreview?: boolean;
  launcher?: TerminalGroupLauncher;
  groupId: string;
  name?: string;
  defaultWorkingDir?: string;
}>;

export type TerminalGroupMutationResponse = Readonly<{
  revision: number;
  group: TerminalGroup;
}>;

export type TerminalGroupDeleteRequest = Readonly<{ projectId?: string; groupId: string }>;

export type TerminalGroupDeleteResponse = Readonly<{
  revision: number;
  failedSessionIds: readonly string[];
}>;

export type TerminalGroupReorderRequest = Readonly<{
  projectId?: string;
  groupId: string;
  beforeGroupId: string | null;
}>;

export type TerminalSessionMoveRequest = Readonly<{ projectId?: string; sessionId: string; groupId: string }>;

export type TerminalSessionMoveResponse = Readonly<{
  revision: number;
  sessionId: string;
  groupId: string;
}>;

export type TerminalGroupCatalogChangedEvent = Readonly<{
  reason: 'created' | 'updated' | 'deleted' | 'reordered' | 'session_moved';
  groupId?: string;
  sessionId?: string;
  revision: number;
}>;

export type TerminalNameUpdateEvent = {
  sessionId: string;
  newName: string;
  workingDir: string;
  localPathCapability: TerminalSessionInfo['localPathCapability'] | null;
};

export type TerminalForegroundCommandUpdateEvent = {
  sessionId: string;
  foregroundCommand: TerminalForegroundCommandInfo;
};

export type TerminalOutputActivityUpdateEvent = {
  sessionId: string;
  outputActivity: TerminalOutputActivityInfo;
};

export type TerminalExecutionContextUpdateEvent = {
  sessionId: string;
  executionContext: TerminalExecutionContextInfo;
};

export type TerminalWorkStateUpdateEvent = {
  conversation?: TerminalAgentConversation;
  sessionId: string;
  workState: TerminalWorkStateInfo;
};

export type TerminalSessionLifecycle =
  | 'open'
  | 'closing'
  | 'closed'
  | 'close_failed_hidden';

export type TerminalSessionsChangedEvent = {
  reason: 'created' | 'renamed' | 'closing' | 'closed' | 'deleted' | 'close_failed_hidden';
  sessionId?: string;
  timestampMs?: number;
  lifecycle?: TerminalSessionLifecycle;
  hidden?: boolean;
  ownerWidgetId?: string;
  failureCode?: string;
  failureMessage?: string;
};
