import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ChevronLeft, GitBranch, Plus } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { projectDevelopment } from '../i18n/locales/projectDevelopment';
import { projectAnswers } from '../i18n/locales/projectAnswers';
import { projectExecution } from '../i18n/locales/projectExecution';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectSelect } from './ProjectChrome';
import { ProjectWorkerMark } from './ProjectIdentity';
import { projectWorkerName, workerBlockReason } from './ProjectRoleExtensions';

type Scope = {repository_id:string; baseline:string; worker:string; worker_version:string; worker_model?:string; role_version:number; policy_revision:number; model:string; profile:string};
export type DevelopmentGrant = Scope & {id:string; name:string; expires:number; used:number};
export type DevelopmentTarget = {id:string; revision:number; connection:string; role:string; roleID:string; senders:string[]; mention?:string};
export type DevelopmentSetup = {
  repositories:{id:string; name:string; path:string}[];
  addRepository:(trigger:HTMLButtonElement)=>void;
  editRole:(role:string,trigger:HTMLButtonElement)=>void;
};

export default function ProjectDevelopmentPanel(props:DevelopmentSetup & {project:string; target:DevelopmentTarget; close:()=>void}) {
  const i18n=useI18n();
  const copy=()=>projectDevelopment[i18n.locale()];
  const target=props.target;
  const [pending,setPending]=createSignal(false);
  const [repository,setRepository]=createSignal('');
  const [choices,setChoices]=createSignal<string[]>([]);
  const [worker,setWorker]=createSignal('');
  const labels=()=>projectExecution[i18n.locale()];
  const [preview,setPreview]=createSignal<Scope>();
  const [error,setError]=createSignal('');
  const current=()=>props.repositories.find(repo=>repo.id===repository());
  const lifetime=new AbortController();
  onCleanup(()=>lifetime.abort());
  async function submit(scope?:Scope) {
    if (!current() || pending()) return;
    setPending(true);
    setError('');
    try {
      const result=await fetchSessionJSON<Scope | {worker_choices:string[]}>(`/_redeven_proxy/api/projects/${props.project}/channels`,{
        method:'POST', headers:{'X-Redeven-Project-ID':props.project}, signal:lifetime.signal,
        body:JSON.stringify({channel_id:target.id,revision:target.revision,native_permissions:scope ? true : undefined,action:scope?'enable_development':'preview_development',development:scope??{repository_id:repository(),worker:worker() || undefined}}),
      });
      if (lifetime.signal.aborted) return;
      if (scope) props.close();
      else if ('worker_choices' in result) setChoices(result.worker_choices);
      else setPreview(result);
    } catch(reason) {
      if (lifetime.signal.aborted) return;
      setPreview(undefined);
      setError((reason as {code?:string}).code || 'conflict');
    } finally {setPending(false);}
  }
  function choose(id:string) {
    setChoices([]);setWorker('');
    setRepository(id);setPreview(undefined);
    void submit();
  }
  let heading!:HTMLHeadingElement;
  onMount(()=>{
    heading.focus();
    if (props.repositories.length===1) choose(props.repositories[0].id);
  });
  return <div class="pr-channels pr-answer-panel">
    <div class="pr-channel-top"><Button size="sm" variant="ghost" aria-label={i18n.t('common.actions.back')} onClick={props.close}><ChevronLeft size={15}/></Button>
      <h3 tabindex="-1" ref={heading}>{copy().title}</h3></div>
    <div class="pr-answer-target"><strong>{target.role} · {target.connection}</strong>
      <small>{i18n.t('projectChannels.senders')} · {target.senders.join(', ')}</small>
      <code class="pr-channel-example">{target.mention && `@${target.mention} `}/develop {copy().example}</code>
    </div>
    <div class="pr-answer-source">
      <Show when={props.repositories.length} fallback={<Button variant="outline" size="sm" onClick={event=>props.addRepository(event.currentTarget)}><Plus size={14}/>{i18n.t('projects.addRepo')}</Button>}>
        <strong><GitBranch size={14}/>{i18n.t('projects.repositoryContext')}</strong>
        <ProjectSelect ariaLabel={i18n.t('projects.repositoryContext')} placeholder={i18n.t('projectDelivery.choose')} value={repository()} disabled={pending()} zIndex={ENV_APP_FLOATING_LAYER.productModal+1}
          options={props.repositories.map(repo=>({value:repo.id,label:repo.name}))} onChange={choose}/>
        <small dir="auto">{current()?.path} <Show when={preview()}>{scope=><code title={scope().baseline}> · {scope().baseline.slice(0,12)}</code>}</Show></small>
      </Show>
    </div>
    <Show when={choices().length}><div class="pr-answer-source">
      <strong>{labels().worker}</strong>
      <ProjectSelect ariaLabel={labels().worker} value={worker()} placeholder={labels().fixed} disabled={pending()} zIndex={ENV_APP_FLOATING_LAYER.productModal+1}
        options={choices().map(id=>({value:id,label:projectWorkerName(id)}))}
        onChange={id=>{setWorker(id);setPreview(undefined);void submit();}}/>
      <small>{labels().pinWorker}</small>
    </div></Show>
    <Show when={current() && preview()}>{scope=><div class="pr-answer-source" role="status">
      <strong><ProjectWorkerMark agent={scope().worker}/>{scope().worker === 'redi' ? projectWorkerName('redi') : scope().worker_version} · {scope().worker_model || labels().agentDefault}</strong>
      <small>{target.role} · {scope().model}</small>
    </div>}</Show>
    <p>{copy().scope}</p><p>{preview()?.worker === 'redi' ? labels().rediScope : i18n.t('projectRole.nativeAccess')}</p><small>{copy().cost}</small>
    <Show when={error()}><div role="alert" class="text-destructive">
      {error()==='answer_model'?projectAnswers[i18n.locale()].modelError:error()==='capacity'?projectExecution[i18n.locale()].limit:i18n.t(error()==='repository'?'projectDelivery.invalidRepo':error()==='worker'||error()==='sandbox'?workerBlockReason(error()):'channelSetup.conflict')}
    </div></Show>
    <div class="pr-channel-footer">
      <Show when={error()==='worker'}><Button size="sm" variant="outline" onClick={event=>props.editRole(target.roleID,event.currentTarget)}>{i18n.t('projects.editRole')}</Button></Show>
      <Button size="sm" variant="ghost" onClick={props.close}>{i18n.t('common.actions.cancel')}</Button>
      <Show when={current() && (!choices().length || worker())}><Button size="sm" disabled={pending()} loading={pending()} onClick={()=>void submit(preview())}>{preview()?copy().enable:i18n.t('common.actions.retry')}</Button></Show>
    </div>
  </div>;
}
