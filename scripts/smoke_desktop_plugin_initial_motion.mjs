import assert from 'node:assert/strict';
import path from 'node:path';

// Driver-only visual acceptance for a reviewed package. Observe actual styles at
// the child readiness boundary so automation latency cannot conceal a flash.
export async function verifyPluginInitialMotion(page, reportRoot, definitions) {
  await page.context().addInitScript(definitions => {
    window.__initialMotion = [];
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function(message, ...args) {
      if (message?.type === 'redevplugin.surface.app_ready') {
        const definition = definitions.find(item => document.querySelector(item.content) && document.querySelector(item.input));
        if (definition) {
          const sample = () => {
            const content = document.querySelector(definition.content);
            const style = getComputedStyle(content);
            return {
              theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
              opacity: style.opacity, transform: style.transform,
              controls: [...document.querySelectorAll(definition.controls)].map(node => {
                const value = getComputedStyle(node);
                return { background: value.backgroundColor, color: value.color, opacity: value.opacity };
              }),
              finiteMotion: document.getAnimations().filter(animation =>
                (animation instanceof CSSAnimation || animation instanceof CSSTransition)
                && animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime)).length,
            };
          };
          const evidence = { revision: message.context_revision, first: sample(), frames: [] };
          window.__initialMotion.push(evidence);
          const observe = () => {
            evidence.frames.push(sample());
            if (evidence.frames.length < 24) requestAnimationFrame(observe);
          };
          requestAnimationFrame(observe);
        }
      }
      return Reflect.apply(post, this, [message, ...args]);
    };
  }, definitions);
  const theme = await page.evaluate(() => window.redevenDesktopTheme.getSnapshot().source);
  const cases = [];
  try {
    for (const definition of definitions) for (const colorScheme of ['dark', 'light']) for (const delayed of [false, true]) {
      console.log(`[plugin-initial-motion] ${definition.name}: ${colorScheme}, module delay ${delayed}`);
      await page.evaluate(value => window.redevenDesktopTheme.setSource(value), colorScheme);
      await page.reload();
      await page.getByRole('tab', { name: 'Activity', exact: true }).filter({ visible: true }).evaluate(node => node.click());
      await page.locator('[aria-controls="redeven-plugin-switcher"]').filter({ visible: true }).first().press('ArrowDown');
      let release, intercepted = false, handled;
      const released = new Promise(resolve => { release = resolve; });
      const completed = new Promise(resolve => { handled = resolve; });
      let held;
      const requested = new Promise(resolve => { held = resolve; });
      const pattern = definition.modulePattern;
      const handler = async route => {
        if (!new URL(route.request().url()).hostname.endsWith('.localhost') || intercepted) return route.continue();
        intercepted = true; held();
        try { await released; await route.continue(); } finally { handled(); }
      };
      if (delayed) await page.route(pattern, handler);
      try {
        await page.locator('[data-plugin-panel-tile]').filter({ hasText: definition.name }).click();
        const surfaceWindow = page.locator('[data-redeven-plugin-activity-window="true"]').filter({ visible: true });
        await surfaceWindow.waitFor();
        let expectedTheme = colorScheme;
        if (delayed) {
          let timer;
          try { await Promise.race([requested, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Initial module was not intercepted')), 10000); })]); }
          finally { clearTimeout(timer); }
          assert.equal(await surfaceWindow.locator('[data-plugin-surface-opening]').count(), 1);
          assert.equal(await surfaceWindow.locator('iframe').evaluate(node => getComputedStyle(node).opacity), '0');
          expectedTheme = colorScheme === 'dark' ? 'light' : 'dark';
          await page.evaluate(value => window.redevenDesktopTheme.setSource(value), expectedTheme);
        }
        release();
        await surfaceWindow.locator('[data-plugin-surface-host][data-surface-instance-id]').waitFor();
        const iframe = await surfaceWindow.locator('iframe').elementHandle();
        const frame = await iframe.contentFrame();
        await frame.waitForFunction(() => window.__initialMotion?.some(entry => entry.frames.length === 24));
        const evidence = await frame.evaluate(() => window.__initialMotion);
        const presentation = evidence.at(-1);
        assert.equal(presentation.first.theme, expectedTheme);
        assert.equal(presentation.first.opacity, '1', 'initial content is fully visible');
        assert.equal(presentation.first.finiteMotion, 0, 'finite startup CSS motion is complete');
        assert.ok(presentation.first.controls.length >= 3, 'observe navigation, selector and search controls');
        for (const sample of presentation.frames) assert.deepEqual(sample, presentation.first, 'colors and content remain stable from readiness');
        const input = frame.locator(definition.input);
        await input.fill('retained draft');
        const identity = await surfaceWindow.locator('[data-plugin-surface-host]').getAttribute('data-surface-instance-id');
        for (const mode of ['Workbench', 'Activity']) await page.getByRole('tab', { name: mode, exact: true }).filter({ visible: true }).evaluate(node => node.click());
        assert.equal(await input.inputValue(), 'retained draft');
        assert.equal(await iframe.evaluate(node => node.isConnected), true);
        assert.equal(await surfaceWindow.locator('[data-plugin-surface-host]').getAttribute('data-surface-instance-id'), identity);
        await input.fill('');
        await page.screenshot({ path: path.join(reportRoot, `motion-${cases.length}-${colorScheme}.png`) });
        await surfaceWindow.getByRole('button', { name: 'Close', exact: true }).click();
        await surfaceWindow.waitFor({ state: 'detached' });
        cases.push({ name: definition.name, colorScheme, delayed, expectedTheme, presentation, retainedAcrossModes: true });
      } finally {
        release();
        if (intercepted) await completed;
        if (delayed) await page.unroute(pattern, handler);
      }
    }
    return cases;
  } finally { await page.evaluate(value => window.redevenDesktopTheme.setSource(value), theme); }
}
