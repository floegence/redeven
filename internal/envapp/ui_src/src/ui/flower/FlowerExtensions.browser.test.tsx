import { agentPluginsFixture } from './agentPluginsFixture';
import '../../index.css';
import { FloeProvider, useTheme } from '@floegence/floe-webapp-core';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FlowerExtensionsSurface } from '../../../../../flower_ui/src/extensions/FlowerExtensionsSurface';
import { AgentPluginCatalogView } from '../../../../../flower_ui/src/extensions/AgentPluginCatalog';
import { FlowerExtensionsContext, extensionI18n } from '../../../../../flower_ui/src/extensions/context';
import type { FlowerExtensionsAdapter, MCPServer, MCPServerInput, MCPOAuthStatus, SkillCatalogEntry } from '../../../../../flower_ui/src/extensions/types';
import { expectSingleInputFocus } from '../../styles/inputFocus.test-support';

let host: HTMLDivElement;
let dispose: (() => void) | undefined;
let theme: ReturnType<typeof useTheme>;
function ThemeObserver() { theme = useTheme(); return null; }
const suppliedSkillIcon = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#25675f"/><path d="m12 11-5 5 5 5m8-10 5 5-5 5" stroke="white" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>');
const suppliedMCPIcon = (dark: boolean) => 'data:image/svg+xml;base64,' + btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${dark ? '#c8e5fa' : '#244d79'}"/><path d="m10 10 12 12m0-12L10 22" stroke="${dark ? '#244d79' : '#c8e5fa'}" stroke-width="2"/><g fill="${dark ? '#244d79' : '#c8e5fa'}"><circle cx="9" cy="9" r="3"/><circle cx="23" cy="9" r="3"/><circle cx="9" cy="23" r="3"/><circle cx="23" cy="23" r="3"/></g></svg>`);
const skills: SkillCatalogEntry[] = [
  { id: 'review', name: 'code-review', description: 'Review changes with a focus on correctness, clear architecture, and maintainability.', path: '/Users/alex/.redeven/skills/code-review/SKILL.md', scope: 'user', enabled: true, effective: true },
  { id: 'routing', name: 'environment-routing', description: 'Choose the right environment for remote diagnostics and project work.', path: '/runtime/skills/environment-routing/SKILL.md', scope: 'system', enabled: true, effective: true },
  { id: 'writing', name: 'technical-writing', description: 'Turn complex ideas into concise, useful documentation.', path: '/Users/alex/.agents/skills/technical-writing/SKILL.md', scope: 'user_agents', enabled: false, effective: false },
];
const server: MCPServer = { id: 'workspace', revision: 1, name: 'Workspace tools', transport: 'http', url: 'https://tools.example.com/mcp', header_keys: ['Authorization'], env_keys: [], enabled: true, checked_at: 1780000000000, tools: [{ name: 'find_document', description: 'Find documents in the connected workspace.' }, { name: 'create_task', description: 'Create a task with an owner and due date.' }] };
function fixture(empty = false, count = 0) {
  let servers: readonly MCPServer[] = empty ? [] : [server, { ...server, id: 'local', name: 'Local workspace', transport: 'stdio', url: undefined, workspace: { mode: 'managed' }, working_directory: '/state/ai/mcp/servers/local/work', command: 'workspace-mcp', args: ['--read-only'], header_keys: [], env_keys: ['API_KEY'], enabled: false }];
  const catalogSkills = count ? Array.from({ length: count }, (_, index) => ({ ...skills[index % skills.length], id: `skill-${index}`, name: `skill-${String(index + 1).padStart(2, '0')}`, path: `/skills/skill-${index}/SKILL.md` })) : skills;
  if (count) servers = Array.from({ length: count }, (_, index) => ({ ...server, id: `server-${index}`, name: `Workspace ${String(index + 1).padStart(2, '0')}` }));
  const [admin, setAdmin] = createSignal(true);
  const saveMCP = vi.fn(async (input: MCPServerInput) => {
    const next: MCPServer = { ...input, id: input.id ?? 'mcp_generated', name: input.name ?? 'Project tools', revision: input.revision + 1, header_keys: Object.keys(input.headers ?? {}), env_keys: Object.keys(input.env ?? {}), checked_at: server.checked_at, tools: server.tools };
    servers = [...servers.filter(item => item.id !== input.id), next]; return { servers };
  });
  const deleteMCP = vi.fn(async ({ id }: { id: string }) => { servers = servers.filter(item => item.id !== id); return { servers }; });
  const adapter: FlowerExtensionsAdapter = {
    plugins: agentPluginsFixture(),
    canInteract: () => true, canAdmin: admin,
    listSkills: vi.fn(async () => ({ skills: empty ? [] : catalogSkills, catalog_version: 1 })),
    listSkillSources: vi.fn(async () => ({ items: [{ skill_path: skills[0].path, source_type: 'github_import', source_id: 'example/skills#code-review' }, { skill_path: skills[1].path, source_type: 'system_bundle', source_id: 'redeven' }] })),
    toggleSkill: vi.fn(async () => ({ skills, catalog_version: 2 })),
    createSkill: vi.fn(async () => ({ skills, catalog_version: 2 })),
    deleteSkill: vi.fn(async () => ({ skills, catalog_version: 2 })),
    reinstallSkill: vi.fn(async () => ({ catalog: { skills, catalog_version: 2 }, reinstalled: [] })),
    validateSkillImport: vi.fn(async () => ({ resolved: [] })),
    importSkills: vi.fn(async () => ({ catalog: { skills, catalog_version: 2 }, imports: [] })),
    browseSkillTree: vi.fn(async () => ({ root: '/skills', dir: '.', entries: [{ name: 'SKILL.md', path: 'SKILL.md', is_dir: false, size: 200, modified_at_unix_ms: 1 }] })),
    browseSkillFile: vi.fn(async () => ({ root: '/skills', file: 'SKILL.md', encoding: 'utf8', truncated: false, size: 15, content: '# Code review' })),
    listMCP: vi.fn(async () => ({ servers })), saveMCP, deleteMCP,
    checkMCP: vi.fn(async () => ({ servers })),
  };
  return { adapter, setAdmin, saveMCP, deleteMCP };
}
async function mount(width = 1280, dark = false, locale = 'en-US', empty = false, count = 0, setup?: (adapter: FlowerExtensionsAdapter) => void, embedded = false) {
  await page.viewport(width, 850);
  localStorage.removeItem('extensions-test-theme');
  const state = fixture(empty, count); host = document.createElement('div'); host.style.height = '830px'; document.body.append(host);
  setup?.(state.adapter);
  const [active, setActive] = createSignal(true);
  const onBack = vi.fn();
  dispose = render(() => <FloeProvider config={{ theme: { storageKey: 'extensions-test-theme', defaultTheme: dark ? 'dark' : 'light' } }}><ThemeObserver /><FlowerExtensionsSurface presentation={embedded ? 'embedded' : 'standalone'} active={active()} adapter={state.adapter} i18n={extensionI18n(locale)} onBack={onBack} /></FloeProvider>, host);
  theme.setTheme(dark ? 'dark' : 'light');
  await expect.poll(() => document.documentElement.classList.contains('dark')).toBe(dark);
  await expect.poll(() => state.adapter.plugins.list).toHaveBeenCalled();
  return { ...state, setActive, onBack };
}
async function mountSkills(...args: Parameters<typeof mount>) {
  const state = await mount(...args);
  await page.getByRole('tab', { name: extensionI18n(args[2]).t('skills'), exact: true }).click();
  await expect.poll(() => state.adapter.listSkills).toHaveBeenCalled();
  return state;
}
function noOverflow() {
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth + 1);
  const panel = host.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!;
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
  for (const button of panel.querySelectorAll('button')) {
    if (!button.getClientRects().length) continue;
    expect(getComputedStyle(button).whiteSpace).toBe('nowrap');
    const box = button.getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(host.getBoundingClientRect().right + 1);
    expect(box.left).toBeGreaterThanOrEqual(host.getBoundingClientRect().left - 1);
  }
}
beforeEach(() => { vi.spyOn(console, 'warn'); });
afterEach(() => {
  dispose?.(); host?.remove(); document.documentElement.classList.remove('dark');
  const warnings = vi.mocked(console.warn).mock.calls.filter(([message]) => String(message).includes('computations created outside'));
  vi.restoreAllMocks();
  expect(warnings, 'extension navigation keeps reactive work inside its owner').toEqual([]);
});

it('lets the settings host own the embedded category heading, close action and scroll', async () => {
  const state = await mount(700, false, 'en-US', false, 0, undefined, true);
  expect(host.querySelector('.flower-extensions-header')).toBeNull();
  expect(host.querySelector('h1')).toBeNull();
  expect(host.querySelector(`button[aria-label="${extensionI18n('en-US').t('back')}"]`)).toBeNull();
  const content = host.querySelector<HTMLElement>('.flower-extensions-content')!;
  expect(getComputedStyle(content).overflowY).toBe('visible');
  const panel = host.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!;
  expect(getComputedStyle(panel).paddingInlineStart).toBe('0px');
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('tab', { name: 'Skills', exact: true }).click();
  expect(state.onBack).not.toHaveBeenCalled();
  expect(host.querySelectorAll('[role="tabpanel"]:not([hidden])')).toHaveLength(1);
  noOverflow();
});

it('retains the standalone extension page heading and navigation back', async () => {
  const state = await mount();
  await page.getByRole('button', { name: extensionI18n('en-US').t('back'), exact: true }).click();
  expect(state.onBack).toHaveBeenCalledOnce();
  expect(host.querySelector('h1')?.textContent).toBe(extensionI18n('en-US').t('title'));
});

