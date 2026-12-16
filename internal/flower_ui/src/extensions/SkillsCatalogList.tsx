import { Folder, Refresh, Trash } from '@floegence/floe-webapp-core/icons';
import { createMemo, Show } from 'solid-js';
import { Button, Switch } from '@floegence/floe-webapp-core/ui';
import { SettingsPill, SettingsList, SettingRow, RowMenu } from './primitives';
import { useFlowerExtensions, type ExtensionI18n as I18nHelpers } from './context';
import type { SkillCatalogEntry, SkillSourceItem } from './types';
import { ExtensionIcon } from './ExtensionIcon';

export function skillScope(scope: string): string {
  const value = String(scope ?? '').trim().toLowerCase();
  return value === 'system' ? 'system_bundle' : value;
}

function skillScopeLabel(scope: string, i18n: I18nHelpers): string {
  const value = skillScope(scope);
  if (value === 'agent_plugin') return i18n.t('plugins');
  if (value === 'user') return i18n.t('skillsSettings.scopeUserRedeven');
  if (value === 'user_agents') return i18n.t('skillsSettings.scopeUserAgents');
  return skillSourceLabel(value, i18n);
}

function skillSourceLabel(sourceType: string, i18n: I18nHelpers): string {
  const value = String(sourceType ?? '').trim().toLowerCase();
  if (value === 'github_import') return i18n.t('skillsSettings.source.githubImport');
  if (value === 'local_manual') return i18n.t('skillsSettings.source.localManual');
  if (value === 'system_bundle') return i18n.t('skillsSettings.source.systemBundle');
  return value || i18n.t('skillsSettings.unknown');
}

const builtins = new Map<string, 'apps' | 'automation' | 'environment' | 'tessiven'>([
  ['redeven-app-authoring', 'apps'],
  ['redeven-automation-authoring', 'automation'],
  ['redeven-environment', 'environment'],
  ['redeven-tessiven', 'tessiven'],
]);

export function skillPresentation(item: SkillCatalogEntry, i18n: I18nHelpers, cliAgentsID?: string) {
  const scope = skillScope(item.scope);
  const icon = scope === 'system_bundle' ? builtins.get(item.name) : undefined;
  if (icon) return { icon, title: i18n.t('skillsSettings.' + icon), summary: i18n.t('skillsSettings.' + icon + 'Summary') };
  const title = item.plugin_id ? item.name.split('/').at(-1) || item.name : item.name;
  if (scope === 'agent_plugin' && cliAgentsID && item.plugin_id === cliAgentsID && title === 'cli-agents') {
    return { title, summary: i18n.t('plugins.cliAgentsSkill'), icon: 'cli' as const };
  }
  return { title, summary: item.description || i18n.t('skillsSettings.noDescription') };
}

