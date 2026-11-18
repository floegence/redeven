import { AgentConversationClient, isConversationClosed } from '@floegence/redevplugin-ui/agent-conversation';
import { PluginBridgeError, pluginMutationOutcome } from '@floegence/redevplugin-ui';
import type { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import type { PluginFlowerTransport } from './pluginFlowerSurfaceAdapter';

export const pluginFlowerClientProtocol = 'redeven.flower.client/1';

/** Uses the published SDK for all confirmations, call cancellation and stream
 * ownership. The view never reads a host credential or constructs an RPC URL. */
export function createPluginFlowerTransport(bridge: PluginBridgeClient, bindingID: string, signal: AbortSignal, temporaryID?: string, onClosed?: () => void): PluginFlowerTransport {
  const client = new AgentConversationClient(bridge);
  const scope = { binding_id: bindingID };
  const clientScope = temporaryID ? { ...scope, conversation_id: temporaryID } : scope;
  const options = (callSignal?: AbortSignal) => ({ signal: callSignal ? AbortSignal.any([callSignal, signal]) : signal });
  return {
    mutationOutcome: pluginMutationOutcome,
    request: async <T,>(effect: 'read' | 'write' | 'execute' | 'delete', operation: string, input: unknown, callSignal?: AbortSignal): Promise<T> => {
      const request = { ...clientScope, protocol: pluginFlowerClientProtocol, operation, input_json: JSON.stringify(input) };
      const requestOptions = options(callSignal);
      const result = await (effect === 'read' ? client.clientRead(request, requestOptions)
        : effect === 'write' ? client.clientWrite(request, requestOptions)
          : effect === 'execute' ? client.clientExecute(request, requestOptions) : client.clientDelete(request, requestOptions));
      return JSON.parse(result.output_json) as T;
    },
    open: (key, title) => client.open({ ...scope, key, ...(temporaryID ? { lifetime: 'temporary' as const } : {}), ...(title ? { title } : {}) }, options()),
    fork: (id, input) => client.fork({ ...scope, conversation_id: id, ...input }, options()),
    delete: async (id, revision) => { await client.delete({ ...scope, conversation_id: id, revision }, options()); },
    configure: async (area, id, proposal) => {
      await client.configure({ ...scope, area, slot: '', ...(id ? { conversation_id: id } : {}), ...(proposal === undefined ? {} : { proposal_json: JSON.stringify(proposal) }) }, options());
    },
    approve: async (id, input) => {
      const result = await client.approve({ ...scope, conversation_id: id, protocol: pluginFlowerClientProtocol, approval_json: JSON.stringify(input) }, options());
      return JSON.parse(result.output_json);
    },
    observe: async function* (callSignal) {
      const requestOptions = options(callSignal);
      if (temporaryID) {
        const read = async (operation: string, input: unknown, useSignal = true) => JSON.parse((await client.clientRead({ ...clientScope, protocol: pluginFlowerClientProtocol, operation, input_json: JSON.stringify(input) }, useSignal ? requestOptions : {})).output_json);
        let reader: unknown;
        try {
          reader = await read('live.attach', {});
          for (;;) {
            requestOptions.signal.throwIfAborted();
            const frame = await read('live.next', reader);
            if (frame.state === 'reset') { reader = await read('live.attach', {}); continue; }
            if (typeof frame.data === 'string') yield { data: frame.data };
          }
        } catch (error) {
          // The bridge belongs to the plugin's separate SDK bundle. Preserve
          // its wire details so our published SDK verifies the exact contract.
          const local = error instanceof Error && 'errorCode' in error && typeof error.errorCode === 'string' && 'details' in error
            ? new PluginBridgeError(error.errorCode, error.message, undefined, error.details) : error;
          if (!isConversationClosed(local)) throw error;
          onClosed?.();
        } finally { if (reader) await read('live.detach', reader, false).catch(() => {}); }
        return;
      }
      const stream = await client.clientObserve({ ...scope, protocol: pluginFlowerClientProtocol }, requestOptions);
      try {
        for (;;) {
          requestOptions.signal.throwIfAborted();
          const batch = await stream.read(requestOptions);
          for (const event of batch.events) yield { data: event.data.data_json };
          if (batch.done) return;
          if (batch.events.length === 0) await observationPause(requestOptions.signal);
        }
      } finally {
        await stream.cancel('flower_view_detached');
      }
    },
  };
}

function observationPause(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 100);
    signal.addEventListener('abort', abort, { once: true });
  });
}
