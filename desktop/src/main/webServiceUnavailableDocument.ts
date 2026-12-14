import type { WebContents } from 'electron';
import { windowStatusIllustrationSvg, windowStatusRefreshSvg } from '@floegence/floe-webapp-core/window-status';
import { createDesktopI18n, normalizeRedevenLocale, type RedevenLocale } from '../shared/i18n';
import { windowStatusDocumentStyleText } from './windowStatusDocument';
import { buildDesktopWindowChromeStyleText } from '../shared/windowChromeContract';
import { resolveDesktopWindowChromeSnapshot } from '../shared/windowChromePlatform';
import type { DesktopThemeSnapshot } from '../shared/desktopTheme';
import { installedFeatures } from '../shared/appearanceFields';
import compactBrand from '../../../internal/runtimepresentation/compact-brand.txt?raw';
import serviceReplyStyle from './webServiceReply.css?raw';

// A scriptless data document cannot navigate its own data URL from Chromium.
// The host intercepts this reserved intent before network access, only from its exact status document.
export const WEB_SERVICE_RETRY_INTENT_URL = 'https://redeven.invalid/window-status/retry';

export function isWebServiceUnavailableRetryIntent(targetURL: string, currentURL: string, documentURL: string): boolean {
  return Boolean(documentURL && currentURL === documentURL && targetURL === WEB_SERVICE_RETRY_INTENT_URL);
}

const retryFeedbackCSS = `
  .floe-window-status .retry { visibility: hidden; pointer-events: none; }
  .floe-window-status .retrying-label { display: inline; }
  .service-reply .reply-working { visibility: visible; }
  .service-reply .reply-idle-copy { visibility: hidden; }
  @media (prefers-reduced-motion: no-preference) { .service-reply .reply-packet { animation: service-request 600ms ease-in-out; } }
  .floe-window-status .idle-status { display: none; }
`;

/** Switch the trusted status document to working feedback without another navigation. */
export async function showWebServiceRetryFeedback(
  contents: Pick<WebContents, 'insertCSS' | 'removeInsertedCSS' | 'getURL' | 'isDestroyed'>,
  documentURL: string,
  isCurrent: () => boolean,
): Promise<boolean> {
  if (contents.isDestroyed() || !isCurrent() || contents.getURL() !== documentURL) return false;
  const styleKey = await contents.insertCSS(retryFeedbackCSS);
  await new Promise<void>((resolve) => setTimeout(resolve, 600));
  const current = !contents.isDestroyed() && isCurrent() && contents.getURL() === documentURL;
  // Keep working feedback until the service replaces this document; navigation discards its CSS.
  if (!current && !contents.isDestroyed()) await contents.removeInsertedCSS(styleKey);
  return current;
}

export type WebServiceUnavailableCopy = Readonly<{
  locale: string;
  documentTitle: string;
  eyebrow: string;
  title: string;
  summary: string;
  targetLabel: string;
  checksTitle: string;
  serviceCheck: string;
  portCheck: string;
  retryLabel: string;
  retryingLabel: string;
}>;

