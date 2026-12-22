import { createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, Show } from 'solid-js';
import { Bot, Cpu, MessageSquare, ShieldCheck } from '@floegence/floe-webapp-core/icons';
import { useEnvContext } from './EnvContext';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { useI18n } from '../i18n';
import { projectExecution, roleModelText } from '../i18n/locales/projectExecution';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectSelect } from './ProjectChrome';
import { ProjectWorkerMark } from './ProjectIdentity';
import { catalog, developmentWorkers, projectWorkerName, workerDetail, type Choice } from './ProjectRoleExtensions';

export type RoleModels = { chat_model_id: string; worker_agent_id: string; worker_model: string; revision: number };
export const emptyRoleModels = (agent = 'redi'): RoleModels => ({
  chat_model_id: '',
  worker_agent_id: agent,
  worker_model: '',
  revision: 0,
});
export function roleModels(role?: { models?: RoleModels; worker_agents?: string[] }) {
  return role?.models ?? emptyRoleModels(!role ? 'redi' : role.worker_agents?.length === 1 ? role.worker_agents[0] : '');
}
// The directory owns display names. Keep the exact ID for search, selection and storage.
export function useRoleModelLabel() {
  const resource = useEnvContext().flowerModelReadResource;
  const [labels, setLabels] = createSignal<ReadonlyMap<string, string>>();
  if (resource)
    onCleanup(
      resource.subscribe((directory) => {
        setLabels(new Map(directory.models.map((entry) => [entry.id, entry.label])));
      }),
    );
  return (id: string) => {
    const label = labels()?.get(id) || id;
    return label.replace(/^prov_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\//i, '');
  };
}
const editAgent = ':change-agent';

export function WorkerModelSelect(props: {
  id?: string;
  project: string;
  worker: string;
  model?: string;
  disabled: boolean;
  available: boolean;
  explicit?: boolean;
  chat?: boolean;
  popupClass?: string;
  quick?: (trigger: HTMLButtonElement) => void;
  initial?: string;
  change: (model: string) => void;
}) {
  const i18n = useI18n();
  const labels = () => projectExecution[i18n.locale()];
  const copy = () => roleModelText[i18n.locale()];
  const roleLabel = useRoleModelLabel();
  const display = (id: string) => (props.worker === 'redi' ? roleLabel(id) : id);
  let control: HTMLButtonElement | undefined;
  const [models, setModels] = createSignal<string[]>();
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const [open, setOpen] = createSignal(false);
  const ready = createMemo(() => props.available && !props.disabled);
  const claude = () => props.worker === 'claude_code';
  const error = () => {
    if (!failed()) return models()?.length === 0 ? labels().modelsEmpty : undefined;
    if (props.worker === 'antigravity') return labels().agyError;
    if (claude()) return labels().claudeError;
    return labels().modelsFailed;
  };
  const options = createMemo(() => {
    const selected = props.model;
    const ids = models() ?? [];
    const custom = query().trim();
    // Keep an explicit alias usable even when the SDK only lists model families.
    const alias =
      props.available &&
      claude() &&
      custom.length <= 256 &&
      /^[A-Za-z0-9_][A-Za-z0-9_.:+@-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.:+@-]*)*(?:\[[A-Za-z0-9]+\])?$/.test(custom);
    const choices = [
      ...(props.worker !== 'redi' && !props.chat && !props.explicit ? [{ value: '', label: labels().agentDefault }] : []),
      ...(selected && !ids.includes(selected) ? [{ value: selected, label: selected, disabled: true }] : []),
      ...ids.map((id) => ({ value: id, label: id })),
      ...(alias && selected !== custom && !ids.includes(custom)
        ? [{ value: custom, label: custom, description: labels().modelAlias }]
        : []),
    ];
    const options = choices.map((item) => ({
      ...item,
      label:
        props.quick && item.value === (selected ?? '')
          ? projectWorkerName(props.worker) + ' · ' + display(item.label)
          : display(item.label),
      keywords: [item.value],
    }));
    return props.quick ? [...options, { value: editAgent, label: copy().change }] : options;
  });
  let request: AbortController | undefined;
  function reset() {
    request?.abort();
    request = undefined;
    setModels();
    setFailed(false);
    setLoading(false);
  }
  createEffect(
    on(
      () => [props.project, props.worker],
      () => {
        reset();
        setQuery('');
      },
      { defer: true },
    ),
  );
  // A saved choice lets the picker open while CLI detection is still pending.
  createEffect(
    on([ready, open], ([available, visible]) => {
      if (!available) reset();
      if (available && visible && !models()?.length) void load();
    }),
  );
  onCleanup(() => request?.abort());
  async function load() {
    if (!ready() || loading()) return;
    setFailed(false);
    setLoading(true);
    request = new AbortController();
    const { signal } = request;
    try {
      const result = await fetchSessionJSON<{ models: string[] }>(
        `/_redeven_proxy/api/projects/${props.project}/workers/${props.worker}/model-options`,
        { method: 'POST', headers: { 'X-Redeven-Project-ID': props.project }, signal },
      );
      if (!signal.aborted) setModels(result.models);
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }
  return (
    <div class="pr-worker-picker" title={props.model || props.initial} classList={{ 'pr-quick-model': !!props.quick }}>
      <Show when={props.quick}>
        <span class="pr-worker-glyph">
          <ProjectWorkerMark agent={props.worker} />
        </span>
      </Show>
      <ProjectSelect
        id={props.id}
        popupClass={props.quick ? 'pr-quick-options ' + props.popupClass : 'pr-model-options'}
        ref={(el) => {
          control = el as HTMLButtonElement;
        }}
        zIndex={props.quick ? ENV_APP_FLOATING_LAYER.flowerContextBase + 20 : ENV_APP_FLOATING_LAYER.productModal + 2}
        ariaLabel={props.chat ? copy().chat : projectWorkerName(props.worker) + ' · ' + copy().worker}
        placeholder={
          props.quick
            ? projectWorkerName(props.worker) + ' · ' + (props.initial ? display(props.initial) : copy().choose)
            : props.initial
              ? display(props.initial)
              : copy().choose
        }
        value={props.model ?? ''}
        options={options()}
        disabled={props.disabled || (!props.available && !props.model)}
        loading={loading()}
        error={!loading() && props.available ? error() : undefined}
        onRetry={() => void load()}
        search={{ label: labels().searchModels, placeholder: claude() ? labels().modelAlias : labels().searchModels }}
        onQueryChange={setQuery}
        onOpenChange={(value) => {
          setQuery('');
          setOpen(value);
        }}
        onChange={(value) => {
          if (value === editAgent && control) props.quick?.(control);
          else if (value !== editAgent) props.change(value);
        }}
        renderOption={(option) => (
          <span class="pr-model-id">
            {option.value === editAgent ? option.label : display(option.value) || labels().agentDefault}
            <Show when={display(option.value) !== option.value}>
              <small>{option.value}</small>
            </Show>
            <Show when={option.description}>
              <small>{option.description}</small>
            </Show>
          </span>
        )}
      />
    </div>
  );
}

export function RoleModelFields(props: {
  project: string;
  value: RoleModels;
  original?: RoleModels;
  unbound?: boolean;
  current?: string;
  locked?: string;
  disabled: boolean;
  change: (next: RoleModels, grant?: boolean) => void;
}) {
  const i18n = useI18n();
  const copy = () => roleModelText[i18n.locale()];
  const labels = () => projectExecution[i18n.locale()];
  const [agents, setAgents] = createSignal<Choice[]>();
  const [attempt, retry] = createSignal(0);
  const [failed, fail] = createSignal(false);
  const worker = () => props.value.worker_agent_id;
  const field = createUniqueId();
  const profile = (id: string) => agents()?.find((item) => item.id === id);
  const available = (id: string) => id === 'redi' || (!!profile(id)?.available && profile(id)?.task_mode === 'development');
  createEffect(() => {
    attempt();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    fail(false);
    void catalog('worker_agents', props.project, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setAgents(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
  });
  const options = createMemo(() => [
    ...developmentWorkers.map((id) => {
      const item = profile(id);
      const detail = item && workerDetail(item);
      return {
        value: id,
        label: projectWorkerName(id),
        disabled: !available(id) || (!!props.locked && id !== props.locked),
        description: id === 'redi' ? labels().builtin : detail ? i18n.t(detail) : item?.version,
      };
    }),
    { value: '', label: copy().none },
  ]);
  function selectAgent(agent: string) {
    if (worker() === agent && !props.unbound) return;
    const model =
      agent === props.original?.worker_agent_id
        ? props.original.worker_model
        : agent === 'redi'
          ? props.value.chat_model_id || props.current || ''
          : '';
    props.change({ ...props.value, worker_agent_id: agent, worker_model: model }, true);
  }
  return (
    <section class="pr-model-fields">
      <h3>{copy().models}</h3>
      <div class="pr-model-rows">
        <div class="pr-model-row">
          <label for={field + '-chat'}>
            <MessageSquare size={15} />
            {copy().chat}
          </label>
          <WorkerModelSelect
            id={field + '-chat'}
            chat
            project={props.project}
            worker="redi"
            available
            disabled={props.disabled}
            model={props.value.chat_model_id}
            initial={props.current || copy().current}
            change={(chat) =>
              props.change({
                ...props.value,
                chat_model_id: chat,
                worker_model:
                  worker() === 'redi' && !props.value.worker_model
                    ? props.value.chat_model_id || props.current || chat
                    : props.value.worker_model,
              })
            }
          />
        </div>
        <div class="pr-model-row">
          <label for={field + '-agent'}>
            <Show when={worker()} fallback={<Bot size={15} />}>
              <ProjectWorkerMark agent={worker()} />
            </Show>
            {copy().agent}
          </label>
          <div class="pr-worker-picker">
            <ProjectSelect
              id={field + '-agent'}
              popupClass="pr-model-options"
              ariaLabel={copy().agent}
              zIndex={ENV_APP_FLOATING_LAYER.productModal + 2}
              placeholder={copy().select}
              value={props.unbound ? ':unbound' : worker()}
              options={options()}
              disabled={props.disabled}
              loading={!agents() && !failed()}
              error={failed() ? i18n.t('projectRole.unavailable') : undefined}
              onRetry={() => retry((v) => v + 1)}
              onChange={selectAgent}
              renderOption={(item) => (
                <span class="pr-agent-option">
                  <Show when={item.value}>
                    <ProjectWorkerMark agent={item.value} />
                  </Show>
                  {item.label}
                  <small>{item.description}</small>
                </span>
              )}
            />
          </div>
        </div>
        <Show when={worker()} keyed>
          {(id) => (
            <div class="pr-model-row pr-worker-field">
              <label for={field + '-execution'}>
                <Cpu size={15} />
                {copy().worker}
              </label>
              <WorkerModelSelect
                id={field + '-execution'}
                project={props.project}
                worker={id}
                explicit={id !== props.original?.worker_agent_id}
                available={available(id)}
                disabled={props.disabled}
                initial={id === 'redi' ? props.value.chat_model_id || props.current || copy().current : undefined}
                model={props.value.worker_model}
                change={(model) => props.change({ ...props.value, worker_model: model })}
              />
            </div>
          )}
        </Show>
      </div>
      <Show when={worker()}>
        <p class="pr-model-scope">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>
            {worker() === 'redi'
              ? labels().rediScope
              : i18n.t('projectReview.cliIdentity') + ' ' + i18n.t('projectRole.nativeAccess')}
          </span>
        </p>
      </Show>
      <Show when={props.original && props.original.worker_agent_id !== worker() && worker()}>
        <p role="status">{copy().changed}</p>
      </Show>
    </section>
  );
}
