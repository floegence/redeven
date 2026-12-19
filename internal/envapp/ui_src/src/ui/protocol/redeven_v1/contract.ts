import type { TerminalViewSnapshot, TerminalViewPutRequest, TerminalViewDeleteRequest, TerminalViewsUpdateRequest } from './sdk/terminalViews';
import { fromWireTerminalViewSnapshot, toWireTerminalViewPutRequest, toWireTerminalViewDeleteRequest, toWireTerminalViewsUpdateRequest } from './codec/terminalViews';
import type { ProtocolContract, RpcHelpers } from '@floegence/floe-webapp-protocol';
type RpcOperationOptions = NonNullable<Parameters<RpcHelpers['call']>[3]>;
import type { JsonValue } from '@floegence/flowersec-core';
import {
  captureDebugConsoleProtocolCall,
  publishDebugConsoleStructuredEvent,
} from '../../services/debugConsoleCapture';
import { redevenV1TypeIds } from './typeIds';
import { decodeSideAdmission, decodeSideFollowUp, sideListPayload, sideOpenPayload, sideStartPayload, sideTarget, throwSideStartFailure } from './codec/sideConversation';
import type { decodeSideDetail, decodeSideList } from './codec/sidePresentation';
import type { FlowerLiveThreadMapperOptions } from '../../../../../../flower_ui/src/flowerLiveMapper';
import type {
  AIRealtimeEvent,
  AIListMessagesRequest,
  AIListMessagesResponse,
  AISendUserTurnRequest,
  AISendUserTurnResponse,
  AISubmitRequestUserInputResponseRequest,
  AISubmitRequestUserInputResponseResponse,
  AIStopThreadRequest,
  AIStopThreadResponse,
} from './sdk/ai';
import type { AccessResumeRequest, AccessResumeResponse, AccessStatusResponse } from './sdk/access';
import type { FsCopyRequest, FsCopyResponse, FsDeleteRequest, FsDeleteResponse, FsExtractRequest, FsExtractResponse, FsListRequest, FsListResponse, FsMkdirRequest, FsMkdirResponse, FsPathContextResponse, FsReadFileRequest, FsReadFileResponse, FsRenameRequest, FsRenameResponse, FsWriteFileRequest, FsWriteFileResponse } from './sdk/fs';
import type {
  GitApplyStashRequest,
  GitApplyStashResponse,
  GitCheckoutBranchRequest,
  GitCheckoutBranchResponse,
  GitCapabilitiesResponse,
  GitCommitWorkspaceRequest,
  GitCommitWorkspaceResponse,
  GitDiscardWorkspaceRequest,
  GitDiscardWorkspaceResponse,
  GitDeleteBranchRequest,
  GitDeleteBranchResponse,
  GitDropStashRequest,
  GitDropStashResponse,
  GitGetStashDetailRequest,
  GitGetStashDetailResponse,
  GitMergeBranchRequest,
  GitMergeBranchResponse,
  GitListStashesRequest,
  GitListStashesResponse,
  GitPreviewDeleteBranchRequest,
  GitPreviewDeleteBranchResponse,
  GitPreviewApplyStashRequest,
  GitPreviewApplyStashResponse,
  GitPreviewDropStashRequest,
  GitPreviewDropStashResponse,
  GitPreviewMergeBranchRequest,
  GitPreviewMergeBranchResponse,
  GitFetchRepoRequest,
  GitFetchRepoResponse,
  GitGetBranchCompareRequest,
  GitGetBranchCompareResponse,
  GitGetCommitDetailRequest,
  GitGetCommitDetailResponse,
  GitGetDiffContentRequest,
  GitGetDiffContentResponse,
  GitListBranchesRequest,
  GitListBranchesResponse,
  GitListCommitsRequest,
  GitListCommitsResponse,
  GitListWorkspacePageRequest,
  GitListWorkspacePageResponse,
  GitListWorkspacePathStatusesRequest,
  GitListWorkspacePathStatusesResponse,
  GitListWorkspaceChangesRequest,
  GitListWorkspaceChangesResponse,
  GitPullRepoRequest,
  GitPullRepoResponse,
  GitPushRepoRequest,
  GitPushRepoResponse,
  GitRepoSummaryRequest,
  GitRepoSummaryResponse,
  GitResolveRepoRequest,
  GitResolveRepoResponse,
  GitSaveStashRequest,
  GitSaveStashResponse,
  GitStageWorkspaceRequest,
  GitStageWorkspaceResponse,
  GitSwitchDetachedRequest,
  GitSwitchDetachedResponse,
  GitUnstageWorkspaceRequest,
  GitUnstageWorkspaceResponse,
} from './sdk/git';
import type {
  SysMonitorKillProcessRequest,
  SysMonitorKillProcessResponse,
  SysMonitorRequest,
  SysMonitorSnapshot,
} from './sdk/monitor';
import type { SessionsListActiveResponse } from './sdk/sessions';
import type { SysPingResponse, SysRestartResponse, SysUpgradeRequest, SysUpgradeResponse } from './sdk/sys';
import type { TerminalExecutionContextUpdateEvent, TerminalForegroundCommandUpdateEvent, TerminalGroupCatalogChangedEvent, TerminalGroupCatalogSnapshot, TerminalGroupCreateRequest, TerminalGroupDeleteRequest, TerminalGroupDeleteResponse, TerminalGroupMutationResponse, TerminalGroupReorderRequest, TerminalGroupUpdateRequest, TerminalSemanticClearRequest, TerminalSemanticClearResponse, TerminalSemanticHistoryRequest, TerminalSemanticHistoryResponse, TerminalNameUpdateEvent, TerminalOutputActivityUpdateEvent, TerminalSessionCreateRequest, TerminalSessionCreateResponse, TerminalSessionDeleteRequest, TerminalSessionDeleteResponse, TerminalSessionInfo, TerminalSessionMoveRequest, TerminalSessionMoveResponse, TerminalSessionsChangedEvent, TerminalWorkStateUpdateEvent } from './sdk/terminal';
import {
  fromWireAIEventNotify,
  fromWireAIListMessagesResponse,
  fromWireAISendUserTurnResponse,
  fromWireAISubmitRequestUserInputResponseResponse,
  fromWireAIStopThreadResponse,
  toWireAIListMessagesRequest,
  toWireAISendUserTurnRequest,
  toWireAISubmitRequestUserInputResponseRequest,
  toWireAIStopThreadRequest,
} from './codec/ai';
import { fromWireAccessResumeResponse, fromWireAccessStatusResponse, toWireAccessResumeRequest } from './codec/access';
import { fromWireFsCopyResponse, fromWireFsDeleteResponse, fromWireFsExtractResponse, fromWireFsListResponse, fromWireFsMkdirResponse, fromWireFsPathContextResponse, fromWireFsReadFileResponse, fromWireFsRenameResponse, fromWireFsWriteFileResponse, toWireFsCopyRequest, toWireFsDeleteRequest, toWireFsExtractRequest, toWireFsListRequest, toWireFsMkdirRequest, toWireFsReadFileRequest, toWireFsRenameRequest, toWireFsWriteFileRequest } from './codec/fs';
import {
  fromWireGitApplyStashResponse,
  fromWireGitCheckoutBranchResponse,
  fromWireGitCapabilitiesResponse,
  fromWireGitCommitWorkspaceResponse,
  fromWireGitDiscardWorkspaceResponse,
  fromWireGitDeleteBranchResponse,
  fromWireGitDropStashResponse,
  fromWireGitGetStashDetailResponse,
  fromWireGitMergeBranchResponse,
  fromWireGitListStashesResponse,
  fromWireGitPreviewDeleteBranchResponse,
  fromWireGitPreviewApplyStashResponse,
  fromWireGitPreviewDropStashResponse,
  fromWireGitPreviewMergeBranchResponse,
  fromWireGitFetchRepoResponse,
  fromWireGitGetBranchCompareResponse,
  fromWireGitGetCommitDetailResponse,
  fromWireGitGetDiffContentResponse,
  fromWireGitGetRepoSummaryResponse,
  fromWireGitListBranchesResponse,
  fromWireGitListCommitsResponse,
  fromWireGitListWorkspacePageResponse,
  fromWireGitListWorkspacePathStatusesResponse,
  fromWireGitListWorkspaceChangesResponse,
  fromWireGitPullRepoResponse,
  fromWireGitPushRepoResponse,
  fromWireGitResolveRepoResponse,
  fromWireGitSaveStashResponse,
  fromWireGitStageWorkspaceResponse,
  fromWireGitSwitchDetachedResponse,
  fromWireGitUnstageWorkspaceResponse,
  toWireGitApplyStashRequest,
  toWireGitCheckoutBranchRequest,
  toWireGitCommitWorkspaceRequest,
  toWireGitDiscardWorkspaceRequest,
  toWireGitDeleteBranchRequest,
  toWireGitDropStashRequest,
  toWireGitGetStashDetailRequest,
  toWireGitMergeBranchRequest,
  toWireGitListStashesRequest,
  toWireGitPreviewDeleteBranchRequest,
  toWireGitPreviewApplyStashRequest,
  toWireGitPreviewDropStashRequest,
  toWireGitPreviewMergeBranchRequest,
  toWireGitFetchRepoRequest,
  toWireGitGetBranchCompareRequest,
  toWireGitGetCommitDetailRequest,
  toWireGitGetDiffContentRequest,
  toWireGitGetRepoSummaryRequest,
  toWireGitListBranchesRequest,
  toWireGitListCommitsRequest,
  toWireGitListWorkspacePageRequest,
  toWireGitListWorkspacePathStatusesRequest,
  toWireGitListWorkspaceChangesRequest,
  toWireGitPullRepoRequest,
  toWireGitPushRepoRequest,
  toWireGitResolveRepoRequest,
  toWireGitSaveStashRequest,
  toWireGitStageWorkspaceRequest,
  toWireGitSwitchDetachedRequest,
  toWireGitUnstageWorkspaceRequest,
} from './codec/git';
import {
  fromWireSysMonitorKillProcessResponse,
  fromWireSysMonitorResponse,
  toWireSysMonitorKillProcessRequest,
  toWireSysMonitorRequest,
} from './codec/monitor';
import { fromWireSessionsListActiveResponse } from './codec/sessions';
import { fromWireSysPingResponse, fromWireSysRestartResponse, fromWireSysUpgradeResponse, toWireSysRestartRequest, toWireSysUpgradeRequest } from './codec/sys';
import { fromWireTerminalExecutionContextUpdateNotify, fromWireTerminalForegroundCommandUpdateNotify, fromWireTerminalGroupCatalogChangedNotify, fromWireTerminalGroupDeleteResponse, fromWireTerminalGroupListResponse, fromWireTerminalGroupMutationResponse, fromWireTerminalNameUpdateNotify, fromWireTerminalOutputActivityUpdateNotify, fromWireTerminalSessionCreateResponse, fromWireTerminalSessionDeleteResponse, fromWireTerminalSessionListResponse, fromWireTerminalSessionMoveResponse, fromWireTerminalSessionTitleResponse, fromWireTerminalSemanticClearResponse, fromWireTerminalSemanticHistoryResponse, toWireTerminalGroupCreateRequest, toWireTerminalGroupDeleteRequest, toWireTerminalGroupReorderRequest, toWireTerminalGroupUpdateRequest, toWireTerminalSemanticClearRequest, toWireTerminalSessionCreateRequest, toWireTerminalSessionDeleteRequest, toWireTerminalSessionMoveRequest, toWireTerminalSemanticHistoryRequest, fromWireTerminalSessionsChangedNotify, fromWireTerminalWorkStateUpdateNotify } from './codec/terminal';
import { redevenWireSchemaNames, type RedevenWireSchemaName } from './wire/schemas.generated';
import { validateRedevenWireValue } from './wire/validate';

