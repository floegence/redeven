import { describe, expect, it } from 'vitest';

import { validateRedevenWireValue } from './validate';

describe('validateRedevenWireValue', () => {
  it('accepts persistent in Flower events but rejects unrecognized selections', () => {
    const event = (level: string) => ({
      event_type: 'thread_state', at_unix_ms: 1, endpoint_id: 'local', thread_id: 'thread', run_id: 'run',
      waiting_prompt: { message_id: 'message', prompt_id: 'prompt', tool_id: 'tool', tool_name: 'ask', reasoning_selection: { level } },
    });
    expect(validateRedevenWireValue('wire_ai_event_notify', event('persistent'))).toEqual(event('persistent'));
    expect(() => validateRedevenWireValue('wire_ai_event_notify', event('future'))).toThrow();
  });

  it('accepts an exact response shape', () => {
    expect(validateRedevenWireValue('wire_fs_list_resp', { entries: [] })).toEqual({ entries: [] });
  });

  it('rejects missing required fields, extra fields, and wrong scalar types', () => {
    expect(() => validateRedevenWireValue('wire_fs_list_resp', {})).toThrow(/entries is required/u);
    expect(() => validateRedevenWireValue('wire_fs_list_resp', { entries: [], extra: true })).toThrow(/extra is not allowed/u);
    expect(() => validateRedevenWireValue('wire_fs_list_resp', {
      entries: [{
        name: 'README.md',
        path: '/README.md',
        is_directory: false,
        size: '12',
        modified_at: 1,
        created_at: 1,
      }],
    })).toThrow(/size must be a finite number/u);
  });

  it('rejects unknown notification fields before a business handler runs', () => {
    expect(() => validateRedevenWireValue('wire_terminal_name_update_notify', {
      session_id: 'terminal-1',
      new_name: 'shell',
      working_dir: '/workspace',
      local_path_capability: null,
      legacy_name: 'ignored-before-0.41',
    })).toThrow(/legacy_name is not allowed/u);
  });

  it('exactly validates nested Git and terminal response DTOs', () => {
    expect(() => validateRedevenWireValue('wire_git_list_workspace_changes_resp', {
      repo_root_path: '/workspace',
      summary: {},
      staged: [{ path: 'README.md', unexpected: true }],
      unstaged: [],
      untracked: [],
      conflicted: [],
    })).toThrow(/unexpected is not allowed/u);

    expect(() => validateRedevenWireValue('wire_terminal_history_resp', {
      snapshotId: 'snapshot-1',
      chunkIndex: 0,
      chunkCount: 1,
      payloadBytes: 3,
      payloadSha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      payload: 'AQID',
      revision: 1,
      transportGeneration: 1,
      contentEpoch: 1,
      geometryGeneration: 1,
      cols: 80,
      rows: 24,
      anchor: 'anchor-1',
      firstAvailable: 'first-1',
      lastAvailable: 'last-1',
      screenStart: 'screen-1',
      offset: 0,
      totalRows: 24,
      screenStartOffset: 0,
      historyEpoch: 2,
      firstRowOrdinal: 100,
      screenStartRowOrdinal: 100,
      hasPrevious: false,
      hasNext: false,
      legacyFrame: {},
    })).toThrow(/legacyFrame is not allowed/u);
  });

  it('validates optional whole-index line statistics at the RPC boundary', () => {
    const response = { repo_root_path: '/workspace/repo', workspace_summary: {}, staged_stats: { additions: 0, deletions: 4 } };
    expect(validateRedevenWireValue('wire_git_get_repo_summary_resp', response)).toEqual(response);
    expect(() => validateRedevenWireValue('wire_git_get_repo_summary_resp', { ...response, staged_stats: { additions: 2 } })).toThrow(/deletions is required/u);
    expect(() => validateRedevenWireValue('wire_git_get_repo_summary_resp', { ...response, staged_stats: { additions: '2', deletions: 0 } })).toThrow(/additions must be a finite number/u);
  });

  it('requires explicit arrays for empty Git workspace responses', () => {
    const workspacePage = {
      repo_root_path: '/workspace/repo',
      summary: {},
      items: [],
    };
    expect(validateRedevenWireValue('wire_git_list_workspace_page_resp', workspacePage)).toEqual(workspacePage);
    expect(() => validateRedevenWireValue('wire_git_list_workspace_page_resp', {
      repo_root_path: '/workspace/repo',
      summary: {},
    })).toThrow(/items is required/u);

    const pathStatuses = {
      repo_root_path: '/workspace/repo',
      workspace_revision: 'revision-1',
      items: [],
    };
    expect(validateRedevenWireValue('wire_git_list_workspace_path_statuses_resp', pathStatuses)).toEqual(pathStatuses);
    expect(() => validateRedevenWireValue('wire_git_list_workspace_path_statuses_resp', {
      repo_root_path: '/workspace/repo',
      workspace_revision: 'revision-1',
    })).toThrow(/items is required/u);
  });
});
