import { describe, expect, it } from 'vitest';

import {
  buildFlowerTurnHTTPBody,
  flowerTurnAdmissionError,
  flowerTurnAdmissionFailureKind,
  normalizeFlowerTurnLaunchReceipt,
} from './flowerTurnAdmission';

describe('Redi turn admission', () => {
  it('binds a live terminal only to the explicit submission for both create and follow-up', () => {
    for (const thread_id of [undefined, 'thread']) {
      const launch = { client_request_id: 'share', prompt: 'Look here', thread_id };
      const terminal_share = { terminal_ref: 'source', input: false };
      const input = { modelID: 'provider/model', attachmentIDs: [] };
      const body = buildFlowerTurnHTTPBody({ ...input, launch: { ...launch, terminal_share } });
      expect(body).toHaveProperty('terminal_share', terminal_share);
      expect(body.input).not.toHaveProperty('terminal_share');
      expect(buildFlowerTurnHTTPBody({ ...input, launch })).not.toHaveProperty('terminal_share');
    }
  });
  it('distinguishes an omitted directory from an explicitly cleared directory on the wire', () => {
    const input = { launch: { client_request_id: 'clear-directory', prompt: 'hello' }, modelID: 'provider/model', attachmentIDs: [] };
    expect(buildFlowerTurnHTTPBody(input).create).not.toHaveProperty('working_dir');
    expect(buildFlowerTurnHTTPBody({ ...input, launch: { ...input.launch, working_dir: '' } }).create).toHaveProperty('working_dir', '');
  });
  it.each(['steer', 'queue'] as const)('preserves %s intent in new and existing HTTP submissions', (submission_mode) => {
    for (const thread_id of [undefined, 'thread']) {
      const body = buildFlowerTurnHTTPBody({ launch: { client_request_id: 'key', prompt: 'input', thread_id, submission_mode }, modelID: 'provider/model', attachmentIDs: [] });
      expect(body.submission_mode).toBe(submission_mode);
    }
  });

  it('preserves the original storage generation and typed rejection on transport retries', () => {
    const launch = { client_request_id: 'old-request', prompt: 'Preserve my input', storage_generation: 'a'.repeat(32) };
    const body = buildFlowerTurnHTTPBody({ launch, modelID: 'deepseek/chat', attachmentIDs: [] });
    expect(body.storage_generation).toBe(launch.storage_generation);
    expect(launch.storage_generation).toBe('a'.repeat(32));
    const rejected = flowerTurnAdmissionError('rejected', Object.assign(new Error('restored'), { code: 'AI_STORAGE_RESTORED', status: 409 }));
    expect(rejected).toMatchObject({ code: 'AI_STORAGE_RESTORED', status: 409, admission_kind: 'rejected' });
  });
  it('places a new-thread identity only in the create snapshot', () => {
    const body = buildFlowerTurnHTTPBody({
      launch: { client_request_id: 'client-new', prompt: 'hello', tessiven_canvas_id: 'commerce' },
      modelID: 'deepseek/deepseek-v4-flash',
      permissionType: 'approval_required',
      attachmentIDs: [],
    });

    expect(body).not.toHaveProperty('client_request_id');
    expect(body).not.toHaveProperty('thread_id');
    expect(body).toMatchObject({
      create: {
        client_request_id: 'client-new',
        tessiven_canvas_id: 'commerce',
        model_id: 'deepseek/deepseek-v4-flash',
      },
    });
  });

  it('places an existing-thread identity only at the top level and uses the path for ThreadID', () => {
    const body = buildFlowerTurnHTTPBody({
      launch: { client_request_id: 'client-existing', thread_id: 'thread-a', prompt: 'continue' },
      modelID: '',
      attachmentIDs: [],
    });

    expect(body).toMatchObject({ client_request_id: 'client-existing' });
    expect(body).not.toHaveProperty('thread_id');
    expect(body).not.toHaveProperty('create');
  });

  it('classifies explicit rejection separately from unresolved admission', () => {
    expect(flowerTurnAdmissionFailureKind({ failureKind: 'response' })).toBe('rejected');
    expect(flowerTurnAdmissionFailureKind({ failureKind: 'transport_unknown' })).toBe('unknown');
    expect(flowerTurnAdmissionFailureKind(new Error('local validation'))).toBe('not_sent');
    expect(flowerTurnAdmissionFailureKind(
      flowerTurnAdmissionError('unknown', new Error('response lost')),
    )).toBe('unknown');
  });

  it('treats an unusable success receipt as unresolved admission', () => {
    expect(() => normalizeFlowerTurnLaunchReceipt(
      { client_request_id: 'client-other', thread_id: 'thread-a' },
      { clientRequestID: 'client-request', existingThreadID: 'thread-a' },
    )).toThrow(expect.objectContaining({ admission_kind: 'unknown' }));
  });
});

it('serializes a complete queue edit without embedding the staging secret', async () => {
  const { buildFlowerQueuedEditHTTPBody } = await import('./flowerTurnAdmission');
  const body = buildFlowerQueuedEditHTTPBody({ client_request_id: 'edit', expected_input_fingerprint: 'a'.repeat(64), prompt: 'updated', retained_attachment_ids: ['old-image'], retained_reference_ids: ['old-ref'], attachment_ids: ['new-image'], staging_scope: { staging_scope_id: 'scope', capability: 'secret', target_id: 'thread', expires_at_unix_ms: 1000 } });
  expect(body).toEqual({ client_request_id: 'edit', content: { expected_input_fingerprint: 'a'.repeat(64), text: 'updated', retained_attachment_ids: ['old-image'], retained_reference_ids: ['old-ref'], attachments: [{ attachment_id: 'new-image' }], staging_scope_id: 'scope' } });
  expect(JSON.stringify(body)).not.toContain('secret');
});
