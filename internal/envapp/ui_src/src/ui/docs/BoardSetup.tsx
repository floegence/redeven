import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { createMemo, createSignal, For, Index, Show, onCleanup } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ResourceIcon } from './ResourceIcon';
import { ArrowLeft, ArrowRight, FolderClosed, Link2, Plus, X } from 'lucide-solid';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { extent, address, type Worksheet } from './workbook';
import { type DocsWorkspace, type Label, type Snapshot } from './workspace';
import {
  relations,
  labels,
  type Template,
  sourceRange,
  starter,
  type Source,
  type Proposal,
  type Board,
  validMetrics,
} from './board';
import { BoardCanvas, type Translate } from './BoardCanvas';
import { boardBooks, stamps } from './boardSources';
import './sheetAnalysis.css';
export type Launch = {
  place?: { id: string; name: string; team: boolean };
  book?: string;
  tab?: string;
  range?: string;
  existing?: Board;
};
export default function BoardSetup(props: {
  w: DocsWorkspace;
  t: Translate;
  launch: Launch;
  execute: boolean;
  close: () => void;
  created: () => void;
  newBook?: () => void;
  importBook?: () => void;
  replace?: (board: Board) => void;
}) {
  const { w, t, launch } = props,
    i18n = useI18n();
  const books = createMemo(() => w.library().filter((v) => v.spreadsheet && !v.archived));
  const needsBook = () => !books().length && !!props.newBook;
  const full = (tab?: Worksheet) => (tab ? 'A1:' + address(extent(tab)) : '');
  type Entry = { book: string; tab: string; area: string; left: number; right: number };
  const empty = (book: string): Entry => ({ book, tab: '', area: '', left: 1, right: 1 });
  const old = launch.existing;
  const [book, choose] = createSignal(launch.book ?? books()[0]?.id ?? '');
  const [tabID, select] = createSignal(launch.tab);
  const [range, change] = createSignal(launch.range);
  const [links, setLinks] = createSignal<Entry[]>(
    old && relations(old.source).length
      ? relations(old.source).map((l) => ({
          book: l.book,
          tab: l.table.tab,
          area: l.table.range,
          left: l.left,
          right: l.right,
        }))
      : [empty(book())],
  );
  const [date, setDate] = createSignal(old?.date ?? 0);
  const [template, preset] = createSignal<Template>('overview');
  const model = boardBooks(w, () => [book(), ...links().map((l) => l.book)]);
  const doc = () => model.snapshot(book());
  const tabs = () => doc()?.workbook?.sheets ?? [];
  const tab = () => tabs().find((v) => v.id === (tabID() ?? tabs()[0]?.id));
  const main = createMemo(() => sourceRange(tab(), range() ?? full(tab())));
  const linked = (l: Entry) => model.snapshot(l.book)?.workbook?.sheets.find((v) => v.id === l.tab);
  const selection = (l: Entry) => sourceRange(linked(l), l.area);
  const taken = (id: string, v: string, i: number) =>
    (id === book() && v === tab()?.id) ||
    links()
      .slice(0, i)
      .some((l) => l.book === id && l.tab === v);
  const headers = (i: number) => [
    ...(main()?.headers ?? []),
    ...links()
      .slice(0, i)
      .flatMap((l) => selection(l)?.headers ?? []),
  ];
  const source = createMemo<Source | undefined>(() => {
    const from = main();
    if (!from || !model.ready()) return;
    const result: Source = { book: book(), from };
    for (const [i, l] of links().entries()) {
      if (!l.tab && i === 0 && l.book === book() && links().length === 1) break;
      const table = selection(l);
      if (
        !table ||
        !l.left ||
        !l.right ||
        taken(l.book, l.tab, i) ||
        l.right > table.headers.length ||
        l.left > headers(i).length
      )
        return;
      (result.links ??= []).push({ book: l.book, table, left: l.left, right: l.right });
    }
    if (date() > labels(result).length) return;
    return result;
  });
  const compatible = (next: Source) => {
    const fields = labels(next);
    return old && labels(old.source).every((h, i) => h === fields[i]);
  };
  function removeLink(index: number) {
    const before = headers(index).length;
    const width = headers(index + 1).length - before;
    const adjust = (n: number) => (n <= before ? n : n <= before + width ? 0 : n - width);
    setDate(adjust(date()));
    if (links().length === 1) setLinks([empty(book())]);
    else
      setLinks(
        links().flatMap((entry, i) =>
          i === index ? [] : [i < index ? entry : { ...entry, left: adjust(entry.left) }],
        ),
      );
    fail();
  }
  const reset = () => {
    setLinks([empty(book())]);
    setDate(0);
    fail();
  };
  const patch = (i: number, p: Partial<Entry>) => {
    const upstreamChanged = 'tab' in p || 'book' in p;
    const fixed = headers(i).length;
    setLinks((current) =>
      current.map((l, j) =>
        j === i ? { ...l, ...p } : j > i && upstreamChanged && l.left > fixed ? { ...l, left: 0 } : l,
      ),
    );
    if (upstreamChanged && date() > fixed) setDate(0);
    fail();
  };
  const canAsk = () => model.ready()?.every((v) => v.editable) && props.execute;
  const choices = (id: string) => (
    <For each={books()}>
      {(b) => (
        <option selected={id === b.id} value={b.id}>
          {b.title || t('sheetBlank')}
          {books().some((v) => v.id !== b.id && v.title === b.title) ? ' · ' + b.id.slice(0, 8) : ''}
        </option>
      )}
    </For>
  );
  const key = (name: string, fields: string[], value: number, update: (n: number) => void) => (
    <label>
      {t('sheetJoinKey')} · {name}
      <select value={value} onChange={(e) => update(Number(e.currentTarget.value))}>
        <Show when={value === 0 || value > fields.length}>
          <option value="0" selected disabled>
            {t('sheetNone')}
          </option>
        </Show>
        <For each={fields}>
          {(field, j) => (
            <option selected={j() + 1 === value} value={j() + 1}>
              {field}
              {fields.indexOf(field) !== j() ? ' · ' + (j() + 1) : ''}
            </option>
          )}
        </For>
      </select>
    </label>
  );
  const [preview, review] = createSignal<{ docs: Snapshot[]; plan: Proposal }>();
  const [pending, busy] = createSignal(false),
    [failure, fail] = createSignal<Label>(),
    [ready, allow] = createSignal(false);
  const [title, rename] = createSignal(''),
    [prompt, write] = createSignal('');
  const initial = w.head(),
    design = w.draft().board;
  const stale = () =>
    (!!preview() && preview()?.docs !== model.ready()) ||
    (!!launch.existing &&
      (initial?.id !== w.head()?.id || design !== w.draft().board || !!w.remote() || !w.editable()));

  let controller: AbortController | undefined;
  function close() {
    controller?.abort();
    props.close();
  }
  onCleanup(() => controller?.abort());
  async function build(source: Source, doc: Snapshot, tab: Worksheet) {
    const request = prompt().trim();
    const docs = model.ready()!;
    let plan: Proposal;
    fail();
    allow(false);
    if (request) {
      if (!doc.editable || !props.execute) return;
      controller = new AbortController();
      busy(true);
      try {
        plan = await w.request<Proposal>(
          '/' + doc.id + '/dashboard',
          'POST',
          { revision: doc.revision, grant: doc.grant, source, sources: stamps(docs), request },
          controller.signal,
        );
        if (controller.signal.aborted) return;
      } catch (err) {
        if (!controller.signal.aborted)
          fail(
            ({ 409: 'jointStale', 502: 'sheetResponse', 503: 'rediFailed' } as Record<number, Label>)[
              (err as { status: number }).status
            ] ?? 'failed',
          );
        return;
      } finally {
        busy(false);
      }
    } else {
      const board =
        old && compatible(source)
          ? { ...old, source, date: date() || undefined }
          : starter(source, tab, template(), date());
      plan = {
        board,
        title: Array.from((doc.title || tab.name) + ' · ' + t('sheetBoard'))
          .slice(0, 240)
          .join(''),
      };
    }
    if (model.ready() !== docs) {
      fail('jointStale');
      return;
    }

    rename(plan.title);
    review({ docs, plan });
  }
  async function commit() {
    const value = preview();
    if (!value || !ready() || stale() || !validMetrics(value.plan.board.metrics) || w.busy()) return;
    if (props.replace) {
      props.replace(value.plan.board);
      close();
      return;
    }
    const place = launch.place;
    const created = place?.team
      ? await w.createInSpace(place.id, undefined, value.plan.board, title().trim())
      : await w.create(false, undefined, place?.id, undefined, title().trim(), value.plan.board);
    if (created) props.created();
    else if (!w.failure()) fail('failed');
  }
  return (
    <Dialog
      open
      class={preview() ? 'max-w-5xl' : 'max-w-4xl'}
      title={t(launch.existing ? 'sheetBoardSource' : 'sheetNewBoard')}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(open) => {
        if (!open && !w.busy()) close();
      }}
    >
      <div class="docs-modal board-setup">
        <Show when={launch.place}>
          {(place) => (
            <div class="docs-board-place" title={place().name}>
              <FolderClosed size={15} />
              <span>{place().name}</span>
            </div>
          )}
        </Show>
        <Show
          when={!preview() && !needsBook()}
          fallback={
            <Show when={preview()} keyed>
              {(v) => (
                <>
                  <Show when={!props.replace}>
                    <input
                      class="board-name"
                      aria-label={t('sheetName')}
                      value={title()}
                      maxLength={240}
                      onInput={(e) => rename(e.currentTarget.value)}
                    />
                  </Show>
                  <Show when={!stale()} fallback={<p role="alert">{t('jointStale')}</p>}>
                    <div class="board-preview">
                      <BoardCanvas t={t} board={v.plan.board} books={model.books()} ready={allow} />
                    </div>
                  </Show>
                  <p>{t('sheetBoardAccess')}</p>
                  <Show when={failure()}>{(reason) => <p role="alert">{t(reason())}</p>}</Show>
                  <Show when={old && !compatible(v.plan.board.source)}>
                    <p role="alert">{t('sheetResetLayout')}</p>
                  </Show>
                  <Show when={!validMetrics(v.plan.board.metrics)}>
                    <p role="alert">{t('sheetBoardFields')}</p>
                  </Show>
                  <div class="docs-controls">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={w.busy()}
                      onClick={() => {
                        review();
                        allow(false);
                      }}
                    >
                      <ArrowLeft size={15} />
                      {t('sheetBoardSource')}
                    </Button>
                    <span class="docs-space" />
                    <Button
                      size="sm"
                      disabled={
                        w.busy() ||
                        !ready() ||
                        stale() ||
                        !validMetrics(v.plan.board.metrics) ||
                        (!props.replace && !title().trim())
                      }
                      onClick={() => void commit()}
                    >
                      <ResourceIcon kind="dashboard" size={19} />
                      {t(props.replace ? 'sheetApply' : 'sheetBuildBoard')}
                    </Button>
                  </div>
                </>
              )}
            </Show>
          }
        >
          <fieldset class="sheets-fields board-binding" disabled={pending()}>
            <div class="bi-binding-list">
              <div class="board-binding-source">
                <label>
                  <span>
                    <ResourceIcon kind="workbook" size={18} />
                    {t('sheetBook')}
                  </span>
                  <select
                    aria-label={t('sheetBook')}
                    value={book()}
                    onChange={(e) => {
                      choose(e.currentTarget.value);
                      select();
                      change();
                      reset();
                    }}
                  >
                    {choices(book())}
                  </select>
                </label>
                <div class="sheets-field-pair">
                  <label>
                    {t('sheetTab')}
                    <select
                      aria-label={t('sheetTab')}
                      value={tab()?.id ?? ''}
                      onChange={(e) => {
                        select(e.currentTarget.value);
                        change();
                        reset();
                      }}
                    >
                      <For each={tabs()}>
                        {(v) => (
                          <option value={v.id} selected={v.id === tab()?.id}>
                            {v.name}
                          </option>
                        )}
                      </For>
                    </select>
                  </label>
                  <label>
                    {t('sheetChartRange')}
                    <input
                      value={range() ?? full(tab())}
                      onInput={(e) => {
                        change(e.currentTarget.value.toUpperCase());
                        fail();
                      }}
                    />
                  </label>
                </div>
              </div>
              <Show when={books().length > 1 || tabs().length > 1 || (old && relations(old.source).length)}>
                <Index each={links()}>
                  {(entry, i) => {
                    const options = () =>
                      model.snapshot(entry().book)?.workbook?.sheets.filter((s) => !taken(entry().book, s.id, i)) ?? [];
                    return (
                      <div class="board-join" data-set={!!entry().tab}>
                        <div class="docs-controls">
                          <Link2 size={14} />
                          <strong>
                            {t('sheetRelation')} {i + 1}
                          </strong>
                          <span class="docs-space" />
                          <Show when={i > 0 || entry().tab || entry().book !== book()}>
                            <button
                              type="button"
                              class="docs-icon"
                              aria-label={t('sheetRemoveRule')}
                              onClick={() => {
                                removeLink(i);
                              }}
                            >
                              <X size={15} />
                            </button>
                          </Show>
                        </div>
                        <div class="sheets-field-pair">
                          <label>
                            {t('sheetRelatedBook')}
                            <select
                              aria-label={t('sheetRelatedBook')}
                              value={entry().book}
                              onChange={(e) => patch(i, empty(e.currentTarget.value))}
                            >
                              {choices(entry().book)}
                            </select>
                          </label>
                          <label>
                            {t('sheetLookup')}
                            <select
                              aria-label={t('sheetLookup')}
                              value={entry().tab}
                              onChange={(e) => {
                                const target = options().find((v) => v.id === e.currentTarget.value);
                                patch(i, { tab: target?.id ?? '', area: full(target), left: 1, right: 1 });
                              }}
                            >
                              <option value="">{t('sheetNone')}</option>
                              <For each={options()}>
                                {(s) => (
                                  <option selected={s.id === entry().tab} value={s.id}>
                                    {s.name}
                                  </option>
                                )}
                              </For>
                            </select>
                          </label>
                        </div>
                        <Show when={entry().tab}>
                          <div class="board-pair">
                            <label>
                              {t('sheetChartRange')}
                              <input
                                value={entry().area}
                                onInput={(e) => patch(i, { area: e.currentTarget.value.toUpperCase() })}
                              />
                            </label>
                            {key(
                              i === 0 ? (tab()?.name ?? '') : t('sheetBoardSource'),
                              headers(i),
                              entry().left,
                              (left) => patch(i, { left }),
                            )}
                            {key(
                              linked(entry())?.name ?? '',
                              selection(entry())?.headers ?? [],
                              entry().right,
                              (right) => patch(i, { right }),
                            )}
                          </div>
                        </Show>
                      </div>
                    );
                  }}
                </Index>
                <Show when={links().length < 3 && links().at(-1)?.tab && source()}>
                  <button type="button" class="board-add-link" onClick={() => setLinks([...links(), empty(book())])}>
                    <Plus size={14} />
                    {t('sheetAddRelation')}
                  </button>
                </Show>
              </Show>
            </div>
            <div class="bi-binding-plan">
              <Show when={!model.ready()}>
                <div role="status">
                  {t(!books().length ? 'sheetBoardStart' : model.failed() ? 'sheetSourceMissing' : 'sheetBusy')}
                  <Show when={model.failed()}>
                    <button type="button" onClick={model.retry}>
                      {t('retry')}
                    </button>
                  </Show>
                </div>
              </Show>
              <Show when={model.ready() && !source()}>
                <p>{t('sheetBoardHint')}</p>
              </Show>
              <Show when={!prompt().trim()}>
                <div class="bi-presets">
                  <Show when={!old}>
                    <span>{t('sheetTemplate')}</span>
                    <div class="bi-templates" role="group" aria-label={t('sheetTemplate')}>
                      <For each={['overview', 'trend', 'ranking', 'scorecard'] as const}>
                        {(v) => (
                          <button type="button" aria-pressed={template() === v} onClick={() => preset(v)}>
                            <svg viewBox="0 0 104 46" aria-hidden="true" fill="currentColor">
                              <For each={[0, 1, 2]}>
                                {(i) => (
                                  <rect
                                    x={i * 36}
                                    y="2"
                                    width="32"
                                    height={v === 'scorecard' ? 40 : 10}
                                    opacity={v === 'scorecard' ? 0.18 : 0.32}
                                    rx="3"
                                  />
                                )}
                              </For>
                              {v === 'scorecard' ? (
                                <path d="M5 22h19v4H5zm36 0h19v4H41zm36 0h19v4H77z" />
                              ) : v === 'trend' ? (
                                <path
                                  d="M3 40l16-15 17 10 18-13 18 8 28-14"
                                  stroke="currentColor"
                                  stroke-width="3"
                                  fill="none"
                                  stroke-linecap="round"
                                  stroke-linejoin="round"
                                />
                              ) : v === 'ranking' ? (
                                <>
                                  <path d="M0 19h53v5H0zm0 10h39v5H0zm0 10h22v5H0z" />
                                  <circle
                                    cx="84"
                                    cy="31"
                                    r="10"
                                    stroke="currentColor"
                                    stroke-width="6"
                                    fill="none"
                                    stroke-dasharray="49 14"
                                  />
                                </>
                              ) : (
                                <>
                                  <path d="M2 42l13-16 13 9 18-16" stroke="currentColor" stroke-width="3" fill="none" />
                                  <path d="M61 42V31h9v11zm15 0V17h9v25zm15 0V24h9v18z" />
                                </>
                              )}
                            </svg>
                            {t(
                              (
                                {
                                  overview: 'sheetOverview',
                                  trend: 'sheetTrendView',
                                  ranking: 'sheetBars',
                                  scorecard: 'sheetScorecard',
                                } as const
                              )[v],
                            )}
                          </button>
                        )}
                      </For>
                    </div>
                  </Show>
                  <label>
                    {t('sheetDateField')}
                    <select
                      aria-label={t('sheetDateField')}
                      value={date()}
                      onChange={(e) => setDate(Number(e.currentTarget.value))}
                    >
                      <option value={0}>{t('sheetNone')}</option>
                      <For each={headers(links().length)}>
                        {(name, i) => (
                          <option value={i() + 1} selected={date() === i() + 1}>
                            {i() + 1} · {name}
                          </option>
                        )}
                      </For>
                    </select>
                  </label>
                </div>
              </Show>
              <Show when={canAsk() && !old}>
                <label class="board-prompt">
                  <span>
                    <RediIcon size={20} />
                    {t('sheetBoardGenerate')}
                  </span>
                  <textarea
                    rows={2}
                    placeholder={t('sheetBoardPrompt')}
                    aria-label={t('sheetBoardPrompt')}
                    maxLength={1000}
                    value={prompt()}
                    onInput={(e) => write(e.currentTarget.value)}
                  />
                  <small>{t('sheetBoardPrivacy')}</small>
                </label>
              </Show>
              <Show when={failure()}>
                <div role="alert">{t(failure()!)}</div>
              </Show>
            </div>
            <div class="docs-controls">
              <Button variant="ghost" size="sm" onClick={close}>
                {i18n.t('common.actions.cancel')}
              </Button>
              <span class="docs-space" />
              <Button
                size="sm"
                disabled={!source() || pending() || (!!prompt().trim() && !canAsk())}
                loading={pending()}
                onClick={() => void build(source()!, doc()!, tab()!)}
              >
                {t(prompt().trim() ? 'sheetBoardGenerate' : 'sheetBoardPreview')}
                <ArrowRight size={14} />
              </Button>
            </div>
          </fieldset>
        </Show>
        <Show when={w.failure()}>
          <div role="alert">{t(w.failure()!)}</div>
        </Show>
        <Show when={needsBook() && !preview()}>
          <div class="docs-board-start">
            <ResourceIcon kind="workbook" size={40} />
            <p>{t('sheetBoardStart')}</p>
            <div class="docs-controls">
              <Button variant="outline" size="sm" disabled={w.busy()} onClick={() => props.importBook?.()}>
                {t('sheetExcelImport')}
              </Button>
              <Button size="sm" disabled={w.busy()} onClick={() => props.newBook?.()}>
                <Plus size={15} />
                {t('sheetNew')}
              </Button>
            </div>
          </div>
        </Show>
      </div>
    </Dialog>
  );
}
