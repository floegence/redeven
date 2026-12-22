import '../index.css';
import './flower-feature.css';
import { For, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FlowerToolIcon } from '../../../../flower_ui/src/FlowerToolIcon';
import { flowerToolMotion } from '../../../../flower_ui/src/flowerToolMotion';
import { FlowerActivityPreview } from '../../../../flower_ui/src/FlowerActivityPreview';
import { FlowerActivityRows } from '../../../../flower_ui/src/FlowerActivityRows';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { activityItem, activityTimeline, adapter, liveBootstrap, renderSurfaceWithAdapter, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import type { EnvAppTranslationKey } from './i18n/locales';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';

it('runs each configured tool animation and restores static glyphs at settlement', async () => {
  const toolNames = Object.keys(flowerToolMotion);
  // Offscreen glyphs pause. Keep every row of the three-column catalog visible.
  await page.viewport(1100, 48 + Math.ceil(toolNames.length / 3) * 34);
  const [running, setRunning] = createSignal(true);
  const host = document.createElement('div');
  host.className = 'flower-activity-inline';
  host.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:6px 24px;padding:24px;background:var(--background);color:var(--foreground);font:12px sans-serif';
  document.body.append(host);
  const dispose = render(() => <For each={toolNames}>{name => <div style="display:flex;align-items:center;gap:12px;height:28px">
    <FlowerToolIcon toolName={name} running={running()} /><code>{name}</code>
    <span style="margin-left:auto;color:var(--flower-activity-tool-row-quiet)"><FlowerToolIcon toolName={name} running={false} /></span>
    <span style="color:var(--flower-activity-tool-row-quiet)"><FlowerToolIcon toolName={name} running={false} /></span>
  </div>}</For>, host);
  try {
    const expected = toolNames.map(name => name === 'command_run' || name === 'command_read_output' ? 4 : flowerToolMotion[name].tracks.length);
    const rows = [...host.children];
    expect(rows).toHaveLength(toolNames.length);
    await waitFor(() => rows.every((row, i) => row.getAnimations({ subtree: true }).length === expected[i]));
    const svgs = [...host.querySelectorAll('svg')];
    expect(svgs).toHaveLength(toolNames.length * 3 - 2);
    expect(host.querySelectorAll('.flower-activity-inline-loader')).toHaveLength(2);
    expect(host.querySelectorAll('.flower-activity-inline-loader-square')).toHaveLength(8);
    const animations = host.getAnimations({ subtree: true });
    const start = animations.map(animation => animation.effect?.getComputedTiming().duration as number);
    for (const phase of [0, 0.35, 0.7, 0.999]) {
      animations.forEach((animation, index) => { animation.pause(); animation.currentTime = start[index] * phase; });
      for (const svg of svgs) expect(svg.getBoundingClientRect().width).toBe(16);
      if (phase === 0.35) await page.screenshot({ element: host, path: '__screenshots__/flower-tool-icons.png' });
    }
    setRunning(false);
    expect(host.getAnimations({ subtree: true })).toHaveLength(0);
    expect(host.querySelectorAll('svg')).toHaveLength(toolNames.length * 3);
    expect(host.querySelector('.flower-activity-inline-loader')).toBeNull();
    expect(svgs.every(svg => svg.isConnected)).toBe(true);
    expect([...host.querySelectorAll('g')].every(group => !group.style.strokeDasharray && !group.style.opacity)).toBe(true);
  } finally { dispose(); host.remove(); }
});

it('uses the original staggered four-square command motion and honors reduced motion changes', async () => {
  const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
  const host = document.createElement('div');
  document.body.append(host);
  const [running, setRunning] = createSignal(true);
  const dispose = render(() => <><FlowerToolIcon toolName="command_run" running={running()} /><FlowerToolIcon toolName="command_read_output" running={running()} /></>, host);
  try {
    await waitFor(() => host.getAnimations({ subtree: true }).length === 8);
    const squares = [...host.querySelectorAll<HTMLElement>('.flower-activity-inline-loader-square')];
    expect(squares.slice(0, 4).map(square => getComputedStyle(square).animationDelay)).toEqual(['0s', '0.135s', '0.405s', '0.27s']);
    expect(squares.every(square => getComputedStyle(square).animationName === 'flower-activity-loader-square')).toBe(true);
    const animation = squares[0].getAnimations()[0];
    animation.pause();
    animation.currentTime = 0;
    const initial = getComputedStyle(squares[0]).transform;
    animation.currentTime = 675;
    expect(getComputedStyle(squares[0]).transform).not.toBe(initial);
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    await waitFor(() => host.getAnimations({ subtree: true }).length === 0);
    expect(squares.every(square => getComputedStyle(square).transform === 'none')).toBe(true);
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    await waitFor(() => host.getAnimations({ subtree: true }).length === 8);
    setRunning(false);
    expect(host.getAnimations({ subtree: true })).toHaveLength(0);
    const [exec, read] = host.querySelectorAll('svg');
    expect(exec.outerHTML).toBe(read.outerHTML);
  } finally { dispose(); host.remove(); await media.emulateMediaPreferences({ reducedMotion: 'no-preference' }); }
});

it('keeps wrapped previews expandable even when the supplied text is short', async () => {
  const host = document.createElement('div');
  host.style.width = '160px';
  document.body.append(host);
  const dispose = render(() => <FlowerActivityPreview copy={DEFAULT_FLOWER_SURFACE_COPY.chat} block={{
    kind: 'structured_rows', section: 'results', rows: [{ title: 'Release', meta: '', format: 'text', content: 'Release is ready for review. The build and validation checks have passed. Additional details remain available when the preview is expanded.' }],
  }} />, host);
  try {
    await waitFor(() => Boolean(host.querySelector('.flower-activity-detail-expand')));
    const text = host.querySelector<HTMLElement>('.flower-activity-preview-text')!;
    expect(text.scrollHeight).toBeGreaterThan(text.clientHeight);
    host.querySelector<HTMLButtonElement>('.flower-activity-detail-expand')!.click();
    expect(text.scrollHeight).toBe(text.clientHeight);
  } finally { dispose(); host.remove(); }
});

it('explains missing saved edit details without claiming there are no changes', async () => {
  await page.viewport(1280, 900);
  const seed = thread({ thread_id: 'missing-edits', messages: [{
    id: 'edits-message', turn_id: 'edits-turn', role: 'assistant', status: 'complete', content: '', created_at_ms: 2,
    blocks: [activityTimeline({ thread_id: 'missing-edits', turn_id: 'edits-turn', run_id: 'edits-run', status: 'success', items: [
      activityItem({ item_id: 'missing-edit', tool_id: 'missing-edit', tool_name: 'file_apply_patch', label: 'file_apply_patch', renderer: 'patch', status: 'success',
        payload: { files_changed: 1, additions: 25, hunks: 3 } }),
      activityItem({ item_id: 'rules', tool_id: 'rules', tool_name: 'file_apply_patch', renderer: 'structured', status: 'success',
        payload: { operation: 'rule_context_required', rows: [] } }),
    ] })],
  }] });
  const root = renderSurfaceWithAdapter({ ...adapter(), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1) });
  await waitFor(() => Boolean(root.querySelector('[data-thread-id="missing-edits"] button')));
  root.querySelector<HTMLButtonElement>('[data-thread-id="missing-edits"] button')!.click();
  await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="missing-edit"] [data-flower-disclosure-trigger]')));
  const rules = root.querySelector('[data-flower-activity-item-id="rules"]');
  expect(rules?.textContent).toContain('Review project rules · No files changed');
  expect(rules?.querySelector('.flower-activity-inline-change-stats')).toBeNull();
  root.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="missing-edit"] [data-flower-disclosure-trigger]')!.click();
  await waitFor(() => root.textContent?.includes('File names and diffs are unavailable in this saved record.') === true);
  expect(root.textContent).not.toContain('No additional details');
  expect(root.querySelector('.flower-activity-file-diff')).toBeNull();
  expect(root.querySelector('.flower-activity-inline-change-stats')?.textContent).toContain('+25');
});

