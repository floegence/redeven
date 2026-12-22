import { withModelDirectoryFixture } from '../../../../flower_ui/testing/modelDirectoryFixture';
import { expectSingleLineButtonLabels } from '../test/buttonLayoutAssertions';
import '../index.css';
import './flower-feature.css';
import './activity-flower-shell.css';

import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { BottomBarCompanion, type BottomBarCompanionPhase } from '@floegence/floe-webapp-core/layout';
import { FlowerSurface, createFlowerComposerDraftCoordinator, type FlowerSurfaceProps } from '../../../../flower_ui/src';
import type { FlowerLiveStreamEnvelope, FlowerApprovalAction } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { createLocalizedFlowerSurfaceCopy, type FlowerSurfaceTranslator } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import type { EnvAppTranslationKey } from './i18n/locales';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import { REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS, REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_PROPS, resolveWorkbenchTextSelectionSurfaceTarget } from './workbench/surface/workbenchTextSelectionSurface';
import { resolveWorkbenchWheelRouting } from './workbench/surface/workbenchInputRouting';
import { adapter, deferred, inputRequest, liveBootstrap, thread, waitFor } from './FlowerSurface.navigation.testHarness';

function mountApprovals(count: number, options: { timeline?: boolean; workspace?: boolean; input?: ReturnType<typeof inputRequest>; copy?: FlowerSurfaceProps['copy']; full?: boolean; command?: string; transformAction?: (action: FlowerApprovalAction, index: number) => FlowerApprovalAction } = {}) {
  let snapshot = thread({
    thread_id: 'approval-layout', status: options.input ? 'waiting_user' : 'waiting_approval', input_request: options.input,
    permission_type: options.workspace ? 'auto_approval' : 'approval_required',
    approval_actions: Array.from({ length: count }, (_, index) => ({
      action_id: `approval-${index}`, turn_id: 'turn-fixture', origin: 'main_tool' as const, run_id: 'run-layout',
      tool_id: `tool-${index}`, tool_name: 'terminal_exec', state: 'requested' as const,
      status: 'pending' as const, requested_at_ms: 1, can_approve: true, queue_order: index,
      summary: { label: `Inspect installed development tools ${index + 1}`,
        command: options.command ?? 'for c in node npm pnpm yarn python3 pip3 pipx go cargo rustc; do command -v "$c"; done' },
    })).map((action, index) => options.transformAction?.(action, index) ?? action),
  });
  const base = adapter(true);
  const events: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  let version = 20;
  const replaceActions = (actions: readonly FlowerApprovalAction[]) => {
    snapshot = { ...snapshot, approval_actions: actions };
    const current = liveBootstrap(snapshot, ++version).current;
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: snapshot.thread_id, current });
    wake?.();
    return current;
  };
  const surfaceAdapter = { ...base,
    loadSettings:async()=>withModelDirectoryFixture(await base.loadSettings()),
    loadModelDirectory:async()=>withModelDirectoryFixture(await base.loadSettings()).model_directory!,
    launchTurn:vi.fn(base.launchTurn), submitApproval: vi.fn(base.submitApproval), listThreads: vi.fn(async () => [snapshot]),
    workspaceAccess: options.workspace ? async () => ({ directory: '/projects/flower', scratch: '/scratch', backend: 'Seatbelt', available: true, grants: [] }) : undefined,
    loadThread: vi.fn(async () => liveBootstrap(snapshot, version)),
    setThreadPermissionType: vi.fn(async (_threadID, permissionType) => {
      snapshot = { ...snapshot, permission_type: permissionType, settings_revision: (snapshot.settings_revision ?? 0) + 1 };
      return liveBootstrap(snapshot, ++version);
    }),
    connectLiveStream: vi.fn(async function* (input) {
      yield { schema_version: 3 as const, kind: 'ready' as const, baseline_complete: true, summaries: [snapshot] };
      while (!input.signal.aborted) {
        if (!events.length) await new Promise<void>(resolve => {
          const resume = () => { input.signal.removeEventListener('abort', resume); resolve(); };
          wake = resume;
          input.signal.addEventListener('abort', resume, { once: true });
        });
        const event = events.shift();
        if (!input.signal.aborted && event) yield event;
      }
    }),
  };
  const runtime = document.createElement('div');
  const anchor = document.createElement('div');
  const mount = document.createElement('div');
  Object.assign(anchor.style, { position: 'fixed', left: '50%', bottom: '3px', width: '360px', height: '22px', transform: 'translateX(-50%)' });
  document.body.append(runtime, anchor, mount);
  const [phase, setPhase] = createSignal<BottomBarCompanionPhase>('collapsed');
  const [open, setOpen] = createSignal(true);
  const product = () => (
      <FlowerSurface adapter={surfaceAdapter} notify={vi.fn()} draftCoordinator={createFlowerComposerDraftCoordinator()}
        embeddedConversation={options.timeline ? {scope:'project:approval',decisionPlacement:'timeline',threadID:snapshot.thread_id,controlledThread:true,
          render: parts => <div class="flower-surface flex h-full flex-col"><div class="min-h-0 flex-1">{parts.conversation}</div>{parts.composer}{parts.actionOverlays}</div>} : undefined}
        copy={options.copy} presentation={options.full ? 'full' : 'companion'} companionOpen={open() || phase() !== 'collapsed'} engaged={open()} transcriptVisible={open()}
        approvalScrollViewportProps={REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS}
        approvalReadingProps={REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_PROPS}
        focusThreadRequest={{ request_id: 'layout', thread_id: snapshot.thread_id }} />
  );
  if (options.full) Object.assign(mount.style, { width: '900px', height: '500px' });
  const dispose = render(() => options.full ? product() : (
    <BottomBarCompanion retained visible open={open()} anchor={anchor} mount={mount} expandedWidth={544}
      id="approval-layout-companion" label="Redi" class="flower-activity-companion" onPhaseChange={setPhase}>
      {product()}
    </BottomBarCompanion>
  ), options.full ? mount : runtime);
  onTestFinished(() => { dispose(); runtime.remove(); anchor.remove(); mount.remove(); });
  return { mount, phase, surfaceAdapter, replaceActions, actions: snapshot.approval_actions!, setOpen };
}

