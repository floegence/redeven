import { parse, patch } from '@decimalturn/toml-patch';
import type { ContainerServiceConfigurationKind } from '../../services/containerResourcesApi';

const proxyKeys = {
  httpProxy: { docker: 'http-proxy', podman: 'HTTP_PROXY' },
  httpsProxy: { docker: 'https-proxy', podman: 'HTTPS_PROXY' },
  noProxy: { docker: 'no-proxy', podman: 'NO_PROXY' },
} as const;
export type EngineProxyField = keyof typeof proxyKeys;
const fields = Object.keys(proxyKeys) as EngineProxyField[];
type Configuration = Record<string, unknown>;

function isObject(value: unknown): value is Configuration {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readDocument(format: ContainerServiceConfigurationKind, content: string): Configuration | null {
  try {
    const document: unknown = format === 'toml' ? parse(content) : JSON.parse(content);
    return isObject(document) ? document : null;
  } catch {
    return null;
  }
}

// The server reads Docker's proxies object and Podman's case-insensitive engine.env.
// Keep the document authoritative, including comments and unrelated environment entries.
export function engineConfiguration(format: ContainerServiceConfigurationKind, content: string) {
  const document = readDocument(format, content);
  if (!document) return null;
  if (format === 'toml') {
    const engine = document.engine ?? {};
    if (!isObject(engine)) return null;
    const entries = engine.env ?? [];
    if (!Array.isArray(entries) || !entries.every(value => typeof value === 'string')) return null;
    const keyOf = (line: string) => line.split('=', 1)[0].trim().toUpperCase();
    const values = new Map<string, string>();
    for (const entry of entries) {
      const equals = entry.indexOf('=');
      if (equals >= 0) values.set(keyOf(entry), entry.slice(equals + 1));
    }
    const read = (field: EngineProxyField) => values.get(proxyKeys[field].podman) ?? '';
    const write = (field: EngineProxyField, value: string) => {
      const name = proxyKeys[field].podman;
      const env = entries.filter(line => keyOf(line) !== name);
      if (value) env.push(`${name}=${value}`);
      return patch(content, { ...document, engine: { ...engine, env } });
    };
    return { read, write };
  }
  const proxies = document.proxies ?? {};
  if (!isObject(proxies) || fields.some(field => typeof (proxies[proxyKeys[field].docker] ?? '') !== 'string')) return null;
  const read = (field: EngineProxyField) => String(proxies[proxyKeys[field].docker] ?? '');
  const write = (field: EngineProxyField, value: string) => {
    const updated = { ...proxies };
    if (value) updated[proxyKeys[field].docker] = value;
    else delete updated[proxyKeys[field].docker];
    const result: Configuration = { ...document, proxies: updated };
    if (!Object.keys(updated).length) delete result.proxies;
    return `${JSON.stringify(result, null, 2)}\n`;
  };
  return { read, write };
}

// Only a bare endpoint can be shown in review. Preserve explicit default ports,
// which URL.host would otherwise drop, and never echo user info or URL suffixes.
function proxyTarget(value: string): string {
  const endpoint = /^https?:\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?\/?$/i.exec(value);
  if (!endpoint) return '';
  const [, host, port] = endpoint;
  if (port && Number(port) === 0) return '';
  if (!host.startsWith('[') && (host.length > 253 || host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))) return '';
  try {
    const url = new URL(value);
    return port ? `${url.hostname}:${Number(port)}` : url.hostname;
  } catch {
    return '';
  }
}

export function changedConfigurationKeys(format: ContainerServiceConfigurationKind, original: string, content: string) {
  const before = readDocument(format, original) ?? {};
  const after = readDocument(format, content) ?? {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed = [...keys].filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  const base = engineConfiguration(format, original);
  const next = engineConfiguration(format, content);
  if (base && next) {
    for (const field of fields) {
      const value = next.read(field);
      if (base.read(field) === value) continue;
      const key = format === 'toml' ? proxyKeys[field].podman : proxyKeys[field].docker;
      const target = field === 'noProxy' ? '' : proxyTarget(value);
      changed.push(target ? `${key} · ${target}` : key);
    }
  }
  return changed;
}
