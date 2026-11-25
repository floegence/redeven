import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createMarkdownParser } from '@floegence/floe-webapp-core/markdown';

const seed = Array.from({ length: 145 }, (_, row) => `**Step ${row + 1}**: ` +
  Array.from({ length: 10 }, (_, column) => `sample \`${row * 10 + column}\``).join(' ') + ' verified.').join('\n\n');

function streamingModel(markdownPan) {
  let flowing = false, count = 0, text = '', finish;
  const server = http.createServer(async (request, response) => {
    if (request.url === '/v1/models') { response.end(JSON.stringify({ data: [{ id: 'gpt-5-mini' }] })); return; }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const main = Boolean(JSON.parse(Buffer.concat(chunks)).tools?.length);
    response.setHeader('Content-Type', 'text/event-stream');
    const event = value => response.write(`data: ${JSON.stringify(value)}\n\n`);
    const item = { type: 'message', id: main ? 'answer' : 'title', role: 'assistant', status: 'in_progress', content: [] };
    const id = 'response-' + item.id;
    const append = delta => event({ type: 'response.output_text.delta', output_index: 0, content_index: 0, item_id: item.id, delta });
    const complete = answer => {
      item.status = 'completed'; item.content = [{ type: 'output_text', text: answer, annotations: [] }];
      event({ type: 'response.output_item.done', output_index: 0, item });
      event({ type: 'response.completed', response: { id, status: 'completed', output: [item], usage: { input_tokens: 200, output_tokens: Math.ceil(answer.length / 4) } } });
      response.end('data: [DONE]\n\n');
    };
    event({ type: 'response.created', response: { id, model: 'gpt-5-mini' } });
    event({ type: 'response.output_item.added', output_index: 0, item });
    if (!main) { append('Canvas test'); complete('Canvas test'); return; }
    text = seed + (markdownPan ? '\n\n| Action | Documentation |\n| --- | --- |\n' : ''); append(text);
    const timer = setInterval(() => {
      if (!flowing) return;
      const index = ++count;
      const delta = markdownPan ? [`| **Pass ${index}** | `, '[Documentation](', 'https://example.org/', 'reference/'.repeat(8), `${index}`, ') |\n'][(index - 1) % 6]
        : index % 12 === 1 ? `\n\n**Pass ${index}**: ` : index % 12 === 0 ? 'verified.' : `sample \`${index}\` `;
      text += delta; append(delta);
    }, 20);
    response.once('close', () => clearInterval(timer));
    finish = () => { clearInterval(timer); complete(text); };
  });
  return { server, stream: () => { flowing = true; }, finish: () => finish(), count: () => count, text: () => text };
}

