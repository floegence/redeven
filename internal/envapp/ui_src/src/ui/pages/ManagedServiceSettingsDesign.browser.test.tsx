import '../../index.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { ManagedServiceSettingsDrawer } from './ManagedServiceSettingsDrawer';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../services/localApi', () => ({ fetchLocalApiJSON: api.request }));
vi.mock('../services/filesystemPicker', () => ({ useEnvFilesystemPicker: () => ({}) }));
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY);
  localStorage.removeItem('service-settings-theme');
  document.documentElement.classList.remove('dark');
});

async function captureSettings() {
  await document.fonts.ready;
  const transitions = document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime));
  await Promise.allSettled(transitions.map(animation => animation.finished));
  await page.screenshot();
}

it.each([1280, 390])('lays out the real lifecycle editor inside embedded settings at %ipx', async width => {
  await page.viewport(width, 900);
  api.request.mockResolvedValue({ service_id: 'host-editor', name: 'Host editor', access_mode: 'unified_proxy',
    deployment: 'host', template_source: 'custom', observed_state: 'stopped', configuration_revision: 1,
    configuration_sha256: 'fixture', parameters: {}, parameter_definitions: [],
    runtime: { host: { install_script: '#!/bin/sh\necho install', start_script: 'echo start', stop_script: 'echo stop', uninstall_script: 'echo uninstall' } } });
  const [canManage, setCanManage] = createSignal(true);
  const host = document.createElement('div'); host.style.padding = '20px'; document.body.append(host);
  dispose = render(() => <FloeProvider><ManagedServiceSettingsDrawer embedded open serviceID="host-editor" serviceName="Host editor"
    canManage={canManage()} onOpenChange={() => {}} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}}
    onApply={async () => {}} /></FloeProvider>, host);
  await page.getByRole('tab', { name: 'Lifecycle', exact: true }).click();
  await expect.poll(() => host.querySelector('.monaco-editor .view-lines'), { timeout: 15000 }).not.toBeNull();
  const editor = host.querySelector<HTMLElement>('.floe-code-editor')!;
  expect(editor.getBoundingClientRect().height).toBeGreaterThanOrEqual(300);
  expect(editor.querySelector('.monaco-editor')!.getBoundingClientRect().height).toBeGreaterThanOrEqual(300);
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  await page.getByRole('tab', { name: 'Install', exact: true }).click();
  await expect.poll(() => editor.textContent?.replaceAll('\u00a0', ' ')).toContain('echo install');
  await page.getByRole('tab', { name: 'Start', exact: true }).click();
  await expect.poll(() => editor.textContent?.replaceAll('\u00a0', ' ')).toContain('echo start');
  await userEvent.click(editor.querySelector<HTMLElement>('.view-line')!);
  await userEvent.keyboard('{End}');
  await userEvent.keyboard(' edited');
  await expect.poll(() => editor.textContent?.replaceAll('\u00a0', ' ')).toContain('echo start edited');
  await page.getByRole('tab', { name: 'Stop', exact: true }).click();
  await expect.poll(() => editor.textContent?.replaceAll('\u00a0', ' ')).toContain('echo stop');
  await page.getByRole('tab', { name: 'Start', exact: true }).click();
  await expect.poll(() => editor.textContent?.replaceAll('\u00a0', ' ')).toContain('echo start edited');
  await captureSettings();
  setCanManage(false);
  await userEvent.click(editor.querySelector<HTMLElement>('.view-line')!);
  await userEvent.keyboard('{End}'); await userEvent.keyboard(' denied');
  expect(editor.textContent?.replaceAll('\u00a0', ' ')).not.toContain('denied');
  await expect.element(page.getByRole('button', { name: 'Review changes', exact: true })).toBeDisabled();
});

