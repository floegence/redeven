import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { Dynamic } from 'solid-js/web';
import { Button } from '@floegence/floe-webapp-core/ui';
import {
  Archive,
  BookOpen,
  Check,
  ArrowLeft,
  PanelLeftClose,
  CircleAlert,
  CloudOff,
  LoaderCircle,
  Clock3,
  Eye,
  CodeXml,
  Download,
  FilePlus2,
  FileSpreadsheet,
  History,
  GitPullRequest,
  Network,
  MessageSquare,
  ListTree,
  Ellipsis,
  PanelLeft,
  PenLine,
  Plus,
  RotateCcw,
  Share2,
  Table2,
} from 'lucide-solid';
import {
  type Accessor,
  type JSX,
  lazy,
  For,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js';
import { sheets, isSheetLabel } from '../i18n/locales/docsSheets';
import { createClientId } from '../utils/clientId';
import { docsTeams, isTeamLabel } from '../i18n/locales/docsTeams';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { readRendererScopedUIStorageItem, writeRendererScopedUIStorageItem } from '../services/uiStorage';
import { Inbox, Revisions, SuggestionBar, reviewNotice, type Notice } from './ReviewCenter';
import { People } from './People';
import { CollaborationLayer } from './CollaborationLayer';
import { createDiscussions, Discussions } from './Discussions';
import { sourceSurface, type TextSurface } from './textSurface';
import { DocumentDialogs, type Panel } from './DocumentDialogs';
import { RediSidebar, type WritingAction, type WritingSession } from './RediSidebar';
import { EditorMenu } from './EditorMenu';
import { SelectionTools } from './SelectionTools';
import { LinkDialog, mentionKey, mentionBoundary, referenceMarkdown, type InsertLink } from './References';
import { literalPattern } from './search';
import { Outline } from './Outline';
import { CommandMenu } from './CommandMenu';
import { canMention, type RichCommand } from './structure';
import { JoinPanel } from './LibraryPanels';
import { WorkspacePanel } from './WorkspacePanel';
import { ResourceIcon, resourceKind, type ResourceKind } from './ResourceIcon';
import { LibraryNav } from './LibraryNav';
import { RichEditor } from './RichEditor';
import {
  createDocsWorkspace,
  type Snapshot,
  type DocumentRequest,
  type EditTarget,
  type Span,
  type Label,
} from './workspace';
import './docs.css';
import './collaboration.css';
import './teams.css';

import { ExcelImport } from './ExcelImport';
import type { SheetLink } from './sheetLinks';
import Dashboard from './Dashboard';
import BoardSetup, { type Launch } from './BoardSetup';
const SheetsEditor = lazy(() => import('./SheetsEditor'));
type Navigation = { request?: DocumentRequest; consumed?: (request: DocumentRequest) => void };
// Hold the outgoing content only while its transition runs. Reversing it
// cancels disposal without duplicating editor or conversation state.
function retainForExit(open: Accessor<boolean>, node: () => Element | undefined | null) {
  const [present, setPresent] = createSignal(false);
  createEffect(
    on(open, (value, previous) => {
      if (value) return void setPresent(true);
      if (!previous) return;
      let cancelled = false;
      const frame = requestAnimationFrame(async () => {
        await Promise.allSettled((node()?.getAnimations() ?? []).map((animation) => animation.finished));
        if (!cancelled) setPresent(false);
      });
      onCleanup(() => {
        cancelled = true;
        cancelAnimationFrame(frame);
      });
    }),
  );
  return present;
}

export default function DocsPage(props: { visible: boolean } & Navigation) {
  const env = useEnvContext();
  const i18n = useI18n();
  const access = () => env.resourceCacheAccess?.();
  // A revalidating connection may keep its own draft, never another principal's.
  const scope = createMemo<string | undefined>((previous) => {
    const auth = access();
    if (auth?.phase === 'ready') return auth.authenticatedScope;
    return auth?.phase === 'revalidating' ? previous : undefined;
  });
  return (
    <Show
      when={scope()}
      keyed
      fallback={
        <div class="docs-empty" role="status">
          <Show
            when={access()?.error || access()?.phase === 'denied' || access()?.phase === 'ready'}
            fallback={i18n.t('docs.offline')}
          >
            <span>{i18n.t('docs.failed')}</span>
            <Show when={access()?.retry}>
              {(retry) => <Button onClick={() => retry()()}>{i18n.t('docs.retry')}</Button>}
            </Show>
          </Show>
        </div>
      }
    >
      {(actor) => (
        <DocsLibrary
          scope={actor}
          request={props.request}
          consumed={props.consumed}
          visible={props.visible}
          ready={access()?.phase === 'ready'}
          write={!!env.env()?.permissions?.can_write}
          execute={!!env.env()?.permissions?.can_execute}
        />
      )}
    </Show>
  );
}

export function DocsLibrary(
  props: Navigation & {
    scope: string;
    visible: boolean;
    ready: boolean;
    write: boolean;
    execute: boolean;
  },
) {
  const i18n = useI18n();
  const t = (key: Label) =>
    isSheetLabel(key)
      ? sheets[i18n.locale()][key]
      : isTeamLabel(key)
        ? docsTeams[i18n.locale()][key]
        : i18n.t(`docs.${key}`);
  const w = createDocsWorkspace({
    scope: props.scope,
    ready: () => props.ready,
    visible: () => props.visible,
    writable: () => props.write,
  });
  const [surface, setSurface] = createSignal<TextSurface>();
  const bindSurface = (next?: TextSurface) => {
    w.bindPatch(next ? (before, after) => next.node.isConnected && next.patch(before, after) : () => false);
    setSurface(next);
  };
  const [importing, setImporting] = createSignal(false);
  const [launch, setup] = createSignal<Launch>();
  function created() {
    const place = launch()?.place;
    setup();
    setFilter(place?.id ?? 'all');
    if (kind() && resourceKind(w.head() ?? {}) !== kind()) setKind('');
    setQuery('');
    setDetail(true);
  }
  const [kind, setKind] = createSignal<ResourceKind | ''>('');
  const [filter, setFilter] = createSignal('all');
  function showLibrary(scope = 'all') {
    setFilter(scope);
    setKind('');
    setQuery('');
  }
  const [query, setQuery] = createSignal('');
  const [source, setSource] = createSignal(false);
  const [collapsed, setCollapsed] = createSignal(false);
  const [outline, setOutline] = createSignal(false);
  const [broken, setBroken] = createSignal(false);
  const [reveal, setReveal] = createSignal<{ id: string; term: string }>();
  const [links, setLinks] = createSignal<{ insert?: InsertLink }>();
  function sourceMention(event: KeyboardEvent | InputEvent) {
    if (!text || !w.editable() || !mentionKey(event) || w.composing()) return;
    const node = text,
      at = node.selectionStart,
      before = node.value;
    if (at !== node.selectionEnd || !mentionBoundary(before.slice(0, at)) || !canMention(before, at)) return;
    event.preventDefault();
    setLinks({
      insert: (label, id) => {
        if (!w.editable() || !node.isConnected || node.value !== before) return;
        node.setRangeText(label && id ? referenceMarkdown(label, id) : '@', at, at, 'end');
        w.update({ markdown: node.value });
        node.focus();
      },
    });
  }
  async function connections() {
    const epoch = w.epoch();
    if ((await w.flush()) && epoch === w.epoch() && !w.remote()) setLinks({});
  }
  const [linked, setLinked] = createSignal<{ target: SheetLink; epoch: number }>();
  function follow(id: string, target?: SheetLink) {
    if (!w.library().some((r) => r.id === id && !r.archived)) {
      setBroken(true);
      void w.refresh();
      return;
    }
    showLibrary();
    choose(id, target);
  }
  let commands: RichCommand | undefined;
  let jumpHeading: ((node: HTMLElement) => void) | undefined;
  const [revisions, setRevisions] = createSignal<{ target: string }>();
  const [jump, setJump] = createSignal<Notice>();
  const [detail, setDetail] = createSignal(false);
  const [panel, setPanel] = createSignal<Panel>();
  const [reviewID, setReviewID] = createSignal<string>();
  const [writing, setWriting] = createSignal<WritingSession & { action?: WritingAction }>();
  const [writingDraft, setWritingDraft] = createSignal('');
  const [expanded, setExpanded] = createSignal(false);
  let askButton: HTMLButtonElement | undefined;
  let commentsButton: HTMLButtonElement | undefined;
  let opening = 0;
  const discussion = createDiscussions(
    w,
    () => props.ready && props.visible,
    () => props.ready && props.write && !w.suggesting(),
    surface,
    () => {
      opening++;
      setExpanded(false);
      setDetail(true);
    },
  );
  const sidebar = () => !!writing() && expanded();
  // The attachment can change or be removed while Redi stays open. Only
  // a different selection made after closing should start another chat.
  let lastSelection: (Span & { revision?: number }) | undefined;
  createEffect(
    on(expanded, (open, wasOpen) => {
      if (open || !wasOpen || !writing()) return;
      const selection = surface()?.view?.state.selection;
      const start = source() ? text?.selectionStart : selection?.from;
      const end = source() ? text?.selectionEnd : selection?.to;
      lastSelection = start != null && end != null ? { start, end, revision: w.head()?.revision } : undefined;
    }),
  );
  const hideSidebar = () => {
    opening++;
    setExpanded(false);
    queueMicrotask(() => askButton?.focus());
  };
  function resetWriting() {
    opening++;
    setExpanded(false);
    setWriting(undefined);
    setWritingDraft('');
  }
  const [bound, setBound] = createSignal(false);
  const canAsk = () =>
    !w.head()?.spreadsheet &&
    !w.head()?.dashboard &&
    !w.suggesting() &&
    props.execute &&
    w.editable() &&
    (source() || bound()) &&
    !w.composing();
  const key = 'redeven.docs.current:' + props.scope;
  let container!: HTMLElement, main!: HTMLElement;
  const [compact, setCompact] = createSignal(false);
  const [width, setWidth] = createSignal(Infinity);
  const rightOpen = () => sidebar() || discussion.open();
  const libraryOpen = () => (width() <= 660 ? !detail() : !collapsed() && !(rightOpen() && width() <= 1080));
  const covered = () => (width() <= 660 && libraryOpen()) || (width() <= 800 && rightOpen());
  let rail!: HTMLDivElement;
  let region: HTMLDivElement | undefined;
  const showDiscussion = retainForExit(discussion.open, () => rail);
  const showOutline = retainForExit(outline, () => region?.querySelector('.docs-outline'));
  onMount(() => {
    const measure = () => {
      setWidth(container.clientWidth);
      setCompact(main.clientWidth < 470);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    observer.observe(container);
    measure();
    onCleanup(() => observer.disconnect());
  });
  let capture: ((whole?: boolean, range?: Span) => EditTarget) | undefined;
  let text: HTMLTextAreaElement | undefined, title: HTMLInputElement | undefined;
  let newTitle = false;
  const destination = () => w.destination(filter());
  const canCreate = () => !w.suggesting() && (!destination() || ['owner', 'editor'].includes(destination()!.role));
  function placeName(key: string) {
    const dest = w.destination(key);
    return dest
      ? [dest.space.name, dest.folder?.name].filter(Boolean).join(' / ')
      : w.folders().find((f) => f.id === key)?.name;
  }
  function createDashboard() {
    const name = placeName(filter());
    setup({ place: name ? { id: filter(), name, team: !!destination() } : undefined });
  }
  function creationMenu(target?: string) {
    const key = () => target ?? filter();
    const items = [
      ['document', 'create'],
      ['workbook', 'sheetNew'],
      ['dashboard', 'sheetNewBoard'],
    ] as const;
    return (
      <WorkspacePanel
        label={target ? t('sheetCreateItem') + ' · ' + placeName(target) : t('sheetCreateItem')}
        end
        class={target ? 'docs-icon docs-create-here' : 'docs-icon docs-create'}
        trigger={<Plus />}
      >
        {(close) => (
          <>
            <Show when={placeName(key())}>
              {(place) => (
                <div class="docs-menu-caption" title={place()}>
                  {w.destination(key()) ? t('spaces') : t('folders')} · {place()}
                </div>
              )}
            </Show>
            <For each={items}>
              {([type, label]) => (
                <button
                  type="button"
                  disabled={w.busy() || !props.ready || w.suggesting() || (!target && !canCreate())}
                  onClick={() => {
                    close();
                    if (target) setFilter(target);
                    if (type === 'dashboard') createDashboard();
                    else void create(type === 'workbook');
                  }}
                >
                  <ResourceIcon kind={type} size={21} />
                  {t(label)}
                </button>
              )}
            </For>
            <Show when={!target}>
              <hr />
              <button
                type="button"
                disabled={w.busy() || !props.ready || w.suggesting()}
                onClick={() => {
                  close();
                  setImporting(true);
                }}
              >
                <FileSpreadsheet />
                {t('sheetExcelImport')}
              </button>
            </Show>
          </>
        )}
      </WorkspacePanel>
    );
  }
  const folder = () => w.folders().find((f) => f.id === filter())?.id;
  createEffect(() => {
    if (
      w.loaded() &&
      !['all', 'recent', 'favorites', 'shared', 'archived'].includes(filter()) &&
      !folder() &&
      (!destination() || !['owner', 'editor'].includes(destination()!.role))
    )
      setFilter('all');
  });
  createEffect(
    on(
      createMemo(() => props.visible && props.ready && props.write && !w.head()?.archived && w.head()?.id),
      (id) => {
        if (id) void w.organize(id, { visit: true });
      },
    ),
  );
  const close = () => {
    setPanel(undefined);
    setReviewID(undefined);
    w.reviewing(false);
  };
  createEffect(
    on(w.loaded, (loaded) => {
      if (!loaded || w.head() || w.busy() || props.request?.scope === props.scope) return;
      const last = readRendererScopedUIStorageItem(key);
      const first =
        w.library().find((row) => row.id === last && !row.archived) ??
        w
          .library()
          .filter((row) => !row.archived)
          .sort((a, b) => (b.visited ?? 0) - (a.visited ?? 0))[0];
      if (first)
        void w.open(first.id).then((ok) => {
          if (ok && first.dashboard && w.head()?.id === first.id) setDetail(true);
        });
    }),
  );
  createEffect(
    on(w.epoch, () => {
      setLinks();
      setRevisions();
      setJump();
      setBroken(false);
      setReveal();
      if (panel() === 'compare') {
        setDetail(true);
        showLibrary();
      }
      close();
      const doc = w.head();
      if (!doc || writing()?.base.id !== doc.id || writing()?.base.grant !== doc.grant) resetWriting();
      if (!doc) {
        setDetail(false);
        setCollapsed(false);
        return;
      }
      writeRendererScopedUIStorageItem(key, doc.id);
      if (newTitle) {
        newTitle = false;
        queueMicrotask(() => title?.focus());
      }
    }),
  );
  createEffect(
    on(
      () => props.ready,
      (ready) => {
        if (!ready) close();
      },
    ),
  );
  createEffect(() => {
    const req = props.request;
    if (!req || !props.visible || !props.ready || !w.loaded() || w.busy() || w.composing() || panel()) return;
    untrack(() => {
      props.consumed?.(req);
      if (req.scope !== props.scope) return;
      if ('library' in req) {
        w.cancelOpen();
        showLibrary();
        setKind(req.library);
        setCollapsed(false);
        setDetail(false);
        return;
      }
      void w.open(req.id).then((ok) => {
        if (!ok || w.head()?.id !== req.id || props.request || !props.visible) return;
        setDetail(true);
        showLibrary(w.head()?.archived ? 'archived' : 'all');
        if (req.proposalID) void show('review', req.proposalID);
      });
    });
  });
  createEffect(() => {
    if (!props.execute || !props.write || !props.ready || !w.head()?.editable || w.remote()?.editable === false)
      resetWriting();
  });
  function captureTarget(whole: boolean, range?: Span): EditTarget | undefined {
    if (!source()) return capture?.(whole, range);
    if (!text) return;
    const before = text.value,
      from = whole ? 0 : (range?.start ?? text.selectionStart),
      to = whole ? 0 : (range?.end ?? text.selectionEnd);
    return {
      range: from !== to ? { start: from, end: to } : undefined,
      selection: from !== to ? before.slice(from, to) : undefined,
      replace(value) {
        if (before !== w.draft().markdown || !w.editable()) return false;
        w.update({ markdown: from === to ? value : before.slice(0, from) + value + before.slice(to) });
        return true;
      },
    };
  }
  async function startWriting(kind: 'header' | 'selection' | 'new', action?: WritingAction) {
    if (!canAsk() || w.remote()) return;
    discussion.close();
    if (kind === 'header' && sidebar()) {
      hideSidebar();
      return;
    }
    const target = captureTarget(kind === 'new');
    if (!target || (kind === 'selection' && !target.selection)) return;
    if (
      kind === 'header' &&
      writing() &&
      (!target.selection ||
        (lastSelection &&
          lastSelection.revision === w.head()?.revision &&
          lastSelection.start === target.range?.start &&
          lastSelection.end === target.range?.end))
    ) {
      setExpanded(true);
      return;
    }
    const token = ++opening,
      epoch = w.epoch(),
      original = w.draft();
    if (
      !(await w.flush()) ||
      token !== opening ||
      epoch !== w.epoch() ||
      w.remote() ||
      !canAsk() ||
      original !== w.draft() ||
      !props.visible
    )
      return;
    if (kind !== 'selection' || action || !sidebar()) setWritingDraft('');
    setWriting({
      base: w.head()!,
      target,
      action,
      resume: kind === 'header' && !target.selection,
      editor: source() ? 'source' : 'rich',
      capture: captureTarget,
    });
    setExpanded(true);
    setDetail(true);
  }
  async function show(mode: Panel, proposalID?: string) {
    const id = w.head()?.id;
    const before = w.epoch();
    if (mode !== 'compare' && (!(await w.flush()) || id !== w.head()?.id || before !== w.epoch() || w.remote())) return;
    w.reviewing(mode === 'history' || mode === 'review');
    setReviewID(proposalID);
    setPanel(mode);
  }
  async function create(spreadsheet = false) {
    newTitle = true;
    const workbook = spreadsheet
      ? { version: 1 as const, sheets: [{ id: createClientId(), name: t('sheetTab') + '1', cells: {} }] }
      : undefined;
    const team = destination() ? filter() : undefined;
    const group = folder();
    const ok = team ? await w.createInSpace(team, workbook) : await w.create(false, undefined, group, workbook);
    newTitle = false;
    if (ok) {
      setQuery('');
      setFilter(team ?? group ?? 'all');
      if (kind() && kind() !== (spreadsheet ? 'workbook' : 'document')) setKind('');
      setDetail(true);
    }
  }
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([w.draft().markdown], { type: 'text/markdown;charset=utf-8' }));
    link.download = (w.draft().title || t('blank')) + '.md';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function retry() {
    w.setFailure(undefined);
    await w.refresh();
    if (w.dirty() && !w.failure()) void w.save();
  }
  const status = (): Label =>
    w.remote()
      ? 'conflict'
      : w.failure() && w.dirty()
        ? 'failed'
        : w.suggesting()
          ? 'suggestMode'
          : w.offline() || !props.ready
            ? 'offline'
            : w.saving()
              ? 'saving'
              : w.dirty()
                ? 'pending'
                : w.head()?.archived
                  ? 'archived'
                  : w.editable()
                    ? 'saved'
                    : w.head()?.role === 'commenter'
                      ? 'commenter'
                      : 'viewer';
  const statusLabel = () =>
    t(status() === 'failed' ? 'sheetSaveProblem' : status() === 'conflict' ? 'sheetSaveConflict' : status());
  const statusIcon = () =>
    (
      ({
        saved: Check,
        offline: CloudOff,
        saving: LoaderCircle,
        pending: Clock3,
        viewer: Eye,
        commenter: MessageSquare,
        archived: Archive,
        conflict: CircleAlert,
        failed: CircleAlert,
        suggestMode: PenLine,
      }) as Partial<Record<Label, typeof Check>>
    )[status()];
  // A restored document starts in the library on narrow screens. Once the
  // user enters the editor, keep it visible across a window resize.
  // Dialog dismissal restores focus to its trigger, including after a
  // backlink click. Focus alone must not cancel the resulting navigation.
  const enterDetail = () => {
    if (w.head()) setDetail(true);
  };
  const toggleLibrary = () => {
    if ((sidebar() || discussion.open()) && container.clientWidth <= 1080) {
      discussion.close();
      setExpanded(false);
      setCollapsed(false);
      setDetail(false);
      return;
    }
    setDetail(false);
    setCollapsed(container.clientWidth > 660 && !collapsed());
  };
  async function reviewChanges() {
    const id = w.head()?.id;
    if (!id || w.suggesting() || !(await w.flush()) || w.head()?.id !== id) return;
    setRevisions({ target: '' });
  }
  async function startSuggestion() {
    if (await w.startSuggestion()) {
      discussion.close();
      resetWriting();
      setRevisions();
      setDetail(true);
      queueMicrotask(() => surface()?.node.focus());
    }
  }
  async function visitNotice(n: Notice) {
    if (
      w.suggesting() ||
      !(await w.flush()) ||
      (w.head()?.id !== n.doc && !(await w.open(n.doc))) ||
      w.head()?.id !== n.doc
    )
      return false;
    showLibrary();
    setDetail(true);
    setExpanded(false);
    discussion.close();
    if (reviewNotice(n)) setRevisions({ target: n.target });
    else setJump(n);
    return true;
  }
  createEffect(() => {
    const n = jump(),
      s = surface();
    if (!n || n.doc !== w.head()?.id || (!w.head()?.spreadsheet && !s?.node.isConnected)) return;
    if (n.kind === 'bodyMention') {
      if (!s?.node.isConnected) return;
      const marker = '#member/' + n.target;
      const start = w.draft().markdown.indexOf(marker);
      if (start >= 0) {
        const from = w.draft().markdown.lastIndexOf('[', start);
        if (from >= 0) {
          const span = { start: from + 1, end: start - 2 };
          requestAnimationFrame(() => {
            if (surface() === s && n.doc === w.head()?.id) s.reveal(span);
          });
        }
      }
      setJump();
      return;
    }
    const item = discussion.threads().find((r) => r.id === n.target);
    if (item && discussion.anchored()) {
      setJump();
      discussion.select(item);
    }
  });
  function choose(id: string, target?: SheetLink) {
    const term = query().trim();
    const showHit = () => {
      setDetail(true);
      if (target && w.head()?.id === target.id && w.head()?.spreadsheet) setLinked({ target, epoch: w.epoch() });
      if (!term || query().trim() !== term || w.head()?.id !== id) return;
      if (!source()) {
        setReveal({ id, term });
        return;
      }
      if (!text) return;
      const match = literalPattern(term).exec(text.value);
      if (match) {
        text.focus();
        text.setSelectionRange(match.index, match.index + match[0].length);
      }
    };
    if (id === w.head()?.id) {
      w.cancelOpen();
      if (!w.head()?.archived) void w.organize(id, { visit: true });
      showHit();
      return;
    }
    void w.open(id).then((ok) => {
      if (ok) showHit();
    });
  }
  const resourceHeader = (doc: Accessor<Snapshot>, tools?: JSX.Element) => (
    <>
      <header data-dashboard={!!doc().dashboard} data-workbook={!!doc().spreadsheet || !!doc().dashboard}>
        <button
          class="docs-icon"
          type="button"
          aria-label={t('access')}
          title={t('access')}
          aria-expanded={libraryOpen()}
          onClick={toggleLibrary}
        >
          <span class="docs-panel-control">{libraryOpen() ? <PanelLeftClose /> : <PanelLeft />}</span>
          <ArrowLeft class="docs-return" />
        </button>
        <ResourceIcon kind={resourceKind(doc())} size={22} />
        <span
          class="docs-name"
          data-title={w.draft().title || t(doc().dashboard ? 'sheetBoard' : doc().spreadsheet ? 'sheetBlank' : 'blank')}
        >
          <input
            ref={title}
            title={w.draft().title}
            class={doc().spreadsheet || doc().dashboard ? 'docs-book-title' : 'docs-title'}
            aria-label={t(doc().dashboard ? 'sheetBoard' : doc().spreadsheet ? 'sheetBook' : 'title')}
            placeholder={t(doc().dashboard ? 'sheetBoard' : doc().spreadsheet ? 'sheetBlank' : 'blank')}
            maxLength={240}
            readOnly={!w.editable()}
            value={w.draft().title}
            onCompositionStart={() => w.compose(true)}
            onCompositionEnd={() => w.compose(false)}
            onInput={(e) => w.update({ title: e.currentTarget.value })}
            onKeyDown={(e) => {
              if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
              e.preventDefault();
              e.stopPropagation();
              const next = container.querySelector<HTMLElement>('.sheets-grid, .docs-body .ProseMirror, .docs-source');
              if (doc().dashboard || e.key === 'Escape' || !next) e.currentTarget.blur();
              else next.focus({ preventScroll: true });
            }}
          />
        </span>
        <span class="docs-status" data-state={status()} role="status" aria-atomic="true" title={statusLabel()}>
          <Dynamic component={statusIcon()} size={14} aria-hidden="true" />
          <span>{statusLabel()}</span>
        </span>
        <span class="docs-space" />
        <Show when={!doc().spreadsheet && !doc().dashboard && source()}>
          <button
            type="button"
            class="docs-icon docs-exit-source"
            disabled={w.composing()}
            aria-label={t('rich')}
            title={t('rich')}
            onClick={() => {
              resetWriting();
              setSource(false);
            }}
          >
            <PenLine />
            <span>{t('rich')}</span>
          </button>
        </Show>
        <Show when={!doc().spreadsheet && !doc().dashboard && !compact()}>
          <button
            type="button"
            class="docs-icon"
            aria-pressed={outline()}
            aria-label={t('outline')}
            title={t('outline')}
            onClick={() => setOutline(!outline())}
          >
            <ListTree />
          </button>
        </Show>
        <Show when={!doc().archived}>
          <People w={w} t={t} write={props.write && props.ready} />
          <Show when={!doc().spreadsheet && !doc().dashboard && !compact()}>
            <button
              type="button"
              class="docs-icon docs-badge-button"
              title={t('revisions')}
              aria-label={t('revisions')}
              disabled={w.suggesting() || w.busy() || !!w.remote()}
              onClick={() => void reviewChanges()}
            >
              <GitPullRequest />
              <Show when={w.entry()?.pending}>
                <small>{w.entry()?.pending}</small>
              </Show>
            </button>
          </Show>
          <Show when={!doc().dashboard}>
            <button
              ref={commentsButton}
              class="docs-icon docs-open-comments docs-badge-button"
              type="button"
              disabled={w.suggesting()}
              aria-label={t('comments')}
              title={t('comments')}
              aria-pressed={discussion.open()}
              onClick={() => (discussion.open() ? discussion.close() : discussion.show())}
            >
              <MessageSquare />
              <Show when={discussion.active().length}>
                <small>{discussion.active().length}</small>
              </Show>
            </button>
          </Show>
        </Show>
        <Show when={!doc().spreadsheet && !doc().dashboard}>
          <Show when={props.execute && doc().editable && props.write && !w.suggesting()}>
            <button
              ref={askButton}
              class="docs-ask"
              aria-expanded={sidebar()}
              type="button"
              disabled={!canAsk() || !!w.remote()}
              onMouseDown={(e) => e.preventDefault()}
              aria-label={t('redi')}
              title={t('redi')}
              onClick={() => void startWriting('header')}
            >
              <RediIcon size={20} />
              <span>{t('redi')}</span>
            </button>
          </Show>
        </Show>
        <Show when={doc().spreadsheet}>{tools}</Show>
        <Show when={props.write && doc().owner && !w.suggesting()}>
          <Show
            when={!doc().archived}
            fallback={
              <button
                type="button"
                class="docs-icon"
                aria-label={t('restore')}
                title={t('restore')}
                onClick={() =>
                  void w.mutate({ archived: false }).then((ok) => {
                    if (ok) showLibrary();
                  })
                }
              >
                <RotateCcw />
              </button>
            }
          >
            <button
              type="button"
              class="docs-icon"
              aria-label={t('share')}
              title={t('share')}
              onClick={() => void show('share')}
            >
              <Share2 />
            </button>
          </Show>
        </Show>
        <Show when={!doc().dashboard}>
          <WorkspacePanel
            label={t('sheetFileActions')}
            end
            class="docs-icon docs-more docs-badge-button"
            trigger={
              <>
                <Ellipsis />
                <Show when={compact() && !doc().spreadsheet && w.entry()?.pending}>
                  <small>{w.entry()?.pending}</small>
                </Show>
              </>
            }
          >
            {(close) => (
              <>
                <Show when={!doc().spreadsheet}>
                  <Show when={compact()}>
                    <button
                      type="button"
                      aria-pressed={outline()}
                      onClick={() => {
                        close();
                        setOutline(!outline());
                      }}
                    >
                      <ListTree />
                      {t('outline')}
                    </button>
                    <Show when={!doc().archived}>
                      <button
                        type="button"
                        disabled={w.suggesting() || w.busy() || !!w.remote()}
                        onClick={() => {
                          close();
                          void reviewChanges();
                        }}
                      >
                        <GitPullRequest />
                        {t('revisions')}
                        <Show when={w.entry()?.pending}>
                          <small>{w.entry()?.pending}</small>
                        </Show>
                      </button>
                    </Show>
                    <hr />
                  </Show>
                  <Show when={!source()}>
                    <button
                      type="button"
                      disabled={w.composing()}
                      onClick={() => {
                        close();
                        resetWriting();
                        setSource(true);
                      }}
                    >
                      <CodeXml />
                      {t('source')}
                    </button>
                  </Show>
                  <Show when={!doc().archived}>
                    <button
                      type="button"
                      disabled={w.busy() || w.composing() || !!w.remote()}
                      onClick={() => {
                        close();
                        void connections();
                      }}
                    >
                      <Network />
                      {t('links')}
                    </button>
                  </Show>
                </Show>
                <button
                  type="button"
                  disabled={w.suggesting()}
                  onClick={() => {
                    close();
                    void show('history');
                  }}
                >
                  <History />
                  {t('history')}
                </button>
                <Show when={!doc().spreadsheet}>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      download();
                    }}
                  >
                    <Download />
                    {t('export')}
                  </button>
                </Show>
                <Show when={props.write && doc().owner && !w.suggesting() && !doc().archived}>
                  <hr />
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      void show('archive');
                    }}
                  >
                    <Archive />
                    {t('archive')}
                  </button>
                </Show>
              </>
            )}
          </WorkspacePanel>
        </Show>
        <Show when={doc().dashboard}>{tools}</Show>
      </header>
      <Show when={w.suggesting()}>
        <SuggestionBar w={w} t={t} />
      </Show>
      <Show when={broken()}>
        <div class="docs-warning" role="status">
          <span>{t('brokenLink')}</span>
          <Button size="sm" variant="ghost" onClick={() => setBroken(false)}>
            {i18n.t('common.actions.close')}
          </Button>
        </div>
      </Show>
      <Show when={w.remote() || w.failure()}>
        <div class="docs-warning" role="alert">
          <span>{t(w.remote() ? 'conflict' : w.failure()!)}</span>
          <Show when={w.rejectedBoard()}>
            <Button size="sm" variant="ghost" onClick={() => void show('compare')}>
              {t('compare')}
            </Button>
          </Show>
          <Button size="sm" variant="outline" onClick={() => (w.remote() ? void show('compare') : retry())}>
            {t(w.remote() ? 'compare' : 'retry')}
          </Button>
        </div>
      </Show>
      <Show when={!w.remote() && !w.failure() && !w.suggesting() && w.proposalID()}>
        {(id) => (
          <div class="docs-suggestion" role="status">
            <RediIcon size={16} />
            <span>{t('review')}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={w.busy() || w.composing() || !props.ready}
              onClick={() => void show('review', id())}
            >
              {t('compare')}
            </Button>
          </div>
        )}
      </Show>
    </>
  );
  return (
    <section
      ref={container}
      class="docs-page"
      aria-label={t('title')}
      data-detail={detail()}
      data-library={libraryOpen()}
      data-writing={rightOpen()}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          void w.save();
        }
      }}
    >
      <aside aria-label={t('access')} inert={!libraryOpen()}>
        <header>
          <BookOpen size={18} />
          <strong>{t('title')}</strong>
          <span class="docs-space" />
          <Inbox w={w} t={t} write={props.ready && props.write} open={visitNotice} />
          <JoinPanel
            w={w}
            t={t}
            ready={props.ready}
            joined={() => {
              setDetail(true);
              showLibrary();
            }}
          />
          <Show when={props.write}>{creationMenu()}</Show>
        </header>
        <LibraryNav
          w={w}
          t={t}
          write={props.write && props.ready}
          filter={filter()}
          query={query()}
          setQuery={setQuery}
          kind={kind()}
          setKind={setKind}
          creationMenu={creationMenu}
          select={setFilter}
          choose={choose}
        />
        <Show when={w.failure() && !w.remote()}>
          <button type="button" class="docs-retry" onClick={retry}>
            {t(w.failure()!)} · {t('retry')}
          </button>
        </Show>
        <Show when={w.remote()}>
          <Button size="sm" class="docs-sidebar-compare" onClick={() => void show('compare')}>
            {t('compare')}
          </Button>
        </Show>
      </aside>
      <Show when={importing()}>
        <ExcelImport
          w={w}
          t={t}
          close={() => setImporting(false)}
          created={() => {
            setImporting(false);
            setQuery('');
            setFilter('all');
            setKind('workbook');
            setDetail(true);
          }}
        />
      </Show>
      <Show when={launch()} keyed>
        {(args) => (
          <BoardSetup
            w={w}
            t={t}
            execute={props.execute && props.ready && props.write}
            launch={args}
            newBook={() => {
              setup();
              void create(true);
            }}
            importBook={() => {
              setup();
              setImporting(true);
            }}
            created={created}
            close={() => setup()}
          />
        )}
      </Show>

      <main
        ref={main}
        inert={covered()}
        data-grid={!!w.head()?.spreadsheet || !!w.head()?.dashboard}
        onPointerDown={() => {
          w.cancelOpen();
          enterDetail();
        }}
        onInput={w.cancelOpen}
        onFocusIn={enterDetail}
        onKeyDown={w.cancelOpen}
      >
        <Show
          when={w.head()}
          fallback={
            <div class="docs-empty">
              <Show
                when={kind() !== 'dashboard'}
                fallback={
                  <>
                    <ResourceIcon kind="dashboard" size={42} />
                    <h2>{t(w.failure() ?? 'sheetBoards')}</h2>
                    <Show when={props.write}>
                      <Button disabled={!props.ready || w.busy() || !canCreate()} onClick={createDashboard}>
                        <Plus size={16} />
                        {t('sheetNewBoard')}
                      </Button>
                    </Show>
                  </>
                }
              >
                <FilePlus2 size={38} />
                <h2>{t(w.failure() ?? (w.loaded() ? 'empty' : 'title'))}</h2>
                <Show when={props.write}>
                  <Button disabled={!props.ready || w.busy() || !canCreate()} onClick={() => void create()}>
                    {t('create')}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!props.ready || w.busy() || !canCreate()}
                    onClick={() => void create(true)}
                  >
                    <Table2 size={16} />
                    {t('sheetNew')}
                  </Button>
                </Show>
              </Show>
            </div>
          }
        >
          {(doc) => (
            <>
              <Show when={!doc().dashboard && !doc().spreadsheet}>{resourceHeader(doc)}</Show>
              <Show
                when={!doc().spreadsheet && !doc().dashboard}
                fallback={
                  <Show when={w.epoch()} keyed>
                    {(_epoch) => (
                      <Show
                        when={doc().dashboard}
                        fallback={
                          <SheetsEditor
                            header={(tools) => resourceHeader(doc, tools)}
                            createBoard={setup}
                            linked={linked()?.epoch === _epoch ? linked()?.target : undefined}
                            discussion={discussion}
                            visible={props.ready && props.visible && props.write}
                            w={w}
                            t={t}
                            execute={props.execute && props.ready && props.write}
                            importExcel={() => setImporting(true)}
                          />
                        }
                      >
                        <Dashboard
                          header={(tools) => resourceHeader(doc, tools)}
                          history={() => void show('history')}
                          archive={
                            props.write && doc().owner && !doc().archived ? () => void show('archive') : undefined
                          }
                          w={w}
                          t={t}
                          follow={follow}
                          created={created}
                          execute={props.execute && props.ready && props.write}
                        />
                      </Show>
                    )}
                  </Show>
                }
              >
                <Show
                  when={props.visible && props.ready && !panel() && !w.remote() && !w.composing() && surface()}
                  keyed
                >
                  {(s) => (
                    <EditorMenu
                      surface={s}
                      t={t}
                      editable={w.editable()}
                      markdown={w.draft().markdown}
                      redi={canAsk() ? (whole) => void startWriting(whole ? 'new' : 'selection') : undefined}
                      comment={discussion.canPost() ? () => void discussion.start() : undefined}
                    />
                  )}
                </Show>
                <SelectionTools
                  t={t}
                  surface={surface()}
                  editable={w.editable()}
                  enabled={props.visible && !w.composing() && !w.remote() && !panel() && !covered()}
                  redi={canAsk()}
                  comment={discussion.canPost() ? () => void discussion.start() : undefined}
                  open={(key) => void startWriting('selection', key)}
                />
                <Show when={props.visible && w.editable() && !panel() && !w.composing()}>
                  <CommandMenu t={t} rich={() => commands?.()} source={(markdown) => w.update({ markdown })} />
                </Show>
                <div ref={region} class="docs-editor-region" data-outline={outline()}>
                  <Show when={showOutline()}>
                    <Outline
                      t={t}
                      expanded={outline()}
                      source={source()}
                      markdown={w.draft().markdown}
                      bound={bound()}
                      jump={(node) => jumpHeading?.(node)}
                      close={() => setOutline(false)}
                    />
                  </Show>
                  <div class="docs-scroll">
                    <div
                      class="docs-sheet"
                      onCompositionStart={() => w.compose(true)}
                      onCompositionEnd={() => w.compose(false)}
                    >
                      <Show when={w.epoch()} keyed>
                        {(_epoch) => (
                          <Show
                            when={!source()}
                            fallback={
                              <textarea
                                ref={(node) => {
                                  text = node;
                                  bindSurface(sourceSurface(node));
                                }}
                                aria-label={t('source')}
                                value={w.draft().markdown}
                                class="docs-source"
                                onKeyDown={sourceMention}
                                onBeforeInput={(e) => sourceMention(e as InputEvent)}
                                placeholder={w.editable() ? t('write') : undefined}
                                readOnly={!w.editable()}
                                spellcheck={false}
                                onInput={(e) => w.update({ markdown: e.currentTarget.value })}
                              />
                            }
                          >
                            <RichEditor
                              workspace={w}
                              visible={props.visible && props.ready}
                              initial={untrack(w.draft).markdown}
                              markdown={() => w.draft().markdown}
                              surface={bindSurface}
                              query={query().trim()}
                              reveal={
                                reveal()?.id === doc().id && reveal()?.term === query().trim() ? reveal() : undefined
                              }
                              open={follow}
                              mention={(insert) => setLinks({ insert })}
                              editable={w.editable()}
                              label={t}
                              redi={canAsk() ? () => void startWriting('selection') : undefined}
                              comment={discussion.canPost() ? () => void discussion.start() : undefined}
                              change={(markdown, heading) => w.update({ markdown }, false, heading)}
                              failure={w.setFailure}
                              fallback={() => {
                                setSource(true);
                                w.setFailure('failed');
                              }}
                              bind={(value, run, jump) => {
                                jumpHeading = jump;
                                commands = run;
                                capture = value;
                                setBound(!!value);
                              }}
                            />
                          </Show>
                        )}
                      </Show>
                      <CollaborationLayer
                        w={w}
                        t={t}
                        surface={surface()}
                        state={discussion}
                        visible={props.visible && props.ready && !w.suggesting()}
                        write={props.write}
                      />
                    </div>
                  </div>
                </div>
              </Show>
            </>
          )}
        </Show>
      </main>
      <div
        ref={rail}
        class="docs-rail"
        inert={!rightOpen()}
        onPointerDown={w.cancelOpen}
        onKeyDown={w.cancelOpen}
        onInput={w.cancelOpen}
      >
        <Show when={showDiscussion() && !sidebar() && w.head() && !w.head()?.archived}>
          <Discussions
            w={w}
            t={t}
            state={discussion}
            dismiss={() => {
              discussion.close();
              queueMicrotask(() => commentsButton?.focus({ preventScroll: true }));
            }}
          />
        </Show>
        <Show when={writing()} keyed>
          {(session) => (
            <RediSidebar
              session={session}
              surface={surface()}
              draft={writingDraft()}
              setDraft={setWritingDraft}
              w={w}
              t={t}
              open={props.visible && expanded()}
              suspended={showDiscussion() && !sidebar()}
              close={hideSidebar}
              restart={() => void startWriting('new')}
            />
          )}
        </Show>
      </div>
      <Show when={revisions()} keyed>
        {(v) => (
          <Revisions
            w={w}
            t={t}
            target={v.target}
            close={() => setRevisions()}
            start={() => void startSuggestion()}
            write={props.ready && props.write}
          />
        )}
      </Show>
      <Show when={links()} keyed>
        {(value) => <LinkDialog t={t} w={w} insert={value.insert} close={() => setLinks()} choose={follow} />}
      </Show>
      <Show when={panel()} keyed>
        {(mode) => (
          <DocumentDialogs mode={mode} w={w} reviewID={reviewID()} t={t} editable={w.editable()} close={close} />
        )}
      </Show>
    </section>
  );
}