function decodeWire<Wire, Result>(
  schemaName: RedevenWireSchemaName,
  decoder: (value: Wire) => Result,
): (value: JsonValue) => Result {
  return (value: JsonValue) => decoder(validateRedevenWireValue<Wire>(schemaName, value));
}

function decodeNotificationWire<Wire, Result>(
  schemaName: RedevenWireSchemaName,
  decoder: (value: Wire) => Result,
): (value: JsonValue) => Result | null {
  return (value: JsonValue) => {
    let wire: Wire;
    try {
      wire = validateRedevenWireValue<Wire>(schemaName, value);
    } catch {
      return null;
    }
    return decoder(wire);
  };
}

export type RedevenV1Rpc = {
  fs: {
    getPathContext: () => Promise<FsPathContextResponse>;
    list: (req: FsListRequest, options?: RpcOperationOptions) => Promise<FsListResponse>;
    readFile: (req: FsReadFileRequest) => Promise<FsReadFileResponse>;
    writeFile: (req: FsWriteFileRequest) => Promise<FsWriteFileResponse>;
    mkdir: (req: FsMkdirRequest) => Promise<FsMkdirResponse>;
    rename: (req: FsRenameRequest) => Promise<FsRenameResponse>;
    copy: (req: FsCopyRequest) => Promise<FsCopyResponse>;
    delete: (req: FsDeleteRequest) => Promise<FsDeleteResponse>;
    extract: (req: FsExtractRequest, options?: RpcOperationOptions) => Promise<FsExtractResponse>;
  };
  git: {
    resolveRepo: (req: GitResolveRepoRequest, options?: RpcOperationOptions) => Promise<GitResolveRepoResponse>;
    getCapabilities: () => Promise<GitCapabilitiesResponse>;
    getRepoSummary: (req: GitRepoSummaryRequest) => Promise<GitRepoSummaryResponse>;
    listWorkspacePage: (req: GitListWorkspacePageRequest) => Promise<GitListWorkspacePageResponse>;
    listWorkspacePathStatuses: (req: GitListWorkspacePathStatusesRequest) => Promise<GitListWorkspacePathStatusesResponse>;
    listWorkspaceChanges: (req: GitListWorkspaceChangesRequest) => Promise<GitListWorkspaceChangesResponse>;
    listStashes: (req: GitListStashesRequest) => Promise<GitListStashesResponse>;
    getStashDetail: (req: GitGetStashDetailRequest) => Promise<GitGetStashDetailResponse>;
    stageWorkspace: (req: GitStageWorkspaceRequest) => Promise<GitStageWorkspaceResponse>;
    unstageWorkspace: (req: GitUnstageWorkspaceRequest) => Promise<GitUnstageWorkspaceResponse>;
    discardWorkspace: (req: GitDiscardWorkspaceRequest) => Promise<GitDiscardWorkspaceResponse>;
    commitWorkspace: (req: GitCommitWorkspaceRequest) => Promise<GitCommitWorkspaceResponse>;
    saveStash: (req: GitSaveStashRequest) => Promise<GitSaveStashResponse>;
    fetchRepo: (req: GitFetchRepoRequest) => Promise<GitFetchRepoResponse>;
    pullRepo: (req: GitPullRepoRequest) => Promise<GitPullRepoResponse>;
    pushRepo: (req: GitPushRepoRequest) => Promise<GitPushRepoResponse>;
    checkoutBranch: (req: GitCheckoutBranchRequest) => Promise<GitCheckoutBranchResponse>;
    switchDetached: (req: GitSwitchDetachedRequest) => Promise<GitSwitchDetachedResponse>;
    previewDeleteBranch: (req: GitPreviewDeleteBranchRequest) => Promise<GitPreviewDeleteBranchResponse>;
    deleteBranch: (req: GitDeleteBranchRequest) => Promise<GitDeleteBranchResponse>;
    previewApplyStash: (req: GitPreviewApplyStashRequest) => Promise<GitPreviewApplyStashResponse>;
    applyStash: (req: GitApplyStashRequest) => Promise<GitApplyStashResponse>;
    previewDropStash: (req: GitPreviewDropStashRequest) => Promise<GitPreviewDropStashResponse>;
    dropStash: (req: GitDropStashRequest) => Promise<GitDropStashResponse>;
    previewMergeBranch: (req: GitPreviewMergeBranchRequest) => Promise<GitPreviewMergeBranchResponse>;
    mergeBranch: (req: GitMergeBranchRequest) => Promise<GitMergeBranchResponse>;
    listBranches: (req: GitListBranchesRequest) => Promise<GitListBranchesResponse>;
    listCommits: (req: GitListCommitsRequest) => Promise<GitListCommitsResponse>;
    getCommitDetail: (req: GitGetCommitDetailRequest) => Promise<GitGetCommitDetailResponse>;
    getBranchCompare: (req: GitGetBranchCompareRequest) => Promise<GitGetBranchCompareResponse>;
    getDiffContent: (req: GitGetDiffContentRequest) => Promise<GitGetDiffContentResponse>;
  };
  terminal: {
    createSession: (req: TerminalSessionCreateRequest) => Promise<TerminalSessionCreateResponse>;
    listSessions: (projectId?: string) => Promise<{ sessions: TerminalSessionInfo[] }>;
    semanticHistory: (req: TerminalSemanticHistoryRequest) => Promise<TerminalSemanticHistoryResponse>;
    semanticClear: (req: TerminalSemanticClearRequest) => Promise<TerminalSemanticClearResponse>;
    deleteSession: (req: TerminalSessionDeleteRequest) => Promise<TerminalSessionDeleteResponse>;
    listViews: (projectId?: string) => Promise<TerminalViewSnapshot>;
    updateViews: (req: TerminalViewsUpdateRequest) => Promise<TerminalViewSnapshot>;
    putView: (req: TerminalViewPutRequest) => Promise<TerminalViewSnapshot>;
    deleteView: (req: TerminalViewDeleteRequest) => Promise<TerminalViewSnapshot>;
    onViewsChanged: (handler: (event: TerminalViewSnapshot) => void) => () => void;
    listGroups: (projectId?: string) => Promise<TerminalGroupCatalogSnapshot>;
    createGroup: (req: TerminalGroupCreateRequest) => Promise<TerminalGroupMutationResponse>;
    updateGroup: (req: TerminalGroupUpdateRequest) => Promise<TerminalGroupMutationResponse>;
    deleteGroup: (req: TerminalGroupDeleteRequest) => Promise<TerminalGroupDeleteResponse>;
    reorderGroup: (req: TerminalGroupReorderRequest) => Promise<TerminalGroupCatalogSnapshot>;
    moveSession: (req: TerminalSessionMoveRequest) => Promise<TerminalSessionMoveResponse>;
    setSessionTitle: (req: {sessionId: string; title: string; conversationRevision?: number}) => Promise<string>;
    onNameUpdate: (handler: (event: TerminalNameUpdateEvent) => void) => () => void;
    onForegroundCommandUpdate: (handler: (event: TerminalForegroundCommandUpdateEvent) => void) => () => void;
    onOutputActivityUpdate: (handler: (event: TerminalOutputActivityUpdateEvent) => void) => () => void;
    onExecutionContextUpdate: (handler: (event: TerminalExecutionContextUpdateEvent) => void) => () => void;
    onWorkStateUpdate: (handler: (event: TerminalWorkStateUpdateEvent) => void) => () => void;
    onSessionsChanged: (handler: (event: TerminalSessionsChangedEvent) => void) => () => void;
    onGroupCatalogChanged: (handler: (event: TerminalGroupCatalogChangedEvent) => void) => () => void;
  };
  ai: {
    sendUserTurn: (req: AISendUserTurnRequest) => Promise<AISendUserTurnResponse>;
    submitRequestUserInputResponse: (req: AISubmitRequestUserInputResponseRequest) => Promise<AISubmitRequestUserInputResponseResponse>;
    stopThread: (req: AIStopThreadRequest) => Promise<AIStopThreadResponse>;
    listMessages: (req: AIListMessagesRequest) => Promise<AIListMessagesResponse>;
    listSideThreads: (req: Parameters<typeof sideListPayload>[0], presentation: FlowerLiveThreadMapperOptions, options?: RpcOperationOptions) => Promise<ReturnType<typeof decodeSideList>>;
    openSideThread: (req: Parameters<typeof sideOpenPayload>[0], presentation: FlowerLiveThreadMapperOptions, options?: RpcOperationOptions) => Promise<ReturnType<typeof decodeSideDetail>>;
    deleteSideThread: (req: Parameters<typeof sideTarget>[0] & {force?: boolean}) => Promise<void>;
    startSideTurn: (req: Parameters<typeof sideStartPayload>[0]) => Promise<ReturnType<typeof decodeSideAdmission>>;
    sendSideTurn: (req: Parameters<typeof sideTarget>[0] & {clientRequestId: string; storageGeneration: string; text: string}) => Promise<ReturnType<typeof decodeSideFollowUp>>;
    stopSideThread: (req: Parameters<typeof sideTarget>[0] & {expectedTurnId: string; expectedRunId: string; clientRequestId: string}) => Promise<void>;
    onEvent: (handler: (event: AIRealtimeEvent) => void) => () => void;
  };
  monitor: {
    getSysMonitor: (req?: SysMonitorRequest) => Promise<SysMonitorSnapshot>;
    killProcess: (req: SysMonitorKillProcessRequest) => Promise<SysMonitorKillProcessResponse>;
  };
  sessions: {
    listActiveSessions: () => Promise<SessionsListActiveResponse>;
  };
  access: {
    status: () => Promise<AccessStatusResponse>;
    resume: (req: AccessResumeRequest) => Promise<AccessResumeResponse>;
  };
  sys: {
    ping: () => Promise<SysPingResponse>;
    upgrade: (req?: SysUpgradeRequest) => Promise<SysUpgradeResponse>;
    restart: () => Promise<SysRestartResponse>;
  };
};

