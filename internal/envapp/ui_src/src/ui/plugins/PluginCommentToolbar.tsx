import { Show, type JSX } from 'solid-js';
import { MessageSquare, MousePointer2, Pencil, Redo2, Undo2, X } from 'lucide-solid';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';

export type PluginCommentActionsProps = {
  canUndo: boolean;
  canRedo: boolean;
  busy: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDiscard: () => void;
};

export function PluginCommentActions(props: PluginCommentActionsProps): JSX.Element {
  const i18n = useI18n();
  return <div class="plugin-comment-actions">
    <Button size="sm" variant="ghost" icon={Undo2} disabled={!props.canUndo || props.busy} title={i18n.t('uiCopy.plugin.creation.undoComment')}
      aria-label={i18n.t('uiCopy.plugin.creation.undoComment')} aria-keyshortcuts="Control+Z Meta+Z" onClick={props.onUndo} />
    <Button size="sm" variant="ghost" icon={Redo2} disabled={!props.canRedo || props.busy} title={i18n.t('uiCopy.plugin.creation.redoComment')}
      aria-label={i18n.t('uiCopy.plugin.creation.redoComment')} aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z" onClick={props.onRedo} />
    <span class="plugin-comment-action-divider" />
    <Button size="sm" variant="ghost" icon={X} disabled={props.busy} aria-label={i18n.t('uiCopy.plugin.creation.cancelAllComments')}
      class="plugin-comment-discard" onClick={props.onDiscard}>{i18n.t('uiCopy.plugin.creation.cancelAll')}</Button>
  </div>;
}

export function PluginCommentEntry(props: { available: boolean; busy: boolean; hasDraft: boolean; count: number; onEnter: () => void }): JSX.Element {
  const i18n = useI18n();
  return <Button size="sm" variant="ghost" icon={MessageSquare} class="plugin-comment-entry" disabled={!props.available || props.busy} onClick={props.onEnter}>
    {i18n.t(props.hasDraft ? 'uiCopy.plugin.creation.resumeComments' : 'uiCopy.plugin.creation.comment')}
    <Show when={props.hasDraft}><span class="plugin-comment-entry-count">{props.count}</span></Show>
  </Button>;
}

/** Product review chrome stays outside the iframe and never becomes screenshot content. */
export function PluginCommentToolbar(props: PluginCommentActionsProps & {
  active: boolean;
  captured: boolean;
  canWrite: boolean;
  count: number;
  onWrite: () => void;
  onReview: () => void;
}): JSX.Element {
  const i18n = useI18n();
  return <div class="plugin-comment-toolbar" data-active={props.active} data-captured={props.captured} inert={!props.active} aria-hidden={!props.active}
    role="region" aria-label={i18n.t('uiCopy.plugin.creation.commentMode')}>
    <div class="plugin-comment-toolbar-status">
        <Show when={!props.captured}><MousePointer2 size={14} /></Show>
        <strong class="plugin-comment-mode-name">{i18n.t(props.captured ? 'uiCopy.plugin.creation.screenshotReview' : 'uiCopy.plugin.creation.commentMode')}</strong>
        <Show when={props.captured}>
          <button type="button" class="plugin-comment-count" title={i18n.t('uiCopy.plugin.creation.reviewComments', { count: props.count })} onClick={props.onReview} disabled={props.busy}
            aria-label={i18n.t('uiCopy.plugin.creation.reviewComments', { count: props.count })}><MessageSquare size={13} /><span>{props.count}</span></button>
          <Button size="sm" variant="secondary" icon={Pencil} class="plugin-comment-write" data-visible={props.canWrite}
            inert={!props.canWrite} disabled={props.busy} onClick={props.onWrite}>{i18n.t('uiCopy.plugin.creation.writeComment')}</Button>
        </Show>
    </div>
    <div class="plugin-comment-toolbar-buttons">
        <PluginCommentActions {...props} />
    </div>
  </div>;
}
