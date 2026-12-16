import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import { Button, ConfirmDialog, Dialog, Input, Select, Switch } from '@floegence/floe-webapp-core/ui';
import { Package, Pencil, Plus, Refresh, Search, Trash, Workflow } from '@floegence/floe-webapp-core/icons';
import { useFlowerExtensions } from './context';
import { retainEqualValue } from '../presentationIdentity';
import { SettingsPill, SettingsSection, SettingsList, SettingRow, RowMenu } from './primitives';
import { ExtensionIcon } from './ExtensionIcon';
import type { MCPCatalog, MCPServer, MCPServerInput, MCPOAuthStatus } from './types';

type Draft = { sandbox: boolean; workspace: 'managed' | 'directory'; directory: string; auth: 'headers' | 'oauth'; clientID: string; signIn: boolean; id: string; revision: number; name: string; transport: 'http' | 'stdio'; url: string; command: string; arguments: string; credentials: string };
const freshDraft = (): Draft => ({ sandbox: false, workspace: 'managed', directory: '', auth: 'headers', clientID: '', signIn: false, id: '', revision: 0, name: '', transport: 'http', url: '', command: '', arguments: '', credentials: '' });

export function MCPPanel() {
  const ctx = useFlowerExtensions(); const t = (key: string, params?: Record<string, string | number>) => ctx.i18n.t(key, params);
  const [catalog, setCatalog] = createSignal<MCPCatalog>();
  let catalogRevision = ctx.catalogRevision?.() ?? 0;
  const [error, setError] = createSignal(''); const [busy, setBusy] = createSignal('');
  const [query, setQuery] = createSignal(''); const [enabledOnly, setEnabledOnly] = createSignal(false);
  const [editing, setEditing] = createSignal<MCPServer | null | undefined>();
  const [draft, setDraft] = createSignal<Draft>(freshDraft()); const [formError, setFormError] = createSignal('');
  const [advanced, setAdvanced] = createSignal(false);
  const [deleting, setDeleting] = createSignal<MCPServer>(); const [deleteError, setDeleteError] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const authScope = crypto.randomUUID();
  const [authorization, setAuthorization] = createSignal<{ id: string; connection: MCPServerInput; clientID: string }>();
  const [authError, setAuthError] = createSignal(false);
  let authTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  onCleanup(() => { disposed = true; clearTimeout(authTimer); const current = authorization(); if (current) void ctx.oauthMCP?.('cancel', { scope_id: authScope, attempt_id: current.id }).catch(() => {}); });
  async function authorizationResult(result: MCPOAuthStatus) {
    if (disposed || authorization()?.id !== result.id) return;
    if (result.state === 'preparing' || result.state === 'waiting') { authTimer = setTimeout(() => { void checkAuthorization(); }, 750); return; }
    setAuthorization(undefined); setBusy(''); setAuthError(false);
    if (result.state === 'completed') { setEditing(undefined); setDraft(freshDraft()); setNotice(t('oauthConnected')); await reload(); }
    else if (result.state === 'failed') setFormError(t('oauthFailed'));
  }
  async function checkAuthorization(replayStart = false) {
    const current = authorization(); if (!current || !ctx.oauthMCP) return;
    clearTimeout(authTimer); setAuthError(false);
    try { await authorizationResult(await ctx.oauthMCP(replayStart ? 'start' : 'status', { scope_id: authScope, attempt_id: current.id, ...(replayStart ? { connection: current.connection, client_id: current.clientID || undefined } : {}) })); }
    catch { if (!disposed && authorization()?.id === current.id) setAuthError(true); }
  }
  async function cancelAuthorization() {
    const current = authorization(); if (!current || !ctx.oauthMCP) return;
    clearTimeout(authTimer);
    try { await authorizationResult(await ctx.oauthMCP('cancel', { scope_id: authScope, attempt_id: current.id })); }
    catch { if (!disposed && authorization()?.id === current.id) setAuthError(true); }
  }
  const canManage = () => ctx.canInteract() && ctx.canAdmin() && !busy();
  const filtered = createMemo(() => {
    const term = query().trim().toLowerCase();
    return (catalog()?.servers ?? []).filter(server => (!enabledOnly() || server.enabled) && (!term
      || [server.name, server.id, server.url, server.command].some(text => text?.toLowerCase().includes(term))
      || server.tools.some(tool => tool.name.toLowerCase().includes(term))));
  });
  const failure = (error: unknown) => { const message = error instanceof Error ? error.message : String(error); return message.includes('MCP_WORKSPACE_UNAVAILABLE') ? t('workspaceUnavailable') : message; };
  async function reload() {
    if (!ctx.canInteract() || busy()) return;
    setBusy('load'); setError('');
    try { const next = await ctx.listMCP(); setCatalog(previous => retainEqualValue(previous, next)); } catch (error) { setError(failure(error)); } finally { setBusy(''); }
  }
  createEffect(on(ctx.canInteract, available => { if (available && !catalog()) void reload(); }));
  createEffect(on(() => [ctx.catalogRevision?.() ?? 0, busy(), ctx.canInteract()] as const, ([revision, loading, available]) => {
    if (available && !loading && revision !== catalogRevision) { catalogRevision = revision; void reload(); }
  }));
  async function mutate(server: MCPServer, action: 'check' | 'toggle', enabled = server.enabled) {
    if (!canManage()) return;
    setBusy(server.id); setError(''); setNotice('');
    try {
      setCatalog(action === 'check' ? await ctx.checkMCP({ id: server.id, revision: server.revision }) : await ctx.saveMCP(serverInput(server, enabled)));
      if (action === 'check') setNotice(t('checkSuccess'));
    } catch (error) { setError(failure(error)); } finally { setBusy(''); }
  }
  function serverInput(server: MCPServer, enabled: boolean) {
    return { workspace: server.workspace, auth_method: server.auth_method, id: server.id, revision: server.revision, name: server.name, transport: server.transport, url: server.url, command: server.command, args: server.args, enabled };
  }
  function open(server: MCPServer | null) {
    setFormError(''); setAdvanced(false); setEditing(server);
    setDraft(server ? { sandbox: server.workspace?.sandbox ?? false, workspace: server.workspace?.mode ?? 'managed', directory: server.workspace?.path ?? '', auth: server.auth_method ?? 'headers', clientID: '', signIn: false, id: server.id, revision: server.revision, name: server.name, transport: server.transport, url: server.url ?? '', command: server.command ?? '', arguments: (server.args ?? []).join('\n'), credentials: '' } : freshDraft());
  }
  const field = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(previous => ({ ...previous, [key]: value }));
  const requiresSignIn = (value: Draft) => value.transport === 'http' && value.auth === 'oauth'
    && (value.signIn || editing()?.auth_method !== 'oauth' || editing()?.url !== value.url.trim());
  async function save() {
    if (!canManage()) return;
    if (draft().transport === 'stdio' && draft().workspace === 'directory' && !draft().directory.trim()) { setFormError(t('workspaceChoose')); return; }
    const value = draft(); let credentials: Record<string, string> | undefined;
    if (value.credentials.trim()) {
      try { const parsed: unknown = JSON.parse(value.credentials); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.values(parsed).some(value => typeof value !== 'string')) throw new Error(); credentials = parsed as Record<string, string>; }
      catch { setFormError(t('invalidCredentials')); return; }
    }
    setBusy('save'); setFormError('');
    try {
      const payload: MCPServerInput = { auth_method: value.transport === 'http' ? value.auth : 'headers', id: value.id.trim() || undefined, revision: value.revision, name: value.name.trim() || undefined, transport: value.transport, enabled: editing()?.enabled ?? true,
        ...(value.transport === 'http' ? { url: value.url.trim(), headers: credentials } : { workspace: { mode: value.workspace, ...(value.workspace === 'directory' ? { path: value.directory.trim() } : {}), ...(value.sandbox ? { sandbox: true } : {}) }, command: value.command.trim(), args: value.arguments.split('\n').filter(Boolean), env: credentials }) };
      if (requiresSignIn(value)) {
        if (!catalog()?.oauth_available || !ctx.oauthMCP) throw new Error(t('oauthLocalOnly'));
        const id = crypto.randomUUID(); setAuthorization({ id, connection: payload, clientID: value.clientID }); setBusy('authorize');
        await checkAuthorization(true); return;
      }
      setCatalog(await ctx.saveMCP(payload)); setEditing(undefined); setDraft(freshDraft());
    } catch (error) { setFormError(failure(error)); } finally { if (!authorization()) setBusy(''); }
  }
  async function remove() {
    const server = deleting(); if (!server || !canManage()) return;
    setBusy(server.id); setDeleteError('');
    try { setCatalog(await ctx.deleteMCP({ id: server.id, revision: server.revision })); setDeleting(undefined); }
    catch (error) { setDeleteError(failure(error)); } finally { setBusy(''); }
  }
  return <>
    <SettingsSection title={t('mcp')} filters={<Show when={!!catalog()?.servers.length}><div class="flower-extension-search"><Input leftIcon={<Search class="h-4 w-4" aria-hidden="true" />} type="search" size="sm" aria-label={t('search')} placeholder={t('search')} value={query()} onInput={event => setQuery(event.currentTarget.value)} /></div><div class="flower-extension-filter"><Select class="w-full" ariaLabel={t('skillsSettings.enabled')} value={enabledOnly() ? 'enabled' : 'all'} onChange={value => setEnabledOnly(value === 'enabled')} options={[{ value: 'all', label: t('all') }, { value: 'enabled', label: t('enabledOnly') }]} /></div></Show>} actions={<><Button size="icon" variant="ghost" icon={Refresh} aria-label={t('skillsSettings.reload')} title={t('skillsSettings.reload')} loading={busy() === 'load'} disabled={!ctx.canInteract() || Boolean(busy())} onClick={() => void reload()} /><Show when={!!catalog()?.servers.length}><Button size="sm" icon={Plus} disabled={!canManage()} onClick={() => open(null)}>{t('add')}</Button></Show></>}>
      <Show when={error()}><div class="flower-extension-error" role="alert">{error()}<Button size="sm" variant="outline" disabled={Boolean(busy())} onClick={() => void reload()}>{t('common.actions.retry')}</Button></div></Show>
      <Show when={notice()}><p class="flower-extension-notice" role="status">{notice()}</p></Show>
      <Show when={!catalog() && busy()}><div class="flower-extension-skeleton" role="status" aria-label={t('loading')}><span /><span /><span /></div></Show>
      <Show when={catalog()?.servers.length} fallback={<Show when={catalog()}><div class="flower-extension-empty"><span class="flower-extension-empty-icon"><Workflow class="h-6 w-6" aria-hidden="true" /></span><h3>{t('emptyMcp')}</h3><p>{t('mcpHint')}</p><Button size="sm" icon={Plus} disabled={!canManage()} onClick={() => open(null)}>{t('add')}</Button></div></Show>}>
        <SettingsList items={filtered()} groupBy={server => server.transport} groupLabel={type => t(type === 'http' ? 'remote' : 'local')}>{server => <SettingRow title={server.name} description={server.transport === 'http' ? server.url ?? '' : server.command ?? ''}
          icon={<ExtensionIcon identity={`mcp:${server.id}`} name={server.name} icons={server.icons} glyph={server.transport} />}
          metadata={<>
            <span class="flower-extension-tool-count"><Package aria-hidden="true" class="size-3.5" />{ctx.i18n.tn('tools', server.tools.length)}</span>
            <Show when={server.plugin_id || !server.enabled}><SettingsPill tone={server.enabled ? 'success' : 'default'}>{t(server.enabled ? 'enabled' : 'disabled')}</SettingsPill></Show>
          </>}
          control={<Show when={!server.plugin_id} fallback={<Button size="sm" variant="outline" onClick={() => ctx.openPlugin?.(server.plugin_id!)}>{t('plugins.manage')}</Button>}><>
            <Button size="icon" variant="ghost" icon={Pencil} aria-label={`${t('edit')}: ${server.name}`} title={t('edit')} disabled={!canManage()} onClick={() => open(server)} />
            <RowMenu name={server.name} busy={busy() === server.id} items={[
              ...(server.auth_method === 'oauth' ? [{ id: 'signin', label: t('oauthSignInAgain'), icon: () => <Refresh class="h-4 w-4" />, disabled: !canManage() || !catalog()?.oauth_available }] : []),
              { id: 'check', label: t('check'), icon: () => <Refresh class="h-4 w-4" />, disabled: !canManage() || !server.enabled },
              { id: 'delete', label: t('common.actions.delete'), icon: () => <Trash class="h-4 w-4" />, tone: 'danger', disabled: !canManage() },
            ]} onSelect={id => { if (id === 'signin') { open(server); field('signIn', true); } else if (id === 'check') void mutate(server, 'check'); else if (id === 'delete') { setDeleteError(''); setDeleting(server); } }} />
            <Switch checked={server.enabled} aria-label={`${server.name}: ${t('enabled')}`} disabled={!canManage()} onChange={enabled => void mutate(server, 'toggle', enabled)} />
          </></Show>}>
          <Show when={busy() === server.id}><p role="status" class="sr-only">{t('loading')}</p></Show>
          <dl class="flower-extension-facts">
            <dt>{t(server.transport === 'http' ? 'endpoint' : 'command')}</dt><dd><code>{server.transport === 'http' ? server.url : server.command}</code></dd>
            <dt>{t('identifier')}</dt><dd><code>{server.id}</code></dd>
            <Show when={server.working_directory}><dt>{t('workspaceTitle')}</dt><dd><code>{server.working_directory}</code></dd></Show>
          </dl>
          <div class="flower-extension-tool-header">
            <strong>{ctx.i18n.tn('tools', server.tools.length)}</strong>
            <Show when={server.checked_at}><span class="flower-extension-updated">{t('checked', { time: ctx.i18n.dateTime(server.checked_at) })}</span></Show>
          </div>
          <Show when={server.tools.length}><div class="flower-extension-tools"><For each={server.tools}>{tool => <div><code>{tool.name}</code><p>{tool.description}</p></div>}</For></div></Show>
        </SettingRow>}</SettingsList>
        <Show when={!filtered().length}><div class="flower-extension-empty"><h3>{t('noResults')}</h3><Button variant="ghost" onClick={() => { setQuery(''); setEnabledOnly(false); }}>{t('clear')}</Button></div></Show>
      </Show>
    </SettingsSection>
    <Dialog open={ctx.isPresented?.('mcp') !== false && (editing() !== undefined)} onOpenChange={value => { if (!value && authorization()) { void cancelAuthorization(); return; } if (!value && !busy()) { setEditing(undefined); setDraft(freshDraft()); } }} title={t(editing() ? 'edit' : 'add')} bodyDescription={draft().transport === 'stdio' && (editing()?.enabled ?? true) ? t('localExecutionHint') : undefined} class="flower-extension-dialog w-[min(36rem,94vw)]" footer={<><Button variant="outline" disabled={Boolean(busy()) && !authorization()} onClick={() => { if (authorization()) { void cancelAuthorization(); return; } setEditing(undefined); setDraft(freshDraft()); }}>{t(authorization() ? 'oauthCancel' : 'common.actions.cancel')}</Button><Button loading={busy() === 'save'} disabled={!canManage() || !(draft().transport === 'http' ? draft().url.trim() : draft().command.trim())} onClick={() => void save()}>{t(requiresSignIn(draft()) ? 'oauthSignIn' : editing() ? 'save' : 'add')}</Button></>}>
      <Show when={authorization()}><p role="status">{t(authError() ? 'oauthStatusFailed' : 'oauthWaiting')}</p><Show when={authError()}><Button variant="outline" onClick={() => void checkAuthorization(true)}>{t('common.actions.retry')}</Button></Show></Show>
      <Show when={formError()}><p class="flower-extension-error" role="alert">{formError()}</p></Show>
      <fieldset class="flower-extension-form" disabled={!ctx.canAdmin() || !ctx.canInteract() || Boolean(busy())}>
        <label><span>{t('transport')}</span><Select value={draft().transport} onChange={value => { if (value === 'stdio' || value === 'http') setDraft(previous => ({ ...previous, transport: value, credentials: '' })); }} options={[{ value: 'http', label: t('remote') }, { value: 'stdio', label: t('local') }]} /></label>
        <Show when={draft().transport === 'http'} fallback={<><label><span>{t('command')}</span><Input value={draft().command} onInput={event => field('command', event.currentTarget.value)} /></label><label><span>{t('arguments')}</span><textarea class="flower-extension-control" aria-label={t('arguments')} rows={3} value={draft().arguments} onInput={event => field('arguments', event.currentTarget.value)} spellcheck={false} /><small>{t('argumentsHint')}</small></label></>}><label><span>{t('endpoint')}</span><Input type="url" value={draft().url} onInput={event => field('url', event.currentTarget.value)} /></label></Show>
        <Show when={draft().transport === 'stdio'}><label><span>{t('workspaceTitle')}</span><Select aria-label={t('workspaceTitle')} value={draft().workspace} onChange={value => { if (value === 'managed' || value === 'directory') field('workspace', value); }} options={[{ value: 'managed', label: t('workspaceManaged') }, { value: 'directory', label: t('workspaceDirectory') }]} /></label><Show when={draft().workspace === 'directory'}><label><span>{t('workspaceDirectory')}</span><Input aria-label={t('workspaceDirectory')} value={draft().directory} onInput={event => field('directory', event.currentTarget.value)} spellcheck={false} /></label></Show></Show>
        <Show when={draft().transport === 'stdio'}>
          <label><span>{t('workspaceSandbox')}</span>
            <Switch checked={draft().sandbox} aria-label={t('workspaceSandbox')} onChange={checked => field('sandbox', checked)} />
          </label>
        </Show>
        <Show when={draft().transport === 'http' && (catalog()?.oauth_available || draft().auth === 'oauth')}><label><span>{t('oauthAuthentication')}</span><Select aria-label={t('oauthAuthentication')} value={draft().auth} onChange={value => { if (value === 'headers' || value === 'oauth') setDraft(previous => ({ ...previous, auth: value, credentials: '' })); }} options={[{ value: 'headers', label: t('oauthHeaders') }, { value: 'oauth', label: t('oauthSignIn'), disabled: !catalog()?.oauth_available }]} /></label></Show>
        <details class="flower-extension-details" open={advanced()} onToggle={event => setAdvanced(event.currentTarget.open)}><summary>{t('advanced')}</summary><div class="flower-extension-form">
          <label><span>{t('name')}</span><Input value={draft().name} placeholder={t('automatic')} onInput={event => field('name', event.currentTarget.value)} /></label>
          <label><span>{t('identifier')}</span><Input value={draft().id} placeholder={t('automatic')} readOnly={Boolean(editing())} maxLength={48} spellcheck={false} onInput={event => field('id', event.currentTarget.value)} /></label>
          <Show when={draft().transport === 'http' && draft().auth === 'oauth'} fallback={<label><span>{t(draft().transport === 'http' ? 'headers' : 'environment')}</span><textarea class="flower-extension-control" aria-label={t(draft().transport === 'http' ? 'headers' : 'environment')} rows={3} value={draft().credentials} onInput={event => field('credentials', event.currentTarget.value)} autocomplete="off" spellcheck={false} /><Show when={editing()}>{server => <><small>{t('credentialsHint')}</small><small>{t('stored', { keys: (draft().transport === 'http' ? server().header_keys : server().env_keys).join(', ') || '—' })}</small></>}</Show></label>}><label><span>{t('oauthClientID')}</span><Input value={draft().clientID} placeholder={t('automatic')} onInput={event => field('clientID', event.currentTarget.value)} /></label></Show>
        </div></details>
      </fieldset>
    </Dialog>
    <ConfirmDialog open={ctx.isPresented?.('mcp') !== false && (Boolean(deleting()))} onOpenChange={open => { if (!open && !busy()) setDeleting(undefined); }} title={t('deleteTitle')} confirmText={t('common.actions.delete')} cancelText={t('common.actions.cancel')} variant="destructive" loading={Boolean(busy())} onConfirm={() => void remove()}><p>{t('deleteHint', { name: deleting()?.name ?? '' })}</p><Show when={deleting()?.workspace}><p>{t('workspaceRetained')}</p></Show><Show when={deleteError()}><p role="alert" class="flower-extension-error">{deleteError()}</p></Show></ConfirmDialog>
  </>;
}
