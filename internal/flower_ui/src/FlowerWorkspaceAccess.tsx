import { For, Show, createSignal, onMount, type JSX } from 'solid-js';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import { AlertCircle, Folder, Globe, ShieldCheck, Trash } from '@floegence/floe-webapp-core/icons';
import type { FlowerWorkspaceAccess, FlowerWorkspaceGrant } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';

export function FlowerWorkspaceAccessDialog(props: Readonly<{
  threadID: string;
  access: FlowerWorkspaceAccess;
  copy: FlowerSurfaceCopy;
  renderPicker?: (select: (path: string) => void, close: () => void) => JSX.Element;
  close: () => void;
}>) {
  const [view, setView] = createSignal<Awaited<ReturnType<FlowerWorkspaceAccess>>>();
  const [picking, setPicking] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [value, setValue] = createSignal('');
  const [kind, setKind] = createSignal<FlowerWorkspaceGrant['kind']>('read');
  const copy = () => props.copy.settings;
  const labels = () => ({ read: copy().workspaceRead, write: copy().workspaceWrite, connect: copy().workspaceConnect });
  const request = async (change?: Parameters<FlowerWorkspaceAccess>[1]) => {
    if (busy()) return;
    setBusy(true);
    setFailed(false);
    try {
      const next = await props.access(props.threadID, change);
      setView(next);
      if (change?.action === 'add') setValue('');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  onMount(() => { void request(); });
  return <>
  <Dialog open onOpenChange={open => { if (!open) props.close(); }} title={copy().workspaceManage}
    closeLabel={props.copy.computer.close} presentation="dialog" class="flower-workspace-dialog">
    <div class="flower-workspace-body" aria-busy={busy()}>
      <Show when={view()} fallback={<div role="status">{failed() ? copy().workspaceUnavailable : props.copy.threadList.working}</div>}>
        {current => <>
          <div class="flower-workspace-status" data-available={current().available} role="status">
            <Show when={current().available} fallback={<><AlertCircle />{copy().workspaceUnavailable}</>}>
              <ShieldCheck />{current().backend}
            </Show>
          </div>
          <div class="flower-workspace-roots">
            <For each={[...new Set([current().directory, current().scratch])]}>{path =>
              <div><Folder /><span>{path === current().scratch ? copy().workspaceScratch : copy().permissionTypes.workspace.label}<code>{path}</code></span></div>
            }</For>
          </div>
          <p>{copy().workspaceLifetime}</p>
          <For each={current().grants}>{grant => <div class="flower-workspace-grant">
            <Show when={grant.kind === 'connect'} fallback={<Folder />}><Globe /></Show>
            <span>{labels()[grant.kind]}<code>{grant.value}</code></span>
            <Button variant="ghost" size="sm" disabled={busy()} aria-label={`${copy().workspaceRemove} ${grant.value}`}
              onClick={() => void request({ action: 'remove', grant })}><Trash /></Button>
          </div>}</For>
          <form onSubmit={event => {
            event.preventDefault();
            if (value().trim()) void request({ action: 'add', grant: { kind: kind(), value: value().trim() } });
          }}>
            <select aria-label={copy().workspaceManage} value={kind()} disabled={busy()}
              onChange={event => { setKind(event.currentTarget.value as FlowerWorkspaceGrant['kind']); setValue(''); setFailed(false); }}>
              <option value="read">{labels().read}</option><option value="write">{labels().write}</option><option value="connect">{labels().connect}</option>
            </select>
            <input aria-label={labels()[kind()]} disabled={busy()} spellcheck={false} autocapitalize="off" autocomplete="off"
              placeholder={kind() === 'connect' ? 'registry.npmjs.org:443' : '/…'} value={value()} onInput={event => setValue(event.currentTarget.value)} />
            <Show when={kind() !== 'connect' && props.renderPicker}>
              <Button type="button" variant="ghost" size="sm" disabled={busy()} aria-label={props.copy.chat.workingDirPickerTitle}
                onClick={() => setPicking(true)}><Folder /></Button>
            </Show>
            <Button type="submit" size="sm" disabled={busy() || !value().trim()}>{copy().workspaceAdd}</Button>
          </form>
          <Show when={failed()}><p role="alert">{copy().workspaceError}</p></Show>
        </>}
      </Show>
    </div>
  </Dialog>
  <Show when={picking() && props.renderPicker} keyed>{render => render(path => {
    setValue(path);
    setFailed(false);
    setPicking(false);
  }, () => setPicking(false))}</Show>
  </>;
}
