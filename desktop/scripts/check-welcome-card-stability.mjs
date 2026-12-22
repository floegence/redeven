import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { openWelcomeCardPreview } from './welcome-card-preview.mjs';

const { output, server, browser } = await openWelcomeCardPreview('welcome-card-stability-acceptance');
const report = { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  engine: browser.browserType().name(), version: browser.version(),
  pid: process.pid, url: server.resolvedUrls.local[0], state: server.config.cacheDir, output, cases: [], errors: [], failures: [] };
try {
  const load = path => server.ssrLoadModule(fileURLToPath(new URL(path, import.meta.url)));
  const { mixedEnvironmentFixture } = await load('../src/testSupport/mixedEnvironmentFixture.ts');
  const { buildDesktopWelcomeSnapshot } = await load('../src/main/desktopWelcomeState.ts');
  const { DesktopWelcomeRuntimeHealthStore, desktopWelcomeOnlineRuntimeHealth } = await load('../src/main/desktopWelcomeRuntimeHealth.ts');
  const { RUNTIME_SERVICE_COMPATIBILITY_EPOCH } = await load('../src/shared/runtimeService.ts');
  for (const [kind, locale, width, font, hasTouch, reducedMotion] of [
    ['local_environment', 'zh-CN', 1256, 16, false, 'no-preference'],
    ['ssh_environment', 'en-US', 1256, 16, false, 'no-preference'],
    ['local_environment', 'de-DE', 653, 20, false, 'reduce'],
    ['local_environment', 'zh-CN', 390, 16, true, 'no-preference'],
  ]) {
    const { inputs } = mixedEnvironmentFixture({ linkKind: kind });
    // Keep eight registrations while one Cloud directory record arrives late.
    inputs.preferences.local_environment.created_at_ms = 1;
    inputs.preferences.saved_runtime_targets.forEach((target, i) => { target.created_at_ms = 1000 + i; });
    for (const presence of Object.values(inputs.managedRuntimePresenceByTargetID)) {
      presence.runtime_service.compatibility_epoch = RUNTIME_SERVICE_COMPATIBILITY_EPOCH;
    }
    const owner = Object.values(inputs.managedRuntimePresenceByTargetID).find(p => p.runtime_service.bindings.cloud_link.state === 'linked');
    const snapshot = (phase, catalog = true) => {
      const state = structuredClone(inputs);
      if (!catalog) state.controlPlanes[0].environments.shift();
      const bindings = state.managedRuntimePresenceByTargetID[owner.target_id].runtime_service.bindings;
      if (phase === 'unbound') {
        bindings.cloud_link = { state: 'unbound', remote_enabled: false };
        return buildDesktopWelcomeSnapshot(state);
      }
      const binding = bindings.cloud_link;
      binding.connection_state = phase;
      binding.cloud = { enabled: true, connection_state: phase, approval_state: phase === 'authorization_required' ? 'revoked' : 'approved',
        association_revision: 1, route_revision: 1, route: { kind: 'direct' } };
      return buildDesktopWelcomeSnapshot(state);
    };
    const pending = snapshot('unbound', false);
    const connecting = snapshot('connecting', false);
    const retrying = snapshot('retrying');
    const connected = snapshot('connected');
    const denied = snapshot('authorization_required');
    const context = await browser.newContext({ viewport: { width, height: 610 }, hasTouch, reducedMotion, colorScheme: hasTouch ? 'dark' : 'light' });
    const page = await context.newPage();
    page.on('pageerror', error => report.errors.push(error.message));
    await page.addInitScript(({ pending, locale }) => {
      window.settingsFixtureSnapshot = pending;
      const language = { preference: locale, resolved_locale: locale, source: 'explicit', system_candidates: [] };
      window.redevenDesktopLanguage = { getSnapshot: () => language, setPreference: () => language, subscribe: () => () => {} };
    }, { pending, locale });
    await page.goto(new URL('environment-settings.html', report.url).href);
    await page.locator('[data-environment-group]').first().waitFor();
    const measurements = await page.evaluate(async ({ pending, connecting, retrying, connected, denied, id, font, reducedMotion }) => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const check = (condition, label) => { if (!condition) throw new Error(label); };
      const library = document.querySelector('.redeven-environment-library');
      const viewport = library.closest('.redeven-welcome-surface');
      const nodes = () => [...library.querySelectorAll('[data-environment-group]')];
      const card = nodes().find(node => node.dataset.environmentGroup === id);
      document.documentElement.style.fontSize = font + 'px';
      await document.fonts.ready;
      await frame(); await frame(); await frame();
      const publish = snap => window.settingsFixture.publish(structuredClone(snap));
      const tabs = () => card.querySelectorAll('[role=tab]');
      const baseline = nodes();
      const read = node => {
        const owner = node.querySelector('[role=tabpanel]:not([aria-hidden=true])');
        const box = node.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height, owner.querySelector('h3').getBoundingClientRect().y,
          owner.querySelector('.redeven-environment-owner-footer').getBoundingClientRect().y,
          owner.querySelector('.redeven-split-action-primary button').getBoundingClientRect().y];
      };
      const initial = baseline.map(read);
      let maxDrift = 0, frames = 0;
      const sample = () => {
        const current = nodes();
        check(current.length === baseline.length && current.every((node, i) => node === baseline[i]), 'changed registration order or identity');
        current.forEach((node, i) => read(node).forEach((value, j) => {
          maxDrift = Math.max(maxDrift, Math.abs(value - initial[i][j]));
        }));
        frames++;
      };
      check(!tabs().length, 'begin with a single registration');
      publish(connecting); await frame(); sample();
      check(!tabs().length, 'no Cloud perspective before directory sync');
      for (const snap of [retrying, connected, denied, retrying, connected]) {
        publish(snap);
        sample();
        for (let i = 0; i < 4; i++) { await frame(); sample(); }
        check(tabs().length === 2, 'missing Cloud perspective');
      }
      tabs()[1].focus({ preventScroll: true }); tabs()[1].click(); await frame();
      check(tabs()[1].getAttribute('aria-selected') === 'true', 'Cloud not selected');
      const checkPerspective = () => {
        const painted = [...card.querySelectorAll('[role=tabpanel]')]
          .filter(panel => getComputedStyle(panel).visibility === 'visible' && Number(getComputedStyle(panel).opacity) > 0);
        check(painted.length === 1 && painted[0].id === tabs()[1].getAttribute('aria-controls'), 'overlapping perspective text');
      };
      checkPerspective();
      for (const snap of [retrying, denied, connected]) {
        publish(snap); await frame(); sample(); checkPerspective();
        check(document.activeElement === tabs()[1], 'lost focus during recovery');
      }
      tabs()[0].click(); publish(pending);
      for (let i = 0; i < 18; i++) { await frame(); sample(); }
      check(maxDrift < .5, 'Cloud refresh moved the grid by ' + maxDrift + 'px');
      viewport.scrollTop = viewport.scrollHeight;
      const scroll = viewport.scrollTop;
      check(scroll > 0, 'expected a scrollable library');
      publish(retrying);
      for (let i = 0; i < 6; i++) await frame();
      check(viewport.scrollTop === scroll, 'offscreen association scrolled the viewport');
      viewport.scrollTop = 0;
      await frame(); await frame();

      const expanded = structuredClone(retrying);
      expanded.environments.find(entry => entry.id === id).managed_runtime_placement = {
        kind: 'container_process', container_label: 'Development', container_id: 'fixture', container_engine: 'docker',
      };
      const grid = card.closest('.redeven-environment-grid');
      const height = () => card.getBoundingClientRect().height;
      const start = height();
      let end, middle;
      publish(expanded); await Promise.resolve();
      const motion = grid.getAnimations()[0];
      if (reducedMotion === 'reduce') {
        end = height();
        check(!motion && end > start, 'reduced motion must settle immediately');
        publish(retrying); await Promise.resolve();
      } else {
        check(motion, 'missing row transition');
        motion.pause();
        const duration = motion.effect.getTiming().duration;
        motion.currentTime = duration;
        end = height();
        motion.currentTime = duration / 4;
        middle = height();
        check(middle > start && middle < end, 'no intermediate row height');
        const bottom = read(card)[5] - read(card)[1];
        const index = baseline.indexOf(card);
        check(Math.abs(bottom - (initial[index][5] - initial[index][1]) - (middle - start)) < .5, 'footer detached from card');
        publish(retrying); await Promise.resolve();
        check(Math.abs(height() - middle) < .5, 'interrupted height jumped');
        await Promise.all(grid.getAnimations().map(animation => animation.finished));
      }
      check(Math.abs(height() - start) < .5, 'reversal left a stale track');

      const pinned = structuredClone(retrying);
      pinned.environments.find(entry => entry.id === id).pinned = true;
      const neighbor = baseline.find(node => node !== card);
      const top = neighbor.getBoundingClientRect().top;
      publish(pinned); await Promise.resolve();
      check(library.querySelectorAll('.redeven-environment-grid').length === 2, 'missing pinned section');
      const shifts = neighbor.getAnimations().filter(animation => animation.effect.getKeyframes().some(frame => frame.translate));
      if (reducedMotion === 'reduce') check(!shifts.length, 'unexpected pin animation');
      else {
        check(shifts.length === 1 && Math.abs(neighbor.getBoundingClientRect().top - top) < .5, 'pinning jumped a neighbor');
        await shifts[0].finished;
      }
      check(neighbor.getBoundingClientRect().top > top, 'pinning did not settle');
      return { frames, maxDrift, scroll, start, middle, end };
    }, { pending, connecting, retrying, connected, denied, id: owner.environment_id, font, reducedMotion });
    report.cases.push({ kind, locale, width, font, hasTouch, reducedMotion, ...measurements });
    await context.close();
  }
  for (const linkKind of ['local_environment', 'ssh_environment']) {
    const { inputs } = mixedEnvironmentFixture({ linkKind, savedLocalLink: linkKind === 'local_environment' });
    const store = new DesktopWelcomeRuntimeHealthStore(() => {});
    const coldStart = buildDesktopWelcomeSnapshot({ ...inputs, ...store.snapshot() });
    const targets = Object.values(inputs.managedRuntimePresenceByTargetID).map(presence => ({
      key: presence.target_id, environment_id: presence.environment_id,
      slot: presence.kind === 'local_environment' ? 'local_environment' : 'runtime_target', auto_refresh_enabled: true,
      checking_health: { status: 'offline', source: 'local_runtime_probe', checked_at_unix_ms: 0 },
      probe: async () => ({ presence, health: desktopWelcomeOnlineRuntimeHealth('local_runtime_probe', presence) }),
    }));
    await store.refresh(targets);
    const fresh = buildDesktopWelcomeSnapshot({ ...inputs, ...store.snapshot() });
    const owner = fresh.environments.find(entry => entry.runtime_connection_target?.cloud_link_state === 'linked');
    const target = targets.find(target => target.environment_id === owner.id);
    let resolve;
    const refresh = store.refresh([{ ...target, probe: () => new Promise(done => { resolve = done; }) }], { force: true });
    const checking = buildDesktopWelcomeSnapshot({ ...inputs, ...store.snapshot() });
    resolve(await target.probe());
    await refresh;
    const settled = buildDesktopWelcomeSnapshot({ ...inputs, ...store.snapshot() });
    for (const locale of ['en-US', 'zh-CN']) {
      const context = await browser.newContext({ viewport: { width: 1367, height: 1000 }, reducedMotion: 'no-preference' });
      const page = await context.newPage();
      page.on('pageerror', error => report.errors.push(error.message));
      await page.addInitScript(({ snapshot, locale }) => {
        window.settingsFixtureSnapshot = snapshot;
        const language = { preference: locale, resolved_locale: locale, source: 'explicit', system_candidates: [] };
        window.redevenDesktopLanguage = { getSnapshot: () => language, setPreference: () => language, subscribe: () => () => {} };
      }, { snapshot: linkKind === 'local_environment' ? coldStart : fresh, locale });
      await page.goto(new URL('environment-settings.html', report.url).href);
      await page.locator('[data-environment-group]').first().waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
      });
      const samples = await page.evaluate(async ({ fresh, checking, settled, ownerID }) => {
        const library = document.querySelector('.redeven-environment-library');
        const nodes = [...library.querySelectorAll('[data-environment-group]')];
        const read = label => ({ label, columns: getComputedStyle(library.querySelector('.redeven-environment-grid')).gridTemplateColumns,
          cards: [...library.querySelectorAll('[data-environment-group]')].map((card, index) => {
            const box = card.getBoundingClientRect();
            return { id: card.dataset.environmentGroup, sameNode: card === nodes[index], x: box.x, y: box.y, width: box.width, height: box.height };
          }) });
        const frames = [read('initial')];
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        let recording = true;
        const sampleFrames = async () => { while (recording) { await frame(); frames.push(read('open-frame')); } };
        const sampling = sampleFrames();
        if (fresh) {
          const tabs = library.querySelectorAll('[data-environment-group="local"] [role="tab"]');
          if (tabs.length !== 2) throw new Error('Missing saved Cloud tab on cold start');
          window.settingsFixture.publish(fresh);
          frames.push(read('first-runtime-report'));
          await frame(); await frame();
        }
        let finishAction;
        const finishedAction = new Promise(resolve => { finishAction = resolve; });
        window.settingsFixture.beforeAction = async () => {
          for (const snapshot of [checking, settled]) {
            window.settingsFixture.publish(snapshot);
            frames.push(read(snapshot === checking ? 'checking' : 'settled'));
            await frame(); await frame();
          }
          finishAction();
        };
        library.querySelector(`[data-owner-id="${CSS.escape(ownerID)}"] .redeven-split-action-primary button`).click();
        await finishedAction;
        recording = false;
        await sampling;
        window.settingsFixture.beforeAction = undefined;
        return frames;
      }, { fresh: linkKind === 'local_environment' ? fresh : null, checking, settled, ownerID: owner.id });
      const navigation = await page.evaluate(async () => {
        const library = document.querySelector('.redeven-environment-library');
        const nodes = [...library.querySelectorAll('[data-environment-group]')];
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const read = label => ({ label, columns: getComputedStyle(library.querySelector('.redeven-environment-grid')).gridTemplateColumns,
          cards: [...library.querySelectorAll('[data-environment-group]')].map((card, index) => {
            const box = card.getBoundingClientRect();
            return { id: card.dataset.environmentGroup, sameNode: card === nodes[index], x: box.x, y: box.y, width: box.width, height: box.height };
          }) });
        const frames = [read('initial')];
        for (let cycle = 0; cycle < 2; cycle++) {
          document.querySelector('.redeven-flower-topbar-button').click();
          for (let i = 0; i < 4; i++) await frame();
          document.querySelector('.redeven-flower-back-button').click();
          frames.push(read('return-sync'));
          for (let i = 0; i < 35; i++) { await frame(); frames.push(read('return-frame')); }
        }
        return frames;
      });
      for (const [scenario, frames] of [['open-refresh', samples], ['return-to-environments', navigation]]) {
        const label = `${linkKind}:${locale}:${scenario}`;
        try {
          const baseline = frames[0];
          for (const sample of frames) {
            assert.equal(sample.columns, baseline.columns, `${label}:${sample.label}: columns`);
            assert.equal(sample.cards.length, baseline.cards.length, `${label}:${sample.label}: card count`);
            sample.cards.forEach((card, index) => {
              assert.equal(card.id, baseline.cards[index].id, `${label}: order`);
              assert.equal(card.sameNode, true, `${label}: DOM identity`);
              for (const dimension of ['x', 'y', 'width', 'height']) assert.ok(
                Math.abs(card[dimension] - baseline.cards[index][dimension]) < 0.5,
                `${label}:${sample.label}:${card.id}:${dimension} ${baseline.cards[index][dimension]} -> ${card[dimension]}`);
            });
          }
          report.cases.push(label);
        } catch (error) { report.failures.push({ label, error: error.message, frames }); }
      }
      await page.screenshot({ path: `${output}/${linkKind}-${locale}.png` });
      await context.close();
    }
  }
  assert.deepEqual(report.errors, []);
  assert.equal(report.failures.length, 0, report.failures.map(failure => failure.error).join('\n'));
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failure = String(error?.stack || error); throw error; }
finally {
  await writeFile(`${output}/report.json`, `${JSON.stringify(report, null, 2)}\n`);
  await browser.close(); await server.close();
}
console.log(JSON.stringify(report, null, 2));
