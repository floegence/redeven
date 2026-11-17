import { Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from 'solid-js';
import { ImageAnnotationSurface, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import type { PluginSurfaceSelectionEvent } from '@floegence/redevplugin-ui';
import { useI18n } from '../i18n';
import type { PluginCommentSnapshot } from './pluginCommentSnapshot';

/** Host presentation only. The platform owns iframe inspection and input interception. */
export function PluginCommentCanvas(props: {
  owner?: HTMLElement;
  draft: PluginCommentSnapshot;
  hover?: PluginSurfaceSelectionEvent;
  capturing: boolean;
  sending: boolean;
  onAdd: (annotation: ImageAnnotation) => void;
  onSelect: (index: number) => void;
}): JSX.Element {
  const i18n = useI18n();
  const [url, setURL] = createSignal('');
  const [geometryRevision, setGeometryRevision] = createSignal(0);
  createEffect(() => {
    const owner = props.owner;
    if (!owner) return;
    const observer = new ResizeObserver(() => setGeometryRevision(value => value + 1));
    observer.observe(owner);
    onCleanup(() => observer.disconnect());
  });
  const original = createMemo(() => props.draft.capture?.original);
  createEffect(() => {
    const file = original();
    if (!file) { setURL(''); return; }
    const next = URL.createObjectURL(file); setURL(next);
    onCleanup(() => URL.revokeObjectURL(next));
  });
  const hoverBox = createMemo(() => {
    geometryRevision();
    const hover = props.hover, element = props.owner?.querySelector('iframe'), owner = props.owner;
    if (!hover?.bounds || !hover.isCurrent() || !element || !owner
      || Math.abs(hover.viewport.width - element.clientWidth) > 1 || Math.abs(hover.viewport.height - element.clientHeight) > 1) return;
    const rect = element.getBoundingClientRect(), host = owner.getBoundingClientRect(), bounds = hover.bounds;
    return { left: `${rect.left - host.left + rect.width * bounds.x}px`, top: `${rect.top - host.top + rect.height * bounds.y}px`,
      width: `${rect.width * bounds.width}px`, height: `${rect.height * bounds.height}px` };
  });
  const placedComments = () => props.draft.comments.flatMap((comment, index) => comment.annotation ? [{ annotation: comment.annotation, index }] : []);
  const annotations = () => placedComments().map(comment => comment.annotation);
  const label = () => {
    const hover = props.hover;
    if (!hover?.target) return i18n.t('uiCopy.plugin.creation.imageRegion');
    return `${hover.target.tag}${hover.target.role && hover.target.role !== hover.target.tag ? ` · ${hover.target.role}` : ''}`;
  };
  return <>
    <div class="plugin-comment-mode-outline" data-flower-capture-exclude />
    <Show when={props.draft.capture && url() && !props.capturing}>
      <div class="plugin-comment-frozen-canvas" data-flower-capture-exclude>
        <ImageAnnotationSurface src={url()} width={props.draft.capture!.width} height={props.draft.capture!.height}
          label={i18n.t('uiCopy.plugin.creation.frozenFrame')} annotations={annotations()} marker={annotations().length + 1}
          onSelect={index => props.onSelect(placedComments()[index].index)} onChange={props.onAdd} disabled={props.sending} />
      </div>
    </Show>
    <Show when={hoverBox() && !props.draft.capture && !props.capturing}>
      <div class="plugin-comment-hover" data-plugin-comment-hover data-flower-capture-exclude style={hoverBox()}>
        <span class="plugin-comment-hover-label" data-below={(props.hover?.bounds?.y ?? 0) * (props.hover?.viewport.height ?? 0) < 32}
          style={{ left: (props.hover?.bounds?.x ?? 0) > .65 ? 'auto' : '0', right: (props.hover?.bounds?.x ?? 0) > .65 ? '0' : 'auto' }}>
          <strong>{label()}</strong><span>{Math.round((props.hover?.bounds?.width ?? 0) * (props.hover?.viewport.width ?? 0))} × {Math.round((props.hover?.bounds?.height ?? 0) * (props.hover?.viewport.height ?? 0))}</span>
        </span>
      </div>
    </Show>
  </>;
}
