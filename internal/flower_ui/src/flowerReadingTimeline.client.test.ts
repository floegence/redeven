import { createComponent, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it } from 'vitest';
import { DEFAULT_FLOWER_SURFACE_COPY } from './copy';
import { FlowerReadingTimeline } from './FlowerReadingTimeline';
import { createFlowerReadingDocument, readingRoot, type ReadingKey, type ReadingNode, type ReadingPage } from './flowerReadingDocument';
import { createFlowerScrollTailController } from './flowerScrollTail';

it('keeps the mounted button and its focus when a closed group receives a late response', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const rootRows: ReadingNode[] = Array.from({length: 24}, (_, index) => ({ key: { kind: 'process', id: `process-${index}` }, revision: 1, created_at: '2026-11-28T00:00:00Z', turn_id: `turn-${index}`, tool_count: 5000 }));
  const pages: ReadingKey[] = [];
  const [revision, notify] = createSignal(0);
  const makePage = (parent: ReadingKey, nodes: readonly ReadingNode[]): ReadingPage => ({ thread_id: 'test', leaf_id: 'leaf', generation: 1, parent, nodes });
  let deliver!: (page: ReadingPage) => void;
  const model = createFlowerReadingDocument('test', async request => {
    pages.push(request.parent);
    return !request.parent.kind ? makePage(request.parent, rootRows) : new Promise(done => { deliver = done; });
  }, () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => true, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
  const dispose = render(() => createComponent(FlowerReadingTimeline, { document: model, revision, scroll, copy: DEFAULT_FLOWER_SURFACE_COPY.chat, renderNode: (_parent, row) => row().key.id }), mount);
  try {
    await model.read(readingRoot, 'before');
    const buttons = mount.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]');
    expect(buttons.length).toBe(24); expect(pages).toEqual([readingRoot]);
    const button = buttons[7]; button.focus(); button.click();
    await Promise.resolve(); expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(pages).toEqual([readingRoot, rootRows[7].key]);
    button.click();
    deliver(makePage(rootRows[7].key, [{ key: { kind: 'item', id: 'late-child' }, revision: 1, created_at: rootRows[7].created_at }]));
    await Promise.resolve(); await Promise.resolve();
    expect(mount.textContent).not.toContain('late-child');
    expect(button.getAttribute('aria-expanded')).toBe('false'); expect(document.activeElement).toBe(button);
    expect(mount.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(24);
  } finally { dispose(); model.dispose(); scroll.dispose(); mount.remove(); }
});
