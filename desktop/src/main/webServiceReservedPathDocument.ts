import { windowStatusIllustrationSvg } from '@floegence/floe-webapp-core/window-status';
import { createDesktopI18n, type RedevenLocale } from '../shared/i18n';
import type { DesktopThemeSnapshot } from '../shared/desktopTheme';
import { installedFeatures } from '../shared/appearanceFields';
import { windowStatusDocumentStyleText } from './windowStatusDocument';

const intentBase = 'https://redeven.invalid/window-status/';

function escapeHTML(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

/** Only the current host-owned document can request copying its address. */
export function performWebServiceReservedPathIntent(
  targetURL: string, currentURL: string, documentURL: string,
  copyAddress: () => void,
): boolean {
  if (!documentURL || currentURL !== documentURL) return false;
  if (targetURL !== `${intentBase}copy-address`) return false;
  copyAddress();
  return true;
}

export const webServiceAddressCopiedCSS = '.floe-window-status .copy-label { display: none; } .floe-window-status .copied-label { display: inline; }';

export function buildWebServiceReservedPathDocumentURL(
  locale: RedevenLocale, address: string, theme: DesktopThemeSnapshot,
): string {
  const i18n = createDesktopI18n(locale);
  const title = escapeHTML(i18n.t('webServiceBrowser.reservedPathTitle'));
  const document = `<!doctype html>
<html lang="${locale}" data-floe-shell-theme="${escapeHTML(theme.activeShellTheme)}" data-floe-theme-features="${escapeHTML(installedFeatures(theme.activeShellTheme, theme.shellThemes.custom).join(' '))}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <title>${title}</title>
  <style>${windowStatusDocumentStyleText(theme)}
    .copied-label { display: none; }
  </style>
</head>
<body>
  <main class="floe-window-status">
    <section class="floe-window-status__content" aria-labelledby="window-title">
      ${windowStatusIllustrationSvg('service')}
      <h1 id="window-title" class="floe-window-status__title">${title}</h1>
      <details class="floe-window-status__details">
        <summary id="view-details">${escapeHTML(i18n.t('webServiceBrowser.viewDetails'))}</summary>
        <p>${escapeHTML(i18n.t('webServiceBrowser.reservedPathSummary'))}</p>
        <p><code>${escapeHTML(address)}</code></p>
        <div class="floe-window-status__actions">
          <a id="copy-address" class="floe-window-status__button" data-variant="secondary" href="${intentBase}copy-address"><span aria-live="polite"><span class="copy-label">${escapeHTML(i18n.t('webServiceBrowser.copyAddress'))}</span><span class="copied-label">${escapeHTML(i18n.t('webServiceBrowser.addressCopied'))}</span></span></a>
        </div>
      </details>
    </section>
  </main>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(document)}`;
}
