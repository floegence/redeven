// @vitest-environment jsdom
import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocsWorkspace, limit, type Content, type Snapshot } from './workspace';

const http = vi.hoisted(() => vi.fn());
vi.mock('../services/sessionHTTP', () => ({
  fetchSessionJSON: http,
  isSessionEventAuthorizationError: () => false,
  readSessionEvents: async function* () {
    yield { data: '{}' };
  },
}));
let doc: Snapshot;
let dispose: () => void;
let writes: Content[];
async function setup() {
  const [ready, setReady] = createSignal(true);
  const w = createRoot((stop) => {
    dispose = stop;
    return createDocsWorkspace({ scope: 'actor', visible: () => false, writable: () => true, ready });
  });
  await w.open('one');
  return { w, setReady };
}
beforeEach(() => {
  vi.useFakeTimers();
  writes = [];
  doc = {
    id: 'one',
    title: 'Draft',
    markdown: 'Start',
    editable: true,
    archived: false,
    owner: true,
    updated: 1,
    revision: 1,
  };
  http.mockReset().mockImplementation(async (url: string, init: RequestInit) => {
    if (init.method === 'GET') return url.endsWith('/one') ? doc : { items: [doc], folders: [] };
    const { base_revision, content, workbook } = JSON.parse(String(init.body));
    expect(base_revision).toBe(doc.revision);
    writes.push(content);
    doc = { ...doc, ...content, workbook, revision: doc.revision + 1 };
    return doc;
  });
});
afterEach(() => {
  dispose();
  vi.useRealTimers();
});

describe('Document switching', () => {
  function delayedRead() {
    let resolve!: (snapshot: Snapshot) => void;
    http.mockImplementationOnce(
      () =>
        new Promise<Snapshot>((done) => {
          resolve = done;
        }),
    );
    return (snapshot: Snapshot) => resolve(snapshot);
  }
  it('keeps the writing surface stable, honors the last choice and ignores a late read', async () => {
    const { w } = await setup();
    const resolve = delayedRead();
    http.mockResolvedValueOnce({ ...doc, id: 'third' });
    const pending = w.open('slow');
    await Promise.resolve();
    expect(w.editable()).toBe(true);
    expect(w.busy()).toBe(false);
    expect(await w.open('third')).toBe(true);
    resolve({ ...doc, id: 'slow' });
    expect(await pending).toBe(false);
    expect(w.head()?.id).toBe('third');
    expect(w.failure()).toBeUndefined();
  });
  it('keeps the active page when a library navigation supersedes a document link', async () => {
    const { w } = await setup();
    const resolve = delayedRead();
    const pending = w.open('linked');
    await Promise.resolve();
    const signal = http.mock.calls.at(-1)![1].signal as AbortSignal;
    w.cancelOpen();
    expect(signal.aborted).toBe(true);
    resolve({ ...doc, id: 'linked' });
    expect(await pending).toBe(false);
    expect(w.head()?.id).toBe('one');
    expect(w.failure()).toBeUndefined();
  });
  it('retains edits started while a different file was loading', async () => {
    const { w } = await setup();
    const resolve = delayedRead();
    const pending = w.open('slow');
    await Promise.resolve();
    w.update({ markdown: 'Still typing' });
    resolve({ ...doc, id: 'slow' });
    expect(await pending).toBe(false);
    expect(w.head()?.id).toBe('one');
    expect(w.draft().markdown).toBe('Still typing');
    expect(await w.flush()).toBe(true);
  });
});

describe('Default document title', () => {
  it('follows the first heading across autosaves until explicitly named', async () => {
    doc.title = '';
    const { w } = await setup();
    w.update({ markdown: 'Introduction\n\n## F' });
    expect(w.draft().title).toBe('F');
    await w.flush();
    w.update({ markdown: 'Introduction\n\n## First **quarter**\n\n# Second' });
    await w.flush();
    expect(writes.at(-1)?.title).toBe('First quarter');
    w.update({ title: 'Manual' });
    w.update({ markdown: '# Revised' });
    expect(w.draft().title).toBe('Manual');
    w.update({ title: '' });
    w.update({ markdown: '# Revised again' });
    expect(w.draft().title).toBe('Revised again');
  });
  it('ignores literal and nested headings, strips formatting and caps names without splitting graphemes', async () => {
    doc.title = '';
    const { w } = await setup();
    w.update({ markdown: '~~~\n# Example\n~~~\n\n> # Quote\n\nJust text' });
    expect(w.draft().title).toBe('');
    w.update({ markdown: 'Plan [**A**](https://example.org) &amp; `B`\n---\n\n# Other' });
    expect(w.draft().title).toBe('Plan A & B');
    const prefix = '📚'.repeat(239);
    w.update({ markdown: '# ' + prefix + '👩‍💻x' });
    expect(w.draft().title).toBe(prefix);
  });
  it('leaves existing names alone, even when they match the old heading', async () => {
    doc.markdown = '# Draft';
    const { w } = await setup();
    w.update({ markdown: '# New name' });
    expect(w.draft().title).toBe('Draft');
  });
});

