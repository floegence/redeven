import { diffChars } from 'diff';
import * as Y from 'yjs';
import type { Content, Snapshot } from './workspace';

export type Role = 'owner' | 'editor' | 'commenter' | 'viewer';
export type Person = { id: string; name?: string; owner?: boolean };
export type Cursor = { cells?: string; start: number; end: number; revision: number };
export type Peer = Person & { session: string; role: Role; cursor?: Cursor };
export type Roster = { self: Person; peers: Peer[] };
export type Splice = { from: number; to: number; text: string };

// Both the source editor and Y.Text use UTF-16. diffChars keeps surrogate
// pairs intact. Expensive replacements go through the existing comparison UI.
export function splices(before: string, after: string): Splice[] | undefined {
  if (before === after) return [];
  const chunks = diffChars(before, after, { maxEditLength: 2048, timeout: 30 });
  if (!chunks) return;
  const edits: Splice[] = [];
  let at = 0;
  for (const c of chunks) {
    if (!c.added && !c.removed) {
      at += c.value.length;
      continue;
    }
    if (edits.at(-1)?.to !== at) edits.push({ from: at, to: at, text: '' });
    const op = edits.at(-1)!;
    if (c.added) op.text += c.value;
    else {
      at += c.value.length;
      op.to = at;
    }
  }
  return edits;
}
export function mapOffset(edits: Splice[], pos: number, right = true) {
  let delta = 0;
  for (const e of edits) {
    if (pos < e.from || (!right && pos === e.from)) break;
    if (pos < e.to) return e.from + delta + (right ? e.text.length : 0);
    delta += e.text.length - (e.to - e.from);
  }
  return pos + delta;
}

// Move a pending comment only through edits outside its selection. A
// changed or removed quotation needs a fresh selection from the author.
export function moveQuote(before: string, after: string, offset: number, quote: string) {
  const edits = splices(before, after);
  if (!edits || !before.startsWith(quote, offset) || edits.some((e) => e.from < offset + quote.length && e.to > offset))
    return;
  const moved = mapOffset(edits, offset);
  return after.startsWith(quote, moved) ? moved : undefined;
}

// A typed name is plain text. Only an intact occurrence picked from the
// directory may encode a recipient, even when the name appears twice.
export type CommentTag = { start: number; label: string; id: string };
export function moveTags(before: string, after: string, tags: CommentTag[]) {
  if (!tags.length) return [];
  const edits = splices(before, after);
  if (!edits) return [];
  return tags.flatMap(({ start, label, id }) => {
    if (edits.some((e) => e.from < start + label.length && e.to > start)) return [];
    const pos = mapOffset(edits, start);
    if (!after.startsWith(label, pos) || /^[\p{L}\p{M}\p{N}_]/u.test(after.slice(pos + label.length))) return [];
    return [{ start: pos, label, id }];
  });
}
export function commentBody(value: string, tags: CommentTag[]) {
  let end = 0,
    result = '';
  for (const { start, label, id } of tags) {
    if (start < end || !value.startsWith(label, start)) continue;
    result += value.slice(end, start) + '[' + label + '](#member/' + id + ')';
    end = start + label.length;
  }
  return (result + value.slice(end)).trim();
}

// The Runtime serializes revisions. Rebuild both Yjs branches from that exact
// common ancestor so neither a browser nor a relay has to persist binary state.
// Client IDs are local to this isolated merge and order same-position inserts
// after the acknowledged edit. Never send deleted content to new members.
export function mergeBody(base: string, local: string, remote: string) {
  if (local === remote || local === base) return remote;
  if (remote === base) return local;
  const mine = splices(base, local),
    theirs = splices(base, remote);
  if (!mine || !theirs) return;
  const distinct: Splice[] = [];
  for (const a of mine) {
    let duplicate = false;
    for (const b of theirs) {
      if (a.from === b.from && a.to === b.to && a.text === b.text) {
        duplicate = true;
        break;
      }
      if ((a.from < b.to && b.from < a.to) || (a.from === b.from && (a.to !== a.from || b.to !== b.from))) return;
    }
    if (!duplicate) distinct.push(a);
  }
  const seed = new Y.Doc();
  seed.clientID = 1;
  seed.getText('body').insert(0, base);
  const state = Y.encodeStateAsUpdate(seed),
    vector = Y.encodeStateVector(seed);
  function branch(id: number, changes: Splice[]) {
    const d = new Y.Doc();
    d.clientID = id;
    Y.applyUpdate(d, state);
    const text = d.getText('body');
    d.transact(() => {
      for (let i = changes.length - 1; i >= 0; i--) {
        const op = changes[i];
        if (op.to > op.from) text.delete(op.from, op.to - op.from);
        if (op.text) text.insert(op.from, op.text);
      }
    });
    return d;
  }
  const saved = branch(2, theirs),
    draft = branch(3, distinct);
  try {
    Y.applyUpdate(draft, Y.encodeStateAsUpdate(saved, vector));
    return draft.getText('body').toString();
  } finally {
    draft.destroy();
    saved.destroy();
    seed.destroy();
  }
}
export function mergeRevision(base: Snapshot, local: Content, next: Snapshot): Content | undefined {
  if (
    !next.editable ||
    next.id !== base.id ||
    next.grant !== base.grant ||
    !next.floor ||
    next.floor > base.revision ||
    next.revision <= base.revision
  )
    return;
  if (local.title !== base.title && next.title !== base.title && local.title !== next.title) return;
  const markdown = mergeBody(base.markdown, local.markdown, next.markdown);
  if (markdown === undefined) return;
  return { title: local.title === base.title ? next.title : local.title, markdown };
}
