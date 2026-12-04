import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const {values} = parseArgs({options:{'state-root':{type:'string'},'desktop-state':{type:'string'},'theme-command':{type:'string'},apply:{type:'boolean'}}});
for (const key of ['state-root','desktop-state','theme-command']) if (!values[key] || !isAbsolute(values[key])) throw new Error(`Supply an absolute --${key}`);
const environment = realpathSync(join(values['state-root'],'local-environment'));
const source = JSON.parse(readFileSync(values['desktop-state'],'utf8'));
if (source.version !== 1 || !source.renderer_storage) throw new Error('Unsupported Desktop state');
const storage = source.renderer_storage;
const read = key => key in storage ? JSON.parse(storage[key]) : undefined;
const sections = {};
const shell = read('desktop:shell-theme-selection');
if (shell || storage['desktop:theme-source']) sections.shell = {source:storage['desktop:theme-source'] ?? 'system',light:shell?.light ?? 'classic-light',dark:shell?.dark ?? 'classic-dark',library:shell?.custom ?? []};
const terminal = read('redeven-envapp:desktop-terminal:theme');
if (terminal !== undefined) sections.terminal = typeof terminal === 'string' ? {selected:terminal,library:[]} : {selected:terminal.selected,library:terminal.library};
for (const section of ['shell','terminal']) if (sections[section]) {
  const result=spawnSync(process.execPath,[values['theme-command'],'validate-library',section],{input:JSON.stringify(sections[section]),encoding:'utf8'});
  if (result.status !== 0 || JSON.parse(result.stdout).status !== 'valid') throw new Error(`Invalid ${section}: ${result.stderr}`);
}
const navigation = read('redeven.navigation-placement:env_local:local');
const pins = read('redeven.plugin-dock-pins:env_local:local');
if ((navigation && navigation.version !== 1) || (pins && pins.schemaVersion !== 2)) throw new Error('Unsupported local placement');
if (navigation || pins) for (const section of ['activity','workbench']) {
  const bar=navigation?.[section] ?? {order:[],hidden:section === 'activity' ? ['codespaces','tessiven','containers'] : []};
  const value={order:bar.order,hidden:bar.hidden,pins:pins?.[`${section}InventoryKeys`] ?? []};
  for (const [key,ids] of Object.entries(value)) if (!Array.isArray(ids) || ids.length > 1024 || new Set(ids).size !== ids.length || ids.some(id=>typeof id !== 'string' || !id.trim() || id !== id.trim() || Buffer.byteLength(id)>512 || (key==='pins' && !id.startsWith('instance:')))) throw new Error(`Invalid ${section} ${key}`);
  sections[section]=value;
}
if (!Object.keys(sections).length) throw new Error('No local personal settings found');
const owner=createHash('sha256').update(JSON.stringify(['ns_local','env_local','user_local'])).digest('hex');
const target=join(environment,'apps','personal-ui',`${owner}.json`);
for (const directory of [join(environment,'apps'),dirname(target)]) {
  const entry = lstatSync(directory, { throwIfNoEntry: false });
  if (entry && !entry.isDirectory()) throw new Error('Unsafe destination');
}
const bytes=JSON.stringify(Object.fromEntries(Object.entries(sections).map(([section,value])=>[section,{revision:1,value}])));
function matchesTarget() {
  let handle;
  try { handle = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  try {
    const entry = fstatSync(handle);
    if (!entry.isFile() || entry.size !== Buffer.byteLength(bytes) || readFileSync(handle, 'utf8') !== bytes) throw new Error('Existing personal settings differ; not overwritten');
    return true;
  } finally { closeSync(handle); }
}
const existing = matchesTarget();
if (values.apply && !existing) {
  mkdirSync(dirname(target),{recursive:true,mode:0o700});
  const temporary=join(dirname(target),`.import-${randomUUID()}`);
  writeFileSync(temporary,bytes,{flag:'wx',mode:0o600,flush:true});
  try { linkSync(temporary,target); } finally { unlinkSync(temporary); }
  if (!matchesTarget()) throw new Error('Migration verification failed');
}
console.log(JSON.stringify({status:existing?'already-migrated':values.apply?'migrated':'preview',shell:sections.shell?.library.length,terminal:sections.terminal?.library.length,activityPins:sections.activity?.pins.length,workbenchPins:sections.workbench?.pins.length}));
