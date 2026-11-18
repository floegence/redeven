import '../../index.css';
import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { PluginAuthorCapabilities } from './PluginAuthorCapabilities';
import type { AuthorCapabilityInspection } from './pluginAuthorApi';

const api = vi.hoisted(() => ({ inspect: vi.fn() }));
vi.mock('./pluginAuthorApi', async original => ({ ...await original<typeof import('./pluginAuthorApi')>(), inspectAuthorCapabilities: api.inspect }));
const observed: AuthorCapabilityInspection = {
  scope: 'author_preview', state: 'observed', platform_version: '3.33.0',
  settings_target: { kind: 'author_preview', draftID: 'draft', workspaceID: 'workspace', pluginInstanceID: 'preview-only' },
  preview: { workspace_id: 'workspace', artifact_id: 'artifact', generation: 2, capabilities: {
    plugin_instance_id: 'preview-only', plugin_version: '1.0.0', package_sha256: 'hash', observed_at: '2026-11-17T00:00:00Z',
    bindings: [{ binding_id: 'flower', contract: { contract_id: 'redevplugin.agent.conversation', contract_version: '1.1.0' }, contract_available: true, adapter_registered: true, official_view: true,
      methods: [
        { method: 'agent.conversation.configure', declared: false, confirmation_required: true, required_permissions: ['agent.conversation.manage'], missing_permissions: [], blockers: ['method_not_declared'] },
        { method: 'agent.conversation.send', declared: true, confirmation_required: false, required_permissions: ['agent.conversation.execute'], missing_permissions: ['agent.conversation.execute'], blockers: ['permission_required'] },
      ],
    }],
  } },
};
let dispose: (() => void) | undefined;
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'en-US');
  api.inspect.mockResolvedValue(observed);
});
afterEach(() => { dispose?.(); dispose = undefined; document.body.replaceChildren(); });
function mount() {
  const [open, setOpen] = createSignal(true), [artifact, setArtifact] = createSignal('artifact');
  const onPermissions = vi.fn();
  const root = document.createElement('div'); document.body.append(root);
  dispose = render(() => <FloeConfigProvider><I18nProvider><PluginAuthorCapabilities open={open()} workspaceID="workspace" artifactID={artifact()} onOpenChange={setOpen} onPermissions={onPermissions} /></I18nProvider></FloeConfigProvider>, root);
  return { setOpen, setArtifact, onPermissions };
}
it('distinguishes missing declarations from grants and navigates to the inspected preview', async () => {
  const { onPermissions } = mount();
  await expect.element(page.getByText('Method not declared', { exact: true })).toBeVisible();
  expect(document.querySelector('[data-capability-method="agent.conversation.configure"]')!.textContent).not.toContain('Permission required');
  await expect.element(page.getByText('Permission required', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View permissions', exact: true }).click();
  expect(onPermissions).toHaveBeenCalledExactlyOnceWith(observed.settings_target);
  expect(api.inspect).toHaveBeenCalledTimes(1);
});
it('shows failure as unknown and retries without preserving a successful result', async () => {
  mount();
  await expect.element(page.getByText('Method not declared', { exact: true })).toBeVisible();
  api.inspect.mockResolvedValueOnce({ scope: 'author_preview', state: 'unavailable', code: 'inspection_failed', platform_version: '3.33.0' });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent('Could not inspect');
  expect(document.querySelector('[data-capability-method]')).toBeNull();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.element(page.getByText('Method not declared', { exact: true })).toBeVisible();
});
it('rejects stale responses after a preview change or close', async () => {
  let finish!: (value: AuthorCapabilityInspection) => void;
  api.inspect.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { setArtifact, setOpen } = mount();
  await expect.poll(() => api.inspect.mock.calls.length).toBe(1);
  const signal = api.inspect.mock.calls[0]![1] as AbortSignal;
  api.inspect.mockResolvedValueOnce({ scope: 'author_preview', state: 'not_applied', platform_version: '3.33.0' });
  setArtifact('new-artifact');
  await expect.element(page.getByText('Apply a build to inspect its capabilities.', { exact: true })).toBeVisible();
  expect(signal.aborted).toBe(true);
  finish(observed);
  await Promise.resolve();
  expect(document.querySelector('[data-capability-method]')).toBeNull();
  setOpen(false);
  expect((api.inspect.mock.calls[1]![1] as AbortSignal).aborted).toBe(true);
});
it('keeps long method identifiers readable at phone width', async () => {
  await page.viewport(390, 844);
  const large = structuredClone(observed);
  const binding = large.preview!.capabilities!.bindings[0]!;
  binding.methods = Array.from({ length: 30 }, (_, index) => ({ ...binding.methods[1]!, method: `agent.conversation.longMethodIdentifier${index}` }));
  api.inspect.mockResolvedValue(large);
  mount();
  await expect.element(page.getByRole('button', { name: 'View permissions', exact: true })).toBeVisible();
  const body = document.querySelector('[data-plugin-author-capabilities]')!;
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
  const button = [...document.querySelectorAll('button')].find(element => element.textContent === 'View permissions')!;
  expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
});
it('explains a past role conflict without asking for permissions when access is granted', async () => {
  const result = structuredClone(observed);
  result.preview!.latest_rejection = { method: 'agent.conversation.bind', reason: 'business_error', business_error_code: 'CONVERSATION_CONFLICT', occurred_at: '2026-11-18T00:00:00Z' };
  result.preview!.capabilities!.bindings[0]!.methods = [];
  api.inspect.mockResolvedValue(result);
  mount();
  await expect.element(page.getByText('The plugin tried to replace an existing role definition.', { exact: true })).toBeVisible();
  expect(page.getByRole('button', { name: 'View permissions', exact: true }).query()).toBeNull();
});
