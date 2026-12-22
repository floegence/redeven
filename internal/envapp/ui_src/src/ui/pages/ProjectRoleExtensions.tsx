import { createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, Show, type JSX } from 'solid-js';
import { roleModelText } from '../i18n/locales/projectExecution';
import { capabilityText } from '../i18n/locales/projectCapabilities';
import type { RedevenLocale } from '../i18n/localeMeta';
import type { Capability } from './projectCapabilityCatalog';
import { ChevronRight, Layers, Link, Pencil, Search, Settings, Sparkles, X } from '@floegence/floe-webapp-core/icons';
import { useNotification } from '@floegence/floe-webapp-core';
import { Dialog } from '../primitives/EnvAppModal';
import { useEnvContext } from './EnvContext';
import { Button, Checkbox, Input, Pagination } from '@floegence/floe-webapp-core/ui';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';

type Ref = { id: string; revision: number };
export type RoleExtensions = Partial<{
  skills: string[];
  mcp_connections: Ref[];
  agent_plugins: Ref[];
  worker_agents: string[];
}>;
type Group = keyof RoleExtensions;
export type ExtensionGroup = Exclude<Group, 'worker_agents'>;
export type Choice = {
  id: string;
  revision?: number;
  name: string;
  available: boolean;
  reason?: string;
  version?: string;
  task_mode?: string;
};
const workerNames: Record<string, string> = {
  redi: 'Redi Worker',
  codex: 'Codex',
  opencode: 'OpenCode',
  pi: 'Pi',
  claude_code: 'Claude Code',
  antigravity: 'Antigravity CLI',
};
export const developmentWorkers = Object.keys(workerNames);
export const projectWorkerName = (id: string) => workerNames[id] ?? id;

export function workerBlockReason(code?: string): EnvAppTranslationKey {
  return code === 'sandbox' ? 'projectRole.noSandbox' : 'projectDelivery.noWorker';
}

export function workerDetail(item: Choice): EnvAppTranslationKey | undefined {
  if (item.available) return undefined;
  switch (item.reason) {
    case 'not_installed':
      return 'projectWorker.missing';
    case 'unsupported_adapter':
    case 'unsupported_version':
      return 'projectWorker.unverified';
    case 'probe_failed':
    case 'untrusted_executable':
      return 'projectWorker.checkFailed';
    default:
      return 'projectRole.unavailable';
  }
}
export const extensionGroups = [
  { key: 'skills', label: 'projectRole.skills', tab: 'skills' },
  { key: 'mcp_connections', label: 'projectRole.mcp', tab: 'mcp' },
  { key: 'agent_plugins', label: 'projectRole.plugins', tab: 'plugins' },
] as const;

export async function workerCatalog(project: string, signal: AbortSignal): Promise<Choice[]> {
  return (
    await fetchSessionJSON<{ items: Choice[] }>('/_redeven_proxy/api/projects/' + project + '/workers/catalog', { signal })
  ).items;
}

// The full catalog and its localized descriptions are only needed when browsing a group.
async function readCatalog(group: ExtensionGroup, locale: RedevenLocale, signal: AbortSignal) {
  const { readCapabilities } = await import('./projectCapabilityCatalog');
  signal.throwIfAborted();
  return readCapabilities(group, locale, signal);
}

type Selection = {
  value: RoleExtensions;
  shared?: RoleExtensions;
  disabled?: boolean;
  change: (patch: RoleExtensions) => void;
};
type Category = (typeof extensionGroups)[number];
const groupIcon = { skills: Sparkles, mcp_connections: Link, agent_plugins: Layers };
const perPage = 10;
// Direct assignments have the same per-group limit as normalizeRoleExtensions in Projects.
const directLimit = 32;

function references(group: ExtensionGroup, value?: RoleExtensions): Ref[] {
  return (value?.[group] ?? []).map((ref) => (typeof ref === 'string' ? { id: ref, revision: 0 } : ref));
}
function grants(group: ExtensionGroup, value: RoleExtensions, shared?: RoleExtensions) {
  const direct = new Map(references(group, value).map((ref) => [ref.id, ref.revision]));
  const inherited = new Map(
    references(group, shared)
      .filter((ref) => !direct.has(ref.id))
      .map((ref) => [ref.id, ref.revision]),
  );
  return { direct, inherited, all: new Map([...direct, ...inherited]) };
}

