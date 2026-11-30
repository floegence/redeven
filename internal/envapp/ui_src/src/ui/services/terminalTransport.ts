import { fetchLocalApiJSON } from './localApi';
import { secureRandomUUID } from '@floegence/floe-webapp-core';
import {
  validateHistoryChunk,
  type SemanticHistoryChunk,
  type SemanticHistoryChunkRequest,
} from '@floegence/floeterm-terminal-web/semantic';
import {
  createSemanticTerminalLiveTransport,
  TerminalLiveErrorCode,
  TerminalLiveServerError,
  type SemanticTerminalLiveEventSource,
  type SemanticTerminalLiveTransport,
  type TerminalSemanticClearResult,
} from '@floegence/floeterm-terminal-web/live';
import { createStreamMetadata, SessionError, type Session } from '@floegence/flowersec-core';
import { ProtocolNotConnectedError, RpcError } from '@floegence/floe-webapp-protocol';
import type { RedevenV1Rpc } from '../protocol/redeven_v1';
import type { TerminalNameUpdateEvent } from '../protocol/redeven_v1/sdk/terminal';
import { writeStreamBytes } from '../utils/writeStreamBytes';

export function createTerminalConnId(): string {
  return `web_${secureRandomUUID()}`;
}

type TerminalColors = Readonly<{ foreground: string; background: string }>;
export function terminalQueryColors(colors?: Readonly<Record<string, string>>): TerminalColors | undefined {
  const rgb = (value?: string) => value && /^#[\da-f]{6}(?:ff)?$/i.test(value) ? value.slice(0, 7).toLowerCase() : undefined;
  const foreground = rgb(colors?.foreground), background = rgb(colors?.background);
  return foreground && background ? { foreground, background } : undefined;
}
export type RedevenTerminalTransport = SemanticTerminalLiveTransport & {
  updateColors?(sessionId: string, generation: number, epoch: number, colors: TerminalColors): Promise<void>;
};
export type RedevenTerminalEventSource = Omit<
  SemanticTerminalLiveEventSource,
  'onTerminalNameUpdate'
> & Readonly<{
  onTerminalNameUpdate?: (
    sessionId: string,
    handler: (event: TerminalNameUpdateEvent) => void,
  ) => () => void;
}>;

export type RedevenTerminalLiveBundle = Readonly<{
  transport: RedevenTerminalTransport;
  eventSource: RedevenTerminalEventSource;
}>;

export function isBestEffortTerminalDisconnectError(error: unknown): boolean {
  if (error instanceof ProtocolNotConnectedError) return true;
  if (error instanceof RpcError && error.code === -1) return true;
  return error instanceof Error && error.name === 'AbortError';
}

export type TerminalAttachLifecycleExit = 'disconnected' | 'session_gone';

export function classifyTerminalAttachLifecycleExit(error: unknown): TerminalAttachLifecycleExit | null {
  if (isBestEffortTerminalDisconnectError(error)) return 'disconnected';
  if (error instanceof SessionError && ['closed', 'going_away', 'liveness_failed', 'timeout', 'canceled'].includes(error.code)) {
    return 'disconnected';
  }
  if (error instanceof TerminalLiveServerError && error.code === TerminalLiveErrorCode.SessionNotFound) {
    return 'session_gone';
  }
  if (error instanceof RpcError && error.code === 404) return 'session_gone';
  return null;
}

export function createRedevenTerminalLiveBundle(
  rpc: RedevenV1Rpc,
  client: () => Session | null | undefined,
  connectionId: string,
  theme?: () => Readonly<Record<string, string>>,
): RedevenTerminalLiveBundle {
  const live = createSemanticTerminalLiveTransport({
    connectionId,
    openStream: async (kind, options) => {
      const current = client();
      if (!current) throw new ProtocolNotConnectedError();
      let streamOptions: Parameters<Session['openStream']>[1] = options;
      try {
        const colors = terminalQueryColors(theme?.());
        if (colors) streamOptions = { ...options, metadata: createStreamMetadata({ terminal_foreground: colors.foreground, terminal_background: colors.background }) };
      } catch { /* Appearance is optional, including during theme initialization. */ }
      const stream = await current.openStream(kind, streamOptions);
      return {
        read: () => stream.read(),
        write: (data: Uint8Array) => writeStreamBytes(stream, data),
        close: () => stream.close(),
        reset: () => stream.reset(),
      };
    },
    control: {
      historyRetention: (sessionId) => fetchLocalApiJSON('/_redeven_proxy/api/terminal/history-retention?session_id=' + encodeURIComponent(sessionId), { method: 'GET' }),
      configureHistoryRetention: (sessionId, currentConnectionId, transportGeneration, limits) => fetchLocalApiJSON('/_redeven_proxy/api/terminal/history-retention', {
        method: 'POST', body: JSON.stringify({ session_id: sessionId, connection_id: currentConnectionId, transport_generation: transportGeneration, limits }),
      }),
      semanticHistory: async (
        sessionId: string,
        currentConnectionId: string,
        transportGeneration: number,
        request: SemanticHistoryChunkRequest,
      ): Promise<SemanticHistoryChunk> => validateHistoryChunk(await rpc.terminal.semanticHistory({
        sessionId,
        connectionId: currentConnectionId,
        transportGeneration,
        ...request,
      })),
      clearSemanticContent: async (
        sessionId: string,
        currentConnectionId: string,
        transportGeneration: number,
      ): Promise<TerminalSemanticClearResult> => await rpc.terminal.semanticClear({
        sessionId,
        connectionId: currentConnectionId,
        transportGeneration,
      }),
      listSessions: async () => {
        const response = await rpc.terminal.listSessions();
        return Array.isArray(response?.sessions) ? response.sessions : [];
      },
      createSession: async (name, workingDir) => {
        const response = await rpc.terminal.createSession({
          name: name?.trim() || undefined,
          workingDir: workingDir?.trim() || undefined,
        });
        return response.session;
      },
      deleteSession: async (sessionId) => {
        await rpc.terminal.deleteSession({ sessionId });
      },
    },
    controlEvents: {
      onTerminalNameUpdate: (sessionId, handler) => rpc.terminal.onNameUpdate((event) => {
        if (event.sessionId === sessionId) handler(event);
      }),
      onTerminalForegroundCommandUpdate: (sessionId, handler) => rpc.terminal.onForegroundCommandUpdate((event) => {
        if (event.sessionId === sessionId) handler(event);
      }),
      onTerminalOutputActivityUpdate: (sessionId, handler) => rpc.terminal.onOutputActivityUpdate((event) => {
        if (event.sessionId === sessionId) handler(event);
      }),
      onTerminalExecutionContextUpdate: (sessionId, handler) => rpc.terminal.onExecutionContextUpdate((event) => {
        if (event.sessionId === sessionId) handler(event);
      }),
      onTerminalWorkStateUpdate: (sessionId, handler) => rpc.terminal.onWorkStateUpdate((event) => {
        if (event.sessionId === sessionId) handler(event);
      }),
    },
  });

  return {
    transport: { ...live.transport, updateColors: async (sessionId, generation, epoch, colors) => {
      await fetchLocalApiJSON('/_redeven_proxy/api/terminal/colors', { method: 'POST', body: JSON.stringify({ session_id: sessionId, connection_id: connectionId, transport_generation: generation, controller_epoch: epoch, ...colors }) });
    } },
    eventSource: live.eventSource as RedevenTerminalEventSource,
  };
}
