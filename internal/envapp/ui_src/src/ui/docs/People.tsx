import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { UserMinus, Users, X } from 'lucide-solid';
import { createSignal, createEffect, createMemo, For, onCleanup, Show } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import type { DocsWorkspace, Label } from './workspace';
import type { Person, Role } from './collaboration';

type Common = { w: DocsWorkspace; t: (l: Label) => string };
export const roles = ['viewer', 'commenter', 'editor'] as const;
export const documentRoles = (spreadsheet?: boolean) =>
  spreadsheet ? roles.filter((role) => role !== 'commenter') : roles;
export const personName = (p: Person, t: Common['t']) =>
  p.name || (p.owner ? t('owner') : t('member') + ' ' + p.id.slice(0, 5));
export const hue = (id: string) => String(parseInt(id.slice(0, 5), 16) % 360);
export function Avatar(props: { person: Person; t: Common['t'] }) {
  const name = () => personName(props.person, props.t);
  return (
    <span class="docs-avatar" title={name()} style={{ '--peer': hue(props.person.id) }}>
      {props.person.name || props.person.owner
        ? Array.from(name())[0]?.toUpperCase()
        : props.person.id.slice(0, 2).toUpperCase()}
    </span>
  );
}
export function People(props: Common & { write: boolean }) {
  const { w, t } = props;
  const i18n = useI18n();
  const [open, setOpen] = createSignal(false),
    [name, setName] = createSignal(''),
    [busy, setBusy] = createSignal(false),
    [failed, setFailed] = createSignal(false);
  // Multiple tabs have independent cursors but share one member identity.
  const others = createMemo(() => {
    const roster = w.roster();
    const people = new Map<string, Person & { role: Role }>();
    for (const p of roster?.peers ?? []) if (p.id !== roster?.self.id) people.set(p.id, p);
    return [...people.values()];
  });
  const close = () => {
    if (!busy()) setOpen(false);
  };
  async function save() {
    const id = w.head()?.id;
    if (!id || busy()) return;
    setBusy(true);
    setFailed(false);
    try {
      await w.request('/' + id + '/name', 'PUT', { name: name().trim() });
      setOpen(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        class="docs-online"
        aria-label={t('online') + ' · ' + (others().length + 1)}
        title={t('online')}
        disabled={!w.roster()}
        onClick={() => {
          setName(w.roster()?.self.name ?? '');
          setOpen(true);
          setFailed(false);
        }}
      >
        <Show when={others().length} fallback={<Users size={16} />}>
          {' '}
          <For each={others().slice(0, 3)}>{(p) => <Avatar t={t} person={p} />}</For>
          <Show when={others().length > 3}>
            <small>+{others().length - 3}</small>
          </Show>
        </Show>
      </button>
      <Show when={open() && w.roster()}>
        {(roster) => (
          <Dialog
            open
            class="max-w-sm"
            title={t('online')}
            closeLabel={i18n.t('common.actions.close')}
            onOpenChange={(v) => {
              if (!v) close();
            }}
          >
            <div class="docs-modal">
              <div class="docs-people">
                <div>
                  <Avatar t={t} person={roster().self} />
                  <span>
                    {personName(roster().self, t)} · {t('you')}
                  </span>
                  <small>{t(w.head()?.role ?? 'viewer')}</small>
                </div>
                <For each={others()}>
                  {(p) => (
                    <div>
                      <Avatar t={t} person={p} />
                      <span>{personName(p, t)}</span>
                      <small>{t(p.role)}</small>
                    </div>
                  )}
                </For>
              </div>
              <Show when={props.write}>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save();
                  }}
                >
                  <label>
                    {t('displayName')}
                    <Input
                      aria-label={t('displayName')}
                      value={name()}
                      maxLength={48}
                      onInput={(e) => setName(e.currentTarget.value)}
                    />
                  </label>
                  <Show when={failed()}>
                    <p role="alert">{t('failed')}</p>
                  </Show>
                  <div class="docs-controls">
                    <Button
                      type="submit"
                      size="sm"
                      loading={busy()}
                      disabled={name().trim() === (roster().self.name ?? '')}
                    >
                      {t('saveName')}
                    </Button>
                  </div>
                </form>
              </Show>
            </div>
          </Dialog>
        )}
      </Show>
    </>
  );
}