function htmlEscape(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function localizedWebServiceUnavailableDocumentURL(
  locale: RedevenLocale, targetAddress: string, theme: DesktopThemeSnapshot,
  presentation: 'browser' | 'application', reason: 'upstream' | 'authentication', retriedService = false,
): string {
  const i18n = createDesktopI18n(locale);
  const application = presentation === 'application';
  const authentication = reason === 'authentication';
  return buildWebServiceUnavailableDocumentURL({
    locale,
    documentTitle: i18n.t(application ? 'hostApplications.unavailableTitle' : 'webServiceBrowser.unavailableDocumentTitle'),
    eyebrow: i18n.t('webServiceBrowser.unavailableEyebrow'),
    title: i18n.t(authentication ? 'webServiceBrowser.authenticationTitle' : application ? 'hostApplications.unavailableTitle' : 'webServiceBrowser.unavailableTitle'),
    summary: i18n.t(authentication ? 'webServiceBrowser.authenticationSummary' : application ? 'hostApplications.unavailableSummary' : retriedService ? 'webServiceBrowser.retryUnanswered' : 'webServiceBrowser.unavailableSummary'),
    targetLabel: i18n.t('webServiceBrowser.unavailableTargetLabel'),
    checksTitle: i18n.t('webServiceBrowser.unavailableChecksTitle'),
    serviceCheck: i18n.t('webServiceBrowser.unavailableServiceCheck'),
    portCheck: i18n.t('webServiceBrowser.unavailablePortCheck'),
    retryLabel: i18n.t(authentication ? 'webServiceBrowser.authenticationRetry' : 'hostApplications.retry'),
    retryingLabel: i18n.t(authentication && !application ? 'webServiceBrowser.retrying' : 'hostApplications.retrying'),
  }, targetAddress, theme, presentation, reason);
}

export function buildWebServiceUnavailableDocumentURL(
  copy: WebServiceUnavailableCopy,
  targetAddress: string,
  theme: DesktopThemeSnapshot,
  presentation: 'browser' | 'application' = 'browser',
  reason: 'upstream' | 'authentication' = 'upstream',
): string {
  const palette = theme.semantic;
  const i18n = createDesktopI18n(normalizeRedevenLocale(copy.locale) || 'en-US');
  const serviceReply = presentation === 'browser' && reason === 'upstream';
  const retryLink = `<a id="retry" class="retry floe-window-status__button" href="${WEB_SERVICE_RETRY_INTENT_URL}">${windowStatusRefreshSvg}<span>${htmlEscape(copy.retryLabel)}</span></a>`;
  const document = `<!doctype html>
<html lang="${htmlEscape(copy.locale)}" data-floe-shell-theme="${htmlEscape(theme.activeShellTheme)}" data-floe-theme-features="${htmlEscape(installedFeatures(theme.activeShellTheme, theme.shellThemes.custom).join(' '))}" data-theme-palette-version="${palette.version}">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${htmlEscape(copy.documentTitle)}</title>
  <style>
${presentation === 'application' ? buildDesktopWindowChromeStyleText(resolveDesktopWindowChromeSnapshot()) : ''}
.host-application-loading-titlebar{position:fixed;inset:0 0 auto;display:flex;align-items:center;height:var(--redeven-desktop-titlebar-height);padding-inline:var(--redeven-desktop-titlebar-start-inset) var(--redeven-desktop-titlebar-end-inset);font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;app-region:drag;user-select:none}
    ${windowStatusDocumentStyleText(theme)}
    ${serviceReply ? serviceReplyStyle : ''}
    .host-application-loading-titlebar { z-index: 1; }
    .application .floe-window-status { top: var(--redeven-desktop-titlebar-height); }
    .retrying-label { display: none; }
  </style>
</head>
<body class="${presentation}">
${presentation === 'application' ? `<header class="host-application-loading-titlebar">${htmlEscape(copy.documentTitle)}</header>` : ''}  <main class="floe-window-status${serviceReply ? ' service-reply' : ''}">
    <section class="floe-window-status__content" aria-labelledby="window-title">
      ${serviceReply ? `${serviceRouteFigure(new URL(targetAddress))}
      <div class="reply-notice">
        <h1 id="window-title" class="floe-window-status__title">${htmlEscape(copy.title)}</h1>
        <p class="floe-window-status__description reply-copy" role="status" aria-live="polite" aria-atomic="true"><span class="reply-idle-copy">${htmlEscape(copy.summary)}</span><span class="reply-working" data-floe-progress-shimmer="text">${htmlEscape(i18n.t('windowStatus.checkingService'))}</span></p>
        <div class="reply-controls">
          <div class="reply-retry">${retryLink}<span aria-hidden="true" class="floe-window-status__button reply-working">${windowStatusRefreshSvg}<span>${htmlEscape(copy.retryingLabel)}</span></span></div>
          <details class="reply-details"><summary class="floe-window-status__button" data-variant="secondary">${htmlEscape(i18n.t('webServiceBrowser.connectionDetails'))}</summary>
            <div class="reply-diagnostics"><div>${htmlEscape(copy.targetLabel)}</div><code>${htmlEscape(targetAddress)}</code><p>${htmlEscape(copy.serviceCheck)} ${htmlEscape(copy.portCheck)}</p></div>
          </details>
        </div>
      </div>` : `${windowStatusIllustrationSvg('service')}
      <p class="floe-window-status__identity">${htmlEscape(copy.eyebrow)}</p>
      <h1 id="window-title" class="floe-window-status__title">${htmlEscape(copy.title)}</h1>
      <p class="floe-window-status__description">${htmlEscape(copy.summary)}</p>
      <div class="floe-window-status__activity" role="status" aria-live="polite">
        <div class="idle-status">${presentation === 'browser' ? `<p class="floe-window-status__label">${htmlEscape(copy.targetLabel)}</p><code title="${htmlEscape(targetAddress)}">${htmlEscape(targetAddress)}</code>` : htmlEscape(copy.documentTitle)}</div>
        <div class="retrying-label"><p class="floe-window-status__label">${htmlEscape(copy.retryingLabel)}</p><span data-floe-progress-shimmer="text">${htmlEscape(i18n.t('windowStatus.checkingService'))}</span></div>
      </div>
      <div class="floe-window-status__actions">
        ${retryLink}
      </div>
      ${presentation === 'browser' ? `<details class="floe-window-status__details"><summary>${htmlEscape(i18n.t('windowStatus.technicalDetails'))}</summary><h2 class="floe-window-status__label">${htmlEscape(copy.checksTitle)}</h2><p>${htmlEscape(copy.serviceCheck)}</p><p>${htmlEscape(copy.portCheck)}</p></details>` : ''}`}
    </section>
  </main>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(document)}`;
}

function serviceRouteFigure(target: URL): string {
  const port = target.port || (target.protocol === 'https:' ? '443' : '80');
  return `<figure class="reply-map" aria-hidden="true">
    <span class="reply-mark">${compactBrand.trimEnd()}</span>
    <svg class="reply-path" viewBox="0 0 158 42" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" focusable="false">
      <path d="M1 14h104m-4-4 4 4-4 4"/><path d="M105 30H74m-13 0H4m4-4-4 4 4 4" stroke-dasharray="2 4" opacity=".65"/><path class="reply-break" d="m66 25-4 10m11-10-4 10"/>
      <path class="reply-packet" pathLength="100" d="M1 14h104"/><rect x="115" y="6" width="40" height="31" rx="5"/><path d="M115 14h40m-35-4h1m3 0h1"/><path class="reply-break" d="M122 30h9"/>
    </svg>
    <span class="reply-source">Redeven</span><span class="reply-port">:${htmlEscape(port)}</span>
  </figure>`;
}