it('shows batch file names and line ranges without source blocks on desktop and mobile', async () => {
  await page.viewport(1280, 900);
  const fileName = 'command_delivery_integration_test.go';
  const filePath = '/workspace/internal/ai/' + fileName;
  const openFile = vi.fn(async () => {});
  const seed = thread({ thread_id: 'file-list', title: 'Read file list', messages: [{
    id: 'files-message', turn_id: 'files-turn', role: 'assistant', status: 'complete', content: '', created_at_ms: 2,
    blocks: [activityTimeline({ thread_id: 'file-list', turn_id: 'files-turn', run_id: 'files-run', status: 'success', items: [
      activityItem({ item_id: 'files', tool_id: 'files', tool_name: 'file_read_many', renderer: 'structured', payload: {
        inputs: [{ title: 'paths', content: filePath + '\nREADME.md', format: 'text' }, { title: 'limit', content: '120', format: 'text' }],
        rows_provided: true, rows: [
          { title: fileName, meta: '120–144', content: 'package ai\n' + 'archived source line\n'.repeat(2000), format: 'code', language: 'go', truncated: true, target: { kind: 'file', label: fileName, path: filePath } },
          { title: 'README.md', meta: '1–120', content: '', format: 'text' },
          { title: 'empty.txt', content: '', format: 'text' },
          { title: 'missing.txt', content: 'File not found', format: 'text' },
        ],
      } }),
    ] })],
  }] });
  const surface = renderSurfaceWithAdapter({ ...adapter(), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1), openMessageFile: openFile });
  surface.style.height = '100dvh';
  await waitFor(() => Boolean(surface.querySelector('[data-thread-id="file-list"] button')));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="file-list"] button')!.click();
  await waitFor(() => Boolean(surface.querySelector('[data-flower-disclosure-trigger]')));
  const trigger = surface.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!;
  trigger.click();
  await waitFor(() => Boolean(surface.querySelector('[data-activity-section="results"]')));
  await waitFor(() => surface.querySelector<HTMLElement>('.flower-activity-inline-details')?.dataset.state === 'open');
  for (const width of [1280, 390, 320]) {
    await page.viewport(width, 900);
    const results = surface.querySelector<HTMLElement>('[data-activity-section="results"]')!;
    const rows = [...results.querySelectorAll<HTMLElement>('.flower-activity-structured-row')];
    expect(rows).toHaveLength(4);
    expect(rows[0].textContent).toContain(fileName);
    expect(rows[0].textContent).toContain('120–144');
    const range = rows[0].querySelector<HTMLElement>('.flower-activity-file-read-meta')!;
    expect(getComputedStyle(range).whiteSpace).toBe('nowrap');
    expect(range.getBoundingClientRect().height).toBeLessThan(24);
    expect(rows[1].textContent).toContain('1–120');
    expect(rows[2].textContent).toBe('empty.txt');
    expect(rows[3].textContent).toContain(DEFAULT_FLOWER_SURFACE_COPY.chat.toolStatuses.error);
    const heights = rows.map(row => row.getBoundingClientRect().height);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
    const metadataEdges = rows.map(row => row.querySelector('.flower-activity-file-read-meta')!.getBoundingClientRect().right);
    expect(Math.max(...metadataEdges) - Math.min(...metadataEdges)).toBeLessThan(1);
    const stem = rows[0].querySelector<HTMLElement>('.flower-activity-file-stem')!;
    expect(getComputedStyle(stem).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(stem).textOverflow).toBe('ellipsis');
    expect(rows[0].querySelector('.flower-activity-file-extension')?.textContent).toBe('.go');
    if (width < 500) expect(stem.scrollWidth).toBeGreaterThan(stem.clientWidth);
    expect(results.textContent).not.toContain('package ai');
    expect(results.textContent).not.toContain('archived source line');
    expect(results.querySelector('pre')).toBeNull();
    expect(results.querySelector('.flower-activity-detail-expand')).toBeNull();
    expect(rows[0].querySelector('.flower-activity-detail-content')).toBeNull();
    expect(surface.querySelector('[data-activity-section="inputs"]')).toBeNull();
    const details = surface.querySelector<HTMLElement>('.flower-activity-inline-details-content')!;
    const viewport = surface.querySelector<HTMLElement>('.flower-activity-inline-details')!;
    await waitFor(() => viewport.getBoundingClientRect().height >= results.getBoundingClientRect().height);
    expect(details.scrollWidth).toBeLessThanOrEqual(details.clientWidth + 1);
    expect(results.getBoundingClientRect().height).toBeLessThan(180);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await page.screenshot({ element: surface, path: `__screenshots__/flower-read-files-${width}.png` });
    const nameButton = rows[0].querySelector<HTMLButtonElement>('.flower-activity-file-name')!;
    nameButton.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => Boolean(document.querySelector('.flower-activity-file-identity')));
    const identity = document.querySelector<HTMLElement>('.flower-activity-file-identity')!;
    expect(identity.querySelector('strong')?.textContent).toBe(fileName);
    expect(identity.textContent).toContain(filePath);
    expect(identity.scrollWidth).toBeLessThanOrEqual(identity.clientWidth + 1);
    await userEvent.keyboard('{Escape}');
    expect(nameButton.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(nameButton);
    expect(rows[0].getBoundingClientRect().height).toBeCloseTo(heights[0], 2);
    await waitFor(() => !document.querySelector('.flower-activity-file-identity'));
  }
  const errorName = surface.querySelectorAll<HTMLButtonElement>('.flower-activity-file-name')[3];
  errorName.click();
  await waitFor(() => document.querySelector('.flower-activity-file-identity-error')?.textContent === 'File not found');
  errorName.click();
  await waitFor(() => !document.querySelector('.flower-activity-file-identity'));
  const action = surface.querySelector<HTMLButtonElement>('[data-activity-section="results"] .flower-activity-file-action-button');
  expect(action).not.toBeNull();
  action!.click();
  await waitFor(() => openFile.mock.calls.length === 1);
  expect(JSON.stringify(openFile.mock.calls)).toContain(filePath);
  trigger.click();
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  trigger.click();
  await waitFor(() => Boolean(surface.querySelector('[data-activity-section="results"]')));
  expect(surface.textContent).not.toContain('archived source line');
  await page.viewport(1280, 900);
});

