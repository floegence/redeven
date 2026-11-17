import type { Definition } from './api';
import {
  definitionEdits,
  type DefinitionChange,
  type EditOperation,
  type EditTarget,
} from './definitionEdits';
type Value = Record<string, unknown>;
function target(definition: Definition, selected: EditTarget): Value {
  let value = definition as unknown as Value;
  selected.node_path.forEach((id, i) => {
    value = (value[i === 0 ? 'nodes' : 'steps'] as Value[]).find(
      (n) => n.id === id,
    )!;
  });
  if (selected.member)
    value = (value[selected.member.collection] as Value[]).find((v) =>
      selected.member!.collection === 'depends_on'
        ? String(v) === selected.member!.value
        : v.id === selected.member!.id,
    )!;
  return value;
}
export function applyFixtureEdits(
  base: Definition,
  operations: EditOperation[],
): Definition {
  const next = structuredClone(base);
  for (const op of operations) {
    const value = target(next, op.target),
      parts = (op.path ?? '')
        .split('/')
        .slice(1)
        .map((v) => v.replaceAll('~1', '/').replaceAll('~0', '~'));
    if (
      op.op === 'set' ||
      op.op === 'replace_text' ||
      (op.op === 'remove' && parts.length)
    ) {
      let obj = value;
      for (const key of parts.slice(0, -1)) obj = obj[key] as Value;
      const key = parts.at(-1)!;
      if (op.op === 'remove') delete obj[key];
      else
        obj[key] =
          op.op === 'replace_text'
            ? String(obj[key]).replace(op.old_string!, op.new_string!)
            : structuredClone(op.value);
    } else if (op.op === 'insert') {
      const collection = parts[0],
        list = (value[collection] ??= []) as unknown[];
      const at = op.before_id
        ? list.findIndex((v) => (v as Value).id === op.before_id)
        : list.length;
      list.splice(at, 0, structuredClone(op.value));
    } else if (op.op === 'remove' && op.target.member) {
      const member = op.target.member,
        parent = target(next, { node_path: op.target.node_path });
      parent[member.collection] = (parent[member.collection] as Value[]).filter(
        (v) =>
          member.collection === 'depends_on'
            ? String(v) !== member.value
            : v.id !== member.id,
      );
    } else if (op.op === 'remove') {
      const parent = target(next, {
        node_path: op.target.node_path.slice(0, -1),
      });
      const key = op.target.node_path.length === 1 ? 'nodes' : 'steps';
      parent[key] = (parent[key] as Value[]).filter(
        (v) => v.id !== op.target.node_path.at(-1),
      );
    }
  }
  return next;
}
export function fixtureDiff(
  before: Definition,
  after: Definition,
): DefinitionChange[] {
  return definitionEdits(before, after).map((op) => {
    let old: unknown;
    try {
      old = target(before, op.target);
      for (const part of (op.path ?? '').split('/').slice(1))
        old = (old as Value)[part];
    } catch {
      old = undefined;
    }
    return {
      target: op.target,
      path: op.path ?? '',
      kind:
        op.op === 'remove'
          ? 'removed'
          : op.op === 'insert'
            ? 'added'
            : 'modified',
      before: { exists: old !== undefined, value: old },
      after: { exists: op.op !== 'remove', value: op.value },
    };
  });
}
