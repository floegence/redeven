import '../index.css';
import './flower-feature.css';

import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import type { FlowerLiveStreamEnvelope, FlowerSubagentDetail } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, liveBootstrap, openThreadStatus, renderSurfaceWithAdapterProps, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';

afterEach(() => {
  document.documentElement.classList.remove('dark', 'light');
});

describe('Subagent identity and reading surfaces', () => {
  for (const theme of ['dark', 'light'] as const) {
    it('reads an assignment, switches in place and restores the focused layout in ' + theme, async () => {
      await page.viewport(1320, 920);
      document.documentElement.classList.add(theme);
      const now = Date.now();
      const start = now - 440000;
      const children = ['Video Replay Adapter', 'Check User Boundaries', 'Dispatch Evidence'].map((name, index) => subagentSummary({
        thread_id: 'reader-' + index, parent_thread_id: 'parent', task_name: name, title: name,
        status: ['completed', 'running', 'waiting_input'][index], created_at_ms: start + index * 30000, updated_at_ms: now,
        task_description: ['Add an optional video replay adapter that limits the number of frames in model history.', 'Review the handling of uploaded images.', 'Compare sample timestamps.'][index],
      }));
      const parent = thread({ thread_id: 'parent', subagents: children, messages: [] });
      const prompt = 'Build an **optional replay adapter** for the video history. Keep every frame from the latest batch and preserve the original timestamps.';
      const base = subagentDetail({ summary: children[0] });
      const done = { ...base, current: { ...base.current, activity: 'idle' as const, last_outcome: 'completed' as const,
        turns: [{ turn_id: 'child-turn-1', run_id: 'child-run-1', started_at: new Date(start).toISOString(), ended_at: new Date(now).toISOString(),
          outcome: 'completed' as const, elapsed_ms: 440000, work_duration_ms: 440000, waiting_ms: 0, final_boundary_complete: true, final_item_ids: ['child-turn-1'] }],
        items: base.current.items!.map(item => {
          const time = new Date(item.kind === 'user' ? start : now).toISOString();
          if (item.kind === 'user') return { ...item, text: prompt, created_at: time };
          if (item.kind === 'assistant') return { ...item, live: false, created_at: time,
            text: 'The replay adapter is ready. Hosts can opt in when preparing a request.\n\n- The latest batch retains every frame.\n- Older images keep timestamps for seeking back to the source.\n\nAll checks passed after correcting the module path.' };
          const { label, description, renderer, payload, ...facts } = item.activity!;
          return { ...item, created_at: time, activity: { ...facts, status: item.ordinal === 2 ? 'error' as const : 'success' as const,
            presentation: { label, description, renderer, payload } } };
        }),
      } };
      const load = vi.fn(async (_parent: string, id: string) => {
        if (id === children[0].thread_id) return done;
        const detail = subagentDetail({ summary: children.find(child => child.thread_id === id)! });
        return { ...detail, current: { ...detail.current, run_progress: { phase: 'streaming' as const }, items: detail.current.items!.filter(item => item.kind !== 'tool') } };
      });
      const current = { ...done.current, thread_id: parent.thread_id };
      const snapshot = applyFlowerRuntimeCurrentView(parent, current);
      const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [snapshot],
        loadThread: async () => ({ thread: snapshot, current }), loadSubagentDetail: load },
        { focusThreadRequest: { request_id: 'reader', thread_id: 'parent' } });
      runtime.style.height = '860px';
      await openThreadStatus(runtime);
      await waitFor(() => Boolean(runtime.querySelector('[data-flower-subagent-row][data-flower-subagent-status="completed"]')));
      runtime.querySelector<HTMLButtonElement>('[data-flower-subagent-row][data-flower-subagent-status="completed"]')!.click();
      const answer = '[data-flower-message-id="child-turn-1"]';
      const question = '[data-flower-message-id="child-user-follow-up"]';
      const main = runtime.querySelector<HTMLElement>('.flower-transcript-stack')!;
      await waitFor(() => Boolean(document.querySelector('.flower-subagent-detail-transcript ' + answer)));
      const panel = document.querySelector<HTMLElement>('.flower-subagent-detail-window')!;
      const get = (selector: string) => panel.querySelector<HTMLButtonElement>(selector)!;
      const directory = get('.flower-subagent-switcher');
      const picker = get('.flower-subagent-picker');
      const original = get(question);
      const maximize = get('[data-floe-floating-window-control="maximize"]');
      const checkHeader = (compact = false) => {
        const bar = get('[data-floe-floating-window-titlebar]').getBoundingClientRect();
        expect(bar.height).toBeLessThanOrEqual(compact ? 70 : 40);
        for (const selector of [
          '.flower-subagent-identity', '.flower-subagent-detail-overview',
          '[data-floe-floating-window-control="maximize"]', '[data-floe-floating-window-control="close"]',
        ]) {
          const control = get(selector).getBoundingClientRect();
          expect(control.height).toBeGreaterThanOrEqual(24);
          expect(control.top).toBeGreaterThanOrEqual(bar.top);
          expect(control.bottom).toBeLessThanOrEqual(bar.bottom);
        }
      };
      const checkSelection = () => {
        const selected = get('.flower-subagent-switch[aria-pressed="true"]');
        const other = get('.flower-subagent-switch[aria-pressed="false"]');
        const style = getComputedStyle(selected);
        expect(style.boxShadow).toBe('none');
        expect(style.borderLeftWidth).toBe('0px');
        expect(style.backgroundColor).not.toBe(getComputedStyle(other).backgroundColor);
        const weight = (row: HTMLElement) => Number(getComputedStyle(row.querySelector('.flower-subagent-switch-name')!).fontWeight);
        expect(weight(selected)).toBeGreaterThan(weight(other));
      };
      const screenshot = async (name: string) => {
        const transcript = get('.flower-subagent-detail-transcript');
        await waitFor(() => !transcript.hasAttribute('data-flower-tail-preparing')
          && get(answer)?.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
        await Promise.all(panel.getAnimations({ subtree: true }).filter(item => item.effect?.getTiming().iterations !== Infinity).map(item => item.finished.catch(() => {})));
        expect(transcript.scrollWidth).toBeLessThanOrEqual(transcript.clientWidth + 1);
        if (name !== 'picker') {
          const bounds = transcript.getBoundingClientRect();
          const report = get(answer).getBoundingClientRect();
          expect(report.top).toBeGreaterThanOrEqual(bounds.top);
          expect(report.bottom).toBeLessThanOrEqual(bounds.bottom);
        }
        await page.screenshot({ element: panel, path: '__screenshots__/subagent-appearance/' + name + '-' + theme + '.png' });
      };
      await waitFor(() => panel.dataset.floatingPresence === 'open');
      const summary = '.flower-turn-summary-button';
      const sequence = '.flower-tool-sequence-toggle';
      const transcript = (root: HTMLElement) => [question, summary, answer].map(selector => root.querySelector<HTMLElement>(selector)!.innerText);
      const readingMetrics = (root: HTMLElement) => {
        const node = (selector: string) => root.querySelector<HTMLElement>(selector)!;
        const process = node(summary).getBoundingClientRect();
        const typography = ['.flower-message-plain-text', '.flower-chat-md-block p', '.flower-chat-md-block ul', '.flower-chat-md-block li + li'].map(selector => {
          const { fontSize, lineHeight, fontWeight, marginTop } = getComputedStyle(node(selector));
          return { selector, fontSize, lineHeight, fontWeight, marginTop };
        });
        return {
          typography,
          bubbleLimit: getComputedStyle(node('.flower-message-bubble-user')).maxWidth,
          beforeProcess: process.top - node(question).getBoundingClientRect().bottom,
          afterProcess: node(answer).getBoundingClientRect().top - process.bottom,
        };
      };
      expect(transcript(main)[0]).toContain(prompt);
      expect(transcript(panel)).toEqual(transcript(main));
      expect(get(answer + ' .flower-message-copy-button-assistant')).toBeEnabled();
      expect(get(summary).getAttribute('aria-expanded')).toBe('false');
      expect(get(question + ' .flower-message-copy-button-user')).toBeEnabled();
      await screenshot('focus');
      expect(readingMetrics(panel)).toEqual(readingMetrics(main));
      checkHeader();
      const format = get(question + ' button[aria-pressed]');
      await userEvent.click(format);
      await waitFor(() => get(question + ' strong')?.textContent === 'optional replay adapter');
      expect(main.querySelector(question + ' strong')).toBeNull();
      await userEvent.click(format);
      await userEvent.click(get(summary));
      await waitFor(() => Boolean(get(sequence)?.checkVisibility()));
      expect(get(sequence).getAttribute('aria-expanded')).toBe('false');
      expect(get(sequence).querySelector('[data-flower-stat="failed"]')?.textContent).toContain('1 failed');
      await userEvent.click(get(sequence));
      await waitFor(() => Boolean(get('.flower-activity-inline-row-error')?.checkVisibility()));
      expect(main.querySelector(summary)?.getAttribute('aria-expanded')).toBe('false');
      await screenshot('failed-call');
      await userEvent.click(get(summary));
      await userEvent.click(picker);
      await screenshot('picker');
      checkSelection();
      await userEvent.keyboard('{End}');
      expect(document.activeElement).toBe(directory.querySelector('[data-flower-subagent-switch="reader-2"]'));
      await userEvent.keyboard('{Escape}');
      expect(document.activeElement).toBe(picker);
      await userEvent.click(maximize);
      await waitFor(() => getComputedStyle(directory).position === 'static');
      expect(get(question)).toBe(original);
      expect(getComputedStyle(picker).display).toBe('none');
      await userEvent.click(get('[data-flower-subagent-switch="reader-1"]'));
      await waitFor(() => get(question)?.innerText.includes('Review the API boundary.'));
      expect(panel.innerText).not.toContain(prompt);
      await userEvent.click(get('[data-flower-subagent-switch="reader-0"]'));
      await waitFor(() => get(question)?.innerText.includes(prompt) && !get(question).closest('[inert]') && !!get(answer));
      const media = commands as unknown as { emulateMediaPreferences: (options: { reducedMotion: string }) => Promise<void> };
      await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
      try {
        expect(getComputedStyle(directory).transitionDuration).toBe('0s');
        expect(transcript(panel)).toEqual(transcript(main));
        await screenshot('maximized');
        // Both readers have room for the full column. The same text must wrap identically.
        for (const selector of ['.flower-transcript-flow', '.flower-message-bubble-user', answer]) {
          const reference = main.querySelector<HTMLElement>(selector)!;
          expect(get(selector).offsetWidth, selector).toBe(reference.offsetWidth);
          expect(get(selector).offsetHeight, selector).toBe(reference.offsetHeight);
        }
        checkHeader();
        checkSelection();
      } finally { await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); }
      await page.viewport(360, 760);
      await waitFor(() => getComputedStyle(picker).display !== 'none');
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
      await screenshot('compact');
      expect(readingMetrics(panel)).toEqual(readingMetrics(main));
      checkHeader(true);
      await page.viewport(1320, 920);
      await waitFor(() => getComputedStyle(directory).position === 'static');
      await userEvent.click(maximize);
      await waitFor(() => getComputedStyle(directory).visibility === 'hidden');
      expect(load).toHaveBeenCalledTimes(3);
    });

    it(`keeps avatars consistent and a clear transcript in ${theme} mode`, async () => {
      await page.viewport(1440, 1000);
      document.documentElement.classList.add(theme);
      const names = ['Source Quality Review', 'Agent Research Blogs', 'Agent Product Updates', 'Agent Projects', 'Agent Changelog'];
      const descriptions = ['Check the original sources, release dates, and scope of each claim.', 'Collect recent engineering posts about AI agents and developer tools.', 'Review product releases and highlight verified changes.', 'Research open source agent projects and compare their recent progress.', 'Summarize the verified changes.'];
      const summaries = names.map((name, index) => subagentSummary({
        parent_thread_id: 'thread-avatar-parent',
        thread_id: `thread-avatar-child-${index}`,
        task_name: name,
        title: name,
        task_description: descriptions[index],
        status: index === 0 ? 'running' : index === 1 ? 'waiting_input' : index === 3 ? 'failed' : 'completed',
        created_at_ms: Date.now() - 176_000,
        updated_at_ms: Date.now(),
      }));
      const snapshot = thread({ thread_id: 'thread-avatar-parent', title: 'Agent research', status: 'running', subagents: summaries, messages: [] });
      const base = subagentDetail({ summary: summaries[0]! });
      const detail: FlowerSubagentDetail = { ...base, current: { ...base.current, run_progress: { phase: 'streaming' }, items: [
        { id: 'mission', turn_id: 'child-turn-1', run_id: 'child-run-1', ordinal: 1, kind: 'user', created_at: new Date().toISOString(), text: '## Delegated mission\nCheck source quality and scope for the latest AI agent report.\n\n### Research approach\nRead original sources, distinguish release notes from plans, and link the evidence.' },
        { id: 'findings', turn_id: 'child-turn-1', run_id: 'child-run-1', ordinal: 2, kind: 'assistant', created_at: new Date().toISOString(), text: '## Source review\nThe release notes and original repositories agree on the current feature set.\n\n- Verified dates against the original changelogs.\n- Checked the documented API boundaries.\n- Kept uncertain rollout claims separate from confirmed releases.\n\n### Next step\nReview the remaining engineering posts and return a concise evidence summary.' },
      ] } };
      let presented = false;
      const runtime = renderSurfaceWithAdapterProps({
        ...adapter(true),
        listThreads: vi.fn(async () => [snapshot]),
        loadThread: vi.fn(async () => liveBootstrap(snapshot, 1)),
        loadSubagentDetail: vi.fn(async () => detail),
      }, { onThreadSelectionEvent: (event) => { if (event.phase === 'content_presented') presented = true; } });
      runtime.style.height = '900px';
      await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-avatar-parent"] button')));
      (runtime.querySelector('[data-thread-id="thread-avatar-parent"] button') as HTMLButtonElement).click();
      await openThreadStatus(runtime);
      await waitFor(() => presented && runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') === '5');
      const card = runtime.querySelector<HTMLElement>('.flower-status-card')!;
      await waitFor(() => card.querySelectorAll('[data-flower-subagent-row]').length === 4);
      await userEvent.click(page.getByRole('button', { name: 'Show 1 more', exact: true }));
      await waitFor(() => card.querySelectorAll('[data-flower-subagent-row]').length === 5);
      expect(card.querySelector('[data-flower-subagent-status="failed"] .flower-subagent-status-indicator-failed')).not.toBeNull();
      await page.viewport(320, 750);
      await waitFor(() => card.getBoundingClientRect().right <= 320);
      expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
      await page.viewport(1440, 1000);
      const rows = [...document.querySelectorAll<HTMLButtonElement>('[data-flower-subagent-row]')];
      expect(rows.every((row) => row.querySelector('svg') && !row.querySelector('canvas'))).toBe(true);
      expect(rows.every((row) => getComputedStyle(row.querySelector<HTMLElement>('[data-flower-subagent-avatar]')!).borderRadius === '50%')).toBe(true);
      const first = rows.find((row) => row.dataset.flowerSubagentStatus === 'running')!;
      const identity = first.querySelector<HTMLElement>('[data-flower-subagent-avatar]')!;
      expect(identity.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 100 100');
      await page.screenshot({ element: card, path: `__screenshots__/subagent-appearance/list-${theme}.png` });
      first.click();
      await waitFor(() => Boolean(document.querySelector('.flower-subagent-detail-window[data-floating-presence="open"] .flower-subagent-detail-transcript:not([data-flower-tail-preparing]) .flower-message-bubble-user')));
      const windowSurface = document.querySelector<HTMLElement>('.flower-subagent-detail-window')!;
      const avatar = windowSurface.querySelector<HTMLElement>('[data-flower-subagent-avatar]')!;
      expect(avatar.dataset.flowerSubagentAvatar).toBe(identity.dataset.flowerSubagentAvatar);
      expect(avatar.querySelector('svg')?.innerHTML).toBe(identity.querySelector('svg')?.innerHTML);
      expect(getComputedStyle(avatar).borderRadius).toBe('28%');
      expect(windowSurface.querySelector('canvas[data-thinking-orb-state]')).toBeNull();
      const ledger = windowSurface.querySelector<HTMLElement>('.flower-subagent-detail-timeline')!;
      expect(getComputedStyle(ledger, '::before').content).toBe('none');
      expect(windowSurface.scrollWidth).toBeLessThanOrEqual(windowSurface.clientWidth + 1);
      await page.screenshot({ element: windowSurface, path: `__screenshots__/subagent-appearance/detail-${theme}.png` });

      await page.viewport(540, 800);
      await waitFor(() => windowSurface.getBoundingClientRect().width < 540);
      expect(windowSurface.scrollWidth).toBeLessThanOrEqual(windowSurface.clientWidth + 1);
      expect(avatar.getBoundingClientRect().width).toBe(24);
      await page.screenshot({ element: windowSurface, path: `__screenshots__/subagent-appearance/detail-narrow-${theme}.png` });
    });
  }
});

