import { viewSessionIds, type TerminalViewLayout } from '../services/terminalViewLayout';

export type TerminalWidgetLocation = Readonly<{ id: string; title: string; sessionIds: readonly string[] }>;
export type TerminalNavigationTarget = Readonly<{ widgetId: string | null; viewId?: string; sessionId?: string; highlight?: boolean }>;
export type TerminalMove = Readonly<{ sessionId: string; source: string; destination: string; targetView?: string; targetSlot?: string; targetLayout?: TerminalViewLayout }>;

export function uniqueTerminalMembers(widgets: readonly TerminalWidgetLocation[], widgetId: string): string[] {
  const elsewhere = new Set(widgets.filter(widget => widget.id !== widgetId).flatMap(widget => widget.sessionIds));
  return widgets.find(widget => widget.id === widgetId)?.sessionIds.filter(id => !elsewhere.has(id)) ?? [];
}

export function terminalViewDestination(view: { home?: string; layout: TerminalViewLayout }, widgets: readonly Pick<TerminalWidgetLocation, 'id' | 'sessionIds'>[]): string | null {
  if (view.home === 'activity') return null;
  const members = viewSessionIds(view.layout);
  if (view.home) {
    const home = widgets.find(widget => view.home === `widget:${widget.id}`);
    const foreign = widgets.some(widget => widget !== home && widget.sessionIds.some(id => members.includes(id)));
    return home && !foreign ? home.id : null;
  }
  if (!members.length) return null;
  const candidates = widgets.filter(widget => members.some(id => widget.sessionIds.includes(id)));
  if (candidates.length !== 1) return null;
  const [home] = candidates;
  return members.every(id => home.sessionIds.includes(id)) ? home.id : null;
}
