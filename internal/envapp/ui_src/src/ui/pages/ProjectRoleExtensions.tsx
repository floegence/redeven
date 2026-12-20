import { createEffect, createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { Pencil, Settings } from '@floegence/floe-webapp-core/icons';
import { useNotification } from '@floegence/floe-webapp-core';
import { Dialog } from '../primitives/EnvAppModal';
import { useEnvContext } from './EnvContext';
import { Button, Checkbox } from '@floegence/floe-webapp-core/ui';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectWorkerMark } from './ProjectIdentity';

type Ref = { id: string; revision: number };
export type RoleExtensions = Partial<{ skills: string[]; mcp_connections: Ref[]; agent_plugins: Ref[]; worker_agents: string[] }>;
type Group = keyof RoleExtensions;
export type ExtensionGroup = Exclude<Group, 'worker_agents'>;
export type Choice = { id: string; revision?: number; name: string; available: boolean; reason?: string; version?: string; task_mode?: string; magpie_available?: boolean };
const workerNames: Record<string, string> = { codex: 'Codex', opencode: 'OpenCode', pi: 'Pi', claude_code: 'Claude Code', antigravity: 'Antigravity CLI' };
export const developmentWorkers = Object.keys(workerNames);
export const projectWorkerName = (id: string) => id === 'redi' ? 'Redi' : workerNames[id] ?? id;

export function workerBlockReason(code?: string): EnvAppTranslationKey {
  return code === 'sandbox' ? 'projectRole.noSandbox' : 'projectDelivery.noWorker';
}

export function workerProfile(item: Choice, launcher?: 'magpie'): Choice {
  if (item.id === 'antigravity' && item.available && launcher === 'magpie' && !item.magpie_available) {
    return { ...item, available: false, reason: 'magpie_missing' };
  }
  return item;
}

export function workerDetail(item: Choice): EnvAppTranslationKey | undefined {
  if (item.available) return undefined;
  switch (item.reason) {
    case 'magpie_missing': case 'not_installed': return 'projectWorker.missing';
    case 'unsupported_adapter': case 'unsupported_version': return 'projectWorker.unverified';
    case 'probe_failed': case 'untrusted_executable': return 'projectWorker.checkFailed';
    default: return 'projectRole.unavailable';
  }
}
export const extensionGroups = [
  { key: 'skills', label: 'projectRole.skills', tab: 'skills' },
  { key: 'mcp_connections', label: 'projectRole.mcp', tab: 'mcp' },
  { key: 'agent_plugins', label: 'projectRole.plugins', tab: 'plugins' },
] as const;
const groups = [{ key: 'worker_agents', label: 'projectRole.workers' }, ...extensionGroups] as const;

export async function catalog(group: Group, project: string, signal: AbortSignal): Promise<Choice[]> {
  const options = { signal };
  const api = '/_redeven_proxy/api/ai';
  switch (group) {
    case 'skills': {
      const { skills } = await fetchSessionJSON<{ skills: { id: string; name: string; enabled: boolean; effective: boolean; plugin_id?: string }[] }>(`${api}/skills`, options);
      return skills.filter(item => !item.plugin_id && item.enabled && item.effective).map(item => ({ id: item.id, name: item.name, available: true }));
    }
    case 'mcp_connections': {
      const { servers } = await fetchSessionJSON<{ servers: (Ref & { name: string; enabled: boolean; plugin_id?: string })[] }>(`${api}/mcp`, options);
      return servers.filter(item => !item.plugin_id && item.enabled).map(item => ({ ...item, available: true }));
    }
    case 'agent_plugins': {
      const { items } = await fetchSessionJSON<{ items: (Ref & { enabled: boolean; package: { manifest: { name: string } } })[] }>(`${api}/agent-plugins`, options);
      return items.filter(item => item.enabled).map(item => ({ ...item, name: item.package.manifest.name, available: true }));
    }
    case 'worker_agents': return (await fetchSessionJSON<{ items: Choice[] }>(`/_redeven_proxy/api/projects/${project}/workers/catalog`, options)).items;
  }
}

