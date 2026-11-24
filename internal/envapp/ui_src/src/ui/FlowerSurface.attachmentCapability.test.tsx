// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import type { FlowerAttachmentCapability, FlowerAttachmentUploadInput, FlowerSettingsSnapshot } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { adapter, deferred, disposeRenderedSurface, flush, renderSurfaceWithAdapter, renderSurfaceWithDraftCoordinator, settingsSnapshot, waitFor } from './FlowerSurface.navigation.testHarness';

const modelID = 'deepseek/deepseek-flash';
const capability: FlowerAttachmentCapability = {
  model_id: modelID, revision: 'flash-images', enabled: true, supports_long_text: true,
  max_attachments: 10, max_file_size_bytes: 10_000_000, max_total_size_bytes: 25_000_000,
  routes: { 'image/png': 'native_full_content' },
};
const flashSettings = (): FlowerSettingsSnapshot => ({ ...settingsSnapshot(true),
  model_profile: { schema_version: 1, current_model_id: modelID, providers: [{
    id: 'deepseek', name: 'DeepSeek', type: 'deepseek' as const,
    models: [{ model_name: 'deepseek-flash', display_name: 'DeepSeek V4.1 Flash', input_modalities: ['text', 'image'] }],
  }] },
  provider_secrets: [{ provider_id: 'deepseek', provider_api_key_configured: true, web_search_api_key_configured: false }],
});
const uploadImage = async (input: FlowerAttachmentUploadInput) => ({
  attachment_id: 'upl_flash_image', name: input.file.name, mime_type: input.file.type,
  size_bytes: input.file.size, digest_sha256: 'a'.repeat(64), locator: 'attachment://v1/upl_flash_image/image.png',
  source: input.source, capability_revision: input.capability_revision,
});
function pickImage(runtime: HTMLElement, name = 'image.png') {
  const picker = runtime.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['image'], name, { type: 'image/png' })] });
  picker.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Flower attachment capability loading', () => {
  it('retains a picked image while the selected model capability is refreshing', async () => {
    const pending = deferred<FlowerAttachmentCapability>();
    const loadAttachmentCapability = vi.fn(() => pending.promise);
    const uploadAttachment = vi.fn(uploadImage);
    const runtime = renderSurfaceWithAdapter({ ...adapter(true),
      listThreads: vi.fn(async () => []),
      loadSettings: vi.fn(async () => flashSettings()),
      loadAttachmentCapability, uploadAttachment,
    });
    await waitFor(() => loadAttachmentCapability.mock.calls.length > 0);
    pickImage(runtime);
    expect(runtime.querySelector('[data-attachment-status="validation_error"]')).toBeNull();
    expect(uploadAttachment).not.toHaveBeenCalled();
    pending.resolve(capability);
    await waitFor(() => Boolean(runtime.querySelector('[data-attachment-status="staged_ready"]')));
    expect(uploadAttachment).toHaveBeenCalledOnce();
    expect(uploadAttachment.mock.calls[0][0].model_id).toBe(modelID);
  });

  it.each(['failed', 'wrong_model'] as const)('lets users retry retained images after a %s capability read', async (failure) => {
    const pending = deferred<FlowerAttachmentCapability>();
    const loadAttachmentCapability = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(capability);
    const uploadAttachment = vi.fn(uploadImage);
    const runtime = renderSurfaceWithAdapter({ ...adapter(true),
      listThreads: vi.fn(async () => []), loadSettings: vi.fn(async () => flashSettings()),
      loadAttachmentCapability, uploadAttachment,
    });
    await waitFor(() => loadAttachmentCapability.mock.calls.length > 0);
    pickImage(runtime);
    if (failure === 'failed') pending.reject(new Error('Network unavailable'));
    else pending.resolve({ ...capability, model_id: 'different/model' });
    await waitFor(() => Boolean(runtime.querySelector('[data-attachment-status="upload_error"]')));
    expect(runtime.querySelector('.flower-attachment-error')?.textContent).not.toContain('selected model');
    expect(uploadAttachment).not.toHaveBeenCalled();
    runtime.querySelector<HTMLButtonElement>('button[aria-label="Retry upload"]')!.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-attachment-status="staged_ready"]')));
    expect(uploadAttachment).toHaveBeenCalledOnce();
    expect(uploadAttachment.mock.calls[0][0].model_id).toBe(modelID);
  });
});