it('preserves the focused task across status changes and hides an empty inventory', async () => {
  await page.viewport(1100, 850);
  const children = [0, 1, 2, 3].map((index) => subagentSummary({
    parent_thread_id: 'disclosure-parent', thread_id: 'disclosure-child-' + index,
    task_name: 'Task ' + index, status: 'completed', updated_at_ms: 500 + index,
  }));
  const parent = thread({ thread_id: 'disclosure-parent', subagents: [children[0]!] });
  let emit: ((value: FlowerLiveStreamEnvelope | null) => void) | undefined;
  const runtime = renderSurfaceWithAdapterProps({
    ...adapter(true), listThreads: vi.fn(async () => [parent]), loadThread: vi.fn(async () => liveBootstrap(parent)),
    async *connectLiveStream({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [parent] };
      while (!signal.aborted) {
        const event = await new Promise<FlowerLiveStreamEnvelope | null>((resolve) => {
          emit = resolve;
          signal.addEventListener('abort', () => resolve(null), { once: true });
        });
        if (!event) return;
        emit = undefined;
        yield event;
      }
    },
  }, { focusThreadRequest: { request_id: 'focus-disclosure', thread_id: parent.thread_id } });
  runtime.style.height = '800px';
  let previous = children.slice(0, 1);
  const push = async (subagents: typeof children) => {
    const changes = [...previous.filter(child => !subagents.some(next => next.thread_id === child.thread_id)).map(child => ({ thread_id: child.thread_id, summary: null })), ...subagents.map(summary => ({ thread_id: summary.thread_id, summary }))];
    for (const change of changes) {
      await waitFor(() => emit !== undefined);
      const send = emit!;
      emit = undefined;
      send({ schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, child_change: { ...change, count: subagents.length } });
    }
    previous = subagents;
    await waitFor(() => Number(runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') ?? 0) === subagents.length);
  };
  await openThreadStatus(runtime);
  await waitFor(() => runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') === '1');
  const first = runtime.querySelector<HTMLButtonElement>('[data-flower-subagent-row]')!;
  first.focus();
  await push(children);
  expect(document.activeElement).toBe(first);
  const later = { ...children[3]!, thread_id: 'later', task_name: 'Late Runner', updated_at_ms: 1 };
  await push([...children, later]);
  expect(runtime.querySelector('.flower-status-subagents')!.textContent).not.toContain('Late Runner');
  await push([...children, { ...later, status: 'running' }]);
  await waitFor(() => runtime.querySelector('[data-flower-subagent-row="0"]')?.textContent === 'Late Runner');
  await push([{ ...children[0]!, status: 'running' }]);
  const current = runtime.querySelector<HTMLButtonElement>('[data-flower-subagent-row="0"]')!;
  expect(current.dataset.flowerSubagentStatus).toBe('running');
  current.focus();
  await push([children[0]!]);
  expect(current.dataset.flowerSubagentStatus).toBe('completed');
  expect(document.activeElement).toBe(current);
  await userEvent.keyboard('{Escape}');
  const toggle = runtime.querySelector<HTMLButtonElement>('.flower-thread-status-toggle')!;
  expect(document.activeElement).toBe(toggle);
  await userEvent.keyboard('{Enter}');
  await push([]);
  expect(runtime.querySelector('.flower-status-subagents')).toBeNull();
});
