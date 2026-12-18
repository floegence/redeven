import '../index.css';
import './flower-feature.css';
import { beforeEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import type { FlowerInputRequest, FlowerLiveStreamEnvelope, FlowerSubmitInputReceipt, FlowerApprovalCommandResult } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { adapter, deferred, flush, inputRequest, liveBootstrap, renderSurfaceWithDraftCoordinator, runtimeCurrentView, thread, waitFor } from './FlowerSurface.navigation.testHarness';

beforeEach(async () => { await page.viewport(1280, 900); });

function controlledStream(summaries: ReturnType<typeof thread>[]) {
  const queued: FlowerLiveStreamEnvelope[] = [{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries }];
  let wake: (() => void) | undefined;
  return {
    push(value: FlowerLiveStreamEnvelope) { queued.push(value); wake?.(); },
    async *connect({ signal }: { signal: AbortSignal }) {
      while (!signal.aborted) {
        const value = queued.shift();
        if (value) { yield value; continue; }
        await new Promise<void>((resolve) => { wake = resolve; signal.addEventListener('abort', () => resolve(), { once: true }); });
      }
    },
  };
}

async function setup(options: { request?: FlowerInputRequest; canMutate?: boolean } = {}) {
  const request = options.request ?? inputRequest({ questions: [{ id: 'answer', header: 'Answer', question: 'Provide the requested value.', response_mode: 'write', is_secret: true, choices: [] }] });
  const waiting = thread({ thread_id: 'thread-input-race', status: 'waiting_user', input_request: request });
  const other = thread({ thread_id: 'thread-other-race' });
  const stream = controlledStream([waiting, other]);
  const response = deferred<FlowerSubmitInputReceipt>();
  const submitInput = vi.fn(() => response.promise);
  const drafts = createFlowerComposerDraftCoordinator();
  const loadThread = vi.fn(async (id: string) => liveBootstrap(id === waiting.thread_id ? waiting : other));
  const runtime = renderSurfaceWithDraftCoordinator({ ...adapter(true),
    listThreads: vi.fn(async () => [waiting, other]), loadThread, submitInput,
    canMutate: options.canMutate ?? true,
    connectLiveStream: stream.connect,
  }, drafts);
  const select = async (id: string) => {
    await waitFor(() => !!runtime.querySelector(`[data-thread-id="${id}"] button`));
    (runtime.querySelector(`[data-thread-id="${id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector(`[data-thread-id="${id}"]`)?.getAttribute('data-flower-thread-active') === 'true');
  };
  await select(waiting.thread_id);
  await waitFor(() => !!runtime.querySelector('.flower-composer-continue, .flower-computer-control-actions button:last-child'));
  const input = () => runtime.querySelector('.flower-decision-surface input:not([type="radio"]), .flower-decision-surface textarea, [data-flower-bottom-mode="chat"] textarea') as HTMLInputElement;
  const type = (text: string) => { input().value = text; input().dispatchEvent(new Event('input', { bubbles: true })); };
  const submit = () => (runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).click();
  const emit = (current: ReturnType<typeof runtimeCurrentView>) => stream.push({ schema_version: 3, kind: 'thread.batch', thread_id: waiting.thread_id, current });
  return { waiting, other, request, drafts, response, submitInput, loadThread, runtime, select, type, submit, input, emit, stream };
}

it('moves edits into the ordinary draft while a structured answer awaits confirmation', async () => {
  const s = await setup();
  const badge = () => s.runtime.querySelector(`[data-thread-id="${s.waiting.thread_id}"] .flower-thread-card-action-badge`);
  expect(badge()?.textContent).toBe('Reply needed');
  s.type('first secret'); s.submit();
  const previews = () => [...s.runtime.querySelectorAll<HTMLElement>('.flower-chat-transcript [data-flower-input-response]')];
  expect(previews()).toHaveLength(1);
  expect(previews()[0].textContent).toContain('Answer hidden');
  expect(previews()[0].outerHTML).not.toContain('first secret');
  expect(badge()?.textContent).toBe('Reply needed');
  s.input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
  expect(s.submitInput).toHaveBeenCalledTimes(1);
  expect((s.runtime.querySelector('[data-flower-primary-action="stop"]') as HTMLButtonElement).disabled).toBe(false);
  await waitFor(() => Boolean(s.runtime.querySelector('[data-flower-bottom-mode="chat"] textarea')));
  s.type('new secret');
  expect(s.drafts.read(s.waiting.thread_id).value.text).toBe('new secret');
  s.response.reject(new Error('Response lost'));
  await waitFor(() => !(s.runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).disabled);
  expect(s.input().value).toBe('first secret');
  expect(s.drafts.read(s.waiting.thread_id).value.text).toBe('new secret');
  expect(previews()).toHaveLength(1);
  expect(previews()[0].textContent).toContain('Confirmation needed');
  expect(s.input().placeholder).not.toBe('Provide the requested value.');
  expect(badge()?.textContent).toBe('Reply needed');
});

it('returns to the ordinary composer while a structured answer awaits its receipt', async () => {
  const request = inputRequest({
    prompt_id: 'prompt-immediate-handoff',
    questions: [{ id: 'target', header: 'Target', question: 'Choose a target.', response_mode: 'select', choices: [
      { choice_id: 'staging', value: 'staging', label: 'Staging', kind: 'select' },
    ] }],
  });
  const s = await setup({ request });
  await waitFor(() => Boolean(s.runtime.querySelector('.flower-input-request-choice')));

  (s.runtime.querySelector('.flower-input-request-choice') as HTMLButtonElement).click();
  s.submit();

  await waitFor(() => Boolean(s.runtime.querySelector('[data-flower-bottom-mode="chat"] textarea')));
  const composer = s.runtime.querySelector('[data-flower-bottom-mode="chat"] textarea') as HTMLTextAreaElement;
  await waitFor(() => document.activeElement === composer);
  expect(s.runtime.querySelector('.flower-input-request-choice')).toBeNull();
  const responseReceipt = s.runtime.querySelector<HTMLElement>('.flower-chat-transcript [data-flower-input-response]');
  expect(responseReceipt?.textContent).toContain('staging');
  const arrivingResponse = responseReceipt?.closest<HTMLElement>('[data-flower-message-arrival]');
  expect(arrivingResponse).not.toBeNull();
  expect(getComputedStyle(responseReceipt!).animationName).toBe('flower-message-arrival');
  expect(s.submitInput).toHaveBeenCalledExactlyOnceWith({
    thread_id: s.waiting.thread_id,
    prompt_id: request.prompt_id,
    answers: { target: { choice_id: 'staging' } },
  });

  composer.value = 'Follow-up draft';
  composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  expect(composer.value).toBe('Follow-up draft');
  const ordinarySend = s.runtime.querySelector<HTMLButtonElement>('[data-flower-primary-action="send"]');
  expect(ordinarySend?.disabled).toBe(true);
  ordinarySend?.click();
  expect(s.submitInput).toHaveBeenCalledTimes(1);

  const resumed = thread({ ...s.waiting, status: 'running', input_request: undefined });
  s.response.resolve({ thread_id: s.waiting.thread_id, consumed_prompt_id: request.prompt_id,
    current: runtimeCurrentView(resumed, 2) });
  await waitFor(() => s.runtime.querySelector<HTMLTextAreaElement>('[data-flower-bottom-mode="chat"] textarea')?.value === 'Follow-up draft');
});

it('updates a background reply label from the workspace stream and agrees with the selected question', async () => {
  const s = await setup();
  await s.select(s.other.thread_id);
  const row = s.runtime.querySelector(`[data-thread-id="${s.waiting.thread_id}"]`)!;
  s.emit(runtimeCurrentView(thread({ ...s.waiting, status: 'running', input_request: undefined }), 2));
  await waitFor(() => row.getAttribute('data-flower-thread-status') === 'running');
  expect(row.querySelector('.flower-thread-card-action-badge')).toBeNull();
  s.emit(runtimeCurrentView(s.waiting, 3));
  await waitFor(() => row.querySelector('.flower-thread-card-action-badge')?.textContent === 'Reply needed');
  expect(row.getAttribute('data-flower-thread-active')).toBe('false');
  await s.select(s.waiting.thread_id);
  await waitFor(() => !!s.runtime.querySelector('.flower-composer-continue'));
  expect(s.runtime.querySelector(`[data-thread-id="${s.waiting.thread_id}"]`)).toBe(row);
  expect(s.runtime.querySelector('.flower-decision-surface')?.textContent).toContain('Provide the requested value.');
  s.emit(runtimeCurrentView({ ...s.waiting, status: 'success', input_request: undefined }, 4));
  await waitFor(() => row.getAttribute('data-flower-thread-status') === 'success');
  expect(row.querySelector('.flower-thread-card-action-badge')).toBeNull();
});

it('reconciles a lost response by reading the next prompt without replaying the answer', async () => {
  const s = await setup();
  const next = { ...s.waiting, input_request: { ...s.request, prompt_id: 'next-question', questions: [
    { ...s.request.questions[0], id: 'followup', question: 'Which follow-up?' },
  ] } };
  const resumed = liveBootstrap(next);
  s.loadThread.mockResolvedValueOnce({ ...resumed, current: runtimeCurrentView(next, 3) });
  s.type('fixture'); s.submit();
  s.response.reject(new Error('Response lost'));
  await waitFor(() => s.runtime.textContent.includes('Which follow-up?'));
  expect(s.input().value).toBe('');
  expect(s.submitInput).toHaveBeenCalledTimes(1);
});

it.each(['success', 'failure'] as const)('preserves the next question and ordinary draft after a late %s', async (outcome) => {
  const s = await setup();
  s.type('first secret'); s.submit();
  const next = { ...s.waiting, input_request: { ...s.request, prompt_id: 'prompt-next' } };
  s.emit(runtimeCurrentView(next, 3));
  await waitFor(() => s.drafts.read(s.waiting.thread_id).value.input_prompt_signature?.endsWith(':prompt-next') === true);
  s.type('next secret');
  s.drafts.open(s.waiting.thread_id).mutate((value) => ({ ...value, text: 'ordinary draft' }));
  if (outcome === 'success') s.response.resolve({ thread_id: s.waiting.thread_id, consumed_prompt_id: s.request.prompt_id,
    current: runtimeCurrentView({ ...s.waiting, status: 'success', input_request: undefined }, 2) });
  else s.response.reject(new Error('Late failure'));
  await flush(); await flush();
  expect(s.input().value).toBe('next secret');
  expect(s.drafts.read(s.waiting.thread_id).value.text).toBe('ordinary draft');
});

it('clears sensitive answers on canonical cancellation while another thread is selected', async () => {
  const s = await setup();
  s.type('ephemeral secret');
  await s.select(s.other.thread_id);
  s.emit(runtimeCurrentView({ ...s.waiting, input_request: undefined, status: 'canceled' }, 3));
  await waitFor(() => Object.keys(s.drafts.read(s.waiting.thread_id).value.input_drafts ?? {}).length === 0);
  expect(s.drafts.read(s.waiting.thread_id).value.input_prompt_signature).toBeUndefined();
});

it('rejects an obsolete option identity and preserves read-only restrictions', async () => {
  const request = inputRequest();
  const s = await setup({ request });
  s.drafts.open(s.waiting.thread_id).mutate((value) => ({ ...value, input_drafts: { target: { choice_id: 'removed', answer_kind: 'choice' } } }));
  s.submit();
  expect((s.runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).disabled).toBe(true);
  expect(s.submitInput).not.toHaveBeenCalled();
  const readonly = await setup({ canMutate: false });
  readonly.drafts.open(readonly.waiting.thread_id).mutate((value) => ({ ...value, input_drafts: { answer: { text: 'valid answer' } } }));
  readonly.submit();
  readonly.input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
  expect(readonly.submitInput).not.toHaveBeenCalled();
});

it('retains a newly arrived approval during a pending batch and keeps navigation usable', async () => {
  const approval = (id: string) => ({ action_id: id, turn_id: 'turn-fixture', run_id: 'run-fixture', tool_id: id,
    tool_name: 'terminal_exec', origin: 'main_tool' as const, state: 'requested' as const, status: 'pending' as const,
    can_approve: true, requested_at_ms: 1, summary: { label: `Run ${id}`, command: `printf ${id}` } });
  const first = approval('first'); const second = approval('second'); const later = approval('later');
  const waiting = thread({ thread_id: 'thread-batch-race', status: 'waiting_approval', approval_actions: [first, second] });
  const other = thread({ thread_id: 'thread-batch-other' });
  const stream = controlledStream([waiting, other]);
  const response = deferred<FlowerApprovalCommandResult>();
  const submitApproval = vi.fn(() => response.promise);
  const drafts = createFlowerComposerDraftCoordinator();
  const runtime = renderSurfaceWithDraftCoordinator({ ...adapter(true), listThreads: vi.fn(async () => [waiting, other]),
    loadThread: vi.fn(async (id) => liveBootstrap(id === waiting.thread_id ? waiting : other)),
    connectLiveStream: stream.connect, submitApproval }, drafts);
  await waitFor(() => !!runtime.querySelector(`[data-thread-id="${waiting.thread_id}"] button`));
  (runtime.querySelector(`[data-thread-id="${waiting.thread_id}"] button`) as HTMLButtonElement).click();
  const button = (label: string) => Array.from(runtime.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision')).find((button) => button.textContent?.trim() === label);
  await waitFor(() => !!button('Allow once · 2'));
  button('Allow once · 2')!.click();
  stream.push({ schema_version: 3, kind: 'thread.batch', thread_id: waiting.thread_id,
    current: runtimeCurrentView({ ...waiting, approval_actions: [first, second, later] }, 2) });
  await waitFor(() => runtime.querySelectorAll('[data-flower-composer-approval="true"]').length === 3);
  expect(submitApproval).toHaveBeenCalledExactlyOnceWith({ thread_id: waiting.thread_id, interaction_ids: ['first', 'second'], approved: true });
  expect(runtime.querySelector<HTMLButtonElement>('[data-flower-approval-action-id="first"] .flower-composer-approval-decision')?.disabled).toBe(true);
  expect(runtime.querySelector<HTMLButtonElement>('[data-flower-approval-action-id="later"] .flower-composer-approval-decision')?.disabled).toBe(false);
  expect(button('Allow once · 3')?.disabled).toBe(true);
  (runtime.querySelector(`[data-thread-id="${other.thread_id}"] button`) as HTMLButtonElement).click();
  await waitFor(() => runtime.querySelector(`[data-thread-id="${other.thread_id}"]`)?.getAttribute('data-flower-thread-active') === 'true');
  response.resolve({ ok: true, current: runtimeCurrentView({ ...waiting, approval_actions: [later] }, 3) });
  await flush();
  (runtime.querySelector(`[data-thread-id="${waiting.thread_id}"] button`) as HTMLButtonElement).click();
  await waitFor(() => runtime.querySelectorAll('[data-flower-composer-approval="true"]').length === 1);
  expect(runtime.querySelector('[data-flower-approval-action-id="later"]')).not.toBeNull();
});

it('uses the same pending guard for returning computer control', async () => {
  const s = await setup({ request: inputRequest({ prompt_id: 'tool-input:legacy-capture', tool_name: 'computer_capture_screenshot',
    computer_assistance: { kind: 'inspection', target_id: 'browser-main', tool_call_id: 'legacy-capture', continuation: { question_id: 'computer_control', value: 'Return control to Redi' } }, tool_call_id: 'legacy-capture', tool_id: 'legacy-capture', questions: [{ id: 'computer_control',
    header: '', question: 'Return control when ready.', response_mode: 'select',
    choices: [{ choice_id: 'return', value: 'Return control to Redi', label: 'Return control', kind: 'select' }] }] }) });
  const button = s.runtime.querySelector<HTMLButtonElement>('.flower-computer-control-actions button:last-child')!;
  button.click(); button.click();
  await waitFor(() => s.submitInput.mock.calls.length === 1);
  expect(button.disabled).toBe(true);
  s.response.reject(new Error('Try again'));
  await waitFor(() => !button.disabled);
});

it('disables the old decision when a malformed current view enters recovery', async () => {
  const s = await setup();
  s.type('draft remains available for recovery');
  const current = runtimeCurrentView(s.waiting, 2);
  s.emit({ ...current, interactions: [...current.interactions!, { ...current.interactions![0], id: 'ambiguous-input' }] });
  await waitFor(() => !!s.runtime.querySelector('[data-flower-sync-state="reconnecting"]'));
  expect(s.runtime.querySelector<HTMLButtonElement>('.flower-composer-continue')?.disabled).toBe(true);
  s.submit();
  expect(s.submitInput).not.toHaveBeenCalled();
  expect(s.input().value).toBe('draft remains available for recovery');
  s.stream.push({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [s.waiting, s.other] });
  await waitFor(() => !s.runtime.querySelector<HTMLButtonElement>('.flower-composer-continue')!.disabled);
  expect(s.runtime.querySelector('.flower-thread-sync-error')).toBeNull();
  expect(s.input().value).toBe('draft remains available for recovery');
  s.submit();
  expect(s.submitInput).toHaveBeenCalledTimes(1);
});

it('retires the consumed prompt even when its attached view cannot render', async () => {
  const s = await setup();
  s.type('fixture answer'); s.submit();
  const current = runtimeCurrentView(s.waiting, 2);
  s.response.resolve({ thread_id: s.waiting.thread_id, consumed_prompt_id: s.request.prompt_id,
    current: { ...current, interactions: [...current.interactions!, { ...current.interactions![0], id: 'ambiguous' }] } });
  await waitFor(() => s.runtime.textContent.includes('Answer received. Conversation refresh failed.'));
  expect(s.runtime.querySelector('.flower-composer-continue')).toBeNull();
  const next = { ...s.waiting, input_request: { ...s.request, prompt_id: 'actual-next' } };
  s.emit(runtimeCurrentView(next, 3));
  await waitFor(() => !!s.runtime.querySelector('.flower-composer-continue'));
  expect(s.submitInput).toHaveBeenCalledTimes(1);
});
