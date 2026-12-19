import { createEffect, createMemo, createSignal, createUniqueId, onCleanup, Show, untrack, type JSX } from 'solid-js';
import { createRetainedContent, useResizeObserver } from '@floegence/floe-webapp-core';
import { ResizeHandle } from '@floegence/floe-webapp-core/layout';
import { Dialog, DialogPlacementProvider } from '@floegence/floe-webapp-core/ui';
import { PanelLeft } from 'lucide-solid';
import { useI18n } from '../i18n';
import { Tooltip } from '../primitives/Tooltip';
import { readUIStorageJSON, removeUIStorageItem, writeUIStorageJSON } from '../services/uiStorage';
import '../widgets/adaptive-sidebar.css';

const widthKey = 'redeven.projects.sidebar-width.v1';
const minWidth = 240;
const maxWidth = 480;
const minContent = 480;
type Selection = 'role' | 'thread';

export function createProjectSidebar(focusContent: () => void) {
  const i18n = useI18n();
  const id = createUniqueId();
  const [root, setRoot] = createSignal<HTMLDivElement>();
  const size = useResizeObserver(root, {preserveWhenHidden: true});
  const [paneWidth, setPaneWidth] = createSignal(0);
  createEffect(() => {
    const container = root();
    const measured = size()?.width ?? container?.clientWidth ?? 0;
    const current = untrack(paneWidth);
    if (!container || measured <= 0 || current === measured) return;
    if (!current) {
      setPaneWidth(measured);
      return;
    }
    const frame = requestAnimationFrame(() => setPaneWidth(measured));
    onCleanup(() => cancelAnimationFrame(frame));
  });
  const compact = () => paneWidth() <= minWidth + minContent;
  const limit = () => Math.max(minWidth, Math.min(maxWidth, Math.floor(paneWidth() - minContent)));
  const saved = readUIStorageJSON<number | null>(widthKey, null);
  const [preferred, setPreferred] = createSignal(saved !== null && Number.isFinite(saved) && saved >= minWidth && saved <= maxWidth ? saved : undefined);
  const width = () => Math.min(limit(), preferred() ?? Math.round(Math.max(280, Math.min(320, paneWidth() * .23))));
  // Only an explicit reopen should slide in. Leave the initial dock in place.
  const [collapsed, setCollapsed] = createSignal<boolean>();
  const [open, setOpen] = createSignal(false);
  const [present, setPresent] = createSignal(false);
  const hidden = () => compact() || !!collapsed();
  const [selected, setSelected] = createSignal<{button: HTMLButtonElement; kind: Selection}>();
  const [visibleRow, setVisibleRow] = createSignal<Selection>();
  const treeHead = createMemo(() => hidden() ? undefined : selected()?.button.closest('.pr-tree')?.querySelector<HTMLElement>('.pr-tree-head') ?? undefined);
  const headSize = useResizeObserver(treeHead);
  function row(kind: Selection, matches: () => boolean) {
    const active = createMemo(matches);
    return {
      get 'aria-current'() { return active() ? 'true' as const : undefined; },
      ref(button: HTMLButtonElement) {
        createEffect(() => {
          if (!active()) return;
          setSelected({button, kind});
          onCleanup(() => setSelected(value => value?.button === button ? undefined : value));
        });
      },
    };
  }
  createEffect(() => {
    const current = selected();
    const head = treeHead();
    const scroll = head?.closest('.pr-nav-scroll');
    if (!current || !head || !scroll) {
      setVisibleRow(undefined);
      return;
    }
    const inset = headSize()?.height || head.offsetHeight;
    const bounds = scroll.getBoundingClientRect();
    const box = current.button.getBoundingClientRect();
    setVisibleRow(box.height && box.top >= head.getBoundingClientRect().bottom && box.bottom <= bounds.bottom ? current.kind : undefined);
    const observer = new IntersectionObserver(entries => {
      const last = entries.at(-1);
      if (last && selected() === current) setVisibleRow(last.boundingClientRect.height && last.intersectionRatio >= .99 ? current.kind : undefined);
    }, {root:scroll, rootMargin:'-' + inset + 'px 0px 0px', threshold:.99});
    observer.observe(current.button);
    onCleanup(() => observer.disconnect());
  });
  let reveal: HTMLButtonElement | undefined;
  let collapse: HTMLButtonElement | undefined;
  let afterClose: (() => void) | undefined;

  function presenceChanged(visible: boolean) {
    const closing = present() && !visible;
    setPresent(visible);
    if (closing) {
      const selected = afterClose;
      afterClose = undefined;
      queueMicrotask(() => {
        if (selected) selected();
        else if (document.activeElement === document.body) reveal?.focus({preventScroll:true});
      });
    }
  }
  createEffect(() => {
    if (!compact()) {
      setOpen(false);
      presenceChanged(false);
    }
  });
  function select(focus: boolean | (() => void) = false) {
    const action = typeof focus === 'function' ? focus : focusContent;
    if (open()) {
      afterClose = action;
      setOpen(false);
    } else if (focus) queueMicrotask(action);
  }
  function resize(delta: number) {
    setPreferred(Math.max(minWidth, Math.min(limit(), width() + delta)));
  }
  function persist() {
    const value = preferred();
    if (value !== undefined) writeUIStorageJSON(widthKey, Math.round(value));
  }
  function reset() {
    setPreferred(undefined);
    removeUIStorageItem(widthKey);
  }
  function keydown(event: KeyboardEvent) {
    const step = event.key === 'ArrowLeft' ? -10 : event.key === 'ArrowRight' ? 10
      : event.key === 'Home' ? minWidth - width() : event.key === 'End' ? limit() - width() : undefined;
    if (step === undefined && event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    if (step === undefined) reset();
    else { resize(step); persist(); }
  }
  function Reveal(props: {label?: string; features?: boolean}) {
    const label = () => i18n.t(compact() && !props.features ? 'projects.chooseRoleWork' : 'projectDesk.show');
    return <Show when={hidden()}>
      <button ref={reveal} class="pr-icon pr-reveal" type="button" aria-label={label()} title={label()}
        aria-expanded={open()} aria-controls={compact() && !present() ? undefined : id} aria-haspopup={compact() ? 'dialog' : undefined}
        onClick={() => {
          if (compact()) setOpen(true);
          else { setCollapsed(false); queueMicrotask(() => collapse?.focus({preventScroll:true})); }
        }}>
        <PanelLeft size={17} /><Show when={props.label}><span>{props.label}</span></Show>
      </button>
    </Show>;
  }
  function Collapse() {
    return <Show when={!compact()}>
      <Tooltip content={i18n.t('projectDesk.focus')} placement="top" dismissOnTriggerClick>
        <button ref={collapse} type="button" class="pr-icon" aria-label={i18n.t('projectDesk.focus')} aria-controls={id} aria-expanded="true"
          onClick={() => { setCollapsed(true); queueMicrotask(() => reveal?.focus({preventScroll:true})); }}><PanelLeft size={17} /></button>
      </Tooltip>
    </Show>;
  }
  function Rail(props: {children: JSX.Element; onKeyDown: (event: KeyboardEvent) => void}) {
    const Content = createRetainedContent(() => <aside id={id} class="pr-rail" aria-label={i18n.t('projects.title')}
      hidden={!compact() && collapsed()} inert={!compact() && collapsed()} data-collapsed={collapsed()}
      style={{'--pr-rail-width':compact() ? '100%' : width() + 'px'}} onKeyDown={props.onKeyDown}>
      {props.children}
      <Show when={!compact()}>
        <div role="separator" tabindex="0" aria-orientation="vertical" aria-controls={id} aria-label={i18n.t('projectDesk.resize')}
          aria-valuemin={minWidth} aria-valuemax={limit()} aria-valuenow={Math.round(width())} class="pr-resize"
          onKeyDown={keydown} onDblClick={reset}>
          <span aria-hidden="true"><ResizeHandle direction="horizontal" class="!w-full !bg-transparent" onResize={delta => {
            const element = root();
            const scale = element?.offsetWidth ? element.getBoundingClientRect().width / element.offsetWidth : 1;
            resize(delta / (scale || 1));
          }} onResizeEnd={persist} /></span>
        </div>
      </Show>
    </aside>);
    return <Show when={compact()} fallback={<Content />}>
      <div class="absolute inset-0 z-30" classList={{'pointer-events-none':!present()}} data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true">
        <DialogPlacementProvider mode="auto">
          <Dialog open={open()} onOpenChange={setOpen} onPresenceChange={presenceChanged} title={i18n.t('projects.title')} header={null}
            presentation="side-drawer" drawerSide="left" escapeKeyPhase="bubble" class="redeven-adaptive-sidebar-drawer"
            contentClass="flex min-h-0 flex-col overflow-hidden p-0">
            <Content />
          </Dialog>
        </DialogPlacementProvider>
      </div>
    </Show>;
  }
  return {setRoot, row, visibleRow, compact, present, hidden, select, close: () => setOpen(false), Rail, Reveal, Collapse};
}
