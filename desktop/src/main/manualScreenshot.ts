import type { IpcMainInvokeEvent, Rectangle, WebContents } from 'electron';
import { sessionRootNavigationAction } from './navigation';
import { parseManualScreenshotRequest } from '../shared/manualScreenshotIPC';

/** Captures the authorized WebContents only; navigation invalidates the result. */
export async function captureAuthorizedPage(source: WebContents, input: {
  url: string;
  region?: Rectangle;
  valid: () => boolean;
}): Promise<{ png: Uint8Array }> {
  let navigated = false;
  const invalidate = () => { navigated = true; };
  const check = () => {
    if (navigated || source.isDestroyed() || source.getURL() !== input.url || !input.valid()) throw new Error('Screenshot source changed.');
  };
  check();
  source.on('did-start-navigation', invalidate);
  try {
    // Only inspect visible privacy markers in this authorized top document.
    const privatePage = await source.executeJavaScript(`Array.from(document.querySelectorAll('input[type="password"], [data-private="true"], [data-flower-capture-private]')).some(element => element.getClientRects().length > 0)`);
    check();
    if (privatePage) throw new Error('Screenshot source is private.');
    const image = await source.capturePage(input.region, { stayHidden: true });
    check();
    if (image.isEmpty()) throw new Error('Screenshot is unavailable.');
    const png = image.toPNG();
    if (png.length > 32 * 1024 * 1024) throw new Error('Screenshot is too large.');
    return { png: new Uint8Array(png) };
  } finally {
    source.removeListener('did-start-navigation', invalidate);
  }
}

export function isSessionRootScreenshotURL(current: string, entry: string): boolean {
  try {
    const source = new URL(current), root = new URL(entry);
    return source.origin === root.origin && !source.username && !source.password
      && sessionRootNavigationAction(current, root.origin, entry) === 'allow';
  } catch { return false; }
}

/** One IPC boundary for current-window screenshots; ownership is checked again after capture. */
export async function captureManualPage(event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>, request: unknown, ownsSource: () => boolean): Promise<{ png: Uint8Array }> {
  const valid = () => event.senderFrame === event.sender.mainFrame && ownsSource();
  if (!valid()) throw new Error('Screenshot source is unavailable.');
  const input = parseManualScreenshotRequest(request);
  if (input.url !== event.sender.getURL()) throw new Error('Screenshot source changed.');
  return captureAuthorizedPage(event.sender, { ...input, valid });
}
