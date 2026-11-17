import { Show, type JSX } from 'solid-js';
import { Check, Image, MessageSquare, MousePointer2, Redo2, Undo2, X } from 'lucide-solid';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';

export type PluginCommentActionsProps = {
  canUndo: boolean;
  canRedo: boolean;
  hasDraft: boolean;
  busy: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDiscard: () => void;
};

export function PluginCommentActions(props: PluginCommentActionsProps): JSX.Element {
  const i18n = useI18n();
  return <div class="plugin-comment-actions">
    <Button size="sm" variant="ghost" icon={Undo2} disabled={!props.canUndo || props.busy} title={i18n.t('uiCopy.plugin.creation.undoComment')}
      aria-label={i18n.t('uiCopy.plugin.creation.undoComment')} onClick={props.onUndo}><span class="plugin-comment-action-label">{i18n.t('uiCopy.plugin.creation.undo')}</span></Button>
    <Button size="sm" variant="ghost" icon={Redo2} disabled={!props.canRedo || props.busy} title={i18n.t('uiCopy.plugin.creation.redoComment')}
      aria-label={i18n.t('uiCopy.plugin.creation.redoComment')} onClick={props.onRedo} />
    <span class="plugin-comment-action-divider" />
    <Button size="sm" variant="ghost" icon={X} disabled={!props.hasDraft || props.busy} aria-label={i18n.t('uiCopy.plugin.creation.cancelAllComments')}
      onClick={props.onDiscard}>{i18n.t('uiCopy.plugin.creation.cancelAll')}</Button>
  </div>;
}

/** Product review chrome stays outside the iframe and never becomes screenshot content. */
export function PluginCommentToolbar(props: PluginCommentActionsProps & {
  active: boolean;
  available: boolean;
  captured: boolean;
  capturing: boolean;
  count: number;
  onEnter: () => void;
  onExit: () => void;
  onReview: () => void;
}): JSX.Element {
  const i18n = useI18n();
  return <div class="plugin-comment-toolbar" data-active={props.active}
    role="region" aria-label={i18n.t(props.active ? 'uiCopy.plugin.creation.commentMode' : 'uiCopy.plugin.creation.preview')}>
    <div class="plugin-comment-toolbar-status">
      <Show when={props.active} fallback={<span>{i18n.t('uiCopy.plugin.creation.preview')}</span>}>
        <Show when={props.captured} fallback={<MousePointer2 size={14} />}><Image size={14} /></Show>
        <strong>{i18n.t(props.captured ? 'uiCopy.plugin.creation.screenshotReview' : 'uiCopy.plugin.creation.commentMode')}</strong>
        <Show when={props.captured}><button type="button" class="plugin-comment-count" onClick={props.onReview} disabled={props.busy}
          aria-label={i18n.t('uiCopy.plugin.creation.reviewComments', { count: props.count })}><span>{props.count}</span></button></Show>
      </Show>
    </div>
    <div class="plugin-comment-toolbar-buttons">
      <Show when={props.active} fallback={
        <Button size="sm" variant="outline" icon={MessageSquare} class="plugin-comment-entry" disabled={!props.available || props.busy} onClick={props.onEnter}>
          {i18n.t(props.hasDraft ? 'uiCopy.plugin.creation.resumeComments' : 'uiCopy.plugin.creation.comment')}
          <Show when={props.hasDraft}><span class="plugin-comment-entry-count">{props.count}</span></Show>
        </Button>
      }>
        <PluginCommentActions {...props} />
        <Button size="sm" variant="outline" icon={Check} disabled={props.busy} aria-label={i18n.t('uiCopy.plugin.creation.exitCommentMode')} onClick={props.onExit}>
          {i18n.t('uiCopy.plugin.creation.done')}
        </Button>
      </Show>
    </div>
    <Show when={props.active}><p class="plugin-comment-toolbar-hint" role="status">{i18n.t(props.capturing
      ? 'uiCopy.plugin.creation.preparingScreenshot' : props.captured ? 'uiCopy.plugin.creation.reviewCommentHint' : 'uiCopy.plugin.creation.selectCommentHint')}</p></Show>
  </div>;
}
