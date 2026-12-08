import { isFilePreviewLocation, type FilePreviewLocation } from '../../../../desktop/src/shared/filePreviewLocation';
export type { FilePreviewLocation };
export type FileLinkTarget = Readonly<{ path: string; location?: FilePreviewLocation; literalPath?: string }>;

export function fragmentLocation(fragment: string): FilePreviewLocation | undefined {
  if (!fragment) return undefined;
  const match = /^L(\d+)(?:C(\d+)|-L(\d+))?$/.exec(fragment);
  const location = match ? { line: Number(match[1]), ...(match[2] && { column: Number(match[2]) }), ...(match[3] && { endLine: Number(match[3]) }) } : { heading: fragment };
  return isFilePreviewLocation(location) ? location : undefined;
}

export function flowerMarkdownFilePath(source: string, workingDirectory: string): string | undefined {
  if (!source || /[\\\p{Cc}]/u.test(source) || source.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(source)) return undefined;
  const path = source.startsWith('/') ? source : workingDirectory.startsWith('/') ? `${workingDirectory}/${source}` : '';
  if (!path) return undefined;
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return `/${parts.join('/')}`;
}

export function resolveFileLinkTarget(href: string, directory: string): FileLinkTarget | undefined {
  const hash = href.indexOf('#');
  const rawPath = (hash < 0 ? href : href.slice(0, hash)).split('?', 1)[0];
  try {
    const suffix = hash < 0 && /:(\d+)(?::(\d+))?$/.exec(rawPath);
    const path = flowerMarkdownFilePath(decodeURIComponent(suffix ? rawPath.slice(0, suffix.index) : rawPath), directory);
    if (!path) return undefined;
    if (suffix) {
      const location = { line: Number(suffix[1]), ...(suffix[2] && { column: Number(suffix[2]) }) };
      if (!isFilePreviewLocation(location)) return undefined;
      return { path, location, literalPath: path + suffix[0] };
    }
    const fragment = hash < 0 ? '' : decodeURIComponent(href.slice(hash + 1));
    const location = fragmentLocation(fragment);
    if (fragment && !location) return undefined;
    return location ? { path, location } : { path };
  } catch { return undefined; }
}

export async function selectFileLinkTarget(target: FileLinkTarget, checkLiteral: (path: string) => Promise<void>): Promise<FileLinkTarget> {
  if (!target.literalPath) return target;
  try {
    await checkLiteral(target.literalPath);
    return { path: target.literalPath };
  } catch (error) {
    const cause = error instanceof Error && error.cause ? error.cause : error;
    if (!cause || typeof cause !== 'object' || !(['code', 'status'] as const).some(key => key in cause && [404, 'ENOENT', 'NOT_FOUND'].includes(Reflect.get(cause, key)))) throw error;
    return { path: target.path, location: target.location };
  }
}
