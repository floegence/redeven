import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { Building2, KeyRound, FolderClosed, FolderPlus, Settings2, Plus, UserPlus, Users, X } from 'lucide-solid';
import { createSignal, createEffect, createMemo, For, Show, onCleanup } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { createClientId } from '../utils/clientId';
import { Avatar, personName, roles } from './People';
import type { Person, Role } from './collaboration';
import type { DocsWorkspace, Label, SpaceChange, Space } from './workspace';

type Common = { w: DocsWorkspace; t: (l: Label) => string };
type Member = Person & { role: Role; grant: string; overrides: Partial<Record<string, Role | 'hidden'>> };
function useSpaceChange(w: DocsWorkspace) {
  const [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal<Label>();
  async function run(change: SpaceChange, done?: (id: string, code?: string) => void) {
    if (busy()) return;
    setBusy(true);
    setError();
    try {
      const res = await w.changeSpace(change);
      done?.(res.id, res.invitation?.code);
    } catch (e) {
      const status = (e as { status?: number }).status;
      setError(status === 409 ? 'teamConflict' : status === 404 ? 'missing' : 'failed');
      void w.refresh();
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}
export function TeamNavigation(props: Common & { write: boolean; filter: string; select: (key: string) => void }) {
  const { w, t } = props,
    i18n = useI18n();
  const [target, setTarget] = createSignal(''),
    [join, setJoin] = createSignal(false),
    [name, setName] = createSignal(''),
    [code, setCode] = createSignal('');
  const { busy, run, error } = useSpaceChange(w);
  const current = () => w.spaces().find((s) => s.id === target());
  return (
    <>
      <div class="docs-folders-head docs-team-head">
        <span>
          <Building2 size={15} />
          {t('spaces')}
        </span>
        <Show when={props.write}>
          <button
            type="button"
            class="docs-icon"
            aria-label={t('addSpace')}
            title={t('addSpace')}
            onClick={() => {
              setJoin(false);
              setName('');
              setCode('');
              setTarget('new');
            }}
          >
            <Plus />
          </button>
        </Show>
      </div>
      <Show when={w.spaces().length}>
        <div class="docs-folder-list docs-space-list">
          <For each={w.spaces()}>
            {(space) => (
              <>
                <div class="docs-folder-row" data-selected={props.filter === 's:' + space.id}>
                  <button
                    type="button"
                    onClick={() => props.select('s:' + space.id)}
                    title={space.name + ' · ' + t(space.role)}
                  >
                    <Users size={15} />
                    <span>{space.name}</span>
                  </button>
                  <Show when={props.write && space.role === 'owner'}>
                    <button
                      type="button"
                      class="docs-icon"
                      title={t('manageSpace')}
                      aria-label={t('manageSpace') + ' · ' + space.name}
                      onClick={() => setTarget(space.id)}
                    >
                      <Settings2 />
                    </button>
                  </Show>
                </div>
                <For each={space.folders}>
                  {(folder) => (
                    <div class="docs-folder-row docs-team-child" data-selected={props.filter === 'f:' + folder.id}>
                      <button
                        type="button"
                        title={space.name + ' / ' + folder.name + ' · ' + t(folder.role)}
                        onClick={() => props.select('f:' + folder.id)}
                      >
                        <FolderClosed size={14} />
                        <span>{folder.name}</span>
                      </button>
                    </div>
                  )}
                </For>
              </>
            )}
          </For>
        </div>
      </Show>
      <Show when={target() === 'new'}>
        <Dialog
          open
          class="max-w-sm"
          title={t('addSpace')}
          closeLabel={i18n.t('common.actions.close')}
          onOpenChange={(v) => {
            if (!v && !busy()) setTarget('');
          }}
        >
          <form
            class="docs-modal docs-team-dialog"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name().trim()) return;
              void run(
                join()
                  ? { action: 'join', name: name().trim(), code: code().trim() }
                  : { action: 'create', id: createClientId(), name: name().trim() },
                (id) => {
                  props.select('s:' + id);
                  setTarget(join() ? '' : id);
                },
              );
            }}
          >
            <div class="docs-thread-tabs">
              <For each={[false, true]}>
                {(yes) => (
                  <button
                    type="button"
                    disabled={busy()}
                    aria-pressed={yes === join()}
                    onClick={() => {
                      setJoin(yes);
                      setName('');
                    }}
                  >
                    {t(yes ? 'joinSpace' : 'newSpace')}
                  </button>
                )}
              </For>
            </div>
            <label>
              {t(join() ? 'teamName' : 'spaceName')}
              <Input
                autofocus
                value={name()}
                maxLength={join() ? 48 : 100}
                onInput={(e) => setName(e.currentTarget.value)}
              />
            </label>
            <Show when={join()}>
              <p>{t('spaceOwnerHint')}</p>
              <label>
                {t('code')}
                <Input value={code()} autocomplete="off" onInput={(e) => setCode(e.currentTarget.value)} />
              </label>
            </Show>
            <Show when={error()}>{(e) => <p role="alert">{t(e())}</p>}</Show>
            <Button type="submit" disabled={!name().trim() || (join() && !code().trim())} loading={busy()}>
              {join() ? <KeyRound size={15} /> : <Plus size={15} />}
              {t(join() ? 'joinSpace' : 'newSpace')}
            </Button>
          </form>
        </Dialog>
      </Show>
      <Show when={current()}>
        {(space) => (
          <Dialog
            open
            class="max-w-lg"
            title={space().name}
            closeLabel={i18n.t('common.actions.close')}
            onOpenChange={(v) => {
              if (!v) setTarget('');
            }}
          >
            <div class="docs-modal">
              <TeamPanel w={w} t={t} space={space()} />
            </div>
          </Dialog>
        )}
      </Show>
    </>
  );
}