it('separates primary tabs from the page title and keeps plugin empty state concise', async () => {
  await mount(1280, false, 'zh-CN');
  const header = host.querySelector<HTMLElement>('.flower-extensions-header')!;
  const navigation = host.querySelector<HTMLElement>('.flower-extensions-tabs')!;
  expect(navigation.getBoundingClientRect().top).toBeGreaterThanOrEqual(header.getBoundingClientRect().bottom - 1);
  expect([...navigation.querySelectorAll('[role=tab]')].map(tab => tab.textContent?.trim())).toEqual(['插件', '技能', 'MCP']);
  await expect.element(page.getByRole('tab', { name: '插件', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => host.querySelector('.flower-plugin-empty')).not.toBeNull();
  const panel = host.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!;
  expect(panel.querySelector('h2')).toBeNull();
  expect(panel.textContent).not.toContain('为 Flower 安装');
  expect(panel.textContent).not.toContain('环境：');
  expect(panel.querySelector('.flower-plugin-empty p')).toBeNull();
  expect(panel.querySelector('.flower-plugin-empty h3')?.textContent).toBe('暂无插件');
  expect(panel.querySelector('input[type="search"]')).toBeNull();
  await expect.element(page.getByRole('button', { name: '安装插件', exact: true })).toBeVisible();
  noOverflow();
});

it('hides discovery until a catalog is configured', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'No plugins yet', exact: true })).toBeVisible();
  expect(host.querySelector('.flower-plugin-segments')).toBeNull();
  await expect.element(page.getByRole('textbox', { name: 'Catalog URL', exact: true })).not.toBeInTheDocument();
  expect(state.adapter.plugins.catalog).not.toHaveBeenCalled();
  await expect.element(page.getByRole('button', { name: 'Install plugin', exact: true })).toBeVisible();
});

function bundledPlugin(adapter: FlowerExtensionsAdapter, upgrading = false, installed = upgrading) {
  const pkg = { manifest: { name: 'cli-agents', version: '1.1.0', description: 'Delegate a task to an installed CLI agent.' }, skills: [{ key: 'skill:cli-agents', name: 'cli-agents', description: 'Delegate a one-shot task.', path: 'skills/cli-agents/SKILL.md' }], mcp: {}, diagnostics: [] };
  const install = { id: 'official-install-1', revision: 1, source: { type: 'builtin' as const, repository: 'floegence/agent-plugins', path: 'plugins/cli-agents' }, digest: 'a'.repeat(64), package: pkg, enabled: true, components: { 'skill:cli-agents': { enabled: true } } };
  const previous = { ...pkg, manifest: { ...pkg.manifest, version: '1.0.0' } };
  const oldInstall = { ...install, package: previous, enabled: false, components: { 'skill:cli-agents': { enabled: false } }, update: { available: true, failed: false, checked_at: 0 } };
  if (upgrading) vi.mocked(adapter.plugins.prepare).mockResolvedValue({
    id: 'offline-update', kind: 'update', status: 'ready', install_id: install.id, expected_revision: install.revision,
    source: install.source, digest: install.digest, package: pkg, previous, expires_at: Date.now() + 60000,
  });
  vi.mocked(adapter.plugins.list).mockImplementation(async () => ({
    items: installed ? [upgrading ? oldInstall : install] : [], operations: [], revision: 1, target: 'Environment', can_launch: true,
    sources: [{ id: 'team', name: 'Team', url: 'https://example.com/unreachable.json' }],
    official: [{ id: 'cli-agents', version: pkg.manifest.version, description: pkg.manifest.description, installed_id: installed ? install.id : undefined, enabled: installed && !upgrading, update_available: upgrading }],
  }));
  vi.mocked(adapter.plugins.installOfficial).mockImplementation(async () => { installed = true; return install; });
  vi.mocked(adapter.plugins.catalog).mockRejectedValue(new Error('catalog_unreachable'));
}

it('offers OpenCode on the bundled update and preserves disabled choices during review', async () => {
  const { adapter } = await mount(900, false, 'en-US', false, 0, api => bundledPlugin(api, true));
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  const card = page.getByRole('article', { name: 'cli-agents' });
  await expect.element(card).toHaveTextContent('OpenCode');
  await card.getByRole('button', { name: 'Manage' }).click();
  const detail = page.getByRole('dialog', { name: 'cli-agents' });
  await expect.element(detail).toHaveTextContent('1.0.0');
  await expect.element(detail).not.toHaveTextContent('OpenCode');
  await detail.getByRole('button', { name: 'Review', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Check for updates' });
  await expect.element(review).toHaveTextContent('1.1.0');
  await expect.element(review).toHaveTextContent('OpenCode');
  await expect.element(review.getByRole('checkbox', { name: 'skill:cli-agents' })).not.toBeChecked();
  await expect.element(review.getByRole('switch')).not.toBeChecked();
  expect(adapter.plugins.prepare).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ install_id: 'official-install-1', revision: 1, source: expect.objectContaining({ type: 'builtin' }) }));
  expect(adapter.plugins.catalog).not.toHaveBeenCalled();
  expect(adapter.plugins.commit).not.toHaveBeenCalled();
});

it('shows and installs the bundled official plugin without loading a remote catalog', async () => {
  const { adapter, setAdmin } = await mount(900, false, 'en-US', false, 0, bundledPlugin, true);
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  const card = page.getByRole('article', { name: 'cli-agents' });
  await expect.element(card).toBeVisible();
  await expect.element(card).toHaveTextContent('Floegence');
  const install = card.getByRole('button', { name: 'Install and enable' });
  setAdmin(false);
  await expect.element(install).toBeDisabled();
  setAdmin(true);
  await page.screenshot();
  await install.click();
  await expect.element(card.getByRole('button', { name: 'Manage' })).toBeVisible();
  expect(adapter.plugins.installOfficial).toHaveBeenCalledExactlyOnceWith({ id: 'cli-agents' });
  expect(adapter.plugins.prepare).not.toHaveBeenCalled();
  expect(adapter.plugins.catalog).not.toHaveBeenCalled();
  expect(host.querySelector('.flower-extension-error')).toBeNull();
  await card.getByRole('button', { name: 'Manage' }).click();
  await expect.element(page.getByRole('dialog', { name: 'cli-agents' })).toBeVisible();
  await expect.element(page.getByRole('switch', { name: 'skill:cli-agents: Enabled', exact: true })).toBeChecked();
  await expect.element(page.getByRole('dialog')).toHaveTextContent('verify the result');
  expect(document.querySelector('.flower-plugin-detail .flower-plugin-terminal-icon')).not.toBeNull();
});

it.each([[900, false, 'zh-CN'], [360, true, 'en-US']] as const)('previews the offline Skill and copies examples without execution at %ipx', async (width, dark, locale) => {
  const { adapter, setAdmin } = await mount(width, dark, locale, false, 0, bundledPlugin);
  const { t } = extensionI18n(locale);
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  await page.getByRole('tab', { name: t('plugins'), exact: true }).click();
  await expect.element(page.getByRole('article', { name: 'cli-agents' })).toHaveTextContent('OpenCode');
  await page.screenshot({ path: '__screenshots__/flower-plugins/official-' + width + '.png' });
  setAdmin(false);
  await page.getByRole('button', { name: t('details', { name: 'cli-agents' }) }).click();
  const dialog = page.getByRole('dialog', { name: 'cli-agents' });
  const install = dialog.getByRole('button', { name: t('plugins.installEnable') });
  await expect.element(install).toBeDisabled();
  await dialog.getByRole('button', { name: /OpenCode/ }).click();
  expect(copy).toHaveBeenCalledExactlyOnceWith(t('plugins.exampleReview'));
  expect(adapter.plugins.installOfficial).not.toHaveBeenCalled();
  setAdmin(true);
  await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)));
  expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth + 1);
  await page.screenshot({ path: '__screenshots__/flower-plugins/preview-' + width + '.png' });
  await install.click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(adapter.plugins.installOfficial).toHaveBeenCalledTimes(1);
  expect(adapter.plugins.catalog).not.toHaveBeenCalled();
  noOverflow();
});

it('keeps the offline official gallery available after a catalog fails on a narrow screen', async () => {
  const { adapter } = await mount(360, true, 'zh-CN', false, 0, bundledPlugin);
  await page.getByRole('tab', { name: '插件', exact: true }).click();
  await expect.element(page.getByRole('button', { name: '安装并启用' })).toBeVisible();
  noOverflow();
  expect(adapter.plugins.catalog).not.toHaveBeenCalled();
  await page.getByRole('button', { name: '发现', exact: true }).click();
  await expect.element(page.getByText('在线目录暂不可用，已安装的插件仍可使用。')).toBeVisible();
  expect(host.querySelector('.flower-extension-empty [role=alert]')).toBeNull();
  await page.getByRole('button', { name: '官方', exact: true }).click();
  await expect.element(page.getByText('在线目录暂不可用，已安装的插件仍可使用。')).not.toBeInTheDocument();
  await page.screenshot();
  await page.getByRole('button', { name: '安装并启用' }).click();
  await expect.element(page.getByRole('button', { name: '管理', exact: true })).toBeVisible();
  expect(adapter.plugins.catalog).toHaveBeenCalledTimes(1);
  noOverflow();
});

