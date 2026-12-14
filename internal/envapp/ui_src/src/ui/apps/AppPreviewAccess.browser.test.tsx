import '../../index.css';
import { render } from 'solid-js/web';
import { createSignal, onCleanup, onMount } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { commands, page } from 'vitest/browser';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { createFlowerComposerDraftCoordinator } from '../../../../../flower_ui/src';
import { SettingsPanelContext } from '../../../../../settings_ui/src/SettingsPanelHost';
import axe from 'axe-core';
import type { SettingsTarget } from '../../../../../settings_ui/src/settingsSession';
import { bindSessionHTTP } from '../services/sessionHTTP';
import { AppCreationWorkspace } from './AppCreationWorkspace';

const lifetime = { opened: 0, closed: 0 };
vi.mock('./AppAuthorPreview', () => ({ AppAuthorPreview: () => {
  onMount(() => { lifetime.opened++; }); onCleanup(() => { lifetime.closed++; });
  return <div data-preview-ready>Preview ready</div>;
} }));
let dispose: (() => void) | undefined, release: (() => void) | undefined;
const media = commands as unknown as { emulateMediaPreferences: (value: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
beforeEach(async () => { await page.viewport(1200, 800); lifetime.opened = 0; lifetime.closed = 0; localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'en-US'); });
afterEach(async () => { dispose?.(); release?.(); vi.unstubAllGlobals(); document.body.replaceChildren(); document.documentElement.classList.remove('light', 'dark'); await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); });

function mount(reason = 'policy_restricted', canManage = true) {
  const fixture = { reason, canOpen: false, failRead: false, omitAccess: false, instance: 'preview-exact', artifact: 'artifact-1', generation: 1 };
  let catalogBarrier: { arrived: () => void; released: Promise<void> } | undefined;
  const [target, setTarget] = createSignal<SettingsTarget | null>(null);
  const settingsOpen = vi.fn((value: SettingsTarget) => setTarget(value));
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.endsWith('/status')) return Response.json({ data: {
      artifacts: [{ artifact_id: fixture.artifact, version: '0.1.0', stages: [] }],
      preview: { artifact_id: fixture.artifact, plugin_instance_id: fixture.instance, generation: fixture.generation },
    } });
    if (path.endsWith('/catalog/query')) {
      if (fixture.failRead) return Response.json({ error: { message: 'Read unavailable' } }, { status: 503 });
      const response = Response.json({ ok: true, data: { plugins: [{
        app_id: 'dev.example.board', plugin_instance_id: fixture.instance, management_revision: 1,
        action_state: fixture.omitAccess ? undefined : { can_open: fixture.canOpen, can_enable: false, can_disable: true, can_check_for_update: false, can_uninstall: true,
          ...(!fixture.canOpen ? { blocked_reason: fixture.reason, missing_permissions: fixture.reason === 'permission_required' ? ['agent.conversation.manage'] : [] } : {}) },
        manifest: { app: { display_name: 'Board' }, surfaces: [{ kind: 'view', surface_id: 'board.view' }] },
      }] } });
      const barrier = catalogBarrier; catalogBarrier = undefined;
      if (barrier) { barrier.arrived(); await barrier.released; }
      return response;
    }
    return Response.json({ data: { id: 'draft-1', title: 'Board', thread_id: 'thread-1', lifecycle: 'active', revision: 1, workspace_id: 'workspace-1' } });
  });
  vi.stubGlobal('fetch', fetch); release = bindSessionHTTP({ fetch, events: async function* () {} });
  const root = document.createElement('div'); root.style.cssText = 'width:100%;height:700px'; document.body.append(root);
  dispose = render(() => <FloeConfigProvider><I18nProvider><SettingsPanelContext.Provider value={{ open: settingsOpen, close: () => setTarget(null), target, present: () => target() !== null, register: () => () => {} }}>
    <AppCreationWorkspace draftID="draft-1" draftCoordinator={createFlowerComposerDraftCoordinator()} visible canManage={canManage}
      onBack={vi.fn()} onSaved={vi.fn()} onInstalled={vi.fn()} renderFlower={() => <div>Author conversation</div>} />
  </SettingsPanelContext.Provider></I18nProvider></FloeConfigProvider>, root);
  return { fixture, fetch, settingsOpen, closeSettings: () => setTarget(null), target,
    holdNextCatalog: () => {
      let arrived!: () => void, release!: () => void;
      const started = new Promise<void>(resolve => { arrived = resolve; });
      catalogBarrier = { arrived, released: new Promise<void>(resolve => { release = resolve; }) };
      return { started, release };
    },
  };
}

