import assert from 'node:assert/strict';
import test from 'node:test';
import { createFlowerReadingDocument, readingRoot } from '../internal/flower_ui/src/flowerReadingDocument.ts';

const node = (kind, id) => ({ key: { kind, id }, revision: 1, created_at: '2026-01-01T00:00:00Z' });
const page = (parent, nodes) => ({ thread_id: 'thread', generation: 3, leaf_id: 'leaf', parent, nodes });

test('admits exact UTF-8 prose atomically; rejects late, mismatched or non-advancing chunks', async () => {
  const body = { source_id: 'answer', field: 'content', bytes: 10, preview_bytes: 0 };
  const answer = { ...node('item', 'answer'), item: { kind: 'assistant', canonical_ordinal: 12, body } };
  const model = createFlowerReadingDocument('thread', async () => page(readingRoot, [answer]), () => {});
  await model.read(readingRoot, 'before');
  const chunk = (req, text) => ({ ...req, thread_id: 'thread', bytes: body.bytes, text });
  const signal = new AbortController();
  for (const change of [{source_id: 'different'}, {offset_bytes: 4}, {through_bytes: 3}, {text: ''}]) {
    await assert.rejects(model.hydrateText(readingRoot, answer, async (_id, req) => ({ ...chunk(req, 'abc'), ...change }), signal.signal));
    assert.equal(model.rows(readingRoot)[0], answer);
  }
  const calls = [];
  await model.hydrateText(readingRoot, answer, async (_id, req) => {
    calls.push(req); assert.equal(model.rows(readingRoot)[0].item.text, undefined);
    return chunk(req, req.offset_bytes ? '终。' : '🌸');
  }, signal.signal);
  assert.deepEqual(calls.map(req => req.offset_bytes), [0, 4]);
  assert.ok(calls.every(req => req.reading.parent === readingRoot && req.reading.generation === 3 && req.reading.revision === 1));
  assert.equal(model.rows(readingRoot)[0].item.text, '🌸终。'); assert.equal(model.rows(readingRoot)[0].item.body, undefined);
  model.dispose();
});

test('crossing twenty closed processes reads only siblings; two clients disclose independently', async () => {
  const groups = Array.from({ length: 22 }, (_, index) => node('process', `group-${index}`));
  const calls = [];
  const load = async request => {
    calls.push(request);
    if (request.parent.kind) return page(request.parent, [node('sequence', 'tools')]);
    if (request.cursor) return page(readingRoot, groups.slice(0, 20));
    return { ...page(readingRoot, groups.slice(20)), next: { thread_id: 'thread', generation: 3, parent: readingRoot, anchor: groups[20].key, scope: 'reader' } };
  };
  const left = createFlowerReadingDocument('thread', load, () => {});
  const right = createFlowerReadingDocument('thread', load, () => {});
  await Promise.all([left.read(readingRoot, 'before'), right.read(readingRoot, 'before')]);
  const retained = left.rows(readingRoot)[0];
  await left.read(readingRoot, 'before');
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map(request => request.parent), [readingRoot, readingRoot, readingRoot]);
  assert.deepEqual(left.rows(readingRoot), groups);
  assert.equal(left.rows(readingRoot)[20], retained);
  const open = left.open(readingRoot, retained.key);
  assert.equal(left.open(readingRoot, retained.key), open);
  await open;
  assert.equal(left.expanded(retained.key), true);
  assert.equal(right.expanded(retained.key), false);
  assert.deepEqual(calls.map(request => request.parent), [readingRoot, readingRoot, readingRoot, retained.key]);
  assert.deepEqual(left.rows(retained.key)[0].key, { kind: 'sequence', id: 'tools' });
  left.dispose(); right.dispose();
});

test('closing an ancestor retires its requests even if the transport ignores abort', async () => {
  const process = node('process', 'group'), sequence = node('sequence', 'tools');
  let finish, receivedSignal;
  const reader = createFlowerReadingDocument('thread', async (request, signal) => {
    if (!request.parent.kind) return page(readingRoot, [process]);
    if (request.parent.kind === 'process') return page(process.key, [sequence]);
    receivedSignal = signal;
    return new Promise(resolve => { finish = resolve; });
  }, () => {});
  await reader.read(readingRoot, 'before'); await reader.open(readingRoot, process.key);
  const pending = reader.open(process.key, sequence.key);
  await Promise.resolve(); reader.close(process.key);
  assert.equal(receivedSignal.aborted, true);
  await reader.open(readingRoot, process.key);
  finish(page(sequence.key, [node('item', 'outdated')])); await pending;
  assert.equal(reader.expanded(sequence.key), false);
  assert.deepEqual(reader.rows(sequence.key), []);
  assert.deepEqual(reader.rows(process.key), [sequence]);
  reader.dispose();
});

