import { Button, Input, Select } from '@floegence/floe-webapp-core/ui';
import { Check, ChevronDown, Refresh } from '@floegence/floe-webapp-core/icons';
import { For, Show, createSignal, onCleanup, onMount } from 'solid-js';
import type { FlowerNetworkAccess, FlowerNetworkConfig, FlowerNetworkDiagnostic } from '../contracts/flowerSurfaceContracts';
import type { FlowerSettingsCopy } from '../copy';
import { FLOWER_STORED_SECRET_PLACEHOLDER, FlowerFieldLabel, FlowerSettingsNotice, FlowerSubSectionHeader } from './FlowerSettingsPrimitives';

type Draft = FlowerNetworkConfig & { password?: string };
type Profile = Awaited<ReturnType<FlowerNetworkAccess['load']>>;

export function FlowerNetworkSettings(props: { active: boolean; access: FlowerNetworkAccess; copy: FlowerSettingsCopy }) {
  const labels = () => props.copy.network;
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const [confirmed, setConfirmed] = createSignal<Profile>();
  const [draft, setDraft] = createSignal<Draft>({ revision: '', dns: 'system', egress: 'host' });
  const [pending, setPending] = createSignal<'load' | 'test' | 'save'>();
  const [dirty, setDirty] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [error, setError] = createSignal('');
  const [result, setResult] = createSignal<FlowerNetworkDiagnostic>();
  const storedPassword = () => confirmed()?.password_set && confirmed()?.proxy === draft().proxy && confirmed()?.username === draft().username;
  const change = (patch: Partial<Draft>) => {
    if (!props.active || pending()) return;
    setDraft(current => ({ ...current, ...patch }));
    setDirty(true);
    setSaved(false);
    setError('');
    setResult(undefined);
  };
  const run = async (action: 'load' | 'test' | 'save') => {
    if (!props.active || pending() || lifetime.signal.aborted) return;
    setPending(action);
    setSaved(false);
    setError('');
    setResult(undefined);
    try {
      if (action === 'test') {
        const response = await props.access.test(draft(), lifetime.signal);
        if (!lifetime.signal.aborted) setResult(response);
        return;
      }
      const response = action === 'load' ? await props.access.load(lifetime.signal) : await props.access.save(draft(), lifetime.signal);
      if (lifetime.signal.aborted) return;
      const { password_set: _, ...config } = response;
      setConfirmed(response);
      setDraft(config);
      setDirty(false);
      setSaved(action === 'save');
    } catch (reason) {
      if (lifetime.signal.aborted) return;
      const code = (reason as { code?: string })?.code || (reason instanceof Error ? reason.message : '');
      setError(action === 'load' ? labels().profile : labels().error(code));
    } finally {
      if (!lifetime.signal.aborted) setPending(undefined);
    }
  };
  onMount(() => void run('load'));
  const field = (key: 'proxy' | 'username' | 'password' | 'resolver' | 'bootstrap' | 'fake_ranges' | 'domains', label: string, placeholder: string) => (
    <div class="min-w-0">
      <FlowerFieldLabel>{label}</FlowerFieldLabel>
      <Input size="sm" class="w-full" aria-label={label} disabled={!!pending()} value={draft()[key] ?? ''}
        type={key === 'password' ? 'password' : 'text'} autocomplete={key === 'password' ? 'new-password' : 'off'} placeholder={placeholder}
        onInput={event => change({ [key]: event.currentTarget.value, ...((key === 'proxy' || key === 'username') ? { password: undefined } : {}) })} />
    </div>
  );
  return <section hidden={!props.active} inert={!props.active} class="flower-settings-section flower-network-settings" aria-label={labels().title} aria-busy={!!pending()}>
    <FlowerSubSectionHeader title={labels().title} description={labels().description} />
    <Show when={confirmed()}>
      <div class="flower-network-grid">
        <div class="min-w-0">
          <FlowerFieldLabel>{labels().exit}</FlowerFieldLabel>
          <Select ariaLabel={labels().exit} class="h-8 w-full" value={draft().egress} disabled={!!pending()}
            options={[{ value: 'host', label: labels().host }, { value: 'system', label: labels().systemProxy }, { value: 'proxy', label: labels().custom }]}
            onChange={value => value !== draft().egress && change({ egress: value as Draft['egress'], proxy: undefined, username: undefined, password: undefined })} />
        </div>
        <div class="min-w-0">
          <FlowerFieldLabel>{labels().dns}</FlowerFieldLabel>
          <Select ariaLabel={labels().dns} class="h-8 w-full" value={draft().dns} disabled={!!pending()}
            options={[{ value: 'system', label: labels().systemDNS }, { value: 'compatible', label: labels().compatible }, { value: 'doh', label: 'DNS over HTTPS' }]}
            onChange={value => value !== draft().dns && change({ dns: value as Draft['dns'], ...(value === 'system' ? { resolver: undefined, bootstrap: undefined, domains: undefined }
              : { resolver: draft().resolver || 'https://1.1.1.1/dns-query' }) })} />
        </div>
      </div>
      <Show when={draft().egress !== 'host'}><p class="flower-settings-subsection-description">{labels().trusted}</p></Show>
      <Show when={draft().egress === 'proxy'}>
        {field('proxy', labels().proxyURL, 'http://127.0.0.1:8080 · https:// · socks5://')}
        <div class="flower-network-grid">
          {field('username', labels().username, '')}
          {field('password', labels().password, storedPassword() ? FLOWER_STORED_SECRET_PLACEHOLDER : '')}
        </div>
      </Show>
      <Show when={draft().dns !== 'system'}>
        {field('resolver', labels().resolver, 'https://1.1.1.1/dns-query')}
        <p class="flower-settings-subsection-description">{labels().disclosure}</p>
      </Show>
      <details class="flower-network-advanced">
        <summary><ChevronDown aria-hidden="true" />{labels().advanced}</summary>
        <Show when={draft().dns !== 'system'}>
          {field('bootstrap', labels().bootstrap, '1.1.1.1')}
          {field('domains', labels().domains, 'registry.npmjs.org, example.com')}
        </Show>
        {field('fake_ranges', labels().ranges, '198.18.0.0/15, 2001:2::/48')}
      </details>
      <div class="flower-network-footer">
        <span class="text-xs text-muted-foreground">{labels().testTarget} · example.com:443</span>
        <div class="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!!pending()} icon={pending() === 'test' ? Refresh : undefined} onClick={() => void run('test')}>{labels().test}</Button>
          <Button size="sm" disabled={!!pending() || !dirty()} onClick={() => void run('save')}>{pending() === 'save' ? props.copy.autoSave.saving : labels().save}</Button>
        </div>
      </div>
      <Show when={saved()}><p class="text-xs text-muted-foreground" role="status">{props.copy.autoSave.saved}</p></Show>
      <Show when={result()}>{diagnosis => <div role="status" class="flower-network-result">
        <For each={[[labels().isolation, diagnosis().isolated], ['Fake IP', diagnosis().fake_ip], [labels().verified, diagnosis().resolved], ['CONNECT', diagnosis().connected], ['HTTPS', diagnosis().https]] as const}>
          {step => <Show when={step[1]}><span><Check aria-hidden="true" />{step[0]}</span></Show>}
        </For>
        <Show when={diagnosis().error}>{code => <p role="alert" class="text-destructive">{labels().error(code())}</p>}</Show>
      </div>}</Show>
    </Show>
    <Show when={error()}><FlowerSettingsNotice message={error()} retryLabel={props.copy.read.retry} busy={!!pending()} onRetry={() => void run('load')} /></Show>
  </section>;
}