export function ProjectRoleExtensions(props: Selection & { before: JSX.Element }) {
  const i18n = useI18n();
  const copy = () => capabilityText[i18n.locale()];
  const [active, select] = createSignal<Category>();
  const [open, setOpen] = createSignal(false);
  const [patch, edit] = createSignal<RoleExtensions>();
  let trigger: HTMLButtonElement | undefined;
  return (
    <div class="pr-capabilities">
      {props.before}
      <h3>{roleModelText[i18n.locale()].capabilities}</h3>
      <div class="pr-extension-list">
        <For each={extensionGroups}>
          {(group) => {
            const Icon = groupIcon[group.key];
            const count = createMemo(() => grants(group.key, props.value, props.shared).all.size);
            const id = createUniqueId();
            return (
              <button
                type="button"
                class="pr-extension-title"
                aria-haspopup="dialog"
                aria-label={i18n.t(group.label)}
                aria-describedby={id}
                disabled={props.disabled}
                onClick={(event) => {
                  trigger = event.currentTarget;
                  edit();
                  setOpen(true);
                  select(group);
                }}
              >
                <Icon size={17} />
                <span id={id} class="pr-extension-copy">
                  <strong>
                    {i18n.t(group.label)}
                    <Show when={count()}>
                      <span>
                        {copy().selected} {count()}
                      </span>
                    </Show>
                  </strong>
                  <small>{copy()[group.key]}</small>
                </span>
                <ChevronRight size={15} />
              </button>
            );
          }}
        </For>
      </div>
      <Show when={active()} keyed>
        {(group) => (
          <Dialog
            open={open()}
            onOpenChange={setOpen}
            title={i18n.t(group.label)}
            closeLabel={i18n.t('common.actions.close')}
            class="pr-catalog-dialog max-w-xl"
            contentClass="pr-catalog-body"
            escapeKeyPhase="bubble"
            onPresenceChange={(present) => {
              if (present || open()) return;
              const source = trigger;
              select();
              queueMicrotask(() => {
                if (document.activeElement === document.body) source?.focus({ preventScroll: true });
              });
            }}
            footer={
              <>
                <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
                  {i18n.t('common.actions.cancel')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={props.disabled}
                  onClick={() => {
                    const update = patch();
                    if (update) props.change(update);
                    setOpen(false);
                  }}
                >
                  {i18n.t('common.actions.confirm')}
                </Button>
              </>
            }
          >
            <CapabilityPicker
              group={group.key}
              value={{ ...props.value, ...patch() }}
              shared={props.shared}
              change={edit}
              disabled={props.disabled}
            />
          </Dialog>
        )}
      </Show>
    </div>
  );
}

function CapabilityPicker(props: Selection & { group: ExtensionGroup }) {
  const i18n = useI18n();
  const copy = () => capabilityText[i18n.locale()];
  const [available, setAvailable] = createSignal<Capability[]>();
  const [failed, setFailed] = createSignal(false);
  const [attempt, retry] = createSignal(0);
  const [query, filter] = createSignal('');
  const [selectedOnly, restrict] = createSignal(false);
  const [page, go] = createSignal(1);
  const selected = createMemo(() => grants(props.group, props.value, props.shared));
  let list: HTMLDivElement | undefined;
  let search: HTMLInputElement | undefined;
  createEffect(() => {
    attempt();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    setAvailable();
    setFailed(false);
    void readCatalog(props.group, i18n.locale(), controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setAvailable(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
  });
  const choices = createMemo(() => {
    const entries = available();
    if (!entries && !failed()) return [];
    const current = new Map((entries ?? []).map((item) => [item.id, item.revision ?? 0]));
    const retained: Capability[] = [];
    for (const [id, revision] of selected().all) {
      if (current.get(id) !== revision)
        retained.push({ id, revision, name: id, description: i18n.t('projectRole.unavailable') });
    }
    return [...retained, ...(entries ?? [])];
  });
  const checked = (item: Capability) => selected().all.get(item.id) === (item.revision ?? 0);
  const limit = () => selected().direct.size >= directLimit;
  const term = createMemo(() => query().trim().toLocaleLowerCase());
  const includes = (text: string) => text.toLocaleLowerCase().includes(term());
  const matches = createMemo(() =>
    choices().filter(
      (item) =>
        (!selectedOnly() || checked(item)) &&
        (!term() ||
          includes(item.name) ||
          includes(item.description) ||
          (item.alias && includes(item.alias)) ||
          item.details?.some(includes)),
    ),
  );
  const pages = () => Math.ceil(matches().length / perPage);
  const currentPage = () => Math.max(1, Math.min(pages(), page()));
  const offset = () => (currentPage() - 1) * perPage;
  function jump(next: number) {
    go(next);
    if (list) list.scrollTop = 0;
  }
  function toggle(item: Capability, enabled: boolean) {
    const next = new Map(selected().direct);
    if (enabled) next.set(item.id, item.revision ?? 0);
    else next.delete(item.id);
    if (props.group === 'skills') props.change({ skills: [...next.keys()] });
    else props.change({ [props.group]: Array.from(next, ([id, revision]) => ({ id, revision })) });
    if (selectedOnly() && currentPage() < page()) jump(currentPage());
  }
  function clear() {
    filter('');
    jump(1);
    search?.focus({ preventScroll: true });
  }
  return (
    <section class="pr-catalog">
      <p>{copy()[props.group]}</p>
      <div class="pr-catalog-tools">
        <div class="pr-avatar-search">
          <Input
            ref={search}
            leftIcon={<Search size={15} />}
            size="sm"
            data-floe-autofocus
            aria-label={copy().search}
            placeholder={copy().search}
            value={query()}
            onInput={(e) => {
              filter(e.currentTarget.value);
              jump(1);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query() && !event.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                clear();
              }
            }}
          />
          <Show when={query()}>
            <button type="button" aria-label={i18n.t('floeControls.clear')} onClick={clear}>
              <X size={14} />
            </button>
          </Show>
        </div>
        <button
          type="button"
          class="pr-catalog-filter"
          aria-pressed={selectedOnly()}
          onClick={() => {
            restrict(!selectedOnly());
            jump(1);
          }}
        >
          {copy().selected} {selected().all.size}
        </button>
      </div>
      <Show when={limit()}>
        <p role="status">{copy().limit}</p>
      </Show>
      <Show when={failed()}>
        <div role="alert" class="pr-catalog-retry">
          {i18n.t('projectRole.unavailable')}
          <Button type="button" variant="outline" size="sm" onClick={() => retry((n) => n + 1)}>
            {i18n.t('common.actions.retry')}
          </Button>
        </div>
      </Show>
      <div ref={list} class="pr-catalog-results" aria-busy={!available() && !failed()}>
        <For
          each={matches().slice(offset(), offset() + perPage)}
          fallback={
            <Show when={!failed()}>
              <p role="status">
                {!available()
                  ? i18n.t('common.status.loading')
                  : query().trim()
                    ? i18n.t('floeControls.noResults')
                    : selectedOnly()
                      ? copy().empty
                      : i18n.t('projectRole.none')}
              </p>
            </Show>
          }
        >
          {(item) => {
            const id = createUniqueId();
            const summary = createMemo(() => {
              if (term() && !includes(item.description)) return item.details?.find(includes) ?? item.description;
              return item.description;
            });
            const preview = createMemo(() => {
              const text = summary().replace(/\s+/gu, ' ').trim();
              return text.length > 140 ? Array.from(text).slice(0, 140).join('') + '…' : text;
            });
            const [expanded, expand] = createSignal(false);
            const inherited = () => selected().inherited.get(item.id) === (item.revision ?? 0);
            const disabled = () =>
              props.disabled || !available() || inherited() || (!checked(item) && limit() && !selected().direct.has(item.id));
            return (
              <div class="pr-catalog-row">
                <div class="pr-choice">
                  <label for={id}>
                    <span class="pr-choice-copy">
                      <span class="pr-choice-name" id={id + '-label'}>
                        <span title={item.alias}>{item.name}</span>
                        <Show when={item.alias && term() && includes(item.alias)}>
                          <small>{item.alias}</small>
                        </Show>
                        <Show when={item.revision}>
                          <small>v{item.revision}</small>
                        </Show>
                        <Show when={inherited()}>
                          <small>{i18n.t('projectSetup.inherited')}</small>
                        </Show>
                      </span>
                      <small id={id + '-summary'}>{preview()}</small>
                    </span>
                  </label>
                  <Checkbox
                    id={id}
                    aria-labelledby={id + '-label'}
                    aria-describedby={id + '-summary'}
                    checked={checked(item)}
                    disabled={disabled()}
                    onChange={(value) => toggle(item, value)}
                  />
                </div>
                <Show when={item.details?.length || summary().length > 140}>
                  <details onToggle={(e) => expand(e.currentTarget.open)}>
                    <summary>{copy().details}</summary>
                    <Show when={expanded()}>
                      <div>{[item.description, ...(item.details ?? [])].join('\n')}</div>
                    </Show>
                  </details>
                </Show>
              </div>
            );
          }}
        </For>
      </div>
      <Show when={choices().length > perPage}>
        <div class="pr-catalog-pages">
          <span aria-live="polite">
            {matches().length ? offset() + 1 : 0}–{Math.min(matches().length, offset() + perPage)} / {matches().length}
          </span>
          <Pagination
            variant="minimal"
            showFirstLast={false}
            size="sm"
            page={currentPage()}
            totalPages={Math.max(1, pages())}
            onChange={jump}
          />
        </div>
      </Show>
    </section>
  );
}

export function ProjectExtensions(props: {
  project: string;
  value: RoleExtensions;
  writable: boolean;
  edit: (group: ExtensionGroup, trigger: HTMLButtonElement) => void;
}) {
  const i18n = useI18n();
  const env = useEnvContext();
  return (
    <section class="pr-inventory pr-enter pr-extensions">
      <header>
        <h1>{i18n.t('projectSetup.extensions')}</h1>
        <Show when={props.writable}>
          <Button variant="outline" size="sm" onClick={() => env.openSettings('extensions')}>
            <Settings size={15} />
            {i18n.t('projectSetup.manage')}
          </Button>
        </Show>
      </header>
      <p>{i18n.t('projectSetup.scope')}</p>
      <For each={extensionGroups}>
        {(group) => {
          const [items, setItems] = createSignal<Capability[]>();
          const [failed, setFailed] = createSignal(false);
          const selection = () => props.value[group.key] ?? [];
          createEffect(() => {
            if (env.settingsOpen?.() || !selection().length) return;
            const controller = new AbortController();
            onCleanup(() => controller.abort());
            setFailed(false);
            void readCatalog(group.key, i18n.locale(), controller.signal)
              .then((result) => {
                if (!controller.signal.aborted) setItems(result);
              })
              .catch(() => {
                if (!controller.signal.aborted) setFailed(true);
              });
          });
          return (
            <article>
              <div class="flex items-center justify-between gap-2">
                <h2>
                  {i18n.t(group.label)} · {selection().length}
                </h2>
                <Show when={props.writable}>
                  <Button size="sm" variant="ghost" onClick={(event) => props.edit(group.key, event.currentTarget)}>
                    <Pencil size={14} />
                    {i18n.t('projectSetup.choose')}
                  </Button>
                </Show>
              </div>
              <For each={selection()} fallback={<p>{i18n.t('projectSetup.empty')}</p>}>
                {(ref) => {
                  const id = typeof ref === 'string' ? ref : ref.id;
                  const match = () =>
                    items()?.find((item) => item.id === id && (typeof ref === 'string' || item.revision === ref.revision));
                  return (
                    <div class="pr-extension-name">
                      {match()?.name ?? id} {typeof ref !== 'string' && <small>v{ref.revision}</small>}
                      <Show when={failed() || (items() && !match())}>
                        <small>{i18n.t('projectRole.unavailable')}</small>
                      </Show>
                    </div>
                  );
                }}
              </For>
            </article>
          );
        }}
      </For>
    </section>
  );
}

export function ProjectExtensionDialog(props: {
  project: string;
  value: RoleExtensions;
  group: ExtensionGroup;
  busy: boolean;
  close: () => void;
  save: (patch: RoleExtensions) => Promise<boolean>;
}) {
  const i18n = useI18n();
  const env = useEnvContext();
  const notify = useNotification();
  const [patch, setPatch] = createSignal<RoleExtensions>();
  const [failed, setFailed] = createSignal(false);
  const group = () => extensionGroups.find((entry) => entry.key === props.group)!;
  async function submit() {
    const update = patch();
    if (!update || props.busy) return;
    if (!(await props.save(update))) {
      setFailed(true);
      return;
    }
    notify.success(i18n.t('projectSetup.saved'), i18n.t(group().label));
    props.close();
  }
  return (
    <Show when={!env.settingsOpen?.()}>
      <Dialog
        open
        title={i18n.t('projectSetup.extensions') + ' · ' + i18n.t(group().label)}
        closeLabel={i18n.t('common.actions.close')}
        class="pr-catalog-dialog max-w-xl"
        contentClass="pr-catalog-body"
        escapeKeyPhase="bubble"
        onOpenChange={(open) => {
          if (!open && !props.busy) props.close();
        }}
        footer={
          <>
            <Button size="sm" variant="outline" disabled={props.busy} onClick={props.close}>
              {i18n.t('common.actions.cancel')}
            </Button>
            <Button size="sm" loading={props.busy} disabled={!patch() || props.busy} onClick={() => void submit()}>
              {i18n.t('common.actions.save')}
            </Button>
          </>
        }
      >
        <div class="pr-extensions pr-team-catalog">
          <p>{i18n.t('projectSetup.scope')}</p>
          <CapabilityPicker
            group={props.group}
            disabled={props.busy}
            value={{ ...props.value, ...patch() }}
            change={(update) => {
              setPatch(update);
              setFailed(false);
            }}
          />
          <Button
            class="justify-self-start"
            size="sm"
            variant="outline"
            disabled={props.busy}
            onClick={() => env.openSettings('extensions', { resource: group().tab })}
          >
            <Settings size={15} />
            {i18n.t('projectSetup.manage')}
          </Button>
          <Show when={failed()}>
            <p role="alert">{i18n.t('projects.writeFailed')}</p>
          </Show>
        </div>
      </Dialog>
    </Show>
  );
}
