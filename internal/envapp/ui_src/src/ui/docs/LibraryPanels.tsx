import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { Check, Ellipsis, FolderClosed, FolderPlus, KeyRound, Pin, PinOff, Star, Trash2 } from 'lucide-solid';
import { createSignal, For, Show } from 'solid-js';
import { useI18n } from '../i18n';
import { createClientId } from '../utils/clientId';
import { WorkspacePanel } from './WorkspacePanel';
import type { DocsWorkspace, Folder, Label, Summary } from './workspace';

type Common = { w: DocsWorkspace; t: (l: Label) => string };

function actionState(close: () => void) {
  const [pending, setPending] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  async function run(action: () => Promise<boolean>, done?: () => void) {
    if (pending()) return;
    setPending(true);
    setFailed(false);
    try {
      if (await action()) {
        close();
        done?.();
      } else setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return { pending, failed, run };
}

export function FolderPanel(props: Common & { folder?: Folder; reveal: (id: string) => void; removed?: () => void }) {
  const { w, t } = props;
  const i18n = useI18n();
  const label = () => t(props.folder ? 'editFolder' : 'newFolder');
  return (
    <WorkspacePanel
      end
      class="docs-icon"
      label={props.folder ? label() + ' · ' + props.folder.name : label()}
      title={label()}
      panelClass="docs-library-panel docs-folder-panel"
      trigger={props.folder ? <Ellipsis /> : <FolderPlus />}
    >
      {(close) => {
        // Hold the original name for the compare-and-set across library refreshes.
        const { id, name: previous } = props.folder ?? { id: createClientId(), name: '' };
        const [name, setName] = createSignal(previous);
        const [removing, remove] = createSignal(false);
        const { pending, failed, run } = actionState(close);
        return (
          <div class="docs-modal docs-team-dialog">
            <Show
              when={removing()}
              fallback={
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!name().trim() || pending()) return;
                    if (name().trim() === previous) return close();
                    void run(
                      () => w.changeFolder(id, previous, name().trim()),
                      previous ? undefined : () => props.reveal(id),
                    );
                  }}
                >
                  <label>
                    {label()}
                    <Input
                      aria-label={t('folderName')}
                      placeholder={t('folderName')}
                      maxLength={100}
                      value={name()}
                      disabled={pending()}
                      onFocus={(e) => e.currentTarget.select()}
                      onInput={(e) => setName(e.currentTarget.value)}
                    />
                  </label>
                  <div class="docs-controls">
                    <Show when={previous}>
                      <Button type="button" variant="ghost" size="sm" disabled={pending()} onClick={() => remove(true)}>
                        <Trash2 size={14} />
                        {t('removeFolder')}
                      </Button>
                    </Show>
                    <Button type="submit" size="sm" loading={pending()} disabled={!name().trim()}>
                      {t('saveFolder')}
                    </Button>
                  </div>
                </form>
              }
            >
              <strong>{previous}</strong>
              <p>{t('removeHint')}</p>
              <div class="docs-controls">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending()}
                  ref={(element) => queueMicrotask(() => element.focus())}
                  onClick={close}
                >
                  {i18n.t('common.actions.cancel')}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  loading={pending()}
                  onClick={() => void run(() => w.changeFolder(id, previous), props.removed)}
                >
                  {t('removeFolder')}
                </Button>
              </div>
            </Show>
            <Show when={failed()}>
              <p role="alert">{t('folderFailed')}</p>
            </Show>
          </div>
        );
      }}
    </WorkspacePanel>
  );
}

export function OrganizePanel(props: Common & { row: Summary; title: string; moved: (folder: string) => void }) {
  const { w, t } = props;
  return (
    <WorkspacePanel
      end
      class="docs-icon"
      title={t('organize')}
      label={t('organize') + ' · ' + props.title}
      trigger={<Ellipsis />}
      panelClass="docs-command-panel docs-organize"
    >
      {(close) => {
        const { pending, failed, run } = actionState(close);
        const id = props.row.id;
        return (
          <>
            <button
              type="button"
              disabled={pending()}
              onClick={() => void run(() => w.organize(id, { favorite: !props.row.favorite }))}
            >
              <Star fill={props.row.favorite ? 'currentColor' : 'none'} />
              {t(props.row.favorite ? 'unfavorite' : 'favorite')}
            </button>
            <button
              type="button"
              disabled={pending()}
              onClick={() => void run(() => w.organize(id, { pinned: !props.row.pinned }))}
            >
              {props.row.pinned ? <PinOff /> : <Pin />}
              {t(props.row.pinned ? 'unpin' : 'pin')}
            </button>
            <Show when={w.folders().length}>
              <hr />
              <div class="docs-menu-caption">{t('move')}</div>
              <For each={[{ id: '', name: t('unfiled') }, ...w.folders()]}>
                {(f) => {
                  const active = () => (props.row.folder ?? '') === f.id;
                  return (
                    <button
                      type="button"
                      aria-pressed={active()}
                      disabled={pending()}
                      onClick={() =>
                        active()
                          ? close()
                          : void run(
                              () => w.organize(id, { folder: f.id }),
                              () => props.moved(f.id),
                            )
                      }
                    >
                      <FolderClosed />
                      <span title={f.name}>{f.name}</span>
                      <Show when={active()}>
                        <Check />
                      </Show>
                    </button>
                  );
                }}
              </For>
            </Show>
            <Show when={failed()}>
              <p role="alert">{t('failed')}</p>
            </Show>
          </>
        );
      }}
    </WorkspacePanel>
  );
}

export function JoinPanel(props: Common & { ready: boolean; joined: () => void }) {
  const { w, t } = props;
  return (
    <WorkspacePanel
      class="docs-icon"
      label={t('join')}
      disabled={w.busy() || !props.ready}
      trigger={<KeyRound />}
      panelClass="docs-library-panel"
    >
      {(close) => {
        const [code, setCode] = createSignal('');
        const { pending, failed, run } = actionState(close);
        return (
          <form
            class="docs-modal docs-team-dialog"
            onSubmit={(e) => {
              e.preventDefault();
              if (code().trim()) void run(() => w.join(code().trim()), props.joined);
            }}
          >
            <label>
              {t('code')}
              <Input
                value={code()}
                placeholder={t('code')}
                autocomplete="off"
                disabled={pending()}
                onInput={(e) => setCode(e.currentTarget.value)}
              />
            </label>
            <Show when={failed()}>
              <p role="alert">{t(w.failure() ?? 'failed')}</p>
            </Show>
            <Button size="sm" type="submit" loading={pending()} disabled={!code().trim()}>
              {t('join')}
            </Button>
          </form>
        );
      }}
    </WorkspacePanel>
  );
}
