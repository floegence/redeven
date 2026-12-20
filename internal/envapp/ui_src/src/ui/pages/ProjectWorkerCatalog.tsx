import { createEffect, createMemo, createSignal, createUniqueId, For, on, onCleanup, Show } from 'solid-js';
import { Checkbox } from '@floegence/floe-webapp-core/ui';
import { ChevronDown, Users } from 'lucide-solid';
import { useI18n } from '../i18n';
import { projectExecution } from '../i18n/locales/projectExecution';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectSelect } from './ProjectChrome';
import { ProjectWorkerMark, RoleMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import { developmentWorkers, projectWorkerName, workerDetail, type Choice, type RoleExtensions } from './ProjectRoleExtensions';

type Role = ProjectRoleIdentity & RoleExtensions;

const antigravityCommands = { native: 'agy', magpie: 'magpie agy run' } as const;

function WorkerModelSelect(props: {
  project: string; worker: string; model?: string; magpie: boolean; disabled: boolean; available: boolean;
  change: (model: string) => void;
}) {
  const i18n = useI18n();
  const labels = () => projectExecution[i18n.locale()];
  const [models, setModels] = createSignal<string[]>();
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const [open, setOpen] = createSignal(false);
  const ready = createMemo(() => props.available && !props.disabled);
  const claude = () => props.worker === 'claude_code';
  const error = () => {
    if (!failed()) return models()?.length === 0 ? labels().modelsEmpty : undefined;
    if (props.worker === 'antigravity') return labels().agyError.replace('{command}', antigravityCommands[props.magpie ? 'magpie' : 'native'] + ' models');
    if (claude()) return labels().claudeError;
    return labels().modelsFailed;
  };
  const options = createMemo(() => {
    const selected = props.model;
    const ids = models() ?? [];
    const custom = query().trim();
    // Keep an explicit alias usable even when the SDK only lists model families.
    const alias = props.available && claude() && custom.length <= 256 && /^[A-Za-z0-9_][A-Za-z0-9_.:+@-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.:+@-]*)*(?:\[[A-Za-z0-9]+\])?$/.test(custom);
    return [
      { value: '', label: labels().agentDefault },
      ...(selected && !ids.includes(selected) ? [{ value: selected, label: selected, disabled: true }] : []),
      ...ids.map(id => ({ value: id, label: id })),
      ...(alias && selected !== custom && !ids.includes(custom) ? [{ value: custom, label: custom, description: labels().modelAlias }] : []),
    ];
  });
  let request: AbortController | undefined;
  function reset() {
    request?.abort();
    request = undefined;
    setModels();
    setFailed(false);
    setLoading(false);
  }
  // A saved choice lets the picker open while CLI detection is still pending.
  createEffect(on([ready, () => props.magpie, open], ([available, magpie, visible], previous) => {
    const switched = previous && previous[1] !== magpie;
    if (switched || !available) reset();
    if (available && (visible || switched) && !models()?.length) void load();
  }));
  onCleanup(() => request?.abort());
  async function load() {
    if (!ready() || loading()) return;
    setFailed(false);
    setLoading(true);
    request = new AbortController();
    const { signal } = request;
    try {
      const query = props.worker === 'antigravity' ? '?launcher=' + (props.magpie ? 'magpie' : 'native') : '';
      const result = await fetchSessionJSON<{ models: string[] }>(
        `/_redeven_proxy/api/projects/${props.project}/workers/${props.worker}/models${query}`,
        { method: 'POST', headers: { 'X-Redeven-Project-ID': props.project }, signal },
      );
      if (!signal.aborted) setModels(result.models);
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }
  return <div class="pr-worker-picker">
    <ProjectSelect ariaLabel={projectWorkerName(props.worker) + ' · ' + labels().models} value={props.model ?? ''} options={options()}
      disabled={props.disabled || !props.available && !props.model} loading={loading()}
      error={!loading() && props.available ? error() : undefined} onRetry={() => void load()}
      search={{ label: labels().searchModels, placeholder: claude() ? labels().modelAlias : labels().searchModels }}
      onQueryChange={setQuery} onOpenChange={value => { setQuery(''); setOpen(value); }}
      onChange={props.change} renderOption={option => <span class="pr-model-id">{option.label}<Show when={option.description}><small>{option.description}</small></Show></span>} />
  </div>;
}

export function ProjectWorkerCatalog(props: {
  project: string; roles: Role[]; workers?: Choice[]; models?: Record<string, string>;
  magpie: boolean; useMagpie: (enabled: boolean) => void;
  disabled: boolean; writable: boolean; change: (worker: string, model: string) => void;
  setAccess: (role: string, workers: string[]) => Promise<boolean>;
}) {
  const i18n = useI18n();
  const labels = () => projectExecution[i18n.locale()];
  const roleName = useProjectRoleName();
  const [expanded, expand] = createSignal<string>();
  return <div class="pr-dispatch-list"><For each={developmentWorkers}>{id => {
    const name = projectWorkerName(id);
    const panel = createUniqueId();
    const launcherID = createUniqueId();
    const magpie = createMemo(() => id === 'antigravity' && props.magpie);
    const open = () => expanded() === id;
    const mounted = createMemo(seen => seen || open(), false);
    const profile = () => props.workers?.find(item => item.id === id);
    const installed = () => profile()?.available && profile()?.task_mode === 'development';
    const status = () => {
      const item = profile();
      if (!item) return i18n.t('terminal.programNotChecked');
      if (item.reason === 'magpie_missing') return labels().magpieMissing;
      if (installed()) return i18n.t('terminal.programInstalled');
      if (item.reason === 'not_installed') return i18n.t('terminal.programNotInstalled');
      return i18n.t(workerDetail(item) ?? 'projectRole.unavailable');
    };
    const granted = (role: Role) => !!role.worker_agents?.includes(id);
    const count = createMemo(() => props.roles.filter(granted).length);
    function toggle(role: Role, checked: boolean) {
      if (props.disabled || checked === granted(role) || checked && !installed()) return;
      const current = role.worker_agents ?? [];
      void props.setAccess(role.id, checked ? [...current, id] : current.filter(worker => worker !== id));
    }
    return <div class="pr-dispatch pr-worker-entry">
      <div class="pr-worker-model">
        <div class="pr-worker-info">
          <span class="pr-dispatch-source"><ProjectWorkerMark agent={id} />{name}</span>
          <span class="pr-worker-install" data-installed={!!installed()} title={profile()?.version}>{status()}</span>
        </div>
        <button type="button" class="pr-worker-access" aria-expanded={open()} aria-controls={panel}
          aria-label={name + ' · ' + labels().access + ' · ' + (count() || labels().noAccess)} onClick={() => expand(open() ? undefined : id)}>
          <Users size={14} aria-hidden="true" />{count() ? labels().access + ' ' + count() : labels().noAccess}<ChevronDown size={13} aria-hidden="true" />
        </button>
        <WorkerModelSelect project={props.project} worker={id} magpie={magpie()} model={props.models?.[id]} available={!!installed() && count() > 0}
          disabled={props.disabled} change={model => props.change(id, model)} />
      </div>
      <Show when={id === 'antigravity' && (profile()?.magpie_available || magpie())}>
        <div class="pr-worker-launcher">
          <Checkbox id={launcherID} checked={magpie()} disabled={props.disabled} onChange={props.useMagpie} />
          <label for={launcherID}>{labels().magpie}</label>
          <code dir="ltr">{antigravityCommands.magpie}</code>
        </div>
      </Show>
      <div class="pr-dispatch-options" data-open={open()} inert={!open()} aria-hidden={!open()} id={panel}>
        <div><Show when={mounted()}><fieldset class="pr-worker-roles" disabled={props.disabled}>
          <legend class="sr-only">{name} · {labels().access}</legend>
          <For each={props.roles}>{role => {
            const control = createUniqueId();
            return <div class="pr-choice">
              <label for={control}><RoleMark manager={role.manager} avatar={role.avatar} />{roleName(role)}</label>
              <Checkbox id={control} checked={granted(role)} disabled={props.disabled || !installed() && !granted(role)} onChange={value => toggle(role, value)} />
            </div>;
          }}</For>
          <Show when={props.writable}><p>{labels().accessHint}</p></Show>
        </fieldset></Show></div>
      </div>
    </div>;
  }}</For></div>;
}
