import '../../index.css';
import { createSignal, type Accessor } from 'solid-js';
import { render } from 'solid-js/web';
import { FloeConfigProvider, builtInShellThemePresets, ThemeProvider, useTheme } from '@floegence/floe-webapp-core';
import { createDefaultWorkbenchState, type WorkbenchState, type WorkbenchWidgetDefinition } from '@floegence/floe-webapp-core/workbench';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { createTestI18nHelpers } from '../i18n/locales/testDictionaries';
import { LocalApiError } from '../services/localApi';
import { EnvPortForwardsPage } from './EnvPortForwardsPage';
import { RedevenWorkbenchSurface } from '../workbench/surface/RedevenWorkbenchSurface';
import { REDEVEN_WORKBENCH_WHEEL_LAYOUT_ONLY_PROPS } from '../workbench/surface/workbenchWheelInteractive';

const api = vi.hoisted(() => ({ fetch: vi.fn(), stream: vi.fn(), open: vi.fn(), notify: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@floegence/floe-webapp-core', async (original) => ({ ...await original<typeof import('@floegence/floe-webapp-core')>(), useNotification: () => api.notify }));
vi.mock('./EnvContext', () => ({ useEnvContext: () => ({ env: Object.assign(() => ({ permissions: { can_read: true, can_write: true, can_execute: true, can_admin: true } }), { state: 'ready' }), env_id: () => 'test-env' }) }));
vi.mock('../services/localApi', async (original) => ({ ...await original<typeof import('../services/localApi')>(), fetchLocalApiJSON: api.fetch, fetchLocalApi: api.stream }));
vi.mock('@floegence/floe-webapp-protocol', () => ({ useProtocol: () => ({ session: () => null }) }));
vi.mock('../protocol/redeven_v1', () => ({ useRedevenRpc: () => ({ fs: { list: async () => ({ entries: [] }) } }) }));
vi.mock('../services/controlplaneApi', async (original) => ({ ...await original<typeof import('../services/controlplaneApi')>(), getLocalRuntime: async () => ({ env_id: 'test-env', desktop_managed: true, local_ui_origin: 'http://127.0.0.1:9000' }), getEnvPublicIDFromSession: () => 'test-env', mintEnvEntryTicketForApp: vi.fn() }));
vi.mock('../services/desktopShellBridge', async (original) => ({ ...await original<typeof import('../services/desktopShellBridge')>(), desktopShellWebServiceWindowOpenAvailable: () => true, openWebServiceWindowInDesktopShell: api.open }));
vi.mock('../services/desktopSessionContext', async (original) => ({ ...await original<typeof import('../services/desktopSessionContext')>(), readDesktopSessionContextSnapshot: () => null }));

const currentRelease = { schema_version: 1, kind: 'oci', source: 'registry.example/workspace', tag: '1.0.0', digest: `sha256:${'a'.repeat(64)}`, platform: 'linux/arm64' };
const candidate = (id: string, relation = 'newer', overrides = {}) => ({ schema_version: 2, candidate_id: id, source_kind: 'oci', source: currentRelease.source, tag: id, digest: `sha256:${'b'.repeat(64)}`, platform: 'linux/arm64', channel: 'stable', trust: 'registry_verified', selectable: true, verification_status: 'verified', relation, ...overrides });
const notice = { id: 'root-access', revision: 2, severity: 'warning', acknowledgement_required: true };
const base = {
  service_id: 'workspace', template_id: 'workspace-template', name: 'Workspace', description: 'Development workspace', template_source: 'builtin', deployment: 'container',
  workspace_path: '/Users/demo/Services/workspace', workspace_ownership: 'redeven_created', desired_state: 'running', observed_state: 'running', status: 'running', primary_action: 'stop', management_state: 'active', forward_id: 'pf-workspace', runtime_port: 3000,
  localizations: {
    'en-US': { name: 'Workspace', description: 'Development workspace', notices: {
      'root-access': { title: 'Container access', description: 'This version can access the mounted workspace and connect to external services. Only give access to users you trust.' },
      'community-image': { title: 'Community Docker image', description: 'This reviewed image is maintained by the community. Redeven only pulls the approved digest.' },
      'credentials': { title: 'Keep API credentials in the service', description: 'Configure your API key inside the service. Redeven does not receive, copy, or record these secrets.' },
    } },
    'zh-CN': { name: 'Workspace', description: '开发工作区', notices: {
      'root-access': { title: '容器访问权限', description: '此版本可以访问挂载的工作区并连接外部服务。请仅向您信任的用户授予访问权限。' },
      'community-image': { title: '社区 Docker 镜像', description: '该审核镜像由社区维护，并非官方发行版。Redeven 只会拉取已批准的 digest。' },
      'credentials': { title: '仅在服务内保存 API 凭据', description: '请在服务内部配置 API Key。Redeven 不会接收、复制或记录这些密钥。' },
    } },
  },
  release_status: { schema_version: 2, current_release: currentRelease, recommended_release: currentRelease, check_status: 'fresh' },
  actions: { open: { available: true }, inspect: { available: true }, start: { available: false }, stop: { available: true }, restart: { available: true }, uninstall: { available: true }, retry: { available: false } },
};
const settle = async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); };
const wheel = commands as unknown as { wheelScrollRegion: (options: { regionSelector: string; deltaY: number }) => Promise<{ before: number; after: number }> };

describe('Managed service version drawer', () => {
  let dispose: (() => void) | undefined;
  let service: typeof base;
  let candidates: ReturnType<typeof candidate>[];
  let refreshedCandidates: ReturnType<typeof candidate>[] | null;
  let staleOpenCatalog: boolean;
  let partialCatalog: boolean;
  let hasMore: boolean;
  let recommendationUnchecked: boolean;
  let refreshResponseGate: Promise<void> | null;
  let refreshStarted: boolean;
  let notices: typeof notice[];
  let accepted: Record<string, number>;
  let failure: string;
  let pendingPlan: boolean;
  let pendingSubmission: boolean;
  let sourcePlan: Record<string,unknown>;
  let host: HTMLDivElement;
  let attributes: [string, string][];
  let preferences: [string, string][];
  let operations: Record<string, unknown>[];
  let workbenchState: Accessor<WorkbenchState> | undefined;
  beforeEach(() => {
    attributes = Array.from(document.documentElement.attributes, ({ name, value }) => [name, value]);
    preferences = Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)!]);
    localStorage.clear();
    localStorage.setItem('redeven_ui_language_preference', 'en-US');
    service = structuredClone(base);
    candidates = [candidate('1.2.0', 'newer', { is_recommended: true, recommendation_status: 'available', is_latest_stable: true }), candidate('1.1.0'), candidate('1.0.0', 'same', { is_current: true }), ...Array.from({ length: 18 }, (_, index) => candidate(`0.${18 - index}.0`, 'older'))];
    refreshedCandidates = null;
    staleOpenCatalog = false;
    partialCatalog = false;
    hasMore = false;
    recommendationUnchecked = false;
    refreshResponseGate = null;
    refreshStarted = false;
    notices = [];
    accepted = {};
    failure = '';
    pendingPlan = pendingSubmission = false;
    sourcePlan = {};
    operations = [];
    workbenchState = undefined;
    api.fetch.mockReset().mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.endsWith('/catalog')) return { templates: [] };
      if (url.endsWith('/managed-web-services')) return { services: [service] };
      if (url.endsWith('/forwards')) return { forwards: [] };
      if (url.endsWith('/release-candidates')) {
        const request = JSON.parse(String(options?.body ?? '{}'));
        if (request.action === 'refresh' && refreshResponseGate) {
          refreshStarted = true;
          await refreshResponseGate;
        }
        if (request.action === 'refresh' && refreshedCandidates) {
          candidates = refreshedCandidates;
          refreshedCandidates = null;
        }
        if (request.action === 'lookup' && request.tag !== '2.0.0') throw new LocalApiError({ status: 404, code: 'RELEASE_NOT_FOUND', message: 'missing' });
        return { ...service.release_status, recommendation_unchecked: recommendationUnchecked, candidates: [...candidates], lookup_candidate: request.action === 'lookup' ? candidate(request.tag) : undefined, catalog_status: partialCatalog ? 'partial' : 'complete', has_more: hasMore, cursor_id: hasMore ? 'more-ranked-tags' : undefined, loaded_count: partialCatalog && !hasMore ? 10000 : candidates.length, check_status: request.action === 'open' && staleOpenCatalog ? 'stale' : 'fresh', checked_at_unix_ms: Date.now() };
      }
      if (url.endsWith('/update-plans')) {
        if (pendingPlan) return new Promise((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
        const selected = [...candidates, candidate('2.0.0')].find((item) => item.candidate_id === JSON.parse(String(options?.body)).target_candidate_id)!;
        return { ...sourcePlan, schema_version: 4, update_plan_id: `plan-${selected.candidate_id}`, current_release: service.release_status.current_release, target_release: { ...currentRelease, tag: selected.tag, digest: selected.digest }, notices, accepted_notice_revisions: accepted, risk_ids: [...(service.template_source === 'git' ? ['non_default_release'] : []), ...(selected.channel === 'preview' ? ['non_recommended_release', 'preview_release'] : []), ...(selected.relation === 'older' ? ['downgrade'] : [])], requires_stopped: ['older', 'unknown'].includes(selected.relation), expires_at_unix_ms: Date.now() + 60_000 };
      }
      if (url.endsWith('/operations')) {
        const request = JSON.parse(String(options?.body));
        operations.push(request);
        if (failure) throw new LocalApiError({ status: 409, code: failure, message: 'Backend details must not be rendered' });
        if (pendingSubmission) return new Promise(() => {});
        return { operation_id: `operation-${operations.length}`, service_id: service.service_id, action: request.action, state: 'succeeded', stage: 'completed' };
      }
      throw new Error(`Unexpected test request ${url}`);
    });
    api.notify.success.mockReset();
    api.notify.error.mockReset();
  });
  afterEach(() => {
    dispose?.();
    document.body.replaceChildren();
    localStorage.clear();
    for (const [key, value] of preferences) localStorage.setItem(key, value);
    for (const attribute of Array.from(document.documentElement.attributes)) document.documentElement.removeAttribute(attribute.name);
    for (const [name, value] of attributes) document.documentElement.setAttribute(name, value);
  });
  async function mount(width = 1440, dark = false, locale = 'en-US', workbench = false) {
    localStorage.setItem('redeven_ui_language_preference', locale);
    await page.viewport(width, width < 600 ? 780 : 960);
    host = document.createElement('div');
    host.style.cssText = 'height:100vh;width:100%;position:relative;';
    document.body.append(host);
    function Surface() {
      const theme = useTheme();
      theme.selectShellTheme(dark ? 'dark' : 'light', dark ? 'classic-dark' : 'classic-light');
      if (!workbench) return <I18nProvider><EnvPortForwardsPage /></I18nProvider>;
      const definitions: WorkbenchWidgetDefinition[] = [{
        type: 'test.web-services', label: 'Web Services', defaultTitle: 'Web Services', icon: () => null,
        defaultSize: { width: 1100, height: 900 }, renderMode: 'projected_surface',
        body: () => <div {...REDEVEN_WORKBENCH_WHEEL_LAYOUT_ONLY_PROPS} class="redeven-workbench-body-surface h-full min-h-0 overflow-auto"><EnvPortForwardsPage /></div>,
      }];
      const [state, setState] = createSignal<WorkbenchState>({
        ...createDefaultWorkbenchState(definitions), mode: 'work', viewport: { x: 0, y: 0, scale: 0.8 },
        widgets: [{ id: 'services', type: 'test.web-services', title: 'Web Services', x: 80, y: 60, width: 1100, height: 900, z_index: 1, created_at_unix_ms: 1 }],
        selectedWidgetId: 'services', selectedObject: { kind: 'widget', id: 'services' },
      });
      workbenchState = state;
      return <I18nProvider><RedevenWorkbenchSurface state={state} setState={setState} widgetDefinitions={definitions} /></I18nProvider>;
    }
    dispose = render(() => <FloeConfigProvider config={{ theme: { shellPresets: builtInShellThemePresets }, storage: { enabled: false } }}><ThemeProvider><Surface /></ThemeProvider></FloeConfigProvider>, host);
    await expect.poll(() => document.querySelector('[data-testid="managed-service-version"]')).toBeTruthy();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')!);
    await expect.poll(() => document.querySelector('[data-release-id]')).toBeTruthy();
    const drawer = document.querySelector<HTMLElement>('.managed-service-version-drawer')!;
    await expect.poll(() => document.querySelector<HTMLElement>('.managed-service-version-drawer')?.dataset.floatingPresence, {timeout: 4000}).toBe('open');
    await Promise.all(drawer.getAnimations().map(animation => animation.finished));
    if (!workbench) {
      await expect.poll(() => Math.round(drawer.getBoundingClientRect().right)).toBe(width);
      expect(Math.round(drawer.getBoundingClientRect().width)).toBe(width > 720 ? Math.min(736, width - 64) : width);
    }
  }
  const submit = () => document.querySelector<HTMLButtonElement>('[data-testid="managed-release-submit"]')!;
  async function select(id = '1.2.0') {
    await userEvent.click(document.querySelector<HTMLButtonElement>(`[data-release-id="${id}"]`)!);
    if (!pendingPlan) await expect.poll(() => document.querySelector('[data-testid="managed-update-plan"]')).toBeTruthy();
    await settle();
  }
  function assertGeometry() {
    const panel = document.querySelector<HTMLElement>('.managed-service-version-drawer')!;
    const body = document.querySelector<HTMLElement>('[data-testid="managed-release-drawer-body"]')!;
    const footer = document.querySelector<HTMLElement>('[data-testid="managed-release-footer"]')!;
    const scroll = document.querySelector<HTMLElement>('[data-testid="managed-release-candidate-scroll"]')!;
    expect(body.querySelectorAll('[data-redeven-workbench-wheel-role="local-scroll-viewport"]')).toHaveLength(2);
    expect(scroll.clientHeight).toBeGreaterThan(180);
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth + 1);
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    expect(footer.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(submit().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    expect(getComputedStyle(scroll).overflowY).toBe('auto');
    if (window.innerWidth < 600) {
      const search = body.querySelector<HTMLInputElement>('[data-testid="managed-release-candidates"] input')!;
      expect(search.getBoundingClientRect().width).toBeGreaterThanOrEqual(scroll.getBoundingClientRect().width - 1);
    }
  }
  async function screenshot(name: string) {
    await expect.poll(() => document.querySelector<HTMLElement>('[data-testid="managed-release-more-sentinel"]')?.dataset.phase).toBe('idle');
    await settle();
    const directory = import.meta.env.VITE_REDEVEN_VERSION_SCREENSHOTS;
    if (directory) await (commands as unknown as {captureReleaseDrawer(name: string): Promise<void>}).captureReleaseDrawer(name);
    else expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1000);
  }

  it('shows recent releases on first open without scrolling or selecting a version', async () => {
    partialCatalog = hasMore = true;
    service.release_status.current_release = { ...currentRelease, tag: '0.1.12' };
    candidates = Array.from({ length: 100 }, (_, index) => candidate(`0.1.${15002 - index}`));
    candidates.push(candidate('0.1.12', 'same', { is_current: true }));
    await mount(390);
    const viewport = document.querySelector<HTMLElement>('[data-testid="managed-release-candidate-scroll"]')!;
    const bounds = viewport.getBoundingClientRect();
    const firstRows = [...viewport.querySelectorAll<HTMLElement>('[data-release-id]')].slice(0, 3);
    expect(firstRows.map(row => row.dataset.releaseId)).toEqual(['0.1.15002', '0.1.15001', '0.1.15000']);
    for (const row of firstRows) {
      expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(bounds.top);
      expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(bounds.bottom);
    }
    expect(viewport.scrollTop).toBe(0);
    expect(viewport.querySelector('[aria-checked="true"]')).toBeNull();
    expect(api.fetch.mock.calls.filter(([url]) => url.endsWith('/release-candidates')).map(([, options]) => JSON.parse(options!.body).action)).toEqual(['open']);
    await screenshot('ranked-first-page');
    expect(document.querySelector('[data-testid="managed-release-more-sentinel"]')?.textContent).toContain('Scroll');
  });

  it('looks up an exact tag outside a partial catalog without changing the selected release', async () => {
    partialCatalog = true;
    await mount(390);
    await expect.element(page.getByText(/other tags are available by exact lookup/i)).toBeVisible();
    await select('1.2.0');
    const search = page.getByRole('textbox').last();
    const lookups = () => api.fetch.mock.calls.filter(([, options]) => options?.body && JSON.parse(options.body).action === 'lookup');
    await search.fill('missing');
    expect(lookups()).toHaveLength(0);
    await page.getByRole('button', {name:'Look up tag'}).click();
    await expect.element(page.getByText('This version is no longer available from the registry.')).toBeVisible();
    await search.fill('2.0.0');
    await userEvent.keyboard('{Enter}');
    const found = page.getByRole('radio', {name:/2\.0\.0/});
    await expect.element(found).toHaveAttribute('aria-checked', 'false');
    expect(submit().textContent).toContain('1.2.0');
    expect(lookups()).toHaveLength(2);
    await found.click();
    await expect.poll(() => submit().textContent).toContain('2.0.0');
    expect(operations).toHaveLength(0);
    assertGeometry();
  });

  it.each([false, true])('shows the installed version without advertising an older template pin (unchecked=%s)', async (unchecked) => {
    recommendationUnchecked = unchecked;
    partialCatalog = true;
    service.template_source = 'git';
    service.release_status.current_release = { ...currentRelease, tag: '0.1.4777' };
    service.release_status.recommended_release = { ...currentRelease, tag: '0.1.4759' };
    candidates = [candidate('0.1.4777', 'same', { is_current: true }), candidate('0.1.4759', 'older', { is_recommended: true, recommendation_status: 'available' })];
    await mount(390, true, 'zh-CN');
    const drawer = document.querySelector<HTMLElement>('.managed-service-version-drawer')!;
    expect(drawer.querySelector('[data-release-id="0.1.4777"]')?.textContent).toContain('当前');
    expect(drawer.textContent).not.toMatch(/模板默认版本|未能核实模板来源|已保存的推荐版本|有可用更新/u);
    expect(drawer.querySelector('[data-release-id="0.1.4759"]')?.textContent).toContain('稳定版');
    expect(drawer.querySelector('[aria-checked="true"][data-release-id]')).toBeNull();
    await select('0.1.4759');
    const risks = drawer.querySelector('[data-testid="managed-release-risk-hints"]');
    expect(risks?.textContent).toContain('应用数据不会自动逆向迁移');
    expect(risks?.textContent).not.toMatch(/默认版本|non_default_release/u);
    expect(operations).toHaveLength(0);
  });

  it.each([false, true])('only suggests a verified newer stable update when the template check succeeds (unchecked=%s)', async (unchecked) => {
    partialCatalog = true;
    recommendationUnchecked = unchecked;
    service.template_source = 'git';
    service.release_status.recommended_release = { ...currentRelease, tag: '1.2.0' };
    candidates[0] = candidate('1.2.0', 'newer', { is_recommended: true, recommendation_status: 'available' });
    await mount();
    const row = document.querySelector('[data-release-id="1.2.0"]')!;
    expect(row.textContent).toContain(unchecked ? 'Stable' : 'Update available');
    expect(row.getAttribute('aria-checked')).toBe('false');
    expect(operations).toHaveLength(0);
  });

  for (const dark of [false, true]) for (const width of [1440, 390]) it(`keeps a clear single-screen update at ${width}px in ${dark ? 'dark' : 'light'} mode`, async () => {
    await mount(width, dark);
    await expect.element(page.getByRole('heading', { name: 'Workspace · Choose version', exact: true })).toBeVisible();
    await select();
    assertGeometry();
    const selectedRow = document.querySelector<HTMLElement>('.managed-release-option-selected')!;
    expect(getComputedStyle(selectedRow).boxShadow).toBe('none');
    expect(getComputedStyle(selectedRow).borderInlineStartWidth).toBe(getComputedStyle(selectedRow).borderInlineEndWidth);
    const mark = selectedRow.querySelector<SVGElement>('.managed-release-selection-mark')!;
    const versionLabel = selectedRow.querySelector<HTMLElement>('.managed-release-version-label')!;
    expect(getComputedStyle(mark).color).toBe(getComputedStyle(versionLabel).color);
    expect(mark.getBoundingClientRect().left).toBeGreaterThan(versionLabel.getBoundingClientRect().right);
    expect(document.querySelectorAll('.managed-release-selection-mark')).toHaveLength(1);
    expect(submit().textContent).toContain('Update to 1.2.0');
    expect(submit().disabled).toBe(false);
    expect(operations).toHaveLength(0);
    await screenshot(`update-${width}-${dark ? 'dark' : 'light'}`);
    const footer = document.querySelector<HTMLElement>('[data-testid="managed-release-footer"]')!;
    const bottom = footer.getBoundingClientRect().bottom;
    const result = await wheel.wheelScrollRegion({ regionSelector: '[data-testid="managed-release-candidate-scroll"]', deltaY: 500 });
    expect(result.after).toBeGreaterThan(result.before);
    expect(footer.getBoundingClientRect().bottom).toBe(bottom);
    await userEvent.click(submit());
    await expect.poll(() => document.querySelector('[data-testid="managed-release-drawer-body"]')).toBeNull();
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({ action: 'update', update_plan_id: 'plan-1.2.0', accepted_notice_revisions: {} });
  });

  it('scrolls locally in the real projected Workbench without moving its canvas or footer', async () => {
    await mount(1440, false, 'en-US', true);
    await select();
    assertGeometry();
    const viewport = { ...workbenchState!().viewport };
    const footer = document.querySelector<HTMLElement>('[data-testid="managed-release-footer"]')!;
    const footerBottom = footer.getBoundingClientRect().bottom;
    const scroll = await wheel.wheelScrollRegion({ regionSelector: '[data-testid="managed-release-candidate-scroll"]', deltaY: 420 });
    expect(scroll.after).toBeGreaterThan(scroll.before);
    expect(workbenchState!().viewport).toEqual(viewport);
    expect(footer.getBoundingClientRect().bottom).toBe(footerBottom);
    await wheel.wheelScrollRegion({ regionSelector: '[data-testid="managed-release-candidate-scroll"]', deltaY: -420 });
    await screenshot('workbench-update');
    expect(submit().disabled).toBe(false);
    await userEvent.click(submit());
    expect(operations).toHaveLength(1);
    await expect.poll(() => document.querySelector('[data-testid="managed-release-drawer-body"]')).toBeNull();
    expect(workbenchState!().viewport).toEqual(viewport);
  });

  it('shows only newly required confirmations and keeps them across version changes', async () => {
    notices = [notice];
    await mount(390);
    await select();
    expect(submit().disabled).toBe(true);
    await screenshot('new-notice-narrow');
    await userEvent.click(document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input')!.closest('label')!);
    expect(submit().disabled).toBe(false);
    await select('1.1.0');
    expect(document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input')?.checked).toBe(true);
    expect(submit().disabled).toBe(false);
    await page.getByTestId('managed-release-candidates').getByRole('button', {name:'Refresh'}).click();
    await settle();
    expect(document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input')?.checked).toBe(true);
    await userEvent.click(submit());
    expect(operations[0].accepted_notice_revisions).toEqual({ 'root-access': 2 });
  });

  it('keeps the selected release when automatic refresh finishes after selection', async () => {
    staleOpenCatalog = true;
    let releaseRefresh!: () => void;
    refreshResponseGate = new Promise<void>((resolve) => { releaseRefresh = resolve; });
    await mount();
    await expect.poll(() => refreshStarted).toBe(true);
    await select('1.1.0');
    refreshedCandidates = candidates.map((item) => ({ ...item, candidate_id: `refreshed-${item.candidate_id}` }));
    releaseRefresh();
    await expect.poll(() => document.querySelector('[data-release-id="refreshed-1.1.0"]')?.getAttribute('aria-checked')).toBe('true');
    await expect.poll(() => document.querySelector('.managed-release-plan-heading')?.textContent).toContain('1.1.0');
    expect(submit().textContent).toContain('Update to 1.1.0');
    expect(submit().disabled).toBe(false);
    await userEvent.click(submit());
    expect(api.fetch.mock.calls.filter(([url]) => url.endsWith('/update-plans')).at(-1)?.[1]?.body).toBe(JSON.stringify({ target_candidate_id: 'refreshed-1.1.0' }));
    expect(operations).toMatchObject([{ action: 'update', update_plan_id: 'plan-refreshed-1.1.0' }]);
  });

  it('requires a new selection when refresh changes the selected release identity', async () => {
    await mount(); await select('1.1.0');
    refreshedCandidates = candidates.map((item) => item.candidate_id === '1.1.0'
      ? { ...item, candidate_id: 'refreshed-1.1.0', digest: `sha256:${'c'.repeat(64)}` }
      : { ...item, candidate_id: `refreshed-${item.candidate_id}` });
    await page.getByTestId('managed-release-candidates').getByRole('button', {name:'Refresh'}).click();
    await expect.poll(() => document.querySelector('[data-release-id="refreshed-1.1.0"]')).toBeTruthy();
    expect(document.querySelector('[data-release-id="refreshed-1.1.0"]')?.getAttribute('aria-checked')).toBe('false');
    expect(document.querySelector('[data-testid="managed-update-plan"]')).toBeNull();
    expect(submit().disabled).toBe(true);
    expect(operations).toHaveLength(0);
  });

  it('starts each new release review at its heading without moving focus from the directory', async () => {
    await mount(390);
    await select();
    const detail = page.getByTestId('managed-release-plan-pane').element() as HTMLElement;
    detail.scrollTop = detail.scrollHeight;
    expect(detail.scrollTop).toBeGreaterThan(32);
    const first = document.querySelector<HTMLButtonElement>('[data-release-id="1.2.0"]')!;
    first.focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(() => detail.querySelector('h3')?.textContent).toBe('1.1.0');
    expect(detail.scrollTop).toBe(0);
    expect(document.activeElement?.getAttribute('data-release-id')).toBe('1.1.0');
  });
  it('keeps the selected plan beside a stable candidate list', async () => {
    notices = [notice];
    await mount();
    const first = document.querySelector<HTMLElement>('[data-release-id="1.2.0"]')!;
    const firstTop = first.getBoundingClientRect().top;
    await select('1.1.0');
    const selected = document.querySelector<HTMLElement>('[data-release-id="1.1.0"]')!;
    const plan = document.querySelector<HTMLElement>('[data-testid="managed-update-plan"]')!;
    expect(plan.getBoundingClientRect().left).toBeGreaterThan(selected.getBoundingClientRect().right);
    expect(document.querySelector('.managed-release-plan-heading')?.textContent).toContain('1.1.0');
    expect(first.getBoundingClientRect().top).toBe(firstTop);
    expect(document.querySelector('[data-testid="managed-release-plan-pane"]')?.contains(plan)).toBe(true);
    const checkbox = plan.querySelector<HTMLInputElement>('input')!;
    checkbox.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(selected.getAttribute('aria-checked')).toBe('true');
  });

  it('keeps required notices reachable when search hides the selected version', async () => {
    notices = [notice];
    await mount(390); await select('1.1.0');
    const search = document.querySelector<HTMLInputElement>('input[placeholder="Search versions or tags"]')!;
    await userEvent.fill(search, '1.2.0');
    expect(document.querySelector('[data-release-id="1.1.0"]')).toBeNull();
    expect(document.querySelector('[data-release-id="1.2.0"]')?.getAttribute('tabindex')).toBe('0');
    await userEvent.click(page.getByRole('button', { name: 'Review new safety notices' }));
    const checkbox = document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input')!;
    expect(document.activeElement).toBe(checkbox);
    await userEvent.keyboard(' ');
    expect(submit().disabled).toBe(false);
    expect(search.value).toBe('1.2.0');
    await userEvent.click(submit());
    expect(operations[0]).toMatchObject({ update_plan_id: 'plan-1.1.0', accepted_notice_revisions: { 'root-access': 2 } });
  });

  for (const [width, dark, locale] of [[1440, false, 'zh-CN'], [1440, true, 'zh-CN'], [390, false, 'zh-CN'], [390, true, 'de-DE']] as const) it(`keeps long preview versions and their explanations connected at ${width}px in ${locale} ${dark ? 'dark' : 'light'}`, async () => {
    notices = [
      { id: 'community-image', revision: 1, severity: 'warning', acknowledgement_required: false },
      { id: 'credentials', revision: 1, severity: 'info', acknowledgement_required: false },
    ];
    candidates[1] = candidate('1.1.0', 'older', { tag: '0.1.6-alpha.1-r1-market.1', channel: 'preview' });
    await mount(width, dark, locale); await select('1.1.0');
    assertGeometry();
    const plan = document.querySelector<HTMLElement>('[data-testid="managed-update-plan"]')!;
    expect(document.querySelector('[data-testid="managed-release-plan-pane"]')?.contains(plan)).toBe(true);
    expect(plan.querySelector('input')).toBeNull();
    expect(plan.querySelectorAll('[data-notice-id]')).toHaveLength(2);
    const buttonText = submit().querySelector<HTMLElement>('span span')!;
    expect(buttonText.scrollWidth).toBeLessThanOrEqual(buttonText.clientWidth + 1);
    await screenshot(`preview-${width}-${locale}-${dark ? 'dark' : 'light'}`);
    await userEvent.click(submit());
    expect(operations).toMatchObject([{action:'update',stop_for_update:true}]);
  });

  it('keeps keyboard-operated version details in the local viewport with a fixed footer', async () => {
    await mount(390); await select();
    const footer = document.querySelector<HTMLElement>('[data-testid="managed-release-footer"]')!;
    const footerTop = footer.getBoundingClientRect().top;
    const details = document.querySelector<HTMLDetailsElement>('[data-testid="managed-update-plan"] details')!;
    details.querySelector('summary')!.focus();
    await userEvent.keyboard('{Enter}');
    expect(details.open).toBe(true);
    await userEvent.keyboard('{End}');
    expect(document.querySelector('[data-release-id="1.2.0"]')?.getAttribute('aria-checked')).toBe('true');
    await userEvent.keyboard('{Home}');
    await expect.poll(() => document.querySelector<HTMLElement>('[data-testid="managed-release-candidate-scroll"]')!.scrollTop).toBe(0);
    assertGeometry();
    expect(footer.getBoundingClientRect().top).toBe(footerTop);
    await screenshot('details-narrow');
  });

  it('does not repeat a previously saved confirmation', async () => {
    notices = [notice]; accepted = { 'root-access': 2 };
    await mount(); await select();
    expect(document.querySelector('[data-testid="managed-update-plan"] input')).toBeNull();
    expect(submit().disabled).toBe(false);
    await userEvent.click(submit());
    expect(operations[0].accepted_notice_revisions).toEqual({});
  });

  it('admits one explicitly authorized stop and version switch', async () => {
    await mount(); await select('0.18.0');
    expect(submit().textContent).toBe('Stop and switch to 0.18.0');
    await screenshot('stop-before-downgrade');
    await userEvent.click(submit());
    await expect.poll(() => operations.map((item) => item.action)).toEqual(['update']);
    expect(operations[0]).toMatchObject({stop_for_update: true, update_plan_id: 'plan-0.18.0'});
  });

  it.each([[1440,false],[390,true]] as const)('keeps new permissions and inputs in the selected plan at %ipx', async (width,dark) => {
    sourcePlan = {runtime_changes:[{field:'mounts',details:['workspace → /workspace (rw)']}],requires_runtime_consent:true,missing_parameters:[{name:'API_KEY',label:'API key',type:'secret'}]};
    await mount(width,dark); await select();
    const consent = page.getByRole('checkbox', {name:'Allow these runtime changes'});
    const input = page.getByLabelText('API key');
    await expect.element(input).toHaveAttribute('type','password');
    await screenshot(`runtime-changes-${width}-${dark ? 'dark' : 'light'}`);
    const allow = () => userEvent.click(consent.element().closest('label')!);
    await allow(); expect(submit().disabled).toBe(true);
    await input.fill('private-fixture'); expect(submit().disabled).toBe(false);
    await select('0.18.0'); await expect.element(consent).not.toBeChecked(); await expect.element(input).toHaveValue('');
    expect(submit().disabled).toBe(true);expect(operations).toHaveLength(0);
    await allow();await input.fill('fresh-fixture');await userEvent.click(submit());
    expect(operations).toMatchObject([{action:'update',stop_for_update:true,accept_runtime_changes:true,update_parameters:{API_KEY:'fresh-fixture'}}]);
  });

  it('keeps submission failures in place with the accepted new notice', async () => {
    notices = [notice]; failure = 'OPERATION_CONFLICT';
    await mount(); await select();
    await userEvent.click(document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input')!.closest('label')!);
    await userEvent.click(submit());
    await expect.poll(() => document.querySelector('[data-testid="managed-release-footer"] [role="alert"]')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Backend details');
    expect(document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input')?.checked).toBe(true);
    await screenshot('submission-failure');
    failure = '';
    await userEvent.click(submit());
    await expect.poll(() => document.querySelector('[data-testid="managed-release-drawer-body"]')).toBeNull();
  });

  it('keeps the list and dismissal usable while verifying', async () => {
    pendingPlan = true;
    await mount(390); await select();
    expect(submit().textContent).toBe('Verifying selected version…');
    expect(submit().disabled).toBe(true);
    assertGeometry();
    await screenshot('verifying-narrow');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.querySelector('[data-testid="managed-release-drawer-body"]')).toBeNull();
    expect(operations).toHaveLength(0);
  });

  it('prevents duplicate submissions while awaiting backend admission', async () => {
    pendingSubmission = true;
    await mount(); await select();
    await userEvent.click(submit());
    expect(submit().disabled).toBe(true);
    submit().click();
    expect(operations).toHaveLength(1);
    expect(document.querySelector('[data-testid="managed-release-drawer-body"]')).toBeTruthy();
  });

  it.each([320, 390])('supports radio keyboard selection and long translated copy at %ipx', async (width) => {
    const version = '1.2.0-development-with-a-long-release-identifier';
    candidates[0] = candidate('1.2.0', 'newer', { tag: version });
    await mount(width, true, 'de-DE');
    const first = document.querySelector<HTMLButtonElement>('[data-release-id="1.2.0"]')!;
    first.focus();
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(() => document.querySelector('[data-release-id="1.1.0"]')?.getAttribute('aria-checked')).toBe('true');
    await userEvent.keyboard('{ArrowUp}');
    await expect.poll(() => document.querySelector('[data-testid="managed-update-plan"]')).toBeTruthy();
    assertGeometry();
    const label = createTestI18nHelpers('de-DE').t('webServices.managed.updateTo', { version });
    await expect.element(submit()).toHaveAccessibleName(label);
    expect(submit().title).toBe(label);
    const versionText = submit().querySelector<HTMLElement>('.truncate')!;
    expect(versionText.textContent).toBe(version);
    expect(versionText.scrollWidth).toBeGreaterThan(versionText.clientWidth);
    expect(getComputedStyle(versionText).textOverflow).toBe('ellipsis');
    for (const control of document.querySelectorAll<HTMLButtonElement>('.managed-release-actions button')) {
      expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(width);
      expect(getComputedStyle(control).whiteSpace).toBe('nowrap');
    }
    await screenshot(`long-version-german-dark-${width}`);
  });
  it('shows the running installed version after a download fails before stopping', async () => {
    const original = api.fetch.getMockImplementation()!;
    api.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.endsWith('/operations')) return { operation_id: 'failed-download', service_id: service.service_id, action: 'update', state: 'failed', stage: 'pulling', progress_current: 2, progress_total: 7, error_code: 'IMAGE_PULL_FAILED' };
      if (url.endsWith('/inspection')) return { ...service, facts: { presence: 'present', runtime: 'running', ownership: 'verified', checked_at_unix_ms: Date.now(), resources: [] } };
      return original(url, options);
    });
    await mount(); await select();
    await userEvent.click(submit());
    await expect.poll(() => document.querySelector('[data-testid="managed-release-drawer-body"]')).toBeNull();
    await expect.poll(() => document.querySelector('[data-testid="service-management-drawer"]')).toBeTruthy();
    await expect.poll(() => document.querySelector('.service-management-conclusion')?.textContent).toBe('Running');
    expect(document.querySelector('.service-management-identity')?.textContent).toContain('1.0.0');
    expect(document.querySelector('.service-operation-heading')?.textContent).toContain('Update');
    const releasePath = document.querySelector('.service-operation-release')?.textContent ?? '';
    expect(releasePath).toContain('1.0.0');
    expect(releasePath).toContain('1.2.0');
    const operationTrack = document.querySelector('.service-management-panel .service-operation-track');
    expect(operationTrack?.querySelectorAll(':scope > span')).toHaveLength(7);
    expect(operationTrack?.querySelector(':scope > [data-state="failed"]')).not.toBeNull();
    await userEvent.click(page.getByTestId('service-management-drawer').getByRole('button', { name: 'Execution details', exact: true }));
    expect(document.querySelector('.service-management-execution .service-operation-release')?.textContent).toContain('1.2.0');
    expect(document.querySelector('.service-management-footer')?.textContent).not.toContain('Closing keeps the operation running.');
  });

  it('clears unsaved confirmations when the drawer is closed', async () => {
    notices = [notice];
    await mount(); await select();
    await userEvent.click(document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input')!.closest('label')!);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.querySelector('[data-testid="managed-release-drawer-body"]')).toBeNull();
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-testid="managed-service-version"]')!);
    await expect.poll(() => document.querySelector('[data-release-id="1.2.0"]')).toBeTruthy();
    await select();
    expect(document.querySelector<HTMLInputElement>('[data-testid="managed-update-plan"] input')?.checked).toBe(false);
    expect(submit().disabled).toBe(true);
  });

  it('reprepares a stale plan but never resubmits without another click', async () => {
    failure = 'UPDATE_PLAN_STALE';
    await mount(); await select();
    await userEvent.click(submit());
    await expect.poll(() => api.fetch.mock.calls.filter(([url]) => url.endsWith('/update-plans')).length).toBe(2);
    expect(operations).toHaveLength(1);
    expect(document.querySelector('[data-testid="managed-release-footer"]')?.textContent).toContain('Check the refreshed details');
    expect(document.querySelector('[data-release-id="1.2.0"]')?.getAttribute('aria-checked')).toBe('true');
    failure = '';
    await userEvent.click(submit());
    expect(operations).toHaveLength(2);
  });

  it('keeps unavailable versions disabled and does not prepare them', async () => {
    candidates[0] = candidate('1.2.0', 'newer', { selectable: false, verification_status: 'unavailable', reason_code: 'PLATFORM_UNAVAILABLE' });
    await mount();
    expect(document.querySelector<HTMLButtonElement>('[data-release-id="1.2.0"]')?.disabled).toBe(true);
    expect(submit().disabled).toBe(true);
    expect(api.fetch.mock.calls.some(([url]) => url.endsWith('/update-plans'))).toBe(false);
  });

  it('labels a moved image tag as replacement and preserves the stop requirement', async () => {
    candidates[0] = candidate('1.2.0', 'unknown', { tag: 'latest', tag_moved: true });
    service = { ...service, desired_state: 'stopped', observed_state: 'stopped' };
    await mount(); await select();
    expect(submit().textContent).toBe('Replace image: latest');
    expect(submit().disabled).toBe(false);
  });

  it('uses the same inline preparation for npm Host updates', async () => {
    service = { ...service, deployment: 'host', release_status: { ...service.release_status, current_release: { ...currentRelease, kind: 'npm' } } };
    candidates[0] = candidate('1.2.0', 'newer', { source_kind: 'npm', version: '1.2.0', integrity: 'sha512-exact-release' });
    await mount(); await select();
    expect(submit().textContent).toBe('Update to 1.2.0');
    await userEvent.click(submit());
    expect(operations[0]).toMatchObject({ action: 'update' });
  });

});
