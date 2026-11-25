import { describe, expect, it } from 'vitest';
import { ServiceLoginAttempt } from './serviceLoginAttempt';

const origin = 'http://pf-demo.localhost:1234';
const post = { id: 3, method: 'POST', url: `${origin}/login`, statusCode: 303, responseHeaders: { 'Set-Cookie': ['session=fixture; Path=/; HttpOnly'] } };
const landing = { id: 3, method: 'GET', url: `${origin}/app`, statusCode: 200 };
const cookie = { name: 'session', value: 'fixture', domain: 'pf-demo.localhost', hostOnly: true, session: false, expirationDate: Date.now() / 1000 + 3600, path: '/', secure: false, httpOnly: true, sameSite: 'lax' as const };

describe('post-login consent evidence', () => {
  it('requires the submitted endpoint, a completed redirect chain and a live cookie issued by it', () => {
    const attempt = new ServiceLoginAttempt(origin, post.url);
    expect(attempt.response({ ...post, url: `${origin}/other` })).toBe(false);
    expect(attempt.response(post)).toBe(true);
    expect(attempt.canRemember([cookie])).toBe(false);
    expect(attempt.response({ ...landing, id: 4 })).toBe(false);
    expect(attempt.response({ ...landing, statusCode: 403 })).toBe(false);
    expect(attempt.response({ ...landing, url: 'http://other.localhost/' })).toBe(false);
    expect(attempt.canRemember([cookie])).toBe(false);
    expect(attempt.response(landing)).toBe(true);
    for (const change of [{ session: true }, { name: 'old' }, { domain: 'other.localhost' }, { expirationDate: 1 }]) expect(attempt.canRemember([{ ...cookie, ...change }])).toBe(false);
    expect(attempt.canRemember([cookie])).toBe(true);
  });

  it('accepts a direct response but never uses a transport ticket as sign-in evidence', () => {
    const attempt = new ServiceLoginAttempt(origin, post.url);
    const name = '__redeven_web_service_browser_session_v1';
    expect(attempt.response({ ...post, statusCode: 200, responseHeaders: { 'set-cookie': [`${name}=fixture`] } })).toBe(true);
    expect(attempt.canRemember([{ ...cookie, name }])).toBe(false);
  });
});
