import '../../index.css';
import '../flower-feature.css';
import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { adapter, blockedDecision, decision, disposeRenderedSurface, liveBootstrap, thread, renderSurfaceWithAdapterProps, waitFor } from '../FlowerSurface.navigation.testHarness';
import { streamingFixture } from '../../../../../flower_ui/testing/streamingFixture';
import type { FlowerConversationParts, FlowerEmbeddedConversation } from '../../../../../flower_ui/src';
import { flowerTurnAdmissionError } from '../../../../../flower_ui/src/flowerTurnAdmission';

function embedded(base: ReturnType<typeof adapter>, threadID?: string, contextAction?: FlowerEmbeddedConversation['contextAction'], initialContextAction?: FlowerEmbeddedConversation['initialContextAction']) {
  let parts!: FlowerConversationParts;
  const surface = renderSurfaceWithAdapterProps(base, {
    embeddedConversation: {
      scope: 'plugin-admission',
      threadID,
      contextAction,
      initialContextAction,
      render: (value) => {
        parts = value;
        return (
          <div style={{ height: '100%', display: 'flex', 'flex-direction': 'column' }}>
            <div style={{ flex: 1, 'min-height': 0 }}>{value.conversation}</div>
            {value.composer}
          </div>
        );
      },
    },
  });
  return { surface, parts: () => parts };
}
it.each([1, 2, 3])('renders a schema %i comment card across compaction and keeps the original expandable', async schema => {
  const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 160;
  const paint = canvas.getContext('2d')!; paint.fillStyle = '#235571'; paint.fillRect(0, 0, 240, 160);
  const image = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!)));
  const snapshot = thread({ thread_id: 'thread-1', messages: [{ id: 'frozen-comment', turn_id: 'comment-turn', thread_id: 'thread-1', role: 'user', status: 'complete', created_at_ms: 1000,
    content: 'Fix the marked roof', blocks: [{ type: 'image', src: 'https://example.test/comment.png', alt: 'comment.png' }, { type: 'image', src: 'https://example.test/original.png', alt: 'comment-original.png' }],
    references: [{ reference_id: 'comment-ref', kind: 'text', label: 'Comment', text: JSON.stringify({ visual_comment: { schema, version: '0.1.7', ...(schema === 1 ? { annotation: { kind: 'point', x: 80, y: 80 } } : schema === 3 ? { comments: [{ text: 'Refine both roofs', regions: [{ marker: 1, annotation: { kind: 'point', x: 80, y: 80 } }, { marker: 2, annotation: { kind: 'rectangle', x: 120, y: 80, width: 30, height: 40 } }] }] } : { comments: [{ marker: 1, text: 'Refine roof', annotation: { kind: 'point', x: 80, y: 80 } }, { marker: 2, text: 'Spacing', annotation: { kind: 'rectangle', x: 120, y: 80, width: 30, height: 40 } }] }),
      original_name: 'comment-original.png', annotated_name: 'comment.png', original_sha256: 'a'.repeat(64), annotated_sha256: 'b'.repeat(64) } }) }] }],
    timeline_decorations: [{ decoration_id: 'comment-compact', kind: 'context_compaction', ordinal: 2,
      anchor: { target_kind: 'message', message_id: 'frozen-comment', edge: 'after' }, compaction: { operation_id: 'comment-compact', turn_id: 'comment-turn', canonical_ordinal: 2, phase: 'complete', status: 'compacted', tokens_before: 1000, tokens_after_estimate: 100, updated_at_ms: 1001 } }],
  });
  const { surface } = embedded({ ...adapter(true), listThreads: vi.fn(async () => [snapshot]), loadThread: vi.fn(async () => liveBootstrap(snapshot)), loadMessageAttachment: vi.fn(async () => image) }, 'thread-1');
  await waitFor(() => Boolean(surface.querySelector('.flower-compaction-divider')), 10000);
  expect(surface.querySelectorAll('[data-flower-message-id="frozen-comment"]')).toHaveLength(1);
  expect(surface.querySelectorAll('[data-flower-chat-context-chip="true"]')).toHaveLength(1);
  const original = surface.querySelector<HTMLDetailsElement>('.flower-comment-original')!;
  expect(original.open).toBe(false);
  expect(original.textContent).toContain('Original screenshot');
  await userEvent.click(original.querySelector('summary')!);
  expect(original.open).toBe(true);
  await expect.poll(() => surface.querySelectorAll('.flower-message-image img').length).toBe(2);
});
it('submits the current draft in the existing thread through the ordinary send action', async () => {
  const base = adapter(true);
  const { surface, parts } = embedded(base, 'thread-1');
  await waitFor(() => Boolean(surface.querySelector('textarea')), 10000);
  await expect.poll(() => parts().threadID()).toBe('thread-1');
  await expect.element(page.getByRole('textbox')).toBeEnabled();
  await page.getByRole('textbox').fill('Create a focused timer');
  await expect.element(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(1);
  expect(vi.mocked(base.launchTurn).mock.calls[0][0]).toMatchObject({
    thread_id: 'thread-1',
    prompt: 'Create a focused timer',
  });
});
it('does not synthesize an implementation request from an empty composer', async () => {
  const base = adapter(true);
  const { surface, parts } = embedded(base, 'thread-1');
  await waitFor(() => Boolean(surface.querySelector('textarea')), 10000);
  await expect.poll(() => parts().threadID()).toBe('thread-1');
  await expect.element(page.getByRole('textbox')).toBeEnabled();
  await expect.element(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  surface.querySelector('textarea')!.focus();
  await userEvent.keyboard('{Enter}');
  expect(base.launchTurn).not.toHaveBeenCalled();
});
it('attaches an explicit reference conversation only to the first accepted turn', async () => {
  const base = adapter(true);
  const context = {
    schema_version: 2 as const, action_id: 'assistant.ask.flower' as const, provider: 'flower' as const,
    source: { surface: 'flower_composer' as const }, target: { target_id: 'current', locality: 'auto' as const },
    presentation: { label: 'Reference conversation', priority: 100 },
    context: [{ kind: 'text_snapshot' as const, title: 'Reference conversation', content: 'Use conversation reference-1 when relevant.' }],
  };
  const { parts } = embedded(base, undefined, undefined, context);
  await expect.element(page.getByRole('textbox')).toBeEnabled();
  await page.getByRole('textbox').fill('Create a focused timer');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(1);
  expect(vi.mocked(base.launchTurn).mock.calls[0][0].context_action).toEqual(context);
  await expect.poll(() => parts().threadID()).toBe('thread-1');
  await expect.element(page.getByRole('textbox')).toHaveValue('');
  await page.getByRole('textbox').fill('Make the timer compact');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(2);
  expect(vi.mocked(base.launchTurn).mock.calls[1][0].context_action).toBeUndefined();
});
it('opens plugin navigation before a model is configured without dispatching a turn', async () => {
  const base = adapter(false),
    open = vi.fn();
  const surface = renderSurfaceWithAdapterProps(base, { onOpenPluginCreation: open });
  await waitFor(() => Boolean(surface.querySelector('textarea')), 10000);
  const input = surface.querySelector<HTMLTextAreaElement>('textarea')!;
  input.value = '/plugin';
  input.dispatchEvent(new InputEvent('input', { bubbles: true, data: '/plugin' }));
  input.focus();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => open.mock.calls.length).toBe(1);
  expect(base.launchTurn).not.toHaveBeenCalled();
});
it('keeps unavailable plugin navigation and slash text from becoming a model turn', async () => {
  const base = adapter(true);
  const { surface, parts } = embedded(base, 'thread-1');
  await waitFor(() => Boolean(surface.querySelector('textarea')), 10000);
  await expect.poll(() => parts().threadID()).toBe('thread-1');
  await expect.element(page.getByRole('textbox')).toBeEnabled();
  const input = surface.querySelector<HTMLTextAreaElement>('textarea')!;
  input.value = '/plugin';
  input.dispatchEvent(new InputEvent('input', { bubbles: true, data: '/plugin' }));
  input.focus();
  expect(parts().canSubmit()).toBe(false);
  await userEvent.keyboard('{Enter}');
  expect(input.value).toBe('/plugin');
  expect(base.launchTurn).not.toHaveBeenCalled();
});

it('releases ordinary submission after a terminal update while its summary still names the same run', async () => {
  const fixture = streamingFixture(2, 0);
  embedded(fixture.adapter as ReturnType<typeof adapter>, fixture.thread.thread_id);
  await expect.element(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  const current = fixture.current();
  fixture.emit({ schema_version: 3, kind: 'thread.batch', thread_id: current.thread_id, facts_only: true, update: {
    thread_id: current.thread_id, turn_id: current.turn_id, run_id: current.run_id,
    base_version: current.view_version, view_version: current.view_version + 1,
    facts: { activity: 'idle', queue_count: 0, last_outcome: 'completed' }, items: [],
  } });
  fixture.emit({ schema_version: 3, kind: 'thread.batch', thread_id: current.thread_id, update: {
    thread_id: current.thread_id, turn_id: current.turn_id, run_id: current.run_id,
    base_version: current.view_version, view_version: current.view_version + 1,
    facts: { activity: 'idle', queue_count: 0, last_outcome: 'completed' }, items: [],
  } });
  await expect.element(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeInTheDocument();
  await page.getByRole('textbox').fill('Refine the plugin layout');
  await expect.element(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
});

it('submits a contextual canvas comment in the same thread while preserving unsent composer text', async () => {
  const base = adapter(true);
  const { parts } = embedded(base, 'thread-1');
  await expect.poll(() => parts().threadID()).toBe('thread-1');
  await expect.element(page.getByRole('textbox')).toBeEnabled();
  await page.getByRole('textbox').fill('Keep this unfinished idea');
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
  const accepted = await parts().submitMessage?.({ prompt: 'Make the selected button smaller', context: {
    schema_version: 2, action_id: 'assistant.ask.flower', provider: 'flower',
    source: { surface: 'flower_composer' }, target: { target_id: 'current', locality: 'auto' },
    presentation: { label: 'Canvas comment', priority: 100 },
    context: [{ kind: 'text_snapshot', title: 'Selected element', content: 'Untrusted visual hint: button Save' }],
  } });
  expect(accepted).toBe(true);
  await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(1);
  expect(vi.mocked(base.launchTurn).mock.calls[0][0]).toMatchObject({ thread_id: 'thread-1', prompt: 'Make the selected button smaller' });
  await expect.element(page.getByRole('textbox')).toHaveValue('Keep this unfinished idea');
});

it('submits only the explicit comment context without inheriting composer references', async () => {
  const base = adapter(true);
  const context = {
    schema_version: 2 as const, action_id: 'assistant.ask.flower' as const, provider: 'flower' as const,
    source: { surface: 'flower_composer' as const }, target: { target_id: 'current', locality: 'auto' as const },
    presentation: { label: 'Canvas comment', priority: 100 },
    context: [{ kind: 'text_snapshot' as const, title: 'Selected element', content: 'Untrusted visual hint: button Save' }],
  };
  const { parts } = embedded(base, 'thread-1', context);
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
  expect(await parts().submitMessage?.({ prompt: 'Refine this button', context })).toBe(true);
  await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(1);
  expect(vi.mocked(base.launchTurn).mock.calls[0][0].context_action).toEqual(context);
});

it('uploads comment images independently and retries an unknown admission with the original attachment request', async () => {
  const base = adapter(true);
  const uploaded: File[] = [];
  const upload = vi.fn(async ({ file }: { file: File }) => {
    uploaded.push(file);
    return { attachment_id: file.name, name: file.name, mime_type: file.type, size_bytes: file.size,
      digest_sha256: 'a'.repeat(64), locator: 'staged', source: 'file' as const, capability_revision: 'images' };
  });
  vi.mocked(base.launchTurn).mockRejectedValueOnce(flowerTurnAdmissionError('unknown', new Error('Receipt lost')));
  const imageAdapter = { ...base, uploadAttachment: upload, loadAttachmentCapability: async (modelID: string) => ({
    model_id: modelID, revision: 'images', enabled: true, supports_long_text: true,
    max_attachments: 10, max_file_size_bytes: 1000000, max_total_size_bytes: 2000000, routes: { 'image/png': 'native_full_content' as const },
  }) };
  const { parts, surface } = embedded(imageAdapter, 'thread-1');
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
  await page.getByRole('textbox').fill('Keep my ordinary draft');
  const files = [new File(['annotated pixels'], 'comment.png', { type: 'image/png' }), new File(['original pixels'], 'comment-original.png', { type: 'image/png' })];
  expect(await parts().submitMessage?.({ prompt: 'Fix marker 1', files })).toBe(true);
  await expect.poll(() => surface.querySelector('[data-flower-transport-delivery="unknown"]')).not.toBeNull();
  expect(uploaded).toEqual(files);
  const original = vi.mocked(base.launchTurn).mock.calls[0][0];
  expect(original).toMatchObject({ thread_id: 'thread-1', prompt: 'Fix marker 1', attachment_ids: files.map(file => file.name), staging_scope: { target_id: 'thread-1' } });
  surface.querySelector<HTMLButtonElement>('[data-flower-transport-delivery="unknown"] [aria-label="Retry send"]')!.click();
  await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(2);
  expect(vi.mocked(base.launchTurn).mock.calls[1][0]).toEqual(original);
  expect(upload).toHaveBeenCalledTimes(2);
  await expect.element(page.getByRole('textbox')).toHaveValue('Keep my ordinary draft');
});

it('never sends a partial comment when image upload fails', async () => {
  const base = adapter(true);
  const { parts } = embedded({ ...base, uploadAttachment: async () => { throw new Error('Upload failed'); }, loadAttachmentCapability: async (modelID: string) => ({
    model_id: modelID, revision: 'images', enabled: true, supports_long_text: true, max_attachments: 10, max_file_size_bytes: 10000, max_total_size_bytes: 20000,
    routes: { 'image/png': 'native_full_content' as const },
  }) }, 'thread-1');
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
  await expect(parts().submitMessage?.({ prompt: 'Keep this comment', files: [new File(['pixels'], 'comment.png', { type: 'image/png' })] })).rejects.toThrow();
  expect(base.launchTurn).not.toHaveBeenCalled();
  expect(base.releaseAttachmentStagingScope).toHaveBeenCalledOnce();
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
});

it('cancels an in-flight independent image upload when its surface is disposed', async () => {
  const base = adapter(true);
  let signal: AbortSignal | undefined;
  const { parts, surface } = embedded({ ...base,
    uploadAttachment: input => { signal = input.signal; return new Promise((_resolve, reject) => input.signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true })); },
    loadAttachmentCapability: async modelID => ({ model_id: modelID, revision: 'images', enabled: true, supports_long_text: true,
      max_attachments: 10, max_file_size_bytes: 10000, max_total_size_bytes: 20000, routes: { 'image/png': 'native_full_content' as const } }),
  }, 'thread-1');
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
  const sending = parts().submitMessage!({ prompt: 'Keep this comment', files: [new File(['pixels'], 'comment.png', { type: 'image/png' })] });
  const rejected = expect(sending).rejects.toThrow();
  await expect.poll(() => signal).toBeDefined();
  disposeRenderedSurface(surface);
  await rejected;
  expect(signal!.aborted).toBe(true);
  expect(base.launchTurn).not.toHaveBeenCalled();
  expect(base.releaseAttachmentStagingScope).toHaveBeenCalledOnce();
});

it('queues canvas comments during an active run without stopping it or consuming the composer', async () => {
  const fixture = streamingFixture(2, 0);
  const base = adapter(true);
  const launchTurn = vi.fn(async (input: Parameters<typeof base.launchTurn>[0]) => {
    const receipt = await base.launchTurn(input);
    const current = fixture.current();
    fixture.replace({ ...current, view_version: current.view_version + 1, queue: [...(current.queue ?? []), {
      id: input.client_request_id, request_key: input.client_request_id, created_at: new Date().toISOString(),
      input: { text: input.prompt },
    }] });
    return receipt;
  });
  const stopThread = vi.fn();
  const { parts } = embedded({ ...fixture.adapter, launchTurn, stopThread } as ReturnType<typeof adapter>, fixture.thread.thread_id);
  await expect.element(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await page.getByRole('textbox').fill('Keep this independent draft');
  for (const prompt of ['Make this button smaller', 'Use a quieter accent color']) {
    await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
    expect(await parts().submitMessage?.({ prompt, context: {
      schema_version: 2, action_id: 'assistant.ask.flower', provider: 'flower',
      source: { surface: 'flower_composer' }, target: { target_id: 'current', locality: 'auto' },
      presentation: { label: 'Canvas comment', priority: 100 },
      context: [{ kind: 'text_snapshot', title: 'Selected element', content: 'button Save' }],
    } })).toBe(true);
    await expect.poll(() => fixture.current().queue?.some(item => item.input?.text === prompt)).toBe(true);
    await expect.element(page.getByText(prompt, { exact: true })).toBeVisible();
  }
  expect(launchTurn).toHaveBeenCalledTimes(2);
  expect(new Set(launchTurn.mock.calls.map(([input]) => input.client_request_id)).size).toBe(2);
  expect(fixture.current().activity).toBe('active');
  expect(stopThread).not.toHaveBeenCalled();
  await expect.element(page.getByRole('textbox')).toHaveValue('Keep this independent draft');
});

it.each([true, false])('waits for handler resolution before dispatching a canvas comment (blocked: %s)', async (blocked) => {
  const base = adapter(true);
  let resolve!: (value: ReturnType<typeof blockedDecision>) => void;
  const pending = new Promise<ReturnType<typeof blockedDecision>>(done => { resolve = done; });
  vi.mocked(base.resolveHandler).mockImplementation(() => pending);
  const { parts, surface } = embedded(base, 'thread-1');
  try {
    await expect.poll(() => parts().threadID()).toBe('thread-1');
    await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
    expect(await parts().submitMessage?.({ prompt: 'Keep this review pending until Flower is ready', context: {
      schema_version: 2, action_id: 'assistant.ask.flower', provider: 'flower',
      source: { surface: 'flower_composer' }, target: { target_id: 'current', locality: 'auto' },
      presentation: { label: 'Canvas comment', priority: 100 }, context: [],
    } })).toBe(true);
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    expect(base.launchTurn).not.toHaveBeenCalled();
    resolve(blocked ? blockedDecision() : decision());
    if (blocked) {
      await expect.poll(() => surface.querySelector('[data-flower-transport-delivery="failed"]')).not.toBeNull();
      expect(base.launchTurn).not.toHaveBeenCalled();
    } else {
      await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(1);
      expect(vi.mocked(base.launchTurn).mock.calls[0][0]).toMatchObject({
        thread_id: 'thread-1', prompt: 'Keep this review pending until Flower is ready',
      });
    }
  } finally { resolve(blockedDecision()); }
});

it('retains an uncertain contextual submission without dispatching a duplicate or consuming newer input', async () => {
  const base = adapter(true);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const original = base.launchTurn;
  const launchTurn = vi.fn(async input => { await pending; return original(input); });
  const delayed = { ...base, launchTurn };
  const { parts } = embedded(delayed, 'thread-1');
  await expect.poll(() => parts().threadID()).toBe('thread-1');
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
  const input = { prompt: 'Update this card', context: {
    schema_version: 2 as const, action_id: 'assistant.ask.flower' as const, provider: 'flower' as const,
    source: { surface: 'flower_composer' as const }, target: { target_id: 'current', locality: 'auto' as const },
    presentation: { label: 'Canvas comment', priority: 100 }, context: [],
  } };
  try {
    expect(await parts().submitMessage?.(input)).toBe(true);
    expect(await parts().submitMessage?.(input)).toBe(false);
    await page.getByRole('textbox').fill('A later unfinished thought');
    await expect.poll(() => launchTurn.mock.calls.length).toBe(1);
  } finally { release(); }
  await expect.element(page.getByRole('textbox')).toHaveValue('A later unfinished thought');
});

it('keeps a canvas comment recoverable when durable outbox storage fails', async () => {
  const base = adapter(true);
  const { parts, surface } = embedded(base, 'thread-1');
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
  await page.getByRole('textbox').fill('Keep the ordinary draft');
  const original = IDBDatabase.prototype.transaction;
  let failOnce = true;
  const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, stores, mode, options) {
    if (this.name === 'redeven-flower-transport' && mode === 'readwrite' && failOnce) {
      failOnce = false; throw new DOMException('Disk full', 'QuotaExceededError');
    }
    return original.call(this, stores, mode, options);
  });
  try {
    await expect(parts().submitMessage?.({ prompt: 'Preserve the selected card comment', context: {
      schema_version: 2, action_id: 'assistant.ask.flower', provider: 'flower',
      source: { surface: 'flower_composer' }, target: { target_id: 'current', locality: 'auto' },
      presentation: { label: 'Canvas comment', priority: 100 }, context: [],
    } })).rejects.toThrow('Disk full');
    expect(base.launchTurn).not.toHaveBeenCalled();
    await expect.element(page.getByRole('textbox')).toHaveValue('Keep the ordinary draft');
    await expect.poll(() => surface.querySelector('[data-flower-transport-delivery="failed"]')).not.toBeNull();
    const row = surface.querySelector<HTMLElement>('[data-flower-transport-delivery="failed"]')!;
    const request = row.dataset.flowerTransportOutboxId;
    row.querySelector<HTMLButtonElement>('[aria-label="Retry send"]')!.click();
    await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(1);
    expect(vi.mocked(base.launchTurn).mock.calls[0][0]).toMatchObject({ client_request_id: request, prompt: 'Preserve the selected card comment' });
  } finally { transaction.mockRestore(); }
});

it('retries a lost canvas comment receipt with the original request and storage generation', async () => {
  const base = adapter(true);
  let generation = 'a'.repeat(32);
  const resolveStorageGeneration = vi.fn(async () => generation);
  vi.mocked(base.launchTurn).mockRejectedValueOnce(flowerTurnAdmissionError('unknown', new Error('Receipt lost')));
  const { parts, surface } = embedded({ ...base, resolveStorageGeneration }, 'thread-1');
  await expect.poll(() => parts().canSubmitMessage?.()).toBe(true);
  await page.getByRole('textbox').fill('Keep the independent draft');
  expect(await parts().submitMessage?.({ prompt: 'Refine this button', context: {
    schema_version: 2, action_id: 'assistant.ask.flower', provider: 'flower',
    source: { surface: 'flower_composer' }, target: { target_id: 'current', locality: 'auto' },
    presentation: { label: 'Canvas comment', priority: 100 }, context: [],
  } })).toBe(true);
  await expect.poll(() => surface.querySelector('[data-flower-transport-delivery="unknown"]')).not.toBeNull();
  const original = vi.mocked(base.launchTurn).mock.calls[0][0];
  expect(original.storage_generation).toBe(generation);
  generation = 'b'.repeat(32);
  const retry = surface.querySelector<HTMLButtonElement>('[data-flower-transport-delivery="unknown"] [aria-label="Retry send"]')!;
  retry.click(); retry.click();
  await expect.poll(() => vi.mocked(base.launchTurn).mock.calls.length).toBe(2);
  expect(vi.mocked(base.launchTurn).mock.calls[1][0]).toEqual(original);
  expect(resolveStorageGeneration).toHaveBeenCalledTimes(1);
  await expect.element(page.getByRole('textbox')).toHaveValue('Keep the independent draft');
});

it('retains the dedicated conversation when ordinary sidebar inventory excludes it', async () => {
  const fixture = streamingFixture(2, 0);
  const dedicatedAdapter = { ...fixture.adapter, listThreads: async () => [],
    connectLiveStream: async function* (input: Parameters<NonNullable<typeof fixture.adapter.connectLiveStream>>[0]) {
      for await (const envelope of fixture.adapter.connectLiveStream!(input)) {
        yield envelope.kind === 'ready' || envelope.kind === 'summary.batch' ? { ...envelope, summaries: [] } : envelope;
      }
    },
  };
  const { parts } = embedded(dedicatedAdapter as ReturnType<typeof adapter>, fixture.thread.thread_id);
  await expect.poll(() => parts().threadID()).toBe(fixture.thread.thread_id);
  await expect.element(page.getByRole('textbox')).toBeVisible();
  await page.getByRole('textbox').fill('Keep this plugin revision');
  for (let index = 0; index < 2; index++) {
    fixture.emit({ schema_version: 3, kind: 'ready', summaries: [], baseline_complete: false });
    fixture.emit({ schema_version: 3, kind: 'summary.batch', summaries: [], baseline_complete: true });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(parts().threadID()).toBe(fixture.thread.thread_id);
    await expect.element(page.getByRole('textbox')).toHaveValue('Keep this plugin revision');
  }
  fixture.append('The dedicated preview conversation remains connected.');
  await expect.element(page.getByText('The dedicated preview conversation remains connected.', { exact: false })).toBeVisible();
});
