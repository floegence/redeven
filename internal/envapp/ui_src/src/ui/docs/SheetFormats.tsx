import { For, type JSX } from 'solid-js';
import {
  Underline,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Grid2X2,
  RemoveFormatting,
  Check,
  X,
} from 'lucide-solid';
import type { Label } from './workspace';

// Bits 0..4 are the original emphasis, tint and number settings. Underline,
// strike and borders occupy 5..7, alignment 8..9 and two palette slots 10..15.
export const colorNames = [
  'sheetAuto',
  'sheetIndigo',
  'sheetBlue',
  'sheetTeal',
  'sheetGreen',
  'sheetAmber',
  'sheetRose',
  'sheetPurple',
] as const;
export const colors = ['transparent', '#5364d8', '#087eab', '#008578', '#509036', '#c67a11', '#d54459', '#9441ca'];
const paint = (index: number, amount: number, base: string) =>
  'color-mix(in srgb, ' + colors[index] + ' ' + amount + '%, var(--' + base + '))';
export function cellStyle(flags: number): JSX.CSSProperties {
  const align = (flags >> 8) & 3,
    ink = (flags >> 10) & 7,
    fill = flags >> 13;
  return {
    'justify-content': [undefined, 'safe flex-start', 'safe center', 'safe flex-end'][align],
    'text-decoration':
      flags & 96 ? [flags & 32 ? 'underline' : '', flags & 64 ? 'line-through' : ''].join(' ').trim() : undefined,
    color: ink ? paint(ink, 62, 'foreground') : undefined,
    'background-color': fill ? paint(fill, 19, 'background') : undefined,
    'box-shadow': flags & 128 ? 'inset 0 0 0 1px color-mix(in srgb,var(--foreground) 45%,transparent)' : undefined,
  };
}
export function SheetFormats(props: {
  t: (key: Label) => string;
  flag: number;
  apply: (bit: number, mask?: number) => void;
}) {
  const { t } = props;
  const button = (label: Label, icon: JSX.Element, bit: number, mask = bit) => (
    <button
      class="docs-icon"
      type="button"
      aria-label={t(label)}
      title={t(label)}
      aria-pressed={(props.flag & mask) === bit}
      onClick={() => props.apply(bit, mask)}
    >
      {icon}
    </button>
  );
  return (
    <div class="sheets-formats">
      <div>
        {button('sheetUnderline', <Underline />, 32)}
        {button('sheetStrike', <Strikethrough />, 64)}
        {button('sheetBorders', <Grid2X2 />, 128)}
        <i />
        {button('sheetLeft', <AlignLeft />, 256, 768)}
        {button('sheetCenter', <AlignCenter />, 512, 768)}
        {button('sheetRight', <AlignRight />, 768, 768)}
      </div>
      <For each={['sheetTextColor', 'sheetBackground'] as const}>
        {(name, j) => {
          const shift = j() ? 13 : 10,
            mask = j() ? (7 << 13) | 4 : 7 << 10;
          return (
            <>
              <strong>{t(name)}</strong>
              <div>
                <For each={colors}>
                  {(value, i) => {
                    const selected = () => (props.flag & mask) === i() << shift;
                    return (
                      <button
                        type="button"
                        title={t(name) + ' · ' + t(colorNames[i()])}
                        aria-label={t(name) + ' · ' + t(colorNames[i()])}
                        aria-pressed={selected()}
                        onClick={() => props.apply(i() << shift, mask)}
                        style={{ background: i() ? value : undefined }}
                      >
                        {i() ? selected() ? <Check size={15} /> : null : <X size={14} />}
                      </button>
                    );
                  }}
                </For>
              </div>
            </>
          );
        }}
      </For>
      <button type="button" onClick={() => props.apply(0, 65535)}>
        <RemoveFormatting size={15} />
        {t('sheetClearStyle')}
      </button>
    </div>
  );
}
