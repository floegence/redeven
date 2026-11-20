import { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import { createFlowerClient } from '@floegence/redevplugin-ui/agent-conversation';

const bridge = new PluginBridgeClient({presentation: 'explicit'});
try {
  await bridge.ready();
  bridge.present();
  const flower = await createFlowerClient(bridge, {capabilityBinding: 'flower', role: 'assistant'});
  const history = await flower.threads.list({agent: 'host'});
  if (history.items.length || history.nextCursor) throw new Error('Unexpected access to native conversations');
  const thread = await flower.threads.create({lifetime: 'temporary'});
  const result = await (await thread.send('Summarize the private request')).result();
  await thread.close();
  if (result.status !== 'completed') throw new Error(result.status);
  document.querySelector('output').textContent = result.text;
} catch (error) {
  document.querySelector('[role=alert]').textContent = String(error);
}
