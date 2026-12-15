import '../index.css';
import './flower-feature.css';
import { expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import type { FlowerRuntimeInteraction, FlowerSubmitInputReceipt } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, deferred, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each(['receipt-first', 'accepted-without-view', 'page-first', 'late-error', 'earlier-question', 'secret', 'remote-resolution'])('shows the submitted answer once in an expanded paged process (%s)', async order => {
  await page.viewport(1280, 900);
  const seed = thread({ thread_id: `paged-reply-${order}`, messages: [] });
  const execution = { turn_id: 'ongoing-turn', run_id: 'ongoing-run' };
  const promptID = 'follow-up';
  const rowID = `interaction:${promptID}`;
  const answer = 'Use the second option';
  const secret = order === 'secret';
  const visibleAnswer = secret ? 'Answer hidden' : answer;
  const select = order === 'receipt-first' || order === 'earlier-question';
  const asked: FlowerRuntimeInteraction = { ...execution, id: promptID, kind: 'input', resolved: false,
    input: { summary: '', questions: [{ id: 'choice', kind: select ? 'select_or_write' : 'write', prompt: 'Which option should I use?', secret,
      ...(select ? { choices: [{ choice_id: 'second', label: 'Second option', value: answer }] } : {}) }] } };
  const answered = { ...asked, resolved: true, resolution: { accepted: true, ...(secret ? { redacted: true } : { input: { choice: answer } }) } };
  const at = '2026-12-01T12:00:00Z';
  const process: ReadingNode = { ...execution, key: { kind: 'process', id: execution.turn_id }, created_at: at, revision: 1 };
  const earlier: ReadingNode[] = Array.from({ length: 38 }, (_, index) => ({ ...execution, key: { kind: 'item', id: `old-${index}` }, created_at: at,
    revision: 1, item: { kind: 'assistant', text: `Earlier answer ${index}`, canonical_ordinal: index + 1 } }));
  let resolved = false;
  const history = () => {
    const buried = order === 'earlier-question';
    const interaction: ReadingNode = { ...execution, key: { kind: 'item', id: rowID }, revision: 39, created_at: at,
      item: { kind: 'interaction', canonical_ordinal: buried ? 1 : 39, interaction: resolved ? answered : asked } };
    const children = buried ? [interaction, ...earlier.map(row => ({ ...row, item: { ...row.item!, canonical_ordinal: row.item!.canonical_ordinal + 1 } }))] : [...earlier, interaction];
    return publishedTranscript(seed, [process], 0, { leaf: resolved ? 'answered' : 'asked',
      current: { ...execution, view_version: resolved ? 3 : 1, activity: 'active', attention: { input_count: Number(!resolved) },
        interactions: resolved ? [] : [asked], run_progress: { phase: 'preparing' } },
      turns: { [execution.turn_id]: { run_id: execution.run_id, started_at: at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } },
      children: new Map([[execution.turn_id, children]]) });
  };
  const snapshot = async () => (await history().loadHistory(seed.thread_id, { reading_tail: true }, AbortSignal.timeout(3000))).current;
  const stream = liveStream(await snapshot());
  const receipt = deferred<FlowerSubmitInputReceipt>();
  const submitInput = vi.fn(() => receipt.promise);
  let readingRevision: number | undefined;
  let repairReads = 0;
  let connections = 0;
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], submitInput,
    loadHistory: (id, request, signal) => {
      if (request.observer_id) readingRevision = request.reading_revision;
      if (resolved && request.observer_id && order === 'accepted-without-view' && ++repairReads <= 2) {
        return Promise.reject({ status: 503, code: 'flower_history_rebuilding' });
      }
      return history().loadHistory(id, request, signal);
    }, reading: { ...history().reading, page: (...args) => history().reading.page(...args) },
    async *connectLiveStream(input) {
      connections++;
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'reply-observer', summaries: [seed] };
      yield* stream.connect(input);
    },
  }, { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  root.style.cssText = 'width:100%;height:850px;position:relative';
  const viewport = () => root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const rows = () => [...viewport().querySelectorAll<HTMLElement>(`[data-flower-message-id="${rowID}"]`)];
  await waitFor(() => !!viewport()?.querySelector('[data-flower-reading-item^="old-"]'));
  expect(rows()).toHaveLength(0);
  expect(viewport().scrollHeight).toBeGreaterThan(viewport().clientHeight);
  const invalidFrames: unknown[] = [];
  let samples = 0;
  let sampling = false;
  let frame = 0;
  const sample = () => {
    if (sampling) {
      const answers = rows().flatMap(row => [...row.querySelectorAll<HTMLElement>('dd')]);
      const bounds = viewport().getBoundingClientRect();
      samples++;
      const shown = answers.filter(node => node.innerText === visibleAnswer && node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
        && node.getBoundingClientRect().bottom > Math.max(0, bounds.top) && node.getBoundingClientRect().top < Math.min(innerHeight, bounds.bottom));
      if (rows().length !== 1 || shown.length !== 1) invalidFrames.push({ rows: rows().length, answers: answers.map(node => [node.innerText, node.getBoundingClientRect().top]),
        viewport: [bounds.top, bounds.bottom], scroll: viewport().scrollTop, resolved });
    }
    frame = requestAnimationFrame(sample);
  };
  const acknowledge = () => receipt.resolve({ thread_id: seed.thread_id, consumed_prompt_id: promptID, current: { ...stream.current(), window: undefined, view_version: 2, interactions: [], attention: {} } });
  try {
    if (order !== 'remote-resolution') {
      const selector = select ? '.flower-input-request-choice:not(.flower-input-request-choice-custom)' : '.flower-decision-surface input, .flower-decision-surface textarea';
      await waitFor(() => !!root.querySelector(selector));
      if (select) root.querySelector<HTMLButtonElement>(selector)!.click();
      else {
        const input = root.querySelector<HTMLInputElement>(selector)!;
        input.value = answer;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      root.querySelector<HTMLButtonElement>('.flower-composer-continue')!.click();
      expect(submitInput).toHaveBeenCalledTimes(1);
      sampling = true;
      frame = requestAnimationFrame(sample);
      await paint(); await paint();
      expect(rows()[0]?.getAttribute('data-flower-message-status')).toBe('sending');
      expect(rows()[0]?.querySelector('[role="status"][aria-label="Sending"] .flower-message-send-spinner')).toBeTruthy();
      if (secret) expect(viewport().innerHTML).not.toContain(answer);
      if (order === 'receipt-first') {
        acknowledge(); await paint(); await paint();
        expect(rows()[0]?.querySelector('.flower-message-send-spinner')).toBeNull();
        expect(rows()[0]?.querySelector('[role="status"].sr-only')?.textContent).toContain('Received, syncing');
      }
    }
    resolved = true;
    if (order === 'accepted-without-view') {
      receipt.resolve({ thread_id: seed.thread_id, consumed_prompt_id: promptID });
      await waitFor(() => repairReads === 3, 5000);
      expect(connections).toBe(1);
      expect(root.querySelector('.flower-thread-sync-error, [data-flower-sync-state="reconnecting"]')).toBeNull();
    } else {
      const current = await snapshot();
      stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: seed.thread_id, current, window: current.window, reading_revision: readingRevision });
    }
    await waitFor(() => rows().some(row => row.closest('[data-flower-reading-node]') && row.innerText.includes(visibleAnswer)), 3000);
    if (order === 'late-error') receipt.reject(new Error('Reply lost'));
    else if (sampling && order !== 'receipt-first' && order !== 'accepted-without-view') acknowledge();
    await paint(); await paint();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].getAttribute('data-flower-message-status')).toBe('complete');
    if (secret) expect(viewport().innerHTML).not.toContain(answer);
    expect(submitInput).toHaveBeenCalledTimes(Number(sampling));
    if (sampling) { expect(samples).toBeGreaterThanOrEqual(3); expect(invalidFrames).toEqual([]); }
  } finally { cancelAnimationFrame(frame); }
});