it('keeps project approvals in the transcript and submits ordinary words as queued chat', async () => {
  await page.viewport(1000,720);
  const {mount,surfaceAdapter}=mountApprovals(1,{full:true,timeline:true});
  await expect.poll(()=>mount.querySelector('.flower-transcript-stack .flower-approval-decision-approve')).not.toBeNull();
  expect(mount.querySelector('.flower-composer .flower-approval-surface')).toBeNull();
  const editor=mount.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await page.elementLocator(editor).fill('I agree');
  await userEvent.keyboard('{Enter}');
  await expect.poll(()=>surfaceAdapter.launchTurn.mock.calls.length).toBe(1);
  expect(surfaceAdapter.launchTurn.mock.calls[0][0]).toMatchObject({thread_id:'approval-layout',submission_mode:'queue',prompt:'I agree'});
  expect(surfaceAdapter.submitApproval).not.toHaveBeenCalled();
});

it('shows a localized skill action in regular body type in the narrow designer', async () => {
  await page.viewport(900, 720);
  const locale = 'zh-CN';
  const i18n = createTestI18nHelpers(locale);
  const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const name = 'redeven-automation-authoring';
  const fixture = mountApprovals(1, { full: true, copy, transformAction: action => ({
    ...action, tool_name: 'skill_use', summary: { label: name, targets: [{ kind: 'skill', label: name }] },
  }) });
  fixture.mount.style.width = '380px';
  await waitFor(() => Boolean(fixture.mount.querySelector('[data-flower-composer-approval] .flower-approval-operation-label')));
  const row = fixture.mount.querySelector<HTMLElement>('[data-flower-composer-approval]')!;
  const label = row.querySelector<HTMLElement>('.flower-approval-operation-label')!;
  await page.screenshot({ element: row, path: '__screenshots__/approval-skill.png' });
  expect(label.textContent).toBe('加载技能 · 自动化工作流');
  expect(row.textContent).not.toContain(name);
  expect(getComputedStyle(label).fontWeight).toBe('400');
  expect(parseFloat(getComputedStyle(label).fontSize)).toBeLessThanOrEqual(parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.8125);
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  expect(row.querySelector('.flower-approval-decision-approve')?.getAttribute('aria-label')).toContain(label.textContent);
});

it('keeps every approval footer control inside the published companion shell', async () => {
  await page.viewport(1280, 800);
  const fixture = mountApprovals(2);
  await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('.flower-approval-queue-footer')));
  const shell = fixture.mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!;
  const footer = fixture.mount.querySelector<HTMLElement>('.flower-approval-queue-footer')!;
  const bottom = shell.getBoundingClientRect().bottom;
  for (const button of footer.querySelectorAll('button')) {
    expect(button.getBoundingClientRect().bottom, 'footer controls must remain inside the bounded shell').toBeLessThanOrEqual(bottom - 4);
  }
  expect(fixture.mount.querySelector<HTMLElement>('.flower-decision-surface')!.getBoundingClientRect().height).toBeLessThanOrEqual(300);
});

it('uses compact desktop decisions and a quiet full-page header without reducing command text', async () => {
  await page.viewport(1280, 800);
  const fixture = mountApprovals(2, { full: true });
  await waitFor(() => Boolean(fixture.mount.querySelector('.flower-approval-queue-footer')));
  const height = (selector: string) => fixture.mount.querySelector(selector)!.getBoundingClientRect().height;
  expect.soft(height('.flower-chat-header')).toBe(32);
  expect.soft(height('.flower-approval-queue-row .flower-composer-approval-decision')).toBe(28);
  expect.soft(height('.flower-approval-queue-footer .flower-approval-decision-approve')).toBe(32);
  expect.soft(getComputedStyle(fixture.mount.querySelector('.flower-approval-command-text')!).fontSize).toBe('12px');
  expect.soft(getComputedStyle(fixture.mount.querySelector('.flower-chat-header-title')!).fontWeight).toBe('500');
  await document.fonts.ready;
  expect(getComputedStyle(fixture.mount.querySelector('.flower-chat-header-title')!).fontFamily).toContain('Inter Variable');
});

function expectFooterInside(mount: HTMLElement) {
  expectSingleLineButtonLabels(mount);
  const shell = mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]') ?? mount;
  const surface = mount.querySelector<HTMLElement>('.flower-decision-surface')!;
  const footer = mount.querySelector<HTMLElement>('.flower-approval-queue-footer')!;
  const bounds = shell.getBoundingClientRect();
  expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
  for (const button of footer.querySelectorAll('button')) {
    const rect = button.getBoundingClientRect();
    expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom - 3);
    expect(rect.top).toBeGreaterThanOrEqual(bounds.top);
    expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
    expect(rect.right).toBeLessThanOrEqual(bounds.right);
  }
  for (const button of mount.querySelectorAll('.flower-approval-queue-list button')) {
    const rect = button.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
    expect(rect.right).toBeLessThanOrEqual(bounds.right);
  }
}

