import '../index.css';
import './flower-feature.css';
import { page } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import type { FlowerRuntimeCurrentView, FlowerSurfaceAdapter } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createI18nHelpers } from './i18n/createI18n';
import { loadEnvAppDictionary, type EnvAppTranslationKey } from './i18n/locales';
import { adapter, disposeRenderedSurface, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const diagnosis = { code: 'UNKNOWN', message: 'line 1 exceeds the 8000-byte page limit; use a specialized reader for this line' };

async function mountRead(load: () => Promise<typeof diagnosis>) {
  const helpers = createI18nHelpers('zh-CN', await loadEnvAppDictionary('zh-CN'));
  const copy = createLocalizedFlowerSurfaceCopy({ locale: 'zh-CN', t: (key, params) => helpers.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => helpers.tn(key as EnvAppTranslationKey, count, params) });
  const seed = thread({ thread_id: 'file-detail', messages: [] });
  const current: FlowerRuntimeCurrentView = { thread_id: seed.thread_id, activity: 'idle', view_version: 1, items: [{
    id: 'tool:turn:read', turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'tool',
    activity: { item_id: 'read', tool_id: 'read', tool_name: 'file_read', kind: 'tool', status: 'error', severity: 'warning' },
    activity_summary: { version: 'canonical:test', renderer: 'file', label: 'demo.md', has_error: true,
      values: { '/payload/operation': 'read', '/payload/status': 'error' }, fields: [
        { path: '/payload/error', kind: 'object', count: 2 }, { path: '/payload/operation', kind: 'string', bytes: 4 },
        { path: '/payload/status', kind: 'string', bytes: 5 },
      ] },
  }] };
  const loadActivityValue = vi.fn<NonNullable<FlowerSurfaceAdapter['loadActivityValue']>>(async (threadID, input) => {
    expect(input.fields).toEqual(['error', 'operation', 'status']);
    return { thread_id: threadID, item_id: input.item_id, turn_id: 'turn', run_id: 'run', path: '/payload',
      value: { operation: 'read', status: 'error', error: await load() } };
  });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], loadActivityValue,
    loadHistory: async () => ({ current, thread: applyFlowerRuntimeCurrentView(seed, current) }),
  }, { copy, focusThreadRequest: { request_id: 'inspect', thread_id: seed.thread_id } });
  surface.style.cssText = 'height:760px;width:100%;position:relative';
  const selector = '[data-flower-activity-item-id="read"]';
  await waitFor(() => Boolean(surface.querySelector(selector + ' [data-flower-disclosure-trigger]')));
  const row = surface.querySelector<HTMLElement>(selector)!;
  return { surface, row, toggle: row.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!, loadActivityValue };
}

it.each([['light', 1024], ['dark', 1024], ['light', 360], ['dark', 360]] as const)('shows one historical cause in %s at %ipx', async (theme, width) => {
  await page.viewport(width, 850);
  document.documentElement.classList.add(theme);
  let release!: (value: typeof diagnosis) => void;
  const gate = new Promise<typeof diagnosis>(resolve => { release = resolve; });
  const { surface, row, toggle, loadActivityValue } = await mountRead(() => gate);
  try {
    const height = row.getBoundingClientRect().height;
    expect(loadActivityValue).not.toHaveBeenCalled();
    toggle.click();
    await waitFor(() => loadActivityValue.mock.calls.length === 1);
    expect(row.querySelector('.flower-activity-file-read, .flower-activity-empty-detail')).toBeNull();
    release(diagnosis);
    await waitFor(() => Boolean(row.querySelector('.flower-activity-error-message')));
    const message = row.querySelector<HTMLElement>('.flower-activity-error-message')!;
    expect(message.textContent).toBe('第 1 行超过 8,000 字节，未能按文本读取。');
    expect(row.querySelector('pre, .flower-activity-detail-recovery, .flower-activity-error-chip')).toBeNull();
    expect(getComputedStyle(message.parentElement!).borderLeftWidth).toBe('0px');
    expect(message.scrollWidth).toBeLessThanOrEqual(message.clientWidth + 1);
    await waitFor(() => row.dataset.state === 'open' && message.getBoundingClientRect().bottom <= row.getBoundingClientRect().bottom + 1);
    await page.screenshot({ element: surface, path: `__screenshots__/file-read-${theme}-${width}.png` });
    toggle.click();
    await waitFor(() => Math.abs(row.getBoundingClientRect().height - height) < 1);
    expect(row.dataset.flowerActivityStatus).toBe('error');
  } finally { disposeRenderedSurface(surface); document.documentElement.classList.remove(theme); }
});

it.each([503, 403])('offers a detail reload only for a transient read failure (%i)', async status => {
  await page.viewport(1024, 850);
  const load = vi.fn().mockRejectedValueOnce(Object.assign(new Error('private detail'), { status })).mockResolvedValue(diagnosis);
  const { surface, row, toggle } = await mountRead(load);
  try {
    toggle.click();
    await waitFor(() => Boolean(row.querySelector('.flower-activity-detail-recovery')));
    expect(row.textContent).not.toContain('private detail');
    expect(row.querySelector('.flower-activity-file-read, .flower-activity-empty-detail')).toBeNull();
    const action = row.querySelector<HTMLButtonElement>('.flower-activity-detail-recovery button');
    if (status === 503) {
      expect(action?.textContent).toBe('重新加载详情');
      action!.click();
      await waitFor(() => Boolean(row.querySelector('.flower-activity-error-message')));
      expect(load).toHaveBeenCalledTimes(2);
    } else {
      expect(action).toBeNull();
      expect(load).toHaveBeenCalledTimes(1);
    }
    expect(row.dataset.flowerActivityStatus).toBe('error');
  } finally { disposeRenderedSurface(surface); }
});
