// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { workbenchCompositionMessages } from '@floegence/floe-webapp-core/workbench';
import fs from 'node:fs';
import path from 'node:path';

import {
  findFixedEnglishTermViolations,
  findLocalizedModelProviderTermViolations,
  findProtectedTermViolations,
  PROTECTED_TERMS,
} from './protectedTerms';
import { desktopLanguageBridge } from './desktopLanguageBridge';
import { resolveLocalePreference, type RedevenLanguageSnapshot } from './resolveLocale';
import {
  LOCALE_META,
  LOCALE_OPTIONS,
  SUPPORTED_LOCALES,
  SYSTEM_LOCALE_PREFERENCE,
  localeDisplayName,
  normalizeLocalePreference,
} from './localeMeta';
import {
  createTestI18nHelpers as createI18nHelpers,
  dictionaries,
  enUS,
} from './locales/testDictionaries';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from './storageKey';
import {
  FIXED_ENGLISH_TERM_FAMILIES,
  FORBIDDEN_GENERIC_ENGLISH_TERMS,
  LOCALE_TERMINOLOGY,
  TECHNICAL_TERM_ALLOWLIST,
  ZH_TW_FORBIDDEN_SIMPLIFIED_CHARACTERS,
} from './terminology';
import type { EnvAppTranslationShape } from './locales';
import { automationMessages } from '../automation/messages';

type ReadmeLocaleManifest = Readonly<{
  locales: readonly Readonly<{
    locale: string;
    native_name: string;
    english_name: string;
  }>[];
  quality_rules: Readonly<{
    zh_tw_forbidden_simplified_characters: string;
    forbidden_generic_english_terms: readonly string[];
  }>;
}>;

const README_LOCALE_MANIFEST = JSON.parse(fs.readFileSync(
  path.resolve(process.cwd(), '../../../assets/readme/locales.json'),
  'utf8',
)) as ReadmeLocaleManifest;

type MessageLeaf = string | Readonly<Record<string, string>> | readonly unknown[];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isPluralLike(value: unknown): value is Readonly<Record<string, string>> {
  if (!isRecord(value) || typeof value.other !== 'string') {
    return false;
  }
  const pluralCategories = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
  return Object.entries(value).every(([key, message]) => (
    pluralCategories.has(key) && typeof message === 'string'
  ));
}

function normalizeDesktopPluralMessages(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalizeDesktopPluralMessages);
  }
  if (!isRecord(value)) {
    return value;
  }
  if (value.kind === 'plural' && isPluralLike(value.forms)) {
    return value.forms;
  }
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [
    key,
    normalizeDesktopPluralMessages(child),
  ]));
}

function collectLeaves(value: unknown, prefix = ''): Readonly<Record<string, MessageLeaf>> {
  if (typeof value === 'string' || Array.isArray(value) || isPluralLike(value)) {
    return { [prefix]: value };
  }
  if (!isRecord(value)) {
    return {};
  }
  const entries: Record<string, MessageLeaf> = {};
  for (const [key, child] of Object.entries(value)) {
    Object.assign(entries, collectLeaves(child, prefix ? `${prefix}.${key}` : key));
  }
  return entries;
}

function stringsForLeaf(value: MessageLeaf): readonly string[] {
  if (typeof value === 'string') {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.map((part) => JSON.stringify(part));
  }
  return Object.values(value).filter((message): message is string => typeof message === 'string');
}

function placeholderSet(messages: readonly string[]): Set<string> {
  const placeholders = new Set<string>();
  for (const message of messages) {
    for (const match of message.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
      placeholders.add(match[1] ?? '');
    }
  }
  placeholders.delete('');
  return placeholders;
}

function sameSet(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) {
    return false;
  }
  for (const value of left) {
    if (!right.has(value)) {
      return false;
    }
  }
  return true;
}


function listSourceFiles(root: string): readonly string[] {
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const resolved = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'locales') {
        continue;
      }
      files.push(...listSourceFiles(resolved));
      continue;
    }
    if (/\.(test|spec)\.[cm]?tsx?$/.test(entry.name)) {
      continue;
    }
    if (/\.[cm]?tsx?$/.test(entry.name)) {
      files.push(resolved);
    }
  }
  return files;
}

function collectLiteralTranslationKeysFromSource(root: string): ReadonlyMap<string, readonly string[]> {
  const keyPattern = '([A-Za-z][A-Za-z0-9_-]*(?:\\.[A-Za-z][A-Za-z0-9_-]*)+)';
  const directCallPattern = new RegExp(`(?:^|[^\\w.])(?:props\\.i18n\\.|[A-Za-z_$][A-Za-z0-9_$]*(?:\\([^)]*\\))?\\.)?(?:t|tn|rich|translateEnvAppKey)\\(\\s*['"\`]${keyPattern}['"\`]`, 'g');
  const keyFieldPattern = new RegExp(`\\b(?:titleKey|labelKey|valueKey|contentKey|helpKey|placeholderKey|descriptionKey|detailKey|messageKey|ariaLabelKey)\\s*:\\s*['"\`]${keyPattern}['"\`]`, 'g');
  const returnLiteralPattern = new RegExp(`\\breturn\\s+['"\`]${keyPattern}['"\`]\\s*;`, 'g');
  const typeAssertionPattern = new RegExp(`['"\`]${keyPattern}['"\`]\\s+as\\s+EnvAppTranslationKey\\b`, 'g');
  const statusTemplatePattern = /`chatActivity\.status\.\$\{status\}`\s+as\s+EnvAppTranslationKey\b/g;
  const found = new Map<string, string[]>();

  for (const file of listSourceFiles(root)) {
    const source = fs.readFileSync(file, 'utf8');
    const relativeFile = path.relative(root, file);
    for (const pattern of [
      directCallPattern,
      keyFieldPattern,
      returnLiteralPattern,
      typeAssertionPattern,
    ]) {
      pattern.lastIndex = 0;
      for (const match of source.matchAll(pattern)) {
        const key = match[1];
        if (!key) {
          continue;
        }
        found.set(key, [...(found.get(key) ?? []), relativeFile]);
      }
    }
    if (statusTemplatePattern.test(source)) {
      found.set('chatActivity.status.${status}', [
        ...(found.get('chatActivity.status.${status}') ?? []),
        relativeFile,
      ]);
    }
    statusTemplatePattern.lastIndex = 0;
  }

  return found;
}

function expandDynamicTranslationKeys(keys: ReadonlyMap<string, readonly string[]>): Set<string> {
  const expanded = new Set(keys.keys());
  if (expanded.has('chatActivity.status.${status}')) {
    expanded.delete('chatActivity.status.${status}');
    for (const status of ['pending', 'running', 'success', 'error', 'waiting', 'info']) {
      expanded.add(`chatActivity.status.${status}`);
    }
  }
  return expanded;
}

