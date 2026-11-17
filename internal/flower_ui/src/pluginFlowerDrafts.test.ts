import { expect, it, vi } from 'vitest';
import { createPluginFlowerDrafts } from '../../plugin_flower_ui/drafts';
import type { PluginFlowerTransport } from '../host/pluginFlowerSurfaceAdapter';

it('restores text and references through a fresh view and flushes accepted writes before close', async () => {
  const records = new Map<string, { scope_id: string; revision: number; value: unknown }>();
  const errors = vi.fn();
  let unblock: (() => void) | undefined;
  const transport = { request: async (_effect: string, operation: string, input: Record<string, unknown>) => {
    if (operation === 'drafts.list') return [...records.values()];
    if (operation === 'draft.files.prune') return {};
    if (operation === 'draft.save') {
      await new Promise<void>(resolve => { unblock = resolve; });
      const next = { scope_id: String(input.scope_id), revision: Number(input.revision) + 1, value: structuredClone(input.value) };
      records.set(next.scope_id, next); return next;
    }
    throw new Error(operation);
  } } as unknown as PluginFlowerTransport;
  const first = await createPluginFlowerDrafts(transport, new AbortController().signal, errors);
  first.coordinator.open('thread-one').mutate(value => ({ ...value, text: 'Keep this draft', references: [{ kind: 'page_context', local_id: 'mcp', label: 'MCP', title: 'Selected prompt', content: 'External context' }] }));
  let closed = false;
  const closing = first.flush().then(result => { closed = result; });
  await Promise.resolve(); expect(closed).toBe(false);
  unblock!(); await closing; expect(closed).toBe(true);
  first.coordinator.dispose();
  const next = await createPluginFlowerDrafts(transport, new AbortController().signal, errors);
  expect(next.coordinator.read('thread-one').value).toMatchObject({ text: 'Keep this draft', references: [{ content: 'External context' }] });
  expect(next.coordinator.read('thread-other').value.text).toBe('');
  expect(errors).not.toHaveBeenCalled();
  next.coordinator.dispose();
});

it('keeps unsaved intent and prevents close after a concurrent draft conflict', async () => {
  const errors = vi.fn();
  const transport = { request: vi.fn(async (_effect: string, operation: string) => {
    if (operation === 'drafts.list') return [];
    throw new Error('Draft revision conflict');
  }) } as unknown as PluginFlowerTransport;
  const drafts = await createPluginFlowerDrafts(transport, new AbortController().signal, errors);
  drafts.coordinator.open('thread-one').mutate(value => ({ ...value, text: 'Unsaved intent' }));
  expect(await drafts.flush()).toBe(false);
  expect(drafts.coordinator.read('thread-one').value.text).toBe('Unsaved intent');
  expect(errors).toHaveBeenCalledTimes(1);
  drafts.coordinator.dispose();
});
