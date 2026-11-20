import { For, Show, Suspense, lazy, createResource, createSignal, onCleanup, onMount, type Accessor } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';
import type { ConfirmationQueueEntry, PluginConfirmationQueue } from './PluginConfirmationQueue';
import { Select as SettingsSelect } from '@floegence/floe-webapp-core/ui';
import './pluginReviewDialog.css';

const PluginFlowerConnectionManager = lazy(() => import('./PluginFlowerConnectionManager'));
const PluginFlowerComputerManager = lazy(() => import('./PluginFlowerComputerManager'));

type Selection = {
  slot: string; id: string; revision: number; tools: boolean; resources: boolean; prompts: boolean;
  access: { tool_digests?: Record<string, string>; resource_uris?: string[]; resource_templates?: { uri: string; parameters?: Record<string, string[]> }[]; prompt_names?: string[] };
};
type Configuration = {
  shared_threads?: { id: string; title: string; access: string }[];
  conversation_preferences?: { model_id?: string; revision: number };
  can_manage_connections: boolean;
  revision: number;
  profile: { title?: string; host_tools?: string[]; mcp_slots?: { id: string; description: string; required: boolean }[] };
  grants: { host_tools?: string[]; skills?: string[]; model_id?: string; permission_type?: string; mcp?: Selection[] };
  conversation?: { thread_id: string; model_id: string; permission_type: string; settings_revision: number };
  models: { current_model: string; directory: { models: { id: string; label: string; state: string }[] } };
  skills: { name: string; description: string }[];
  mcp: { id: string; name: string; revision: number; enabled: boolean; checked_at: number; native_slot?: string }[];
  mcp_tools: { name: string; namespace: string; description: string; schema_digest: string }[];
};
const endpoint = '/_redeven_proxy/api/plugins/flower/configuration';
const areaNames = ['models', 'tools', 'skills', 'mcp', 'permissions', 'computer'] as const;
type Area = typeof areaNames[number];

