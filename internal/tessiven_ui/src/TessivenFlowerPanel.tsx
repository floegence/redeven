import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from 'solid-js';
import { Check, Clock, Layers, MoreHorizontal, Plus } from '@floegence/floe-webapp-core/icons';
import { Dropdown, FloatingWindow } from '@floegence/floe-webapp-core/ui';
import type { FlowerConversationParts, FlowerEmbeddedConversation } from '../../flower_ui/src/FlowerSurface';
import { FlowerIcon } from '../../flower_ui/src/icons/FlowerIcon';
import { FlowerComposerContextReference, FlowerComposerContextReferences } from '../../flower_ui/src/composer/FlowerComposerContextReferences';
import { tessivenFlowerIntent } from './flower';
import type { Selection, TessivenText } from './types';

export type CanvasFlowerRequest = {
  selection: Selection | null;
  /** Local composer identity retained when a draft receives its canvas identity. */
  scope?: string;
  labels: Record<string, string>;
  prompt?: string;
  nonce: number;
  flower_thread_id?: string;
};

export type CanvasFlowerSurfaceProps = {
  embeddedConversation: FlowerEmbeddedConversation;
  engaged: boolean;
  transcriptVisible: boolean;
};

/** Canvas placement only. Flower owns the composer, transcript and every operation. */
export function TessivenFlowerPanel(props: {
  request: CanvasFlowerRequest;
  focusThread?: Readonly<{ threadID?: string; nonce: number }>;
  visible: boolean;
  initialComposer?: boolean;
  initialContent?: JSX.Element;
  t: TessivenText;
  renderSurface: (props: CanvasFlowerSurfaceProps) => JSX.Element;
  conversations?: readonly { thread_id: string; title: string }[];
  onSelectConversation?: (threadID: string) => Promise<void>;
  onRemoveReference: (objectRef: string) => void;
  prepareTurn?: FlowerEmbeddedConversation['prepareTurn'];
  onAccepted?: (request: CanvasFlowerRequest, threadID: string) => void;
}) {
  const [boundary, setBoundary] = createSignal<HTMLDivElement>();
  const [initialComposerHeight, setInitialComposerHeight] = createSignal(120);
  const canvasID = () => props.request.scope ?? props.request.selection!.canvas_id;
  const [startedCanvasIDs, setStartedCanvasIDs] = createSignal<Set<string>>(
    new Set(props.initialComposer && !props.request.flower_thread_id ? [] : [canvasID()]),
  );
  const [repliesOpenByCanvas, setRepliesOpenByCanvas] = createSignal<Record<string, boolean>>({});
  const repliesOpen = () => repliesOpenByCanvas()[canvasID()] ?? true;
  const setRepliesOpen = (open: boolean) => setRepliesOpenByCanvas(previous => ({
    ...previous,
    [canvasID()]: open,
  }));
  const initialComposer = () => props.initialComposer === true
    && !props.request.flower_thread_id
    && !startedCanvasIDs().has(canvasID());
  createEffect(on(() => props.request.nonce, nonce => {
    if (nonce && !initialComposer()) setRepliesOpen(true);
  }));
  const contextAction = createMemo(() => tessivenFlowerIntent(props.request.selection, props.t).context_action);
  const measureInitialComposer = (element: HTMLDivElement) => {
    const observer = new ResizeObserver(() => setInitialComposerHeight(element.offsetHeight));
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  };
  const renderConversation = (parts: FlowerConversationParts) => {
    // Read-only selection keeps the canvas binding and canonical drafts intact.
    let consumedFocus: typeof props.focusThread;
    createEffect(() => {
      const focus = props.focusThread;
      if (!props.visible || !focus?.threadID || consumedFocus === focus) return;
      consumedFocus = focus;
      setRepliesOpen(true);
      parts.selectConversation?.(focus.threadID);
    });
    let menuAnchor: HTMLSpanElement | undefined;
    const [switching, setSwitching] = createSignal(false);
    const [switchError, setSwitchError] = createSignal('');
    const menuItems = () => [
      { id: 'canvas-new', label: props.t('newConversation'), icon: () => <Plus />, disabled: switching() || parts.conversationBusy?.() },
      ...parts.actions().map(({ id, label, icon, disabled }) => ({ id, label, icon, disabled })),
      ...((props.conversations?.length ?? 0) > 0 ? [
        { id: 'canvas-history-separator', label: '', separator: true },
        ...(props.conversations ?? []).map(thread => {
          const active = thread.thread_id === props.request.flower_thread_id;
          const title = thread.title || props.t('flowerConversation');
          return { id: `conversation:${thread.thread_id}`, label: active ? props.t('activeConversation', { title }) : title,
            icon: () => active ? <Check /> : <Clock />, disabled: switching() || (active && thread.thread_id === parts.threadID()) || (!active && parts.conversationBusy?.()) };
        }),
      ] : []),
    ];
    return (
      <>
        <div class="tessiven-flower-output-boundary" ref={setBoundary} />
        <Show when={!initialComposer() && !repliesOpen()}>
          <button type="button" class="tessiven-flower-restore" onClick={() => setRepliesOpen(true)}
            aria-label={props.t('showReplies')}><FlowerIcon /><span>{props.t('showReplies')}</span></button>
        </Show>
        <Show when={!initialComposer()}>
          <FloatingWindow open={props.visible && repliesOpen()} onOpenChange={setRepliesOpen}
            boundary={boundary()} defaultPosition={{ x: 0, y: 0 }}
            defaultSize={{ width: 356, height: 440 }} minSize={{ width: 300, height: 260 }}
            viewportInsets={{ top: 16, right: 16, bottom: 12, left: 16 }} compactBelow={480}
            title="Flower" titleIcon={<FlowerIcon />}
            class="tessiven-flower-output" zIndex={25}
            labels={{ close: props.t('hideReplies'), maximize: props.t('expandReplies'), restore: props.t('restoreReplies') }}
            headerActions={<>
              <Dropdown align="end" class="tessiven-flower-menu" triggerClass="tessiven-icon-button"
                triggerAriaLabel={props.t('replyActions')}
                trigger={<span ref={menuAnchor} class="tessiven-flower-menu-trigger"><MoreHorizontal /></span>}
                items={menuItems}
                onSelect={id => {
                  setSwitchError('');
                  if (id === 'canvas-new') parts.newConversation?.();
                  else if (id.startsWith('conversation:') && props.onSelectConversation) {
                    const selected = id.slice('conversation:'.length);
                    const sourceCanvas = canvasID();
                    setSwitching(true);
                    void props.onSelectConversation(selected).then(() => {
                      if (canvasID() === sourceCanvas && props.request.flower_thread_id) parts.selectConversation?.(props.request.flower_thread_id);
                    }).catch(error => {
                      if (canvasID() === sourceCanvas) setSwitchError(error instanceof Error ? error.message : String(error));
                    }).finally(() => setSwitching(false));
                  } else {
                    const source = menuAnchor?.closest<HTMLElement>('button, [role="button"]');
                    if (source) parts.actions().find(action => action.id === id)?.run(source);
                  }
                }} />
              {parts.actionOverlays}
              {parts.trailingActions}
            </>}>
            <Show when={switchError()}><p role="alert" class="tessiven-error">{switchError()}</p></Show>
            <div class="tessiven-flower-chat flower-surface flower-surface-companion">
              <div class="flower-chat-main" data-flower-action-layout={parts.actionLayout()}>
                <div class="tessiven-flower-conversation">{parts.conversation}</div>
                <div class="tessiven-flower-composer">{parts.composer}</div>
              </div>
            </div>
          </FloatingWindow>
        </Show>
        <Show when={initialComposer()}>
          <Show when={props.initialContent}>
            <div class="tessiven-canvas-welcome">{props.initialContent}</div>
          </Show>
          <div ref={measureInitialComposer} class="tessiven-flower-composer tessiven-flower-composer--initial">{parts.composer}</div>
        </Show>
      </>
    );
  };
  const embedded: FlowerEmbeddedConversation = {
    get tessivenCanvasID() { return props.request.selection?.canvas_id; },
    get scope() { return `tessiven:${canvasID()}`; },
    get prepareTurn() { return props.prepareTurn; },
    get threadID() { return props.request.flower_thread_id; },
    get initialContextAction() { return contextAction(); },
    get contextAction() { return props.request.selection?.object_refs.length ? contextAction() : undefined; },
    get request() { return props.request.nonce ? props.request : undefined; },
    get onAccepted() {
      const request = props.request;
      const accept = props.onAccepted;
      return (receipt: { thread_id: string }) => accept?.(request, receipt.thread_id);
    },
    get placeholder() { return initialComposer() ? props.t('emptyCanvasPlaceholder') : ''; },
    get directoryReferencePicker() { return { label: props.t('referenceDirectory'), confirmText: props.t('addDirectoryReference') }; },
    composerContext: <Show when={!!props.request.selection?.object_refs.length}>
      <FlowerComposerContextReferences label={props.t('flowerReference')}>
        <For each={props.request.selection?.object_refs}>{objectRef => (
          <FlowerComposerContextReference label={props.request.labels[objectRef]}
            title={`${props.request.labels[objectRef]} · ${props.t('version', { version: props.request.selection!.version_id })}`}
            icon={<Layers />} removeLabel={props.t('removeFlowerReference', { name: props.request.labels[objectRef] })}
            onRemove={() => props.onRemoveReference(objectRef)} />
        )}</For>
      </FlowerComposerContextReferences>
    </Show>,
    emptyContent: <div class="tessiven-flower-welcome"><FlowerIcon />
      <strong>{props.t('flowerWelcome')}</strong><p>{props.t('flowerWelcomeHint')}</p></div>,
    onSubmit: () => {
      const id = canvasID();
      setStartedCanvasIDs(previous => new Set(previous).add(id));
      setRepliesOpenByCanvas(previous => ({ ...previous, [id]: true }));
    },
    render: renderConversation,
  };
  return <div class="tessiven-flower-canvas" hidden={!props.visible} inert={!props.visible}
    style={{ '--tessiven-initial-composer-height': `${initialComposerHeight()}px` }}
    data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true">
    {props.renderSurface({
      get engaged() { return props.visible; },
      get transcriptVisible() { return props.visible && repliesOpen(); },
      embeddedConversation: embedded,
    })}
  </div>;
}
