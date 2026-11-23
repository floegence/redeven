import { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import { createAgentClient, isConversationClosed } from '@floegence/redevplugin-ui/agent-conversation';

const bridge = new PluginBridgeClient({presentation: 'explicit'});
try {
  await bridge.ready();
  bridge.present();
  const flower = await createAgentClient(bridge, {capabilityBinding: 'flower'}).openAgent('assistant');
  const key = 'private';
  const open = () => flower.threads.create({key, lifetime: 'temporary'});
  const thread = await open();
  const requestId = crypto.randomUUID();
  await thread.send('Summarize the private request', {requestId});
  const reopened = await open();
  if (reopened.id !== thread.id) throw new Error('Window lost its private conversation');
  const result = await reopened.findSend(requestId).result();
  await thread.close();
  try {
    await reopened.findSend(requestId).result();
    throw new Error('Closed temporary conversation reopened');
  } catch (error) {
    if (!isConversationClosed(error)) throw error;
  }
  if (result.status !== 'completed') throw new Error(result.status);
  document.querySelector('output').textContent = result.text;
} catch (error) {
  document.querySelector('[role=alert]').textContent = String(error);
}
