import '../index.css';
import type { FlowerStopThreadInput } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { page, userEvent } from 'vitest/browser';

import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import flowerFeatureStyles from './flower-feature.css?inline';
import { FlowerConversationLayout } from '../../../../flower_ui/src/FlowerConversationLayout';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';
import decisionFixtures from '../../../../flower_ui/src/testdata/decisionCurrentViews.json';
import type { FlowerLiveStreamEnvelope, FlowerRuntimeCurrentView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';

import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import {
  adapter,
  approvalCommandResult,
  clearFlowerSurfaceNotifications,
  deferred,
  flowerSurfaceNotifications,
  flush,
  inputRequest,
  liveBootstrap,
  renderSurfaceWithAdapter,
  renderSurfaceWithAdapterProps,
  renderSurfaceWithDraftCoordinator,
  runtimeCurrentView,
  thread,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

function decisionLiveStream(summaries: () => ReturnType<typeof thread>[]) {
  const queue: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  return {
    publish(current: FlowerRuntimeCurrentView) {
      queue.push({ schema_version: 3, kind: 'thread.batch', thread_id: current.thread_id, current });
      wake?.();
    },
    async *connect({ signal }: { signal: AbortSignal }) {
      yield { schema_version: 3 as const, kind: 'ready' as const, baseline_complete: true, summaries: summaries() };
      const abort = () => wake?.();
      signal.addEventListener('abort', abort, { once: true });
      try {
        while (!signal.aborted) {
          const event = queue.shift();
          if (event) yield event;
          else await new Promise<void>(resolve => { wake = resolve; });
        }
      } finally { signal.removeEventListener('abort', abort); }
    },
  };
}

describe('Redi bottom decision surface', () => {
  beforeEach(async () => {
    await page.viewport(1280, 900);
    const featureStyle = document.createElement('style');
    featureStyle.textContent = flowerFeatureStyles;
    document.head.append(featureStyle);
    onTestFinished(() => featureStyle.remove());
  });

  it('renders published runtime fields with compact rows and submits the established option value', async () => {
    const current = decisionFixtures.ask_rich as FlowerRuntimeCurrentView;
    const waiting = applyFlowerRuntimeCurrentView(thread({ thread_id: current.thread_id }), current);
    const submitInput = vi.fn(async (input: { thread_id: string }) => ({ thread_id: input.thread_id, consumed_prompt_id: 'decision-interaction',
      current: { ...current, view_version: 2, interactions: [], activity: 'idle' as const, last_outcome: 'completed' as const } }));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true),
      listThreads: vi.fn(async () => [waiting]), loadThread: vi.fn(async () => ({ thread: waiting, current })), submitInput });
    Object.assign(runtime.style, { width: '1280px', height: '800px' });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-fixture"] button')));
    (runtime.querySelector('[data-thread-id="thread-fixture"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('.flower-decision-surface [role="radio"]').length === 2);
    expect(runtime.querySelector('[data-flower-input-answer-kind="custom"]')).not.toBeNull();
    const surface = runtime.querySelector('.flower-decision-surface') as HTMLElement;
    expect(surface.querySelector('.flower-input-request-question-header')?.textContent).toBe('Release channel');
    expect(surface.querySelector('.flower-input-request-question-text')?.textContent).toBe('Which release channel should Redi use?');
    expect(surface.textContent).toContain('Use the version tested for production.');
    expect(surface.textContent).not.toContain('Answer this question to continue.');
    expect(surface.querySelector('.flower-input-request-description')).toBeNull();
    expect(surface.hasAttribute('data-floe-input-surface')).toBe(false);
    (surface.querySelector('[data-flower-input-answer-kind="custom"]') as HTMLButtonElement).click();
    await waitFor(() => Boolean(surface.querySelector('textarea')));
    expect(surface.hasAttribute('data-floe-input-surface')).toBe(true);
    expect(surface.querySelector('textarea')?.getAttribute('placeholder')).toBe('Describe another channel');
    await userEvent.click(surface.querySelector('.flower-input-request-choice')!);
    await waitFor(() => !surface.querySelector('textarea'));
    expect(surface.hasAttribute('data-floe-input-surface')).toBe(false);
    (surface.querySelector('.flower-composer-continue') as HTMLButtonElement).click();
    await waitFor(() => submitInput.mock.calls.length === 1);
    expect(submitInput.mock.calls[0]?.[0]).toMatchObject({ answers: { channel: { choice_id: 'Stable' } } });
  });

  it.each(['ask_sparse', 'ask_long', 'ask_zh', 'approval_date', 'approval_date_zh', 'approval_multiline'] as const)(
    'keeps real %s content and controls inside light, dark, and narrow containers', async (fixtureName) => {
      const current = decisionFixtures[fixtureName] as FlowerRuntimeCurrentView;
      const waiting = applyFlowerRuntimeCurrentView(thread({ thread_id: current.thread_id }), current);
      const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [waiting]),
        loadThread: vi.fn(async () => ({ thread: waiting, current })) }, { presentation: 'companion', companionOpen: true, engaged: true, transcriptVisible: true });
      await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-fixture"] button')));
      (runtime.querySelector('[data-thread-id="thread-fixture"] button') as HTMLButtonElement).click();
      await waitFor(() => Boolean(runtime.querySelector('.flower-decision-surface')));
      const surface = runtime.querySelector('.flower-decision-surface') as HTMLElement;
      const originalTheme = document.documentElement.className;
      onTestFinished(() => { document.documentElement.className = originalTheme; });
      for (const dark of [false, true]) {
        document.documentElement.classList.toggle('dark', dark);
        for (const width of [900, 360]) {
          runtime.style.width = `${width}px`;
          await flush();
          expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
          expect(surface.hasAttribute('data-floe-input-surface')).toBe(false);
          for (const button of surface.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-actions button, .flower-input-request-actions button')) {
            const bounds = button.getBoundingClientRect();
            expect(bounds.left).toBeGreaterThanOrEqual(surface.getBoundingClientRect().left);
            expect(bounds.right).toBeLessThanOrEqual(surface.getBoundingClientRect().right);
            expect(Number.parseFloat(getComputedStyle(button).borderRadius)).toBeGreaterThanOrEqual(bounds.height / 2);
          }
        }
      }
      if (fixtureName.startsWith('ask')) {
        await waitFor(() => surface.querySelectorAll('.flower-input-request-choice').length === 2);
        const choices = Array.from(surface.querySelectorAll<HTMLElement>('.flower-input-request-choice'));
        for (const choice of choices) {
          expect(getComputedStyle(choice).minHeight).toBe(choice.classList.contains('flower-input-request-choice-described') ? '40px' : '28px');
        }
        expect(getComputedStyle(surface.querySelector('.flower-input-request-choice-grid')!).gap).toBe('2px');
      } else {
        expect(surface.querySelector('.flower-approval-operation-label')?.textContent).toBe(current.interactions![0].approval!.label);
        expect(surface.querySelector('.flower-approval-question')).toBeNull();
        expect(surface.querySelector('.flower-approval-risk')).toBeNull();
        expect(surface.querySelector('.flower-approval-command-text')?.textContent).toBe(current.interactions![0].approval!.command);
        const operation = surface.querySelector('.flower-approval-operation')!;
        expect(getComputedStyle(operation).borderTopWidth).toBe('0px');
        expect(getComputedStyle(operation).borderBottomWidth).toBe('0px');
      }
    },
  );

  it('does not describe a computer write effect as modifying files', async () => {
    const current: FlowerRuntimeCurrentView = { ...decisionFixtures.approval_date as FlowerRuntimeCurrentView,
      interactions: [{ ...decisionFixtures.approval_date.interactions[0], kind: 'approval',
        approval: { label: 'Click the selected control', effects: ['write'], tool_name: 'computer_click', tool_call_id: 'decision-call' } }] };
    const waiting = applyFlowerRuntimeCurrentView(thread({ thread_id: current.thread_id }), current);
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [waiting]), loadThread: vi.fn(async () => ({ thread: waiting, current })) });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-fixture"] button')));
    (runtime.querySelector('[data-thread-id="thread-fixture"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-approval-operation-label')));
    expect(runtime.querySelector('.flower-approval-operation-label')?.textContent).toBe('Click the selected control');
    expect(runtime.querySelector('.flower-approval-risk')).toBeNull();
  });

  const approval = (id: string, overrides: Record<string, unknown> = {}) => ({
    action_id: id,
    origin: 'main_tool' as const,
    run_id: 'run-decision-surface',
    tool_id: `tool-${id}`,
    tool_name: 'terminal_exec',
    state: 'requested' as const,
    status: 'pending' as const,
    requested_at_ms: 20_000,
    can_approve: true,
    surface_role: 'primary_action' as const,
    summary: { label: id, command: `printf ${id}` },
    ...overrides,
  });

  it('keeps non-actionable approvals visible and disables every decision', async () => {
    for (const configuration of [
      { label: 'capability', action: approval('approval-no-capability', { can_approve: false, read_only_reason: 'Approval is unavailable in this adapter.' }), adapter: adapter(true) },
      { label: 'adapter', action: approval('approval-read-only-adapter'), adapter: { ...adapter(true), canMutate: false } },
    ]) {
      const waitingThread = thread({
        thread_id: `thread-${configuration.label}-approval`,
        status: 'waiting_approval',
        approval_actions: [configuration.action],
      });
      const runtime = renderSurfaceWithAdapter({
        ...configuration.adapter,
        listThreads: vi.fn(async () => [waitingThread]),
        loadThread: vi.fn(async () => liveBootstrap(waitingThread, 20)),
      });
      await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${waitingThread.thread_id}"] button`)));
      (runtime.querySelector(`[data-thread-id="${waitingThread.thread_id}"] button`) as HTMLButtonElement).click();
      await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));
      const surface = runtime.querySelector('[data-flower-bottom-mode="approval"]') as HTMLElement;
      expect(surface.querySelector('textarea')).toBeNull();
      expect(surface.querySelector('.flower-composer-footer')).toBeNull();
      const decisions = Array.from(surface.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'));
      expect(decisions.length).toBeGreaterThanOrEqual(2);
      expect(decisions.every((button) => button.disabled)).toBe(true);
      expect(surface.textContent?.toLowerCase()).toMatch(/unavailable|read-only|readonly/);
    }
  });

  it('replaces the chat composer with a single-layer input request surface', async () => {
    const request = inputRequest({
      prompt_id: 'prompt-decision-surface',
      questions: [{
        id: 'release-channel',
        header: 'Release channel',
        question: 'Which release channel should Redi use?',
        response_mode: 'select_or_write',
        choices: [
          { choice_id: 'stable', value: 'stable', label: 'Stable', kind: 'select' },
          { choice_id: 'beta', value: 'beta', label: 'Beta', kind: 'select' },
          { choice_id: 'nightly', value: 'nightly', label: 'Nightly', kind: 'select' },
        ],
        choices_exhaustive: false,
        write_label: 'Something else',
        write_placeholder: 'Describe another channel',
      }],
    });
    const waitingThread = thread({
      thread_id: 'thread-input-decision-surface',
      status: 'waiting_user',
      input_request: request,
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread: vi.fn(async () => liveBootstrap(waitingThread, 20)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-input-decision-surface"] button')));
    (runtime.querySelector('[data-thread-id="thread-input-decision-surface"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="input_request"]')));

    const surface = runtime.querySelector('[data-flower-bottom-mode="input_request"]') as HTMLElement;
    expect(surface.querySelector('[data-flower-input-request-prompt]')).not.toBeNull();
    expect(surface.querySelector('.flower-composer-footer')).toBeNull();
    expect(surface.querySelector('.flower-composer-controls-viewport')).toBeNull();
    expect(surface.querySelector('.flower-composer-attachment-button')).toBeNull();
    expect(surface.querySelector('.flower-composer-draft-presence')).toBeNull();
    expect(surface.classList.contains('flower-decision-surface')).toBe(true);
    expect(surface.querySelector('.flower-decision-surface')).toBeNull();
    await waitFor(() => surface.querySelectorAll('[role="radio"]').length === 3);
    const radios = Array.from(surface.querySelectorAll<HTMLElement>('[role="radio"]'));
    expect(radios).toHaveLength(3);
    const choices = Array.from(surface.querySelectorAll<HTMLElement>('.flower-input-request-choice:not(.flower-input-request-choice-custom)'));
    const firstChoice = choices[0]!.getBoundingClientRect();
    const secondChoice = choices[1]!.getBoundingClientRect();
    expect(secondChoice.top).toBeGreaterThanOrEqual(firstChoice.bottom);
    expect(getComputedStyle(choices[0]!).borderTopWidth).toBe('0px');
    expect(surface.querySelector('[role="radiogroup"]')).not.toBeNull();
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
    const other = surface.querySelector('[data-flower-input-answer-kind="custom"]') as HTMLButtonElement;
    expect(other.textContent).toContain('Something else');
    expect(other.parentElement?.querySelector('.flower-input-request-choice-custom-icon')).not.toBeNull();
    expect(surface.querySelector('[data-flower-input-custom-answer]')).toBeNull();
    expect(surface.querySelector('.flower-composer-continue')?.getAttribute('aria-label')).toBe('Continue');
    radios[0]!.focus();
    radios[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(radios[1]);
    expect(radios[1]!.getAttribute('aria-checked')).toBe('true');
    expect(surface.querySelector('.flower-input-request-navigation')).toBeNull();
    await userEvent.click(other);
    const field = surface.querySelector<HTMLTextAreaElement>('textarea')!;
    await userEvent.fill(field, '  ');
    expect(surface.querySelector<HTMLButtonElement>('.flower-input-request-submit')!.disabled).toBe(true);
    await userEvent.fill(field, 'Canary');
    await userEvent.keyboard('{Escape}');
    expect(radios[1]!.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement?.classList.contains('flower-input-request-choice-custom')).toBe(true);
    await userEvent.keyboard('{Enter}');
    expect(surface.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Canary');
  });

  it('submits custom text when write_label is omitted', async () => {
    const current = decisionFixtures.ask_sparse as FlowerRuntimeCurrentView;
    const waiting = applyFlowerRuntimeCurrentView(thread({ thread_id: current.thread_id }), current);
    const submitInput = vi.fn(async (input: { thread_id: string }) => ({
      thread_id: input.thread_id,
      consumed_prompt_id: 'decision-interaction',
      current: { ...current, view_version: 2, interactions: [], activity: 'idle' as const, last_outcome: 'completed' as const },
    }));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waiting]),
      loadThread: vi.fn(async () => ({ thread: waiting, current })),
      submitInput,
    });

    Object.assign(runtime.style, { width: '1280px', height: '800px' });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-fixture"] button')));
    (runtime.querySelector('[data-thread-id="thread-fixture"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-answer-kind="custom"]')));

    const custom = runtime.querySelector('[data-flower-input-answer-kind="custom"]') as HTMLButtonElement;
    expect(custom.textContent).toContain('None of the above / Other');
    custom.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-custom-answer]')));
    const answer = runtime.querySelector('[data-flower-input-custom-answer]') as HTMLTextAreaElement;
    await userEvent.type(answer, 'Gamma channel');
    const continueButton = runtime.querySelector('.flower-composer-continue') as HTMLButtonElement;
    await waitFor(() => continueButton.disabled === false);
    continueButton.click();
    await waitFor(() => submitInput.mock.calls.length === 1);
    expect(submitInput.mock.calls[0]?.[0]).toMatchObject({ answers: { channel: { text: 'Gamma channel' } } });
  });

  it('preserves fixed choices and custom drafts without retired ask-user metadata', async () => {
    const request = inputRequest({
      reason_code: undefined,
      required_from_user: undefined,
      prompt_id: 'prompt-mutually-exclusive-answer',
      questions: [{
        id: 'preference',
        header: 'Travel preference',
        question: 'What kind of trip would you prefer?',
        response_mode: 'select_or_write',
        choices: [
          { choice_id: 'hiking', value: 'hiking', label: 'Nature and hiking', kind: 'select' },
          { choice_id: 'city', value: 'city', label: 'City and culture', kind: 'select' },
        ],
        write_label: 'None of the above / Other',
        write_placeholder: 'Describe your preference',
      }],
    });
    const waitingThread = thread({
      thread_id: 'thread-mutually-exclusive-answer',
      status: 'waiting_user',
      input_request: request,
    });
    const submitInput = vi.fn(async (input) => ({
      thread_id: input.thread_id,
      consumed_prompt_id: input.prompt_id,
      current: {
        thread_id: input.thread_id,
        view_version: 21,
        activity: 'active' as const,
        run_id: waitingThread.active_run_id,
        turn_id: 'turn-fixture',
        run_progress: { phase: 'streaming' as const },
        interactions: [],
      },
    }));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread: vi.fn(async () => liveBootstrap(waitingThread, 20)),
      submitInput,
    });

    Object.assign(runtime.style, { width: '1280px', height: '800px' });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-mutually-exclusive-answer"] button')));
    (runtime.querySelector('[data-thread-id="thread-mutually-exclusive-answer"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-answer-kind="custom"]')));

    const other = runtime.querySelector('[data-flower-input-answer-kind="custom"]') as HTMLButtonElement;
    other.click();
    await waitFor(() => document.activeElement === runtime.querySelector('[data-flower-input-custom-answer]'));
    const customInput = runtime.querySelector('[data-flower-input-custom-answer]') as HTMLTextAreaElement;
    expect(other.isConnected).toBe(false);
    expect((runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).disabled).toBe(true);
    customInput.value = 'A quiet coastal village';
    customInput.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    await waitFor(() => !(runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).disabled);

    const hiking = Array.from(runtime.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
      .find((radio) => radio.closest('label')?.textContent?.includes('Nature and hiking'))!;
    await userEvent.click(hiking.closest('label')!);
    await waitFor(() => hiking.getAttribute('aria-checked') === 'true');
    expect(runtime.querySelector('[data-flower-input-custom-answer]')).toBeNull();
    runtime.querySelector<HTMLButtonElement>('[data-flower-input-answer-kind="custom"]')!.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-custom-answer]')));
    expect((runtime.querySelector('[data-flower-input-custom-answer]') as HTMLTextAreaElement).value).toBe('A quiet coastal village');
    hiking.click();
    await waitFor(() => hiking.getAttribute('aria-checked') === 'true');
    (runtime.querySelector('.flower-composer-continue') as HTMLButtonElement).click();
    await waitFor(() => submitInput.mock.calls.length === 1);
    expect(submitInput.mock.calls[0]?.[0].answers).toEqual({ preference: { choice_id: 'hiking' } });
  });

  it('prioritizes input over approval, then advances to approval before chat', async () => {

    const request = inputRequest({ prompt_id: 'prompt-input-before-approval' });
    const action = approval('approval-after-input');
    const waitingThread = thread({
      thread_id: 'thread-input-before-approval',
      status: 'waiting_user',
      input_request: request,
      approval_actions: [action],
    });
    const submitInput = vi.fn(async () => ({
      thread_id: waitingThread.thread_id,
      consumed_prompt_id: request.prompt_id,
      current: {
        thread_id: waitingThread.thread_id,
        view_version: 21,
        activity: 'active' as const,
        run_id: waitingThread.active_run_id,
        turn_id: 'turn-fixture',
        run_progress: { phase: 'streaming' as const },
        interactions: [
          { id: request.prompt_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'input' as const, resolved: true },
          {
            id: action.action_id,
            turn_id: 'turn-fixture',
            run_id: 'run-fixture',
            kind: 'approval' as const,
            tool_call_id: action.tool_id,
            resolved: false,
            approval: { label: action.summary.label, command: action.summary.command, tool_name: action.tool_name, tool_call_id: action.tool_id },
          },
        ],
      },
    }));
    const submitApproval = vi.fn(async () => ({
      ok: true as const,
      current: {
        thread_id: waitingThread.thread_id,
        view_version: 22,
        activity: 'active' as const,
        run_id: waitingThread.active_run_id,
        turn_id: 'turn-fixture',
        run_progress: { phase: 'finalizing' as const },
        interactions: [
          { id: request.prompt_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'input' as const, resolved: true },
          { id: action.action_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'approval' as const, tool_call_id: action.tool_id, resolved: true, approved: true },
        ],
      },
    }));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread: vi.fn(async () => liveBootstrap(waitingThread, 20)),
      submitInput,
      submitApproval,
    });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${waitingThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${waitingThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="input_request"]')));
    expect(runtime.querySelectorAll('[data-flower-bottom-mode]')).toHaveLength(1);
    const inputSurface = runtime.querySelector('[data-flower-bottom-mode="input_request"]') as HTMLElement;
    const inputRadius = getComputedStyle(inputSurface).borderRadius;
    expect(inputSurface.querySelector('textarea')).toBeNull();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-input-answer-kind="choice"]')));
    const choice = runtime.querySelector('[data-flower-input-answer-kind="choice"]') as HTMLButtonElement;
    choice.click();
    const continueButton = runtime.querySelector('.flower-composer-continue') as HTMLButtonElement;
    continueButton.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => submitInput.mock.calls.length === 1);
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));
    expect(runtime.querySelectorAll('[data-flower-bottom-mode]')).toHaveLength(1);
    const approvalSurface = runtime.querySelector('[data-flower-bottom-mode="approval"]') as HTMLElement;
    const approvalRadius = getComputedStyle(approvalSurface).borderRadius;
    expect(approvalSurface.querySelector('textarea')).toBeNull();
    await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="approval"] .flower-composer-approval-decision:not([disabled])') === document.activeElement);
    const focusedDecision = document.activeElement as HTMLButtonElement;
    const focusedDecisionStyle = getComputedStyle(focusedDecision);
    expect(parseFloat(focusedDecisionStyle.borderRadius)).toBeGreaterThanOrEqual(focusedDecision.getBoundingClientRect().height / 2);
    const decisions = Array.from(approvalSurface.querySelectorAll<HTMLElement>('.flower-composer-approval-decision'));
    expect(decisions[1]!.getBoundingClientRect().left - decisions[0]!.getBoundingClientRect().right).toBeGreaterThanOrEqual(7);
    // Published outline buttons use a transparent fill and a keyboard ring.
    // Assert the actual focus affordance after the input-to-approval handoff.
    expect(focusedDecision.matches(':focus-visible')).toBe(true);
    await waitFor(() => /2px/.test(getComputedStyle(focusedDecision).boxShadow));
    expect(getComputedStyle(focusedDecision).boxShadow).toMatch(/2px/);
    focusedDecision.click();
    await waitFor(() => submitApproval.mock.calls.length === 1);
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="chat"]')));
    expect(runtime.querySelectorAll('[data-flower-bottom-mode]')).toHaveLength(1);
    const chatRadius = getComputedStyle(runtime.querySelector('[data-flower-bottom-mode="chat"]') as HTMLElement).borderRadius;
    expect(inputRadius).toBe(chatRadius);
    expect(approvalRadius).toBe(chatRadius);
  });

  it.each(['full', 'companion', 'terminal'] as const)('advances explicit answers and edits in place in %s', async presentation => {
    const request = inputRequest({ questions: [{
      id: 'location', header: 'New directory', question: 'Where should the project go?', response_mode: 'select_or_write',
      choices: [{ choice_id: 'proposed', value: '/projects/new', label: 'New directory', description: 'Keep existing files', kind: 'select' }],
      write_label: 'Enter path', write_placeholder: '/projects/another-directory-with-a-long-placeholder-that-wraps-in-a-panel',
    }, {
      id: 'layout', header: '', question: 'Which layout?', response_mode: 'select',
      choices: [{ choice_id: 'one', value: 'single', label: 'Single file', kind: 'select' }],
    }] });
    const waiting = thread({ thread_id: 'multi', status: 'waiting_user', input_request: request });
    const submitInput = vi.fn(async () => ({ thread_id: 'multi', consumed_prompt_id: request.prompt_id,
      current: runtimeCurrentView(thread({ thread_id: 'multi', status: 'success' }), 21) }));
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), submitInput,
      listThreads: async () => [waiting], loadThread: async () => liveBootstrap(waiting, 20),
    }, presentation === 'terminal' ? {
      presentation: 'companion', engaged: true, transcriptVisible: true,
      embeddedConversation: {
        scope: 'ordinary:terminal:["local","term"]', threadID: 'multi',
        render: parts => <div class="flower-surface flower-surface-companion relative flex h-full min-h-0 flex-col">
          <FlowerConversationLayout parts={parts} transcriptClass="tr-transcript" composerClass="tr-composer" />
          {parts.actionOverlays}
        </div>,
      },
    } : { presentation, focusThreadRequest: { request_id: 'multi', thread_id: 'multi' } });
    Object.assign(root.style, { width: presentation === 'full' ? '1100px' : '320px', height: '700px' });
    const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>('.flower-decision-surface ' + selector)!;
    const position = () => get('.flower-input-request-navigation-count')?.textContent?.trim();
    const choose = () => get('.flower-input-request-choice');
    const send = () => get<HTMLButtonElement>('.flower-input-request-submit');
    const back = () => get('[aria-label="Previous question"]').click();
    await waitFor(() => Boolean(choose()));
    await userEvent.dblClick(choose());
    expect(position()).toBe('2 / 2');
    expect(send().disabled).toBe(true);
    expect(get('input[type="radio"]').getAttribute('aria-checked')).toBe('false');
    back();
    expect(position()).toBe('1 / 2');
    await waitFor(() => Boolean(choose()));
    await userEvent.click(choose());
    expect(position()).toBe('2 / 2');
    back();
    const top = (selector: string) => get(selector).getBoundingClientRect().top;
    await expect.poll(() => root.querySelector('[data-flower-composer-motion]')).toBeNull();
    const header = get('.flower-input-request-question-header').getBoundingClientRect();
    const nav = get('nav').getBoundingClientRect();
    expect(nav.left).toBeGreaterThanOrEqual(header.right);
    expect(nav.top).toBeLessThan(header.bottom);
    expect(getComputedStyle(get('.flower-input-request-questions')).paddingBottom).toBe('0px');
    const before = [top('.flower-input-request-surface'), top('.flower-input-request-choice-custom'), top('.flower-input-request-actions')];
    await userEvent.click(get('.flower-input-request-choice-custom'));
    const field = get<HTMLTextAreaElement>('textarea');
    await expect.poll(() => document.activeElement === field).toBe(true);
    expect(get('.flower-input-request-question').contains(field)).toBe(true);
    expect(get<HTMLInputElement>('input[type="radio"]').checked).toBe(false);
    expect(send().disabled).toBe(true);
    await userEvent.fill(field, '/custom');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    [top('.flower-input-request-surface'), top('textarea'), top('.flower-input-request-actions')].forEach((value, i) =>
      expect(Math.abs(value - before[i])).toBeLessThanOrEqual(1));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    expect(position()).toBe('1 / 2');
    await userEvent.keyboard('{Enter}');
    expect(position()).toBe('2 / 2');
    await waitFor(() => Boolean(choose()));
    await userEvent.click(choose());
    expect(send().disabled).toBe(false);
    expect(submitInput).not.toHaveBeenCalled();
    back();
    expect(get<HTMLTextAreaElement>('textarea').value).toBe('/custom');
    send().click();
    await waitFor(() => submitInput.mock.calls.length === 1);
    expect(submitInput).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ answers: { location: { text: '/custom' }, layout: { choice_id: 'single' } } }));
  });

  it('navigates multiple input questions without losing per-question answers', async () => {
    const request = inputRequest({
      prompt_id: 'prompt-multi-decision-surface',
      questions: [
        ...(inputRequest().questions),
        {
          id: 'release-note',
          header: 'Release note',
          question: 'What should Redi mention?',
          response_mode: 'write' as const,
          write_placeholder: 'Add a short note',
        },
      ],
    });
    const waitingThread = thread({
      thread_id: 'thread-multi-decision-surface',
      status: 'waiting_user',
      input_request: request,
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread: vi.fn(async () => liveBootstrap(waitingThread, 20)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-multi-decision-surface"] button')));
    (runtime.querySelector('[data-thread-id="thread-multi-decision-surface"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="input_request"]')));

    const surface = runtime.querySelector('[data-flower-bottom-mode="input_request"]') as HTMLElement;
    expect(surface.querySelector('.flower-input-request-navigation-count')?.textContent?.trim()).toBe('1 / 2');
    await userEvent.click(surface.querySelector('[aria-label="Next question"]')!);
    await waitFor(() => surface.querySelector('.flower-input-request-navigation-count')?.textContent?.trim() === '2 / 2');
    const textarea = surface.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(false);
    expect(document.activeElement === textarea).toBe(false);
    textarea.value = 'Mention validation.';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'Mention validation.' }));
    expect(surface.querySelector<HTMLButtonElement>('.flower-input-request-submit')!.disabled).toBe(true);
    const missing = surface.querySelector<HTMLButtonElement>('.flower-input-request-missing')!;
    expect(missing.textContent).toBe('Back to question 1');
    missing.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => surface.querySelector('.flower-input-request-navigation-count')?.textContent?.trim() === '1 / 2');
    expect(Array.from(surface.querySelectorAll('.flower-input-request-choice-selected')).map((node) => node.textContent?.trim())).toEqual([]);
    await expect.poll(() => document.activeElement === surface.querySelector('input[type="radio"]')).toBe(true);
    await userEvent.keyboard('{ArrowDown}');
    expect(surface.querySelector<HTMLInputElement>('input:checked')?.value).toBe('production');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => document.activeElement === surface.querySelector('textarea')).toBe(true);
    expect(surface.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Mention validation.');
    expect(surface.querySelector<HTMLButtonElement>('.flower-input-request-submit')!.disabled).toBe(false);
  });

  it('renders and resolves multiple pending approvals independently', async () => {
    const action = {
      action_id: 'approval-decision-surface',
      origin: 'main_tool' as const,
      run_id: 'run-decision-surface',
      tool_id: 'tool-decision-surface',
      tool_name: 'terminal_exec',
      state: 'requested' as const,
      status: 'pending' as const,
      revision: 3,
      version: 2,
      surface_epoch: 4,
      surface_role: 'primary_action' as const,
      requested_at_ms: 20_000,
      can_approve: true,
      expected_seq: 21,
      queue_generation: 7,
      queue_order: 1,
      batch_index: 0,
      batch_size: 2,
      summary: {
        label: 'printf flower-decision-surface',
        command: 'printf flower-decision-surface',
        description: 'Validate the release endpoint',
        effects: ['shell', 'network'],
        flags: ['open_world'],
      },
    };
    const secondAction = {
      ...action,
      action_id: 'approval-decision-surface-2',
      tool_id: 'tool-decision-surface-2',
      queue_order: 2,
      batch_index: 1,
      summary: {
        ...action.summary,
        label: 'printf flower-decision-surface-2',
        command: 'printf flower-decision-surface-2',
      },
    };
    const approvalThread = thread({
      thread_id: 'thread-approval-decision-surface',
      status: 'waiting_approval',
      approval_actions: [action, secondAction],
    });
    const submitApproval = vi.fn(async (input) => ({
      ok: true as const,
      current: {
        thread_id: input.thread_id,
        view_version: 22 + submitApproval.mock.calls.length,
        activity: 'active' as const,
        run_id: approvalThread.active_run_id,
        run_progress: { phase: 'finalizing' as const },
        turn_id: action.run_id,
        interactions: input.interaction_id === action.action_id
          ? [
              { id: action.action_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'approval' as const, tool_call_id: action.tool_id, resolved: true, approved: input.approved },
              {
                id: secondAction.action_id,
                turn_id: 'turn-fixture',
                run_id: 'run-fixture',
                kind: 'approval' as const,
                tool_call_id: secondAction.tool_id,
                resolved: false,
                approval: {
                  label: secondAction.summary.label,
                  command: secondAction.summary.command,
                  tool_name: secondAction.tool_name,
                  tool_call_id: secondAction.tool_id,
                },
              },
            ]
          : [
              { id: action.action_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'approval' as const, tool_call_id: action.tool_id, resolved: true, approved: true },
              { id: secondAction.action_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'approval' as const, tool_call_id: secondAction.tool_id, resolved: true, approved: input.approved },
            ],
      },
    }));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalThread]),
      loadThread: vi.fn(async () => liveBootstrap(approvalThread, 21)),
      submitApproval,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-approval-decision-surface"] button')));
    (runtime.querySelector('[data-thread-id="thread-approval-decision-surface"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));

    const surface = runtime.querySelector('[data-flower-bottom-mode="approval"]') as HTMLElement;
    const rows = Array.from(surface.querySelectorAll<HTMLElement>('[data-flower-composer-approval="true"]'));
    expect(rows).toHaveLength(2);
    const decisions = Array.from(surface.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'));
    await waitFor(() => document.activeElement === decisions[0]);
    expect(surface.hasAttribute('tabindex')).toBe(false);
    expect(document.activeElement).not.toBe(surface);
    expect(surface.classList.contains('flower-decision-surface')).toBe(true);
    expect(surface.querySelector('.flower-decision-surface')).toBeNull();
    expect(surface.querySelector('.flower-approval-card')).toBeNull();
    expect(surface.querySelectorAll('.flower-approval-copy-btn')).toHaveLength(2);
    expect(surface.querySelectorAll('[data-flower-composer-approval="true"]')).toHaveLength(2);
    expect(surface.querySelector('.flower-approval-queue-progress')?.textContent?.trim()).toBe('Approval required · 2');
    expect(surface.querySelector('textarea')).toBeNull();
    expect(surface.querySelector('input[type="password"]')).toBeNull();
    expect(surface.querySelector('input[type="file"]')).toBeNull();
    expect(surface.querySelector('.flower-composer-reference-lane')).toBeNull();
    expect(surface.querySelector('.flower-attachment-lane')).toBeNull();
    expect(surface.querySelector('.flower-composer-footer')).toBeNull();
    expect(surface.querySelector('.flower-composer-controls-viewport')).toBeNull();
    expect(surface.querySelector('[data-flower-composer-control="working_dir"]')).toBeNull();
    expect(surface.querySelector('button.flower-permission-trigger')).toBeNull();
    expect(surface.querySelector('.flower-permission-selector')).not.toBeNull();
    expect(surface.querySelector('[data-flower-composer-control="model_reasoning"]')).toBeNull();
    expect(surface.querySelector('.flower-composer-context-indicator')).toBeNull();
    const stop = surface.querySelector<HTMLButtonElement>('.flower-composer-stop-thread');
    expect(stop).not.toBeNull();
    expect(stop?.disabled).toBe(false);
    expect(surface.querySelector('.flower-composer-attachment-button')).toBeNull();
    expect(surface.textContent).not.toContain('Review before this runs');
    expect(surface.querySelector('.flower-approval-question')).toBeNull();
    expect(surface.querySelector('.flower-approval-intro')).toBeNull();
    expect(surface.textContent).not.toContain('terminal_exec');
    expect(surface.querySelector('.flower-approval-operation-label')?.textContent).toContain('Validate the release endpoint');
    expect(surface.querySelector('.flower-approval-operation-description')).toBeNull();
    expect(surface.querySelector('.flower-approval-risk')?.textContent).not.toContain('Validate the release endpoint');
    expect(surface.textContent?.match(/printf flower-decision-surface/g)).toHaveLength(2);
    expect(surface.textContent).toContain('Approval required · 2');

    expect(decisions.map((button) => button.textContent?.trim())).toEqual(['Reject', 'Allow once', 'Reject', 'Allow once', 'Reject · 2', 'Allow once · 2']);
    expect(surface.querySelectorAll('[data-flower-approval-decision-group="true"]')).toHaveLength(3);
    const footer = surface.querySelector('.flower-approval-queue-footer') as HTMLElement;
    const batchCapsule = footer.querySelector('[data-flower-approval-decision-group="true"]') as HTMLElement;
    const batchStop = footer.querySelector('.flower-composer-stop-thread') as HTMLButtonElement;
    expect(footer.firstElementChild?.contains(batchStop)).toBe(true);
    expect(footer.lastElementChild).toBe(batchCapsule);
    const observedModes: string[] = [];
    const observer = new MutationObserver(() => {
      const mode = runtime.querySelector<HTMLElement>('[data-flower-bottom-mode]')?.dataset.flowerBottomMode;
      if (mode && observedModes.at(-1) !== mode) observedModes.push(mode);
    });
    observer.observe(runtime, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-flower-bottom-mode'] });
    const firstRowAllow = Array.from(rows[0]!.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'))
      .find((button) => button.textContent?.trim() === 'Allow once')!;
    firstRowAllow.click();
    await waitFor(() => submitApproval.mock.calls.length === 1);
    expect(submitApproval).toHaveBeenCalledWith({
      thread_id: approvalThread.thread_id,
      interaction_id: action.action_id,
      approved: true,
    });
    await waitFor(() => runtime.querySelectorAll('[data-flower-composer-approval="true"]').length === 1);
    const nextSurface = runtime.querySelector('[data-flower-bottom-mode="approval"]') as HTMLElement;
    expect(nextSurface.querySelector('textarea')).toBeNull();
    expect(nextSurface.querySelector('.flower-composer-footer')).toBeNull();
    expect(nextSurface.textContent).toContain('printf flower-decision-surface-2');
    const nextDecision = Array.from(nextSurface.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'))
      .find((button) => button.textContent?.trim() === 'Allow once')!;
    expect(nextSurface.querySelectorAll('[data-flower-composer-approval="true"]')).toHaveLength(1);
    nextDecision.focus();
    nextDecision.click();
    await waitFor(() => submitApproval.mock.calls.length === 2);
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="chat"]')));
    observer.disconnect();
    expect(observedModes.slice(0, -1)).not.toContain('chat');
    await waitFor(() => document.activeElement === runtime.querySelector('[data-flower-bottom-mode="chat"] textarea'));
  });

  it('submits approval rows concurrently and ignores stale responses', async () => {
    const firstAction = approval('approval-concurrent-first', { queue_order: 1 });
    const secondAction = approval('approval-concurrent-second', { queue_order: 2 });
    const approvalThread = thread({
      thread_id: 'thread-approval-concurrent',
      status: 'waiting_approval',
      approval_actions: [firstAction, secondAction],
    });
    const firstResponse = deferred<ReturnType<typeof approvalCommandResult>>();
    const secondResponse = deferred<ReturnType<typeof approvalCommandResult>>();
    const submitApproval = vi.fn((input) => (
      input.interaction_id === firstAction.action_id ? firstResponse.promise : secondResponse.promise
    ));
    const current = (version: number, firstResolved: boolean, secondResolved: boolean) => ({
      ok: true as const,
      current: {
        thread_id: approvalThread.thread_id,
        view_version: version,
        activity: 'active' as const,
        run_id: approvalThread.active_run_id,
        turn_id: 'turn-fixture',
        run_progress: { phase: 'finalizing' as const },
        interactions: [
          {
            id: firstAction.action_id,
            turn_id: 'turn-fixture',
            run_id: 'run-fixture',
            kind: 'approval' as const,
            tool_call_id: firstAction.tool_id,
            resolved: firstResolved,
            ...(firstResolved ? { approved: true } : {}),
            ...(!firstResolved ? {
              approval: {
                label: firstAction.summary.label,
                command: firstAction.summary.command,
                tool_name: firstAction.tool_name,
                tool_call_id: firstAction.tool_id,
              },
            } : {}),
          },
          {
            id: secondAction.action_id,
            turn_id: 'turn-fixture',
            run_id: 'run-fixture',
            kind: 'approval' as const,
            tool_call_id: secondAction.tool_id,
            resolved: secondResolved,
            ...(secondResolved ? { approved: true } : {}),
            ...(!secondResolved ? {
              approval: {
                label: secondAction.summary.label,
                command: secondAction.summary.command,
                tool_name: secondAction.tool_name,
                tool_call_id: secondAction.tool_id,
              },
            } : {}),
          },
        ],
      },
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalThread]),
      loadThread: vi.fn(async () => liveBootstrap(approvalThread, 21)),
      submitApproval,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-composer-approval="true"]').length === 2);
    const rows = Array.from(runtime.querySelectorAll<HTMLElement>('[data-flower-composer-approval="true"]'));
    for (const row of rows) {
      row.querySelector<HTMLButtonElement>('.flower-composer-approval-decision:last-child')?.click();
    }
    await waitFor(() => submitApproval.mock.calls.length === 2);
    expect(submitApproval.mock.calls.map(([input]) => input.interaction_id).sort()).toEqual([
      firstAction.action_id,
      secondAction.action_id,
    ].sort());
    expect(rows.every((row) => Array.from(row.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision')).every((button) => button.disabled))).toBe(true);

    secondResponse.resolve(current(31, false, true));
    await waitFor(() => runtime.querySelectorAll('[data-flower-composer-approval="true"]').length === 1);
    expect(runtime.querySelector('[data-flower-approval-action-id="approval-concurrent-first"]')).not.toBeNull();

    firstResponse.resolve(current(30, true, false));
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    expect(runtime.querySelectorAll('[data-flower-composer-approval="true"]')).toHaveLength(1);
    expect(runtime.querySelector('[data-flower-approval-action-id="approval-concurrent-first"]')).not.toBeNull();
    expect(runtime.querySelector('[data-flower-approval-action-id="approval-concurrent-second"]')).toBeNull();
  });

  it.each([true, false])('submits one atomic exact approval set with decision %s', async (approved) => {
    const firstAction = approval('approval-batch-first', { queue_order: 1 });
    const secondAction = approval('approval-batch-second', { queue_order: 2 });
    const approvalThread = thread({
      thread_id: 'thread-approval-batch-all',
      status: 'waiting_approval',
      approval_actions: [firstAction, secondAction],
    });
    const response = deferred<ReturnType<typeof approvalCommandResult>>();
    const submitApproval = vi.fn(() => response.promise);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalThread]),
      loadThread: vi.fn(async () => liveBootstrap(approvalThread, 21)),
      submitApproval,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-composer-approval="true"]').length === 2);
    const allowAll = Array.from(runtime.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'))
      .find((button) => button.textContent?.trim() === (approved ? 'Allow once · 2' : 'Reject · 2'));
    expect(allowAll).toBeTruthy();
    allowAll?.click();
    allowAll?.click();
    await waitFor(() => submitApproval.mock.calls.length === 1);
    expect(submitApproval).toHaveBeenCalledWith({ thread_id: approvalThread.thread_id,
      interaction_ids: [firstAction.action_id, secondAction.action_id], approved });
    expect(Array.from(runtime.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision')).every((button) => button.disabled)).toBe(true);

    const resolved = (version: number) => ({
      ok: true as const,
      current: {
        thread_id: approvalThread.thread_id,
        view_version: version,
        activity: 'active' as const,
        run_id: approvalThread.active_run_id,
        turn_id: 'turn-fixture',
        run_progress: { phase: 'finalizing' as const },
        interactions: [
          { id: firstAction.action_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'approval' as const, resolved: true, approved },
          { id: secondAction.action_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'approval' as const, resolved: true, approved },
        ],
      },
    });
    response.resolve(resolved(32));
    await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="chat"]') !== null);
  });

  it('preserves the complete draft and thread navigation until approval resolves back to chat', async () => {
    const approvalAction = {
      action_id: 'approval-preserved-draft',
      origin: 'main_tool' as const,
      run_id: 'run-preserved-draft',
      tool_id: 'tool-preserved-draft',
      tool_name: 'terminal_exec',
      state: 'requested' as const,
      status: 'pending' as const,
      revision: 1,
      version: 1,
      requested_at_ms: 20_000,
      can_approve: true,
      surface_role: 'primary_action' as const,
      summary: { label: 'pnpm test', command: 'pnpm test' },
    };
    const secondApprovalAction = {
      ...approvalAction,
      action_id: 'approval-preserved-draft-2',
      tool_id: 'tool-preserved-draft-2',
      summary: { label: 'pnpm lint', command: 'pnpm lint' },
    };
    const approvalThread = thread({
      thread_id: 'thread-preserved-draft',
      title: 'Preserved draft',
      status: 'waiting_approval',
      approval_actions: [approvalAction, secondApprovalAction],
    });
    const otherThread = thread({
      thread_id: 'thread-navigation-remains-live',
      title: 'Other thread',
      status: 'idle',
      approval_actions: [],
    });
    const coordinator = createFlowerComposerDraftCoordinator();
    const draftAttachment = {
      local_id: 'draft-attachment',
      source: 'file' as const,
      name: 'approval-notes.txt',
      mime_type: 'text/plain',
      size_bytes: 32,
      upload_request_id: 'upload-draft-attachment',
      attempt_state: 'staged_ready',
      staged: {
        attachment_id: 'attachment-preserved-draft',
        name: 'approval-notes.txt',
        mime_type: 'text/plain',
        size_bytes: 32,
        digest_sha256: 'a'.repeat(64),
        locator: 'attachment://v1/attachment-preserved-draft/approval-notes.txt',
        source: 'file' as const,
        capability_revision: 'draft-capability',
      },
    };
    const draftReference = {
      local_id: 'draft-reference',
      kind: 'file' as const,
      path: '/workspace/redeven/AGENTS.md',
      label: 'AGENTS.md',
    };
    coordinator.open(approvalThread.thread_id).mutate((draft) => ({
      ...draft,
      text: 'Keep this draft while approval is pending',
      attachments: [draftAttachment],
      references: [draftReference],
    }));
    let approvalResolved = false;
    const submitApproval = vi.fn(async (input) => {
      if (input.interaction_id === approvalAction.action_id) {
        return {
          ok: true as const,
          current: {
            thread_id: input.thread_id,
            view_version: 22,
            activity: 'active' as const,
            run_id: approvalThread.active_run_id,
            turn_id: 'turn-fixture',
            run_progress: { phase: 'finalizing' as const },
            interactions: [
              { id: approvalAction.action_id, turn_id: 'turn-fixture', run_id: 'run-fixture', kind: 'approval' as const, tool_call_id: approvalAction.tool_id, resolved: true, approved: input.approved },
              {
                id: secondApprovalAction.action_id,
                turn_id: 'turn-fixture',
                run_id: 'run-fixture',
                kind: 'approval' as const,
                tool_call_id: secondApprovalAction.tool_id,
                resolved: false,
                approval: {
                  label: secondApprovalAction.summary.label,
                  command: secondApprovalAction.summary.command,
                  tool_name: secondApprovalAction.tool_name,
                  tool_call_id: secondApprovalAction.tool_id,
                },
              },
            ],
          },
        };
      }
      approvalResolved = true;
      return approvalCommandResult(input.thread_id, input.interaction_id, input.approved, 23);
    });
    const runtime = renderSurfaceWithDraftCoordinator({
      ...adapter(true),
      loadAttachmentCapability: vi.fn(async () => ({
        model_id: 'openai/gpt-5.2',
        revision: 'draft-capability',
        enabled: true,
        supports_long_text: true,
        max_attachments: 4,
        max_file_size_bytes: 1_000_000,
        max_total_size_bytes: 2_000_000,
        routes: { 'text/plain': 'tool_read' as const },
      })),
      uploadAttachment: vi.fn(async () => draftAttachment.staged),
      listThreads: vi.fn(async () => [approvalThread, otherThread]),
      loadThread: vi.fn(async (threadID) => {
        if (threadID === otherThread.thread_id) return liveBootstrap(otherThread, 5);
        return liveBootstrap(approvalResolved
          ? { ...approvalThread, status: 'running', approval_actions: [] }
          : approvalThread, approvalResolved ? 22 : 21);
      }),
      submitApproval,
    }, coordinator);

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-preserved-draft"] button')));
    (runtime.querySelector('[data-thread-id="thread-preserved-draft"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));
    expect(runtime.querySelector('[data-flower-bottom-mode="approval"] textarea')).toBeNull();
    expect(runtime.querySelector('.flower-attachment-lane')).toBeNull();
    expect(runtime.querySelector('.flower-composer-reference-lane')).toBeNull();
    await waitFor(() => coordinator.read(approvalThread.thread_id).value.attachments[0]?.attempt_state === 'staged_ready');
    expect(coordinator.read(approvalThread.thread_id).value).toMatchObject({
      text: 'Keep this draft while approval is pending',
      attachments: [draftAttachment],
      references: [draftReference],
    });

    const otherThreadButton = runtime.querySelector('[data-thread-id="thread-navigation-remains-live"] button') as HTMLButtonElement;
    expect(otherThreadButton.disabled).toBe(false);
    otherThreadButton.click();
    await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="chat"]') !== null);
    (runtime.querySelector('[data-thread-id="thread-preserved-draft"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="approval"]') !== null);

    const approve = Array.from(runtime.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'))
      .find((button) => button.textContent?.trim() === 'Allow once');
    expect(approve).toBeTruthy();
    approve?.click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-composer-approval="true"]').length === 1);
    expect(runtime.querySelector('[data-flower-bottom-mode="approval"] textarea')).toBeNull();
    expect(coordinator.read(approvalThread.thread_id).value).toMatchObject({
      text: 'Keep this draft while approval is pending',
      attachments: [draftAttachment],
      references: [draftReference],
    });
    const secondApprove = Array.from(runtime.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'))
      .find((button) => button.textContent?.trim() === 'Allow once');
    secondApprove?.focus();
    secondApprove?.click();
    await waitFor(() => runtime.querySelector('[data-flower-bottom-mode="chat"]') !== null);
    const restoredComposer = runtime.querySelector('[data-flower-bottom-mode="chat"]') as HTMLElement;
    expect((restoredComposer.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Keep this draft while approval is pending');
    expect(restoredComposer.querySelector('.flower-composer-reference-chip')?.textContent).toContain('AGENTS.md');
    expect(restoredComposer.querySelector('.flower-attachment-item')?.textContent).toContain('approval-notes.txt');
    expect(coordinator.read(approvalThread.thread_id).value).toMatchObject({
      text: 'Keep this draft while approval is pending',
      attachments: [draftAttachment],
      references: [draftReference],
    });
    await waitFor(() => document.activeElement === restoredComposer.querySelector('textarea'));
  });

  it('does not render a command summary above the canonical approval command', async () => {
    const summary = 'curl -s --max-time 20 https://api.open-meteo.com/v1/forecast';
    const command = `${summary}\npython - <<'PY'\nprint('weather')\nPY`;
    const action = {
      action_id: 'approval-duplicate-command',
      origin: 'main_tool' as const,
      run_id: 'run-duplicate-command',
      tool_id: 'tool-duplicate-command',
      tool_name: '',
      state: 'requested' as const,
      status: 'pending' as const,
      revision: 1,
      version: 1,
      requested_at_ms: 20_000,
      can_approve: true,
      summary: { label: summary, command, targets: [{ kind: 'working_directory' as const, label: '/workspace/redeven' }] },
    };
    const approvalThread = thread({
      thread_id: 'thread-duplicate-command',
      status: 'waiting_approval',
      approval_actions: [action],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalThread]),
      loadThread: vi.fn(async () => liveBootstrap(approvalThread, 21)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-duplicate-command"] button')));
    (runtime.querySelector('[data-thread-id="thread-duplicate-command"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));

    const surface = runtime.querySelector('[data-flower-bottom-mode="approval"]') as HTMLElement;
    expect(surface.querySelector('.flower-approval-intro')).toBeNull();
    expect(surface.querySelector('.flower-approval-command-text')?.textContent).toBe(command);
    expect(surface.querySelector('.flower-approval-context')?.textContent).toContain('/workspace/redeven');
    expect(surface.querySelector('.flower-approval-command-text')?.closest('details')).toBeNull();

  });

  it('stops from the approval surface without submitting a decision and restores chat focus', async () => {
    const action = approval('approval-stop');
    const approvalThread = thread({
      thread_id: 'thread-approval-stop',
      active_run_id: action.run_id,
      status: 'waiting_approval',
      approval_actions: [action],
    });
    const stoppedThread = {
      ...approvalThread,
      cancellation: { thread_id: approvalThread.thread_id, turn_id: 'turn-1', run_id: action.run_id, source: 'user_stop', mode: 'graceful' as const, requested_at: '2026-09-10T03:00:00Z' },
      status: 'canceled' as const,
      active_run_id: undefined,
      approval_actions: [],
    };
    const stopResponse = deferred<void>();
    const publishStopped = deferred<void>();
    let stopAccepted = false;
    const stopThread = vi.fn(async () => {
      await stopResponse.promise;
      stopAccepted = true;
    });
    const submitApproval = vi.fn(async (input) => approvalCommandResult(input.thread_id, input.interaction_id, input.approved, 22));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalThread]),
      loadThread: vi.fn(async () => {
        if (stopAccepted) {
          await publishStopped.promise;
          return liveBootstrap(stoppedThread, 22);
        }
        return liveBootstrap(approvalThread, 21);
      }),
      stopThread,
      submitApproval,
      connectLiveStream: async function* ({ signal }) {
        yield { schema_version: 3, kind: 'ready' as const, baseline_complete: true, summaries: [approvalThread] };
        await Promise.race([
          publishStopped.promise,
          new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true })),
        ]);
        if (signal.aborted) return;
        yield {
          schema_version: 3,
          kind: 'thread.batch' as const,
          thread_id: approvalThread.thread_id,
          current: runtimeCurrentView(stoppedThread, 22),
        };
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));
    const capsule = runtime.querySelector('[data-flower-approval-decision-group="true"]') as HTMLElement;
    const stop = runtime.querySelector('.flower-composer-stop-thread') as HTMLButtonElement;
    const actions = capsule.parentElement as HTMLElement;
    expect(actions.classList.contains('flower-approval-actions')).toBe(true);
    expect(stop.closest('.flower-approval-queue-footer')).not.toBeNull();
    expect(capsule.querySelectorAll(':scope > button.flower-composer-approval-decision')).toHaveLength(2);
    expect(capsule.querySelectorAll(':scope > .flower-approval-decision-divider')).toHaveLength(0);
    stop.focus();
    stop.click();
    stop.click();
    await waitFor(() => stopThread.mock.calls.length === 1);
    expect(stop.disabled).toBe(true);
    expect(stop.dataset.loading).toBe('true');
    stopResponse.resolve();
    await flush();
    expect(stop.dataset.loading).toBe('true');
    expect(stop.disabled).toBe(true);
    expect(stop.getAttribute('aria-label')).toBe('Stopping...');
    publishStopped.resolve();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="chat"]')));
    expect(stopThread).toHaveBeenCalledTimes(1);
    expect(submitApproval).not.toHaveBeenCalled();
    expect(runtime.querySelector('.flower-turn-stop-notice')).toBeNull();
    expect(runtime.querySelector('.flower-error-card')).toBeNull();
    await waitFor(() => document.activeElement === runtime.querySelector('[data-flower-bottom-mode="chat"] textarea'));
  });

  it('shows a pending stop state and an actionable failure without losing the approval', async () => {
    clearFlowerSurfaceNotifications();
    const action = approval('approval-stop-failure');
    const approvalThread = thread({
      thread_id: 'thread-approval-stop-failure',
      status: 'waiting_approval',
      approval_actions: [action],
    });
    const stopResponse = deferred<void>();
    const stopThread = vi.fn((_threadID: string, _target: FlowerStopThreadInput) => stopResponse.promise);
    const loadThread = vi.fn(async () => liveBootstrap(approvalThread, 21));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalThread]),
      loadThread,
      stopThread,
    });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));

    const stop = runtime.querySelector('.flower-composer-stop-thread') as HTMLButtonElement;
    stop.click();
    stop.click();
    await waitFor(() => stopThread.mock.calls.length === 1);
    expect(stop.disabled).toBe(true);
    expect(stop.getAttribute('aria-label')).toBe('Stopping...');

    stopResponse.reject(new Error('simulated stop transport failure'));
    await waitFor(() => !stop.disabled);
    expect(stop.getAttribute('aria-label')).toBe('Stop');
    expect(stopThread).toHaveBeenCalledTimes(1);
    expect(flowerSurfaceNotifications()).toEqual([{ tone: 'error', message: 'Stop status is unconfirmed. Resync before trying again.' }]);
    expect(runtime.querySelector('[data-flower-bottom-mode="approval"]')).not.toBeNull();
    const canonicalReads = loadThread.mock.calls.length;
    stop.click();
    await waitFor(() => stopThread.mock.calls.length === 2);
    expect(loadThread.mock.calls.length).toBeGreaterThan(canonicalReads);
    expect(loadThread.mock.invocationCallOrder.at(-1)).toBeLessThan(stopThread.mock.invocationCallOrder[1]);
    expect(stopThread.mock.calls[1]).toEqual(stopThread.mock.calls[0]);
    expect(stopThread.mock.calls[0][1]).toEqual({ expected_turn_id: expect.any(String), expected_run_id: approvalThread.active_run_id, client_request_id: expect.any(String) });
  });

  it('does not retarget an unconfirmed stop after the execution changes', async () => {
    clearFlowerSurfaceNotifications();
    const action = approval('approval-old-stop');
    const old = thread({ thread_id: 'thread-stop-rollover', status: 'waiting_approval', active_run_id: 'run-old', approval_actions: [action] });
    let current = old;
    const stopThread = vi.fn(async (_threadID: string, _target: FlowerStopThreadInput) => { throw new Error('lost stop acknowledgement'); });
    const loadThread = vi.fn(async () => liveBootstrap(current, current === old ? 21 : 22));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [old]), loadThread, stopThread });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${old.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${old.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-composer-stop-thread')));
    (runtime.querySelector('.flower-composer-stop-thread') as HTMLButtonElement).click();
    await waitFor(() => stopThread.mock.calls.length === 1);
    await waitFor(() => !(runtime.querySelector('.flower-composer-stop-thread') as HTMLButtonElement).disabled);
    current = thread({ ...old, active_run_id: 'run-new', approval_actions: [{ ...action, run_id: 'run-new' }] });
    const before = loadThread.mock.calls.length;
    (runtime.querySelector('.flower-composer-stop-thread') as HTMLButtonElement).click();
    await waitFor(() => loadThread.mock.calls.length > before);
    await flush();
    expect(stopThread).toHaveBeenCalledTimes(1);
    expect(stopThread.mock.calls[0][1]).toEqual(expect.objectContaining({ expected_run_id: 'run-old' }));
    await waitFor(() => !(runtime.querySelector('.flower-composer-stop-thread') as HTMLButtonElement).disabled);
    (runtime.querySelector('.flower-composer-stop-thread') as HTMLButtonElement).click();
    await waitFor(() => stopThread.mock.calls.length === 2);
    expect(stopThread.mock.calls[1][1]).toEqual(expect.objectContaining({ expected_run_id: 'run-new' }));
    expect(stopThread.mock.calls[1][1].client_request_id).not.toBe(stopThread.mock.calls[0][1].client_request_id);
  });

  it('stops the resolved execution scope with one click and no confirmation dialog', async () => {
    const target = { thread_id: 'active', turn_id: 'turn', run_id: 'run' };
    const snapshot = { thread_id: target.thread_id, request_key: 'frozen', targets: [target] };
    const seed = thread({ thread_id: target.thread_id, stop_scope: { review: true } });
    const history = publishedTranscript(seed, [], 0, { current: { ...target, activity: 'active', run_progress: { phase: 'streaming' } } });
    const resolved = deferred<{ snapshot: typeof snapshot }>();
    const reviewStop = vi.fn(() => resolved.promise);
    const stopThread = vi.fn(async () => ({ ok: true, status: 'ended' as const, result: { admitted: [], suppressed: [], already_ended: [target] } }));
    const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], ...history,
      reading: { ...history.reading, reviewStop }, stopThread }, { focusThreadRequest: { request_id: 'open', thread_id: target.thread_id } });
    const button = () => root.querySelector<HTMLButtonElement>('[data-flower-primary-action="stop"]');
    await waitFor(() => Boolean(button() && !button()!.disabled));
    await userEvent.click(button()!);
    button()?.click();
    expect(reviewStop).toHaveBeenCalledTimes(1);
    resolved.resolve({ snapshot });
    await expect.poll(() => stopThread.mock.calls.length).toBe(1);
    expect(stopThread.mock.calls[0]).toEqual([target.thread_id, { subtree: snapshot, client_request_id: expect.any(String) }]);
    expect(document.querySelector('[role="alertdialog"], [role="dialog"]')).toBeNull();
  });

  it.each(['lost', 'partial'])('retries an idle-root Stop after a %s acknowledgment without reading history', async (first) => {
    clearFlowerSurfaceNotifications();
    const leaf = { thread_id: 'leaf', turn_id: 'leaf-turn', run_id: 'leaf-run' };
    const sibling = { thread_id: 'sibling', turn_id: 'sibling-turn', run_id: 'sibling-run' };
    const snapshot = { thread_id: 'idle-root', request_key: 'frozen-tree', targets: [leaf, sibling] };
    const root = thread({ thread_id: snapshot.thread_id, status: 'success', stop_scope: { snapshot } });
    const settled = deferred<void>();
    let calls = 0;
    const stopThread = vi.fn(async (_id: string, _target: FlowerStopThreadInput) => {
      if (++calls === 1) {
        if (first === 'lost') throw new Error('lost acknowledgement');
        return { ok: false, status: 'partial' as const, result: { admitted: [leaf], suppressed: [], already_ended: [] } };
      }
      return { ok: true, status: 'stopping' as const, result: { admitted: [sibling], suppressed: [], already_ended: [leaf] } };
    });
    const loadThread = vi.fn(async () => liveBootstrap(root, 21));
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [root], loadThread, stopThread,
      connectLiveStream: async function* ({ signal }) {
        yield { schema_version: 3, kind: 'ready' as const, baseline_complete: true, summaries: [root] };
        const end = new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
        await Promise.race([settled.promise, end]);
        if (!signal.aborted) yield { schema_version: 3, kind: 'thread.batch' as const, thread_id: root.thread_id, stop_scope: {} };
        await end;
      },
    });
    const select = () => runtime.querySelector<HTMLButtonElement>('[data-thread-id="idle-root"] button');
    await waitFor(() => Boolean(select())); select()!.click();
    const stop = () => runtime.querySelector<HTMLButtonElement>('[data-flower-primary-action="stop"]');
    await waitFor(() => Boolean(stop() && !stop()!.disabled));
    const reads = loadThread.mock.calls.length;
    stop()!.click();
    await waitFor(() => calls === 1 && Boolean(stop() && !stop()!.disabled));
    if (first === 'partial') expect(flowerSurfaceNotifications()).toEqual([{ tone: 'error', message: 'Stop was only partially confirmed. Resync before trying again.' }]);
    stop()!.click();
    await waitFor(() => calls === 2 && Boolean(stop()?.disabled));
    expect(stopThread.mock.calls[0]).toEqual(['idle-root', { subtree: snapshot, client_request_id: expect.any(String) }]);
    expect(stopThread.mock.calls[1]).toEqual(stopThread.mock.calls[0]);
    expect(loadThread).toHaveBeenCalledTimes(reads);
    settled.resolve();
    await waitFor(() => !stop());
  });

  it.each(['before-ack', 'after-loss'])('requires a fresh click for a replacement child (%s)', async order => {
    clearFlowerSurfaceNotifications();
    const old = { thread_id: 'leaf', turn_id: 'first', run_id: 'old' };
    const next = { ...old, turn_id: 'second', run_id: 'replacement' };
    const first = { thread_id: 'idle-root', request_key: 'first', targets: [old] };
    const second = { ...first, request_key: 'second', targets: [next] };
    const root = thread({ thread_id: first.thread_id, status: 'idle', stop_scope: { snapshot: first } });
    const replace = deferred<void>(), delivered = deferred<void>(), lose = deferred<void>();
    const stopThread = vi.fn(async (_id: string, input: FlowerStopThreadInput) => {
      if (input.subtree?.request_key === first.request_key) { await lose.promise; throw new Error('lost acknowledgment'); }
      return { ok: true, status: 'ended' as const, result: { admitted: [], suppressed: [], already_ended: [next] } };
    });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: async () => [root], loadThread: async () => liveBootstrap(root, 1), stopThread,
      connectLiveStream: async function* ({ signal }) {
        yield { schema_version: 3, kind: 'ready' as const, baseline_complete: true, summaries: [root] };
        const end = new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
        await Promise.race([replace.promise, end]);
        if (!signal.aborted) yield { schema_version: 3, kind: 'thread.batch' as const, thread_id: root.thread_id, stop_scope: { snapshot: second } };
        delivered.resolve(); await end;
      },
    });
    const select = () => runtime.querySelector<HTMLButtonElement>('[data-thread-id="idle-root"] button');
    await waitFor(() => Boolean(select())); select()!.click();
    const stop = () => runtime.querySelector<HTMLButtonElement>('[data-flower-primary-action="stop"]');
    await waitFor(() => Boolean(stop() && !stop()!.disabled)); stop()!.click();
    await waitFor(() => stopThread.mock.calls.length === 1);
    if (order === 'after-loss') { lose.resolve(); await waitFor(() => flowerSurfaceNotifications().length === 1); }
    replace.resolve(); await delivered.promise; await flush();
    if (order === 'before-ack') { lose.resolve(); await flush(); expect(flowerSurfaceNotifications()).toEqual([]); }
    expect(stopThread).toHaveBeenCalledTimes(1);
    await waitFor(() => Boolean(stop() && !stop()!.disabled)); stop()!.click();
    await waitFor(() => stopThread.mock.calls.length === 2);
    expect(stopThread.mock.calls.map(call => call[1].subtree)).toEqual([first, second]);
    expect(stopThread.mock.calls[1][1].client_request_id).not.toBe(stopThread.mock.calls[0][1].client_request_id);
  });

  it('does not steal focus when the user leaves the approval surface during submission', async () => {
    const action = approval('approval-external-focus');
    const approvalThread = thread({
      thread_id: 'thread-approval-external-focus',
      status: 'waiting_approval',
      approval_actions: [action],
    });
    const pending = deferred<ReturnType<typeof approvalCommandResult>>();
    const submitApproval = vi.fn(() => pending.promise);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalThread]),
      loadThread: vi.fn(async () => liveBootstrap(approvalThread, 21)),
      submitApproval,
    });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${approvalThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));
    const allow = Array.from(runtime.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'))
      .find((button) => button.textContent?.trim() === 'Allow once')!;
    allow.focus();
    allow.click();
    await waitFor(() => submitApproval.mock.calls.length === 1);
    const external = document.createElement('button');
    external.textContent = 'External control';
    document.body.appendChild(external);
    external.focus();
    pending.resolve(approvalCommandResult(approvalThread.thread_id, action.action_id, true, 22));
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="chat"]')));
    expect(document.activeElement).toBe(external);
  });

  it('closes transient chat menus when approval mounts and does not reopen them afterward', async () => {
    const action = approval('approval-after-open-menu');
    const chatThread = thread({
      thread_id: 'thread-menu-to-approval',
      status: 'idle',
      permission_type: 'approval_required',
      approval_actions: [],
    });
    const approvalThread = { ...chatThread, status: 'waiting_approval' as const, active_run_id: action.run_id, approval_actions: [action] };
    let approvalVisible = false;
    const live = decisionLiveStream(() => [chatThread]);
    const submitApproval = vi.fn(async (input) => {
      approvalVisible = false;
      return approvalCommandResult(input.thread_id, input.interaction_id, input.approved, 23);
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalVisible ? approvalThread : chatThread]),
      loadThread: vi.fn(async () => liveBootstrap(approvalVisible ? approvalThread : chatThread, approvalVisible ? 22 : 21)),
      setThreadPermissionType: vi.fn(async () => liveBootstrap(chatThread, 21)),
      connectLiveStream: live.connect,
      submitApproval,
    });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${chatThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${chatThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.dataset.flowerSelectedThreadId === chatThread.thread_id
      && runtime.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="chat"]')));
    const permissionTrigger = runtime.querySelector('.flower-permission-trigger') as HTMLButtonElement;
    permissionTrigger.click();
    await waitFor(() => Boolean(document.querySelector('.flower-permission-menu')));
    const selectedPermission = document.querySelector('.flower-permission-menu-item-active') as HTMLButtonElement;
    expect(getComputedStyle(selectedPermission).borderLeftWidth).toBe('0px');
    approvalVisible = true;
    live.publish(liveBootstrap(approvalThread, 22).current);
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')), 2000);
    expect(document.querySelector('.flower-permission-menu:not([inert])')).toBeNull();
    const allow = Array.from(runtime.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-decision'))
      .find((button) => button.textContent?.trim() === 'Allow once')!;
    allow.click();
    await waitFor(() => submitApproval.mock.calls.length === 1);
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="chat"]')));
    expect(document.querySelector('.flower-permission-menu:not([inert])')).toBeNull();
    expect(runtime.querySelector('.flower-model-menu')).toBeNull();
    expect(runtime.querySelector('[data-flower-composer-more-panel="true"]')).toBeNull();
    expect(runtime.querySelector('[data-directory-picker="true"]')).toBeNull();
    expect(runtime.querySelector('.flower-composer-reference-menu')).toBeNull();
  });

  it.each(['saved', 'failed'] as const)('allows an active permission change with pending protection and a %s response', async (outcome) => {
    await page.viewport(1280, 900);
    const runningThread = thread({
      thread_id: 'thread-active-permission', status: 'running', active_run_id: 'turn-active-permission',
      permission_type: 'approval_required', settings_revision: 10,
      reasoning_capability: { kind: 'effort', supported_levels: ['low', 'high'], default_level: 'high' },
      reasoning_selection: { level: 'high' },
    });
    const response = deferred<ReturnType<typeof liveBootstrap>>();
    const setThreadPermissionType = vi.fn(() => response.promise);
    const setThreadModel = vi.fn();
    const setThreadReasoningSelection = vi.fn();
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true), listThreads: vi.fn(async () => [runningThread]),
      loadThread: vi.fn(async () => liveBootstrap(runningThread, 21)),
      setThreadPermissionType, setThreadModel, setThreadReasoningSelection,
    });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${runningThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${runningThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.dataset.flowerSelectedThreadId === runningThread.thread_id
      && runtime.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    await waitFor(() => Boolean(runtime.querySelector('.flower-permission-trigger')));
    const trigger = () => runtime.querySelector<HTMLButtonElement>('.flower-permission-trigger')!;
    expect(trigger().disabled).toBe(false);
    expect(getComputedStyle(trigger()).cursor).toBe('pointer');
    await waitFor(() => Boolean(runtime.querySelector('button.flower-model-reasoning-model-trigger')));
    expect(runtime.querySelector<HTMLButtonElement>('button.flower-model-reasoning-model-trigger')?.disabled).toBe(true);
    expect(runtime.querySelector('.flower-reasoning-segment-static')).not.toBeNull();
    expect(runtime.querySelector('button.flower-reasoning-segment-button')).toBeNull();
    trigger().click();
    await waitFor(() => Boolean(document.querySelector('.flower-permission-menu')));
    const option = document.querySelector<HTMLButtonElement>('.flower-permission-menu-item[data-permission-type="full_access"]')!;
    option.click();
    option.click();
    await waitFor(() => setThreadPermissionType.mock.calls.length === 1);
    expect(setThreadPermissionType).toHaveBeenCalledWith(runningThread.thread_id, 'full_access');
    expect(trigger().disabled).toBe(true);
    expect(trigger().getAttribute('data-permission-type')).toBe('full_access');
    trigger().click();
    expect(document.querySelector('.flower-permission-menu:not([inert])')).toBeNull();
    if (outcome === 'saved') response.resolve(liveBootstrap({ ...runningThread, permission_type: 'full_access', settings_revision: 11 }, 21));
    else response.reject(new Error('Permission save failed'));
    await waitFor(() => !trigger().disabled);
    expect(trigger().getAttribute('data-permission-type')).toBe(outcome === 'saved' ? 'full_access' : 'approval_required');
    expect(setThreadPermissionType).toHaveBeenCalledTimes(1);
    expect(setThreadModel).not.toHaveBeenCalled();
    expect(setThreadReasoningSelection).not.toHaveBeenCalled();
    if (outcome === 'saved') {
      await userEvent.keyboard('{Tab}');
      trigger().focus();
      expect(getComputedStyle(trigger()).borderTopWidth).toBe('0px');
      expect(getComputedStyle(trigger()).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(getComputedStyle(trigger().querySelector('.flower-permission-label')!).textDecorationLine).toBe('underline');
    } else expect(flowerSurfaceNotifications().some((notice) => notice.tone === 'error')).toBe(true);
  });

  it.each(['approval_date', 'ask_rich'] as const)('preserves %s when a permission response arrives after the interaction', async (fixtureName) => {
    const fixture = decisionFixtures[fixtureName] as FlowerRuntimeCurrentView;
    const running = thread({ thread_id: fixture.thread_id, permission_type: 'approval_required', settings_revision: 10, status: 'running', active_run_id: fixture.run_id, messages: [], run_progress: { phase: 'streaming', run_id: fixture.run_id!, turn_id: fixture.turn_id! } });
    const current = { ...runtimeCurrentView(running, 22), ...fixture, view_version: 22 };
    const waiting = applyFlowerRuntimeCurrentView(running, current);
    const response = deferred<ReturnType<typeof liveBootstrap>>();
    let interactionVisible = false;
    const live = decisionLiveStream(() => [running]);
    const base = adapter(true);
    const runtime = renderSurfaceWithAdapter({
      ...base, listThreads: vi.fn(async () => [interactionVisible ? waiting : running]),
      loadThread: vi.fn(async () => interactionVisible ? { thread: waiting, current } : liveBootstrap(running, current.view_version - 1)),
      setThreadPermissionType: vi.fn(() => response.promise),
      connectLiveStream: live.connect,
    });
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${running.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${running.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.dataset.flowerSelectedThreadId === running.thread_id
      && runtime.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    await waitFor(() => Boolean(runtime.querySelector('.flower-permission-trigger')));
    (runtime.querySelector('.flower-permission-trigger') as HTMLButtonElement).click();
    await waitFor(() => Boolean(document.querySelector('.flower-permission-menu')));
    (document.querySelector('.flower-permission-menu-item[data-permission-type="full_access"]') as HTMLButtonElement).click();
    interactionVisible = true;
    live.publish(current);
    await waitFor(() => Boolean(runtime.querySelector('.flower-decision-surface')), 2000);
    const surface = runtime.querySelector('.flower-decision-surface')!;
    await flush();
    const content = surface.textContent;
    response.resolve(liveBootstrap({ ...running, permission_type: 'full_access', settings_revision: 11 }, current.view_version - 1));
    await flush();
    expect(runtime.querySelector('.flower-decision-surface')).toBe(surface);
    expect(surface.textContent).toBe(content);
    expect(base.submitApproval).not.toHaveBeenCalled();
    expect(base.submitInput).not.toHaveBeenCalled();
  });

  it('uses the same single-layer decision contract in the narrow companion surface', async () => {
    const request = inputRequest({ prompt_id: 'prompt-companion-decision-surface' });
    const waitingThread = thread({
      thread_id: 'thread-companion-decision-surface',
      status: 'waiting_user',
      input_request: request,
    });
    const runtime = renderSurfaceWithAdapterProps({
      ...adapter(true),
      listThreads: vi.fn(async () => [waitingThread]),
      loadThread: vi.fn(async () => liveBootstrap(waitingThread, 20)),
    }, {
      presentation: 'companion',
      companionOpen: true,
      engaged: true,
      transcriptVisible: true,
    });
    runtime.style.width = '320px';

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-companion-decision-surface"] button')));
    (runtime.querySelector('[data-thread-id="thread-companion-decision-surface"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="input_request"]')));

    const surface = runtime.querySelector('[data-flower-bottom-mode="input_request"]') as HTMLElement;
    expect(runtime.querySelector('[data-flower-presentation="companion"]')).not.toBeNull();
    expect(surface.classList.contains('flower-decision-surface')).toBe(true);
    expect(surface.querySelector('.flower-decision-surface')).toBeNull();
    expect(surface.querySelector('.flower-composer-footer')).toBeNull();
    expect(surface.querySelector('.flower-composer-controls-viewport')).toBeNull();
    expect(surface.querySelector('.flower-input-request-choice')).not.toBeNull();
    const submit = surface.querySelector<HTMLButtonElement>('.flower-composer-continue')!;
    expect(submit.getAttribute('aria-label')).toBe('Continue');
    expect(submit.textContent?.trim()).toBe('');
    expect(submit.querySelector('svg')).not.toBeNull();
    expect(submit.offsetWidth).toBe(submit.offsetHeight);
  });

  it('uses the compact approval-only surface in companion presentation', async () => {
    const first = approval('approval-companion-surface', {
      run_id: 'run-companion-surface',
      batch_index: 0,
      batch_size: 2,
      queue_order: 1,
      summary: { label: 'pwd', command: 'pwd' },
    });
    const second = approval('approval-companion-surface-2', {
      run_id: 'run-companion-surface',
      batch_index: 1,
      batch_size: 2,
      queue_order: 2,
      summary: { label: 'git status', command: 'git status' },
    });
    const approvalThread = thread({
      thread_id: 'thread-companion-approval-surface',
      status: 'waiting_approval',
      approval_actions: [first, second],
    });
    const runtime = renderSurfaceWithAdapterProps({
      ...adapter(true),
      listThreads: vi.fn(async () => [approvalThread]),
      loadThread: vi.fn(async () => liveBootstrap(approvalThread, 20)),
    }, {
      presentation: 'companion',
      companionOpen: true,
      engaged: true,
      transcriptVisible: true,
    });
    runtime.style.width = '320px';

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-companion-approval-surface"] button')));
    (runtime.querySelector('[data-thread-id="thread-companion-approval-surface"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-bottom-mode="approval"]')));

    const surface = runtime.querySelector('[data-flower-bottom-mode="approval"]') as HTMLElement;
    expect(runtime.querySelector('[data-flower-presentation="companion"]')).not.toBeNull();
    expect(surface.querySelector('[data-flower-composer-approval="true"]')).not.toBeNull();
    expect(surface.querySelector('.flower-composer-stop-thread')).not.toBeNull();
    expect(surface.querySelector('textarea')).toBeNull();
    expect(surface.querySelector('.flower-composer-footer')).toBeNull();
    expect(surface.querySelector('.flower-composer-controls-viewport')).toBeNull();
    const approvalSurface = surface.querySelector('[data-flower-composer-approval="true"]') as HTMLElement;
    const surfaceRect = approvalSurface.getBoundingClientRect();
    expect(approvalSurface.clientWidth).toBeGreaterThan(0);
    expect(approvalSurface.scrollWidth).toBeLessThanOrEqual(approvalSurface.clientWidth);
    for (const button of Array.from(approvalSurface.querySelectorAll<HTMLButtonElement>('.flower-composer-approval-actions button'))) {
      const rect = button.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(surfaceRect.left - 0.5);
      expect(rect.right).toBeLessThanOrEqual(surfaceRect.right + 0.5);
    }
  });
});
