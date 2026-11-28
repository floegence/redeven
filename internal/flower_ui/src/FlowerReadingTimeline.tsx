import { For, Show, createMemo, createSignal, createUniqueId, onCleanup, onMount, type Accessor, type JSX } from 'solid-js';
import { ChevronRight, Layers } from '@floegence/floe-webapp-core/icons';
import { readingIdentity, readingRoot, type createFlowerReadingDocument, type ReadingKey, type ReadingNode } from './flowerReadingDocument';
import type { FlowerScrollTailController } from './flowerScrollTail';
import type { FlowerSurfaceCopy } from './copy';

type Document = ReturnType<typeof createFlowerReadingDocument>;
type Props = Readonly<{
  document: Document;
  revision: Accessor<number>;
  scroll: FlowerScrollTailController;
  copy: FlowerSurfaceCopy['chat'];
  renderNode: (parent: ReadingKey, node: Accessor<ReadingNode>) => JSX.Element;
}>;

function PageBoundary(props: Props & { parent: ReadingKey; direction: 'before' | 'after' }) {
  const [failed, setFailed] = createSignal(false);
  const read = async () => {
    setFailed(false);
    props.scroll.preserveLayoutAnchor();
    try { await props.document.read(props.parent, props.direction); }
    catch { setFailed(true); }
  };
  let marker!: HTMLButtonElement;
  onMount(() => {
    const viewport = props.scroll.viewport();
    if (!viewport) return;
    const observer = new IntersectionObserver(records => {
      if (!failed() && records.some(record => record.isIntersecting)) void read();
    }, { root: viewport, rootMargin: '320px 0px' });
    observer.observe(marker);
    onCleanup(() => observer.disconnect());
  });
  return <button ref={marker} type="button" class="flower-history-gap-button" onClick={() => void read()}
    data-flower-reading-boundary={props.direction} aria-busy={(props.revision(), props.document.loading(props.parent))}>
    {failed() ? props.copy.history.failed : props.direction === 'before' ? props.copy.history.older : props.copy.history.newer}
  </button>;
}

function SiblingList(props: Props & { parent: ReadingKey }) {
  const rows = createMemo(() => { props.revision(); return props.document.rows(props.parent); });
  const byKey = createMemo(() => new Map(rows().map(row => [readingIdentity(row.key), row])));
  const keys = createMemo(() => [...byKey().keys()]);
  const more = (direction: 'before' | 'after') => { props.revision(); return props.document.hasMore(props.parent, direction); };
  return <>
    <Show when={more('before')}><PageBoundary {...props} direction="before" /></Show>
    <For each={keys()}>{id => {
      const row = () => byKey().get(id)!;
      const key = row().key;
      if (key.kind !== 'sequence' && key.kind !== 'process') return props.renderNode(props.parent, row);
      const controls = createUniqueId();
      const sequence = key.kind === 'sequence';
      const expanded = () => { props.revision(); return props.document.expanded(key); };
      const [failed, setFailed] = createSignal(false);
      const label = createMemo(() => {
        props.revision();
        const source = row();
        const facts = source.turn_id && props.document.turn(props.parent, source.turn_id);
        const copy = props.copy.turnProcess;
        const status = !facts || !facts.outcome ? copy.inProgress : facts.outcome === 'failed' ? copy.failedShort
          : facts.outcome === 'cancelled' ? copy.cancelled : facts.outcome === 'interrupted' ? copy.interruptedShort : copy.completed;
        return [sequence ? copy.continuousTools : status, source.tool_count ? copy.toolCalls(source.tool_count) : '',
          source.failure_count ? copy.failedCalls(source.failure_count) : ''].filter(Boolean).join(' · ');
      });
      const open = async () => {
        setFailed(false);
        try { await props.document.open(props.parent, key); }
        catch { setFailed(true); }
      };
      const toggle = (button: HTMLButtonElement) => {
        props.scroll.activateDisclosure(button);
        if (expanded()) props.document.close(key); else void open();
        queueMicrotask(() => { if (button.isConnected) props.scroll.finishDisclosure(button); });
      };
      return <div data-flower-reading-node={id} class={sequence ? 'flower-tool-sequence-slot' : 'flower-turn-row'}>
        <div class={sequence ? 'flower-tool-sequence-header' : 'flower-turn-summary'} data-flower-turn-header={sequence ? undefined : row().turn_id}>
          <button type="button" data-flower-disclosure-trigger class={sequence ? 'flower-tool-sequence-toggle' : 'flower-turn-summary-button'}
            aria-expanded={expanded()} aria-controls={controls} aria-label={`${expanded() ? props.copy.turnProcess.collapse : props.copy.turnProcess.expand}: ${label()}`}
            onClick={event => toggle(event.currentTarget)}>
            <Show when={sequence}><Layers class="flower-tool-sequence-icon" aria-hidden="true" /></Show>
            <span class={sequence ? 'flower-tool-sequence-label' : 'flower-turn-header-label'}>{label()}</span>
            <ChevronRight class={sequence ? 'flower-tool-sequence-chevron' : 'flower-turn-summary-chevron'} aria-hidden="true" />
          </button>
        </div>
        <div id={controls} hidden={!expanded()}>
          <Show when={expanded()}>
            <Show when={failed()}><button type="button" class="flower-history-gap-button" onClick={() => void open()}>{props.copy.history.failed}</button></Show>
            <SiblingList {...props} parent={key} />
          </Show>
        </div>
      </div>;
    }}</For>
    <Show when={more('after')}><PageBoundary {...props} direction="after" /></Show>
  </>;
}

export function FlowerReadingTimeline(props: Props) {
  return <div class="flower-reading-timeline"><SiblingList {...props} parent={readingRoot} /></div>;
}
