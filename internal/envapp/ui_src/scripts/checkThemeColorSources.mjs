#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(scriptDir, '..');
const defaultRepositoryRoot = path.resolve(packageRoot, '../../..');

const PRODUCT_SOURCE_ROOTS = [
  'desktop/src',
  'internal/envapp/ui_src/src',
  'internal/flower_ui/src',
];
const PRODUCT_SOURCE_EXTENSIONS = new Set(['.css', '.ts', '.tsx']);
const TEST_SOURCE_PATTERN = /(?:^|\/)(?:__tests__|test)(?:\/|$)|\.(?:browser\.)?(?:test(?:-support)?|spec|e2e)\.(?:ts|tsx|css)$/u;
const RAW_COLOR_PATTERN = /#[\da-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab|lab|lch)\([^)]*\)/giu;
const NAMED_COLOR_PATTERN = /(?<![\w-])(?:white|black)(?![\w-])/giu;
const FIXED_TAILWIND_PATTERN = /\b(?:bg|text|border|ring|fill|stroke|shadow|from|via|to)-(?:black|white|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d{2,3})?(?:\/\[[^\]]+\]|\/\d+)?(?![\w/[\]])/gu;

const CLASSIC_THEME_SELECTORS = new Set([
  ":root[data-floe-shell-theme='classic-light'],:root:not([data-floe-shell-theme]):not(.dark),:root:not([data-floe-shell-theme]).light",
  ":root[data-floe-shell-theme='classic-dark'],:root:not([data-floe-shell-theme]).dark",
]);
const GLOBAL_NEUTRAL_LIGHTING_TOKENS = new Set([
  '--redeven-surface-highlight-source',
  '--redeven-surface-shadow-source',
]);
const CATEGORICAL_SUPPLEMENT_SELECTORS = new Set([':root', ':root.dark']);

const EXCEPTION_OWNERS = new Set([
  'theme-source',
  'brand',
  'media',
  'terminal',
  'syntax',
  'diagram',
  'plugin-protocol',
  'persisted',
  'desktop-fallback',
]);

function exception(pathname, owner, purpose, accepts) {
  if (!EXCEPTION_OWNERS.has(owner)) {
    throw new Error(`Unknown theme color exception owner: ${owner}`);
  }
  return Object.freeze({ pathname, owner, purpose, accepts });
}

function compactCssSelector(value) {
  return value.replace(/\s+/gu, '');
}

function cssBlockSelector(source, offset) {
  const blockStart = source.lastIndexOf('{', offset);
  const previousBlockEnd = source.lastIndexOf('}', offset);
  if (blockStart < 0 || blockStart < previousBlockEnd) return '';
  return compactCssSelector(source.slice(previousBlockEnd + 1, blockStart).trim());
}

function isClassicThemeDeclaration({ source, offset, lineSource }) {
  return /^\s*--[\w-]+\s*:/u.test(lineSource)
    && CLASSIC_THEME_SELECTORS.has(cssBlockSelector(source, offset));
}

function isGlobalNeutralLightingDeclaration({ source, offset, lineSource }) {
  const declaration = /^\s*(--[\w-]+)\s*:/u.exec(lineSource);
  return declaration !== null
    && GLOBAL_NEUTRAL_LIGHTING_TOKENS.has(declaration[1])
    && cssBlockSelector(source, offset) === ':root';
}

function isCategoricalSupplementDeclaration({ source, offset, lineSource }) {
  const declaration = /^\s*(--redeven-categorical-graph-(?:6|7|8))\s*:/u.exec(lineSource);
  if (!declaration) return false;
  return CATEGORICAL_SUPPLEMENT_SELECTORS.has(cssBlockSelector(source, offset));
}

function isDesktopThemeSourceDeclaration({ source, offset }) {
  const blocks = [
    'const classicLightSemanticPalette',
    'const classicDarkSemanticPalette',
    'const classicLightWindow',
    'const classicDarkWindow',
    'export const desktopLightTheme',
    'export const desktopDarkTheme',
  ];
  return blocks.some((marker) => {
    const start = source.indexOf(marker);
    if (start < 0 || offset < start) return false;
    const end = source.indexOf('} as const', start);
    return end > start && offset < end;
  });
}

