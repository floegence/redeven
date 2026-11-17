import '../index.css';
import './flower-feature.css';
import { page, userEvent } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import type { FlowerAttachmentUploadInput } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { FlowerDraftInsertion } from '../../../../flower_ui/src/FlowerSurface';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { adapter, liveBootstrap, disposeRenderedSurface, renderSurfaceWithDraftCoordinator, thread, waitFor } from './FlowerSurface.navigation.testHarness';

it('inserts MCP text and binary into the captured draft after navigation, through the standard attachment pipeline', async () => {
  await page.viewport(1200, 900);
  const drafts = createFlowerComposerDraftCoordinator();
  const first = thread({ thread_id: 'mcp-first', title: 'First', messages: [] });
  const second = thread({ thread_id: 'mcp-second', title: 'Second', messages: [] });
  const base = adapter(true);
  const launchTurn = vi.fn(base.launchTurn);
  const upload = vi.fn(async (input: FlowerAttachmentUploadInput) => ({ attachment_id: 'upl_mcp', name: input.file.name, mime_type: input.file.type, size_bytes: input.file.size, digest_sha256: 'a'.repeat(64), locator: 'attachment://v1/upl_mcp/mcp-registers.bin', source: input.source, capability_revision: input.capability_revision }));
  let capture!: () => FlowerDraftInsertion;
  const runtime = renderSurfaceWithDraftCoordinator({ ...base, launchTurn, uploadAttachment: upload,
    loadAttachmentCapability: async () => ({ model_id: 'openai/gpt-5.2', revision: 'mcp-binary', enabled: true, supports_long_text: true, max_attachments: 10, max_file_size_bytes: 1000000, max_total_size_bytes: 2000000, routes: { 'application/octet-stream': 'tool_read' } }),
    listThreads: async () => [first, second], loadThread: async id => liveBootstrap(id === first.thread_id ? first : second),
  }, drafts, { focusThreadRequest: { request_id: 'mcp-open', thread_id: first.thread_id }, registerDraftInsertion: value => { capture = value; } });
  runtime.style.cssText = 'width:100%;height:820px';
  await waitFor(() => Boolean(runtime.querySelector('.flower-composer textarea:not(:disabled)')));
  const insert = capture();
  await userEvent.click(runtime.querySelector('[data-thread-id="mcp-second"] button')!);
  await waitFor(() => Boolean(runtime.querySelector('.flower-composer textarea:not(:disabled)')));
  const file = new File([new Uint8Array([0, 255, 17, 0])], 'mcp-registers.bin', { type: 'application/octet-stream' });
  insert({ title: 'MCP: board / registers', content: 'Resource: device://board/registers\nUser-selected context', files: [file] });
  expect(drafts.read(first.thread_id).value.references).toEqual([expect.objectContaining({ kind: 'page_context', content: expect.stringContaining('device://board/registers') })]);
  expect(drafts.read(second.thread_id).value.references).toHaveLength(0);
  expect(drafts.read(second.thread_id).value.attachments).toHaveLength(0);
  expect(launchTurn).not.toHaveBeenCalled();
  expect(() => insert({ title: 'Duplicate', content: 'duplicate' })).toThrow();
  await userEvent.click(runtime.querySelector('[data-thread-id="mcp-first"] button')!);
  await waitFor(() => upload.mock.calls.length === 1);
  expect(new Uint8Array(await upload.mock.calls[0]![0].file.arrayBuffer())).toEqual(new Uint8Array([0, 255, 17, 0]));
  expect(upload.mock.calls[0]![0].staging_scope.target_id).toBe(first.thread_id);
  expect(launchTurn).not.toHaveBeenCalled();
  const stale = capture();
  disposeRenderedSurface(runtime);
  expect(() => stale({ title: 'Late', content: 'late' })).toThrow();
  drafts.dispose();
});