it.each([false, true])('groups the embedded library and searches localized and technical names (dark=%s)', async dark => {
  const { t } = extensionI18n('zh-CN');
  const mode = dark ? 'dark' : 'light';
  const names = ['redeven-app-authoring', 'redeven-automation-authoring', 'redeven-environment', 'redeven-tessiven'];
  const originals = names.map(name => ({ ...skills[1], scope: 'system_bundle', name, id: name, path: '/skills/' + name + '/SKILL.md', description: 'Instructions for ' + name }));
  const { adapter } = await mount(780, dark, 'zh-CN', false, 0, api => {
    bundledPlugin(api, false, true);
    vi.mocked(api.listSkills).mockResolvedValue({ catalog_version: 1, skills: [
      { ...skills[0], scope: 'agent_plugin', plugin_id: 'official-install-1', plugin_name: 'cli-agents', name: 'cli-agents@official-install-1/cli-agents' },
      ...originals,
      { ...skills[0], scope: 'user_agents', id: 'review-user', icons: [{ src: suppliedSkillIcon }], description: '检查代码变更，标出潜在的回归问题' },
      { ...skills[2], description: '将复杂的技术内容整理成易读的文档' },
    ] });
    vi.mocked(api.listMCP).mockResolvedValue({ servers: [
      { ...server, name: '团队工作区', icons: [{ src: suppliedMCPIcon(dark) }], tools: [{ name: 'find_document', description: '在工作区中搜索文档。' }, { name: 'create_task', description: '创建任务并指定负责人和截止时间。' }] },
      { ...server, name: '项目文档', id: 'docs', url: 'https://docs.example.com/mcp', tools: [{ name: 'find_reference', description: 'Search the project reference.' }] },
      { ...server, name: '本地文件', id: 'files', transport: 'stdio', command: 'workspace-mcp', url: undefined, tools: [] },
      { ...server, name: '版本管理', id: 'git', transport: 'stdio', command: 'git-mcp', url: undefined, enabled: false, tools: [] },
    ] });
  }, true);
  host.style.padding = '18px';
  expect(adapter.listSkills).not.toHaveBeenCalled();
  await page.getByRole('tab', { name: '技能', exact: true }).click();
  await expect.element(page.getByText(t('plugins.cliAgentsSkill'), { exact: true })).toBeVisible();
  const groups = () => [...host.querySelectorAll('[role=tabpanel]:not([hidden]) .flower-extension-group')];
  expect(groups().map(group => group.querySelectorAll('article').length)).toEqual([1, 4, 2]);
  const glyphs = groups()[1].querySelectorAll('.flower-extension-icon svg');
  expect(new Set([...glyphs].map(svg => svg.innerHTML)).size).toBe(4);
  noOverflow();
  await page.screenshot({ path: '__screenshots__/flower-extensions/library-skills-' + mode + '.png' });
  const scope = page.getByRole('combobox', { name: t('skillsSettings.scopeLabel') });
  await scope.click();
  await page.getByRole('option', { name: t('plugins'), exact: true }).click();
  expect(groups()).toHaveLength(1);
  await expect.element(page.getByRole('heading', { name: 'cli-agents', exact: true })).toBeVisible();
  await scope.click();
  await page.getByRole('option', { name: t('all'), exact: true }).click();
  const search = page.getByRole('textbox', { name: '搜索' });
  for (const term of ['自动化工作流', 'redeven-automation-authoring', '在画布上']) {
    await search.fill(term);
    expect(groups()).toHaveLength(1);
    await expect.element(page.getByRole('heading', { name: '自动化工作流', exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: t('details', { name: '自动化工作流' }) }).click();
  await expect.element(page.getByText(names[1], { exact: true })).toBeVisible();
  await expect.element(page.getByText(originals[1].description, { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: t('details', { name: '团队工作区' }) }).click();
  expect(groups().map(group => group.querySelectorAll('article').length)).toEqual([2, 2]);
  await expect.element(page.getByText('find_document', { exact: true })).toBeVisible();
  noOverflow();
  await page.screenshot({ path: '__screenshots__/flower-extensions/library-mcp-' + mode + '.png' });
  await page.getByRole('searchbox', { name: t('search') }).fill('find_document');
  expect(groups()).toHaveLength(1);
  expect(groups()[0].querySelectorAll('article')).toHaveLength(1);
  await expect.element(page.getByText('find_document', { exact: true })).toBeVisible();
  expect(adapter.plugins.catalog).not.toHaveBeenCalled();
});

it('keeps third-party descriptions for names shared with bundled skills', async () => {
  await mountSkills(740, false, 'en-US', false, 0, api => {
    bundledPlugin(api, false, true);
    vi.mocked(api.listSkills).mockResolvedValue({ catalog_version: 1, skills: [
      { ...skills[0], name: 'redeven-environment' },
      { ...skills[1], scope: 'agent_plugin', plugin_id: 'custom', plugin_name: 'cli-agents', name: 'cli-agents@custom/cli-agents' },
    ] });
  }, true);
  for (const skill of skills.slice(0, 2)) await expect.element(page.getByText(skill.description, { exact: true })).toBeVisible();
});

it('gives every entry a compact, stable identity icon across filtering and tabs', async () => {
  await mountSkills();
  await expect.element(page.getByRole('heading', { name: 'code-review', exact: true })).toBeVisible();
  const first = host.querySelector<HTMLElement>('.flower-extension-icon');
  expect(first).not.toBeNull();
  expect(first).toHaveAttribute('aria-hidden', 'true');
  expect(first!.textContent).toBe('CR');
  const identity = first!.outerHTML;
  expect(first!.getBoundingClientRect().width).toBe(32);
  expect(host.querySelectorAll('.flower-extension-icon')).toHaveLength(skills.length);
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('technical');
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('');
  expect(host.querySelector('.flower-extension-icon')!.outerHTML).toBe(identity);
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'Workspace tools', exact: true })).toBeVisible();
  const icons = host.querySelectorAll('[role="tabpanel"]:not([hidden]) .flower-extension-icon');
  expect(icons).toHaveLength(2);
  expect(icons[0].querySelector('svg')).not.toBeNull();
  expect(icons[1].querySelector('svg')?.innerHTML).not.toBe(icons[0].querySelector('svg')?.innerHTML);
});

it.each([false, true])('uses supplied skill and MCP icons and reacts to theme changes (dark=%s)', async dark => {
  await mountSkills(1280, dark, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.listSkills).mockResolvedValue({ catalog_version: 1, skills: [{ ...skills[0], icons: [{ src: suppliedSkillIcon }] }, ...skills.slice(1)] });
    vi.mocked(adapter.listMCP).mockResolvedValue({ servers: [{ ...server, icons: [{ src: suppliedMCPIcon(false), theme: 'light' }, { src: suppliedMCPIcon(true), theme: 'dark' }] }] });
  });
  const skillImage = () => host.querySelector<HTMLImageElement>('.flower-extension-icon img');
  await expect.poll(() => skillImage()?.naturalWidth).toBeGreaterThan(0);
  expect(skillImage()).toHaveAttribute('src', suppliedSkillIcon);
  expect(skillImage()).toHaveAttribute('alt', '');
  expect(host.querySelector('.flower-extension-icon svg')).toBeNull();
  await page.screenshot({ path: `__screenshots__/flower-extension-icons/skills-${dark ? 'dark' : 'light'}.png` });
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  const serverImage = () => host.querySelector<HTMLImageElement>('[role="tabpanel"]:not([hidden]) .flower-extension-icon img');
  await expect.poll(() => serverImage()?.getAttribute('src')).toBe(suppliedMCPIcon(dark));
  await expect.poll(() => serverImage()?.naturalWidth).toBeGreaterThan(0);
  expect(serverImage()).toHaveAttribute('src', suppliedMCPIcon(dark));
  await page.screenshot({ path: `__screenshots__/flower-extension-icons/mcp-${dark ? 'dark' : 'light'}.png` });
  theme.setTheme(dark ? 'light' : 'dark');
  await expect.poll(() => serverImage()?.getAttribute('src')).toBe(suppliedMCPIcon(!dark));
  await expect.poll(() => serverImage()?.naturalWidth).toBeGreaterThan(0);
  noOverflow();
});

it('falls back on unavailable, malformed, or mismatched icons without hiding an entry', async () => {
  await mountSkills(390, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.listSkills).mockResolvedValue({ catalog_version: 1, skills: [
      { ...skills[0], icons: [{ src: 'data:image/png;base64,aW52YWxpZA==' }] },
      { ...skills[1], icons: [{ src: 'https://example.com/track.svg' }] },
      { ...skills[2], icons: [{ src: suppliedMCPIcon(true), theme: 'dark' }] },
    ] });
    vi.mocked(adapter.listMCP).mockResolvedValue({ servers: [{ ...server, icons: [{ src: 'data:image/png;base64,aW52YWxpZA==', theme: 'light' }, { src: suppliedSkillIcon }] }] });
  });
  await expect.element(page.getByRole('heading', { name: 'code-review', exact: true })).toBeVisible();
  await expect.poll(() => host.querySelectorAll('.flower-extension-icon img').length).toBe(0);
  expect([...host.querySelectorAll('.flower-extension-icon')].map(icon => icon.textContent)).toEqual(['CR', 'ER', 'TW']);
  noOverflow();
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  const image = () => host.querySelector<HTMLImageElement>('[role="tabpanel"]:not([hidden]) .flower-extension-icon img');
  await expect.poll(() => image()?.naturalWidth).toBeGreaterThan(0);
  expect(image()).toHaveAttribute('src', suppliedSkillIcon);
  expect(host.querySelector('[role="tabpanel"]:not([hidden]) .flower-extension-row')!.getBoundingClientRect().height).toBeLessThanOrEqual(112);
});

