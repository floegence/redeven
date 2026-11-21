export function parseSupportedWebServiceTarget(raw: string, absoluteOnly = false): URL | null {
  const value = raw.trim();
  if (!value) return null;
  let candidate = value;
  if (!/^https?:\/\//iu.test(candidate)) {
    if (absoluteOnly) return null;
    candidate = /^:?\d+(?:[/?#]|$)/u.test(value) ? `localhost:${value.replace(/^:/u, '')}` : value;
    candidate = `http://${candidate}`;
  }
  if (absoluteOnly) {
    const authority = /^https?:\/\/([^/?#]+)/iu.exec(candidate)?.[1];
    if (/[\\\s\p{Cc}]/u.test(candidate) || !authority || !/^(?:localhost|\[::1\]|127(?:\.(?:0|[1-9]\d{0,2})){3})(?::\d+)?$/iu.test(authority)) return null;
  }
  try {
    const url = new URL(candidate);
    if (url.username || url.password || url.port === '0') return null;
    return /^(?:localhost|\[::1\]|127(?:\.\d+){3})$/iu.test(url.hostname) ? url : null;
  } catch { return null; }
}
