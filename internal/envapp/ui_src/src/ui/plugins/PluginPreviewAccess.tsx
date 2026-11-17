import { For, Show, createMemo, createUniqueId, type JSX } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { LockKeyhole, ShieldBan, FileWarning, Power, RotateCw, ArrowRight, CircleCheck } from 'lucide-solid';
import type { PluginSurfaceActionState } from '@floegence/redevplugin-ui';
import { useI18n } from '../i18n';
import { capabilityPermissionCopy } from './pluginCapabilityPermissionCopy';
import './plugin-preview-access.css';

/** Presentation of Host-observed startup availability; never computes grants. */
export function PluginPreviewAccess(props: {
  state?: PluginSurfaceActionState;
  checking?: boolean;
  reviewOpen?: boolean;
  checkFailed?: boolean;
  onReview?: () => void;
  onCheck: () => void;
  onDetails: () => void;
}): JSX.Element {
  const i18n = useI18n(), titleID = createUniqueId();
  const kind = createMemo(() => {
    if (props.state?.can_open) return 'ready';
    switch (props.state?.blocked_reason) {
      case 'permission_required': return 'permission';
      case 'policy_restricted': return 'policy';
      case 'disabled': return 'disabled';
      case 'package_invalid': case 'incompatible': return 'package';
      default: return 'unavailable';
    }
  });
  const busy = () => !!props.checking || !!props.reviewOpen;
  const permissions = createMemo(() => props.state?.missing_permissions ?? []);
  return <section class="plugin-preview-access" data-plugin-preview-access={kind()} aria-labelledby={titleID} aria-busy={props.checking}>
    <div class="plugin-preview-access-card">
      <div class="plugin-preview-access-mark" aria-hidden="true">
        <Show when={kind() === 'permission'}><LockKeyhole /></Show>
        <Show when={kind() === 'policy'}><ShieldBan /></Show>
        <Show when={kind() === 'disabled'}><Power /></Show>
        <Show when={kind() === 'package'}><FileWarning /></Show>
        <Show when={kind() === 'unavailable'}><RotateCw /></Show>
        <Show when={kind() === 'ready'}><CircleCheck /></Show>
      </div>
      <h2 id={titleID}>{i18n.t(`uiCopy.plugin.creation.previewAccess.${kind()}.title`)}</h2>
      <p class="plugin-preview-access-description">{i18n.t(`uiCopy.plugin.creation.previewAccess.${kind()}.description`)}</p>
      <Show when={kind() === 'permission' && permissions().length && permissions().every(id => capabilityPermissionCopy(id, i18n))}>
        <ul class="plugin-preview-access-permissions"><For each={permissions()}>{id => <li>{capabilityPermissionCopy(id, i18n)?.label}</li>}</For></ul>
      </Show>
      <Show when={kind() === 'permission' && !props.onReview}>
        <p class="plugin-preview-access-note">{i18n.t('uiCopy.plugin.creation.previewAccess.managerRequired')}</p>
      </Show>
      <div class="plugin-preview-access-actions">
        <Show when={kind() === 'permission' && props.onReview} fallback={
          <Button size="sm" variant="outline" disabled={busy()} onClick={props.onDetails}>{i18n.t('uiCopy.plugin.creation.previewAccess.details')}</Button>
        }>
          <Button size="sm" disabled={busy()} onClick={() => props.onReview?.()}>
            {i18n.t('uiCopy.plugin.creation.previewAccess.review')}<ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </Show>
        <Button size="sm" variant="ghost" loading={props.checking} disabled={busy()} onClick={props.onCheck}>
          {i18n.t('uiCopy.plugin.creation.previewAccess.check')}
        </Button>
      </div>
      <p class="plugin-preview-access-status" role="status" aria-live="polite">
        {props.checking ? i18n.t('uiCopy.plugin.creation.previewAccess.checking')
          : props.checkFailed ? i18n.t('uiCopy.plugin.creation.previewAccess.checkFailed')
          : props.reviewOpen ? i18n.t('uiCopy.plugin.creation.previewAccess.reviewing')
          : kind() === 'permission' ? i18n.t('uiCopy.plugin.creation.previewAccess.resume') : ''}
      </p>
      <Show when={props.state?.blocked_reason}><details class="plugin-preview-access-details">
        <summary>{i18n.t('uiCopy.plugin.technicalDetails')}</summary>
        <div><code>{props.state?.blocked_reason}</code>
          <Show when={props.state?.missing_permissions?.length}>
            <ul><For each={props.state?.missing_permissions}>{permission => <li><code>{permission}</code></li>}</For></ul>
          </Show>
        </div>
      </details></Show>
    </div>
  </section>;
}
