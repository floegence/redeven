import { randomUUID } from 'node:crypto';
import type { Cookie } from 'electron';
import { rememberedApplicationCookie } from './serviceLoginProfile';

export class ServiceLoginAttempt {
  readonly id = randomUUID();
  private requestID?: number;
  private issued = new Set<string>();
  private landed = false;

  constructor(private origin: string, private destination: string) {}

  response(details: { id: number; url: string; method: string; statusCode: number; responseHeaders?: Record<string, string[]> }) {
    if (new URL(details.url).origin !== this.origin || details.statusCode >= 400) return false;
    if (this.requestID === undefined && details.method === 'POST' && details.url === this.destination) this.requestID = details.id;
    if (details.id !== this.requestID) return false;
    for (const [header, values] of Object.entries(details.responseHeaders ?? {})) {
      if (header.toLowerCase() !== 'set-cookie') continue;
      for (const value of values) this.issued.add(value.split('=', 1)[0].trim());
    }
    this.landed = details.statusCode >= 200 && details.statusCode < 300;
    return true;
  }

  canRemember(cookies: Cookie[]) {
    return this.landed && cookies.some(cookie => this.issued.has(cookie.name) && rememberedApplicationCookie(cookie, this.origin));
  }
}