it.each([1280, 390])('keeps service sections readable with reachable actions at %ipx', async width => {
  await page.viewport(width, 900);
  api.request.mockResolvedValue({ service_id: 'design-service', name: 'Development API', access_mode: 'unified_proxy',
    deployment: 'container', template_source: 'custom', observed_state: 'stopped', configuration_revision: 3,
    configuration_sha256: 'fixture-sha', parameters: {}, parameter_definitions: [],
    runtime: { container: { entrypoint: '', command: [], environment: [], labels: {}, restart_policy: 'no',
      network_mode: 'bridge', ports: [], mounts: [], cpus: 2, memory_bytes: 4294967296, pids_limit: 512,
      shm_size_bytes: 0, cap_add: [], cap_drop: ['ALL'], devices: [], privileged: false, read_only_root: true,
      security_opts: ['no-new-privileges:true'], user: '' } } });
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><ManagedServiceSettingsDrawer open serviceID="design-service" serviceName="Development API"
    canManage onOpenChange={() => {}} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}}
    onApply={async () => {}} /></FloeProvider>, host);
  await expect.element(page.getByTestId('managed-service-settings')).toBeVisible();
  const navigation = document.querySelector('.managed-settings-navigation')!;
  for (const button of navigation.querySelectorAll('button')) {
    await userEvent.click(button);
    const content = document.querySelector<HTMLElement>('.managed-settings-content')!;
    expect(content.scrollWidth, button.textContent ?? '').toBeLessThanOrEqual(content.clientWidth + 1);
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
    const footer = dialog.querySelector('[data-managed-settings-footer]')!;
    expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(900);
    if (width === 1280) await captureSettings();
  }
  await userEvent.click(navigation.querySelector('button')!);
  const fields = [...document.querySelectorAll<HTMLElement>('.managed-settings-fields > label')];
  expect(fields).toHaveLength(3);
  if (width === 1280) {
    const label = fields[0].firstElementChild!.getBoundingClientRect();
    const input = fields[0].querySelector('input')!.getBoundingClientRect();
    expect(input.left - label.right).toBeGreaterThanOrEqual(27);
  }
  await captureSettings();
});


it('retains unsaved fields on reopening and fences reads from another service', async () => {
  await page.viewport(1280, 900);
  const value = (id: string) => ({ service_id: id, name: id, description: '', access_mode: 'unified_proxy', deployment: 'host', template_source: 'custom', observed_state: 'stopped', configuration_revision: 3, configuration_sha256: 'fixture', parameters: {}, parameter_definitions: [], runtime: { host: {} } });
  const [open, setOpen] = createSignal(true);
  const [id, setID] = createSignal('one');
  api.request.mockReset().mockResolvedValue(value('one'));
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><ManagedServiceSettingsDrawer open={open()} serviceID={id()} serviceName={id()} canManage onOpenChange={setOpen} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={async () => {}} /></FloeProvider>, host);
  await expect.element(page.getByTestId('managed-service-settings')).toBeVisible();
  const name = () => document.querySelector<HTMLInputElement>('.managed-settings-fields input')!;
  await userEvent.fill(name(), 'Unsaved name');
  setOpen(false);
  await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
  let finish!: (value: unknown) => void;
  api.request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setOpen(true);
  await expect.poll(() => name()?.value).toBe('Unsaved name');
  const retained = name();
  finish(value('server changed'));
  await expect.poll(() => document.querySelector('[data-testid="managed-service-settings"]')?.getAttribute('aria-busy')).toBe('false');
  expect(name()).toBe(retained);
  expect(name().value).toBe('Unsaved name');
  setOpen(false); await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
  api.request.mockRejectedValueOnce(new Error('Refresh unavailable')); setOpen(true);
  await expect.element(page.getByRole('alert')).toHaveTextContent('Refresh unavailable');
  expect(name().value).toBe('Unsaved name');
  await expect.element(page.getByRole('button', { name: 'Save details', exact: true })).toBeDisabled();
  api.request.mockResolvedValueOnce(value('one'));
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Save details', exact: true })).toBeEnabled();
  api.request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setID('two');
  await expect.poll(() => api.request.mock.calls.at(-1)?.[0]).toContain('/two/settings');
  expect(document.querySelector('[data-testid="managed-service-settings"]')).toBeNull();
  api.request.mockResolvedValueOnce(value('three'));
  setID('three');
  await expect.poll(() => name()?.value).toBe('three');
  finish(value('two'));
  await Promise.resolve();
  expect(name().value).toBe('three');
});

it('exposes an actionable initial read failure and retries inside the same drawer', async () => {
  api.request.mockReset().mockRejectedValueOnce(new Error('Settings unavailable'));
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><ManagedServiceSettingsDrawer open serviceID="one" serviceName="one" canManage onOpenChange={() => {}} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={async () => {}} /></FloeProvider>, host);
  await expect.element(page.getByRole('alert')).toHaveTextContent('Settings unavailable');
  api.request.mockResolvedValueOnce({ service_id: 'one', name: 'Recovered', access_mode: 'unified_proxy', deployment: 'host', configuration_revision: 1, runtime: { host: {} } });
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.element(page.getByTestId('managed-service-settings')).toBeVisible();
});

