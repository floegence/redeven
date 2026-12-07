import type { DesktopSessionTarget } from './desktopTarget';
import { buildLocalUIEnvAppEntryURL, normalizeLocalUIBridgeURL } from './localUIURL';
import type { StartupReport } from './startup';
import {
  DESKTOP_PRIVATE_BRIDGE_TOKEN_HEADER,
  normalizeDesktopPrivateBridgeToken,
} from './desktopPrivateBridge';

export type DesktopSessionTransportKind =
  | 'native_local_bridge'
  | 'placement_bridge'
  | 'gateway_member'
  | 'provider_remote'
  | 'external_local_ui';

export type DesktopSessionTransport = Readonly<{
  kind: DesktopSessionTransportKind;
  baseURL: string;
  entryURL: string;
  displayURL: string;
  allowedBaseURL: string;
  proxyPolicy: 'direct' | 'system' | 'gateway';
  partition: string;
}>;

export type DesktopRequestHeaders = Record<string, string | string[]>;

export type DesktopPrivateBridgeRequestScope = Readonly<{
  webServiceForwardID?: string;
  graphicalWindow?: boolean;
  // Main-process facts, never renderer request fields.
  tessivenSource?: string;
  verifiedLocalHost?: boolean;
  trustedEnvAppFrame?: boolean;
  // Renderer requests carry either a frame URL or an initiator origin.
  // Only requests created directly by the main process omit both.
  requestingFrameURL?: string;
  // Electron's browser-reported origin for requests without an owning frame.
  requestingInitiatorOrigin?: string;
}>;

export function desktopRequestSourceScope(details: Readonly<{
  url: string;
  resourceType: string;
  webContentsId?: number;
  frame?: { url: string } | null;
  initiatorOrigin?: string;
  requestHeaders?: DesktopRequestHeaders;
}>, startup?: Pick<StartupReport, 'local_ui_bridge_token'>): Pick<DesktopPrivateBridgeRequestScope, 'requestingFrameURL' | 'requestingInitiatorOrigin'> {
  if (details.resourceType === 'mainFrame') return { requestingFrameURL: details.url };
  if (details.frame) return { requestingFrameURL: details.frame.url };
  // session.fetch has no browser source. Preserve only authority main already
  // supplied for this owner; absent metadata alone never grants credentials.
  if (details.resourceType === 'other' && (details.webContentsId === undefined || details.webContentsId === -1)
      && details.initiatorOrigin === undefined) {
    const token = normalizeDesktopPrivateBridgeToken(startup?.local_ui_bridge_token);
    const presented = Object.entries(details.requestHeaders ?? {}).filter(
      ([name]) => name.toLowerCase() === DESKTOP_PRIVATE_BRIDGE_TOKEN_HEADER.toLowerCase(),
    );
    if (token && presented.length === 1 && presented[0]![1] === token) return {};
  }
  return { requestingInitiatorOrigin: details.initiatorOrigin ?? '' };
}

export function desktopPrivateBridgeRequestHeaders(
  transport: DesktopSessionTransport,
  startup: StartupReport,
  requestURL: string,
  requestHeaders: DesktopRequestHeaders,
  scope: DesktopPrivateBridgeRequestScope = {},
): DesktopRequestHeaders {
  requestHeaders = Object.fromEntries(Object.entries(requestHeaders).filter(
    ([name]) => !['x-redeven-tessiven-source', 'x-redeven-host-access', 'x-redeven-bridge-authority', DESKTOP_PRIVATE_BRIDGE_TOKEN_HEADER.toLowerCase()].includes(name.toLowerCase()),
  ));
  if (transport.kind !== 'native_local_bridge' && transport.kind !== 'placement_bridge') {
    return requestHeaders;
  }
  const token = normalizeDesktopPrivateBridgeToken(startup.local_ui_bridge_token);
  if (!token) {
    return requestHeaders;
  }
  let placementAuthority: string | undefined;
  try {
    const request = new URL(requestURL);
    const allowed = new URL(transport.allowedBaseURL);
    const privateProtocol = request.protocol === 'http:' || request.protocol === 'ws:';
    const webServiceForwardID = String(scope.webServiceForwardID ?? '').trim().toLowerCase();
    const expectedHostname = webServiceForwardID && !scope.graphicalWindow ? `pf-${webServiceForwardID}.localhost` : allowed.hostname;
    const requestingSource = scope.requestingFrameURL ?? scope.requestingInitiatorOrigin;
    if (requestingSource !== undefined) {
      const frame = new URL(requestingSource);
      if (frame.protocol !== allowed.protocol || frame.hostname !== expectedHostname || frame.port !== allowed.port) return requestHeaders;
    }
    if (scope.graphicalWindow && webServiceForwardID && !(
      request.pathname.startsWith(`/pf/${webServiceForwardID}/`)
      || request.pathname === '/flowersec/v5/direct'
      || request.pathname === '/_redeven_proxy/window-transport.js'
      || request.pathname.startsWith('/_redeven_proxy/host-application-assets/')
    )) return requestHeaders;
    if (allowed.protocol !== 'http:' || !privateProtocol || request.hostname !== expectedHostname || request.port !== allowed.port) {
      return requestHeaders;
    }
    if (transport.kind === 'placement_bridge' && request.host === allowed.host
        && request.protocol === 'ws:' && request.pathname === '/flowersec/v5/direct') {
      placementAuthority = allowed.host;
    }
  } catch {
    return requestHeaders;
  }
  const normalizedHeaderName = DESKTOP_PRIVATE_BRIDGE_TOKEN_HEADER.toLowerCase();
  const authorizedHeaders = Object.fromEntries(
    Object.entries(requestHeaders).filter(([name]) => name.toLowerCase() !== normalizedHeaderName),
  ) as DesktopRequestHeaders;
  authorizedHeaders[DESKTOP_PRIVATE_BRIDGE_TOKEN_HEADER] = token;
  const pathname = new URL(requestURL).pathname;
  if (placementAuthority) authorizedHeaders['X-Redeven-Bridge-Authority'] = placementAuthority;
  if (scope.trustedEnvAppFrame && !scope.webServiceForwardID
      && /^[a-f0-9-]{72}$/.test(scope.tessivenSource ?? '')
      && (pathname === '/api/local/direct/connect_artifact'
        || pathname.startsWith('/_redeven_proxy/api/'))) {
    authorizedHeaders['X-Redeven-Tessiven-Source'] = scope.tessivenSource!;
  }
  if (scope.verifiedLocalHost && scope.trustedEnvAppFrame && !scope.webServiceForwardID
      && (pathname === '/api/local/direct/connect_artifact' || pathname.startsWith('/_redeven_proxy/api/'))) {
    authorizedHeaders['X-Redeven-Host-Access'] = 'local_host';
  }
  return authorizedHeaders;
}