export function PluginFlowerConfigurationDialog(props: {
  entry: ConfirmationQueueEntry; queue: PluginConfirmationQueue; onPresented: () => void; approvalArmed: Accessor<boolean>;
}) {
  const i18n = useI18n();
  const input = props.entry.intent.params ?? {};
  const area = areaNames.includes(input.area as Area) ? input.area as Area : undefined;
  const scope = { installation: props.entry.owner.pluginInstanceID, binding_id: String(input.binding_id ?? ''), conversation_id: String(input.conversation_id ?? '') };
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  const [saving, setSaving] = createSignal(false);
  let saveAttempted = false;
  const [error, setError] = createSignal('');
  const [model, setModel] = createSignal('');
  const [permission, setPermission] = createSignal('approval_required');
  const [tools, setTools] = createSignal<string[]>([]);
  const [skills, setSkills] = createSignal<string[]>([]);
  const [connections, setConnections] = createSignal<Selection[]>([]);
  const [managing, setManaging] = createSignal('');
  let addedConnection = '';
  const computerProposal = (() => { try { return JSON.parse(String(input.proposal_json ?? '{}')); } catch { return {}; } })();
  const [config, { mutate: updateConfig }] = createResource(async () => {
    try {
      const value = await fetchSessionJSON<Configuration>(`${endpoint}?${new URLSearchParams(scope)}`, { method: 'GET', signal: abort.signal });
      setModel(value.conversation?.model_id || value.conversation_preferences?.model_id || value.grants.model_id || value.models.current_model);
      setPermission(value.conversation?.permission_type || value.grants.permission_type || 'approval_required');
      setTools(value.grants.host_tools ?? []);
      setSkills(value.grants.skills ?? []);
      setConnections(value.grants.mcp ?? []);
      // A proposal selects the initial control only. Save is the sole grant.
      if (typeof input.proposal_json === 'string') {
        try {
          const proposal = JSON.parse(input.proposal_json) as Record<string, unknown>;
          if (area === 'permissions' && ['readonly', 'approval_required', 'full_access'].includes(String(proposal.permission_type))) setPermission(String(proposal.permission_type));
          if (area === 'models' && value.models.directory.models.some(item => item.id === proposal.model_id && item.state === 'ready')) setModel(String(proposal.model_id));
        } catch { /* Malformed proposals leave the authoritative selection intact. */ }
      }
      return value;
    } catch (cause) {
      if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      return undefined;
    }
  });
  const finishManagement = async () => {
    const slot = managing(); setManaging('');
    try {
      const latest = await fetchSessionJSON<Configuration>(`${endpoint}?${new URLSearchParams(scope)}`, { method: 'GET', signal: abort.signal });
      updateConfig(current => current ? { ...current, mcp: latest.mcp, mcp_tools: latest.mcp_tools, can_manage_connections: latest.can_manage_connections } : latest);
      const added = latest.mcp.find(server => server.id === addedConnection && server.enabled && server.checked_at);
      if (added) setConnections(values => [...values.filter(value => value.slot !== slot), {slot, id:added.id, revision:added.revision, tools:false, resources:false, prompts:false, access:{}}]);
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); }
    addedConnection = '';
  };
  onMount(props.onPresented);
  const cancel = () => {
    if (saving()) return;
    // A lost save response does not prove the write was cancelled.
    if (saveAttempted || error()) props.queue.rejectActive(props.entry.id);
    else props.queue.dismissActive(props.entry.id);
  };
  const save = async () => {
    const current = config();
    if (!current || !area || saving() || !props.approvalArmed() || !props.entry.owner.canConfirm()) return;
    saveAttempted = true;
    setSaving(true); setError('');
    const patch = area === 'models' ? { model_id: model() }
      : area === 'skills' ? { skills: skills() }
      : area === 'mcp' ? { mcp: connections() }
      : area === 'permissions' ? { permission_type: permission() }
      : { host_tools: tools() };
    try {
      await fetchSessionJSON(endpoint, { method: 'PUT', body: JSON.stringify({ ...scope, revision: current.revision, ...(area==='models' && !current.conversation ? {preference_revision:current.conversation_preferences?.revision}:{}), ...(current.conversation ? { conversation_revision: current.conversation.settings_revision } : {}), area, ...patch }), signal: abort.signal });
      props.queue.approveActive(props.entry.id);
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSaving(false); }
  };
  const toggle = (values: string[], value: string, selected: boolean) => selected ? [...new Set([...values, value])] : values.filter(item => item !== value);
  const revoke = async (id: string) => {
    if (saving()) return;
    setSaving(true); setError('');
    try {
      await fetchSessionJSON('/_redeven_proxy/api/plugins/flower/selection', { method: 'DELETE', body: JSON.stringify({...scope, grant_id: id}), signal: abort.signal });
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); }
    try {
      if (!abort.signal.aborted) updateConfig(await fetchSessionJSON<Configuration>(`${endpoint}?${new URLSearchParams(scope)}`, {method: 'GET', signal: abort.signal}));
    } catch (cause) { if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSaving(false); }
  };
  return <><Dialog open={!managing()} onOpenChange={open => { if (!open) cancel(); }} title={i18n.t('uiCopy.pluginFlower.title')}
    class="plugin-review-dialog plugin-review-dialog-wide bg-background"
    footer={<div class="flex justify-end gap-2">
      <button class="rounded-md border px-4 py-2" disabled={saving()} onClick={cancel}>{i18n.t('common.actions.cancel')}</button>
      <button class="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50" data-plugin-flower-save disabled={!config() || !area || saving() || !props.approvalArmed()} onClick={() => void save()}>{i18n.t('common.actions.save')}</button>
    </div>}>
    <div class="space-y-4" data-plugin-flower-configuration>
      <div><p class="font-semibold">{props.entry.owner.displayName || props.entry.owner.pluginID}</p><p class="mt-1 text-sm text-muted-foreground">{i18n.t('uiCopy.pluginFlower.scope')}</p></div>
      <Show when={config.loading}><p role="status">{i18n.t('common.status.loading')}</p></Show>
      <Show when={error()}><p role="alert" class="break-words text-sm text-destructive">{error()}</p></Show>
      <Show when={config()}>{current => <fieldset disabled={saving()} class="space-y-3">
        <legend class="mb-3 font-medium">{area ? i18n.t(`uiCopy.pluginFlower.${area}`) : ''}</legend>
        <Show when={area === 'models'}><SettingsSelect value={model()} ariaLabel={i18n.t('uiCopy.pluginFlower.models')} onOptionSelect={option => setModel(option.value)} options={current().models.directory.models.map(item => ({ value: item.id, label: item.label || item.id, disabled: item.state !== 'ready' }))} /></Show>
        <Show when={area === 'permissions'}><SettingsSelect value={permission()} ariaLabel={i18n.t('uiCopy.pluginFlower.permissions')} onOptionSelect={option => setPermission(option.value)} options={[
          { value: 'readonly', label: i18n.t('flowerSurface.settings.permissionReadonlyLabel') },
          { value: 'approval_required', label: i18n.t('flowerSurface.settings.permissionApprovalRequiredLabel') },
          { value: 'full_access', label: i18n.t('flowerSurface.settings.permissionFullAccessLabel') },
        ]} /><Show when={current().shared_threads?.length}><p class="pt-3 text-sm font-medium">{i18n.t('uiCopy.pluginFlower.sharedThreads')}</p><For each={current().shared_threads}>{grant => <div class="flex items-center justify-between gap-3 border-b py-2"><div class="min-w-0"><p class="break-words text-sm">{grant.title || i18n.t('storage.untitledThread')}</p><p class="text-xs text-muted-foreground">{i18n.t(grant.access === 'continue' ? 'uiCopy.pluginFlower.pickContinue' : 'uiCopy.pluginFlower.pickRead')}</p></div><button class="shrink-0 text-sm text-destructive" type="button" onClick={() => void revoke(grant.id)}>{i18n.t('uiCopy.pluginFlower.revokeAccess')}</button></div>}</For></Show></Show>
        <Show when={area === 'tools' || area === 'computer'}><For each={current().profile.host_tools ?? []}>{name => <Choice label={name} selected={tools().includes(name)} onChange={selected => setTools(values => toggle(values, name, selected))} />}</For></Show>
        <Show when={area === 'computer' && current().conversation}>{conversation => <Suspense><PluginFlowerComputerManager scope={scope} threadID={conversation().thread_id} fullAccess={conversation().permission_type==='full_access'} title={current().profile.title || props.entry.owner.displayName || props.entry.owner.pluginID} signal={abort.signal} proposal={computerProposal} onContinue={save} /></Suspense>}</Show>
        <Show when={area === 'skills'}><For each={current().skills}>{skill => <Choice label={skill.name} description={skill.description} selected={skills().includes(skill.name)} onChange={selected => setSkills(values => toggle(values, skill.name, selected))} />}</For></Show>
        <Show when={area === 'mcp'}><For each={current().profile.mcp_slots ?? []}>{slot => <MCPChoice scope={scope} slot={slot} config={current()} onManage={() => { addedConnection=''; setManaging(slot.id); }} value={connections().find(item => item.slot === slot.id)} signal={abort.signal} onChange={value => setConnections(values => [...values.filter(item => item.slot !== slot.id), ...(value ? [value] : [])])} />}</For></Show>
      </fieldset>}</Show>
    </div>
  </Dialog>
  <Show when={managing()}><Suspense><PluginFlowerConnectionManager knownIDs={config()?.mcp.map(server => server.id) ?? []} canManage={() => !!config()?.can_manage_connections && props.entry.owner.canConfirm()} onAdded={id => { addedConnection=id; }} onClose={() => void finishManagement()} /></Suspense></Show>
  </>;
}

