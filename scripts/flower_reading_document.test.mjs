import assert from 'node:assert/strict';
import test from 'node:test';
import { createFlowerReadingDocument, readingRoot } from '../internal/flower_ui/src/flowerReadingDocument.ts';

const node = (kind, id) => ({ key: { kind, id }, revision: 1, created_at: '2026-01-01T00:00:00Z' });
const page = (parent, nodes) => ({ thread_id: 'thread', generation: 3, leaf_id: 'leaf', parent, nodes });

test('reopens only the most recently closed historical front page at its verified revision', async () => {
  const first = node('process', 'first'), second = node('process', 'second');
  let revision = 1, leaf = 'leaf', text = 'First detail';
  const calls = [];
  const model = createFlowerReadingDocument('thread', async request => {
    const { parent, cursor } = request;
    calls.push(parent.id);
    if (!parent.kind) return { ...page(parent, [first, second].map(row => ({ ...row, turn_id: row.key.id, run_id: 'run', revision }))), leaf_id: leaf,
      turns: Object.fromEntries([first, second].map(row => [row.key.id, { run_id: 'run', outcome: 'completed' }])) };
    const child = { ...node('item', cursor ? 'next' : 'front'), item: { text, kind: 'assistant', canonical_ordinal: 1 } };
    return { ...page(parent, [child]), leaf_id: leaf, next: cursor ? undefined : { thread_id: 'thread', generation: 3, parent, anchor: child.key, scope: 'reader' } };
  }, () => {});
  try {
    await model.read(readingRoot, 'before');
    await model.open(readingRoot, first.key);
    await model.read(first.key, 'after');
    model.close(first.key);
    assert.deepEqual(model.rows(first.key), []);
    leaf = 'newer-turn';
    const folded = calls.length;
    await model.refresh(false);
    assert.deepEqual(calls.slice(folded), ['']);
    const before = calls.length;
    const warm = model.open(readingRoot, first.key);
    assert.deepEqual(model.rows(first.key).map(row => row.key.id), ['front']);
    await warm;
    assert.equal(calls.length, before);
    await model.read(first.key, 'after');
    assert.equal(model.rows(first.key)[1].key.id, 'next');
    model.close(first.key);
    revision++; text = 'Updated detail';
    await model.refresh(false);
    await model.open(readingRoot, first.key);
    assert.equal(model.rows(first.key)[0].item.text, text);
    model.close(first.key);
    await model.open(readingRoot, second.key); model.close(second.key);
    const afterEviction = calls.length;
    await model.open(readingRoot, first.key);
    assert.equal(calls.length, afterEviction + 1);
    model.close(first.key);
    revision++; text = '🌸'.repeat(75000);
    await model.refresh(false);
    await model.open(readingRoot, first.key); model.close(first.key);
    const oversized = calls.length;
    await model.open(readingRoot, first.key);
    assert.equal(calls.length, oversized + 1);
  } finally { model.dispose(); }
});

test('a new published generation replaces cached rows and retires the previous child reads', async () => {
  const old = node('process', 'old');
  const fresh = node('item', 'new');
  let release;
  const reader = createFlowerReadingDocument('thread', async (request, signal) => {
    await new Promise(resolve => { release = resolve; });
    assert.ok(signal.aborted);
    return page(request.parent, [node('item', 'retired')]);
  }, () => {});
  reader.acceptOpening(page(readingRoot, [old]));
  const pending = reader.open(readingRoot, old.key);
  await Promise.resolve();
  reader.acceptOpening({ ...page(readingRoot, [fresh]), generation: 4 });
  release(); await pending;
  assert.deepEqual(reader.rows(readingRoot), [fresh]);
  assert.equal(reader.expanded(old.key), false);
  assert.equal(reader.generation(), 4);
});

for (const interrupted of [false, true]) test('latest joins an opening process and respects interruption before paging (' + interrupted + ')', async () => {
  const active = { turn_id: 'current', run_id: 'run' };
  const current = { ...node('process', 'current'), ...active };
  const calls = [];
  const model = createFlowerReadingDocument('thread', async ({ parent, direction }) => {
    if (!parent.kind) return page(parent, [current]);
    calls.push(direction);
    const first = direction === 'after';
    const row = { ...node('item', first ? 'first' : 'last'), tool: { name: 'file_read' } };
    return { ...page(parent, [row]), next: first ? { thread_id: 'thread', generation: 3, parent, anchor: row.key, scope: 'reader' } : undefined };
  }, () => {});
  try {
    await model.read(readingRoot, 'before');
    const opening = model.open(readingRoot, current.key, 'after', true);
    let requested = true;
    const latest = model.latest(active, () => requested);
    requested = !interrupted;
    await Promise.all([opening, latest]);
    assert.deepEqual(calls, interrupted ? ['after'] : ['after', 'before']);
    assert.equal(model.rows(current.key)[0].key.id, interrupted ? 'first' : 'last');
  } finally { model.dispose(); }
});

