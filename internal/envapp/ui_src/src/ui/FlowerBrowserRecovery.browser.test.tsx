import '../index.css';
import './flower-feature.css';
import { afterEach, expect, it, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { FloeConfigProvider, LayoutProvider } from '@floegence/floe-webapp-core';
import { FlowerBrowserRecovery } from '../../../../flower_ui/src/FlowerBrowserRecovery';
import { computerUseEnUS as copy } from '../../../../flower_ui/src/computerUseCopy';
import type { FlowerComputerInventory, FlowerComputerManagement } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';

let dispose: () => void;
afterEach(() => dispose?.());
const page = { candidate_ref: 'exact', target_id: 'old', kind: 'browser.connected', display_name: 'Chrome', title: 'Live page', state: 'ready' };
const tab = { ...page, target_id: undefined, candidate_ref: 'new', new_tab: true };
function mount(listCandidates: FlowerComputerManagement['listCandidates']) {
  const host = document.createElement('div'); document.body.append(host);
  const selectCandidate = vi.fn().mockResolvedValue({ id: 'old', kind: 'browser.connected', ready: true });
  const [thread, changeThread] = createSignal('first');
  const [prompt, changePrompt] = createSignal('ask');
  const [revision, refresh] = createSignal(0);
  const settings = vi.fn(), resume = vi.fn();
  const management = { listCandidates, selectCandidate, loadAccess: vi.fn(), saveAccess: vi.fn() } satisfies FlowerComputerManagement;
  const stop = render(() => <FloeConfigProvider><LayoutProvider>
    <FlowerBrowserRecovery copy={copy} threadID={thread()} promptID={prompt()} settings={settings} management={management} mutable revision={revision()} continueLabel="Proceed" onContinue={resume} />
  </LayoutProvider></FloeConfigProvider>, host);
  dispose = () => { stop(); host.remove(); };
  const button = (label: string) => Array.from(host.querySelectorAll('button')).find(item => item.textContent?.trim() === label)!;
  return { host, changeThread, changePrompt, refresh, settings, selectCandidate, resume, button };
}

it('keeps transport and page identity separate and requires confirmation before binding or continuing', async () => {
  const inventory = { current_target_id: 'old', candidates: [tab, { ...page, requires_reselection: true }] };
  const list = vi.fn().mockResolvedValueOnce(inventory).mockResolvedValue({ current_target_id: 'old', candidates: [page] });
  const { host, button, selectCandidate, resume, settings } = mount(list);
  await vi.waitFor(() => expect(button(copy.confirmTarget)).toBeTruthy());
  expect(list).toHaveBeenLastCalledWith('first', 'system');
  expect(host.querySelector('select')?.value).toBe('exact');
  expect(host.querySelector('option:checked')?.textContent).toContain(copy.currentTarget);
  expect(host.querySelector('[value=new]')).toBeNull();
  expect(button('Proceed')).toBeUndefined();
  button(copy.browserSettings).click();
  expect(settings).toHaveBeenCalledWith(true);
  expect(selectCandidate).not.toHaveBeenCalled();
  button(copy.confirmTarget).click();
  await vi.waitFor(() => expect(button('Proceed').disabled).toBe(false));
  expect(host.textContent).toContain(page.title);
  expect(selectCandidate).toHaveBeenCalledExactlyOnceWith('first', 'exact', 'system');
  expect(resume).not.toHaveBeenCalled();
  button('Proceed').click();
  await vi.waitFor(() => expect(resume).toHaveBeenCalledOnce());
  expect(list).toHaveBeenCalledTimes(3);
});

it('ignores stale reads, does not queue parallel probes and never auto-selects a replacement', async () => {
  let resolve!: (value: FlowerComputerInventory) => void;
  const old = new Promise<FlowerComputerInventory>(done => { resolve = done; });
  const list = vi.fn().mockReturnValueOnce(old).mockResolvedValue({ current_target_id: 'lost', candidates: [tab, page] });
  const { host, changeThread, refresh, selectCandidate, resume, button } = mount(list);
  refresh(1); refresh(2);
  expect(list).toHaveBeenCalledTimes(1);
  changeThread('second');
  await vi.waitFor(() => expect(host.textContent).toContain(copy.currentMissing));
  resolve({ current_target_id: 'old', candidates: [page] });
  await old;
  expect(host.querySelector('select')?.value).toBe('');
  expect(button(copy.confirmTarget).disabled).toBe(true);
  expect(button('Proceed')).toBeUndefined();
  expect(selectCandidate).not.toHaveBeenCalled();
  expect(resume).not.toHaveBeenCalled();
});

it('rechecks live ownership before continuing', async () => {
  const list = vi.fn().mockResolvedValueOnce({ current_target_id: 'old', candidates: [page] })
    .mockResolvedValue({ current_target_id: 'old', candidates: [{...page, state:'in_use'}] });
  const { host, resume, button } = mount(list);
  await vi.waitFor(() => expect(button('Proceed').disabled).toBe(false));
  button('Proceed').click();
  await vi.waitFor(() => expect(host.textContent).toContain(copy.inUse));
  expect(resume).not.toHaveBeenCalled();
});

it.each(['other', ''])('does not continue if the saved page changes to %s during the final check', async next => {
  const list = vi.fn().mockResolvedValueOnce({ current_target_id: 'old', candidates: [page] })
    .mockResolvedValue({ current_target_id: next, candidates: [{ ...page, target_id: next }] });
  const { host, resume, button } = mount(list);
  await vi.waitFor(() => expect(button('Proceed').disabled).toBe(false));
  button('Proceed').click();
  await vi.waitFor(() => expect(host.querySelector('[data-browser-recovery]')?.getAttribute('aria-busy')).toBe('false'));
  expect(resume).not.toHaveBeenCalled();
  expect(host.textContent).toContain(copy.selectionFailed);
});

it('keeps failed page discovery distinct from offline and requires a fresh result to continue', async () => {
  const list = vi.fn().mockResolvedValueOnce({ current_target_id: 'old', candidates: [{ ...tab, state: 'connection_required' }] })
    .mockResolvedValue({ current_target_id: 'old', candidates: [page] });
  const { host, refresh, button, resume, selectCandidate } = mount(list);
  await vi.waitFor(() => expect(host.querySelector('[data-browser-recovery]')?.getAttribute('aria-busy')).toBe('false'));
  expect(host.textContent).toContain(copy.loadFailed);
  expect(host.textContent).not.toContain(copy.chromeOffline);
  expect(button('Proceed')).toBeUndefined();
  refresh(1);
  await vi.waitFor(() => expect(button('Proceed').disabled).toBe(false));
  expect(resume).not.toHaveBeenCalled();
  expect(selectCandidate).not.toHaveBeenCalled();
});

it('distinguishes a connected profile with a permission issue from an offline extension', async () => {
  const list = vi.fn().mockResolvedValue({ current_target_id: 'old', candidates: [{ ...page, state: 'permission_required' }] });
  const { host, resume, button } = mount(list);
  await vi.waitFor(() => expect(host.textContent).toContain(copy.permissionRequired));
  expect(button('Proceed')).toBeUndefined();
  expect(resume).not.toHaveBeenCalled();
});

it('invalidates an in-flight check when the same conversation asks another question', async () => {
  const current = { current_target_id: 'old', candidates: [page] };
  let resolve!: (value: typeof current) => void;
  const check = new Promise<typeof current>(done => { resolve = done; });
  const list = vi.fn().mockResolvedValueOnce(current).mockReturnValueOnce(check).mockResolvedValue(current);
  const { changePrompt, button, resume, selectCandidate } = mount(list);
  await vi.waitFor(() => expect(button('Proceed').disabled).toBe(false));
  button('Proceed').click();
  expect(list).toHaveBeenCalledTimes(2);
  changePrompt('next');
  await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  resolve(current);
  await check;
  expect(resume).not.toHaveBeenCalled();
  expect(selectCandidate).not.toHaveBeenCalled();
});
