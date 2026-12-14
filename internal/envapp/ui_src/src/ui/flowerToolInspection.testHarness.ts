import type { FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { waitFor } from './FlowerSurface.navigation.testHarness';

export function withInspectionGroup(current: FlowerRuntimeCurrentView, activityID: string): FlowerRuntimeCurrentView {
  const items = current.items?.flatMap((item): FlowerRuntimeCurrentItem[] => item.id === activityID && item.kind === 'tool'
    ? [{ id: `inspection-${activityID}`, kind: 'tool', turn_id: item.turn_id, run_id: item.run_id, ordinal: item.ordinal,
      activity: { item_id: `inspection-${activityID}`, tool_id: `inspection-${activityID}`, kind: 'tool', tool_name: 'file_read',
        status: 'success', severity: 'info', needs_attention: false, requires_approval: false,
        presentation: { renderer: 'file', label: 'Read project notes', payload: { operation: 'read', display_name: 'NOTES.md' } } } }, item]
    : [item]).map((item, index) => ({ ...item, ordinal: index + 1 }));
  return { ...current, items };
}

export async function openInspectionGroup(root: HTMLElement, activityID: string) {
  const control = () => {
    const row = root.querySelector(`[data-flower-activity-item-id="${CSS.escape(activityID)}"]`);
    const group = row?.closest<HTMLElement>('[data-flower-sequence]')?.dataset.flowerSequence;
    return group && root.querySelector<HTMLButtonElement>(`[data-flower-sequence="${CSS.escape(group)}"] .flower-tool-sequence-toggle`);
  };
  await waitFor(() => Boolean(control()));
  const button = control();
  if (button && button.getAttribute('aria-expanded') !== 'true') button.click();
}