describe('complete attachment submissions', () => {
  it.each(['click', 'Enter', 'Meta+Enter', 'Control+Enter'])('preserves the whole draft when using %s before both images are ready', async (action) => {
    const staging = deferred<void>();
    const secondUpload = deferred<void>();
    const base = adapter(true);
    const runtime = renderSurfaceWithAdapter({ ...base, listThreads: async () => [], loadSettings: async () => flashSettings(),
      loadAttachmentCapability: async () => capability,
      createAttachmentStagingScope: async target => { await staging.promise; return base.createAttachmentStagingScope!(target); },
      uploadAttachment: async input => {
        if (input.file.name === 'second.png') await secondUpload.promise;
        return { ...await uploadImage(input), attachment_id: `upl_${input.file.name}` };
      },
    });
    await waitFor(() => Boolean(runtime.querySelector('.flower-composer-attachment-button:not(:disabled)')));
    const field = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    const button = runtime.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
    field.value = 'Compare both images';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    const submit = () => action === 'click' ? button.click() : field.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', metaKey: action === 'Meta+Enter', ctrlKey: action === 'Control+Enter', bubbles: true, cancelable: true,
    }));
    const assertBlocked = async () => {
      expect(button.disabled).toBe(true);
      submit();
      await flush();
      expect(base.launchTurn).not.toHaveBeenCalled();
      expect(field.value).toBe('Compare both images');
      expect(runtime.querySelectorAll('.flower-attachment-item')).toHaveLength(2);
    };
    pickImage(runtime, 'first.png'); pickImage(runtime, 'second.png');
    expect(runtime.querySelectorAll('[data-attachment-status="queued"]')).toHaveLength(2);
    expect(runtime.querySelector('[data-attachment-wait-reason="staging"]')?.textContent).toContain('Preparing upload');
    await assertBlocked();
    staging.resolve();
    await waitFor(() => Boolean(runtime.querySelector('[data-attachment-status="staged_ready"]')));
    expect(runtime.querySelectorAll('[data-attachment-status="uploading"]')).toHaveLength(1);
    await assertBlocked();
    secondUpload.resolve();
    await waitFor(() => !button.disabled);
    expect(base.launchTurn).not.toHaveBeenCalled();
    submit();
    await waitFor(() => vi.mocked(base.launchTurn).mock.calls.length === 1);
    expect(base.launchTurn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ prompt: 'Compare both images',
      submission_mode: action.endsWith('+Enter') ? 'queue' : 'steer', attachment_ids: ['upl_first.png', 'upl_second.png'] }));
  });

  it('keeps the remaining surface uploading after a shared view unmounts', async () => {
    const drafts = createFlowerComposerDraftCoordinator();
    const base = adapter(true);
    const mount = async (name: string) => {
      const upload = vi.fn(uploadImage);
      const runtime = renderSurfaceWithDraftCoordinator({ ...base, uploadAttachment: upload,
        loadAttachmentCapability: async model_id => ({ ...capability, model_id }),
      }, drafts, { focusThreadRequest: { request_id: name, thread_id: 'thread-1' } });
      await waitFor(() => runtime.textContent?.includes('Plan deploy') === true && Boolean(runtime.querySelector('.flower-composer-attachment-button:not(:disabled)')));
      return { runtime, upload };
    };
    const remaining = await mount('remaining');
    const secondary = await mount('secondary');
    disposeRenderedSurface(secondary.runtime);
    pickImage(remaining.runtime);
    await waitFor(() => Boolean(remaining.runtime.querySelector('[data-attachment-status="staged_ready"]')));
    expect(remaining.upload).toHaveBeenCalledOnce();
    expect(secondary.upload).not.toHaveBeenCalled();
    expect(base.launchTurn).not.toHaveBeenCalled();
  });
});
