import { createEffect, on, untrack, createMemo, createSignal, onCleanup, Show } from 'solid-js';
import { useSettingsSearchTarget } from '../../../../../settings_ui/src/settingsSearch';
import { Button, Input, SettingsSection, SettingsList, SettingRow } from '@floegence/floe-webapp-core/ui';
import type { TerminalHistoryRetentionLimits, TerminalHistoryRetentionState } from '@floegence/floeterm-terminal-web/live';
import { useI18n } from '../i18n';
import { fetchLocalApiJSON, LocalApiError } from '../services/localApi';
import { formatTerminalHistoryMemory, parseTerminalHistoryLimits } from '../services/terminalHistoryRetention';
import type { RedevenTerminalTransport } from '../services/terminalTransport';

type Defaults = { supported: boolean; can_manage: boolean; defaults: TerminalHistoryRetentionLimits };
const endpoint = '/_redeven_proxy/api/terminal/history-retention';

export function TerminalHistorySettings(props: { open: boolean; sharedDefaults?: TerminalHistoryRetentionLimits; onDefaultsSaved?: (value: TerminalHistoryRetentionLimits) => void; canManage?: boolean; transport?: Pick<RedevenTerminalTransport, 'historyRetention' | 'configureHistoryRetention'>; sessionId?: string | null; authority?: unknown }) {
  const i18n = useI18n();
  const [defaults, setDefaults] = createSignal<Defaults | null>(null);
  const [current, setCurrent] = createSignal<TerminalHistoryRetentionState | null>(null);
  const [edited, setEdited] = createSignal(false);
  const [lines, setLines] = createSignal('');
  const [memory, setMemory] = createSignal('');
  const [loading, setLoading] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [message, setMessage] = createSignal('');
  const [failed, setFailed] = createSignal(false);
  const [uncertain, setUncertain] = createSignal(false);
  const [confirmation, setConfirmation] = createSignal<{ sessionId: string; limits: TerminalHistoryRetentionLimits } | null>(null);
  let epoch = 0;
  let disposed = false;
  const limits = createMemo(() => parseTerminalHistoryLimits(lines(), memory()));
  const valid = () => defaults()?.supported && limits() !== null && !loading() && !saving() && !uncertain();
  // IMPORTANT: Retained snapshots do not grant current mutation authority.
  // Revocation disables saves without discarding the user's draft.
  const canManageDefaults = () => props.canManage !== false && defaults()?.can_manage;
  const setDraft = (value: TerminalHistoryRetentionLimits) => {
    setConfirmation(null);
    setLines(value.max_lines === null ? '' : String(value.max_lines));
    setMemory(formatTerminalHistoryMemory(value.max_bytes));
    setEdited(false);
  };
  createEffect(on(() => props.sharedDefaults, saved => {
    if (!saved) return;
    setDefaults(previous => previous ? { ...previous, defaults: saved } : null);
    if (!edited()) setDraft(saved);
  }));
  const load = async (sessionId: string | null | undefined) => {
    const request = ++epoch;
    const before = props.sharedDefaults;
    setLoading(true); setFailed(false); setMessage(''); setConfirmation(null); setDefaults(null); setCurrent(null);
    const [saved, session] = await Promise.allSettled([
      fetchLocalApiJSON<Defaults>(endpoint, { method: 'GET' }),
      sessionId ? props.transport?.historyRetention ? props.transport.historyRetention(sessionId) : fetchLocalApiJSON<TerminalHistoryRetentionState>(endpoint + '?session_id=' + encodeURIComponent(sessionId), { method: 'GET' }) : Promise.resolve(null),
    ]);
    if (request !== epoch) return;
    setLoading(false);
    if (saved.status === 'fulfilled' && saved.value.supported) {
      const latest = props.sharedDefaults !== before && props.sharedDefaults ? props.sharedDefaults : saved.value.defaults;
      setDefaults({ ...saved.value, defaults: latest });
      setDraft(latest);
      setUncertain(false);
    } else {
      const error = saved.status === 'rejected' ? saved.reason : null;
      setFailed(true);
      setMessage(i18n.t((saved.status === 'fulfilled' || error instanceof LocalApiError && [404, 501].includes(error.status)) ? 'terminal.settings.historyUnavailable' : 'terminal.settings.historyLoadFailed'));
      return;
    }
    if (session.status === 'fulfilled') setCurrent(session.value);
    else { setFailed(true); setMessage(i18n.t('terminal.settings.historyLoadFailed')); }
  };
  createEffect(() => {
    const open = props.open, id = props.sessionId;
    if (open) untrack(() => { void load(id); });
    else { epoch += 1; setConfirmation(null); }
  });
  createEffect(on(() => [props.authority, props.transport, props.canManage], () => { setConfirmation(null); }));
  onCleanup(() => { disposed = true; epoch += 1; });
  const save = async (target: 'defaults' | 'current') => {
    const selected = target === 'current' ? confirmation() : null;
    const value = selected?.limits ?? limits();
    if (!valid() || !value || (target === 'defaults' && !canManageDefaults())
      || (target === 'current' && (!current() || !props.transport?.configureHistoryRetention || !selected || selected.sessionId !== props.sessionId))) return;
    const request = epoch;
    setSaving(true); setMessage(''); setFailed(false); setConfirmation(null);
    try {
      if (target === 'defaults') {
        const saved = await fetchLocalApiJSON<TerminalHistoryRetentionLimits>(endpoint, { method: 'PUT', body: JSON.stringify({ limits: value }) });
        if (!disposed) props.onDefaultsSaved?.(saved);
        if (request === epoch) {
          setDefaults(previous => previous ? { ...previous, defaults: saved } : null);
          setDraft(saved);
        } else if (!disposed && props.open) await load(props.sessionId);
      } else {
        const result = await props.transport!.configureHistoryRetention!(selected!.sessionId, value);
        if (request === epoch) setCurrent(result);
      }
      if (request === epoch) setMessage(i18n.t(target === 'defaults' ? 'terminal.settings.historySaved' : 'terminal.settings.historyApplied'));
    } catch {
      // A session switch may have read defaults before this mutation settled.
      // Only a new read after the uncertain outcome can permit another change.
      if (!disposed) {
        epoch += 1;
        setLoading(false); setConfirmation(null);
        setFailed(true); setUncertain(true); setMessage(i18n.t('terminal.settings.historyChangeUnknown'));
      }
    } finally { setSaving(false); }
  };
  const displayLimits = (value: TerminalHistoryRetentionLimits, effective: boolean) => {
    if (!effective && value.max_lines === null && value.max_bytes === null) return i18n.t('terminal.settings.historyDefault');
    const empty = effective ? '∞' : i18n.t('terminal.settings.historyDefault');
    return i18n.t('terminal.settings.historyEffective', {
      lines: value.max_lines === null ? empty : String(value.max_lines),
      memory: value.max_bytes === null ? empty : formatTerminalHistoryMemory(value.max_bytes),
    });
  };
  let historySection!: HTMLElement;
  useSettingsSearchTarget('terminal', 'history', () => historySection);
  return <SettingsSection ref={historySection} title={i18n.t('terminal.settings.historyTitle')} description={i18n.t('terminal.settings.historyDescription')} aria-busy={loading() || saving()} data-terminal-history-settings>
    <Show when={defaults()?.supported}>
      <SettingsList>
        <SettingRow title={i18n.t('terminal.settings.historyLines')} control={
          <Input aria-label={i18n.t('terminal.settings.historyLines')} class="w-full sm:w-48" type="text" inputmode="numeric" value={lines()} disabled={saving()} placeholder={i18n.t('terminal.settings.historyDefault')}
            onInput={event => { setEdited(true); setLines(event.currentTarget.value); setConfirmation(null); }} aria-invalid={limits() === null} />
        } />
        <SettingRow title={i18n.t('terminal.settings.historyMemory')} control={
          <Input aria-label={i18n.t('terminal.settings.historyMemory')} class="w-full sm:w-48" type="text" inputmode="decimal" value={memory()} disabled={saving()} placeholder={i18n.t('terminal.settings.historyDefault')}
            onInput={event => { setEdited(true); setMemory(event.currentTarget.value); setConfirmation(null); }} aria-invalid={limits() === null} />
        } />
      </SettingsList>
      <Show when={limits() === null}><p role="alert" class="text-xs text-destructive">{i18n.t('terminal.settings.historyInvalid')}</p></Show>
      <SettingsList>
        <SettingRow title={i18n.t('settingsDesign.newSessionScope')} description={displayLimits(defaults()!.defaults, false)} control={
          <Button size="sm" variant="outline" class="h-auto min-h-8 whitespace-normal text-center" disabled={!valid() || !canManageDefaults()} onClick={() => void save('defaults')}>{i18n.t('terminal.settings.historySaveDefaults')}</Button>
        } />
        <Show when={props.sessionId}>
          <SettingRow class="terminal-history-effective" title={i18n.t('settingsDesign.currentScope')} description={current() ? displayLimits(current()!.effective, true) : i18n.t('runtimeStatus.unknown')}
            control={
              <Button size="sm" variant="outline" class="h-auto min-h-8 whitespace-normal text-center" disabled={!valid() || !current() || !props.transport?.configureHistoryRetention}
                onClick={() => setConfirmation({ sessionId: props.sessionId!, limits: limits()! })}>{i18n.t('terminal.settings.historyApplyCurrent')}</Button>
            } />
        </Show>
      </SettingsList>
      <Show when={!canManageDefaults()}><p class="text-xs text-muted-foreground">{i18n.t('terminal.settings.historyAdminOnly')}</p></Show>
    </Show>
    <Show when={props.sessionId && !props.transport?.configureHistoryRetention}><p class="text-xs text-muted-foreground">{i18n.t('terminal.settings.historyAttachmentRequired')}</p></Show>
    <Show when={confirmation()}><div role="alert" class="space-y-2 rounded-md border border-border p-3">
      <p class="text-xs">{i18n.t('terminal.settings.historyConfirm')}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="primary" class="h-auto min-h-8 whitespace-normal text-center" onClick={() => void save('current')}>{i18n.t('terminal.settings.historyApplyCurrent')}</Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirmation(null)}>{i18n.t('common.actions.cancel')}</Button>
      </div>
    </div></Show>
    <Show when={message()}><p role={failed() ? 'alert' : 'status'} class="text-xs" classList={{ 'text-destructive': failed() }}>{message()}</p></Show>
    <Show when={failed()}><Button size="sm" variant="outline" disabled={loading() || saving()} onClick={() => void load(props.sessionId)}>{i18n.t('terminal.settings.historyReload')}</Button></Show>
  </SettingsSection>;
}
