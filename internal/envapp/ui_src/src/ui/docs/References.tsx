import { Input, Button } from '@floegence/floe-webapp-core/ui';
import { ResourceIcon, resourceKind } from './ResourceIcon';
import { ArrowDownLeft, ArrowUpRight, AtSign } from 'lucide-solid';
import { createSignal, createMemo, createEffect, createUniqueId, For, Show, onCleanup } from 'solid-js';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import LivePicker from './LivePicker';
import { MemberPicker } from './MemberPicker';
import { Match } from './search';
import type { Summary, Label, DocsWorkspace } from './workspace';

type Common = { w: DocsWorkspace; t: (l: Label) => string };
export const internalLink = (id: string) => (id.startsWith('member/') ? '#' + id : '#docs/' + id);
export const linkID = (href: string) =>
  /^#docs[/]([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{12})$/.exec(href)?.[1];
export function referenceMarkdown(title: string, id: string) {
  // Escape punctuation in the label so a title cannot close or nest the link.
  const label = Array.from(title, (c) => {
    const code = c.charCodeAt(0);
    return code >= 33 && code <= 126 && !/[a-z0-9]/i.test(c) ? String.fromCharCode(92) + c : c;
  }).join('');
  return '[' + label + '](' + internalLink(id) + ')';
}
export function mentionKey(e: KeyboardEvent | InputEvent) {
  return (
    !e.isComposing &&
    e.cancelable &&
    (e instanceof KeyboardEvent
      ? e.key === '@' && !e.metaKey && !e.ctrlKey
      : e.data === '@' && e.inputType === 'insertText')
  );
}
export const mentionBoundary = (prefix: string) => !/[a-z0-9._%+-]$/i.test(prefix);
export type InsertLink = (label?: string, id?: string) => void;