test('following a growing active process reads its latest bounded page while a previous run stays in place', async () => {
  const active = { turn_id: 'current', run_id: 'run' };
  const current = { ...node('process', 'current'), ...active };
  const history = { ...node('process', 'history'), turn_id: 'current', run_id: 'earlier' };
  const requests = [];
  let count = 40;
  const model = createFlowerReadingDocument('thread', async request => {
    const { parent, direction, limit } = request;
    requests.push(request);
    if (!parent.kind) return { ...page(parent, [history, current]), leaf_id: String(count) };
    const start = direction === 'before' ? count - limit : 0;
    const nodes = Array.from({ length: limit }, (_, index) => {
      const ordinal = start + index + 1;
      return { ...node('item', `${parent.id}-${ordinal}`), created_at: new Date(ordinal).toISOString(), item: { kind: 'assistant', canonical_ordinal: ordinal, text: String(ordinal) } };
    });
    const edge = direction === 'before' ? nodes[0] : nodes.at(-1);
    const next = count > limit ? { thread_id: 'thread', generation: 3, parent, anchor: edge.key, scope: 'reader' } : undefined;
    return { ...page(parent, nodes), leaf_id: String(count), next };
  }, () => {});
  try {
    await model.read(readingRoot, 'before');
    await model.open(readingRoot, current.key);
    await model.open(readingRoot, history.key);
    count = 70;
    await model.refresh(false, active);
    assert.equal(model.rows(current.key).at(-1).item.text, '40');
    assert.equal(model.loadedTailRevision(), 0);
    await model.latest(active);
    assert.equal(model.rows(current.key).at(-1).item.text, '70');
    assert.equal(model.loadedTailRevision(), 70);
    assert.equal(model.rows(history.key)[0].item.text, '1');
    for (count of [70, 100, 200]) {
      requests.length = 0;
      await model.refresh(true, active);
      assert.equal(model.rows(current.key).at(-1).item.text, String(count));
      assert.equal(model.loadedTailRevision(), count);
      assert.equal(model.rows(history.key)[0].item.text, '1');
      assert.equal(requests.length, 3);
    }
  } finally { model.dispose(); }
});

test('a followed publication advances read coverage only for newly admitted complete assistant prose', async () => {
  const prose = (id, time, extra = {}) => ({ ...node('item', id), created_at: new Date(time).toISOString(), item: { kind: 'assistant', text: 'Complete reply', canonical_ordinal: time, ...extra } });
  const group = node('process', 'active');
  let rows = [prose('old', 100)];
  let leaf = 'initial';
  const model = createFlowerReadingDocument('thread', async ({ parent }) => ({ ...page(parent, parent.kind ? rows : [group]), leaf_id: leaf }), () => {});
  try {
    await model.read(readingRoot, 'before');
    await model.open(readingRoot, group.key);
    leaf = 'history'; rows = [...rows, prose('history', 200)];
    await model.refresh(false);
    assert.equal(model.loadedTailRevision(), 0);
    leaf = 'published'; rows = [...rows, prose('new', 300), prose('partial', 400, { body: { field: 'content', bytes: 110, preview_bytes: 12 } })];
    await model.refresh(true);
    assert.equal(model.loadedTailRevision(), 300);
    model.close(group.key);
    leaf = 'hidden'; rows = [...rows, prose('hidden', 500)];
    await model.refresh(true);
    assert.equal(model.loadedTailRevision(), 300);
  } finally { model.dispose(); }
});

test('a followed live row becoming published prose advances the read receipt under its existing identity', async () => {
  const active = { turn_id: 'turn', run_id: 'run' };
  const turn = { ...node('process', 'turn'), ...active };
  const reply = { ...node('item', 'reply'), ...active, created_at: new Date(100).toISOString() };
  let published = false;
  const model = createFlowerReadingDocument('thread', async ({ parent }) => ({ ...page(parent, parent.kind ? [{ ...reply, revision: published ? 2 : 1,
    item: { kind: 'assistant', canonical_ordinal: Number(published), text: published ? 'Published words' : 'Writing' } }] : [turn]), leaf_id: published ? 'committed' : 'live' }), () => {});
  try {
    await model.read(readingRoot, 'before');
    await model.open(readingRoot, turn.key);
    assert.equal(model.loadedTailRevision(), 0);
    published = true;
    await model.refresh(true, active);
    assert.equal(model.loadedTailRevision(), 100);
  } finally { model.dispose(); }
});

