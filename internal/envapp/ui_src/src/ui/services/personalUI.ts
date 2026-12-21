import { batch, createSignal } from 'solid-js';
import { BUILT_IN_SHELL_THEME_DEFAULTS } from '@floegence/floe-webapp-core/themes';
import type { ThemeLibrary } from '../../../../../../desktop/src/shared/customShellThemes';
import { AppearanceError, type AppearanceChoice } from '../../../../../../desktop/src/shared/appearanceChoice';
import type { TerminalThemeDocument } from './terminalThemeDocument';
import { fetchSessionHTTP } from './sessionHTTP';
import { readApiJSONResponse } from './localApi';
import { localStorageBridge, looksLikeElectronRenderer, readUIStorageJSON, writeUIStorageJSON } from './uiStorage';
import { desktopThemeBridge } from './desktopTheme';
import { normalizeActivityBar } from './navigationPlacement';
import { ACTIVITY_MORE_PAGES } from './activityBuiltinPins';
import { createClientId } from '../utils/clientId';

type Bar = { hidden: readonly string[]; order: readonly string[] };
type Values = {
  shell: {source:'system'|'light'|'dark'; light:string; dark:string; library:ThemeLibrary};
  terminal: {selected:string; library:readonly {id:string; document:TerminalThemeDocument}[]};
  activity: Bar; workbench: Bar;
  plugin_pins: {activity: readonly string[]; workbench: readonly string[]};
};
type Section = keyof Values;
type Snapshot = { [Key in Section]?: {revision:number; value:Values[Key]} };
function normalizeSnapshot(data: Snapshot): Snapshot {
  const entry = data.activity;
  if (!entry) return data;
  const bar = entry.value;
  const value = normalizeActivityBar(Array.isArray(bar?.hidden) && Array.isArray(bar.order) ? bar : {
    ...bar,
    hidden: Array.isArray(bar?.hidden) ? bar.hidden : defaults.activity.hidden,
    order: Array.isArray(bar?.order) ? bar.order : defaults.activity.order,
  });
  return value === entry.value ? data : { ...data, activity: { ...entry, value } };
}
const defaults: Values = {
  shell:{source:'system', ...BUILT_IN_SHELL_THEME_DEFAULTS, library:[]}, terminal:{selected:'dark', library:[]},
  activity:{hidden:ACTIVITY_MORE_PAGES, order:[]}, workbench:{hidden:[],order:[]},
  plugin_pins:{activity:[],workbench:[]},
};
function appearanceClient() {
  if (desktopThemeBridge() || looksLikeElectronRenderer()) return Promise.resolve('environment');
  const key = 'redeven.appearance-client';
  const load = () => {
    const storage = localStorageBridge();
    if (!storage) throw new AppearanceError('unavailable');
    const prior = storage.getItem(key);
    if (prior) return prior;
    const client = createClientId();
    storage.setItem(key, client);
    return client;
  };
  return navigator.locks ? navigator.locks.request(key, load) : Promise.resolve().then(load);
}
const [snapshot, setSnapshot] = createSignal<Snapshot>({});
const [pendingBars, setPendingBars] = createSignal<Partial<Record<'activity'|'workbench',Bar>>>({});
const [available, setAvailable] = createSignal(false);
export const personalUIAvailable = available;
let owner: { controller: AbortController; key:string; path:string; ready:boolean; etag:string; link:string; generation:number; request:typeof fetchSessionHTTP; refresh:(fresh?:boolean)=>Promise<void> } | undefined;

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
  batch(() => { setPendingBars({}); setSnapshot({}); setAvailable(false); });
  const controller = new AbortController();
  let reading:Promise<void> | undefined;
  let reported = false;
  const session = {controller, key:'', path:'', ready:false, etag:'', link:'', generation:0, request, refresh};
  owner = session;
  async function refresh(fresh = false):Promise<void> {
    if (fresh && reading) await reading.catch(() => {});
    if (controller.signal.aborted) return Promise.resolve();
    if (fresh) session.etag = '';
    return reading ??= read().finally(() => { reading = undefined; });
  }
  async function read() {
    if (!session.path) {
      const client = await appearanceClient();
      if (owner !== session || controller.signal.aborted) return;
      session.path = `/_redeven_proxy/api/personal-ui/client/${encodeURIComponent(client)}`;
      session.key = `redeven.personal-ui:${scope}:${client}`;
      const cache = readUIStorageJSON<Snapshot | null>(session.key,null);
      if (cache) {
        const clean = normalizeSnapshot(cache);
        if (cache !== clean) writeUIStorageJSON(session.key,clean);
        setSnapshot(clean); setAvailable(true);
      }
    }
    const prior = session.etag;
    const generation = session.generation;
    const response = await request(session.path,{method:'GET',signal:controller.signal,headers:prior ? {'If-None-Match':prior} : {}});
    if (owner !== session || session.generation !== generation) return;
    const link = response.headers.get('X-Redeven-Preference-Link') ?? '';
    if (prior && response.status === 304) { session.link = link; session.ready = true; reported = false; return; }
    const {data} = await readApiJSONResponse<Snapshot>(response);
    if (owner !== session || session.generation !== generation) return;
    session.link = link;
    session.etag = response.headers.get('ETag') ?? ''; session.ready = true; reported = false;
    const clean = normalizeSnapshot(data);
    setSnapshot(clean); setAvailable(true);
    if (!session.link) writeUIStorageJSON(session.key,clean);
  }
  const update = () => { if (!document.hidden) void refresh().catch(error => {
    if (controller.signal.aborted) return;
    session.ready = false;
    if (session.link) batch(() => { setPendingBars({}); setSnapshot({}); setAvailable(false); session.etag = ''; });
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
  return writePersonalUI(section, update);
}

async function writePersonalUI<Key extends Section>(section:Key, update:((current:Values[Key])=>Values[Key]) | AppearanceChoice) {
  const session=owner;
  const choice = typeof update !== 'function' ? update : undefined;
  if (section === 'shell' && (desktopThemeBridge() || looksLikeElectronRenderer())) throw new AppearanceError('unavailable');
  if (choice && session && !session.ready) {
    try { await session.refresh(); } catch { throw new AppearanceError('unavailable'); }
  }
  if (!session?.ready || owner !== session) throw new AppearanceError('unavailable');
  const prior = snapshot()[section];
  const nextValue = typeof update === 'function' ? update(prior?.value ?? defaults[section]) : undefined;
  const value = section === 'activity' && nextValue ? normalizeActivityBar(nextValue as Bar) : nextValue;
  const bar = barSection(section);
  if (bar && pendingBars()[bar]) throw new Error('Navigation update pending');
  if (bar) setPendingBars(current => ({...current,[bar]:value}));
  try {
    const response = await session.request(session.path, {
      method: 'PUT', signal: session.controller.signal, headers: {'Content-Type':'application/json', ...(session.link ? {'X-Redeven-Preference-Link':session.link} : {})},
      body: JSON.stringify({section, revision: prior?.revision ?? 0, value, selection:choice}),
    });
    if (!response.ok) {
      if (choice && response.status === 409) throw new AppearanceError('changed');
      throw new Error(`Personal preferences not saved (${response.status})`);
    }
    const {data} = await readApiJSONResponse<Snapshot>(response);
    if (session !== owner) throw new Error('Personal preference scope changed');
    const confirmed = normalizeSnapshot(data)[section];
    if (!confirmed || confirmed.revision !== (prior?.revision ?? 0)+1) throw new Error('Missing preference confirmation');
    if ((snapshot()[section]?.revision ?? 0) <= confirmed.revision) {
      const next = {...snapshot(), [section]: confirmed};
      session.generation++;
      session.etag = '';
      setSnapshot(next);
      if (!session.link) writeUIStorageJSON(session.key,next);
    }
    if (choice && personalValue('shell')[choice.field] !== choice.name) throw new AppearanceError('changed');
  } catch (error) {
    if (owner === session) {
      if (choice) {
        try {
          await session.refresh(true);
          if (owner === session && !(error instanceof AppearanceError) && personalValue('shell')[choice.field] === choice.name) return;
        } catch { session.ready = false; }
        if (!(error instanceof AppearanceError)) throw new AppearanceError('unconfirmed');
      } else await session.refresh().catch(() => { session.ready = false; });
    }
    throw error;
  } finally {
    if (bar && session === owner) setPendingBars(current => ({...current,[bar]:undefined}));
  }
}

export async function selectClientSource(source:'system'|'light'|'dark') {
  const desktop = desktopThemeBridge();
  if (desktop) { if ((await desktop.setSource(source)).source !== source) throw new AppearanceError('changed'); }
  else await writePersonalUI('shell', {field:'source',name:source});
}

export async function selectClientPreset(mode:'light'|'dark', presetName:string) {
  const desktop = desktopThemeBridge();
  if (desktop) { if ((await desktop.setShellTheme(mode,presetName)).shellThemes?.[mode] !== presetName) throw new AppearanceError('changed'); }
  else await writePersonalUI('shell', {field:mode,name:presetName});
}