it.each([1, 2, 10, 50])('bounds %s approvals across narrow, short, and full companion sizes', async count => {
  const fixture = mountApprovals(count);
  await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('.flower-approval-queue-footer')));
  for (const [width, height] of [[1280, 800], [320, 640], [800, 320], [320, 320]]) {
    await page.viewport(width, height);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expectFooterInside(fixture.mount);
    const list = fixture.mount.querySelector<HTMLElement>('.flower-approval-queue-list')!;
    expect(list.clientHeight).toBeGreaterThan(0);
    list.scrollTop = list.scrollHeight;
    const last = list.lastElementChild!.getBoundingClientRect();
    expect(last.bottom).toBeLessThanOrEqual(list.getBoundingClientRect().bottom + 1);
    const lastButton = list.lastElementChild!.querySelector('.flower-approval-decision-approve')!;
    await waitFor(() => {
      const bounds = list.getBoundingClientRect();
      const button = lastButton.getBoundingClientRect();
      list.scrollTop += button.top - bounds.top;
      const reached = lastButton.getBoundingClientRect();
      return reached.top >= bounds.top - 1 && reached.bottom <= bounds.bottom + 1;
    });
    const lastDecision = lastButton.getBoundingClientRect();
    expect(lastDecision.top, `the final decision must be fully reachable at ${width}x${height}; viewport height ${list.clientHeight}`).toBeGreaterThanOrEqual(list.getBoundingClientRect().top - 1);
    expect(lastDecision.bottom).toBeLessThanOrEqual(list.getBoundingClientRect().bottom + 1);
    expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth + 1);
    if (count > 2) expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  }
});

it.each(['en-US', 'zh-CN', 'de-DE', 'ru-RU'] as const)('keeps %s controls readable in both themes, narrow containers, and enlarged text', async locale => {
  await page.viewport(1280, 800);
  const i18n = createTestI18nHelpers(locale);
  const translator: FlowerSurfaceTranslator = { locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) };
  const copy = createLocalizedFlowerSurfaceCopy(translator);
  const fixture = mountApprovals(2, { copy });
  await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('.flower-approval-queue-footer')));
  const original = document.documentElement.className;
  const originalSize = document.documentElement.style.fontSize;
  onTestFinished(() => { document.documentElement.className = original; document.documentElement.style.fontSize = originalSize; });
  for (const dark of [false, true]) {
    document.documentElement.classList.toggle('dark', dark);
    for (const width of [1280, 320]) {
      await page.viewport(width, 800);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      expectFooterInside(fixture.mount);
      await page.screenshot({ element: fixture.mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!, path: `__screenshots__/approval-${locale}-${width}-${dark ? 'dark' : 'light'}.png` });
    }
  }
  document.documentElement.style.fontSize = '24px';
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expectFooterInside(fixture.mount);
});

it('preserves expanded commands, exact copying, and reading focus when two approvals become one', async () => {
  await page.viewport(1280, 800);
  const command = '\n  ' + Array.from({ length: 20 }, (_, i) => `printf 'line ${i}: inspect /workspace/a-very-long-path/${'directory/'.repeat(10)}'`).join('\n') + '\n';
  const fixture = mountApprovals(2, { command });
  await waitFor(() => Boolean(fixture.mount.querySelector('.flower-approval-command-toggle')));
  const rows = [...fixture.mount.querySelectorAll<HTMLElement>('[data-flower-composer-approval]')];
  const toggle = rows[1].querySelector<HTMLButtonElement>('.flower-approval-command-toggle')!;
  await userEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(rows[1].querySelector('pre')?.textContent).toBe(command);
  await page.viewport(800, 640);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  await page.viewport(1280, 800);
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  onTestFinished(() => clipboard.mockRestore());
  await userEvent.hover(toggle);
  await userEvent.click(rows[1].querySelector('.flower-approval-copy-btn')!);
  expect(clipboard).toHaveBeenCalledWith(command);
  fixture.setOpen(false);
  await waitFor(() => fixture.phase() === 'collapsed');
  fixture.setOpen(true);
  await waitFor(() => fixture.phase() === 'expanded');
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fixture.replaceActions(fixture.actions.map(action => ({ ...action, summary: { ...action.summary } })));
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(fixture.mount.querySelectorAll('[data-flower-composer-approval]')[1]).toBe(rows[1]);
  rows[1].querySelector<HTMLButtonElement>('.flower-approval-copy-btn')!.focus();
  await userEvent.click(rows[1].querySelector('.flower-approval-copy-btn')!);
  expect(clipboard).toHaveBeenLastCalledWith(command);
  const decision = rows[0].querySelector<HTMLButtonElement>('.flower-approval-decision-approve')!;
  decision.focus();
  fixture.replaceActions(fixture.actions.slice(1));
  await waitFor(() => fixture.mount.querySelectorAll('[data-flower-composer-approval]').length === 1);
  expect(fixture.mount.querySelector('[data-flower-composer-approval]')).toBe(rows[1]);
  await waitFor(() => document.activeElement === rows[1]);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  await userEvent.keyboard('{Enter}');
  expect(fixture.surfaceAdapter.submitApproval).not.toHaveBeenCalled();
  await userEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expectFooterInside(fixture.mount);
});