function Choice(props: { label: string; description?: string; selected: boolean; onChange: (selected: boolean) => void }) {
  return <label class="flex min-h-10 cursor-pointer items-start gap-3 rounded-md border p-3 hover:bg-muted/40">
    <input type="checkbox" class="mt-1" checked={props.selected} onChange={event => props.onChange(event.currentTarget.checked)} />
    <span class="min-w-0"><span class="block break-words text-sm font-medium">{props.label}</span><Show when={props.description}><span class="mt-1 block break-words text-xs text-muted-foreground">{props.description}</span></Show></span>
  </label>;
}

function MCPChoice(props: { scope: Record<string, string>; slot: { id: string; description: string; required: boolean }; config: Configuration; onManage: () => void; value?: Selection; signal: AbortSignal; onChange: (value?: Selection) => void }) {
  const i18n = useI18n();
  const selectConnection = (id: string) => {
    const server = props.config.mcp.find(item => item.id === id);
    props.onChange(server ? { slot: props.slot.id, id, revision: server.revision, tools: false, resources: false, prompts: false, access: {} } : undefined);
  };
  const update = (access: Selection['access']) => {
    if (!props.value) return;
    props.onChange({ ...props.value, access, tools: Object.keys(access.tool_digests ?? {}).length > 0, resources: !!access.resource_uris?.length || !!access.resource_templates?.length, prompts: !!access.prompt_names?.length });
  };
  type Catalog = { tools: Configuration['mcp_tools']; resources: Record<string, string>[]; templates: Record<string, string>[]; prompts: Record<string, string>[] };
  const [catalog] = createResource<Catalog, string>(() => props.value ? `${props.value.id}/${props.value.revision}` : undefined, async () => {
    const selected = props.value!;
    return fetchSessionJSON<Catalog>(endpoint, { method: 'POST', signal: props.signal, body: JSON.stringify({ ...props.scope, connection_id: selected.id, revision: selected.revision, input: { operation: 'catalog/read' } }) });
  });
  const currentCatalog = () => catalog.error ? undefined : catalog();
  const toggle = (items: string[] | undefined, value: string, selected: boolean) => selected ? [...new Set([...(items ?? []), value])] : (items ?? []).filter(item => item !== value);
  return <section class="space-y-3 rounded-lg border p-3">
    <div><p class="font-medium">{props.slot.id}</p><p class="text-xs text-muted-foreground">{props.slot.description}</p></div>
    <SettingsSelect value={props.value?.id ?? ''} ariaLabel={props.slot.id} onOptionSelect={option => selectConnection(option.value)} options={[{ value: '', label: i18n.t('uiCopy.pluginFlower.noSelection') }, ...props.config.mcp.filter(server => !server.native_slot || server.native_slot === props.slot.id).map(server => ({ value: server.id, label: server.name || server.id, disabled: !server.enabled || !server.checked_at }))]} />
    <Show when={props.config.can_manage_connections}><button type="button" class="rounded-md border px-3 py-2 text-sm" onClick={props.onManage}>{i18n.t('uiCopy.pluginFlower.manageConnections')}</button></Show>
    <Show when={props.value}>
      <For each={(currentCatalog()?.tools ?? (catalog.error ? [] : props.config.mcp_tools.filter(tool => tool.namespace === props.value?.id)))}>{tool => <Choice label={tool.description || tool.name} selected={props.value?.access.tool_digests?.[tool.name] === tool.schema_digest} onChange={selected => {
        const next = { ...props.value!.access.tool_digests }; if (selected) next[tool.name] = tool.schema_digest; else delete next[tool.name]; update({ ...props.value!.access, tool_digests: next });
      }} />}</For>
      <Show when={catalog.error}><p role="alert" class="text-xs text-destructive">{String(catalog.error)}</p></Show>
      <Show when={currentCatalog()}>{items => <>
        <For each={items().resources}>{resource => <Choice label={resource.name || resource.uri} description={resource.uri} selected={props.value?.access.resource_uris?.includes(resource.uri) ?? false} onChange={selected => update({ ...props.value!.access, resource_uris: toggle(props.value!.access.resource_uris, resource.uri, selected) })} />}</For>
        <For each={items().templates}>{template => <Choice label={template.name || template.uriTemplate} description={i18n.t('uiCopy.pluginFlower.templateScope', { uri: template.uriTemplate })} selected={props.value?.access.resource_templates?.some(item => item.uri === template.uriTemplate) ?? false} onChange={selected => update({ ...props.value!.access, resource_templates: [...(props.value!.access.resource_templates ?? []).filter(item => item.uri !== template.uriTemplate), ...(selected ? [{ uri: template.uriTemplate }] : [])] })} />}</For>
        <For each={items().prompts}>{prompt => <Choice label={prompt.name} description={prompt.description} selected={props.value?.access.prompt_names?.includes(prompt.name) ?? false} onChange={selected => update({ ...props.value!.access, prompt_names: toggle(props.value!.access.prompt_names, prompt.name, selected) })} />}</For>
      </>}</Show>
    </Show>
  </section>;
}
