import { createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { Button, Input, SegmentedControl, Textarea } from '@floegence/floe-webapp-core/ui';
import { Cpu, Layers, Settings } from '@floegence/floe-webapp-core/icons';
import { ArrowRight, Gauge, LockKeyhole, TextCursorInput, Workflow } from 'lucide-solid';
import { useI18n } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { projectExecution } from '../i18n/locales/projectExecution';
import { ProjectSelect } from './ProjectChrome';
import { ProjectWorkerMark, RoleMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import { catalog, developmentWorkers, projectWorkerName, workerDetail, type Choice, type RoleExtensions } from './ProjectRoleExtensions';

type Preference = { mode: 'auto' | 'prefer' | 'fixed' | 'instruction'; worker?: string; instruction?: string };
type Role = ProjectRoleIdentity & RoleExtensions;
export type ExecutionPolicy = { worker_models?: Record<string, string>; default: Preference; roles: Record<string, Preference>; concurrent: number; per_day: number };
const defaults: ExecutionPolicy = { default: { mode: 'auto' }, roles: {}, concurrent: 8, per_day: 0 };
const instructionLimit = 280;
const claudeModelID = /^[A-Za-z0-9_][A-Za-z0-9_.:+@-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.:+@-]*)*(?:\[[A-Za-z0-9]+\])?$/;
function invalidClaudeModel(model?: string) {
  return !!model && (model.length > 256 || !claudeModelID.test(model));
}

export function effectivePreference(policy: ExecutionPolicy = defaults, roleID?: string) {
  return !roleID || policy.default.mode === 'fixed' ? policy.default : policy.roles?.[roleID] ?? policy.default;
}

function invalidInstruction(pref?: Preference) {
  return pref?.mode === 'instruction' && (!pref.instruction?.trim() || Array.from(pref.instruction).length > instructionLimit);
}

function samePreference(a?: Preference, b?: Preference) {
  return a?.mode === b?.mode && a?.worker === b?.worker && a?.instruction === b?.instruction;
}

function WorkerModelSelect(props: {
  project: string; worker: string; model?: string; disabled: boolean; available: boolean; warning?: string;
  change: (model: string) => void;
}) {
  const i18n = useI18n();
  const labels = () => projectExecution[i18n.locale()];
  const [models, setModels] = createSignal<string[]>();
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  const name = () => projectWorkerName(props.worker);
  const inputID = createUniqueId();
  const invalid = () => props.worker === 'claude_code' && invalidClaudeModel(props.model);
  const error = () => failed() ? labels().modelsFailed : models()?.length === 0 ? labels().modelsEmpty : undefined;
  const options = createMemo(() => {
    const selected = props.model;
    const ids = models() ?? [];
    return [
      { value: '', label: labels().agentDefault },
      ...(selected && !ids.includes(selected) ? [{ value: selected, label: selected, disabled: true }] : []),
      ...ids.map(id => ({ value: id, label: id })),
    ];
  });
  async function load() {
    if (props.disabled || !props.available || loading()) return;
    setFailed(false);
    setLoading(true);
    const { signal } = controller;
    try {
      const result = await fetchSessionJSON<{ models: string[] }>(
        `/_redeven_proxy/api/projects/${props.project}/workers/${props.worker}/models`,
        { method: 'POST', headers: { 'X-Redeven-Project-ID': props.project }, signal },
      );
      if (!signal.aborted) setModels(result.models);
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }
  return <div class="pr-dispatch">
    <div class="pr-worker-model">
      <span class="pr-dispatch-source"><ProjectWorkerMark agent={props.worker} />{name()}</span>
      <div class="pr-worker-picker">
        <Show when={props.worker === 'claude_code'} fallback={
          <ProjectSelect ariaLabel={name() + ' · ' + labels().models} value={props.model ?? ''} options={options()}
            disabled={props.disabled || !props.available && !props.model} loading={loading()}
            error={!loading() && props.available ? error() : undefined} onRetry={() => void load()}
            search={{ label: labels().searchModels, placeholder: labels().searchModels }}
            onOpenChange={open => { if (open && !models()?.length) void load(); }} onChange={props.change}
            renderOption={option => <span class="pr-model-id">{option.label}</span>} />
        }>
          <Input aria-label={name() + ' · ' + labels().modelAlias} placeholder={labels().agentDefault} title={labels().modelAlias}
            value={props.model ?? ''} disabled={props.disabled || !props.available && !props.model}
            aria-invalid={invalid()} aria-describedby={invalid() ? inputID : undefined} autocomplete="off" spellcheck={false}
            onInput={event => props.change(event.currentTarget.value.trim())} />
        </Show>
      </div>
    </div>
    <Show when={invalid()}><p id={inputID} role="alert" class="pr-dispatch-warning">{labels().invalidModel}</p></Show>
    <Show when={props.warning}><p class="pr-dispatch-warning">{props.warning}</p></Show>
    <Show when={props.model && models() && !models()?.includes(props.model!)}>
      <p class="pr-dispatch-warning" role="alert">{props.model} · {i18n.t('projectRole.unavailable')}</p>
    </Show>
  </div>;
}

export function ProjectExecution(props: {
  project: string; current?: ExecutionPolicy; roles: Role[];
  busy: boolean; writable: boolean; save: (policy: ExecutionPolicy) => Promise<boolean>;
  editRole: (id: string, trigger: HTMLButtonElement) => void;
}) {
  const i18n = useI18n();
  const labels = () => projectExecution[i18n.locale()];
  const name = useProjectRoleName();
  const [draft, edit] = createSignal<ExecutionPolicy>();
  const drafts = new Map<string, string>();
  function reset() {
    drafts.clear();
    edit();
  }
  const [workers, setWorkers] = createSignal<Choice[]>();
  const [failed, setFailed] = createSignal(false);
  const [attempt, retry] = createSignal(0);
  const current = () => props.current ?? defaults;
  const policy = () => draft() ?? current();
  const enabled = createMemo(() => props.roles.filter(role => !role.disabled));
  const locked = () => policy().default.mode === 'fixed';
  const disabled = () => !props.writable || props.busy;
  const invalid = () => invalidClaudeModel(policy().worker_models?.claude_code) || invalidInstruction(policy().default) || !locked() && enabled().some(role => {
    const preference = policy().roles?.[role.id];
    return invalidInstruction(preference) || preference?.worker && !role.worker_agents?.includes(preference.worker);
  });
  const changed = () => draft() && (!samePreference(policy().default, current().default)
    || developmentWorkers.some(id => policy().worker_models?.[id] !== current().worker_models?.[id])
    || policy().concurrent !== current().concurrent || policy().per_day !== current().per_day
    || enabled().some(role => !samePreference(policy().roles?.[role.id], current().roles?.[role.id])));
  const descriptionID = createUniqueId();
  const modeID = createUniqueId();
  const hintID = createUniqueId();
  const hasInstruction = () => policy().default.mode === 'instruction' || !locked() && enabled().some(role => policy().roles?.[role.id]?.mode === 'instruction');
  const rankingID = createUniqueId();
  const hasRanking = () => policy().default.mode === 'auto' || !locked() && enabled().some(role => policy().roles?.[role.id]?.mode === 'auto');
  const hasSelection = () => !!policy().default.worker || enabled().some(role => policy().roles?.[role.id]?.worker);
  const authorized = (id: string) => enabled().some(role => role.worker_agents?.includes(id));
  const modelWorkers = createMemo(() => developmentWorkers.filter(id => authorized(id) || current().worker_models?.[id]));
  function chooseModel(worker: string, model: string) {
    const worker_models = { ...policy().worker_models };
    if (model) worker_models[worker] = model;
    else delete worker_models[worker];
    edit({ ...policy(), worker_models });
  }

  createEffect(() => {
    attempt();
    if (!props.writable) return;
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    setFailed(false);
    void catalog('worker_agents', props.project, controller.signal)
      .then(items => { if (!controller.signal.aborted) setWorkers(items); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
  });

  function route(role?: Role) {
    const source = () => role ? name(role) : labels().projectDefault;
    const own = () => role ? policy().roles?.[role.id] : policy().default;
    const fixedByProject = () => !!role && locked();
    const effective = () => effectivePreference(policy(), role?.id);
    const allowed = (id: string) => !role || role.worker_agents?.includes(id);
    const excluded = () => {
      const worker = effective().worker;
      return worker && !allowed(worker);
    };
    const configured = () => developmentWorkers.some(allowed);
    const candidates = () => developmentWorkers.filter(id => role ? allowed(id) : authorized(id));
    const profileFor = (id: string) => workers()?.find(item => item.id === id);
    function warning(id: string) {
      if (!allowed(id)) return labels().excluded;
      const profile = profileFor(id);
      if (profile && (!profile.available || profile.task_mode !== 'development')) return i18n.t(workerDetail(profile) ?? 'projectRole.unavailable');
    }
    const options = () => {
      const choices: { value: string; label: string; description?: string }[] = [];
      if (role) {
        const worker = policy().default.worker;
        const inherited = policy().default.mode === 'instruction' ? labels().instruction : worker && allowed(worker) ? projectWorkerName(worker) : '';
        choices.push({ value: 'inherit', label: inherited ? labels().inherit + ' · ' + inherited : labels().inherit, description: policy().default.mode === 'auto' ? labels().auto : undefined });
      }
      choices.push({ value: 'auto', label: labels().auto });
      choices.push({ value: 'instruction', label: labels().instruction });
      for (const id of developmentWorkers) {
        if (!allowed(id) && own()?.worker !== id) continue;
        const profile = profileFor(id);
        const detail = profile && workerDetail(profile);
        choices.push({ value: id, label: projectWorkerName(id), description: warning(id) ?? (detail ? i18n.t(detail) : profile?.version) });
      }
      return choices;
    };
    function update(preference?: Preference) {
      if (disabled() || fixedByProject()) return;
      if (!role) {
        if (preference) edit({ ...policy(), default: preference });
        return;
      }
      const roles = { ...policy().roles };
      if (preference) roles[role.id] = preference;
      else delete roles[role.id];
      edit({ ...policy(), roles });
    }
    function choose(value: string) {
      const id = role?.id ?? '';
      if (own()?.mode === 'instruction') drafts.set(id, own()?.instruction ?? '');
      if (value === 'inherit') return update();
      if (value === 'auto') return update({ mode: 'auto' });
      if (value === 'instruction') return update({ mode: 'instruction', instruction: drafts.get(id) ?? '' });
      update({ worker: value, mode: own()?.mode === 'fixed' ? 'fixed' : 'prefer' });
    }
    const explicit = () => !fixedByProject() && own()?.worker;
    const byDescription = () => !fixedByProject() && own()?.mode === 'instruction';
    const instruction = () => own()?.instruction ?? '';
    const length = () => Array.from(instruction()).length;
    const helpID = createUniqueId();
    // Keep an opened control mounted through collapse so a quick reversal continues its transition.
    const showMode = createMemo(seen => seen || !!explicit(), false);
    const showInstruction = createMemo(seen => seen || byDescription(), false);
    const notice = () => {
      const worker = explicit();
      if (worker) return warning(worker);
      if (configured() && excluded()) return labels().excluded;
    };
    function changeMode(mode: string) {
      const worker = explicit();
      if (worker) update({ worker, mode: mode === 'fixed' ? 'fixed' : 'prefer' });
    }
    function navigate(event: KeyboardEvent & { currentTarget: HTMLDivElement }) {
      if (event.defaultPrevented || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const fixed = event.key === 'End' || (event.key !== 'Home' && own()?.mode !== 'fixed');
      changeMode(fixed ? 'fixed' : 'prefer');
      event.currentTarget.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus();
    }
    const showPicker = () => !fixedByProject() && (configured() || !!own());
    const editLabel = () => i18n.t('projects.editRole') + ' · ' + source();
    return <div class="pr-dispatch" classList={{ 'pr-dispatch--default': !role }}>
      <div class="pr-dispatch-line">
        <div class="pr-dispatch-source">
          {role ? <RoleMark avatar={role.avatar} manager={role.manager} /> : <Layers size={17} />}
          <span dir="auto">{source()}</span>
        </div>
        <ArrowRight class="pr-dispatch-arrow" size={16} aria-hidden="true" />
        <div class="pr-dispatch-target">
          <Show when={showPicker()} fallback={
            <span class="pr-dispatch-status">
              <Show when={configured() && fixedByProject()} fallback={labels().unconfigured}>
                <LockKeyhole size={13} />{projectWorkerName(policy().default.worker!)}
              </Show>
            </span>
          }>
            <div class="pr-worker-picker">
              <ProjectSelect ariaLabel={source() + ' · ' + labels().worker} ariaDescribedBy={effective().mode === 'auto' ? descriptionID + ' ' + rankingID : descriptionID}
                value={own()?.worker ?? own()?.mode ?? 'inherit'} options={options()} disabled={disabled()} onChange={choose}
                renderOption={option => <span class="pr-agent-option">
                  {option.value === 'inherit' ? <Layers size={15} /> : option.value === 'auto' ? <Cpu size={15} /> : option.value === 'instruction' ? <TextCursorInput size={15} /> : <ProjectWorkerMark agent={option.value} />}
                  <span>{option.label}<Show when={option.description}><small>{option.description}</small></Show></span>
                </span>} />
              <Show when={explicit()}>{worker => <span class="pr-worker-glyph" aria-hidden="true"><ProjectWorkerMark agent={worker()} /></span>}</Show>
              <Show when={byDescription()}><span class="pr-worker-glyph" aria-hidden="true"><TextCursorInput size={15} /></span></Show>
            </div>
          </Show>
          <Show when={role && props.writable && (!configured() || excluded())}>
            <button type="button" class="pr-icon" aria-label={editLabel()} title={editLabel()} disabled={props.busy}
              onClick={event => props.editRole(role!.id, event.currentTarget)}><Settings size={15} /></button>
          </Show>
        </div>
      </div>
      <div class="pr-dispatch-options" data-open={!!explicit()} inert={!explicit()}>
        <div><Show when={showMode()}>
          <div class="pr-dispatch-mode">
            <SegmentedControl role="radiogroup" size="sm" aria-label={source() + ' · ' + projectWorkerName(own()?.worker ?? '')} aria-describedby={modeID}
              options={[{ value: 'prefer', label: labels().prefer }, { value: 'fixed', label: labels().fixed }]}
              value={own()?.mode === 'fixed' ? 'fixed' : 'prefer'} disabled={!explicit() || disabled()} onChange={changeMode} onKeyDown={navigate} />
          </div>
        </Show></div>
      </div>
      <div class="pr-dispatch-options" data-open={byDescription()} inert={!byDescription()}>
        <div><Show when={showInstruction()}>
          <div class="pr-route-instruction">
            <Textarea rows={2} required disabled={!byDescription() || disabled()} aria-label={source() + ' · ' + labels().instruction}
              aria-describedby={helpID + ' ' + hintID} aria-invalid={invalidInstruction(own())} placeholder={labels().example} value={instruction()}
              onInput={event => update({ mode: 'instruction', instruction: event.currentTarget.value })} />
            <div id={helpID} class="pr-instruction-help">
              <span class="pr-instruction-workers">
                <For each={candidates()} fallback={labels().unconfigured}>{id =>
                  <span title={warning(id)}><ProjectWorkerMark agent={id} />{projectWorkerName(id)}</span>
                }</For>
              </span>
              <span classList={{ 'text-destructive': length() > instructionLimit }}>{length()} / {instructionLimit}</span>
            </div>
            <Show when={byDescription() && instruction() && invalidInstruction(own())}><small role="alert" class="text-destructive">{labels().invalidInstruction}</small></Show>
          </div>
        </Show></div>
      </div>
      <Show when={notice()}>{text => <p class="pr-dispatch-warning">{text()}</p>}</Show>
    </div>;
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (!changed() || disabled() || invalid()) return;
    const roles: Record<string, Preference> = {};
    if (!locked()) {
      for (const role of enabled()) {
        const preference = policy().roles?.[role.id];
        if (preference) roles[role.id] = preference;
      }
    }
    void props.save({ ...policy(), roles }).then(saved => { if (saved) reset(); });
  }

  return <form class="pr-policy" onSubmit={save}>
    <section>
      <h2><Workflow size={16} />{labels().title}</h2>
      <p id={descriptionID}>{labels().delegation}</p>
      <div class="pr-dispatch-list">
        {route()}
        <Show when={locked() && Object.keys(policy().roles ?? {}).length}>
          <p role="alert" class="pr-dispatch-warning">{labels().clearOverrides}</p>
        </Show>
        <Show when={enabled().length}>
          <div class="pr-dispatch-line pr-dispatch-labels"><span>{labels().sender}</span><span>{labels().worker}</span></div>
          <For each={enabled()}>{role => route(role)}</For>
        </Show>
      </div>
      <Show when={failed() && props.writable}><div role="alert" class="pr-dispatch-retry">{i18n.t('projectRole.workers')} · {i18n.t('projectRole.unavailable')}
        <Button type="button" size="sm" variant="outline" onClick={() => retry(value => value + 1)}>{i18n.t('common.actions.retry')}</Button>
      </div></Show>
      <p class="pr-dispatch-note">
        <Show when={hasRanking()}><span id={rankingID}>{labels().ranking} </span></Show>
        <Show when={hasInstruction()}><span id={hintID}>{labels().hint} </span></Show>
        <Show when={hasSelection()}><span id={modeID}>{labels().policy} </span></Show>
      </p>
    </section>
    <Show when={modelWorkers().length}>
      <section>
        <h2><Cpu size={16} />{labels().models}</h2>
        <div class="pr-dispatch-list">
          <For each={modelWorkers()}>{id => {
            const profile = () => workers()?.find(item => item.id === id);
            const available = () => authorized(id) && profile()?.available && profile()?.task_mode === 'development';
            const warning = () => {
              const item = profile();
              if (item && authorized(id) && !available()) return i18n.t(workerDetail(item) ?? 'projectRole.unavailable');
            };
            return <WorkerModelSelect project={props.project} worker={id} model={policy().worker_models?.[id]}
              available={!!available()} warning={warning()} disabled={disabled()} change={model => chooseModel(id, model)} />;
          }}</For>
        </div>
        <p class="pr-dispatch-note">{i18n.t('projectReview.cliIdentity')} {i18n.t('projectRole.nativeAccess')}</p>
      </section>
    </Show>
    <section>
      <h2><Gauge size={16} />{labels().limits}</h2>
      <div class="pr-limits">
        <label>{labels().concurrent}<Input required type="number" min={1} max={8} disabled={disabled()} value={policy().concurrent}
          onInput={event => edit({ ...policy(), concurrent: event.currentTarget.valueAsNumber })} /></label>
        <label>{labels().starts}<Input required type="number" min={0} max={10000} disabled={disabled()} value={policy().per_day}
          onInput={event => edit({ ...policy(), per_day: event.currentTarget.valueAsNumber })} /></label>
      </div>
    </section>
    <Show when={changed() && props.writable}><footer>
      <Button type="button" size="sm" variant="ghost" disabled={props.busy} onClick={reset}>{i18n.t('common.actions.cancel')}</Button>
      <Button size="sm" type="submit" disabled={invalid()} loading={props.busy}>{i18n.t('common.actions.save')}</Button>
    </footer></Show>
  </form>;
}
