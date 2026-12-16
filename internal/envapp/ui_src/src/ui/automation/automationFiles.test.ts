// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createDownloadManager } from '../downloads/createDownloadManager';
import type { Run } from './api';
import { automationFileNavigation, automationRelativePath, downloadAutomationFile } from './automationFiles';
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('./api', () => ({ request }));

it('retains run identity and relative path across failed downloads and retries', async () => {
  request.mockReset().mockRejectedValueOnce(new Error('Disconnected')).mockResolvedValue({ bytes: btoa('report'), size: 6, next_offset: 6, version: '1' });
  const destination = { label: 'report.txt', canReveal: false, canOpen: false };
  const write = vi.fn(async (_bytes: Uint8Array) => {});
  const manager = createDownloadManager({ sink: { kind: 'web_file_system', prepare: async () => ({ destination, write, complete: async () => destination, abort: async () => {} }) } });
  const target = { runID: 'original', path: 'outputs/report.txt', projectID: 'first-project' };
  const id = downloadAutomationFile(manager, target);
  await vi.waitFor(() => expect(manager.getTask(id)?.status).toBe('failed'));
  target.runID = 'other';
  target.projectID = 'other-project';
  const retried = manager.retry(id)!;
  await vi.waitFor(() => expect(manager.getTask(retried)?.status).toBe('completed'));
  expect(manager.getTask(retried)?.command.source).toMatchObject({ kind: 'automation_file', runID: 'original', path: 'outputs/report.txt' });
  expect(request.mock.calls.map(call => call.slice(0, 2))).toEqual([
    ['/runs/original/file-content', { path: 'outputs/report.txt', offset: 0 }],
    ['/runs/original/file-content', { path: 'outputs/report.txt', offset: 0 }],
  ]);
  expect(write).toHaveBeenCalledOnce();
  expect(request.mock.calls.map(call => call[3])).toEqual(['first-project', 'first-project']);
});


it('opens canonical old links through the selected run and retains inline HTML media', async () => {
  request.mockReset().mockResolvedValue({ bytes: btoa('<h1>Report</h1>'), size: 15, next_offset: 15, version: '1' });
  const current = { id: 'run-one', directory: '/state/apps/automation/runs/one', previous_directory: '/reports/one' } as Run;
  const fallback = { loadMessageFile: vi.fn(async () => new Blob(['external'])), openMessageFile: vi.fn(async () => {}) };
  const actions = { onPreview: vi.fn(), onOpenDirectory: vi.fn() };
  const files = automationFileNavigation(() => current, fallback, actions, 'source-project');
  const retainedLoad = fallback.loadMessageFile, retainedOpen = fallback.openMessageFile;
  Object.assign(fallback, files);
  const signal = new AbortController().signal;
  const blob = await files.loadMessageFile!({ path: '/reports/one/outputs/report.html', signal });
  expect(blob.type).toBe('text/plain');
  expect(request).toHaveBeenCalledWith('/runs/run-one/file-content', { path: 'outputs/report.html', offset: 0 }, signal, 'source-project');
  await files.openMessageFile!({ path: '/reports/one/outputs/report.html', action: 'preview' });
  expect(actions.onPreview).toHaveBeenCalledWith('outputs/report.html');
  await files.openMessageFile!({ path: '/state/apps/automation/runs/one/outputs/report.html', action: 'reveal' });
  expect(actions.onOpenDirectory).toHaveBeenCalledWith('outputs');
  await files.openMessageFile!({ path: '/reports/one/shared', action: 'reveal', kind: 'directory' });
  expect(actions.onOpenDirectory).toHaveBeenCalledWith('shared');
  expect(retainedOpen).not.toHaveBeenCalled();
  expect(retainedLoad).not.toHaveBeenCalled();
  await files.loadMessageFile!({ path: '/project/reference.txt', signal });
  expect(retainedLoad).toHaveBeenCalledWith({ path: '/project/reference.txt', signal });
  await files.openMessageFile!({ path: '/project/reference.txt', action: 'preview' });
  expect(retainedOpen).toHaveBeenCalledWith({ path: '/project/reference.txt', action: 'preview' });
  expect(automationRelativePath(current, '/reports/one-other/report.html')).toBeUndefined();
  expect(automationRelativePath(current, '/reports/one/../other/report.html')).toBeUndefined();
  expect(automationRelativePath(current, '/reports/one')).toBe('');
});
