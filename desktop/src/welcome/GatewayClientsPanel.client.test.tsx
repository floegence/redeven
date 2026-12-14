import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { GatewayClientsPanel } from './GatewayClientsPanel';
import { createDesktopI18n } from '../shared/i18n';
import { controlText } from '../testSupport/controlText';
import { openTargetFeedback } from '../testSupport/openTargetFeedback';

const i18n = createDesktopI18n('en-US');
let dispose: (() => void) | undefined;
const settle = () => new Promise(resolve => setTimeout(resolve, 25));
function button(key: Parameters<typeof i18n.t>[0]) {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find(element => (controlText(element) === i18n.t(key) || element.getAttribute('aria-label') === i18n.t(key)));
  if (!found) throw new Error('Missing button ' + key);
  return found;
}
function mount(perform: ReturnType<typeof vi.fn>, currentClientKeyID?: string) {
  vi.stubGlobal('redevenDesktopLauncher', { performAction: perform });
  const root = document.createElement('div'); document.body.append(root);
  const [id, setID] = createSignal('gateway-one');
  const [enrolling, setEnrolling] = createSignal(false);
  dispose = render(() => <GatewayClientsPanel connectionID={id()} currentClientKeyID={currentClientKeyID} enrolling={enrolling()} onEnrollmentChange={setEnrolling} endpoints={[{ endpoint_id: 'lan', address: 'https://gateway.example:7443', scope: 'lan', priority: 0 }]} i18n={i18n} />, root);
  return setID;
}
afterEach(() => { dispose?.(); document.body.replaceChildren(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Gateway client enrollment', () => {
  it('keeps a confirmed revocation when refreshing the list fails and retries only the read', async () => {
    const client = { client_key_id: 'studio', client_name: 'Studio', paired_at_unix_ms: 1, revoked_at_unix_ms: 0 };
    const perform = vi.fn().mockResolvedValueOnce({ok:true, gateway_clients:[client]})
      .mockResolvedValueOnce({ok:true}).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ok:true, gateway_clients:[{...client, revoked_at_unix_ms: 10}]});
    mount(perform); await settle();
    button('gatewayClients.revoke').click(); await settle();
    button('gatewayClients.confirmRevoke').click(); await settle();
    expect(document.body.textContent).toContain(i18n.t('gatewayClients.revoked'));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(i18n.t('gatewayMembers.refreshFailed'));
    button('common.refresh').click(); await settle();
    expect(perform.mock.calls.map(([r]) => r.kind)).toEqual(['list_gateway_clients', 'revoke_gateway_client', 'list_gateway_clients', 'list_gateway_clients']);
  });

  it('shows list failures on the clients page and recovers through refresh', async () => {
    const perform = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true, gateway_clients: [] });
    mount(perform); await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(i18n.t('gatewayMembers.failed'));
    button('common.refresh').click(); await settle();
    expect(document.body.textContent).not.toContain(i18n.t('gatewayMembers.failed'));
    expect(perform).toHaveBeenCalledTimes(2);
  });

  it('keeps uncertain revocation visible and recoverable outside enrollment', async () => {
    const client = { client_key_id: 'client-one', client_name: 'Studio', paired_at_unix_ms: 1, last_verified_at_unix_ms: 2, revoked_at_unix_ms: 0 };
    const perform = vi.fn().mockResolvedValue({ ok: true, gateway_clients: [client] });
    mount(perform); await settle();
    button('gatewayClients.revoke').click(); await settle();
    perform.mockResolvedValueOnce({ ok: false, gateway_error_code: 'OPERATION_RESULT_UNKNOWN', gateway_operation_id: 'uncertain-revocation' });
    button('gatewayClients.confirmRevoke').click(); await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const review = openTargetFeedback(document, 'uncertain-revocation');
    expect(button('gatewayMembers.operationReviewed')).toBeDefined();
    review.querySelector('button')!.click(); await settle();
    button('common.refresh').click(); await settle();
    expect(openTargetFeedback(document, 'uncertain-revocation').textContent).toContain('uncertain-revocation');
    expect(button('gatewayClients.revoke').disabled).toBe(true);
    button('gatewayMembers.operationReviewed').click(); await settle();
    expect(perform.mock.calls.at(-1)?.[0]).toEqual({ kind: 'acknowledge_gateway_operation', connection_id: 'gateway-one', operation_id: 'uncertain-revocation' });
    expect(document.body.textContent).not.toContain('uncertain-revocation');
    expect(perform.mock.calls.filter(([request]) => request.kind === 'revoke_gateway_client')).toHaveLength(1);
  });

  it('keeps exact authorization timestamps while showing readable date and time lines', async () => {
    const paired = 0;
    const perform = vi.fn().mockResolvedValue({ ok: true, gateway_clients: [
      { client_key_id: 'studio', client_name: 'Studio', paired_at_unix_ms: paired, last_verified_at_unix_ms: 0, revoked_at_unix_ms: 0 },
    ] });
    mount(perform); await settle();
    const timestamp = document.querySelector('time')!;
    expect(timestamp.getAttribute('datetime')).toBe(new Date(paired).toISOString());
    expect(timestamp.getAttribute('title')).toBe(new Date(paired).toLocaleString(i18n.locale));
    expect(timestamp.querySelectorAll('span')).toHaveLength(2);
    expect(timestamp.children[0].textContent).toBe(new Date(paired).toLocaleDateString(i18n.locale, { year: 'numeric', month: 'short', day: 'numeric' }));
    expect(document.querySelector('.redeven-gateway-client-metadata > div:last-child dd')?.textContent).toBe('—');
  });

  it('clears availability feedback after access returns without restoring issued credentials', async () => {
    const perform = vi.fn().mockResolvedValue({ ok: true, gateway_clients: [] });
    vi.stubGlobal('redevenDesktopLauncher', { performAction: perform });
    const root = document.createElement('div'); document.body.append(root);
    const [available, setAvailable] = createSignal(true);
    const [enrolling, setEnrolling] = createSignal(false);
    dispose = render(() => <GatewayClientsPanel connectionID="gateway-one" available={available()} enrolling={enrolling()} onEnrollmentChange={setEnrolling} endpoints={[{ endpoint_id: 'lan', address: 'https://gateway.example:7443', scope: 'lan', priority: 0 }]} i18n={i18n} />, root);
    await settle(); button('gatewayExperience.connectClient').click(); await settle();
    perform.mockResolvedValueOnce({ ok: true, gateway_access_code: { access_code: 'invalidated-code', expires_at_unix_ms: Date.now() + 600000 } });
    button('gatewayClients.createCode').click(); await settle();
    expect(document.querySelector('.redeven-gateway-access-code')?.textContent).toContain('invalidated-code');
    setAvailable(false); await settle();
    expect(openTargetFeedback(document, i18n.t('gatewayWorkspace.accessChanged')).textContent).toContain(i18n.t('gatewayWorkspace.accessChanged'));
    setAvailable(true); await settle();
    expect(document.body.textContent).not.toContain(i18n.t('gatewayWorkspace.accessChanged'));
    expect(document.querySelector('.redeven-gateway-access-code')).toBeNull();
    expect(perform.mock.calls.filter(([request]) => request.kind === 'issue_gateway_access_code')).toHaveLength(1);
    expect(perform.mock.calls.at(-1)?.[0].kind).toBe('list_gateway_clients');
  });
  it('keeps an unknown operation fenced until explicit review without reissuing', async () => {
    const perform = vi.fn().mockResolvedValue({ ok: true, gateway_clients: [] });
    mount(perform); await settle(); button('gatewayExperience.connectClient').click(); await settle();
    perform.mockResolvedValueOnce({ ok: false, gateway_error_code: 'OPERATION_RESULT_UNKNOWN', gateway_operation_id: 'unknown_operation_123' });
    button('gatewayClients.createCode').click(); await settle();
    expect(document.body.textContent).toContain('unknown_operation_123');
    openTargetFeedback(document.querySelector('[role="dialog"]')!, 'unknown_operation_123');
    button('gatewayMembers.operationReviewed').click(); await settle();
    expect(perform.mock.calls.at(-1)?.[0]).toEqual({ kind: 'acknowledge_gateway_operation', connection_id: 'gateway-one', operation_id: 'unknown_operation_123' });
    expect(perform.mock.calls.filter(([request]) => request.kind === 'issue_gateway_access_code')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('unknown_operation_123');
  });
  it('requires an address and explicit issuance, preserves drafts, and copies complete client details', async () => {
    const perform = vi.fn().mockResolvedValue({ ok: true, gateway_clients: [] });
    vi.stubGlobal('redevenDesktopLauncher', { performAction: perform });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const [endpoints, setEndpoints] = createSignal([{ endpoint_id: 'lan', address: 'https://gateway.example:7443', scope: 'lan' as const, priority: 0 }]);
    const root = document.createElement('div'); document.body.append(root);
    const [enrolling, setEnrolling] = createSignal(false);
    dispose = render(() => <GatewayClientsPanel connectionID="one" enrolling={enrolling()} onEnrollmentChange={setEnrolling} endpoints={endpoints()} i18n={i18n} />, root);
    await settle(); button('gatewayExperience.connectClient').click();
    const address = document.querySelector<HTMLInputElement>('input')!;
    address.value = ''; address.dispatchEvent(new Event('input', { bubbles: true }));
    expect(button('gatewayClients.createCode').disabled).toBe(true);
    address.value = 'https://draft.example:7443'; address.dispatchEvent(new Event('input', { bubbles: true }));
    setEndpoints([{ ...endpoints()[0]!, address: 'https://new.example:7443' }]); await settle();
    expect(address.value).toBe('https://draft.example:7443');
    expect(perform).toHaveBeenCalledTimes(1);
    perform.mockResolvedValueOnce({ ok: true, gateway_access_code: { access_code: 'client-only-code', expires_at_unix_ms: Date.now() + 600000 } });
    button('gatewayClients.createCode').click(); await settle();
    button('gatewayExperience.copyConnection').click(); await settle();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('Gateway address: https://draft.example:7443\nClient access code: client-only-code');
    document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close"]')!.click(); await settle();
    expect(document.activeElement).toBe(button('gatewayExperience.connectClient'));
    button('gatewayExperience.connectClient').click(); await settle();
    expect(document.activeElement).toBe(address);
    expect(address.value).toBe('https://draft.example:7443');
    expect(document.body.textContent).toContain('client-only-code');
    expect(perform).toHaveBeenCalledTimes(2);
  });

  it('loads clients and requires a second action before revocation', async () => {
    const client = { client_key_id: 'client-one', client_name: 'Studio', paired_at_unix_ms: 1, last_verified_at_unix_ms: 2, revoked_at_unix_ms: 0 };
    const perform = vi.fn().mockResolvedValue({ ok: true, gateway_clients: [client] });
    mount(perform); await settle();
    expect(perform).toHaveBeenCalledExactlyOnceWith({ kind: 'list_gateway_clients', connection_id: 'gateway-one' });
    button('gatewayClients.revoke').click(); await settle();
    expect(perform).toHaveBeenCalledOnce();
    expect(document.querySelector('.redeven-gateway-client-confirmation [role="alert"]')?.textContent).toContain(i18n.t('gatewayClients.revokeHelp'));
    perform.mockResolvedValueOnce({ ok: true, gateway_clients: [{ ...client, revoked_at_unix_ms: 3 }] });
    button('gatewayClients.confirmRevoke').click(); await settle();
    expect(perform.mock.calls[1]?.[0]).toEqual({ kind: 'revoke_gateway_client', connection_id: 'gateway-one', client_key_id: 'client-one' });
    expect(document.body.textContent).toContain(i18n.t('gatewayClients.revoked'));
  });

  it('identifies this device and reauthorizes only after an explicit action', async () => {
    const revoked = {client_key_id:'self',client_name:'Desktop',paired_at_unix_ms:1,last_verified_at_unix_ms:2,revoked_at_unix_ms:3};
    const perform=vi.fn().mockResolvedValue({ok:true,gateway_clients:[revoked]});
    mount(perform,'self');await settle();
    expect(document.body.textContent).toContain(i18n.t('gatewayClients.currentDevice'));
    expect(perform).toHaveBeenCalledExactlyOnceWith({kind:'list_gateway_clients',connection_id:'gateway-one'});
    button('common.refresh').click();await settle();
    expect(perform.mock.calls.every(([request])=>request.kind==='list_gateway_clients')).toBe(true);
    button('gatewayClients.reauthorize').click();await settle();
    expect(perform.mock.calls.slice(-2).map(([request])=>request.kind)).toEqual(['pair_gateway','list_gateway_clients']);
  });

  it('hides explanation by default and disables expired code copying', async () => {
    vi.useFakeTimers();
    const perform = vi.fn().mockResolvedValue({ ok: true, gateway_clients: [] });
    mount(perform); await vi.advanceTimersByTimeAsync(0);
    button('gatewayExperience.connectClient').click();
    expect(document.querySelector('details')?.open).toBe(false);
    perform.mockResolvedValueOnce({ ok: true, gateway_access_code: { access_code: 'one-use', expires_at_unix_ms: Date.now() + 600000 } });
    button('gatewayExperience.connectClient').click();
    button('gatewayClients.createCode').click(); await vi.advanceTimersByTimeAsync(0);
    expect(document.body.textContent).toContain('10:00');
    expect(button('common.copy').disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(600001);
    expect(document.body.textContent).toContain(i18n.t('gatewayClients.codeExpired'));
    expect(button('common.copy').disabled).toBe(true);
  });

  it('does not restore an old response after switching Gateway', async () => {
    let finish!: (value: unknown) => void;
    const perform = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue({ ok: true, gateway_clients: [] });
    const setID = mount(perform); await settle();
    setID('gateway-two'); await settle();
    finish({ ok: true, gateway_access_code: { access_code: 'old-secret', expires_at_unix_ms: Date.now() + 600000 } }); await settle();
    expect(document.body.textContent).not.toContain('old-secret');
    expect(perform.mock.calls[1]?.[0]).toEqual({ kind: 'list_gateway_clients', connection_id: 'gateway-two' });
  });
});

it('follows a new default address and retains a manually entered address', async () => {
  const perform = vi.fn().mockResolvedValue({ok:true, gateway_clients:[]});
  vi.stubGlobal('redevenDesktopLauncher', {performAction:perform});
  const root = document.createElement('div'); document.body.append(root);
  const [host, setHost] = createSignal('alpha');
  dispose = render(() => <GatewayClientsPanel connectionID="one" enrolling onEnrollmentChange={() => {}} i18n={i18n}
    endpoints={[{endpoint_id:'lan',address:`https://${host()}.example`,scope:'lan',priority:0}]} />, root);
  await settle();
  const field = document.querySelector<HTMLInputElement>('[data-gateway-client-enrollment] input')!;
  setHost('beta'); await settle();
  expect(field.value).toBe('https://beta.example');
  field.value = 'https://custom.example'; field.dispatchEvent(new Event('input',{bubbles:true}));
  setHost('gamma'); await settle();
  expect(field.value).toBe('https://custom.example');
  expect(perform).toHaveBeenCalledOnce();
});