it('keeps long filename shapes and missing ranges in uniform rows', async () => {
  const names = [
    '.environment-with-a-long-dotfile-name',
    'extensionless-filename-with-a-very-long-identifier',
    'localized-文件名称-ファイル名-اسم-الملف.ts',
    'archive.with.multiple.parts.tar.gz',
    'a.unusuallylongextensionthatmustnotdisplacetherange',
  ];
  const host = document.createElement('div');
  host.style.cssText = 'width:260px;padding:8px;background:var(--background);color:var(--foreground)';
  document.body.append(host);
  const dispose = render(() => <FlowerActivityRows copy={DEFAULT_FLOWER_SURFACE_COPY.chat} block={{ kind: 'structured_rows', section: 'results',
    rows: names.map((title, index) => ({ title, meta: index % 2 ? '' : '100000–100120', content: '', format: 'text', fileRead: true, truncated: index === names.length - 1 })),
  }} />, host);
  try {
    const rows = [...host.querySelectorAll<HTMLElement>('.flower-activity-file-row')];
    const heights = rows.map(row => row.getBoundingClientRect().height);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
    expect(host.querySelector('.flower-activity-detail-notice')?.textContent).toBe(DEFAULT_FLOWER_SURFACE_COPY.chat.toolActivity.truncated);
    for (const [index, row] of rows.entries()) {
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
      const name = row.querySelector<HTMLButtonElement>('.flower-activity-file-name')!;
      expect(name.getAttribute('aria-label')).toBe(names[index]);
      expect(getComputedStyle(row.querySelector('.flower-activity-file-name-text')!).whiteSpace).toBe('nowrap');
      name.click();
      await waitFor(() => document.querySelector('.flower-activity-file-identity strong')?.textContent === names[index]);
      name.click();
      await waitFor(() => !document.querySelector('.flower-activity-file-identity'));
    }
  } finally { dispose(); host.remove(); }
});

