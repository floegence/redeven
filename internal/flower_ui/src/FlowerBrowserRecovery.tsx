import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { Refresh, Settings } from '@floegence/floe-webapp-core/icons';
import { Button } from '@floegence/floe-webapp-core/ui';
import type { FlowerActivityItem, FlowerComputerInventory, FlowerComputerManagement } from './contracts/flowerSurfaceContracts';
import type { FlowerComputerCopy } from './computerUseCopy';
import { FlowerComputerBrandIcon } from './FlowerComputerIdentity';

export function browserFailureSource(item: FlowerActivityItem) {
  if (item.status !== 'error') return;
  const source = item.target_refs?.find(ref => ref.kind === 'computer_browser_source')?.resource_ref;
  if (source === 'system' || source === 'managed') return source;
}

// Discovery is read-only. Only an explicit selection can bind an existing page.
// The question and its response remain owned by the composer.
export function FlowerBrowserRecovery(props: {
  threadID: string; promptID: string; management?: FlowerComputerManagement; copy: FlowerComputerCopy;
  mutable: boolean; revision: number; settings: (connected: boolean) => void;
  continueLabel?: string; onContinue?: () => void;
}) {
  const [inventory, setInventory] = createSignal<FlowerComputerInventory>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [choice, setChoice] = createSignal('');
  const pages = createMemo(() => inventory()?.candidates.filter(c => c.kind === 'browser.connected' && !c.new_tab) ?? []);
  const connected = () => !!inventory()?.candidates.some(c => c.kind === 'browser.connected' && ['ready', 'in_use', 'user_control', 'permission_required'].includes(c.state));
  const current = () => pages().find(c => c.target_id && c.target_id === inventory()?.current_target_id);
  const ready = () => inventory()?.current_target_id
    ? current()?.state === 'ready' && !current()?.requires_reselection
    : !!inventory()?.candidates.some(c => c.kind === 'browser.connected' && c.state === 'ready' && !c.requires_reselection);
  const detail = () => {
    if (error()) return error();
    if (!inventory()) return busy() ? props.copy.checking : props.copy.connectionHint;
    if (!connected()) {
      // A profile was found but its tabs could not be read. Only an empty
      // system inventory confirms that there is no connection to offer.
      return inventory()?.candidates.some(c => c.kind === 'browser.connected') ? props.copy.loadFailed : props.copy.chromeOffline;
    }
    const page = current();
    if (page?.state === 'permission_required' || !page && !ready() && inventory()?.candidates.some(c => c.kind === 'browser.connected' && c.state === 'permission_required')) return props.copy.permissionRequired;
    if (!page) return inventory()?.current_target_id ? props.copy.currentMissing : props.copy.automatic;
    if (page.state === 'in_use') return props.copy.inUse;
    if (page.state === 'user_control') return props.copy.waitingControl;
    if (page.requires_reselection) return props.copy.switchTarget;
    return page.title || page.display_name;
  };
  let epoch = 0, retry = 0, pending = false, timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = async (select = false, resume = false) => {
    const management = props.management;
    if (!management || !props.threadID || document.hidden) return;
    if (busy()) { pending = true; return; }
    const owner = epoch, threadID = props.threadID, expected = inventory()?.current_target_id;
    const resumeAction = resume ? props.onContinue : undefined;
    clearTimeout(timer);
    setBusy(true); setError('');
    try {
      let selected: string | undefined;
      if (select) {
        const page = pages().find(c => c.candidate_ref === choice() && c.state === 'ready');
        if (!props.mutable || !page) return;
        const target = await management.selectCandidate(threadID, page.candidate_ref, 'system');
        if (epoch !== owner) return;
        if (!target.ready || target.kind !== 'browser.connected' || page.target_id && target.id !== page.target_id) throw new Error();
        selected = target.id;
      }
      const snapshot = await management.listCandidates(threadID, 'system');
      if (epoch !== owner) return;
      setInventory(snapshot);
      const exact = current();
      if (!pages().some(c => c.state === 'ready' && c.candidate_ref === choice())) {
        setChoice(exact?.requires_reselection && exact.state === 'ready' ? exact.candidate_ref : '');
      }
      if (selected && (selected !== exact?.target_id || !ready())) setError(props.copy.selectionFailed);
      if (resume && snapshot.current_target_id !== expected) setError(props.copy.selectionFailed);
      else if (resume && props.mutable && ready() && !pending && !document.hidden) resumeAction?.();
    } catch {
      if (owner === epoch) { setError(select ? props.copy.selectionFailed : props.copy.loadFailed); setInventory(undefined); setChoice(''); }
    } finally {
      if (owner === epoch) {
        setBusy(false);
        if (pending) { pending = false; void refresh(); }
        else if (!connected() && !select && retry < 5) timer = setTimeout(() => void refresh(), 1000 * 2 ** retry++);
      }
    }
  };
  createEffect(on([() => props.threadID, () => props.promptID, () => props.management], () => {
    epoch++; retry = 0; pending = false; setInventory(undefined); setChoice(''); setError(''); setBusy(false);
    const check = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('focus', check); document.addEventListener('visibilitychange', check);
    check();
    onCleanup(() => {
      epoch++; clearTimeout(timer);
      window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check);
    });
  }));
  createEffect(on(() => props.revision, () => { retry = 0; void refresh(); }, { defer: true }));
  return <div class="flower-browser-recovery" data-browser-recovery="system" data-ready={ready()} aria-busy={busy()}>
    <FlowerComputerBrandIcon kind="chrome" />
    <div class="flower-browser-recovery-copy" role="status">
      <strong><span class="flower-browser-status" aria-hidden="true" />{props.copy.chromeTitle}{connected() ? ' · ' + props.copy.connected : ''}</strong>
      <span title={detail()}>{detail()}</span>
    </div>
    <Show when={props.management}><Button variant="ghost" size="icon" icon={Refresh} aria-label={props.copy.retryConnection} title={props.copy.retryConnection} disabled={busy()} onClick={() => { retry = 0; void refresh(); }} /></Show>
    <Button size="sm" variant="secondary" icon={Settings} data-browser-settings="system" onClick={() => props.settings(connected())}>{connected() ? props.copy.browserSettings : props.copy.connectionTitle}</Button>
    <Show when={props.mutable && connected() && !ready() && pages().some(c => c.state === 'ready')}>
      <div class="flower-browser-recovery-pages">
        <select aria-label={props.copy.switchTarget} disabled={busy()} onChange={e => setChoice(e.currentTarget.value)}>
          <option value="" selected={!choice()}>{props.copy.switchTarget}</option>
          <For each={pages()}>{page => <option value={page.candidate_ref} selected={choice() === page.candidate_ref} disabled={page.state !== 'ready'}>
            {[page.requires_reselection ? props.copy.currentTarget : '', page.profile_name, page.title || page.display_name, page.url].filter(Boolean).join(' · ')}
          </option>}</For>
        </select>
        <Button size="sm" variant={props.onContinue ? 'primary' : 'secondary'} disabled={busy() || !choice()} onClick={() => void refresh(true)}>{props.copy.confirmTarget}</Button>
      </div>
    </Show>
    <Show when={props.onContinue && props.management && ready()}><Button size="sm" disabled={!props.mutable || busy()} onClick={() => void refresh(false, true)}>{props.continueLabel}</Button></Show>
  </div>;
}
