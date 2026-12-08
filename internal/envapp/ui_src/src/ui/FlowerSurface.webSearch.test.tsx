// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { renderSurfaceWithAdapterProps, adapter, thread } from './FlowerSurface.navigation.testHarness';
import { publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';
import type { ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { assertWebSearchSurface } from './FlowerSurface.webSearch.scenario';
it('shows canonical web activity without empty disclosures and opens sources', assertWebSearchSurface);

it('renders ten distinct published search headings before any tool detail read', async () => {
  const seed = thread({ thread_id: 'saved-searches', messages: [] });
  const owner = { turn_id: 'turn', run_id: 'run', created_at: '2026-12-06T04:00:00Z', revision: 1 };
  const process: ReadingNode = { ...owner, key: { kind: 'process', id: 'turn' } };
  const sequence: ReadingNode = { ...owner, key: { kind: 'sequence', id: 'batch' }, tool_count: 10 };
  const searches: ReadingNode[] = Array.from({length: 10}, (_, index) => ({ ...owner, key: {kind: 'item', id: `search-${index}`},
    tool: {name: 'web_search', status: 'success', renderer: 'web_search', label: 'Web search', operation: 'search',
      web_search: {query: `desktop framework ${index}`, query_count: 2, source_count: 6}} }));
  const fixture = publishedTranscript(seed, [process], 0, {children: new Map([['turn', [sequence]], ['batch', searches]]),
    turns: {turn: {...owner, started_at: owner.created_at, ended_at: owner.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0, outcome: 'completed'}}});
  const readDetail = vi.fn(async () => { throw new Error('Unexpected activity read'); });
  const root = renderSurfaceWithAdapterProps({...adapter(true), ...fixture, listThreads: async () => [seed],
    loadActivityStructure: readDetail, loadActivityValue: readDetail, loadActivityField: readDetail}, {focusThreadRequest: {request_id: 'open', thread_id: seed.thread_id}});
  const disclosure = await vi.waitFor(() => {
    const button = root.querySelector<HTMLButtonElement>('.flower-turn-summary-button');
    expect(button?.getAttribute('aria-expanded')).toBe('false');
    return button!;
  });
  disclosure.click();
  await vi.waitFor(() => searches.forEach((search, index) => {
    const row = root.querySelector(`[data-flower-activity-item-id="${search.key.id}"]`);
    expect(row?.textContent).toContain(`Search desktop framework ${index} +1`);
    expect(row?.textContent).toContain('6 sources');
  }));
  expect(root.querySelector('.flower-tool-sequence-toggle')).toBeNull();
  expect(readDetail).not.toHaveBeenCalled();
});
