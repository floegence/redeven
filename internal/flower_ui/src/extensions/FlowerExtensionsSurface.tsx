import { For, Show, createEffect, createMemo, createSignal, createUniqueId, on, type JSX } from 'solid-js';
import { Button, Tabs } from '@floegence/floe-webapp-core/ui';
import { ChevronLeft, Package, Wand, Workflow } from '@floegence/floe-webapp-core/icons';
import { FlowerExtensionsContext, type ExtensionI18n } from './context';
import { SkillsSection } from './SkillsSection';
import { AgentPluginsPanel } from './AgentPluginsPanel';
import { MCPPanel } from './MCPPanel';
import type { FlowerExtensionsAdapter } from './types';
import { useSettingsSearchTarget } from '../../../settings_ui/src/settingsSearch';
import type { AgentPluginListing } from './agentPluginTypes';
import './extensions.css';

const sections = ['plugins', 'skills', 'mcp'] as const;
type Section = typeof sections[number];

export function FlowerExtensionsSurface(props: { initialSection?: Section; presentation?: 'standalone' | 'embedded' | 'dialog'; active?: boolean; adapter: FlowerExtensionsAdapter; i18n: ExtensionI18n; onBack?: () => void; headerTrailingActions?: JSX.Element }) {
  const [tab, select] = createSignal<Section>(props.initialSection ?? sections[0]);
  const [listing, setListing] = createSignal<AgentPluginListing>();
  const cliAgentsID = createMemo(() => listing()?.items.find(item => item.source.type === 'builtin' && item.package.manifest.name === 'cli-agents')?.id);
  const [selectedPlugin, setSelectedPlugin] = createSignal({ id: '' });
  const [catalogRevision, setCatalogRevision] = createSignal(0);
  const id = createUniqueId();
  // IMPORTANT: Tabs may read items from event handlers. Allocate reactive icon
  // nodes under this component owner, never inside an event-time prop getter.
  const tabs = createMemo(() => sections.map(value => ({ id: value, label: props.i18n.t(value), domId: `${id}-${value}-tab`, panelId: `${id}-${value}-panel`,
    icon: value === 'skills' ? <Wand class="size-4" aria-hidden="true" /> : value === 'mcp' ? <Workflow class="size-4" aria-hidden="true" /> : <Package class="size-4" aria-hidden="true" /> })));
  for (const field of sections) {
    useSettingsSearchTarget('extensions', field, () => {
      if (!props.active || props.presentation !== 'embedded') return;
      select(field);
      return document.getElementById(`${id}-${field}-tab`);
    });
  }
  createEffect(on(() => props.initialSection, section => { if (section) select(section); }, { defer: true }));
  return <FlowerExtensionsContext.Provider value={{ ...props.adapter, isPresented: section => props.active !== false && tab() === section, openPlugin: id => { setSelectedPlugin({ id }); select('plugins'); }, selectedPlugin, catalogRevision, catalogChanged: () => setCatalogRevision(value => value + 1), i18n: { t: (key, params) => props.i18n.t(key, params), tn: (key, count) => props.i18n.tn(key, count), dateTime: timestamp => props.i18n.dateTime(timestamp) } }}>
    {/* IMPORTANT: An embedded category delegates its title, close action, outer
        spacing and scrolling to Settings. Back only belongs to real navigation. */}
    <div class="flower-extensions" data-presentation={props.presentation ?? 'standalone'} data-testid="flower-extensions">
      <Show when={!props.presentation || props.presentation === 'standalone'}>
      <header class="flower-extensions-header">
        <Show when={props.onBack}><Button size="icon" variant="ghost" icon={ChevronLeft} aria-label={props.i18n.t('back')} title={props.i18n.t('back')} onClick={props.onBack} /></Show>
        <h1>{props.i18n.t('title')}</h1>
        <Show when={props.headerTrailingActions}><div class="flower-extensions-header-actions">{props.headerTrailingActions}</div></Show>
      </header>
      </Show>
      <div class="flower-extensions-navigation">
        <Tabs class="flower-extensions-tabs" ariaLabel={props.i18n.t('title')} size="md"
          items={tabs()}
          activeId={tab()} onChange={value => { if (value === 'skills' || value === 'mcp' || value === 'plugins') select(value); }}
          slotClassNames={{ indicator: 'flower-extensions-tab-indicator' }}
          features={{ indicator: { mode: 'pill' }, scrollButtons: 'never' }} />
        <Show when={props.presentation === 'embedded' && props.headerTrailingActions}><div class="flower-extensions-header-actions">{props.headerTrailingActions}</div></Show>
      </div>
      <div class="flower-extensions-content">
        <For each={sections}>{section => {
          // Mount on first visit, then retain drafts and filters across tab changes.
          const visited = createMemo<boolean>(previous => previous || tab() === section, false);
          return <div role="tabpanel" id={id + '-' + section + '-panel'} aria-labelledby={id + '-' + section + '-tab'} hidden={tab() !== section} inert={tab() !== section}>
            <Show when={visited()}>
              {section === 'plugins' ? <AgentPluginsPanel listing={listing} setListing={setListing} />
                : section === 'skills' ? <SkillsSection cliAgentsID={cliAgentsID()} /> : <MCPPanel />}
            </Show>
          </div>;
        }}</For>
      </div>
    </div>
  </FlowerExtensionsContext.Provider>;
}
