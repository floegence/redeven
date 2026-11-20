import { For, Match, Show, Switch, createSignal, type JSX } from 'solid-js';
import { Activity, Bot, Check, ChevronRight, Code, FileCode, FileText, GitBranch, Grid, Moon, Sun, Terminal } from '@floegence/floe-webapp-core/icons';
import { FlowerIcon } from '../../flower_ui/src/icons/FlowerIcon';
import type { FloeThemePreset } from '@floegence/floe-webapp-core/themes';
import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';
import { filePreviewLabels, themeStudioLabel } from './themeStudioLocale';
import './theme-preview.css';

const views = [
  { id: 'workbench', icon: Grid }, { id: 'flower', icon: FlowerIcon },
  { id: 'reading', icon: FileText },
  { id: 'editor', icon: Code }, { id: 'terminal', icon: Terminal },
] as const;
const activity = [[25, 38, 31, 46], [40, 57, 49, 67], [53, 70, 59, 75], [67, 83, 76, 92], [73, 86, 78, 98]];
type View = typeof views[number]['id'];
type Inspect = (group: 'colors' | 'parts' | 'editor' | 'terminal', role: string) => void;

export function ThemePreview(props: { preset: FloeThemePreset; locale: RedevenLocale; inspect: Inspect; readingSample: JSX.Element; action?: JSX.Element }) {
  const [view, setView] = createSignal<View>('workbench');
  const label = (key: Parameters<typeof themeStudioLabel>[1]) => themeStudioLabel(props.locale, key);
  const reading = () => filePreviewLabels[props.locale];
  const viewName = (id: View) => id === 'reading' ? reading()[0] : id === 'flower' ? 'Flower' : label(id);
  const editor = () => props.preset.monaco?.[props.preset.mode === 'dark' ? 'dark' : 'light'];
  const syntax = (token: string): JSX.CSSProperties => {
    const rule = editor()?.rules.find(item => item.token === token);
    const styles = rule?.fontStyle?.split(' ') ?? [];
    return { color: rule?.foreground, 'font-style': styles.includes('italic') ? 'italic' : undefined,
      'font-weight': styles.includes('bold') ? 700 : undefined,
      'text-decoration': styles.filter(style => style === 'underline' || style === 'strikethrough').map(style => style === 'strikethrough' ? 'line-through' : style).join(' ') };
  };
  const primary = () => props.preset.preview?.primary;
  return <section class="redeven-theme-preview" aria-label={label('preview')}>
    <div class="redeven-theme-preview__caption"><strong>{label('preview')}</strong>{props.action}</div>
    <div class="redeven-theme-preview__stage" data-reading-mode={props.preset.mode} style={props.preset.semanticTokens as JSX.CSSProperties}>
      <div class="redeven-theme-preview__chrome"><Bot /><b>Redeven</b><ChevronRight /><span>{viewName(view())}</span><span class="redeven-theme-preview__mode"><Show when={props.preset.mode === 'dark'} fallback={<Sun />}><Moon /></Show>{label(props.preset.mode === 'dark' ? 'dark' : 'light')}</span></div>
      <div class="redeven-theme-preview__workspace">
        <div class="redeven-theme-preview__rail" role="group" aria-label={label('preview')}>
          <For each={views}>{item => <button type="button" aria-label={viewName(item.id)} title={viewName(item.id)} aria-pressed={view() === item.id} onClick={() => setView(item.id)}><Show when={item.id === 'flower'} fallback={<item.icon />}><FlowerIcon variant="navigation" active={view() === item.id} /></Show></button>}</For>
        </div>
        <div class="redeven-theme-preview__scene" data-view={view()}>
          <Switch>
            <Match when={view() === 'reading'}><div class="redeven-theme-preview__reading">
              {props.readingSample}
              <div class="redeven-theme-preview__reading-fields">
                <button type="button" onClick={() => props.inspect('parts', 'file-preview-background')}><i />{reading()[1]}</button>
                <button type="button" onClick={() => props.inspect('parts', 'file-preview-foreground')}><i />{reading()[2]}</button>
              </div>
            </div></Match>
            <Match when={view() === 'workbench'}><div class="redeven-theme-preview__board">
              <h3 title={props.preset.displayName}>{props.preset.displayName}</h3>
              <div class="redeven-theme-preview__metric"><span><Activity />Activity</span><code>{new Intl.NumberFormat(props.locale, {style: 'unit', unit: 'hour', unitDisplay: 'narrow'}).format(24)}</code></div>
              <div class="redeven-theme-preview__chart"><For each={activity}>{(heights, index) => {
                const role = `--chart-${index() + 1}`;
                return <button type="button" aria-label={role} title={role} style={{color: `var(${role})`}} onClick={() => props.inspect('colors', role)}><For each={heights}>{height => <i style={{height: `${height}%`}} />}</For></button>;
              }}</For></div>
              <div class="redeven-theme-preview__ticks" aria-hidden="true"><span>00:00</span><span>12:00</span><span>24:00</span></div>
            </div></Match>
            <Match when={view() === 'flower'}><div class="redeven-theme-preview__flower">
              <div class="redeven-theme-preview__sender"><FlowerIcon variant="navigation" /><b>Flower</b></div>
              <h3 title={props.preset.displayName}>{props.preset.displayName}</h3>
              <p>{label('attached')}</p>
              <div class="redeven-theme-preview__files">
              <button class="redeven-theme-preview__attachment" type="button" title="flower-link" onClick={() => props.inspect('parts', 'flower-link')}><FileText /><span style={{'text-decoration-thickness': props.preset.features?.includes('strong-reader-links') ? '2px' : undefined}}>README.md</span></button>
              <button type="button" class="redeven-theme-preview__inline" title="flower-inline-code-ink" style={{'border-color': props.preset.features?.includes('outlined-inline-code') ? 'currentColor' : 'transparent'}} onClick={() => props.inspect('parts', 'flower-inline-code-ink')}>theme.json</button>
              </div>
            </div></Match>
            <Match when={view() === 'editor'}><button type="button" class="redeven-theme-preview__source" title="editor.foreground" style={{background: editor()?.colors['editor.background'], color: editor()?.colors['editor.foreground']}} onClick={() => props.inspect('editor', 'editor.foreground')}>
              <span class="redeven-theme-preview__filename"><FileCode />theme.ts</span>
              <code><i>1</i><span><em style={syntax('keyword')}>export const</em> theme = {'{'}</span><i>2</i><span>  name: <em style={syntax('string')}>{JSON.stringify(props.preset.displayName)}</em>,</span><i>3</i><span>  mode: <em style={syntax('string')}>{JSON.stringify(props.preset.mode)}</em>,</span><i>4</i><span>{'};'}</span></code>
            </button></Match>
            <Match when={view() === 'terminal'}><button type="button" class="redeven-theme-preview__shell" title="cursor" onClick={() => props.inspect('terminal', 'cursor')}>
              <span class="redeven-theme-preview__filename"><Terminal />zsh</span><code>$ git status --short --branch<br/><em>## main</em><br/><span> M</span> theme.json<br/>$ <i /></code>
            </button></Match>
          </Switch>
        </div>
      </div>
      <div class="redeven-theme-preview__status"><span><GitBranch />main <Check /></span><button type="button" aria-label={`${label('primary')} ${primary()}`} title={label('primary')} onClick={() => props.inspect('colors', '--primary')}><i />{primary()}</button></div>
    </div>
  </section>;
}
