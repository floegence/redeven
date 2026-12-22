import { type Accessor, type Setter, For, Show, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import { Button, ConfirmDialog, Dialog, Input, Select, Switch } from '@floegence/floe-webapp-core/ui';
import { Plus, Refresh, Trash, Search, Package, Settings } from '@floegence/floe-webapp-core/icons';
import { useFlowerExtensions } from './context';
import { retainEqualValue } from '../presentationIdentity';
import { SettingsSection } from './primitives';
import { AgentPluginCatalogView, AgentPluginSourcesDialog } from './AgentPluginCatalog';
import { AgentPluginOfficialGallery } from './AgentPluginOfficialGallery';
import { AgentPluginCard, AgentPluginDetails, pluginComponentKeys, pluginComponentName } from './AgentPluginDetails';
import { pluginDescription } from './catalogPresentation';
import type { AgentPluginInstall, AgentPluginListing, AgentPluginOperation, AgentPluginSource } from './agentPluginTypes';

type PluginView = 'official' | 'installed' | 'discover';
const componentKeys = pluginComponentKeys;
export function AgentPluginsPanel({ listing, setListing }: { listing: Accessor<AgentPluginListing | undefined>; setListing: Setter<AgentPluginListing | undefined> }) {
  const ctx = useFlowerExtensions(); const api = ctx.plugins;
  const t = (key: string, params?: Record<string, string | number>) => ctx.i18n.t(key, params);
  const [busy, setBusy] = createSignal(''); const [error, setError] = createSignal(''); const [notice, setNotice] = createSignal('');
  const [view, setView] = createSignal<PluginView>('official');
  const [installedQuery, setInstalledQuery] = createSignal(''); const [discoveryQuery, setDiscoveryQuery] = createSignal('');
  const [selectedSource, setSelectedSource] = createSignal('');
  const query = () => view() === 'installed' ? installedQuery() : discoveryQuery();
  const setQuery = (value: string) => view() === 'installed' ? setInstalledQuery(value) : setDiscoveryQuery(value);
  const [sourcesOpen, setSourcesOpen] = createSignal(false); const [catalogRefresh, setCatalogRefresh] = createSignal(0);
  const [installing, setInstalling] = createSignal(false);
  const hasSources = () => !!listing()?.sources.length;
  const hasOfficial = () => !!listing()?.official?.length;
  const views = createMemo(() => {
    const tabs: PluginView[] = ['installed'];
    if (hasOfficial()) tabs.unshift('official');
    if (hasSources()) tabs.push('discover');
    return tabs;
  });
  const searchable = () => view() === 'discover' || (view() === 'installed' && !!listing()?.items.length);
  const [updating, setUpdating] = createSignal<AgentPluginInstall>();
  const [source, setSource] = createSignal<AgentPluginSource>({ type: 'github', repository: '', ref: '', path: '.' });
  const [operation, setOperation] = createSignal<AgentPluginOperation>(); const [selected, setSelected] = createSignal<string[]>([]);
  const preparing = () => busy() === 'prepare' || operation()?.status === 'preparing';
  const [pollFailed, setPollFailed] = createSignal(false);
  const [enable, setEnable] = createSignal(false); const [formError, setFormError] = createSignal('');
  const [deleting, setDeleting] = createSignal<AgentPluginInstall>(); const [deleteData, setDeleteData] = createSignal(false);
  const [credential, setCredential] = createSignal<{ install: AgentPluginInstall; key: string }>(); const [credentialFields, setCredentialFields] = createSignal([{ name: '', value: '' }]);
  const [detail, setDetail] = createSignal('');
  const detailItem = createMemo(() => listing()?.items.find(item => item.id === detail()));
  let disposed = false; let previewGeneration = 0; let polling: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => { disposed = true; previewGeneration++; clearTimeout(polling); });
  const canManage = () => ctx.canInteract() && ctx.canAdmin() && !busy();
  const items = createMemo(() => (listing()?.items ?? []).filter(item => (item.package.manifest.name + ' ' + (pluginDescription(item.package.manifest, item.source.type === 'builtin', t) ?? '')).toLowerCase().includes(query().toLowerCase())));
  const fail = (value: unknown) => {
    const code = value instanceof Error ? value.message : String(value);
    const known = ['configuration_changed', 'plugin_in_use', 'package_changed', 'source_already_installed', 'process_permission_required', 'connection_failed', 'source_path_denied', 'component_unavailable'];
    return known.includes(code) ? t('plugins.error.' + code) : t('plugins.failed');
  };
  async function load() { const result = await api.list(); if (!disposed) setListing(previous => retainEqualValue(previous, result)); }
  async function run(key: string, action: () => Promise<unknown>) {
    if (busy() || !ctx.canInteract()) return;
    setBusy(key); setError(''); setNotice('');
    try {
      await action();
      if (key !== 'load') { await load(); ctx.catalogChanged?.(); }
    } catch (e) { setError(fail(e)); } finally { setBusy(''); }
  }
  createEffect(on(ctx.canInteract, available => { if (available && !listing()) void run('load', load); }));
  createEffect(() => { if (listing() && !views().includes(view())) setView('installed'); });
  createEffect(on(() => ctx.selectedPlugin?.(), selection => { if (selection?.id) { setDetail(selection.id); setView('installed'); setQuery(''); } }));
  const preview = (op: AgentPluginOperation, generation = ++previewGeneration) => {
    if (disposed || generation !== previewGeneration) return;
    clearTimeout(polling);
    setPollFailed(false);
    setSource(op.source); setOperation(op); setUpdating(listing()?.items.find(item => item.id === op.install_id)); setInstalling(true);
    const previous = listing()?.items.find(item => item.id === op.install_id);
    setSelected(op.package ? componentKeys(op.package).filter(key => previous ? previous.components[key]?.enabled : true) : []);
    setEnable(previous?.enabled ?? false);
    if (op.status === 'failed' || op.status === 'expired') setFormError(t('plugins.prepareFailed'));
    if (op.status === 'preparing') polling = setTimeout(() => void readPreparation(op.id, generation), 1500);
  };
  async function readPreparation(id: string, generation: number) {
    setPollFailed(false); setFormError('');
    try { preview(await api.operation(id), generation); }
    catch (error) {
      if (disposed || generation !== previewGeneration) return;
      setPollFailed(true); setFormError(fail(error));
    }
  }
  function newInstall(next?: AgentPluginSource) { previewGeneration++; clearTimeout(polling); setUpdating(undefined); setSource(next ?? { type: 'github', repository: '', ref: '', path: '.' }); setOperation(undefined); setPollFailed(false); setFormError(''); setEnable(false); setInstalling(true); }
  async function prepare(item?: AgentPluginInstall) {
    if (!canManage()) return;
    const target = item ?? updating();
    const generation = ++previewGeneration;
    setBusy('prepare'); setFormError(''); setError('');
    if (target) { setUpdating(target); setSource(target.source); setInstalling(true); setOperation(undefined); }
    try {
      const result = await api.prepare({ request_id: crypto.randomUUID(), source: target?.source ?? source(), install_id: target?.id, revision: target?.revision ?? 0 });
      preview(result, generation);
      if (!disposed) await load();
    } catch (e) {
      if (!disposed && generation === previewGeneration) setFormError(fail(e));
    } finally { if (!disposed && generation === previewGeneration) setBusy(''); }
  }
  async function commit() {
    const op = operation(); if (!canManage() || !op?.digest || op.status !== 'ready') return;
    setBusy('commit'); setFormError('');
    try { const installed = await api.commit({ operation_id: op.id, digest: op.digest, enabled: enable(), components: selected() }); setInstalling(false); setOperation(undefined); setView('installed'); setDetail(installed.id); setNotice(installed.source.type === 'builtin' ? '' : t('plugins.installedNotice')); await load(); ctx.catalogChanged?.(); }
    catch (e) { setFormError(fail(e)); } finally { setBusy(''); }
  }
  async function installOfficial(id: string) {
    if (!canManage()) return;
    await run('official-install', async () => {
      try { await api.installOfficial({ id }); }
      catch (error) {
        // A different administrator may already have installed it. Read back once, never replay.
        if (!(error instanceof Error) || error.message !== 'source_already_installed') throw error;
      }
    });
  }
  function change(item: AgentPluginInstall, enabled: boolean, component?: string) { if (canManage()) void run(item.id, () => api.change({ id: item.id, revision: item.revision, enabled, component })); }
  async function saveCredentials(clear = false) {
    const target = credential(); if (!target || !canManage()) return;
    const fields = clear ? [] : credentialFields().filter(field => field.name || field.value);
    if (fields.some(field => !field.name.trim()) || new Set(fields.map(field => field.name.trim().toLowerCase())).size !== fields.length) { setFormError(t('invalidCredentials')); return; }
    const parsed = Object.fromEntries(fields.map(field => [field.name.trim(), field.value]));
    setBusy('credentials'); setFormError('');
    try { await api.credentials({ id: target.install.id, revision: target.install.revision, component: target.key, values: parsed }); setCredential(undefined); setCredentialFields([{ name: '', value: '' }]); await load(); ctx.catalogChanged?.(); }
    catch (e) { setFormError(fail(e)); } finally { setBusy(''); }
  }
  const field = (key: keyof AgentPluginSource, value: string) => setSource(previous => ({ ...previous, [key]: value }));
  const closeInstall = () => {
    if (busy() && busy() !== 'prepare') return;
    previewGeneration++; clearTimeout(polling);
    setBusy(''); setInstalling(false); setOperation(undefined); setPollFailed(false); setFormError('');
  };
  return <>
    <SettingsSection title={t('plugins')} filters={<>
      <Show when={views().length > 1}>
        <div class="flower-plugin-segments" role="group" aria-label={t('plugins.view')}>
          <For each={views()}>{value => <button type="button" aria-pressed={view() === value} onClick={() => setView(value)}>
            {t('plugins.' + value)}<Show when={value === 'installed' && listing()?.items.length}><span>{listing()?.items.length}</span></Show>
          </button>}</For>
        </div>
      </Show>
      <Show when={searchable()}><div class="flower-extension-search"><Input leftIcon={<Search class="h-4 w-4" aria-hidden="true" />} type="search" aria-label={t('plugins.search')} placeholder={t('plugins.search')} value={query()} onInput={event => setQuery(event.currentTarget.value)} /></div></Show>
    </>} actions={<>
      <Button size="icon" variant="ghost" icon={Refresh} aria-label={t('skillsSettings.reload')} title={t('skillsSettings.reload')} loading={busy() === 'load'} disabled={!ctx.canInteract() || !!busy()} onClick={() => void run('load', async () => { await load(); setCatalogRefresh(value => value + 1); })} />
      <Show when={ctx.canAdmin() || hasSources()}><Button size="icon" variant="ghost" icon={Settings} aria-label={t('plugins.manageSources')} title={t('plugins.manageSources')} disabled={!ctx.canInteract() || !!busy()} onClick={() => setSourcesOpen(true)} /></Show>
      <Show when={searchable() || hasOfficial() && view() === 'official'}><Button size="sm" variant={view() === 'official' ? 'outline' : 'default'} icon={Plus} disabled={!canManage()} onClick={() => newInstall()}>{t(view() === 'official' ? 'plugins.manualInstall' : 'plugins.install')}</Button></Show>
    </>}>
      <Show when={!listing() && busy() === 'load'}><div class="flower-extension-skeleton" role="status" aria-label={t('loading')}><span /><span /><span /></div></Show>
      <Show when={error()}><p role="alert" class="flower-extension-error">{error()}</p></Show>
      <Show when={notice()}><p role="status" class="flower-extension-notice">{notice()}</p></Show>
      <Show when={busy() && !installing()}><p role="status" class="sr-only">{t(busy() === 'prepare' ? 'plugins.preparing' : 'loading')}</p></Show>

      <Show when={view() === 'official' && hasOfficial()}>
        <AgentPluginOfficialGallery plugins={listing()?.official ?? []} canManage={!!canManage()} busy={busy() === 'official-install'}
          error={error()} onInstall={id => void installOfficial(id)} onOpen={setDetail}
          onUpdate={id => { const installed = listing()?.items.find(item => item.id === id); if (installed) void prepare(installed); }} />
      </Show>
      <Show when={view() === 'discover' && hasSources()}>
        <AgentPluginCatalogView sources={listing()?.sources ?? []} selectedSource={selectedSource()} onSelectSource={setSelectedSource} query={query()} refresh={catalogRefresh()} canManage={!!canManage()} onInstall={newInstall} onClear={() => setQuery('')} />
      </Show>
      <Show when={view() === 'installed'}>
        <For each={listing()?.operations ?? []}>{op => <div class="flower-plugin-recovery"><span>{t('plugins.pending')} · {op.package?.manifest.name ?? op.source.repository ?? op.source.directory}</span><Button size="sm" variant="outline" disabled={!canManage()} onClick={() => { setFormError(''); preview(op); }}>{t('plugins.resume')}</Button></div>}</For>
        <Show when={listing() && !items().length}><div class="flower-plugin-empty"><span class="flower-plugin-empty-icon"><Package class="h-6 w-6" aria-hidden="true" /></span><h3>{t(listing()?.items.length ? 'plugins.noResults' : 'plugins.emptyTitle')}</h3><Show when={listing()?.items.length} fallback={<Button size="sm" icon={Plus} disabled={!canManage()} onClick={() => newInstall()}>{t('plugins.install')}</Button>}><Button size="sm" variant="outline" onClick={() => setQuery('')}>{t('clear')}</Button></Show></div></Show>
        <div class="flower-plugin-grid"><For each={items()}>{item => <AgentPluginCard item={item} onOpen={() => setDetail(item.id)} />}</For></div>
      </Show>
    </SettingsSection>
    <AgentPluginSourcesDialog open={sourcesOpen()} onClose={() => setSourcesOpen(false)} sources={listing()?.sources ?? []} revision={listing()?.revision ?? 0} onChanged={load} />
    <Dialog open={ctx.isPresented?.('plugins') !== false && (!!detailItem() && !installing() && !credential() && !deleting())} onOpenChange={open => { if (!open && !busy()) setDetail(''); }} title={detailItem()?.package.manifest.name ?? ''} class="flower-extension-dialog flower-plugin-detail-dialog w-[min(40rem,94vw)]">
      <Show when={error()}><p role="alert" class="flower-extension-error">{error()}</p></Show><Show when={notice()}><p role="status" class="flower-extension-notice">{notice()}</p></Show>
      <Show when={detailItem()}>{item => <AgentPluginDetails item={item()} canManage={!!canManage()} busy={!!busy()} onChange={(enabled, key) => change(item(), enabled, key)} onAutoCheck={auto_check => { if (canManage()) void run(item().id, () => api.change({ id: item().id, revision: item().revision, auto_check })); }} onCheck={key => { if (canManage()) void run(key, async () => { await api.check({ id: item().id, revision: item().revision, component: key }); setNotice(t('checkSuccess')); }); }} onCredentials={key => { setCredential({ install: item(), key }); setCredentialFields([{ name: '', value: '' }]); setFormError(''); }} onUpdate={() => void prepare(item())} onRemove={() => { setDeleteData(false); setDeleting(item()); }} />}</Show>
    </Dialog>
    <Dialog open={ctx.isPresented?.('plugins') !== false && installing()} onOpenChange={value => { if (!value) closeInstall(); }} title={t(operation()?.kind === 'update' ? 'plugins.update' : 'plugins.install')} bodyDescription={t('plugins.previewHint')} class="flower-extension-dialog w-[min(42rem,94vw)]" contentClass="flower-plugin-install-content" footer={<>
      <Button variant="outline" disabled={busy() === 'commit'} onClick={closeInstall}>{t('common.actions.cancel')}</Button>
      <Show when={pollFailed() && operation()} fallback={
        <Show when={operation()?.status === 'ready'} fallback={<Button disabled={!canManage() || preparing()} loading={preparing()} onClick={() => void prepare()}>{t('plugins.preview')}</Button>}>
          <Button disabled={!canManage()} loading={busy() === 'commit'} onClick={() => void commit()}>{t(operation()?.kind === 'update' ? 'plugins.applyUpdate' : 'plugins.install')}</Button>
        </Show>
      }>{op => <Button disabled={!canManage()} onClick={() => void readPreparation(op().id, previewGeneration)}>{t('common.actions.retry')}</Button>}</Show>
    </>}>
      <Show when={formError()}><p role="alert" class="flower-extension-error">{formError()}</p></Show>
      <Show when={preparing() && !pollFailed()}><p role="status" class="mb-3 text-muted-foreground">{t('plugins.preparing')}</p></Show>
      <Show when={operation()?.package} fallback={<fieldset class="flower-extension-form" disabled={!!busy() || preparing()}>
        <Show when={source().type !== 'builtin'} fallback={<p>{t('plugins.officialDetail', { detail: source().path ?? '' })}</p>}>
        <label><span>{t('plugins.source')}</span><Select value={source().type} options={[{ value: 'github', label: 'GitHub' }, { value: 'local', label: t('plugins.local') }]} onChange={value => setSource(value === 'local' ? { type: 'local', directory: '' } : { type: 'github', repository: '', path: '.' })} /></label>
        <Show when={source().type === 'github'} fallback={<label><span>{t('plugins.directory')}</span><Input value={source().directory ?? ''} onInput={event => field('directory', event.currentTarget.value)} /></label>}>
          <label><span>{t('plugins.repository')}</span><Input placeholder="owner/repository" value={source().repository ?? ''} onInput={event => field('repository', event.currentTarget.value)} /></label><label><span>{t('plugins.ref')}</span><Input value={source().ref ?? ''} onInput={event => field('ref', event.currentTarget.value)} /></label><label><span>{t('plugins.path')}</span><Input value={source().path ?? '.'} onInput={event => field('path', event.currentTarget.value)} /></label>
        </Show>
        </Show>
      </fieldset>}>{pkg => <div class="flower-plugin-preview">
        <h3>{pkg().manifest.name} {pkg().manifest.version}</h3><p>{pluginDescription(pkg().manifest, operation()?.source.type === 'builtin', t)}</p><p class="flower-plugin-description">{operation()?.source.type === 'builtin' ? t('plugins.official') : operation()?.source.repository ?? operation()?.source.directory}</p>
        <Show when={operation()?.previous}>{previous => <p>{t('plugins.versionChange', { before: previous().manifest.version ?? '—', after: pkg().manifest.version ?? '—' })}</p>}</Show>
        <For each={componentKeys(pkg())}>{key => <div class="flower-plugin-component"><label class="flower-plugin-component-title"><input type="checkbox" aria-label={key} checked={selected().includes(key)} disabled={!canManage()} onChange={event => setSelected(current => event.currentTarget.checked ? [...current, key] : current.filter(value => value !== key))} /><span>{pluginComponentName(key)}</span><small>{t(key.startsWith('skill:') ? 'skills' : 'mcp')}</small></label><Show when={key.startsWith('mcp:')} fallback={<p>{pkg().skills.find(skill => skill.key === key)?.description}</p>}><code>{pkg().mcp[key.slice(4)]?.url ?? [pkg().mcp[key.slice(4)]?.command, ...(pkg().mcp[key.slice(4)]?.args ?? [])].join(' ')}</code><details class="flower-plugin-disclosure"><summary>{t('plugins.connectionDetails')}</summary><pre>{JSON.stringify(pkg().mcp[key.slice(4)], null, 2)}</pre></details><Show when={operation()?.previous && JSON.stringify(operation()?.previous?.mcp[key.slice(4)]) !== JSON.stringify(pkg().mcp[key.slice(4)])}><p class="flower-extension-notice">{t('plugins.connectionChanged')}</p></Show></Show></div>}</For>
        <Show when={operation()?.previous}>{previous => <For each={componentKeys(previous()).filter(key => !componentKeys(pkg()).includes(key))}>{key => <p>{t('plugins.removed', { name: key })}</p>}</For>}</Show>
        <Show when={pkg().diagnostics.length}><p>{t('plugins.partial')}</p><For each={pkg().diagnostics}>{entry => <code>{entry.component}: {entry.code} {entry.detail}</code>}</For></Show>
        <label class="flower-plugin-component-title"><Switch checked={enable()} disabled={!canManage()} onChange={setEnable} /><span>{t('plugins.enableAfterInstall')}</span></label><Show when={Object.keys(pkg().mcp).length}><p class="flower-plugin-description">{t('plugins.executionHint')}</p></Show>
      </div>}</Show>
    </Dialog>
    <Dialog open={ctx.isPresented?.('plugins') !== false && (!!credential())} onOpenChange={open => { if (!open && !busy()) { setCredential(undefined); setCredentialFields([{ name: '', value: '' }]); } }} title={t('plugins.credentials')} bodyDescription={t('plugins.credentialHint')} class="flower-extension-dialog w-[min(36rem,94vw)]" footer={<><Button variant="ghost" disabled={!canManage()} onClick={() => void saveCredentials(true)}>{t('plugins.clearCredentials')}</Button><Button loading={busy() === 'credentials'} disabled={!canManage() || !credentialFields().some(field => field.name.trim())} onClick={() => void saveCredentials()}>{t('plugins.replaceCredentials')}</Button></>}>
      <Show when={formError()}><p role="alert" class="flower-extension-error">{formError()}</p></Show>
      <div class="flower-plugin-credentials"><For each={credentialFields()}>{(field, index) => <div class="flower-plugin-credential-row"><label><span>{t('plugins.credentialName')}</span><Input value={field.name} onInput={event => { field.name = event.currentTarget.value; setCredentialFields(current => [...current]); }} autocomplete="off" spellcheck={false} /></label><label><span>{t('plugins.credentialValue')}</span><Input type="password" value={field.value} onInput={event => { field.value = event.currentTarget.value; setCredentialFields(current => [...current]); }} autocomplete="new-password" /></label><Button size="icon" variant="ghost" icon={Trash} aria-label={t('plugins.removeCredential') + ' ' + (index() + 1)} disabled={!canManage()} onClick={() => setCredentialFields(current => current.filter(entry => entry !== field))} /></div>}</For><Button size="sm" variant="ghost" icon={Plus} disabled={!canManage() || credentialFields().length >= 64} onClick={() => setCredentialFields(current => [...current, { name: '', value: '' }])}>{t('plugins.addCredential')}</Button></div>
    </Dialog>
    <ConfirmDialog open={ctx.isPresented?.('plugins') !== false && (!!deleting())} onOpenChange={open => { if (!open && !busy()) setDeleting(undefined); }} title={t('plugins.uninstall')} confirmText={t('plugins.uninstall')} cancelText={t('common.actions.cancel')} loading={!!busy()} variant="destructive" onConfirm={() => { const item = deleting(); if (item && canManage()) void run('remove', async () => { await api.remove({ id: item.id, revision: item.revision, delete_data: deleteData() }); setDeleting(undefined); }); }}><p>{t('plugins.uninstallHint', { name: deleting()?.package.manifest.name ?? '' })}</p><label class="flower-plugin-component-title"><input type="checkbox" checked={deleteData()} onChange={event => setDeleteData(event.currentTarget.checked)} /><span>{t('plugins.deleteData')}</span></label><Show when={error()}><p role="alert" class="flower-extension-error">{error()}</p></Show></ConfirmDialog>
  </>;
}
