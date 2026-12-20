import { createEffect, createMemo, onCleanup } from 'solid-js';
import { useResolvedFloeConfig, useTheme } from '@floegence/floe-webapp-core';
import { useProtocol } from '@floegence/floe-webapp-protocol';

import { useRedevenRpc } from '../protocol/redeven_v1';
import { createRedevenTerminalLiveBundle, createTerminalConnId } from '../services/terminalTransport';
import { ensureTerminalPreferencesInitialized, useTerminalPreferences } from '../services/terminalPreferences';
import { createResolvedTerminalFont } from '../services/terminalFonts';
import { trackTerminalSettingsControllers, useTerminalSettingsAttachments } from '../services/terminalSettingsTargets';
import { TerminalFontStatus } from './TerminalFontStatus';
import type { SemanticPresentation } from '@floegence/floeterm-terminal-web/semantic';
import { TerminalSessionRuntime, type TerminalSessionRuntimeActions } from './TerminalSessionRuntime';

export type StandaloneTerminalProps = Readonly<{
  sessionID: string;
  name: string;
  active: () => boolean;
  class?: string;
  onFrame?: (frame: SemanticPresentation) => void;
  onControlLost?: () => void;
  onControllerReady?: () => void;
  registerActions?: (actions: TerminalSessionRuntimeActions | null) => void;
  onSessionReady?: (sessionID: string) => void;
  onSessionGone?: (sessionID: string) => void;
}>;

export function StandaloneTerminal(props: StandaloneTerminalProps) {
  const protocol = useProtocol();
  const rpc = useRedevenRpc();
  const theme = useTheme();
  const floe = useResolvedFloeConfig();
  const connID = createTerminalConnId();
  const live = createRedevenTerminalLiveBundle(
    rpc,
    () => protocol.session?.(),
    connID,
    () => terminalTheme(),
  );
  const tracked = trackTerminalSettingsControllers(live);
  const attachments = useTerminalSettingsAttachments();
  let editor: TerminalSessionRuntimeActions | null = null;
  const unregister = attachments?.register({
    widgetID: null,
    sessions: () => [{ id: props.sessionID, name: props.name }],
    controllers: tracked.controllers,
    flushInput: id => id === props.sessionID && editor ? editor.flushInput() : Promise.resolve(false),
    ready: () => connected(),
    transport: tracked.transport,
  });
  ensureTerminalPreferencesInitialized(floe.persist);
  const preferences = useTerminalPreferences();
  const resolvedFont = createResolvedTerminalFont(preferences.fontFamilyId);

  createEffect(() => {
    live.transport.syncConnectionEpoch(protocol.session?.() ?? null);
  });

  onCleanup(() => {
    unregister?.();
    tracked.transport.dispose();
  });

  const connected = () => protocol.status() === 'connected' && Boolean(protocol.session?.());
  // Once another view takes the controller, leave a transient editor. A
  // reconnect or a ResizeObserver callback must never reclaim it implicitly.
  let held = false;
  const client = protocol.session?.();
  createEffect(() => {
    if (!props.onControlLost) return;
    const owns = tracked.controllers().has(props.sessionID);
    if (!connected() || client !== protocol.session?.() || (held && !owns)) props.onControlLost();
    if (!held && owns) props.onControllerReady?.();
    held = owns;
  });
  const terminalTheme = createMemo(() => preferences.themeColors(theme));

  return (
    <div class={props.class}>
      <TerminalFontStatus font={resolvedFont()} />
      <TerminalSessionRuntime
        followInput={preferences.followInput}
        session={{ id: props.sessionID, workingDir: '/' }}
        variant="panel"
        active={props.active}
        connected={connected}
        protocolClient={() => protocol.session?.()}
        viewActive={props.active}
        viewVisible={props.active}
        autoFocus={props.active}
        themeColors={terminalTheme}
        fontSize={preferences.fontSize}
        fontFamily={() => resolvedFont().family}
        agentHomePathAbs={() => '/'}
        canOpenFilePreview={() => false}
        bottomInsetPx={() => 0}
        connId={connID}
        transport={tracked.transport}
        eventSource={live.eventSource}
        registerViewport={() => undefined}
        registerSurfaceElement={() => undefined}
        registerActions={(_, actions) => { editor = actions; props.registerActions?.(actions); }}
        onRuntimeStatus={(_, status) => {
          if (status.state === 'blocking' || status.state === 'reconnecting') props.onControlLost?.();
        }}
        onInteractive={props.onSessionReady}
        onFrame={props.onFrame}
        onSessionGone={props.onSessionGone}
      />
    </div>
  );
}
