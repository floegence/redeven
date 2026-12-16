import { describe, expect, it, vi } from 'vitest';
import { createPluginFlowerMedia } from '../host/pluginFlowerMedia';
import type { PluginFlowerTransport } from '../host/pluginFlowerSurfaceAdapter';
import type { FlowerAttachmentStagingScope, FlowerAttachmentUploadInput } from './contracts/flowerSurfaceContracts';

const scope: FlowerAttachmentStagingScope = { staging_scope_id: 'staging', target_id: 'thread-a', capability: 'secret', expires_at_unix_ms: 1000 };
function fixture(request: (effect: string, op: string, input: unknown) => Promise<unknown>) {
  const bridge = { request: vi.fn(request), open: vi.fn(async () => ({ conversation_id: 'conversation-a' })) } as unknown as PluginFlowerTransport;
  return { bridge, media: createPluginFlowerMedia(bridge, new AbortController().signal) };
}

describe('plugin Flower media authority and delivery', () => {
  it('allocates only an explicitly identified draft and never substitutes a rejected thread', async () => {
    const { bridge, media } = fixture(async (_effect, op, input) => {
      if (op === 'staging.draft' && (input as { key: string }).key === 'request-key') return { ...scope, target_id: 'plugin-draft:binding:key' };
      throw new Error('scope unavailable');
    });
    expect(await media.createAttachmentStagingScope!('request-key', { kind: 'draft' })).toEqual({ ...scope, target_id: 'plugin-draft:binding:key' });
    expect(bridge.open).not.toHaveBeenCalled();
    await expect(media.createAttachmentStagingScope!('thread-other', { kind: 'thread' })).rejects.toThrow('scope unavailable');
    expect(bridge.open).not.toHaveBeenCalled();
  });

  it('resumes the exact upload after an interrupted chunk without resending committed bytes', async () => {
    const content = new Uint8Array((256 << 10) + 15).fill(65);
    let stored = 0, failed = false;
    let begin: Record<string, unknown> = {};
    const writes: number[] = [];
    const { media } = fixture(async (_effect, op, raw) => {
      const input = raw as Record<string, unknown>;
      if (op === 'upload.begin') { begin = input; return { id: 'transport', offset: stored, complete: false }; }
      if (op === 'upload.chunk') {
        const offset = input.offset as number;
        expect(offset).toBe(stored);
        writes.push(offset);
        stored += atob(input.bytes as string).length;
        if (!failed) { failed = true; throw new Error('response lost after append'); }
        return { id: 'transport', offset: stored, complete: false };
      }
      if (op === 'upload.finish') return { attachment_id: 'upl_one', display_name: begin.name, detected_media_type: 'text/plain', size_bytes: stored, content_sha256: begin.sha256, logical_locator: 'attachment://v1/one' };
      throw new Error(op);
    });
    const input: FlowerAttachmentUploadInput = { attempt_id: 'attempt', request_id: 'original', staging_scope: scope, model_id: 'm', capability_revision: 'r', source: 'file', file: new File([content], 'e\u0301.txt', { type: 'text/plain' }), signal: new AbortController().signal, on_progress: vi.fn() };
    await expect(media.uploadAttachment!(input)).rejects.toThrow('response lost');
    const result = await media.uploadAttachment!(input);
    expect(result.name).toBe('é.txt');
    expect(result.size_bytes).toBe(content.length);
    expect(writes).toEqual([0, 256 << 10]);
    expect(begin.request_id).toBe('original');
  });

  it('reads canonical attachment identity through the binding and rejects foreign URLs before dispatch', async () => {
    const { media, bridge } = fixture(async (_effect, op, input) => {
      expect(op).toBe('attachment.read');
      expect(input).toEqual({ thread_id: 'thread-a', input: { attachment_id: 'upl_one', turn_id: 'turn-a', offset: 0 } });
      return { bytes: btoa('private'), next_offset: 7, size: 7, version: 'immutable', media_type: 'text/plain' };
    });
    const signal = new AbortController().signal;
    expect(await (await media.loadMessageAttachment!({ url: '/_redeven_proxy/api/ai/uploads/upl_one?thread_id=thread-a&turn_id=turn-a', signal })).text()).toBe('private');
    await expect(media.loadMessageAttachment!({ url: 'https://other.invalid/_redeven_proxy/api/ai/uploads/upl_one?thread_id=thread-a&turn_id=turn-a', signal })).rejects.toThrow('Invalid Flower attachment');
    expect(bridge.request).toHaveBeenCalledTimes(1);
  });

  it('keeps full exports independent from paged logs and never serves partial HTML', async () => {
    const signal = new AbortController().signal;
    const size = (2 << 20) + 4;
    const {media, bridge} = fixture(async (_effect, _op, raw) => {
      const input = raw as {input?: {offset: number}; offset: number};
      const offset = (input.input ?? input).offset;
      const data = offset === (2 << 20) ? 'tail' : 'a'.repeat(256 << 10);
      return {bytes:btoa(data), next_offset:offset + data.length, size, version:'v1', media_type:'text/plain'};
    });
    await expect(media.loadMessageFile!({path:'/report.html', signal, inline:true})).rejects.toMatchObject({code:'html_preview_deferred'});
    expect(bridge.request).toHaveBeenCalledOnce();
    const html = await media.loadMessageFile!({path:'/report.html', signal});
    expect(html.textPage).toBeUndefined();
    expect(html.size).toBe(size);
    const page = await media.loadTaskFile!('thread', 'file.log', false, signal, {offset:2 << 20});
    expect(page.textPage?.offset).toBe(2 << 20);
    expect(await page.text()).toBe('tail');
    const full = await media.loadTaskFile!('thread', 'file.log', false, signal, {complete:true});
    expect(full.textPage).toBeUndefined();
    expect(full.size).toBe(size);
    expect(await full.slice(-4).text()).toBe('tail');
  });

  it('rejects changed file versions and never presents a partial preview', async () => {
    const { media } = fixture(async (_effect, _op, input) => {
      const offset = (input as { input: { offset: number } }).input.offset;
      return { bytes: btoa('a'), next_offset: offset + 1, size: 2, version: offset === 0 ? 'first' : 'replacement' };
    });
    await expect(media.loadTaskFile!('thread-a', 'file.txt', false, new AbortController().signal)).rejects.toThrow('File changed');
  });
});
