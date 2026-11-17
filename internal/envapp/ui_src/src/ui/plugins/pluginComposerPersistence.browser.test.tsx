import { expect, it } from 'vitest';
import {
  createFlowerComposerDraftCoordinator,
  type FlowerComposerRestartDraft,
} from '../../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { loadPluginComposer, savePluginComposer, removePluginComposer, loadPluginComment, savePluginComment, capturePluginDraftsForRestart, restorePluginDraftsAfterRestart } from './pluginComposerPersistence';
import { captureSessionRestartState, restoreSessionRestartState } from '../services/sessionRestart';
import { screenshotSHA256, type PluginCommentSnapshot } from './pluginCommentSnapshot';

it('preserves the original screenshot bytes, version and exact rectangle through IndexedDB and Desktop restart', async () => {
  const id = crypto.randomUUID();
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
  canvas.getContext('2d')!.fillRect(0, 0, 640, 360);
  const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)));
  const original = new File([blob], 'original.png', { type: 'image/png', lastModified: 123 });
  const comment: PluginCommentSnapshot = { schema: 3, comments: [{ id: 'roof', text: 'Keep the selected roof', regions: [{ annotation: { kind: 'rectangle', x: 123.25, y: 45.5, width: 67.5, height: 89.25 } }, { annotation: { kind: 'point', x: 250, y: 50 } }] }, { id: 'sky', text: 'Keep the sky', regions: [{ annotation: { kind: 'point', x: 500, y: 20 } }] }], capture: {
    original, sha256: await screenshotSHA256(original), width: 640, height: 360, artifactID: 'village-build-7', generation: 4,
    version: '0.1.7', capturedAt: '2026-11-11T00:00:00.000Z', source: 'capture',
  } };
  const coordinator = createFlowerComposerDraftCoordinator();
  try {
    await savePluginComment(id, comment);
    const state = await captureSessionRestartState(coordinator, { viewMode: 'activity', activityID: 'files', pluginDraftID: id });
    await removePluginComposer(id);
    await restoreSessionRestartState(coordinator, state);
    const restored = (await loadPluginComment(id))!;
    expect(restored).toMatchObject({ schema: 3, comments: comment.comments, capture: { ...comment.capture, original: expect.any(File) } });
    expect(await screenshotSHA256(restored.capture!.original)).toBe(comment.capture!.sha256);
    expect(restored.capture!.original.lastModified).toBe(123);
    await expect(restoreSessionRestartState(coordinator, { ...state, files: [] })).rejects.toThrow('missing a comment screenshot');
    await expect(restoreSessionRestartState(coordinator, { ...state, files: state.files.map(file => ({ ...file, bytes: new Uint8Array([0, 1, 2]) })) })).rejects.toThrow('contents changed');
    await expect(restorePluginDraftsAfterRestart([{ id, comment: { ...comment, capture: { ...comment.capture!, width: 641 } } }])).rejects.toThrow('dimensions changed');
    expect((await loadPluginComment(id))!.capture!.sha256).toBe(comment.capture!.sha256);
  } finally { await removePluginComposer(id); coordinator.dispose(); }
});
it('retains text and attachment bytes across a fresh coordinator without old admission authority', async () => {
  const id = crypto.randomUUID();
  const file = new File(['private attachment'], 'notes.txt', { type: 'text/plain' });
  const value: FlowerComposerRestartDraft = {
    scope_id: 'old-draft',
    value: { text: 'Continue this plugin', mode: 'ordinary', attachments: [], references: [] },
    files: [{ local_id: 'file-1', file }],
  };
  await savePluginComposer(id, value);
  const saved = await loadPluginComposer(id);
  expect(saved?.value.text).toBe(value.value.text);
  expect(await saved?.files[0].file.text()).toBe('private attachment');
  const coordinator = createFlowerComposerDraftCoordinator();
  coordinator.restoreDraft({ ...saved!, scope_id: 'new-session-thread' });
  expect(coordinator.read('new-session-thread').value.text).toBe(value.value.text);
  expect(coordinator.read('new-session-thread').value.client_request_id).toBeUndefined();
  await removePluginComposer(id);
  expect(await loadPluginComposer(id)).toBeUndefined();
  coordinator.dispose();
});
it('rehydrates the origin cache from the bounded Desktop handoff before a later page reload', async () => {
  const id = crypto.randomUUID(), commentOnly = crypto.randomUUID();
  const original = createFlowerComposerDraftCoordinator();
  const restored = createFlowerComposerDraftCoordinator();
  const value: FlowerComposerRestartDraft = {
    scope_id: 'ephemeral-creation-scope', value: { text: 'Keep this unopened draft', mode: 'ordinary', attachments: [], references: [] },
    files: [{ local_id: 'file-1', file: new File(['reference bytes'], 'reference.txt', { type: 'text/plain' }) }],
  };
  try {
    await savePluginComposer(id, value);
    await savePluginComment(id, 'Keep this canvas comment');
    await savePluginComment(commentOnly, 'Independent comment');
    const snapshot = await captureSessionRestartState(original, { viewMode: 'activity', activityID: 'files' });
    await removePluginComposer(id); await removePluginComposer(commentOnly);
    expect(await loadPluginComposer(id)).toBeUndefined();
    await restoreSessionRestartState(restored, snapshot);
    expect((await loadPluginComposer(id))?.value.text).toBe(value.value.text);
    expect(await (await loadPluginComposer(id))?.files[0]?.file.text()).toBe('reference bytes');
    expect((await loadPluginComment(id))?.comments[0].text).toBe('Keep this canvas comment');
    expect((await loadPluginComment(commentOnly))?.comments[0].text).toBe('Independent comment');
    const cache = await capturePluginDraftsForRestart();
    await restorePluginDraftsAfterRestart(cache);
    expect((await capturePluginDraftsForRestart()).filter(entry => entry.id === id || entry.id === commentOnly)).toHaveLength(2);
  } finally { await removePluginComposer(id); await removePluginComposer(commentOnly); original.dispose(); restored.dispose(); }
});
it('removes only the deleted project composer and comment together', async () => {
  const id = crypto.randomUUID(), sibling = crypto.randomUUID();
  const value: FlowerComposerRestartDraft = {
    scope_id: 'draft', value: { text: 'Unsent idea', mode: 'ordinary', attachments: [], references: [] }, files: [],
  };
  try {
    await savePluginComposer(id, value);
    await savePluginComment(id, 'Selected element review');
    await savePluginComposer(sibling, value);
    await savePluginComment(sibling, 'Another project review');
    await removePluginComposer(id);
    expect(await loadPluginComposer(id)).toBeUndefined();
    expect(await loadPluginComment(id)).toBeUndefined();
    expect((await loadPluginComposer(sibling))?.value.text).toBe('Unsent idea');
    expect((await loadPluginComment(sibling))?.comments[0].text).toBe('Another project review');
  } finally { await removePluginComposer(id); await removePluginComposer(sibling); }
});
