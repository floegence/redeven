import { Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from 'solid-js';
import { ImageAnnotationSurface, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import { MessageSquare, X } from 'lucide-solid';
import { Button } from '@floegence/floe-webapp-core/ui';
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
  onExit: () => void;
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
  return <>
    <Show when={props.draft.capture && url() && !props.capturing}>
      <div class="plugin-comment-frozen-canvas" data-flower-capture-exclude>
        <ImageAnnotationSurface src={url()} width={props.draft.capture!.width} height={props.draft.capture!.height}
          label={i18n.t('uiCopy.plugin.creation.frozenFrame')} annotations={annotations()} marker={annotations().length + 1}
          onSelect={index => props.onSelect(placedComments()[index].index)} onChange={props.onAdd} disabled={props.sending} />
      </div>
    </Show>
    <Show when={hoverBox() && !props.draft.capture && !props.capturing}>
      <div class="plugin-comment-hover" data-plugin-comment-hover data-flower-capture-exclude style={hoverBox()}>
        <span class="plugin-comment-hover-label" style={{ left: (props.hover?.bounds?.x ?? 0) > .65 ? 'auto' : '0', right: (props.hover?.bounds?.x ?? 0) > .65 ? '0' : 'auto' }}><Show when={props.hover?.target} fallback={i18n.t('uiCopy.plugin.creation.imageRegion')}>
          {props.hover?.target?.tag}<Show when={props.hover?.target?.role && props.hover.target.role !== props.hover.target.tag}> · {props.hover?.target?.role}</Show>
        </Show></span>
      </div>
    </Show>
    <div class="plugin-comment-mode-bar" data-flower-capture-exclude role="region" aria-label={i18n.t('uiCopy.plugin.creation.commentMode')}>
      <MessageSquare size={14} aria-hidden="true" />
      <span role="status">{i18n.t(props.capturing ? 'uiCopy.plugin.creation.preparingScreenshot' : props.draft.capture ? 'uiCopy.plugin.creation.frozenCommentHint' : 'uiCopy.plugin.creation.selectCommentHint')}</span>
      <Button size="sm" variant="ghost" icon={X} disabled={props.sending} aria-label={i18n.t('uiCopy.plugin.creation.exitCommentMode')} onClick={props.onExit} />
    </div>
  </>;
}
