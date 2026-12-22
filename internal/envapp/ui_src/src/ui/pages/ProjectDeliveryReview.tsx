import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack } from 'solid-js';
import { Portal } from 'solid-js/web';
import { projectDevelopment } from '../i18n/locales/projectDevelopment';
import { handoffText, projectExecution, renewalText } from '../i18n/locales/projectExecution';
import { Button, Textarea } from '@floegence/floe-webapp-core/ui';
import { Download, GitBranch, ShieldCheck } from '@floegence/floe-webapp-core/icons';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { fetchSessionJSON } from '../services/sessionHTTP';
import type { WorkItem } from './ProjectDeliveryDialog';
import { ProjectWorkerMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import { projectWorkerName, workerBlockReason } from './ProjectRoleExtensions';
import { ProjectSelect } from './ProjectChrome';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';

type Preview = {
  client_request_id: string; source_thread: string; role_id: string; role_version: number;
  model_id: string; repository_id: string; baseline?: string; worker_agents: string[] | null;
  goal: string; acceptance_criteria: string; worker_version?: string; worker_model?: string; reason: string;
};
type Review = { preview: Preview | null; blocked?: '' | 'worker' | 'sandbox' | 'repository' | 'capacity' | 'budget' | 'changed' };
type Evidence = { work_id: string; patch: string; digest: string; command: string; output: string; exit_code: number; application?:string; edit_id?:string; returned_sha256?:string; returned_patch?:string };
const api = '/_redeven_proxy/api/projects';
function useRouteLabel() {
  const i18n=useI18n();
  return (reason:string)=>reason==='unattended'?projectDevelopment[i18n.locale()].title:reason==='prefer'||reason==='fixed'||reason==='alternative'||reason==='instruction' ? projectExecution[i18n.locale()][reason] : i18n.t(reason === 'specified' ? 'projectReview.specified' : reason === 'capacity' ? 'projectReview.capacity' : 'projectReview.available');
}

export function ProjectDeliveryReview(props: {
  project: string; thread: string; busy: boolean; target?: () => HTMLElement | undefined;
  team: ProjectRoleIdentity[]; repositories: { id: string; name: string; path: string }[];
  inspectRole: (id: string, trigger: HTMLButtonElement) => void; inspectRepositories: () => void;
  received: (work: WorkItem) => void;
}) {
  const i18n = useI18n();
  const displayName = useProjectRoleName();
  const routeLabel=useRouteLabel();
  const [limited,setLimited]=createSignal(false);
  const project = props.project;
  const thread = props.thread;
  const headers = { 'X-Redeven-Project-ID': project };
  const url = `${api}/${project}/delivery-preview/${encodeURIComponent(thread)}`;
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const [review, setReview] = createSignal<Review>();
  const [reload, retry] = createSignal(0);
  const [pending, setPending] = createSignal(false);
  const [uncertain, setUncertain] = createSignal('');
  const [error, setError] = createSignal<EnvAppTranslationKey>();
  const preview = () => review()?.preview;
  const repository = () => props.repositories.find(row => row.id === preview()?.repository_id);
  const member = () => props.team.find(row => row.id === preview()?.role_id && !row.disabled);
  const blocked = (): EnvAppTranslationKey | undefined => {
    if (error()) return error();
    const reason = review()?.blocked;
    if (reason === 'sandbox' || reason === 'worker') return workerBlockReason(reason);
    if (review()?.blocked === 'repository' || !repository()) return 'projectDelivery.invalidRepo';
    if (review()?.blocked || !member() || !preview()?.baseline || !preview()?.worker_version || preview()?.worker_agents?.length !== 1) return 'projectReview.changed';
  };
  createEffect(() => {
    reload();
    if (props.busy || untrack(pending) || untrack(uncertain)) return;
    const request = new AbortController();
    onCleanup(() => request.abort());
    setError(undefined);
    setReview(undefined);
    setLimited(false);
    void fetchSessionJSON<Review>(url, { headers, signal: request.signal }).then(result => {
      if (request.signal.aborted || result.preview && result.preview.source_thread !== thread) return;
      setReview(result);
    }).catch(() => { if (!request.signal.aborted) setError('projectReview.unavailable'); });
  });
  async function respond(accept: boolean) {
    const current = preview();
    if (!current || pending() || props.busy || (uncertain() ? !accept : accept && blocked())) return;
    const { reason: _reason, ...scope } = current;
    const body = uncertain() || JSON.stringify({ ...scope, native_permissions: true });
    const signal = lifetime.signal;
    setPending(true);
    try {
      if (accept) {
        const item = await fetchSessionJSON<WorkItem>(`${api}/${project}/deliveries`, { headers, method: 'POST', body, signal });
        if (signal.aborted) return;
        if (!item?.work_item_id || !item.latest_thread_id || item.execution_scope?.source_thread !== thread || item.execution_scope.baseline !== current.baseline || item.worker_model !== current.worker_model || item.repository_id !== current.repository_id || item.role_id !== current.role_id) throw new Error('Unconfirmed delivery');
        props.received(item);
      } else {
        await fetchSessionJSON(`${url}/${encodeURIComponent(current.client_request_id)}`, { headers, method: 'DELETE', signal });
      }
      setReview(undefined);
      setUncertain('');
      setError(undefined);
    } catch (reason) {
      if (signal.aborted) return;
      const status = Number((reason as {status?: number})?.status);
      if(status===429 && !uncertain()) {setLimited(true);setError('projectReview.changed');}
      else if (accept && (uncertain() || ![400,403,404,409,422,424].includes(status))) {
        setUncertain(body);
        setError('projectDelivery.unknown');
      } else setError(status === 422 ? 'projectDelivery.invalidRepo' : status === 424 ? workerBlockReason((reason as {code?: string}).code) : 'projectReview.changed');
    } finally { setPending(false); }
  }
  const refresh = () => retry(value => value + 1);
  const card = () => <Show when={preview()} keyed fallback={<Show when={error()}>{message => <div role="alert" class="pr-review-line">{i18n.t(message())}<Button size="sm" variant="ghost" onClick={refresh}>{i18n.t('common.actions.retry')}</Button></div>}</Show>}>
    {entry => <section class="pr-review pr-enter" aria-label={i18n.t('projectReview.title')}>
      <div class="pr-review-line"><ShieldCheck size={16} /><strong>{i18n.t('projectReview.title')}</strong><span>{displayName(member())}</span></div>
      <p class="pr-review-goal">{entry.goal}</p>
      <div class="pr-review-line">
        <span title={repository()?.path}><GitBranch size={14} />{repository()?.name}<Show when={entry.baseline}>{base => <code title={base()}>{base().slice(0,8)}</code>}</Show></span>
        <Show when={entry.worker_agents?.[0]}>{agent => <span><ProjectWorkerMark agent={agent()} />{projectWorkerName(agent())} · {routeLabel(entry.reason)}</span>}</Show>
      </div>
      <p class="pr-review-note"><strong>{i18n.t('projectChrome.criteria')}</strong> {entry.acceptance_criteria}</p>
      <Show when={!review()?.blocked}><p class="pr-review-note">{i18n.t('projectReview.scope')}</p>
        <div class="pr-review-line"><code>Redi · {entry.model_id}</code><code>{entry.worker_agents?.[0] === 'redi' ? projectWorkerName('redi') : entry.worker_version} · {entry.worker_model || projectExecution[i18n.locale()].agentDefault}</code></div>
        <p class="pr-review-note">{entry.worker_agents?.[0] === 'redi' ? projectExecution[i18n.locale()].rediScope : i18n.t('projectRole.nativeAccess')}</p></Show>
      <Show when={blocked()}>{message => <p role="alert">{limited() || ['capacity','budget'].includes(review()?.blocked ?? '') ? projectExecution[i18n.locale()].limit : i18n.t(message())}</p>}</Show>
      <div class="pr-review-actions">
        <Show when={blocked() === 'projectDelivery.invalidRepo'}><Button size="sm" variant="ghost" onClick={props.inspectRepositories}>{i18n.t('projects.repositoryContext')}</Button></Show>
        <Show when={blocked() === 'projectDelivery.noWorker' && member()}><Button size="sm" variant="ghost" onClick={event => props.inspectRole(entry.role_id,event.currentTarget)}>{displayName(member())}</Button></Show>
        <Show when={!uncertain()}><Button size="sm" variant="ghost" disabled={pending() || props.busy} onClick={() => void respond(false)}>{i18n.t('projectReview.decline')}</Button></Show>
        <Show when={!blocked() || uncertain()} fallback={<Button size="sm" variant="outline" disabled={pending() || props.busy} onClick={refresh}>{i18n.t('common.actions.retry')}</Button>}>
          <Button size="sm" loading={pending()} disabled={pending() || props.busy} onClick={() => void respond(true)}>{i18n.t(uncertain() ? 'common.actions.retry' : 'projectReview.allow')}</Button>
        </Show>
      </div>
    </section>}
  </Show>;
  return <Show when={props.target?.()} keyed fallback={card()}>{target=><Portal mount={target}>{card()}</Portal>}</Show>;
}

function ProjectPatch(props: { patch: string }) {
  const lines = props.patch.split('\n', 2001);
  return <pre class="pr-diff"><Show when={lines.length <= 2000} fallback={props.patch}>
    <For each={lines}>{(line,index) => <span data-kind={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'remove' : line.startsWith('@@') || line.startsWith('diff --git') ? 'section' : undefined}>{line}{index() < lines.length - 1 ? '\n' : ''}</span>}</For>
  </Show></pre>;
}

export function ProjectEvidence(props: { project: string; item: WorkItem; writable:boolean; path?:string; close: () => void }) {
  const i18n = useI18n();
  const labels=()=>projectExecution[i18n.locale()];
  const routeLabel=useRouteLabel();
  const [confirm,setConfirm]=createSignal(false);
  const handoff=()=>handoffText[i18n.locale()];
  const [original,setOriginal]=createSignal<Record<string,string>>({});
  const [files,setFiles]=createSignal<Record<string,string>>({});
  const [file,selectFile]=createSignal('');
  const [discard,setDiscard]=createSignal(false);
  const [editError,setEditError]=createSignal<'unsupported'|'failed'|'sandbox'>();
  const dirty=()=>Object.keys(files()).some(name=>files()[name]!==original()[name]);
  const stopped=()=>props.writable && !!props.item.execution_scope && !props.item.queued_worker && ['interrupted','cancelled','failed'].includes(props.item.status);
  const canEdit=()=>stopped() && !!result()?.patch && !result()?.returned_sha256;
  const renewal=()=>renewalText[i18n.locale()];
  const [renewed,setRenewed]=createSignal(0);
  const [expired,setExpired]=createSignal(false);
  const [renewing,setRenewing]=createSignal(false);
  const expires=()=>Math.max(renewed(),props.item.execution_scope?.expires_at_ms ?? 0);
  createEffect(()=>{
    const remaining=expires()-Date.now();
    setExpired(!!expires() && remaining<=0);
    if(remaining>0){
      const timeout=setTimeout(()=>setExpired(true),remaining);
      onCleanup(()=>clearTimeout(timeout));
    }
  });
  const [state,setState]=createSignal('');
  const pending=()=>state()==='pending';
  const identity=createMemo(()=>[props.project,props.item.work_item_id,props.item.last_run_id,props.path].join('\0'));
  const [result, setResult] = createSignal<Evidence>();
  const [failed, setFailed] = createSignal(false);
  const [reload, retry] = createSignal(0);
  createEffect(() => {
    const revision=reload();
    const request = new AbortController();
    onCleanup(() => request.abort());
    identity();
    const item = untrack(()=>props.item);
    setState('');setConfirm(false);
    setRenewing(false);
    if(!revision || untrack(result)?.work_id!==item.last_run_id)setRenewed(0);
    setFiles({});setOriginal({});selectFile('');setEditError();setDiscard(false);
    setFailed(false);
    setResult(undefined);
    void fetchSessionJSON<Evidence>(`${api}/${props.project}/delivery-evidence/${item.work_item_id}`, {
      headers: { 'X-Redeven-Project-ID': props.project }, signal: request.signal,
    }).then(evidence => {
      if (request.signal.aborted) return;
      if (!item.last_run_id || evidence.work_id !== item.last_run_id) setFailed(true);
      else {setResult(evidence);setState(evidence.application ?? '');}
    }).catch(() => { if (!request.signal.aborted) setFailed(true); });
  });
  async function renew() {
    const proof=result();
    if(!proof || pending() || !stopped() || !expired() || !renewing() || file() || proof.work_id!==props.item.last_run_id)return;
    const key=identity();
    setState('pending');setEditError();
    try {
      const response=await fetchSessionJSON<{expires_at_ms:number}>(`${api}/${props.project}/handoff/${props.item.work_item_id}`,{
        method:'POST',headers:{'X-Redeven-Project-ID':props.project},
        body:JSON.stringify({action:'renew',native_permissions:true,work_id:proof.work_id,digest:proof.returned_sha256 || proof.digest,previous_expires_at_ms:expires()}),
      });
      if(key===identity())setRenewed(response.expires_at_ms);
    } catch (reason) {
      if (key === identity()) setEditError((reason as {code?: string})?.code === 'sandbox' ? 'sandbox' : 'failed');
    }
    finally {if(key===identity()){setState('');setRenewing(false);}}
  }
  async function handBack(action:'edit'|'return'|'discard') {
    const proof=result();
    if(!proof || pending() || !canEdit() || proof.work_id!==props.item.last_run_id || (action==='return' && !dirty())) return;
    const key=identity();
    const editID=proof.edit_id ?? crypto.randomUUID();
    setState('pending');setEditError();
    try {
      const response=await fetchSessionJSON<{edit_id?:string;files?:Record<string,string>}>(`${api}/${props.project}/handoff/${props.item.work_item_id}`,{
        method:'POST',headers:{'X-Redeven-Project-ID':props.project},
        body:JSON.stringify({action,edit_id:editID,work_id:proof.work_id,digest:proof.digest,files:action==='return'?files():undefined}),
      });
      if(key!==identity())return;
      if(action==='edit') {
        if(response.edit_id!==editID || !response.files || !Object.keys(response.files).length) throw new Error('Missing file selection');
        setResult({...proof,edit_id:editID});setOriginal(response.files);setFiles(response.files);selectFile(Object.keys(response.files)[0]);
      } else retry(value=>value+1);
    } catch(error) {
      if(key!==identity())return;
      if((error as {status?:number}).status===422) {setEditError('unsupported');return;}
      const latest=await fetchSessionJSON<Evidence>(`${api}/${props.project}/delivery-evidence/${props.item.work_item_id}`,{headers:{'X-Redeven-Project-ID':props.project}}).catch(()=>undefined);
      if(key!==identity())return;
      if(latest?.work_id===proof.work_id && latest.digest===proof.digest) {
        if(action==='return' && latest.edit_id===editID && latest.returned_sha256 || action==='discard' && !latest.edit_id) {
          setFiles({});setOriginal({});selectFile('');setDiscard(false);setResult(latest);
          return;
        }
        if(action==='edit')setResult(latest);
      }
      setEditError('failed');
    } finally {if(key===identity())setState('');}
  }
  function close() {
    if(pending())return;
    if(file() && dirty()){setDiscard(true);return;}
    if(file() && !editError()){void handBack('discard');return;}
    props.close();
  }
  async function apply() {
    const item=props.item;
    const proof=result();
    if(!props.writable || !props.path || !proof || proof.work_id!==item.last_run_id || !confirm() || state() || item.status!=='verified' || !item.execution_scope) return;
    const key=identity();
    setState('pending');
    try {
      const response=await fetchSessionJSON<{application:string}>(`${api}/${props.project}/apply-patch/${item.work_item_id}`,{method:'POST',headers:{'X-Redeven-Project-ID':props.project},body:JSON.stringify({repository_id:item.repository_id,baseline:item.execution_scope.baseline,work_id:proof.work_id,digest:proof.digest,path:props.path})});
      if(key===identity()) setState(response.application==='applied'?'applied':'unknown');
    } catch(error) {if(key===identity())setState((error as {status?:number}).status===409?'blocked':'unknown');}
  }
  function download(evidence: Evidence) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([evidence.patch], {type:'text/x-patch'}));
    link.download = `${evidence.digest.slice(0,12)}.patch`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return <Dialog open onOpenChange={open => { if (!open) close(); }} class="max-w-3xl" title={i18n.t('projectReview.inspect')} closeLabel={i18n.t('common.actions.close')}
    footer={<div class="flex min-w-0 flex-wrap justify-end gap-2"><Show when={!file()} fallback={<>
      <Button variant="ghost" size="sm" disabled={pending()} onClick={()=>discard()?setDiscard(false):close()}>{i18n.t('common.actions.cancel')}</Button>
      <Show when={discard()} fallback={<Button size="sm" disabled={!dirty() || !canEdit()} loading={pending()} onClick={()=>void handBack('return')}>{handoff().release}</Button>}>
        <Button size="sm" variant="destructive" loading={pending()} onClick={()=>editError()?props.close():void handBack('discard')}>{handoff().discard}</Button>
      </Show></>}>
      <Button variant="ghost" size="sm" disabled={pending()} onClick={close}>{i18n.t('common.actions.close')}</Button><Show when={result()}>{data => <Button size="sm" variant="outline" disabled={!(data().returned_sha256 ? data().returned_patch : data().patch)} onClick={() => download(data().returned_sha256 ? {...data(),patch:data().returned_patch ?? '',digest:data().returned_sha256!} : data())}><Download size={14} />{i18n.t('projectReview.download')}</Button>}</Show>
      <Show when={canEdit() && !renewing()}><Button size="sm" disabled={pending()} onClick={()=>void handBack('edit')}>{handoff().take}</Button>
        <Show when={result()?.edit_id}><Button size="sm" variant="ghost" disabled={pending()} onClick={()=>void handBack('discard')}>{i18n.t('common.actions.cancel')}</Button></Show>
      </Show>
      <Show when={props.writable && props.path && props.item.status==='verified' && result()?.patch && result()?.exit_code===0 && props.item.execution_scope && (!state() || pending())}>
        <Button size="sm" loading={pending()} onClick={()=>confirm()?void apply():setConfirm(true)}>{confirm()?i18n.t('common.actions.confirm'):labels().apply}</Button>
      </Show></Show></div>}>
    <div class="pr-evidence">
      <strong>{props.item.goal}</strong><p>{props.item.acceptance_criteria}</p>
      <Show when={props.item.execution_scope}>{scope => <div class="pr-review-line"><code>{scope().baseline.slice(0,12)}</code><span>{scope().worker === 'redi' ? projectWorkerName('redi') : scope().version} · {props.item.worker_model || labels().agentDefault} · {routeLabel(scope().reason)}</span></div>}</Show>
      <Show when={editError()} keyed>{message=><p role="alert">{message === 'sandbox' ? i18n.t('projectRole.noSandbox') : handoff()[message]}</p>}</Show>
      <Show when={stopped() && result() && !file() && (!result()?.edit_id || result()?.returned_sha256) && expires()}>
        <Show when={expired()} fallback={<p role="status">{renewal().until} {new Date(expires()).toLocaleString(i18n.locale())}</p>}>
          <div class="pr-application"><strong>{renewal().note}</strong>
            <Show when={renewing()}><code>{props.path}</code><p>{i18n.t('projectReview.scope')} {props.item.execution_scope?.worker === 'redi' ? labels().rediScope : i18n.t('projectRole.nativeAccess')}</p></Show>
            <div class="flex flex-wrap gap-2"><Show when={renewing()}><Button size="sm" variant="ghost" disabled={pending()} onClick={()=>setRenewing(false)}>{i18n.t('common.actions.cancel')}</Button></Show>
            <Button size="sm" variant="outline" disabled={pending()} onClick={()=>renewing()?void renew():setRenewing(true)}>{renewing()?i18n.t('common.actions.confirm'):renewal().renew}</Button></div>
          </div>
        </Show>
      </Show>
      <Show when={file()}>
        <strong>{handoff().editing}</strong><p>{handoff().note}</p>
        <ProjectSelect ariaLabel={i18n.t('projectReview.inspect')} zIndex={ENV_APP_FLOATING_LAYER.productModal+1} value={file()} onChange={selectFile} disabled={pending()} options={Object.keys(files()).map(name=>({value:name,label:name}))}/>
        <Textarea class="pr-copy-editor" aria-label={file()} spellcheck={false} disabled={pending()} value={files()[file()]} onInput={event=>{const text=event.currentTarget.value;setFiles(current=>({...current,[file()]:text}));setDiscard(false);}}/>
        <Show when={discard()}><p role="alert">{handoff().check}</p></Show>
      </Show>
      <Show when={confirm() || state() && props.item.status==='verified'}><div class="pr-application" ref={node => queueMicrotask(() => node.isConnected && node.scrollIntoView({block:'nearest'}))} role="status"><strong>{labels().apply}</strong><code>{props.path}</code>
        <Show when={state()==='applied' || state()==='unknown' || state()==='blocked'}><p>{labels()[state() as 'applied'|'unknown'|'blocked']}</p></Show>
        <Show when={state()==='blocked' || state()==='unknown'}><Button size="sm" variant="outline" onClick={()=>retry(value=>value+1)}>{i18n.t('common.actions.retry')}</Button></Show>
      </div></Show>
      <Show when={result()} fallback={<Show when={failed()} fallback={<span role="status">{i18n.t('common.status.loading')}</span>}><p role="alert">{i18n.t('projects.workFailed')} <Button size="sm" variant="ghost" onClick={() => retry(value => value + 1)}>{i18n.t('common.actions.retry')}</Button></p></Show>}>
        {data => <Show when={!file()}><Show when={!data().returned_sha256} fallback={<><p role="status">{handoff().returned}</p><ProjectPatch patch={data().returned_patch ?? ''}/><code>SHA-256 · {data().returned_sha256}</code></>}><strong>{i18n.t('projectReview.check')} · {data().exit_code < 0 ? i18n.t('projectReview.incomplete') : i18n.t('projectReview.exit',{code:data().exit_code})}</strong>
          <Show when={data().command}><pre>{`${data().command}\n${data().output}`}</pre></Show>
          <Show when={data().patch} keyed>{patch => <><ProjectPatch patch={patch} /><code>SHA-256 · {data().digest}</code></>}</Show>
        </Show></Show>}
      </Show>
    </div>
  </Dialog>;
}