test('rejects a page from another branch or parent without removing accepted content', async () => {
  const process = node('process', 'group');
  for (const change of [{ generation: 4 }, { parent: readingRoot }, { thread_id: 'other' }]) {
    const reader = createFlowerReadingDocument('thread', async request => !request.parent.kind
      ? page(readingRoot, [process]) : { ...page(process.key, [node('item', 'wrong')]), ...change }, () => {});
    await reader.read(readingRoot, 'before');
    await assert.rejects(reader.open(readingRoot, process.key));
    assert.deepEqual(reader.rows(readingRoot), [process]); assert.deepEqual(reader.rows(process.key), []);
    reader.dispose();
  }
});

test('bounded history can reverse through an evicted edge without duplication or stale turn metadata', async () => {
  const rows = Array.from({length: 320}, (_, index) => ({ ...node('process', String(index)), turn_id: `turn-${index}` }));
  const calls = [];
  const load = async request => {
    calls.push(request);
    const before = request.direction === 'before';
    const anchor = request.start_at ?? request.cursor?.anchor;
    const pivot = anchor ? Number(anchor.id) + Number(before === Boolean(request.start_at)) : before ? rows.length : 0;
    const pageRows = before ? rows.slice(Math.max(0, pivot - request.limit), pivot) : rows.slice(pivot, pivot + request.limit);
    const edge = before ? pageRows[0] : pageRows.at(-1);
    const next = (before ? edge !== rows[0] : edge !== rows.at(-1)) ? { thread_id: 'thread', generation: 3, parent: readingRoot, anchor: edge.key, scope: 'reader' } : undefined;
    return { ...page(readingRoot, pageRows), next, turns: Object.fromEntries(pageRows.map(row => [row.turn_id, { run_id: row.key.id }])) };
  };
  const reader = createFlowerReadingDocument('thread', load, () => {});
  for (let index = 0; index < 6; index++) await reader.read(readingRoot, 'before');
  assert.deepEqual(reader.rows(readingRoot), rows.slice(80, 240));
  assert.equal(reader.turn(readingRoot, 'turn-319'), undefined);
  assert.deepEqual(reader.turn(readingRoot, 'turn-80'), { run_id: '80' });
  const boundary = reader.rows(readingRoot).at(-1);
  await reader.read(readingRoot, 'after');
  assert.deepEqual(calls.at(-1).start_at, boundary.key);
  assert.deepEqual(reader.rows(readingRoot), rows.slice(119, 279));
  assert.equal(reader.rows(readingRoot).find(row => row.key.id === boundary.key.id), boundary);
  while (reader.hasMore(readingRoot, 'after')) await reader.read(readingRoot, 'after');
  assert.deepEqual(reader.rows(readingRoot), rows.slice(-160));
  assert.ok(calls.every(request => !request.parent.kind));
  reader.dispose();
});

test('a located search hit installs only its ancestors and only after every anchored read succeeds', async () => {
  const initial = node('process', 'initial'), process = node('process', 'process'), group = node('sequence', 'sequence'), hit = node('item', 'hit');
  const reads = [];
  let stale = true;
  const reader = createFlowerReadingDocument('thread', async request => {
    reads.push(request);
    if (!request.start_at) return page(readingRoot, [initial]);
    const target = [process, group, hit].find(value => value.key.id === request.start_at.id);
    return { ...page(request.parent, [target]), generation: stale && target === hit ? 5 : 4 };
  }, () => {});
  const locate = async () => ({ thread_id: 'thread', generation: 4, key: hit.key, ancestors: [process.key, group.key] });
  await reader.read(readingRoot, 'before');
  await assert.rejects(reader.reveal(hit.key, locate));
  assert.deepEqual(reader.rows(readingRoot), [initial]); assert.equal(reader.generation(), 3);
  stale = false;
  await reader.reveal(hit.key, locate);
  assert.deepEqual(reads.slice(-3).map(request => request.parent), [readingRoot, process.key, group.key]);
  assert.deepEqual(reader.rows(group.key), [hit]); assert.equal(reader.generation(), 4);
  assert.deepEqual(reader.rows(readingRoot), [process]); assert.equal(reader.hasMore(readingRoot, 'before'), true);
  reader.dispose();
});

test('explicit disclosure supersedes a delayed locate without disturbing the clicked row', async () => {
  const process = node('process', 'current'), hit = node('item', 'hidden');
  let finish;
  const reader = createFlowerReadingDocument('thread', async request => page(request.parent, request.parent.kind ? [] : [process]), () => {});
  await reader.read(readingRoot, 'before');
  const waiting = reader.reveal(hit.key, () => new Promise(resolve => { finish = resolve; }));
  await reader.open(readingRoot, process.key);
  finish({ thread_id: 'thread', generation: 4, key: hit.key, ancestors: [] });
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(reader.expanded(process.key), true); assert.equal(reader.generation(), 3);
  reader.dispose();
});
