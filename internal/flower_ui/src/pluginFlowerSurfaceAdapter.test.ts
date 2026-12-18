import { describe, expect, it, vi } from 'vitest';
import { createPluginFlowerSurfaceAdapter, type PluginFlowerTransport } from '../host/pluginFlowerSurfaceAdapter';

function fixture() {
  const request = vi.fn(async (_effect: string, operation: string, _input: unknown): Promise<unknown> => {
    if (operation === 'conversation.resolve') return { conversation_id: 'conversation', thread_id: 'thread', revision: 1 };
    if (operation === 'binding.describe') return { title: 'Assistant', revision: 2, models: { current_model: '', directory: { models: [], sources: [] } }, host_tools: [], permission_type: 'readonly', storage_generation: 'generation' };
    throw new Error(`Unexpected operation ${operation}`);
  });
  const configure = vi.fn(async () => {});
  const transport: PluginFlowerTransport = { request: request as PluginFlowerTransport['request'], configure, mutationOutcome: () => 'unknown', open: async () => ({ conversation_id: 'conversation' }), fork: async () => ({ conversation_id: 'fork' }), delete: async () => {}, approve: async () => { throw new Error('unused'); }, observe: () => ({ async *[Symbol.asyncIterator]() {} }) };
  return { transport, request, configure };
}
describe('plugin Redi settings and pin contracts', () => {
  it('loads binding defaults without depending on the originally mounted conversation', async () => {
    const f = fixture();
    const { adapter } = await createPluginFlowerSurfaceAdapter({ transport: f.transport, bindingID: 'binding', conversationID: 'conversation', signal: new AbortController().signal });
    const settings = await adapter.loadSettings();
    expect(settings.defaults.permission_type).toBe('readonly');
    await adapter.saveDefaultPermission!('approval_required');
    expect(f.configure).toHaveBeenCalledWith('permissions', undefined, { permission_type: 'approval_required' });
    expect(f.request.mock.calls.some(([, operation]) => operation === 'thread.get')).toBe(false);
  });
  it('returns the complete pin order from the scoped mutation', async () => {
    const f = fixture();
    const { adapter } = await createPluginFlowerSurfaceAdapter({ transport: f.transport, bindingID: 'binding', conversationID: 'conversation', signal: new AbortController().signal });
    const pin = { thread_id: 'thread', pinned_at_unix_ms: 100, pin_rank: 1, settings_revision: 2 };
    f.request.mockImplementation(async (_effect, operation) => {
      if (operation === 'thread.pin') return { thread: pin, pins: [pin] };
      throw new Error('A detail reload cannot replace pin ordering metadata');
    });
    const pins = await adapter.setThreadPinned!('thread', true);
    expect(pins).toHaveLength(1);
    expect(pins[0].thread_id).toBe('thread');
    expect(f.request).toHaveBeenLastCalledWith('write', 'thread.pin', { thread_id: 'thread', input: { pinned: true } }, expect.any(AbortSignal));
  });
});

it('routes computer authorization to trusted host settings and verifies the reviewed result', async () => {
  const f = fixture();
  const { adapter } = await createPluginFlowerSurfaceAdapter({transport:f.transport,bindingID:'binding',conversationID:'conversation',signal:new AbortController().signal});
  let allowed = false;
  f.request.mockImplementation(async (_effect,operation) => {
    if(operation==='thread.conversation') return {conversation_id:'selected',thread_id:'thread',revision:1};
    if(operation==='computer.access') return {origins:allowed?['https://example.test']:[],apps:[],allow_foreground:false};
    throw new Error(`Unexpected ${operation}`);
  });
  await adapter.openComputerSettings!('thread','connection');
  expect(f.configure).toHaveBeenLastCalledWith('computer','selected',{kind:'connection'});
  const access={origins:['https://example.test'],apps:[],allow_foreground:false};
  await expect(adapter.computerManagement!.saveAccess('thread',access)).rejects.toThrow('not approved');
  allowed=true;
  await adapter.computerManagement!.saveAccess('thread',access);
  expect(f.configure).toHaveBeenLastCalledWith('computer','selected',{access});
  expect(f.request.mock.calls.some(([effect])=>effect!=='read')).toBe(false);
});


it('persists future conversation defaults through the isolated preference transport', async () => {
  const f = fixture();
  const { adapter } = await createPluginFlowerSurfaceAdapter({transport:f.transport,bindingID:'binding',conversationID:'conversation',signal:new AbortController().signal});
  let revision = 4;
  f.request.mockImplementation(async (_effect, operation, input) => {
    if (operation === 'preferences.get') return {revision, reasoning_by_model:{}};
    if (operation === 'preferences.patch') {
      expect(input).toEqual({expected_revision:4, reasoning:{model_id:'model',selection:{level:'off'}}});
      return {revision:++revision,reasoning_by_model:{model:{level:'off'}}};
    }
    throw new Error(`Unexpected operation ${operation}`);
  });
  expect(adapter.saveConversationPreferences).toBeTypeOf('function');
  const saved = await adapter.saveConversationPreferences!({reasoning:{model_id:'model',selection:{level:'off'}}});
  expect(saved.revision).toBe(5);
  expect(f.configure).not.toHaveBeenCalled();
});

it('rejects a computer selection when the trusted host did not select that exact target', async () => {
  const f=fixture();
  const {adapter}=await createPluginFlowerSurfaceAdapter({transport:f.transport,bindingID:'binding',conversationID:'conversation',signal:new AbortController().signal});
  let target='other';
  f.request.mockImplementation(async (_effect,operation)=>{
    if(operation==='computer.candidates') return {candidates:[{candidate_ref:'candidate',target_id:'wanted'}]};
    if(operation==='thread.conversation') return {conversation_id:'selected',thread_id:'thread',revision:1};
    if(operation==='computer.target') return {id:target};
    throw new Error(operation);
  });
  await adapter.computerManagement!.listCandidates('thread','system');
  expect(f.request.mock.calls.at(-1)?.slice(0,3)).toEqual(['read','computer.candidates',{thread_id:'thread',input:{browser_source:'system'}}]);
  await expect(adapter.computerManagement!.selectCandidate('thread','candidate')).rejects.toThrow('not selected');
  target='wanted';
  await expect(adapter.computerManagement!.selectCandidate('thread','candidate','system')).resolves.toEqual({id:'wanted'});
  expect(f.request.mock.calls.filter(call=>call[1]==='computer.candidates').map(call=>call[2])).toEqual([
    {thread_id:'thread',input:{browser_source:'system'}},
    {thread_id:'thread',input:{}},
    {thread_id:'thread',input:{browser_source:'system'}},
  ]);
  expect(f.configure).toHaveBeenLastCalledWith('computer','selected',{candidate_ref:'candidate'});
});
