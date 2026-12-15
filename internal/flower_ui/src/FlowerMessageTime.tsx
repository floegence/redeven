import { createContext, createMemo, Show, useContext } from 'solid-js';
import { flowerMessageDate, formatMessageTime } from './flowerTimestamp';

export const FlowerToday = createContext(() => new Date());

export function FlowerMessageTime(props: { timestamp: number | string; class?: string }) {
  const today = useContext(FlowerToday);
  const date = createMemo(() => flowerMessageDate(props.timestamp));
  return <Show when={date()}>{value =>
    <time class={props.class} dateTime={typeof props.timestamp === 'string' ? props.timestamp : value().toISOString()}
      title={value().toLocaleString()}>{formatMessageTime(value(), today())}</time>
  }</Show>;
}
