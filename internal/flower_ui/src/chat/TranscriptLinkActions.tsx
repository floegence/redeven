import { Copy, ExternalLink } from '@floegence/floe-webapp-core/icons';
import type { ContextMenuEditingLabels } from '@floegence/floe-webapp-core/ui';
import type { FlowerSurfaceAdapter } from '../contracts/flowerSurfaceContracts';
import { writeTextToClipboard } from '../clipboard';

export function captureTranscriptLink(target: Element, service: FlowerSurfaceAdapter['messageLink'], labels?: ContextMenuEditingLabels) {
  const element = target.closest<HTMLAnchorElement | HTMLButtonElement>('a[href], button[data-flower-message-link]');
  if (element instanceof HTMLAnchorElement && labels && ['http:', 'https:', 'mailto:'].includes(element.protocol)) {
    return { element, href: element.href, openLabel: labels.openLink, copyLabel: labels.copyLink };
  }
  const href = element?.dataset.flowerMessageLink;
  if (element instanceof HTMLButtonElement && href && service?.matches(href)) {
    return { element, href, openLabel: service.openLabel, copyLabel: service.copyLabel };
  }
}

export type TranscriptLink = NonNullable<ReturnType<typeof captureTranscriptLink>>;

export function TranscriptLinkActions(props: { link: TranscriptLink; close: () => void; onError: (error: unknown) => void }) {
  const open = () => {
    const { element, href } = props.link;
    props.close();
    if (element.isConnected && (element instanceof HTMLAnchorElement ? element.href : element.dataset.flowerMessageLink) === href) element.click();
  };
  const copy = () => {
    const { href } = props.link;
    props.close();
    void writeTextToClipboard(href).catch(props.onError);
  };
  return <>
    <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={open}><ExternalLink class="h-3.5 w-3.5"/>{props.link.openLabel}</button>
    <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={copy}><Copy class="h-3.5 w-3.5"/>{props.link.copyLabel}</button>
  </>;
}
