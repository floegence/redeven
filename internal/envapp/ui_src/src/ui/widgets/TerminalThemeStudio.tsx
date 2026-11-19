import { For, Show, createEffect, createMemo, createSignal, lazy, onCleanup } from 'solid-js';
import { Button, Dialog, Input } from '@floegence/floe-webapp-core/ui';
import { Check, Download, Pencil, Plus, Terminal, Upload } from '@floegence/floe-webapp-core/icons';
import type { TerminalThemeColors } from '@floegence/floeterm-terminal-web/semantic';
import { FlowerIcon } from '../../../../../flower_ui/src/icons/FlowerIcon';
import { themeStudioLabel } from '../../../../../settings_ui/src/themeStudioLocale';
import { ThemeRemovalAction } from '../../../../../settings_ui/src/ThemeRemovalAction';
import { terminalPaletteLabel } from '../../../../../settings_ui/src/terminalPaletteLocale';
import { terminalThemeIntent } from '../flower/terminalThemeIntent';
import { themeFilename } from '../flower/themeExchangeIntent';
import { readTerminalTheme, terminalThemeLimit, terminalThemeRoles, terminalThemeSuffix, type TerminalThemeDocument } from '../services/terminalThemeDocument';
import { installTerminalTheme, removeTerminalTheme, useTerminalPreferences } from '../services/terminalPreferences';
import { useI18n } from '../i18n';
import './terminal-theme-studio.css';

const ThemeDesignDialog = lazy(() => import('../pages/settings/ThemeDesignDialog'));
const surfaceRoles = new Set(['background','foreground','cursor','cursorAccent','selectionBackground','selectionForeground']);
const groups = [ ['surface', terminalThemeRoles.filter(role => surfaceRoles.has(role))],
  ['ansi', terminalThemeRoles.filter(role => !surfaceRoles.has(role) && !role.startsWith('bright'))], ['bright', terminalThemeRoles.filter(role => role.startsWith('bright'))] ] as const;
type Role = keyof TerminalThemeColors;