it.each([[1280, false, 'en-US'], [1280, true, 'en-US'], [390, false, 'zh-CN'], [390, true, 'de-DE']] as const)('renders both tabs without overflow at %ipx (dark=%s, locale=%s)', async (width, dark, locale) => {
  await mountSkills(width, dark, locale);
  await expect.element(page.getByRole('heading', { name: 'code-review', exact: true })).toBeVisible();
  noOverflow();
  expect(host.querySelector('.flower-extension-disclosure')).toHaveAttribute('aria-expanded', 'false');
  expect(host.querySelectorAll('.flower-extension-row')[1].textContent).not.toContain(extensionI18n(locale).t('common.actions.delete'));
  await page.screenshot({ path: `__screenshots__/flower-extensions/skills-${width}-${dark ? 'dark' : 'light'}-${locale}.png` });
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'Workspace tools', exact: true })).toBeVisible();
  noOverflow();
  await page.screenshot({ path: `__screenshots__/flower-extensions/mcp-${width}-${dark ? 'dark' : 'light'}-${locale}.png` });
});

it('retains filters across keyboard tab changes and keeps row actions keyboard accessible', async () => {
  const state = await mountSkills();
  await page.getByRole('textbox', { name: 'Search', exact: true }).fill('code-review');
  await page.getByRole('button', { name: 'More actions: code-review', exact: true }).click();
  await expect.element(page.getByRole('menuitem', { name: 'Reinstall', exact: true })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('button', { name: 'More actions: code-review', exact: true })).toHaveFocus();
  const tab = page.getByRole('tab', { name: 'Skills', exact: true });
  await tab.click(); await userEvent.keyboard('{ArrowRight}');
  await expect.element(page.getByRole('tab', { name: 'MCP', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('searchbox', { name: 'Search servers' }).fill('workspace');
  await page.getByRole('tab', { name: 'MCP', exact: true }).click(); await userEvent.keyboard('{ArrowLeft}');
  await expect.element(page.getByRole('textbox', { name: 'Search', exact: true })).toHaveValue('code-review');
  expect(state.adapter.listSkills).toHaveBeenCalledTimes(1);
  await page.getByRole('button', { name: 'Browse: code-review', exact: true }).click();
  await expect.element(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'SKILL.md', exact: true }).click();
  await expect.element(page.getByText('# Code review', { exact: true })).toBeVisible();
});

it('hides nested MCP dialogs with the settings host and restores their drafts', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Endpoint URL', exact: true }).fill('https://draft.example.com/mcp');
  state.setActive(false);
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  state.setActive(true);
  await expect.element(page.getByRole('dialog').getByRole('textbox', { name: 'Endpoint URL', exact: true })).toHaveValue('https://draft.example.com/mcp');
  expect(state.saveMCP).not.toHaveBeenCalled();
});

it('creates and checks a server, preserves failed edits, and confirms removal', async () => {
  const state = await mount(390);
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  const dialog = page.getByRole('dialog');
  expect(document.querySelector<HTMLDetailsElement>('[role="dialog"] details')?.open).toBe(false);
  await dialog.getByRole('textbox', { name: 'Endpoint URL', exact: true }).fill('https://project.example.com/mcp');
  const input = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
  expectSingleInputFocus(input);
  await expect.poll(() => getComputedStyle(document.querySelector('[role="dialog"]')!).opacity).toBe('1');
  await page.screenshot({ path: '__screenshots__/flower-extensions/add-server-mobile.png' });
  await dialog.getByRole('button', { name: 'Add server', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'Project tools', exact: true })).toBeVisible();
  expect(state.saveMCP).toHaveBeenCalledWith(expect.objectContaining({ id: undefined, name: undefined, transport: 'http', enabled: true }));
  await page.getByRole('button', { name: 'More actions: Project tools', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Check connection', exact: true }).click();
  await expect.poll(() => state.adapter.checkMCP).toHaveBeenCalledWith({ id: 'mcp_generated', revision: 1 });
  await page.getByRole('button', { name: 'Edit server: Project tools', exact: true }).click();
  state.saveMCP.mockRejectedValueOnce(new Error('Connection unavailable'));
  await dialog.getByText('Advanced', { exact: true }).click();
  await expect.element(dialog.getByRole('textbox', { name: 'Server ID', exact: true })).toHaveAttribute('readonly');
  await expect.element(dialog.getByRole('textbox', { name: 'Server ID', exact: true })).toHaveValue('mcp_generated');
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Edited tools');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.element(dialog.getByRole('alert')).toHaveTextContent('Connection unavailable');
  await expect.element(dialog.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Edited tools');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'More actions: Project tools', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
  expect(state.deleteMCP).not.toHaveBeenCalled();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect.poll(() => state.deleteMCP).toHaveBeenCalledWith({ id: 'mcp_generated', revision: 1 });
});

it.each([[1280, false, 'en-US'], [390, true, 'zh-CN'], [320, false, 'zh-TW']] as const)('keeps the MCP connection form concise at %ipx in %s %s', async (width, dark, locale) => {
  const state = await mount(width, dark, locale);
  const t = (key: string) => extensionI18n(locale).t(key);
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: t('add'), exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect.element(dialog.getByRole('button', { name: t('add'), exact: true })).toBeDisabled();
  expect(document.querySelector<HTMLDetailsElement>('[role="dialog"] details')?.open).toBe(false);
  await dialog.getByRole('textbox', { name: t('endpoint'), exact: true }).fill('https://project.example.com/mcp');
  expect(state.saveMCP).not.toHaveBeenCalled();
  expect(state.adapter.checkMCP).not.toHaveBeenCalled();
  await expect.element(dialog.getByRole('button', { name: t('add'), exact: true })).toBeEnabled();
  const element = document.querySelector<HTMLElement>('[role="dialog"]')!;
  await expect.poll(() => getComputedStyle(element).opacity).toBe('1');
  expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth + 1);
  await page.screenshot({ path: '__screenshots__/flower-mcp/add-' + width + '-' + locale + '.png' });
  await dialog.getByText(t('advanced'), { exact: true }).click();
  await expect.element(dialog.getByRole('textbox', { name: t('name'), exact: true })).toHaveAttribute('placeholder', t('automatic'));
  await dialog.getByRole('textbox', { name: t('name'), exact: true }).fill('项目工具');
  await dialog.getByRole('textbox', { name: t('identifier'), exact: true }).fill('docs');
  await page.screenshot({ path: '__screenshots__/flower-mcp/advanced-' + width + '-' + locale + '.png' });
  await dialog.getByRole('button', { name: t('add'), exact: true }).click();
  await expect.poll(() => state.saveMCP).toHaveBeenCalledWith(expect.objectContaining({ id: 'docs', name: '项目工具' }));
});

it('retains a failed connection-only draft for retry and resets advanced options when reopened', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Endpoint URL', exact: true }).fill('https://project.example.com/mcp');
  state.saveMCP.mockRejectedValueOnce(new Error('Connection unavailable'));
  await dialog.getByRole('button', { name: 'Add server', exact: true }).click();
  await expect.element(dialog.getByRole('alert')).toHaveTextContent('Connection unavailable');
  await expect.element(dialog.getByRole('textbox', { name: 'Endpoint URL', exact: true })).toHaveValue('https://project.example.com/mcp');
  await dialog.getByRole('button', { name: 'Add server', exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(state.saveMCP).toHaveBeenCalledTimes(2);
  expect(state.saveMCP.mock.calls[0]).toEqual(state.saveMCP.mock.calls[1]);
  await page.getByRole('button', { name: 'Edit server: Project tools', exact: true }).click();
  await dialog.getByText('Advanced', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  expect(document.querySelector<HTMLDetailsElement>('[role="dialog"] details')?.open).toBe(false);
});

it.each(['cancel', 'close', 'escape', 'install'])('resets a validated skill import after %s and retains it on a temporary category switch', async action => {
  const state = await mountSkills();
  const { t } = extensionI18n('en-US');
  vi.mocked(state.adapter.validateSkillImport).mockResolvedValue({ resolved: [{ name: 'project', description: 'Project skill', repo: 'example/tools', ref: 'main', repo_path: 'project', target_dir: '/skills/project', target_skill_path: '/skills/project/SKILL.md', already_exists: true }] });
  const open = page.getByRole('button', { name: t('skillsSettings.installFromGitHub'), exact: true });
  await open.click();
  const dialog = page.getByRole('dialog');
  const source = dialog.getByRole('textbox', { name: t('skillsSettings.githubUrlLabel'), exact: true });
  const overwrite = dialog.getByRole('checkbox');
  const install = dialog.getByRole('button', { name: t('skillsSettings.install'), exact: true });
  const url = 'https://github.com/example/tools/tree/main/project';
  await source.fill(url);
  await userEvent.click(overwrite.element().closest('label')!);
  await dialog.getByRole('button', { name: t('skillsSettings.validate'), exact: true }).click();
  await expect.element(install).toBeEnabled();
  state.setActive(false);
  await expect.element(dialog).not.toBeInTheDocument();
  state.setActive(true);
  await expect.element(source).toHaveValue(url);
  await expect.element(install).toBeEnabled();
  if (action === 'escape') await userEvent.keyboard('{Escape}');
  if (action === 'close') await dialog.getByRole('button', { name: /close/i }).click();
  if (action === 'cancel') await dialog.getByRole('button', { name: t('common.actions.cancel'), exact: true }).click();
  if (action === 'install') await install.click();
  await expect.element(dialog).not.toBeInTheDocument();
  await open.click();
  await expect.element(install).toBeDisabled();
  await expect.element(overwrite).not.toBeChecked();
  await expect.element(source).toHaveValue('');
  expect(state.adapter.importSkills).toHaveBeenCalledTimes(action === 'install' ? 1 : 0);
});

it.each(['add', 'edit'])('shows the local save action after switching from remote sign-in on %s', async action => {
  const state = await mount(390, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.listMCP).mockResolvedValue({ servers: [server], oauth_available: true });
    Object.assign(adapter, { oauthMCP: vi.fn() });
  });
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: action === 'add' ? 'Add server' : 'Edit server: Workspace tools', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Authentication', exact: true }).click();
  await page.getByRole('option', { name: 'Sign in', exact: true }).click();
  await expect.element(dialog.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await dialog.getByRole('combobox').first().click();
  await page.getByRole('option', { name: 'Local command', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Executable', exact: true }).fill('project-mcp');
  const save = dialog.getByRole('button', { name: action === 'add' ? 'Add server' : 'Save', exact: true });
  await expect.element(save).toBeEnabled();
  await save.click();
  expect(state.adapter.oauthMCP).not.toHaveBeenCalled();
  expect(state.saveMCP).toHaveBeenCalledWith(expect.objectContaining({ transport: 'stdio', command: 'project-mcp' }));
});

it('adds a local command without naming it and discloses execution only for local connections', async () => {
  const state = await mount(390, true);
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Local command', exact: true }).click();
  await expect.element(page.getByRole('option', { name: 'Remote HTTP', exact: true })).not.toBeInTheDocument();
  await expect.element(dialog.getByText('Saving starts this command on the environment host.', { exact: true })).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Executable', exact: true }).fill('project-mcp');
  await dialog.getByRole('textbox', { name: 'Arguments', exact: true }).fill('--workspace\n/project');
  expect(state.saveMCP).not.toHaveBeenCalled();
  await page.screenshot({ path: '__screenshots__/flower-mcp/local-390-dark.png' });
  await dialog.getByRole('button', { name: 'Add server', exact: true }).click();
  await expect.poll(() => state.saveMCP).toHaveBeenCalledWith(expect.objectContaining({ id: undefined, name: undefined, workspace: { mode: 'managed' }, transport: 'stdio', command: 'project-mcp', args: ['--workspace', '/project'] }));
});

it('keeps disabled servers disabled when edited and never fills saved credentials', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Edit server: Local workspace', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Advanced', { exact: true }).click();
  await expect.element(dialog.getByRole('textbox', { name: 'Environment variables (JSON)', exact: true })).toHaveValue('');
  await expect.element(dialog.getByText('Saved keys: API_KEY', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => state.saveMCP).toHaveBeenCalledWith(expect.objectContaining({ id: 'local', enabled: false, env: undefined }));
});

it('keeps management read-only while allowing browsing and tab navigation', async () => {
  const state = await mountSkills(); state.setAdmin(false);
  await expect.element(page.getByRole('button', { name: 'Create Skill', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('button', { name: 'Browse: code-review', exact: true }).first()).not.toBeDisabled();
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await expect.element(page.getByRole('button', { name: 'Add server', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('switch', { name: 'Workspace tools: Enabled', exact: true })).toBeDisabled();
  await expect.element(page.getByRole('button', { name: 'Edit server: Workspace tools', exact: true })).toBeDisabled();
  expect(state.saveMCP).not.toHaveBeenCalled();
});

it('offers clear first-use actions for an empty library', async () => {
  await mountSkills(390, false, 'en-US', true);
  await expect.element(page.getByRole('heading', { name: 'No skills yet', exact: true })).toBeVisible();
  const skillsDrawing = host.querySelector('[role="tab"][id$="-skills-tab"] svg')?.innerHTML;
  expect(skillsDrawing).toBeTruthy();
  expect(host.querySelector('.flower-extension-empty-icon svg')?.innerHTML).toBe(skillsDrawing);
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'No servers yet', exact: true })).toBeVisible();
  const mcpDrawing = host.querySelector('[role="tab"][id$="-mcp-tab"] svg')?.innerHTML;
  expect(mcpDrawing).toBeTruthy();
  expect(host.querySelector('[role="tabpanel"]:not([hidden]) .flower-extension-empty-icon svg')?.innerHTML).toBe(mcpDrawing);
  await page.screenshot({ path: '__screenshots__/flower-extensions/empty-mobile.png' });
});


it.each([1280, 960])('shows at least nine complete entries at %ipx for large libraries', async width => {
  await mount(width, false, 'en-US', false, 40);
  for (const tab of ['Skills', 'MCP']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect.poll(() => host.querySelectorAll('[role="tabpanel"]:not([hidden]) .flower-extension-row').length).toBe(40);
    const rows = [...host.querySelectorAll<HTMLElement>('[role="tabpanel"]:not([hidden]) .flower-extension-row')];
    const viewport = host.getBoundingClientRect();
    const visible = rows.filter(row => { const box = row.getBoundingClientRect(); return box.top >= viewport.top && box.bottom <= viewport.bottom; });
    expect(visible.length).toBeGreaterThanOrEqual(9);
    expect(rows[0].getBoundingClientRect().height).toBeLessThanOrEqual(72);
    noOverflow();
    await page.screenshot({ path: `__screenshots__/flower-extensions/dense-${tab}-${width}.png` });
  }
});


it('discloses full descriptions and tool details without expanding neighboring rows', async () => {
  await mountSkills(390);
  const description = host.querySelector<HTMLElement>('.flower-extension-identity p')!;
  expect(description.scrollWidth).toBeGreaterThan(description.clientWidth);
  expect(description.title).toBe(skills[0].description);
  const disclosure = page.getByRole('button', { name: 'Details: code-review', exact: true });
  await disclosure.click();
  await expect.element(disclosure).toHaveAttribute('aria-expanded', 'true');
  await expect.element(page.getByText(skills[0].path, { exact: true })).toBeVisible();
  expect(host.querySelectorAll('[data-expanded="true"]')).toHaveLength(1);
  await page.screenshot({ path: '__screenshots__/flower-extensions/skills-details.png' });
  await disclosure.click();
  await expect.element(page.getByText(skills[0].path, { exact: true })).not.toBeInTheDocument();
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Details: Workspace tools', exact: true }).click();
  await expect.element(page.getByText('find_document', { exact: true })).toBeVisible();
  await expect.element(page.getByText('create_task', { exact: true })).toBeVisible();
  await page.screenshot({ path: '__screenshots__/flower-extensions/mcp-details.png' });
  noOverflow();
});


it.each([320, 390])('keeps compact rows usable with touch input at %ipx', async width => {
  const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  await touch.emulateTouchInput(true);
  try {
    await mount(width, false, 'zh-CN', false, 40);
    for (const tab of ['技能', 'MCP']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await expect.poll(() => host.querySelectorAll('[role="tabpanel"]:not([hidden]) .flower-extension-row').length).toBe(40);
      noOverflow();
      const row = host.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) .flower-extension-row')!;
      for (const control of row.querySelectorAll<HTMLElement>('.flower-extension-disclosure, .flower-extension-row-control > button, .flower-extension-menu-button, .flower-extension-row-control > label')) {
        const rect = control.getBoundingClientRect();
        expect(rect.width).toBeGreaterThanOrEqual(44);
        expect(rect.height).toBeGreaterThanOrEqual(44);
      }
      expect(row.getBoundingClientRect().height).toBeLessThanOrEqual(112);
      expect(row.querySelector('.flower-extension-identity')!.getBoundingClientRect().width).toBeGreaterThanOrEqual(200);
    }
    const scroller = host.querySelector<HTMLElement>('.flower-extensions-content')!;
    scroller.scrollTop = 650;
    const toolbar = host.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) .flower-extension-toolbar')!;
    await expect.poll(() => toolbar.getBoundingClientRect().top).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top);
    await expect.poll(() => toolbar.getBoundingClientRect().bottom).toBeLessThan(scroller.getBoundingClientRect().top + 110);
    scroller.scrollTop = 0;
    await page.screenshot({ path: `__screenshots__/flower-extensions/dense-touch-${width}.png` });
  } finally { await touch.emulateTouchInput(false); }
});

it('previews packages without execution, installs disabled, and retains filters across tabs', async () => {
  const state = await mountSkills();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Install plugin', exact: true }).click();
  await page.getByRole('textbox', { name: 'GitHub repository', exact: true }).fill('example/tools');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect.element(page.getByText('review-tools 1.0', { exact: true })).toBeVisible();
  expect(state.adapter.plugins.check).not.toHaveBeenCalled();
  const previousSkillReads = vi.mocked(state.adapter.listSkills).mock.calls.length;
  await page.getByRole('checkbox', { name: 'mcp:workspace', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Install plugin', exact: true }).click();
  await expect.poll(() => state.adapter.plugins.commit).toHaveBeenCalledWith({ operation_id: 'op-1', digest: 'a'.repeat(64), enabled: false, components: ['skill:review'] });
  await expect.element(page.getByRole('dialog')).toBeVisible();
  await expect.poll(() => vi.mocked(state.adapter.listSkills).mock.calls.length).toBeGreaterThan(previousSkillReads);
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('heading', { name: 'review-tools', exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search plugins' }).fill('review');
  await page.getByRole('tab', { name: 'Skills', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await expect.element(page.getByRole('searchbox', { name: 'Search plugins' })).toHaveValue('review');
  await page.getByRole('button', { name: 'Manage: review-tools', exact: true }).click();
  await page.getByRole('button', { name: 'Uninstall', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Uninstall', exact: true }).click();
  await expect.poll(() => state.adapter.plugins.remove).toHaveBeenCalledWith({ id: 'install-1', revision: 1, delete_data: false });
});

it('retains an installation draft after failure and blocks writes after admin revocation', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Install plugin', exact: true }).click();
  await page.getByRole('textbox', { name: 'GitHub repository', exact: true }).fill('example/tools');
  vi.mocked(state.adapter.plugins.prepare).mockRejectedValueOnce(new Error('offline'));
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect.element(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect.element(page.getByRole('textbox', { name: 'GitHub repository', exact: true })).toHaveValue('example/tools');
  state.setAdmin(false);
  await expect.element(page.getByRole('button', { name: 'Preview', exact: true })).toBeDisabled();
});

it.each([[320, false, 'zh-TW'], [390, false, 'zh-CN'], [390, true, 'de-DE'], [1280, false, 'zh-CN'], [1280, true, 'zh-CN'], [1280, false, 'en-US']] as const)('renders plugin management at %ipx (dark=%s, locale=%s)', async (width, dark, locale) => {
  await mount(width, dark, locale); const i18n = extensionI18n(locale);
  await page.getByRole('tab', { name: i18n.t('plugins'), exact: true }).click();
  await expect.element(page.getByRole('heading', { name: i18n.t('plugins.emptyTitle'), exact: true })).toBeVisible();
  const tabs = [...host.querySelectorAll<HTMLElement>('[role="tab"]')];
  expect(tabs.map(tab => tab.querySelector('svg')?.innerHTML).filter((value, index, all) => all.indexOf(value) === index)).toHaveLength(3);
  const indicator = host.querySelector<HTMLElement>('.flower-extensions-tab-indicator')!;
  expect(indicator.dataset.floeTabIndicator).toBe('pill');
  expect(indicator.getBoundingClientRect().height).toBe(tabs.find(tab => tab.ariaSelected === 'true')!.getBoundingClientRect().height);
  expect(getComputedStyle(indicator).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(host.querySelector('.flower-plugin-segments')).toBeNull();
  for (const tab of tabs) {
    const box = tab.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  noOverflow();
  await page.screenshot({ path: '__screenshots__/flower-plugins/plugins-' + width + '-' + locale + '-' + dark + '.png' });
});

it.each([[1280, false], [1280, true], [390, false], [390, true]] as const)('presents a focused plugin gallery and detail dialog at %ipx (dark=%s)', async (width, dark) => {
  await mount(width, dark, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.plugins.list).mockResolvedValue({ revision: 1, target: 'Development', can_launch: true, sources: [], operations: [], items: [
      { id: 'design', revision: 1, enabled: true, source: { type: 'github', repository: 'studio/design-tools' }, digest: 'a'.repeat(64), package: { manifest: { name: 'design-tools', version: '1.2.0', description: 'Create consistent interfaces with your team’s design system.' }, skills: [{ key: 'skill:review', name: 'review', description: 'Review interface consistency.', path: 'skills/review/SKILL.md' }], mcp: { workspace: { type: 'streamable-http', url: 'https://tools.example.com/mcp' } }, diagnostics: [] }, components: { 'skill:review': { enabled: true }, 'mcp:workspace': { enabled: true } }, health: { 'skill:review': { status: 'ready', checked_at: 0, tools: 0 }, 'mcp:workspace': { status: 'ready', checked_at: 1, tools: 4 } } },
      { id: 'research', revision: 1, enabled: false, source: { type: 'github', repository: 'studio/research' }, digest: 'b'.repeat(64), package: { manifest: { name: 'research-companion', version: '2.0', description: 'Gather sources and turn findings into clear, cited research.' }, skills: [], mcp: {}, diagnostics: [] }, components: {} },
    ] });
  });
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'design-tools', exact: true })).toBeVisible();
  noOverflow();
  await page.screenshot({ path: '__screenshots__/flower-plugins/gallery-' + width + '-' + dark + '.png' });
  await page.getByRole('button', { name: 'Manage: design-tools', exact: true }).click();
  await expect.element(page.getByRole('dialog')).toBeVisible();
  await expect.element(page.getByText('Components', { exact: true })).toBeVisible();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
  await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined)));
  await page.screenshot({ path: '__screenshots__/flower-plugins/detail-' + width + '-' + dark + '.png' });
});

it('keeps plugin search misses distinct from an uninstalled library', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Install plugin', exact: true }).click();
  await page.getByRole('textbox', { name: 'GitHub repository', exact: true }).fill('example/tools');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Install plugin', exact: true }).click();
  await expect.poll(() => state.adapter.plugins.commit).toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  await page.getByRole('searchbox', { name: 'Search plugins' }).fill('missing-package');
  await expect.element(page.getByRole('heading', { name: 'No matching plugins', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect.element(page.getByRole('searchbox', { name: 'Search plugins' })).toHaveValue('');
  await expect.element(page.getByRole('heading', { name: 'review-tools', exact: true })).toBeVisible();
});

it('preserves keyboard tab navigation and focus in the separate primary bar', async () => {
  await mount(390);
  await page.getByRole('tab', { name: 'Skills', exact: true }).click();
  await userEvent.keyboard('{End}');
  await expect.element(page.getByRole('tab', { name: 'MCP', exact: true })).toHaveFocus();
  await expect.element(page.getByRole('tab', { name: 'MCP', exact: true })).toHaveAttribute('aria-selected', 'true');
  await userEvent.keyboard('{ArrowLeft}');
  await expect.element(page.getByRole('tab', { name: 'Skills', exact: true })).toHaveFocus();
  await userEvent.keyboard('{Home}');
  await expect.element(page.getByRole('tab', { name: 'Plugins', exact: true })).toHaveFocus();
  expect(host.querySelectorAll('[role="tabpanel"]:not([hidden])')).toHaveLength(1);
});

it('edits plugin credentials through named secret fields and clears them explicitly', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Install plugin', exact: true }).click();
  await page.getByRole('textbox', { name: 'GitHub repository', exact: true }).fill('example/tools');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Install plugin', exact: true }).click();
  await page.getByRole('button', { name: 'Credentials', exact: true }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('API_KEY');
  const secret = page.getByLabelText('Secret value', { exact: true });
  await expect.element(secret).toHaveAttribute('type', 'password');
  await secret.fill('fixture-secret');
  await page.getByRole('button', { name: 'Replace credentials', exact: true }).click();
  await expect.poll(() => state.adapter.plugins.credentials).toHaveBeenCalledWith({ id: 'install-1', revision: 1, component: 'mcp:workspace', values: { API_KEY: 'fixture-secret' } });
  await page.getByRole('button', { name: 'Credentials', exact: true }).click();
  await expect.element(page.getByLabelText('Secret value', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Clear saved credentials', exact: true }).click();
  await expect.poll(() => state.adapter.plugins.credentials).toHaveBeenLastCalledWith({ id: 'install-1', revision: 1, component: 'mcp:workspace', values: {} });
});

it('ignores a late preparation receipt after dismissal', async () => {
  let finish!: (op: Awaited<ReturnType<FlowerExtensionsAdapter['plugins']['prepare']>>) => void;
  const state = await mount(390, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.plugins.prepare).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  });
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  const install = page.getByRole('button', { name: 'Install plugin', exact: true });
  await install.click();
  const source = page.getByRole('textbox', { name: 'GitHub repository', exact: true });
  await source.fill('example/tools');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect.element(source).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(install).toBeEnabled();
  await install.click();
  await expect.element(source).toHaveValue('');
  await source.fill('different/repository');
  finish({ id: 'dismissed', kind: 'install', status: 'preparing', install_id: 'pending-install', expected_revision: 0, source: { type: 'github', repository: 'example/tools' }, expires_at: Date.now() + 60000 });
  await new Promise(resolve => requestAnimationFrame(resolve));
  await expect.element(source).toHaveValue('different/repository');
  expect(state.adapter.plugins.operation).not.toHaveBeenCalled();
});

it('locks the source and shows preparation progress until the same operation can be reviewed', async () => {
  const op = { id: 'pending-operation', kind: 'install', status: 'preparing', install_id: 'pending-install', expected_revision: 0, source: { type: 'github' as const, repository: 'example/tools' }, expires_at: Date.now() + 60000 };
  const state = await mount(390, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.plugins.prepare).mockResolvedValue(op);
    vi.mocked(adapter.plugins.operation).mockRejectedValueOnce(new Error('Disconnected')).mockResolvedValueOnce({ ...op, status: 'failed' });
  });
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Install plugin', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const source = dialog.getByRole('textbox', { name: 'GitHub repository', exact: true });
  await source.fill('example/tools');
  await dialog.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect.element(source).toBeDisabled();
  const status = dialog.getByRole('status').element();
  expect(status.getBoundingClientRect().height).toBeGreaterThan(10);
  await expect.element(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
  await page.screenshot({ path: '__screenshots__/flower-plugins/preparing-mobile.png' });
  await dialog.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.element(source).toBeEnabled();
  expect(state.adapter.plugins.prepare).toHaveBeenCalledTimes(1);
  expect(state.adapter.plugins.operation).toHaveBeenCalledTimes(2);
  expect(state.adapter.plugins.operation).toHaveBeenLastCalledWith(op.id);
});

it('keeps a dismissed preparation closed when a poll finishes and allows resuming it', async () => {
  let finish: ((operation: Awaited<ReturnType<FlowerExtensionsAdapter['plugins']['operation']>>) => void) | undefined;
  const op = { id: 'pending-operation', kind: 'install', status: 'preparing', install_id: 'pending-install', expected_revision: 0, source: { type: 'github' as const, repository: 'example/tools' }, expires_at: Date.now() + 60000 };
  const state = await mount(1280, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.plugins.prepare).mockResolvedValue(op);
    vi.mocked(adapter.plugins.operation).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    vi.mocked(adapter.plugins.list).mockResolvedValue({ items: [], operations: [op], sources: [], revision: 1, target: 'Development', can_launch: true });
  });
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect.poll(() => state.adapter.plugins.operation, { timeout: 4000 }).toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  finish?.({ ...op, status: 'failed' });
  await new Promise(resolve => setTimeout(resolve, 30));
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect.element(page.getByRole('textbox', { name: 'GitHub repository', exact: true })).toHaveValue('example/tools');
});

it('discovers packages through managed sources and reviews their source', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Manage sources', exact: true }).click();
  await page.getByRole('textbox', { name: 'Catalog URL', exact: true }).fill('https://catalog.example.com/plugins.json');
  await page.getByRole('button', { name: 'Add catalog', exact: true }).click();
  await expect.element(page.getByText('Trusted catalog', { exact: true })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'review-tools', exact: true })).toBeVisible();
  expect(state.adapter.plugins.prepare).not.toHaveBeenCalled();
  await page.getByRole('button', { name: 'Install plugin', exact: true }).last().click();
  await expect.element(page.getByRole('textbox', { name: 'GitHub repository', exact: true })).toHaveValue('example/tools');
  expect(state.adapter.plugins.commit).not.toHaveBeenCalled();
});

