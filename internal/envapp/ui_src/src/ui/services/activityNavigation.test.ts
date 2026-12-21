// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createActivityNavigation, decodeActivityNavigation, PENDING_ACTIVITY_APP_ID, activityTargetID } from './activityNavigation';
import { resolveEnvAppStorageBinding } from './uiPersistence';

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); });
const pages = ['terminal', 'monitor', 'files', 'codespaces', 'ports', 'applications', 'containers', 'ai', 'projects', 'docs'] as const;
describe('Activity navigation record', () => {
  it.each(pages)('restores %s immediately across new owners', page => {
    const first = createActivityNavigation({ envID: 'host-a' });
    first.commit({ kind: 'builtin', page });
    expect(createActivityNavigation({ envID: 'host-a' }).initial).toEqual({ kind: 'builtin', page });
  });
  it('migrates Floe before the old product record, then ignores both legacy owners', () => {
    const namespace = resolveEnvAppStorageBinding({ envID: 'host', desktopStateStorageAvailable: false }).namespace;
    localStorage.setItem(`${namespace}-layout`, JSON.stringify({ sidebar: { activeTab: 'files' } }));
    localStorage.setItem('redeven_envapp_active_tab', 'ports');
    const nav = createActivityNavigation({ envID: 'host' });
    expect(nav.initial).toEqual({ kind: 'builtin', page: 'files' });
    nav.commit({ kind: 'builtin', page: 'ports' });
    expect(createActivityNavigation({ envID: 'host' }).initial).toEqual({ kind: 'builtin', page: 'ports' });
    expect(JSON.parse(localStorage.getItem(`${namespace}-layout`)!).sidebar.activeTab).toBe('files');
  });
  it('uses valid legacy product data or terminal when the prior layout cannot be restored', () => {
    localStorage.setItem('redeven_envapp_active_tab', 'ports');
    expect(createActivityNavigation({ envID: 'a' }).initial).toEqual({ kind: 'builtin', page: 'ports' });
    localStorage.setItem('redeven_envapp_active_tab', 'connection-menu');
    expect(createActivityNavigation({ envID: 'b' }).initial).toEqual({ kind: 'builtin', page: 'terminal' });
  });
  it('migrates the former dashboard page once without reordering other pages or dropping preferences', () => {
    const options = { envID: 'host-a', namespace: 'host-a' };
    const { key } = createActivityNavigation(options);
    localStorage.setItem(key, JSON.stringify({ version: 1, target: { kind: 'builtin', page: 'dashboard' }, recentBuiltins: ['dashboard', 'files', 'docs', 'terminal'] }));
    localStorage.setItem('host-a-layout', JSON.stringify({sidebar:{activeTab:'dashboard',collapsed:true}}));
    localStorage.setItem('redeven_envapp_active_tab', 'dashboard');
    const restored = createActivityNavigation(options);
    expect(restored.initial).toEqual({ kind: 'builtin', page: 'docs' });
    expect(restored.restoredDocument).toEqual({library:'dashboard'});
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ version: 1, target: restored.initial, recentBuiltins: ['docs','files','terminal'] });
    expect(JSON.parse(localStorage.getItem('host-a-layout')!).sidebar).toEqual({activeTab:'docs',collapsed:true});
    expect(localStorage.getItem('redeven_envapp_active_tab')).toBeNull();
    expect(createActivityNavigation(options).restoredDocument).toBeUndefined();
    expect(createActivityNavigation({envID: 'other'}).initial).toEqual({kind:'builtin',page:'terminal'});
  });
  it('restores an exact dashboard once and keeps the ID out of Activity state', () => {
    const options = {envID:'host-a'};
    const {key} = createActivityNavigation(options);
    const id = 'ff6b4d6d-220b-44c5-8824-76deabc15b28';
    localStorage.setItem(key, JSON.stringify({version:1, target:{kind:'builtin',page:'dashboard',id}, recentBuiltins:['dashboard']}));
    expect(createActivityNavigation(options).restoredDocument).toEqual({id});
    expect(localStorage.getItem(key)).not.toContain(id);
    expect(createActivityNavigation(options).restoredDocument).toBeUndefined();
  });
  it('drops retired browser navigation and layout state', () => {
    const namespace = resolveEnvAppStorageBinding({ envID: 'host', desktopStateStorageAvailable: false }).namespace;
    const first = createActivityNavigation({ envID: 'host' });
    localStorage.setItem(first.key, JSON.stringify({ version: 1, target: { kind: 'builtin', page: 'browser' }, recentBuiltins: ['browser', 'files'] }));
    localStorage.setItem(`${namespace}-layout`, JSON.stringify({ sidebar: { activeTab: 'browser', collapsed: true } }));
    localStorage.setItem('redeven_envapp_active_tab', 'browser');
    const restored = createActivityNavigation({ envID: 'host' });
    expect(restored.initial).toEqual({ kind: 'builtin', page: 'terminal' });
    expect(restored.record().recentBuiltins).toEqual(['terminal']);
    expect(JSON.parse(localStorage.getItem(restored.key)!).target.page).toBe('terminal');
    expect(JSON.parse(localStorage.getItem(`${namespace}-layout`)!).sidebar).toEqual({ activeTab: 'terminal', collapsed: true });
    expect(localStorage.getItem('redeven_envapp_active_tab')).toBeNull();
    localStorage.setItem(restored.key, JSON.stringify({ version: 1, target: { kind: 'builtin', page: 'files' }, recentBuiltins: ['files', 'browser'] }));
    expect(createActivityNavigation({ envID: 'host' }).record().recentBuiltins).toEqual(['files']);
    expect(JSON.parse(localStorage.getItem(restored.key)!).recentBuiltins).toEqual(['files']);
  });
  it('keeps recent builtins unique and selects the latest available fallback', () => {
    const nav = createActivityNavigation();
    for (const page of ['ports', 'terminal', 'files', 'ports'] as const) nav.commit({ kind: 'builtin', page });
    nav.commit({ kind: 'app', appInstanceID: 'instance', appID: 'plugin', surfaceID: 'main' });
    expect(nav.record().recentBuiltins).toEqual(['ports', 'files', 'terminal']);
    expect(nav.fallback(page => page !== 'ports')).toBe('files');
    expect(nav.fallback(() => false)).toBe('terminal');
  });
  it('persists stable plugin identity only and preserves it while validating', () => {
    const nav = createActivityNavigation();
    nav.commit({ kind: 'app', appInstanceID: 'instance', appID: 'plugin', surfaceID: 'main', token: 'secret', managementRevision: 7 } as never);
    const restored = createActivityNavigation();
    expect(activityTargetID(restored.initial)).toBe(PENDING_ACTIVITY_APP_ID);
    expect(JSON.parse(localStorage.getItem(nav.key)!).target).toEqual({ kind: 'app', appInstanceID: 'instance', appID: 'plugin', surfaceID: 'main' });
    expect(restored.record().target).toEqual(nav.record().target);
  });
  it('does not restore an obsolete plugin activity identifier', () => {
    localStorage.setItem('redeven_envapp_active_tab', 'redeven.plugin.activity:instance%3Asample');
    const nav = createActivityNavigation();
    expect(nav.initial).toEqual({ kind: 'builtin', page: 'terminal' });
    expect(JSON.parse(localStorage.getItem(nav.key)!).target).toEqual(nav.initial);
  });
  it('isolates environments and handles corrupted or incompatible records', () => {
    const nav = createActivityNavigation({ envID: 'a' });
    nav.commit({ kind: 'builtin', page: 'terminal' });
    expect(createActivityNavigation({ envID: 'b' }).initial).toEqual({ kind: 'builtin', page: 'terminal' });
    localStorage.setItem(nav.key, '{');
    expect(createActivityNavigation({ envID: 'a' }).initial).toEqual({ kind: 'builtin', page: 'terminal' });
    expect(decodeActivityNavigation({ version: 2, target: { kind: 'builtin', page: 'files' }, recentBuiltins: [] })).toBeNull();
    expect(decodeActivityNavigation({ version: 1, target: { kind: 'app', appInstanceID: '', appID: 'p', surfaceID: 's' }, recentBuiltins: [] })).toBeNull();
    for (const target of [
      { kind: 'plugin', pluginInstanceID: 'one', pluginID: 'p', surfaceID: 's' },
      { kind: 'app', appInstanceID: 'one', appID: 'p', surfaceID: 's', pluginID: 'other' },
    ]) expect(decodeActivityNavigation({ version: 1, target, recentBuiltins: [] })).toBeNull();
  });
  it('uses the native environment/source scope rather than a renderer port or window identity', () => {
    const values = new Map<string, string>();
    let source = 'local-environment-a';
    window.redevenDesktopStateStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); }, removeItem: key => { values.delete(key); }, keys: () => [...values.keys()] };
    window.redevenDesktopSessionContext = { getSnapshot: () => ({ local_environment_id: 'environment-a', renderer_storage_scope_id: source, target_route: 'local_host', session_source: 'local_runtime' }) };
    try {
      const first = createActivityNavigation({ envID: 'env_local' });
      first.commit({ kind: 'builtin', page: 'terminal' });
      expect(createActivityNavigation({ envID: 'env_local' }).initial).toEqual(first.record().target);
      source = 'provider-environment-a';
      expect(createActivityNavigation({ envID: 'env_local' }).initial).toEqual({ kind: 'builtin', page: 'terminal' });
      source = 'local-environment-b';
      expect(createActivityNavigation({ envID: 'env_local' }).initial).toEqual({ kind: 'builtin', page: 'terminal' });
      source = 'local-environment-a';
      expect(createActivityNavigation({ envID: 'env_local' }).initial).toEqual({ kind: 'builtin', page: 'terminal' });
    } finally { delete window.redevenDesktopStateStorage; delete window.redevenDesktopSessionContext; }
  });

  it('keeps navigation usable when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
    const nav = createActivityNavigation();
    nav.commit({ kind: 'builtin', page: 'files' });
    expect(nav.record().target).toEqual({ kind: 'builtin', page: 'files' });
  });
});