it('shows skill inputs and expandable instructions without a repeated result heading', async () => {
  await page.viewport(1280, 900);
  const name = 'redeven-environment';
  const reason = 'Inspect the selected environment';
  const content = '# Redeven Environment\n\n' + Array.from({ length: 12 }, (_, index) => `Environment instruction ${index + 1}.`).join('\n\n');
  const seed = thread({ thread_id: 'skill-presentation', title: 'Skill presentation', messages: [{
    id: 'skill-message', turn_id: 'skill-turn', role: 'assistant', status: 'complete', content: '', created_at_ms: 2,
    blocks: [activityTimeline({ thread_id: 'skill-presentation', turn_id: 'skill-turn', run_id: 'skill-run', status: 'success', items: [
      activityItem({ item_id: 'skill', tool_id: 'skill', tool_name: 'skill_use', renderer: 'structured', label: name, payload: {
        inputs: [{ title: 'name', content: name, format: 'text' }, { title: 'reason', content: reason, format: 'text' }],
        rows_provided: true, rows: [{ title: name, meta: reason, content, format: 'markdown' }],
      } }),
    ] })],
  }] });
  const surface = renderSurfaceWithAdapter({ ...adapter(), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1) });
  surface.style.height = '100dvh';
  await waitFor(() => Boolean(surface.querySelector('[data-thread-id="skill-presentation"] button')));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="skill-presentation"] button')!.click();
  await waitFor(() => Boolean(surface.querySelector('[data-flower-disclosure-trigger]')));
  surface.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!.click();
  await waitFor(() => Boolean(surface.querySelector('[data-activity-section="results"] h1')));
  for (const width of [1280, 390]) {
    await page.viewport(width, 900);
    const inputs = surface.querySelector<HTMLElement>('[data-activity-section="inputs"]')!;
    const results = surface.querySelector<HTMLElement>('[data-activity-section="results"]')!;
    expect(inputs.textContent).toContain(name);
    expect(inputs.textContent).toContain(reason);
    expect(results.querySelector('.flower-activity-structured-row-heading')).toBeNull();
    expect(results.querySelector('h1')?.textContent).toBe('Redeven Environment');
    expect(results.textContent).toContain('Environment instruction 12.');
    const more = results.querySelector<HTMLButtonElement>('.flower-activity-detail-expand')!;
    more.click();
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(results.querySelector('.flower-activity-detail-content')?.getAttribute('data-expanded')).toBe('true');
    const details = surface.querySelector<HTMLElement>('.flower-activity-inline-details-content')!;
    expect(details.scrollWidth).toBeLessThanOrEqual(details.clientWidth + 1);
    await page.screenshot({ element: surface, path: `__screenshots__/flower-skill-details-${width}.png` });
    more.click();
  }
  await page.viewport(1280, 900);
});