it.each([[1280, false, 'en-US'], [390, true, 'zh-CN'], [320, false, 'de-DE']] as const)('browses a configured catalog at %ipx (dark=%s, locale=%s)', async (width, dark, locale) => {
  const i18n = extensionI18n(locale);
  const state = await mount(width, dark, locale, false, 0, adapter => {
    vi.mocked(adapter.plugins.list).mockResolvedValue({ items: [], sources: [{ id: 'configured:team', name: 'Team extensions', url: 'https://example.com/plugins.json', managed: true }], operations: [], revision: 1, target: 'Development', can_launch: true });
    vi.mocked(adapter.plugins.catalog).mockResolvedValue({ id: 'team', plugins: [{ id: 'review', display: { name: 'Code review', description: 'Review changes with your team.', author: 'Example' }, source: { type: 'github', repository: 'example/tools', ref: 'stable', path: 'plugins/review' } }] });
  });
  await page.getByRole('tab', { name: i18n.t('plugins'), exact: true }).click();
  expect(state.adapter.plugins.catalog).not.toHaveBeenCalled();
  await page.getByRole('button', { name: i18n.t('plugins.discover'), exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'Code review', exact: true })).toBeVisible();
  expect(state.adapter.plugins.catalog).toHaveBeenCalledWith('configured:team');
  expect(host.querySelector('.flower-plugin-source-form')).toBeNull();
  const active = host.querySelector<HTMLElement>('.flower-plugin-segments [aria-pressed="true"]')!;
  const inactive = host.querySelector<HTMLElement>('.flower-plugin-segments [aria-pressed="false"]')!;
  expect(getComputedStyle(active).backgroundColor).not.toBe(getComputedStyle(inactive).backgroundColor);
  noOverflow();
  await page.screenshot({ path: '__screenshots__/flower-plugins/catalog-' + width + '-' + locale + '.png' });
  await page.getByRole('searchbox', { name: i18n.t('plugins.search') }).fill('missing');
  await expect.element(page.getByRole('heading', { name: i18n.t('plugins.noResults'), exact: true })).toBeVisible();
  await page.getByRole('button', { name: i18n.t('clear'), exact: true }).click();
  await page.getByRole('button', { name: i18n.t('plugins.manageSources'), exact: true }).click();
  await expect.element(page.getByText(i18n.t('plugins.managedSource'), { exact: true })).toBeVisible();
  expect(document.querySelector('[role="dialog"] button[aria-label^="' + i18n.t('plugins.removeSource') + '"]')).toBeNull();
  await userEvent.keyboard('{Escape}');
  await page.getByRole('button', { name: i18n.t('plugins.install'), exact: true }).last().click();
  await expect.element(page.getByRole('textbox', { name: i18n.t('plugins.path'), exact: true })).toHaveValue('plugins/review');
  await page.getByRole('button', { name: i18n.t('plugins.preview'), exact: true }).click();
  await expect.element(page.getByText('review-tools 1.0', { exact: true })).toBeVisible();
  expect(state.adapter.plugins.prepare).toHaveBeenCalledWith(expect.objectContaining({ source: { type: 'github', repository: 'example/tools', ref: 'stable', path: 'plugins/review' } }));
});

