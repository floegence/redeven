import type { FlowerSurfaceCopy } from '../../../../flower_ui/src/copy';
import type { FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { ReadingKey, ReadingNode, ReadingPage, ReadingRequest } from '../../../../flower_ui/src/flowerReadingDocument';
import { readingIdentity, readingRoot } from '../../../../flower_ui/src/flowerReadingDocument';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

export async function openPublishedProcess(content: readonly ReadingNode[], members: ReadonlyMap<string, readonly ReadingNode[]>, turns: ReadingPage['turns'], copy?: FlowerSurfaceCopy, loadHistoryBody?: FlowerSurfaceAdapter['loadHistoryBody']) {
  const summary = thread({ thread_id: 'published', messages: [] });
  const requests: ReadingRequest[] = [];
  const envelope = (parent: ReadingKey, nodes: readonly ReadingNode[]): ReadingPage => ({ thread_id: summary.thread_id, leaf_id: 'published-leaf', generation: 1, parent, nodes,
    turns: Object.fromEntries(Object.entries(turns ?? {}).filter(([turnID]) => nodes.some(row => row.turn_id === turnID))) });
  const opening = liveBootstrap(summary);
  const view = { ...opening, current: { ...opening.current, window: { leaf_id: 'published-leaf', reading_generation: 1, has_after: false, has_before: false, reading_page: envelope(readingRoot, content) } } };
  const root = renderSurfaceWithAdapterProps({ ...adapter(), loadHistoryBody, listThreads: async () => [summary], loadHistory: async () => view,
    reading: {
      async page(_threadID, request) {
        requests.push(request);
        const rows = members.get(readingIdentity(request.parent));
        if (!rows) throw new Error('Unknown published parent');
        const boundary = request.cursor?.anchor ?? request.start_at;
        const position = boundary ? rows.findIndex(row => readingIdentity(row.key) === readingIdentity(boundary)) : -1;
        if (boundary && position < 0) throw new Error('Unknown published boundary');
        const before = request.direction === 'before';
        const edge = boundary ? position + Number(before === Boolean(request.start_at)) : before ? rows.length : 0;
        const page = before ? rows.slice(Math.max(0, edge - request.limit), edge) : rows.slice(edge, edge + request.limit);
        const next = before ? edge > page.length : edge + page.length < rows.length;
        return { ...envelope(request.parent, page), next: next ? { thread_id: summary.thread_id, generation: 1, parent: request.parent, scope: 'reader', anchor: (before ? page[0] : page.at(-1)!).key } : undefined };
      },
      async details() { throw new Error('Unexpected detail request'); },
      async locate() { throw new Error('Unexpected locate request'); },
    } }, { copy, focusThreadRequest: { request_id: 'open', thread_id: summary.thread_id } });
  await waitFor(() => Boolean(root.querySelector('[data-flower-reading-node]')) && !root.querySelector('[data-flower-tail-preparing="true"]'));
  return { root, requests };
}