function isInsideNamedFunction(source, offset, functionName) {
  const sourceFile = ts.createSourceFile(
    'theme-color-source.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let match = false;
  const visit = (node) => {
    if (match || offset < node.getStart(sourceFile) || offset >= node.end) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === functionName) {
      match = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return match;
}

// Exceptions are deliberately scoped by path and source context. A whole file or
// directory must never be exempted merely because it currently contains one valid color source.
export const THEME_COLOR_EXCEPTIONS = Object.freeze([
  exception(
    'internal/envapp/ui_src/src/ui/automation/templates.ts',
    'persisted',
    'The editable standalone HTML report template persists its own print palette outside the product shell.',
    ({ value, lineSource }) => ['#172234', '#1558a6'].includes(value)
      && lineSource.trim().startsWith("'<!doctype html>")
      && lineSource.includes('{{.ScheduledAt}}'),
  ),
  exception(
    'internal/flower_ui/src/preview/SpreadsheetPreview.tsx',
    'media',
    'Search overlays on imported worksheet cells use translucent colors that preserve the document palette.',
    ({ value, lineSource }) => ['rgba(255, 179, 0, 0.12)', 'rgba(26, 115, 232, 0.24)'].includes(value)
      && lineSource.trim().startsWith('findHighlightColors:'),
  ),
  ...[
    'desktop/src/shared/i18n/locales/en-US.ts',
    'internal/envapp/ui_src/src/ui/i18n/locales/en-US.ts',
  ].map((pathname) => exception(
    pathname,
    'theme-source',
    'Cloud White and Soft Black are published preset display names in the explicit English catalog, not CSS color declarations.',
    ({ value, lineSource }) => (
      value === 'White' && /^\s*'cloud-white': 'Cloud White',\s*$/u.test(lineSource)
    ) || (
      value === 'Black' && /^\s*'soft-black': 'Soft Black',\s*$/u.test(lineSource)
    ),
  )),
  exception(
    'desktop/src/shared/floeStandaloneStyles.generated.ts',
    'theme-source',
    'The generated standalone string embeds published Floe palette sources; buildHostApplicationAppearance.mjs --check verifies its bytes against the released asset.',
    ({ lineSource }) => {
      const prefix = 'export const floeStandaloneStyleText = ';
      if (!lineSource.startsWith(prefix) || !lineSource.endsWith(';')) return false;
      try {
        return typeof JSON.parse(lineSource.slice(prefix.length, -1)) === 'string';
      } catch {
        return false;
      }
    },
  ),
  exception(
    'internal/envapp/ui_src/src/ui/apps/appSurfaceContext.ts',
    'plugin-protocol',
    'The cross-origin plugin context requires concrete hex fallbacks before computed Redeven theme tokens are available.',
    ({ source, offset }) => ['lightSurfaceColorFallbacks', 'darkSurfaceColorFallbacks'].some((name) => {
      const start = source.indexOf(`const ${name}`);
      const end = source.indexOf('\n};', start);
      return start >= 0 && end > start && offset > start && offset < end;
    }),
  ),
  exception(
    'desktop/src/preload/windowTheme.ts',
    'desktop-fallback',
    'The context-isolated preload owns one validated Classic Light bootstrap snapshot before IPC responds.',
    ({ source, offset }) => {
      const start = source.indexOf('function fallbackDesktopThemeSnapshot');
      const end = source.indexOf('function readDesktopThemeSnapshot', start);
      return start >= 0 && end > start && offset > start && offset < end;
    },
  ),
  exception(
    'desktop/src/main/desktopTheme.ts',
    'theme-source',
    'The Desktop adapter retains only the original Classic compatibility palette and native chrome fallback blocks; all other presets come from published Floe metadata.',
    isDesktopThemeSourceDeclaration,
  ),
  exception(
    'desktop/src/welcome/index.css',
    'media',
    'The QR module requires an exact paper-white quiet zone for reliable scanning.',
    ({ value, source, offset, lineSource }) => value.toLowerCase() === '#fff'
      && lineSource.includes('background:')
      && cssBlockSelector(source, offset) === '.redeven-endpoint-qr-card',
  ),
  exception(
    'internal/envapp/ui_src/src/styles/redeven.css',
    'theme-source',
    'Only exact Classic or no-preset fallback selectors own concrete Classic source colors.',
    isClassicThemeDeclaration,
  ),
  exception(
    'internal/envapp/ui_src/src/styles/redeven.css',
    'theme-source',
    'Global neutral lighting is owned only by the explicit highlight and shadow source tokens.',
    isGlobalNeutralLightingDeclaration,
  ),
  exception(
    'internal/envapp/ui_src/src/styles/redeven.css',
    'theme-source',
    'Only root categorical graph roles 6-8 own the contrast-calibrated supplemental data-visualization colors.',
    isCategoricalSupplementDeclaration,
  ),
  exception(
    'internal/envapp/ui_src/src/styles/redeven.css',
    'media',
    'The terminal activity ring uses an opaque mask stencil, not a visible product color.',
    ({ value, lineSource }) => value.toLowerCase() === '#000' && lineSource.includes('linear-gradient(#000 0 0)'),
  ),
  exception(
    'internal/envapp/ui_src/src/styles/redeven.css',
    'theme-source',
    'The Classic light settings shadow is a multiline semantic token declaration.',
    (context) => ['rgb(15 23 42 / 4%)', 'rgb(15 23 42 / 18%)'].includes(context.value)
      && CLASSIC_THEME_SELECTORS.has(cssBlockSelector(context.source, context.offset)),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/icons/CodespacesIcon.tsx',
    'brand',
    'Codespaces icon artwork retains its authored SVG palette.',
    ({ lineSource }) => /(?:stop-color|\bfill|\bstroke)=/u.test(lineSource),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/icons/DistributionBrandLogos.tsx',
    'brand',
    'Ubuntu and Debian template marks retain their official distribution colors.',
    ({ value, lineSource }) => ['#e95420', '#a81d33'].includes(value.toLowerCase())
      && /\bfill=/u.test(lineSource),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/icons/ContainersIcon.tsx',
    'brand',
    'Containers module artwork retains three authored facet colors; the Dock tile mixes its tint with the active card token.',
    ({ value, lineSource }) => ['#3ca7c2', '#237b9e', '#8bd6e4'].includes(value.toLowerCase())
      && /(?:stop-color|\bfill)=/u.test(lineSource),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/pages/HostAccessIllustration.tsx',
    'brand',
    'Host access feature artwork pairs authored violet application and blue desktop palettes; tile surfaces retain the active card token.',
    ({ value, source, offset, lineSource }) => [
      '#8c7bd3', '#ad9be8', '#62549f', '#7160ac', '#f8f6ff', '#eee8fc', '#ded9ef', '#c6b9e7',
      '#5e9cb9', '#86c6df', '#346b89', '#417c9b', '#f3faff', '#e2f3fb', '#c3e0ee', '#abd4e7',
    ].includes(value.toLowerCase()) && isInsideNamedFunction(source, offset, 'HostAccessFeatureMark')
      && /'--host-feature-palette-(?:bright|deep|paper|mist)':/u.test(lineSource),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/icons/WorkbenchSoftIcons.tsx',
    'brand',
    'Workbench network, composition, and launcher artwork uses a bounded blue-gray palette; tile backgrounds derive from the active card token.',
    ({ value, lineSource }) => [
      '#526e85',
      '#7c9fb9',
      '#819caf',
      '#829fb8',
      '#88a6bf',
      '#8a9fb1',
      '#8ba1b3',
      '#8baac1',
      '#93a7b8',
      '#94b0c6',
      '#98aabb',
      '#a0b2c2',
      '#a0b4c3',
      '#b3c3cf',
      '#b9c8d3',
      '#d2dee6',
      '#dae3e9',
      '#edf2f5',
      '#edf3f7',
    ].includes(value.toLowerCase()) && /(?:stop-color|\bfill|\bstroke)=/u.test(lineSource),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/icons/WorkbenchSoftIcons.tsx',
    'brand',
    'Remote Desktop and Tessiven glyphs retain their authored contrast pairs within their SVG functions.',
    ({ value, source, offset, lineSource }) => (
      ['#d9eaf2', '#b9d8e8', '#adcddd', '#8bb6cc', '#587f98', '#87afc7', '#355e79', '#294c65', '#edf4f7', '#daeaf2'].includes(value.toLowerCase())
      && isInsideNamedFunction(source, offset, 'RemoteDesktopWorkbenchIcon')
      && /stop-color=|color:|'--remote-desktop-(?:pointer|pointer-outline)':/u.test(lineSource)
    ) || (
      ['#765597', '#b49acb', '#b37b37', '#d7b175'].includes(value.toLowerCase())
      && isInsideNamedFunction(source, offset, 'TessivenWorkbenchIcon')
      && /(?:fill|stroke)=/u.test(lineSource)
    ),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/widgets/PptxPreviewPane.tsx',
    'media',
    'Rendered slide paper and default document ink remain independent of application chrome.',
    ({ value, lineSource }) => (value === 'bg-white' && lineSource.includes('pptx-preview-pane__page-frame'))
      || (value === 'text-black' && lineSource.includes('pptx-preview-pane__slide-content')),
  ),
  exception(
    'internal/flower_ui/src/chat/markdown/flowerAnswerExport.ts',
    'media',
    'Standalone printable HTML owns its static paper palette without application styles.',
    ({ value, source, offset, lineSource }) => ['#25262a', '#fff', '#385c89', '#f5f5f6', '#e5e5e8', '#ddd', '#62636b', '#e8e8eb', '#74757d'].includes(value.toLowerCase())
      && isInsideNamedFunction(source, offset, 'flowerAnswerHTML')
      && lineSource.includes("+ 'body{max-width:760px;"),
  ),
  exception(
    'internal/flower_ui/src/icons/redi-icon.css',
    'brand',
    'Redi uses the approved light and dark brand artwork.',
    ({ lineSource, value }) => /^\s*--redi-(ink|screen|signal):/u.test(lineSource)
      && ['#292c33', '#fff', '#5361db', '#f0eeea', '#a7b2ff'].includes(value.toLowerCase()),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/file-preview/rendererRegistry.tsx',
    'media',
    'Video preview letterboxing stays black for faithful media presentation.',
    ({ value, source, offset }) => value === 'bg-black' && isInsideNamedFunction(source, offset, 'renderVideoPreview'),
  ),
  exception(
    'internal/flower_ui/src/preview/preview.css',
    'media',
    'The workbook renderer retains its paper canvas independently of application chrome.',
    ({ value, source, offset, lineSource }) => value === 'white'
      && cssBlockSelector(source, offset) === '.flower-delimited-canvas'
      && /\bbackground\s*:\s*white\s*;/u.test(lineSource),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/widgets/PdfPreviewPane.tsx',
    'media',
    'Rendered PDF pages retain a paper-white canvas independent of application chrome.',
    ({ value, lineSource }) => value === 'bg-white' && lineSource.includes('pdf-preview-pane__page-frame'),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/widgets/TerminalPanel.tsx',
    'terminal',
    'The xterm fallback palette is used only before the selected terminal theme resolves.',
    ({ value, lineSource }) => ['#1e1e1e', '#c9d1d9'].includes(value.toLowerCase())
      && lineSource.includes('terminalTheme'),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/widgets/TerminalSettingsDialog.tsx',
    'terminal',
    'The terminal theme preview renders the selected ANSI black and white palette entries as user-inspectable swatches.',
    ({ value, source, offset, lineSource }) => ['black', 'white'].includes(value.toLowerCase())
      && /props\.colors\.(?:black|white)\b/u.test(lineSource)
      && isInsideNamedFunction(source, offset, 'TerminalThemePreview'),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/widgets/TerminalSessionRuntime.tsx',
    'terminal',
    'The detached xterm runtime fallback is used only before terminal theme colors resolve.',
    ({ value, lineSource }) => ['#1e1e1e', '#c9d1d9'].includes(value.toLowerCase())
      && /terminal(?:Background|Foreground)/u.test(lineSource),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/widgets/GitCommitGraph.tsx',
    'diagram',
    'Git graph lanes use a stable categorical palette to preserve lane identity.',
    ({ lineSource }) => lineSource.includes("'rgb(") || lineSource.includes("'color-mix(in srgb, rgb("),
  ),
  exception(
    'internal/envapp/ui_src/src/ui/workbench/workbenchInitialCanvasPreset.ts',
    'persisted',
    'Initial annotation and background colors are serialized user-canvas data.',
    ({ lineSource }) => /^\s*(?:color|fill):/u.test(lineSource),
  ),
  exception(
    'internal/flower_ui/src/styles/flower.css',
    'brand',
    'Redi directory references retain the product directory marker color.',
    ({ value, source, offset }) => value.toLowerCase() === '#f2bd62'
      && cssBlockSelector(source, offset).includes('.flower-composer-reference-option[data-kind=\'directory\']'),
  ),
]);

function normalizePath(value) {
  return value.split(path.sep).join('/');
}

function lineDetails(source, offset) {
  const lineNumber = source.slice(0, offset).split('\n').length;
  const lineStart = source.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const nextBreak = source.indexOf('\n', offset);
  const lineEnd = nextBreak === -1 ? source.length : nextBreak;
  return { lineNumber, lineSource: source.slice(lineStart, lineEnd) };
}

function isProductionSource(relativePath) {
  const normalized = normalizePath(relativePath);
  return PRODUCT_SOURCE_EXTENSIONS.has(path.extname(normalized))
    && !TEST_SOURCE_PATTERN.test(normalized);
}

function walkProductSources(repositoryRoot, relativeDirectory, files) {
  const absoluteDirectory = path.join(repositoryRoot, relativeDirectory);
  if (!fs.existsSync(absoluteDirectory)) return;
  const entries = fs.readdirSync(absoluteDirectory, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    const relativePath = normalizePath(path.join(relativeDirectory, entry.name));
    if (entry.isDirectory()) {
      walkProductSources(repositoryRoot, relativePath, files);
    } else if (entry.isFile() && isProductionSource(relativePath)) {
      files.push(relativePath);
    }
  }
}

export function listThemeColorSourceFiles(
  repositoryRoot = defaultRepositoryRoot,
  sourceRoots = PRODUCT_SOURCE_ROOTS,
) {
  const files = [];
  for (const sourceRoot of sourceRoots) {
    walkProductSources(repositoryRoot, sourceRoot, files);
  }
  return files;
}

function isAllowedColor(context, exceptions) {
  return exceptions.some((entry) => (
    entry.pathname === context.filePath && entry.accepts(context)
  ));
}

function maskSourceComments(source) {
  const chars = [...source];
  let state = 'code';
  for (let index = 0; index < chars.length; index += 1) {
    const current = chars[index];
    const next = chars[index + 1];

    if (state === 'line-comment') {
      if (current === '\n') state = 'code';
      else chars[index] = ' ';
      continue;
    }
    if (state === 'block-comment') {
      if (current === '*' && next === '/') {
        chars[index] = ' ';
        chars[index + 1] = ' ';
        index += 1;
        state = 'code';
      } else if (current !== '\n') {
        chars[index] = ' ';
      }
      continue;
    }
    if (state === 'single-quote' || state === 'double-quote' || state === 'template') {
      if (current === '\\') {
        index += 1;
        continue;
      }
      if (
        (state === 'single-quote' && current === "'")
        || (state === 'double-quote' && current === '"')
        || (state === 'template' && current === '`')
      ) {
        state = 'code';
      }
      continue;
    }
    if (current === '/' && next === '/') {
      chars[index] = ' ';
      chars[index + 1] = ' ';
      index += 1;
      state = 'line-comment';
    } else if (current === '/' && next === '*') {
      chars[index] = ' ';
      chars[index + 1] = ' ';
      index += 1;
      state = 'block-comment';
    } else if (current === "'") {
      state = 'single-quote';
    } else if (current === '"') {
      state = 'double-quote';
    } else if (current === '`') {
      state = 'template';
    }
  }
  return chars.join('');
}

function fixedColorMatches(source) {
  const matches = [];
  const scannableSource = maskSourceComments(source);
  for (const pattern of [RAW_COLOR_PATTERN, NAMED_COLOR_PATTERN, FIXED_TAILWIND_PATTERN]) {
    pattern.lastIndex = 0;
    for (const match of scannableSource.matchAll(pattern)) {
      const offset = match.index ?? 0;
      const value = source.slice(offset, offset + match[0].length);
      if (value.includes('${string}')) {
        continue;
      }
      if (/^(?:hsla?|rgba?|oklch|oklab|lab|lch)\(/iu.test(value) && value.includes('var(')) {
        continue;
      }
      matches.push({ offset, value });
    }
  }
  return matches.sort((left, right) => left.offset - right.offset);
}

export function findThemeColorViolations(
  source,
  filePath = 'source',
  exceptions = THEME_COLOR_EXCEPTIONS,
) {
  const violations = [];
  for (const match of fixedColorMatches(source)) {
    const details = lineDetails(source, match.offset);
    const context = {
      filePath: normalizePath(filePath),
      value: match.value,
      source,
      offset: match.offset,
      lineNumber: details.lineNumber,
      lineSource: details.lineSource,
    };
    if (isAllowedColor(context, exceptions)) continue;
    violations.push(
      `${context.filePath}:${context.lineNumber}: replace ${context.value} with a semantic theme token or add a precise owner/path/use exception`,
    );
  }
  return violations;
}

export function checkThemeColorSources({
  repositoryRoot = defaultRepositoryRoot,
  sourceRoots = PRODUCT_SOURCE_ROOTS,
  exceptions = THEME_COLOR_EXCEPTIONS,
} = {}) {
  const violations = [];
  for (const relativePath of listThemeColorSourceFiles(repositoryRoot, sourceRoots)) {
    const source = fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8');
    violations.push(...findThemeColorViolations(source, relativePath, exceptions));
  }
  return violations;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const violations = checkThemeColorSources();
  if (violations.length > 0) {
    process.stderr.write(`${violations.join('\n')}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write('Theme color source contract passed.\n');
  }
}
