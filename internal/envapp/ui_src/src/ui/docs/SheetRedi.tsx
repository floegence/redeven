import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { batch, createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import {
  FileText,
  ArrowRight,
  ArrowUp,
  Check,
  History,
  MessageSquarePlus,
  ScanLine,
  Square,
  X,
} from 'lucide-solid';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { bytes } from './documentText';
import { createWriting, type SheetSession } from './writing';
import { WritingHistory } from './WritingHistory';
import { ChartView } from './SheetCharts';
import { PivotView } from './SheetPivots';
import { parseArea } from './gridRules';
import type { ReportDraft } from './SheetReport';
import { seriesSignals, type SeriesHints } from './sheetSignals';
import { Signals } from './SignalView';
import { profile, pivotData, type Pivot } from './sheetAnalysis';
import { chartData } from './chartData';
import { maxCharts, type Chart, address, position, type Workbook } from './workbook';
import type { DocsWorkspace, Label } from './workspace';
import type { Calculation } from './sheetEngine';

import { createPreview, type Pair } from './sheetPreview';
function cells(reply: string): Pair[] {
  return reply.startsWith('{') ? [] : (JSON.parse(reply) as Pair[]);
}
export function SheetRedi(props: {
  w: DocsWorkspace;
  t: (key: Label) => string;
  session: SheetSession;
  open: boolean;
  range: string;
  calc?: Calculation;
  close: () => void;
  restart: () => void;
  commit: (next: Workbook) => void;
  report: (value: ReportDraft) => void;
  locate: (id: string, key: string) => void;
}) {
  const { w, t, session } = props;
  const i18n = useI18n();
  const modes = ['sheetAnalyze', 'sheetGenerate', 'editMode', 'sheetCleanAI', 'sheetChart', 'sheetPivot'] as const;
  const ideas = [
    'sheetAskIdea',
    'sheetFormulaIdea',
    'sheetEditIdea',
    'sheetCleanIdea',
    'sheetChartIdea',
    'sheetPivotIdea',
  ] as const;
  const [mode, setMode] = createSignal<(typeof modes)[number]>('sheetAnalyze');
  const [prompt, setPrompt] = createSignal(''),
    [pending, setPending] = createSignal(''),
    [error, setError] = createSignal<Label>(),
    [history, setHistory] = createSignal(false),
    [applied, setApplied] = createSignal(false);
  let input: HTMLTextAreaElement | undefined, log!: HTMLDivElement, abort: AbortController | undefined;
  const chat = createWriting(
    w,
    session,
    () => props.open,
    props.restart,
    () => !!prompt().trim(),
  );
  const v = chat.thread;
  const target = createMemo(() => {
    const [id, range] = (v().selection ?? '!').split('!');
    const tab = session.base.workbook!.sheets.findIndex((s) => s.id === id);
    return { id, range, tab, sheet: session.base.workbook!.sheets[tab] };
  });
  const stale = () =>
    w.head()?.revision !== v().revision ||
    session.base.revision !== v().revision ||
    w.head()?.grant !== session.base.grant ||
    !target().sheet ||
    w.dirty() ||
    !!w.remote();
  const locked = () =>
    stale() ||
    !w.editable() ||
    w.gridTask() ||
    chat.syncing() ||
    !!chat.failure() ||
    chat.loading() ||
    !!pending() ||
    w.composing() ||
    applied();
  const lastEdit = createMemo(() =>
    chat
      .turns()
      .map((turn) => turn.ask)
      .lastIndexOf(false),
  );
  const [picked, setPicked] = createSignal<number[]>([]);
  const currentEdit = createMemo(() => chat.turns()[lastEdit()]);
  const proposed = createMemo(() => {
    const edit = currentEdit();
    return edit ? cells(edit.reply) : [];
  });
  const [dismissed, dismiss] = createSignal(false);
  createEffect(() => {
    setPicked(proposed().map((_, i) => i));
    dismiss(false);
  });
  const preview = createPreview(
    () => props.open && !stale() && !dismissed() && !applied(),
    session.base.workbook!,
    () => target().tab,
    proposed,
    picked,
  );
  const whenReady = () =>
    queueMicrotask(() => {
      if (props.open) input?.focus();
    });
  const reveal = () =>
    queueMicrotask(() => {
      if (log) log.scrollTop = log.scrollHeight;
    });
  createEffect(() => {
    if (props.open) whenReady();
  });
  function stop() {
    abort?.abort();
    abort = undefined;
    if (pending()) setPrompt(pending());
    setPending('');
  }
  createEffect(() => {
    if (stale() && pending()) stop();
  });
  onCleanup(() => abort?.abort());
  const canSend = () => !locked() && !!prompt().trim() && bytes(prompt().trim()) <= 4096 && !!props.calc;
  async function send() {
    if (!canSend()) return;
    const { range, sheet, tab } = target();
    const [first, last] = range.split(':').map(position);
    if (!first || !last) return;
    if (mode() === 'sheetPivot') {
      if (Object.keys(sheet.pivots ?? {}).length >= 12) {
        setError('sheetViewLimit');
        return;
      }
      if (first.x >= last.x || first.y >= last.y) {
        setError('sheetSourceHint');
        return;
      }
    }
    if (mode() === 'sheetChart') {
      if (Object.keys(sheet.charts ?? {}).length >= maxCharts) {
        setError('sheetChartLimit');
        return;
      }
      if (first.x >= last.x || last.x - first.x > 6 || first.y >= last.y || last.y - first.y > 200) {
        setError('sheetChartHint');
        return;
      }
    }
    const results: Record<string, string> = {};
    for (let y = first.y; y <= last.y; y++)
      for (let x = first.x; x <= last.x; x++) {
        const a = address({ x, y });
        if (sheet.cells[a]?.startsWith('=')) results[a] = props.calc?.values[tab]?.[a]?.value ?? '';
      }
    const signals: SeriesHints = {};
    if (mode() === 'sheetAnalyze') {
      for (const field of insight()) {
        if (field.numeric < 4) continue;
        const stats = field.signals;
        if (stats?.forecast) signals[field.col] = { ...stats.forecast, outliers: stats.outliers.slice(0, 8) };
      }
    }
    const message = prompt().trim();
    const controller = new AbortController();
    abort = controller;
    batch(() => {
      setPrompt('');
      setPending(message);
      setError();
    });
    reveal();
    try {
      const status = await chat.send(message, mode() === 'sheetAnalyze', controller.signal, {
        results,
        signals: Object.keys(signals).length ? signals : undefined,
        pivot: mode() === 'sheetPivot',
        chart: mode() === 'sheetChart',
        formulas: mode() === 'sheetGenerate',
        clean: mode() === 'sheetCleanAI',
      });
      if (status === 'unchanged') setError('sheetCleanDone');
    } catch (e) {
      if (abort === controller) {
        setPrompt(message);
        const status = (e as { status?: number }).status;
        setError(
          status === 413
            ? 'sheetRangeLimit'
            : status === 409
              ? 'stale'
              : status === 503
                ? 'rediFailed'
                : status === 502
                  ? 'sheetResponse'
                  : 'failed',
        );
        if (status === 409) void w.refresh();
      }
    } finally {
      if (abort === controller) {
        abort = undefined;
        setPending('');
        reveal();
        whenReady();
      }
    }
  }
  const chart = (reply: string): Chart => ({ ...JSON.parse(reply), range: target().range });
  const insight = createMemo(() => {
    const r = parseArea(target().range ?? '');
    const values = props.calc?.values[target().tab];
    if (!r || r.top === r.bottom || !values || stale()) return [];
    return profile(r, values).map((f) => ({
      ...f,
      signals: f.numeric >= 4 ? seriesSignals(r, f.col, values) : undefined,
    }));
  });
  const nf = createMemo(() => new Intl.NumberFormat(i18n.locale(), { maximumFractionDigits: 4 }));
  function pivot(reply: string) {
    if (!reply.startsWith('{')) return;
    const p = JSON.parse(reply);
    if (p.kind === 'pivot') return { ...p, range: target().range } as Pivot;
  }
  async function insertView() {
    if (locked()) return;
    const ok = await w.applyCells(v(), [0], props.commit);
    if (ok) {
      setApplied(true);
      setError();
    } else setError('failed');
  }
  async function apply() {
    if (locked() || !picked().length || !preview.result()) return;
    const ok = await w.applyCells(v(), picked(), props.commit);
    if (ok) {
      setApplied(true);
      setError();
    } else setError('failed');
  }
  return (
    <aside class="docs-redi sheets-redi" hidden={!props.open} aria-label={t('redi')}>
      <header>
        <RediIcon size={20} />
        <strong>{t('redi')}</strong>
        <span class="docs-space" />
        <button
          type="button"
          class="docs-icon"
          aria-label={t('chats')}
          title={t('chats')}
          disabled={!!pending() || chat.loading() || w.busy()}
          onClick={() => setHistory(true)}
        >
          <History />
        </button>
        <button
          type="button"
          class="docs-icon"
          aria-label={t('newChat')}
          title={t('newChat')}
          disabled={!!pending() || w.busy()}
          onClick={props.restart}
        >
          <MessageSquarePlus />
        </button>
        <button type="button" class="docs-icon" aria-label={i18n.t('common.actions.close')} onClick={props.close}>
          <X />
        </button>
      </header>
      <Show when={history()}>
        <WritingHistory
          t={t}
          chat={chat}
          close={() => setHistory(false)}
          chosen={() => {
            setHistory(false);
            setApplied(false);
            setPrompt('');
            setError();
            reveal();
            whenReady();
          }}
        />
      </Show>
      <div class="sheets-context">
        <span title={target().sheet?.name}>
          <ScanLine size={15} />
          {target().sheet?.name} ·{' '}
          {target().range.split(':')[0] === target().range.split(':')[1]
            ? target().range.split(':')[0]
            : target().range}
        </span>
        <small>#{v().revision}</small>
        <Show when={props.range !== v().selection && !stale()}>
          <button type="button" disabled={!!pending()} onClick={props.restart}>
            {t('sheetRetarget')}
          </button>
        </Show>
      </div>
      <div class="docs-turns" role="log" aria-label={t('redi')} ref={log}>
        <Show when={chat.loading()}>{i18n.t('common.status.loading')}</Show>
        <Show when={chat.failure()}>
          <button type="button" onClick={() => void chat.refresh()}>
            {t('retry')}
          </button>
        </Show>
        <Show when={chat.first() > 1}>
          <Button
            size="sm"
            variant="ghost"
            disabled={(locked() && !stale()) || !!pending()}
            onClick={() => void chat.earlier()}
          >
            {t('earlier')}
          </Button>
        </Show>
        <Show when={!chat.loading() && !chat.turns().length && !pending()}>
          <div class="docs-ideas">
            <p>{t('sheetPrivacy')}</p>
            <Show when={insight().length}>
              <details class="sheets-insight">
                <summary>
                  {t('sheetProfile')} · {target().range}
                </summary>
                <small>{t('sheetHeader')}</small>
                <small>{t('sheetMethod')}</small>
                <For each={insight()}>
                  {(f) => (
                    <div>
                      <strong>
                        {f.col} · {f.name}
                      </strong>
                      <p>
                        {t('sheetDistinct')} {f.distinct} · {t('sheetBlanks')} {f.missing} · {t('sheetErrors')}{' '}
                        {f.errors}
                      </p>
                      <Show when={f.numeric}>
                        <p>
                          {t('sheetAverage')} {nf().format(f.sum / f.numeric)}
                        </p>
                        <div>
                          <button type="button" onClick={() => props.locate(target().id, f.low)}>
                            {t('sheetMin')} {nf().format(f.min)} · {f.low}
                          </button>
                          <button type="button" onClick={() => props.locate(target().id, f.high)}>
                            {t('sheetMax')} {nf().format(f.max)} · {f.high}
                          </button>
                        </div>
                      </Show>
                      <Show when={f.numeric >= 4 && props.calc?.values[target().tab]}>
                        {(values) => (
                          <Signals
                            signals={f.signals}
                            values={values()}
                            t={t}
                            locate={(a) => props.locate(target().id, a)}
                          />
                        )}
                      </Show>
                    </div>
                  )}
                </For>
              </details>
            </Show>
            <button
              type="button"
              onClick={() => {
                setMode('sheetAnalyze');
                setPrompt(t('sheetReportIdea'));
                whenReady();
              }}
            >
              <FileText size={14} />
              {t('sheetReportIdea')}
            </button>
            <For each={modes}>
              {(kind, i) => (
                <button
                  type="button"
                  onClick={() => {
                    setMode(kind);
                    setPrompt(t(ideas[i()]));
                    whenReady();
                  }}
                >
                  <RediIcon size={16} scene="working" />
                  {t(ideas[i()])}
                </button>
              )}
            </For>
          </div>
        </Show>
        <For each={chat.turns()}>
          {(turn, i) => (
            <article>
              <div class="docs-user-turn">{turn.request}</div>
              <Show
                when={!turn.ask}
                fallback={
                  <>
                    <div class="docs-answer">{turn.reply}</div>
                    <Show when={!stale()}>
                      <Button
                        size="sm"
                        variant="outline"
                        class="sheet-make-report"
                        disabled={locked()}
                        onClick={() =>
                          props.report({
                            source: session.base,
                            tab: target().sheet,
                            range: target().range,
                            notes: turn.reply,
                          })
                        }
                      >
                        <FileText size={14} />
                        {t('sheetReport')}
                      </Button>
                    </Show>
                  </>
                }
              >
                <Show
                  when={!turn.reply.startsWith('{')}
                  fallback={
                    <Show
                      when={pivot(turn.reply)}
                      fallback={
                        <div class="sheets-chart-review">
                          <Show
                            when={i() === lastEdit() && !applied() && !stale() && !dismissed()}
                            fallback={
                              <p>
                                {t('sheetChart')} · {chart(turn.reply).title}
                              </p>
                            }
                          >
                            <ChartView t={t} chart={chart(turn.reply)} values={props.calc?.values[target().tab]} />
                            <div class="docs-controls">
                              <Button size="sm" variant="ghost" disabled={locked()} onClick={() => dismiss(true)}>
                                {t('dismiss')}
                              </Button>
                              <Button
                                size="sm"
                                disabled={
                                  locked() || !chartData(chart(turn.reply), props.calc?.values[target().tab] ?? {})
                                }
                                onClick={() => void insertView()}
                              >
                                <Check size={14} />
                                {t('sheetInsertChart')}
                              </Button>
                            </div>
                          </Show>
                        </div>
                      }
                    >
                      {(p) => {
                        const data = createMemo(() =>
                          !stale() && i() === lastEdit() && !dismissed() && !applied() && props.calc
                            ? pivotData(p(), props.calc.values[target().tab], { t, raw: target().sheet.cells })
                            : undefined,
                        );
                        return (
                          <div class="sheets-pivot-review">
                            <strong>
                              {t('sheetPivot')} · {p().title}
                            </strong>
                            <Show when={i() === lastEdit() && !applied() && !stale() && !dismissed()}>
                              <Show when={data()} fallback={<p role="status">{t('sheetPivotHint')}</p>}>
                                {(d) => <PivotView p={p()} data={d()} t={t} />}
                              </Show>
                              <div class="docs-controls">
                                <Button size="sm" variant="ghost" disabled={locked()} onClick={() => dismiss(true)}>
                                  {t('dismiss')}
                                </Button>
                                <Button size="sm" disabled={locked() || !data()} onClick={() => void insertView()}>
                                  <Check size={14} />
                                  {t('sheetInsertPivot')}
                                </Button>
                              </div>
                            </Show>
                          </div>
                        );
                      }}
                    </Show>
                  }
                >
                  <Show
                    when={i() === lastEdit() && !applied() && !stale() && !dismissed()}
                    fallback={
                      <details>
                        <summary>{t('review')}</summary>
                        <For each={cells(turn.reply)}>
                          {(pair) => (
                            <div class="sheets-old-edit">
                              <b>{pair[0]}</b> {pair[1] || '∅'}
                            </div>
                          )}
                        </For>
                      </details>
                    }
                  >
                    <div class="sheets-review">
                      <div>
                        <strong>
                          {t('selected')} · {picked().length}/{proposed().length}
                        </strong>
                        <button
                          type="button"
                          disabled={locked()}
                          onClick={() =>
                            setPicked(picked().length === proposed().length ? [] : proposed().map((_, j) => j))
                          }
                        >
                          {t(picked().length === proposed().length ? 'clearAll' : 'selectAll')}
                        </button>
                      </div>
                      <For each={proposed()}>
                        {([a, value], idx) => (
                          <div class="sheets-proposal" data-picked={picked().includes(idx())}>
                            <input
                              type="checkbox"
                              aria-label={a}
                              disabled={locked()}
                              checked={picked().includes(idx())}
                              onChange={(e) =>
                                setPicked(
                                  e.currentTarget.checked ? [...picked(), idx()] : picked().filter((j) => j !== idx()),
                                )
                              }
                            />
                            <button type="button" title={a} onClick={() => props.locate(target().id, a)}>
                              <b>{a}</b>
                              <span>
                                <del>{target().sheet?.cells[a] || '∅'}</del>
                                <ArrowRight size={13} />
                                <ins>{value || '∅'}</ins>
                                <Show when={picked().includes(idx()) && value.startsWith('=') && preview.result()?.[a]}>
                                  {(cell) => <output data-error={cell().error}>{cell().value}</output>}
                                </Show>
                              </span>
                            </button>
                          </div>
                        )}
                      </For>
                      <Show when={preview.error()}>{(message) => <small role="alert">{t(message())}</small>}</Show>
                      <div class="docs-controls">
                        <Button size="sm" variant="ghost" disabled={locked()} onClick={() => dismiss(true)}>
                          {t('dismiss')}
                        </Button>
                        <Button
                          size="sm"
                          disabled={locked() || !picked().length || !preview.result()}
                          onClick={() => void apply()}
                        >
                          <Check size={14} />
                          {t('applySelected')} ({picked().length})
                        </Button>
                      </div>
                    </div>
                  </Show>
                </Show>
              </Show>
            </article>
          )}
        </For>
        <Show when={pending()}>
          <article>
            <div class="docs-user-turn">{pending()}</div>
            <div class="docs-working">{t('thinking')}</div>
          </article>
        </Show>
      </div>
      <footer>
        <Show when={error() || bytes(prompt()) > 4096}>
          <p role="alert">{t(error() ?? 'promptLimit')}</p>
        </Show>
        <Show
          when={!applied() && !stale()}
          fallback={
            <>
              <p role="status">{t(applied() ? 'applied' : 'stale')}</p>
              <Button variant="outline" size="sm" disabled={w.busy() || !!w.remote()} onClick={props.restart}>
                {t('newChat')}
              </Button>
            </>
          }
        >
          <div class="docs-compose" data-floe-input-surface="" data-floe-surface="inset">
            <textarea
              ref={input}
              rows={3}
              aria-label={t('sheetAsk')}
              placeholder={t('sheetAsk')}
              value={prompt()}
              readOnly={!!pending() || chat.loading()}
              onInput={(e) => setPrompt(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div class="docs-compose-controls">
              <div class="sheets-analysis-modes">
                <For each={modes}>
                  {(m) => (
                    <button
                      type="button"
                      aria-pressed={mode() === m}
                      disabled={!!pending()}
                      onClick={() => {
                        setError();
                        setMode(m);
                        whenReady();
                      }}
                    >
                      {t(m)}
                    </button>
                  )}
                </For>
              </div>
              <Show
                when={pending()}
                fallback={
                  <button
                    class="docs-send"
                    type="button"
                    aria-label={t(mode() === 'sheetAnalyze' ? 'sendQuestion' : 'propose')}
                    disabled={!canSend()}
                    onClick={() => void send()}
                  >
                    <ArrowUp size={17} />
                  </button>
                }
              >
                <button class="docs-send" type="button" aria-label={t('stop')} onClick={stop}>
                  <Square size={15} />
                </button>
              </Show>
            </div>
          </div>
        </Show>
      </footer>
    </aside>
  );
}
