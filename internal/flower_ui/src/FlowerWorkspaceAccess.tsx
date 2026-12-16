import { For, Show, createSignal, createUniqueId, onMount, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { requiresProcessStop } from './sandboxPermissions';
import { ConfirmDialog, Dialog } from '@floegence/floe-webapp-core/ui';
import { AlertCircle, Eye, Folder, FolderOpen, Globe, Pencil, Plus, Refresh, ShieldCheck, Trash } from '@floegence/floe-webapp-core/icons';
import { FolderLock, GlobeLock } from 'lucide-solid';
import type { FlowerWorkspaceAccess, FlowerWorkspaceGrant } from './contracts/flowerSurfaceContracts';
import { FlowerAccessHint } from './FlowerAccessHint';
import type { FlowerSurfaceCopy } from './copy';

const grantIcons = { read: Eye, write: Pencil, connect: Globe };

export function FlowerWorkspaceAccessDialog(props: Readonly<{
  threadID: string;
  access: FlowerWorkspaceAccess;
  copy: FlowerSurfaceCopy;
  renderPicker?: (select: (path: string) => void, close: () => void) => JSX.Element;
  close: () => void;
}>) {
  const [view, setView] = createSignal<Awaited<ReturnType<FlowerWorkspaceAccess>>>();
  const [picking, setPicking] = createSignal(false);
  const [stopChange, setStopChange] = createSignal<Parameters<FlowerWorkspaceAccess>[1]>();
  const [busy, setBusy] = createSignal(false);
  const [failure, setFailure] = createSignal<'load' | 'add' | 'change'>();
  const [value, setValue] = createSignal('');
  const [kind, setKind] = createSignal<FlowerWorkspaceGrant['kind']>('read');
  const copy = () => props.copy.settings;
  const labels = () => ({ read: copy().workspaceRead, write: copy().workspaceWrite, connect: copy().workspaceConnect });
  const fieldLabel = () => kind() === 'connect' ? copy().workspaceNetworkTarget : copy().workspacePath;
  const id = createUniqueId();
  let heading: HTMLHeadingElement | undefined;
  let input: HTMLInputElement | undefined;
  let pickerButton: HTMLButtonElement | undefined;
  const request = async (change?: Parameters<FlowerWorkspaceAccess>[1]) => {
    if (busy()) return;
    setBusy(true);
    setFailure(undefined);
    try {
      setView(await props.access(props.threadID, change));
      if (change?.action === 'add') setValue('');
    } catch (error) {
      if (change && !change.stop_incompatible_processes && requiresProcessStop(error)) {
        setStopChange(change);
        return;
      }
      setFailure(!change ? 'load' : change.action === 'add' ? 'add' : 'change');
    } finally {
      setBusy(false);
      if (change?.action === 'add' && input?.isConnected) input.focus({ preventScroll: true });
      else if (change) heading?.focus({ preventScroll: true });
    }
  };
  const refresh = () => <button type="button" class="flower-workspace-reload" disabled={busy()} onClick={() => void request()}>
    <Refresh aria-hidden="true" />{copy().workspaceRefresh}
  </button>;
  onMount(() => { void request(); });
  return <>
    <ConfirmDialog bodyDescription={copy().sandboxStopDescription} open={!!stopChange()} onOpenChange={open => { if (!open) setStopChange(undefined); }}
      title={copy().workspaceManage} confirmText={copy().sandboxStop} variant="destructive" onConfirm={() => {
        const change = stopChange();
        setStopChange(undefined);
        if (change) void request({ ...change, stop_incompatible_processes: true });
      }} />
    <Dialog open onOpenChange={open => { if (!open && !picking()) props.close(); }} title={copy().workspaceManage}
      closeLabel={props.copy.computer.close} presentation="dialog" class="flower-workspace-dialog">
      <div class="flower-workspace-body" aria-busy={busy()}>
        <Show when={view()} fallback={<Show when={!failure()}><div role="status">{props.copy.threadList.working}</div></Show>}>
          {current => <>
            <Show when={current().available} fallback={
              <div class="flower-workspace-alert" role="alert"><AlertCircle aria-hidden="true" /><span>{copy().workspaceUnavailable}</span>{refresh()}</div>
            }>
              <div class="flower-workspace-status" role="status">
                <div><ShieldCheck aria-hidden="true" /><span><strong>{copy().workspaceActive}</strong>{current().backend}</span></div>
                <div><GlobeLock aria-hidden="true" /><span><strong>{copy().workspaceConnect}</strong>
                  {current().grants.some(grant => grant.kind === 'connect') ? copy().workspaceRestricted : copy().workspaceOffline}
                </span></div>
              </div>
            </Show>
            <div class="flower-workspace-roots">
              <Show when={current().directory !== current().scratch}>
                <div><Folder aria-hidden="true" /><span>{copy().workspaceProject}<code dir="ltr">{current().directory}</code></span></div>
              </Show>
              <div><FolderLock aria-hidden="true" /><span>{copy().workspaceScratch}<code dir="ltr">{current().scratch}</code></span></div>
            </div>
            <section class="flower-workspace-extra" aria-labelledby={`${id}-heading`}>
              <div class="flower-workspace-extra-heading">
                <h3 ref={heading} tabIndex={-1} id={`${id}-heading`}><FlowerAccessHint text={copy().workspaceLifetime}>{copy().workspaceTemporary}</FlowerAccessHint></h3>
                <Show when={current().grants.length > 1}>
                  <button type="button" disabled={busy()} onClick={() => void request({ action: 'clear' })}>{copy().workspaceClear}</button>
                </Show>
              </div>
              <div class="flower-workspace-grants" aria-live="polite" aria-relevant="all">
                <For each={current().grants}>{grant => <div class="flower-workspace-grant" data-kind={grant.kind}>
                  <span><Dynamic component={grantIcons[grant.kind]} aria-hidden="true" />{labels()[grant.kind]}</span>
                  <code dir="ltr">{grant.value}</code>
                  <button type="button" disabled={busy()} title={copy().workspaceRemove}
                    aria-label={`${copy().workspaceRemove} ${labels()[grant.kind]} ${grant.value}`}
                    onClick={() => void request({ action: 'remove', grant })}><Trash aria-hidden="true" /></button>
                </div>}</For>
              </div>
              <Show when={current().available}>
                <form onSubmit={event => {
                  event.preventDefault();
                  if (value().trim()) void request({ action: 'add', grant: { kind: kind(), value: value().trim() } });
                }}>
                  <div class="flower-workspace-kinds" role="radiogroup" aria-labelledby={`${id}-heading`}>
                    <For each={['read', 'write', 'connect'] as const}>{option => <label>
                      <input class="flower-visually-hidden" type="radio" name={id} value={option} disabled={busy()}
                        checked={kind() === option} onChange={() => {
                          if ((kind() === 'connect') !== (option === 'connect')) setValue('');
                          setKind(option);
                          setFailure(undefined);
                        }} />
                      <Dynamic component={grantIcons[option]} aria-hidden="true" />{labels()[option]}
                    </label>}</For>
                  </div>
                  <div class="flower-workspace-entry">
                    <div class="flower-workspace-field">
                      <input ref={input} type="text" dir="ltr" aria-label={`${labels()[kind()]} · ${fieldLabel()}`}
                        disabled={busy()} spellcheck={false} autocapitalize="off" autocomplete="off"
                        placeholder={kind() === 'connect' ? 'registry.npmjs.org:443' : fieldLabel()} value={value()}
                        onInput={event => { setValue(event.currentTarget.value); setFailure(undefined); }} />
                      <Show when={kind() !== 'connect' && props.renderPicker}>
                        <button ref={pickerButton} type="button" disabled={busy()} aria-haspopup="dialog" title={props.copy.chat.workingDirPickerTitle}
                          aria-label={props.copy.chat.workingDirPickerTitle} onClick={() => setPicking(true)}><FolderOpen aria-hidden="true" /></button>
                      </Show>
                    </div>
                    <button type="submit" disabled={busy() || !value().trim()}>
                      <Plus aria-hidden="true" />{copy().workspaceAdd}
                    </button>
                  </div>
                </form>
              </Show>
            </section>
          </>}
        </Show>
        <Show when={failure()}><div class="flower-workspace-alert" role="alert">
          <AlertCircle aria-hidden="true" /><span>{failure() === 'add' ? copy().workspaceError : failure() === 'change' ? copy().workspaceChangeError : copy().workspaceRefreshError}</span>
          <Show when={!view() || view()?.available}>{refresh()}</Show>
        </div></Show>
      </div>
    </Dialog>
    <Show when={picking() && props.renderPicker} keyed>{render => render(path => {
      setValue(path);
      setFailure(undefined);
      setPicking(false);
      queueMicrotask(() => input?.focus({ preventScroll: true }));
    }, () => {
      setPicking(false);
      queueMicrotask(() => pickerButton?.focus({ preventScroll: true }));
    })}</Show>
  </>;
}