it('keeps the published approval shell contained at 200 percent browser zoom', async () => {
  await page.viewport(1280, 800);
  const fixture = mountApprovals(2);
  await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('.flower-approval-queue-footer')));
  const zoom = commands as unknown as { inspectFlowerApprovalZoom: () => Promise<{
    devicePixelRatio: number; viewportWidth: number; overflow: number; clippedControls: number; screenshotWidth: number;
  }> };
  const result = await zoom.inspectFlowerApprovalZoom();
  expect(result.devicePixelRatio).toBe(2);
  expect(result.viewportWidth).toBe(640);
  expect(result.overflow).toBeLessThanOrEqual(1);
  expect(result.clippedControls).toBe(0);
  expect(result.screenshotWidth).toBeGreaterThan(900);
});

it('keeps a failed decision local, retryable, and separate from other approvals', async () => {
  await page.viewport(1280, 800);
  const fixture = mountApprovals(2);
  const error = 'Connection interrupted. Try again. ' + 'The requested action is still pending. '.repeat(80);
  fixture.surfaceAdapter.submitApproval.mockRejectedValueOnce(new Error(error));
  await waitFor(() => Boolean(fixture.mount.querySelector('[data-flower-composer-approval]')));
  const rows = [...fixture.mount.querySelectorAll<HTMLElement>('[data-flower-composer-approval]')];
  await waitFor(() => fixture.phase() === 'expanded');
  const before = rows.map(row => row.getBoundingClientRect());
  await userEvent.click(rows[0].querySelector('.flower-approval-decision-approve')!);
  const trigger = rows[0].querySelector<HTMLButtonElement>('[data-floe-status-indicator] button')!;
  await waitFor(() => trigger.getAttribute('aria-hidden') !== 'true');
  expect(rows[0].textContent).toContain('Connection interrupted. Try again.');
  expect(rows[1].querySelector('[data-floe-status-indicator] button')?.getAttribute('aria-hidden')).toBe('true');
  expect(rows[1].querySelector<HTMLButtonElement>('.flower-approval-decision-approve')!.disabled).toBe(false);
  const approve = rows[0].querySelector<HTMLButtonElement>('.flower-approval-decision-approve')!;
  expect(document.getElementById(approve.getAttribute('aria-describedby')!)?.textContent).toContain(error);
  await userEvent.click(trigger);
  await waitFor(() => Boolean(document.querySelector('[data-floe-status-details]')));
  const feedback = document.querySelector<HTMLElement>('[data-floe-status-details]')!;
  expect(feedback.textContent).toContain(error);
  expect(feedback.scrollHeight).toBeGreaterThan(feedback.clientHeight);
  expect(getComputedStyle(feedback).overflowY).toBe('auto');
  expect(feedback.getAttribute('data-floe-canvas-wheel-interactive')).toBe('true');
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute('aria-hidden')).toBeNull();
  rows.forEach((row, index) => {
    expect(row.getBoundingClientRect().height).toBeCloseTo(before[index].height, 0);
    expect(row.getBoundingClientRect().top).toBeCloseTo(before[index].top, 0);
  });
  expectFooterInside(fixture.mount);
});

it('preserves the reading position when expanding and collapsing a command in a long queue', async () => {
  await page.viewport(1280, 800);
  const fixture = mountApprovals(10, { command: Array.from({ length: 12 }, (_, i) => `printf 'step ${i}'`).join('\n') });
  await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('.flower-approval-command-toggle')));
  const list = fixture.mount.querySelector<HTMLElement>('.flower-approval-queue-list')!;
  const row = list.children[5] as HTMLElement;
  row.scrollIntoView({ block: 'start' });
  const top = row.getBoundingClientRect().top;
  const toggle = row.querySelector<HTMLButtonElement>('.flower-approval-command-toggle')!;
  await userEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  await userEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(Math.abs(row.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  expect(list.scrollTop).toBeGreaterThan(0);
  expectFooterInside(fixture.mount);
});

it.each([
  { full: true, width: 1280 }, { full: false, width: 1280 },
  { full: true, width: 320 }, { full: false, width: 320 },
])('keeps the approval permission menu usable at $width pixels with full=$full', async ({ full, width }) => {
  await page.viewport(width, 800);
  const fixture = mountApprovals(2, { full });
  if (full) Object.assign(fixture.mount.style, { width: '100%', transform: 'scale(0.9)', transformOrigin: 'top left' });
  await waitFor(() => Boolean(fixture.mount.querySelector('button.flower-permission-trigger')));
  if (!full) await waitFor(() => fixture.phase() === 'expanded');
  const trigger = fixture.mount.querySelector<HTMLButtonElement>('.flower-approval-queue-footer button.flower-permission-trigger')!;
  expect(trigger.disabled).toBe(false);
  expect(getComputedStyle(trigger).cursor).toBe('pointer');
  const label = trigger.querySelector<HTMLElement>('.flower-permission-label')!;
  expect(getComputedStyle(label).display === 'none').toBe(width === 320);
  expect(trigger.title).toBe(trigger.getAttribute('aria-label'));
  expect(trigger.title).toContain(label.textContent);
  if (width === 320) {
    expect(trigger.offsetWidth).toBe(trigger.offsetHeight);
    expect(trigger.querySelector('.flower-permission-icon')!.getBoundingClientRect().width).toBeGreaterThan(0);
  }
  await userEvent.click(trigger);
  const menu = document.querySelector<HTMLElement>('.flower-permission-menu')!;
  await expect.poll(() => menu.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  const bounds = menu.getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(width);
  if (width === 320) {
    await userEvent.keyboard('{End}');
    await waitFor(() => Boolean(menu.querySelector('.flower-permission-description')));
    expect(document.querySelector('.flower-permission-tooltip')).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(menu.querySelector('.flower-permission-description')).toBeNull();
  }
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => document.activeElement).toBe(trigger);
  expect(document.querySelector('.flower-permission-menu:not([inert])')).toBeNull();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => Boolean(document.querySelector('.flower-permission-menu')));
  await userEvent.click(document.querySelector('[role=option][data-permission-type=full_access]')!);
  await expect.poll(() => trigger.dataset.permissionType).toBe('full_access');
  expect(fixture.surfaceAdapter.setThreadPermissionType).toHaveBeenCalledExactlyOnceWith('approval-layout', 'full_access');
  expect(fixture.surfaceAdapter.submitApproval).not.toHaveBeenCalled();
  expect(fixture.mount.querySelectorAll('[data-flower-composer-approval]')).toHaveLength(2);
  expectFooterInside(fixture.mount);
});