it('retries failed catalogs without hiding installed management and respects read-only access', async () => {
  const state = await mount(390, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.plugins.list).mockResolvedValue({ items: [], sources: [{ id: 'configured:team', name: 'Team', url: 'https://example.com/plugins.json', managed: true }], operations: [], revision: 1, target: 'Development', can_launch: true });
    vi.mocked(adapter.plugins.catalog).mockRejectedValueOnce(new Error('offline'));
  });
  state.setAdmin(false);
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect.element(page.getByText('Unable to load catalog', { exact: true })).toBeVisible();
  await expect.element(page.getByText('No plugins in this catalog', { exact: true })).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Installed', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'No plugins yet', exact: true })).toBeVisible();
  vi.mocked(state.adapter.plugins.catalog).mockRejectedValueOnce(new Error('offline'));
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'review-tools', exact: true })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Install plugin', exact: true }).last()).toBeDisabled();
});

it('removes the final custom source and hides discovery without losing plugin management', async () => {
  const state = await mount(390);
  await state.adapter.plugins.addSource({ url: 'https://example.com/plugins.json', revision: 1 });
  await page.getByRole('button', { name: 'Reload', exact: true }).click();
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect.element(page.getByRole('heading', { name: 'review-tools', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Manage sources', exact: true }).click();
  await page.getByRole('button', { name: 'Remove catalog: Trusted catalog', exact: true }).click();
  await expect.poll(() => state.adapter.plugins.removeSource).toHaveBeenCalled();
  await expect.element(page.getByText('Trusted catalog', { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByRole('textbox', { name: 'Catalog URL', exact: true })).toBeEnabled();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('heading', { name: 'No plugins yet', exact: true })).toBeVisible();
  expect(host.querySelector('.flower-plugin-segments')).toBeNull();
});

it('retains discovery filters and ignores a response after leaving discovery', async () => {
  let finish: ((catalog: Awaited<ReturnType<FlowerExtensionsAdapter['plugins']['catalog']>>) => void) | undefined;
  await mount(390, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.plugins.list).mockResolvedValue({ items: [], sources: [{ id: 'team', name: 'Team', url: 'https://example.com/plugins.json' }], operations: [], revision: 1, target: 'Development', can_launch: true });
    vi.mocked(adapter.plugins.catalog).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  });
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search plugins' }).fill('review');
  await page.getByRole('button', { name: 'Installed', exact: true }).click();
  finish?.({ id: 'team', plugins: [] });
  await expect.element(page.getByRole('heading', { name: 'No plugins yet', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect.element(page.getByRole('searchbox', { name: 'Search plugins' })).toHaveValue('review');
  await expect.element(page.getByRole('heading', { name: 'review-tools', exact: true })).toBeVisible();
});

it('retains failed source input and keeps the source dialog within a narrow viewport', async () => {
  const state = await mount(320, true, 'zh-TW');
  const i18n = extensionI18n('zh-TW');
  await page.getByRole('tab', { name: i18n.t('plugins'), exact: true }).click();
  await page.getByRole('button', { name: i18n.t('plugins.manageSources'), exact: true }).click();
  const address = 'https://catalog.example.com/plugins.json';
  await page.getByRole('textbox', { name: i18n.t('plugins.catalogURL'), exact: true }).fill(address);
  vi.mocked(state.adapter.plugins.addSource).mockRejectedValueOnce(new Error('offline'));
  await page.getByRole('button', { name: i18n.t('plugins.addSource'), exact: true }).click();
  await expect.element(page.getByText(i18n.t('plugins.failed'), { exact: true })).toBeVisible();
  await expect.element(page.getByRole('textbox', { name: i18n.t('plugins.catalogURL'), exact: true })).toHaveValue(address);
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
  await page.screenshot({ path: '__screenshots__/flower-plugins/sources-320-zh-TW.png' });
  state.setAdmin(false);
  await expect.element(page.getByRole('button', { name: i18n.t('plugins.addSource'), exact: true })).not.toBeInTheDocument();
});

it('fits localized skill controls and keeps secondary actions available in narrow settings', async () => {
  const { t } = extensionI18n('de-DE');
  const state = await mountSkills(320, true, 'de-DE', false, 0, adapter => {
    vi.mocked(adapter.listSkills).mockResolvedValue({ catalog_version: 2, skills: [{ ...skills[0], scope: 'agent_plugin', plugin_id: 'install-1', plugin_name: 'review-tools' }] });
  }, true);
  const manage = page.getByRole('button', { name: t('plugins.manage'), exact: true });
  await expect.element(manage).toBeVisible();
  expect(manage.element().scrollWidth).toBeLessThanOrEqual(manage.element().clientWidth + 1);
  const toolbar = host.querySelector<HTMLElement>('[role=tabpanel]:not([hidden]) .flower-extension-toolbar')!;
  expect(toolbar.getBoundingClientRect().height).toBeLessThan(110);
  noOverflow();
  const menu = page.getByRole('button', { name: t('actions', { name: t('skillsSettings.title') }), exact: true });
  await menu.click();
  await page.getByRole('menuitem', { name: t('skillsSettings.reload'), exact: true }).click();
  await expect.poll(() => state.adapter.listSkills).toHaveBeenCalledWith(true);
  await menu.click();
  await page.screenshot({ path: '__screenshots__/flower-extensions/skills-menu-320-de-DE.png' });
  await page.getByRole('menuitem', { name: t('skillsSettings.installFromGitHub'), exact: true }).click();
  await expect.element(page.getByRole('dialog')).toBeVisible();
});

it('opens the same plugin owner repeatedly from its skill projection', async () => {
  const state = await mount();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Install plugin', exact: true }).click();
  await page.getByRole('textbox', { name: 'GitHub repository', exact: true }).fill('example/tools');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  vi.mocked(state.adapter.listSkills).mockResolvedValue({ catalog_version: 2, skills: [{ ...skills[0], name: 'review-tools@install-1/review', scope: 'agent_plugin', plugin_id: 'install-1', plugin_name: 'review-tools' }] });
  await page.getByRole('dialog').getByRole('button', { name: 'Install plugin', exact: true }).click();
  await expect.element(page.getByRole('dialog').getByRole('heading', { name: 'review-tools', exact: true })).toBeVisible();
  for (let attempt = 0; attempt < 2; attempt++) {
    await userEvent.keyboard('{Escape}');
    await page.getByRole('tab', { name: 'Skills', exact: true }).click();
    await page.getByRole('button', { name: 'Manage', exact: true }).click();
    await expect.element(page.getByRole('dialog').getByRole('heading', { name: 'review-tools', exact: true })).toBeVisible();
  }
});


it('retains catalog cards on refresh but clears them on source and authority changes', async () => {
  await page.viewport(390, 850);
  const state = fixture(); const [refresh, setRefresh] = createSignal(0);
  const [source, setSource] = createSignal('one'); const [available, setAvailable] = createSignal(true);
  const sources = [{ id: 'one', name: 'One', url: 'https://example.com/one' }, { id: 'two', name: 'Two', url: 'https://example.com/two' }];
  const catalog = { id: 'one', plugins: [{ id: 'review', display: { name: 'Code review' }, source: { type: 'github' as const, repository: 'example/tools' } }] };
  vi.mocked(state.adapter.plugins.catalog).mockResolvedValue(catalog);
  host = document.createElement('div'); document.body.append(host);
  dispose = render(() => <FloeProvider><FlowerExtensionsContext.Provider value={{ ...state.adapter, canInteract: available, i18n: extensionI18n('en-US') }}><AgentPluginCatalogView sources={sources} selectedSource={source()} onSelectSource={setSource} query="" refresh={refresh()} canManage onInstall={() => {}} onClear={() => {}} /></FlowerExtensionsContext.Provider></FloeProvider>, host);
  await expect.element(page.getByRole('heading', { name: 'Code review' })).toBeVisible();
  const card = host.querySelector<HTMLElement>('article')!;
  const top = card.getBoundingClientRect().top;
  let finish!: (value: typeof catalog) => void;
  vi.mocked(state.adapter.plugins.catalog).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setRefresh(1); await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  expect(host.querySelector('article')).toBe(card);
  expect(card.getBoundingClientRect().top).toBeCloseTo(top, 1);
  finish(structuredClone(catalog)); await vi.waitFor(() => expect(host.querySelector('.sr-only[role=status]')).toBeNull());
  expect(host.querySelector('article')).toBe(card);
  vi.mocked(state.adapter.plugins.catalog).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setSource('two'); await vi.waitFor(() => expect(host.querySelector('article')).toBeNull());
  setAvailable(false); finish(catalog); await Promise.resolve();
  expect(host.querySelector('article')).toBeNull();
});


it('recovers the same OAuth request after a lost start receipt and preserves the draft after cancellation', async () => {
  let pendingStatus: ((value: MCPOAuthStatus) => void) | undefined;
  const oauth = vi.fn<NonNullable<FlowerExtensionsAdapter['oauthMCP']>>();
  oauth.mockRejectedValueOnce(new Error('Response lost'));
  oauth.mockImplementation(async (action, input) => {
    if (action === 'start') return { id: input.attempt_id!, state: 'waiting' };
    if (action === 'cancel') return { id: input.attempt_id!, state: 'cancelled' };
    return await new Promise(resolve => { pendingStatus = resolve; });
  });
  const state = await mount(390, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.listMCP).mockResolvedValue({ servers: [], oauth_available: true });
    Object.assign(adapter, { oauthMCP: oauth });
  });
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Endpoint URL', exact: true }).fill('https://project.example.com/mcp');
  await dialog.getByRole('combobox', { name: 'Authentication', exact: true }).click();
  await page.getByRole('option', { name: 'Sign in', exact: true }).click();
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect.element(dialog.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  const original = oauth.mock.calls[0][1];
  await dialog.getByRole('button', { name: 'Retry', exact: true }).click();
  expect(oauth.mock.calls[1]).toEqual(['start', original]);
  await expect.poll(() => pendingStatus).toBeTypeOf('function');
  await expect.element(dialog.getByRole('textbox', { name: 'Endpoint URL', exact: true })).toBeDisabled();
  await expect.poll(() => getComputedStyle(document.querySelector('[role="dialog"]')!).opacity).toBe('1');
  await page.screenshot({ path: '__screenshots__/flower-mcp/oauth-pending-mobile.png' });
  await dialog.getByRole('button', { name: 'Cancel sign-in', exact: true }).click();
  await expect.element(dialog.getByRole('textbox', { name: 'Endpoint URL', exact: true })).toBeEnabled();
  pendingStatus!({ id: original.attempt_id!, state: 'completed', connection_id: 'late' });
  await expect.element(dialog.getByRole('textbox', { name: 'Endpoint URL', exact: true })).toHaveValue('https://project.example.com/mcp');
  expect(state.saveMCP).not.toHaveBeenCalled();
  expect(state.adapter.listMCP).toHaveBeenCalledTimes(1);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  const next = oauth.mock.calls.filter(([action]) => action === 'start').at(-1)![1];
  expect(next.attempt_id).not.toBe(original.attempt_id);
  dispose?.(); dispose = undefined;
  await expect.poll(() => oauth.mock.calls.some(([action, input]) => action === 'cancel' && input.attempt_id === next.attempt_id)).toBe(true);
});

it('finishes OAuth once and refreshes the connection catalog without a second save', async () => {
  let finish = false;
  const oauth = vi.fn<NonNullable<FlowerExtensionsAdapter['oauthMCP']>>(async (_action, input) => ({ id: input.attempt_id!, state: finish ? 'completed' : 'waiting', connection_id: 'authorized' }));
  const state = await mount(1280, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.listMCP).mockImplementation(async () => ({ servers: finish ? [{ ...server, id: 'authorized', auth_method: 'oauth' }] : [], oauth_available: true }));
    Object.assign(adapter, { oauthMCP: oauth });
  });
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Add server', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Endpoint URL', exact: true }).fill('https://project.example.com/mcp');
  await dialog.getByRole('combobox', { name: 'Authentication', exact: true }).click();
  await page.getByRole('option', { name: 'Sign in', exact: true }).click();
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect.element(dialog.getByText('Complete sign-in in your browser.', { exact: true })).toBeVisible();
  finish = true;
  await expect.element(page.getByRole('heading', { name: server.name, exact: true })).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(state.saveMCP).not.toHaveBeenCalled();
  expect(state.adapter.listMCP).toHaveBeenCalledTimes(2);
  expect(oauth.mock.calls.filter(([action]) => action === 'start')).toHaveLength(1);
});