it('keeps production rows compact and reveals concise facts on desktop and mobile', async () => {
  const seed = thread({thread_id:'tool-presentation', title:'Tool presentation', messages:[{
    id:'tool-message',turn_id:'tool-turn',role:'assistant',status:'complete',content:'',created_at_ms:2,
    blocks:[activityTimeline({thread_id:'tool-presentation',turn_id:'tool-turn',run_id:'tool-run',status:'success',items:[
      activityItem({item_id:'query',tool_id:'query',tool_name:'thread_query',renderer:'structured',label:'Search conversations',started_at_unix_ms:1000,ended_at_unix_ms:3500,payload:{
        inputs:[{title:'query',content:'release',format:'text'},{title:'limit',content:'50',format:'text'}],
        rows_provided:true,rows:Array.from({length:8},(_,index)=>({title:`Release note ${index+1}`,meta:'assistant',content:'Release is ready for review.\nThe build and validation checks have passed.\nAdditional release details stay behind the preview.',format:'text'})),
      }}),
      activityItem({item_id:'edit',tool_id:'edit',tool_name:'tessiven_edit_canvas',renderer:'structured',label:'API service',started_at_unix_ms:5000,ended_at_unix_ms:6400,payload:{
        inputs:[{content:'-replicas: 1\n+replicas: 2',format:'code',language:'diff'}],
        rows_provided:true,rows:[{title:'API service',meta:'v3',content:'Updated replica count.',format:'text'}],
      }}),
    ]})],
  }]});
  const surface=renderSurfaceWithAdapter({...adapter(),listThreads:async()=>[seed],loadThread:async()=>liveBootstrap(seed,1)});
  surface.style.height = '100dvh';
  await waitFor(()=>Boolean(surface.querySelector('[data-thread-id="tool-presentation"] button')));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="tool-presentation"] button')!.click();
  await waitFor(()=>surface.querySelectorAll('[data-flower-activity-item-id] [data-flower-disclosure-trigger]').length===2);
  expect(surface.querySelector('.flower-activity-tool-identity')).toBeNull();
  expect(surface.querySelectorAll('.flower-activity-inline-duration')).toHaveLength(2);
  for (const width of [1280,390]) {
    await page.viewport(width,900);
    for (const trigger of surface.querySelectorAll<HTMLButtonElement>('[data-flower-disclosure-trigger]')) if(trigger.getAttribute('aria-expanded')!=='true') trigger.click();
    await waitFor(()=>surface.querySelectorAll('.flower-activity-inline-details-content').length===2);
    expect(surface.querySelector('.flower-activity-tool-identity')).toBeNull();
    expect(surface.textContent).toContain('Release is ready for review.');
    expect(surface.querySelectorAll('[data-flower-activity-item-id="edit"] .flower-activity-script-toggle')).toHaveLength(1);
    expect(surface.querySelectorAll('.flower-activity-section-label')).toHaveLength(0);
    const results=surface.querySelector<HTMLElement>('[data-flower-activity-item-id="query"] [data-activity-section="results"]')!;
    expect(results.querySelectorAll('.flower-activity-preview-row')).toHaveLength(3);
    expect(results.textContent).not.toContain('Release note 4');
    const preview=results.querySelector<HTMLElement>('.flower-activity-preview-text')!;
    expect(getComputedStyle(preview).webkitLineClamp).toBe('2');
    for(const panel of surface.querySelectorAll<HTMLElement>('.flower-activity-inline-details-content')) expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth+1);
    await page.screenshot({ element:surface,path:`__screenshots__/flower-tool-details-${width}.png` });
    const more=results.querySelector<HTMLButtonElement>('.flower-activity-detail-expand')!;
    more.click();
    expect(results.querySelectorAll('.flower-activity-preview-row')).toHaveLength(8);
    expect(results.getAttribute('data-expanded')).toBe('true');
    more.click();
  }
});

