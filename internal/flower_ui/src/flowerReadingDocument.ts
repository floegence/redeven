import type { FlowerActivityItem, FlowerCompactionCapacity, FlowerCompactionPressure, FlowerCompactionRequestSnapshot, FlowerHistoryBodyChunk, FlowerHistoryBodyRequest, FlowerParentEvent, FlowerRuntimeCurrentItem, FlowerRuntimeTurn, FlowerSubagentSummary } from './contracts/flowerSurfaceContracts';
import { retainEqualValue } from './presentationIdentity';
import { recoverHistoryRead } from './historyReadRecovery';

export type ReadingKey = Readonly<{ kind: '' | 'item' | 'process' | 'sequence' | 'receipt' | 'compaction'; id: string }>;
export type ReadingExecution = Readonly<{ turn_id: string; run_id: string }>;
export type ReadingVersion = Readonly<{ parent: ReadingKey; generation: number; revision: number }>;
export type ReadingTextRange = Readonly<{ start: number; end: number; extent: number; parts: readonly Readonly<{ start: number; text: string }>[] }>;
export type ReadingTool = Readonly<{ name: string; label?: string; description?: string; target_url?: string; builtin?: string; status?: string; facts?: number; renderer?: string; action?: string; operation?: string; edit?: FlowerActivityItem['edit'];
  web_search?: FlowerActivityItem['web_search'];
  goal?: Readonly<{ operation: 'review' | 'set' | 'delete'; applied: boolean; version: number; outcome?: 'continue' | 'blocked' | 'completed' }> }>;
export type ReadingToolPreview = ReadingTool & Readonly<{ item_id: string; started_at_unix_ms?: number; ended_at_unix_ms?: number }>;
export type ReadingNode = Readonly<{
  key: ReadingKey; revision: number; created_at: string; turn_id?: string; run_id?: string;
  textRange?: ReadingTextRange;
  hydratedDetailsHash?: string;
  tool_count?: number; failure_count?: number;
  documents?: readonly { id: string; title: string; proposal_id?: string }[];
  approval_state?: FlowerActivityItem['approval_state'];
  item?: Pick<FlowerRuntimeCurrentItem, 'kind' | 'body' | 'text' | 'goal' | 'steering' | 'sources' | 'references' | 'attachments' | 'interaction' | 'rule_sources' | 'output_started_at' | 'output_ended_at' | 'thinking_detail_bytes'> & Readonly<{
    canonical_ordinal: number; source_tool_item_id?: string; context?: readonly Readonly<{ kind: string; title: string; text: string }>[];
    final?: boolean; deferred?: Readonly<{ sha256: string; sources?: number; attachments?: number; references?: number; context?: number; interaction?: boolean; goal?: boolean; steering?: boolean }>;
  }>;
  tool?: ReadingTool;
  sequence_previews?: readonly ReadingToolPreview[];
  receipt?: FlowerParentEvent;
  compaction?: Readonly<{ step?: number; phase: string; status: 'running' | 'compacted' | 'failed' | 'cancelled' | 'noop'; trigger?: string; reason?: string;
    provider_input?: FlowerCompactionRequestSnapshot['provider_input']; calibration_invalid_reason?: string;
    pressure?: FlowerCompactionPressure; after_pressure?: FlowerCompactionPressure; capacity?: FlowerCompactionCapacity; tokens_before?: number; tokens_after_estimate?: number }>;
}>;
export type ReadingCursor = Readonly<{ thread_id: string; generation: number; parent: ReadingKey; anchor: ReadingKey; scope: string }>;
export type ReadingRequest = Readonly<{
  parent: ReadingKey; generation?: number; direction: 'before' | 'after'; cursor?: ReadingCursor; start_at?: ReadingKey; limit: number;
}>;
export type ReadingTurn = Omit<FlowerRuntimeTurn, 'turn_id' | 'final_item_ids' | 'intermediate_item_ids' | 'final_boundary_complete'> & Readonly<{ final_boundary_complete?: boolean; cancellation_source?: string }>;
export type ReadingDetailsRequest = Readonly<{ parent: ReadingKey; item_id: string; generation: number; revision: number; sha256: string }>;
export type ReadingDetails = Pick<NonNullable<ReadingNode['item']>, 'goal' | 'steering' | 'sources' | 'references' | 'attachments' | 'interaction' | 'rule_sources' | 'context'>;
export type ReadingLocation = Readonly<{ thread_id: string; generation: number; key: ReadingKey; ancestors: readonly ReadingKey[] }>;
export type FlowerReadingTransport = Readonly<{
  controls?(threadID: string, cursor: ReadingControlCursor, signal: AbortSignal): Promise<ReadingControlPage>;
  reviewStop?(threadID: string, signal: AbortSignal): Promise<import('./contracts/flowerSurfaceContracts').FlowerStopScope>;
  children?(threadID: string, cursor: ReadingChildCursor | undefined, signal: AbortSignal): Promise<{ children: readonly FlowerSubagentSummary[]; highlights?: readonly FlowerSubagentSummary[]; next?: ReadingChildCursor }>;
  page(threadID: string, request: ReadingRequest, signal: AbortSignal): Promise<ReadingPage>;
  locate(threadID: string, key: ReadingKey, signal: AbortSignal): Promise<ReadingLocation>;
  details(threadID: string, request: ReadingDetailsRequest, signal: AbortSignal): Promise<ReadingDetails>;
}>;
export type ReadingChildCursor = Readonly<{ parent: string; after: string; scope: string }>;
export type ReadingControlSet = 'pending' | 'queued' | 'restored';
export type ReadingControlCursor = Readonly<{ thread_id: string; set: ReadingControlSet; generation: number; revision: number; scope: string; position: number }>;
export type ReadingControlPage = Omit<ReadingControlCursor, 'scope' | 'position'> & Pick<import('./contracts/flowerSurfaceContracts').FlowerRuntimeCurrentView, 'queue' | 'interactions' | 'restored_inputs'> & { next?: ReadingControlCursor };
export type ReadingPage = Readonly<{
  thread_id: string; generation: number; parent: ReadingKey; leaf_id: string; nodes: readonly ReadingNode[]; next?: ReadingCursor;
  turns?: Readonly<Record<string, ReadingTurn>>;
}>;
export const readingRoot: ReadingKey = Object.freeze({ kind: '', id: '' });
export const readingIdentity = (key: ReadingKey) => JSON.stringify([key.kind, key.id]);
export type ReadingChoices = { expanded: readonly (readonly [string, string])[]; collapsed: readonly string[] };
const sameKey = (left: ReadingKey, right: ReadingKey) => left.kind === right.kind && left.id === right.id;
function retainReadingNode(previous: ReadingNode | undefined, next: ReadingNode) {
  if (!previous || previous.revision !== next.revision || previous.approval_state !== next.approval_state || previous.item?.source_tool_item_id !== next.item?.source_tool_item_id
    || previous.sequence_previews || next.sequence_previews) return next;
  if (previous.documents || next.documents) return retainEqualValue(previous, next);
  if (next.item?.kind === 'interaction' || next.item?.kind === 'steering') {
    const hash = next.item.deferred?.sha256;
    if (hash) return hash === (previous.item?.deferred?.sha256 ?? previous.hydratedDetailsHash) ? previous : next;
    return retainEqualValue(previous, next);
  }
  return previous;
}
const container = (node: ReadingKey) => node.kind === 'sequence' || node.kind === 'process';

