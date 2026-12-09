import '../index.css';
import './flower-feature.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { page, userEvent } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { FlowerReadingTimeline } from '../../../../flower_ui/src/FlowerReadingTimeline';
import { createFlowerReadingDocument, readingRoot, type ReadingKey, type ReadingNode } from '../../../../flower_ui/src/flowerReadingDocument';
import { createFlowerScrollTailController } from '../../../../flower_ui/src/flowerScrollTail';

it('omits historical reasoning rows without leaving empty transcript slots', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const reasoning: ReadingNode = { key: { kind: 'item', id: 'reasoning' }, revision: 1, created_at: '2026-12-08T09:52:43Z',
    item: { kind: 'thinking', canonical_ordinal: 1, text: 'Private reasoning' } };
  const model = createFlowerReadingDocument('reasoning', async ({ parent }) => ({ thread_id: 'reasoning', parent, generation: 1, leaf_id: 'leaf', nodes: [reasoning] }), () => {});
  const scroll = createFlowerScrollTailController({ requestAnimationFrame: callback => window.requestAnimationFrame(callback),
    cancelAnimationFrame: handle => window.cancelAnimationFrame(handle), reducedMotionPreferred: () => true });
  const renderNode = vi.fn(() => <span>Unexpected reasoning row</span>);
  const dispose = render(() => <FlowerReadingTimeline document={model} revision={() => 0} scroll={scroll} copy={DEFAULT_FLOWER_SURFACE_COPY.chat} renderNode={renderNode} />, mount);
  try {
    await model.read(readingRoot, 'before');
    await expect.poll(() => model.rows(readingRoot)).toHaveLength(1);
    expect(mount.querySelector('[data-flower-reading-node]')).toBeNull();
    expect(mount.querySelector('[data-flower-reading-item="reasoning"]')).toBeNull();
    expect(mount.textContent).not.toContain('Private reasoning');
    expect(renderNode).not.toHaveBeenCalled();
  } finally { dispose(); scroll.dispose(); model.dispose(); mount.remove(); }
});

