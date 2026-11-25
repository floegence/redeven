export const DESKTOP_WEB_SERVICE_BROWSER_GET_STATE_CHANNEL = 'redeven-desktop:web-service-browser-get-state';
export const DESKTOP_WEB_SERVICE_BROWSER_ACTION_CHANNEL = 'redeven-desktop:web-service-browser-action';
export const DESKTOP_WEB_SERVICE_BROWSER_STATE_UPDATED_CHANNEL = 'redeven-desktop:web-service-browser-state-updated';

export type DesktopWebServiceBrowserAction =
  | Readonly<{ action: 'back' | 'forward' | 'reload' | 'stop' | 'toggle_devtools' | 'open_external' | 'service_login' }>
  | Readonly<{ action: 'service_login_consent'; id: string; choice: 'dismiss' | 'remember' | 'remember_with_credential' }>
  | Readonly<{ action: 'navigate'; address: string }>;

export type DesktopWebServiceBrowserState = Readonly<{
  address: string;
  title: string;
  loading: boolean;
  can_go_back: boolean;
  can_go_forward: boolean;
  devtools_open: boolean;
  open_external_available: boolean;
  login_available?: boolean;
  login_remembered?: boolean;
  login_offer?: boolean;
  login_consent?: { id: string; can_save: boolean };
  open_external_unavailable_reason?: string;
  error_message?: string;
}>;

export type DesktopWebServiceBrowserActionResponse = Readonly<{
  ok: boolean;
  message?: string;
}>;

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

export function normalizeDesktopWebServiceBrowserAction(value: unknown): DesktopWebServiceBrowserAction | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  const action = compact(candidate.action);
  if (action === 'service_login_consent') {
    const { id, choice } = candidate;
    return typeof id === 'string' && /^[\da-f-]{36}$/u.test(id) && (choice === 'dismiss' || choice === 'remember' || choice === 'remember_with_credential') ? { action, id, choice } : null;
  }
  if (
    action === 'back'
    || action === 'forward'
    || action === 'reload'
    || action === 'stop'
    || action === 'toggle_devtools'
    || action === 'open_external'
    || action === 'service_login'
  ) {
    return { action };
  }
  if (action !== 'navigate') return null;
  const address = compact(candidate.address);
  if (!address || address.length > 8_192) return null;
  return { action, address };
}

export function normalizeDesktopWebServiceBrowserState(value: unknown): DesktopWebServiceBrowserState {
  const candidate = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const errorMessage = compact(candidate.error_message);
  const externalUnavailableReason = compact(candidate.open_external_unavailable_reason);
  const consent = candidate.login_consent as Record<string, unknown> | undefined;
  return {
    address: compact(candidate.address),
    title: compact(candidate.title),
    loading: candidate.loading === true,
    can_go_back: candidate.can_go_back === true,
    can_go_forward: candidate.can_go_forward === true,
    devtools_open: candidate.devtools_open === true,
    open_external_available: candidate.open_external_available !== false,
    ...(candidate.login_available === true ? { login_available: true, login_remembered: candidate.login_remembered === true } : {}),
    ...(candidate.login_offer === true ? { login_offer: true } : {}),
    ...(candidate.login_available === true && typeof consent?.id === 'string' && /^[\da-f-]{36}$/u.test(consent.id) ? { login_consent: { id: consent.id, can_save: consent.can_save === true } } : {}),
    ...(externalUnavailableReason ? { open_external_unavailable_reason: externalUnavailableReason } : {}),
    ...(errorMessage ? { error_message: errorMessage } : {}),
  };
}

export function normalizeDesktopWebServiceBrowserActionResponse(value: unknown): DesktopWebServiceBrowserActionResponse {
  if (!value || typeof value !== 'object') {
    return { ok: false, message: 'Desktop could not complete the browser action.' };
  }
  const candidate = value as Record<string, unknown>;
  const message = compact(candidate.message);
  return { ok: candidate.ok === true, ...(message ? { message } : {}) };
}
