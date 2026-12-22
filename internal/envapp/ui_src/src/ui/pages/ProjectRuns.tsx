import { batch, createEffect, createMemo, createSignal, For, type JSX, on, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, Clock, Refresh } from '@floegence/floe-webapp-core/icons';
import { CodeXml, Terminal } from 'lucide-solid';
import { FlowerMarkdownBlock } from '../../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';
import { ProjectWorkerSteps, type WorkerActivity } from './ProjectWorkerSteps';
import { ProjectSelect } from './ProjectChrome';
import { CopyButton } from './settings/SettingsPrimitives';
import { projectRunOutput } from './projectRunOutput';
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
type OutputPage = {activity?: WorkerActivity; chunks: {seq: number; text: string}[]; last_seq: number; has_more: boolean; complete: boolean; sealed: boolean};

// Own the cursor, requests and view state for exactly one selected run. Publish
// contiguous pages together so a split JSON record never flashes as Markdown.
function createRunOutput(read: (cursor: number, signal: AbortSignal) => Promise<OutputPage>,
  version: () => string, revision: () => number, ended: () => boolean) {
  const [activity, setActivity] = createStore<WorkerActivity>({steps:[]});
  const [output, setOutput] = createSignal<string>();
  const [partial, setPartial] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const abort = new AbortController();
  let cursor = 0;
  let buffered = '';
  const publish = () => {
    setOutput(value => (value ?? '') + buffered);
    buffered = '';
  };
  let loading = false;
  let pending = false;
  let sealCheck: ReturnType<typeof setTimeout> | undefined;
  const load = async () => {
    if (loading) { pending = true; return; }
    loading = true;
    try {
      do {
        pending = false;
        const page = await read(cursor, abort.signal);
        if (abort.signal.aborted) return;
        if (page.last_seq < cursor || (page.has_more && page.last_seq === cursor)) throw new Error();
        if (page.last_seq > cursor) buffered += page.chunks.map(chunk => chunk.text).join('');
        cursor = page.last_seq;
        if (!page.has_more) {
          batch(() => {
            setActivity(reconcile(page.activity ?? {steps:[]}, {key:'seq'}));
            publish();
          });
        }
        setFailed(false);
        setPartial(page.sealed && !page.complete);
        if (page.has_more) pending = true;
        else if (ended() && !page.sealed && !sealCheck) sealCheck = setTimeout(() => void load(), 500);
      } while (pending && !abort.signal.aborted);
    } catch {
      if (!abort.signal.aborted) { publish(); setFailed(true); }
    } finally {
      loading = false;
    }
  };
  createEffect(on([version, revision], () => void load()));
  onCleanup(() => { abort.abort(); clearTimeout(sealCheck); });
  return { output, partial, failed, activity };
}

