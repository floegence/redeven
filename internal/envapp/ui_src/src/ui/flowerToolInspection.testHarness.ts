import type { FlowerRuntimeCurrentItem, FlowerRuntimeCurrentView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { waitFor } from './FlowerSurface.navigation.testHarness';

export function withInspectionGroup(current: FlowerRuntimeCurrentView, activityID: string): FlowerRuntimeCurrentView {
  const items = current.items?.flatMap((item): FlowerRuntimeCurrentItem[] => item.activity?.item_id === activityID
    ? [item, { id: `inspection-${activityID}`, kind: 'thinking', text: 'Inspect the result.', turn_id: item.turn_id, run_id: item.run_id, ordinal: item.ordinal + 1 }]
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
