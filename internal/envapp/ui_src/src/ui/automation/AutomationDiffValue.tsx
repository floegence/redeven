import { createMemo } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { AutomationChangeValue } from './AutomationChangeValue';

export function AutomationDiffValue(props: {
  before: string;
  after: string;
  side: 'before' | 'after';
  fullText?: string;
  fullTextLabel: string;
  previewId?: string;
}) {
  const value = () => props[props.side];
  const difference = createMemo(() => {
    const { before, after } = props;
    let start = 0, end = 0;
    while (start < Math.min(before.length, after.length) && before[start] === after[start]) start++;
    while (end < Math.min(before.length, after.length) - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
    return { start, end };
  });
  const bounds = createMemo(() => {
    const v = value(), { start } = difference();
    const context = v.slice(Math.max(0, start - 16), start).split('\n').at(-1) ?? '';
    const from = props.before === props.after ? 0 : start - context.length;
    return { from, to: Math.min(v.length, from + 240) };
  });
  const content = (from: number, to: number) => {
    const v = value(), { start, end } = difference();
    return <>
      {from > 0 ? '…' : ''}
      {v.slice(from, Math.min(start, to))}
      <Dynamic component={props.side === 'before' ? 'del' : 'ins'}>{v.slice(Math.max(from, start), Math.min(v.length - end, to))}</Dynamic>
      {v.slice(Math.max(from, v.length - end), to)}
      {to < v.length ? '…' : ''}
    </>;
  };
  return <AutomationChangeValue
    text={props.fullText ?? value()}
    excerpt={content(bounds().from, bounds().to)}
    fullContent={!props.fullText || props.fullText === value() ? content(0, value().length) : props.fullText}
    abbreviated={bounds().from > 0 || bounds().to < value().length || !!props.fullText && props.fullText !== value()}
    fullTextLabel={props.fullTextLabel}
    previewId={props.previewId}
  />;
}
