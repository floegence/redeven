import { PluginBridgeClient } from '@floegence/redevplugin-ui/plugin';
import { createAgentClient, isConversationClosed } from '@floegence/redevplugin-ui/agent-conversation';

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
  const gameCheck = document.createElement('button');
  gameCheck.textContent = 'Check game session';
  gameCheck.onclick = async () => {
    try {
      const open = () => agent.conversations.open({ key: 'board', lifetime: 'temporary' });
      const first = await open();
      const second = await open();
      if (second.id !== first.id) throw new Error('Game changed during this opening');
      const holder = document.createElement('section');
      document.body.append(holder);
      const mounted = await agent.mount(holder, first, { history: false });
      await mounted.dispose();
      await first.refresh();
      const remounted = await agent.mount(holder, second, { history: false });
      await first.close();
      const ended = () => holder.firstElementChild?.shadowRoot?.querySelector('[data-flower-conversation-ended]');
      for (const deadline = performance.now() + 12000; !ended() && performance.now() < deadline;) await new Promise(resolve => setTimeout(resolve, 50));
      if (!ended()?.textContent?.trim()) throw new Error('Mounted view did not settle after the other handle ended the game');
      await remounted.dispose(); holder.remove();
      try { await second.refresh(); throw new Error('Stale game still exists'); }
      catch (error) { if (!isConversationClosed(error)) throw error; }
      const next = await open();
      if (next.id === first.id) throw new Error('Closed game identity reused');
      await next.close();
      await conversation.refresh();
      gameCheck.dataset.result = 'passed';
    } catch (error) { gameCheck.dataset.result = String(error); }
  };
  document.body.prepend(gameCheck);
  await agent.mount(document.querySelector<HTMLElement>('#flower')!, conversation, { appearance: 'embedded', history: true });
  status.value = 'Ready';
  bridge.present();
} catch (error) {
  status.value = error instanceof Error ? error.message : String(error);
  document.body.dataset.failure = 'true';
  throw error;
}
