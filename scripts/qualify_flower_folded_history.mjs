import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const [fixturePath, firstArg, lastArg, limitArg, reportPath] = process.argv.slice(2);
assert.ok(fixturePath && reportPath, 'Expected fixture.json, first ordinal, last ordinal, span limit and report path.');
const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
assert.equal(fixture.boundary, 'product-http');
const endpoint = new URL('/fixture', fixture.url);
assert.ok(endpoint.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname));
const first = Number(firstArg), last = Number(lastArg), limit = Number(limitArg);
assert.ok([first, last, limit].every(Number.isSafeInteger) && first > 1 && last > first && limit >= 1 && limit <= 24);
const read = async (operation, request) => {
  const url = new URL(endpoint);
  url.searchParams.set('op', operation);
  const start = performance.now();
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal: AbortSignal.timeout(60000) });
  assert.equal(response.status, 200);
  const bytes = await response.arrayBuffer();
  const elapsed = performance.now() - start;
  return { value: JSON.parse(new TextDecoder().decode(bytes)), bytes: bytes.byteLength, elapsed };
};

const records = new Map();
let leaf, anchor, next;
do {
  const { value: page } = await read('history_page', { ancestor_leaf_id: leaf, anchor_id: anchor, direction: 'before', limit: 40, preview_bytes: 128 });
  assert.equal(page.thread_id, fixture.thread);
  assert.ok(page.leaf_id && page.items.length);
  leaf ??= page.leaf_id;
  assert.equal(page.leaf_id, leaf);
  const intermediate = new Set(page.turns.flatMap(turn => turn.intermediate_item_ids ?? []));
  const final = new Set(page.turns.flatMap(turn => turn.final_item_ids ?? []));
  for (const item of page.items.toReversed()) {
    if (next !== undefined) assert.equal(item.ordinal, next);
    next = item.ordinal - 1;
    if (item.ordinal < first - 1 || item.ordinal > last + 1) continue;
    records.set(item.ordinal, { id: item.id, turn: item.turn_id, run: item.run_id, kind: item.kind, live: item.live, intermediate: intermediate.has(item.id), final: final.has(item.id), status: item.activity?.status });
  }
  anchor = page.first_item_id;
  if (!page.has_before) break;
} while (next >= first - 1);
assert.equal(records.size, last - first + 3);

const report = { first, last, limit, directions: {} };
for (const [direction, ordinal] of [['before', last + 1], ['after', first - 1]]) {
  const request = { outline_leaf: leaf, anchor_id: records.get(ordinal).id, direction, limit };
  const inspect = ({ value, bytes }) => {
    assert.equal(value.current.thread_id, fixture.thread);
    assert.equal(value.window.leaf_id, leaf);
    const shown = new Set();
    for (const item of value.current.items) {
      assert.equal(item.id, records.get(item.ordinal)?.id);
      assert.ok(!shown.has(item.ordinal));
      shown.add(item.ordinal);
    }
    const covered = new Set(shown);
    const ranges = value.window.folded_ranges;
    assert.ok(ranges?.length);
    for (const range of ranges) {
      assert.equal(range.thread_id, fixture.thread);
      assert.equal(range.leaf_id, leaf);
      assert.equal(range.first_item_id, records.get(range.first_ordinal)?.id);
      assert.equal(range.last_item_id, records.get(range.last_ordinal)?.id);
      assert.ok(shown.has(range.first_ordinal) && shown.has(range.last_ordinal));
      const counts = { thinking: 0, assistant: 0, tool: 0 }, statuses = { success: 0, error: 0 };
      for (let ordinal = range.first_ordinal; ordinal <= range.last_ordinal; ordinal++) {
        const member = records.get(ordinal);
        assert.ok(member && !member.live && !member.final && (member.kind === 'tool' || member.kind === 'thinking' || member.kind === 'assistant' && member.intermediate));
        assert.equal(member.turn, range.turn_id);
        assert.equal(member.run, range.run_id);
        if (ordinal > range.first_ordinal && ordinal < range.last_ordinal) assert.ok(!covered.has(ordinal));
        covered.add(ordinal);
        counts[member.kind]++;
        if (member.kind === 'tool') { assert.ok(Object.hasOwn(statuses, member.status)); statuses[member.status]++; }
      }
      for (const [kind, count] of Object.entries(counts)) assert.equal(range.counts[kind], count);
      for (const [status, count] of Object.entries(statuses)) assert.equal(range.activity[status], count);
    }
    assert.equal(covered.size, last - first + 1);
    for (let ordinal = first; ordinal <= last; ordinal++) assert.ok(covered.has(ordinal));
    return { rows: shown.size, ranges: ranges.length, bytes };
  };
  const initial = await read('history', request);
  const result = inspect(initial), samples = [];
  for (let sample = 0; sample < 30; sample++) {
    const response = await read('history', request);
    assert.equal(response.value.window.leaf_id, leaf);
    assert.deepEqual(inspect(response), result);
    samples.push(response.elapsed);
  }
  report.directions[direction] = { ...result, firstMs: initial.elapsed, samples, p95: samples.toSorted((left, right) => left - right)[28] };
}
await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
for (const result of Object.values(report.directions)) {
  assert.ok(result.bytes <= 65536, `Outline exceeds 64 KiB: ${result.bytes}`);
  assert.ok(result.p95 <= 100, `Hot HTTP P95 exceeds 100 ms: ${result.p95}`);
}
