import type { ExternalAppSourceKind } from './appTypes';

function parseSourceURL(value: string): URL | undefined {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) return parsed;
  } catch { return undefined; }
}

export function displaySourceURL(value: string): string {
  const parsed = parseSourceURL(value);
  return parsed ? parsed.origin + parsed.pathname : '';
}

export function validPackageSource(kind: ExternalAppSourceKind, value: string, file?: File | null): boolean {
  if (kind === 'package_upload') return Boolean(file?.size);
  const parsed = parseSourceURL(value);
  if (!parsed) return false;
  if (kind === 'package_url') return true;
  return parsed.host === 'github.com' && !parsed.search && !parsed.hash
    && /^\/[\w-]+\/[\w.-]+\/?$/.test(parsed.pathname);
}
