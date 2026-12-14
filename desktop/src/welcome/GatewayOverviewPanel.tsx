import { For, Show, createEffect, createMemo, on, type JSX } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Check, ChevronDown, ChevronRight, Globe, Monitor, Settings, Shield, Terminal } from '@floegence/floe-webapp-core/icons';
import type { DesktopGatewaySource } from '../shared/desktopGateway';
import type { DesktopI18n } from '../shared/i18n';
import { createGatewayClipboard, GatewayCopyButton } from './GatewayCopyButton';
import { EnvironmentStatusIndicator } from './environmentCardPrimitives';

export function GatewayOverviewPanel(props: Readonly<{
  gateway?: DesktopGatewaySource;
  i18n: DesktopI18n;
  available: boolean;
  hostManaged: boolean;
  canManage: boolean;
  action: JSX.Element;
  saved: boolean;
  onNetwork: () => void;
  onClients: () => void;
  onRuntimes: () => void;
  onConnectRuntime: () => void;
}>) {
  const text = (key: Parameters<DesktopI18n['t']>[0]) => props.i18n.t(key);
  const addresses = createMemo(() => {
    const gateway = props.gateway;
    if (gateway?.endpoints?.length) return gateway.endpoints.map(endpoint => endpoint.address);
    return gateway?.gateway_url ? [gateway.gateway_url] : [];
  });
  const { copy, copied, failed, reset } = createGatewayClipboard();
  createEffect(on(() => props.gateway?.connection_id, reset));
  const copyControl = (value: string, label: string) => (
    <GatewayCopyButton label={label} copiedLabel={text('environmentCenter.copied')}
      copied={copied() === value} onCopy={() => void copy(value, value)} />
  );
  return <div class="redeven-gateway-overview">
    <div class="redeven-gateway-section-heading">
      <h3>{text('gatewayExperience.overview')}</h3>{props.action}
    </div>
    <Show when={props.saved}><p role="status" class="redeven-gateway-saved"><Check aria-hidden="true" />{text('gatewayWorkspace.connectionSaved')}</p></Show>
    <section class="redeven-gateway-address-summary">
      <div class="redeven-gateway-address-heading">
        <Globe aria-hidden="true" /><h4>{text('gatewayJoin.address')}</h4>
        <Show when={props.hostManaged}>
          <Button size="sm" variant={addresses().length ? 'ghost' : 'default'} icon={Settings}
            disabled={!props.available} onClick={props.onNetwork}>
            {text(addresses().length ? 'gatewayWorkspace.editAddress' : 'gatewayWorkspace.setAddress')}
          </Button>
        </Show>
      </div>
      <For each={addresses()} fallback={<p class="redeven-gateway-help">{text('gatewayWorkspace.addressMissing')}</p>}>
        {address => <div class="redeven-gateway-origin">
          <strong>{address}</strong>
          {copyControl(address, `${text('gatewayJoin.copyAddress')} · ${address}`)}
        </div>}
      </For>
      <Show when={props.hostManaged}>
        <div class="redeven-gateway-overview-actions">
          <Button size="sm" variant={addresses().length ? 'default' : 'outline'} icon={Monitor} disabled={!props.canManage} onClick={props.onClients}>{text('gatewayExperience.connectClient')}</Button>
          <Button size="sm" variant="outline" icon={Terminal} data-gateway-add-environment disabled={!props.canManage} onClick={props.onConnectRuntime}>{text('gatewayExperience.connectRuntime')}</Button>
        </div>
      </Show>
    </section>
    <section class="redeven-gateway-overview-runtime-section">
      <button type="button" class="redeven-gateway-members-link" aria-label={text('environmentCenter.viewEnvironments')} onClick={props.onRuntimes}>
        {text('gatewayClients.runtimes')}<span class="redeven-gateway-count">{props.gateway?.environments.length ?? 0}</span>
        <ChevronRight aria-hidden="true" />
      </button>
      <Show when={props.gateway?.environments.length} fallback={<div class="redeven-gateway-quiet-empty"><Terminal aria-hidden="true" /><span>{text('gatewayWorkspace.emptyRuntimes')}</span></div>}>
        <ul class="redeven-gateway-overview-members">
          <For each={props.gateway?.environments}>{member => <li>
            <span class="redeven-gateway-item-name"><Terminal aria-hidden="true" /><strong>{member.display_name}</strong></span>
            <EnvironmentStatusIndicator tone={member.connected ? 'success' : 'neutral'}>{text(member.connected ? 'gatewayMembers.connected' : 'gatewayMembers.offline')}</EnvironmentStatusIndicator>
          </li>}</For>
        </ul>
      </Show>
    </section>
    <details class="redeven-gateway-identity-details redeven-gateway-disclosure">
      <summary><Shield aria-hidden="true" /><span>{text('gatewayWorkspace.identityDetails')}</span><ChevronDown aria-hidden="true" /></summary>
      <div><code>{props.gateway?.identity_fingerprint || '—'}</code>
        <Show when={props.gateway?.identity_fingerprint} keyed>{value => copyControl(value, text('common.copy'))}</Show>
      </div>
    </details>
    <span class="sr-only" role="status">{copied() && text('environmentCenter.copied')}</span>
    <Show when={failed()}><p role="alert" class="text-sm text-destructive">{text('gatewayJoin.copyFailed')}</p></Show>
  </div>;
}
