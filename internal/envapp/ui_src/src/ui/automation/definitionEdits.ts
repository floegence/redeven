import { rawNumber } from "./exactJSON";
import type { Definition, FlowNode } from './api';
export type EditTarget = {
  node_path: string[];
  member?: {
    collection: 'references' | 'items' | 'depends_on' | 'attachments' | 'attachment_ids';
    id?: string;
    value?: string;
  };
};
export type EditExpectation = { exists: boolean; value?: unknown };
export type EditOperation = {
  op: 'set' | 'replace_text' | 'insert' | 'remove' | 'move';
  target: EditTarget;
  path?: string;
  value?: unknown;
  old_string?: string;
  new_string?: string;
  before_id?: string;
  expect?: EditExpectation;
  destination?: { target: EditTarget; path: string; before_id?: string };
};
export type DefinitionChange = {
  target: EditTarget;
  path: string;
  kind: string;
  before: EditExpectation;
  after: EditExpectation;
  from?: EditTarget;
};
export type EditReceipt = {
  restored_version?: number;
  undo_of?: string;
  request_id: string;
  workflow_id: string;
  base_revision: number;
  revision: number;
  changed: boolean;
  summary: string;
  changes: DefinitionChange[];
  validation: {
    node_id?: string;
    node_path?: string[];
    field: string;
    code: string;
  }[];
  created_at: string;
};
export const pointerKey = (key: string) =>
  key.replaceAll('~', '~0').replaceAll('/', '~1');
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value) && !rawNumber(value);
export function equivalentValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (rawNumber(a) || rawNumber(b)) return JSON.stringify(a) === JSON.stringify(b);
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => equivalentValue(v, b[i]));
  if (object(a) && object(b)) {
    const keys = Object.keys(a).filter((k) => a[k] !== undefined),
      other = Object.keys(b).filter((k) => b[k] !== undefined);
    return (
      keys.length === other.length &&
      keys.every((k) => Object.hasOwn(b, k) && equivalentValue(a[k], b[k]))
    );
  }
  return false;
}
/** Turn local canvas intent into scoped edits; the server owns application and validation. */
export function definitionEdits(
  before: Definition,
  after: Definition,
): EditOperation[] {
  const out: EditOperation[] = [];
  const walk = (
    a: unknown,
    b: unknown,
    target: EditTarget,
    path: string,
    indexed = false,
  ): void => {
    if (equivalentValue(a, b)) return;
    const collection = path.slice(1);
    const structural =
      !target.member &&
      ['nodes', 'steps', 'references', 'items', 'depends_on', 'attachments', 'attachment_ids'].includes(
        collection,
      );
    if (
      structural &&
      (Array.isArray(a) || a === undefined || a === null) &&
      Array.isArray(b) &&
      (collection !== 'items' || b.length > 0 || Array.isArray(a))
    ) {
      const left = (a ?? []) as Record<string, unknown>[],
        right = b as Record<string, unknown>[];
      const id = (v: unknown): string =>
        ['depends_on', 'attachment_ids'].includes(collection)
          ? String(v)
          : String((v as { id: string }).id);
      const member = (key: string): EditTarget =>
        collection === 'nodes' || collection === 'steps'
          ? { node_path: [...target.node_path, key] }
          : {
              ...target,
              member:
                ['depends_on', 'attachment_ids'].includes(collection)
                  ? { collection: collection as 'depends_on' | 'attachment_ids', value: key }
                  : {
                      collection: collection as 'references' | 'items' | 'attachments',
                      id: key,
                    },
            };
      for (const v of left)
        if (!right.some((n) => id(n) === id(v)))
          out.push({
            op: 'remove',
            target: member(id(v)),
            expect: { exists: true, value: v },
          });
      for (const v of right) {
        const previous = left.find((n) => id(n) === id(v));
        if (previous === undefined)
          out.push({ op: 'insert', target, path, value: v });
        else if (!['depends_on', 'attachment_ids'].includes(collection))
          walk(previous, v, member(id(v)), '');
      }
      if (!['depends_on', 'attachment_ids'].includes(collection)) {
        const order = [
          ...left.filter((v) => right.some((n) => id(n) === id(v))).map(id),
          ...right.filter((v) => !left.some((n) => id(n) === id(v))).map(id),
        ];
        for (let i = right.length - 1; i >= 0; i--) {
          const key = id(right[i]),
            anchor = i + 1 < right.length ? id(right[i + 1]) : undefined;
          const current = order.indexOf(key),
            next = current + 1 < order.length ? order[current + 1] : undefined;
          if (next !== anchor) {
            out.push({
              op: 'move',
              target: member(key),
              destination: {
                target,
                path,
                ...(anchor ? { before_id: anchor } : {}),
              },
            });
            order.splice(current, 1);
            order.splice(anchor ? order.indexOf(anchor) : order.length, 0, key);
          }
        }
      }
      return;
    }
    if (object(a) && object(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
        if (key !== 'id' || path !== '')
          walk(a[key], b[key], target, `${path}/${pointerKey(key)}`, indexed);
      return;
    }
    if (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      !structural
    ) {
      for (let i = 0; i < a.length; i++)
        walk(a[i], b[i], target, `${path}/${i}`, true);
      return;
    }
    out.push({
      op: b === undefined ? 'remove' : 'set',
      target,
      path,
      ...(b !== undefined ? { value: b } : {}),
      ...(indexed
        ? {
            expect: {
              exists: a !== undefined,
              ...(a !== undefined ? { value: a } : {}),
            },
          }
        : {}),
    });
  };
  walk(before, after, { node_path: [] }, '');
  return out;
}
export function changeTargetLabel(
  definition: Definition,
  target: EditTarget,
): string {
  let nodes: FlowNode[] = definition.nodes;
  const titles: string[] = [];
  for (const id of target.node_path) {
    const node = nodes.find((n) => n.id === id);
    titles.push(node?.title ?? id);
    nodes = node?.steps ?? [];
  }
  if (target.member) titles.push(target.member.id ?? target.member.value ?? '');
  return titles.join(' / ') || definition.title;
}
