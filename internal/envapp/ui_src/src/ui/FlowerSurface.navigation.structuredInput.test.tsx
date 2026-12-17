// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { rediProgressScene, rediDecisionScene } from '../../../../flower_ui/src/icons/rediScene';

import type {
  FlowerThreadView,
  FlowerThreadSnapshot,
  FlowerTurnLaunchInput,
} from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import {
  activityItem,
  activityTimeline,
  adapter,
  deferred,
  flush,
  flowerSurfaceNotifications,
  inputRequest,
  inputAdmissionReceipt,
  launchReceipt,
  liveBootstrap,
  readStatus,
  renderSurfaceWithAdapter,
  thread,
  threadOrder,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

describe('FlowerSurface navigation structured input', () => {
  it('renders structured input requests in the composer while Redi waits', async () => {
    const waitingThread = thread({
      thread_id: 'thread-waiting-input',
      title: 'Waiting input',
      created_at_ms: 3_800,
      updated_at_ms: 3_900,
      status: 'waiting_user',
      input_request: inputRequest(),
      messages: [
        {
          id: 'm-waiting-input',
          role: 'assistant',
          content: 'I need one choice before continuing.',
          status: 'complete',
          created_at_ms: 3_900,
          blocks: [
            { type: 'markdown', content: 'I need one choice before continuing.' },
            activityTimeline({
              thread_id: 'thread-waiting-input',
              run_id: 'run-waiting-input',
              turn_id: 'turn-waiting-input',
              status: 'waiting',
              severity: 'blocking',
              needs_attention: true,
              items: [activityItem({
                item_id: 'tool-ask-user',
                tool_id: 'tool-ask-user',
                tool_name: 'ask_user',
                kind: 'control',
                label: 'Requested input',
                description: 'Choose the deployment target before Redi continues.',
                renderer: 'question',
                status: 'waiting',
                severity: 'blocking',
                needs_attention: true,
                attention_reasons: ['waiting'],
                payload: {
                  reason_code: 'needs_user_choice',
                  required_from_user: ['deployment_target'],
                  questions: [{
                    id: 'deployment_target',
                    header: 'Deployment target',
                    question: 'Where should Redi deploy this change?',
                  }],
                  contains_secret: false,
                },
              })],
            }),
          ],
        },
      ],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread: vi.fn(async () => liveBootstrap(waitingThread)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-waiting-input"] button')));
    (runtime.querySelector('[data-thread-id="thread-waiting-input"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-request-prompt]')));

    expect(runtime.querySelector('[data-flower-input-request-prompt]')?.getAttribute('aria-label')).toBe('Waiting for your reply');
    expect(runtime.querySelector('[data-flower-input-request-prompt]')?.textContent).toContain('Choose the deployment target before Redi continues.');
    expect(runtime.querySelector('[data-flower-input-request-prompt]')?.textContent).toContain('Where should Redi deploy this change?');
    await waitFor(() => runtime.querySelectorAll('[data-flower-input-request-prompt] [role="radiogroup"] [data-flower-input-answer-kind="choice"]').length === 2);
    expect(runtime.querySelector('[data-flower-input-request-prompt]')?.textContent).toContain('Staging');
    expect(runtime.querySelector('[data-flower-input-request-prompt]')?.textContent).toContain('Production');
    expect(runtime.querySelectorAll('[data-flower-input-request-prompt]')).toHaveLength(1);
    expect(runtime.querySelector('.flower-activity-inline')).toBeNull();
    expect(runtime.querySelector('.flower-model-status-indicator')).toBeNull();
    expect(runtime.querySelector('.flower-model-status-redi')).toBeNull();
    expect(runtime.querySelector('.flower-chat-header [data-redi-scene="ask"]')).toBeTruthy();
    expect(runtime.querySelectorAll('textarea')).toHaveLength(0);
    expect(runtime.querySelector('[role="radiogroup"]')).not.toBeNull();
    expect(runtime.querySelector('.flower-input-request-choice')).not.toBeNull();
    expect((Array.from(runtime.querySelectorAll('.flower-composer button')) as HTMLButtonElement[])
      .some((button) => button.getAttribute('aria-label') === 'Continue' && button.disabled)).toBe(true);
  });

  it('uses the bottom composer password field for secret structured input', async () => {
    const secretInputRequest = inputRequest({
      reason_code: undefined,
      required_from_user: undefined,
      contains_secret: true,
      public_summary: 'Provide the deployment token before Redi continues.',
      questions: [
        {
          id: 'deploy_token',
          header: 'Deployment token',
          question: 'Paste the deployment token.',
          is_secret: true,
          response_mode: 'write',
          write_placeholder: 'Deployment token',
        },
      ],
    });
    const waitingThread = thread({
      thread_id: 'thread-secret-input',
      title: 'Secret input',
      created_at_ms: 3_820,
      updated_at_ms: 3_920,
      status: 'waiting_user',
      input_request: secretInputRequest,
    });
    const continuedThread = thread({
      thread_id: 'thread-secret-input',
      title: 'Secret input',
      created_at_ms: 3_820,
      updated_at_ms: 4_020,
      status: 'running',
      input_request: null,
    });
    const submitInput = vi.fn(async () => inputAdmissionReceipt(continuedThread.thread_id, secretInputRequest.prompt_id));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread: vi.fn(async () => liveBootstrap(waitingThread)),
      submitInput,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-secret-input"] button')));
    (runtime.querySelector('[data-thread-id="thread-secret-input"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-composer input[type="password"]')));

    expect(runtime.querySelectorAll('.flower-composer input[type="password"]')).toHaveLength(1);
    expect(runtime.querySelector('.flower-composer textarea')).toBeNull();

    const password = runtime.querySelector('.flower-composer input[type="password"]') as HTMLInputElement;
    expect(password.placeholder).toBe('Deployment token');
    password.value = 'secret-token';
    password.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await flush();
    (runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).click();
    await waitFor(() => submitInput.mock.calls.length > 0);

    expect(submitInput).toHaveBeenCalledWith({
      thread_id: 'thread-secret-input',
      prompt_id: 'prompt-ask-user',
      answers: {
        deploy_token: {
          text: 'secret-token',
        },
      },
    });
  });

  it('shows the secret question after settlement without exposing its answer', async () => {
    const settledThread = thread({
      thread_id: 'thread-secret-input-settled',
      title: 'Secret input settled',
      status: 'success',
      messages: [{
        id: 'interaction-secret-input',
        thread_id: 'thread-secret-input-settled',
        turn_id: 'turn-secret-input',
        run_id: 'run-secret-input',
        role: 'user',
        content: 'Paste the deployment token.',
        status: 'complete',
        created_at_ms: 4_020,
        blocks: [{
          type: 'input-response',
          questions: [{
            question_id: 'deploy_token',
            question: 'Paste the deployment token.',
            redacted: true,
          }],
        }],
      }],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [settledThread]),
      loadThread: vi.fn(async () => liveBootstrap(settledThread)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-secret-input-settled"] button')));
    (runtime.querySelector('[data-thread-id="thread-secret-input-settled"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-response]')));

    const response = runtime.querySelector('[data-flower-input-response]');
    expect(response?.textContent).toContain('Paste the deployment token.');
    expect(response?.textContent).toContain('Answer hidden');
    expect(runtime.textContent).not.toContain('secret-token');
  });

  it('submits selected structured input through the adapter and keeps the same thread', async () => {
    const waitingThread = thread({
      thread_id: 'thread-submit-input',
      title: 'Submit input',
      created_at_ms: 3_850,
      updated_at_ms: 3_950,
      status: 'waiting_user',
      input_request: inputRequest(),
      messages: [
        {
          id: 'm-submit-input',
          role: 'assistant',
          content: 'Choose a target.',
          status: 'complete',
          created_at_ms: 3_950,
        },
      ],
    });
    const continuedThread = thread({
      thread_id: 'thread-submit-input',
      title: 'Submit input',
      created_at_ms: 3_850,
      updated_at_ms: 4_100,
      status: 'running',
      input_request: null,
      messages: [
        ...waitingThread.messages,
        {
          id: 'interaction-submit-input',
          thread_id: 'thread-submit-input',
          turn_id: 'turn-submit-input',
          run_id: 'run-submit-input',
          role: 'user',
          content: 'Where should Redi deploy this change?\nStaging',
          status: 'complete',
          created_at_ms: 4_050,
          blocks: [{
            type: 'input-response',
            questions: [{
              question_id: 'target',
              question: 'Where should Redi deploy this change?',
              answer: 'Staging',
            }],
          }],
        },
        {
          id: 'm-continued',
          role: 'assistant',
          content: 'Continuing with staging.',
          status: 'complete',
          created_at_ms: 4_100,
        },
      ],
    });
    const submitInput = vi.fn(async () => ({
      thread_id: continuedThread.thread_id,
      consumed_prompt_id: waitingThread.input_request!.prompt_id,
      current: liveBootstrap(continuedThread, 2).current,
    }));
    const loadThread = vi.fn(async () => liveBootstrap(loadThread.mock.calls.length === 1 ? waitingThread : continuedThread));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread,
      submitInput,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-submit-input"] button')));
    (runtime.querySelector('[data-thread-id="thread-submit-input"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-request-prompt]')));

    (Array.from(runtime.querySelectorAll('.flower-input-request-choice')) as HTMLButtonElement[])
      .find((button) => button.textContent?.includes('Staging'))?.click();
    await flush();
    (runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).click();
    await waitFor(() => submitInput.mock.calls.length > 0);

    expect(submitInput).toHaveBeenCalledWith({
      thread_id: 'thread-submit-input',
      prompt_id: 'prompt-ask-user',
      answers: {
        target: {
          choice_id: 'staging',
        },
      },
    });
    expect(runtime.querySelector('[data-flower-input-request-prompt]')).toBeNull();
    const response = runtime.querySelector('[data-flower-input-response]');
    expect(response?.textContent).toContain('Answered');
    expect(response?.textContent).toContain('Where should Redi deploy this change?');
    expect(response?.textContent).toContain('Staging');
    expect(response?.querySelector('.flower-input-request-choice')).toBeNull();
    expect(loadThread).toHaveBeenCalledTimes(1);
    expect(runtime.querySelector('[data-thread-id="thread-submit-input"]')).not.toBeNull();
  });

  it('shows structured input submission failures in the composer without losing the answer', async () => {
    const waitingThread = thread({
      thread_id: 'thread-input-error',
      title: 'Input error',
      created_at_ms: 3_860,
      updated_at_ms: 3_960,
      status: 'waiting_user',
      input_request: inputRequest(),
    });
    const submitInput = vi.fn(async () => {
      throw new Error('Redi is no longer waiting for that input.');
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread: vi.fn(async () => liveBootstrap(waitingThread)),
      submitInput,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-input-error"] button')));
    (runtime.querySelector('[data-thread-id="thread-input-error"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-request-prompt]')));

    (Array.from(runtime.querySelectorAll('.flower-input-request-choice')) as HTMLButtonElement[])
      .find((button) => button.textContent?.includes('Production'))?.click();
    await flush();
    (runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).click();
    await waitFor(() => flowerSurfaceNotifications().some((notice) => notice.message.includes('Redi is no longer waiting for that input.')));

    expect(flowerSurfaceNotifications()).toContainEqual(expect.objectContaining({
      tone: 'error',
      title: 'Redi could not send.',
      message: 'Redi is no longer waiting for that input.',
    }));
    expect(runtime.querySelector('.flower-composer-error')).toBeNull();
    expect(runtime.querySelector('.flower-composer-continue')?.getAttribute('aria-label')).toBe('Continue');
    expect(runtime.querySelector('.flower-input-request-choice-selected')?.textContent).toContain('Production');
  });

  it('restores a failed structured answer after navigating away and back', async () => {
    const waitingThread = thread({
      thread_id: 'thread-input-error-navigation',
      title: 'Input error navigation',
      status: 'waiting_user',
      input_request: inputRequest(),
    });
    const otherThread = thread({
      thread_id: 'thread-input-error-other',
      title: 'Other thread',
      status: 'idle',
    });
    const delayedReceipt = deferred<ReturnType<typeof inputAdmissionReceipt>>();
    const submitInput = vi.fn(() => delayedReceipt.promise);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread, otherThread]),
      loadThread: vi.fn(async (threadID) => liveBootstrap(threadID === waitingThread.thread_id ? waitingThread : otherThread)),
      submitInput,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-input-error-navigation"] button')));
    (runtime.querySelector('[data-thread-id="thread-input-error-navigation"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-request-prompt]')));
    (Array.from(runtime.querySelectorAll('.flower-input-request-choice')) as HTMLButtonElement[])
      .find((button) => button.textContent?.includes('Production'))?.click();
    await flush();
    (runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).click();
    await waitFor(() => submitInput.mock.calls.length === 1);
    (runtime.querySelector('[data-thread-id="thread-input-error-other"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.textContent?.includes('Other thread') ?? false);

    delayedReceipt.reject(new Error('Redi is no longer waiting for that input.'));
    await flush();
    (runtime.querySelector('[data-thread-id="thread-input-error-navigation"] button') as HTMLButtonElement).click();

    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-request-prompt]')));
    expect(runtime.querySelector('.flower-input-request-choice-selected')?.textContent).toContain('Production');
  });

  it('keeps waiting detail until a terminal current view replaces it', async () => {
    const detailedThread = thread({
      thread_id: 'thread-waiting-summary-refresh',
      title: 'Waiting survives refresh',
      created_at_ms: 3_870,
      updated_at_ms: 3_970,
      status: 'waiting_user',
      input_request: inputRequest(),
    });
    const summaryOnlyThread = {
      ...detailedThread,
      updated_at_ms: 4_200,
      status: 'success' as const,
      messages: [],
      input_request: undefined,
      error: undefined,
    };
    let listSnapshot: readonly FlowerThreadSnapshot[] = [detailedThread];
    let delayedDetailReloadStarted = false;
    const terminalDetail = deferred<FlowerThreadView>();
    const loadThread = vi.fn(() => {
      if (loadThread.mock.calls.length === 1) {
        return Promise.resolve(liveBootstrap(detailedThread));
      }
      delayedDetailReloadStarted = true;
      return terminalDetail.promise;
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => listSnapshot),
      loadThread,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-waiting-summary-refresh"] button')));
    (runtime.querySelector('[data-thread-id="thread-waiting-summary-refresh"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-request-prompt]')));

    listSnapshot = [summaryOnlyThread];
    (runtime.querySelector('.flower-thread-refresh-button') as HTMLButtonElement).click();
    await waitFor(() => delayedDetailReloadStarted);

    expect(runtime.querySelector('[data-flower-input-request-prompt]')).not.toBeNull();
    const stopWhileSyncing = runtime.querySelector('.flower-composer-stop') as HTMLButtonElement;
    expect(stopWhileSyncing).not.toBeNull();
    expect(stopWhileSyncing.disabled).toBe(false);

    terminalDetail.resolve(liveBootstrap(summaryOnlyThread, 2));
    await waitFor(() => runtime.querySelector('[data-flower-input-request-prompt]') === null);
  });

  it('ignores stale input requests when the thread is no longer waiting for user input', async () => {
    const staleThread = thread({
      thread_id: 'thread-stale-input',
      title: 'Stale input',
      created_at_ms: 3_890,
      updated_at_ms: 3_990,
      status: 'success',
      input_request: inputRequest(),
      messages: [
        {
          id: 'm-stale',
          role: 'assistant',
          content: 'This should behave like a normal thread.',
          status: 'complete',
          created_at_ms: 3_990,
        },
      ],
    });
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => launchReceipt(staleThread.thread_id, 'turn-stale-input', 'start', input.client_request_id));
    const submitInput = vi.fn(async () => inputAdmissionReceipt(staleThread.thread_id, 'unused-prompt'));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [staleThread]),
      loadThread: vi.fn(async () => liveBootstrap(staleThread)),
      launchTurn,
      submitInput,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-stale-input"] button')));
    (runtime.querySelector('[data-thread-id="thread-stale-input"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.textContent?.includes('This should behave like a normal thread.') ?? false);

    expect(runtime.querySelector('[data-flower-input-request-prompt]')).toBeNull();
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(false);
    textarea.value = 'Hello';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();
    await waitFor(() => launchTurn.mock.calls.length > 0);
    expect(submitInput).not.toHaveBeenCalled();
  });

  it('preserves cached details for non-selected threads during summary-only list refreshes', async () => {
    const detailedThread = thread({
      thread_id: 'thread-background',
      title: 'Background detail',
      created_at_ms: 4_000,
      updated_at_ms: 4_100,
      messages: [
        {
          id: 'm-background',
          role: 'assistant',
          content: 'Background preview remains available.',
          status: 'complete',
          created_at_ms: 4_100,
        },
      ],
    });
    const selectedThread = thread({
      thread_id: 'thread-selected',
      title: 'Selected thread',
      created_at_ms: 5_000,
      updated_at_ms: 5_100,
    });
    const refreshedDetailedThread = {
      ...detailedThread,
      updated_at_ms: 4_500,
      read_status: readStatus(false, 4_500, 'idle'),
    };
    const summaryOnlyBackground = {
      ...refreshedDetailedThread,
      messages: [],
      error: undefined,
    };
    let listSnapshot: readonly FlowerThreadSnapshot[] = [selectedThread, detailedThread];
    let backgroundLoads = 0;
    const loadThread = vi.fn((threadID: string) => {
      if (threadID === 'thread-background') {
        backgroundLoads += 1;
        return Promise.resolve(liveBootstrap(
          backgroundLoads === 1 ? detailedThread : refreshedDetailedThread,
          backgroundLoads,
        ));
      }
      return Promise.resolve(liveBootstrap(selectedThread));
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => listSnapshot),
      loadThread,
    });

    await waitFor(() => threadOrder(runtime).includes('thread-background'));

    (runtime.querySelector('[data-thread-id="thread-background"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.textContent?.includes('Background preview remains available.') ?? false);
    (runtime.querySelector('[data-thread-id="thread-selected"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-thread-card-active')?.getAttribute('data-thread-id') === 'thread-selected');
    listSnapshot = [selectedThread, summaryOnlyBackground];
    (runtime.querySelector('.flower-thread-refresh-button') as HTMLButtonElement).click();
    await flush();
    (runtime.querySelector('[data-thread-id="thread-background"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-thread-card-active')?.getAttribute('data-thread-id') === 'thread-background');
    await waitFor(() => backgroundLoads === 2);

    expect(runtime.textContent).toContain('Background preview remains available.');
    expect(backgroundLoads).toBe(2);
  });

  it('shows a loading state instead of the empty state while first-loading a summary-only thread', async () => {
    const summaryThread = thread({
      thread_id: 'thread-summary-only',
      title: 'Summary only',
      created_at_ms: 4_800,
      updated_at_ms: 4_900,
      messages: [],
      error: undefined,
    });
    let loadStarted = false;
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [summaryThread]),
      loadThread: vi.fn(() => {
        loadStarted = true;
        return new Promise<FlowerThreadView>(() => undefined);
      }),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-summary-only"] button')));
    (runtime.querySelector('[data-thread-id="thread-summary-only"] button') as HTMLButtonElement).click();
    await waitFor(() => loadStarted && Boolean(runtime.querySelector('.flower-thread-loading')));

    expect(runtime.querySelector('.flower-thread-loading')?.textContent).toContain('Loading…');
    expect(runtime.querySelector('.flower-thread-loading')?.closest('.flower-chat-notices')).not.toBeNull();
    expect(runtime.querySelectorAll('.flower-thread-loading .flower-thread-wave-bar')).toHaveLength(4);
    expect(runtime.querySelector('.flower-thread-loading-line')).toBeNull();
    expect(runtime.textContent).not.toContain('Redi can work from this runtime');
  });
});


describe('Redi poses follow explicit run state', () => {
  it('distinguishes decisions and observed outcomes', () => {
    expect(rediDecisionScene('waiting_approval')).toBe('approval');
    expect(rediDecisionScene('waiting_user')).toBe('ask');
    expect(rediDecisionScene('success')).toBe('done');
    expect(rediDecisionScene('failed')).toBe('failed');
    expect(rediDecisionScene('canceled')).toBe('stop');
    expect(rediDecisionScene('read_only')).toBe('idle');
  });

  it('ignores stale output, unconfirmed thinking and search words in plain text', () => {
    const message = { id: 'm', run_id: 'r', role: 'assistant', created_at_ms: 1, status: 'streaming', content: '' } as const;
    const progress = { kind: 'streaming', runID: 'r' };
    const thinking = { ...message, blocks: [{ type: 'thinking' }] } as const;
    expect(rediProgressScene(progress, thinking)).toBe('working');
    expect(rediProgressScene(progress, { ...thinking, live: true })).toBe('think');
    expect(rediProgressScene(progress, { ...thinking, live: true, run_id: 'previous' })).toBe('working');
    expect(rediProgressScene(progress, { ...message, content: 'web_search' })).toBe('write');
    const tool = { kind: 'tool_execution', runID: 'r' };
    const blocks = [activityTimeline({ thread_id: 'thread', turn_id: 't', run_id: 'r', status: 'running',
      items: [activityItem({ tool_name: 'file_search', status: 'running' })] })];
    expect(rediProgressScene(tool, { ...message, blocks })).toBe('search');
    expect(rediProgressScene(tool, { ...message, blocks, run_id: 'previous' })).toBe('tool');
    expect(rediProgressScene({ kind: 'compacting', runID: 'r' }, { ...message, blocks })).toBe('compact');
  });
});
