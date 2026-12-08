import '../index.css';
import './flower-feature.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { FlowerRetainedOutput } from '../../../../flower_ui/src/FlowerRetainedOutput';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import type { FlowerToolPreview, FlowerToolPreviewRequest } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { waitFor } from './FlowerSurface.navigation.testHarness';

const request: FlowerToolPreviewRequest = { thread_id: 'thread', turn_id: 'turn', run_id: 'run', tool_call_id: 'call' };
const copy = DEFAULT_FLOWER_SURFACE_COPY.chat;
const response = (offset: number, text: string, more = false): FlowerToolPreview => ({
  tool_name: 'web_fetch', inputs: [], rows: [], has_more: more,
  output: { text, offset, next_offset: offset + 8000, has_more: more, retained_bytes: 16000, observed_bytes: 16000, sha256: 'hash', sealed: true, complete: true },
});
const click = (host: HTMLElement, label: string) => {
  const button = [...host.querySelectorAll('button')].find(item => item.textContent === label);
  if (!button) throw new Error(`Missing button ${label}`);
  button.click();
};

it('loads only explicitly and pages contiguously with stable collapse state', async () => {
  await page.viewport(390, 700);
  const host = document.createElement('div'); host.style.cssText = 'width:340px;padding:12px'; document.body.append(host);
  const [active, setActive] = createSignal(true);
  const calls: FlowerToolPreviewRequest[] = [];
  const load = async (input: FlowerToolPreviewRequest) => { if (input.describe_output) return { tool_name: 'web_fetch', inputs: [], rows: [], has_more: false, can_read_output: true }; calls.push(input); return response(input.offset ?? 0, input.offset ? 'SECOND-PAGE' : 'FIRST-PAGE', !input.offset); };
  const dispose = render(() => <FlowerRetainedOutput request={request} active={active()} load={load} copy={copy} />, host);
  try {
    await waitFor(() => host.textContent?.includes(copy.toolActivity.savedOutput) === true);
    expect(calls).toHaveLength(0);
    click(host, copy.toolActivity.savedOutput);
    await waitFor(() => host.textContent?.includes('FIRST-PAGE') === true);
    setActive(false); setActive(true);
    expect(calls).toHaveLength(1);
    click(host, copy.toolActivity.outputNext);
    await waitFor(() => host.textContent?.includes('SECOND-PAGE') === true);
    expect(host.textContent).not.toContain('FIRST-PAGE');
    click(host, copy.toolActivity.outputPrevious);
    await waitFor(() => host.textContent?.includes('FIRST-PAGE') === true);
    expect(calls.map(call => call.offset)).toEqual([0, 8000, 0]);
    expect(calls.every(call => call.thread_id === 'thread' && call.tool_call_id === 'call' && call.retained_output)).toBe(true);
    expect(host.querySelectorAll('pre')).toHaveLength(1);
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
    expect(host.querySelector('nav')?.getAttribute('aria-label')).toBe(copy.terminalOutputLabel);
  } finally { dispose(); host.remove(); }
});