type Direction = ReadingRequest['direction'];
type Disclosure = { parent: string; source: 'manual' | 'automatic' | 'navigation' };
type Boundary = { cursor: ReadingCursor } | { start_at: ReadingKey };
type Siblings = {
  tailLeaf?: string;
  initial?: ReadingKey;
  front?: { count: number; next?: ReadingCursor; revision: number; runID: string };
  owner?: Siblings; rows: readonly ReadingNode[]; turns: Map<string, ReadingTurn>; initialized: boolean;
  before?: Boundary; after?: Boundary; pending?: { controller: AbortController; promise: Promise<void> };
  lifetime: AbortController;
};
const windowCapacity = 160, pageSize = 40;
const siblings = (owner?: Siblings): Siblings => ({ owner, rows: [], turns: new Map(), initialized: false, lifetime: new AbortController() });
function terminalRun(owner: Siblings | undefined, process: ReadingNode | undefined) {
  if (process?.key.kind !== 'process' || !process.turn_id) return;
  const turn = owner?.turns.get(process.turn_id);
  if (turn?.outcome && turn.run_id === process.run_id) return turn.run_id;
}
type ReadingWindow = {
  threadID: string; generation: number; leaf: string; loadedTailRevision: number;
  lists: { id: string; parent?: string; rows: readonly ReadingNode[]; turns: Map<string, ReadingTurn>; tailLeaf?: string; initial?: ReadingKey; before?: Boundary; after?: Boundary }[];
  disclosures: ReadonlyMap<string, Disclosure>; collapsed: string[];
  offscreen?: ReadonlyMap<string, number>;
};

type BodyRead = (thread: string, request: FlowerHistoryBodyRequest, signal: AbortSignal) => Promise<FlowerHistoryBodyChunk>;
const utf8 = new TextEncoder();

function currentTextNode(list: Siblings, source: ReadingNode) {
  return list.rows.find(row => row === source || source.item?.body && row.item?.body === source.item.body
    && row.revision === source.revision && sameKey(row.key, source.key));
}

function completeReadingText(node: ReadingNode, range: ReadingTextRange): ReadingNode {
  const { textRange: _range, ...rest } = node;
  const { body: _body, ...item } = node.item!;
  return { ...rest, item: { ...item, text: range.parts.map(part => part.text).join('') } };
}

async function readCommittedPart(threadID: string, node: ReadingNode, reading: ReadingVersion, fetch: BodyRead, signal: AbortSignal, before: boolean, offset: number) {
  const body = node.item?.body;
  if (!body || !Number.isSafeInteger(body.bytes) || body.bytes < 0 || body.preview_bytes !== 0 || Boolean(node.item?.text)) throw new Error('Invalid committed body extent.');
  signal.throwIfAborted();
  const request = { reading, before: before || undefined, item_id: node.key.id, field: body.field, entry_id: body.entry_id, source_id: body.source_id, run_id: body.run_id, through_bytes: body.bytes, offset_bytes: offset };
  const chunk = await fetch(threadID, request, signal);
  signal.throwIfAborted();
  if (chunk.source_changed === true && reading.parent.kind === 'process' && node.item?.kind === 'assistant'
    && body.field === 'content' && body.source_id === node.key.id && !body.entry_id && !body.run_id
    && !chunk.run_id && !chunk.source_id && !chunk.entry_id && chunk.field === '' && chunk.offset_bytes === 0 && chunk.through_bytes === 0
    && chunk.thread_id === threadID && chunk.item_id === node.key.id && chunk.text === '' && chunk.bytes === 0
    && typeof chunk.reading_leaf === 'string' && chunk.reading_leaf) {
    return { retired: chunk.reading_leaf } as const;
  }
  return { ...validateCommittedChunk(threadID, request, chunk, node.textRange?.extent), retired: undefined };
}

export function validateCommittedChunk(threadID: string, request: FlowerHistoryBodyRequest, chunk: FlowerHistoryBodyChunk, extent?: number) {
  if (chunk.source_changed || chunk.thread_id !== threadID || chunk.item_id !== request.item_id || chunk.field !== request.field || chunk.run_id !== request.run_id || chunk.entry_id !== request.entry_id || chunk.source_id !== request.source_id
    || typeof chunk.text !== 'string' || !Number.isSafeInteger(chunk.bytes) || chunk.bytes < 0 || chunk.through_bytes !== chunk.bytes || chunk.bytes > request.through_bytes || extent !== undefined && extent !== chunk.bytes) throw new Error('Committed body source changed.');
  const size = utf8.encode(chunk.text).length;
  const start = chunk.offset_bytes, end = start + size;
  if (!Number.isSafeInteger(start) || start < 0 || end > chunk.bytes || size > 16 * 1024 || size === 0 && chunk.bytes !== 0 || (request.before ? end : start) !== request.offset_bytes) throw new Error('Invalid committed body progress.');
  return { start, end, extent: chunk.bytes, text: chunk.text };
}

