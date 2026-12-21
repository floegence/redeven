import { createSignal, createMemo, createEffect, onCleanup, For, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { useI18n } from '../i18n';
import type { DocsWorkspace, Label, Snapshot } from './workspace';
import { liveSource } from './liveSource';
import { ResourceIcon } from './ResourceIcon';
import { EmbeddedBoard } from './Dashboard';
import { boardID, refID, parseSheetLink, type SheetLink } from './sheetLinks';
import { calculationWorker } from './sheetPreview';
import { letter, type Worksheet } from './workbook';
import { parseArea } from './gridRules';
import type { Projection } from './sheetProjection';
import { numberRenderer, pivotLabels } from './sheetAnalysis';
import { PivotView } from './SheetPivots';
import { ChartView } from './SheetCharts';
import { Signals } from './SignalView';
import './sheetDetails.css';
import './sheetAnalysis.css';
import './sheetReports.css';

type Labels = (l: Label) => string;
function Card(props: { tab: Worksheet; result: Projection; link: SheetLink; t: Labels }) {
  const { tab, link, result, t } = props,
    values = result.values ?? {},
    i18n = useI18n(),
    locale = i18n.locale();
  const missing = () => <span role="status">{t('sheetSourceMissing')}</span>;
  if (link.kind === 'chart') {
    const chart = tab.charts?.[link.key];
    return chart ? <ChartView chart={chart} values={values} t={t} /> : missing();
  }
  if (link.kind === 'pivot') {
    const p = tab.pivots?.[link.key],
      data = result.pivot;
    return data ? (
      <>
        <strong>{p!.title}</strong>
        <PivotView p={p!} data={data} t={t} />
      </>
    ) : (
      missing()
    );
  }
  const table = link.kind === 'table' ? tab.tables?.[link.key] : undefined;
  const r = parseArea(table?.range ?? link.key);
  if (!r) return missing();
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  if (link.kind === 'insights') {
    const metrics = result.metrics ?? [];
    return (
      <>
        <div class="sheet-live-stats">
          <For each={metrics} fallback={<span>{t('sheetPivotHint')}</span>}>
            {(f) => (
              <div>
                <strong>{f.name}</strong>
                <div>
                  <span>
                    {t('sheetSum')} <b>{nf.format(f.sum)}</b>
                  </span>
                  <span>
                    {t('sheetAverage')} <b>{nf.format(f.sum / f.numeric)}</b>
                  </span>
                </div>
                <Signals t={t} signals={f.signals} />
              </div>
            )}
          </For>
        </div>
        <Show when={metrics.some((f) => f.numeric >= 4)}>
          <small>{t('sheetMethod')}</small>
        </Show>
      </>
    );
  }
  const render = numberRenderer(locale);
  const cell = (key: string) => {
    const c = values[key],
      flags = tab.formats?.[key] ?? 0,
      code = tab.numbers?.[key] ?? (flags & 8 ? '0.00%' : flags & 16 ? '#,##0.00' : '');
    return code && c?.number !== undefined ? render(code, c.number) : (c?.value ?? '');
  };
  const [page, setPage] = createSignal(0);
  const size = 10,
    fields = Array.from({ length: r.right - r.left + 1 }, (_, i) => letter(r.left + i));
  const rows = createMemo(() =>
    Array.from({ length: Math.min(size, r.bottom - r.top - page() * size) }, (_, i) => r.top + page() * size + 1 + i),
  );
  return (
    <>
      <Show when={table}>
        <strong>{table?.name}</strong>
      </Show>
      <div class="sheets-matrix" tabindex="0">
        <table>
          <thead>
            <tr>
              <For each={fields}>{(x) => <th scope="col">{cell(x + r.top) || x}</th>}</For>
            </tr>
          </thead>
          <tbody>
            <For each={rows()}>
              {(y) => (
                <tr>
                  <For each={fields}>
                    {(x) => <td classList={{ 'is-text': values[x + y]?.number === undefined }}>{cell(x + y)}</td>}
                  </For>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
      <Show when={r.bottom - r.top > size}>
        <div class="sheet-page">
          <button type="button" aria-label={t('sheetPrev')} disabled={!page()} onClick={() => setPage(page() - 1)}>
            ‹
          </button>
          {page() * size + 1}–{Math.min((page() + 1) * size, r.bottom - r.top)} / {r.bottom - r.top}
          <button
            type="button"
            aria-label={t('sheetNext')}
            disabled={(page() + 1) * size >= r.bottom - r.top}
            onClick={() => setPage(page() + 1)}
          >
            ›
          </button>
        </div>
      </Show>
    </>
  );
}
function Source(props: { w: DocsWorkspace; t: Labels; id: string; nodes: HTMLElement[] }) {
  const { w, t, id } = props,
    source = liveSource(w, () => id);
  const targets = createMemo(() => [...new Set(props.nodes.map((n) => n.dataset.target!))].sort(), undefined, {
    equals: (a, b) => a?.length === b.length && a.every((v, i) => v === b[i]),
  });
  const [result, setResult] = createSignal<{ snapshot: Snapshot; calc: Record<string, Projection> }>(),
    [failed, fail] = createSignal(false);
  createEffect(() => {
    const snapshot = source.snapshot();
    setResult();
    fail(false);
    if (!snapshot) return;
    const report = { links: targets().map((v) => parseSheetLink(v)!), labels: pivotLabels(t) };
    let worker: Worker | undefined,
      done = false;
    const stop = () => {
      done = true;
      clearTimeout(timer);
      worker?.terminate();
    };
    const reject = () => {
      if (!done) {
        stop();
        fail(true);
      }
    };
    const timer = window.setTimeout(reject, 12000);
    onCleanup(stop);
    try {
      worker = calculationWorker();
      worker.onerror = reject;
      worker.onmessage = ({ data }) => {
        if (done) return;
        if (!data.result) return reject();
        stop();
        setResult({ snapshot, calc: data.result });
      };
      worker.postMessage({ sequence: 1, book: snapshot.workbook, report });
    } catch {
      reject();
    }
  });
  return (
    <For each={props.nodes}>
      {(mount) => {
        const link = parseSheetLink(mount.dataset.target!)!;
        return (
          <Portal mount={mount}>
            <section class="sheet-live-card" aria-label={t('sheetLive')}>
              <Show
                when={result()}
                keyed
                fallback={
                  <small role="status">
                    {t(source.failed() || failed() ? 'sheetSourceMissing' : 'sheetBusy')}
                    <Show when={source.available() && (failed() || source.failed())}>
                      <button type="button" class="sheet-retry" onClick={source.retry}>
                        {t('retry')}
                      </button>
                    </Show>
                  </small>
                }
              >
                {({ snapshot, calc }) => {
                  const index = snapshot.workbook!.sheets.findIndex((s) => s.id === link.tab);
                  if (index < 0 || !calc[refID(link)]) return <small>{t('sheetSourceMissing')}</small>;
                  const tab = snapshot.workbook!.sheets[index];
                  return (
                    <>
                      <div class="sheet-live-byline">
                        <ResourceIcon kind="workbook" size={18} />
                        <b>{t('sheetLive')}</b>
                        <span>
                          {snapshot.title} · {tab.name}
                        </span>
                        <small>#{snapshot.revision}</small>
                      </div>
                      <Card t={t} tab={tab} link={link} result={calc[refID(link)]} />
                    </>
                  );
                }}
              </Show>
            </section>
          </Portal>
        );
      }}
    </For>
  );
}
export default function LiveSheets(props: { w: DocsWorkspace; t: Labels; nodes: HTMLElement[] }) {
  const groups = createMemo(() => {
    const result = new Map<string, HTMLElement[]>();
    for (const node of props.nodes) {
      const link = parseSheetLink(node.dataset.target ?? '');
      if (!link) continue;
      if (!result.has(link.id)) result.set(link.id, []);
      result.get(link.id)!.push(node);
    }
    return result;
  });
  return (
    <>
      <For each={props.nodes.filter((n) => boardID(n.dataset.target ?? ''))}>
        {(node) => (
          <Portal mount={node}>
            <EmbeddedBoard id={boardID(node.dataset.target!)!} w={props.w} t={props.t} />
          </Portal>
        )}
      </For>
      <For each={[...groups().keys()]}>
        {(id) => <Source id={id} w={props.w} t={props.t} nodes={groups().get(id) ?? []} />}
      </For>
    </>
  );
}
