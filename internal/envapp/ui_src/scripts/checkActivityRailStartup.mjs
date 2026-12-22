import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createBuiltDistServer, createBuiltDistTLS, trustBuiltDistWebTransport } from './checkPackagedRenderer.mjs';

const environment = 'env_built_dist_shell';
const pin = 'instance:plugini_built_renderer';
const pinID = `redeven.app.activity:${encodeURIComponent(pin)}`;
const order = ['files', pinID, 'ai', 'terminal', 'automation', 'monitor', 'ports', 'applications', 'docs', 'projects', 'apps'];
const preferences = mixed => ({
  activity: {revision: 1, value: {order: ['dashboard', ...order], hidden: ['codespaces', 'containers', 'tessiven']}},
  workbench: {revision: 1, value: {order: [], hidden: []}},
  plugin_pins: {revision: 1, value: {activity: mixed ? [pin, 'instance:missing-1', 'instance:missing-2', 'instance:missing-3'] : [pin], workbench: [pin]}},
});
const tls = await createBuiltDistTLS();
const access = Promise.withResolvers(), catalog = Promise.withResolvers();
const benchmark = process.argv.includes('--benchmark');
let browser, server, baseline;
try {
  server = await createBuiltDistServer({ accessReady: true, pluginInitiallyInstalled: true, tls, renewPeerOnConnect: true, personalUI:preferences(false),
    handleRequest: async (_request, _response, url) => {
      if (!benchmark && url.pathname === '/api/local/access/status') await access.promise;
      if (!benchmark && url.pathname === '/_redevplugin/api/plugins/catalog/query') await catalog.promise;
      return false;
    },
  });
  if (benchmark && process.env.REDEVEN_RAIL_BASELINE) baseline = await createBuiltDistServer({ accessReady: true,
    pluginInitiallyInstalled: true, tls, renewPeerOnConnect: true, assetDirectory: process.env.REDEVEN_RAIL_BASELINE });
  browser = await chromium.launch({ args: [`--ignore-certificate-errors-spki-list=${tls.certificateSPKIHash}`] });
  const results = new Map();
  async function measure(build, runtime, scenario = 'ready') {
    const context = await browser.newContext({ viewport: { width: 1543, height: 976 }, locale: 'en-US' });
    const identity = Promise.withResolvers();
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      await trustBuiltDistWebTransport(page, tls);
      if (scenario === 'unknown') await page.route('**/api/local/access/status', async route => { await identity.promise; await route.continue(); });
      if (scenario === 'locked') await page.route('**/api/local/access/status', route => route.fulfill({ json: { password_required: true, unlocked: false } }));
      await page.addInitScript(({ environment, benchmark, scenario }) => {
        if (scenario === 'unknown') {
          sessionStorage.setItem('redeven_env_public_id', 'previous');
          localStorage.setItem('redeven.app-dock-pins:previous', JSON.stringify({ schemaVersion: 2, activityInventoryKeys: ['instance:previous-target'], workbenchInventoryKeys: [] }));
          const read = Storage.prototype.getItem;
          globalThis.previousPlacementReads = [];
          Storage.prototype.getItem = function (key) {
            if (key.includes('previous') && (key.includes('plugin-dock-pins') || key.includes('navigation-placement'))) globalThis.previousPlacementReads.push(key);
            return read.call(this, key);
          };
        } else globalThis.redevenDesktopSessionContext = {
          getSnapshot: () => ({ local_environment_id: 'local', renderer_storage_scope_id: 'local', target_route: 'local_host', target_kind: 'local_environment', session_source: 'local_runtime', env_public_id: environment }),
          notifyAppReady: ({ state }) => { globalThis.envAppReady = state; },
        };
        localStorage.setItem('redeven_envapp_desktop_view_mode', 'activity');
        if (benchmark) {
          const record = JSON.stringify({ version: 1, target: { kind: 'builtin', page: 'terminal' }, recentBuiltins: ['terminal'] });
          for (const scope of ['env_local', environment]) localStorage.setItem(`redeven-envapp:${scope}-activity-navigation:local`, record);
        }
        const trace = globalThis.railTrace = { edges: {}, orders: [], mainLeft: [], timing: {} };
        const sampleFrame = () => {
          const doc = globalThis.document;
          const main = doc.querySelector('[data-floe-shell-slot="main"]')?.getBoundingClientRect();
          if (main?.width) {
            trace.timing.main ??= performance.now();
            if (trace.mainLeft.at(-1) !== main.left) trace.mainLeft.push(main.left);
          }
          const buttons = [...doc.querySelectorAll('nav[data-floe-shell-slot="activity-bar"] > :first-child button[data-floe-bar-key]')];
          if (buttons.length) {
            const ids = buttons.map(button => button.dataset.floeBarKey).join(',');
            if (trace.orders.at(-1) !== ids) trace.orders.push(ids);
            for (const button of buttons) {
              const key = button.dataset.floeBarKey, top = button.getBoundingClientRect().top;
              const edges = trace.edges[key] ??= [top, top];
              edges[0] = Math.min(edges[0], top); edges[1] = Math.max(edges[1], top);
              if (key === 'files' && !button.disabled && button.checkVisibility({ visibilityProperty: true })) {
                if (trace.timing.files === undefined) {
                  trace.timing.files = performance.now();
                  if (benchmark) {
                    trace.alreadySelected = button.getAttribute('aria-pressed') === 'true';
                    button.click();
                  }
                }
                if (button.getAttribute('aria-pressed') === 'true') trace.timing.selected ??= performance.now();
              }
            }
          }
          globalThis.requestAnimationFrame(sampleFrame);
        };
        globalThis.requestAnimationFrame(sampleFrame);
      }, { environment, benchmark, scenario });
      const entry = new URL('_redeven_proxy/env/', runtime.baseURL).href;
      const item = id => page.locator(`nav [data-floe-bar-key="${id}"]`);
      for (const cycle of scenario === 'ready' || scenario === 'mixed' ? ['cold', 'reload'] : ['cold']) {
        if (cycle === 'cold') await page.goto(entry, { waitUntil: 'domcontentloaded' });
        else await page.reload({ waitUntil: 'domcontentloaded' });
        if (scenario === 'unknown') {
          await page.waitForFunction(() => globalThis.railTrace.timing.main);
          assert.deepEqual(await page.evaluate(() => globalThis.railTrace.orders), [], 'do not present previous environment pins');
          identity.resolve();
        }
        if (cycle === 'cold' && scenario === 'ready' && !benchmark) {
          await page.waitForFunction(() => globalThis.railTrace.timing.main);
          assert.deepEqual(await page.evaluate(() => globalThis.railTrace.orders), []);
          access.resolve();
        }
        if (scenario === 'locked') {
          await page.locator('input[type="password"]').waitFor();
          assert.equal(await item(pinID).count(),0); assert.deepEqual(runtime.pluginRequests,[]); continue;
        }
        await page.waitForFunction(() => globalThis.railTrace?.timing.files);
        if (!benchmark) {
          const trigger = await item(pinID).elementHandle();
          if (cycle === 'cold' && scenario === 'ready') {
            const first = await page.evaluate(() => globalThis.railTrace.orders[0]);
            assert.equal(first, [...order, 'activity-more'].join(','), 'first presented order must be the saved order');
            assert.equal(await item(pinID).isDisabled(), true);
            await item('monitor').click();
            await page.locator('[data-floe-keep-alive-view="monitor"]:visible').waitFor();
            assert.equal(await item(pinID).isDisabled(), true, 'using a built-in must not wait for catalog');
            catalog.resolve();
          }
          if (scenario === 'locked') {
            await page.locator('input[type="password"]').waitFor();
            await page.waitForFunction(() => globalThis.envAppReady === 'access_gate_interactive');
            assert.equal(await item('ai').isDisabled(), true);
            assert.deepEqual(runtime.pluginRequests, []);
          } else if (scenario === 'offline') {
            await page.locator('nav button[aria-label*="unavailable"]').waitFor();
            await item('monitor').click();
            await page.locator('[data-floe-keep-alive-view="monitor"]:visible').waitFor();
          } else await page.locator('nav button[aria-label="Fixture Plugin"]').waitFor();
          if (scenario === 'ready') await page.waitForFunction(() => globalThis.envAppReady === 'runtime_connected');
          assert.equal(await item(pinID).isEnabled(), scenario !== 'locked' && scenario !== 'offline');
          assert.ok(await item(pinID).evaluate((element, original) => element === original, trigger));
          if (scenario === 'ready' && cycle === 'cold') {
            // Start from Monitor and alternate real destinations. A swallowed click
            // must fail even if the rail itself never changes order or geometry.
            for (const [id, dx, dy] of [['files', 3, 4], ['monitor', -12, 1], ['files', 0, -7]]) {
              const button = item(id);
              const box = await button.boundingBox();
              const x = box.x + box.width / 2, y = box.y + box.height / 2;
              await page.mouse.move(x, y);
              await page.mouse.down();
              await page.mouse.move(x + dx, y + dy);
              await page.mouse.up();
              assert.equal(await button.getAttribute('aria-pressed'), 'true', `${id} must accept a click with drift (${dx}, ${dy})`);
              await page.locator(`[data-floe-keep-alive-view="${id}"]:visible`).waitFor();
            }
          }
          const trace = await page.evaluate(() => globalThis.railTrace);
          if (scenario === 'mixed') {
            const missing = page.locator('nav [data-floe-bar-key*="missing-"]');
            assert.equal(await missing.count(), 0, 'missing exact pins must not leave an actionable slot');
            assert.equal(await item('apps').count(), 1);
          }
          const correcting = scenario === 'mixed' && cycle === 'cold';
          if (!correcting) assert.deepEqual(trace.orders, [[...order, 'activity-more'].join(',')]);
          for (const [key, [min, max]] of Object.entries(trace.edges)) {
            if (!correcting || order.includes(key)) assert.equal(max - min, 0, `${cycle} ${key} moved`);
          }
          if (scenario === 'unknown') {
            assert.deepEqual(trace.mainLeft, [48], 'reserved gutter must match the presented bar');
            assert.deepEqual(await page.evaluate(() => globalThis.previousPlacementReads), [], 'leave previous environment records untouched');
          }
          if (cycle === 'reload') {
            await item('terminal').focus();
            await page.keyboard.press('Alt+Shift+ArrowDown');
            await page.waitForFunction(() => globalThis.railTrace.orders.length > 1);
            assert.equal(await item('terminal').evaluate(element => element === globalThis.document.activeElement), true);
          }
          console.log(`PASS ${scenario}/${cycle}: stable button geometry, identity and readiness`);
        }
        if (benchmark) {
          await page.waitForFunction(() => globalThis.railTrace.timing.selected);
          assert.equal(await page.evaluate(() => globalThis.railTrace.alreadySelected), false);
          await page.locator('nav button[aria-label="Fixture Plugin"]').waitFor();
        }
        const key = `${build}/${cycle}`;
        if (!results.has(key)) results.set(key, []);
        results.get(key).push(await page.evaluate(() => globalThis.railTrace.timing));
      }
    } finally { identity.resolve(); await context.close(); }
  }
  for (let sample = 0; sample < (benchmark ? Number(process.env.REDEVEN_RAIL_SAMPLES ?? 20) : 1); sample++) {
    const builds = baseline ? [['before', baseline], ['after', server]] : [['current', server]];
    for (const [build, runtime] of (sample % 2 ? builds.reverse() : builds)) await measure(build, runtime);
  }
  if (!benchmark) for (const scenario of ['unknown', 'locked', 'offline', 'mixed']) {
    const isolated = await createBuiltDistServer({ tls, accessReady: true, pluginInitiallyInstalled: true, renewPeerOnConnect: scenario === 'mixed', personalUI:preferences(scenario==='mixed'),
      handleRequest: (_request, response, url) => {
        if (scenario !== 'offline' || url.pathname !== '/_redevplugin/api/plugins/catalog/query') return false;
        response.writeHead(503, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ ok: false, error: { code: 'PLUGIN_RUNTIME_UNAVAILABLE', message: 'Directory offline' } }));
        return true;
      },
    });
    try { await measure(scenario, isolated, scenario); } finally { await isolated.close(); }
  }
  for (const [cycle, timings] of results) {
    const summary = Object.fromEntries((benchmark ? ['main', 'files', 'selected'] : ['main', 'files']).map(key => {
      const values = timings.map(time => time[key]).sort((left, right) => left - right);
      return [key, [0.5, 0.95].map(percentile => Math.round(values[Math.ceil(values.length * percentile) - 1]))];
    }));
    console.log(`${cycle} n=${timings.length} p50/p95 ms`, summary);
  }
} finally { access.resolve(); catalog.resolve(); await browser?.close(); await baseline?.close(); await server?.close(); await tls.cleanup(); }