export function ProjectRoleExtensions(props: { project: string; value: RoleExtensions; change: (patch: RoleExtensions) => void; shared?: RoleExtensions; only?: ExtensionGroup; disabled?: boolean }) {
  const i18n = useI18n();
  return <div class="pr-capabilities"><For each={groups.filter(group => !props.only || group.key === props.only)}>{group => {
    const [available, setAvailable] = createSignal<Choice[]>();
    const [failed, setFailed] = createSignal(false);
    const [attempt, retry] = createSignal(0);
    createEffect(() => {
      attempt();
      const abort = new AbortController(); onCleanup(() => abort.abort());
      setAvailable(undefined); setFailed(false);
      void catalog(group.key, props.project, abort.signal).then(result => { if (!abort.signal.aborted) setAvailable(result); })
        .catch(() => { if (!abort.signal.aborted) setFailed(true); });
    });
    const references = (value?: RoleExtensions): Choice[] => (value?.[group.key] ?? []).map(ref => typeof ref === 'string'
      ? { id: ref, name: group.key === 'worker_agents' ? projectWorkerName(ref) : ref, available: false } : { ...ref, name: ref.id, available: false });
    const selected = () => references(props.value);
    const inherited = () => references(props.shared).filter(shared => !selected().some(item => item.id === shared.id));
    const effective = () => [...selected(), ...inherited()];
    const same = (left: Choice, right: Choice) => left.id === right.id && left.revision === right.revision;
    const choices = () => [...(available() ?? []), ...effective().filter(ref => !available()?.some(item => same(ref, item)))];
    function toggle(item: Choice, checked: boolean) {
      const next = selected().filter(ref => ref.id !== item.id);
      if (checked) next.push(item);
      if (group.key === 'skills' || group.key === 'worker_agents') props.change({ [group.key]: next.map(ref => ref.id) });
      else props.change({ [group.key]: next.map(ref => ({ id: ref.id, revision: ref.revision! })) });
    }
    const workers = group.key === 'worker_agents';
    return <fieldset class="pr-capability">
      <legend>{i18n.t(group.label)} <Show when={effective().length}><span aria-hidden="true">{effective().length}</span></Show></legend>
      <Show when={workers}><p>{i18n.t('projectRole.nativeAccess')}</p></Show>
      <For each={choices()} fallback={<p>{i18n.t(available() ? 'projectRole.none' : failed() ? 'projectRole.unavailable' : 'common.status.loading')}</p>}>{item => {
        const id = createUniqueId();
        const shared = () => inherited().some(ref => same(ref,item));
        const checked = () => shared() || selected().some(ref => same(ref, item));
        const disabled = () => props.disabled || shared() || !available() || (!item.available && !checked());
        return <div class="pr-choice">
          <label for={id}>
            <Show when={workers}><ProjectWorkerMark agent={item.id} /></Show>
            <span class="min-w-0 flex-1">
              <span class="pr-choice-name"><span>{item.name}</span><small>{item.revision ? `v${item.revision}` : item.version}</small></span>
              <Show when={shared()}><small>{i18n.t('projectSetup.inherited')}</small></Show>
              <Show when={available() && workers && workerDetail(item)}>{key => <small>{i18n.t(key())}</small>}</Show>
              <Show when={available() && !workers && !item.available}><small>{i18n.t('projectRole.unavailable')}</small></Show>
            </span>
          </label>
          <Checkbox id={id} checked={checked()} disabled={disabled()} onChange={value => toggle(item, value)} />
        </div>;
      }}</For>
      <Show when={failed()}><Button type="button" size="sm" variant="ghost" onClick={() => retry(value => value + 1)}>{i18n.t('common.actions.retry')}</Button></Show>
    </fieldset>;
  }}</For></div>;
}

