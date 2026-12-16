import { createSignal, createUniqueId, For, onCleanup, onMount, Show } from 'solid-js';
import { Button, Checkbox } from '@floegence/floe-webapp-core/ui';
import { ChevronLeft, FileText, Plus } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { projectAnswers } from '../i18n/locales/projectAnswers';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectSelect } from './ProjectChrome';
import type { ProjectMaterial } from './ProjectMaterials';

type Scope = { document:string; digest:string; version:number; model:string; profile:string; automatic:boolean };
export type AnswerGrant = Scope & {id:string; name:string; expires:number; used:number};
export type AnswerTarget = {channel_id:string; revision:number; connection:string; role:string; senders:string[]; request?:{id:string; body:string}};
type Preview = {scope:Scope; excerpts:string[]};

export function ProjectAnswerPanel(props:{target:AnswerTarget; project:string; materials:ProjectMaterial[]; add:(trigger:HTMLButtonElement)=>void; close:(answer?:string)=>void}) {
  const i18n=useI18n();
  const copy=()=>projectAnswers[i18n.locale()];
  const target=props.target;
  const automaticID=createUniqueId();
  const documents=()=>props.materials.filter(item=>item.kind==='document' && item.sha256 && item.size>0 && item.size<=16384);
  const [source,setSource]=createSignal('');
  const [preview,setPreview]=createSignal<Preview>();
  const [automatic,setAutomatic]=createSignal(false);
  const [pending,setPending]=createSignal(false);
  const [error,setError]=createSignal('');
  const lifetime=new AbortController();
  onCleanup(()=>lifetime.abort());
  const current=()=>documents().find(item=>item.id===source());
  const reviewed=()=>preview()?.scope.digest===current()?.sha256 ? preview() : undefined;
  async function execute(action:'preview_answers'|'enable_answers'|'draft_answer') {
    const doc=current();
    if (!doc || pending() || (action!=='preview_answers' && !reviewed())) return;
    setPending(true);setError('');
    const scope=action==='preview_answers'?{document:doc.id,digest:doc.sha256}:{...reviewed()!.scope,automatic:automatic()};
    try {
      const result=await fetchSessionJSON<Preview & {draft?:string}>(`/_redeven_proxy/api/projects/${props.project}/channels`,{
        method:'POST', headers:{'X-Redeven-Project-ID':props.project}, signal:lifetime.signal,
        body:JSON.stringify({action,channel_id:target.channel_id,revision:target.revision,request_id:target.request?.id,scope}),
      });
      if (lifetime.signal.aborted) return;
      if (action==='preview_answers') setPreview(result);
      else if (action==='draft_answer' && !result.draft) setError(copy().review);
      else props.close(result.draft);
    } catch(reason) {
      if (lifetime.signal.aborted) return;
      const {code,status}=reason as {code?:string;status?:number};
      setError(code==='answer_model'?copy().modelError:code==='invalid'?copy().limit:i18n.t(status===409?'channelSetup.conflict':'projects.writeFailed'));
    } finally {setPending(false);}
  }
  function select(id:string) {
    setSource(id);setPreview(undefined);setAutomatic(false);
    void execute('preview_answers');
  }
  let heading!:HTMLHeadingElement;
  onMount(()=>{
    heading.focus();
    if(documents().length===1) select(documents()[0].id);
  });
  return <div class="pr-channels pr-answer-panel">
    <div class="pr-channel-top"><Button size="sm" variant="ghost" aria-label={i18n.t('common.actions.back')} onClick={()=>props.close()}><ChevronLeft size={15}/></Button>
      <h3 tabindex="-1" ref={heading}>{target.request?copy().ask:copy().configure}</h3>
    </div>
    <div class="pr-answer-target"><strong>{target.role} · {target.connection}</strong>
      <Show when={target.request} fallback={<small>{i18n.t('projectChannels.senders')} · {target.senders.join(', ')}</small>}>{request=><p dir="auto">{request().body}</p>}</Show>
    </div>
    <div class="pr-answer-source">
      <Show when={documents().length} fallback={<Button size="sm" variant="outline" onClick={event=>props.add(event.currentTarget)}><Plus size={14}/>{i18n.t('projectAssets.add')}</Button>}>
        <ProjectSelect ariaLabel={i18n.t('projectAssets.document')} placeholder={i18n.t('projectAssets.document')} value={source()} disabled={pending()} zIndex={ENV_APP_FLOATING_LAYER.productModal+1}
          options={documents().map(item=>({value:item.id,label:item.name}))} onChange={select}/>
      </Show>
      <small>{copy().limit}</small>
    </div>
    <Show when={reviewed()}>{data=><>
      <div class="pr-answer-source"><strong><FileText size={14}/>{data().scope.model}</strong><small>{copy().privacy}</small></div>
      <ol class="pr-answer-passages"><For each={data().excerpts}>{text=><li dir="auto">{text}</li>}</For></ol>
      <Show when={!target.request}>
        <small>{copy().policy}</small>
        <div class="pr-answer-check"><Checkbox id={automaticID} checked={automatic()} disabled={pending()} onChange={setAutomatic}/><label for={automaticID}>{copy().automatic}</label></div>
      </Show>
    </>}</Show>
    <Show when={error()}><div role="alert" class="text-destructive">{error()}</div></Show>
    <div class="pr-channel-footer">
      <Button variant="ghost" size="sm" onClick={()=>props.close()}>{i18n.t('common.actions.cancel')}</Button>
      <Show when={current()}><Button size="sm" disabled={pending()} loading={pending()} onClick={()=>void execute(!reviewed()?'preview_answers':target.request?'draft_answer':'enable_answers')}>
        {!reviewed()?i18n.t('common.actions.retry'):target.request?copy().ask:automatic()?copy().confirm:copy().enable}
      </Button></Show>
    </div>
  </div>;
}
