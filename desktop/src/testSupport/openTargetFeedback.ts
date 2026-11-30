/** Open the named feedback in this owner; the details can be portalled. */
export function openTargetFeedback(owner: ParentNode, summary = 'This target or its access has changed'): HTMLElement {
  const trigger = Array.from(owner.querySelectorAll<HTMLButtonElement>('[data-floe-status-indicator] button[aria-haspopup="dialog"]'))
    .find(button => button.getAttribute('aria-label')?.includes(summary));
  if (!trigger) throw new Error(`Missing feedback: ${summary}`);
  trigger.click();
  const details = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
  if (!details) throw new Error(`Missing feedback details: ${summary}`);
  return details;
}
