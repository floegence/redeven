export function resolveNotesOverlayViewportHosts(anchor: Element | null | undefined): readonly HTMLElement[] {
  if (!(anchor instanceof HTMLElement)) return [];
  return [anchor.closest<HTMLElement>('[data-floe-shell-slot="main"]') ?? anchor];
}