it.each([true, false])('compacts the approval permission selector as its container resizes with full=%s', async full => {
  await page.viewport(1280, 800);
  const fixture = mountApprovals(2, { full });
  await waitFor(() => Boolean(fixture.mount.querySelector('button.flower-permission-trigger')));
  if (!full) await waitFor(() => fixture.phase() === 'expanded');
  const trigger = fixture.mount.querySelector<HTMLButtonElement>('.flower-approval-queue-footer button.flower-permission-trigger')!;
  const label = trigger.querySelector<HTMLElement>('.flower-permission-label')!;
  for (const narrow of [false, true, false]) {
    if (full) fixture.mount.style.width = narrow ? '320px' : '900px';
    else await page.viewport(narrow ? 320 : 1280, 800);
    await expect.poll(() => getComputedStyle(label).display === 'none').toBe(narrow);
    expect(trigger.title).toContain(label.textContent);
    if (narrow) await expect.poll(() => trigger.offsetWidth).toBe(trigger.offsetHeight);
    await userEvent.click(trigger);
    await waitFor(() => Boolean(document.querySelector('.flower-permission-menu')));
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.activeElement).toBe(trigger);
    expectFooterInside(fixture.mount);
  }
});

it('keeps the compact permission control steady and shows its saving indicator', async () => {
  await page.viewport(320, 800);
  const fixture = mountApprovals(2);
  const saved = deferred<void>();
  const updatePermission = fixture.surfaceAdapter.setThreadPermissionType.getMockImplementation()!;
  fixture.surfaceAdapter.setThreadPermissionType.mockImplementationOnce(async (...args) => {
    await saved.promise;
    return updatePermission(...args);
  });
  await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('button.flower-permission-trigger')));
  const trigger = fixture.mount.querySelector<HTMLButtonElement>('button.flower-permission-trigger')!;
  const width = trigger.offsetWidth;
  const indicator = trigger.querySelector<HTMLElement>('.flower-permission-saving-dot')!;
  expect(getComputedStyle(indicator).visibility).toBe('hidden');
  expect(indicator.getAnimations()).toHaveLength(0);
  await userEvent.click(trigger);
  await userEvent.click(document.querySelector('[role=option][data-permission-type=full_access]')!);
  await expect.poll(() => trigger.disabled).toBe(true);
  expect(getComputedStyle(indicator).visibility).toBe('visible');
  expect(indicator.getAnimations().some(animation => animation.playState === 'running')).toBe(true);
  expect(trigger.offsetWidth).toBe(width);
  expect(trigger.title).toBe(trigger.getAttribute('aria-label'));
  expect(indicator.getBoundingClientRect().right).toBeLessThanOrEqual(trigger.getBoundingClientRect().right);
  expect(fixture.mount.querySelector<HTMLButtonElement>('.flower-approval-queue-footer .flower-composer-stop-thread')!.disabled).toBe(false);
  saved.resolve();
  await expect.poll(() => trigger.disabled).toBe(false);
  expect(getComputedStyle(indicator).visibility).toBe('hidden');
  expect(trigger.querySelector('.flower-permission-saving-dot')).toBe(indicator);
  expect(indicator.getAnimations()).toHaveLength(0);
  expect(trigger.offsetWidth).toBe(width);
  expectFooterInside(fixture.mount);
});

it('keeps targets, risks, unavailable reasons, and supporting context directly visible', async () => {
  await page.viewport(320, 640);
  const path = '/workspace/' + 'long-directory/'.repeat(12) + 'settings.json';
  const fixture = mountApprovals(2, { transformAction: (action, index) => ({ ...action,
    can_approve: index === 0, read_only_reason: index === 1 ? 'This action requires the task owner.' : undefined,
    tool_name: index === 0 ? 'file_write' : 'web_fetch',
    summary: index === 0 ? {
      label: 'Update project settings', description: 'Apply the selected development configuration.',
      targets: [{ kind: 'file' as const, label: path }, { kind: 'file' as const, label: '/workspace/package.json' }, { kind: 'working_directory' as const, label: '/workspace' }],
      risk: 'Changes the project configuration.',
    } : { label: 'Read service documentation', targets: [{ kind: 'web_url' as const, label: 'https://example.test/reference' }] },
  }) });
  await waitFor(() => fixture.phase() === 'expanded' && fixture.mount.textContent?.includes('Update project settings') === true);
  const rows = [...fixture.mount.querySelectorAll<HTMLElement>('[data-flower-composer-approval]')];
  expect(rows[0].querySelector('.flower-approval-targets')?.textContent).toContain(path);
  expect(rows[0].querySelector('.flower-approval-risk')?.textContent).toBe('Changes the project configuration.');
  expect(rows[1].querySelector('.flower-approval-targets')?.textContent).toBe('https://example.test/reference');
  expect(rows[1].querySelector('.flower-approval-status')?.textContent).toBe('This action requires the task owner.');
  expect(rows[1].querySelector<HTMLButtonElement>('.flower-approval-decision-approve')!.disabled).toBe(true);
  expect(fixture.mount.querySelector('.flower-approval-eligible-count')?.textContent).toBe('Can approve · 1');
  expect(rows[0].querySelector('details')).toBeNull();
  const context = rows[0].querySelector('.flower-approval-context')!;
  expect(context.textContent).toContain('Apply the selected development configuration.');
  expect(context.textContent).toContain('/workspace');
  const list = fixture.mount.querySelector<HTMLElement>('.flower-approval-queue-list')!;
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth + 1);
  expectFooterInside(fixture.mount);
});