describe('Docs suggestions', () => {
  it('receives and resolves private reviews independently from the head revision', async () => {
    const { w } = await setup();
    const original = w.head();
    doc = { ...doc, proposal_id: 'one-review' };
    await w.refresh();
    expect(w.head()).toBe(original);
    expect(w.proposalID()).toBe('one-review');
    const p = { id: 'one-review', base_revision: 1, title: 'New', markdown: 'New body' };
    expect(await w.resolveProposal({ ...p, id: 'previous-review' }, true)).toBe(false);
    expect(await w.resolveProposal({ ...p, base_revision: 2 }, true)).toBe(false);
    expect(writes).toEqual([]);
    http.mockImplementationOnce(async (_url, init) => {
      expect(JSON.parse(init.body)).toEqual({ proposal_id: p.id, base_revision: 1 });
      return { ...doc, proposal_id: undefined, revision: 2, markdown: p.markdown, title: p.title };
    });
    expect(await w.resolveProposal(p, true)).toBe(true);
    expect(w.proposalID()).toBeUndefined();
    expect(w.draft().markdown).toBe(p.markdown);
  });
  it('sends only reviewed positions and the frozen proposal identity', async () => {
    doc = { ...doc, proposal_id: 'one-review' };
    const { w } = await setup();
    const p = { id: 'one-review', base_revision: 1, title: 'New', markdown: 'New body' };
    expect(await w.resolveProposal(p, true, [])).toBe(false);
    http.mockImplementationOnce(async (_url, init) => {
      expect(JSON.parse(init.body)).toEqual({ proposal_id: p.id, base_revision: 1, selected_changes: [1] });
      return { ...doc, proposal_id: undefined, revision: 2, markdown: p.markdown };
    });
    expect(await w.resolveProposal(p, true, [1])).toBe(true);
    expect(w.draft()).toEqual({ title: 'Draft', markdown: p.markdown });
  });
  it('preserves a concurrent draft and refuses both review actions until it is resolved', async () => {
    doc = { ...doc, proposal_id: 'one-review' };
    const { w } = await setup();
    w.update({ markdown: 'local' });
    const p = { id: 'one-review', base_revision: 1, title: 'New', markdown: 'New body' };
    doc = { ...doc, revision: 2, markdown: 'remote' };
    await w.refresh();
    expect(await w.resolveProposal(p, true)).toBe(false);
    expect(await w.resolveProposal(p, false)).toBe(false);
    expect(w.draft().markdown).toBe('local');
    expect(w.remote()?.markdown).toBe('remote');
  });
});

