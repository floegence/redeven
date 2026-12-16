export interface FileBrowserPathSegment {
  name: string;
  path: string;
}

export interface FileBrowserPathLayoutOptions {
  containerWidth: number;
  segments: FileBrowserPathSegment[];
  segmentWidths: number[];
  separatorWidth: number;
  ellipsisWidth: number;
  currentSegmentMinWidth?: number;
}

export interface FileBrowserPathLayoutResult {
  visible: FileBrowserPathSegment[];
  collapsed: FileBrowserPathSegment[];
  shouldCollapse: boolean;
}

export const FILE_BROWSER_PATH_CURRENT_MIN_WIDTH = 96;
export const FILE_BROWSER_WORKSPACE_INLINE_MIN_WIDTH = 768;

export function buildFileBrowserPathSegments(path: string, rootLabel: string): FileBrowserPathSegment[] {
  const parts = path.split('/').filter(Boolean);
  const result: FileBrowserPathSegment[] = [{ name: rootLabel, path: '/' }];

  let currentPath = '';
  for (const part of parts) {
    currentPath += `/${part}`;
    result.push({ name: part, path: currentPath });
  }

  return result;
}

export function resolveFileBrowserPathLayout(options: FileBrowserPathLayoutOptions): FileBrowserPathLayoutResult {
  const { containerWidth, segments, segmentWidths, separatorWidth, ellipsisWidth } = options;
  const currentSegmentMinWidth = Math.max(0, options.currentSegmentMinWidth ?? FILE_BROWSER_PATH_CURRENT_MIN_WIDTH);

  const full = { visible: segments, collapsed: [], shouldCollapse: false };
  if (segments.length <= 2 || containerWidth <= 0 || segmentWidths.length !== segments.length || segmentWidths.some(width => width <= 0)) return full;
  let remaining = containerWidth - segmentWidths[0] - separatorWidth - currentSegmentMinWidth;
  let start = segments.length - 1;
  for (let index = start - 1; index > 0; index--) {
    remaining -= separatorWidth + segmentWidths[index];
    if (remaining < 0) break;
    if (index === 1) return full;
    if (remaining >= separatorWidth + ellipsisWidth) start = index;
  }
  return { visible: [segments[0], ...segments.slice(start)], collapsed: segments.slice(1, start), shouldCollapse: true };
}

export function resolveFileBrowserToolbarLayout(width: number): 'inline' | 'stacked' {
  return width > 0 && width < FILE_BROWSER_WORKSPACE_INLINE_MIN_WIDTH ? 'stacked' : 'inline';
}
