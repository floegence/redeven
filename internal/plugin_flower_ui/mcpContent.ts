export type MCPDraftContent = Readonly<{ title: string; content: string; files: readonly File[] }>;
const maximumText = 64_000;
const maximumFile = 10 << 20;
const maximumTotal = 16 << 20;

/** Protocol content stays attributed input. It is never inserted as canonical
 * assistant history, executable HTML, a system instruction, or an ambient URL. */
export function readMCPDraftContent(response: unknown, source: { title: string; kind: 'resources' | 'prompts'; parameters: Record<string, string> }, limitMessage: string): MCPDraftContent {
  const files: File[] = [];
  const parts = [`${source.title}\n${JSON.stringify(source.parameters)}`];
  let textLength = parts[0].length;
  let total = 0;
  const object = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid MCP content.');
    return value as Record<string, unknown>;
  };
  const text = (value: unknown) => {
    if (typeof value !== 'string') throw new Error('Invalid MCP text content.');
    textLength += value.length;
    if (textLength > maximumText) throw new Error(limitMessage);
    parts.push(value);
  };
  const binary = (data: unknown, mime: unknown, uri?: unknown) => {
    if (typeof data !== 'string' || typeof mime !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/u.test(mime) || data.length > Math.ceil(maximumFile / 3) * 4 || files.length >= 16) throw new Error(limitMessage);
    const raw = atob(data);
    if (raw.length > maximumFile || (total += raw.length) > maximumTotal) throw new Error(limitMessage);
    const ext: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'application/pdf': 'pdf', 'application/json': 'json', 'text/plain': 'txt' };
    const name = typeof uri === 'string' && uri.split('/').at(-1)?.split(/[?#]/u)[0] || `mcp-content-${files.length + 1}.${ext[mime] ?? 'bin'}`;
    const file = new File([Uint8Array.from(raw, value => value.charCodeAt(0))], name.replace(/[\\/\u0000-\u001f]/gu, '_').slice(0, 160), { type: mime });
    files.push(file);
    text(`[${file.name}; ${mime}; ${file.size} bytes]`);
  };
  const resource = (value: unknown) => {
    const item = object(value);
    if (typeof item.uri !== 'string') throw new Error('Invalid MCP resource identity.');
    text(`Resource: ${item.uri}`);
    if (typeof item.text === 'string' && item.blob === undefined) text(item.text);
    else if (item.text === undefined && typeof item.blob === 'string') binary(item.blob, item.mimeType ?? 'application/octet-stream', item.uri);
    else throw new Error('Invalid MCP resource content.');
  };
  const result = object(response);
  if (source.kind === 'resources') {
    if (!Array.isArray(result.contents)) throw new Error('Invalid MCP resource response.');
    for (const item of result.contents) resource(item);
  } else {
    if (!Array.isArray(result.messages)) throw new Error('Invalid MCP prompt response.');
    if (result.description) text(result.description);
    for (const value of result.messages) {
      const message = object(value);
      if (message.role !== 'user' && message.role !== 'assistant') throw new Error('Invalid MCP prompt role.');
      text(`Prompt message (${message.role}):`);
      const content = object(message.content);
      if (content.type === 'text') text(content.text);
      else if (content.type === 'image' || content.type === 'audio') binary(content.data, content.mimeType);
      else if (content.type === 'resource') resource(content.resource);
      else if (content.type === 'resource_link') { text(`Resource link: ${content.uri}`); if (content.description) text(content.description); }
      else throw new Error('Unsupported MCP prompt content.');
    }
  }
  return { title: source.title, content: parts.join('\n\n'), files };
}
