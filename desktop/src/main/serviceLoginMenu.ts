import { randomUUID } from 'node:crypto';
import { dialog, ipcMain, Menu, safeStorage, type BrowserWindow, type MenuItemConstructorOptions, type WebContents } from 'electron';
import type { ServiceAccount } from '../shared/serviceLoginForm';
import { ServiceLoginStore } from './serviceLoginProfile';

export type ServiceLoginCopy = { remember: string; temporary: string; forget: string; forgetAll: string; save: string; fill: string; remove: string; key: string; unavailable: string; noForm: string; replace: string; cancel: string; offers: string };

export function serviceLoginVaultAvailable() {
  return safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(safeStorage.getSelectedStorageBackend()));
}

function savedLogins(store: ServiceLoginStore, scope: string) {
  const { accounts } = store.read(scope);
  if (accounts.length && !serviceLoginVaultAvailable()) throw new Error('Service login storage unavailable');
  return accounts.map(entry => {
    const record = JSON.parse(safeStorage.decryptString(Buffer.from(entry.encrypted, 'base64')));
    if (record.scope !== scope || typeof record.username !== 'string' || typeof record.password !== 'string') throw new Error('Invalid service login');
    return { id: entry.id, username: record.username as string, password: record.password as string };
  });
}

export async function saveServiceLogin(host: BrowserWindow, scope: string, store: ServiceLoginStore, value: ServiceAccount, current: () => boolean, copy: Pick<ServiceLoginCopy, 'replace' | 'cancel' | 'save'>) {
  if (!serviceLoginVaultAvailable()) throw new Error('Service login storage unavailable');
  const previous = savedLogins(store, scope).find(item => item.username === value.username);
  if (previous?.password === value.password) return;
  if (previous && (await dialog.showMessageBox(host, { type: 'question', message: copy.replace, buttons: [copy.cancel, copy.save], defaultId: 0, cancelId: 0 })).response !== 1) return;
  if (current()) store.put(scope, previous?.id ?? randomUUID(), safeStorage.encryptString(JSON.stringify({ scope, username: value.username, password: value.password })));
}

export function openServiceLoginMenu(options: { window: BrowserWindow; content: WebContents; origin: string; scope: string; store: ServiceLoginStore; remembered: boolean; temporary: boolean; copy: ServiceLoginCopy; takeOffer: () => ServiceAccount | undefined; dismissOffer: () => void; isCurrent: () => boolean; reopen: (mode: 'remember' | 'temporary' | 'forget' | 'forgetAll') => Promise<void>; report: (message: string) => void }) {
  const { window: host, content, origin, scope, store, copy } = options;
  const guarded = (task: () => Promise<void>) => () => {
    if (options.isCurrent()) void task().catch(() => { if (options.isCurrent()) options.report(copy.unavailable); });
  };
  const commands: MenuItemConstructorOptions[] = [
    { label: copy.remember, type: 'checkbox', checked: options.remembered, click: guarded(() => options.reopen(options.remembered ? 'forget' : 'remember')) },
    { label: copy.temporary, enabled: !options.temporary, click: guarded(() => options.reopen('temporary')) },
  ];
  if (options.temporary) { Menu.buildFromTemplate(commands).popup({ window: host }); return; }
  const profile = store.read(scope);
  const document = content.mainFrame;
  const url = document.url;
  const current = () => options.isCurrent() && !content.isDestroyed() && !document.isDestroyed() && content.mainFrame === document && document.url === url && new URL(url).origin === origin;
  const form = async (account?: ServiceAccount) => {
    if (!current()) return null;
    const id = randomUUID();
    return new Promise<unknown>(resolve => {
      const finish = (value: unknown) => { clearTimeout(timer); ipcMain.off('redeven:service-login-result', receive); resolve(value); };
      const receive = (event: Electron.IpcMainEvent, received: unknown, value: unknown) => {
        if (received === id && event.sender === content && event.senderFrame === document) finish(current() ? value : null);
      };
      const timer = setTimeout(() => finish(null), 1500);
      ipcMain.on('redeven:service-login-result', receive);
      document.send('redeven:service-login-form', id, origin, account);
    });
  };
  commands.push({ type: 'separator' }, { label: copy.save, enabled: current(), click: guarded(async () => {
    const value = options.takeOffer() ?? await form() as ServiceAccount | null;
    if (!current()) return;
    if (!value || typeof value.password !== 'string' || !value.password) { options.report(copy.noForm); return; }
    await saveServiceLogin(host, scope, store, value, current, copy);
  }) });
  commands.push({ label: copy.offers, type: 'checkbox', checked: !profile.suppressOffers, click: guarded(async () => { store.suppressOffers(scope, !profile.suppressOffers); options.dismissOffer(); }) });
  if (profile.accounts.length) {
    const choose = (remove: boolean) => guarded(async () => {
      const entries = savedLogins(store, scope);
      const items = entries.map(entry => ({ label: (entry.username || copy.key).replaceAll('&', '&&'), click: guarded(async () => {
        if (remove) { store.remove(scope, entry.id); return; }
        if (!current() || !await form({ username: entry.username, password: entry.password })) options.report(copy.noForm);
      }) }));
      if (!remove && items.length === 1) items[0].click();
      else Menu.buildFromTemplate(items).popup({ window: host });
    });
    commands.push({ label: copy.fill, enabled: current(), click: choose(false) }, { label: copy.remove, click: choose(true) });
  }
  if (profile.partition && !options.remembered) commands.push({ label: copy.forget, click: guarded(() => options.reopen('forget')) });
  if (profile.accounts.length || profile.partition || profile.suppressOffers) commands.push({ type: 'separator' }, { label: copy.forgetAll, click: guarded(async () => {
    const decision = await dialog.showMessageBox(host, { type: 'question', message: copy.forgetAll, buttons: [copy.cancel, copy.forgetAll], defaultId: 0, cancelId: 0 });
    if (decision.response === 1 && options.isCurrent()) await options.reopen('forgetAll');
  }) });
  Menu.buildFromTemplate(commands).popup({ window: host });
}
