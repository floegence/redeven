import { createSignal, createEffect, createMemo, createUniqueId, For, Show, onCleanup } from 'solid-js';
import { Avatar, personName } from './People';
import type { Person } from './collaboration';
import type { DocsWorkspace, Label } from './workspace';
import { useI18n } from '../i18n';

export function MemberPicker(props: {
  w: DocsWorkspace;
  t: (l: Label) => string;
  thread?: string;
  pick: (label: string, id: string) => void;
  close: () => void;
}) {
  const { w, t } = props,
    i18n = useI18n();
  const id = createUniqueId();
  const [query, setQuery] = createSignal(''),
    [people, setPeople] = createSignal<Person[]>(),
    [failed, setFailed] = createSignal(false),
    [active, setActive] = createSignal(0);
  const doc = createMemo(() => w.head()?.id);
  createEffect(() => {
    const key = doc(),
      thread = props.thread;
    if (!key) return;
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    void w
      .request<Person[]>('/' + key + '/directory' + (thread ? '/' + thread : ''), 'GET', undefined, controller.signal)
      .then((p) => {
        if (!controller.signal.aborted) setPeople(p);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
  });
  const label = (p: Person) => personName(p, t).replaceAll(']', '');
  const rows = createMemo(() =>
    (people() ?? []).filter((p) =>
      (label(p) + ' ' + p.id.slice(0, 5)).toLowerCase().includes(query().toLowerCase().trim()),
    ),
  );
  function pick(p: Person) {
    const name = label(p) || t('member');
    props.pick(
      '@' +
        name +
        (people()?.some((other) => other.id !== p.id && label(other) === name) ? '·' + p.id.slice(0, 5) : ''),
      p.id,
    );
  }
  return (
    <div class="docs-picker docs-member-picker" onMouseDown={(e) => e.stopPropagation()}>
      <input
        ref={(node) => queueMicrotask(() => node.isConnected && node.focus())}
        type="search"
        role="combobox"
        aria-expanded="true"
        aria-label={t('pickMember')}
        placeholder={t('pickMember')}
        aria-controls={id}
        aria-activedescendant={rows()[active()] ? id + '-' + active() : undefined}
        value={query()}
        onInput={(e) => {
          setQuery(e.currentTarget.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.isComposing) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            props.close();
            return;
          }
          const n = rows().length;
          if (!n) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            pick(rows()[active()]);
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((active() + n + (e.key === 'ArrowDown' ? 1 : -1)) % n);
            document.getElementById(id + '-' + active())?.scrollIntoView({ block: 'nearest' });
          }
        }}
      />
      <div class="docs-references" role="listbox" aria-label={t('pickMember')} id={id}>
        <For
          each={rows()}
          fallback={
            <p role="status">{failed() ? t('failed') : people() ? t('noMembers') : i18n.t('common.status.loading')}</p>
          }
        >
          {(p, i) => (
            <button
              type="button"
              role="option"
              id={id + '-' + i()}
              aria-selected={active() === i()}
              onClick={() => pick(p)}
            >
              <Avatar t={t} person={p} />
              <span>
                <strong>{personName(p, t)}</strong>
                <small>
                  {p.id.slice(0, 5)}
                  <Show when={w.roster()?.peers.some((v) => v.id === p.id)}>{' · ' + t('online')}</Show>
                </small>
              </span>
            </button>
          )}
        </For>
      </div>
    </div>
  );
}
