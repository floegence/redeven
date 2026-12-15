import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { For, Show, createEffect, createResource, createSignal, onCleanup } from 'solid-js';
import { useI18n } from '../../i18n';
import { fetchSessionJSON } from '../../services/sessionHTTP';
import { SettingRow, SettingsList, SettingsSection } from './SettingsPrimitives';

type ProfileView = {
  host: boolean;
  eligible: boolean;
  linked: boolean;
  links?: { id: string; revision: string; label: string }[];
  code?: string;
  member?: string;
  expires_at_unix_ms?: number;
};

export function PreferenceProfileSettings() {
  const i18n = useI18n();
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const path = '/_redeven_proxy/api/preference-profile';
  const [profile, { refetch }] = createResource(() => fetchSessionJSON<ProfileView>(path, { signal: lifetime.signal }));
  const [code, setCode] = createSignal('');
  const [review, setReview] = createSignal<{ code: string; member: string; expires: number }>();
  let inputRevision = 0;
  const editCode = (value: string) => {
    inputRevision += 1;
    setCode(value.trim());
    setReview(undefined);
    setFailed(false);
  };
  const [issued, setIssued] = createSignal<ProfileView>();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  createEffect(() => {
    const current = review();
    if (!current) return;
    const timer = window.setTimeout(() => {
      setReview(undefined);
      setFailed(true);
    }, current.expires - Date.now());
    onCleanup(() => window.clearTimeout(timer));
  });
  async function act(action: 'request' | 'review' | 'approve' | 'unlink', input: Record<string, string> = {}) {
    if (busy()) return;
    const revision = inputRevision;
    if (action === 'approve') {
      const current = review();
      if (!current || current.code !== code() || current.expires <= Date.now()) {
        setReview(undefined);
        setFailed(true);
        return;
      }
      input = { code: current.code };
    }
    setReview(undefined);
    setBusy(true);
    setFailed(false);
    try {
      const result = await fetchSessionJSON<ProfileView>(path, { method:'POST', signal:lifetime.signal, body:JSON.stringify({ action, ...input }) });
      if (lifetime.signal.aborted) return;
      if (action === 'review') {
        if (revision !== inputRevision || input.code !== code()) return;
        const expires = result.expires_at_unix_ms;
        if (result.member && expires && expires > Date.now()) setReview({ code: input.code, member: result.member, expires });
        else setFailed(true);
        return;
      }
      if (action === 'request') setIssued(result);
      else { if (revision === inputRevision) setCode(''); setIssued(undefined); }
      await refetch();
    } catch { if (!lifetime.signal.aborted && (action !== 'review' || revision === inputRevision)) setFailed(true); }
    finally { setBusy(false); }
  }
  const state = () => profile.error ? undefined : profile();
  return <Show when={profile.error || state()?.host || state()?.eligible}>
    <SettingsSection title={i18n.t('profileLink.title')}><SettingsList>
      <Show when={!profile.error} fallback={<Button onClick={() => void refetch()}>{i18n.t('common.actions.retry')}</Button>}>
        <p class="px-3 py-2 text-sm text-muted-foreground">{i18n.t('profileLink.detail')}</p>
        <Show when={state()?.host} fallback={<>
          <Show when={state()?.linked} fallback={<SettingRow title={i18n.t('profileLink.request')} control={<Button disabled={busy()} onClick={() => void act('request')}>{i18n.t('profileLink.code')}</Button>} />}>
            <SettingRow title={i18n.t('profileLink.linked')} control={<Button disabled={busy()} onClick={() => void act('unlink')}>{i18n.t('profileLink.unlink')}</Button>} />
          </Show>
          <Show when={issued()?.code && !state()?.linked}><div class="select-text break-all px-3 py-2" role="status"><code>{issued()?.code}</code><p class="text-sm">{i18n.t('profileLink.expires', { time: new Date(issued()!.expires_at_unix_ms!).toLocaleTimeString(i18n.locale()) })}</p><Button disabled={busy()} onClick={() => void refetch()}>{i18n.t('common.actions.refresh')}</Button></div></Show>
        </>}>
          <SettingRow title={i18n.t('profileLink.request')} control={<div class="flex flex-wrap gap-2">
            <Input aria-label={i18n.t('profileLink.code')} autocomplete="off" value={code()} onInput={event => editCode(event.currentTarget.value)} />
            <Button disabled={busy() || !code()} onClick={() => void act('review',{code:code()})}>{i18n.t('profileLink.review')}</Button></div>} />
          <Show when={review()}>{current => <SettingRow title={current().member}
            description={i18n.t('profileLink.reviewExpires', { time: new Date(current().expires).toLocaleTimeString(i18n.locale()) })}
            control={<Button disabled={busy()} onClick={() => void act('approve')}>{i18n.t('profileLink.approve')}</Button>} />}</Show>
          <For each={state()?.links}>{link => <SettingRow title={link.label} control={<Button disabled={busy()} onClick={() => void act('unlink',{id:link.id, revision:link.revision})}>{i18n.t('profileLink.unlink')}</Button>} />}</For>
        </Show>
      </Show>
      <Show when={failed()}><p role="alert" class="px-3 py-2 text-sm">{i18n.t('profileLink.failed')}</p></Show>
    </SettingsList></SettingsSection>
  </Show>;
}
