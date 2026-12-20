export const bytes = (text: string) => new TextEncoder().encode(text).length;

export type ReviewPart = { before: string; after?: string; title?: boolean };
export type Exchange = { request: string; reply: string; ask: boolean };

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
