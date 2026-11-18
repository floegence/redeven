import { Show, createEffect, createMemo, createSignal, on, onCleanup, type JSX } from 'solid-js';
import { MousePointer2, Scan } from 'lucide-solid';
import { ImageAnnotationSurface, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import { createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import type { PluginSurfaceSelectionEvent } from '@floegence/redevplugin-ui';
import type { ScreenshotRegion } from '../../../../../flower_ui/src/manualScreenshot';
import { useI18n } from '../i18n';
import { retainCommentRelease } from './pluginCommentPointer';
import { pluginCommentRegions, type PluginCommentSnapshot } from './pluginCommentSnapshot';

type Bounds = NonNullable<PluginSurfaceSelectionEvent['bounds']>;
export type PluginCapturePlacement = { width: number; height: number; annotations: () => ImageAnnotation[]; add: (box: Bounds) => void; finish: () => void };
// Only the live iframe supplies pixels during capture. Floe owns the pointer
// gesture on this transparent, frame-sized plane exactly as on the final PNG.
const transparentPixel = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/%3E';

/** Host presentation only. The platform owns iframe inspection and input interception. */
export function PluginCommentCanvas(props: {
  active: boolean;
  owner?: HTMLElement;
  draft: PluginCommentSnapshot;
  hover?: PluginSurfaceSelectionEvent;
  dragImage?: { url: string; region: ScreenshotRegion };
  capturing: boolean;
  placement?: PluginCapturePlacement;
  editing: boolean;
  sending: boolean;
  newComment: boolean;
  onAdd: (annotation: ImageAnnotation) => void;
  onSelect: (index: number, region: number) => void;
}): JSX.Element {
  const i18n = useI18n();
  const [image, setImage] = createSignal<{ url: string; capture: NonNullable<PluginCommentSnapshot['capture']> }>();
  const [frozenElement, setFrozenElement] = createSignal<HTMLDivElement>();
  const [placing, setPlacing] = createSignal(false);
  const frozen = createFloatingPresence({ open: () => props.active && Boolean(image()) && image()?.capture.original === props.draft.capture?.original && !props.capturing, element: frozenElement });
  createEffect(() => {
    if (!props.placement) setPlacing(false);
    else if (frozen.mounted() && !frozen.exiting() && !props.capturing && !placing()) props.placement.finish();
  });
  const [guidanceElement, setGuidanceElement] = createSignal<HTMLDivElement>();
  const [geometryRevision, setGeometryRevision] = createSignal(0);
  createEffect(() => {
    const owner = props.owner;
    if (!owner) return;
    const observer = new ResizeObserver(() => setGeometryRevision(value => value + 1));
    observer.observe(owner);
    onCleanup(() => observer.disconnect());
  });
  const original = createMemo(() => props.draft.capture?.original);
  createEffect(on(original, file => {
    if (!file) return;
    const capture = props.draft.capture!;
    const next = URL.createObjectURL(file), decoder = new Image();
    let current = true;
    decoder.src = next;
    void decoder.decode().then(() => { if (current) setImage({ url: next, capture }); }).catch(() => { if (current) setImage(undefined); });
    onCleanup(() => { current = false; URL.revokeObjectURL(next); });
  }));
  const hoverBox = createMemo(() => {
    geometryRevision();
    const hover = props.hover, element = props.owner?.querySelector('iframe'), owner = props.owner;
    if (!hover?.bounds || !hover.isCurrent() || !element || !owner
      || Math.abs(hover.viewport.width - element.clientWidth) > 1 || Math.abs(hover.viewport.height - element.clientHeight) > 1) return;
    const rect = element.getBoundingClientRect(), host = owner.getBoundingClientRect(), bounds = hover.bounds;
    return { left: `${rect.left - host.left + rect.width * bounds.x}px`, top: `${rect.top - host.top + rect.height * bounds.y}px`,
      width: `${rect.width * bounds.width}px`, height: `${rect.height * bounds.height}px` };
  });
  const guidance = createFloatingPresence({ open: () => props.active && !props.editing && !props.capturing && !hoverBox(), element: guidanceElement });
  const hoverGeometry = createMemo<JSX.CSSProperties>((previous) => hoverBox() ?? previous ?? {});
  const hoverVisible = () => props.active && Boolean(hoverBox()) && !props.draft.capture && !props.capturing;
  const renderedComments = createMemo<PluginCommentSnapshot['comments']>(previous =>
    props.active && props.draft.capture ? props.draft.comments : previous ?? []);
  const placedComments = () => pluginCommentRegions({ schema: 3, comments: renderedComments() });
  const annotations = () => placedComments().map(comment => comment.annotation);
  const commitPlacement = (annotation: ImageAnnotation) => {
    // Floe 0.101.50 activates pins on press. Route only its completed point
    // gestures to the painted pin; use native onSelect once 0.101.51 ships.
    if (annotation.kind === 'point') {
      const point = new DOMPoint(annotation.x, annotation.y);
      const pins = frozenElement()?.querySelectorAll<SVGRectElement>('g[data-annotation-index] rect[data-annotation-marker]');
      const pin = pins && Array.from(pins).reverse().find(rect => rect.isPointInFill(point));
      const index = pin?.closest('[data-annotation-index]')?.getAttribute('data-annotation-index');
      const region = index != null && placedComments()[Number(index)];
      if (region) { props.onSelect(region.commentIndex, region.regionIndex); return; }
    }
    props.onAdd(annotation);
  };
  const label = () => {
    const hover = props.hover;
    if (!hover?.target) return i18n.t('uiCopy.plugin.creation.imageRegion');
    return `${hover.target.tag}${hover.target.role && hover.target.role !== hover.target.tag ? ` · ${hover.target.role}` : ''}`;
  };
  return <>
    <Show when={props.active && props.dragImage} keyed>{image => {
      const owner = props.owner!.getBoundingClientRect(), rect = image.region;
      return <img class="plugin-comment-drag-image" alt="" draggable={false} data-flower-capture-exclude src={image.url}
        style={{ left: `${rect.x - owner.left}px`, top: `${rect.y - owner.top}px`, width: `${rect.width}px`, height: `${rect.height}px` }} />;
    }}</Show>
    <Show when={frozen.mounted() && image()}>
      <div ref={element => { setFrozenElement(element); retainCommentRelease(element); }} class="plugin-comment-frozen-canvas" data-floating-presence={frozen.state()} inert={frozen.exiting()} data-flower-capture-exclude>
        <ImageAnnotationSurface src={image()!.url} width={image()!.capture.width} height={image()!.capture.height}
          label={i18n.t('uiCopy.plugin.creation.frozenFrame')} annotations={annotations()} marker={annotations().length + 1} cursor="default"
          onChange={commitPlacement} disabled={props.sending} />
      </div>
    </Show>
    <Show when={props.active && props.placement} keyed>{placement =>
      <div ref={retainCommentRelease} class="plugin-comment-capture-plane" data-flower-capture-exclude
        onPointerDown={event => { if (event.button === 0) setPlacing(true); }} onLostPointerCapture={() => setPlacing(false)} onPointerCancel={() => setPlacing(false)}
        onPointerUp={() => setPlacing(false)}>
        <ImageAnnotationSurface src={transparentPixel} width={placement.width} height={placement.height} cursor="default"
          annotations={frozen.mounted() && !frozen.exiting() ? [] : placement.annotations()} marker={placement.annotations().length + 1}
          label={i18n.t('uiCopy.plugin.creation.frozenFrame')} onChange={box => {
            if (box.kind === 'rectangle') placement.add({ x: box.x / placement.width, y: box.y / placement.height,
              width: box.width / placement.width, height: box.height / placement.height });
          }} />
      </div>
    }</Show>
      <div class="plugin-comment-hover" data-plugin-comment-hover={hoverVisible() ? '' : undefined} data-drag={!!props.hover?.bounds && !props.hover.target} data-visible={hoverVisible()} aria-hidden={!hoverVisible()} data-flower-capture-exclude style={hoverGeometry()}>
        <span class="plugin-comment-hover-label" data-below={(props.hover?.bounds?.y ?? 0) * (props.hover?.viewport.height ?? 0) < 32}
          style={{ left: (props.hover?.bounds?.x ?? 0) > .65 ? 'auto' : '0', right: (props.hover?.bounds?.x ?? 0) > .65 ? '0' : 'auto' }}>
          <strong>{label()}</strong><span>{Math.round((props.hover?.bounds?.width ?? 0) * (props.hover?.viewport.width ?? 0))} × {Math.round((props.hover?.bounds?.height ?? 0) * (props.hover?.viewport.height ?? 0))}</span>
        </span>
      </div>
    <Show when={guidance.mounted()}>
      <div ref={setGuidanceElement} class="plugin-comment-guidance" data-floating-presence={guidance.state()} data-flower-capture-exclude role="status">
        <Show when={props.draft.capture} fallback={<MousePointer2 size={14} />}><Scan size={14} /></Show>
        <span>{i18n.t(props.draft.capture ? (props.newComment ? 'uiCopy.plugin.creation.placeCommentHint' : 'uiCopy.plugin.creation.addRegionHint') : 'uiCopy.plugin.creation.selectCommentHint')}</span>
        <kbd>{i18n.t('shell.framework.escape')}</kbd>
      </div>
    </Show>
  </>;
}
