import { describe, expect, it } from 'vitest';

import { createDesktopI18n, REDEVEN_SUPPORTED_LOCALES } from '../../shared/i18n';
import { createDesktopFlowerSurfaceCopy } from './desktopFlowerSurfaceCopy';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../internal/flower_ui/src/copy';
import { presentFlowerActivityItem } from '../../../../internal/flower_ui/src/flowerActivityPresentation';

describe('createDesktopFlowerSurfaceCopy', () => {
  it.each([
    ['en-US', '1 failed', '2 failed'], ['zh-CN', '1 次失败', '2 次失败'], ['zh-TW', '1 次失敗', '2 次失敗'],
    ['de-DE', '1 fehlgeschlagen', '2 fehlgeschlagen'], ['ja-JP', '1 件失敗', '2 件失敗'], ['ko-KR', '1건 실패', '2건 실패'],
    ['fr-FR', '1 échec', '2 échecs'], ['es-ES', '1 fallo', '2 fallos'], ['pt-BR', '1 falha', '2 falhas'], ['ru-RU', '1 сбой', '2 сбоя'],
  ] as const)('provides concise Flower failure counts in %s', (locale, one, two) => {
    const copy = createDesktopFlowerSurfaceCopy(createDesktopI18n(locale)).chat.turnProcess;
    expect(copy.failedCalls(1)).toBe(one);
    expect(copy.failedCalls(2)).toBe(two);
  });
  it.each(REDEVEN_SUPPORTED_LOCALES)('resolves every immediate surface message in %s', locale => {
    const i18n = createDesktopI18n(locale);
    const copy = createDesktopFlowerSurfaceCopy({ ...i18n, t: (key, params) => {
      const message = i18n.t(key, params);
      expect(message, `${locale}: ${key}`).not.toBe(key);
      return message;
    } });
    for (const message of [copy.chat.fileReadEmpty, copy.chat.fileReadEmptyTotal(10), copy.chat.fileReadRange(2, 5), copy.chat.fileReadRangeTotal(2, 5, 10)]) {
      expect(message).not.toMatch(/\{(?:start|end|total)\}/u);
      expect(message).not.toContain('flowerSurface.');
    }
    expect(copy.filesystemPicker.selectedCount(3)).not.toContain('{count}');
    const presentation = presentFlowerActivityItem({ item_id: 'search', tool_name: 'web_search', renderer: 'web_search', kind: 'hosted_tool',
      status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
      payload: { operation: 'search', query: 'Runtime' },
    }, { webSearch: copy.chat.webSearch });
    expect(presentation.label).toBe(copy.chat.webSearch.search + ' Runtime');
  });
  it.each(REDEVEN_SUPPORTED_LOCALES)('keeps file and image diagnostics localized in %s', locale => {
    const tools = createDesktopFlowerSurfaceCopy(createDesktopI18n(locale)).chat.toolActivity;
    for (const [tool_name, code, message, expected] of [
      ['image_read', 'invalid_image_source', 'Invalid source', tools.imageSourceInvalid],
      ['image_read', 'invalid_image_crop', 'Out of bounds', tools.imageCropInvalid],
      ['file_present', 'scratch_not_deliverable', 'Temporary file', tools.filePresentScratch],
      ['file_present', 'state_not_deliverable', 'Internal file', tools.filePresentState],
      ['file_present', 'automation_output_required', 'Run output required', tools.filePresentOutputs],
      ['image_read', 'UNKNOWN', 'crop requires locator mode', tools.imageCropHistorical],
      ['file_present', 'UNKNOWN', "final files must be outside application state or in this automation run's outputs directory", tools.filePresentHistorical],
    ]) {
      const presentation = presentFlowerActivityItem({ item_id: 'issue', tool_name, renderer: 'structured', kind: 'tool',
        status: 'error', severity: 'warning', needs_attention: false, requires_approval: false,
        payload: { rows_provided: true, error: { code, message } },
      }, { tools });
      expect(expected).toBeTruthy();
      expect(presentation.detailBlocks).toEqual([{ kind: 'error', error: { message: expected, diagnostic: { code, message } } }]);
    }
  });

  it('keeps the localized English starter tasks aligned with the shared surface defaults', () => {
    expect(createDesktopFlowerSurfaceCopy(createDesktopI18n('en-US')).emptyState)
      .toEqual(DEFAULT_FLOWER_SURFACE_COPY.emptyState);
  });

  it('formats Subagent operation titles from the active locale', () => {
    const en = createDesktopFlowerSurfaceCopy(createDesktopI18n('en-US')).subagents!.activity.titles;
    const zhCN = createDesktopFlowerSurfaceCopy(createDesktopI18n('zh-CN')).subagents!.activity.titles;

    expect(en.starting).toBe('Creating subagent');
    expect(en.started).toBe('Created subagent');
    expect(en.createFailed).toBe('Failed to create subagent');
    expect(en.waiting('3')).toBe('Waiting for 3 subagents');
    expect(en.completed('3')).toBe('3 subagents completed');
    expect(en.waitTimedOut('1', '3')).toBe('Wait timed out · 1/3 completed');
    expect(zhCN.starting).toBe('正在创建 Subagent');
    expect(zhCN.started).toBe('已创建 Subagent');
    expect(zhCN.createFailed).toBe('创建 Subagent 失败');
    expect(zhCN.waiting('3')).toBe('正在等待 3 个 Subagent');
    expect(zhCN.completed('3')).toBe('3 个 Subagent 已完成');
    expect(zhCN.waitTimedOut('1', '3')).toBe('等待超时 · 已完成 1/3');
  });
});