it('keeps a source update explicit and binds its exact digest to preflight', async () => {
  await page.viewport(1024,768);
  const oldSource = {sha256:'a'.repeat(64),revision:1,repository:'owner/repo',commit_sha:'a'.repeat(40)};
  const newSource = {...oldSource,sha256:'b'.repeat(64),revision:2,commit_sha:'b'.repeat(40)};
  const original = {service_id:'source-review',name:'Pinned service',access_mode:'unified_proxy',deployment:'host',template_source:'git',observed_state:'stopped',configuration_revision:1,configuration_sha256:'configuration',runtime:{host:{start_script:'exec old'}},source_version:oldSource,available_source_version:newSource};
  api.request.mockReset().mockImplementation(async (url,_options) => {
    if(url.includes('template_source_sha256=')) return {...original,source_version:newSource,runtime:{host:{start_script:'exec new'}}};
    if(url.endsWith('/preflight')) return {configuration_revision:1,plan_digest:'source-plan',changed_sections:['template_source'],requires_rebuild:false,risks:[]};
    return original;
  });
  const applied=vi.fn();const host=document.createElement('div');document.body.append(host);
  dispose=render(() => <FloeProvider><ManagedServiceSettingsDrawer open serviceID="source-review" serviceName="Pinned service" canManage onOpenChange={() => {}} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={applied} /></FloeProvider>,host);
  await expect.element(page.getByRole('button',{name:'Review source update',exact:true})).toBeVisible();
  expect(api.request.mock.calls.some(([,options]) => options?.method==='POST')).toBe(false);
  await userEvent.click(page.getByRole('button',{name:'Review source update',exact:true}));
  await userEvent.click(page.getByRole('button',{name:'Review changes',exact:true}));
  await expect.poll(() => api.request.mock.calls.find(([url]) => url.endsWith('/preflight'))?.[1]?.body).toBeDefined();
  const draft = JSON.parse(api.request.mock.calls.find(([url]) => url.endsWith('/preflight'))![1].body);
  expect(draft.template_source_sha256).toBe(newSource.sha256);
  expect(draft.runtime.host.start_script).toBe('exec new');
  expect(applied).not.toHaveBeenCalled();
  await userEvent.click(page.getByRole('button',{name:'Apply configuration',exact:true}));
  expect(applied).toHaveBeenCalledWith(expect.objectContaining({plan_digest:'source-plan',draft:expect.objectContaining({template_source_sha256:newSource.sha256})}));
});

it.each([false, true])('adopts the confirmed service revision after apply with category switch=%s', async switchCategory => {
  const settings = (revision: number) => ({ service_id: 'one', name: 'Service', access_mode: 'unified_proxy', deployment: 'container', template_source: 'custom', observed_state: 'stopped', configuration_revision: revision, configuration_sha256: `sha-${revision}`, parameters: {}, runtime: { container: { entrypoint: revision === 3 ? '' : '/saved', command: [], environment: [], labels: {}, ports: [], mounts: [], read_only_root: true } } });
  let revision = 3;
  api.request.mockReset().mockImplementation(async (url: string) => url.endsWith('/preflight') ? { configuration_revision: revision, plan_digest: 'checked', risks: [], changed_sections: ['runtime'], requires_rebuild: true } : settings(revision));
  const [open, setOpen] = createSignal(true);
  let complete!: () => void;
  const apply = vi.fn(async () => { await new Promise<void>(resolve => { complete = resolve; }); revision = 4; });
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><div hidden={!open()}><ManagedServiceSettingsDrawer embedded open={open()} serviceID="one" serviceName="Service" canManage onOpenChange={setOpen} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={apply} /></div></FloeProvider>, host);
  await expect.element(page.getByTestId('managed-service-settings')).toBeVisible();
  await userEvent.fill(host.querySelector<HTMLInputElement>('.managed-settings-fields input')!, 'Unsaved metadata');
  await page.getByRole('tab', { name: 'Parameters', exact: true }).click();
  await page.getByPlaceholder('/usr/local/bin/start').fill('/saved');
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  await page.getByRole('button', { name: 'Apply configuration', exact: true }).click();
  await expect.poll(() => apply.mock.calls.length).toBe(1);
  if (switchCategory) setOpen(false);
  complete(); await expect.poll(() => revision).toBe(4);
  if (!switchCategory) await expect.poll(open).toBe(false);
  setOpen(true); await expect.poll(() => host.querySelector<HTMLInputElement>('input[placeholder="/usr/local/bin/start"]')?.value).toBe('/saved');
  await page.getByPlaceholder('/usr/local/bin/start').fill('/next');
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  await expect.poll(() => {
    const call = api.request.mock.calls.filter(([url]) => url.endsWith('/preflight')).at(-1);
    return call && JSON.parse(String(call[1].body)).configuration_revision;
  }).toBe(4);
  await page.getByRole('tab', { name: 'General', exact: true }).click();
  await expect.poll(() => host.querySelector<HTMLInputElement>('.managed-settings-fields input')?.value).toBe('Unsaved metadata');
});