export async function qualifyFlowerPan({ open, origin, fixtureHome, report, measure, pan, markdownPan = false }) {
  const provider = streamingModel(markdownPan);
  provider.server.listen(0, '127.0.0.1');
  await once(provider.server, 'listening');
  const api = async (route, method = 'GET', body) => {
    const response = await fetch(new URL('/_redeven_proxy/api/' + route, origin), { method, headers: { 'Content-Type': 'application/json', Origin: new URL(origin).origin }, body: JSON.stringify(body) });
    const result = await response.json();
    assert(response.ok && result.ok, `${method} ${route}: ${JSON.stringify(result)}`);
    return result.data;
  };
  try {
    const model = 'fixture/gpt-5-mini';
    await api('ai/provider_bundle', 'PUT', { model_profile: { current_model_id: model, providers: [{ id: 'fixture', name: 'Pan qualification', type: 'openai', base_url: `http://127.0.0.1:${provider.server.address().port}/v1`, models: [{ model_name: 'gpt-5-mini', input_modalities: ['text'], context_window: 128000, max_output_tokens: 32768 }] }] }, provider_api_key_patches: [{ provider_id: 'fixture', api_key: 'fixture' }], web_search_provider_key_patches: [] });
    const thread = (await api('ai/threads', 'POST', { client_request_id: 'pan-thread', title: 'Pan test', model_id: model, permission_type: 'readonly', working_dir: fixtureHome })).thread.thread_id;
    const route = 'ai/threads/' + thread;
    const layout = await api('workbench/layout/snapshot');
    await api('workbench/layout', 'PUT', { base_revision: layout.revision, widgets: [
      { widget_id: 'pan-flower', widget_type: 'redeven.ai', x: 180, y: 150, width: 1040, height: 720, z_index: 2 },
      { widget_id: 'pan-files', widget_type: 'redeven.files', x: 1280, y: 180, width: 580, height: 590, z_index: 1 },
    ] });
    const { page, problems } = await open();
    await page.locator('nav button[data-floe-bar-key="ai"]:visible').first().click();
    await page.locator(`[data-thread-id="${thread}"]:visible button`).first().click();
    const editor = `[data-flower-selected-thread-id="${thread}"] .flower-composer textarea:visible`;
    await page.locator(editor).first().fill('Retained pan draft');
    await page.getByRole('tab', { name: 'Workbench', exact: true }).first().click();
    const host = page.locator('[data-flower-workbench-host]');
    await host.locator(editor).waitFor();
    await page.waitForTimeout(1500);
    const content = host.locator('.flower-chat-md-content').last();
    const point = await page.locator('[data-floe-workbench-canvas-frame]').evaluate(frame => {
      const bounds = frame.getBoundingClientRect();
      for (let top = bounds.top + 70; top < bounds.bottom - 160; top += 20) {
        for (let left = Math.max(bounds.left + 40, 350); left < bounds.right - 600; left += 20) {
          const hit = globalThis.document.elementFromPoint(left, top);
          if (frame.contains(hit) && hit.closest('.floe-infinite-canvas') && !hit.closest('.workbench-widget,button,[data-floe-canvas-interactive]')) return { x: left, y: top };
        }
      }
      throw Error('No exposed canvas for the held drag');
    });
    const drag = async (phase, finish = false) => {
      let providerDeltas;
      await page.mouse.move(point.x, point.y);
      await measure(page, phase, async () => {
        await page.mouse.down();
        const before = provider.count();
        const completion = finish ? setTimeout(provider.finish, 4000) : undefined;
        try {
          await pan(page, point);
          await page.mouse.move(point.x, point.y);
        } finally {
          clearTimeout(completion);
          providerDeltas = provider.count() - before;
          await page.mouse.up();
        }
      });
      const sample = report.samples.at(-1);
      sample.providerDeltas = providerDeltas;
      assert(!sample.heldTrace.interruptions.some(event => ['blur', 'pointercancel', 'visibilitychange', 'lostpointercapture'].includes(event.kind) && event.time < sample.heldTrace.pointerUp), `${phase}: interrupted gesture`);
      assert.equal(await host.locator(editor).inputValue(), 'Retained pan draft');
    };
    await drag('idle');
    await api(route + '/turns', 'POST', { storage_generation: (await api('ai/storage-generation')).storage_generation, client_request_id: 'pan-turn', input: { text: 'Generate a formatted benchmark log.' } });
    await host.getByText('Step 145', { exact: true }).waitFor();
    await drag('running-quiet');
    await content.evaluate(root => {
      const times = globalThis.flowerPanUpdates = [];
      new globalThis.MutationObserver(() => times.push(performance.now())).observe(root, { subtree: true, childList: true, characterData: true });
    });
    provider.stream();
    for (let round = 1; round <= 3; round++) {
      await drag('stream-' + round);
      const sample = report.samples.at(-1);
      sample.heldUpdates = await page.evaluate(({ pointerDown, pointerUp }) => globalThis.flowerPanUpdates.filter(time => time > pointerDown && time < pointerUp), sample.heldTrace);
      assert(sample.providerDeltas >= 540, 'Stream did not maintain the offered workload');
      for (let start = sample.heldTrace.pointerDown; start + 1000 < sample.heldTrace.pointerUp; start += 1000) assert(sample.heldUpdates.some(time => time >= start && time < start + 1000), 'Visible output stopped during pan');
    }
    await drag('completion', true);
    const detail = await api(route);
    assert.equal(detail.current.last_outcome, 'completed');
    if (markdownPan) {
      const html = createMarkdownParser({ breaks: false }).parse(provider.text());
      const complete = await content.evaluate((node, expected) => {
        const template = globalThis.document.createElement('template'); template.innerHTML = expected;
        const values = root => Array.from(root.querySelectorAll('p, th, td, a'), item => [item.tagName, item.textContent, item.getAttribute('href')]);
        return JSON.stringify(values(template.content)) === JSON.stringify(values(node));
      }, html);
      assert(complete, 'Final Markdown table, links or retained prose differs from the complete source');
    } else assert.deepEqual((await content.locator('p').allTextContents()).map(line => line.trimEnd()), provider.text().trimEnd().split('\n\n').map(line => line.replaceAll('**', '').replaceAll('`', '').trimEnd()));
    assert.deepEqual(problems.page, []);
  } finally {
    provider.server.closeAllConnections();
    await new Promise(resolve => provider.server.close(resolve));
  }
}