export function shouldFailDesktopSessionMainDocument(input: Readonly<{
  lifecycle: 'opening' | 'open' | 'closing';
  resourceType: string;
  statusCode: number;
  webContentsID: number;
  rootWebContentsID: number;
}>): boolean {
  return input.lifecycle === 'opening'
    && input.resourceType === 'mainFrame'
    && input.statusCode >= 400
    && input.webContentsID === input.rootWebContentsID;
}

type DesktopSessionTransportOptions = Readonly<{
  placementBridge?: boolean;
  gatewayMember?: boolean;
}>;

function rootURL(rawURL: string): string {
  return new URL('/', rawURL).toString();
}

function directPartition(target: DesktopSessionTarget): string {
  return `redeven-direct:${encodeURIComponent(target.session_key)}`;
}

export function requireLocalUIBridgeURL(startup: StartupReport): string {
  if (!startup.local_ui_bridge_url) {
    throw new Error('Desktop startup report is missing the trusted Local UI bridge URL.');
  }
  return normalizeLocalUIBridgeURL(startup.local_ui_bridge_url);
}

function requireLocalUIBridgeToken(startup: StartupReport): string {
  const token = normalizeDesktopPrivateBridgeToken(startup.local_ui_bridge_token);
  if (!token) {
    throw new Error('Desktop startup report is missing private Local UI bridge authorization.');
  }
  return token;
}

export function resolveDesktopSessionTransport(
  target: DesktopSessionTarget,
  startup: StartupReport,
  options: DesktopSessionTransportOptions = {},
): DesktopSessionTransport {
  if (target.kind === 'local_environment' && target.route === 'local_host' && options.placementBridge !== true) {
    const baseURL = requireLocalUIBridgeURL(startup);
    requireLocalUIBridgeToken(startup);
    return {
      kind: 'native_local_bridge',
      baseURL,
      entryURL: buildLocalUIEnvAppEntryURL(baseURL),
      displayURL: baseURL,
      allowedBaseURL: baseURL,
      proxyPolicy: 'direct',
      partition: directPartition(target),
    };
  }

  if (options.placementBridge === true || target.kind === 'ssh_environment') {
    requireLocalUIBridgeToken(startup);
    const baseURL = requireLocalUIBridgeURL(startup);
    return {
      kind: 'placement_bridge',
      baseURL,
      entryURL: buildLocalUIEnvAppEntryURL(baseURL),
      displayURL: baseURL,
      allowedBaseURL: baseURL,
      proxyPolicy: 'direct',
      partition: directPartition(target),
    };
  }

  if (target.kind === 'gateway_environment') {
    if (!options.gatewayMember) throw new Error('Gateway session requires a member transport.');
    if (!startup.local_ui_url) {
      throw new Error('Gateway session is missing its external Local UI URL.');
    }
    return {
      kind: 'gateway_member',
      baseURL: rootURL(startup.local_ui_url),
      entryURL: buildLocalUIEnvAppEntryURL(startup.local_ui_url, { gatewayEndpoint: true }),
      displayURL: startup.local_ui_url,
      allowedBaseURL: startup.local_ui_url,
      proxyPolicy: 'gateway',
      partition: directPartition(target),
    };
  }

  if (target.kind === 'local_environment') {
    if (!startup.local_ui_url) {
      throw new Error('Provider session is missing its external Local UI URL.');
    }
    return {
      kind: 'provider_remote',
      baseURL: rootURL(startup.local_ui_url),
      entryURL: startup.local_ui_url,
      displayURL: startup.local_ui_url,
      allowedBaseURL: startup.local_ui_url,
      proxyPolicy: 'system',
      partition: '',
    };
  }

  if (!startup.local_ui_url) {
    throw new Error('External Local UI session is missing its URL.');
  }
  return {
    kind: 'external_local_ui',
    baseURL: rootURL(startup.local_ui_url),
    entryURL: buildLocalUIEnvAppEntryURL(startup.local_ui_url),
    displayURL: startup.local_ui_url,
    allowedBaseURL: startup.local_ui_url,
    proxyPolicy: 'system',
    partition: '',
  };
}