export function ProjectRuns(props: {
  project: string; item: string; goal: string; chosen: string; choose: (id: string) => void;
  update?: string; seen: (update:string) => void;
  onStatus: (state?: string) => void; onSettled: () => void; controls: (run: string) => JSX.Element;
  latest?: string; state?: string; acknowledged?: boolean; phase: (progress: Progress) => string; status: (status: string) => string;
}) {
  const i18n = useI18n();
  const labels = () => runText[i18n.locale()];
  const [data, setData] = createStore<{attempts?: Attempt[]}>({});
  const history = () => data.attempts;
  const [revision, refresh] = createSignal(0);
  const [failed, setFailed] = createSignal(false);
  const byID = createMemo(() => new Map(history()?.map(run => [run.work_id, run])));
  const current = createMemo(() => props.chosen ? byID().get(props.chosen) : history()?.[0]);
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
        if (runs[0]?.ended_at_ms && runs[0].work_id === props.latest && (props.state === 'running' || props.state === 'accepted')) props.onSettled();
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
  createEffect(() => props.onStatus(history()?.length === 1 ? current()?.status : undefined));
  onCleanup(() => props.onStatus(undefined));
  const ended = createMemo(() => !!current()?.ended_at_ms);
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
  const options = createMemo(() => (history() ?? []).map((run, index, all) => ({
    value: run.work_id,
    label: labels().attempt.replace('{number}', String(all.length - index)) + (index === 0 ? ' · ' + labels().latest : ''),
    description: projectWorkerName(run.worker_agent_id) + ' · ' + time(run.started_at_ms),
  })));
  let section!: HTMLElement;
  createEffect(on(() => props.chosen, () => section.closest('.pr-panel-body')?.scrollTo(0, 0)));
  const reload = () => refresh(value => value + 1);
  return <section ref={section} class="pr-runs" aria-label={labels().title}>
    <Show when={failed() || (history() && props.chosen && !current())}><div role="alert">{i18n.t('projects.workFailed')} <Button variant="ghost" size="sm" onClick={reload}>{i18n.t('common.actions.retry')}</Button></div></Show>
    <Show when={!history() && !failed()}><span role="status">{i18n.t('common.status.loading')}</span></Show>
    <Show when={!props.chosen && history()?.length === 0}><span>{labels().empty}</span><Button variant="ghost" size="sm" onClick={reload}>{i18n.t('common.actions.refresh')}</Button></Show>
    <Show when={current()}>{run => <header class="pr-run-header">
      <div class="pr-run-state">
        <span class="pr-run-mark" role="img" aria-label={projectWorkerName(run().worker_agent_id)}><ProjectWorkerMark agent={run().worker_agent_id}/></span>
        <b aria-hidden="true">{projectWorkerName(run().worker_agent_id)}</b>
        <strong role="status" data-state={run().status}>
          <Show when={!ended() && run().status === 'running'}><ProjectRunActivity /></Show>
          {!ended() && run().progress ? props.phase(run().progress!) : status(run())}
        </strong>
      </div>
      <Show when={options().length > 1}>
        <ProjectSelect ariaLabel={labels().history} class="pr-run-picker" popupClass="pr-run-menu" value={runID()} options={options()}
          onChange={props.choose}
          renderOption={option => {
            const attempt = byID().get(option.value)!;
            return <span class="pr-run-option">
              <span>{option.label}</span><span class="pr-run-result" data-state={attempt.status}>{status(attempt)}</span>
              <small>{option.description}</small>
            </span>;
          }} />
      </Show>
      <Show when={!ended() && runID()} keyed>{id => props.controls(id)}</Show>
    </header>}</Show>
    <Show when={runID()} keyed>{id => {
      const run = () => byID().get(id)!;
      const path = base() + '/' + id + '/';
      const version = createMemo(() => JSON.stringify([run().status,run().ended_at_ms,run().progress?.revision]));
      const { output, partial, failed, activity } = createRunOutput((cursor, signal) => read(path + cursor, signal), version, revision, ended);
      createEffect(() => {
        const update=props.update;
        if (!update || props.latest!==id || !ended() || failed() || output()===undefined) return;
        const observer=new IntersectionObserver(entries=>{
          if (!entries.some(entry=>entry.isIntersecting) || document.visibilityState!=='visible' || section.closest('[inert]')) return;
          if (props.update===update && runID()===id && props.latest===id) props.seen(update);
          observer.disconnect();
        });
        observer.observe(section);
        onCleanup(()=>observer.disconnect());
      });
      const notice = createMemo(() => run().notice?.trim() !== output()?.trim() ? run().notice : undefined);
      const assignment = () => run().task || props.goal;
      const inDetails = () => run().status === 'completed' && !!output();
      return <div class="pr-run-body">
        <details class="pr-run-brief">
          <summary>
            <span class="pr-run-duration" title={time(run().started_at_ms)}><Clock size={13}/>{elapsed(run())}</span>
            <Show when={ended()}><span>{run().acknowledged ? labels().received : collaboration[i18n.locale()].pending}</span></Show>
            <span class="pr-run-toggle">{labels().details}<ChevronRight size={13}/></span>
          </summary>
          <div class="pr-run-input">
            <div class="pr-run-facts">
              <time>{time(run().started_at_ms)}</time>
              <Show when={run().worker_model}>{model => <code class="pr-run-model">{model()}</code>}</Show>
              <Show when={!ended() && run().progress?.pid}>{pid => <code>{i18n.t('runtimeMonitor.pid')} {pid()}</code>}</Show>
            </div>
            <div class="pr-run-input-title"><h3>{labels().assignment}</h3><CopyButton iconOnly value={assignment()} label={i18n.t('settings.copyValue',{value:labels().assignment})}/></div>
            <RunMarkdown text={assignment()} />
            <Show when={!activity.steps.length && run().worker_tools?.length}><ol class="pr-run-steps"><For each={run().worker_tools}>{tool => <li><code>{tool}</code></li>}</For></ol></Show>
            <Show when={inDetails() && notice()}>{text => <div class="pr-run-note"><RunMarkdown text={text()}/></div>}</Show>
          </div>
        </details>
        <Show when={activity.steps.length}>
          <ProjectWorkerSteps activity={activity} ended={ended()} hasReport={!!output() && run().status === 'completed'} failure={props.status('failed')} />
        </Show>
        <Show when={!inDetails() && (run().status !== 'completed' || output() !== undefined) && notice()}>{text =>
          <div class="pr-run-notice" data-state={run().status}><RunMarkdown text={text()} /></div>
        }</Show>
        <Show when={!activity.steps.length || !!output() || partial() || failed()}>
          <RunOutput text={output() ?? ''} loaded={output() !== undefined} ended={ended()} partial={partial()} failed={failed()} reload={reload} />
        </Show>
      </div>;
    }}</Show>
  </section>;
}

