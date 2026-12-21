import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { recordWorkbenchSample } from '../workbenchFrameBudget.mjs';

export async function prepareWorkbenchFrameFixture(page, fixtureHome, pressure = false) {
  await Promise.all(Array.from({length: 120}, (_, index) => writeFile(path.join(fixtureHome, `bench-${String(index).padStart(3, '0')}.txt`), 'fixture')));
  await Promise.all(Array.from({length: 180}, (_, index) => mkdir(path.join(fixtureHome, `project-${String(index).padStart(3, '0')}`))));
  const previewName = 'qualification.md';
  const previewPath = path.join(fixtureHome, previewName);
  const previewRows = pressure ? 1300 : 720;
  const rows = Array.from({length: previewRows}, (_, index) => `| ${index} | **Application** | \`ready\` |`);
  await writeFile(previewPath, ['| ID | Component | Status |', '| --- | --- | --- |', ...rows].join('\n'));
  const threadId = await page.evaluate(async ({ previewPath, previewName, pressure }) => {
    const url = '/_redeven_proxy/api/workbench/layout';
    const snapshot = await (await fetch(`${url}/snapshot`)).json();
    const types = [...Array(9).fill('files'), ...Array(4).fill('terminal'), ...(pressure ? ['terminal', 'terminal', 'git-diff', 'codespaces'] : []), 'ports', 'preview', 'preview', 'preview', 'preview', 'monitor'];
    const widgets = types.map((type, index) => ({
      widget_id: `widget-frame-${index}`, widget_type: `redeven.${type}`,
      x: pressure ? 120 + index % 6 * 1080 : 200 + index % 5 * 950,
      y: pressure ? 120 + Math.floor(index / 6) * 920 : 180 + Math.floor(index / 5) * 3480,
      width: 890, height: type === 'files' ? 3420 : 710, z_index: index + 1,
    }));
    const sticky_notes = pressure ? ['tab', 'ruled'].map((material, index) => ({ id: `note-${index}`, material, x: 180 + 500 * index, y: 300, width: 350, height: 460, body: 'Qualification' })) : [];
    const annotations = pressure ? Array.from({length: 9}, (_, index) => ({ id: `text-${index}`, x: 300 * index, y: 80, width: 680, height: 60, text: 'Workbench qualification' })) : [];
    const background_layers = pressure ? ['frame', 'solid', 'hatched'].map((material, index) => ({ id: `layer-${index}`, material, x: 100 + 1000 * index, y: 150, width: 1080, height: 1140, opacity: 0.7 })) : [];
    const response = await fetch(url, {method: 'PUT', headers: {'Content-Type':'application/json'}, body: JSON.stringify({base_revision:snapshot.data.revision, widgets, sticky_notes, annotations, background_layers})});
    if (!response.ok) throw Error(await response.text());
    for (const widget of widgets.filter(item => item.widget_type === 'redeven.preview')) {
      const state = await fetch(`/_redeven_proxy/api/workbench/widgets/${widget.widget_id}/state`, {
        method: 'PUT', headers: {'Content-Type':'application/json'}, body: JSON.stringify({base_revision:0, widget_type:widget.widget_type, state: {kind:'preview', item:{id:previewPath, type:'file', path:previewPath, name:previewName}}}),
      });
      if (!state.ok) throw Error(await state.text());
    }
    const request = async (route, method, body) => {
      const result = await fetch(`/_redeven_proxy/api/ai/${route}`, { method, headers: {'Content-Type':'application/json'}, body: JSON.stringify(body) });
      const json = await result.json();
      if (!result.ok || !json.ok) throw Error(JSON.stringify(json));
      return json.data;
    };
    const model = { model_name: 'local', input_modalities: ['text'], context_window: 128000, max_output_tokens: 8192 };
    const provider = { id: 'fixture', name: 'Local fixture', type: 'openai', base_url: `${globalThis.location.origin}/unused-fixture`, models: [model] };
    await request('provider_bundle', 'PUT', {
      model_profile: { current_model_id: 'fixture/local', providers: [provider] },
      provider_api_key_patches: [{ provider_id: 'fixture', api_key: 'fixture' }], web_search_provider_key_patches: [],
    });
    const created = await request('threads', 'POST', {client_request_id:'frame-qualification', title:'Frame qualification'});
    return created.thread.thread_id;
  }, {previewPath, previewName, pressure});
  await page.reload();
  return { threadId, previewRows };
}

