import { batch, createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { Button, Textarea } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, CheckCircle } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { questionText } from '../i18n/locales/projectQuestions';
import { LocalApiError } from '../services/localApi';
import { fetchSessionJSON } from '../services/sessionHTTP';

type Field = { id:string; label:string; kind:'select'|'write'|'select_or_write'; options?: {id:string; label:string}[] };
type Answer = { id:string; text?:string; option_id?:string };
type Reply = { answers?:Answer[]; dismiss?:boolean };
type Question = {
  question_id:string; thread_id:string; turn_id:string; run_id:string; role_id:string;
  work_item_id?:string; related_work_id?:string; title:string; questions:Field[];
  state:'pending'|'saved'|'delivered'|'dismissed'|'expired'; reply?:Reply;
};
export type ProjectAttention = {
  thread_id:string; project_role_id:string; title:string; work_item_id?:string; run_status:string;
  active_run_id?:string; work_id?:string; delivery_preview?:boolean;
};
type Snapshot = { questions:Question[]; attention:ProjectAttention[] | null };
type Draft = { page:number; answers:Answer[] };
export type ProjectQuestions = ReturnType<typeof createProjectQuestions>;

// Both surfaces share the same question, cursor, answer set and submission lock.
// Only explicitly submitted replies leave memory. Native secrets never enter this store.
export function createProjectQuestions(project: () => string, writable: (role:string) => boolean, visible: () => boolean) {
  const i18n = useI18n();
  const labels = () => questionText[i18n.locale()];
  const [drafts, patch] = createStore<Record<string,Draft | undefined>>({});
  const [data, setData] = createStore<Snapshot>({questions:[],attention:[]});
  const [failed,setFailed] = createSignal(false);
  const [revision,refresh] = createSignal(0);
  const reload = () => refresh(value=>value+1);
  const url = () => '/_redeven_proxy/api/projects/' + project() + '/questions';
  const headers = () => ({'X-Redeven-Project-ID':project()});
  let epoch = 0;
  function clearQuestions() {
    epoch++;
    patch(reconcile({}));
    setData({questions:[],attention:[]});
  }
  createEffect(() => {
    project();
    clearQuestions();
    setFailed(false);
    onCleanup(() => {epoch++;});
  });
  createEffect(() => {
    revision();
    if (!project() || !visible()) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const snapshot = await fetchSessionJSON<Snapshot>(url(), {headers:headers(),signal:abort.signal});
        if (abort.signal.aborted) return;
        batch(() => {
          for (const q of snapshot.questions) {
            if (q.state !== 'pending') patch(q.question_id,undefined);
            else if (!drafts[q.question_id]) patch(q.question_id,{page:0,answers:q.questions.map(field=>({id:field.id}))});
          }
          setData('questions',reconcile(snapshot.questions,{key:'question_id'}));
          setData('attention',reconcile(snapshot.attention,{key:'thread_id'}));
          setFailed(snapshot.attention === null);
        });
      } catch (error) {
        if (abort.signal.aborted) return;
        if (error instanceof LocalApiError && [401,403,404].includes(error.status)) clearQuestions();
        setFailed(true);
      }
      if (!abort.signal.aborted) timer=setTimeout(()=>void read(),5000);
    };
    void read();
    onCleanup(()=>{abort.abort();clearTimeout(timer);});
  });
  const open = createMemo(() => data.questions.filter(q=>q.state==='pending'||q.state==='saved'));
  const [sending, setSending] = createSignal(new Set<string>());
  const [errors,setErrors] = createSignal(new Set<string>());
  async function send(q:Question,reply:Reply) {
    const id=q.question_id;
    if (sending().has(id) || !writable(q.role_id)) return;
    const generation=epoch;
    setSending(previous=>new Set(previous).add(id));
    setErrors(previous=>{const next=new Set(previous);next.delete(id);return next;});
    try {
      const result=await fetchSessionJSON<Question>(url()+'/'+id,{method:'POST',headers:headers(),body:JSON.stringify(reply)});
      if (generation!==epoch) return;
      if (result.question_id!==id || result.thread_id!==q.thread_id) throw new Error('Question changed');
      setData('questions',item=>item.question_id===id,reconcile(result));
    } catch {
      if (generation===epoch) setErrors(previous=>new Set(previous).add(id));
    } finally {
      setSending(previous=>{const next=new Set(previous);next.delete(id);return next;});
      if (generation===epoch) reload();
    }
  }
  function Card(props:{question:Question}) {
    const q=props.question;
    const id=q.question_id;
    const group=createUniqueId();
    const draft=()=>drafts[id]!;
    const page=()=>draft()?.page ?? 0;
    const field=()=>q.questions[page()];
    const answer=()=>draft()?.answers[page()];
    const disabled=()=>!writable(q.role_id)||sending().has(id);
    const complete=(a:Answer)=>!!(a.option_id||a.text?.trim());
    const write=(value:Partial<Answer>)=>patch(id,'answers',page(),reconcile({id:field().id,...value}));
    const last=()=>page()===q.questions.length-1;
    const advance=()=>{
      const missing=draft().answers.findIndex(a=>!complete(a));
      if (!last()) patch(id,'page',page()+1);
      else if (missing>=0) patch(id,'page',missing);
      else void send(q,{answers:draft().answers});
    };
    return <section class="pr-question" aria-label={q.title} data-question={id}>
      <header><strong dir="auto">{q.title}</strong>
        <Show when={q.state==='pending' && q.questions.length>1}><span aria-live="polite">{page()+1} / {q.questions.length}</span></Show>
      </header>
      <Show when={q.state==='pending' && draft()} fallback={
        <Show when={q.state==='saved' && q.reply} fallback={<span role="status"><CheckCircle size={14}/>{labels()[q.state]}</span>}>
          <Button size="sm" disabled={disabled()} onClick={()=>void send(q,q.reply!)}>{labels().saved}</Button>
        </Show>
      }>
        <fieldset disabled={disabled()}>
          <legend dir="auto">{field().label}</legend>
          <For each={field().options}>{option=><label>
            <input type="radio" name={group} checked={answer()?.option_id===option.id} onChange={()=>write({option_id:option.id})}/>
            <bdi>{option.label}</bdi>
          </label>}</For>
          <Show when={field().kind==='select_or_write'}><label>
            <input type="radio" name={group} checked={answer()?.text!==undefined} onChange={()=>write({text:''})}/>{labels().write}
          </label></Show>
          <Show when={field().kind==='write'||answer()?.text!==undefined}>
            <Textarea rows={2} aria-label={field().label} value={answer()?.text ?? ''} onInput={event=>write({text:event.currentTarget.value})}/>
          </Show>
        </fieldset>
        <footer>
          <Button size="sm" variant="ghost" disabled={disabled()} onClick={()=>void send(q,{dismiss:true})}>{labels().dismiss}</Button>
          <Show when={page()>0}><Button size="sm" variant="ghost" disabled={disabled()} onClick={()=>patch(id,'page',page()-1)}>{labels().previous}</Button></Show>
          <Button size="sm" disabled={disabled()||!answer()||!complete(answer())} onClick={advance}>
            {last() && draft().answers.every(complete) ? labels().submit : labels().next}<ChevronRight size={14}/>
          </Button>
        </footer>
      </Show>
      <Show when={errors().has(id)}><span role="alert">{i18n.t('projects.writeFailed')}</span></Show>
    </section>;
  }
  function Cards(props:{item?:string; attempt?:string; thread?:string; turn?:string; run?:string}) {
    return <For each={data.questions.filter(q=> props.thread
      ? q.thread_id===props.thread && q.turn_id===props.turn && q.run_id===props.run
      : q.work_item_id===props.item && (!props.attempt || props.attempt===q.related_work_id))}>{q=><Card question={q}/>}</For>;
  }
  return {Cards, Card, open, attention:()=>data.attention ?? [], failed, reload};
}