export function TeamPanel(props: Common & { space: Space; doc?: string }) {
  const { w, t } = props;
  const i18n = useI18n();
  const { busy, run, error } = useSpaceChange(w);
  const [tab, setTab] = createSignal<'members' | 'invite' | 'folders'>('members'),
    [scope, setScope] = createSignal(props.doc ? 'd:' + props.doc : ''),
    [items, setItems] = createSignal<Member[]>([]),
    [memberVersion, setMemberVersion] = createSignal<number>(),
    [problem, fail] = createSignal(false),
    [retry, reload] = createSignal(0);
  const [role, setRole] = createSignal<Role>('viewer'),
    [code, setCode] = createSignal(''),
    [copied, setCopied] = createSignal(false),
    [name, setName] = createSignal(''),
    [editing, setEditing] = createSignal(''),
    [remove, setRemove] = createSignal('');
  const version = createMemo(() => props.space.version);
  const spaceID = createMemo(() => props.space.id);
  const [issuedAt, setIssuedAt] = createSignal<number>();
  createEffect(() => {
    if (!code()) return;
    if (issuedAt() !== version()) {
      setCode('');
      return;
    }
    const expiry = window.setTimeout(() => setCode(''), 5 * 60 * 1000);
    onCleanup(() => window.clearTimeout(expiry));
  });
  const changingMembers = () => busy() || version() !== memberVersion();
  createEffect(() => {
    const loadedVersion = version();
    retry();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    fail(false);
    void w
      .request<Member[]>('/spaces/' + spaceID(), 'GET', undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setItems(result);
          setMemberVersion(loadedVersion);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
  });
  function change(args: SpaceChange) {
    const base = version();
    void run({ ...args, id: props.space.id, version: base }, (_, next) => {
      setIssuedAt(next ? base + 1 : undefined);
      setCode(next ?? '');
      setCopied(false);
      setRemove('');
      setName('');
      setEditing('');
    });
  }
  const folder = () => (props.doc ? w.entry()?.team_folder : undefined);
  const inherited = (m: Member) => (folder() && m.overrides['f:' + folder()]) || m.role;
  const chosen = (m: Member) =>
    inherited(m) === 'hidden' ? 'hidden' : scope() ? (m.overrides[scope()] ?? 'inherit') : m.role;
  createEffect(() => {
    if (scope().startsWith('f:') && !props.space.folders.some((f) => 'f:' + f.id === scope())) setScope('');
  });
  return (
    <section class="docs-team-dialog">
      <Show
        when={!props.doc}
        fallback={
          <strong class="docs-team-path">
            <Building2 size={16} />
            {props.space.name} / {w.entry()?.title || t('blank')}
          </strong>
        }
      >
        <div class="docs-thread-tabs">
          <For each={['members', 'folders', 'invite'] as const}>
            {(v) => (
              <button
                type="button"
                aria-pressed={tab() === v}
                disabled={busy()}
                onClick={() => {
                  setTab(v);
                  setRemove('');
                }}
              >
                {t(v === 'folders' ? 'sharedFolders' : v === 'invite' ? 'share' : v)}
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={tab() === 'members'}>
        <Show when={!props.doc}>
          <label>
            {t('permissionsFor')}
            <select
              value={scope()}
              onChange={(e) => {
                setScope(e.currentTarget.value);
                setRemove('');
              }}
            >
              <option value="" selected={!scope()}>
                {props.space.name}
              </option>
              <For each={props.space.folders}>
                {(f) => (
                  <option value={'f:' + f.id} selected={scope() === 'f:' + f.id}>
                    {props.space.name + ' / ' + f.name}
                  </option>
                )}
              </For>
            </select>
          </label>
        </Show>
        <p>{t('inheritHint')}</p>
        <div class="docs-people">
          <For each={items()}>
            {(m) => (
              <div>
                <Avatar person={m} t={t} />
                <span>
                  {personName(m, t)}
                  <small>{m.id.slice(0, 5)}</small>
                </span>
                <Show when={!m.owner} fallback={<small>{t('owner')}</small>}>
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
                          size="sm"
                          variant="destructive"
                          loading={busy()}
                          disabled={changingMembers()}
                          onClick={() => change({ action: 'role', role: 'remove', grant: m.grant })}
                        >
                          {t('removeMember')}
                        </Button>
                      </>
                    }
                  >
                    <select
                      aria-label={t('memberRole') + ' · ' + personName(m, t)}
                      disabled={changingMembers() || inherited(m) === 'hidden'}
                      value={chosen(m)}
                      onChange={(e) => {
                        const el = e.currentTarget,
                          role = el.value;
                        el.value = chosen(m);
                        if (role === 'remove') setRemove(m.grant);
                        else change({ action: 'role', grant: m.grant, scope: scope(), role });
                      }}
                    >
                      <Show when={scope()}>
                        <option value="inherit" selected={chosen(m) === 'inherit'}>
                          {t('inherit') + ' · ' + t(inherited(m))}
                        </option>
                      </Show>
                      <For each={roles}>
                        {(v) => (
                          <option value={v} selected={chosen(m) === v}>
                            {t(v)}
                          </option>
                        )}
                      </For>
                      <Show when={scope()} fallback={<option value="remove">{t('removeMember')}</option>}>
                        <option value="hidden" selected={chosen(m) === 'hidden'}>
                          {t('hidden')}
                        </option>
                      </Show>
                    </select>
                  </Show>
                </Show>
              </div>
            )}
          </For>
        </div>
        <Show when={problem()}>
          <Button size="sm" onClick={() => reload((v) => v + 1)}>
            {t('retry')}
          </Button>
        </Show>
      </Show>
      <Show when={tab() === 'folders'}>
        <div class="docs-places">
          <For each={[{ id: 'root', name: props.space.name }, ...props.space.folders]}>
            {(f) => (
              <button
                type="button"
                aria-pressed={editing() === f.id}
                onClick={() => {
                  setEditing(f.id);
                  setName(f.name);
                }}
              >
                {f.id === 'root' ? <Building2 size={15} /> : <FolderClosed size={15} />}
                {f.name}
              </button>
            )}
          </For>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name().trim())
              change({
                action: editing() ? 'rename' : 'folder',
                name: name().trim(),
                folder: editing() === 'root' ? '' : editing(),
              });
          }}
        >
          <label>
            {t(editing() === 'root' ? 'spaceName' : 'folderName')}
            <Input value={name()} maxLength={100} onInput={(e) => setName(e.currentTarget.value)} />
          </label>
          <div class="docs-controls">
            <Show when={editing()}>
              <button
                type="button"
                onClick={() => {
                  setEditing('');
                  setName('');
                }}
              >
                {i18n.t('common.actions.cancel')}
              </button>
            </Show>
            <Show when={editing() && editing() !== 'root' && !w.library().some((r) => r.team_folder === editing())}>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy()}
                onClick={() => change({ action: 'deleteFolder', folder: editing() })}
              >
                {t('removeFolder')}
              </Button>
            </Show>
            <Button type="submit" size="sm" loading={busy()} disabled={!name().trim()}>
              <FolderPlus size={15} />
              {t(editing() ? 'renameTeam' : 'newSharedFolder')}
            </Button>
          </div>
        </form>
      </Show>
      <Show when={tab() === 'invite'}>
        <p>{t('teamInviteHint')}</p>
        <div class="docs-controls">
          <For each={roles}>
            {(v) => (
              <Button
                size="sm"
                variant={role() === v ? 'secondary' : 'ghost'}
                disabled={busy()}
                aria-pressed={role() === v}
                onClick={() => {
                  setRole(v);
                  setCode('');
                }}
              >
                {t(v)}
              </Button>
            )}
          </For>
          <Button size="sm" loading={busy()} onClick={() => change({ action: 'invite', role: role() })}>
            <UserPlus size={14} />
            {t('invite')}
          </Button>
        </div>
        <Show when={code()}>
          <Input readOnly value={code()} aria-label={t('code')} onFocus={(e) => e.currentTarget.select()} />
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void navigator.clipboard
                .writeText(code())
                .then(() => setCopied(true))
                .catch(() => fail(true))
            }
          >
            {t(copied() ? 'copied' : 'copy')}
          </Button>
        </Show>
        <Button variant="ghost" size="sm" disabled={busy()} onClick={() => change({ action: 'cancelInvite' })}>
          {t('cancelInvite')}
        </Button>
      </Show>
      <Show when={error()}>{(e) => <p role="alert">{t(e())}</p>}</Show>
    </section>
  );
}