test('a burst of new replies cannot evict the visible historical turn or its open child', async () => {
  const turn = node('process', 'selected'), child = node('item', 'selected-child');
  const rows = [turn, ...Array.from({ length: 39 }, (_, index) => node('item', String(index)))];
  const calls = [];
  const reader = createFlowerReadingDocument('thread', async request => {
    calls.push(request);
    if (request.parent.kind) return page(request.parent, [child]);
    const before = request.direction === 'before';
    const anchor = request.start_at ?? request.cursor?.anchor;
    const index = anchor ? rows.findIndex(row => row.key.id === anchor.id) : -1;
    const pivot = index < 0 ? before ? rows.length : 0 : index + Number(before === Boolean(request.start_at));
    const items = before ? rows.slice(Math.max(0, pivot - request.limit), pivot) : rows.slice(pivot, pivot + request.limit);
    const edge = before ? items[0] : items.at(-1);
    return { ...page(readingRoot, items), next: (before ? edge !== rows[0] : edge !== rows.at(-1)) ? { thread_id: 'thread', generation: 3, parent: readingRoot, anchor: edge.key, scope: 'reader' } : undefined };
  }, () => {}, key => key.id === turn.key.id);
  await reader.read(readingRoot, 'before'); await reader.open(readingRoot, turn.key);
  rows.push(...Array.from({ length: 120 }, (_, index) => node('item', `later-${index}`)));
  await reader.refresh();
  assert.equal(reader.rows(readingRoot)[0], turn); assert.equal(reader.rows(turn.key)[0], child);
  assert.equal(reader.hasMore(readingRoot, 'after'), true); assert.equal(calls.length, 4);
  reader.dispose();
});

test('refreshes mounted siblings without opening closed branches or replacing unchanged hydrated text', async () => {
  const closed = node('process', 'closed'), opened = node('process', 'opened'), old = node('item', 'answer');
  let revision = 1;
  const calls = [];
  const model = createFlowerReadingDocument('thread', async request => {
    calls.push(request.parent);
    return request.parent.kind ? page(request.parent, [{ ...old, revision }]) : page(readingRoot, [closed, { ...opened, revision }]);
  }, () => {});
  await model.read(readingRoot, 'before'); await model.open(readingRoot, opened.key);
  const first = model.rows(readingRoot)[0]; revision++;
  await model.refresh();
  assert.deepEqual(calls, [readingRoot, opened.key, readingRoot, opened.key]);
  assert.equal(model.rows(readingRoot)[0], first);
  assert.equal(model.expanded(opened.key), true); assert.equal(model.expanded(closed.key), false);
  assert.equal(model.rows(opened.key)[0].revision, 2);
  model.dispose();
});

test('a warm return restores only reachable disclosures using freshly authorized rows', async () => {
  const first = node('process', 'first'), second = node('process', 'second'), nested = node('sequence', 'nested');
  let version = 1;
  const calls = [];
  const load = async ({ parent }) => {
    calls.push(parent);
    const rows = !parent.kind ? [first, second] : parent.id === 'first' ? [nested] : [node('item', `authorized-${version}`)];
    return page(parent, rows);
  };
  const previous = createFlowerReadingDocument('thread', load, () => {});
  await previous.read(readingRoot, 'before'); await previous.open(readingRoot, first.key); await previous.open(first.key, nested.key);
  await previous.open(readingRoot, second.key); previous.close(second.key);
  const choices = previous.choices(); assert.ok(!JSON.stringify(choices).includes('authorized-1')); previous.dispose();
  version++; calls.length = 0;
  const next = createFlowerReadingDocument('thread', load, () => {});
  await next.read(readingRoot, 'before'); await next.restoreChoices(choices);
  assert.deepEqual(calls, [readingRoot, first.key, nested.key]); assert.equal(next.rows(nested.key)[0].key.id, 'authorized-2');
  assert.equal(next.manuallyClosed(second.key), true); next.dispose();
});

