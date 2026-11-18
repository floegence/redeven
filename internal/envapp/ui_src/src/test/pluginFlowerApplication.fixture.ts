import { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import { createAgentClient } from '@floegence/redevplugin-ui/agent-conversation';

// An ordinary user plugin: only public SDK imports, no product implementation.
const bridge = new PluginBridgeClient({ presentation: 'explicit' });
const status = document.querySelector<HTMLOutputElement>('#status')!;
const value = document.querySelector<HTMLOutputElement>('#value')!;
try {
  await bridge.ready();
  await bridge.registerMethod('document.read', () => ({ value: value.value }));
  await bridge.registerMethod('document.apply', params => {
    value.value = String(params.value);
    return { value: value.value };
  });
  await bridge.registerMethod('document.confirmedApply', params => {
    value.value = String(params.value);
    return { value: value.value };
  });
  const client = createAgentClient(bridge, { capabilityBinding: 'flower' });
  const agent = await client.openAgent('editor');
  const conversation = await agent.conversations.open({ key: 'main', title: 'Document conversation' });
  const configure = document.createElement('button');
  configure.textContent = 'Configure model';
  configure.addEventListener('click', () => {
    configure.dataset.review = 'open';
    void agent.reviewConfiguration({ area: 'models', conversation }).then(result => { configure.dataset.review = result; });
  });
  document.body.prepend(configure);
  const temporary = document.createElement('button');
  temporary.textContent = 'Temporary reply';
  temporary.onclick = async () => {
    const reply = await agent.temporary.reply({ text: 'Read this temporary board position.' });
    temporary.textContent = reply.text;
  };
  document.body.prepend(temporary);
  await agent.mount(document.querySelector<HTMLElement>('#flower')!, conversation, { appearance: 'embedded', history: true });
  status.value = 'Ready';
  bridge.present();
} catch (error) {
  status.value = error instanceof Error ? error.message : String(error);
  document.body.dataset.failure = 'true';
  throw error;
}