it('freezes a submitted batch while a new approval arrives', async () => {
  await page.viewport(1280, 800);
  const fixture = mountApprovals(2);
  const response = deferred<Awaited<ReturnType<typeof fixture.surfaceAdapter.submitApproval>>>();
  fixture.surfaceAdapter.submitApproval.mockImplementation(() => response.promise);
  await waitFor(() => Boolean(fixture.mount.querySelector('.flower-approval-queue-footer')));
  await userEvent.click(fixture.mount.querySelector('.flower-approval-queue-footer .flower-approval-decision-approve')!);
  const third = { ...fixture.actions[0], action_id: 'approval-new', tool_id: 'tool-new', queue_order: 3 };
  fixture.replaceActions([...fixture.actions, third]);
  await waitFor(() => fixture.mount.querySelectorAll('[data-flower-composer-approval]').length === 3);
  expect(fixture.surfaceAdapter.submitApproval).toHaveBeenCalledExactlyOnceWith({ thread_id: 'approval-layout', interaction_ids: ['approval-0', 'approval-1'], approved: true });
  expect(fixture.mount.querySelector<HTMLButtonElement>('[data-flower-approval-action-id="approval-new"] .flower-approval-decision-approve')!.disabled).toBe(false);
  const current = fixture.replaceActions([third]);
  response.resolve({ ok: true, current });
  await waitFor(() => fixture.mount.querySelectorAll('[data-flower-composer-approval]').length === 1);
});

it('marks only the constrained approval list for selected Workbench scrolling and keeps touch targets usable', async () => {
  await page.viewport(1280, 800);
  const fixture = mountApprovals(10, { full: true });
  fixture.mount.setAttribute('data-redeven-workbench-widget-root', 'true');
  fixture.mount.setAttribute('data-redeven-workbench-widget-id', 'approval-widget');
  await waitFor(() => Boolean(fixture.mount.querySelector('.flower-approval-queue-list')));
  expectFooterInside(fixture.mount);
  const list = fixture.mount.querySelector<HTMLElement>('.flower-approval-queue-list')!;
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  const command = list.querySelector('pre')!;
  expect(resolveWorkbenchTextSelectionSurfaceTarget({ target: command, widgetRoot: fixture.mount })).toBe(command.closest('.flower-approval-body'));
  expect(resolveWorkbenchWheelRouting({ target: list, disablePanZoom: false, selectedWidgetId: 'approval-widget' }).kind).toBe('local_surface');
  expect(resolveWorkbenchWheelRouting({ target: list, disablePanZoom: false, selectedWidgetId: null }).kind).toBe('canvas_zoom');
  const footer = fixture.mount.querySelector('.flower-approval-queue-footer')!;
  expect(resolveWorkbenchWheelRouting({ target: footer, disablePanZoom: false, selectedWidgetId: 'approval-widget' }).kind).toBe('ignore');
  const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  await touch.emulateTouchInput(true);
  onTestFinished(() => touch.emulateTouchInput(false));
  expect(matchMedia('(pointer: coarse)').matches).toBe(true);
  fixture.mount.style.width = '320px';
  const permission = fixture.mount.querySelector<HTMLButtonElement>('button.flower-permission-trigger')!;
  await expect.poll(() => getComputedStyle(permission.querySelector('.flower-permission-label')!).display).toBe('none');
  expect(permission.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  expect(permission.offsetWidth).toBe(permission.offsetHeight);
  for (const button of fixture.mount.querySelectorAll<HTMLButtonElement>('.flower-approval-surface button')) {
    await expect.poll(() => button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  }
});

it('bounds reply choices in the published companion and preserves them through collapse', async () => {
  await page.viewport(1280, 600);
  const fixture = mountApprovals(0, { input: inputRequest({ questions: [{ id: 'review', header: 'Review project', question: 'Choose the next project to inspect.', response_mode: 'select',
    choices: Array.from({ length: 12 }, (_, index) => ({ choice_id: `project-${index}`, value: `project-${index}`, label: `Project ${index}`, description: 'Inspect the implementation and summarize the findings.', kind: 'select' })) }] }) });
  await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('.flower-input-request-choice')));
  const shell = fixture.mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!;
  const surface = shell.querySelector<HTMLElement>('.flower-input-request-surface')!;
  const first = surface.querySelector<HTMLElement>('.flower-input-request-choice')!;
  await userEvent.click(first);
  const scroll = surface.querySelector<HTMLElement>('.flower-input-request-questions')!;
  for (const width of [1280, 320]) {
    await page.viewport(width, 600);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    for (const button of shell.querySelectorAll('.flower-input-request-actions button')) {
      expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(shell.getBoundingClientRect().bottom);
    }
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth);
    scroll.scrollTop = scroll.scrollHeight;
    expect(scroll.scrollTop).toBeGreaterThan(0);
  }
  await page.viewport(1280, 600);
  fixture.setOpen(false);
  await waitFor(() => fixture.phase() === 'collapsed');
  expect(first.getClientRects().length).toBe(0);
  fixture.setOpen(true);
  await waitFor(() => fixture.phase() === 'expanded');
  expect(surface.querySelector('.flower-input-request-choice')).toBe(first);
  expect(first.querySelector('[role="radio"]')?.getAttribute('aria-checked')).toBe('true');
  fixture.mount.setAttribute('data-redeven-workbench-widget-root', 'true');
  fixture.mount.setAttribute('data-redeven-workbench-widget-id', 'reply-widget');
  expect(resolveWorkbenchWheelRouting({ target: scroll, disablePanZoom: false, selectedWidgetId: 'reply-widget' }).kind).toBe('local_surface');
  expect(resolveWorkbenchWheelRouting({ target: scroll, disablePanZoom: false, selectedWidgetId: null }).kind).toBe('canvas_zoom');
});