test('installs the authorized opening once and continues from its supplied cursor', async () => {
  const first = node('process', 'earlier'), last = node('process', 'latest');
  const cursor = { thread_id: 'thread', parent: readingRoot, generation: 3, anchor: last.key, scope: 'reader' };
  const opening = { ...page(readingRoot, [last]), next: cursor };
  const requests = [];
  const model = createFlowerReadingDocument('thread', async request => { requests.push(request); return page(readingRoot, [first]); }, () => {});
  assert.throws(() => model.acceptOpening({ ...opening, thread_id: 'foreign' }));
  assert.equal(model.ready(), false);
  model.acceptOpening(opening);
  assert.equal(model.rows(readingRoot)[0], last);
  assert.equal(model.expanded(last.key), false);
  assert.deepEqual(requests, []);
  await model.read(readingRoot, 'before');
  assert.deepEqual(requests.map(request => request.cursor), [cursor]);
  assert.deepEqual(model.rows(readingRoot), [first, last]);
  assert.throws(() => model.acceptOpening(opening));
  model.dispose();
});

test('samples the current reader position immediately before installing asynchronous pages or prose', async () => {
  let deliver, position = 10;
  const captures = [];
  const answer = { ...node('item', 'long'), item: { kind: 'assistant', canonical_ordinal: 3, body: { bytes: 4, preview_bytes: 0, source_id: 'long', field: 'content' } } };
  const model = createFlowerReadingDocument('thread', () => new Promise(resolve => { deliver = resolve; }), () => {}, undefined,
    () => captures.push([position, model.rows(readingRoot)[0]?.item.text]));
  const read = model.read(readingRoot, 'before'); await Promise.resolve();
  position = 200; assert.deepEqual(captures, []);
  deliver(page(readingRoot, [answer])); await read;
  const text = model.hydrateText(readingRoot, answer, (_id, req) => new Promise(resolve => { deliver = () => resolve({ ...req, thread_id: 'thread', bytes: 4, text: '🌸' }); }), new AbortController().signal);
  position = 450; deliver(); await text;
  assert.deepEqual(captures, [[200, undefined], [450, undefined]]);
  assert.equal(model.rows(readingRoot)[0].item.text, '🌸'); model.dispose();
});

test('explicit details and visible text converge independently at the same revision', async () => {
  for (const detailsFirst of [true, false]) {
    const body = { entry_id: 'question', field: 'content', bytes: 3, preview_bytes: 0 };
    const ref = { sha256: '1'.repeat(64), attachments: 1 };
    const question = { ...node('item', 'question'), item: { kind: 'user', canonical_ordinal: 5, body, deferred: ref } };
    const model = createFlowerReadingDocument('thread', async () => page(readingRoot, [question]), () => {});
    await model.read(readingRoot, 'before');
    const signal = new AbortController().signal;
    let text, metadata;
    const ready = model.hydrateText(readingRoot, question, async (_id, input) => new Promise(resolve => { text = () => resolve({ ...input, thread_id: 'thread', bytes: 3, text: 'abc' }); }), signal);
    const opened = model.hydrateDetails(readingRoot, question, async (_id, input) => {
      assert.deepEqual(input, { parent: readingRoot, generation: 3, revision: 1, item_id: 'question', sha256: ref.sha256 });
      return new Promise(resolve => { metadata = () => resolve({ attachments: [{ name: 'notice', mime_type: 'text/plain' }] }); });
    }, signal);
    if (detailsFirst) { metadata(); await opened; text(); await ready; } else { text(); await ready; metadata(); await opened; }
    const item = model.rows(readingRoot)[0].item;
    assert.equal(item.body, undefined); assert.equal(item.deferred, undefined); assert.equal(item.text, 'abc'); assert.equal(item.attachments[0].name, 'notice');
    model.dispose();
  }
});

test('admits exact UTF-8 prose one visible interval at a time and rejects invalid responses', async () => {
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
  const read = async (_id, req) => {
    calls.push(req);
    return chunk(req, req.offset_bytes ? '终。' : '🌸');
  };
  await model.hydrateText(readingRoot, answer, read, signal.signal);
  assert.equal(calls.length, 1);
  const partial = model.rows(readingRoot)[0];
  assert.equal(partial.item.body, body);
  assert.deepEqual(partial.textRange, {start: 0, end: 4, extent: 10, parts: [{start: 0, text: '🌸'}]});
  await model.hydrateText(readingRoot, partial, read, signal.signal);
  assert.deepEqual(calls.map(req => req.offset_bytes), [0, 4]);
  assert.ok(calls.every(req => req.reading.parent === readingRoot && req.reading.generation === 3 && req.reading.revision === 1));
  assert.equal(model.rows(readingRoot)[0].item.text, '🌸终。'); assert.equal(model.rows(readingRoot)[0].item.body, undefined);
  model.dispose();
});

