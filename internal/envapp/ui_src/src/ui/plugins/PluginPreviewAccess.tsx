import { For, Show, createMemo, createUniqueId, type JSX } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ShieldBan, FileWarning, Power, RotateCw } from 'lucide-solid';
import type { PluginSurfaceActionState } from '@floegence/redevplugin-ui';
import { useI18n } from '../i18n';
import './plugin-preview-access.css';

/** Presentation of Host-observed startup availability; never computes grants. */
export function PluginPreviewAccess(props: {
  state?: PluginSurfaceActionState;
  onDetails: () => void;
}): JSX.Element {
  const i18n = useI18n(), titleID = createUniqueId();
  const kind = createMemo(() => {
    switch (props.state?.blocked_reason) {
      case 'policy_restricted': return 'policy';
      case 'disabled': return 'disabled';
      case 'package_invalid': case 'incompatible': return 'package';
      default: return 'unavailable';
    }
  });
  return <section class="plugin-preview-access" data-plugin-preview-access={kind()} aria-labelledby={titleID}>
    <div class="plugin-preview-access-card">
      <div class="plugin-preview-access-mark" aria-hidden="true">
        <Show when={kind() === 'policy'}><ShieldBan /></Show>
        <Show when={kind() === 'disabled'}><Power /></Show>
        <Show when={kind() === 'package'}><FileWarning /></Show>
        <Show when={kind() === 'unavailable'}><RotateCw /></Show>
      </div>
      <h2 id={titleID}>{i18n.t(`uiCopy.plugin.creation.previewAccess.${kind()}.title`)}</h2>
      <p class="plugin-preview-access-description">{i18n.t(`uiCopy.plugin.creation.previewAccess.${kind()}.description`)}</p>
      <div class="plugin-preview-access-actions">
        <Button size="sm" variant="outline" onClick={props.onDetails}>{i18n.t('uiCopy.plugin.creation.previewAccess.details')}</Button>
      </div>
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
