type Placement = 'activity' | 'workbench';
type Bar = { hidden: string[]; order: string[]; pins: string[] };

export function personalNavigationFixture() {
  const sections: Partial<Record<Placement, { revision: number; value: Bar }>> = {};
  const seed = (placement: Placement, pins: string[], hidden = placement === 'activity' ? ['codespaces', 'tessiven', 'containers'] : []) => {
    sections[placement] = { revision: 1, value: { hidden, order: [], pins } };
  };
  return {
    seed,
    pins: (placement: Placement) => sections[placement]?.value.pins ?? [],
    reset() { delete sections.activity; delete sections.workbench; },
    async request(_url: RequestInfo | URL, init?: RequestInit) {
      if (init?.method === 'PUT') {
        const { section, revision, value } = JSON.parse(String(init.body)) as { section: Placement; revision: number; value: Bar };
        if (revision !== (sections[section]?.revision ?? 0)) return new Response(null, { status: 409 });
        sections[section] = { revision: revision + 1, value };
      }
      return Response.json({ ok: true, data: sections });
    },
  };
}