it('shows the exact one-command scope and separates host execution from workspace grants', async () => {
  const fixture = mountApprovals(2, { full: true, transformAction: (action, index) => ({
    ...action,
    summary: { ...action.summary, targets: [
      { kind: 'working_directory', label: '/projects/app' },
      { kind: 'access_reason', label: 'Verify the release' },
      ...(index ? [{ kind: 'host_execution', label: 'once' }] : [
        { kind: 'workspace_read', label: '/projects/docs' },
        { kind: 'workspace_write', label: '/projects/reports' },
        { kind: 'workspace_connect', label: 'registry.npmjs.org:443' },
      ]),
    ] },
  }) });
  await waitFor(() => fixture.mount.querySelectorAll('.flower-access-hint').length === 2);
  for (const label of ['/projects/app', 'Verify the release', 'Read only', '/projects/docs', 'Read and write', '/projects/reports',
    'Network', 'registry.npmjs.org:443', 'Run once on the host outside the sandbox']) {
    expect(fixture.mount.textContent).toContain(label);
  }
  const scope = fixture.mount.querySelector('[data-access="workspace"]')!;
  expect(Array.from(scope.querySelectorAll('.flower-approval-grant code'), item => item.textContent)).toEqual(['/projects/docs', '/projects/reports', 'registry.npmjs.org:443']);
  const host = fixture.mount.querySelector('[data-access="host"]')!;
  const approve = host.closest('section')!.querySelector('.flower-approval-decision-approve')!;
  expect(approve.textContent).toBe('Run once on host');
  expect(approve.getAttribute('aria-describedby')).toBe(host.querySelector('.flower-access-hint')!.getAttribute('aria-describedby'));
  expect(scope.querySelector('.flower-approval-decision-approve')!.getAttribute('aria-describedby')).toContain(scope.querySelector('.flower-approval-scope-details')!.id);
  expect(fixture.mount.querySelector('.flower-approval-queue-footer .flower-approval-decision-approve')).toBeNull();
});