describe('Sheets autosave', () => {
  function book(cells: Record<string, string>): NonNullable<Snapshot['workbook']> {
    return { version: 1, sheets: [{ id: 'tab', name: 'Plan', cells }] };
  }
  beforeEach(() => {
    doc = { ...doc, spreadsheet: true, markdown: '', workbook: book({ A1: '1' }), floor: 1, grant: 'active' };
  });
  it('keeps both independent edits and saves the sparse workbook on the new revision', async () => {
    const { w } = await setup();
    w.update({ workbook: book({ A1: '2' }) });
    doc = { ...doc, revision: 2, workbook: book({ A1: '1', B1: '=A1*4' }) };
    await w.refresh();
    expect(w.remote()).toBeUndefined();
    expect(w.dirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(810);
    expect(writes).toEqual([{ title: 'Draft', markdown: '' }]);
    expect(doc.revision).toBe(3);
    expect(doc.workbook?.sheets[0].cells).toEqual({ A1: '2', B1: '=A1*4' });
    expect(w.dirty()).toBe(false);
  });
  it('fences changes to coordinates across a structural operation', async () => {
    const { w } = await setup();
    w.setGridTask(true);
    expect(await w.flush()).toBe(false);
    w.setGridTask(false);
    w.update({ workbook: book({ A2: '1' }) }, true);
    doc = { ...doc, revision: 2, workbook: book({ A1: '1', B1: 'peer' }) };
    await w.refresh();
    expect(w.remote()?.revision).toBe(2);
    expect(await w.flush()).toBe(false);
    expect(writes).toHaveLength(0);
  });
  it('publishes a sort or axis edit as a revision boundary', async () => {
    const { w } = await setup();
    w.update({ workbook: book({ A2: '1' }) }, true);
    expect(await w.flush()).toBe(true);
    expect(JSON.parse(http.mock.calls.at(-1)![1].body).live).toBe(false);
  });
  it('stops autosave on conflicting cell edits and retains both versions until resolved', async () => {
    const { w } = await setup();
    w.update({ workbook: book({ A1: '2' }) });
    doc = { ...doc, revision: 2, workbook: book({ A1: '3' }) };
    await w.refresh();
    await vi.advanceTimersByTimeAsync(6000);
    expect(await w.flush()).toBe(false);
    expect(writes).toHaveLength(0);
    expect(w.remote()?.workbook).toEqual(book({ A1: '3' }));
    expect(w.draft().workbook).toEqual(book({ A1: '2' }));
    w.discard();
    expect(w.draft().workbook).toEqual(book({ A1: '3' }));
  });
});

describe('Docs autosave', () => {
  it('waits for composition, coalesces typing and flushes on the deadline', async () => {
    const { w } = await setup();
    w.compose(true);
    w.update({ markdown: 'intermediate' });
    await vi.advanceTimersByTimeAsync(5500);
    expect(writes).toHaveLength(0);
    w.update({ markdown: '确定' });
    w.compose(false);
    await vi.advanceTimersByTimeAsync(799);
    expect(writes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(writes[0]?.markdown).toBe('确定');
    for (let n = 0; n < 10; n++) {
      w.update({ title: String(n) });
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(writes).toHaveLength(2);
    expect(doc.title).toBe('9');
    expect(w.dirty()).toBe(false);
  });
  it('retains edits made during a save and uses the acknowledged revision next', async () => {
    const { w } = await setup();
    let release!: (value: Snapshot) => void;
    http.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    w.update({ title: 'First' });
    const first = w.save();
    w.update({ title: 'Latest' });
    doc = { ...doc, title: 'First', revision: 2 };
    release(doc);
    await first;
    expect(w.draft().title).toBe('Latest');
    expect(w.dirty()).toBe(true);
    await vi.advanceTimersByTimeAsync(800);
    expect(doc.revision).toBe(3);
    expect(doc.title).toBe('Latest');
  });
  it('revalidates before resuming interrupted work and retains both sides of a conflict', async () => {
    const { w, setReady } = await setup();
    w.update({ title: 'Local' });
    setReady(false);
    await vi.advanceTimersByTimeAsync(1200);
    expect(writes).toHaveLength(0);
    setReady(true);
    await vi.advanceTimersByTimeAsync(801);
    expect(doc.title).toBe('Local');
    w.update({ title: 'Unsaved' });
    setReady(false);
    doc = { ...doc, title: 'Peer', revision: 3 };
    setReady(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(writes).toHaveLength(1);
    expect(w.draft().title).toBe('Unsaved');
    expect(w.remote()?.title).toBe('Peer');
    expect(await w.open('two')).toBe(false);
    w.discard();
    expect(w.draft().title).toBe('Peer');
  });
  it('applies a peer transaction in place and commits the merged content on the new base', async () => {
    doc.floor = 1;
    doc.grant = 'stable';
    const { w } = await setup();
    const epoch = w.epoch();
    const patch = vi.fn(() => true);
    w.bindPatch(patch);
    w.update({ markdown: 'Start local' });
    doc = { ...doc, revision: 2, markdown: 'Remote Start' };
    await w.refresh();
    expect(w.epoch()).toBe(epoch);
    expect(patch).toHaveBeenCalledWith('Start local', 'Remote Start local');
    expect(w.remote()).toBeUndefined();
    expect(w.dirty()).toBe(true);
    await w.flush();
    expect(doc.markdown).toBe('Remote Start local');
    expect(doc.revision).toBe(3);
  });
  it('never folds an accepted suggestion into a peer revision after a failed save', async () => {
    doc.floor = 1;
    const { w } = await setup();
    w.update({ markdown: 'Reviewed Start' });
    http.mockImplementationOnce(async (_url, init) => {
      expect(JSON.parse(init.body).live).toBe(false);
      doc = { ...doc, revision: 2, markdown: 'Start by peer' };
      throw { status: 409 };
    });
    expect(await w.publishSuggestion()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(w.remote()?.markdown).toBe('Start by peer');
    expect(w.draft().markdown).toBe('Reviewed Start');
    expect(writes).toEqual([]);
    w.discard();
    w.update({ markdown: 'Start by peer!' });
    await w.flush();
    expect(JSON.parse(http.mock.calls.at(-1)![1].body).live).toBe(true);
  });
  it('waits for the latest invalidation before selecting a new folder', async () => {
    const { w } = await setup();
    let release!: (result: unknown) => void;
    http
      .mockImplementationOnce(async () => ({}))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
    const save = w.changeFolder('roadmaps', '', 'Roadmaps');
    await vi.advanceTimersByTimeAsync(0);
    http.mockImplementationOnce(async () => ({ items: [doc], folders: [{ id: 'roadmaps', name: 'Roadmaps' }] }));
    const incoming = w.refresh();
    release({ items: [doc], folders: [] });
    expect(await save).toBe(true);
    expect(w.folders()[0]?.name).toBe('Roadmaps');
    await incoming;
  });
  it('isolates a commenter draft from all autosaves and keeps the base immutable', async () => {
    doc = { ...doc, owner: false, editable: false, grant: 'member', role: 'commenter', floor: 1 };
    const { w } = await setup();
    expect(w.editable()).toBe(false);
    expect(await w.startSuggestion()).toBe(true);
    w.update({ markdown: 'Review me' });
    await vi.advanceTimersByTimeAsync(5500);
    expect(await w.save()).toBe(false);
    expect(await w.open('two')).toBe(false);
    expect(writes).toEqual([]);
    doc = { ...doc, revision: 2, title: 'New title' };
    await w.refresh();
    expect(w.remote()?.revision).toBe(2);
    expect(await w.submitSuggestion()).toBe(false);
    expect(w.draft().markdown).toBe('Review me');
    w.cancelSuggestion();
    expect(w.suggesting()).toBe(false);
    expect(w.editable()).toBe(false);
    expect(w.draft().title).toBe('New title');
  });
  it('submits exact content as a separate suggestion and returns to the published head', async () => {
    const { w } = await setup();
    await w.startSuggestion();
    w.update({ title: 'Proposed' });
    http.mockImplementationOnce(async (url, init) => {
      expect(url).toMatch(/revisions$/);
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body)).toMatchObject({
        action: 'submit',
        base: 1,
        content: { title: 'Proposed', markdown: 'Start' },
      });
      return {};
    });
    expect(await w.submitSuggestion()).toBe(true);
    expect(w.suggesting()).toBe(false);
    expect(w.draft().title).toBe('Draft');
    expect(writes).toEqual([]);
  });
  it('retains the unsaved draft and stops writing after a downgrade', async () => {
    doc.floor = 1;
    doc.grant = 'stable';
    const { w } = await setup();
    w.update({ markdown: 'My unsaved draft' });
    doc = { ...doc, grant: 'downgraded', editable: false, role: 'viewer' };
    await w.refresh();
    expect(w.remote()?.grant).toBe('downgraded');
    expect(w.editable()).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(writes).toEqual([]);
    expect(w.draft().markdown).toBe('My unsaved draft');
  });
  it('does not apply a new remote version behind a review dialog', async () => {
    const { w } = await setup();
    w.reviewing(true);
    doc = { ...doc, title: 'Changed', revision: 2 };
    await w.refresh();
    expect(w.remote()?.revision).toBe(2);
    expect(w.head()?.revision).toBe(1);
    w.reviewing(false);
    expect(w.draft().title).toBe('Changed');
  });
  it('rejects oversized content without losing the draft or switching documents', async () => {
    const { w } = await setup();
    const markdown = '界'.repeat(Math.ceil(limit / 3));
    w.update({ markdown });
    expect(await w.open('two')).toBe(false);
    expect(w.failure()).toBe('large');
    expect(writes).toHaveLength(0);
    expect(w.draft().markdown).toBe(markdown);
  });
});

describe('Dashboard navigation', () => {
  it.each([404, 409])('pauses a refused source write (%i) without losing the draft or replaying it', async (status) => {
    doc = {
      ...doc,
      markdown: '',
      dashboard: true,
      board: {
        version: 1,
        source: { book: 'b', from: { tab: 'sheet', range: 'A1:A2', headers: ['Amount'] } },
        metrics: [{ field: 1, aggregate: 'sum', name: 'Total' }],
        slicers: [],
        cards: [{ kind: 'kpi', metric: 1, by: 0, x: 0, y: 0, w: 4, h: 2 }],
      },
    };
    const { w } = await setup();
    http.mockRejectedValueOnce({ status });
    w.update({ title: 'Revised' });
    await vi.advanceTimersByTimeAsync(12000);
    expect(w.failure()).toBe(status === 404 ? 'sheetSourceMissing' : 'sheetSourceChanged');
    expect(writes).toHaveLength(0);
    expect(w.draft().title).toBe('Revised');
    expect(w.dirty()).toBe(true);
  });
});