it('edits a migrated managed connection without a compatibility state', async () => {
  const state = await mount(390, false, 'en-US', false, 0, adapter => {
    vi.mocked(adapter.listMCP).mockResolvedValue({ servers: [{ ...server, id: 'local', name: 'Local MCP', transport: 'stdio', command: 'local-mcp', workspace: { mode: 'managed' }, working_directory: '/state/ai/mcp/servers/local/work', url: undefined, enabled: false }] });
  });
  await page.getByRole('tab', { name: 'MCP', exact: true }).click();
  await page.getByRole('button', { name: 'Details: Local MCP', exact: true }).click();
  await expect.element(page.getByText('/state/ai/mcp/servers/local/work', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit server: Local MCP', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: extensionI18n('en-US').t('workspaceTitle') }).click();
  await page.getByRole('option', { name: extensionI18n('en-US').t('workspaceDirectory'), exact: true }).click();
  const input = dialog.getByRole('textbox', { name: extensionI18n('en-US').t('workspaceDirectory') });
  await input.fill('/srv/existing-mcp');
  state.setActive(false); state.setActive(true);
  await expect.element(input).toHaveValue('/srv/existing-mcp');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => state.saveMCP).toHaveBeenCalledWith(expect.objectContaining({ workspace: { mode: 'directory', path: '/srv/existing-mcp' }, enabled: false }));
});