it('opens an admitted draft directly and retains the same placement on refresh', async () => {
  const { fixture, settingsOpen, holdNextCatalog } = mount(); fixture.canOpen = true;
  await expect.element(page.getByText('Preview ready', { exact: true })).toBeVisible();
  const read = holdNextCatalog(); await read.started; read.release();
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  expect(page.getByRole('menuitem', { name: 'Permissions', exact: true }).query()).toBeNull();
  expect(lifetime).toEqual({ opened: 1, closed: 0 });
  expect(settingsOpen).not.toHaveBeenCalled();
});

it.each(['policy_restricted', 'incompatible', 'disabled', 'permission_required'])('never requests consent for %s', async reason => {
  mount(reason);
  await expect.element(page.getByRole('button', { name: 'View diagnostics', exact: true })).toBeVisible();
  expect(document.querySelector('[data-app-preview-access="permission"]')).toBeNull();
  await expect.element(page.getByRole('button', { name: 'View permissions', exact: true })).not.toBeInTheDocument();
  expect(lifetime.opened).toBe(0);
});
it('keeps unavailable admission evidence distinct from missing permissions', async () => {
  const { fixture } = mount(); fixture.omitAccess = true;
  await expect.element(page.getByRole('heading', { name: 'Preview is unavailable', exact: true })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'View permissions', exact: true })).not.toBeInTheDocument();
  expect(lifetime.opened).toBe(0);
});
it('uses one short entrance and keeps diagnostics out of the primary reading order', async () => {
  mount();
  await expect.element(page.getByRole('heading', { name: 'Preview is restricted' })).toBeVisible();
  const card = document.querySelector<HTMLElement>('.plugin-preview-access-card')!;
  const animation = card.getAnimations()[0]!;
  expect(animation.effect?.getTiming().duration).toBe(180);
  animation.pause(); animation.currentTime = 70;
  expect(Number(getComputedStyle(card).opacity)).toBeGreaterThan(0);
  expect(Number(getComputedStyle(card).opacity)).toBeLessThan(1);
  animation.finish();
  expect(document.querySelector('.plugin-preview-access-details')?.hasAttribute('open')).toBe(false);
});
it('respects reduced motion and fits the mobile preview', async () => {
  await page.viewport(390, 844); await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  mount();
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'Preview is restricted' })).toBeVisible();
  const card = document.querySelector<HTMLElement>('.plugin-preview-access-card')!;
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  expect(card.getAnimations()).toHaveLength(0);
  expect(card.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
});
it('provides accessible names, contrast and disclosure for the permission guidance', async () => {
  mount();
  await expect.element(page.getByRole('heading', { name: 'Preview is restricted' })).toBeVisible();
  const section = document.querySelector<HTMLElement>('[data-app-preview-access]')!;
  await Promise.all(section.getAnimations({ subtree: true }).map(animation => animation.finished));
  const result = await axe.run(section, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
  expect(result.violations.map(violation => ({ id: violation.id, nodes: violation.nodes.map(node => node.target) }))).toEqual([]);
});
it.each(['light', 'dark'])('keeps the Chinese access card readable in %s mode', async theme => {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'zh-CN');
  document.documentElement.classList.add(theme);
  mount();
  await expect.element(page.getByRole('heading', { name: '预览受到限制', exact: true })).toBeVisible();
  await expect.element(page.getByRole('button', { name: '查看诊断', exact: true })).toBeVisible();
  await Promise.all(document.querySelector('.plugin-preview-access-card')!.getAnimations().map(animation => animation.finished));
  const card = document.querySelector<HTMLElement>('.plugin-preview-access-card')!;
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
});
