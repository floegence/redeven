import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { rememberedApplicationCookie, rememberedServiceRequestAllowed, serviceLoginScope, ServiceLoginStore } from './serviceLoginProfile';

const entrance = { owner: 'local-alice', instance: 'mws_one', forward: 'one', target: 'http://127.0.0.1:3430/', url: 'http://pf-one.localhost:1234/', dedicated: true };

describe('managed service login profiles', () => {
  it('transfers only application cookies with their original authority and expiration', () => {
    const cookie = { name: 'session', value: 'fixture', domain: 'pf-one.localhost', hostOnly: true, session: false, expirationDate: 200, path: '/app', secure: false, httpOnly: true, sameSite: 'lax' as const };
    expect(rememberedApplicationCookie(cookie, entrance.url, 100)).toMatchObject({ url: entrance.url + 'app', path: '/app', expirationDate: 200, httpOnly: true });
    for (const change of [{ name: '__redeven_web_service_browser_session_v1' }, {domain: 'pf-two.localhost'}, {hostOnly: false}, {session: true}, {expirationDate: 99}]) expect(rememberedApplicationCookie({...cookie, ...change}, entrance.url, 100)).toBeUndefined();
  });

  it('does not attach a remembered profile to other network endpoints or handoff tickets', () => {
    expect(rememberedServiceRequestAllowed('ws://pf-one.localhost:1234/socket', entrance.url)).toBe(true);
    for (const url of ['http://pf-one.localhost:1235/', 'http://pf-two.localhost:1234/', 'https://example.org', entrance.url + '?__redeven_browser_handoff_v1=t', entrance.url + '_redeven_proxy/api']) expect(rememberedServiceRequestAllowed(url, entrance.url)).toBe(false);
  });
  it('requires a verified instance and a dedicated application origin', () => {
    const scope = serviceLoginScope(entrance)!;
    expect(scope).toMatch(/^[a-f0-9]{64}$/);
    for (const override of [{ instance: '' }, { owner: '' }, { dedicated: false }, { url: 'http://localhost:1234/pf/one/' }, { url: 'http://pf-other.localhost:1234/' }]) {
      expect(serviceLoginScope({ ...entrance, ...override })).toBeNull();
    }
    for (const override of [{ owner: 'local-bob' }, { instance: 'mws_two' }, { target: 'http://127.0.0.1:3431/' }]) {
      expect(serviceLoginScope({ ...entrance, ...override })).not.toBe(scope);
    }
  });

  it('keeps consent independent of credentials and forgets by instance', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'service-login-'));
    const scope = serviceLoginScope(entrance)!;
    const store = new ServiceLoginStore(root);
    expect(store.read(scope).partition).toBeUndefined();
    store.remember(scope);
    const partition = store.read(scope).partition;
    expect(partition).toMatch(/^[a-f0-9-]{36}$/);
    store.put(scope, 'owner', Buffer.from('fake-encrypted-record'));
    expect(new ServiceLoginStore(root).read(scope).partition).toBe(partition);
    store.forgetSession(scope);
    expect(store.read(scope).accounts).toHaveLength(1);
    expect(store.read(scope).partition).toBeUndefined();
    store.remove(scope, 'owner');
    expect(store.read(scope).accounts).toEqual([]);
    expect(() => readFileSync(path.join(root, scope))).toThrow();
  });
});
