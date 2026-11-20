import { batch, createSignal } from 'solid-js';
import { BUILT_IN_SHELL_THEME_DEFAULTS } from '@floegence/floe-webapp-core/themes';
import type { ThemeLibrary } from '../../../../../../desktop/src/shared/customShellThemes';
import type { TerminalThemeDocument } from './terminalThemeDocument';
import { fetchSessionHTTP } from './sessionHTTP';
import { readApiJSONResponse } from './localApi';
import { readUIStorageJSON, writeUIStorageJSON } from './uiStorage';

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
const path = '/_redeven_proxy/api/personal-ui';
const [snapshot, setSnapshot] = createSignal<Snapshot>({});
const [pendingBars, setPendingBars] = createSignal<Partial<Record<'activity'|'workbench',Bar>>>({});
const [available, setAvailable] = createSignal(false);
export const personalUIAvailable = available;
let owner: { controller: AbortController; scope:string; ready:boolean; etag:string; generation:number; request:typeof fetchSessionHTTP; refresh:()=>Promise<void> } | undefined;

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
  const key = `redeven.personal-ui:${scope}`;
  const cache = readUIStorageJSON<Snapshot | null>(key,null);
  setSnapshot(cache ?? {}); setAvailable(!!cache);
  const controller = new AbortController();
  let reading = false;
  let reported = false;
  const session = {controller, scope, ready:false, etag:'', generation:0, request, refresh};
  owner = session;
  async function refresh() {
    if (reading || controller.signal.aborted) return;
    reading = true;
    try {
      const prior = session.etag;
      const generation = session.generation;
      const response = await request(path,{method:'GET',signal:controller.signal,headers:prior ? {'If-None-Match':prior} : {}});
      if (response.status === 304) { session.ready = true; reported = false; return; }
      const {data} = await readApiJSONResponse<Snapshot>(response);
      if (owner !== session || session.generation !== generation) return;
      session.etag = response.headers.get('ETag') ?? ''; session.ready = true; reported = false;
      setSnapshot(data); setAvailable(true); writeUIStorageJSON(key,data);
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
  return () => {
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
    const response = await session.request(path, {
      method: 'PUT', signal: session.controller.signal, headers: {'Content-Type':'application/json'},
      body: JSON.stringify({section, revision: prior?.revision ?? 0, value}),
    });
    if (!response.ok) {
      if (owner === session && response.status === 409) await session.refresh();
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
      writeUIStorageJSON(`redeven.personal-ui:${session.scope}`,next);
    }
  } finally {
    if (bar && session === owner) setPendingBars(current => ({...current,[bar]:undefined}));
  }
}
