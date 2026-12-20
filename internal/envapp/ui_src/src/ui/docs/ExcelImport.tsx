import { Button } from '@floegence/floe-webapp-core/ui';
import { FileSpreadsheet } from 'lucide-solid';
import { createSignal, For, Show, onCleanup } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import type { Workbook } from './workbook';
import type { DocsWorkspace, Label } from './workspace';

export function ExcelImport(props: {
  w: DocsWorkspace;
  t: (k: Label) => string;
  close: () => void;
  created: () => void;
}) {
  const { w, t } = props;
  const i18n = useI18n();
  const [data, setData] = createSignal<Workbook>(),
    [name, setName] = createSignal(''),
    [error, setError] = createSignal<Label>(),
    [loading, busy] = createSignal(false);
  let controller: AbortController | undefined;
  onCleanup(() => controller?.abort());
  async function read(file: File) {
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    setError();
    setData();
    busy(true);
    setName(file.name.replace(/[.]xlsx$/i, '').slice(0, 240));
    try {
      if (file.size > 8 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.xlsx')) {
        setError('sheetExcelError');
        return;
      }
      const book = await w.importExcel(file, signal);
      if (!signal.aborted) setData(book);
    } catch {
      if (!signal.aborted) setError('sheetExcelError');
    } finally {
      if (!signal.aborted) busy(false);
    }
  }
  async function create() {
    if (!data() || !name().trim() || loading()) return;
    busy(true);
    try {
      if (await w.create(false, undefined, undefined, data(), name().trim())) props.created();
      else setError('failed');
    } finally {
      busy(false);
    }
  }
  return (
    <Dialog
      open
      title={t('sheetExcelImport')}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(v) => {
        if (!v && !w.busy()) props.close();
      }}
      class="max-w-md"
    >
      <div class="docs-modal sheets-import">
        <p>{t('sheetExcelHint')}</p>
        <label>
          <FileSpreadsheet size={20} />
          <span>{name() || t('sheetExcelImport')}</span>
          <input
            aria-label={t('sheetExcelImport')}
            type="file"
            accept=".xlsx"
            disabled={w.busy()}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void read(file);
              e.currentTarget.value = '';
            }}
          />
        </label>
        <Show when={data()}>
          {(b) => (
            <>
              <input
                aria-label={t('sheetBook')}
                value={name()}
                maxLength={240}
                onInput={(e) => setName(e.currentTarget.value)}
              />
              <div class="sheets-import-list">
                <For each={b().sheets}>
                  {(s) => (
                    <div>
                      <b>{s.name}</b>
                      <span>
                        {t('sheetCount')} · {Object.keys(s.cells).length}
                      </span>
                    </div>
                  )}
                </For>
              </div>
            </>
          )}
        </Show>
        <Show when={error()}>{(e) => <p role="alert">{t(e())}</p>}</Show>
        <div class="docs-controls">
          <Button size="sm" variant="ghost" disabled={w.busy()} onClick={props.close}>
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button
            size="sm"
            loading={loading()}
            disabled={!data() || !name().trim() || w.busy()}
            onClick={() => void create()}
          >
            {t('sheetNew')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