export async function measureZoom(page, input, report, visit, source) {
  const frame = page.locator('[data-floe-workbench-canvas-frame]');
  for (const direction of ['in', 'out']) {
    const point = await frame.evaluate((element, { source, direction }) => {
      const viewport = element.querySelector('.floe-infinite-canvas__viewport');
      const hud = globalThis.document.querySelector('.workbench-hud__scale');
      const bounds = element.getBoundingClientRect();
      const x = Math.round(bounds.left + bounds.width / 2);
      const y = Math.round(bounds.top + 26);
      const widget = globalThis.document.elementFromPoint(x, y)?.closest('.workbench-widget');
      if (!element.contains(widget)) throw Error('zoom target is not a visible widget');
      const scale = () => new globalThis.DOMMatrixReadOnly(viewport.style.transform).a;
      const trace = { source, direction, times: [], inputs: [], changes: [], initialScale: scale(),
        initialWidth: widget.getBoundingClientRect().width, label: hud.textContent };
      const target = source === 'wheel' ? element : hud.closest('.workbench-hud').querySelector('[aria-label="Zoom ' + direction + '"]');
      const eventType = source === 'wheel' ? 'wheel' : 'click';
      const record = event => {
        if (event.isTrusted) trace.inputs.push({ time: event.timeStamp, delta: event.deltaY });
      };
      target.addEventListener(eventType, record, { capture: true, passive: true });
      let raf;
      let wheelFrame;
      const readCamera = stamp => {
        const last = trace.changes.at(-1);
        // A second observation in this frame cannot confirm presentation.
        if (last && last.frame < stamp && last.afterFrame === undefined) {
          last.confirmedFrame = stamp;
          last.afterFrame = performance.now();
        }
        const current = scale();
        if (current !== (last?.scale ?? trace.initialScale)) {
          if (last?.frame === stamp) last.scale = current;
          else trace.changes.push({ scale: current, frame: stamp });
        }
        if (trace.label !== hud.textContent) {
          trace.label = hud.textContent;
          trace.labelAt = performance.now();
        }
      };
      // The continuous sampler is usually registered before Floe's wheel rAF.
      // Observe again after the canvas handler, without counting another frame.
      const afterWheel = () => {
        wheelFrame ??= globalThis.requestAnimationFrame(stamp => {
          wheelFrame = undefined;
          readCamera(stamp);
        });
      };
      if (source === 'wheel') element.addEventListener('wheel', afterWheel, { passive: true });
      const sample = stamp => {
        trace.times.push(stamp);
        readCamera(stamp);
        raf = globalThis.requestAnimationFrame(sample);
      };
      globalThis.finishZoom = () => {
        globalThis.cancelAnimationFrame(raf);
        if (wheelFrame !== undefined) globalThis.cancelAnimationFrame(wheelFrame);
        element.removeEventListener('wheel', afterWheel);
        target.removeEventListener(eventType, record, true);
        delete globalThis.finishZoom;
        return { ...trace, finalWidth: widget.getBoundingClientRect().width };
      };
      return new Promise(resolve => globalThis.requestAnimationFrame(stamp => {
        sample(stamp);
        if (source === 'wheel') return resolve({ x, y });
        const box = target.getBoundingClientRect();
        resolve({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
      }));
    }, { source, direction });
    if (source === 'wheel') {
      // Dispatch independently of renderer acknowledgements to expose input backlog.
      const pending = [];
      for (let tick = 0; tick < 12; tick++) {
        if (tick) await delay(32);
        pending.push(input.send('Input.dispatchMouseEvent', {
          type: 'mouseWheel', ...point, deltaX: 0, deltaY: direction === 'in' ? -22 : 22,
        }));
      }
      await Promise.all(pending);
    } else {
      await page.mouse.click(point.x, point.y);
    }
    await page.waitForTimeout(1250);
    const trace = await page.evaluate(() => globalThis.finishZoom());
    const result = recordWorkbenchSample(report, { name: 'zoom', visit }, trace);
    console.log('zoom', visit, source, direction, { passed: result.passed, minimumFps: result.minimumFps,
      p95Ms: result.p95Ms, maxMs: result.maxMs, inputs: trace.inputs.length, changes: trace.changes.length, zoom: result.zoom });
  }
}