test('seeks directly to the visible tail of a 2 MiB answer without reading the prefix', async () => {
  const bytes = 2 << 20, size = 16 << 10;
  const body = { source_id: 'answer', field: 'content', bytes, preview_bytes: 0 };
  const answer = { ...node('item', 'answer'), item: { kind: 'assistant', canonical_ordinal: 12, body } };
  const model = createFlowerReadingDocument('thread', async () => page(readingRoot, [answer]), () => {});
  await model.read(readingRoot, 'before');
  const calls = [];
  const read = async (_id, req) => {
    assert.equal(req.before, true); calls.push(req.offset_bytes);
    return { ...req, thread_id: 'thread', bytes, offset_bytes: req.offset_bytes-size, text: '🌸'.repeat(size/4) };
  };
  const signal = new AbortController().signal;
  await model.hydrateText(readingRoot, answer, read, signal, 'before');
  const tail = model.rows(readingRoot)[0];
  assert.deepEqual(calls, [bytes]); assert.equal(tail.textRange.start, bytes-size); assert.equal(tail.textRange.end, bytes);
  await model.hydrateText(readingRoot, tail, read, signal, 'before');
  assert.equal(model.rows(readingRoot)[0].textRange.parts[1], tail.textRange.parts[0]);
  assert.deepEqual(calls, [bytes,bytes-size]);
  model.dispose();
});

test('long Markdown reuses partial chunks and publishes the full body automatically', async () => {
  const plain = '世界🌸\n'.repeat(1000);
  const blocks = ['```text\n', plain, '\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n', plain, '> quote\n\n- item\n'];
  const data = Buffer.from(blocks.join(''));
  const body = { source_id: 'answer', field: 'content', bytes: data.length, preview_bytes: 0 };
  const answer = { ...node('item', 'answer'), item: { kind: 'assistant', canonical_ordinal: 1, body } };
  const model = createFlowerReadingDocument('thread', async () => page(readingRoot, [answer]), () => {});
  await model.read(readingRoot, 'before');
  const signal = new AbortController().signal;
  let position = data.length;
  let previous;
  for (const block of blocks.toReversed()) {
    const row = model.rows(readingRoot)[0];
    position -= Buffer.byteLength(block);
    await model.hydrateText(readingRoot, row, async (_id, req) => ({ ...req, thread_id: 'thread', bytes: data.length, offset_bytes: position, text: block }), signal, 'before');
    const next = model.rows(readingRoot)[0];
    if (!position) break;
    if (previous) assert.equal(next.textRange.parts[1], previous);
    previous = next.textRange.parts[0];
  }
  const complete = model.rows(readingRoot)[0];
  assert.equal(await model.textForAction(readingRoot, complete, () => assert.fail('read cached text again'), signal), data.toString());
  assert.equal(complete.item.body, undefined);
  assert.equal(model.rows(readingRoot)[0].item.text, data.toString());
  assert.equal(model.rows(readingRoot)[0].textRange, undefined);
  model.dispose();
});

test('explicit whole-text actions retain the displayed interval and abort on disclosure disposal', async () => {
  const body = { source_id: 'answer', field: 'content', bytes: 10, preview_bytes: 0 };
  const answer = { ...node('item', 'answer'), item: { kind: 'assistant', canonical_ordinal: 1, body } };
  const model = createFlowerReadingDocument('thread', async () => page(readingRoot, [answer]), () => {});
  await model.read(readingRoot, 'before');
  const signal = new AbortController().signal;
  const reply = (request, offset, text) => ({ ...request, thread_id: 'thread', bytes: 10, offset_bytes: offset, text });
  await model.hydrateText(readingRoot, answer, async (_id, request) => reply(request, 4, '终。'), signal, 'before');
  const partial = model.rows(readingRoot)[0];
  const calls = [];
  const text = await model.textForAction(readingRoot, partial, async (_id, request) => {
    calls.push(request.offset_bytes);
    assert.deepEqual(request.reading, { parent: readingRoot, revision: 1, generation: 3 });
    return reply(request, request.offset_bytes, request.offset_bytes === 0 ? '🌸' : '终。');
  }, signal);
  assert.equal(text, '🌸终。'); assert.deepEqual(calls, [0, 4]);
  assert.equal(model.rows(readingRoot)[0], partial);
  let respond;
  const pending = model.textForAction(readingRoot, partial, async (_id, request) => new Promise(resolve => { respond = () => resolve(reply(request, 0, '🌸')); }), signal);
  model.dispose(); respond();
  await assert.rejects(pending, { name: 'AbortError' });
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
