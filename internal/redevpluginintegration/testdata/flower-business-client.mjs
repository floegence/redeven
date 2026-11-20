import { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import { createFlowerClient, isConversationClosed } from '@floegence/redevplugin-ui/agent-conversation';

const bridge = new PluginBridgeClient({presentation: 'explicit'});
try {
  await bridge.ready();
  bridge.present();
  const flower = await createFlowerClient(bridge, {capabilityBinding: 'flower', role: 'assistant'});
  const history = await flower.threads.list({agent: 'host'});
  if (history.items.length || history.nextCursor) throw new Error('Unexpected access to native conversations');
  const thread = await flower.threads.create({lifetime: 'temporary'});
  const requestId = crypto.randomUUID();
  await thread.send('Summarize the private request', {requestId});
  const reopened = await flower.threads.open(thread.id);
  const result = await reopened.findSend(requestId).result();
  await thread.close();
  try {
    await flower.threads.open(thread.id);
    throw new Error('Closed temporary conversation reopened');
  } catch (error) {
    if (!isConversationClosed(error)) throw error;
  }
  if (result.status !== 'completed') throw new Error(result.status);
  document.querySelector('output').textContent = result.text;
} catch (error) {
  document.querySelector('[role=alert]').textContent = String(error);
}