function RunMarkdown(props: {text: string; live?: boolean}) {
  const i18n = useI18n();
  return <div dir="auto"><FlowerMarkdownBlock webLinksOnly userLineBreaks content={props.text} streaming={props.live}
    copyCodeLabel={i18n.t('chatChrome.copyCode')} codeCopiedLabel={i18n.t('chatChrome.copied')} /></div>;
}

function RunOutput(props: {text: string; loaded: boolean; ended: boolean; partial: boolean; failed: boolean; reload: () => void}) {
  const i18n = useI18n();
  const labels = () => runText[i18n.locale()];
  const [raw, setRaw] = createSignal(false);
  const content = createMemo(() => projectRunOutput(props.text));
  const copyValue = () => raw() ? props.text : content().report || props.text;
  const outputLabel = () => i18n.t('shellBlock.output');
  return <section class="pr-output" aria-label={outputLabel()}>
    <div class="pr-output-heading">
      <h3>{outputLabel()}</h3>
      <Show when={props.partial}><span role="status">{labels().incomplete}</span></Show>
      <div class="pr-output-actions">
        <Show when={props.text}>
          <button type="button" class="pr-icon pr-raw-toggle" aria-pressed={raw()} onClick={() => setRaw(value => !value)}><CodeXml size={14}/>{labels().raw}</button>
          <CopyButton iconOnly label={i18n.t('settings.copyValue',{value:raw() ? labels().raw : outputLabel()})} value={copyValue()}/>
        </Show>
        <button type="button" class="pr-icon" aria-label={i18n.t('common.actions.refresh')} title={i18n.t('common.actions.refresh')} onClick={props.reload}><Refresh size={14}/></button>
      </div>
    </div>
    <Show when={props.failed}><div role="alert">{i18n.t('shellBlock.failedToLoadOutput')} <Button variant="ghost" size="sm" onClick={props.reload}>{i18n.t('common.actions.retry')}</Button></div></Show>
    <Show when={props.text} fallback={<Show when={!props.failed}>
      <div class="pr-output-empty" role="status" data-waiting={!props.ended}>{!props.loaded ? i18n.t('shellBlock.loadingOutput') : props.ended ? labels().empty : labels().waiting}</div>
    </Show>}>
      <Show when={!raw()} fallback={<pre class="pr-output-raw" dir="auto" tabindex="0">{props.text}</pre>}>
        <Show when={content().commands.length}>
          <section class="pr-commands">
            <h4><Terminal size={14}/>{labels().commands}<span>{content().commands.length}</span></h4>
            <For each={content().commands}>{(entry, index) => <details class="pr-command">
              <summary><ChevronRight size={13}/><span>{index() + 1}</span>
                <code dir="ltr">{entry.command}</code><span class="pr-command-label">{i18n.t('shellBlock.command')}</span>
                <span data-error={entry.exit_code !== 0}>{i18n.t('projectReview.exit',{code:entry.exit_code})}</span>
              </summary>
              <div class="pr-command-body">
                <div class="pr-command-input"><pre dir="ltr">{entry.command}</pre><CopyButton iconOnly value={entry.command} label={i18n.t('shellBlock.copyCommand')}/></div>
                <div class="pr-command-output"><h5>{outputLabel()}</h5><Show when={entry.output}><CopyButton iconOnly value={entry.output} label={i18n.t('settings.copyValue',{value:outputLabel()})}/></Show></div>
                <pre dir="auto">{entry.output || labels().empty}</pre>
              </div>
            </details>}</For>
          </section>
        </Show>
        <Show when={content().report}>{text => <RunMarkdown text={text()} live={!props.ended}/>}</Show>
        <Show when={content().log}>{log => <pre class="pr-output-raw" dir="auto" tabindex="0">{log()}</pre>}</Show>
      </Show>
    </Show>
  </section>;
}
