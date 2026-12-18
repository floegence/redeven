// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { terminalViewDestination, uniqueTerminalMembers } from './terminalWidgetViews';

const widgets = [
  { id: 'left', title: 'Logs', sessionIds: ['one', 'two'] },
  { id: 'right', title: 'Tests', sessionIds: ['three'] },
];
const pair = { type: 'split', id: 'pair', axis: 'x', ratio: 0.5, first: { type: 'pane', id: 'one' }, second: { type: 'pane', id: 'two' } } as const;

describe('terminal view destinations', () => {
  it('keeps ambiguous legacy sessions out of both editable windows', () => {
    const shared = [widgets[0], { ...widgets[1], sessionIds: ['one', 'three'] }];
    expect(uniqueTerminalMembers(shared, 'left')).toEqual(['two']);
    expect(uniqueTerminalMembers(shared, 'right')).toEqual(['three']);
    expect(terminalViewDestination({ layout: pair }, shared)).toBeNull();
  });
  it('locates legacy layouts only when all occupied members share one widget', () => {
    expect(terminalViewDestination({ layout: pair }, widgets)).toBe('left');
    expect(terminalViewDestination({ layout: { ...pair, second: { type: 'pane', id: 'three' } } }, widgets)).toBeNull();
    expect(terminalViewDestination({ layout: { ...pair, second: { type: 'pane', id: 'missing' } } }, widgets)).toBeNull();
  });
  it('preserves an empty widget view and the Activity home across reload', () => {
    const layout = { type: 'pane', id: 'vacant', empty: true } as const;
    expect(terminalViewDestination({ layout, home: 'widget:left' }, widgets)).toBe('left');
    expect(terminalViewDestination({ layout: pair, home: 'activity' }, widgets)).toBeNull();
    expect(terminalViewDestination({ layout, home: 'widget:removed' }, widgets)).toBeNull();
  });
});