it('shows one turn disclosure across compactions and standalone tools in a cancelled execution', async () => {
  const mount = document.body.appendChild(document.createElement('div'));
  const [revision, notify] = createSignal(0);
  const created = '2026-11-29T00:00:00Z';
  const counts = [18, 273, 177, 106, 15];
  const separators: ReadingKey['kind'][] = ['compaction', 'compaction', 'item', 'item'];
  const requests: ReadingKey[] = [];
  const model = createFlowerReadingDocument('segments', async ({ parent }) => {
    requests.push(parent);
    const common = { created_at: created, revision: 1, turn_id: 'turn', run_id: 'run' };
    const nodes = !parent.kind ? [{ ...common, key: { kind: 'process' as const, id: 'turn' }, tool_count: 591 }] : counts.flatMap((count, index) => {
      return [{ ...common, key: { kind: 'sequence' as const, id: `segment-${index}` }, tool_count: count },
        ...(index < separators.length ? [{ ...common, key: { kind: separators[index], id: `boundary-${index}` } }] : [])];
    });
    return { thread_id: 'segments', parent, generation: 1, leaf_id: 'leaf', nodes,
      turns: { turn: { run_id: 'run', started_at: created, ended_at: '2026-11-29T00:57:38Z', outcome: 'cancelled', cancellation_source: 'user_stop', elapsed_ms: 3458000, waiting_ms: 0, work_duration_ms: 3458000 } } };
  }, () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({ requestAnimationFrame: callback => window.requestAnimationFrame(callback),
    cancelAnimationFrame: handle => window.cancelAnimationFrame(handle), reducedMotionPreferred: () => true });
  const dispose = render(() => <FlowerReadingTimeline document={model} revision={revision} scroll={scroll} copy={DEFAULT_FLOWER_SURFACE_COPY.chat}
    renderNode={(_parent, row) => <span>{row().key.id}</span>} />, mount);
  try {
    await model.read(readingRoot, 'before');
    expect(mount.querySelectorAll('.flower-turn-summary-button')).toHaveLength(1);
    expect(mount.textContent!.match(/57 minutes/g)).toHaveLength(1);
    expect(requests).toEqual([readingRoot]);
    const button = mount.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    expect(button.textContent).toContain(DEFAULT_FLOWER_SURFACE_COPY.chat.turnProcess.stopSource.user_stop);
    button.click();
    await expect.poll(() => mount.querySelectorAll('.flower-tool-sequence-toggle').length).toBe(5);
    expect(mount.textContent!.match(/57 minutes/g)).toHaveLength(1);
    expect([...mount.querySelectorAll('.flower-tool-sequence-toggle')].every(toggle => toggle.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(requests).toEqual([readingRoot, { kind: 'process', id: 'turn' }]);
  } finally { dispose(); scroll.dispose(); model.dispose(); mount.remove(); }
});

it.each([320, 1280])('keeps paged turn and tool disclosures aligned through each click at %ipx', async width => {
  await page.viewport(width, 720);
  const mount = document.body.appendChild(document.createElement('div'));
  mount.className = 'flower-chat-shell';
  const [revision, notify] = createSignal(0);
  const turn: ReadingKey = { kind: 'process', id: 'process' };
  const sequence: ReadingKey = { kind: 'sequence', id: 'sequence' };
  const created = '2026-11-29T00:00:00Z';
  const requests: ReadingKey[] = [];
  const model = createFlowerReadingDocument('layout', async ({ parent }) => {
    requests.push(parent);
    const keys: ReadingKey[] = !parent.kind ? [turn, { kind: 'item', id: 'Conclusion' }] : parent.kind === 'process' ? [sequence, { kind: 'item', id: 'Progress update' }] : [{ kind: 'item', id: 'Inspect files' }, { kind: 'item', id: 'Read file' }];
    return { thread_id: 'layout', parent, generation: 1, leaf_id: 'leaf', nodes: keys.map(key => ({ key, created_at: created, revision: 1, turn_id: 'turn', run_id: 'run', tool_count: key.kind === 'item' ? 0 : 1000 })),
      turns: { turn: { run_id: 'run', started_at: created, ended_at: created, outcome: 'completed', elapsed_ms: 120000, waiting_ms: 0, work_duration_ms: 120000 } } };
  }, () => notify(value => value + 1));
  const scroll = createFlowerScrollTailController({
    requestAnimationFrame: callback => window.requestAnimationFrame(callback),
    cancelAnimationFrame: handle => window.cancelAnimationFrame(handle),
    reducedMotionPreferred: () => true,
  });
  const dispose = render(() => <FlowerReadingTimeline document={model} revision={revision} scroll={scroll} copy={DEFAULT_FLOWER_SURFACE_COPY.chat}
    renderNode={(_parent, row) => <span>{row().key.id}</span>} />, mount);
  const capture = async (name: string) => {
    await Promise.all(mount.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
    expect(mount.scrollWidth).toBeLessThanOrEqual(mount.clientWidth + 1);
    await page.screenshot({ element: mount, path: `__screenshots__/paged-${width}-${name}.png` });
  };
  try {
    await model.read(readingRoot, 'before');
    const header = mount.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    expect(header.getAttribute('aria-expanded')).toBe('false');
    const initialTop = header.getBoundingClientRect().top;
    await capture('closed');
    await userEvent.click(header);
    await vi.waitFor(() => expect(mount.querySelector('.flower-tool-sequence-toggle')).not.toBeNull());
    const button = mount.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    const turnArrow = header.querySelector<SVGGraphicsElement>('svg path, svg polyline')!;
    const angle = () => { const matrix = turnArrow.getScreenCTM()!; return Math.atan2(matrix.b, matrix.a) * 180 / Math.PI; };
    await vi.waitFor(() => expect(angle()).toBeCloseTo(90, 0));
    const label = button.querySelector('.flower-tool-sequence-label')!.getBoundingClientRect();
    const text = button.querySelector('.flower-tool-sequence-label > span')!.getBoundingClientRect();
    const gap = button.querySelector('.flower-tool-sequence-chevron')!.getBoundingClientRect().left - text.right;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(8);
    expect(button.querySelector('.flower-tool-sequence-icon')!.getBoundingClientRect().left).toBeCloseTo(button.getBoundingClientRect().left, 0);
    for (const icon of button.querySelectorAll('svg')) {
      const rect = icon.getBoundingClientRect();
      expect(Math.abs(rect.top + rect.height / 2 - label.top - label.height / 2)).toBeLessThanOrEqual(1);
    }
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-label')).toContain(DEFAULT_FLOWER_SURFACE_COPY.chat.turnProcess.expandTools);
    expect(requests).toEqual([readingRoot, turn]);
    await capture('turn-open');
    await userEvent.click(button);
    const content = document.getElementById(button.getAttribute('aria-controls')!)!;
    await vi.waitFor(() => expect(content.textContent).toContain('Inspect files'));
    expect(content.getBoundingClientRect().left).toBeGreaterThan(button.getBoundingClientRect().left);
    await capture('tools-open');
    await userEvent.click(button);
    expect(content.getBoundingClientRect().height).toBe(0);
    await userEvent.click(header);
    await vi.waitFor(() => expect(angle()).toBeCloseTo(0, 0));
    expect(header.getBoundingClientRect().top).toBeCloseTo(initialTop, 0);
    expect(requests).toEqual([readingRoot, turn, sequence]);
    await capture('closed-again');
  } finally { dispose(); scroll.dispose(); model.dispose(); mount.remove(); }
});