it('settles a hidden preflight without accepting its stale plan', async () => {
  const value = { service_id: 'one', name: 'Service', access_mode: 'unified_proxy', deployment: 'container', template_source: 'custom', observed_state: 'stopped', configuration_revision: 3, parameters: {}, runtime: { container: { entrypoint: '', command: [], read_only_root: true } } };
  let finish!: (value: unknown) => void;
  api.request.mockReset().mockImplementation(async (url: string) => url.endsWith('/preflight') ? new Promise(resolve => { finish = resolve; }) : value);
  const [open, setOpen] = createSignal(true);
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><div hidden={!open()}><ManagedServiceSettingsDrawer embedded open={open()} serviceID="one" serviceName="Service" canManage onOpenChange={setOpen} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={async () => {}} /></div></FloeProvider>, host);
  await page.getByRole('tab', { name: 'Parameters', exact: true }).click();
  await page.getByPlaceholder('/usr/local/bin/start').fill('/pending');
  await page.getByRole('button', { name: 'Review changes', exact: true }).click();
  await expect.poll(() => finish).toBeTypeOf('function');
  setOpen(false); finish({ configuration_revision: 3, plan_digest: 'stale', risks: [], changed_sections: ['runtime'] });
  setOpen(true);
  await expect.element(page.getByRole('button', { name: 'Review changes', exact: true })).toBeEnabled();
  await expect.element(page.getByRole('button', { name: 'Apply configuration', exact: true })).not.toBeInTheDocument();
});