export function SkillsCatalogList(props: {
  cliAgentsID?: string;
  skills: SkillCatalogEntry[];
  sources: Record<string, SkillSourceItem>;
  loading: boolean;
  canInteract: boolean;
  canAdmin: boolean;
  toggleSaving: Record<string, boolean>;
  reinstalling: Record<string, boolean>;
  onToggle: (entry: SkillCatalogEntry, enabled: boolean) => void;
  onBrowse: (entry: SkillCatalogEntry) => void;
  onReinstall: (entry: SkillCatalogEntry) => void;
  onDelete: (entry: SkillCatalogEntry) => void;
}) {
  const ctx = useFlowerExtensions();
  const i18n = ctx.i18n;

  return (
    <>
      <SettingsList items={props.skills} groupBy={item => skillScope(item.scope)} groupLabel={scope => skillScopeLabel(scope, i18n)}>{item => {
        const display = createMemo(() => skillPresentation(item, i18n, props.cliAgentsID));
        const source = () => props.sources[String(item.path ?? '').trim()];
        return (
          <SettingRow title={display().title} description={display().summary} fullDescription={item.description || display().summary}
            icon={<ExtensionIcon identity={'skill:' + item.id} name={display().title} icons={item.icons} glyph={display().icon} />}
            metadata={<div class="flower-extension-statuses" data-managed={!!item.plugin_id}>
              <Show when={item.effective}><SettingsPill tone="success">{i18n.t('skillsSettings.status.effective')}</SettingsPill></Show>
              <Show when={!item.enabled}><SettingsPill>{i18n.t('skillsSettings.status.disabled')}</SettingsPill></Show>
              <Show when={item.dependency_state === 'degraded'}><SettingsPill tone="warning">{i18n.t('skillsSettings.status.dependencyDegraded')}</SettingsPill></Show>
              <Show when={item.shadowed_by}><SettingsPill tone="warning">{i18n.t('skillsSettings.status.shadowed')}</SettingsPill></Show>
            </div>}
            control={<Show when={!item.plugin_id} fallback={<Button size="sm" variant="outline" onClick={() => ctx.openPlugin?.(item.plugin_id!)}>{i18n.t('plugins.manage')}</Button>}><>
              <Button size="icon" variant="ghost" icon={Folder} aria-label={`${i18n.t('skillsSettings.browse')}: ${display().title}`} title={i18n.t('skillsSettings.browse')} onClick={() => props.onBrowse(item)} disabled={!props.canInteract} />
              <RowMenu name={item.name} busy={!!props.reinstalling[item.path] || !!props.toggleSaving[item.path]} items={[
                ...(source()?.source_type === 'github_import' ? [{ id: 'reinstall', label: i18n.t('skillsSettings.reinstall'), icon: () => <Refresh class="h-4 w-4" />, disabled: !props.canInteract || !props.canAdmin || !!props.reinstalling[item.path] }] : []),
                ...(item.scope === 'user' || item.scope === 'user_agents' ? [{ id: 'delete', label: i18n.t('common.actions.delete'), tone: 'danger' as const, icon: () => <Trash class="h-4 w-4" />, disabled: !props.canInteract || !props.canAdmin || !!props.toggleSaving[item.path] || !!props.reinstalling[item.path] }] : []),
              ]} onSelect={id => { if (id === 'reinstall') props.onReinstall(item); else if (id === 'delete') props.onDelete(item); }} />
              <Switch checked={!!item.enabled} onChange={(value) => props.onToggle(item, value)}
                disabled={!props.canInteract || !props.canAdmin || !!props.toggleSaving[item.path]}
                aria-label={`${display().title}: ${i18n.t('skillsSettings.enabled')}`} />
            </></Show>}>
            <dl class="flower-extension-facts">
              <Show when={display().title !== item.name}><dt>{i18n.t('skillsSettings.nameLabel')}</dt><dd><code>{item.name}</code></dd></Show>
              <Show when={source()}>{origin => <>
                <dt>{i18n.t('plugins.origin')}</dt>
                <dd>{skillSourceLabel(origin().source_type, i18n)}<Show when={origin().source_id}><code>{origin().source_id}</code></Show></dd>
              </>}</Show>
              <Show when={item.plugin_name}><dt>{i18n.t('plugins')}</dt><dd>{item.plugin_name}</dd></Show>
              <Show when={item.path}><dt>{i18n.t('skillsSettings.pathsLabel')}</dt><dd><code>{item.path}</code></dd></Show>
            </dl>
            <Show when={item.shadowed_by}><p class="mt-2 break-all text-xs text-warning">{i18n.t('skillsSettings.shadowedBy', { path: item.shadowed_by ?? '' })}</p></Show>
          </SettingRow>
        );
      }}</SettingsList>
      <Show when={props.skills.length === 0}><Show when={props.loading} fallback={<p role="status" class="px-6 py-12 text-center text-[length:var(--floe-type-body)] text-muted-foreground">{i18n.t('skillsSettings.noSkillsForFilters')}</p>}><div class="flower-extension-skeleton" role="status" aria-label={i18n.t('skillsSettings.loadingCatalog')}><span /><span /><span /></div></Show></Show>
    </>
  );
}
