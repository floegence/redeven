// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { serviceLoginForm } from './serviceLoginForm';

const account = { username: 'alice', password: 'fixture-secret' };
const origin = location.origin;
function login(form: string, attributes = 'method="post"') {
  document.body.innerHTML = `<form ${attributes}>${form}<button>OK</button></form>`;
  return document.forms[0];
}

describe('service login fields', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'getClientRects', { configurable: true, value() { return this.hidden ? [] : [{}]; } });
    Object.defineProperty(HTMLElement.prototype, 'checkVisibility', { configurable: true, value() { return !this.hidden; } });
  });
  it('fills a matching account without submitting or replacing user edits', () => {
    const form = login('<input autocomplete="username"><input type="password" autocomplete="current-password">');
    const submitted = vi.fn(); form.addEventListener('submit', submitted);
    expect(serviceLoginForm(origin, account)).toBe(true);
    expect(serviceLoginForm(origin)).toEqual(account);
    expect(serviceLoginForm(origin, { username: 'bob', password: 'another' })).toBe(false);
    expect(submitted).not.toHaveBeenCalled();
  });
  it('supports separate username and access-key pages', () => {
    const first = login('<input autocomplete="username" value="alice">');
    expect(serviceLoginForm(origin, undefined, first)).toEqual({ username: 'alice', password: '' });
    login('<input type="password" name="key" autocomplete="current-password">');
    expect(serviceLoginForm(origin, { username: '', password: 'fixture-key' })).toBe(true);
    expect(serviceLoginForm(origin)).toEqual({ username: '', password: 'fixture-key' });
  });
  it('refuses redirects, GET, foreign form owners, hidden fields, OTP and password changes', () => {
    for (const [fields, attributes] of [
      ['<input type="password">', 'method="post" action="https://another.test/"'],
      ['<input type="password">', 'method="get"'],
      ['<input type="password" hidden>', 'method="post"'],
      ['<input type="password" autocomplete="one-time-code">', 'method="post"'],
      ['<input type="password"><input type="password" autocomplete="new-password">', 'method="post"'],
      ['<input type="password"><button formaction="https://another.test/">', 'method="post"'],
    ]) { login(fields, attributes); expect(serviceLoginForm(origin, account)).toBeFalsy(); }
    login('<input type="password">');
    expect(serviceLoginForm('https://another.test', account)).toBeNull();
  });
});