it.each(['zh-CN', 'en-US'] as const)('aligns host approval with the full composer in %s', async locale => {
  const touch = commands as unknown as {
    emulateTouchInput: (enabled: boolean) => Promise<void>;
    clickVisibleControl: (selector: string, input: 'touch') => Promise<void>;
  };
  const i18n = createTestI18nHelpers(locale);
  const copy = createLocalizedFlowerSurfaceCopy({
    locale,
    t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params),
  });
  const fixture = mountApprovals(1, {
    full: true, workspace: true, copy, command: 'open ./dist/Redi.app',
    transformAction: action => ({ ...action, summary: {
      ...action.summary, label: locale === 'zh-CN' ? '打开本地应用' : 'Open the local app',
      targets: [
        { kind: 'working_directory', label: '/projects/flower' },
        { kind: 'access_reason', label: locale === 'zh-CN' ? '需要在本机打开构建产物，检查启动界面。' : 'Open the build locally to check the launch screen.' },
        { kind: 'host_execution', label: 'once' },
      ],
    } }),
  });
  fixture.mount.style.width = 'min(900px, 100vw)';
  fixture.mount.style.height = '100vh';
  await waitFor(() => Boolean(fixture.mount.querySelector('[data-access="host"]')));
  const composer = fixture.mount.querySelector<HTMLElement>('.flower-composer[data-flower-bottom-mode="approval"]')!;
  for (const width of [1280, 390, 320]) {
    await page.viewport(width, 800);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bounds = composer.getBoundingClientRect();
    const inset = (selector: string) => {
      const rect = composer.querySelector(selector)!.getBoundingClientRect();
      return [rect.left - bounds.left, bounds.right - rect.right];
    };
    expect(composer.querySelector('.flower-approval-queue-header')).toBeNull();
    const header = inset('.flower-approval-operation');
    const copyButton = composer.querySelector<HTMLButtonElement>('.flower-approval-copy-btn')!;
    const command = composer.querySelector('pre')!;
    await userEvent.hover(composer.querySelector('.flower-approval-controls')!);
    await expect.poll(() => getComputedStyle(copyButton).opacity).toBe('0');
    expect(getComputedStyle(copyButton).pointerEvents).toBe('none');
    expect(composer.innerText).not.toContain('/projects/flower');
    await page.screenshot({ element: composer, path: `__screenshots__/approval-host-${locale}-${width}.png` });
    expect(header[0]).toBeGreaterThanOrEqual(10);
    expect(header[0]).toBeCloseTo(header[1], 0);
    const list = composer.querySelector<HTMLElement>('.flower-approval-queue-list')!;
    expect(list.scrollHeight).toBeLessThanOrEqual(list.clientHeight + 1);
    expect(inset('.flower-approval-command')).toEqual(header);
    expect(inset('.flower-approval-queue-footer')).toEqual(header);
    expect(inset('.flower-approval-decision-approve')[1]).toBeCloseTo(header[1], 0);
    expect(composer.scrollWidth).toBeLessThanOrEqual(composer.clientWidth);
    const commandWidth = command.getBoundingClientRect().width;
    if (width === 1280) await userEvent.hover(command);
    else if (width === 390) copyButton.focus();
    else await userEvent.click(command);
    await expect.poll(() => getComputedStyle(copyButton).opacity).toBe('1');
    expect(command.getBoundingClientRect().width).toBe(commandWidth);
    copyButton.blur();
    command.blur();
    const hint = composer.querySelector<HTMLButtonElement>('.flower-access-hint')!;
    const explanation = document.getElementById(hint.getAttribute('aria-describedby')!)!;
    expect(explanation.textContent).toContain('/projects/flower');
    expect(explanation.textContent).toContain(locale === 'zh-CN' ? '检查启动界面' : 'check the launch screen');
    expect(explanation.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    const tooltip = () => document.querySelector<HTMLElement>('.flower-access-tooltip[role="tooltip"]');
    if (width === 1280) await userEvent.hover(hint);
    else if (width === 390) {
      await userEvent.unhover(hint);
      hint.focus();
      await userEvent.keyboard('{Shift>}{Tab}{/Shift}{Tab}');
    } else {
      await touch.emulateTouchInput(true);
      onTestFinished(() => touch.emulateTouchInput(false));
      await touch.clickVisibleControl('.flower-approval-command-text', 'touch');
      await expect.poll(() => getComputedStyle(copyButton).opacity).toBe('1');
      await touch.clickVisibleControl('.flower-approval-operation .flower-access-hint', 'touch');
    }
    await waitFor(() => Boolean(tooltip()));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(tooltip()!.textContent).toBe(explanation.textContent);
    const box = tooltip()!.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(box.bottom).toBeLessThanOrEqual(800);
    if (width === 390) await page.screenshot({ path: `__screenshots__/approval-hint-${locale}.png` });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => !tooltip());
    hint.blur();
    if (width === 320) {
      const trigger = composer.querySelector<HTMLButtonElement>('button.flower-permission-trigger')!;
      expect(composer.querySelector('.flower-workspace-settings')).toBeNull();
      await touch.clickVisibleControl('button.flower-permission-trigger', 'touch');
      const selector = '.flower-permission-menu .flower-workspace-settings';
      await waitFor(() => Boolean(document.querySelector(selector)));
      const gear = document.querySelector<HTMLButtonElement>(selector)!;
      expect(gear.title).toBe(copy.settings.workspaceManage);
      expect(gear.offsetWidth).toBeGreaterThanOrEqual(44);
      expect(gear.offsetHeight).toBeGreaterThanOrEqual(44);
      await touch.clickVisibleControl(selector, 'touch');
      await waitFor(() => Boolean(document.querySelector('.flower-workspace-body')));
      await userEvent.keyboard('{Escape}');
      await expect.poll(() => document.activeElement).toBe(trigger);
      expect(fixture.surfaceAdapter.setThreadPermissionType).not.toHaveBeenCalled();
      expect(composer.querySelector('[data-access="host"]')).not.toBeNull();
    }
    expect(fixture.surfaceAdapter.submitApproval).not.toHaveBeenCalled();
  }
});

it('shows a scope warning only for requests with additional access', async () => {
  const fixture = mountApprovals(2, { full: true, workspace: true, transformAction: (action, index) => ({
    ...action, tool_name: 'file_apply_patch', summary: { ...action.summary, command: undefined, targets: [
      { kind: 'file', label: '/draft/source/ui/src/i18n.ts' },
      ...(index ? [{ kind: 'workspace_write' as const, label: '/draft' }] : []),
      { kind: 'review_reason', label: 'scope' },
    ] },
  }) });
  await waitFor(() => fixture.mount.querySelectorAll('.flower-approval-risk').length === 2);
  const warnings = [...fixture.mount.querySelectorAll('.flower-approval-risk')];
  expect(warnings[0].textContent).toBe('Your confirmation is required.');
  expect(warnings[1].textContent).toBe('The requested access may exceed the task.');
  expect(fixture.surfaceAdapter.submitApproval).not.toHaveBeenCalled();
});

it('shows one-time file review reasons and offers only individual approvals', async () => {
  await page.viewport(390, 840);
  const fixture = mountApprovals(2, { full: true, workspace: true, transformAction: (action, index) => ({
    ...action, tool_name: 'file_write', summary: { ...action.summary, command: undefined, targets: [
      { kind: 'file', label: '/reports/result.txt' },
      { kind: 'workspace_write', label: '/reports' },
      { kind: 'review_reason', label: index ? 'impact' : 'unavailable' },
    ] },
  }) });
  await waitFor(() => fixture.mount.querySelectorAll('.flower-approval-risk').length === 2);
  expect(fixture.mount.textContent).toContain('Review unavailable');
  expect(fixture.mount.textContent).toContain('High impact');
  expect(fixture.mount.textContent).toContain('/reports/result.txt');
  expect(fixture.mount.querySelector('.flower-approval-queue-footer .flower-approval-decision-approve')).toBeNull();
  expect(fixture.surfaceAdapter.submitApproval).not.toHaveBeenCalled();
});