it('loads saved thread tool details only on expansion and keeps the preview compact', async () => {
  await page.viewport(1280, 1000);
  const calls: unknown[] = [];
  let resolveQuery!: (value: import('../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerToolPreview) => void;
  const seed = thread({ thread_id: 'saved-query', title: 'Saved query', messages: [{
    id: 'saved-message', turn_id: 'saved-turn', role: 'assistant', status: 'complete', content: '', created_at_ms: 2,
    blocks: [activityTimeline({ thread_id: 'saved-query', turn_id: 'saved-turn', run_id: 'saved-run', status: 'success', items: [
      activityItem({ item_id: 'query', tool_id: 'saved-call', tool_name: 'thread_query', renderer: 'structured', label: 'Find recent release discussions', payload: {}, started_at_unix_ms: 1000, ended_at_unix_ms: 3500 }),
      activityItem({ item_id: 'read', tool_id: 'read-call', tool_name: 'thread_read', renderer: 'structured', label: 'Read the release plan', payload: {} }),
      activityItem({ item_id: 'count', tool_id: 'count-call', tool_name: 'threads.aggregate', renderer: 'structured', label: 'threads.aggregate', payload: {} }),
    ] })],
  }] });
  const surface = renderSurfaceWithAdapter({ ...adapter(), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1),
    loadToolPreview: async (request) => {
      calls.push(request);
      if (request.tool_call_id === 'saved-call') return new Promise(resolve => { resolveQuery = resolve; });
      if (request.tool_call_id === 'read-call') return { tool_name: 'thread_read', inputs: [{ title: 'name', content: 'Release plan', format: 'text' }], rows: [{ title: 'body', content: 'The release is ready.\nValidation has passed.\nMore saved content remains available.', format: 'text' }], has_more: true };
      return { tool_name: 'threads.aggregate', inputs: [{ title: 'object', content: 'messages', format: 'text' }], rows: [], total: 0, has_more: false };
    },
  });
  surface.style.height = '100dvh';
  await waitFor(() => Boolean(surface.querySelector('[data-thread-id="saved-query"] button')));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="saved-query"] button')!.click();
  await waitFor(() => surface.querySelectorAll('[data-flower-disclosure-trigger]').length === 3);
  expect(calls).toHaveLength(0);
  const query = surface.querySelector('[data-flower-activity-item-id="query"]')!;
  const trigger = query.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!;
  trigger.click();
  await waitFor(() => Boolean(surface.querySelector('.flower-history-loading-notice')));
  expect(query.textContent).not.toContain('Loading details');
  expect(calls).toEqual([{ thread_id: 'saved-query', turn_id: 'saved-turn', run_id: 'saved-run', tool_call_id: 'saved-call' }]);
  resolveQuery({ tool_name: 'thread_query', inputs: [{ title: 'query', content: 'release', format: 'text' }, { title: 'object', content: 'messages', format: 'text' }], total: 18, has_more: true,
    rows: Array.from({ length: 8 }, (_, index) => ({ title: `Release ${index + 1}`, content: 'Ready for review.\nValidation has passed.\nThe full saved snippet remains behind the preview.', format: 'text' as const })),
  });
  await waitFor(() => query.textContent!.includes('Matches: 18'));
  await waitFor(() => !surface.querySelector('.flower-history-loading-notice'));
  expect(query.textContent).toContain('Thread Query: Find recent release discussions');
  expect(query.querySelector('dt')?.textContent).toBe('Search terms');
  expect(query.querySelector('dd')?.textContent).toBe('release');
  expect(query.textContent).toContain('TypeMessages');
  expect(query.querySelectorAll('[data-activity-section="results"] .flower-activity-preview-row')).toHaveLength(3);
  expect(query.textContent).not.toContain('Release 4');
  query.querySelector<HTMLButtonElement>('[data-activity-section="results"] .flower-activity-detail-expand')!.click();
  expect(query.textContent).toContain('Release 8');
  trigger.click();
  await waitFor(() => query.getAttribute('data-state') === 'closed');
  trigger.click();
  await waitFor(() => query.textContent!.includes('Release 1'));
  expect(calls).toHaveLength(1);
  surface.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="read"] [data-flower-disclosure-trigger]')!.click();
  surface.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="count"] [data-flower-disclosure-trigger]')!.click();
  await waitFor(() => surface.textContent!.includes('The release is ready.') && surface.textContent!.includes('Matches: 0'));
  expect(surface.textContent).not.toContain('This tool did not provide');
  expect(surface.textContent).toContain('Thread Read: Read the release plan');
  expect(query.querySelector('.flower-activity-inline-duration')?.textContent).toBe('3s');
  for (const width of [1280, 390]) {
    await page.viewport(width, 1000);
    await page.screenshot({ element: surface, path: `__screenshots__/flower-thread-preview-${width}.png` });
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
  }
});

