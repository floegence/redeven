import { createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { Button, Checkbox, Textarea } from '@floegence/floe-webapp-core/ui';
import { GitBranch, Plus } from '@floegence/floe-webapp-core/icons';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { projectExecution } from '../i18n/locales/projectExecution';
import { Dialog } from '../primitives/EnvAppModal';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { ProjectSelect } from './ProjectChrome';
import { ProjectWorkerMark, RoleMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import { effectivePreference, type ExecutionPolicy } from './ProjectExecution';
import { catalog, projectWorkerName, workerBlockReason, workerDetail, type Choice, type RoleExtensions } from './ProjectRoleExtensions';

export type ExecutionScope = { source_thread: string; baseline: string; worker: string; version: string; reason: string; expires_at_ms: number };
export type WorkItem = {
  conversation_ids?: string[];
  execution_thread_id?: string; source_thread_id?: string;
  work_item_id: string; role_id: string; repository_id: string; goal: string; acceptance_criteria: string; latest_thread_id: string;
  status: string; delivery_status?: string; assignment_status?: string; acceptance_evidence?: string;
  worker_model?: string; execution_scope?: ExecutionScope; last_run_id?: string; last_worker_agent_id?: string; has_evidence?: boolean;
  unread_update?: string; depends_on?: {work_item_id: string; last_run_id?: string}[];
  queued_worker?: {work_id:string;worker_agent_id:string};
  user_editing?: boolean; returned_sha256?: string;
  parent_work_item_id?: string; child_count?: number; verified_children?: number;
  worker_acknowledged?: boolean; reviewed_and_acknowledged?: boolean; assignment_summary?: string; role_report?: string;
};
export type DeliveryBrief = { scope: string; role: string; repository: string; goal: string; model: string; source?: string };

export function ProjectDeliveryDialog(props: {
  project: string; execution?: ExecutionPolicy; initial: DeliveryBrief; team: (ProjectRoleIdentity & RoleExtensions & { version: number })[];
  repositories: { id: string; name: string; path: string }[];
  setup: (kind: 'role' | 'repository', trigger: HTMLButtonElement) => void;
  editRole: (roleID: string, trigger: HTMLButtonElement) => void;
  close: () => void; complete: (item: WorkItem) => void;
}) {
  const i18n = useI18n();
  const displayName = useProjectRoleName();
  const form = createUniqueId();
  const layer = ENV_APP_FLOATING_LAYER.productModal + 1;
  const initial = props.initial;
  const [goal, setGoal] = createSignal(initial.goal);
  const [criteria, setCriteria] = createSignal(i18n.t('projectDelivery.check'));
  const [roleID, setRoleID] = createSignal(initial.role);
  const [repoID, setRepoID] = createSignal(initial.repository);
  const [agents, setAgents] = createSignal<Choice[]>();
  const [selected, select] = createSignal('');
  const [excluded, setExcluded] = createSignal<string[]>([]);
  const [attempt, retry] = createSignal(0);
  const [error, setError] = createSignal<EnvAppTranslationKey | 'limit'>();
  const [pending, setPending] = createSignal(false);
  const [uncertain, setUncertain] = createSignal('');
  const [review,setReview]=createSignal<{baseline:string;worker_version:string;worker_model?:string;worker_agents:string[];reason:string}>();
  const labels=()=>projectExecution[i18n.locale()];
  const message = () => {
    const key = error();
    if (key === 'limit') return labels().limit;
    return i18n.t(key ?? 'projectDelivery.model');
  };
  const locked = () => pending() || !!uncertain() || !!review();
  const members = createMemo(() => props.team.filter(member => !member.disabled));
  const member = () => members().find(role => role.id === roleID());
  const repo = () => props.repositories.find(row => row.id === repoID());
  const policy = () => effectivePreference(props.execution, roleID());
  const manual = () => policy().mode === 'instruction';
  const fixed = () => policy().mode === 'fixed';
  const workers = createMemo(() => agents()?.filter(agent => member()?.worker_agents?.includes(agent.id) && (!fixed() || policy().worker === agent.id)) ?? []);
  const eligible = createMemo(() => workers().filter(agent => agent.available && agent.task_mode === 'development'));
  const approved = () => eligible().map(agent => agent.id).filter(id => manual() ? id === selected() : fixed() || !excluded().includes(id));
  const validText = (value: string) => value.trim() && new TextEncoder().encode(value.trim()).length <= 2048;
  const valid = () => !!(member() && repo() && approved().length && initial.model && validText(goal()) && validText(criteria()));
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  createEffect(() => {
    attempt();
    const abort = new AbortController();
    onCleanup(() => abort.abort());
    select('');
    setAgents(undefined);
    void catalog('worker_agents', props.project, abort.signal).then(rows => {
      if (!abort.signal.aborted) setAgents(rows);
    }).catch(() => { if (!abort.signal.aborted) setAgents([]); });
  });
  async function submit() {
    if (pending() || (!uncertain() && !valid())) return;
    const project = props.project;
    const preview=review();
    const body = uncertain() || JSON.stringify(preview ? {...preview,reason:undefined,native_permissions:true} : {client_request_id: crypto.randomUUID(), role_id: roleID(), role_version: member()?.version,
      source_request_id: initial.source, repository_id: repoID(), model_id: initial.model, goal: goal().trim(), acceptance_criteria: criteria().trim(), worker_agents: approved()});
    setPending(true);
    setError(undefined);
    try {
      if(!preview) {
        const response=await fetchSessionJSON<NonNullable<ReturnType<typeof review>>>(`/_redeven_proxy/api/projects/${project}/channel-preview`,{method:'POST',headers:{'X-Redeven-Project-ID':project},signal:lifetime.signal,body});
        if(!response.baseline || !response.worker_version || response.worker_agents.length!==1 || !approved().includes(response.worker_agents[0])) throw new Error('Invalid preview');
        if(!lifetime.signal.aborted)setReview(response);
        return;
      }
      const item = await fetchSessionJSON<WorkItem>(`/_redeven_proxy/api/projects/${project}/deliveries`, {
        method: 'POST', headers: {'X-Redeven-Project-ID': project}, signal: lifetime.signal, body,
      });
      if (!item?.work_item_id || !item.latest_thread_id || item.worker_model !== preview.worker_model) throw new Error('Missing delivery receipt');
      if (!lifetime.signal.aborted) props.complete(item);
    } catch (reason) {
      if (lifetime.signal.aborted) return;
      const status = Number((reason as {status?: number})?.status);
      if (uncertain() || preview && ![400,403,404,409,422,424,429].includes(status)) {
        setUncertain(body);
        setError('projectDelivery.unknown');
      } else {
        setReview();
        const code = (reason as {code?: string}).code;
        if (status === 424) {
          setError(workerBlockReason(code));
          retry(value => value + 1);
        } else setError(status === 429 ? 'limit' : status === 422 ? 'projectDelivery.invalidRepo' : 'projects.writeFailed');
      }
    } finally { setPending(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !pending()) props.close(); }} class="max-w-xl"
    title={i18n.t('projectDelivery.title')} closeLabel={i18n.t('common.actions.close')}
    footer={<>
      <Button variant="ghost" size="sm" disabled={pending()} onClick={()=>review() && !uncertain()?setReview():props.close()}>{i18n.t(uncertain() ? 'common.actions.close' : 'common.actions.cancel')}</Button>
      <Button size="sm" form={form} type="submit" loading={pending()} disabled={pending() || (!uncertain() && !valid())}>{!review()?labels().review:i18n.t(uncertain() ? 'common.actions.retry' : 'projectDelivery.confirm')}</Button>
    </>}>
    <form id={form} onSubmit={event => {event.preventDefault(); void submit();}}>
      <fieldset class="pr-brief" disabled={locked()}>
        <Show when={initial.source}><p>{i18n.t('projectChannels.external')}</p></Show>
        <label>{i18n.t('projectDelivery.goal')}<Textarea rows={2} required data-floe-autofocus value={goal()} onInput={event => setGoal(event.currentTarget.value)} /></label>
        <label>{i18n.t('projectChrome.criteria')}<Textarea rows={2} required value={criteria()} onInput={event => setCriteria(event.currentTarget.value)} /></label>
        <Show when={(goal().trim() && !validText(goal())) || (criteria().trim() && !validText(criteria()))}><p role="alert">{i18n.t('projectDelivery.length')}</p></Show>
        <div class="pr-brief-selects">
          <div><div class="pr-brief-label">{i18n.t('projects.roles')}<Show when={!initial.source} fallback={<span class="h-8" />}><Button type="button" size="sm" variant="ghost" onClick={event => props.setup('role',event.currentTarget)}><Plus size={13} />{i18n.t('projects.addRole')}</Button></Show></div>
            <ProjectSelect ariaLabel={i18n.t('projects.roles')} value={roleID()} zIndex={layer} disabled={locked() || !!initial.source} onChange={id => { setRoleID(id); select(''); setExcluded([]); setError(undefined); }}
              options={members().map(role => ({value:role.id,label:displayName(role)}))}
              renderOption={option => { const role = members().find(row => row.id === option.value); return <span class="pr-template-option"><RoleMark manager={role?.manager} avatar={role?.avatar} />{option.label}</span>; }} />
          </div>
          <div><div class="pr-brief-label">{i18n.t('projects.repositoryContext')}<Button type="button" size="sm" variant="ghost" onClick={event => props.setup('repository',event.currentTarget)}><Plus size={13} />{i18n.t('projects.addRepo')}</Button></div>
            <ProjectSelect ariaLabel={i18n.t('projects.repositoryContext')} value={repoID()} zIndex={layer} disabled={locked() || !props.repositories.length}
              placeholder={i18n.t('projectDelivery.choose')} onChange={id => { setRepoID(id); setError(undefined); }}
              options={props.repositories.map(row => ({value:row.id,label:row.name,description:row.path}))} />
          </div>
        </div>
        <Show when={repo()}>{row => <div class="pr-brief-path"><GitBranch size={14} /><code>{row().path}</code></div>}</Show>
        <div class="pr-brief-scope" aria-live="polite">
          <Show when={!review()}>
            <div><strong>{labels().worker}</strong>
              <Show when={agents()} fallback={i18n.t('common.status.loading')}>
                <Show when={eligible().length} fallback={<>
                  <Show when={member()}><Button type="button" size="sm" variant="outline" onClick={event => props.editRole(roleID(),event.currentTarget)}>{i18n.t('projects.editRole')}</Button></Show>
                  <Button type="button" size="sm" variant="ghost" onClick={() => retry(value => value+1)}>{i18n.t('common.actions.retry')}</Button>
                </>}>
                  <Show when={manual()} fallback={
                    <For each={eligible()}>{agent => {
                      const id = createUniqueId();
                      return <span><Checkbox id={id} checked={approved().includes(agent.id)} disabled={locked() || fixed()}
                        onChange={checked => setExcluded(current => checked ? current.filter(key => key !== agent.id) : [...current,agent.id])} />
                        <label class="pr-brief-agent" for={id}><ProjectWorkerMark agent={agent.id} />{agent.name}</label></span>;
                    }}</For>
                  }>
                    <div class="pr-worker-picker">
                      <ProjectSelect ariaLabel={labels().worker} placeholder={labels().chooseWorker} value={selected()} disabled={locked()} zIndex={layer}
                        onChange={id => { select(id); setError(undefined); }} options={eligible().map(agent => ({ value: agent.id, label: agent.name }))}
                        renderOption={option => <span class="pr-template-option"><ProjectWorkerMark agent={option.value} />{option.label}</span>} />
                      <Show when={selected()}><span class="pr-worker-glyph" aria-hidden="true"><ProjectWorkerMark agent={selected()} /></span></Show>
                    </div>
                  </Show>
                </Show>
              </Show>
            </div>
            <Show when={manual() && eligible().length}><p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{policy().instruction}</p></Show>
            <Show when={agents() && !eligible().length}>
              <p>{i18n.t('projectDelivery.noWorker')}</p>
              <For each={workers()}>{agent => <p>{agent.name} · {i18n.t(workerDetail(agent) ?? 'projectRole.unavailable')}</p>}</For>
            </Show>
          </Show>
          <Show when={review()}>{current => <div class="pr-application">
            <span><ProjectWorkerMark agent={current().worker_agents[0]} /><strong>{projectWorkerName(current().worker_agents[0])}</strong>{current().worker_agents[0] !== 'redi' && current().worker_version} · {current().worker_model || labels().agentDefault}</span>
            <code>{current().baseline.slice(0,12)} · {i18n.t('shell.nav.flower')} · {initial.model}</code><p>{current().worker_agents[0] === 'redi' ? labels().rediScope : i18n.t('projectRole.nativeAccess')}</p>
          </div>}</Show>
          <p>{i18n.t('projectReview.scope')}</p>
        </div>
      </fieldset>
      <Show when={!initial.model || error()}><p role="alert" class="mt-2 text-xs text-destructive">{message()}</p></Show>
    </form>
  </Dialog>;
}
