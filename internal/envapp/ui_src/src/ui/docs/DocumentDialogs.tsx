import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { kinds, labels, reductions, relations, type Board } from './board';
import { aggregates, dateUnits } from './sheetAnalysis';
import { freezeRows, ruleLabels } from './gridRules';
import { colorNames } from './SheetFormats';
import { position, letter, sameChart, type Workbook, type Worksheet } from './workbook';
import { TeamPlacement } from './TeamSpaces';
import { Members, roles, personName } from './People';
import { ChangeReview, Diff } from './ChangeReview';
import { reviewedContent, type ReviewPart } from './documentText';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import type { DocsWorkspace, Label, Proposal, Snapshot, Summary } from './workspace';

type Review = Proposal & { parts: ReviewPart[] };
// Review the stored inputs, including formulas. Paginate populated rows so
// late changes stay reachable even for a sparse workbook with a large extent.
function designPreview(b: Board | undefined, t: (l: Label) => string) {
  if (!b) return;
  const columns = labels(b.source);
  const field = (i: number) => i + ' · ' + columns[i - 1];
  let offset = b.source.from.headers.length;
  return [
    t('sheetBoardSource') + ' · ' + b.source.from.range + ' · ' + b.source.book.slice(0, 8),
    ...relations(b.source).map((r) => {
      const key = field(offset + r.right);
      offset += r.table.headers.length;
      return r.book.slice(0, 8) + ' · ' + r.table.range + ' · ' + field(r.left) + ' ↔ ' + key;
    }),
    ...(b.date ? [t('sheetDateField') + ' · ' + field(b.date)] : []),
    ...b.metrics.map((m) =>
      [
        m.name,
        t(reductions[m.aggregate]),
        m.aggregate === 'calculated'
          ? b.metrics[m.field - 1].name + ' ' + m.op + ' ' + b.metrics[m.operand! - 1].name
          : field(m.field),
      ].join(' · '),
    ),
    ...(b.slicers.length ? [t('sheetSlicer') + ' · ' + b.slicers.map(field).join(', ')] : []),
    ...b.cards.map((c) =>
      [t(kinds[c.kind]), b.metrics[c.metric - 1].name, c.by ? field(c.by) : '', c.x + ',' + c.y, c.w + '×' + c.h]
        .filter(Boolean)
        .join(' · '),
    ),
  ].join('\n');
}
function SheetPreview(props: { book: Workbook; compare?: Workbook; t: (key: Label) => string }) {
  const [tab, select] = createSignal(0);
  const [page, setPage] = createSignal(0);
  const active = createMemo(() => props.book.sheets[tab()] ?? props.book.sheets[0]);
  const other = createMemo(() => props.compare?.sheets.find((s) => s.id === active().id));
  function rangeDescriptions(tab?: Worksheet) {
    const values = new Map<string, string>();
    if (!tab) return values;
    if (freezeRows(tab) || tab.freeze_cols)
      values.set(props.t('sheetPanes'), freezeRows(tab) + ' × ' + (tab.freeze_cols ?? 0));
    for (const table of Object.values(tab.tables ?? {}))
      values.set(
        props.t('sheetTable') + ' · ' + table.name,
        [
          table.range,
          ...(table.banded ? [props.t('sheetBanded')] : []),
          ...(table.totals ? [props.t('sheetTotals')] : []),
          ...(table.expand ? [props.t('sheetGrow')] : []),
        ].join(' · '),
      );
    for (const [i, p] of Object.values(tab.pivots ?? {}).entries())
      values.set(
        props.t('sheetPivot') + ' ' + (i + 1) + ' · ' + p.title,
        [
          ...(p.table_id && tab.tables?.[p.table_id] ? [tab.tables[p.table_id].name] : []),
          p.range,
          props.t(aggregates[p.aggregate]),
          props.t('sheetGroupRows') + ' ' + [p.row, ...(p.levels ?? [])].join(' / '),
          ...(p.date ? [props.t(dateUnits[p.date])] : []),
          ...(p.slicer ? [props.t('sheetSlicer') + ' ' + p.slicer] : []),
          ...(p.measures ?? []).map(
            (m) => props.t(aggregates[m.aggregate]) + ' ' + m.field + (m.op ? m.op + m.operand : ''),
          ),
          props.t('sheetGroupCols') + ' ' + (p.column || '—'),
          props.t('sheetValue') + ' ' + p.value,
          props.t(p.chart === 'none' ? 'sheetNone' : p.chart === 'column' ? 'sheetColumn' : 'sheetLine'),
        ].join(' · '),
      );
    for (const key of Object.keys(tab.merges ?? {})) values.set(props.t('sheetMerge') + ' · ' + key, '');
    for (const k of ['conditions', 'validation'] as const)
      for (const [key, rule] of Object.entries(tab[k] ?? {})) {
        const label = props.t(k === 'conditions' ? 'sheetConditions' : 'sheetValidation') + ' · ' + key;
        values.set(
          label,
          [
            props.t(ruleLabels[rule.kind]),
            ...(rule.args ?? []),
            ...(rule.color ? [props.t(colorNames[rule.color])] : []),
          ].join(' · '),
        );
      }
    return values;
  }
  const ranges = createMemo(() => {
    const after = rangeDescriptions(active()),
      before = rangeDescriptions(other());
    return [...new Set([...after.keys(), ...before.keys()])].map((label) => ({
      label,
      after: after.get(label),
      before: before.get(label),
    }));
  });
  const layout = createMemo(() => {
    const rows = new Set<number>(),
      cols = new Set<number>();
    for (const s of [active(), other()]) {
      if (!s) continue;
      for (const a of [...Object.keys(s.cells), ...Object.keys(s.formats ?? {}), ...Object.keys(s.numbers ?? {})]) {
        const p = position(a)!;
        rows.add(p.y);
        cols.add(p.x);
      }
    }
    const pages: number[][] = [];
    const sorted = [...rows].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i += 24) pages.push(sorted.slice(i, i + 24));
    return { pages, columns: [...cols].sort((a, b) => a - b).map(letter) };
  });
  return (
    <div class="docs-book-preview">
      <div class="docs-controls">
        <Show when={props.book.sheets.length > 1} fallback={<strong>{active().name}</strong>}>
          <select
            aria-label={props.t('sheetTab')}
            onChange={(e) => {
              select(e.currentTarget.selectedIndex);
              setPage(0);
            }}
          >
            <For each={props.book.sheets}>{(s) => <option>{s.name}</option>}</For>
          </select>
        </Show>
        <For each={Array.from(new Set([...Object.keys(active().charts ?? {}), ...Object.keys(other()?.charts ?? {})]))}>
          {(id) => {
            const current = () => active().charts?.[id],
              compare = () => other()?.charts?.[id];
            const detail = (c: NonNullable<ReturnType<typeof current>>) =>
              c.title +
              ' · ' +
              props.t(c.kind === 'donut' ? 'sheetDonut' : c.kind === 'column' ? 'sheetColumn' : 'sheetLine') +
              ' · ' +
              c.range +
              (c.header ? ' · ' + props.t('sheetHeader') : '');
            return (
              <div class="docs-chart-history">
                <Show when={compare() && !sameChart(current(), compare())}>
                  <del>{detail(compare()!)}</del>
                </Show>
                <Show when={current()}>{(chart) => <span>{detail(chart())}</span>}</Show>
              </div>
            );
          }}
        </For>
        <Show when={layout().pages.length > 1}>
          <select aria-label={props.t('sheetCell')} onChange={(e) => setPage(e.currentTarget.selectedIndex)}>
            <For each={layout().pages}>
              {(rows) => (
                <option>
                  {rows[0]}–{rows.at(-1)}
                </option>
              )}
            </For>
          </select>
        </Show>
      </div>
      <Show when={ranges().length}>
        <details class="docs-range-history">
          <summary>
            {props.t('sheetData')} · {ranges().length}
          </summary>
          <For each={ranges()}>
            {(row) => (
              <div class="docs-chart-history">
                <Show when={row.before !== undefined && row.before !== row.after}>
                  <del>
                    {row.label} {row.before}
                  </del>
                </Show>
                <Show when={row.after !== undefined}>
                  <span>
                    {row.label} {row.after}
                  </span>
                </Show>
              </div>
            )}
          </For>
        </details>
      </Show>
      <Show when={layout().pages[page()] ?? layout().pages[0]} keyed fallback={<span>—</span>}>
        {(rows) => (
          <div class="docs-book-table" tabindex="0">
            <table aria-label={active().name}>
              <thead>
                <tr>
                  <th />
                  <For each={layout().columns}>{(col) => <th scope="col">{col}</th>}</For>
                </tr>
              </thead>
              <tbody>
                <For each={rows}>
                  {(row) => (
                    <tr>
                      <th scope="row">{row}</th>
                      <For each={layout().columns}>
                        {(col) => {
                          const key = col + row;
                          const value = () => active().cells[key];
                          return (
                            <td
                              title={key}
                              data-changed={
                                !!other() &&
                                (value() !== other()?.cells[key] ||
                                  active().numbers?.[key] !== other()?.numbers?.[key] ||
                                  active().formats?.[key] !== other()?.formats?.[key])
                              }
                            >
                              {value()}
                              <Show when={active().numbers?.[key]}>{(code) => <small> · {code()}</small>}</Show>
                            </td>
                          );
                        }}
                      </For>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        )}
      </Show>
    </div>
  );
}
export type Panel = 'archive' | 'history' | 'join' | 'share' | 'compare' | 'review';

export function DocumentDialogs(props: {
  mode: Panel;
  w: DocsWorkspace;
  t: (key: Label) => string;
  close: () => void;
  reviewID?: string;
  editable: boolean;
}) {
  const { t, w, mode } = props;
  const { request } = w;
  const i18n = useI18n();
  const base = w.head();
  const id = '/' + base?.id;
  const controller = new AbortController();
  const signal = controller.signal;
  onCleanup(() => controller.abort());
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<Label>();
  const [message, setMessage] = createSignal<Label>();
  const [code, setCode] = createSignal('');
  const [inviteRole, setInviteRole] = createSignal<(typeof roles)[number]>('viewer');
  const [history, setHistory] = createSignal<Summary[]>([]);
  const [more, setMore] = createSignal(false);
  const [past, setPast] = createSignal<Snapshot>();
  const [review, setReview] = createSignal<Review>();
  const available = () => !!props.reviewID && props.reviewID === w.proposalID() && w.remote()?.editable !== false;
  const stale = () => w.head() !== base || !!w.remote() || w.dirty();
  async function run(task: () => Promise<unknown>) {
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await task();
    } catch (e) {
      if (!signal.aborted) {
        const status = (e as { status?: number })?.status;
        setError(status === 409 ? 'stale' : status === 413 ? 'editLimit' : 'failed');
        if (status === 404 || status === 409) void w.refresh();
      }
    } finally {
      setBusy(false);
    }
  }
  async function change(task: Promise<boolean>) {
    if (await task) props.close();
    else setError(w.failure() ?? 'failed');
  }
  function load() {
    void run(async () => {
      const rows = await request<Summary[]>(
        id + '/history/' + (history().at(-1)?.revision ?? 0),
        'GET',
        undefined,
        signal,
      );
      setHistory((prev) => [...prev, ...rows]);
      setMore(rows.length === 50);
    });
  }
  onMount(() => {
    if (mode === 'history') load();
    if (mode === 'review' && available())
      void run(async () => {
        const p = await request<Review>(id + '/proposal/' + props.reviewID, 'GET', undefined, signal);
        if (!signal.aborted && p.id === props.reviewID) setReview(p);
      });
  });
  const close = () => {
    if ((mode === 'review' && !w.busy()) || !busy()) props.close();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t(mode)}
      closeLabel={i18n.t('common.actions.close')}
      class={['compare', 'history', 'review'].includes(mode) ? 'max-w-3xl' : 'max-w-md'}
    >
      <div class="docs-modal">
        <Show when={mode === 'join'}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (code().trim()) void run(() => change(w.join(code().trim())));
            }}
          >
            <Input
              value={code()}
              aria-label={t('code')}
              placeholder={t('code')}
              onInput={(e) => setCode(e.currentTarget.value)}
              autocomplete="off"
              disabled={busy()}
            />
            <Button type="submit" loading={busy()} disabled={!code().trim()}>
              {t('join')}
            </Button>
          </form>
        </Show>
        <Show when={mode === 'archive'}>
          <p>{t('archiveAsk')}</p>
          <div class="docs-controls">
            <Button variant="ghost" onClick={close}>
              {i18n.t('common.actions.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={!props.editable || stale()}
              loading={busy()}
              onClick={() => void run(() => change(w.mutate({ archived: true })))}
            >
              {t('archive')}
            </Button>
          </div>
        </Show>
        <Show when={mode === 'share'}>
          <TeamPlacement w={w} t={t} close={close} />
          <Show when={!w.entry()?.space}>
            <strong>{base?.title || t(base?.spreadsheet ? 'sheetBlank' : 'blank')}</strong>
            <p>{t('inviteHint')}</p>
            <div class="docs-controls">
              <For each={roles}>
                {(role) => (
                  <Button
                    size="sm"
                    variant={inviteRole() === role ? 'secondary' : 'ghost'}
                    aria-pressed={inviteRole() === role}
                    disabled={busy()}
                    onClick={() => {
                      setInviteRole(role);
                      setCode('');
                      setMessage(undefined);
                    }}
                  >
                    {t(role)}
                  </Button>
                )}
              </For>
              <Button
                size="sm"
                loading={busy()}
                disabled={!props.editable}
                onClick={() =>
                  void run(async () => {
                    const invitation = await request<{ code: string }>(
                      id + '/invite',
                      'POST',
                      { role: inviteRole() },
                      signal,
                    );
                    setCode(invitation.code);
                  })
                }
              >
                {t('invite')}
              </Button>
            </div>
            <Show when={code()}>
              <Input value={code()} aria-label={t('code')} readOnly onFocus={(e) => e.currentTarget.select()} />
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void run(async () => {
                    await navigator.clipboard.writeText(code());
                    setMessage('copied');
                  })
                }
              >
                {t('copy')}
              </Button>
            </Show>
            <Members
              w={w}
              t={t}
              id={id}
              disabled={busy() || !props.editable}
              changed={() => {
                setCode('');
                setMessage();
              }}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={!props.editable || busy()}
              onClick={() =>
                void run(async () => {
                  await request(id + '/access', 'DELETE', undefined, signal);
                  setCode('');
                  setMessage('revoked');
                })
              }
            >
              {t('revoke')}
            </Button>
          </Show>
        </Show>
        <Show when={mode === 'compare' && (w.remote() ?? w.rejectedBoard())}>
          {(latest) => (
            <>
              <p>{t(w.rejectedBoard() ? w.failure()! : 'conflict')}</p>
              <div class="docs-compare">
                <For each={['mine', 'remote'] as const}>
                  {(kind) => {
                    const value = () => (kind === 'mine' ? w.draft() : latest());
                    return (
                      <section>
                        <strong>{t(kind)}</strong>
                        <div class="docs-diff">
                          {value().title}
                          <br />
                          <Show when={value().workbook} fallback={designPreview(value().board, t) ?? value().markdown}>
                            {(book) => (
                              <SheetPreview
                                book={book()}
                                compare={kind === 'mine' ? latest().workbook : w.draft().workbook}
                                t={t}
                              />
                            )}
                          </Show>
                        </div>
                      </section>
                    );
                  }}
                </For>
              </div>
              <div class="docs-controls">
                <Button
                  variant="outline"
                  disabled={busy()}
                  onClick={() => {
                    w.discard();
                    props.close();
                  }}
                >
                  {t('useRemote')}
                </Button>
                <Show when={!w.rejectedBoard()}>
                  <Button loading={busy()} onClick={() => void run(() => change(w.create(true)))}>
                    {t('keep')}
                  </Button>
                </Show>
              </div>
            </>
          )}
        </Show>
        <Show when={mode === 'history'}>
          <div class="docs-history">
            <div role="group" aria-label={t('history')}>
              <For each={history()}>
                {(v) => (
                  <button
                    type="button"
                    disabled={busy()}
                    aria-pressed={(past()?.revision ?? base?.revision) === v.revision}
                    onClick={() =>
                      void run(async () =>
                        setPast(await request<Snapshot>(id + '/version/' + v.revision, 'GET', undefined, signal)),
                      )
                    }
                  >
                    <strong>
                      {'#' + v.revision} {v.revision === base?.revision ? t('current') : ''}
                    </strong>
                    <Show when={v.author}>
                      {(author) => (
                        <small>
                          {personName(author(), t)} · {t(v.kind ?? 'edited')}
                        </small>
                      )}
                    </Show>
                    <small>{i18n.formatDateTime(v.updated, { dateStyle: 'medium', timeStyle: 'medium' })}</small>
                  </button>
                )}
              </For>
              <Show when={more()}>
                <Button variant="ghost" size="sm" onClick={load}>
                  {t('more')}
                </Button>
              </Show>
            </div>
            <section>
              <strong>{(past() ?? base)?.title || t(base?.spreadsheet ? 'sheetBlank' : 'blank')}</strong>
              <Show
                when={(past() ?? base)?.workbook}
                keyed
                fallback={
                  <div class="docs-diff">{designPreview((past() ?? base)?.board, t) ?? (past() ?? base)?.markdown}</div>
                }
              >
                {(book) => <SheetPreview book={book} compare={base?.workbook} t={t} />}
              </Show>
            </section>
          </div>
          <Show when={props.editable && past() && past()!.revision !== base?.revision}>
            <Button
              loading={busy()}
              disabled={stale()}
              onClick={() => void run(() => change(w.mutate({ restore: past()!.revision })))}
            >
              {t('restore') + ' #' + past()!.revision}
            </Button>
          </Show>
        </Show>
        <Show when={mode === 'review'}>
          <Show when={available()} fallback={<p role="status">{t('resolved')}</p>}>
            <Show
              when={review()}
              keyed
              fallback={
                <Show when={busy()}>
                  <p role="status">{i18n.t('common.status.loading')}</p>
                </Show>
              }
            >
              {(p) => {
                const outdated = () => stale() || base!.revision !== p.base_revision;
                const actions = (selected?: () => number[]) => (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!props.editable || busy() || w.dirty()}
                      onClick={() => void run(() => change(w.resolveProposal(p, false)))}
                    >
                      {t('dismiss')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!props.editable || busy() || selected?.().length === 0}
                      onClick={() =>
                        void run(() =>
                          change(w.create(true, selected ? reviewedContent(base!, p.parts, selected()) : p)),
                        )
                      }
                    >
                      {t('keep')}
                    </Button>
                  </>
                );
                return (
                  <>
                    <div class="docs-version-pair">
                      <span>
                        {t('current')} #{w.remote()?.revision ?? base!.revision}
                      </span>
                      <span>
                        {t('basedOn')} #{p.base_revision}
                      </span>
                    </div>
                    <Show when={outdated()}>
                      <p role="alert">{t('outdated')}</p>
                    </Show>
                    <Show
                      when={outdated()}
                      fallback={
                        <ChangeReview
                          parts={p.parts}
                          t={t}
                          disabled={!props.editable || busy() || outdated()}
                          apply={(ids) => void run(() => change(w.resolveProposal(p, true, ids)))}
                          actions={actions}
                        />
                      }
                    >
                      <Show when={(w.remote() ?? base!).title !== p.title}>
                        <Diff before={(w.remote() ?? base!).title || t('blank')} after={p.title || t('blank')} />
                      </Show>
                      <Diff before={(w.remote() ?? base!).markdown} after={p.markdown} />
                      <div class="docs-controls">
                        {actions()}
                        <Button disabled>{t('accept')}</Button>
                      </div>
                    </Show>
                  </>
                );
              }}
            </Show>
          </Show>
        </Show>
        <Show when={error() || (mode === 'history' && stale() ? 'stale' : undefined)}>
          {(reason) => <p role="alert">{t(reason())}</p>}
        </Show>
        <Show when={message()}>{(status) => <p role="status">{t(status())}</p>}</Show>
      </div>
    </Dialog>
  );
}
