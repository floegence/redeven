// @vitest-environment jsdom
import { render } from 'solid-js/web';
import type { JSX } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { PluginFlowerApprovalDialog } from './PluginFlowerApproval';
import { createPluginConfirmationQueue } from './PluginConfirmationQueue';

const api = vi.hoisted(() => vi.fn());
vi.mock('../services/sessionHTTP', () => ({ fetchSessionJSON: api }));
vi.mock('../i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock('../primitives/EnvAppModal', () => ({ Dialog: (props: { children: JSX.Element; footer: JSX.Element }) => <div>{props.children}{props.footer}</div> }));
vi.mock('@floegence/floe-webapp-core/ui', () => ({ Button: (props: JSX.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} /> }));
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); dispose = undefined; document.body.replaceChildren(); vi.clearAllMocks(); });

async function mount(armed = true, loadError = '') {
  api.mockImplementation(async (_path: string, init: RequestInit) => init.method === 'POST' ? {
    review_id: 'review', approved: true, items: [{ interaction: { id: 'canonical', approval: { label: 'Apply change' } }, method: 'document.apply', arguments: { value: 'actual arguments' }, plan: { summary: 'Actual preflight plan' } }],
  } : { reviewed: true });
  if (loadError) api.mockRejectedValueOnce(new Error(loadError));
  const queue = createPluginConfirmationQueue();
  const owner = { pluginID: 'document', pluginInstanceID: 'installation', surfaceID: 'panel', canConfirm: () => true };
  const pending = Promise.resolve(queue.createHandler(owner)({ requestId: 'approve', method: 'agent.conversation.approve', requestHash: 'request', planHash: 'plan', confirmationTokenId: 'token', signal: new AbortController().signal,
    params: { binding_id: 'binding', conversation_id: 'conversation', approval_json: '{"thread_id":"thread","interaction_id":"canonical","approved":true}' }, plan: { summary: 'Untrusted plugin claim' } }));
  const container = document.createElement('div'); document.body.append(container);
  const presented = vi.fn();
  const entry = queue.active()!;
  dispose = render(() => <PluginFlowerApprovalDialog entry={entry} queue={queue} onPresented={presented} approvalArmed={() => armed} />, container);
  if (loadError) await vi.waitFor(() => expect(container.querySelector('[role=alert]')?.textContent).toContain(loadError));
  else await vi.waitFor(() => expect(presented).toHaveBeenCalledTimes(1));
  return { container, pending, queue };
}
it('presents canonical arguments and preflight before authorizing the exact review', async () => {
  const { container, pending } = await mount();
  expect(container.textContent).toContain('actual arguments');
  expect(container.textContent).toContain('Actual preflight plan');
  expect(container.textContent).not.toContain('Untrusted plugin claim');
  expect(api.mock.calls.filter(([, input]) => input.method === 'PUT')).toHaveLength(0);
  container.querySelector<HTMLButtonElement>('[data-plugin-flower-approve]')!.click();
  await expect(pending).resolves.toEqual({ confirmed: true });
  expect(JSON.parse(api.mock.calls.find(([, input]) => input.method === 'PUT')![1].body)).toEqual({ installation: 'installation', binding_id: 'binding', conversation_id: 'conversation', review_id: 'review' });
});
it('keeps a failed initial review visible and cancellable without authorizing', async () => {
  const { container, pending } = await mount(true, 'AI service is unavailable');
  expect(container.querySelector<HTMLButtonElement>('[data-plugin-flower-approve]')!.disabled).toBe(true);
  [...container.querySelectorAll('button')].find(button => button.textContent === 'common.actions.cancel')!.click();
  await expect(pending).resolves.toEqual({ confirmed: false });
  expect(api.mock.calls.filter(([, input]) => input.method === 'PUT')).toHaveLength(0);
});
it('keeps replacement approvals inert and cancellation does not authorize', async () => {
  const { container, pending } = await mount(false);
  const confirm = container.querySelector<HTMLButtonElement>('[data-plugin-flower-approve]')!;
  expect(confirm.disabled).toBe(true); confirm.click();
  expect(api.mock.calls.filter(([, input]) => input.method === 'PUT')).toHaveLength(0);
  [...container.querySelectorAll('button')].find(button => button.textContent === 'common.actions.cancel')!.click();
  await expect(pending).resolves.toEqual({ confirmed: false });
});
it('retains the review when authorization fails', async () => {
  const { container, pending } = await mount();
  api.mockRejectedValueOnce(new Error('The original interaction changed'));
  container.querySelector<HTMLButtonElement>('[data-plugin-flower-approve]')!.click();
  await vi.waitFor(() => expect(container.querySelector('[role=alert]')?.textContent).toContain('original interaction changed'));
  [...container.querySelectorAll('button')].find(button => button.textContent === 'common.actions.cancel')!.click();
  await expect(pending).resolves.toEqual({ confirmed: false });
});