it('shows the saved command and filename in a localized content read', async () => {
  await page.viewport(1280, 800);
  const i18n = createTestI18nHelpers('zh-CN');
  const copy = createLocalizedFlowerSurfaceCopy({
    locale: 'zh-CN', t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params),
  });
  const seed = thread({ thread_id: 'saved-output', title: '核对用量字段', messages: [{
    id: 'message', turn_id: 'turn', role: 'assistant', status: 'complete', content: '', created_at_ms: 2,
    blocks: [activityTimeline({ thread_id: 'saved-output', turn_id: 'turn', run_id: 'run', items: [
      activityItem({ item_id: 'saved', tool_id: 'read', tool_name: 'content_read', renderer: 'structured',
        label: '核对 agent_contracts.go 中的用量字段', payload: { operation: 'read_command_output', rows_provided: true } }),
    ] })],
  }] });
  const command = "sed -n '40,48p' internal/ai/agent_contracts.go";
  const text = '  Available bool\n  InputTokens int64\n  OutputTokens int64\n  ReasoningTokens int64';
  const loadToolPreview = vi.fn(async () => ({ tool_name: 'content_read', has_more: false,
    inputs: [{ title: 'source_command', content: command, format: 'text' as const }], rows: [{ content: text, format: 'text' as const }] }));
  const surface = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [seed],
    loadThread: async () => liveBootstrap(seed, 1), loadToolPreview }, { copy });
  surface.style.height = '100dvh';
  await waitFor(() => Boolean(surface.querySelector('[data-thread-id="saved-output"] button')));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="saved-output"] button')!.click();
  await waitFor(() => Boolean(surface.querySelector('[data-flower-disclosure-trigger]')));
  const row = surface.querySelector<HTMLElement>('[data-flower-activity-item-id="saved"]')!;
  expect(row.textContent).toContain('查看命令输出 · 核对 agent_contracts.go 中的用量字段');
  expect(loadToolPreview).not.toHaveBeenCalled();
  row.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!.click();
  await expect.poll(() => row.dataset.state, { timeout: 3000 }).toBe('open');
  await expect.poll(() => row.querySelector('dd')?.textContent).toContain(command);
  expect(row.querySelector('dt')?.textContent).toBe('原命令');
  expect(row.textContent).not.toMatch(/Content Read|content_read|body|source_command/);
  const results = row.querySelector<HTMLElement>('[data-activity-section="results"]')!;
  results.querySelector<HTMLButtonElement>('button')!.click();
  expect(results.querySelector('.flower-activity-preview-text')?.textContent).toBe(text);
  const title = row.querySelector<HTMLElement>('.flower-activity-inline-title-target')!;
  const details = row.querySelector<HTMLElement>('.flower-activity-inline-details')!;
  const checkSingleLine = () => {
    expect(getComputedStyle(title).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(title).textOverflow).toBe('ellipsis');
    expect(getComputedStyle(title).overflowX).toBe('hidden');
    expect(title.clientHeight).toBeLessThanOrEqual(Math.ceil(parseFloat(getComputedStyle(title).lineHeight)));
    expect(getComputedStyle(row.querySelector('.flower-activity-inline-copy')!).flexDirection).toBe('row');
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
  };
  for (const width of [1280, 390, 320]) {
    await page.viewport(width, 800);
    await waitFor(() => details.clientHeight >= details.scrollHeight - 1);
    checkSingleLine();
    if (width <= 390) expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
    const source = row.querySelector<HTMLElement>('dd .flower-activity-preview-text')!;
    expect(source.scrollHeight).toBeLessThanOrEqual(source.clientHeight + 1);
    await page.screenshot({ element: surface, path: `__screenshots__/flower-content-read-${width}.png` });
  }
  row.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!.click();
  await waitFor(() => row.dataset.state === 'closed');
  checkSingleLine();
  expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
});