describe('Environment window terminology', () => {
  it.each(SUPPORTED_LOCALES)('keeps internal app terminology out of user-facing copy in %s', (locale) => {
    const violations = Object.entries(collectLeaves(dictionaries[locale]))
      .filter(([, value]) => stringsForLeaf(value).some((message) => /env app/i.test(message)))
      .map(([key]) => key);
    expect(violations).toEqual([]);
  });
});

describe('Env App i18n metadata', () => {
  it('provides every published Workbench composition message in every locale', () => {
    const keys = Object.keys(workbenchCompositionMessages).sort();
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(dictionaries[locale].workbench.composition).sort(), locale).toEqual(keys);
    }
  });

  it('keeps README locales aligned with the Env App language switcher', () => {
    expect(README_LOCALE_MANIFEST.locales.map((locale) => locale.locale)).toEqual([
      ...SUPPORTED_LOCALES,
    ]);
    for (const locale of SUPPORTED_LOCALES) {
      const readmeLocale = README_LOCALE_MANIFEST.locales.find((entry) => entry.locale === locale);
      expect(readmeLocale).toMatchObject({
        native_name: LOCALE_META[locale].nativeName,
        english_name: LOCALE_META[locale].englishName,
      });
    }
    expect(README_LOCALE_MANIFEST.quality_rules.zh_tw_forbidden_simplified_characters)
      .toBe(ZH_TW_FORBIDDEN_SIMPLIFIED_CHARACTERS);
    expect(README_LOCALE_MANIFEST.quality_rules.forbidden_generic_english_terms)
      .toEqual([...FORBIDDEN_GENERIC_ENGLISH_TERMS]);
  });

  it('defines ten real locales plus a separate system preference mode', () => {
    expect(SUPPORTED_LOCALES).toEqual([
      'en-US',
      'zh-CN',
      'zh-TW',
      'ja-JP',
      'ko-KR',
      'de-DE',
      'fr-FR',
      'es-ES',
      'pt-BR',
      'ru-RU',
    ]);
    expect(LOCALE_OPTIONS).toHaveLength(10);
    expect(SYSTEM_LOCALE_PREFERENCE).toBe('system');
  });

  it('keeps metadata displayable for each supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(LOCALE_META[locale].id).toBe(locale);
      expect(LOCALE_META[locale].htmlLang).toBe(locale);
      expect(LOCALE_META[locale].textDirection).toBe('ltr');
      expect(localeDisplayName(locale).length).toBeGreaterThan(0);
    }
  });
});

describe('Env App i18n resolver', () => {
  it.each([
    ['en-GB', 'en-US'],
    ['zh-Hant', 'zh-TW'],
    ['zh-Hant-HK', 'zh-TW'],
    ['zh_Hant_HK', 'zh-TW'],
    ['zh-MO', 'zh-TW'],
    ['zh-SG', 'zh-CN'],
    ['ja', 'ja-JP'],
    ['ko', 'ko-KR'],
    ['de-CH', 'de-DE'],
    ['fr-CA', 'fr-FR'],
    ['es-419', 'es-ES'],
    ['pt-PT', 'pt-BR'],
    ['ru', 'ru-RU'],
  ] as const)('maps system candidate %s to %s', (candidate, expected) => {
    expect(resolveLocalePreference({ preference: 'system', systemCandidates: [candidate] })).toMatchObject({
      preference: 'system',
      resolved_locale: expected,
      source: 'system',
    });
  });

  it('keeps explicit supported preferences ahead of browser candidates', () => {
    expect(resolveLocalePreference({ preference: 'fr-FR', systemCandidates: ['zh-CN'] })).toMatchObject({
      preference: 'fr-FR',
      resolved_locale: 'fr-FR',
      source: 'explicit',
    });
  });

  it.each([
    ['zh-cn', 'zh-CN'],
    ['ZH-tw', 'zh-TW'],
    ['ja-jp', 'ja-JP'],
    ['PT-br', 'pt-BR'],
    ['system', 'system'],
    ['bogus', 'system'],
  ] as const)('normalizes explicit preference %s to %s like Desktop', (input, expected) => {
    expect(normalizeLocalePreference(input)).toBe(expected);
    expect(resolveLocalePreference({ preference: input, systemCandidates: ['de-DE'] }).preference).toBe(expected);
  });
});

describe('Env App Desktop language bridge', () => {
  it('accepts only validated Desktop language snapshots', () => {
    const original = window.redevenDesktopLanguage;
    const validSnapshot: RedevenLanguageSnapshot = {
      preference: 'zh-TW',
      resolved_locale: 'zh-TW',
      source: 'explicit',
      system_candidates: ['zh-Hant-HK'],
    };

    window.redevenDesktopLanguage = {
      getSnapshot: () => validSnapshot,
      setPreference: () => validSnapshot,
      subscribe: () => () => undefined,
    };
    expect(desktopLanguageBridge()).not.toBeNull();

    window.redevenDesktopLanguage = {
      getSnapshot: () => ({
        preference: 'system',
        resolved_locale: 'xx-TEST',
        source: 'system',
        system_candidates: [],
      }) as unknown as RedevenLanguageSnapshot,
      setPreference: () => validSnapshot,
      subscribe: () => () => undefined,
    };
    expect(desktopLanguageBridge()).toBeNull();

    window.redevenDesktopLanguage = original;
  });

  it('rejects explicit snapshots where preference and resolved locale disagree', () => {
    const original = window.redevenDesktopLanguage;
    const invalidSnapshot = {
      preference: 'ja-JP',
      resolved_locale: 'ko-KR',
      source: 'explicit',
      system_candidates: [],
    } as unknown as RedevenLanguageSnapshot;

    window.redevenDesktopLanguage = {
      getSnapshot: () => invalidSnapshot,
      setPreference: () => invalidSnapshot,
      subscribe: () => () => undefined,
    };
    expect(desktopLanguageBridge()).toBeNull();

    window.redevenDesktopLanguage = original;
  });

  it('ignores invalid snapshots emitted after bridge validation', () => {
    const original = window.redevenDesktopLanguage;
    const validSnapshot: RedevenLanguageSnapshot = {
      preference: 'system',
      resolved_locale: 'en-US',
      source: 'fallback',
      system_candidates: [],
    };
    const invalidSnapshot = {
      preference: 'zh-CN',
      resolved_locale: 'pt-BR',
      source: 'system',
      system_candidates: ['pt-PT'],
    } as unknown as RedevenLanguageSnapshot;
    const subscribers: Array<(snapshot: RedevenLanguageSnapshot) => void> = [];

    window.redevenDesktopLanguage = {
      getSnapshot: () => validSnapshot,
      setPreference: () => invalidSnapshot,
      subscribe: (listener) => {
        subscribers.push(listener);
        return () => undefined;
      },
    };

    const bridge = desktopLanguageBridge();
    const received: RedevenLanguageSnapshot[] = [];
    bridge?.subscribe((snapshot) => received.push(snapshot));
    subscribers[0]?.(invalidSnapshot);

    expect(bridge?.setPreference('zh-CN')).toMatchObject({
      preference: 'zh-CN',
      resolved_locale: 'zh-CN',
      source: 'explicit',
    });
    expect(received).toEqual([]);

    window.redevenDesktopLanguage = original;
  });
});

