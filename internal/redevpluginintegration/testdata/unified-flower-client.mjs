import { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import { createAgentClient } from '@floegence/redevplugin-ui/agent-conversation';

const bridge = new PluginBridgeClient({presentation: 'explicit'});
try {
  await bridge.ready();
  bridge.present();
  const flower = await createAgentClient(bridge, {capabilityBinding: 'flower'}).openAgent('assistant');
  // A custom view of an existing native conversation.
  const {items} = await flower.threads.list({agent: 'host'});
  if (items.length !== 1) throw new Error('Expected one native conversation');
  const thread = await flower.threads.open(items[0].id);
  const initial = await thread.history();
  const native = initial.items.find(item => item.role === 'user' && item.preview === 'Notes from the native client');
  if (!native || (await thread.body(native.id)).text !== native.preview) throw new Error('Missing original native message');
  const requestId = crypto.randomUUID();
  await thread.send('Continue the shared notes', {requestId});
  const reopened = await flower.threads.open(thread.id);
  const reply = await reopened.findSend(requestId).result();
  if (reply.status !== 'completed') throw new Error(reply.status);
  for await (const view of reopened.watch()) {
    const item = view.items.find(item => item.role === 'assistant' && item.preview === reply.text);
    if (!item) continue;
    const row = document.createElement('li');
    row.dataset.item = item.id;
    row.dataset.native = native.id;
    row.textContent = (await reopened.body(item.id)).text;
    document.querySelector('ol').append(row);
    break;
  }
  await reopened.close();
  document.querySelector('output').textContent = 'Conversation closed';
} catch (error) {
  document.querySelector('[role=alert]').textContent = String(error);
}
