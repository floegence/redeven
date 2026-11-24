/// <reference lib="dom" />

export type ServiceAccount = { username: string; password: string };

export function serviceLoginForm(origin: string, account?: ServiceAccount, submitted?: HTMLFormElement): ServiceAccount | boolean | null {
  if (window !== window.top || location.origin !== origin || /^\/_redeven(?:_|\/)/u.test(location.pathname)) return null;
  const visible = (field: HTMLInputElement) => !field.disabled && !field.readOnly && field.getClientRects().length > 0 && field.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const fields = Array.from(document.querySelectorAll('input')).filter(field => visible(field) && (!submitted || field.form === submitted));
  const hint = (field: HTMLInputElement) => field.autocomplete.toLowerCase().split(/\s+/u);
  const eligibleForm = (field: HTMLInputElement) => {
    const form = field.form;
    if (!form) return !submitted && field === document.activeElement && field.type === 'password' && !hint(field).some(token => ['new-password', 'one-time-code'].includes(token));
    if (form.target && form.target !== '_self' || new URL(form.action || location.href).origin !== origin || (field.type === 'password' && form.method.toLowerCase() !== 'post')) return false;
    if (Array.from(form.elements).some(item => item instanceof HTMLInputElement && hint(item).some(token => ['new-password', 'one-time-code', 'cc-number', 'cc-csc'].includes(token)))) return false;
    return !Array.from(form.elements).some(item => item.hasAttribute('formaction') && new URL(item.getAttribute('formaction')!, document.baseURI).origin !== origin || item.hasAttribute('formmethod') && item.getAttribute('formmethod')?.toLowerCase() !== 'post');
  };
  const passwords = fields.filter(field => field.type === 'password' && eligibleForm(field) && !/(?:otp|pin|verification|one.?time|confirm|new.?pass)/iu.test(`${field.name} ${field.id}`));
  if (passwords.length > 1) return null;
  const password = passwords[0];
  const usernames = fields.filter(field => (field.type === 'text' || field.type === 'email') && eligibleForm(field) && (!password || field.form === password.form) && (hint(field).includes('username') || hint(field).includes('email') || (password && (field.type === 'email' || /^(?:user(?:name)?|login|email|account)$/iu.test(field.name || field.id)))));
  if (usernames.length > 1 || (!password && !usernames.length)) return null;
  const username = usernames[0];
  if (!account) {
    if (!password && submitted && username?.value && username.value.length <= 512) return { username: username.value, password: '' };
    return password?.value && password.value.length <= 8192 && (username?.value.length ?? 0) <= 512 ? { username: username?.value ?? '', password: password.value } : null;
  }
  if (username && !account.username) return false;
  if (username && username.value && username.value !== account.username) return false;
  if (password?.value) return false;
  const set = (field: HTMLInputElement, value: string) => {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  };
  if (username) set(username, account.username);
  if (password && password.isConnected && eligibleForm(password) && visible(password)) set(password, account.password);
  return true;
}