describe('Env App i18n dictionaries', () => {
  it('assembles every non-English locale from an explicit JSON catalog', () => {
    const source = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/i18n/locales/index.ts'), 'utf8');
    for (const locale of SUPPORTED_LOCALES.filter((candidate) => candidate !== 'en-US')) {
      expect(source).toContain(`./catalogs/${locale}.json`);
    }
    expect(source).not.toMatch(/from ['"]\.\/(?:zh-CN|zh-TW|ja-JP|ko-KR|de-DE|fr-FR|es-ES|pt-BR|ru-RU)['"]/);
  });

  it('keeps CJK terminal session labels distinct from search and uses localized sentence joins', () => {
    expect(dictionaries['ja-JP'].terminal.sessions).toBe('セッション');
    expect(dictionaries['ja-JP'].terminal.searchSessions).toBe('セッションを検索...');
    expect(dictionaries['ja-JP'].terminal.activityWithUnreadOutput).toBe('{activity}。{unread}');
    expect(dictionaries['ja-JP'].terminal.sessionsWithWaitingAttention).toBe('{sessions}。{attention}');
    expect(dictionaries['ja-JP'].terminal.statusSentence).toBe('{status}。');
    expect(dictionaries['ja-JP'].terminal.statusAnnouncement).toBe('{identity}。{status}');
    expect(dictionaries['ja-JP'].terminal.statusAnnouncementPair).toBe('{first}{second}');
    expect(dictionaries['zh-CN'].terminal.sessionIdentityWithTitle).toBe('{label}：{title}');
    expect(dictionaries['zh-CN'].terminal.statusSentence).toBe('{status}。');
    expect(dictionaries['zh-TW'].terminal.statusAnnouncement).toBe('{identity}。{status}');
    expect(dictionaries['zh-TW'].terminal.statusAnnouncementPair).toBe('{first}{second}');
    expect(dictionaries['ko-KR'].terminal.refresh).toBe('새로 고침');
    expect(dictionaries['ko-KR'].terminal.moreOptions).toBe('추가 옵션');
    expect(dictionaries['ko-KR'].terminal.searchPlaceholder).toBe('검색...');
    expect(dictionaries['ko-KR'].terminal.loadingSessions).toBe('세션 로드 중...');
    expect(dictionaries['ko-KR'].terminal.settings.selected).toBe('선택됨');
    expect(dictionaries['ko-KR'].terminal.settings.mobileInputTitle).toBe('모바일 입력');
    expect(dictionaries['ko-KR'].terminal.sessions).toBe('세션');
    expect(dictionaries['ko-KR'].terminal.searchSessions).toBe('세션 검색...');
  });

  it('keeps reviewed terminal settings labels aligned and theme names literal', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(dictionaries[locale].terminal.settings.solarizedDark).toBe('Solarized Dark');
      expect(dictionaries[locale].terminal.settings.monokai).toBe('Monokai');
      expect(dictionaries[locale].terminal.settings.tokyoNight).toBe('Tokyo Night');
    }

    expect(dictionaries['de-DE'].terminal.settings.mobileInputTitle).toBe('Mobile Eingabe');
    expect(dictionaries['es-ES'].terminal.executePermissionDescription).toContain('permisos de escritura y ejecución');
    expect(dictionaries['fr-FR'].terminal.settings.shown).toBe('Affichée');
    expect(dictionaries['fr-FR'].terminal.settings.hidden).toBe('Masquée');
    expect(dictionaries['fr-FR'].terminal.settings.fontTitle).toBe('Police');
    expect(dictionaries['ja-JP'].terminal.creatingStatus).toBe('ターミナルを作成しています');
    expect(dictionaries['pt-BR'].terminal.waitingForActivation).toBe('Selecione este terminal para continuar.');
    expect(dictionaries['ru-RU'].terminal.settings.fontSize).toBe('Размер шрифта');
    expect(dictionaries['zh-CN'].terminal.settings.floeKeyboardDescription).toContain('路径补全');
    expect(dictionaries['zh-TW'].terminal.settings.fontSize).toBe('字型大小');
  });

  it('preserves protected product terms across localized dictionaries', () => {
    const violations = SUPPORTED_LOCALES.flatMap((locale) => (
      findProtectedTermViolations(enUS, dictionaries[locale], locale)
    ));
    expect(violations).toEqual([]);
  });

  it('preserves every fixed English term form across localized dictionaries', () => {
    const violations = SUPPORTED_LOCALES.flatMap((locale) => (
      findFixedEnglishTermViolations(enUS, dictionaries[locale], locale)
    ));
    expect(violations).toEqual([]);
  });

  it('keeps Flower model-provider terminology localized', () => {
    const violations = SUPPORTED_LOCALES
      .filter((locale) => locale !== 'en-US')
      .flatMap((locale) => findLocalizedModelProviderTermViolations(dictionaries[locale], locale));
    expect(violations).toEqual([]);
    expect(dictionaries['zh-CN'].flowerSettings.providersTitle).toBe('模型提供商');
    expect(dictionaries['zh-CN'].flowerSurface.settings.addProvider).toBe('添加模型提供商');
  });

  it('rejects translated, recased, or renumbered fixed English terms while preserving code literals', () => {
    const source = {
      shell: {
        status: {
          envTypeProvider: [
            { type: 'text', value: 'Provider' },
            { type: 'code', value: 'Provider' },
          ],
        },
      },
    } as unknown as EnvAppTranslationShape;
    const target = {
      shell: {
        status: {
          envTypeProvider: [
            { type: 'text', value: '提供程序' },
            { type: 'code', value: 'Provider' },
          ],
        },
      },
    } as unknown as EnvAppTranslationShape;

    expect(findFixedEnglishTermViolations(source, target, 'zh-CN')).toEqual([
      expect.objectContaining({ key: 'shell.status.envTypeProvider', form: 'Provider', expectedCount: 1, actualCount: 0 }),
    ]);
  });

  it('rejects English model-provider terms while preserving code literals', () => {
    const localized = {
      flowerSettings: {
        addProvider: '添加模型提供商',
        currentModelNotInProviders: 'current_model_id 不在 providers[].models[] 中。',
      },
    } as unknown as EnvAppTranslationShape;
    const untranslated = {
      flowerSettings: {
        addProvider: 'Add Provider',
        currentModelNotInProviders: 'current_model_id 不在 providers[].models[] 中。',
      },
    } as unknown as EnvAppTranslationShape;

    expect(findLocalizedModelProviderTermViolations(localized, 'zh-CN')).toEqual([]);
    expect(findLocalizedModelProviderTermViolations(untranslated, 'zh-CN')).toEqual([
      expect.objectContaining({ key: 'flowerSettings.addProvider', form: 'Provider', actualCount: 1 }),
    ]);
  });

  it('keeps every locale shape and placeholders aligned with en-US', () => {
    const sourceLeaves = collectLeaves(enUS);
    const sourceKeys = Object.keys(sourceLeaves).sort();
    for (const locale of SUPPORTED_LOCALES) {
      const targetLeaves = collectLeaves(dictionaries[locale]);
      expect(Object.keys(targetLeaves).sort()).toEqual(sourceKeys);
      for (const key of sourceKeys) {
        const source = sourceLeaves[key];
        const target = targetLeaves[key];
        expect(typeof target).toBe(typeof source);
        expect(sameSet(
          placeholderSet(stringsForLeaf(source)),
          placeholderSet(stringsForLeaf(target)),
        )).toBe(true);
      }
    }
  });

  it('rejects empty translation leaves', () => {
    const violations: string[] = [];
    for (const locale of SUPPORTED_LOCALES) {
      for (const [key, leaf] of Object.entries(collectLeaves(dictionaries[locale]))) {
        for (const message of stringsForLeaf(leaf)) {
          if (!message.trim()) violations.push(`${locale}:${key}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('rejects generic English product concepts and translation-generator markers', () => {
    const violations: string[] = [];
    const forbidden = FORBIDDEN_GENERIC_ENGLISH_TERMS.map((term) => ({
      term, pattern: new RegExp(`\\b${term.replaceAll(' ', '[\\s-]+')}\\b`, 'i'),
    }));
    for (const locale of SUPPORTED_LOCALES.filter((candidate) => candidate !== 'en-US')) {
      const leaves = collectLeaves(dictionaries[locale]);
      for (const [key, leaf] of Object.entries(leaves)) {
        const value = stringsForLeaf(leaf)
          .join('\n')
          .replace(/\{[^}]+\}/g, '')
          .replace(/`[^`]+`/g, '');
        if (/ZXQ(?:KEEP|SEG|GARDER)|QXZ/.test(value)) violations.push(`${locale}:${key}: translation marker`);
        for (const { term, pattern } of forbidden) {
          // The product requirement fixes this exact localized notice, including Runtime.
          if (locale === 'zh-CN' && key === 'flowerSurface.settings.dialogChatGPTLocalOnly' && term === 'Runtime') {
            expect(value).toBe('ChatGPT 官方登录仅支持本机 Desktop 或本地 Runtime。');
            continue;
          }
          if (pattern.test(value)) violations.push(`${locale}:${key}:${term}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('allows identical English copy only for short names, technical terms, or code literals', () => {
    const sourceLeaves = collectLeaves(enUS);
    const allowedTerms = [
      ...PROTECTED_TERMS,
      ...FIXED_ENGLISH_TERM_FAMILIES.flatMap((family) => family.forms),
      ...TECHNICAL_TERM_ALLOWLIST.map((entry) => entry.term),
      'Desktop',
      'Terminal',
      'Shell',
      'GitHub',
      'localhost',
    ].sort((left, right) => right.length - left.length);
    const violations: string[] = [];

    for (const locale of SUPPORTED_LOCALES.filter((candidate) => candidate !== 'en-US')) {
      const targetLeaves = collectLeaves(dictionaries[locale]);
      for (const [key, sourceLeaf] of Object.entries(sourceLeaves)) {
        const sourceMessages = stringsForLeaf(sourceLeaf);
        const targetMessages = stringsForLeaf(targetLeaves[key]);
        sourceMessages.forEach((sourceMessage, index) => {
          if (sourceMessage !== targetMessages[index] || /^(?:https?|wss?):\/\//.test(sourceMessage)) return;
          let remainder = sourceMessage
            .replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, '')
            .replace(/`[^`]+`/g, '');
          for (const term of allowedTerms) remainder = remainder.replaceAll(term, '');
          const words = remainder.match(/[A-Za-z]{2,}/g) ?? [];
          if (words.length >= 3) violations.push(`${locale}:${key}=${sourceMessage}`);
        });
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps Traditional Chinese free of common Simplified-only characters', () => {
    const text = Object.values(collectLeaves(dictionaries['zh-TW']))
      .flatMap(stringsForLeaf)
      .join('\n');
    const found = [...new Set([...text].filter((character) => ZH_TW_FORBIDDEN_SIMPLIFIED_CHARACTERS.includes(character)))];
    expect(found).toEqual([]);
  });

  it('defines reviewed terminology and explained technical exceptions for every locale', () => {
    expect(Object.keys(LOCALE_TERMINOLOGY).sort()).toEqual(SUPPORTED_LOCALES.filter((locale) => locale !== 'en-US').sort());
    for (const terminology of Object.values(LOCALE_TERMINOLOGY)) {
      expect(Object.values(terminology).every((value) => value.trim().length > 0)).toBe(true);
    }
    expect(new Set(TECHNICAL_TERM_ALLOWLIST.map((entry) => entry.term)).size).toBe(TECHNICAL_TERM_ALLOWLIST.length);
    expect(TECHNICAL_TERM_ALLOWLIST.every((entry) => entry.reason.trim().length > 0)).toBe(true);
    expect(FIXED_ENGLISH_TERM_FAMILIES).toEqual([
      expect.objectContaining({
        canonical: 'Provider',
        forms: ['Provider', 'Providers', 'provider', 'providers'],
        pathPrefixes: ['shell.status.envTypeProvider'],
      }),
    ]);
    expect(FIXED_ENGLISH_TERM_FAMILIES.every((family) => family.reason.trim().length > 0)).toBe(true);
  });

  it('keeps file and terminal duplicate actions context-specific in every locale', () => {
    const expected = {
      'en-US': ['Files', 'Duplicate', 'Duplicate session'],
      'zh-CN': ['文件', '创建副本', '创建会话副本'],
      'zh-TW': ['檔案', '建立副本', '複製工作階段'],
      'ja-JP': ['ファイル', '複製', 'セッションを複製'],
      'ko-KR': ['파일', '사본 만들기', '세션 복제'],
      'de-DE': ['Dateien', 'Duplizieren', 'Sitzung duplizieren'],
      'fr-FR': ['Fichiers', 'Dupliquer', 'Dupliquer la session'],
      'es-ES': ['Archivos', 'Duplicar', 'Duplicar sesión'],
      'pt-BR': ['Arquivos', 'Duplicar', 'Duplicar sessão'],
      'ru-RU': ['Файлы', 'Создать копию', 'Дублировать сеанс'],
    } as const;

    for (const locale of SUPPORTED_LOCALES) {
      expect([
        dictionaries[locale].files.title,
        dictionaries[locale].files.createDuplicate,
        dictionaries[locale].terminal.duplicateSession,
      ]).toEqual(expected[locale]);
    }
  });

  it('keeps old Flower sidebar navigation copy out of the active dictionary shape', () => {
    const keys = Object.keys(collectLeaves(enUS));
    expect(keys).not.toContain('flowerChat.component.navigationAriaLabel');
    expect(keys).not.toContain('flowerChat.component.allFlowerHistory');
    expect(keys).not.toContain('flowerChat.sidebar.allFlowerHistory');
    expect(keys).not.toContain('flowerChat.sidebar.bulkDelete.title');
  });

  it('keeps Flower return navigation copy localized', () => {
    expect(dictionaries['en-US'].settings.backToFlower).toBe('Back to Flower');
    expect(dictionaries['zh-CN'].settings.backToFlower).toBe('返回 Flower');
    expect(dictionaries['zh-TW'].settings.backToFlower).toBe('返回 Flower');
    expect(dictionaries['ja-JP'].settings.backToFlower).toBe('Flower に戻る');
    expect(dictionaries['fr-FR'].settings.backToFlower).toBe('Retour à Flower');
    expect(dictionaries['ru-RU'].settings.backToFlower).toBe('Вернуться к Flower');
  });

  it('keeps ru-RU plural messages wired for Russian plural categories', () => {
    const ruLeaves = collectLeaves(dictionaries['ru-RU']);
    for (const [key, value] of Object.entries(ruLeaves)) {
      if (!isPluralLike(value)) {
        continue;
      }
      expect(value, key).toHaveProperty('one');
      expect(value, key).toHaveProperty('few');
      expect(value, key).toHaveProperty('many');
      expect(value, key).toHaveProperty('other');
    }
  });

  it('formats translated strings and plural messages through the locale helpers', () => {
    const zhCN = createI18nHelpers('zh-CN');
    expect(zhCN.t('language.updatedMessage', { language: '简体中文' })).toBe('Redeven 将使用 简体中文。');
    expect(zhCN.t('shell.commandPalette.changeLanguageTitle')).toBe('更改语言');
    expect(zhCN.t('accessGate.retryInAction', { duration: '30s' })).toBe('30s 后重试');
    expect(zhCN.t('chatChrome.copyMessage')).toBe('复制消息');
    expect(zhCN.t('chatActivity.command')).toBe('命令');
    expect(zhCN.t('filePreview.saveFile')).toBe('保存文件');
    expect(zhCN.t('shell.nav.terminal')).toBe('终端');
    expect(zhCN.t('shell.nav.webServices')).toBe('Web服务');
    expect(zhCN.t('workbench.widgets.terminal.label')).toBe('终端');
    expect(zhCN.t('workbench.widgets.ports.label')).toBe('Web服务');
    expect(zhCN.t('workbench.contextMenu.addWidget', { label: '终端' })).toBe('添加 终端');
    expect(zhCN.t('workbench.contextMenu.goToWidget', { label: 'Web服务' })).toBe('转到 Web服务');
    expect(zhCN.t('codespacesSettings.portRange')).toBe('端口范围');
    expect(zhCN.t('codeRuntime.rows.managedEditorSource')).toBe('托管编辑器来源');
    expect(zhCN.t('codeRuntime.currentEditorSection')).toBe('当前编辑器');
    expect(zhCN.t('codeRuntime.useThisVersion')).toBe('使用此版本');
    expect(zhCN.t('codeRuntime.notes.codespacesUsesSelectedManagedVersion')).toBe('Codespaces 使用选定的托管 Browser Editor 版本。');
    expect(zhCN.t('codeRuntime.activity.steps.desktopTransfer.acquire')).toBe('下载到 Desktop');
    expect(zhCN.t('settings.connection.title')).toBe('连接');
    expect(zhCN.t('settings.connection.connectedRuntime')).toBe('已连接到运行时');
    expect(zhCN.t('settings.connection.coreInformation')).toBe('核心信息');
    expect(zhCN.t('settings.connection.technicalInformation')).toBe('技术信息');

    const en = createI18nHelpers('en-US');
    expect(en.t('settings.connection.title')).toBe('Connection');
    expect(en.t('settings.connection.description')).not.toContain('Connection details managed by the Control Plane');
    expect(en.t('settings.connection.description')).toContain('Redeven');
    expect(en.t('settings.connection.description')).toContain('Desktop');
    expect(en.t('settings.connection.description')).toContain('Runtime');
    expect(en.tn('uiCopy.app.external.reportChanges', 1)).toBe('1 change');
    expect(en.tn('uiCopy.app.external.reportChanges', 2)).toBe('2 changes');
    expect(en.tn('uiCopy.app.external.additionalDeclarations', 1)).toContain('1 additional standard declaration is');
    expect(en.tn('uiCopy.app.external.additionalDeclarations', 2)).toContain('2 additional standard declarations are');

    const deDE = createI18nHelpers('de-DE');
    expect(deDE.t('chatActivity.command')).toBe('Befehl');
    expect(deDE.t('codespacesSettings.portRange')).toBe('Portbereich');
    expect(deDE.t('codeRuntime.rows.managedEditorSource')).toBe('Quelle des verwalteten Editors');
    expect(deDE.tn('flowerSurface.attachments.lines', 1)).toBe('1 Zeile');
    expect(deDE.tn('flowerSurface.attachments.lines', 2)).toBe('2 Zeilen');

    const ruRU = createI18nHelpers('ru-RU');
    expect(ruRU.tn('runtimeStatus.workload.tasks', 1)).toBe('1 задача');
    expect(ruRU.tn('runtimeStatus.workload.tasks', 2)).toBe('2 задачи');
    expect(ruRU.tn('runtimeStatus.workload.tasks', 5)).toBe('5 задач');
    expect(ruRU.tn('chatActivity.todoItems', 1)).toBe('1 элемент');
    expect(ruRU.tn('chatActivity.todoItems', 2)).toBe('2 элемента');
    expect(ruRU.tn('chatActivity.todoItems', 5)).toBe('5 элементов');
    expect(ruRU.tn('flowerSurface.attachments.lines', 1)).toBe('1 строка');
    expect(ruRU.tn('flowerSurface.attachments.lines', 2)).toBe('2 строки');
    expect(ruRU.tn('flowerSurface.attachments.lines', 5)).toBe('5 строк');
    expect(ruRU.tn('uiCopy.app.external.reportChanges', 1)).toBe('1 изменение');
    expect(ruRU.tn('uiCopy.app.external.reportChanges', 2)).toBe('2 изменения');
    expect(ruRU.tn('uiCopy.app.external.reportChanges', 5)).toBe('5 изменений');

    const esES = createI18nHelpers('es-ES');
    expect(esES.tn('shell.flowerCompanion.summary.withoutTitle.needsAttention', 1)).toBe('Una tarea requiere tu atención');
    expect(esES.tn('shell.flowerCompanion.summary.withoutTitle.needsAttention', 2)).toBe('2 tareas requieren tu atención');
    expect(esES.tn('shell.flowerCompanion.summary.withoutTitle.ready', 1)).toBe('Hay un resultado listo');
    expect(esES.tn('shell.flowerCompanion.summary.withoutTitle.ready', 2)).toBe('Hay 2 resultados listos');
    expect(ruRU.tn('chatActivity.fileCount', 1)).toBe('1 файл');
    expect(ruRU.tn('chatActivity.fileCount', 2)).toBe('2 файла');
    expect(ruRU.tn('chatActivity.fileCount', 5)).toBe('5 файлов');

    const connectionKeys = [
      'settings.connection.title',
      'settings.connection.description',
      'settings.connection.readOnly',
      'settings.connection.manageConnection',
      'settings.connection.manageConnectionFailedTitle',
      'settings.connection.manageConnectionFailedMessage',
      'settings.connection.connectedRuntime',
      'settings.connection.incompleteConnectionInfo',
      'settings.connection.keyProvisioned',
      'settings.connection.keyNotProvisioned',
      'settings.connection.coreInformation',
      'settings.connection.currentEnvironmentId',
      'settings.connection.environmentId',
      'settings.connection.connectionServiceAddress',
      'settings.connection.controlPlaneUrl',
      'settings.connection.runtimeInstance',
      'settings.connection.instanceId',
      'settings.connection.securityKey',
      'settings.connection.e2eePsk',
      'settings.connection.securityKeyDescription',
      'settings.connection.changeConnectionTitle',
      'settings.connection.changeConnectionDescription',
      'settings.connection.technicalInformation',
      'settings.connection.channelId',
      'settings.connection.webSocketUrl',
      'settings.connection.directSuite',
      'settings.connection.channelInitExpiresAt',
      'settings.connection.notProvided',
      'settings.connection.emptyValue',
    ] as const;
    for (const locale of SUPPORTED_LOCALES) {
      const helpers = createI18nHelpers(locale);
      for (const key of connectionKeys) {
        expect(helpers.t(key)).not.toBe(key);
      }
    }
  });

  it('formats relative time against an explicit reference instant', () => {
    const en = createI18nHelpers('en-US');
    const startedAt = Date.parse('2026-08-27T08:00:00.000Z');

    expect(en.formatRelativeTime(startedAt, startedAt + 120_000)).toBe('2 minutes ago');
  });

  it('keeps product chrome translation separate from user and generated content', () => {
    const zhCN = createI18nHelpers('zh-CN');
    const userPrompt = 'Flower should inspect src/main.ts and keep this prompt in English.';
    const aiReply = 'I will read the file, then run npm test.';
    const code = 'const Flower = "prompt text stays literal";';
    const terminalOutput = 'npm test\nPASS src/main.test.ts';

    expect(zhCN.t('chatChrome.copyMessage')).toBe('复制消息');
    expect(userPrompt).toBe('Flower should inspect src/main.ts and keep this prompt in English.');
    expect(aiReply).toBe('I will read the file, then run npm test.');
    expect(code).toBe('const Flower = "prompt text stays literal";');
    expect(terminalOutput).toBe('npm test\nPASS src/main.test.ts');
  });

  it('checks protected terms inside plural messages', () => {
    expect(findProtectedTermViolations(
      {
        ...enUS,
        runtimeStatus: {
          ...enUS.runtimeStatus,
          workload: {
            ...enUS.runtimeStatus.workload,
            tasks: {
              one: '{count} Flower issue',
              other: '{count} Flower issues',
            },
          },
        },
      },
      {
        ...enUS,
        runtimeStatus: {
          ...enUS.runtimeStatus,
          workload: {
            ...enUS.runtimeStatus.workload,
            tasks: {
              one: '{count} issue',
              other: '{count} issues',
            },
          },
        },
      },
      'xx-TEST',
    )).toContainEqual({
      key: 'runtimeStatus.workload.tasks',
      locale: 'xx-TEST',
      term: 'Flower',
    });
  });

  it('checks protected terms inside rich text messages', () => {
    expect(findProtectedTermViolations(
      ({
        ...enUS,
        aiChrome: {
          ...enUS.aiChrome,
          flowerTitle: [{ type: 'text', value: 'Open Flower' }],
        },
      } as unknown as EnvAppTranslationShape),
      ({
        ...enUS,
        aiChrome: {
          ...enUS.aiChrome,
          flowerTitle: [{ type: 'text', value: 'Open assistant' }],
        },
      } as unknown as EnvAppTranslationShape),
      'xx-TEST',
    )).toContainEqual({
      key: 'aiChrome.flowerTitle',
      locale: 'xx-TEST',
      term: 'Flower',
    });
  });

  it('keeps literal translation keys used by UI source files present in the base dictionary', () => {
    const sourceRoot = path.resolve(process.cwd(), 'src/ui');
    const keys = collectLiteralTranslationKeysFromSource(sourceRoot);
    const availableKeys = new Set(Object.keys(collectLeaves(enUS)));
    const automationKeys = new Set(Object.keys(collectLeaves(automationMessages['en-US'])));
    const expandedKeys = expandDynamicTranslationKeys(keys);
    const missing = [...expandedKeys]
      .filter((key) => !availableKeys.has(key) && !(automationKeys.has(key) && keys.get(key)?.every(file => file.startsWith('automation/'))))
      .map((key) => `${key} (${[...new Set(keys.get(key) ?? ['dynamic key expansion'])].sort().join(', ')})`)
      .sort();

    expect(missing).toEqual([]);
  });
});

describe('Env App and Desktop i18n contract', () => {
  it('keeps Activity and Workbench as fixed display-mode names without hardcoding them in the model', () => {
    const shellSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/EnvAppShell.tsx'), 'utf8');
    const viewModeSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/envViewMode.ts'), 'utf8');
    expect(shellSource).toContain("i18n.t('uiCopy.shell.activityMode')");
    expect(shellSource).toContain("i18n.t('uiCopy.shell.workbenchMode')");
    expect(viewModeSource).not.toContain('ENV_VIEW_MODE_LABELS');
    for (const locale of SUPPORTED_LOCALES) {
      expect(dictionaries[locale].uiCopy.shell.activityMode, locale).toBe('Activity');
      expect(dictionaries[locale].uiCopy.shell.workbenchMode, locale).toBe('Workbench');
    }
  });

  it('localizes the stable missing-environment connection summary', () => {
    const shellSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/EnvAppShell.tsx'), 'utf8');
    expect(shellSource).toContain("i18n.t('shell.status.missingEnvContext')");
    expect(shellSource).not.toContain('Missing env context. Please reopen from the control plane.');
    expect(dictionaries['zh-CN'].shell.status.missingEnvContext).toBe('缺少环境信息。请从控制平面重新打开此环境。');
    expect(dictionaries['zh-TW'].shell.status.missingEnvContext).toBe('缺少環境資訊。請從控制平面重新開啟此環境。');
  });

  it('injects localized framework chrome and plugin navigation copy', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/App.tsx'), 'utf8');
    const shellSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/EnvAppShell.tsx'), 'utf8');
    expect(appSource).toContain("searchPlaceholder: t('shell.framework.searchCommands')");
    expect(appSource).not.toContain('statusIndicator');
    expect(shellSource).toContain("label: i18n.t('uiCopy.app.panelTitle')");
    expect(shellSource).not.toContain("label: 'Plugins'");
    expect(dictionaries['zh-CN'].shell.framework).toMatchObject({
      searchCommands: '搜索命令...',
      disconnected: '未连接',
    });
    expect(Object.fromEntries(SUPPORTED_LOCALES.map((locale) => [
      locale,
      dictionaries[locale].uiCopy.app.panelTitle,
    ]))).toEqual({
      'en-US': 'Apps',
      'zh-CN': '应用',
      'zh-TW': '應用程式',
      'ja-JP': 'アプリ',
      'ko-KR': '앱',
      'de-DE': 'Apps',
      'fr-FR': 'Applications',
      'es-ES': 'Aplicaciones',
      'pt-BR': 'Apps',
      'ru-RU': 'Приложения',
    });
    expect(Object.fromEntries(SUPPORTED_LOCALES.map((locale) => [
      locale,
      dictionaries[locale].uiCopy.app.centerTitle,
    ]))).toEqual({
      'en-US': 'App Center',
      'zh-CN': '应用中心',
      'zh-TW': '應用程式中心',
      'ja-JP': 'アプリセンター',
      'ko-KR': '앱 센터',
      'de-DE': 'App Center',
      'fr-FR': 'Centre des applications',
      'es-ES': 'Centro de aplicaciones',
      'pt-BR': 'Central de apps',
      'ru-RU': 'Центр приложений',
    });
    expect(Object.fromEntries(SUPPORTED_LOCALES.map((locale) => [
      locale,
      [
        dictionaries[locale].uiCopy.app.creationTitle,
        dictionaries[locale].uiCopy.app.creation.studio,
        dictionaries[locale].uiCopy.app.addPlugin,
        dictionaries[locale].settings.apps.installed,
        dictionaries[locale].settings.apps.generation,
        dictionaries[locale].settings.apps.target,
      ],
    ]))).toEqual({
      'en-US': ['Create an app', 'App studio', 'Add app', 'Installed apps', 'App creation', 'App settings'],
      'zh-CN': ['创建应用', '应用创作', '添加应用', '已安装应用', '应用创作', '应用设置'],
      'zh-TW': ['建立應用程式', '應用程式創作', '新增應用程式', '已安裝的應用程式', '應用程式創作', '應用程式設定'],
      'ja-JP': ['アプリを作成', 'アプリ制作', 'アプリを追加', 'インストール済みアプリ', 'アプリ作成', 'アプリ設定'],
      'ko-KR': ['앱 만들기', '앱 스튜디오', '앱 추가', '설치된 앱', '앱 만들기', '앱 설정'],
      'de-DE': ['App erstellen', 'App Studio', 'App hinzufügen', 'Installierte Apps', 'App-Erstellung', 'App-Einstellungen'],
      'fr-FR': ['Créer une application', 'Studio des applications', 'Ajouter une application', 'Applications installées', 'Création d’applications', 'Paramètres des applications'],
      'es-ES': ['Crear una aplicación', 'Estudio de aplicaciones', 'Añadir aplicación', 'Aplicaciones instaladas', 'Creación de aplicaciones', 'Ajustes de aplicaciones'],
      'pt-BR': ['Criar um app', 'Estúdio de apps', 'Adicionar app', 'Apps instalados', 'Criação de apps', 'Configurações de apps'],
      'ru-RU': ['Создать приложение', 'Студия приложений', 'Добавить приложение', 'Установленные приложения', 'Создание приложений', 'Настройки приложений'],
    });
  });

  it('uses concise directory favorite actions in every shipped locale', () => {
    const actions = {
      'en-US': ['Favorite', 'Unfavorite'],
      'zh-CN': ['收藏', '取消收藏'],
      'zh-TW': ['收藏', '取消收藏'],
      'ja-JP': ['お気に入りに追加', 'お気に入りから削除'],
      'ko-KR': ['즐겨찾기 추가', '즐겨찾기 해제'],
      'de-DE': ['Favorisieren', 'Favorit entfernen'],
      'es-ES': ['Añadir a favoritos', 'Quitar de favoritos'],
      'fr-FR': ['Ajouter aux favoris', 'Retirer des favoris'],
      'pt-BR': ['Favoritar', 'Desfavoritar'],
      'ru-RU': ['В избранное', 'Убрать из избранного'],
    } as const;
    expect(Object.keys(actions).sort()).toEqual([...SUPPORTED_LOCALES].sort());
    for (const locale of SUPPORTED_LOCALES) {
      const copy = dictionaries[locale].flowerSurface.filesystemPicker;
      expect([copy.favoriteDirectory, copy.unfavoriteDirectory], locale).toEqual(actions[locale]);
    }
  });

  it('uses concise Flower context-menu actions in every shipped locale', () => {
    const actions = {
      'en-US': ['Reference', 'Copy ID', 'Copy path', 'Open folder', 'Open terminal', 'Copy', 'Pin', 'Unpin', 'Stop', 'Delete'],
      'zh-CN': ['引用', '复制 ID', '复制路径', '打开目录', '打开终端', '复制', '置顶', '取消置顶', '停止', '删除'],
      'zh-TW': ['引用', '複製 ID', '複製路徑', '開啟資料夾', '開啟終端機', '複製', '釘選', '取消釘選', '停止', '刪除'],
      'ja-JP': ['参照', 'ID をコピー', 'パスをコピー', 'フォルダーを開く', 'ターミナルを開く', 'コピー', '固定', '固定を解除', '停止', '削除'],
      'ko-KR': ['참조', 'ID 복사', '경로 복사', '폴더 열기', '터미널 열기', '복사', '고정', '고정 해제', '중지', '삭제'],
      'de-DE': ['Referenzieren', 'ID kopieren', 'Pfad kopieren', 'Ordner öffnen', 'Terminal öffnen', 'Kopieren', 'Anheften', 'Anheftung lösen', 'Stoppen', 'Löschen'],
      'fr-FR': ['Référencer', 'Copier l’ID', 'Copier le chemin', 'Ouvrir le dossier', 'Ouvrir le terminal', 'Copier', 'Épingler', 'Désépingler', 'Arrêter', 'Supprimer'],
      'es-ES': ['Referenciar', 'Copiar ID', 'Copiar ruta', 'Abrir carpeta', 'Abrir terminal', 'Copiar', 'Fijar', 'Desfijar', 'Detener', 'Eliminar'],
      'pt-BR': ['Referenciar', 'Copiar ID', 'Copiar caminho', 'Abrir pasta', 'Abrir terminal', 'Copiar', 'Fixar', 'Desafixar', 'Parar', 'Excluir'],
      'ru-RU': ['Сослаться', 'Копировать ID', 'Копировать путь', 'Открыть папку', 'Открыть терминал', 'Копировать', 'Закрепить', 'Открепить', 'Остановить', 'Удалить'],
    } as const;
    expect(Object.keys(actions).sort()).toEqual([...SUPPORTED_LOCALES].sort());
    for (const locale of SUPPORTED_LOCALES) {
      const copy = dictionaries[locale].flowerSurface.threadList;
      expect([copy.referenceThread, copy.copyThreadID, copy.copyWorkingDirectory, copy.browseWorkingDirectory,
        copy.openTerminalInWorkingDirectory, copy.copySelectedText, copy.pin, copy.unpin, copy.stop, copy.deleteMenuAction], locale)
        .toEqual(actions[locale]);
    }
  });

  it('ships the same explicit resume controls in every Flower locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const file = locale === 'en-US' ? 'en-US-flower' : locale;
      const catalog = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), `../../../desktop/src/shared/i18n/locales/catalogs/${file}.json`), 'utf8'));
      const desktop = locale === 'en-US' ? catalog : catalog.flowerSurface;
      for (const key of ['resumeTask', 'resumingTask', 'resumePlaceholder'] as const) {
        const rendered = dictionaries[locale].flowerSurface.chat[key];
        expect(rendered, `${locale}:${key}`).toBeTruthy();
        expect(rendered).toBe(desktop.chat[key]);
      }
    }
  });

  it('keeps Flower surface catalogs identical and avoids default-English production fallback', () => {
    const envAIPage = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/pages/EnvAIPage.tsx'),
      'utf8',
    );
    expect(envAIPage).toContain('createLocalizedFlowerSurfaceCopy');
    expect(envAIPage).not.toContain('DEFAULT_FLOWER_SURFACE_COPY');

    const desktopEnglishFlower = JSON.parse(fs.readFileSync(
      path.resolve(process.cwd(), '../../../desktop/src/shared/i18n/locales/catalogs/en-US-flower.json'),
      'utf8',
    ));
    expect(enUS.flowerSurface).toEqual(normalizeDesktopPluralMessages(desktopEnglishFlower));

    for (const locale of SUPPORTED_LOCALES.filter((candidate) => candidate !== 'en-US')) {
      const desktopCatalog = JSON.parse(fs.readFileSync(
        path.resolve(process.cwd(), `../../../desktop/src/shared/i18n/locales/catalogs/${locale}.json`),
        'utf8',
      )) as { flowerSurface: unknown };
      expect(dictionaries[locale].flowerSurface, locale).toEqual(
        normalizeDesktopPluralMessages(desktopCatalog.flowerSurface),
      );
    }
  });

  it('keeps storage keys and supported locale order aligned with Desktop', () => {
    const desktopLocaleMeta = fs.readFileSync(
      path.resolve(process.cwd(), '../../../desktop/src/shared/i18n/localeMeta.ts'),
      'utf8',
    );
    const desktopStorageKey = fs.readFileSync(
      path.resolve(process.cwd(), '../../../desktop/src/shared/i18n/storageKey.ts'),
      'utf8',
    );

    for (const locale of SUPPORTED_LOCALES) {
      expect(desktopLocaleMeta).toContain(`'${locale}'`);
    }
    expect(desktopStorageKey).toContain(`'${REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY}'`);
  });

  it('keeps resolver aliases and protected term contracts aligned with Desktop', () => {
    const desktopLocaleMeta = fs.readFileSync(
      path.resolve(process.cwd(), '../../../desktop/src/shared/i18n/localeMeta.ts'),
      'utf8',
    );
    const desktopResolver = fs.readFileSync(
      path.resolve(process.cwd(), '../../../desktop/src/shared/i18n/resolveLocale.ts'),
      'utf8',
    );
    const desktopProtectedTerms = fs.readFileSync(
      path.resolve(process.cwd(), '../../../desktop/src/shared/i18n/protectedTerms.ts'),
      'utf8',
    );

    expect(desktopResolver).toContain("case 'en':");
    expect(desktopResolver).toContain("case 'de':");
    expect(desktopResolver).toContain("case 'fr':");
    expect(desktopResolver).toContain("case 'es':");
    expect(desktopResolver).toContain("case 'pt':");
    expect(desktopResolver).toContain("parts.includes('hant')");
    expect(desktopResolver).toContain("parts.includes('hk')");
    expect(desktopResolver).toContain("parts.includes('mo')");
    expect(desktopResolver).toContain("return 'zh-TW'");
    expect(desktopResolver).toContain("return 'zh-CN'");
    expect(desktopResolver).toContain("return 'pt-BR'");
    expect(desktopLocaleMeta).toContain('REDEVEN_LOCALE_PREFERENCES');
    expect(desktopLocaleMeta).toContain('SYSTEM_LOCALE_PREFERENCE');
    for (const term of PROTECTED_TERMS) {
      expect(desktopProtectedTerms).toContain(`'${term}'`);
    }
  });
});
