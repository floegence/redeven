import { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import { createAgentClient } from '@floegence/redevplugin-ui/agent-conversation';

const bridge = new PluginBridgeClient({ presentation: 'explicit' });
try {
  await bridge.ready();
  bridge.present();
  const agent = await createAgentClient(bridge, { capabilityBinding: 'flower' }).openAgent('assistant');
  const button = document.createElement('button');
  button.textContent = 'Choose conversation';
  document.body.append(button);
  button.onclick = async () => {
    try {
      const thread = await agent.threads.pick({ access: 'read' });
      const output = document.querySelector('output');
      if (!thread) { output.textContent = 'No selection'; return; }
      const {items} = await thread.history();
      const item = items.find(row => row.role === 'user');
      for await (const view of thread.watch()) {
        if (!view.items.some(row => row.id === item.id)) throw new Error('History and view disagree');
        output.textContent = (await thread.body(item.id)).text;
        break;
      }
    } catch (error) { document.querySelector('[role=alert]').textContent = String(error); }
  };
} catch (error) { document.querySelector('[role=alert]').textContent = String(error); }
