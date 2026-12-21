import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { Button, Input, Textarea } from '@floegence/floe-webapp-core/ui';
import { projectExecution, workProgress } from '../i18n/locales/projectExecution';
import { CheckCircle, GitBranch, Mail, Pencil, Refresh, Trash } from '@floegence/floe-webapp-core/icons';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { channelChecks, channelGuides } from '../i18n/locales/channelGuides';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectSelect } from './ProjectChrome';
import { projectWorkerName } from './ProjectRoleExtensions';
import { useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import type { WorkItem } from './ProjectDeliveryDialog';
import { ChannelSetup, type ChannelSettings } from './ProjectChannelSetup';
import { ProjectAnswerPanel, type AnswerGrant, type AnswerTarget } from './ProjectAnswerPanel';
import { projectAnswers, replyProof } from '../i18n/locales/projectAnswers';
import type { ProjectMaterial } from './ProjectMaterials';

import { projectDevelopment } from '../i18n/locales/projectDevelopment';
import ProjectDevelopmentPanel, { type DevelopmentGrant, type DevelopmentSetup, type DevelopmentTarget } from './ProjectDevelopmentPanel';

type Request = {development_status?:'queued'|'starting'|'bound'|'review'; id: string; body: string; sender: string; message: string; address: string; created: number; work_item_id?: string; reply?: string; can_verify?:boolean; answer_status?:'draft'|'outbound'|'review'|'running'; excerpt?:number; answer_model?:string; answer_digest?:string};
type Channel = {id: string; platform: 'feishu' | 'github'; connection: string; source: string; alias: string; senders: string[]; revision: number; role_id: string; requests: Request[]; managed?:ChannelSettings;receipt_until?:number;received_at?:number;development?:DevelopmentGrant;answers?:AnswerGrant};

function ConnectionChecks(props:{channel:Channel}) {
  const i18n=useI18n();
  const checks=()=>[!!props.channel.managed?.account,!!props.channel.source,!!props.channel.received_at,props.channel.requests.some(row=>row.reply?.startsWith('sent:'))];
  return <ol class="pr-channel-checks"><For each={channelChecks[i18n.locale()]}>{(label,index)=>{
    const confirmed=()=>checks()[index()];
    return <li data-confirmed={confirmed()} title={index()===2 && props.channel.received_at ? new Date(props.channel.received_at).toLocaleString(i18n.locale()):undefined}>
      <Show when={confirmed()}><CheckCircle size={14}/></Show>{label}<span class="sr-only"> · {i18n.t(confirmed()?'projectWork.verified':'projects.statusUnknown')}</span>
    </li>;
  }}</For></ol>;
}

export function ProjectChannels(props: DevelopmentSetup & {
  project: string; team: ProjectRoleIdentity[]; items: WorkItem[];
  remotes?: {url:string}[];
  materials:ProjectMaterial[];
  addDocument:(trigger:HTMLButtonElement)=>void;
  inspect: (role: string, source: string, goal: string) => void;
  openWork: (item: WorkItem) => void;
  assist?: (prompt:string)=>void;
  registerOpen?: (open: () => void) => void;
}) {
  const i18n = useI18n();
  const labels=()=>projectExecution[i18n.locale()];
  const copy=()=>projectAnswers[i18n.locale()];
  const proof=()=>replyProof[i18n.locale()];
  const [links,setLink]=createStore<Record<string,string | undefined>>({});
  const [unconfirmed,setUnconfirmed]=createSignal('');
  const development=()=>projectDevelopment[i18n.locale()];
  const [developmentTarget,setDevelopmentTarget]=createSignal<DevelopmentTarget>();
  const [answerTarget,setAnswerTarget]=createSignal<AnswerTarget>();
  const [answers,setAnswer]=createStore<Record<string,string | undefined>>({});
  const [grant,setGrant]=createSignal('');
  const displayName = useProjectRoleName();
  const [open,setOpen] = createSignal(false);
  const [setup,setSetup] = createSignal<{platform:Channel['platform']; draft?:ChannelSettings}>();
  const [removing,setRemoving] = createSignal('');
  const [rows,setRows] = createStore<Channel[]>([]);
  const [selected,setSelected] = createStore<Record<string,string | undefined>>({});
  const [pending,setPending] = createSignal(false);
  const [failed,setFailed] = createSignal(false);
  const [unavailable,setUnavailable] = createSignal(false);
  const [revision,reload] = createSignal(0);
  const project = props.project;
  const endpoint = `/_redeven_proxy/api/projects/${project}/channels`;
  const headers = {'X-Redeven-Project-ID':project};
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const ready = (request: Request) => props.items.find(item => item.work_item_id === request.work_item_id);
  const count = () => rows.filter(row => row.managed && !row.managed.account).length + rows.flatMap(row => row.requests).filter(request => request.reply==='unknown' || !request.reply && (!request.work_item_id || ready(request)?.status === 'verified')).length;
  function toggle(value:boolean) {
    setDevelopmentTarget(undefined);
    setAnswerTarget(undefined);
    setGrant('');
    setOpen(value);setFailed(false);setRemoving('');setSetup(undefined);
  }
  props.registerOpen?.(() => toggle(true));
  createEffect(() => {
    revision();
    const delay = open() ? 5000 : 20000;
    if (pending()) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    onCleanup(() => {abort.abort(); clearTimeout(timer);});
    async function load() {
      try {
        const list = await fetchSessionJSON<Channel[]>(endpoint, {headers,signal:abort.signal});
        if (abort.signal.aborted) return;
        for (const row of list) {
          const previous = rows.find(item => item.id === row.id);
          if (previous?.revision !== row.revision) {
            setSelected(row.id,undefined);
            if (removing() === row.id) setRemoving('');
          }
        }
        setRows(reconcile(list,{key:'id'}));
        setUnavailable(false);
      } catch {
        if (!abort.signal.aborted) { setUnavailable(true); setRows([]); }
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(() => void load(), delay);
      }
    }
    void load();
  });
  function startAnswers(channel:Channel,request?:Request) {
    setGrant('');
    setAnswerTarget({channel_id:channel.id,revision:channel.revision,connection:channel.connection,role:displayName(props.team.find(member=>member.id===channel.role_id)),senders:[...channel.senders],request:request && {id:request.id,body:request.body}});
  }
  async function change(channel: Channel, action: 'configure' | 'reply' | 'dismiss' | 'remove' | 'sync' | 'answer' | 'enable_receipts' | 'revoke_receipts' | 'revoke_answers' | 'revoke_development' | 'read_draft' | 'confirm_github', request?: Request) {
    if (pending()) return;
    setPending(true); setFailed(false);setUnconfirmed('');
    try {
      const result=await fetchSessionJSON<{draft?:string}>(endpoint, {method:'POST',headers,signal:lifetime.signal,body:JSON.stringify({
        action,channel_id:channel.id,revision:channel.revision,request_id:request?.id,
        role_id:action==='configure' ? selected[channel.id] : undefined,
        answer:action==='answer' && request ? answers[request.id]:undefined,
        receipt_until:action==='revoke_receipts'?channel.receipt_until:undefined,
        grant_id:action==='revoke_development'?channel.development?.id:action==='revoke_answers'||action==='read_draft'?channel.answers?.id:undefined,
        permalink:action==='confirm_github' && request ? links[request.id]:undefined,
      })});
      if(action==='confirm_github' && request) setLink(request.id,undefined);
      if(action==='read_draft' && request && result.draft) setAnswer(request.id,result.draft);
      if(request && (action==='answer' || action==='dismiss')) setAnswer(request.id,undefined);
      setGrant('');
      if (!lifetime.signal.aborted) {setSelected(channel.id,undefined);setRemoving('');}
    } catch {
      if (lifetime.signal.aborted) return;
      if (action==='confirm_github' && request) setUnconfirmed(request.id);
      else setFailed(true);
    }
    finally { setPending(false); }
  }
  return <>
    <Button size="sm" variant="ghost" aria-label={i18n.t('projectChannels.title')} title={i18n.t('projectChannels.title')} onClick={() => toggle(true)}><Mail size={15} /><span class="pr-channel-label">{i18n.t('projectChannels.title')}</span><Show when={count()}><strong>{count()}</strong></Show></Button>
    <Dialog open={open()} onOpenChange={toggle} title={i18n.t('projectChannels.title')} closeLabel={i18n.t('common.actions.close')} class="max-w-xl">
      <Show when={answerTarget()} keyed>{target=><ProjectAnswerPanel target={target} project={project} materials={props.materials}
        add={trigger=>{props.addDocument(trigger);toggle(false);}}
        close={draft=>{
          if(draft && target.request) setAnswer(target.request.id,draft);
          setAnswerTarget(undefined);reload(value=>value+1);
        }} />}</Show>
      <Show when={developmentTarget()} keyed>{target=><ProjectDevelopmentPanel target={target} project={project} repositories={props.repositories}
        addRepository={trigger=>{toggle(false);props.addRepository(trigger);}} editRole={(role,trigger)=>{toggle(false);props.editRole(role,trigger);}}
        close={()=>{setDevelopmentTarget(undefined);reload(value=>value+1);}}/>}</Show>
      <Show when={!answerTarget() && !developmentTarget()}>
      <Show when={!setup()} fallback={<Show when={setup()} keyed>{config => <ChannelSetup {...config} team={props.team} project={project} remotes={props.remotes} back={() => setSetup(undefined)} saved={() => {setFailed(false);setSetup(undefined);reload(value => value+1);}} />}</Show>}>
      <div class="pr-channels">
        <div class="pr-channel-choices">
          <button type="button" disabled={pending()} onClick={() => setSetup({platform:'github'})}><GitBranch size={19}/><span><strong>{i18n.t('webServices.sources.githubName')}</strong><small>{i18n.t('channelSetup.comments')}</small></span></button>
          <button type="button" disabled={pending()} onClick={() => setSetup({platform:'feishu'})}><Mail size={19}/><span><strong>{i18n.t('projectChannels.feishu')}</strong><small>{i18n.t('channelSetup.group')}</small></span></button>
        </div>
        <Show when={props.assist}><Button size="sm" variant="outline" onClick={() => {toggle(false);props.assist?.(channelGuides[i18n.locale()].prompt);}}>{channelGuides[i18n.locale()].assist}</Button></Show>
        <header><p>{workProgress[i18n.locale()].policy}</p><Button variant="ghost" size="sm" aria-label={i18n.t('common.actions.retry')} disabled={pending()} onClick={() => {setFailed(false); reload(value => value+1);}}><Refresh size={15} /></Button></header>
        <Show when={failed() || unavailable()}><p role="alert" class="text-destructive">{i18n.t(failed() ? 'projects.writeFailed' : 'projects.failed')}</p></Show>
        <For each={rows}>{channel => {
          const active = () => props.team.some(member => member.id === channel.role_id && !member.disabled);
          const current = () => selected[channel.id] ?? channel.role_id;
          const draft = () => !!channel.managed && !channel.managed.account;
          return <section>
            <header><strong class="mr-auto">{i18n.t(channel.platform === 'github' ? 'webServices.sources.githubName' : 'projectChannels.feishu')} · {channel.connection}</strong>
              <Show when={channel.managed && !draft()}><Button size="sm" variant="ghost" disabled={pending()} aria-label={i18n.t('projectAccess.manage')} title={i18n.t('projectAccess.manage')} onClick={() => setSetup({platform:channel.platform,draft:channel.managed})}><Pencil size={14}/></Button></Show>
              <Show when={channel.managed}><Button size="sm" variant="ghost" disabled={pending()} aria-label={i18n.t('common.actions.delete')} title={i18n.t('common.actions.delete')} onClick={() => setRemoving(channel.id)}><Trash size={14}/></Button></Show>
            </header>
            <Show when={removing()===channel.id}><div class="pr-channel-controls"><small>{i18n.t('channelSetup.remove')}</small><Button size="sm" variant="ghost" onClick={() => setRemoving('')}>{i18n.t('common.actions.cancel')}</Button><Button size="sm" disabled={pending()} onClick={() => void change(channel,'remove')}>{i18n.t('common.actions.delete')}</Button></div></Show>
            <Show when={channel.managed}><ConnectionChecks channel={channel}/></Show>
            <Show when={draft()}><div class="pr-channel-controls"><small>{i18n.t('channelSetup.draft')}</small><Button size="sm" onClick={() => setSetup({platform:channel.platform,draft:channel.managed})}>{i18n.t('channelSetup.review')}</Button></div></Show>
            <Show when={!draft()}>
            <Show when={channel.managed} fallback={<p>{channel.source} {channel.alias && ` · /${channel.alias}`}</p>}>{info => <>
              <div class="pr-channel-controls"><small>{info().label} · {i18n.t(!active() ? 'projectChannels.off' : info().fault ? 'channelSetup.syncFailed' : info().checked ? 'channelSetup.receiving' : 'channelSetup.connecting')} <Show when={info().checked}>{new Date(info().checked!).toLocaleString(i18n.locale())}</Show></small>
              <Show when={channel.platform==='github' && active()}><Button size="sm" variant="outline" disabled={pending()} onClick={() => void change(channel,'sync')}>{i18n.t('channelSetup.sync')}</Button></Show></div>
              <Show when={channel.platform==='github' && active()}><code class="pr-channel-example">{`\`@${info().mention}\` `}{i18n.t('channelSetup.example')}</code></Show>
            </>}</Show>
            <p>{i18n.t('projectChannels.senders')} · {channel.senders.join(', ')}</p>
            <div class="pr-channel-controls">
              <ProjectSelect value={current()} ariaLabel={i18n.t('projects.roles')} disabled={pending()} zIndex={ENV_APP_FLOATING_LAYER.productModal+1}
                options={[{value:'',label:i18n.t('projectChannels.off')},...props.team.map(role => ({value:role.id,label:displayName(role),disabled:role.disabled}))]} onChange={id => setSelected(channel.id,id)} />
              <Button size="sm" variant="outline" disabled={pending() || current() === channel.role_id} onClick={() => void change(channel,'configure')}>{i18n.t('common.actions.save')}</Button>
            </div>
            <Show when={channel.role_id && !active()}><p>{i18n.t('projectManager.disabled')}</p></Show>
            <Show when={channel.managed && active() && channel.role_id===current()}>
              <Show when={channel.development}>{scope=><div class="pr-answer-active">
                <div><strong>{development().title} · {scope().name}</strong>
                  <small>{scope().worker === 'redi' ? projectWorkerName('redi') : scope().worker_version} · {scope().worker_model || labels().agentDefault} · {scope().baseline.slice(0,10)} · {i18n.t('shell.nav.flower')} · {scope().model}</small>
                  <small>{copy().usage} {scope().used}/5 · {proof().expires} {new Date(scope().expires).toLocaleString(i18n.locale())}</small>
                  <code class="pr-channel-example">{channel.managed?.mention && '@'+channel.managed.mention+' '}/develop {development().example}</code>
                </div>
                <Button size="sm" variant="outline" disabled={pending()} onClick={()=>void change(channel,'revoke_development')}>{development().stop}</Button>
              </div>}</Show>
              <Show when={channel.answers}>{scope=><div class="pr-answer-active">
                <div><strong>{scope().automatic?copy().configure:copy().draft} · {scope().name}</strong>
                  <small>{scope().model} · {copy().usage} {scope().used}/5 · {proof().expires} {new Date(scope().expires).toLocaleString(i18n.locale())}</small>
                  <Show when={scope().automatic}><small>{copy().automatic}</small></Show>
                </div>
                <Button size="sm" variant="outline" disabled={pending()} onClick={()=>void change(channel,'revoke_answers')}>{copy().stop}</Button>
              </div>}</Show>
              <div class="pr-channel-controls">
                <Show when={!channel.development && !grant()}><Button size="sm" variant="outline" disabled={pending()} onClick={()=>setDevelopmentTarget({id:channel.id,revision:channel.revision,roleID:channel.role_id,role:displayName(props.team.find(member=>member.id===channel.role_id)),senders:[...channel.senders],connection:channel.connection,mention:channel.managed?.mention})}>{development().title}</Button></Show>
                <Show when={!channel.answers && !grant()}><Button size="sm" variant="outline" disabled={pending()} onClick={()=>startAnswers(channel)}>{copy().configure}</Button></Show>
                <Show when={channel.receipt_until} fallback={
                  <Show when={grant()===`${channel.id}:${channel.revision}`} fallback={<Button size="sm" variant="ghost" disabled={pending()} onClick={()=>setGrant(`${channel.id}:${channel.revision}`)}>{labels().grant}</Button>}>
                    <small>{labels().receipts}</small><Button size="sm" variant="ghost" onClick={()=>setGrant('')}>{i18n.t('common.actions.cancel')}</Button><Button size="sm" disabled={pending()} onClick={()=>void change(channel,'enable_receipts')}>{labels().grant}</Button>
                  </Show>
                }>{until=><><small>{labels().until} · {new Date(until()).toLocaleString(i18n.locale())}</small><Button size="sm" variant="outline" disabled={pending()} onClick={()=>void change(channel,'revoke_receipts')}>{labels().revoke}</Button></>}</Show>
              </div>
            </Show>
            <Show when={current() !== channel.role_id && channel.requests.length}><p>{i18n.t('projectChannels.rebind')}</p></Show>
            <Show when={active() && !channel.requests.length && !(channel.managed && channel.platform==='github')}><p>{i18n.t('projectChannels.test')}</p></Show>
            <For each={channel.requests}>{request => <article>
              <small>{request.sender} · {new Date(request.created).toLocaleString(i18n.locale())}</small>
              <p dir="auto">{request.body}</p>
              <Show when={request.development_status && !request.reply && ready(request)?.status!=='verified' && ready(request)?.status!=='review'}>
                <small>{development().title} · {request.development_status==='queued'?i18n.t('projects.statusWaiting'):request.development_status==='starting'?development().starting:request.development_status==='review' || ['failed','unknown','interrupted','cancelled'].includes(ready(request)?.status??'') ? development().review : i18n.t('projects.statusRunning')}</small>
              </Show>
              <Show when={!request.work_item_id && request.answer_status && (!request.reply || request.answer_status==='outbound')}>
                <small>{request.answer_status==='outbound'?copy().sent:request.answer_status==='running'?copy().running:request.answer_status==='draft'?copy().draft:copy().review} · {request.answer_model} · {request.answer_digest?.slice(0,8)}{request.excerpt?` #${request.excerpt}`:''}</small>
              </Show>
              <Show when={channel.platform === 'github'} fallback={<small>{request.message}</small>}><a href={`https://github.com/${request.address}#issuecomment-${request.message}`} target="_blank" rel="noreferrer">{request.address} ↗</a></Show>
              <Show when={channel.platform==='github' && /^sent:\d+$/.test(request.reply ?? '')}><a href={`https://github.com/${request.address}#issuecomment-${request.reply?.slice(5)}`} target="_blank" rel="noreferrer">{i18n.t('projectChannels.sent')} ↗</a></Show>
              <Show when={request.reply==='unknown' && request.can_verify && channel.managed && active()}>
                <div class="pr-answer-source">
                  <Input aria-label={proof().link} placeholder={proof().link} value={links[request.id]??''} disabled={pending()} onInput={event=>setLink(request.id,event.currentTarget.value)}/>
                  <div><Button size="sm" variant="outline" disabled={pending() || !links[request.id]?.trim()} onClick={()=>void change(channel,'confirm_github',request)}>{proof().check}</Button></div>
                  <Show when={unconfirmed()===request.id}><small role="alert">{proof().failed}</small></Show>
                </div>
              </Show>
              <div class="pr-channel-controls">
                <Show when={request.work_item_id} fallback={<>
                  <Show when={!request.reply} fallback={<small>{request.reply==='unknown'?i18n.t('projects.statusUnknown'):`${i18n.t('projectChannels.sent')} · ${request.reply?.slice(5)}`}</small>}>
                  <Show when={channel.managed && active()}>
                    <Show when={answers[request.id]===undefined && current()===channel.role_id && request.answer_status!=='running'}>
                      <Show when={request.answer_status==='draft'} fallback={<Button size="sm" variant="outline" disabled={pending()} onClick={()=>startAnswers(channel,request)}>{copy().ask}</Button>}>
                        <Button size="sm" disabled={pending()} onClick={()=>void change(channel,'read_draft',request)}>{copy().read}</Button>
                      </Show>
                    </Show>
                    <Show when={answers[request.id]!==undefined} fallback={<Button size="sm" variant="outline" disabled={pending()} onClick={()=>setAnswer(request.id,'')}>{labels().reply}</Button>}>
                      <Textarea rows={3} aria-label={labels().reply} value={answers[request.id] ?? ''} disabled={pending()} onInput={event=>setAnswer(request.id,event.currentTarget.value)}/>
                      <Button size="sm" variant="ghost" disabled={pending()} onClick={()=>setAnswer(request.id,undefined)}>{i18n.t('common.actions.cancel')}</Button>
                      <Show when={new TextEncoder().encode(answers[request.id]).length>2048}><small role="alert">{i18n.t('projectDelivery.length')}</small></Show>
                      <Button size="sm" disabled={pending() || !answers[request.id]?.trim() || new TextEncoder().encode(answers[request.id]).length>2048} onClick={()=>void change(channel,'answer',request)}>{labels().send}</Button>
                    </Show>
                  </Show>
                  <Show when={answers[request.id]===undefined}>
                  <Button size="sm" disabled={pending() || !active()} onClick={() => { setOpen(false); props.inspect(channel.role_id,request.id,request.body); }}>{i18n.t('projectDelivery.title')}</Button>
                  <Button size="sm" variant="ghost" disabled={pending()} onClick={() => void change(channel,'dismiss',request)}>{i18n.t('projectChannels.dismiss')}</Button>
                  </Show></Show>
                </>}>
                  <Show when={ready(request)} fallback={<small>{i18n.t('projects.loadingWork')}</small>}>{item => <>
                    <Button size="sm" variant="outline" onClick={() => {setOpen(false); props.openWork(item());}}>{i18n.t('projectChannels.open')}</Button>
                    <Show when={request.reply} fallback={<Show when={item().status === 'verified'}><Button size="sm" disabled={!active() || pending()} onClick={() => void change(channel,'reply',request)}>{i18n.t('projectChannels.reply')}</Button></Show>}>
                      <small>{request.reply === 'unknown' ? i18n.t('projects.statusUnknown') : `${i18n.t('projectChannels.sent')} · ${request.reply?.slice(5)}`}</small>
                    </Show>
                  </>}</Show>
                </Show>
              </div>
            </article>}</For>
            </Show>
          </section>;
        }}</For>
      </div>
      </Show>
      </Show>
    </Dialog>
  </>;
}