export default function TerminalThemeStudio(props: {active:boolean; current:TerminalThemeDocument; currentID?:string; openThread?: (thread:string) => void}) {
  const preferences = useTerminalPreferences();
  const i18n = useI18n(), label = (key: Parameters<typeof themeStudioLabel>[1]) => themeStudioLabel(i18n.locale(), key);
  const text = (key: string) => terminalPaletteLabel(i18n.locale(), key);
  const [draft, setDraft] = createSignal<TerminalThemeDocument>(), [editing, setEditing] = createSignal<string>(), [role, setRole] = createSignal<Role>('foreground');
  const [hexInput, setHexInput] = createSignal(''), [error, setError] = createSignal(''), [intent, setIntent] = createSignal<ReturnType<typeof terminalThemeIntent>>();
  const presentation = createMemo(() => props.active ? {} : null);
  let input: HTMLInputElement | undefined, live = true;
  onCleanup(() => { live = false; });
  const close = () => { setIntent(undefined); setDraft(undefined); setError(''); };
  createEffect(() => { if (!presentation()) close(); });
  const open = (doc: TerminalThemeDocument, id?:string) => {
    if (!props.active) return;
    setError(''); setEditing(id); setRole('foreground'); setHexInput(doc.colors.foreground); setDraft(structuredClone(doc));
  };
  const validHex = (value:string) => /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value);
  const valid = () => !!draft()?.name.trim() && validHex(hexInput());
  const chooseRole = (next:Role) => { setRole(next); setHexInput(draft()!.colors[next]); };
  const paint = (value:string) => {
    setHexInput(value);
    if (validHex(value)) setDraft(doc => doc && ({...doc, colors:{...doc.colors, [role()]:value}}));
  };
  const generate = (doc:TerminalThemeDocument) => {
    if (!props.active) return;
    try { setIntent(terminalThemeIntent(doc, label('terminalPrompt'), label('guide'))); }
    catch { setError(label('invalid')); }
  };
  const flower = (from:() => TerminalThemeDocument, disabled = false) => <Show when={props.openThread}><Button icon={FlowerIcon} variant="secondary" size="sm" class="redeven-theme-design-action" disabled={disabled || !props.active} aria-haspopup="dialog" onClick={() => generate(from())}>{label('generate')}</Button></Show>;
  const exportFile = () => {
    if (!props.active) return;
    try {
      const doc = readTerminalTheme(props.current), url = URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)+'\n'], {type:'application/json'}));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = themeFilename(doc.name,terminalThemeSuffix); anchor.click(); setTimeout(() => URL.revokeObjectURL(url),1000); setError('');
    } catch { setError(label('invalid')); }
  };
  const importFile = async (file?:File) => {
    const admitted = presentation(); if (!admitted || !file) return;
    try {
      if (file.size > terminalThemeLimit) throw new Error('size');
      const doc = readTerminalTheme(await file.text());
      if (live && presentation() === admitted) open(doc);
    } catch { if (live && presentation() === admitted) setError(label('invalid')); }
  };
  const save = () => {
    if (!props.active || !valid()) return;
    try { installTerminalTheme(draft(), editing()); close(); }
    catch { setError(label('failed')); }
  };
  return <>
    <div class="terminal-palette-tools"><div>
      <Button size="sm" variant="outline" icon={Plus} onClick={() => open({...props.current, name:label('create')})}>{label('create')}</Button>
      <Show when={props.currentID}><Button size="sm" variant="ghost" icon={Pencil} aria-label={label('edit')} title={label('edit')} onClick={() => open(props.current,props.currentID)} /></Show>
      <Button size="sm" variant="ghost" icon={Upload} aria-label={label('import')} title={label('import')} onClick={() => input?.click()} />
      <Button size="sm" variant="ghost" icon={Download} aria-label={label('export')} title={label('export')} onClick={exportFile} />
      <ThemeRemovalAction active={props.active} locale={i18n.locale()} currentID={props.currentID} entries={preferences.customThemes()}
        fallbackName={entry => entry.id === preferences.userTheme() ? i18n.t('terminal.settings.dark') : undefined} remove={removeTerminalTheme} />
      <input hidden type="file" ref={input} accept={`${terminalThemeSuffix},application/json`} onChange={event => { const field=event.currentTarget; void importFile(field.files?.[0]); field.value=''; }} />
    </div>{flower(() => props.current)}</div>
    <Show when={!draft() && error()}><p role="alert">{error()}</p></Show>
    <Show when={draft()}>{doc => <Dialog open class="terminal-palette-dialog" title={label(editing() ? 'edit' : 'create')} closeLabel={label('cancel')} onOpenChange={value => { if (!value) close(); }} footer={<><Button variant="ghost" onClick={close}>{label('cancel')}</Button><Button icon={Check} disabled={!valid()} onClick={save}>{label('save')}</Button></>}>
      <div class="terminal-palette-layout"><section class="terminal-palette-preview"><header><strong>{label('preview')}</strong>{flower(doc, !valid())}</header>
        <div class="terminal-palette-screen" style={{background:doc().colors.background,color:doc().colors.foreground}}>
          <header><Terminal /><b>zsh</b><span>{doc().name}</span></header>
          <pre><b style={{color:doc().colors.green}}>~/redeven</b> <span style={{color:doc().colors.blue}}>❯</span> git status -sb{'\n'}<span style={{color:doc().colors.cyan}}>## main</span>{'\n'}<span style={{color:doc().colors.yellow}}> M</span> theme.json{'\n'}<span style={{background:doc().colors.selectionBackground,color:doc().colors.selectionForeground}}> A palette.json </span>{'\n\n'}❯ <span style={{background:doc().colors.cursor,color:doc().colors.cursorAccent}}>▸</span></pre>
          <div class="terminal-palette-strips" aria-hidden="true"><For each={groups.slice(1)}>{group => <div><For each={group[1]}>{key => <i style={{background:doc().colors[key]}} />}</For></div>}</For></div>
        </div></section>
        <section class="terminal-palette-fields"><label>{label('name')}<Input aria-label={label('name')} maxlength={80} value={doc().name} onInput={event => setDraft({...doc(),name:event.currentTarget.value})} /></label>
          <div class="terminal-palette-modes" role="group" aria-label={i18n.t('shell.themePicker.modeLabel')}><For each={['light','dark'] as const}>{mode => <Button size="sm" variant={doc().mode === mode ? 'secondary' : 'ghost'} aria-pressed={doc().mode === mode} onClick={() => setDraft({...doc(),mode})}>{label(mode)}</Button>}</For></div>
          <For each={groups}>{group => <fieldset><legend>{text(group[0])}</legend><div class="terminal-palette-swatches" data-surface={group[0] === 'surface'}><For each={group[1]}>{key => <button type="button" aria-pressed={role() === key} aria-label={text(key)} title={`${text(key)} · ${doc().colors[key]}`} onClick={() => chooseRole(key)}><i style={{background:doc().colors[key]}} />{group[0] === 'surface' && <span>{text(key)}</span>}</button>}</For></div></fieldset>}</For>
          <div class="terminal-palette-value"><strong>{surfaceRoles.has(role()) ? text(role()) : `${text(role().startsWith('bright') ? 'bright' : 'ansi')} · ${text(role())}`}</strong><span><input aria-label={text(role())} type="color" value={doc().colors[role()].slice(0,7)} onInput={event => paint(event.currentTarget.value + doc().colors[role()].slice(7))} /><Input aria-label="HEX" value={hexInput()} maxlength={9} aria-invalid={!validHex(hexInput())} onInput={event => paint(event.currentTarget.value)} /></span></div>
          <Show when={error()}><p role="alert">{error()}</p></Show>
        </section></div>
    </Dialog>}</Show>
    <Show when={intent()} keyed>{request => <ThemeDesignDialog intent={request} close={() => setIntent(undefined)} openThread={thread => { close(); props.openThread?.(thread); }} />}</Show>
  </>;
}