it('rejects stale invocation results and retries an exact failed page without old content', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const [current, setCurrent] = createSignal(request);
  const pending: { input: FlowerToolPreviewRequest; resolve: (value: FlowerToolPreview) => void; reject: (error: Error) => void }[] = [];
  const load = (input: FlowerToolPreviewRequest) => input.describe_output ? Promise.resolve({tool_name: 'web_fetch', inputs: [], rows: [], has_more: false, can_read_output: true}) : new Promise<FlowerToolPreview>((resolve, reject) => pending.push({ input, resolve, reject }));
  const dispose = render(() => <FlowerRetainedOutput request={current()} active copy={copy} load={load} />, host);
  try {
    await waitFor(() => host.textContent?.includes(copy.toolActivity.savedOutput) === true);
    click(host, copy.toolActivity.savedOutput);
    await waitFor(() => pending.length === 1);
    setCurrent({ ...request, tool_call_id: 'replacement' });
    await waitFor(() => host.textContent?.includes(copy.toolActivity.savedOutput) === true);
    pending[0].resolve(response(0, 'STALE-SECRET'));
    await Promise.resolve();
    expect(host.textContent).not.toContain('STALE-SECRET');
    click(host, copy.toolActivity.savedOutput);
    await waitFor(() => pending.length === 2);
    pending[1].resolve(response(0, 'CURRENT', true));
    await waitFor(() => host.textContent?.includes('CURRENT') === true);
    click(host, copy.toolActivity.outputNext);
    await waitFor(() => pending.length === 3);
    pending[2].reject(Object.assign(new Error(), { status: 503 }));
    await waitFor(() => host.textContent?.includes(copy.toolActivity.outputLoadFailed) === true);
    expect(host.textContent).toContain('CURRENT');
    click(host, copy.toolActivity.outputReload);
    await waitFor(() => pending.length === 4);
    expect(pending[3].input).toEqual(pending[2].input);
    pending[3].resolve(response(8000, 'RETRIED'));
    await waitFor(() => host.textContent?.includes('RETRIED') === true);
    click(host, copy.toolActivity.outputPrevious);
    pending[4].reject(Object.assign(new Error(), { status: 403 }));
    await waitFor(() => host.textContent?.includes(copy.toolActivity.outputUnavailable) === true);
    expect(host.textContent).not.toContain('RETRIED');
    expect(host.querySelector('button')).toBeNull();
  } finally { dispose(); host.remove(); }
});

it('presents saved edit output with readable patch lines across page boundaries', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const parts = ['{"content_ref":"internal-reference","data":{"files":[{"path":"/workspace/private/App.tsx"}],"mutations":[{"display_name":"App.tsx","unified_diff":"@@ -12 +12 @@\\n-old\\n+\\u0', '03cApp /\\u003e\\n"}]},"details":"Edited App.tsx"}'];
  const load = async (input: FlowerToolPreviewRequest) => input.describe_output
    ? { tool_name: 'file_apply_patch', can_read_output: true, inputs: [], rows: [], has_more: false }
    : { ...response(input.offset ?? 0, parts[input.offset ? 1 : 0], !input.offset), tool_name: 'file_apply_patch' };
  const dispose = render(() => <FlowerRetainedOutput request={request} active copy={copy} load={load} />, host);
  try {
    await waitFor(() => !!host.querySelector('button'));
    click(host, copy.toolActivity.savedOutput);
    await expect.poll(() => host.querySelector('.flower-activity-file-diff-line-del code')?.textContent).toBe('-old');
    expect(host.querySelector('.flower-activity-file-path')?.textContent).toBe('App.tsx');
    expect(host.querySelector('.flower-activity-file-diff-line-del .flower-activity-file-diff-line-number')?.textContent).toBe('12');
    expect(host.textContent).not.toMatch(/content_ref|internal-reference|workspace\/private|unified_diff/);
    click(host, copy.toolActivity.outputNext);
    await expect.poll(() => host.querySelector('.flower-activity-file-diff-line-add code')?.textContent).toBe('+<App />');
    expect(host.querySelector('.flower-activity-file-diff-line-number-new')?.textContent).toBe('12');
    expect(host.textContent).not.toContain('-old');
    click(host, copy.toolActivity.outputPrevious);
    await expect.poll(() => host.querySelector('.flower-activity-file-diff-line-del code')?.textContent).toBe('-old');
  } finally { dispose(); host.remove(); }
});