function Caption(props: Common & { row: Summary; query: string }) {
  const i18n = useI18n();
  const group = () => props.w.folders().find((f) => f.id === props.row.folder)?.name;
  return (
    <span>
      <strong>
        <Match value={props.row.title || props.t('blank')} query={props.query} />
      </strong>
      <small>
        {[
          group(),
          i18n.formatDateTime(props.row.updated, { dateStyle: 'short', timeStyle: 'short' }),
          props.row.id.slice(0, 8),
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
    </span>
  );
}
export function ReferencePicker(
  props: Common & { exclude: string[]; choose: (row?: Summary) => void; literal?: boolean },
) {
  const { w, t } = props;
  const id = createUniqueId();
  const [query, setQuery] = createSignal('');
  const [active, setActive] = createSignal(0);
  const rows = createMemo(() =>
    w
      .library()
      .filter(
        (row) =>
          !row.archived &&
          !props.exclude.includes(row.id) &&
          (row.title || t('blank')).toLowerCase().includes(query().trim().toLowerCase()),
      )
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.visited || b.updated) - (a.visited || a.updated)),
  );
  let root!: HTMLDivElement;
  return (
    <div ref={root} class="docs-picker">
      <Input
        autofocus
        role="combobox"
        aria-expanded="true"
        aria-controls={id}
        aria-activedescendant={rows()[active()] ? id + '-' + active() : undefined}
        aria-label={t('pickDoc')}
        placeholder={t('pickDoc')}
        value={query()}
        onInput={(e) => {
          setQuery(e.currentTarget.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === '@' && props.literal && !query()) {
            e.preventDefault();
            props.choose();
            return;
          }
          const n = rows().length;
          if (!n) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            if (rows()[active()]) props.choose(rows()[active()]);
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((active() + n + (e.key === 'ArrowDown' ? 1 : -1)) % n);
            root.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
          }
        }}
      />
      <div class="docs-references" role="listbox" aria-label={t('pickDoc')} id={id}>
        <For each={rows()} fallback={<p>{t('empty')}</p>}>
          {(row, i) => (
            <button
              type="button"
              role="option"
              id={id + '-' + i()}
              aria-selected={i() === active()}
              onClick={() => props.choose(row)}
            >
              <ResourceIcon kind={resourceKind(row)} size={22} />
              <Caption w={w} t={t} row={row} query={query().trim()} />
            </button>
          )}
        </For>
      </div>
      <Show when={props.literal}>
        <Button size="sm" variant="ghost" onClick={() => props.choose()}>
          <AtSign size={14} />
          {t('literalAt')}
        </Button>
      </Show>
    </div>
  );
}
export function LinkDialog(props: Common & { insert?: InsertLink; choose: (id: string) => void; close: () => void }) {
  const { w, t } = props;
  const i18n = useI18n();
  const [live, setLive] = createSignal(false);
  const [members, setMembers] = createSignal(false);
  const [data, setData] = createSignal<{ outgoing: Summary[]; incoming: Summary[] }>();
  const [failed, setFailed] = createSignal(false);
  createEffect(() => {
    if (props.insert) return;
    const id = w.head()?.id;
    if (!id) return;
    w.library();
    setData();
    setFailed(false);
    const request = new AbortController();
    onCleanup(() => request.abort());
    void w
      .request<{ outgoing: Summary[]; incoming: Summary[] }>('/' + id + '/links', 'GET', undefined, request.signal)
      .then((result) => {
        if (!request.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      });
  });
  return (
    <Dialog
      open
      title={t(props.insert ? (members() ? 'pickMember' : 'mention') : 'links')}
      class="max-w-md"
      closeLabel={i18n.t('common.actions.close')}
      onOpenChange={(v) => {
        if (!v) props.close();
      }}
    >
      <div class="docs-modal docs-link-dialog">
        <Show
          when={props.insert}
          fallback={
            <Show
              when={data()}
              fallback={<p role="status">{failed() ? t('failed') : i18n.t('common.status.loading')}</p>}
            >
              {(value) => (
                <For each={['outgoing', 'incoming'] as const}>
                  {(kind) => {
                    const Icon = kind === 'outgoing' ? ArrowUpRight : ArrowDownLeft;
                    return (
                      <section>
                        <strong>
                          <Icon size={16} />
                          {t(kind)} · {value()[kind].length}
                        </strong>
                        <div class="docs-references">
                          <For each={value()[kind]} fallback={<p>{t('noLinks')}</p>}>
                            {(row) => (
                              <button
                                type="button"
                                onClick={() => {
                                  props.close();
                                  props.choose(row.id);
                                }}
                              >
                                <ResourceIcon kind={resourceKind(row)} size={22} />
                                <Caption w={w} t={t} row={row} query="" />
                              </button>
                            )}
                          </For>
                        </div>
                      </section>
                    );
                  }}
                </For>
              )}
            </Show>
          }
        >
          {(insert) => (
            <>
              <Show when={w.entry()?.shared || w.library().some((r) => r.spreadsheet && !r.archived)}>
                <div class="docs-thread-tabs">
                  <Show when={w.library().some((r) => r.spreadsheet && !r.archived)}>
                    <button
                      type="button"
                      aria-pressed={live()}
                      onClick={() => {
                        setMembers(false);
                        setLive(true);
                      }}
                    >
                      {t('sheetLive')}
                    </button>
                  </Show>
                  <For each={w.entry()?.shared ? [false, true] : [false]}>
                    {(yes) => (
                      <button
                        type="button"
                        aria-pressed={!live() && members() === yes}
                        onClick={() => {
                          setLive(false);
                          setMembers(yes);
                        }}
                      >
                        {t(yes ? 'pickMember' : 'title')}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <Show
                when={!members()}
                fallback={
                  <MemberPicker
                    w={w}
                    t={t}
                    close={() => setMembers(false)}
                    pick={(label, id) => {
                      const run = insert();
                      props.close();
                      run(label, 'member/' + id);
                    }}
                  />
                }
              >
                <Show
                  when={!live()}
                  fallback={
                    <LivePicker
                      w={w}
                      t={t}
                      pick={(label, id) => {
                        const run = insert();
                        props.close();
                        run(label, id);
                      }}
                    />
                  }
                >
                  <ReferencePicker
                    w={w}
                    t={t}
                    literal
                    exclude={[w.head()!.id]}
                    choose={(row) => {
                      const run = insert();
                      props.close();
                      run(
                        row ? row.title || t(row.dashboard ? 'sheetBoard' : 'blank') : undefined,
                        row?.dashboard ? row.id + '/dashboard' : row?.id,
                      );
                    }}
                  />
                  <p>{t('linkHint')}</p>
                </Show>
              </Show>
            </>
          )}
        </Show>
      </div>
    </Dialog>
  );
}
