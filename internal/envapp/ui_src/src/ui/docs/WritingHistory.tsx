import { Button } from '@floegence/floe-webapp-core/ui';
import { Trash2 } from 'lucide-solid';
import { createSignal, For, Show } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import type { Label } from './workspace';
import type { createWriting, ThreadSummary } from './writing';

export function WritingHistory(props: {
  chat: ReturnType<typeof createWriting>;
  t: (key: Label) => string;
  close: () => void;
  chosen: () => void;
}) {
  const { chat, t } = props;
  const i18n = useI18n();
  const [deleting, setDeleting] = createSignal<ThreadSummary>();
  return (
    <Dialog
      open
      title={t('chats')}
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(v) => {
        if (!v && !chat.syncing()) props.close();
      }}
      class="max-w-md"
    >
      <div class="docs-modal">
        <Show
          when={deleting()}
          fallback={
            <div class="docs-chats">
              <For each={chat.items()} fallback={<p>{t('noChats')}</p>}>
                {(item) => (
                  <div data-selected={item.id === chat.thread().id}>
                    <button
                      type="button"
                      aria-pressed={item.id === chat.thread().id}
                      disabled={chat.syncing()}
                      onClick={async () => {
                        if (await chat.choose(item.id)) props.chosen();
                      }}
                    >
                      <span>{item.preview}</span>
                      <small>
                        {i18n.formatDateTime(item.updated, { dateStyle: 'short', timeStyle: 'short' })} ·{' '}
                        {t(item.kind === 'dashboard' ? 'sheetBoard' : item.kind === 'body' ? 'whole' : 'selection')} #
                        {item.revision}
                      </small>
                    </button>
                    <button
                      type="button"
                      class="docs-icon"
                      disabled={chat.syncing()}
                      aria-label={t('deleteChat')}
                      title={t('deleteChat')}
                      onClick={() => setDeleting(item)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                )}
              </For>
            </div>
          }
        >
          {(item) => (
            <>
              <strong>{item().preview}</strong>
              <p>{t('deleteChatHint')}</p>
              <div class="docs-controls">
                <Button variant="ghost" onClick={() => setDeleting()}>
                  {i18n.t('common.actions.cancel')}
                </Button>
                <Button
                  loading={chat.syncing()}
                  variant="destructive"
                  onClick={async () => {
                    if (await chat.remove(item())) setDeleting();
                  }}
                >
                  {t('deleteChat')}
                </Button>
              </div>
            </>
          )}
        </Show>
        <Show when={chat.failure()}>
          <p role="alert">{t('failed')}</p>
        </Show>
      </div>
    </Dialog>
  );
}
