import { Copy, ExternalLink } from '@floegence/floe-webapp-core/icons';
import type { ContextMenuEditingLabels } from '@floegence/floe-webapp-core/ui';
import type { FlowerSurfaceAdapter } from '../contracts/flowerSurfaceContracts';
import { writeTextToClipboard } from '../clipboard';
import { resolveFileLinkTarget } from '../preview/fileLinkTarget';

export function captureTranscriptLink(target: Element, service: FlowerSurfaceAdapter['messageLink'], labels?: ContextMenuEditingLabels) {
  const element = target.closest<HTMLAnchorElement | HTMLButtonElement>('a[href], button[data-flower-message-link]');
  if (element instanceof HTMLAnchorElement && labels && ['http:', 'https:', 'mailto:'].includes(element.protocol)) {
    const href = element.getAttribute('href')!;
    const directory = element.closest<HTMLElement>('[data-flower-link-directory]')?.dataset.flowerLinkDirectory ?? '';
    const file = resolveFileLinkTarget(href, directory);
    return { element, href, path: file?.path, openLabel: labels.openLink, copyLabel: labels.copyLink };
  }
  const href = element?.dataset.flowerMessageLink;
  if (element instanceof HTMLButtonElement && href && service?.matches(href)) {
    return { element, href, openLabel: service.openLabel, copyLabel: service.copyLabel };
  }
}

export type TranscriptLink = NonNullable<ReturnType<typeof captureTranscriptLink>>;

export function TranscriptLinkActions(props: { link: TranscriptLink; copyPathLabel: string; close: () => void; onError: (error: unknown) => void }) {
  const open = () => {
    const { element, href } = props.link;
    props.close();
    if (element.isConnected && (element instanceof HTMLAnchorElement ? element.getAttribute('href') : element.dataset.flowerMessageLink) === href) element.click();
  };
  const copy = (text: string) => {
    props.close();
    void writeTextToClipboard(text).catch(props.onError);
  };
  return <>
    <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={open}><ExternalLink class="h-3.5 w-3.5"/>{props.link.openLabel}</button>
    {props.link.path && <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => copy(props.link.path!)}><Copy class="h-3.5 w-3.5"/>{props.copyPathLabel}</button>}
    <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => copy(props.link.href)}><Copy class="h-3.5 w-3.5"/>{props.link.copyLabel}</button>
  </>;
}
