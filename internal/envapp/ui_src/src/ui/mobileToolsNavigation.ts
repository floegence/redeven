export type MobileToolsPage = 'more' | 'downloads';

export function handleMobileToolsEscape(event: KeyboardEvent, page: MobileToolsPage | 'apps' | 'closed', onBack: () => void) {
  if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing
    && page !== 'more' && page !== 'apps' && page !== 'closed') {
    event.preventDefault();
    onBack();
  }
}