export function TeamPlacement(props: Common & { close: () => void }) {
  const { w, t } = props,
    { busy, run, error } = useSpaceChange(w);
  const doc = () => w.entry();
  const current = () => w.spaces().find((s) => s.id === doc()?.space);
  const [dest, setDest] = createSignal(
    doc()?.team_folder ? 'f:' + doc()?.team_folder : doc()?.space ? 's:' + doc()?.space : '',
  );
  const from = () => (doc()?.team_folder ? 'f:' + doc()?.team_folder : doc()?.space ? 's:' + doc()?.space : '');
  const choices = () => w.spaces().filter((s) => s.role === 'owner' && (!current() || current()?.id === s.id));
  function place() {
    const d = doc(),
      team = w.destination(dest()),
      space = team?.space ?? current();
    if (
      (dest() && !team) ||
      !space ||
      !d ||
      d.id !== w.head()?.id ||
      d.revision !== w.head()?.revision ||
      w.dirty() ||
      w.remote()
    )
      return;
    void run(
      {
        action: dest() ? 'place' : 'detach',
        id: space.id,
        document: d.id,
        base: d.revision,
        folder: team?.folder?.id,
        version: space.version,
      },
      () => props.close(),
    );
  }
  return (
    <Show when={choices().length}>
      <div class="docs-team-dialog">
        <Show when={current()}>{(space) => <TeamPanel w={w} t={t} doc={doc()!.id} space={space()} />}</Show>
        <Show when={current() || !doc()?.shared} fallback={<small>{t('unshareFirst')}</small>}>
          <label>
            {t('teamLocation')}
            <select value={dest()} onChange={(e) => setDest(e.currentTarget.value)}>
              <option value="">{t('privateDoc')}</option>
              <For each={choices()}>
                {(s) => (
                  <optgroup label={s.name}>
                    <option selected={dest() === 's:' + s.id} value={'s:' + s.id}>
                      {s.name}
                    </option>
                    <For each={s.folders}>
                      {(f) => (
                        <option selected={dest() === 'f:' + f.id} value={'f:' + f.id}>
                          {s.name + ' / ' + f.name}
                        </option>
                      )}
                    </For>
                  </optgroup>
                )}
              </For>
            </select>
          </label>
          <Show when={from() !== dest()}>
            <p>{t(dest() ? 'publishHint' : 'detachHint')}</p>
            <Button size="sm" disabled={!!w.remote() || w.dirty()} loading={busy()} onClick={place}>
              {t(dest() ? 'moveTeam' : 'makePrivate')}
            </Button>
          </Show>
          <Show when={error()}>{(e) => <p role="alert">{t(e())}</p>}</Show>
        </Show>
      </div>
    </Show>
  );
}
