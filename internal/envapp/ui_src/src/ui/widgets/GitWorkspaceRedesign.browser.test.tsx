import '../../index.css';
import { FloeConfigProvider, LayoutProvider, NotificationProvider } from '@floegence/floe-webapp-core';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { ProtocolProvider } from '@floegence/floe-webapp-protocol';
import { createSignal } from 'solid-js';
import { Portal, render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { redevenV1Contract } from '../protocol/redeven_v1';
import type { GitSeededWorkspaceChange, GitWorkbenchSubview } from '../utils/gitWorkbench';
import { I18nProvider } from '../i18n';
import { GitStashWindow } from './GitStashWindow';
import { FileBrowserWorkspace } from './FileBrowserWorkspace';
import { GitHistoryModeSwitch } from './GitHistoryModeSwitch';
import { GitWorkspace } from './GitWorkspace';
import { GitChangesPanel } from './GitChangesPanel';

let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); document.documentElement.removeAttribute('style'); document.documentElement.removeAttribute('data-floe-shell-theme'); localStorage.removeItem('redeven_ui_language_preference'); });
const longPath = `src/components/workspace/review/retained/scrolling/${'LongComponentName'.repeat(9)}.tsx`;
const files: GitSeededWorkspaceChange[] = [
  { section: 'unstaged', path: 'src/components/git/GitWorkspace.tsx', changeType: 'modified', additions: 8, deletions: 3, patchText: '@@ -21,8 +21,13 @@\n export function GitWorkspace() {\n   const repository = useRepository();\n-  const sidebar = useSidebar();\n+  const [selection, setSelection] = createSignal();\n+  const [draft, setDraft] = createSignal(\'\');\n \n   return (\n-    <Sidebar>\n+    <GitWorkspaceFrame>\n+      <RepositoryToolbar repository={repository()} />\n+      <GitViewNavigation />\n+      <ReviewSplit selection={selection()}>\n+        <ChangesTree onSelect={setSelection} />\n+        <CommitDraft value={draft()} onChange={setDraft} />\n+      </ReviewSplit>\n-    </Sidebar>\n+    </GitWorkspaceFrame>\n   );\n }' },
  { section: 'unstaged', path: longPath, changeType: 'modified', patchText: '@@ -1 +1 @@\n-before\n+after' },
  { section: 'unstaged', path: 'src/removed.ts', changeType: 'deleted', patchText: '@@ -1 +0,0 @@\n-removed' },
  { section: 'untracked', path: 'src/added.ts', changeType: 'added', patchText: '@@ -0,0 +1 @@\n+added' },
  { section: 'unstaged', path: 'README.md', changeType: 'modified', patchText: '@@ -1 +1 @@\n-before\n+after' },
];
function mount(width: number, all = false, localized = false) {
  if (localized) localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  const host = document.createElement('div'); Object.assign(host.style, { width: `${width}px`, height: '720px' }); document.body.append(host);
  const [subview, setSubview] = createSignal<GitWorkbenchSubview>('changes');
  const [message, setMessage] = createSignal('');
  const [allSections, setAllSections] = createSignal(all);
  const [section, setSection] = createSignal<'changes' | 'staged' | 'conflicted'>('changes');
  const [stashActive, setStashActive] = createSignal(false);
  const stage: string[] = [], unstage: string[] = [];
  const [open, setOpen] = createSignal(true);
  dispose = render(() => <I18nProvider><LayoutProvider><NotificationProvider><ProtocolProvider contract={redevenV1Contract}>
    <GitWorkspace mode="git" onModeChange={() => {}} subview={subview()} onSubviewChange={view => { setStashActive(false); setSubview(view); }} width={300} open={open()} onClose={() => setOpen(false)}
      showAllWorkspaceSections={allSections()} onShowAllWorkspaceSections={() => setAllSections(true)} selectedWorkspaceSection={section()} onSelectWorkspaceSection={value => { setAllSections(false); setSection(value); }}
      stashActive={stashActive()} onShowStashes={() => setStashActive(true)} stashContent={<GitStashWindow embedded open={stashActive()} onOpenChange={setStashActive} tab="stashes" onTabChange={() => {}} repoRootPath="/workspace/redeven" stashes={[{ id: 'stash-demo', ref: 'stash@{0}', message: 'Review workspace layout', createdAtUnixMs: 1 }]} selectedStashId="stash-demo" stashDetail={{ id: 'stash-demo', message: 'Review workspace layout', files: [{ path: 'src/review.ts', changeType: 'modified', patchText: '@@ -1 +1 @@\n-oldReview()\n+newReview()' }] }} />}
      showMobileSidebarButton onToggleSidebar={() => setOpen(value => !value)} currentPath="/workspace/redeven" repoInfo={{ available: true, repoRootPath: '/workspace/redeven' }}
      repoSummary={{ stagedStats: { additions: 232, deletions: 60 }, repoRootPath: '/workspace/redeven', headRef: 'codex/git-browser-redesign', aheadCount: 2, behindCount: 1, workspaceSummary: { unstagedCount: 4, untrackedCount: 1, stagedCount: 1 } }}
      workspace={{ repoRootPath: '/workspace/redeven', summary: { unstagedCount: 4, untrackedCount: 1, stagedCount: 1 }, unstaged: files.filter(file => file.section === 'unstaged'), untracked: files.filter(file => file.section === 'untracked'), staged: [{ section: 'staged', path: 'README.md', changeType: 'modified' }], conflicted: [] }}
      commitMessage={message()} onCommitMessageChange={setMessage} onStageWorkspaceItem={item => { stage.push(item.path ?? ''); }} onUnstageWorkspaceItem={item => { unstage.push(item.path ?? ''); }} onDiscardWorkspaceItem={() => {}}
      onFetch={() => {}} onPull={() => {}} onPush={() => {}} onRefresh={() => {}} onOpenStash={() => {}} onAskFlower={() => {}}
    />
  </ProtocolProvider></NotificationProvider></LayoutProvider></I18nProvider>, host);
  return { host, setSubview, message, stage, unstage };
}
function expandTree(host: HTMLElement) {
  for (let i = 0; i < 12; i++) {
    const rows = [...host.querySelectorAll<HTMLElement>('[role="treeitem"][aria-expanded="false"]')];
    if (!rows.length) break;
    rows.forEach(row => row.querySelector<HTMLButtonElement>('[data-git-tree-select]')?.click());
  }
}
describe('Git workspace redesign acceptance', () => {
  it('fits all views without horizontal scrolling and uses a quiet selection at 375px', async () => {
    await page.viewport(375, 820);
    const { host } = mount(375, true);
    const views = host.querySelector<HTMLElement>('.git-workspace-views')!;
    await expect.poll(() => views.scrollWidth).toBeLessThanOrEqual(views.clientWidth);
    const nav = host.querySelector<HTMLElement>('[data-git-workspace-navigation]')!;
    expect(nav.scrollWidth).toBe(nav.clientWidth);
    const file = host.querySelector<HTMLButtonElement>('[data-git-tree-select="README.md"]')!;
    file.click();
    host.querySelector<HTMLButtonElement>('[data-git-diff-back]')!.click();
    const row = file.closest<HTMLElement>('.git-workspace-tree__row')!;
    expect(getComputedStyle(row).boxShadow).toBe('none');
    expect(getComputedStyle(row).borderInlineStartWidth).toBe('0px');
    expect(getComputedStyle(row, '::before').content).toBe('none');
    expect(row.querySelector('[aria-label="Discard..."]')).toBeNull();
  });

  it('follows only a confirmed move of the currently inspected path and section', async () => {
    await page.viewport(1200, 800);
    const host = document.createElement('div');
    host.style.height = '720px';
    document.body.append(host);
    const source = { section: 'unstaged', path: 'src/part.ts', changeType: 'modified', patchText: '@@ -1 +1 @@\n-const part = 1;\n+const part = 2;' };
    const indexed = { ...source, section: 'staged', patchText: '@@ -1 +1 @@\n-const part = 0;\n+const part = 1;' };
    const [remaining, setRemaining] = createSignal([source, files[4]]);
    const [staged, setStaged] = createSignal([indexed]);
    let finish!: (ok: boolean) => void;
    const preview: string[] = [];
    dispose = render(() => <I18nProvider><LayoutProvider><NotificationProvider><ProtocolProvider contract={redevenV1Contract}>
      <GitChangesPanel showAllWorkspaceSections selectedSection="changes"
        workspace={{ repoRootPath: '/workspace/redeven', summary: { unstagedCount: remaining().length, stagedCount: 1 },
          unstaged: remaining(), staged: staged(), untracked: [], conflicted: [] }}
        onStageSelected={() => new Promise(resolve => { finish = resolve; })}
        onPreviewCurrentFile={target => preview.push(target.absolutePath)} />
    </ProtocolProvider></NotificationProvider></LayoutProvider></I18nProvider>, host);
    expandTree(host);
    const row = (section: string, path = 'src/part.ts') => host.querySelector<HTMLButtonElement>(`[data-git-all-section="${section}"] [data-git-tree-select="${path}"]`)!;
    const panel = host.querySelector('[data-git-diff-panel]')!;
    const stage = () => panel.querySelector<HTMLButtonElement>('.git-diff-panel__actions button')!.click();
    row('staged').click();
    expect(panel.textContent).toContain('Staged · src');
    expect(panel.textContent).toContain('const part = 0;');
    row('changes').click();
    expect(panel.textContent).toContain('Workspace · src');
    expect(panel.textContent).toContain('const part = 2;');
    row('changes').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(preview).toEqual(['/workspace/redeven/src/part.ts']);
    stage();
    finish(false);
    await Promise.resolve();
    expect(panel.textContent).toContain('Workspace · src');
    stage();
    row('changes', 'README.md').click();
    finish(true);
    await Promise.resolve();
    expect(panel.textContent).toContain('README.md');
    row('changes').click();
    host.querySelector<HTMLButtonElement>('[aria-label="Collapse all folders"]')!.click();
    panel.querySelector<HTMLButtonElement>('.git-diff-panel__path')!.click();
    await expect.poll(() => document.activeElement).toBe(row('changes'));
    stage();
    setRemaining([files[4]]);
    setStaged([{ ...indexed, patchText: source.patchText }]);
    finish(true);
    await expect.poll(() => panel.textContent).toContain('Staged · src');
    expect(panel.textContent).toContain('const part = 2;');
    expect(row('staged').closest('[role=treeitem]')?.getAttribute('aria-selected')).toBe('true');
  });

  it('clears loaded-path filtering and opens whole-index review with the draft shortcut', async () => {
    const { host, message } = mount(1180, true);
    const filter = host.querySelector<HTMLInputElement>('input[type=search]')!;
    await userEvent.fill(filter, 'missing-file');
    expect(host.querySelector('[data-git-all-scroll]')?.textContent).toContain('No matches in loaded paths');
    await userEvent.keyboard('{Escape}');
    expect(filter.value).toBe('');
    expect(document.activeElement).toBe(filter);
    const draft = host.querySelector<HTMLTextAreaElement>('[data-git-commit-draft] textarea')!;
    await userEvent.fill(draft, 'Keep the staged changes');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('codex/git-browser-redesign');
    expect(dialog.textContent).toContain('all staged changes in the repository');
    expect(dialog.querySelector('textarea')?.value).toBe(message());
  });

  it('jumps beyond the preview limit and highlights exact replacements in both layouts', async () => {
    await page.viewport(1180, 820);
    const host = document.createElement('div');
    host.style.height = '700px';
    document.body.append(host);
    const patchText = ['@@ -1,225 +1,225 @@', '-const count = 11;', '+const count = 22;',
      ...Array.from({ length: 224 }, (_, i) => ` context ${i}`), '@@ -300 +300 @@', '-const tail = 3;', '+const tail = 4;'].join('\n');
    dispose = render(() => <LayoutProvider><NotificationProvider><ProtocolProvider contract={redevenV1Contract}>
      <GitChangesPanel selectedSection="changes" workspace={{ repoRootPath: '/workspace', summary: { unstagedCount: 1 },
        unstaged: [{ section: 'unstaged', path: 'count.ts', changeType: 'modified', patchText }], staged: [], untracked: [], conflicted: [] }} />
    </ProtocolProvider></NotificationProvider></LayoutProvider>, host);
    const panel = host.querySelector('[data-git-diff-panel]')!;
    const words = () => [...panel.querySelectorAll('.git-patch-word')].map(node => node.textContent);
    expect(words()).toEqual(['11', '22']);
    expect(panel.querySelector('[data-change-line="del"] > :last-child')?.textContent).toBe('-const count = 11;');
    await userEvent.click(panel.querySelector('[aria-label="Next change"]')!);
    await expect.poll(() => panel.querySelector('[data-current-hunk]')?.textContent).toContain('@@ -300 +300 @@');
    await expect.poll(() => panel.querySelector('.git-patch-viewer__viewport')?.scrollTop).toBeGreaterThan(100);
    await userEvent.click(panel.querySelectorAll('.git-diff-panel__modes button')[1]);
    expect(words()).toEqual(['11', '22', '3', '4']);
    await userEvent.click(panel.querySelector('[aria-label="Previous change"]')!);
    expect(panel.querySelector('[data-current-hunk]')?.textContent).toContain('@@ -1,225');
    expect(panel.querySelectorAll('[data-current-hunk]')).toHaveLength(2);
  });

  it('switches row density from the repository menu and links the current branch', async () => {
    await page.viewport(1280, 820);
    const { host } = mount(1180, true);
    const header = host.querySelector<HTMLElement>('[data-git-repository-header]')!;
    const row = host.querySelector<HTMLElement>('.git-workspace-tree__row')!;
    await userEvent.click(header.querySelector('button[aria-label="More actions"]')!);
    await userEvent.click(page.getByText('Compact rows', { exact: true }));
    expect(row.getBoundingClientRect().height).toBe(27);
    await userEvent.click(header.querySelector('.git-repository-branch')!);
    expect(host.querySelector('[data-floe-tab-id="branches"]')?.getAttribute('aria-selected')).toBe('true');
  });

  it('uses one aligned animated tablist including stashes and spaces embedded cards below the toolbar', async () => {
    await page.viewport(1280, 820);
    const { host } = mount(1180, true);
    const nav = host.querySelector('[data-git-workspace-navigation]')!;
    const tabs = [...nav.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabs).toHaveLength(4);
    expect(nav.querySelectorAll('[role="tablist"]')).toHaveLength(1);
    for (const tab of tabs) expect(tab.getBoundingClientRect().bottom).toBeCloseTo(tabs[0].getBoundingClientRect().bottom, 0);
    await expect.poll(() => nav.querySelector('.git-workspace-view-indicator')).not.toBeNull();
    const indicator = nav.querySelector<HTMLElement>('.git-workspace-view-indicator')!;
    expect(indicator).not.toBeNull();
    await expect.poll(() => getComputedStyle(indicator).transitionProperty).toContain('transform');
    const start = indicator.getBoundingClientRect().x;
    tabs[3].focus();
    tabs[3].click();
    const positions: number[] = [];
    for (let frame = 0; frame < 20; frame++) {
      positions.push(indicator.getBoundingClientRect().x);
      await new Promise(requestAnimationFrame);
    }
    const destination = tabs[3].getBoundingClientRect().x;
    expect(positions.some(x => x > start + 1 && x < destination - 1)).toBe(true);
    await expect.poll(() => tabs[3].getAttribute('aria-selected')).toBe('true');
    await expect.poll(() => indicator.getBoundingClientRect().x).toBeCloseTo(tabs[3].getBoundingClientRect().x, 0);
    expect(nav.querySelectorAll('[role="tab"][aria-selected="true"]')).toHaveLength(1);
    const embedded = host.querySelector('[data-git-stash-embedded]')!;
    const toolbar = embedded.querySelector('[data-git-stash-toolbar]')!;
    const card = embedded.querySelector('[data-git-stash-id]')!;
    expect(card.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(10);
    await userEvent.keyboard('{Home}');
    await expect.poll(() => tabs[0].getAttribute('aria-selected')).toBe('true');
  });

  it('removes tab travel for reduced motion while keeping the shared indicator aligned', async () => {
    const media = commands as unknown as { emulateMediaPreferences: (options: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    try {
      const { host } = mount(1180, true);
      await expect.poll(() => host.querySelector('.git-workspace-view-indicator')).not.toBeNull();
      const indicator = host.querySelector<HTMLElement>('.git-workspace-view-indicator')!;
      const stash = host.querySelector<HTMLElement>('[data-floe-tab-id="stashes"]')!;
      await userEvent.click(stash);
      expect(getComputedStyle(indicator).transitionProperty).toBe('none');
      await expect.poll(() => indicator.getBoundingClientRect().x).toBeCloseTo(stash.getBoundingClientRect().x, 0);
    } finally { await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); }
  });
  it('disables collapse for a collapsed tree and keeps the commit action explicit', async () => {
    const { host } = mount(1180, true);
    const collapse = host.querySelector<HTMLButtonElement>('button[aria-label="Collapse all folders"]')!;
    expect(collapse).toBeTruthy();
    expect(collapse.disabled).toBe(true);
    expandTree(host);
    await expect.poll(() => collapse.disabled).toBe(false);
    await userEvent.click(collapse);
    expect(host.querySelectorAll('.git-workspace-all [role="treeitem"][aria-expanded="true"]')).toHaveLength(0);
    expect(collapse.disabled).toBe(true);
    const draft = host.querySelector('[data-git-commit-draft]')!;
    expect(draft.querySelector('button')?.textContent).toBe('Review and commit…');
    expect(draft.querySelector('[data-git-commit-summary]')?.textContent).toContain('1 file to commit');
    expect(draft.querySelector('[data-git-commit-summary]')?.textContent).toContain('+232');
    expect(draft.querySelector('[data-git-commit-summary]')?.textContent).toContain('−60');
  });
  it('keeps nested desktop diff modes inside the toolbar', async () => {
    await page.viewport(1280, 900);
    const { host } = mount(680);
    host.querySelector<HTMLButtonElement>('[data-git-tree-select="README.md"]')!.click();
    await expect.poll(() => host.querySelector<HTMLElement>('.git-diff-panel__toolbar')?.getBoundingClientRect().height ?? 0).toBeGreaterThan(0);
    const toolbar = host.querySelector<HTMLElement>('.git-diff-panel__toolbar')!;
    const bounds = toolbar.getBoundingClientRect();
    for (const button of toolbar.querySelectorAll<HTMLElement>('button')) {
      const box = button.getBoundingClientRect();
      expect(box.height).toBeLessThanOrEqual(32);
      expect(box.top).toBeGreaterThanOrEqual(bounds.top);
      expect(box.bottom).toBeLessThanOrEqual(bounds.bottom);
    }
  });
  it.each([680, 1180])('uses comfortable mouse tree rows and grouping at %i px', async width => {
    await page.viewport(width + 20, 820);
    const { host } = mount(width, true);
    const worktree = host.querySelector<HTMLElement>('[data-git-all-section="changes"]')!;
    expandTree(worktree);
    const rows = [...worktree.querySelectorAll<HTMLElement>('.git-workspace-tree__row')];
    expect(rows).toHaveLength(9);
    expect(worktree.textContent).toContain('workspace/review/retained/scrolling');
    for (const row of rows) expect(row.getBoundingClientRect().height).toBe(32);
    const heading = worktree.querySelector<HTMLElement>('.git-workspace-all__heading')!;
    expect(heading.getBoundingClientRect().height).toBe(34);
    const first = rows[0].getBoundingClientRect();
    const last = rows.at(-1)!.getBoundingClientRect();
    expect(last.bottom - first.top).toBe(rows.length * 32);
    const child = worktree.querySelector<HTMLElement>('[data-git-tree-path="src/components"] > .git-workspace-tree__row')!;
    expect(parseFloat(getComputedStyle(child).paddingLeft) - parseFloat(getComputedStyle(rows[0]).paddingLeft)).toBe(12);
    const actions = worktree.querySelectorAll<HTMLElement>('.git-workspace-tree__actions button');
    for (const action of actions) expect(action.getBoundingClientRect().height).toBe(26);
  });
  it('keeps tree controls easy to tap with coarse input', async () => {
    const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
    await touch.emulateTouchInput(true);
    try {
      await page.viewport(375, 820);
      const { host } = mount(375, true);
      await expect.poll(() => matchMedia('(pointer: coarse)').matches).toBe(true);
      const worktree = host.querySelector<HTMLElement>('[data-git-all-section="changes"]')!;
      expandTree(worktree);
      for (const control of worktree.querySelectorAll<HTMLElement>('.git-workspace-tree__identity, .git-workspace-tree__actions button, .git-workspace-all__heading button')) {
        expect(control.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      }
    } finally { await touch.emulateTouchInput(false); }
  });
  it.each([375, 680, 900, 1180])('keeps the native Files/Git switch in the same geometry at %i px', async width => {
    await page.viewport(width + 20, 820);
    const host = document.createElement('div'); Object.assign(host.style, { width: `${width}px`, height: '720px', position: 'relative' }); document.body.append(host);
    const [mode, setMode] = createSignal<'files' | 'git'>('files');
    const [filesMount, setFilesMount] = createSignal<HTMLDivElement>();
    const [gitMount, setGitMount] = createSignal<HTMLDivElement>();
    dispose = render(() => <FloeConfigProvider config={{}}><LayoutProvider><NotificationProvider><ProtocolProvider contract={redevenV1Contract}>
      <Portal mount={mode() === 'files' ? filesMount() : gitMount()}><GitHistoryModeSwitch mode={mode()} onChange={setMode} /></Portal>
      <div style={{ position: 'absolute', inset: '0', visibility: mode() === 'files' ? 'visible' : 'hidden' }}>
        <FileBrowserWorkspace modeSwitcherMount={setFilesMount} mode={mode()} onModeChange={setMode} files={[]} currentPath="/workspace" initialPath="/workspace" instanceId="switch-geometry" resetKey={0} width={300} open={width >= 768} />
      </div>
      <div style={{ position: 'absolute', inset: '0', visibility: mode() === 'git' ? 'visible' : 'hidden' }}>
        <GitWorkspace modeSwitcherMount={setGitMount} mode={mode()} onModeChange={setMode} subview="changes" onSubviewChange={() => {}} currentPath="/workspace" width={300} />
      </div>
    </ProtocolProvider></NotificationProvider></LayoutProvider></FloeConfigProvider>, host);
    await expect.poll(() => host.querySelector('[data-browser-mode-switch]')?.getBoundingClientRect().width ?? 0).toBeGreaterThan(200);
    const control = host.querySelector<HTMLElement>('[data-browser-mode-switch]')!;
    expect(host.querySelectorAll('[data-browser-mode-switch]')).toHaveLength(1);
    expect(filesMount()?.contains(control)).toBe(true);
    const bounds = control.getBoundingClientRect();
    await userEvent.click(control.querySelectorAll<HTMLButtonElement>('button')[1]);
    await expect.poll(() => gitMount()?.contains(control)).toBe(true);
    expect(control.checkVisibility({ checkVisibilityCSS: true })).toBe(true);
    expect(host.querySelectorAll('[data-browser-mode-switch]')).toHaveLength(1);
    await expect.poll(() => host.querySelector('[data-browser-mode-switch]')).toBe(control);
    await expect.poll(() => control.getBoundingClientRect().x).toBeCloseTo(bounds.x, 0);
    expect(control.getBoundingClientRect().y).toBeCloseTo(bounds.y, 0);
    expect(control.getBoundingClientRect().width).toBeCloseTo(bounds.width, 0);
    expect(control.getBoundingClientRect().height).toBe(bounds.height);
  });
  it('shows all section trees with exact stage targets, inline stashes and split diffs', async () => {
    await page.viewport(1280, 820);
    const { host, stage, unstage } = mount(1180, true);
    await expect.poll(() => host.querySelectorAll('[data-git-all-section]').length).toBe(2);
    expect(host.querySelector('[data-git-tree-path="src"]')?.getAttribute('aria-expanded')).toBe('false');
    const worktree = host.querySelector<HTMLElement>('[data-git-all-section="changes"]')!;
    expandTree(worktree);
    const expandedTree = worktree.querySelector('[data-git-tree-scroll]');
    const groupToggle = worktree.querySelector<HTMLButtonElement>('.git-workspace-all__heading button')!;
    groupToggle.click(); expect(groupToggle.getAttribute('aria-expanded')).toBe('false');
    groupToggle.click(); expect(worktree.querySelector('[data-git-tree-scroll]')).toBe(expandedTree);
    worktree.querySelector<HTMLButtonElement>('[data-git-tree-select="README.md"]')!.click();
    await userEvent.click(host.querySelector<HTMLButtonElement>('.git-diff-panel__actions button')!);
    expect(stage).toEqual(['README.md']);
    const staged = host.querySelector<HTMLElement>('[data-git-all-section="staged"]')!;
    staged.querySelector<HTMLButtonElement>('[aria-label="Unstage"]')!.click();
    expect(unstage).toEqual(['README.md']);
    const scroll = host.querySelector<HTMLElement>('[data-git-all-scroll]')!;
    expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
    scroll.scrollLeft = 300;
    expect(host.scrollWidth).toBe(host.clientWidth);
    await userEvent.click([...host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Side by Side')!);
    expect(host.querySelector('[data-git-patch-layout="split"]')).not.toBeNull();
    expect(host.querySelector('[data-diff-side="left"]')?.textContent).toContain('@@');
    await userEvent.click(host.querySelector<HTMLElement>('[data-floe-tab-id="stashes"]')!);
    const stash = host.querySelector<HTMLElement>('[data-git-stash-embedded]')!;
    expect(stash.querySelector('[data-git-stash-detail-header]')?.textContent).toContain('Review workspace layout');
    expandTree(stash);
    await userEvent.click(stash.querySelector('[data-git-tree-select="src/review.ts"]')!);
    await expect.poll(() => stash.querySelector('[data-git-diff-panel]')?.textContent).toContain('newReview()');
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(host.querySelector('[data-git-workspace-navigation]')!.getBoundingClientRect().width).toBe(1180);
    await userEvent.click(host.querySelector<HTMLButtonElement>('[data-floe-tab-id="changes"]')!);
    expect(host.querySelector('[data-git-all-scroll]')).toBe(scroll);
    expect(scroll.scrollLeft).toBe(300);
  });
  it.each(['classic-dark', 'classic-light'])('captures the integrated approved composition in %s', async theme => {
    await page.viewport(1280, 820);
    const preset = builtInShellThemePresets.find(item => item.name === theme)!;
    document.documentElement.classList.toggle('dark', preset.mode === 'dark');
    document.documentElement.dataset.floeShellTheme = preset.name;
    Object.entries(preset.semanticTokens ?? {}).forEach(([key, value]) => { if (value) document.documentElement.style.setProperty(key, value); });
    const { host } = mount(1180, true, true);
    await expect.poll(() => host.querySelector('[data-git-all-scroll]')).not.toBeNull();
    expect(host.scrollWidth).toBe(host.clientWidth);
    const output = import.meta.env.VITE_GIT_REDESIGN_CAPTURE_DIR;
    if (output) await page.screenshot({ path: `${output}/approved-${theme}-collapsed.png` });
    for (const path of ['src', 'src/components', 'src/components/git']) host.querySelector<HTMLButtonElement>(`[data-git-all-section="changes"] [data-git-tree-select="${path}"]`)!.click();
    host.querySelector<HTMLButtonElement>('[data-git-tree-select="src/components/git/GitWorkspace.tsx"]')!.click();
    const patch = host.querySelector<HTMLElement>('.git-patch-viewer__viewport')!;
    await expect.poll(() => patch.querySelector('[data-floe-code-highlighted]')).not.toBeNull();
    expect(getComputedStyle(patch).colorScheme).toBe(preset.mode);
    const row = host.querySelector<HTMLElement>('[aria-selected="true"] > .git-workspace-tree__row')!;
    expect(getComputedStyle(row).boxShadow).toBe('none');
    expect(getComputedStyle(row).borderInlineStartWidth).toBe('0px');
    expect(getComputedStyle(row, '::before').content).toBe('none');
    if (output) await page.screenshot({ path: `${output}/approved-${theme}.png` });
  });
  it('places full-width Git navigation above both review panes without a separate sidebar', async () => {
    await page.viewport(1280, 820);
    const { host } = mount(1180);
    await expect.poll(() => host.querySelector('[data-git-tree-scroll]')?.clientHeight ?? 0).toBeGreaterThan(100);
    const navigation = host.querySelector<HTMLElement>('[data-git-workspace-navigation]')!;
    expect(navigation).not.toBeNull();
    const bounds = navigation.getBoundingClientRect();
    expect(bounds.width).toBe(host.clientWidth);
    const tree = host.querySelector<HTMLElement>('[data-git-tree-scroll]')!.getBoundingClientRect();
    const detail = host.querySelector<HTMLElement>('.git-diff-split__detail')!.getBoundingClientRect();
    expect(bounds.bottom).toBeLessThanOrEqual(tree.top);
    expect(bounds.bottom).toBeLessThanOrEqual(detail.top);
    expect(host.querySelector('[aria-label="Toggle browser sidebar"]')).toBeNull();
    expect(host.querySelector('[data-browser-sidebar-presentation]')).toBeNull();
    expect(host.querySelectorAll('[role="tablist"][aria-label="Git views"]')).toHaveLength(1);
  });
  it.each(['classic-dark', 'classic-light'])('contains deep paths inside the file rail and retains review state in %s', async theme => {
    await page.viewport(1280, 820);
    const preset = builtInShellThemePresets.find(item => item.name === theme)!;
    document.documentElement.classList.toggle('dark', preset.mode === 'dark');
    document.documentElement.dataset.floeShellTheme = preset.name;
    Object.entries(preset.semanticTokens ?? {}).forEach(([key, value]) => { if (value) document.documentElement.style.setProperty(key, value); });
    const { host, setSubview, message } = mount(1180);
    await expect.poll(() => host.querySelector('[data-git-tree-scroll]')?.clientHeight ?? 0).toBeGreaterThan(250);
    const mode = host.querySelector<HTMLElement>('[data-browser-mode-switch]')!;
    const modeBounds = mode.getBoundingClientRect();
    expect(host.querySelector('[data-git-tree-path="src"]')?.getAttribute('aria-expanded')).toBe('false');
    expandTree(host);
    const scroll = host.querySelector<HTMLElement>('[data-git-tree-scroll]')!;
    const detail = host.querySelector<HTMLElement>('.git-diff-split__detail')!;
    const detailBounds = detail.getBoundingClientRect();
    const draft = host.querySelector<HTMLTextAreaElement>('[data-git-commit-draft] textarea')!;
    await userEvent.fill(draft, 'Review the workspace redesign');
    const file = host.querySelector<HTMLButtonElement>(`[data-git-tree-select="${longPath}"]`)!;
    file.click();
    await expect.poll(() => detail.textContent).toContain('after');
    expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
    scroll.scrollLeft = 350;
    await expect.poll(() => scroll.scrollLeft).toBeGreaterThan(0);
    await expect.poll(() => scroll.parentElement!.querySelector('[data-floe-horizontal-scrollbar]')?.getAttribute('aria-valuenow')).toBe('350');
    expect(mode.getBoundingClientRect().x).toBe(modeBounds.x);
    expect(mode.getBoundingClientRect().width).toBe(modeBounds.width);
    expect(detail.getBoundingClientRect().x).toBe(detailBounds.x);
    expect(host.scrollWidth).toBe(host.clientWidth);
    setSubview('branches'); setSubview('changes');
    expect(host.querySelector('[data-git-tree-scroll]')).toBe(scroll);
    expect(host.querySelector('[data-git-commit-draft] textarea')).toBe(draft);
    expect(message()).toBe('Review the workspace redesign');
    expect(scroll.scrollLeft).toBe(350);
    const colors = ['src/removed.ts', 'src/added.ts', longPath].map(path => getComputedStyle(host.querySelector(`[data-git-tree-select="${path}"] > span:last-child`)!).color);
    expect(new Set(colors).size).toBe(3);
    const output = import.meta.env.VITE_GIT_REDESIGN_CAPTURE_DIR;
    if (output) await page.screenshot({ path: `${output}/${theme}-long-path.png` });
    scroll.scrollLeft = 0;
    if (output) await page.screenshot({ path: `${output}/${theme}.png` });
  });

  it.each([320, 375, 680, 900])('retains the tree and draft through inline review navigation at %i px', async width => {
    await page.viewport(width, 820);
    const { host } = mount(width);
    await expect.poll(() => host.querySelector<HTMLElement>('[data-git-tree-scroll]')?.getBoundingClientRect().width ?? 0).toBeGreaterThan(100);
    const tree = host.querySelector('[data-git-tree-scroll]');
    const draft = host.querySelector('[data-git-commit-draft] textarea');
    expect(host.querySelector('[aria-label="Toggle browser sidebar"]')).toBeNull();
    expandTree(host);
    host.querySelector<HTMLButtonElement>('[data-git-tree-select="README.md"]')!.click();
    await expect.poll(() => host.querySelector('[data-git-diff-panel]')?.textContent).toContain('after');
    expect(host.scrollWidth).toBe(host.clientWidth);
    if (width < 768) {
      const output = import.meta.env.VITE_GIT_REDESIGN_CAPTURE_DIR;
      if (output) await page.screenshot({ path: `${output}/detail-${width}.png` });
      await userEvent.click(host.querySelector<HTMLButtonElement>('[data-git-diff-back]')!);
      expect(host.querySelector('[data-git-tree-scroll]')).toBe(tree);
      expect(host.querySelector('[data-git-commit-draft] textarea')).toBe(draft);
    }
    expect(host.querySelectorAll('[data-browser-mode-switch]')).toHaveLength(1);
    const output = import.meta.env.VITE_GIT_REDESIGN_CAPTURE_DIR;
    if (output) await page.screenshot({ path: `${output}/responsive-${width}.png` });
  });
});