it.each(['file_write', 'file_apply_patch'])('shows saved file writes and patches by file for %s', async tool => {
  const host = document.createElement('div'); document.body.append(host);
  const first = { display_name: 'one.txt', unified_diff: '@@ -40,2 +40,2 @@\n unchanged\n-old\n+"new"', truncated: true };
  const second = { display_name: 'two.txt', unified_diff: '@@ -0,0 +1 @@\n+你好' };
  const files = tool === 'file_write' ? [first] : [first, second];
  const data = tool === 'file_write' ? first : { files: [{ unified_diff: '+unrelated' }], mutations: files };
  const load = async (input: FlowerToolPreviewRequest) => input.describe_output
    ? { tool_name: tool, can_read_output: true, inputs: [], rows: [], has_more: false }
    : { ...response(0, JSON.stringify({ data })), tool_name: tool };
  const dispose = render(() => <FlowerRetainedOutput request={request} active copy={copy} load={load} />, host);
  try {
    await waitFor(() => !!host.querySelector('button'));
    click(host, copy.toolActivity.savedOutput);
    await expect.poll(() => host.querySelectorAll('.flower-activity-file-diff-file').length).toBe(files.length);
    expect([...host.querySelectorAll('.flower-activity-file-path')].map(node => node.textContent)).toEqual(files.map(file => file.display_name));
    expect(host.querySelector('.flower-activity-file-diff-line-context code')?.textContent).toBe(' unchanged');
    expect(host.querySelector('.flower-activity-file-diff-line-add code')?.textContent).toBe('+"new"');
    expect(host.querySelector('.flower-activity-file-diff-line-del .flower-activity-file-diff-line-number')?.textContent).toBe('41');
    expect(host.querySelector('.flower-activity-file-truncated')?.textContent).toBe(copy.toolActivityDiffTruncated);
    expect(host.textContent).not.toContain('unrelated');
    click(host, copy.toolActivity.outputCollapse);
    expect(host.querySelector('.flower-activity-file-diff-grid')).toBeNull();
  } finally { dispose(); host.remove(); }
});

it('explains a missing saved diff without exposing the result envelope', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const load = async (input: FlowerToolPreviewRequest) => input.describe_output
    ? { tool_name: 'file_apply_patch', can_read_output: true, inputs: [], rows: [], has_more: false }
    : { ...response(0, '{"data":{"files_changed":1},"content_ref":"internal-reference"}'), tool_name: 'file_apply_patch' };
  const dispose = render(() => <FlowerRetainedOutput request={request} active copy={copy} load={load} />, host);
  try {
    await waitFor(() => !!host.querySelector('button'));
    click(host, copy.toolActivity.savedOutput);
    await expect.poll(() => host.querySelector('.flower-activity-file-diff-empty')?.textContent).toBe(copy.toolActivityNoTextualDiff);
    expect(host.textContent).not.toMatch(/content_ref|internal-reference|files_changed/);
  } finally { dispose(); host.remove(); }
});

it('keeps a long added line readable on a saved edit output page containing only its middle', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const parts = ['{"data":{"display_name":"large.ts","unified_diff":"@@ -0,0 +90,2 @@\\n+start ', 'middle ', 'end\\n+next"}}'];
  const load = async (input: FlowerToolPreviewRequest) => {
    if (input.describe_output) return { tool_name: 'file_write', can_read_output: true, inputs: [], rows: [], has_more: false };
    const offset = input.offset ?? 0;
    return { ...response(offset, parts[offset / 8000], offset < 16000), tool_name: 'file_write' };
  };
  const dispose = render(() => <FlowerRetainedOutput request={request} active copy={copy} load={load} />, host);
  try {
    await waitFor(() => !!host.querySelector('button'));
    click(host, copy.toolActivity.savedOutput);
    await waitFor(() => !!host.querySelector('nav'));
    click(host, copy.toolActivity.outputNext);
    await expect.poll(() => host.querySelector('.flower-activity-file-diff-line-add code')?.textContent).toBe('+start middle ');
    click(host, copy.toolActivity.outputNext);
    await expect.poll(() => [...host.querySelectorAll('.flower-activity-file-diff-line-add code')].map(line => line.textContent))
      .toEqual(['+start middle end', '+next']);
    expect([...host.querySelectorAll('.flower-activity-file-diff-line-number-new')].map(number => number.textContent)).toEqual(['90', '91']);
  } finally { dispose(); host.remove(); }
});
