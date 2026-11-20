import { batch, createSignal } from 'solid-js';
import { BUILT_IN_SHELL_THEME_DEFAULTS } from '@floegence/floe-webapp-core/themes';
import type { ThemeLibrary } from '../../../../../../desktop/src/shared/customShellThemes';
import type { TerminalThemeDocument } from './terminalThemeDocument';
import { fetchSessionHTTP } from './sessionHTTP';
import { readApiJSONResponse } from './localApi';
import { readUIStorageJSON, writeUIStorageJSON } from './uiStorage';
import { desktopThemeBridge } from './desktopTheme';
import { createClientId } from '../utils/clientId';

type Bar = { hidden: readonly string[]; order: readonly string[]; pins: readonly string[] };
type Values = {
  shell: {source:'system'|'light'|'dark'; light:string; dark:string; library:ThemeLibrary};
  terminal: {selected:string; library:readonly {id:string; document:TerminalThemeDocument}[]};
  activity: Bar; workbench: Bar;
};
type Section = keyof Values;
type Snapshot = { [Key in Section]?: {revision:number; value:Values[Key]} };
const defaults: Values = {
  shell:{source:'system', ...BUILT_IN_SHELL_THEME_DEFAULTS, library:[]}, terminal:{selected:'dark', library:[]},
  activity:{hidden:['codespaces','tessiven','containers'], order:[], pins:[]}, workbench:{hidden:[],order:[],pins:[]},
};
function appearanceClient() {
  if (desktopThemeBridge()) return Promise.resolve('environment');
  const key = 'redeven.appearance-client';
  const load = () => {
    const prior = localStorage.getItem(key);
    if (prior) return prior;
    const client = createClientId();
    localStorage.setItem(key, client);
    return client;
  };
  return navigator.locks ? navigator.locks.request(key, load) : Promise.resolve().then(load);
}
const [snapshot, setSnapshot] = createSignal<Snapshot>({});
const [pendingBars, setPendingBars] = createSignal<Partial<Record<'activity'|'workbench',Bar>>>({});
const [available, setAvailable] = createSignal(false);
export const personalUIAvailable = available;
let owner: { controller: AbortController; key:string; path:string; ready:boolean; etag:string; generation:number; request:typeof fetchSessionHTTP; refresh:()=>Promise<void> } | undefined;

export function personalWriteOwner() { return owner?.ready ? owner.controller.signal : undefined; }

function barSection(section: Section): 'activity' | 'workbench' | undefined {
  return section === 'activity' || section === 'workbench' ? section : undefined;
}

export function personalValue<Key extends Section>(section:Key):Values[Key] {
  const bar = barSection(section);
  if (bar) {
    const pending = pendingBars()[bar];
    if (pending) return pending as Values[Key];
  }
  return snapshot()[section]?.value ?? defaults[section];
}

export function bindPersonalUI(scope:string, report:(error:unknown)=>void, request = fetchSessionHTTP) {
  setSnapshot({}); setAvailable(false);
  const controller = new AbortController();
  let reading = false;
  let reported = false;
  const session = {controller, key:'', path:'', ready:false, etag:'', generation:0, request, refresh};
  owner = session;
  async function refresh() {
    if (reading || controller.signal.aborted) return;
    reading = true;
    try {
      if (!session.path) {
        const client = await appearanceClient();
        if (owner !== session || controller.signal.aborted) return;
        session.path = `/_redeven_proxy/api/personal-ui/client/${encodeURIComponent(client)}`;
        session.key = `redeven.personal-ui:${scope}:${client}`;
        const cache = readUIStorageJSON<Snapshot | null>(session.key,null);
        if (cache) { setSnapshot(cache); setAvailable(true); }
      }
      const prior = session.etag;
      const generation = session.generation;
      const response = await request(session.path,{method:'GET',signal:controller.signal,headers:prior ? {'If-None-Match':prior} : {}});
      if (response.status === 304) { session.ready = true; reported = false; return; }
      const {data} = await readApiJSONResponse<Snapshot>(response);
      if (owner !== session || session.generation !== generation) return;
      session.etag = response.headers.get('ETag') ?? ''; session.ready = true; reported = false;
      setSnapshot(data); setAvailable(true); writeUIStorageJSON(session.key,data);
    } finally { reading = false; }
  }
  const update = () => { if (!document.hidden) void refresh().catch(error => {
    if (controller.signal.aborted) return;
    session.ready = false;
    if (!reported) report(error);
    reported = true;
  }); };
  update(); window.addEventListener('focus',update); document.addEventListener('visibilitychange',update);
  const timer = window.setInterval(update,15000);
  const storageChanged = (event:StorageEvent) => { if (event.key === session.key) update(); };
  window.addEventListener('storage', storageChanged);
  return () => {
    window.removeEventListener('storage',storageChanged);
    controller.abort(); window.clearInterval(timer); window.removeEventListener('focus',update); document.removeEventListener('visibilitychange',update);
    if (owner === session) { owner = undefined; batch(() => { setPendingBars({}); setSnapshot({}); setAvailable(false); }); }
  };
}

export async function changePersonalUI<Key extends Section>(section:Key, update:(current:Values[Key])=>Values[Key]) {
  const session=owner;
  if (!session?.ready) throw new Error('Personal preferences unavailable');
  const prior = snapshot()[section];
  const value = update(prior?.value ?? defaults[section]);
  const bar = barSection(section);
  if (bar && pendingBars()[bar]) throw new Error('Navigation update pending');
  if (bar) setPendingBars(current => ({...current,[bar]:value}));
  try {
    const response = await session.request(session.path, {
      method: 'PUT', signal: session.controller.signal, headers: {'Content-Type':'application/json'},
      body: JSON.stringify({section, revision: prior?.revision ?? 0, value}),
    });
    if (!response.ok) {
      throw new Error(`Personal preferences not saved (${response.status})`);
    }
    const {data} = await readApiJSONResponse<Snapshot>(response);
    if (session !== owner) throw new Error('Personal preference scope changed');
    const confirmed = data[section];
    if (!confirmed || confirmed.revision !== (prior?.revision ?? 0)+1) throw new Error('Missing preference confirmation');
    if ((snapshot()[section]?.revision ?? 0) <= confirmed.revision) {
      const next = {...snapshot(), [section]: confirmed};
      session.generation++;
      session.etag = '';
      setSnapshot(next);
      writeUIStorageJSON(session.key,next);
    }
  } catch (error) {
    if (owner === session) await session.refresh().catch(() => { session.ready = false; });
    throw error;
  } finally {
    if (bar && session === owner) setPendingBars(current => ({...current,[bar]:undefined}));
  }
}

export async function selectClientSource(source:'system'|'light'|'dark') {
  const desktop = desktopThemeBridge();
  if (desktop) await desktop.setSource(source);
  else await changePersonalUI('shell', current => ({...current,source}));
}

export async function selectClientPreset(mode:'light'|'dark', presetName:string) {
  const desktop = desktopThemeBridge();
  if (desktop) await desktop.setShellTheme(mode,presetName);
  else await changePersonalUI('shell', current => ({...current,[mode]:presetName}));
}
