import { renderGitPatchLine, type GitPatchRenderedLine } from './gitPatch';

type Scope = 'result' | 'patch' | 'mutations' | 'file' | 'other';
type Frame = { scope: Scope; array: boolean; key?: string; name?: string; truncated?: boolean; hasDiff?: boolean };
type StringToken = { kind: 'key' | 'name' | 'diff' | 'skip'; pending: string; escape: string };
export type EditDiffCursor = {
  frames: Frame[];
  token?: StringToken;
  position: { oldLine: number; newLine: number };
};
export type RetainedDiffFile = { name?: string; truncated?: boolean; lines: GitPatchRenderedLine[] };

function childScope(parent: Frame | undefined, array: boolean, tool: string): Scope {
  if (!parent && !array) return 'result';
  if (parent?.scope === 'result' && parent.key === 'data' && !array) return tool === 'file_write' ? 'file' : 'patch';
  if (parent?.scope === 'patch' && parent.key === 'mutations' && array) return 'mutations';
  if (parent?.scope === 'mutations' && !array) return 'file';
  return 'other';
}

function stringKind(frame: Frame | undefined): StringToken['kind'] {
  if (frame && !frame.array && frame.key === undefined) return 'key';
  if (frame?.scope === 'file' && frame.key === 'unified_diff') return 'diff';
  if (frame?.scope === 'file' && frame.key === 'display_name') return 'name';
  return 'skip';
}

export function retainedEditDiff(source: string, tool: string, more: boolean, previous?: EditDiffCursor) {
  const frames = previous?.frames.map(frame => ({ ...frame })) ?? [];
  let token = previous?.token && { ...previous.token };
  let position = { ...(previous?.position ?? { oldLine: 1, newLine: 1 }) };
  const files = new Map<Frame, GitPatchRenderedLine[]>();
  const addLine = (frame: Frame, text: string, at = position) => {
    const lines = files.get(frame) ?? [];
    lines.push(renderGitPatchLine(text.replace(/\r$/u, ''), lines.length, at));
    files.set(frame, lines);
    frame.hasDiff = true;
  };
  for (const character of source) {
    const frame = frames.at(-1);
    if (token) {
      let decoded = character;
      if (token.escape) {
        token.escape += character;
        if (token.escape.startsWith('\\u') && token.escape.length < 6) continue;
        decoded = JSON.parse(`"${token.escape}"`);
        token.escape = '';
      } else if (character === '\\') {
        token.escape = character;
        continue;
      } else if (character === '"') {
        if (frame && token.kind === 'key') frame.key = token.pending;
        if (frame && token.kind === 'name') frame.name = token.pending;
        if (frame && token.kind === 'diff' && token.pending) addLine(frame, token.pending);
        token = undefined;
        continue;
      }
      if (frame && token.kind === 'diff' && decoded === '\n') {
        addLine(frame, token.pending);
        token.pending = '';
      } else if (token.kind !== 'skip') token.pending += decoded;
      continue;
    }
    if (character === '{' || character === '[') {
      const array = character === '[';
      frames.push({ scope: childScope(frame, array, tool), array });
    } else if (character === '}' || character === ']') {
      if (frame?.scope === 'file' && frame.name && !frame.hasDiff) files.set(frame, []);
      frames.pop();
    } else if (character === ',' && frame) frame.key = undefined;
    else if (character === '"') {
      token = { kind: stringKind(frame), pending: '', escape: '' };
      if (token.kind === 'diff') position = { oldLine: 1, newLine: 1 };
    } else if (character === 't' && frame?.scope === 'file' && frame.key === 'truncated') frame.truncated = true;
  }
  const current = frames.at(-1);
  if (current && token?.kind === 'diff' && token.pending && (!more || !files.has(current))) {
    addLine(current, token.pending, { ...position });
  }
  return {
    files: Array.from(files, ([frame, lines]): RetainedDiffFile => ({ name: frame.name, truncated: frame.truncated, lines })),
    cursor: { frames, token, position },
  };
}
