import { createEffect, createSignal, onCleanup, untrack, type Accessor } from 'solid-js';
import type { FlowerScrollTailController } from './flowerScrollTail';
import { hasSelectedRange } from './flowerSelection';
import type { FlowerToolSequenceProjection } from './flowerToolSequences';

export type FlowerToolSequenceElement = Readonly<{
  node: HTMLDivElement;
  slot: HTMLDivElement;
  body: HTMLDivElement;
}>;

// Rendering remains with each canonical row's Solid owner. Only placement is
// shared, so a growing sequence gains one viewport without recreating details.
export function createFlowerToolSequenceLayout(projection: Accessor<FlowerToolSequenceProjection>, outerScroll: FlowerScrollTailController) {
  const elements = new Map<string, FlowerToolSequenceElement>();
  const [revision, setRevision] = createSignal(0);
  let disposed = false;
  let scheduled = false;
  let destinationWaiting = false;
  const owners = new Map<string, { key: string; element: FlowerToolSequenceElement }>();
  const registrations = new Set<string>();
  let placed: FlowerToolSequenceProjection | undefined;
  const move = (parent: HTMLElement, node: HTMLElement, before: ChildNode | null, beforeMove?: () => void) => {
    if (node.parentNode === parent && node.nextSibling === before) return;
    beforeMove?.();
    // Native movement retains embedded content and focus, but selection ranges
    // still need explicit restoration when a prepended group adopts old rows.
    const target = parent as HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void };
    const focus = node.contains(document.activeElement) ? document.activeElement as HTMLElement : undefined;
    if (target.moveBefore && parent.isConnected && node.isConnected) target.moveBefore(node, before);
    else parent.insertBefore(node, before);
    if (focus && document.activeElement !== focus) focus.focus({ preventScroll: true });
  };
  const reading = new Map<string, { body: HTMLElement; bodyTop: number; anchor?: HTMLElement; top: number }>();
  const captureReading = (current: FlowerToolSequenceProjection) => {
    for (const [key, value] of owners) {
      const next = current.groups.get(key);
      if (!next || next.nodeKeys[0] === value.key || reading.has(key)) continue;
      const owner = value.element;
      const bounds = owner.body.getBoundingClientRect();
      if (!bounds.height) continue;
      const focus = document.activeElement instanceof HTMLElement && owner.body.contains(document.activeElement)
        ? document.activeElement.closest<HTMLElement>('[data-flower-activity-item-id], [data-flower-message-id]') : undefined;
      const visible = document.elementFromPoint(Math.max(0, bounds.left + bounds.width / 2), Math.max(0, bounds.top + Math.min(12, bounds.height / 2)))
        ?.closest<HTMLElement>('[data-flower-activity-item-id], [data-flower-message-id]');
      const anchor = focus ?? (visible && owner.body.contains(visible) ? visible : undefined);
      reading.set(key, { body: owner.body, bodyTop: bounds.top, anchor, top: anchor?.getBoundingClientRect().top ?? 0 });
    }
  };
  const place = () => {
    scheduled = false;
    if (disposed) return;
    if (destinationWaiting) {
      destinationWaiting = false;
      outerScroll.measureAfterLayout();
    }
    const current = untrack(projection);
    // Projection facts are immutable. Status/title updates do not move rows;
    // append, prepend, split and registration affect only their own groups.
    const changed = new Set<string>();
    const rows = new Set(registrations);
    registrations.clear();
    for (const [key, prior] of current === placed ? [] : placed?.groups ?? []) {
      const next = current.groups.get(key);
      if (next === prior || next && next.nodeKeys.length === prior.nodeKeys.length
        && next.nodeKeys.every((node, index) => node === prior.nodeKeys[index])) continue;
      changed.add(key);
      for (const node of prior.nodeKeys) rows.add(node);
      if (next) for (const node of next.nodeKeys) rows.add(node);
    }
    for (const [key, group] of current === placed ? [] : current.groups) if (!placed?.groups.has(key)) {
      changed.add(key);
      for (const node of group.nodeKeys) rows.add(node);
    }
    for (const key of rows) {
      const group = current.members.get(key)?.group;
      if (group) changed.add(group.key);
    }
    placed = current;
    if (!rows.size && !changed.size) return;
    let moved = false;
    const ranges: { start: Node; startOffset: number; end: Node; endOffset: number }[] = [];
    const captureSelection = () => {
      if (moved) return;
      moved = true;
      const selection = document.getSelection();
      if (!hasSelectedRange(selection)) return;
      for (let index = 0; index < selection.rangeCount; index++) {
        const range = selection.getRangeAt(index);
        ranges.push({ start: range.startContainer, startOffset: range.startOffset, end: range.endContainer, endOffset: range.endOffset });
      }
    };

    // Restore independent rows before grouping; never nest a group in itself.
    for (const key of rows) {
      const element = elements.get(key);
      if (!element) continue;
      const member = current.members.get(key);
      if (!member || member.first || !elements.has(member.group.nodeKeys[0])) move(element.slot, element.node, null, captureSelection);
    }
    for (const key of changed) {
      const group = current.groups.get(key);
      if (!group) { owners.delete(key); reading.delete(key); continue; }
      const first = elements.get(group.nodeKeys[0]);
      if (!first) { owners.delete(key); continue; }
      let next: ChildNode | null = null;
      for (let index = group.nodeKeys.length - 1; index > 0; index--) {
        const element = elements.get(group.nodeKeys[index]);
        if (!element) continue;
        move(first.body, element.node, next, captureSelection);
        next = element.node;
      }
      owners.set(key, { key: group.nodeKeys[0], element: first });
    }
    for (const [key, saved] of reading) {
      const first = owners.get(key)?.element;
      if (!first) continue;
      outerScroll.transferReadingAnchor(saved.body, first.body, saved.bodyTop);
      if (saved.anchor?.isConnected) outerScroll.restoreReadingAnchor(saved.anchor, saved.top);
      reading.delete(key);
    }
    if (!moved) return;
    const currentSelection = ranges.length ? document.getSelection() : null;
    const selectionChanged = currentSelection && (currentSelection.rangeCount !== ranges.length || ranges.some((saved, index) => {
      const range = currentSelection.getRangeAt(index);
      return range.startContainer !== saved.start || range.startOffset !== saved.startOffset
        || range.endContainer !== saved.end || range.endOffset !== saved.endOffset;
    }));
    if (selectionChanged && currentSelection) {
      currentSelection.removeAllRanges();
      ranges.forEach(saved => {
        const range = document.createRange();
        range.setStart(saved.start, saved.startOffset);
        range.setEnd(saved.end, saved.endOffset);
        currentSelection.addRange(range);
      });
    }
    outerScroll.measureAfterLayout();
  };
  createEffect(() => {
    projection();
    revision();
    if (!scheduled) { scheduled = true; queueMicrotask(() => { if (scheduled) place(); }); }
  });
  onCleanup(() => { disposed = true; elements.clear(); owners.clear(); reading.clear(); registrations.clear(); placed = undefined; });
  return {
    captureReading,
    flushPlacement: () => { if (scheduled) place(); },
    prepareDestination: () => {
      if (scheduled) destinationWaiting = true;
      return !scheduled;
    },
    element: (key: string) => elements.get(key)?.node,
    register: (key: string, element: FlowerToolSequenceElement) => {
      elements.set(key, element);
      registrations.add(key);
      setRevision(value => value + 1);
      return () => {
        if (elements.get(key) !== element) return;
        // Return borrowed children before disposing the owning row.
        for (const child of Array.from(element.body.children)) {
          const other = child instanceof HTMLElement ? elements.get(child.dataset.flowerToolRowIdentity ?? '') : undefined;
          if (other && other !== element && other.node === child) {
            move(other.slot, other.node, null);
            registrations.add(child.getAttribute('data-flower-tool-row-identity')!);
          }
        }
        elements.delete(key);
        registrations.add(key);
        element.node.remove();
        setRevision(value => value + 1);
      };
    },
  };
}
