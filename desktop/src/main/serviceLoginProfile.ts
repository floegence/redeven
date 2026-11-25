import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Cookie, CookiesSetDetails } from 'electron';

export function serviceLoginScope(input: { owner: string; instance: string; forward: string; target: string; url: string; dedicated: boolean }): string | null {
  if (!input.dedicated || !input.owner || !/^[\w-]{1,128}$/u.test(input.instance)) return null;
  const entry = new URL(input.url);
  if (entry.protocol !== 'http:' || entry.hostname !== `pf-${input.forward}.localhost` || !entry.port || entry.username || entry.password) return null;
  return createHash('sha256').update(JSON.stringify([input.owner, input.instance, input.forward, input.target, entry.hostname])).digest('hex');
}

type Profile = { partition?: string; suppressOffers?: boolean; accounts: { id: string; encrypted: string }[] };

export function rememberedApplicationCookie(cookie: Cookie, origin: string, now = Date.now() / 1000): CookiesSetDetails | undefined {
  const url = new URL(origin);
  if (!cookie.hostOnly || cookie.domain !== url.hostname || cookie.session || !cookie.expirationDate || cookie.expirationDate <= now || cookie.name.startsWith('__redeven_') || !cookie.path?.startsWith('/')) return;
  url.pathname = cookie.path;
  return { url: url.href, name: cookie.name, value: cookie.value, path: cookie.path, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, expirationDate: cookie.expirationDate };
}

export function rememberedServiceRequestAllowed(input: string, entrance: string): boolean {
  try {
    const url = new URL(input);
    if (url.protocol === 'data:' || url.protocol === 'about:') return true;
    if (url.protocol === 'ws:') url.protocol = 'http:';
    return url.origin === new URL(entrance).origin && !url.searchParams.has('__redeven_browser_handoff_v1') && !/^\/_redeven(?:_|\/)/u.test(url.pathname);
  } catch { return false; }
}

export class ServiceLoginStore {
  constructor(private readonly directory: string) {}

  private file(scope: string) {
    if (!/^[a-f0-9]{64}$/u.test(scope)) throw new Error('Invalid service profile');
    return path.join(this.directory, scope);
  }

  read(scope: string): Profile {
    const file = this.file(scope);
    if (!existsSync(file)) return { accounts: [] };
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data?.version !== 1 || (data.partition !== undefined && !/^[a-f0-9-]{36}$/u.test(data.partition)) || !Array.isArray(data.accounts) || data.accounts.length > 64 || !data.accounts.every((entry: Profile['accounts'][number]) => typeof entry?.id === 'string' && typeof entry.encrypted === 'string')) throw new Error('Invalid service profile');
    return { partition: data.partition, suppressOffers: data.suppressOffers === true, accounts: data.accounts };
  }

  private update(scope: string, edit: (profile: Profile) => void) {
    const profile = this.read(scope);
    edit(profile);
    const file = this.file(scope);
    if (!profile.accounts.length && !profile.partition && !profile.suppressOffers) { rmSync(file, { force: true }); return; }
    mkdirSync(this.directory, { mode: 0o700, recursive: true });
    const temp = `${file}.${randomUUID()}`;
    try {
      writeFileSync(temp, JSON.stringify({ version: 1, ...profile }), { flag: 'wx', mode: 0o600 });
      renameSync(temp, file);
    } finally { rmSync(temp, { force: true }); }
  }

  remember(scope: string, partition = randomUUID()) { this.update(scope, profile => { profile.partition ??= partition; }); }
  suppressOffers(scope: string, suppress: boolean) { this.update(scope, profile => { profile.suppressOffers = suppress; }); }
  forgetSession(scope: string) { this.update(scope, profile => { delete profile.partition; }); }
  forget(scope: string) { rmSync(this.file(scope), { force: true }); }
  put(scope: string, id: string, encrypted: Buffer) {
    this.update(scope, profile => {
      profile.accounts = profile.accounts.filter(entry => entry.id !== id);
      if (profile.accounts.length >= 64) throw new Error('Too many saved accounts');
      profile.accounts.push({ id, encrypted: encrypted.toString('base64') });
    });
  }
  remove(scope: string, id: string) { this.update(scope, profile => { profile.accounts = profile.accounts.filter(entry => entry.id !== id); }); }
}
