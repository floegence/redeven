import { AgentConversationClient } from '@floegence/redevplugin-ui/agent-conversation';
import { pluginMutationOutcome } from '@floegence/redevplugin-ui';
import type { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import type { PluginFlowerTransport } from './pluginFlowerSurfaceAdapter';

export const pluginFlowerClientProtocol = 'redeven.flower.client/1';

/** Uses the published SDK for all confirmations, call cancellation and stream
 * ownership. The view never reads a host credential or constructs an RPC URL. */
export function createPluginFlowerTransport(bridge: PluginBridgeClient, bindingID: string, signal: AbortSignal): PluginFlowerTransport {
  const client = new AgentConversationClient(bridge);
  const scope = { binding_id: bindingID };
  const options = (callSignal?: AbortSignal) => ({ signal: callSignal ? AbortSignal.any([callSignal, signal]) : signal });
  return {
    mutationOutcome: pluginMutationOutcome,
    request: async <T,>(effect: 'read' | 'write' | 'execute' | 'delete', operation: string, input: unknown, callSignal?: AbortSignal): Promise<T> => {
      const request = { ...scope, protocol: pluginFlowerClientProtocol, operation, input_json: JSON.stringify(input) };
      const requestOptions = options(callSignal);
      const result = await (effect === 'read' ? client.clientRead(request, requestOptions)
        : effect === 'write' ? client.clientWrite(request, requestOptions)
          : effect === 'execute' ? client.clientExecute(request, requestOptions) : client.clientDelete(request, requestOptions));
      return JSON.parse(result.output_json) as T;
    },
    open: (key, title) => client.open({ ...scope, key, ...(title ? { title } : {}) }, options()),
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
