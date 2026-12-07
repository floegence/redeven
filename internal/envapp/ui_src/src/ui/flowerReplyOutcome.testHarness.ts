import { waitFor } from './FlowerSurface.navigation.testHarness';

export async function openReplyDetails(root: ParentNode) {
  const trigger = root.querySelector<HTMLButtonElement>('.flower-turn-error-trigger')!;
  trigger.click();
  await waitFor(() => Boolean(document.querySelector('.flower-turn-error-content')));
  return document.querySelector<HTMLElement>('.flower-turn-error-content')!;
}

export async function closeReplyDetails() {
  document.querySelector<HTMLButtonElement>('.flower-turn-error-dialog button[aria-label]')!.click();
  await waitFor(() => !document.querySelector('.flower-turn-error-dialog'));
}
