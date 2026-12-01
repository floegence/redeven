type Placement = 'activity' | 'workbench';
type Bar = { hidden: string[]; order: string[] };

export function personalNavigationFixture() {
  const sections: Partial<Record<Placement, { revision: number; value: Bar }>> = {};
  let shortcuts = { revision: 0, value: { activity: [] as string[], workbench: [] as string[] } };
  const seed = (placement: Placement, pins: string[], hidden = placement === 'activity' ? ['codespaces', 'tessiven', 'containers'] : []) => {
    sections[placement] = { revision: 1, value: { hidden, order: [] } };
    shortcuts.value[placement] = pins;
  };
  return {
    seed,
    pins: (placement: Placement) => shortcuts.value[placement],
    reset() { delete sections.activity; delete sections.workbench; shortcuts = {revision: 0, value: {activity: [], workbench: []}}; },
    async request(_url: RequestInfo | URL, init?: RequestInit) {
      if (init?.method === 'PUT') {
        const change = JSON.parse(String(init.body)) as {section: Placement; revision: number; value: Bar} | {section: 'plugin_pins'; revision: number; value: typeof shortcuts.value};
        if (change.section === 'plugin_pins') {
          if (change.revision !== shortcuts.revision) return new Response(null, { status: 409 });
          shortcuts = { revision: change.revision + 1, value: change.value };
        } else {
          if (change.revision !== (sections[change.section]?.revision ?? 0)) return new Response(null, { status: 409 });
          sections[change.section] = { revision: change.revision + 1, value: change.value };
        }
      }
      return Response.json({ ok: true, data: {...sections, plugin_pins: shortcuts} });
    },
  };
}