export function createFlowerReadingDocument(threadID: string, load: (request: ReadingRequest, signal: AbortSignal) => Promise<ReadingPage>, changed: () => void,
  protect: (key: ReadingKey) => boolean = () => false, beforePublish: () => void = () => {}, retained?: ReadingWindow, refreshSource?: (leaf: string, stillRetired: () => boolean) => void) {
  // Scoped to this authorized document. No bytes or offsets enter the replacement range.
  const previousAnswer = new WeakMap<NonNullable<FlowerRuntimeCurrentItem['body']>, string>();
  let opened = new Map<string, Siblings>([[readingIdentity(readingRoot), siblings()]]);
  let generation = 0, disposed = false;
  let leaf = '';
  let closedPage: ReturnType<typeof retainFront>;
  let loadedTailRevision = 0;
  const titleArrivals = new Map<string, number>();
  const collapsed = new Set<string>();
  const disclosures = new Map<string, Disclosure>();
  const choices = (): ReadingChoices => ({ expanded: [...disclosures].filter(([, value]) => value.source === 'manual').map(([id, value]) => [id, value.parent]), collapsed: [...collapsed] });
  let navigation: { control: AbortController; returning?: () => boolean } | undefined;
  let refreshing: AbortController | undefined;
  let offscreenRows: (() => ReadonlyMap<string, number>) | undefined;
  if (retained?.threadID === threadID) {
    generation = retained.generation; leaf = retained.leaf; loadedTailRevision = retained.loadedTailRevision;
    for (const { id, parent, ...data } of retained.lists) {
      opened.set(id, { ...siblings(parent ? opened.get(parent) : undefined), ...data, initialized: true });
    }
    for (const id of retained.collapsed) collapsed.add(id);
    for (const [id, value] of retained.disclosures) disclosures.set(id, value);
  }
  function cancelRefresh() { refreshing?.abort(); refreshing = undefined; }
  function interruptNavigation() { navigation?.control.abort(); navigation = undefined; cancelRefresh(); }
  function cancelPage(list: Siblings) {
    list.pending?.controller.abort();
    list.pending = undefined;
  }
  function changeWindow() {
    // Composer contraction can move an old page boundary into the prefetch
    // margin during Send. Local reads and disclosure changes are allowed to
    // update that window, but cannot supersede an explicit return to latest.
    if (navigation?.returning?.()) cancelRefresh();
    else interruptNavigation();
  }
  function releaseNavigation(control: AbortController) {
    if (navigation?.control !== control) return;
    navigation = undefined;
    if (!disposed) changed();
  }
  const canRefresh = () => !disposed && Boolean(generation) && !navigation && ![...opened.values()].some(list => list.pending);
  const readPage = (request: ReadingRequest, signal: AbortSignal) => recoverHistoryRead(() => load(request, signal), signal);

  function forgetDisclosure(id: string) {
    disclosures.delete(id);
    for (const [child, value] of disclosures) if (value.parent === id) disclosures.delete(child);
  }

  function releaseMembers(key: ReadingKey) {
    const id = readingIdentity(key), list = opened.get(id);
    if (key.kind !== 'sequence' || !list) return false;
    list.lifetime.abort(); list.pending?.controller.abort(); list.pending = undefined;
    return opened.delete(id);
  }

  function receive(list: Siblings, request: ReadingRequest, page: ReadingPage, expectedGeneration = generation, parent = list.owner, parentLeaf = leaf) {
    if (page.thread_id !== threadID || !sameKey(page.parent, request.parent) || !Number.isSafeInteger(page.generation) || page.generation < 1
      || expectedGeneration && page.generation !== expectedGeneration || !Array.isArray(page.nodes) || page.nodes.length > request.limit) throw new Error('Invalid reading page.');
    const edgeIndex = request.direction === 'before' ? page.nodes.length - 1 : 0;
    if (request.start_at && (!page.nodes[edgeIndex] || !sameKey(page.nodes[edgeIndex].key, request.start_at))) throw new Error('Missing reading boundary.');
    const overlapping = list.initialized && request.start_at;
    const incoming = overlapping ? page.nodes.filter((_, index) => index !== edgeIndex) : page.nodes;
    const ids = new Set(list.rows.map(row => readingIdentity(row.key)));
    for (const row of incoming) {
      const key = readingIdentity(row.key);
      if (!row.key.id || ids.has(key) || row.revision < 1 || !Number.isSafeInteger(row.revision)) throw new Error('Invalid sibling identity.');
      ids.add(key);
    }
    const next = page.next;
    const edge = request.direction === 'before' ? page.nodes[0] : page.nodes.at(-1);
    if (next && (!edge || !sameKey(next.anchor, edge.key) || !sameKey(next.parent, request.parent) || next.thread_id !== threadID
      || next.generation !== page.generation || !next.scope)) throw new Error('Invalid reading continuation.');
    const turns = new Map(list.turns);
    for (const [id, turn] of Object.entries(page.turns ?? {})) {
      if (!page.nodes.some(row => row.turn_id === id)) throw new Error('Unexpected reading turn.');
      turns.set(id, turn);
    }
    const replaced = request.start_at ? list.rows.map(row => sameKey(row.key, request.start_at!) ? retainReadingNode(row, page.nodes[edgeIndex]) : row) : list.rows;
    const before = request.direction === 'before';
    let rows = before ? [...incoming, ...replaced] : [...replaced, ...incoming];
    let trim = Math.max(0, rows.length - windowCapacity);
    for (let count = 0; count < trim; count++) {
      const key = rows[before ? rows.length - 1 - count : count].key;
      const id = readingIdentity(key), child = opened.get(id);
      // Single tools load member pages inline without a disclosure. Only an
      // actual open group or a protected row should pin this page boundary.
      if (protect(key) || child && (key.kind !== 'sequence' || disclosures.has(id))) { trim = count; break; }
      // A refresh builds a separate list. Never cancel the published reader
      // while staging a page that may still be rejected.
      if (child?.owner === list) releaseMembers(key);
    }
    list[request.direction] = next ? { cursor: next } : undefined;
    if (trim) {
      rows = before ? rows.slice(0, -trim) : rows.slice(trim);
      list[before ? 'after' : 'before'] = { start_at: (before ? rows.at(-1)! : rows[0]).key };
      const retained = new Set(rows.map(row => row.turn_id));
      for (const id of turns.keys()) if (!retained.has(id)) turns.delete(id);
    }
    if (!list.initialized) {
      list.initial = request.start_at ?? page.nodes[before ? page.nodes.length - 1 : 0]?.key;
      if (!before && !request.start_at && !request.cursor && request.parent.kind === 'process' && page.leaf_id === parentLeaf) {
        const process = parent?.rows.find(row => sameKey(row.key, request.parent));
        const runID = terminalRun(parent, process);
        if (process && runID) list.front = { count: page.nodes.length, next, revision: process.revision, runID };
      }
    }
    // A standalone disclosure read can sample a newer journal than the root.
    // Prepending older pages does not move the boundary for new live work.
    if (!list.initialized || !before) list.tailLeaf = page.leaf_id;
    list.turns = turns;
    list.rows = rows;
    list.initialized = true;
  }

  function retainFront(key: ReadingKey, list: Siblings) {
    const front = list.front;
    if (!front || list.before) return;
    const nodes = list.rows.slice(0, front.count);
    const budget = 128 * 1024;
    let textSize = 0;
    for (const node of nodes) {
      textSize += (node.item?.text?.length ?? 0) + (node.textRange ? node.textRange.end - node.textRange.start : 0);
      if (textSize > budget || node.hydratedDetailsHash) return;
    }
    const turns = new Map<string, ReadingTurn>();
    for (const node of nodes) {
      if (!node.turn_id) continue;
      const turn = list.turns.get(node.turn_id);
      if (turn) turns.set(node.turn_id, turn);
    }
    const serialized = JSON.stringify([key, front, nodes, [...turns]]);
    if (serialized.length <= budget && utf8.encode(serialized).length <= budget) return { key, generation, front, nodes, turns };
  }

  function read(parent: ReadingKey, direction: Direction): Promise<void> {
    const list = opened.get(readingIdentity(parent));
    if (disposed || !list) return Promise.resolve();
    if (list.pending) return list.pending.promise;
    const boundary = list[direction];
    if (list.initialized && !boundary) return Promise.resolve();
    changeWindow();
    const request: ReadingRequest = { parent, direction, generation: generation || undefined, ...boundary, limit: pageSize };
    const controller = new AbortController();
    const promise = Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      try {
        const page = await readPage(request, controller.signal);
        if (!controller.signal.aborted) { beforePublish(); receive(list, request, page); if (!generation) leaf = page.leaf_id; generation = page.generation; }
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      } finally {
        if (list.pending?.controller === controller) { list.pending = undefined; if (!disposed) changed(); }
      }
    });
    list.pending = { controller, promise };
    changed();
    return promise;
  }

  function loadChildren(owner: Siblings, row: ReadingNode, direction: Direction, restoreFront = false) {
    const id = readingIdentity(row.key);
    let list = opened.get(id);
    if (!list) {
      list = siblings(owner);
      opened.set(id, list);
      if (restoreFront && direction === 'after' && closedPage && sameKey(closedPage.key, row.key)) {
        const cached = closedPage;
        closedPage = undefined;
        if (cached.generation === generation && cached.front.revision === row.revision && cached.front.runID === terminalRun(owner, row)) {
          list.rows = cached.nodes;
          list.turns = cached.turns;
          list.front = cached.front;
          list.initial = cached.nodes[0]?.key;
          list.after = cached.front.next && { cursor: cached.front.next };
          list.initialized = true;
          changed();
        }
      }
    }
    return list.initialized ? Promise.resolve() : read(row.key, direction);
  }

  function close(key: ReadingKey, manual = true) {
    if (!container(key)) return;
    changeWindow();
    const identity = readingIdentity(key), list = opened.get(identity);
    forgetDisclosure(identity);
    if (manual) collapsed.add(identity);
    if (!list) { changed(); return; }
    if (manual && key.kind === 'process') closedPage = retainFront(key, list);
    for (const [id, candidate] of opened) {
      for (let owner: Siblings | undefined = candidate; owner; owner = owner.owner) {
        if (owner !== list) continue;
        candidate.lifetime.abort(); candidate.pending?.controller.abort(); candidate.pending = undefined;
        opened.delete(id);
        break;
      }
    }
    changed();
  }

  async function reveal(key: ReadingKey, locate: FlowerReadingTransport['locate']) {
    if (disposed || !key.id) throw new Error('Unknown reading target.');
    interruptNavigation();
    const control = new AbortController();
    navigation = { control };
    try {
      const location = await recoverHistoryRead(() => locate(threadID, key, control.signal), control.signal);
      control.signal.throwIfAborted();
      if (location.thread_id !== threadID || !sameKey(location.key, key) || !Number.isSafeInteger(location.generation) || location.generation < 1
        || !Array.isArray(location.ancestors) || location.ancestors.length > 2) throw new Error('Invalid reading location.');
      const path = [...location.ancestors, key];
      const replacement = new Map<string, Siblings>();
      let parent = readingRoot, owner: Siblings | undefined;
      for (const target of path) {
        if (!target.id || !sameKey(parent, readingRoot) && !container(parent) || replacement.has(readingIdentity(target))) throw new Error('Invalid reading path.');
        const request: ReadingRequest = { parent, start_at: target, direction: 'after', limit: pageSize, generation: location.generation };
        const page = await readPage(request, control.signal);
        control.signal.throwIfAborted();
        const list = siblings(owner);
        receive(list, request, page, location.generation);
        list.before = { start_at: target };
        replacement.set(readingIdentity(parent), list);
        owner = list;
        parent = target;
      }
      beforePublish();
      for (const list of opened.values()) { list.lifetime.abort(); list.pending?.controller.abort(); list.pending = undefined; }
      generation = location.generation;
      const prior = new Map(disclosures);
      disclosures.clear();
      for (const [index, ancestor] of location.ancestors.entries()) {
        const id = readingIdentity(ancestor), parent = readingIdentity(index ? location.ancestors[index - 1] : readingRoot);
        disclosures.set(id, { parent, source: prior.get(id)?.source === 'manual' ? 'manual' : 'navigation' });
      }
      opened = replacement;
    } finally { releaseNavigation(control); }
  }

  async function openInterrupted(page: ReadingPage, execution: ReadingExecution, assistantID?: string) {
    interruptNavigation();
    const control = new AbortController();
    navigation = { control };
    const process: ReadingKey = { kind: 'process', id: execution.turn_id };
    const text: ReadingKey | undefined = assistantID ? { kind: 'item', id: assistantID } : undefined;
    const pageAt = async (parent: ReadingKey, direction: Direction, owner?: Siblings, start?: ReadingKey, initial?: ReadingPage) => {
      const request: ReadingRequest = { parent, direction, generation: page.generation, limit: pageSize, start_at: start };
      const result = initial ?? await readPage(request, control.signal);
      control.signal.throwIfAborted();
      const list = siblings(owner);
      receive(list, request, result, page.generation);
      if (start) list[direction === 'before' ? 'after' : 'before'] = { start_at: start };
      return list;
    };
    try {
      let root = await pageAt(readingRoot, 'before', undefined, undefined, page);
      if (!root.rows.some(row => sameKey(row.key, process))) root = await pageAt(readingRoot, 'before', undefined, process);
      if (!root.rows.some(row => sameKey(row.key, process) && row.turn_id === execution.turn_id && row.run_id === execution.run_id)) throw new Error('Invalid interrupted turn.');
      let children = await pageAt(process, 'before', root);
      if (text && !children.rows.some(row => sameKey(row.key, text))) children = await pageAt(process, 'after', root, text);
      if (text && !children.rows.some(row => sameKey(row.key, text) && row.run_id === execution.run_id && row.turn_id === execution.turn_id && row.item?.kind === 'assistant')) throw new Error('Invalid interrupted text.');
      control.signal.throwIfAborted();
      beforePublish();
      for (const list of opened.values()) { list.lifetime.abort(); list.pending?.controller.abort(); }
      opened = new Map([[readingIdentity(readingRoot), root], [readingIdentity(process), children]]);
      disclosures.clear();
      disclosures.set(readingIdentity(process), { parent: readingIdentity(readingRoot), source: 'automatic' });
      generation = page.generation;
      leaf = page.leaf_id;
    } finally { releaseNavigation(control); }
  }

  async function refresh(followLatest = false, active?: ReadingExecution, tailPage?: ReadingPage, live = false) {
    if (!canRefresh()) return false;
    cancelRefresh();
    const controller = new AbortController(); refreshing = controller;
    const sample = async (attempt: number) => {
      const prepared = new Map<Siblings, Siblings>();
      let sampledLeaf: string | undefined;
      for (const [id, list] of opened) {
        if (!list.initialized || list.pending) continue;
        const [kind, item] = JSON.parse(id) as [ReadingKey['kind'], string];
        const parent: ReadingKey = { kind, id: item };
        const newOwner = list.owner && prepared.get(list.owner);
        const ownerNode = newOwner?.rows.find(row => sameKey(row.key, parent));
        if (list.owner && !ownerNode) continue;
        const next = siblings(list.owner);
        const activeProcess = parent.kind === 'process' && active && ownerNode?.turn_id === active.turn_id && ownerNode.run_id === active.run_id;
        const atTail = followLatest && (activeProcess || !list.after && !list.owner);
        const direction = atTail ? 'before' : 'after';
        const start = !atTail && list.before ? list.rows[0]?.key : undefined;
        let boundary: Boundary | undefined = start && { start_at: start };
        const far = atTail ? list.rows[0] : list.rows.at(-1);
        let received = 0, completingTurn = false;
        do {
          // The tail baseline can be shorter than a page. A full last
          // prepend would overflow capacity and evict the newest rows from
          // the staged window, before they can even reach the viewport.
          const limit = atTail ? Math.min(pageSize, windowCapacity - received) : pageSize;
          const request: ReadingRequest = { parent, direction, generation, ...boundary, limit };
          const page: ReadingPage = !attempt && atTail && !list.owner && !boundary && tailPage ? tailPage : await load(request, controller.signal);
          controller.signal.throwIfAborted();
          sampledLeaf ??= page.leaf_id;
          if (sampledLeaf !== page.leaf_id) return { from: sampledLeaf, to: page.leaf_id };
          receive(next, request, page, generation, newOwner, sampledLeaf);
          received += page.nodes.length;
          // A paused reader refreshes from the first mounted row. When the
          // previous tail process ends exactly on the page boundary, its
          // answer can move to the next root row. Read that page in the same
          // leaf before removing the process body, without chasing history.
          if (completingTurn) break;
          if (far && page.nodes.some(row => sameKey(row.key, far.key))) {
            if (atTail || list.owner || list.after || far.key.kind !== 'process' || !page.next || !sameKey(page.next.anchor, far.key)) break;
            completingTurn = true;
          }
          boundary = page.next && { cursor: page.next };
        } while (boundary && (!atTail || received < windowCapacity) && (completingTurn || received < Math.max(pageSize, list.rows.length)));
        if (start && !next.before) next.before = { start_at: start };
        prepared.set(list, next);
      }
      controller.signal.throwIfAborted();
      beforePublish();
      titleArrivals.clear();
      const deadline = performance.now() + 450;
      for (const [id, list] of opened) {
        const result = prepared.get(list);
        if (!result) {
          if (list.owner && prepared.has(list.owner) && !list.owner.rows.some(row => readingIdentity(row.key) === id) || list.owner?.lifetime.signal.aborted) {
            list.lifetime.abort(); list.pending?.controller.abort(); opened.delete(id);
            if (!list.owner?.owner) forgetDisclosure(id);
          }
          continue;
        }
        const prior = new Map(list.rows.map(row => [readingIdentity(row.key), row]));
        const liveTail = live && active && !list.after && !result.after && leaf !== sampledLeaf;
        let lastKnown = -1;
        if (liveTail) for (let index = result.rows.length - 1; index >= 0; index--) {
          if (prior.has(readingIdentity(result.rows[index].key))) { lastKnown = index; break; }
        }
        list.rows = result.rows.map((row, index) => {
          const previous = prior.get(readingIdentity(row.key));
          if (liveTail && row.turn_id === active.turn_id && row.run_id === active.run_id) {
            const appended = !previous && (lastKnown >= 0 || !list.rows.length) && index > lastKnown;
            if (appended && row.tool) titleArrivals.set(row.key.id, deadline);
            if (row.sequence_previews && !opened.has(readingIdentity(row.key))) {
              const known = new Set(previous?.sequence_previews?.map(tool => tool.item_id));
              for (const tool of row.sequence_previews) if (appended || previous && !known.has(tool.item_id)) titleArrivals.set(tool.item_id, deadline);
            }
          }
          if (previous?.revision === row.revision) return retainReadingNode(previous, row);
          const item = row.item;
          if (!list.owner && !previous && item?.final && item.kind === 'assistant' && item.body && row.turn_id && row.run_id) {
            // The final marker moves an existing message out of its process.
            // Its earlier body may already have replaced the streaming draft.
            const process = opened.get(readingIdentity({ kind: 'process', id: row.turn_id }));
            const old = process?.rows.find(value => sameKey(value.key, row.key));
            if (old?.item?.kind === 'assistant' && old.turn_id === row.turn_id && old.run_id === row.run_id
              && old.item.canonical_ordinal === item.canonical_ordinal && old.revision < row.revision && old.item.text
              && !old.item.body && item.body.source_id === row.key.id && item.body.field === 'content'
              && utf8.encode(old.item.text).length === item.body.bytes) {
              previousAnswer.set(item.body, old.item.text);
            }
          }
          if (followLatest && !previous?.item?.canonical_ordinal && leaf !== sampledLeaf && !result.after && item?.kind === 'assistant'
            && item.canonical_ordinal > 0 && !item.body && item.text?.trim()) {
            const revision = Date.parse(row.created_at);
            if (revision > loadedTailRevision) loadedTailRevision = revision;
          }
          return row;
        });
        list.before = result.before; list.after = result.after; list.turns = result.turns;
        list.front = result.front;
        list.tailLeaf = result.tailLeaf;
      }
      leaf = sampledLeaf ?? leaf;
      changed();
      return true as const;
    };
    try { return await recoverHistoryRead(sample, controller.signal); }
    catch (error) { if (!controller.signal.aborted) throw error; return false; }
    finally { if (refreshing === controller) refreshing = undefined; }
  }

  async function latest(active?: ReadingExecution, stillRequested = () => true) {
    const rootID = readingIdentity(readingRoot), root = opened.get(rootID);
    if (disposed || !root) return;
    const activeNode = active && root.rows.find(row => row.key.kind === 'process' && row.turn_id === active.turn_id && row.run_id === active.run_id);
    const activeList = activeNode && opened.get(readingIdentity(activeNode.key));
    // The automatic opening may still be fetching the first tool or text.
    // That read owns initialization, including the boundary for a long turn.
    if (!root.after && activeList?.pending && !activeList.initialized) {
      await activeList.pending.promise;
      if (disposed || activeList.lifetime.signal.aborted || !stillRequested()) return;
    }
    for (const list of [root, activeList]) {
      if (!list?.initialized || !list.pending) continue;
      cancelPage(list);
      changed();
    }
    if (!root.after && !(activeList?.after && activeNode)) return;
    interruptNavigation();
    const target = !root.after && activeList && activeNode ? { key: activeNode.key, list: activeList } : { key: readingRoot, list: root };
    const control = new AbortController(); navigation = { control, returning: stillRequested };
    try {
      const request: ReadingRequest = { parent: target.key, direction: 'before', limit: pageSize, generation };
      const page = await readPage(request, control.signal);
      control.signal.throwIfAborted();
      if (!stillRequested()) return;
      const next = siblings(target.list.owner);
      receive(next, request, page);
      beforePublish();
      if (target.list !== root) {
        if (target.list.lifetime.signal.aborted) return;
        cancelPage(target.list);
        const previous = new Map(target.list.rows.map(row => [readingIdentity(row.key), row]));
        target.list.rows = next.rows.map(row => {
          const retained = previous.get(readingIdentity(row.key));
          return retainReadingNode(retained, row);
        });
        target.list.before = next.before;
        target.list.after = next.after;
        target.list.turns = next.turns;
        target.list.tailLeaf = next.tailLeaf;
        for (const row of next.rows) {
          if (row.item?.kind === 'assistant' && row.item.canonical_ordinal > 0 && !row.item.body && row.item.text?.trim()) {
            const revision = Date.parse(row.created_at);
            if (revision > loadedTailRevision) loadedTailRevision = revision;
          }
        }
        changed();
        return;
      }
      for (const list of opened.values()) { list.lifetime.abort(); list.pending?.controller.abort(); list.pending = undefined; }
      disclosures.clear();
      opened = new Map([[rootID, next]]); generation = page.generation; leaf = page.leaf_id;
    } finally { releaseNavigation(control); }
  }

  const finalResponseItems = (parent: ReadingKey, turnID: string, runID: string) => {
    const list = opened.get(readingIdentity(parent));
    const turn = list?.owner?.turns.get(turnID) ?? list?.turns.get(turnID);
    if (!list?.initialized || !turn || turn.run_id !== runID || turn.final_boundary_complete !== true || list.after) return;
    const items = list.rows.filter(row => row.turn_id === turnID && row.run_id === runID && row.item?.kind === 'assistant' && row.item.final === true);
    if (!items.length) return;
    return { items, complete: !list.before };
  };

  return {
    retainedRowHeights: retained?.offscreen,
    presentedAnswer: (node: ReadingNode) => node.item?.body && previousAnswer.get(node.item.body),
    claimTitle(id: string) {
      const deadline = titleArrivals.get(id);
      titleArrivals.delete(id);
      return deadline !== undefined && deadline > performance.now();
    },
    trackRows(reader?: () => ReadonlyMap<string, number>) { offscreenRows = reader; },
    retain(): ReadingWindow | undefined {
      if (disposed || !generation || opened.size > 16) return;
      const lists: ReadingWindow['lists'] = [];
      const parents = new Map<Siblings, string>();
      let count = 0, textSize = 0;
      for (const [id, list] of opened) {
        count += list.rows.length;
        if (!list.initialized || count > 320) return;
        for (const row of list.rows) {
          textSize += (row.item?.text?.length ?? 0) + (row.textRange ? row.textRange.end - row.textRange.start : 0);
          if (textSize > 512 * 1024) return;
        }
        parents.set(list, id);
        lists.push({ id, parent: list.owner && parents.get(list.owner), rows: list.rows, turns: list.turns, tailLeaf: list.tailLeaf, initial: list.initial, before: list.before, after: list.after });
      }
      return { threadID, generation, leaf, loadedTailRevision, lists, disclosures: new Map(disclosures), collapsed: [...collapsed], offscreen: offscreenRows?.() };
    },
    acceptOpening(page: ReadingPage) {
      if (disposed || generation && page.generation <= generation) throw new Error('Reading opening was superseded.');
      const list = siblings();
      const request: ReadingRequest = { parent: readingRoot, direction: 'before', limit: pageSize };
      receive(list, request, page, page.generation);
      interruptNavigation();
      for (const prior of opened.values()) { prior.lifetime.abort(); prior.pending?.controller.abort(); }
      opened = new Map([[readingIdentity(readingRoot), list]]);
      disclosures.clear(); collapsed.clear(); loadedTailRevision = 0;
      closedPage = undefined;
      generation = page.generation;
      leaf = page.leaf_id;
      changed();
    },
    initial: (parent: ReadingKey) => opened.get(readingIdentity(parent))?.initial,
    read,
    canRefresh, refresh, cancelRefresh,
    answerState(execution: ReadingExecution, itemID: string): 'absent' | 'loading' | 'ready' {
      for (const parent of [readingRoot, { kind: 'process' as const, id: execution.turn_id }]) {
        const row = opened.get(readingIdentity(parent))?.rows.find(row => row.key.kind === 'item' && row.key.id === itemID);
        if (row?.turn_id === execution.turn_id && row.run_id === execution.run_id && row.item?.kind === 'assistant') {
          if (!row.item.body) return 'ready';
          const range = row.textRange;
          return range?.start === 0 && range.end === range.extent && range.extent === row.item.body.bytes ? 'ready' : 'loading';
        }
      }
      return 'absent';
    },
    latest,
    reveal,
    openInterrupted,
    formatText(parent: ReadingKey, node: ReadingNode) {
      const list = opened.get(readingIdentity(parent));
      const range = node.textRange;
      if (disposed || !list?.rows.includes(node) || !node.item || !range || range.start !== 0 || range.end !== range.extent) return;
      const complete = completeReadingText(node, range);
      beforePublish();
      list.rows = list.rows.map(row => row === node ? complete : row);
      changed();
    },
    async textForAction(parent: ReadingKey, source: ReadingNode, fetch: BodyRead, signal: AbortSignal) {
      const list = opened.get(readingIdentity(parent));
      const node = list && currentTextNode(list, source);
      if (disposed || !list || !node?.item) throw new Error('Reading source is unavailable.');
      const interest = AbortSignal.any([signal, list.lifetime.signal]);
      interest.throwIfAborted();
      if (!node.item.body) return node.item.text ?? '';
      if (node.textRange?.start === 0 && node.textRange.end === node.textRange.extent) return node.textRange.parts.map(part => part.text).join('');
      const version = { parent, generation, revision: node.revision };
      const parts: string[] = [];
      let offset = 0, extent = node.textRange?.extent ?? node.item.body.bytes;
      while (offset < extent) {
        const part = await readCommittedPart(threadID, node, version, fetch, interest, false, offset);
        if (part.retired !== undefined) throw new Error('Reading source changed.');
        if (part.extent !== extent) throw new Error('Committed body extent changed.');
        parts.push(part.text);
        offset = part.end;
      }
      interest.throwIfAborted();
      if (generation !== version.generation || !list.rows.some(row => sameKey(row.key, node.key) && row.revision === node.revision)) throw new Error('Reading source changed.');
      return parts.join('');
    },
    async hydrateText(parent: ReadingKey, source: ReadingNode, fetch: BodyRead, signal: AbortSignal, direction: Direction = 'after') {
      const list = opened.get(readingIdentity(parent));
      const node = list && currentTextNode(list, source);
      if (disposed || !list || !node?.item?.body) return;
      const interest = AbortSignal.any([signal, list.lifetime.signal]);
      const prior = node.textRange;
      const before = prior && node.item.kind === 'assistant' ? prior.start > 0 : direction === 'before';
      if (prior && (before ? prior.start === 0 : prior.end === prior.extent)) return;
      const offset = before ? prior?.start ?? node.item.body.bytes : prior?.end ?? 0;
      const version = { parent, generation, revision: node.revision };
      const chunk = await readCommittedPart(threadID, node, version, fetch, interest, before, offset);
      if (chunk.retired !== undefined) {
        if (disposed || !currentTextNode(list, node)) return;
        if (!refreshSource || chunk.retired === leaf) throw new Error('Unconfirmed reading transition.');
        refreshSource(chunk.retired, () => !list.lifetime.signal.aborted && Boolean(currentTextNode(list, node)));
        return 'source_changed' as const;
      }
      const part = { start: chunk.start, text: chunk.text };
      const textRange = { start: before ? chunk.start : prior?.start ?? chunk.start, end: before ? prior?.end ?? chunk.end : chunk.end, extent: chunk.extent,
        parts: before ? [part, ...(prior?.parts ?? [])] : [...(prior?.parts ?? []), part] };
      interest.throwIfAborted();
      const accepted = list.rows.find(row => sameKey(row.key, node.key));
      if (!accepted?.item || accepted.revision !== node.revision || accepted.item.body !== node.item.body || accepted.textRange !== node.textRange) return;
      // Only contiguous committed bytes can replace a draft. A transport chunk
      // may split any Markdown construct, including the opening of a fence.
      const complete = textRange.start === 0 && textRange.end === textRange.extent;
      // Return the read slot after each chunk, without invalidating the whole
      // timeline or replacing the visible marker until Markdown is ready.
      const pending = accepted.item.kind === 'assistant' && !complete;
      const keepUserSelection = (accepted.item.kind === 'user' || accepted.item.kind === 'steering') && textRange.parts.length > 1;
      const replacement = complete && !keepUserSelection
        ? completeReadingText(accepted, textRange)
        : { ...accepted, textRange };
      if (!pending) beforePublish();
      list.rows = list.rows.map(row => row === accepted ? replacement : row);
      if (pending) return true;
      changed();
    },
    async hydrateDetails(parent: ReadingKey, node: ReadingNode, fetch: FlowerReadingTransport['details'], signal: AbortSignal) {
      const list = opened.get(readingIdentity(parent));
      const ref = node.item?.deferred;
      if (disposed || !list || !list.rows.includes(node) || !ref) return;
      const interest = AbortSignal.any([signal, list.lifetime.signal]);
      interest.throwIfAborted();
      const details = await fetch(threadID, { parent, generation, revision: node.revision, item_id: node.key.id, sha256: ref.sha256 }, interest);
      interest.throwIfAborted();
      const accepted = list.rows.find(row => sameKey(row.key, node.key));
      if (!accepted?.item || accepted.revision !== node.revision || accepted.item.deferred !== ref) return;
      beforePublish();
      const item = { ...accepted.item, goal: details.goal, steering: details.steering, sources: details.sources, references: details.references, attachments: details.attachments, context: details.context, rule_sources: details.rule_sources, interaction: details.interaction };
      delete item.deferred;
      list.rows = list.rows.map(row => row === accepted ? { ...row, item, hydratedDetailsHash: ref.sha256 } : row);
      changed();
    },
    generation: () => generation,
    leaf: () => leaf,
    tailLeaf: (parent: ReadingKey) => opened.get(readingIdentity(parent))?.tailLeaf,
    loadedTailRevision: () => loadedTailRevision,
    ready: () => opened.get(readingIdentity(readingRoot))?.initialized === true,
    initialized: (parent: ReadingKey) => opened.get(readingIdentity(parent))?.initialized === true,
    latestUserAtTail() {
      const root = opened.get(readingIdentity(readingRoot));
      if (!root || root.after) return;
      for (let i = root.rows.length - 1; i >= 0; i--) if (root.rows[i].item?.kind === 'user') return root.rows[i].key.id;
    },
    rows: (parent: ReadingKey) => opened.get(readingIdentity(parent))?.rows ?? [],
    finalResponseItems,
    isLastFinalResponseItem(parent: ReadingKey, node: ReadingNode) {
      return finalResponseItems(parent, node.turn_id ?? '', node.run_id ?? '')?.items.at(-1) === node;
    },
    publishedInputs: () => Array.from(opened.values()).flatMap(list => list.rows.filter(row => row.item?.kind === 'user' || row.item?.kind === 'steering')),
    turn: (parent: ReadingKey, id: string) => opened.get(readingIdentity(parent))?.turns.get(id),
    loading: (parent: ReadingKey) => Boolean(opened.get(readingIdentity(parent))?.pending),
    expanded: (key: ReadingKey) => disclosures.has(readingIdentity(key)),
    automatic: (key: ReadingKey) => disclosures.get(readingIdentity(key))?.source === 'automatic',
    foldActivities(key: ReadingKey) {
      const id = readingIdentity(key), list = opened.get(id);
      if (!list) return;
      collapsed.add(id);
      forgetDisclosure(id);
      disclosures.set(id, { parent: readingIdentity(readingRoot), source: 'automatic' });
      for (const row of list.rows) if (container(row.key)) close(row.key, false);
      changed();
    },
    manuallyClosed: (key: ReadingKey) => collapsed.has(readingIdentity(key)),
    choices,
    restoreChoices: async (choices: ReadingChoices) => {
      for (const id of choices.collapsed) collapsed.add(id);
      const wanted = new Map(choices.expanded);
      async function restore(parent: ReadingKey) {
        const owner = opened.get(readingIdentity(parent));
        if (!owner) return;
        for (const [id, scope] of wanted) if (scope === readingIdentity(parent)) disclosures.set(id, { parent: scope, source: 'manual' });
        for (const row of owner.rows) {
          const id = readingIdentity(row.key);
          if (disposed || !container(row.key) || !wanted.has(id) && !opened.has(id)) continue;
          if (!opened.has(id)) {
            opened.set(id, siblings(owner));
            await read(row.key, 'after');
          }
          await restore(row.key);
        }
      }
      await restore(readingRoot);
    },
    // If both boundaries fit, prefetch must not evict the opposite edge.
    // A deliberate page request still advances a full window.
    canPrefetch: (key: ReadingKey) => (opened.get(readingIdentity(key))?.rows.length ?? 0) + pageSize <= windowCapacity,
    hasMore: (key: ReadingKey, direction: 'before' | 'after') => Boolean(opened.get(readingIdentity(key))?.[direction]),
    expandSequence(parent: ReadingKey, key: ReadingKey) {
      const id = readingIdentity(key);
      if (disclosures.get(id)?.source === 'manual') return;
      collapsed.delete(id);
      disclosures.set(id, { parent: readingIdentity(parent), source: 'manual' });
      changed();
    },
    loadMembers(parent: ReadingKey, key: ReadingKey) {
      const owner = opened.get(readingIdentity(parent)), row = owner?.rows.find(row => sameKey(row.key, key));
      if (disposed || !owner || key.kind !== 'sequence' || !row) return Promise.reject(new Error('Unknown reading sequence.'));
      return loadChildren(owner, row, 'after');
    },
    releaseMembers(key: ReadingKey) {
      if (releaseMembers(key)) changed();
    },
    open(parent: ReadingKey, key: ReadingKey, direction: Direction = 'after', automatic = false) {
      changeWindow();
      const owner = opened.get(readingIdentity(parent));
      const process = owner?.rows.find(row => sameKey(row.key, key));
      if (disposed || !owner || !container(key) || !process) return Promise.reject(new Error('Unknown reading parent.'));
      const id = readingIdentity(key);
      const source = automatic ? 'automatic' : 'manual';
      const updated = disclosures.get(id)?.source !== source || collapsed.has(id);
      disclosures.set(id, { parent: readingIdentity(parent), source });
      collapsed.delete(id);
      const demand = loadChildren(owner, process, direction, !automatic);
      if (updated) changed();
      return demand;
    },
    close,
    dispose() {
      disposed = true;
      closedPage = undefined;
      interruptNavigation();
      for (const list of opened.values()) { list.lifetime.abort(); list.pending?.controller.abort(); list.pending = undefined; }
      opened.clear();
    },
  };
}
