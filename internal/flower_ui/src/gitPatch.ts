import { hasMeaningfulGitPatchText, normalizeGitPatchText } from './gitPatchText';

export type GitPatchRenderedLineKind = 'add' | 'del' | 'context' | 'meta';

export type GitPatchRenderedLine = {
  key: string;
  text: string;
  oldLine: number | null;
  newLine: number | null;
  kind: GitPatchRenderedLineKind;
};

export type GitPatchRenderSnapshot = Readonly<{
  renderedLines: GitPatchRenderedLine[];
  additions: number;
  deletions: number;
}>;

export const GIT_PATCH_PREVIEW_LINES = 220;

const GIT_PATCH_RENDER_CACHE_LIMIT = 200;
const gitPatchRenderCache = new Map<string, GitPatchRenderSnapshot>();

function normalizeGitPatchCacheKey(patchText: string): string {
  return hasMeaningfulGitPatchText(patchText) ? normalizeGitPatchText(patchText) : '';
}

function pruneGitPatchRenderCache(): void {
  if (gitPatchRenderCache.size <= GIT_PATCH_RENDER_CACHE_LIMIT) return;
  const oldestKey = gitPatchRenderCache.keys().next().value;
  if (typeof oldestKey === 'string') {
    gitPatchRenderCache.delete(oldestKey);
  }
}

export function renderGitPatchLine(text: string, index: number, position: { oldLine: number; newLine: number }): GitPatchRenderedLine {
  let kind: GitPatchRenderedLineKind = 'meta';
  let oldLine = null;
  let newLine = null;
  if (text.startsWith('@@')) {
    const match = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(text);
    if (match) {
      position.oldLine = Number(match[1]);
      position.newLine = Number(match[2]);
    }
  } else if (text.startsWith('+') && !text.startsWith('+++')) {
    kind = 'add';
    newLine = position.newLine++;
  } else if (text.startsWith('-') && !text.startsWith('---')) {
    kind = 'del';
    oldLine = position.oldLine++;
  } else if (text.startsWith(' ')) {
    kind = 'context';
    oldLine = position.oldLine++;
    newLine = position.newLine++;
  }
  return { key: `${index}:${kind}`, text, oldLine, newLine, kind };
}

export function getGitPatchRenderSnapshot(patchText: string): GitPatchRenderSnapshot {
  const cacheKey = normalizeGitPatchCacheKey(patchText);
  if (!cacheKey) {
    return {
      renderedLines: [],
      additions: 0,
      deletions: 0,
    };
  }
  const cached = gitPatchRenderCache.get(cacheKey);
  if (cached) return cached;

  const position = { oldLine: 1, newLine: 1 };
  const rendered = cacheKey.split('\n').map((text, index) => renderGitPatchLine(text, index, position));
  const snapshot: GitPatchRenderSnapshot = {
    renderedLines: rendered,
    additions: rendered.filter(line => line.kind === 'add').length,
    deletions: rendered.filter(line => line.kind === 'del').length,
  };
  gitPatchRenderCache.set(cacheKey, snapshot);
  pruneGitPatchRenderCache();
  return snapshot;
}

export function parseGitPatchRenderedLines(patchText: string): GitPatchRenderedLine[] {
  return getGitPatchRenderSnapshot(patchText).renderedLines;
}

export function summarizeGitPatchRenderedLines(patchText: string): Readonly<{
  additions: number;
  deletions: number;
}> {
  const snapshot = getGitPatchRenderSnapshot(patchText);
  return {
    additions: snapshot.additions,
    deletions: snapshot.deletions,
  };
}

export function formatGitPatchLineNumber(value: number | null): string {
  if (!Number.isFinite(value)) return '';
  return String(value);
}

export function gitPatchPreviewLineClass(line: string): string {
  if (!line) return 'text-foreground';
  if (line.startsWith('+') && !line.startsWith('+++')) return 'text-[var(--redeven-status-success-foreground)]';
  if (line.startsWith('-') && !line.startsWith('---')) return 'text-[var(--redeven-status-error-foreground)]';
  if (line.startsWith('@@') || line.startsWith('diff --git ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
    return 'text-muted-foreground';
  }
  return 'text-foreground';
}

export function gitPatchRenderedLineClass(line: GitPatchRenderedLine): string {
  switch (line.kind) {
    case 'add':
      return 'border-l-[2px] border-l-[var(--redeven-status-success)] bg-[var(--redeven-status-success-soft)]';
    case 'del':
      return 'border-l-[2px] border-l-[var(--redeven-status-error)] bg-[var(--redeven-status-error-soft)]';
    case 'meta':
      return 'border-l-[2px] border-l-muted-foreground/30 bg-muted/55';
    case 'context':
    default:
      return 'border-l-[2px] border-l-transparent bg-background/92';
  }
}

export function gitFileDisplayName(pathValue: string | undefined): string {
  const fullPath = String(pathValue ?? '').trim();
  if (!fullPath) return '(unknown)';
  const lastSlash = fullPath.lastIndexOf('/');
  return lastSlash >= 0 ? fullPath.slice(lastSlash + 1) : fullPath;
}
