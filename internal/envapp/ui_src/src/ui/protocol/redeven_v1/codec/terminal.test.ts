import { describe, expect, it } from 'vitest';

import {
  fromWireTerminalExecutionContextUpdateNotify,
  fromWireTerminalForegroundCommandUpdateNotify,
  fromWireTerminalGroupCatalogChangedNotify,
  fromWireTerminalGroupDeleteResponse,
  fromWireTerminalGroupListResponse,
  fromWireTerminalSemanticClearResponse,
  fromWireTerminalSemanticHistoryResponse,
  fromWireTerminalNameUpdateNotify,
  fromWireTerminalOutputActivityUpdateNotify,
  fromWireTerminalSessionCreateResponse,
  fromWireTerminalSessionListResponse,
  fromWireTerminalSessionsChangedNotify,
  fromWireTerminalWorkStateUpdateNotify,
  toWireTerminalSemanticClearRequest,
  toWireTerminalSemanticHistoryRequest,
  toWireTerminalGroupReorderRequest,
  toWireTerminalSessionMoveRequest,
} from './terminal';

describe('terminal codec', () => {
  it('decodes empty terminal group delete failure arrays', () => {
    expect(fromWireTerminalGroupDeleteResponse({ revision: 8, failed_session_ids: [] })).toEqual({
      revision: 8,
      failedSessionIds: [],
    });
    expect(() => fromWireTerminalGroupDeleteResponse({
      revision: 8,
      failed_session_ids: null as unknown as string[],
    })).toThrow('invalid terminal group delete response');
  });

  it('preserves semantic history chunks and the attachment-bound viewport request', () => {
    expect(toWireTerminalSemanticHistoryRequest({
      sessionId: 'session-1',
      connectionId: 'view-1',
      transportGeneration: 7,
      lane: 'search',
      anchor: 'search-anchor',
      snapshotId: 'snapshot-1',
      direction: 'forward',
      offset: 12,
      scrollDeltaRows: 4,
      targetOffset: 1200000,
      viewportRows: 24,
    })).toEqual({
      session_id: 'session-1',
      connection_id: 'view-1',
      transport_generation: 7,
      lane: 'search',
      anchor: 'search-anchor',
      snapshot_id: 'snapshot-1',
      direction: 'forward',
      offset: 12,
      scroll_delta_rows: 4,
      target_offset: 1200000,
      viewport_rows: 24,
    });
    expect(toWireTerminalSemanticHistoryRequest({
      sessionId: 'session-1',
      connectionId: 'view-1',
      transportGeneration: 7,
      lane: 'viewport',
      continuation: 'hc-snapshot-1',
    })).toEqual({
      session_id: 'session-1',
      connection_id: 'view-1',
      transport_generation: 7,
      lane: 'viewport',
      continuation: 'hc-snapshot-1',
    });
    const response = fromWireTerminalSemanticHistoryResponse({
      snapshotId: 'snapshot',
      lane: 'search',
      chunkIndex: 0,
      chunkCount: 1,
      payloadBytes: 3,
      payloadSha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      payload: 'AQID',
      revision: 3,
      transportGeneration: 7,
      contentEpoch: 1,
      geometryGeneration: 2,
      cols: 2,
      rows: 1,
      anchor: 'anchor',
      firstAvailable: 'first',
      lastAvailable: 'last',
      screenStart: 'screen',
      offset: 41,
      totalRows: 42,
      screenStartOffset: 41,
      historyEpoch: 4,
      firstRowOrdinal: 900,
      screenStartRowOrdinal: 941,
      hasPrevious: true,
      hasNext: false,
    });
    expect(response.totalRows).toBe(42);
    expect(response.snapshotId).toBe('snapshot');
    expect(response.lane).toBe('search');
    expect(response.payload).toEqual(new Uint8Array([1, 2, 3]));
    expect(response.historyEpoch).toBe(4);
    expect(response.firstRowOrdinal).toBe(900);
    expect(response.screenStartRowOrdinal).toBe(941);
  });

  it('accepts only a real semantic clear actor cut', () => {
    expect(toWireTerminalSemanticClearRequest({
      sessionId: 'session-1', connectionId: 'view-1', transportGeneration: 9,
    })).toEqual({
      session_id: 'session-1', connection_id: 'view-1', transport_generation: 9,
    });
    expect(fromWireTerminalSemanticClearResponse({
      presentation_sequence: 12,
      content_epoch: 2,
    })).toEqual({ presentationSequence: 12, contentEpoch: 2 });
    expect(() => fromWireTerminalSemanticClearResponse({
      presentation_sequence: 0,
      content_epoch: 2,
    })).toThrow('presentation sequence');
  });

  it('decodes foreground command snapshots and defaults missing snapshots to unknown', () => {
    expect(fromWireTerminalSessionListResponse({
      sessions: [{
        id: 'session-1',
        group_id: 'default',
        name: 'repo',
        working_dir: '/workspace/repo',
        created_at_ms: 1,
        last_active_at_ms: 2,
        is_active: true,
        foreground_command: {
          phase: 'running',
          display_name: 'top',
          revision: 3,
          updated_at_ms: 4,
        },
        output_activity: {
          phase: 'settled',
          revision: 5,
          updated_at_ms: 6,
        },
        local_path_capability: {
          working_dir: '/workspace/repo',
        },
      }, {
        id: 'session-2',
        group_id: 'default',
        name: 'legacy',
        working_dir: '/',
        created_at_ms: 1,
        last_active_at_ms: 2,
        is_active: false,
      }],
    }).sessions.map((session) => ({
      foregroundCommand: session.foregroundCommand,
      outputActivity: session.outputActivity,
      localPathCapability: session.localPathCapability,
    }))).toEqual([
      {
        foregroundCommand: { phase: 'running', displayName: 'top', revision: 3, updatedAtMs: 4 },
        outputActivity: { phase: 'settled', revision: 5, updatedAtMs: 6 },
        localPathCapability: { workingDir: '/workspace/repo' },
      },
      {
        foregroundCommand: { phase: 'unknown', displayName: '', revision: 0, updatedAtMs: 0 },
        outputActivity: { phase: 'unknown', revision: 0, updatedAtMs: 0 },
        localPathCapability: undefined,
      },
    ]);
  });

  it('downgrades malformed output activity snapshots to unknown', () => {
    const [session] = fromWireTerminalSessionListResponse({
      sessions: [{
        id: 'session-1',
        group_id: 'default',
        name: 'repo',
        working_dir: '/workspace/repo',
        created_at_ms: 1,
        last_active_at_ms: 2,
        is_active: true,
        output_activity: {
          phase: 'completed' as any,
          revision: 99,
          updated_at_ms: 100,
        },
      }],
    }).sessions;

    expect(session?.outputActivity).toEqual({ phase: 'unknown', revision: 0, updatedAtMs: 0 });
  });

  it('decodes output activity from a create response', () => {
    expect(fromWireTerminalSessionCreateResponse({
      session: {
        id: 'session-created',
        group_id: 'default',
        name: 'agent',
        working_dir: '/workspace/repo',
        created_at_ms: 1,
        last_active_at_ms: 2,
        is_active: true,
        output_activity: {
          phase: 'streaming',
          revision: 3,
          updated_at_ms: 4,
        },
        local_path_capability: { working_dir: '/workspace/repo' },
      },
    }).session.outputActivity).toEqual({
      phase: 'streaming', revision: 3, updatedAtMs: 4,
    });
  });

  it('decodes the product-owned local path target without deriving it from working_dir', () => {
    const decoded = fromWireTerminalSessionCreateResponse({
      session: {
        id: 'session-created',
        group_id: 'default',
        name: 'agent',
        working_dir: '/terminal-controlled/path',
        created_at_ms: 1,
        last_active_at_ms: 2,
        is_active: true,
        local_path_capability: { working_dir: '/workspace/repo' },
      },
    }).session;

    expect(decoded.workingDir).toBe('/terminal-controlled/path');
    expect(decoded.localPathCapability).toEqual({ workingDir: '/workspace/repo' });
  });

  it('omits missing and malformed local path capability fields', () => {
    const base = {
      id: 'session-created',
      group_id: 'default',
      name: 'agent',
      working_dir: '/workspace/repo',
      created_at_ms: 1,
      last_active_at_ms: 2,
      is_active: true,
    };
    expect(fromWireTerminalSessionCreateResponse({ session: base }).session.localPathCapability).toBeUndefined();
    expect(fromWireTerminalSessionCreateResponse({
      session: { ...base, local_path_capability: { working_dir: '   ' } },
    }).session.localPathCapability).toBeUndefined();
    expect(fromWireTerminalSessionCreateResponse({
      session: { ...base, local_path_capability: { working_dir: 42 as unknown as string } },
    }).session.localPathCapability).toBeUndefined();
    for (const workingDir of [
      'relative/path',
      ' /workspace/repo',
      '/workspace/repo ',
      '/workspace//repo',
      '/workspace/./repo',
      '/workspace/../repo',
      '/workspace/repo/',
      '/workspace\\repo',
      '/workspace/line\nbreak',
    ]) {
      expect(fromWireTerminalSessionCreateResponse({
        session: { ...base, local_path_capability: { working_dir: workingDir } },
      }).session.localPathCapability, workingDir).toBeUndefined();
    }
    expect(fromWireTerminalSessionCreateResponse({
      session: { ...base, local_path_capability: { working_dir: '/' } },
    }).session.localPathCapability).toEqual({ workingDir: '/' });
  });

  it('replaces name-update path capabilities and fails closed for missing or malformed values', () => {
    const base = { session_id: ' session-1 ', new_name: 'repo', working_dir: '/workspace/repo' };
    expect(fromWireTerminalNameUpdateNotify({
      ...base,
      local_path_capability: { working_dir: '/workspace/repo' },
    })).toEqual({
      sessionId: 'session-1',
      newName: 'repo',
      workingDir: '/workspace/repo',
      localPathCapability: { workingDir: '/workspace/repo' },
    });
    for (const localPathCapability of [
      null,
      undefined,
      { working_dir: 'relative/path' },
      { working_dir: '/workspace/repo/' },
      { working_dir: 42 },
      'invalid',
    ]) {
      expect(fromWireTerminalNameUpdateNotify({
        ...base,
        ...(localPathCapability === undefined
          ? {}
          : { local_path_capability: localPathCapability }),
      } as any)?.localPathCapability).toBeNull();
    }
  });

  it('accepts complete command notifications and rejects malformed high revisions', () => {
    expect(fromWireTerminalForegroundCommandUpdateNotify({
      session_id: ' session-1 ',
      foreground_command: {
        phase: 'running',
        display_name: 'top',
        revision: 8,
        updated_at_ms: 9,
      },
    })).toEqual({
      sessionId: 'session-1',
      foregroundCommand: { phase: 'running', displayName: 'top', revision: 8, updatedAtMs: 9 },
    });

    expect(fromWireTerminalForegroundCommandUpdateNotify({
      session_id: 'session-1',
      foreground_command: {
        phase: 'garbage' as any,
        display_name: 'unsafe token',
        revision: 999,
        updated_at_ms: 10,
      },
    })).toBeNull();
    expect(fromWireTerminalForegroundCommandUpdateNotify({
      session_id: 'session-1',
    } as any)).toBeNull();
    expect(fromWireTerminalForegroundCommandUpdateNotify({
      session_id: 'session-1',
      foreground_command: {
        phase: 'running',
        revision: 1_000,
        updated_at_ms: 10,
      },
    } as any)).toBeNull();
    expect(fromWireTerminalForegroundCommandUpdateNotify({
      session_id: 'session-1',
      foreground_command: {
        phase: 'running',
        display_name: 42,
        revision: 1_001,
        updated_at_ms: 10,
      },
    } as any)).toBeNull();
  });

  it('accepts complete output activity notifications and isolates malformed revisions', () => {
    expect(fromWireTerminalOutputActivityUpdateNotify({
      session_id: ' session-1 ',
      output_activity: {
        phase: 'streaming',
        revision: 8,
        updated_at_ms: 9,
      },
    })).toEqual({
      sessionId: 'session-1',
      outputActivity: { phase: 'streaming', revision: 8, updatedAtMs: 9 },
    });

    expect(fromWireTerminalOutputActivityUpdateNotify({
      session_id: 'session-1',
      output_activity: {
        phase: 'completed' as any,
        revision: 999,
        updated_at_ms: 10,
      },
    })).toBeNull();
    expect(fromWireTerminalOutputActivityUpdateNotify({
      session_id: 'session-1',
    } as any)).toBeNull();
    expect(fromWireTerminalOutputActivityUpdateNotify({
      session_id: 'session-1',
      output_activity: {
        phase: 'streaming',
        revision: Number.MAX_SAFE_INTEGER + 1,
        updated_at_ms: 10,
      },
    })).toBeNull();
    expect(fromWireTerminalOutputActivityUpdateNotify({
      session_id: '',
      output_activity: {
        phase: 'settled',
        revision: 2,
        updated_at_ms: 10,
      },
    })).toBeNull();
  });

  it('decodes atomic execution context and revision-fenced semantic work notifications', () => {
    expect(fromWireTerminalExecutionContextUpdateNotify({
      session_id: ' session-1 ',
      execution_context: {
        location: {
          kind: 'remote',
          phase: 'ready',
          label: 'root@host',
          authority: 'host',
          working_directory: '/root/project',
          source: 'osc7',
        },
        application: {
          kind: 'agent_cli',
          identity: 'codex',
          display_name: 'Codex',
        },
        revision: 7,
        updated_at_ms: 8,
      },
    })).toEqual({
      sessionId: 'session-1',
      executionContext: {
        location: {
          kind: 'remote',
          phase: 'ready',
          label: 'root@host',
          authority: 'host',
          workingDirectory: '/root/project',
          source: 'osc7',
        },
        application: { kind: 'agent_cli', identity: 'codex', displayName: 'Codex' },
        revision: 7,
        updatedAtMs: 8,
      },
    });
    expect(fromWireTerminalWorkStateUpdateNotify({
      session_id: 'session-1',
      work_state: {
        phase: 'waiting_user',
        source: 'semantic',
        context_revision: 7,
        foreground_command_revision: 4,
        revision: 9,
        updated_at_ms: 10,
      },
    })).toEqual({
      sessionId: 'session-1',
      workState: {
        phase: 'waiting_user',
        source: 'semantic',
        contextRevision: 7,
        foregroundCommandRevision: 4,
        revision: 9,
        updatedAtMs: 10,
      },
    });
  });

  it('rejects malformed context and work values without accepting their high revisions', () => {
    expect(fromWireTerminalExecutionContextUpdateNotify({
      session_id: 'session-sensitive',
      execution_context: {
        location: {
          kind: 'remote', phase: 'ready', label: 'root@host', authority: 'host', working_directory: '/root', source: 'unsafe' as any,
        },
        application: { kind: 'agent_cli', identity: 'codex', display_name: 'Codex' },
        revision: 999,
        updated_at_ms: 10,
      },
    })).toBeNull();
    expect(fromWireTerminalWorkStateUpdateNotify({
      session_id: 'session-sensitive',
      work_state: {
        phase: 'working',
        source: '' as any,
        context_revision: 7,
        foreground_command_revision: 4,
        revision: 999,
        updated_at_ms: 10,
      },
    })).toBeNull();
  });

  it('decodes hidden terminal close lifecycle notifications', () => {
    expect(fromWireTerminalSessionsChangedNotify({
      reason: 'close_failed_hidden',
      session_id: ' session-1 ',
      timestamp_ms: 42,
      lifecycle: 'close_failed_hidden',
      hidden: true,
      owner_widget_id: ' widget-terminal-1 ',
      failure_code: 'DELETE_FAILED',
      failure_message: 'pty cleanup timed out',
    })).toEqual({
      reason: 'close_failed_hidden',
      sessionId: 'session-1',
      timestampMs: 42,
      lifecycle: 'close_failed_hidden',
      hidden: true,
      ownerWidgetId: 'widget-terminal-1',
      failureCode: 'DELETE_FAILED',
      failureMessage: 'pty cleanup timed out',
    });
  });

  it('rejects unknown terminal session change reasons', () => {
    expect(fromWireTerminalSessionsChangedNotify({
      reason: 'unknown' as any,
    })).toBeNull();
  });

  it('strictly decodes the terminal group catalog and revisioned moves', () => {
    const fixture = {id: 'default', name: 'Default', default_working_dir: '/work', sort_order: 0, created_at_ms: 1, updated_at_ms: 1, is_default: true};
    const first = {...fixture, id: 'one', name: 'Σ', launcher: 'pi' as const, sort_order: 1, is_default: false};
    const second = {...first, id: 'two', name: 'ς', launcher: 'opencode' as const, sort_order: 2};
    const decode = (groups: Parameters<typeof fromWireTerminalGroupListResponse>[0]['groups']) => fromWireTerminalGroupListResponse({revision: 4, groups});
    for (const installed of [undefined, [], ['claude']]) {
      const catalog = fromWireTerminalGroupListResponse({revision: 4, groups: [fixture], shell_inventory: {default:'sh', choices:[], installed_agents:installed}});
      expect(catalog.shellInventory?.installedAgents).toEqual(installed);
    }
    expect(decode([fixture, first, second]).groups.map(group => group.name)).toEqual(['Default', 'Σ', 'ς']);
    expect(() => decode([fixture, first, {...second, launcher: 'pi'}])).toThrow('duplicates');
    expect(() => decode([fixture, first, {...second, id: first.id}])).toThrow('duplicates');
    expect(() => decode([fixture, {...second, name: 'DEFAULT'}])).toThrow('duplicates');
    expect(fromWireTerminalGroupListResponse({
      revision: 4,
      groups: [{
        id: 'default',
        name: 'Default',
        default_working_dir: '/workspace',
        sort_order: 0,
        created_at_ms: 1,
        updated_at_ms: 2,
        is_default: true,
      }],
    })).toEqual({
      revision: 4,
      groups: [{
        id: 'default',
        name: 'Default',
        defaultWorkingDir: '/workspace',
        sortOrder: 0,
        createdAtMs: 1,
        updatedAtMs: 2,
        isDefault: true,
      }],
    });
    expect(() => fromWireTerminalGroupListResponse({ revision: 3, groups: [] })).toThrow('Default');
    expect(() => fromWireTerminalSessionListResponse({
      sessions: [{
        id: 'session-ungrouped',
        group_id: '',
        name: 'broken',
        working_dir: '/workspace',
        created_at_ms: 1,
        last_active_at_ms: 1,
        is_active: false,
      }],
    })).toThrow('ungrouped');
    expect(toWireTerminalSessionMoveRequest({ sessionId: ' session-1 ', groupId: ' group-2 ' }))
      .toEqual({ session_id: 'session-1', group_id: 'group-2' });
    expect(toWireTerminalGroupReorderRequest({ groupId: ' group-2 ', beforeGroupId: ' group-1 ' }))
      .toEqual({ scoped_names: true, shell_choices: true, group_id: 'group-2', before_group_id: 'group-1' });
    expect(toWireTerminalGroupReorderRequest({ groupId: ' group-2 ', beforeGroupId: null }))
      .toEqual({ scoped_names: true, shell_choices: true, group_id: 'group-2' });
    expect(fromWireTerminalGroupCatalogChangedNotify({
      reason: 'reordered', group_id: 'group-2', revision: 5,
    })).toEqual({ reason: 'reordered', groupId: 'group-2', revision: 5 });
    expect(fromWireTerminalGroupCatalogChangedNotify({
      reason: 'session_moved', session_id: 'session-1', group_id: 'group-2', revision: 5,
    })).toEqual({ reason: 'session_moved', sessionId: 'session-1', groupId: 'group-2', revision: 5 });
    expect(fromWireTerminalGroupCatalogChangedNotify({
      reason: 'session_moved', revision: 0,
    })).toBeNull();
    expect(fromWireTerminalGroupCatalogChangedNotify({
      reason: 'session_moved', group_id: 'group-2', revision: 6,
    })).toBeNull();
  });
});