it('lets the user retry a failed saved preview without replacing canonical tool status', async () => {
  await page.viewport(1280, 1000);
  let attempts = 0;
  const seed = thread({ thread_id: 'preview-retry', messages: [{ id: 'm', role: 'assistant', status: 'complete', content: '', created_at_ms: 2,
    blocks: [activityTimeline({ thread_id: 'preview-retry', turn_id: 'turn', run_id: 'run', items: [activityItem({ item_id: 'query', tool_id: 'call', tool_name: 'thread_query', renderer: 'structured', payload: {}, status: 'success' })] })],
  }] });
  const surface = renderSurfaceWithAdapter({ ...adapter(), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed, 1), loadToolPreview: async () => {
    if (++attempts === 1) throw new Error('unavailable');
    return { tool_name: 'thread_query', inputs: [], rows: [], total: 0, has_more: false };
  } });
  await waitFor(() => Boolean(surface.querySelector('[data-thread-id="preview-retry"] button')));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="preview-retry"] button')!.click();
  await waitFor(() => Boolean(surface.querySelector('[data-flower-disclosure-trigger]')));
  surface.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!.click();
  await waitFor(() => surface.textContent!.includes('Could not load details.'));
  const row = surface.querySelector('[data-flower-activity-item-id="query"]')!;
  expect(row.getAttribute('data-flower-activity-status')).toBe('success');
  row.querySelector<HTMLButtonElement>('.flower-thread-tool-preview .flower-activity-detail-expand')!.click();
  await waitFor(() => row.textContent!.includes('Matches: 0'));
  expect(attempts).toBe(2);
});
