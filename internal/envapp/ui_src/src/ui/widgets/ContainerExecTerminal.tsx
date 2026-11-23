import { createEffect, createMemo, onCleanup } from 'solid-js';
import { useResolvedFloeConfig, useTheme } from '@floegence/floe-webapp-core';
import { useProtocol } from '@floegence/floe-webapp-protocol';
import { getThemeColors } from '@floegence/floeterm-terminal-web';

import type { TerminalSessionInfo } from '../protocol/redeven_v1/sdk/terminal';
import { useRedevenRpc } from '../protocol/redeven_v1';
import { createRedevenTerminalLiveBundle, createTerminalConnId } from '../services/terminalTransport';
import { ensureTerminalPreferencesInitialized, resolveTerminalUserTheme, useTerminalPreferences } from '../services/terminalPreferences';
import { createResolvedTerminalFont } from '../services/terminalFonts';
import { trackTerminalSettingsControllers, useTerminalSettingsAttachments } from '../services/terminalSettingsTargets';
import { TerminalFontStatus } from './TerminalFontStatus';
import { TerminalSessionRuntime } from './TerminalSessionRuntime';
import { resolveSystemTerminalThemeColors } from '../services/systemTerminalTheme';

export type ContainerExecTerminalProps = Readonly<{
  sessionID: string;
  name: string;
  active: () => boolean;
  onSessionReady?: (sessionID: string) => void;
  onSessionGone?: (sessionID: string) => void;
}>;

export function ContainerExecTerminal(props: ContainerExecTerminalProps) {
  const protocol = useProtocol();
  const rpc = useRedevenRpc();
  const theme = useTheme();
  const floe = useResolvedFloeConfig();
  const connID = createTerminalConnId();
  const live = createRedevenTerminalLiveBundle(rpc, () => protocol.session?.(), connID, () => terminalTheme());
  const tracked = trackTerminalSettingsControllers(live);
  const attachments = useTerminalSettingsAttachments();
  const unregister = attachments?.register({ widgetID: null, sessions: () => [{ id: props.sessionID, name: props.name }], controllers: tracked.controllers, ready: () => connected(), transport: tracked.transport });
  ensureTerminalPreferencesInitialized(floe.persist);
  const preferences = useTerminalPreferences();
  const resolvedFont = createResolvedTerminalFont(preferences.fontFamilyId);
  const createdAt = Date.now();

  createEffect(() => {
    live.transport.syncConnectionEpoch(protocol.session?.() ?? null);
  });

  onCleanup(() => { unregister?.(); tracked.transport.dispose(); });

  const connected = () => protocol.status() === 'connected' && Boolean(protocol.session?.());
  const session = createMemo<TerminalSessionInfo>(() => ({
    id: props.sessionID,
    name: props.name,
    workingDir: '/',
    createdAtMs: createdAt,
    lastActiveAtMs: createdAt,
    isActive: true,
    groupId: '',
  }));
  const terminalTheme = createMemo(() => {
    const custom = preferences.customTheme(preferences.userTheme());
    if (custom) return custom.colors;
    const selected = resolveTerminalUserTheme(preferences.userTheme());
    return selected === 'system' ? resolveSystemTerminalThemeColors(getThemeColors(theme.resolvedTheme()), theme.shellPresetForMode(theme.resolvedTheme())?.tokens?.[theme.resolvedTheme()]) : getThemeColors(selected);
  });

  return (
    <div class="container-exec-terminal-surface">
      <TerminalFontStatus font={resolvedFont()} />
      <TerminalSessionRuntime
        followInput={preferences.followInput}
        session={session()}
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
        registerActions={() => undefined}
        onInteractive={props.onSessionReady}
        onSessionGone={props.onSessionGone}
      />
    </div>
  );
}