export function createRedevenV1Rpc(helpers: RpcHelpers): RedevenV1Rpc {
  const call = <Req extends JsonValue, Resp>(
    typeID: number,
    payload: Req,
    decodeResponse: (value: JsonValue) => Resp,
    options?: RpcOperationOptions,
  ) =>
    captureDebugConsoleProtocolCall<Req, Resp>({
      typeID,
      payload,
      execute: () => helpers.call(typeID, payload, decodeResponse, options),
    });

  return {
    fs: {
      getPathContext: async () => {
        const resp = await call(redevenV1TypeIds.fs.getPathContext, {}, decodeWire(redevenWireSchemaNames.fromWireFsPathContextResponse, fromWireFsPathContextResponse));
        return resp;
      },
      list: async (req, options) => {
        const payload = toWireFsListRequest(req);
        const resp = await call(redevenV1TypeIds.fs.list, payload, decodeWire(redevenWireSchemaNames.fromWireFsListResponse, fromWireFsListResponse), options);
        return resp;
      },
      readFile: async (req) => {
        const payload = toWireFsReadFileRequest(req);
        const resp = await call(redevenV1TypeIds.fs.readFile, payload, decodeWire(redevenWireSchemaNames.fromWireFsReadFileResponse, fromWireFsReadFileResponse));
        return resp;
      },
      writeFile: async (req) => {
        const payload = toWireFsWriteFileRequest(req);
        const resp = await call(redevenV1TypeIds.fs.writeFile, payload, decodeWire(redevenWireSchemaNames.fromWireFsWriteFileResponse, fromWireFsWriteFileResponse));
        return resp;
      },
      mkdir: async (req) => {
        const payload = toWireFsMkdirRequest(req);
        const resp = await call(redevenV1TypeIds.fs.mkdir, payload, decodeWire(redevenWireSchemaNames.fromWireFsMkdirResponse, fromWireFsMkdirResponse));
        return resp;
      },
      rename: async (req) => {
        const payload = toWireFsRenameRequest(req);
        const resp = await call(redevenV1TypeIds.fs.rename, payload, decodeWire(redevenWireSchemaNames.fromWireFsRenameResponse, fromWireFsRenameResponse));
        return resp;
      },
      copy: async (req) => {
        const payload = toWireFsCopyRequest(req);
        const resp = await call(redevenV1TypeIds.fs.copy, payload, decodeWire(redevenWireSchemaNames.fromWireFsCopyResponse, fromWireFsCopyResponse));
        return resp;
      },
      delete: async (req) => {
        const payload = toWireFsDeleteRequest(req);
        const resp = await call(redevenV1TypeIds.fs.delete, payload, decodeWire(redevenWireSchemaNames.fromWireFsDeleteResponse, fromWireFsDeleteResponse));
        return resp;
      },
      extract: async (req, options) => {
        const payload = toWireFsExtractRequest(req);
        const resp = await call(redevenV1TypeIds.fs.extract, payload, decodeWire(redevenWireSchemaNames.fromWireFsExtractResponse, fromWireFsExtractResponse), options);
        return resp;
      },
    },
    git: {
      getCapabilities: async () => {
        const resp = await call(redevenV1TypeIds.git.getCapabilities, {}, decodeWire(redevenWireSchemaNames.fromWireGitCapabilitiesResponse, fromWireGitCapabilitiesResponse));
        return resp;
      },
      resolveRepo: async (req, options) => {
        const payload = toWireGitResolveRepoRequest(req);
        const resp = await call(redevenV1TypeIds.git.resolveRepo, payload, decodeWire(redevenWireSchemaNames.fromWireGitResolveRepoResponse, fromWireGitResolveRepoResponse), options);
        return resp;
      },
      getRepoSummary: async (req) => {
        const payload = toWireGitGetRepoSummaryRequest(req);
        const resp = await call(redevenV1TypeIds.git.getRepoSummary, payload, decodeWire(redevenWireSchemaNames.fromWireGitGetRepoSummaryResponse, fromWireGitGetRepoSummaryResponse));
        return resp;
      },
      listWorkspacePage: async (req) => {
        const payload = toWireGitListWorkspacePageRequest(req);
        const resp = await call(redevenV1TypeIds.git.listWorkspacePage, payload, decodeWire(redevenWireSchemaNames.fromWireGitListWorkspacePageResponse, fromWireGitListWorkspacePageResponse));
        return resp;
      },
      listWorkspacePathStatuses: async (req) => {
        const payload = toWireGitListWorkspacePathStatusesRequest(req);
        const resp = await call(redevenV1TypeIds.git.listWorkspacePathStatuses, payload, decodeWire(redevenWireSchemaNames.fromWireGitListWorkspacePathStatusesResponse, fromWireGitListWorkspacePathStatusesResponse));
        return resp;
      },
      listWorkspaceChanges: async (req) => {
        const payload = toWireGitListWorkspaceChangesRequest(req);
        const resp = await call(redevenV1TypeIds.git.listWorkspaceChanges, payload, decodeWire(redevenWireSchemaNames.fromWireGitListWorkspaceChangesResponse, fromWireGitListWorkspaceChangesResponse));
        return resp;
      },
      listStashes: async (req) => {
        const payload = toWireGitListStashesRequest(req);
        const resp = await call(redevenV1TypeIds.git.listStashes, payload, decodeWire(redevenWireSchemaNames.fromWireGitListStashesResponse, fromWireGitListStashesResponse));
        return resp;
      },
      getStashDetail: async (req) => {
        const payload = toWireGitGetStashDetailRequest(req);
        const resp = await call(redevenV1TypeIds.git.getStashDetail, payload, decodeWire(redevenWireSchemaNames.fromWireGitGetStashDetailResponse, fromWireGitGetStashDetailResponse));
        return resp;
      },
      stageWorkspace: async (req) => {
        const payload = toWireGitStageWorkspaceRequest(req);
        const resp = await call(redevenV1TypeIds.git.stageWorkspace, payload, decodeWire(redevenWireSchemaNames.fromWireGitStageWorkspaceResponse, fromWireGitStageWorkspaceResponse));
        return resp;
      },
      unstageWorkspace: async (req) => {
        const payload = toWireGitUnstageWorkspaceRequest(req);
        const resp = await call(redevenV1TypeIds.git.unstageWorkspace, payload, decodeWire(redevenWireSchemaNames.fromWireGitUnstageWorkspaceResponse, fromWireGitUnstageWorkspaceResponse));
        return resp;
      },
      discardWorkspace: async (req) => {
        const payload = toWireGitDiscardWorkspaceRequest(req);
        const resp = await call(redevenV1TypeIds.git.discardWorkspace, payload, decodeWire(redevenWireSchemaNames.fromWireGitDiscardWorkspaceResponse, fromWireGitDiscardWorkspaceResponse));
        return resp;
      },
      commitWorkspace: async (req) => {
        const payload = toWireGitCommitWorkspaceRequest(req);
        const resp = await call(redevenV1TypeIds.git.commitWorkspace, payload, decodeWire(redevenWireSchemaNames.fromWireGitCommitWorkspaceResponse, fromWireGitCommitWorkspaceResponse));
        return resp;
      },
      saveStash: async (req) => {
        const payload = toWireGitSaveStashRequest(req);
        const resp = await call(redevenV1TypeIds.git.saveStash, payload, decodeWire(redevenWireSchemaNames.fromWireGitSaveStashResponse, fromWireGitSaveStashResponse));
        return resp;
      },
      fetchRepo: async (req) => {
        const payload = toWireGitFetchRepoRequest(req);
        const resp = await call(redevenV1TypeIds.git.fetchRepo, payload, decodeWire(redevenWireSchemaNames.fromWireGitFetchRepoResponse, fromWireGitFetchRepoResponse));
        return resp;
      },
      pullRepo: async (req) => {
        const payload = toWireGitPullRepoRequest(req);
        const resp = await call(redevenV1TypeIds.git.pullRepo, payload, decodeWire(redevenWireSchemaNames.fromWireGitPullRepoResponse, fromWireGitPullRepoResponse));
        return resp;
      },
      pushRepo: async (req) => {
        const payload = toWireGitPushRepoRequest(req);
        const resp = await call(redevenV1TypeIds.git.pushRepo, payload, decodeWire(redevenWireSchemaNames.fromWireGitPushRepoResponse, fromWireGitPushRepoResponse));
        return resp;
      },
      checkoutBranch: async (req) => {
        const payload = toWireGitCheckoutBranchRequest(req);
        const resp = await call(redevenV1TypeIds.git.checkoutBranch, payload, decodeWire(redevenWireSchemaNames.fromWireGitCheckoutBranchResponse, fromWireGitCheckoutBranchResponse));
        return resp;
      },
      switchDetached: async (req) => {
        const payload = toWireGitSwitchDetachedRequest(req);
        const resp = await call(redevenV1TypeIds.git.switchDetached, payload, decodeWire(redevenWireSchemaNames.fromWireGitSwitchDetachedResponse, fromWireGitSwitchDetachedResponse));
        return resp;
      },
      previewDeleteBranch: async (req) => {
        const payload = toWireGitPreviewDeleteBranchRequest(req);
        const resp = await call(redevenV1TypeIds.git.previewDeleteBranch, payload, decodeWire(redevenWireSchemaNames.fromWireGitPreviewDeleteBranchResponse, fromWireGitPreviewDeleteBranchResponse));
        return resp;
      },
      deleteBranch: async (req) => {
        const payload = toWireGitDeleteBranchRequest(req);
        const resp = await call(redevenV1TypeIds.git.deleteBranch, payload, decodeWire(redevenWireSchemaNames.fromWireGitDeleteBranchResponse, fromWireGitDeleteBranchResponse));
        return resp;
      },
      previewApplyStash: async (req) => {
        const payload = toWireGitPreviewApplyStashRequest(req);
        const resp = await call(redevenV1TypeIds.git.previewApplyStash, payload, decodeWire(redevenWireSchemaNames.fromWireGitPreviewApplyStashResponse, fromWireGitPreviewApplyStashResponse));
        return resp;
      },
      applyStash: async (req) => {
        const payload = toWireGitApplyStashRequest(req);
        const resp = await call(redevenV1TypeIds.git.applyStash, payload, decodeWire(redevenWireSchemaNames.fromWireGitApplyStashResponse, fromWireGitApplyStashResponse));
        return resp;
      },
      previewDropStash: async (req) => {
        const payload = toWireGitPreviewDropStashRequest(req);
        const resp = await call(redevenV1TypeIds.git.previewDropStash, payload, decodeWire(redevenWireSchemaNames.fromWireGitPreviewDropStashResponse, fromWireGitPreviewDropStashResponse));
        return resp;
      },
      dropStash: async (req) => {
        const payload = toWireGitDropStashRequest(req);
        const resp = await call(redevenV1TypeIds.git.dropStash, payload, decodeWire(redevenWireSchemaNames.fromWireGitDropStashResponse, fromWireGitDropStashResponse));
        return resp;
      },
      previewMergeBranch: async (req) => {
        const payload = toWireGitPreviewMergeBranchRequest(req);
        const resp = await call(redevenV1TypeIds.git.previewMergeBranch, payload, decodeWire(redevenWireSchemaNames.fromWireGitPreviewMergeBranchResponse, fromWireGitPreviewMergeBranchResponse));
        return resp;
      },
      mergeBranch: async (req) => {
        const payload = toWireGitMergeBranchRequest(req);
        const resp = await call(redevenV1TypeIds.git.mergeBranch, payload, decodeWire(redevenWireSchemaNames.fromWireGitMergeBranchResponse, fromWireGitMergeBranchResponse));
        return resp;
      },
      listBranches: async (req) => {
        const payload = toWireGitListBranchesRequest(req);
        const resp = await call(redevenV1TypeIds.git.listBranches, payload, decodeWire(redevenWireSchemaNames.fromWireGitListBranchesResponse, fromWireGitListBranchesResponse));
        return resp;
      },
      listCommits: async (req) => {
        const payload = toWireGitListCommitsRequest(req);
        const resp = await call(redevenV1TypeIds.git.listCommits, payload, decodeWire(redevenWireSchemaNames.fromWireGitListCommitsResponse, fromWireGitListCommitsResponse));
        return resp;
      },
      getCommitDetail: async (req) => {
        const payload = toWireGitGetCommitDetailRequest(req);
        const resp = await call(redevenV1TypeIds.git.getCommitDetail, payload, decodeWire(redevenWireSchemaNames.fromWireGitGetCommitDetailResponse, fromWireGitGetCommitDetailResponse));
        return resp;
      },
      getBranchCompare: async (req) => {
        const payload = toWireGitGetBranchCompareRequest(req);
        const resp = await call(redevenV1TypeIds.git.getBranchCompare, payload, decodeWire(redevenWireSchemaNames.fromWireGitGetBranchCompareResponse, fromWireGitGetBranchCompareResponse));
        return resp;
      },
      getDiffContent: async (req) => {
        const payload = toWireGitGetDiffContentRequest(req);
        const resp = await call(redevenV1TypeIds.git.getDiffContent, payload, decodeWire(redevenWireSchemaNames.fromWireGitGetDiffContentResponse, fromWireGitGetDiffContentResponse));
        return resp;
      },
    },
    terminal: {
      createSession: async (req) => {
        const payload = toWireTerminalSessionCreateRequest(req);
        const resp = await call(redevenV1TypeIds.terminal.sessionCreate, payload, decodeWire(redevenWireSchemaNames.fromWireTerminalSessionCreateResponse, fromWireTerminalSessionCreateResponse));
        return resp;
      },
      listSessions: async (projectId) => {
        const resp = await call(redevenV1TypeIds.terminal.sessionList, projectId ? { project_id: projectId } : {}, decodeWire(redevenWireSchemaNames.fromWireTerminalSessionListResponse, fromWireTerminalSessionListResponse));
        return resp;
      },
      semanticHistory: async (req) => {
        const payload = toWireTerminalSemanticHistoryRequest(req);
        const resp = await call(redevenV1TypeIds.terminal.semanticHistory, payload, decodeWire(redevenWireSchemaNames.fromWireTerminalSemanticHistoryResponse, fromWireTerminalSemanticHistoryResponse));
        return resp;
      },
      semanticClear: async (req) => {
        const payload = toWireTerminalSemanticClearRequest(req);
        const resp = await call(redevenV1TypeIds.terminal.semanticClear, payload, decodeWire(redevenWireSchemaNames.fromWireTerminalSemanticClearResponse, fromWireTerminalSemanticClearResponse));
        return resp;
      },
      deleteSession: async (req) => {
        const payload = toWireTerminalSessionDeleteRequest(req);
        const resp = await call(redevenV1TypeIds.terminal.sessionDelete, payload, decodeWire(redevenWireSchemaNames.fromWireTerminalSessionDeleteResponse, fromWireTerminalSessionDeleteResponse));
        return resp;
      },
      updateViews: async req => call(redevenV1TypeIds.terminal.viewsUpdate, toWireTerminalViewsUpdateRequest(req), decodeWire(redevenWireSchemaNames.fromWireTerminalViewSnapshot, fromWireTerminalViewSnapshot)),
      listViews: async projectId => call(redevenV1TypeIds.terminal.viewList, projectId ? { project_id: projectId } : {}, decodeWire(redevenWireSchemaNames.fromWireTerminalViewSnapshot, fromWireTerminalViewSnapshot)),
      putView: async req => call(redevenV1TypeIds.terminal.viewPut, toWireTerminalViewPutRequest(req), decodeWire(redevenWireSchemaNames.fromWireTerminalViewSnapshot, fromWireTerminalViewSnapshot)),
      deleteView: async req => call(redevenV1TypeIds.terminal.viewDelete, toWireTerminalViewDeleteRequest(req), decodeWire(redevenWireSchemaNames.fromWireTerminalViewSnapshot, fromWireTerminalViewSnapshot)),
      onViewsChanged: handler => helpers.onNotify(redevenV1TypeIds.terminal.viewsChanged, decodeWire(redevenWireSchemaNames.fromWireTerminalViewSnapshot, fromWireTerminalViewSnapshot), handler),
      listGroups: async (projectId) => {
        const snapshot = await call(redevenV1TypeIds.terminal.groupList, { scoped_names: true, shell_choices: true, agent_choices: true, ...(projectId ? { project_id: projectId } : {}) }, decodeWire(redevenWireSchemaNames.fromWireTerminalGroupListResponse, fromWireTerminalGroupListResponse));
        if ((snapshot.projectId ?? '') !== (projectId ?? '')) throw new Error('terminal catalog scope mismatch');
        return snapshot;
      },
      createGroup: async (req) => call(redevenV1TypeIds.terminal.groupCreate, toWireTerminalGroupCreateRequest(req), decodeWire(redevenWireSchemaNames.fromWireTerminalGroupMutationResponse, fromWireTerminalGroupMutationResponse)),
      updateGroup: async (req) => call(redevenV1TypeIds.terminal.groupUpdate, toWireTerminalGroupUpdateRequest(req), decodeWire(redevenWireSchemaNames.fromWireTerminalGroupMutationResponse, fromWireTerminalGroupMutationResponse)),
      deleteGroup: async (req) => call(redevenV1TypeIds.terminal.groupDelete, toWireTerminalGroupDeleteRequest(req), decodeWire(redevenWireSchemaNames.fromWireTerminalGroupDeleteResponse, fromWireTerminalGroupDeleteResponse)),
      reorderGroup: async (req) => call(redevenV1TypeIds.terminal.groupReorder, toWireTerminalGroupReorderRequest(req), decodeWire(redevenWireSchemaNames.fromWireTerminalGroupListResponse, fromWireTerminalGroupListResponse)),
      moveSession: async (req) => call(redevenV1TypeIds.terminal.sessionMove, toWireTerminalSessionMoveRequest(req), decodeWire(redevenWireSchemaNames.fromWireTerminalSessionMoveResponse, fromWireTerminalSessionMoveResponse)),
      setSessionTitle: async req => call(redevenV1TypeIds.terminal.sessionSetTitle, {session_id: req.sessionId, title: req.title, ...(req.conversationRevision ? {conversation_revision: req.conversationRevision} : {})}, decodeWire(redevenWireSchemaNames.fromWireTerminalSessionTitleResponse, fromWireTerminalSessionTitleResponse)),
      onNameUpdate: (handler) =>
        helpers.onNotify(redevenV1TypeIds.terminal.nameUpdate, decodeWire(redevenWireSchemaNames.fromWireTerminalNameUpdateNotify, fromWireTerminalNameUpdateNotify), (ev) => {
          if (ev) handler(ev);
        }),
      onForegroundCommandUpdate: (handler) =>
        helpers.onNotify(redevenV1TypeIds.terminal.foregroundCommandUpdate, decodeWire(redevenWireSchemaNames.fromWireTerminalForegroundCommandUpdateNotify, fromWireTerminalForegroundCommandUpdateNotify), (ev) => {
          if (ev) handler(ev);
        }),
      onOutputActivityUpdate: (handler) =>
        helpers.onNotify(redevenV1TypeIds.terminal.outputActivityUpdate, decodeNotificationWire(redevenWireSchemaNames.fromWireTerminalOutputActivityUpdateNotify, fromWireTerminalOutputActivityUpdateNotify), (ev) => {
          if (ev) {
            handler(ev);
            return;
          }
          publishDebugConsoleStructuredEvent({
            created_at: new Date().toISOString(),
            source: 'ui',
            scope: 'terminal_catalog',
            kind: 'notify_rejected',
            message: 'Rejected malformed terminal output activity notification',
            detail: {
              type_id: redevenV1TypeIds.terminal.outputActivityUpdate,
              error_code: 'malformed_output_activity_notify',
              delivered: false,
            },
          });
        }),
      onExecutionContextUpdate: (handler) =>
        helpers.onNotify(redevenV1TypeIds.terminal.executionContextUpdate, decodeNotificationWire(redevenWireSchemaNames.fromWireTerminalExecutionContextUpdateNotify, fromWireTerminalExecutionContextUpdateNotify), (ev) => {
          if (ev) {
            handler(ev);
            return;
          }
          publishDebugConsoleStructuredEvent({
            created_at: new Date().toISOString(),
            source: 'ui',
            scope: 'terminal_catalog',
            kind: 'notify_rejected',
            message: 'Rejected malformed terminal execution context notification',
            detail: {
              type_id: redevenV1TypeIds.terminal.executionContextUpdate,
              error_code: 'malformed_execution_context_notify',
              delivered: false,
            },
          });
        }),
      onWorkStateUpdate: (handler) =>
        helpers.onNotify(redevenV1TypeIds.terminal.workStateUpdate, decodeNotificationWire(redevenWireSchemaNames.fromWireTerminalWorkStateUpdateNotify, fromWireTerminalWorkStateUpdateNotify), (ev) => {
          if (ev) {
            handler(ev);
            return;
          }
          publishDebugConsoleStructuredEvent({
            created_at: new Date().toISOString(),
            source: 'ui',
            scope: 'terminal_catalog',
            kind: 'notify_rejected',
            message: 'Rejected malformed terminal semantic work notification',
            detail: {
              type_id: redevenV1TypeIds.terminal.workStateUpdate,
              error_code: 'malformed_work_state_notify',
              delivered: false,
            },
          });
        }),
      onSessionsChanged: (handler) =>
        helpers.onNotify(redevenV1TypeIds.terminal.sessionsChanged, decodeWire(redevenWireSchemaNames.fromWireTerminalSessionsChangedNotify, fromWireTerminalSessionsChangedNotify), (ev) => {
          if (ev) handler(ev);
        }),
      onGroupCatalogChanged: (handler) =>
        helpers.onNotify(redevenV1TypeIds.terminal.groupCatalogChanged, decodeWire(redevenWireSchemaNames.fromWireTerminalGroupCatalogChangedNotify, fromWireTerminalGroupCatalogChangedNotify), (ev) => {
          if (ev) handler(ev);
        }),
    },
    ai: {
      listSideThreads: async (req, presentation, options) => {
        const payload = sideListPayload(req);
        const { decodeSideList } = await import('./codec/sidePresentation');
        return call(redevenV1TypeIds.ai.listSideThreads, payload, raw => decodeSideList(raw, payload.parent_id, presentation), options);
      },
      openSideThread: async (req, presentation, options) => {
        const payload = sideOpenPayload(req);
        const { decodeSideDetail } = await import('./codec/sidePresentation');
        return call(redevenV1TypeIds.ai.openSideThread, payload, raw => decodeSideDetail(raw, payload.child_id, presentation), options);
      },
      deleteSideThread: async req => {
        const result = await call(redevenV1TypeIds.ai.deleteSideThread, {...sideTarget(req), force: req.force === true}, decodeWire(redevenWireSchemaNames.fromWireAIStopThreadResponse, fromWireAIStopThreadResponse));
        if (!result.ok) throw new Error('Side conversation deletion was not acknowledged.');
      },
      startSideTurn: async req => {
        const payload = sideStartPayload(req);
        try { return await call(redevenV1TypeIds.ai.startSideTurn, payload, raw => decodeSideAdmission(raw, payload.parent_id, payload.turn.client_request_id)); }
        catch (err) { return throwSideStartFailure(err, payload.turn.passages.length); }
      },
      sendSideTurn: req => call(redevenV1TypeIds.ai.sendSideTurn, {...sideTarget(req), client_request_id:req.clientRequestId, storage_generation:req.storageGeneration, input:{text:req.text}}, raw => decodeSideFollowUp(raw, req.childId, req.clientRequestId)),
      stopSideThread: async req => {
        const result = await call(redevenV1TypeIds.ai.stopSideThread, {...sideTarget(req), expected_turn_id:req.expectedTurnId, expected_run_id:req.expectedRunId, client_request_id:req.clientRequestId}, decodeWire(redevenWireSchemaNames.fromWireAIStopThreadResponse, fromWireAIStopThreadResponse));
        if (!result.ok) throw new Error('Side conversation stop was not acknowledged.');
      },
      sendUserTurn: async (req) => {
        const payload = toWireAISendUserTurnRequest(req);
        const resp = await call(redevenV1TypeIds.ai.sendUserTurn, payload, decodeWire(redevenWireSchemaNames.fromWireAISendUserTurnResponse, fromWireAISendUserTurnResponse));
        return resp;
      },
      submitRequestUserInputResponse: async (req) => {
        const payload = toWireAISubmitRequestUserInputResponseRequest(req);
        const resp = await call(redevenV1TypeIds.ai.submitRequestUserInputResponse, payload, decodeWire(redevenWireSchemaNames.fromWireAISubmitRequestUserInputResponseResponse, fromWireAISubmitRequestUserInputResponseResponse));
        return resp;
      },
      stopThread: async (req) => {
        const payload = toWireAIStopThreadRequest(req);
        const resp = await call(redevenV1TypeIds.ai.stopThread, payload, decodeWire(redevenWireSchemaNames.fromWireAIStopThreadResponse, fromWireAIStopThreadResponse));
        return resp;
      },
      listMessages: async (req) => {
        const payload = toWireAIListMessagesRequest(req);
        const resp = await call(redevenV1TypeIds.ai.listMessages, payload, decodeWire(redevenWireSchemaNames.fromWireAIListMessagesResponse, fromWireAIListMessagesResponse));
        return resp;
      },
      onEvent: (handler) =>
        helpers.onNotify(redevenV1TypeIds.ai.event, decodeWire(redevenWireSchemaNames.fromWireAIEventNotify, fromWireAIEventNotify), (ev) => {
          if (ev) handler(ev);
        }),
    },
    monitor: {
      getSysMonitor: async (req = {}) => {
        const payload = toWireSysMonitorRequest(req);
        const resp = await call(redevenV1TypeIds.monitor.sysMonitor, payload, decodeWire(redevenWireSchemaNames.fromWireSysMonitorResponse, fromWireSysMonitorResponse));
        return resp;
      },
      killProcess: async (req) => {
        const payload = toWireSysMonitorKillProcessRequest(req);
        const resp = await call(redevenV1TypeIds.monitor.killProcess, payload, decodeWire(redevenWireSchemaNames.fromWireSysMonitorKillProcessResponse, fromWireSysMonitorKillProcessResponse));
        return resp;
      },
    },
    sessions: {
      listActiveSessions: async () => {
        const resp = await call(redevenV1TypeIds.sessions.listActive, {}, decodeWire(redevenWireSchemaNames.fromWireSessionsListActiveResponse, fromWireSessionsListActiveResponse));
        return resp;
      },
    },
    access: {
      status: async () => {
        const resp = await call(redevenV1TypeIds.access.status, {}, decodeWire(redevenWireSchemaNames.fromWireAccessStatusResponse, fromWireAccessStatusResponse));
        return resp;
      },
      resume: async (req) => {
        const payload = toWireAccessResumeRequest(req);
        const resp = await call(redevenV1TypeIds.access.resume, payload, decodeWire(redevenWireSchemaNames.fromWireAccessResumeResponse, fromWireAccessResumeResponse));
        return resp;
      },
    },
    sys: {
      ping: async () => {
        const resp = await call(redevenV1TypeIds.sys.ping, {}, decodeWire(redevenWireSchemaNames.fromWireSysPingResponse, fromWireSysPingResponse));
        return resp;
      },
      upgrade: async (req = {}) => {
        const payload = toWireSysUpgradeRequest(req);
        const resp = await call(redevenV1TypeIds.sys.upgrade, payload, decodeWire(redevenWireSchemaNames.fromWireSysUpgradeResponse, fromWireSysUpgradeResponse));
        return resp;
      },
      restart: async () => {
        const payload = toWireSysRestartRequest();
        const resp = await call(redevenV1TypeIds.sys.restart, payload, decodeWire(redevenWireSchemaNames.fromWireSysRestartResponse, fromWireSysRestartResponse));
        return resp;
      },
    },
  };
}

export const redevenV1Contract: ProtocolContract<RedevenV1Rpc> = {
  id: 'redeven_v1',
  createRpc: (helpers) => createRedevenV1Rpc(helpers),
};
