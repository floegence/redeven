import { createMemo, createSignal, For, Show, onCleanup } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ArrowLeft, ArrowRight, LayoutDashboard, Sparkles, Table2, Link2 } from 'lucide-solid';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { extent, address, type Worksheet } from './workbook';
import { type DocsWorkspace, type Label, type Snapshot } from './workspace';
import { sourceRange, starter, type Source, type Proposal, type Board, validMetrics } from './board';
import { BoardCanvas, type Translate } from './BoardCanvas';
import { liveSource } from './liveSource';
import './sheetAnalysis.css';
export type Launch = { book?: string; tab?: string; range?: string; existing?: Board; prompt?: boolean };
export default function BoardSetup(props: {
  w: DocsWorkspace;
  t: Translate;
  launch: Launch;
  execute: boolean;
  close: () => void;
  created: () => void;
  replace?: (board: Board) => void;
}) {
  const { w, t, launch } = props,
    i18n = useI18n();
  const books = createMemo(() => w.library().filter((v) => v.spreadsheet && !v.archived));
  const [book, choose] = createSignal(launch.book ?? books()[0]?.id ?? '');
  const live = liveSource(w, book);
  const [preview, review] = createSignal<{ doc: Snapshot; plan: Proposal }>();
  const [pending, busy] = createSignal(false),
    [failure, fail] = createSignal<Label>(),
    [ready, allow] = createSignal(false);
  const [title, rename] = createSignal(''),
    [prompt, write] = createSignal('');
  const initial = w.head(),
    design = w.draft().board;
  const stale = () =>
    (!!preview() && preview()?.doc !== live.snapshot()) ||
    (!!launch.existing &&
      (initial?.id !== w.head()?.id || design !== w.draft().board || !!w.remote() || !w.editable()));
  let selected: Source | undefined;
  let controller: AbortController | undefined;
  function close() {
    controller?.abort();
    props.close();
  }
  onCleanup(() => controller?.abort());
  async function build(source: Source, doc: Snapshot, tab: Worksheet) {
    const request = prompt().trim();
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
          { revision: doc.revision, grant: doc.grant, source, request },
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
      const old = launch.existing;
      const board =
        old &&
        old.source.from.headers.length === source.from.headers.length &&
        (old.source.lookup?.headers.length ?? 0) === (source.lookup?.headers.length ?? 0)
          ? { ...old, source }
          : starter(source, tab);
      plan = {
        board,
        title: Array.from((doc.title || tab.name) + ' · ' + t('sheetBoard'))
          .slice(0, 240)
          .join(''),
      };
    }
    if (live.snapshot() !== doc) {
      fail('jointStale');
      return;
    }
    selected = source;
    rename(plan.title);
    review({ doc, plan });
  }
  async function commit() {
    const value = preview();
    if (!value || !ready() || stale() || !validMetrics(value.plan.board.metrics) || w.busy()) return;
    if (props.replace) {
      props.replace(value.plan.board);
      close();
      return;
    }
    if (await w.create(false, undefined, undefined, undefined, title().trim(), value.plan.board)) props.created();
  }
  return (
    <Dialog
      open
      class={preview() ? 'max-w-5xl' : 'max-w-lg'}
      title={t(launch.prompt ? 'sheetBoardGenerate' : launch.existing ? 'sheetBoardSource' : 'sheetNewBoard')}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(open) => {
        if (!open && !w.busy()) close();
      }}
    >
      <div class="docs-modal board-setup">
        <Show
          when={!preview()}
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
                      <BoardCanvas t={t} board={v.plan.board} book={v.doc.workbook!} ready={allow} />
                    </div>
                  </Show>
                  <p>{t('sheetBoardAccess')}</p>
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
                      <LayoutDashboard size={15} />
                      {t(props.replace ? 'sheetApply' : 'sheetBuildBoard')}
                    </Button>
                  </div>
                </>
              )}
            </Show>
          }
        >
          <fieldset class="sheets-fields" disabled={pending()}>
            <label>
              <span>
                <Table2 size={14} />
                {t('sheetBook')}
              </span>
              <select
                aria-label={t('sheetBook')}
                value={book()}
                onChange={(e) => {
                  choose(e.currentTarget.value);
                  fail();
                }}
              >
                <For each={books()}>
                  {(b) => (
                    <option selected={book() === b.id} value={b.id}>
                      {b.title || t('sheetBlank')}
                      {books().some((v) => v.id !== b.id && v.title === b.title) ? ' · ' + b.id.slice(0, 8) : ''}
                    </option>
                  )}
                </For>
              </select>
            </label>
            <Show
              when={live.snapshot()}
              keyed
              fallback={
                <div class="board-notice">
                  {t(!books().length ? 'sheetBoardStart' : live.failed() ? 'sheetSourceMissing' : 'sheetBusy')}
                  <Show when={live.available() && live.failed()}>
                    <button type="button" onClick={live.retry}>
                      {t('retry')}
                    </button>
                  </Show>
                </div>
              }
            >
              {(doc) => {
                const tabs = doc.workbook!.sheets;
                const preset = launch.book === doc.id ? launch : undefined;
                const prev = selected?.book === doc.id ? selected : preset?.existing?.source;
                const [primary, select] = createSignal(prev?.from.tab ?? preset?.tab ?? tabs[0].id),
                  [secondary, join] = createSignal(prev?.lookup?.tab ?? '');
                const from = () => tabs.find((v) => v.id === primary()),
                  lookup = () => tabs.find((v) => v.id === secondary());
                const full = (s?: Worksheet) => (s ? 'A1:' + address(extent(s)) : '');
                const [area, change] = createSignal(prev?.from.range ?? preset?.range ?? full(from())),
                  [other, update] = createSignal(prev?.lookup?.range ?? full(lookup()));
                const [left, setLeft] = createSignal(prev?.left ?? 1),
                  [right, setRight] = createSignal(prev?.right ?? 1);
                const a = createMemo(() => sourceRange(from(), area())),
                  b = createMemo(() => sourceRange(lookup(), other()));
                const source = createMemo<Source | undefined>(() => {
                  const base = a(),
                    related = b();
                  if (!base) return;
                  const s = { book: doc.id, from: base };
                  if (!secondary()) return s;
                  if (!related || left() > base.headers.length || right() > related.headers.length) return;
                  return { ...s, lookup: related, left: left(), right: right() };
                });
                const canAsk = () => doc.editable && props.execute;
                const key = (sheet: string, headers: string[], value: number, apply: (n: number) => void) => (
                  <label>
                    {t('sheetJoinKey')} · {sheet}
                    <select value={value} onChange={(e) => apply(Number(e.currentTarget.value))}>
                      <For each={headers}>
                        {(name, i) => (
                          <option value={i() + 1} selected={i() + 1 === value}>
                            {name}
                          </option>
                        )}
                      </For>
                    </select>
                  </label>
                );
                return (
                  <>
                    <div class="sheets-field-pair">
                      <label>
                        {t('sheetTab')}
                        <select
                          aria-label={t('sheetTab')}
                          value={primary()}
                          onChange={(e) => {
                            select(e.currentTarget.value);
                            change(full(from()));
                            join('');
                            setLeft(1);
                          }}
                        >
                          <For each={tabs}>
                            {(v) => (
                              <option selected={primary() === v.id} value={v.id}>
                                {v.name}
                              </option>
                            )}
                          </For>
                        </select>
                      </label>
                      <label>
                        {t('sheetChartRange')}
                        <input
                          value={area()}
                          onInput={(e) => {
                            change(e.currentTarget.value.toUpperCase());
                            setLeft(1);
                          }}
                        />
                      </label>
                    </div>
                    <Show when={tabs.length > 1}>
                      <div class="sheets-field-pair">
                        <label>
                          <span>
                            <Link2 size={14} />
                            {t('sheetLookup')}
                          </span>
                          <select
                            aria-label={t('sheetLookup')}
                            value={secondary()}
                            onChange={(e) => {
                              join(e.currentTarget.value);
                              update(full(lookup()));
                              setRight(1);
                            }}
                          >
                            <option value="">{t('sheetNone')}</option>
                            <For each={tabs.filter((v) => v.id !== primary())}>
                              {(v) => (
                                <option value={v.id} selected={secondary() === v.id}>
                                  {v.name}
                                </option>
                              )}
                            </For>
                          </select>
                        </label>
                        <Show when={lookup()}>
                          <label>
                            {t('sheetChartRange')}
                            <input
                              value={other()}
                              onInput={(e) => {
                                update(e.currentTarget.value.toUpperCase());
                                setRight(1);
                              }}
                            />
                          </label>
                        </Show>
                      </div>
                    </Show>
                    <Show when={secondary() && a() && b()}>
                      <div class="sheets-field-pair">
                        {key(from()!.name, a()!.headers, left(), setLeft)}
                        {key(lookup()!.name, b()!.headers, right(), setRight)}
                      </div>
                    </Show>
                    <Show when={!source()}>
                      <p>{t('sheetBoardHint')}</p>
                    </Show>
                    <Show when={canAsk()}>
                      <label class="board-prompt">
                        <span>
                          <Sparkles size={15} />
                          {t('sheetBoardGenerate')}
                        </span>
                        <textarea
                          ref={(input) => {
                            if (launch.prompt)
                              queueMicrotask(() => {
                                if (input.isConnected) input.focus({ preventScroll: true });
                              });
                          }}
                          aria-label={t('sheetBoardPrompt')}
                          rows={3}
                          placeholder={t('sheetBoardPrompt')}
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
                    <div class="docs-controls">
                      <Button variant="ghost" size="sm" onClick={close}>
                        {i18n.t('common.actions.cancel')}
                      </Button>
                      <span class="docs-space" />
                      <Button
                        size="sm"
                        disabled={
                          !source() ||
                          pending() ||
                          (!!prompt().trim() && !canAsk()) ||
                          (launch.prompt && !prompt().trim())
                        }
                        loading={pending()}
                        onClick={() => void build(source()!, doc, from()!)}
                      >
                        {t(launch.prompt || prompt().trim() ? 'sheetBoardGenerate' : 'sheetBoardPreview')}
                        <ArrowRight size={14} />
                      </Button>
                    </div>
                  </>
                );
              }}
            </Show>
          </fieldset>
        </Show>
        <Show when={w.failure()}>
          <div role="alert">{t(w.failure()!)}</div>
        </Show>
      </div>
    </Dialog>
  );
}