type Member = Person & { role: Role; grant: string };
export function Members(props: Common & { id: string; changed: () => void; disabled: boolean }) {
  const { w, t } = props;
  const i18n = useI18n();
  const [items, setItems] = createSignal<Member[]>([]),
    [pending, setPending] = createSignal(''),
    [remove, setRemove] = createSignal(''),
    [failed, setFailed] = createSignal(false),
    [retry, reload] = createSignal(0);
  const path = props.id + '/members';
  createEffect(() => {
    w.changed();
    retry();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    void w
      .request<Member[]>(path, 'GET', undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        // A content invalidation must not close a focused role picker.
        setItems((previous) => {
          const grants = new Map(previous.map((person) => [person.grant, person]));
          return result.map((person) => {
            const existing = grants.get(person.grant);
            return existing && existing.name === person.name ? existing : person;
          });
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
  });
  async function change(grant: string, role: string) {
    if (pending()) return;
    setPending(grant);
    setFailed(false);
    try {
      await w.request(path, 'PUT', { grant, role });
      setRemove('');
      props.changed();
    } catch {
      setFailed(true);
    } finally {
      setPending('');
      reload((n) => n + 1);
    }
  }
  return (
    <Show when={items().length || failed()}>
      <section class="docs-members">
        <strong>
          {t('members')} · {items().length}
        </strong>
        <div class="docs-people">
          <For each={items()}>
            {(m) => {
              const who = () => personName(m, t);
              const online = () => w.roster()?.peers.some((p) => p.id === m.id);
              return (
                <div>
                  <Avatar t={t} person={m} />
                  <span>
                    {who()}
                    <small>
                      {m.name ? m.id.slice(0, 5) + ' · ' : ''}
                      {t(online() ? 'online' : 'away')}
                    </small>
                  </span>
                  <Show
                    when={remove() !== m.grant}
                    fallback={
                      <>
                        <button
                          type="button"
                          class="docs-icon"
                          aria-label={i18n.t('common.actions.cancel')}
                          onClick={() => setRemove('')}
                        >
                          <X />
                        </button>
                        <Button
                          variant="destructive"
                          size="sm"
                          loading={pending() === m.grant}
                          onClick={() => void change(m.grant, 'remove')}
                        >
                          {t('removeMember')}
                        </Button>
                      </>
                    }
                  >
                    <select
                      aria-label={t('memberRole') + ' · ' + who()}
                      disabled={!!pending() || props.disabled}
                      value={m.role}
                      onChange={(e) => {
                        const role = e.currentTarget.value;
                        e.currentTarget.value = m.role;
                        void change(m.grant, role);
                      }}
                    >
                      <For each={documentRoles(w.head()?.spreadsheet)}>
                        {(role) => (
                          <option value={role} selected={role === m.role}>
                            {t(role)}
                          </option>
                        )}
                      </For>
                    </select>
                    <button
                      type="button"
                      class="docs-icon"
                      aria-label={t('removeMember') + ' · ' + who()}
                      title={t('removeMember')}
                      disabled={!!pending() || props.disabled}
                      onClick={() => setRemove(m.grant)}
                    >
                      <UserMinus />
                    </button>
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
        <Show when={failed()}>
          <button
            type="button"
            role="alert"
            onClick={() => {
              setFailed(false);
              reload((n) => n + 1);
            }}
          >
            {t('failed')} · {t('retry')}
          </button>
        </Show>
      </section>
    </Show>
  );
}