it.each([false, true])('settles a retained metadata save and preserves later edits=%s', async editWhileSaving => {
  await page.viewport(1280, 900);
  let server = { service_id: 'one', name: 'Original', description: '', access_mode: 'unified_proxy', deployment: 'container', template_source: 'custom', observed_state: 'stopped', configuration_revision: 3, configuration_sha256: 'fixture', parameters: {}, runtime: { container: { entrypoint: '', command: [], read_only_root: true } } };
  let finish!: () => void;
  api.request.mockReset().mockImplementation(async (_url, options) => {
    if (options?.method === 'PATCH') return new Promise(resolve => { finish = () => { server = { ...server, ...JSON.parse(options.body) }; resolve(server); }; });
    return server;
  });
  const [open, setOpen] = createSignal(true);
  const changed = vi.fn();
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><div hidden={!open()}><ManagedServiceSettingsDrawer embedded open={open()} serviceID="one" serviceName="Original" canManage onOpenChange={setOpen} onChanged={changed} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={async () => {}} /></div></FloeProvider>, host);
  const name = () => host.querySelector<HTMLInputElement>('.managed-settings-fields input')!;
  await expect.poll(() => name()?.value).toBe('Original');
  await userEvent.fill(name(), ' Submitted ');
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  await expect.poll(() => finish).toBeTypeOf('function');
  setOpen(false); setOpen(true);
  await expect.poll(() => host.querySelector('[data-testid="managed-service-settings"]')?.getAttribute('aria-busy')).toBe('false');
  await expect.element(page.getByRole('button', { name: 'Save details', exact: true })).toBeDisabled();
  if (editWhileSaving) await userEvent.fill(name(), 'Newer draft');
  await page.getByRole('tab', { name: 'Parameters', exact: true }).click();
  await page.getByPlaceholder('/usr/local/bin/start').fill('/keep-runtime-edit');
  setOpen(false); finish();
  await expect.poll(() => changed.mock.calls.length).toBe(1);
  setOpen(true);
  await expect.element(page.getByPlaceholder('/usr/local/bin/start')).toHaveValue('/keep-runtime-edit');
  await page.getByRole('tab', { name: 'General', exact: true }).click();
  await expect.poll(() => name()?.value).toBe(editWhileSaving ? 'Newer draft' : 'Submitted');
  if (editWhileSaving) await expect.element(page.getByRole('button', { name: 'Save details', exact: true })).toBeEnabled();
  else expect([...host.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Save details')).toBe(false);
  expect(api.request.mock.calls.filter(([, options]) => options?.method === 'PATCH')).toHaveLength(1);
});

it.each(['refresh', 'source'] as const)('keeps confirmed metadata when an older %s read settles', async kind => {
  await page.viewport(1280, 900);
  const source = { sha256: 'a'.repeat(64), revision: 1, repository: 'owner/repo', commit_sha: 'a'.repeat(40) };
  const nextSource = { ...source, sha256: 'b'.repeat(64), revision: 2 };
  const original = { service_id: 'one', name: 'Original', access_mode: 'unified_proxy', deployment: 'container', template_source: 'git', observed_state: 'stopped', configuration_revision: 1, configuration_sha256: 'fixture', source_version: source, available_source_version: nextSource, runtime: { container: { entrypoint: '', read_only_root: true } } };
  let save!: () => void;
  let read!: () => void;
  let delayRead = false;
  api.request.mockReset().mockImplementation(async (_url, options) => {
    if (options?.method === 'PATCH') return new Promise(resolve => { save = () => resolve({ ...original, name: 'Saved' }); });
    if (delayRead) return new Promise(resolve => { read = () => resolve(kind === 'source' ? { ...original, source_version: nextSource, runtime: { container: { entrypoint: '/source', read_only_root: true } } } : original); });
    return original;
  });
  const [open, setOpen] = createSignal(true);
  const changed = vi.fn();
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><div hidden={!open()}><ManagedServiceSettingsDrawer embedded open={open()} serviceID="one" serviceName="Original" canManage onOpenChange={setOpen} onChanged={changed} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={async () => {}} /></div></FloeProvider>, host);
  const name = () => host.querySelector<HTMLInputElement>('.managed-settings-fields input')!;
  await expect.poll(() => name()?.value).toBe('Original');
  await userEvent.fill(name(), 'Saved');
  await page.getByRole('button', { name: 'Save details', exact: true }).click();
  delayRead = true;
  if (kind === 'source') await page.getByRole('button', { name: 'Review source update', exact: true }).click();
  else { setOpen(false); setOpen(true); }
  await expect.poll(() => read).toBeTypeOf('function');
  save(); await expect.poll(() => changed.mock.calls.length).toBe(1);
  read();
  await expect.poll(() => host.querySelector('[data-testid="managed-service-settings"]')?.getAttribute('aria-busy')).toBe('false');
  expect(name().value).toBe('Saved');
  expect([...host.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Save details')).toBe(false);
  if (kind === 'source') {
    await page.getByRole('tab', { name: 'Parameters', exact: true }).click();
    await expect.element(page.getByPlaceholder('/usr/local/bin/start')).toHaveValue('/source');
  }
});

it.each([1280, 390])('uses one natural-flow service settings surface inside a category at %ipx', async width => {
  await page.viewport(width, 900);
  api.request.mockResolvedValue({ service_id: 'embedded-design', name: 'Development API', access_mode: 'unified_proxy', deployment: 'host', template_source: 'custom', observed_state: 'stopped', configuration_revision: 1, runtime: { host: {} } });
  const host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><div style={{ width: 'min(100%, 740px)' }}><ManagedServiceSettingsDrawer embedded open serviceID="embedded-design" serviceName="Development API" canManage onOpenChange={() => {}} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={async () => {}} /></div></FloeProvider>, host);
  await expect.element(page.getByTestId('managed-service-settings')).toBeVisible();
  const layout = host.querySelector<HTMLElement>('.managed-settings-layout')!;
  expect(getComputedStyle(layout).flexDirection).toBe('column');
  const content = host.querySelector<HTMLElement>('.managed-settings-content')!;
  expect(getComputedStyle(content).overflowY).toBe('visible');
  expect(getComputedStyle(content).paddingLeft).toBe('0px');
  expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth + 1);
  expect(host.querySelectorAll('[role="tablist"]')).toHaveLength(1);
});


