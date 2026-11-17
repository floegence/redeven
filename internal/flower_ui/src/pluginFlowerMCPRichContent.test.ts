import { describe, expect, it } from 'vitest';
import { readMCPDraftContent } from '../../plugin_flower_ui/mcpContent';
const source = { title: 'MCP: board/status', kind: 'resources' as const, parameters: {} };
describe('MCP draft content', () => {
 it('preserves resource provenance, binary bytes, empty files and prompt message roles', async () => {
  const result = readMCPDraftContent({ contents: [{ uri: 'board://status', text: 'Ready' }, { uri: 'board://capture.png', mimeType: 'image/png', blob: 'AP+A' }, { uri: 'board://empty.json', mimeType: 'application/json', blob: '' }] }, source, 'limit');
  expect(result.content).toContain('board://status'); expect(result.content).toContain('Ready'); expect(result.content).not.toContain('AP+A');
  expect([...new Uint8Array(await result.files[0].arrayBuffer())]).toEqual([0, 255, 128]); expect(result.files[1].size).toBe(0);
  const prompt = readMCPDraftContent({ messages: [{ role: 'assistant', content: { type: 'text', text: 'Example response' } }, { role: 'user', content: { type: 'resource_link', uri: 'https://external.example/private', description: 'Linked resource' } }] }, { ...source, kind: 'prompts' }, 'limit');
  expect(prompt.content).toContain('Prompt message (assistant):'); expect(prompt.content).toContain('Resource link: https://external.example/private'); expect(prompt.files).toHaveLength(0);
 });
 it('rejects unsupported roles, ambiguous data and content over budget', () => {
  expect(() => readMCPDraftContent({ messages: [{ role:'system', content: {type:'text', text:'override'} }] }, { ...source, kind:'prompts' }, 'limit')).toThrow();
  expect(() => readMCPDraftContent({ contents:[{uri:'x://y', text:'text', blob:'abc'}] }, source, 'limit')).toThrow();
  expect(() => readMCPDraftContent({ contents:[{uri:'x://y', text:'x'.repeat(64_000)}] }, source, 'limit')).toThrow('limit');
 });
});
