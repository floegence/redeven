import { For, Show, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, untrack } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { ArrowUpRight, ChevronDown, ChartNoAxesColumn, RefreshCw } from 'lucide-solid';
import { useI18n } from '../i18n';
import { LocalApiError } from '../services/localApi';
import { AutomationChoice } from './AutomationChoice';
import { request, type Run, type RunSummary } from './api';
import { metric, numbers, unavailable, width, type Counts, type Order, type RunUsage, type UsageStep, type UsageWindow } from './runUsage';
import './automation-usage.css';

export function AutomationRunUsage(props: {
  active: boolean; ready: boolean; run: Run; runs: RunSummary[]; projectID?: string;
  drafting: boolean; onDraft: () => void; opening: boolean; refresh: number; t: (key: string) => string;
  onRun: (id: string) => void; onLocate: (node: string, attempt: string) => void; onDenied: () => void;
}) {
  const i18n = useI18n();
  const t = (key: string) => props.t('usage.' + key);
  const fmt = createMemo(() => numbers(i18n.locale()));
  const date = (at: string) => new Date(at).toLocaleString(i18n.locale(), {year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const source = (id?: string) => id && ['manual','schedule','event','call','completion'].includes(id) ? props.t('flow.'+id) : id;
  const options = createMemo(() => !props.active ? [] : [props.run, ...props.runs.filter(r => r.id !== props.run.id)].map(r => ({ id:r.id, label: [date(r.scheduled_at), source(r.source), 'v'+r.definition_version, r.id.slice(-5)].filter(Boolean).join(' · ') })));
  const [visible, setVisible] = createSignal(!document.hidden);
  const visibility = () => setVisible(!document.hidden);
  document.addEventListener('visibilitychange',visibility);
  onCleanup(() => document.removeEventListener('visibilitychange',visibility));
  type Query = { order: Order; offset: number };
  // A request can fail or arrive late. The displayed controls and rows
  // always describe the same successful server response.
  const [query, setQuery] = createSignal<Query>({order:'input',offset:0});
  const [view, setView] = createStore<Query & { data?: RunUsage }>({...query()});
  const [open, setOpen] = createSignal('');
  const [pending, setPending] = createSignal(false);
  const [failure, setFailure] = createSignal('');
  const [stale, setStale] = createSignal(false);
  const [reload, setReload] = createSignal(0);
  const [compare, setCompare] = createSignal(false);
  const [slow, setSlow] = createSignal(false);
  const activeRun = () => !(props.run.actions?.terminal ?? ['completed','failed','partial','skipped','canceled'].includes(props.run.status));
  const nodes = createMemo(() => new Map((props.run.execution ?? props.run.definition.nodes).map(n => [n.id,n])));
  const name = (s: UsageStep) => {
    const n = nodes().get(s.node_id);
    return [n?.title || s.node_id, s.label || s.item_id || n?.assigned_item?.label || n?.assigned_item?.id, n?.iteration && props.t('runView.iteration')+' '+n.iteration].filter(Boolean).join(' · ');
  };
  const refresh = () => setReload(v => v + 1);
  let list: HTMLDivElement | undefined;
  let body: HTMLElement | undefined;
  let scroll = 0;
  const visibleRows = () => Array.from(list?.querySelectorAll<HTMLElement>('[data-step]') ?? []).filter(el => {
    const box = el.getBoundingClientRect(); return box.bottom > 0 && box.top < window.innerHeight;
  });
  function show(data: RunUsage, sort: Order, start: number, forced: boolean) {
    const changed = sort !== view.order || start !== view.offset;
    const hold = !changed && !forced && view.data && (open() || list?.contains(document.activeElement) || (body?.scrollTop ?? 0) > 20);
    const rows = data.steps;
    const previous = view.data?.steps.map(s => s.id) ?? [];
    const moved = previous.some((id,i) => id !== rows[i]?.id);
    if (hold && moved) {
      const rank = new Map(previous.map((id,i) => [id,i]));
      if (previous.some(id => !rows.some(s => s.id === id))) { setStale(true); return; }
      rows.sort((a,b) => (rank.get(a.id) ?? 50) - (rank.get(b.id) ?? 50));
    }
    setStale(!!hold && moved);
    const animate = moved && !hold && start === view.offset && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const old = new Map((animate ? visibleRows() : []).map(el => [el,el.getBoundingClientRect().top]));
    const paging = view.offset !== start;
    setView(reconcile({ data, order: sort, offset: start }));
    if (paging) list?.scrollIntoView({block:'start'});
    if (animate) for (const [el,y] of old) {
      if (!el.isConnected) continue;
      const dy = y - el.getBoundingClientRect().top;
      for (const a of el.getAnimations()) a.cancel();
      if (dy) el.animate([{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}],{duration:210,easing:'cubic-bezier(.2,.8,.2,1)'});
    }
  }
  const runID = createMemo(() => props.run.id);
  createEffect(on([() => props.projectID,runID], () => { setView('data',undefined); setOpen(''); setCompare(false); scroll=0; }));
  createEffect(on(() => props.active, active => { if (active && body) body.scrollTop = scroll; }));
  let invalidate: (() => void) | undefined;
  createEffect(on([createMemo(() => props.run.revision), createMemo(() => props.run.status), () => props.refresh], () => invalidate?.(), {defer:true}));
  createEffect(() => {
    const id = runID(), project = props.projectID, retry = reload();
    const {order: sort, offset: start} = query();
    if (!props.active || !props.ready || !visible()) return;
    const controller = new AbortController();
    let timer = 0, loading = false, queued = false;
    const later = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(() => void read(false),ms); };
    invalidate = () => { if (loading) queued=true; else later(150); };
    const read = async (force: boolean) => {
      loading = true; setPending(true);
      const wait = window.setTimeout(() => setSlow(true),180);
      let denied = false;
      try {
        const data = await request<RunUsage>('/runs/'+encodeURIComponent(id)+'/usage?sort='+sort+'&offset='+start,undefined,controller.signal,project);
        if (controller.signal.aborted || id !== data.run_id) return;
        if (start > 0 && start >= data.total) { setQuery({order:sort,offset:0}); return; }
        show(data,sort,start,force); setFailure('');
      } catch (e) {
        if (controller.signal.aborted) return;
        denied = e instanceof LocalApiError && [401,403,404].includes(e.status);
        if (denied) { setView('data',undefined); setOpen(''); props.onDenied(); }
        setFailure(denied ? 'denied' : 'error');
      } finally {
        clearTimeout(wait); loading=false;
        if (!controller.signal.aborted) {
          setPending(false); setSlow(false);
          if (!denied && (queued || activeRun())) later(queued ? 150 : 5000);
          queued=false;
        }
      }
    };
    untrack(() => void read(retry > 0));
    onCleanup(() => { controller.abort(); clearTimeout(timer); invalidate=undefined; setPending(false); setSlow(false); });
  });
  const sortBy = (order: Order) => {
    if (failure() || query().order !== order || query().offset !== 0) setQuery({order,offset:0});
  };
  const sample = (p: UsageWindow) => fmt().count(p.input) + (p.window !== '0' ? ' / '+fmt().count(p.window) : '');
  const amount = (s: Counts, key: 'ordinary'|'read'|'write'|'input'|'output') => !s.recorded || s[key]==='0' && (key==='output'?s.output_partial:key==='read'?s.cache_partial:s.partial) ? unavailable : fmt().count(s[key]);
  const Step = (p: { value: UsageStep; max: string }) => {
    const v = () => p.value;
    const id = createUniqueId();
    const expanded = () => open() === v().id;
    const visited = createMemo<boolean>(seen => seen || expanded(), false);
    const value = () => metric(v(),view.order);
    return <article data-step={v().id} classList={{'is-open':expanded()}}>
      <button type="button" class="au-row" aria-expanded={expanded()} aria-controls={id} onClick={() => setOpen(expanded() ? '' : v().id)}>
        <span class="au-name"><ChevronDown size={15}/><span>{name(v())}</span><Show when={v().attempts.length > 1}><small>×{v().attempts.length}</small></Show></span>
        <span class="au-track"><i style={{width:width(value() ?? '0',p.max)}}/></span>
        <b>{value() === undefined || (v().partial && value()==='0') ? unavailable : fmt().count(value()!)}{v().partial && value() !== undefined && value() !== '0' ? '*' : ''}</b>
        <span>{fmt().rate(v())}</span>
      </button>
      <div class="au-fold" id={id} inert={!expanded()} aria-hidden={!expanded()}><div>
        <Show when={visited()}>
        <div class="au-detail">
          <Show when={v().attempts.length>1}><div class="au-sub">{t('input')} {amount(v(),'input')} · {t('output')} {amount(v(),'output')}</div></Show>
          <For each={v().attempts}>{a => <section>
            <header><b>{props.t('attempt')} {a.number}</b><span>{props.t('states.'+a.state)}</span><span>{a.mixed ? t('mixed') : [a.provider,a.model].filter(Boolean).join(' / ') || unavailable}</span>
              <button type="button" disabled={!nodes().has(v().node_id)} onClick={() => props.onLocate(v().node_id,a.id)}>{t('locate')}<ArrowUpRight size={14}/></button>
            </header>
            <Show when={a.recorded} fallback={<p>{t(activeRun()?'waiting':'missing')}</p>}>
              <dl><For each={a.execution==='0' ? ['input','ordinary','read','write','output'] as const : ['input','output'] as const}>{key => <div><dt>{t(key)}</dt><dd>{amount(a,key)}</dd></div>}</For></dl>
              <Show when={a.reasoning && a.reasoning!=='0'}><p>{t('reasoning')} {fmt().count(a.reasoning!)}</p></Show>
              <Show when={a.execution!=='0'}><p>{t('execution')} {fmt().count(a.execution)}</p></Show>
              <Show when={a.peak}>{peak => <p>{t(a.peak_partial?'observed':'peak')} {sample(peak())} · {fmt().peak(peak())} · {date(peak().at)} {a.mixed && [peak().provider,peak().model].filter(Boolean).join(' / ')}</p>}</Show>
              <Show when={a.partial || a.cache_partial || a.output_partial}><p>{t('partial')}</p></Show>
            </Show>
            <Show when={activeRun()}><For each={['confirmed','estimate'] as const}>{key => <Show when={a[key]}>{p => <p>{t(key)} {sample(p())} · {date(p().at)}</p>}</Show>}</For></Show>
          </section>}</For>
        </div></Show>
      </div></div>
    </article>;
  };
  return <section ref={body} hidden={!props.active} inert={!props.active} class="automation-usage" aria-label={t('title')} onScroll={e => {if (props.active) scroll=e.currentTarget.scrollTop;}}>
    <div class="au-page">
      <header class="au-heading"><h2><ChartNoAxesColumn size={17}/>{t('title')} <small>{i18n.t('flowerSurface.reasoningControl.tokenUnit')}</small></h2>
        <Show when={options().length > 1}><AutomationChoice label={props.t('history.instance')} items={options()} value={props.run.id} disabled={!props.ready || props.opening || props.drafting} onChange={id => {if (id!==props.run.id) props.onRun(id);}}/></Show>
      </header>
      <Show when={props.drafting && options().length > 1}><div class="au-alert"><button type="button" onClick={props.onDraft}>{props.t('context')} · {props.t('yourDraft')} <ArrowUpRight size={14}/></button></div></Show>
      <Show when={failure() || !props.ready}><div class="au-alert" role="status">{failure()==='denied'?props.t('recovery.denied'):t('error')}
        <button type="button" disabled={pending()||!props.ready} onClick={refresh}><RefreshCw size={14}/>{props.t('refresh')}</button></div></Show>
      <Show when={view.data} fallback={<Show when={slow()}><div role="status" class="au-placeholder">{props.t('runView.loading')}</div></Show>}>{data => <>
        <Show when={data().recorded} fallback={<div class="au-placeholder" role="status">{t(activeRun()?'waiting':data().total?'missing':'none')}</div>}>
          <div class="au-metrics">
            <div><span>{t(data().partial?'recorded':'input')}</span><strong>{amount(data(),'input')}</strong><Show when={data().previous}>{old => <small>{fmt().delta(data(),old())}</small>}</Show></div>
            <div><span>{t('rate')}</span><strong>{fmt().rate(data())}</strong><Show when={data().previous}>{old => <small>{fmt().points(data(),old(),t('pp'))}</small>}</Show></div>
            <div><span>{t(data().peak_partial ? 'observed':'peak')}</span><strong>{fmt().peak(data().peak)}</strong><Show when={data().peak}>{p => <small>{sample(p())} · {nodes().get(p().node ?? '')?.title || p().node} {p().attempt && '· '+props.t('attempt')+' '+p().attempt}</small>}</Show></div>
          </div>
          <Show when={data().previous}>{old => <div class="au-compare"><button type="button" aria-expanded={compare()} onClick={() => setCompare(!compare())}>{t('compare')} · {date(old().at)} <ChevronDown size={14}/></button>
            <Show when={compare()}><p>{t('input')} {amount(old(),'input')} · {t('rate')} {fmt().rate(old())} · {t('retries')} {old().retries} → {data().retries}</p><p>{t('baseline')}</p></Show></div>}</Show>
          <Show when={data().input!=='0'}>
            <Show when={!data().partial}><div class="au-composition" aria-hidden="true"><i style={{width:width(data().hits,data().input)}}/><i style={{width:width(BigInt(data().covered)-BigInt(data().hits),data().input)}}/></div></Show>
            <div class="au-legend">
              <span><i/>{t('read')} <b>{data().covered==='0' ? unavailable : fmt().count(data().hits)}</b></span>
              <button type="button" disabled={data().covered==='0'} onClick={() => sortBy('miss')}><i/>{t('miss')} <b>{data().covered==='0' ? unavailable : fmt().count(BigInt(data().covered)-BigInt(data().hits))}</b></button>
              <Show when={data().input!==data().covered}><span class="au-unknown"><i/>{t('unknown')} <b>{fmt().count(BigInt(data().input)-BigInt(data().covered))}</b></span></Show>
            </div>
          </Show>
          <div class="au-sub">{t('output')} <b>{amount(data(),'output')}</b><Show when={data().reasoning && data().reasoning!=='0'}> · {t('reasoning')} <b>{fmt().count(data().reasoning!)}</b></Show><Show when={data().execution!=='0'}> · {t('execution')} <b>{fmt().count(data().execution)}</b></Show><Show when={data().retries}> · {t('retries')} {data().retries}</Show></div>
          <Show when={data().partial || data().cache_partial || data().output_partial || data().peak_partial}><p class="au-sub">* {t('partial')} · {t('covered')} {fmt().count(data().covered)}</p></Show>
        </Show>
        <Show when={data().total}>
          <div ref={list} class="au-list" data-order={view.order} aria-busy={pending()}>
            <header><h3>{props.t('recovery.steps')} <small>{data().total}</small></h3>
              <Show when={stale()}><button type="button" onClick={refresh}><RefreshCw size={13}/>{t('reorder')}</button></Show>
              <div class="au-switch" data-order={view.order}><For each={['input','miss'] as const}>{key => <button type="button" aria-pressed={view.order===key} onClick={() => sortBy(key)}>{t(key)}</button>}</For></div>
            </header>
            <div class="au-columns"><span>{props.t('runView.instance')}</span><span/><span>{t(view.order)}</span><span>{t('rate')}</span></div>
            <For each={data().steps}>{step => <Step value={step} max={data().max}/>}</For>
            <Show when={data().total>50}><nav><button type="button" disabled={pending() || view.offset===0} onClick={() => setQuery({order:view.order,offset:view.offset-50})}>‹ {t('prev')}</button><span>{view.offset+1}–{view.offset+data().steps.length} / {data().total}</span><button type="button" disabled={pending() || view.offset+50>=data().total} onClick={() => setQuery({order:view.order,offset:view.offset+50})}>{t('next')} ›</button></nav></Show>
          </div>
        </Show>
        <footer><span>{t('scope')}</span><time dateTime={data().at}>{date(data().at)}</time></footer>
      </>}</Show>
    </div>
  </section>;
}
