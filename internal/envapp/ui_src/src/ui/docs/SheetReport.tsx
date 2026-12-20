import { createMemo, createSignal, For, Show } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ChartColumn, Sheet, TableProperties, Table2, ChartNoAxesCombined, FileText } from 'lucide-solid';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { maxLiveCards, liveLabels, refID, reportItems, reportMarkdown } from './sheetLinks';
import type { DocsWorkspace, Label, Snapshot } from './workspace';
import type { Worksheet } from './workbook';
import './sheetReports.css';

export type ReportDraft = { source: Snapshot; tab: Worksheet; range: string; notes: string };
export const liveIcons = {
  table: Table2,
  range: Sheet,
  pivot: TableProperties,
  chart: ChartColumn,
  insights: ChartNoAxesCombined,
};
export function SheetReport(props: {
  draft: ReportDraft;
  w: DocsWorkspace;
  t: (k: Label) => string;
  close: () => void;
}) {
  const { w, t } = props,
    { source, tab, range } = props.draft,
    i18n = useI18n();
  const items = reportItems(source.id, tab, range);
  const [title, setTitle] = createSignal(
    Array.from((source.title || tab.name) + ' · ' + t('sheetReport'))
      .slice(0, 240)
      .join(''),
  );
  const [notes, setNotes] = createSignal(props.draft.notes);
  const [selected, select] = createSignal(items.filter((i) => i.kind === 'range' || i.kind === 'insights').map(refID));
  const stale = () =>
    source.revision !== w.head()?.revision ||
    source.id !== w.head()?.id ||
    source.grant !== w.head()?.grant ||
    w.dirty() ||
    !!w.remote();
  const ready = createMemo(
    () =>
      !!selected().length &&
      selected().length <= maxLiveCards &&
      !!title().trim() &&
      !stale() &&
      w.editable() &&
      !w.busy(),
  );
  async function create() {
    if (!ready()) return;
    const markdown = reportMarkdown(
      items.filter((i) => selected().includes(refID(i))),
      t,
      notes(),
      source.revision,
    );
    if (await w.create(false, { title: title().trim(), markdown })) props.close();
  }
  return (
    <Dialog
      open
      class="max-w-md"
      title={t('sheetReport')}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(open) => {
        if (!open && !w.busy()) props.close();
      }}
    >
      <div class="docs-modal sheets-fields sheet-report">
        <input
          aria-label={t('sheetName')}
          class="sheets-pivot-title"
          maxLength={240}
          value={title()}
          onInput={(e) => setTitle(e.currentTarget.value)}
        />
        <Show when={props.draft.notes}>
          <label>
            {t('sheetFromRevision')} {source.revision}
            <textarea rows={5} value={notes()} onInput={(e) => setNotes(e.currentTarget.value)} />
          </label>
        </Show>
        <strong>
          {t('sheetLive')} · {tab.name}
        </strong>
        <div class="sheet-report-items">
          <For each={items}>
            {(v) => {
              const key = refID(v),
                Icon = liveIcons[v.kind];
              return (
                <label class="sheets-toggle" data-active={selected().includes(key)}>
                  <input
                    type="checkbox"
                    disabled={selected().length >= maxLiveCards && !selected().includes(key)}
                    checked={selected().includes(key)}
                    onChange={(e) =>
                      select(e.currentTarget.checked ? [...selected(), key] : selected().filter((s) => s !== key))
                    }
                  />
                  <Icon size={16} />
                  <span>{t(liveLabels[v.kind])}</span>
                  <b title={v.name}>{v.name}</b>
                </label>
              );
            }}
          </For>
        </div>
        <Show when={items.length > maxLiveCards}>
          <p role="status">
            {selected().length} / {maxLiveCards} · {t('sheetLiveLimit')}
          </p>
        </Show>
        <p>{t('sheetReportHint')}</p>
        <Show when={stale() || w.failure()}>
          <div role="alert">{t(stale() ? 'jointStale' : w.failure()!)}</div>
        </Show>
        <div class="docs-controls">
          <span class="docs-space" />
          <Button variant="ghost" size="sm" disabled={w.busy()} onClick={props.close}>
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button size="sm" disabled={!ready()} onClick={() => void create()}>
            <FileText size={14} />
            {t('sheetCreateReport')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
