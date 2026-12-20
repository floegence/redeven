import { createEffect, createMemo, createSignal, For, type JSX, on, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, Clock, Refresh } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { collaboration } from '../i18n/locales/projectExecution';
import { runText } from '../i18n/locales/projectRuns';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectRunActivity, ProjectWorkerMark } from './ProjectIdentity';
import { projectWorkerName } from './ProjectRoleExtensions';

type Progress = { phase: 'worker' | 'verification'; since_ms: number; pid?: number; revision?: string };
type Attempt = {
  worker_model?: string; worker_tools?: string[];
  work_id: string; work_item_id: string; project_id: string; worker_agent_id: string; task: string;
  status: string; started_at_ms: number; ended_at_ms?: number; acknowledged: boolean; notice?: string; progress?: Progress;
};
type OutputPage = {chunks: {seq: number; text: string}[]; last_seq: number; has_more: boolean; complete: boolean; sealed: boolean};

export function ProjectRuns(props: {project: string; item: string; goal: string; onStatus: (state?: string) => void; controls: (run: string) => JSX.Element; latest?: string; state?: string; acknowledged?: boolean; phase: (progress: Progress) => string; status: (status: string) => string}) {
  const i18n = useI18n();
  const labels = () => runText[i18n.locale()];
  const [data, setData] = createStore<{attempts?: Attempt[]}>({});
  const history = () => data.attempts;
  const [chosen, choose] = createSignal('');
  const [revision, refresh] = createSignal(0);
  const [failed, setFailed] = createSignal(false);
  const [output, setOutput] = createSignal('');
  const [partial, setPartial] = createSignal(false);
  const [outputFailed, setOutputFailed] = createSignal(false);
  const current = createMemo(() => history()?.find(run => run.work_id === chosen()) ?? history()?.[0]);
  const base = () => '/_redeven_proxy/api/projects/' + props.project + '/work-items/' + props.item + '/runs';
  const read = <Value,>(url: string, signal: AbortSignal, version?: string) => {
    const headers = new Headers({'X-Redeven-Project-ID':props.project});
    if (version) headers.set('X-Redeven-Run-Revision',version);
    return fetchSessionJSON<Value>(url, {signal,headers});
  };
  const time = (value: number) => new Date(value).toLocaleString(i18n.locale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const status = (run: Attempt) => run.status === 'completed' ? labels().finished : props.status(run.status);
  createEffect(on([revision, () => props.latest, () => props.state, () => props.acknowledged], () => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async (version?: string) => {
      try {
        const runs = await read<Attempt[]>(base(),abort.signal,version);
        if (abort.signal.aborted) return;
        if (!runs.every(run => run.work_item_id === props.item && run.project_id === props.project)) throw new Error();
        setData('attempts', reconcile(runs, {key: 'work_id'}));
        setFailed(false);
        if (runs[0] && !runs[0].ended_at_ms) {
          const next = runs[0].progress?.revision;
          timer = setTimeout(() => void load(next), next ? 120 : 1200);
        }
      } catch {
        if (!abort.signal.aborted) {setFailed(true); setData('attempts', undefined);}
      }
    };
    void load();
    onCleanup(() => {abort.abort(); clearTimeout(timer);});
  }));
  const runID = createMemo(() => current()?.work_id);
  createEffect(() => props.onStatus(current() === history()?.[0] ? current()?.status : undefined));
  onCleanup(() => props.onStatus(undefined));
  const outputVersion = createMemo(() => current()?.progress?.revision ?? current()?.status);
  const ended = createMemo(() => !!current()?.ended_at_ms);
  createEffect(on(runID, id => {
    setOutput('');
    setPartial(false);
    setOutputFailed(false);
    if (!id) return;
    const abort = new AbortController();
    const path = base() + '/' + id + '/';
    let cursor = 0;
    let loading = false;
    let pending = false;
    let sealCheck: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      if (loading) { pending = true; return; }
      loading = true;
      try {
        do {
          pending = false;
          const page = await read<OutputPage>(path + cursor, abort.signal);
          if (abort.signal.aborted) return;
          if (page.last_seq < cursor || (page.has_more && page.last_seq === cursor)) throw new Error();
          if (page.last_seq > cursor) setOutput(value => value + page.chunks.map(chunk => chunk.text).join(''));
          cursor = page.last_seq;
          setOutputFailed(false);
          setPartial(page.sealed && !page.complete);
          if (page.has_more) pending = true;
          else if (ended() && !page.sealed && !sealCheck) sealCheck = setTimeout(() => void load(), 500);
        } while (pending && !abort.signal.aborted);
      } catch {
        if (!abort.signal.aborted) setOutputFailed(true);
      } finally {
        loading = false;
      }
    };
    createEffect(on([outputVersion,revision], () => void load()));
    onCleanup(() => { abort.abort(); clearTimeout(sealCheck); });
  }));
  const [now, setNow] = createSignal(Date.now());
  createEffect(on([runID, ended], ([id, done]) => {
    if (!id || done) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    onCleanup(() => clearInterval(timer));
  }));
  function elapsed(run: Attempt) {
    const seconds = Math.max(0, Math.floor(((run.ended_at_ms || now()) - run.started_at_ms) / 1000));
    const minutes = Math.floor(seconds / 60);
    return (minutes ? i18n.t('aiReadiness.diagnostics.elapsedMinutes',{minutes}) + ' ' : '') + i18n.t('aiReadiness.diagnostics.elapsedSeconds',{seconds:seconds % 60});
  }
  const reload = () => refresh(value => value + 1);
  return <section class="pr-runs" aria-label={labels().title}>
    <Show when={failed() || outputFailed()}><div role="alert">{i18n.t('projects.workFailed')} <Button variant="ghost" size="sm" onClick={reload}>{i18n.t('common.actions.retry')}</Button></div></Show>
    <Show when={!history() && !failed()}><span role="status">{i18n.t('common.status.loading')}</span></Show>
    <Show when={history()?.length === 0}><span>{labels().empty}</span><Button variant="ghost" size="sm" onClick={reload}>{i18n.t('common.actions.refresh')}</Button></Show>
    <Show when={runID()} keyed>{id => {
      const run = () => current()!;
      const agent = () => projectWorkerName(run().worker_agent_id);
      return <>
        <header>
          <span class="pr-run-mark" role="img" title={agent()} aria-label={agent()}><ProjectWorkerMark agent={run().worker_agent_id}/></span>
          <div class="pr-run-state">
            <Show when={!ended() && run().status === 'running'}><ProjectRunActivity /></Show>
            <strong role="status" data-state={run().status}>{!ended() && run().progress ? props.phase(run().progress!) : status(run())}</strong>
            <time title={time(run().started_at_ms)}><Clock size={12}/>{elapsed(run())}</time>
            <Show when={ended()}><span>{run().acknowledged ? labels().received : collaboration[i18n.locale()].pending}</span></Show>
          </div>
          <Show when={!ended()}>{props.controls(id)}</Show>
        </header>
        <details class="pr-run-brief">
          <summary><ChevronRight size={13}/>{labels().details}</summary>
          <div class="pr-run-facts">
            <span>{time(run().started_at_ms)}</span>
            <Show when={run().worker_model}>{model => <code class="pr-run-model">{model()}</code>}</Show>
            <Show when={!ended() && run().progress?.pid}>{pid => <code>{i18n.t('runtimeMonitor.pid')} {pid()}</code>}</Show>
          </div>
          <p dir="auto">{run().task || props.goal}</p>
          <Show when={run().status === 'completed' && output() && run().notice && run().notice !== output() && run().notice}>{notice => <p dir="auto">{notice()}</p>}</Show>
        </details>
        <Show when={run().worker_tools?.length}><ol class="pr-run-steps"><For each={run().worker_tools}>{tool => <li><code>{tool}</code></li>}</For></ol></Show>
        <Show when={(run().status !== 'completed' || !output()) && run().notice}>{notice => <p class="pr-run-notice" dir="auto">{notice()}</p>}</Show>
        <div class="pr-output-heading"><h3>{i18n.t('shellBlock.output')}</h3>
          <Show when={partial()}><span role="status">{labels().incomplete}</span></Show>
          <button type="button" class="pr-icon" aria-label={i18n.t('common.actions.refresh')} title={i18n.t('common.actions.refresh')} onClick={reload}><Refresh size={13}/></button>
        </div>
        <Show when={output()} fallback={<Show when={!outputFailed()}><div class="pr-output-empty" role="status" data-waiting={!ended()}>{ended() ? labels().empty : labels().waiting}</div></Show>}>
          <pre dir="auto" tabindex="0">{output()}</pre>
        </Show>
      </>;
    }}</Show>
    <Show when={(history()?.length ?? 0) > 1}>
      <div class="pr-attempts"><For each={history()}>{(run,index) => <button type="button" aria-pressed={run.work_id === runID()} onClick={() => choose(index() ? run.work_id : '')}>
        <ProjectWorkerMark agent={run.worker_agent_id}/><span>{time(run.started_at_ms)}</span><span class="pr-status" data-state={run.status}>{status(run)}</span>
      </button>}</For></div>
    </Show>
  </section>;
}
