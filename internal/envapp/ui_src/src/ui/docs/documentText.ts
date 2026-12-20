export const bytes = (text: string) => new TextEncoder().encode(text).length;

export type ReviewPart = { before: string; after?: string; title?: boolean };
export type Exchange = { request: string; reply: string; ask: boolean };

// Keep the most recent complete pairs. Only this scope's conversation is sent.
export function recentTurns(turns: Exchange[]): Exchange[] {
  let size = 0;
  let start = turns.length;
  while (start > 0 && start > turns.length - 6) {
    const turn = turns[start - 1];
    size += bytes(turn.request) + bytes(turn.reply);
    if (size > 96 * 1024) break;
    start--;
  }
  return turns.slice(start);
}

// Only editor drafts and independent copies are assembled here. Publishing a
// stored proposal uses the same indices and immutable inputs on the Runtime.
export function reviewedContent(base: { title: string; markdown: string }, parts: ReviewPart[], selected: number[]) {
  const title = parts[0]?.title && selected.includes(0) ? (parts[0].after ?? base.title) : base.title;
  const markdown = parts.some((part) => !part.title) ? reviewedMarkdown(parts, selected) : base.markdown;
  return { title, markdown };
}

export function reviewedMarkdown(parts: ReviewPart[], selected: number[]) {
  const included = new Set(selected);
  return parts.map((p, i) => (p.title ? '' : included.has(i) ? (p.after ?? p.before) : p.before)).join('');
}
