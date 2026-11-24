import type { FlowerPageContextRegistrar } from '../flower/flowerPageContext';
import { Show } from 'solid-js';
import { AlertTriangle, RefreshIcon } from '@floegence/floe-webapp-core/icons';
import { Button } from '@floegence/floe-webapp-core/ui';

import { useEnvContext } from './EnvContext';
import { ActivityPageLoading } from '../primitives/ActivityPageLoading';
import { useI18n } from '../i18n';
import { useTerminalSessionCatalog } from '../services/terminalSessionCatalog';
import { createWorkbenchTerminalSession, getWorkbenchLayoutSnapshot } from '../services/workbenchLayoutApi';
import { terminalViewDestination } from '../widgets/terminalWidgetViews';
import { canLaunchProcess } from '../utils/permission';
import { TerminalPanel, type TerminalPanelProps } from '../widgets/TerminalPanel';

const resolveViewSessionCreator: NonNullable<TerminalPanelProps['resolveViewSessionCreator']> = async view => {
  if (view.home === 'activity') return;
  const snapshot = await getWorkbenchLayoutSnapshot();
  const widgets = snapshot.widgets.filter(widget => widget.widget_type === 'redeven.terminal').map(widget => {
    const placement = snapshot.widget_states.find(state => state.widget_id === widget.widget_id)?.state;
    return { id: widget.widget_id, sessionIds: placement?.kind === 'terminal' ? placement.session_ids : [] };
  });
  const owner = terminalViewDestination(view, widgets);
  if (!owner) return;
  return async (name, workingDir, groupId, useGroupLauncher) => {
    const result = await createWorkbenchTerminalSession(owner, {
      name, working_dir: workingDir, group_id: groupId, use_group_launcher: useGroupLauncher,
    });
    return result.session.id;
  };
};

export function EnvTerminalPage(props: {
  registerPageContext?: FlowerPageContextRegistrar;
} = {}) {
  const env = useEnvContext();
  const i18n = useI18n();
  const terminalCatalog = useTerminalSessionCatalog();
  const permissionDenied = () => (
    terminalCatalog?.permissionDenied?.()
    || (env.env.state === 'ready' && !canLaunchProcess(env.env()?.permissions))
  );
  const catalogReady = () => !terminalCatalog || terminalCatalog.hydrated() || permissionDenied();
  const catalogError = () => terminalCatalog?.error?.() ?? null;

  return (
    <div class="h-full min-h-0 overflow-hidden relative">
      <Show
        when={catalogReady()}
        fallback={
          <div class="h-full min-h-0" data-terminal-catalog-gate="pending">
            <Show
              when={catalogError()}
              fallback={<ActivityPageLoading />}
            >
              {(error) => (
                <div
                  class="absolute inset-0 flex items-center justify-center p-8"
                  role="alert"
                  data-testid="terminal-catalog-error-state"
                >
                  <div class="max-w-md text-center flex flex-col items-center gap-3">
                    <AlertTriangle class="h-5 w-5 text-error" aria-hidden="true" />
                    <div class="text-[length:var(--floe-type-body)] font-medium text-foreground">{i18n.t('terminal.sessions')}</div>
                    <div class="text-xs text-muted-foreground break-words">{error()}</div>
                    <Button
                      size="sm"
                      variant="outline"
                      icon={RefreshIcon}
                      loading={terminalCatalog?.loading?.() ?? false}
                      onClick={() => void terminalCatalog?.refresh().catch(() => undefined)}
                    >
                      {i18n.t('terminal.refresh')}
                    </Button>
                  </div>
                </div>
              )}
            </Show>
          </div>
        }
      >
        <TerminalPanel registerPageContext={props.registerPageContext}
          variant="panel"
          resolveViewSessionCreator={resolveViewSessionCreator}
          mobileSessionsOpen={env.terminalSessionsOpen?.()}
          onMobileSessionsOpenChange={env.setTerminalSessionsOpen}
          mobileSessionsTrigger={env.terminalSessionsTrigger}
          openSessionRequest={env.openTerminalInDirectoryRequest()}
          onOpenSessionRequestHandled={env.consumeOpenTerminalInDirectoryRequest}
        />
      </Show>
    </div>
  );
}