export function ProjectExtensions(props: { project: string; value: RoleExtensions; writable: boolean; edit: (group: ExtensionGroup, trigger: HTMLButtonElement) => void }) {
  const i18n = useI18n();
  const env = useEnvContext();
  return <section class="pr-inventory pr-enter pr-extensions">
    <header><h1>{i18n.t('projectSetup.extensions')}</h1>
      <Show when={props.writable}><Button variant="outline" size="sm" onClick={() => env.openSettings('extensions')}><Settings size={15}/>{i18n.t('projectSetup.manage')}</Button></Show>
    </header>
    <p>{i18n.t('projectSetup.scope')}</p>
    <For each={extensionGroups}>{group => {
      const [items, setItems] = createSignal<Choice[]>();
      const [failed, setFailed] = createSignal(false);
      const selection = () => props.value[group.key] ?? [];
      createEffect(() => {
        if (env.settingsOpen?.() || !selection().length) return;
        const controller = new AbortController();
        onCleanup(() => controller.abort());
        setFailed(false);
        void catalog(group.key, props.project, controller.signal).then(result => {
          if (!controller.signal.aborted) setItems(result);
        }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
      });
      return <article>
        <div class="flex items-center justify-between gap-2"><h2>{i18n.t(group.label)} · {selection().length}</h2>
          <Show when={props.writable}><Button size="sm" variant="ghost" onClick={event => props.edit(group.key,event.currentTarget)}><Pencil size={14}/>{i18n.t('projectSetup.choose')}</Button></Show>
        </div>
        <For each={selection()} fallback={<p>{i18n.t('projectSetup.empty')}</p>}>{ref => {
          const id = typeof ref === 'string' ? ref : ref.id;
          const match = () => items()?.find(item => item.id === id && (typeof ref === 'string' || item.revision === ref.revision));
          return <div class="pr-extension-name">{match()?.name ?? id} {typeof ref !== 'string' && <small>v{ref.revision}</small>}<Show when={failed() || items() && !match()}><small>{i18n.t('projectRole.unavailable')}</small></Show></div>;
        }}</For>
      </article>;
    }}</For>
  </section>;
}

export function ProjectExtensionDialog(props: { project: string; value: RoleExtensions; group: ExtensionGroup; busy: boolean; close: () => void; save: (patch: RoleExtensions) => Promise<boolean> }) {
  const i18n = useI18n();
  const env = useEnvContext();
  const notify = useNotification();
  const [patch, setPatch] = createSignal<RoleExtensions>();
  const [failed, setFailed] = createSignal(false);
  const group = () => extensionGroups.find(entry => entry.key === props.group)!;
  async function submit() {
    const update = patch();
    if (!update || props.busy) return;
    if (!await props.save(update)) { setFailed(true); return; }
    notify.success(i18n.t('projectSetup.saved'), i18n.t(group().label));
    props.close();
  }
  return <Show when={!env.settingsOpen?.()}><Dialog open title={i18n.t('projectSetup.extensions')} closeLabel={i18n.t('common.actions.close')} class="max-w-lg"
    onOpenChange={open => { if (!open && !props.busy) props.close(); }} footer={<>
      <Button size="sm" variant="outline" disabled={props.busy} onClick={props.close}>{i18n.t('common.actions.cancel')}</Button>
      <Button size="sm" loading={props.busy} disabled={!patch() || props.busy} onClick={() => void submit()}>{i18n.t('common.actions.save')}</Button>
    </>}>
    <div class="pr-extensions pr-brief"><p>{i18n.t('projectSetup.scope')}</p>
      <ProjectRoleExtensions only={props.group} project={props.project} disabled={props.busy} value={{...props.value,...patch()}} change={update => {setPatch(update); setFailed(false);}} />
      <Button class="justify-self-start" size="sm" variant="outline" disabled={props.busy} onClick={() => env.openSettings('extensions', {resource:group().tab})}><Settings size={15}/>{i18n.t('projectSetup.manage')}</Button>
      <Show when={failed()}><p role="alert">{i18n.t('projects.writeFailed')}</p></Show>
    </div>
  </Dialog></Show>;
}