it.each([320, 390, 1100])('keeps populated hosted fields aligned and mounted at %ipx', async width => {
  await page.viewport(width, 1000);
  api.request.mockReset().mockResolvedValue({ service_id: 'polish', name: 'Development API', description: 'Workspace service', access_mode: 'unified_proxy', deployment: 'container', template_source: 'custom', observed_state: 'stopped', configuration_revision: 1, configuration_sha256: 'sha', parameters: { PORT: '3000' }, parameter_definitions: [{ name: 'PORT', type: 'string' }], locked: [{ path: 'runtime.image', reason: 'Owned by the template.' }], runtime: { container: { entrypoint: '', command: ['serve'], environment: [{ name: 'PORT', value: '3000' }], labels: { role: 'api', stage: 'dev' }, restart_policy: 'no', network_mode: 'bridge', ports: [{ resource_id: 'port', container_port: 3000 }], mounts: [{ resource_id: 'mount', type: 'bind', source: '/workspace', target: '/data' }], cpus: 2, memory_bytes: 1024, cap_add: [], cap_drop: ['ALL'], devices: [{ resource_id: 'device', host_path: '/dev/dri', container_path: '/dev/dri' }], read_only_root: true } } });
  const host = document.createElement('div'); host.style.padding = '16px'; document.body.append(host);
  dispose = render(() => <FloeProvider><ManagedServiceSettingsDrawer embedded open serviceID="polish" serviceName="Development API" canManage onOpenChange={() => {}} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={async () => {}} /></FloeProvider>, host);
  await expect.element(page.getByTestId('managed-service-settings')).toBeVisible();
  expect(host.querySelector('[data-managed-settings-footer]')).toBeNull();
  expect(host.querySelector('.managed-settings-content h3')).toBeNull();
  const name = host.querySelector<HTMLInputElement>('.managed-settings-fields input')!;
  await userEvent.type(name, ' new');
  expect(host.querySelector('.managed-settings-fields input')).toBe(name);
  expect(document.activeElement).toBe(name);
  for (const tab of [...host.querySelectorAll<HTMLElement>('.managed-settings-tabs [role=tab]')]) {
    await userEvent.click(tab);
    const content = host.querySelector<HTMLElement>('.managed-settings-content')!;
    expect(content.scrollWidth, tab.textContent ?? '').toBeLessThanOrEqual(content.clientWidth + 1);
    for (const control of content.querySelectorAll<HTMLElement>('input, textarea, select')) {
      if (control.checkVisibility()) expect(control.getBoundingClientRect().right, tab.textContent ?? '').toBeLessThanOrEqual(width - 15);
    }
    if (tab.textContent?.trim() === 'Parameters') {
      const entry = page.getByPlaceholder('/usr/local/bin/start'); await expect.element(entry).toBeVisible(); const node = entry.element();
      await userEvent.type(entry, '/app'); expect(entry.element()).toBe(node); expect(document.activeElement).toBe(node);
      const label = page.getByPlaceholder('com.example.role').first(); const labelNode = label.element();
      await userEvent.type(label, '.name'); expect(label.element()).toBe(labelNode); expect(document.activeElement).toBe(labelNode);
      await expect.element(label).toHaveValue('role.name');
    }
    await captureSettings();
  }
  expect(api.request.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
});


const serviceTab = (name: string) => page.getByRole('tab', { name, exact: true });
const serviceAction = (name: string) => page.getByRole('button', { name, exact: true });

async function renderServiceSettings(compose = false, running = false) {
  await page.viewport(760, 1000);
  const container = {
    environment: [{ name: 'NODE_ENV', value: 'development' }], cpus: 2, memory_bytes: 4294967296, shm_size_bytes: 67108865,
    labels: { role: 'api' }, entrypoint: '/app', command: ['serve'], restart_policy: 'no', read_only_root: true,
    mounts: [{ resource_id: 'mount', type: 'bind', source: '/host', target: '/data' }],
    devices: [{ resource_id: 'device', host_path: '/dev/foo', container_path: '/dev/bar' }],
  };
  const server = { service_id: 'demo', name: 'Development API', access_mode: 'unified_proxy', deployment: compose ? 'compose' : 'container',
    template_source: 'custom', observed_state: running ? 'running' : 'stopped', configuration_revision: 4,
    parameters: { MODE: 'debug' }, parameter_definitions: [{ name: 'MODE', type: 'string' }, { name: 'TOKEN', type: 'secret' }],
    runtime: compose ? { compose: { api: container, web: { ...container, entrypoint: '/web' } } } : { container } };
  const [revision, refresh] = createSignal(0);
  const [canManage, setCanManage] = createSignal(true);
  const stop = vi.fn(() => { server.observed_state = 'stopped'; refresh(value => value + 1); });
  const apply = vi.fn(async () => {});
  api.request.mockReset().mockImplementation(async (_url, options) => options?.method === 'POST'
    ? { changed_sections: ['runtime'], requires_rebuild: true, plan_digest: 'reviewed', risks: [{ id: 'one', title: 'Review risk', description: 'Check the change' }] }
    : structuredClone(server));
  const host = document.createElement('div'); host.style.padding = '16px'; document.body.append(host);
  dispose = render(() => <FloeProvider><ManagedServiceSettingsDrawer embedded open serviceID="demo" serviceName="Development API"
    refreshRevision={revision()} canManage={canManage()} onOpenChange={() => {}} onChanged={() => {}} onRequestStop={stop}
    onDuplicateTemplate={() => {}} onApply={apply} /></FloeProvider>, host);
  await expect.element(page.getByTestId('managed-service-settings')).toBeVisible();
  return { host, stop, apply, setCanManage };
}

it('resets only the current section and preserves exact resource bytes', async () => {
  const { host } = await renderServiceSettings();
  await serviceTab('Environment').click();
  await page.getByRole('textbox', { name: 'Value', exact: true }).fill('staging');
  await serviceTab('Resources').click();
  await page.getByRole('spinbutton', { name: 'CPU limit' }).fill('3');
  expect(host.textContent).toContain('2 unsaved sections');
  await serviceAction('Reset section').click();
  expect(host.textContent).toContain('1 unsaved section');
  await expect.element(serviceAction('Reset section')).toBeDisabled();
  await expect.element(page.getByRole('spinbutton', { name: 'Memory', exact: true })).toHaveValue(4);
  await captureSettings();
  await page.getByRole('combobox', { name: 'Memory unit', exact: true }).click();
  await page.getByRole('option', { name: 'MiB', exact: true }).click();
  await expect.element(page.getByRole('spinbutton', { name: 'Memory', exact: true })).toHaveValue(4096);
  await serviceTab('Environment').click();
  await expect.element(page.getByRole('textbox', { name: 'Value', exact: true })).toHaveValue('staging');
  await serviceAction('Review changes').click();
  expect(JSON.parse(api.request.mock.calls.at(-1)![1].body).runtime.container).toMatchObject({ cpus: 2, memory_bytes: 4294967296, shm_size_bytes: 67108865 });
});

it('keeps read-only fields selectable and blocks empty service names', async () => {
  const { host, setCanManage } = await renderServiceSettings();
  const name = host.querySelector<HTMLInputElement>('.managed-settings-fields input')!;
  await userEvent.fill(name, '  ');
  expect(name.getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(name);
  await expect.element(serviceAction('Save details')).toBeDisabled();
  await userEvent.fill(name, 'Draft');
  setCanManage(false);
  expect(name.readOnly).toBe(true);
  expect(name.disabled).toBe(false);
  await expect.element(serviceAction('Save details')).toBeDisabled();
  await serviceTab('Environment').click();
  await expect.element(page.getByRole('textbox', { name: 'Value', exact: true })).toHaveAttribute('readonly');
  await expect.element(serviceAction('Add variable')).toBeDisabled();
});

it('resets template inputs, secret inputs and container parameters together', async () => {
  const { host } = await renderServiceSettings();
  await serviceTab('Parameters').click();
  await page.getByPlaceholder('/usr/local/bin/start').fill('/new');
  await page.getByRole('combobox', { name: 'Restart policy' }).click();
  await page.getByRole('option', { name: 'always', exact: true }).click();
  await page.getByRole('textbox', { name: 'Command arguments (one per line)' }).fill('other');
  await page.getByLabelText('TOKEN').fill('new-value');
  await page.getByLabelText('MODE').fill('changed');
  await page.getByPlaceholder('com.example.role').fill('changed-label');
  await serviceAction('Reset section').click();
  await expect.element(page.getByPlaceholder('/usr/local/bin/start')).toHaveValue('/app');
  await expect.element(page.getByRole('combobox', { name: 'Restart policy' })).toHaveTextContent('no');
  await expect.element(page.getByRole('textbox', { name: 'Command arguments (one per line)' })).toHaveValue('serve');
  await expect.element(page.getByLabelText('TOKEN')).toHaveValue('');
  await expect.element(page.getByLabelText('MODE')).toHaveValue('debug');
  await expect.element(page.getByPlaceholder('com.example.role')).toHaveValue('role');
  expect(host.querySelector('[data-managed-settings-footer]')).toBeNull();
});

it('scopes a Compose reset to the selected instance and keeps only section tabs', async () => {
  const { host } = await renderServiceSettings(true);
  expect(host.querySelectorAll('[role=tablist]')).toHaveLength(1);
  await serviceTab('Parameters').click();
  const entry = page.getByPlaceholder('/usr/local/bin/start');
  await entry.fill('/keep');
  await page.getByRole('combobox', { name: 'Compose service' }).click();
  await page.getByRole('option', { name: 'web' }).click();
  await entry.fill('/changed');
  expect(host.textContent).toContain('2 unsaved sections');
  await serviceAction('Reset section').click();
  await expect.element(entry).toHaveValue('/web');
  await serviceAction('Review changes').click();
  expect(JSON.parse(api.request.mock.calls.at(-1)![1].body).runtime.compose.api.entrypoint).toBe('/keep');
  await captureSettings();
});

it('names the stop step and presents the checked scope, rebuild and risks before apply', async () => {
  const { host, stop, apply } = await renderServiceSettings(false, true);
  await serviceTab('Parameters').click();
  await page.getByPlaceholder('/usr/local/bin/start').fill('/changed');
  expect(host.textContent).not.toContain('Stop service to apply');
  await serviceAction('Stop service').click();
  expect(stop).toHaveBeenCalledTimes(1);
  await expect.element(serviceAction('Review changes')).toBeEnabled();
  expect(host.textContent).toContain('Service stopped');
  await serviceAction('Review changes').click();
  await expect.element(serviceAction('Apply configuration')).toBeDisabled();
  expect(host.textContent).toContain('Rebuild required');
  expect(host.textContent).toContain('Runtime configuration');
  expect(host.textContent).toContain('Review risk');
  expect(apply).not.toHaveBeenCalled();
  await captureSettings();
});


it('labels populated paths and actions by object and resets only the edited storage section', async () => {
  const { host } = await renderServiceSettings();
  await serviceTab('Storage').click();
  await expect.element(page.getByRole('textbox', { name: 'Host path' })).toHaveValue('/host');
  await page.getByRole('textbox', { name: 'Container path' }).fill('/changed');
  await expect.element(serviceAction('Choose host directory for /changed')).toBeEnabled();
  await expect.element(serviceAction('Remove /changed')).toBeEnabled();
  await serviceTab('Security').click();
  await expect.element(page.getByRole('textbox', { name: 'Host path' })).toHaveValue('/dev/foo');
  await page.getByRole('textbox', { name: 'Container path' }).fill('/dev/keep');
  await expect.element(serviceAction('Remove /dev/foo')).toBeEnabled();
  await serviceTab('Storage').click();
  await serviceAction('Reset section').click();
  await expect.element(page.getByRole('textbox', { name: 'Container path' })).toHaveValue('/data');
  expect(host.textContent).toContain('1 unsaved section');
  await serviceTab('Security').click();
  await expect.element(page.getByRole('textbox', { name: 'Container path' })).toHaveValue('/dev/keep');
});

it('converts fractional GiB exactly and applies the engine default explicitly', async () => {
  await renderServiceSettings();
  await serviceTab('Resources').click();
  await page.getByRole('spinbutton', { name: 'Memory', exact: true }).fill('1.5');
  await serviceAction('Review changes').click();
  expect(JSON.parse(api.request.mock.calls.at(-1)![1].body).runtime.container.memory_bytes).toBe(1610612736);
  await serviceAction('Use default · Memory').click();
  await serviceAction('Review changes').click();
  expect(JSON.parse(api.request.mock.calls.at(-1)![1].body).runtime.container.memory_bytes).toBe(0);
});

it.each([
  { width: 390, locale: 'zh-CN', dark: true },
  { width: 320, locale: 'de-DE', dark: false },
])('keeps translated service settings usable at $width px in $locale', async ({ width, locale, dark }) => {
  await page.viewport(width, 1000);
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, locale);
  const host = document.createElement('div'); host.style.padding = '16px'; document.body.append(host);
  api.request.mockReset().mockResolvedValue({ service_id: 'localized', name: 'Development API', access_mode: 'unified_proxy',
    deployment: 'compose', template_source: 'custom', observed_state: 'stopped', configuration_revision: 1,
    runtime: { compose: { api: { memory_bytes: 4294967296, cpus: 2, read_only_root: true } } } });
  dispose = render(() => <FloeProvider config={{ theme: { storageKey: 'service-settings-theme', defaultTheme: dark ? 'dark' : 'light' } }}>
    <I18nProvider><ManagedServiceSettingsDrawer embedded open serviceID="localized" serviceName="Development API"
      canManage onOpenChange={() => {}} onChanged={() => {}} onRequestStop={() => {}} onDuplicateTemplate={() => {}} onApply={async () => {}} /></I18nProvider>
  </FloeProvider>, host);
  await expect.poll(() => document.documentElement.classList.contains('dark')).toBe(dark);
  await expect.element(page.getByTestId('managed-service-settings')).toBeVisible();
  await expect.poll(() => host.querySelector('[role=tab]')?.textContent?.trim()).toBe(locale === 'zh-CN' ? '通用' : 'Allgemein');
  await page.getByRole('tab').nth(4).click();
  await page.getByRole('spinbutton').first().fill('3');
  await expect.poll(() => host.querySelector('[data-managed-settings-footer]')).not.toBeNull();
  await document.fonts.ready;
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  for (const control of host.querySelectorAll<HTMLElement>('.managed-settings-content button, .managed-settings-content input, [data-managed-settings-footer] button')) {
    if (control.checkVisibility()) expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(width - 15);
  }
  await captureSettings();
});
