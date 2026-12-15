import { HostedSettingsPanel, useSettingsPanelHost } from '../../../internal/settings_ui/src/SettingsPanelHost';
import { FlowerContextDialog as Dialog } from '../../../internal/flower_ui/src/FlowerContextDialog';
import { Show, createMemo, createUniqueId, type JSX } from 'solid-js';
import { Button, Tabs, TabPanel, createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import type { DesktopI18n } from '../shared/i18n';
import { X } from '@floegence/floe-webapp-core/icons';
import { DesktopTargetFeedback } from './DesktopTargetFeedback';
import { environmentSettingsLabel } from './environmentAccessPresentation';
import type { DesktopEnvironmentEntry } from '../shared/desktopLauncherIPC';
import { environmentHasAccessSettings, type EnvironmentSettingsTab } from './environmentSettingsSession';

/** Product panel layout: only the body scrolls, including when its tab is retained. */
export function EnvironmentSettingsPanel(props: { children: JSX.Element; footer?: JSX.Element; onKeyDown?: JSX.EventHandler<HTMLDivElement, KeyboardEvent> }) {
  return <div class="environment-settings-panel" onKeyDown={props.onKeyDown}>
    <div class="environment-settings-scroll">{props.children}</div>
    <Show when={props.footer}><div class="environment-settings-actions">{props.footer}</div></Show>
  </div>;
}

/** Floe retains exiting settings content; product CSS only animates its layout. */
export function EnvironmentSettingsReveal(props: { open: boolean; children: JSX.Element }) {
  const presence = createFloatingPresence({ open: () => props.open, exitDurationMs: 180 });
  return <Show when={presence.mounted()}>
    <div data-settings-reveal data-state={presence.state()} inert={!props.open} aria-hidden={!props.open || undefined}>
      <div class="environment-settings-reveal-content">{props.children}</div>
    </div>
  </Show>;
}

export function EnvironmentSettingsDialog(props: {
  open: boolean;
  unavailable?: boolean;
  connectionWarning?: string;
  canRevalidate?: boolean;
  onRevalidate?: () => void;
  environment: DesktopEnvironmentEntry | null;
  tab: EnvironmentSettingsTab;
  i18n: DesktopI18n;
  onClose: () => void;
  onTabChange: (tab: EnvironmentSettingsTab) => void;
  onPresenceChange?: (present: boolean) => void;
  connection: JSX.Element;
  access: JSX.Element;
}) {
  const settingsHost = useSettingsPanelHost();
  let heading: HTMLHeadingElement | undefined;
  const feedback = () => <DesktopTargetFeedback i18n={props.i18n} unavailable={props.unavailable} warning={props.tab === 'connection' ? props.connectionWarning : undefined} disabled={!props.canRevalidate}
    onRevalidate={props.unavailable ? props.onRevalidate : undefined} restoreFocus={() => heading} />;
  const relationID = createUniqueId();
  const tabID = (tab: EnvironmentSettingsTab) => `${relationID}-tab-${tab}`;
  const panelID = (tab: EnvironmentSettingsTab) => `${relationID}-panel-${tab}`;
  const isOpen = createMemo(() => props.open);
  const presentation = createMemo<DesktopEnvironmentEntry | null>(previous => props.environment ?? previous, null);
  const hasConnection = () => presentation()?.registration_ref?.kind !== 'local_environment' || (presentation()?.access_routes?.length ?? 0) > 1 || presentation()?.default_access_route_missing;
  const hasAccess = () => !!presentation() && environmentHasAccessSettings(presentation()!);
  const hasTabs = () => hasConnection() && hasAccess();
  const resourceLabel = () => {
    const entry = presentation();
    return entry ? environmentSettingsLabel(entry, props.i18n) : '';
  };
  const dialogTitle = createMemo(() => {
    const title = props.i18n.t('settings.settingsWindowTitle');
    const label = resourceLabel().trim();
    return label ? `${title} · ${label}` : title;
  });
  return <HostedSettingsPanel target={{ section: 'connection', resource: props.environment?.id }} open={props.open} onClose={props.onClose}
    fallback={body => (<Dialog open={isOpen()} onOpenChange={open => { if (!open) props.onClose(); }}
    onPresenceChange={props.onPresenceChange}
    title={dialogTitle()}
    header={<header class="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2">
      <h2 ref={heading} tabindex="-1" class="min-w-0 flex-1 truncate font-semibold">{dialogTitle()}</h2>{feedback()}
      <Button size="icon" variant="ghost" aria-label={props.i18n.t('common.close')} icon={X} onClick={props.onClose} />
    </header>}
    closeLabel={props.i18n.t('common.close')} escapeKeyPhase="bubble"
    class={`redeven-environment-settings-dialog${hasTabs() ? ' environment-settings-with-tabs' : ''}`} contentClass="environment-settings-content">
{body}</Dialog>)}><div class="redeven-environment-settings-content environment-settings-content h-full flex min-h-0 flex-col" classList={{ 'environment-settings-with-tabs': hasTabs() }}>
    {/* IMPORTANT: The enclosing dialog owns the settings title. A hosted
        resource needs only its environment name, never a repeated category. */}
    <Show when={settingsHost}><div class="flex shrink-0 items-center gap-2 pr-4"><h2 ref={heading} tabindex="-1" class="environment-settings-resource-title min-w-0 flex-1 truncate">{resourceLabel()}</h2>{feedback()}</div></Show>
    <Show when={hasTabs()}>
      <Tabs items={[
        { id: 'connection', domId: tabID('connection'), panelId: panelID('connection'), label: props.i18n.t('settings.connectionTab') },
        { id: 'access', domId: tabID('access'), panelId: panelID('access'), label: props.i18n.t('settings.accessTab') },
      ]} activeId={props.tab} onChange={id => props.onTabChange(id as EnvironmentSettingsTab)}
        features={{ indicator: { mode: 'pill' } }}
        slotClassNames={{ scrollContainer: 'environment-settings-tabs-scroll', tab: 'environment-settings-tab-trigger', indicator: 'environment-settings-indicator' }}
        ariaLabel={props.i18n.t('settings.settingsWindowTitle')} class="environment-settings-tabs" />
    </Show>
    <TabPanel id={panelID('connection')} labelledBy={hasTabs() ? tabID('connection') : undefined} active={hasConnection() && props.tab === 'connection'} keepMounted class="environment-settings-tab">
      {props.connection}
    </TabPanel>
    <TabPanel id={panelID('access')} labelledBy={hasTabs() ? tabID('access') : undefined} active={hasAccess() && props.tab === 'access'} keepMounted class="environment-settings-tab">
      {props.access}
    </TabPanel>
  </div></HostedSettingsPanel>;
}
