import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import { AlertCircle } from '@floegence/floe-webapp-core/icons';
import { Popover } from '@floegence/floe-webapp-core/ui';
import { Show, createMemo, type JSX } from 'solid-js';
import type { FlowerActivityStructuredRow } from './flowerActivityPresentation';
import type { FlowerActivityTargetRef } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';

export function FlowerActivityFileRow(props: {
  row: FlowerActivityStructuredRow;
  copy: FlowerSurfaceCopy['chat'];
  renderTargetActions?: (target: FlowerActivityTargetRef) => JSX.Element;
}) {
  const name = createMemo(() => {
    const index = props.row.title.lastIndexOf('.');
    return index > 0
      ? { stem: props.row.title.slice(0, index), extension: props.row.title.slice(index) }
      : { stem: props.row.title, extension: '' };
  });
  return <div class="flower-activity-structured-row flower-activity-file-row" data-format="text" data-file-read="true">
    <div class="flower-activity-file-name-cell">
      <Popover placement="bottom-start" ariaLabel={props.row.title} width={360} class="flower-activity-file-identity-popover"
        trigger={bindings => <button {...bindings} type="button" class="flower-activity-file-name" title={props.row.title} aria-label={props.row.title}>
          <span class="flower-activity-file-icon" aria-hidden="true"><FileItemIcon size={16} item={{ name: props.row.title, type: 'file' }} /></span>
          <span class="flower-activity-file-name-text" aria-hidden="true">
            <span class="flower-activity-file-stem">{name().stem}</span><span class="flower-activity-file-extension">{name().extension}</span>
          </span>
        </button>}>
        <div class="flower-activity-file-identity">
          <strong>{props.row.title}</strong>
          <Show when={props.row.target?.path}><p class="flower-activity-file-identity-path">{props.row.target!.path}</p></Show>
          <Show when={props.row.meta}><p class="flower-activity-file-identity-range">{props.row.meta}</p></Show>
          <Show when={props.row.content}><p class="flower-activity-file-identity-error">{props.row.content}</p></Show>
          <Show when={props.row.truncated}><p>{props.copy.toolActivity.truncated}</p></Show>
        </div>
      </Popover>
    </div>
    <span class="flower-activity-file-read-meta" data-error={Boolean(props.row.content) || undefined} title={props.row.content || props.row.meta || undefined}>
      <Show when={props.row.content} fallback={props.row.meta}>
        <AlertCircle class="size-3 shrink-0" /><span>{props.copy.toolStatuses.error}</span>
      </Show>
    </span>
    <div class="flower-activity-file-read-actions">
      <Show when={props.row.target}>{target => props.renderTargetActions?.(target())}</Show>
    </div>
  </div>;
}
