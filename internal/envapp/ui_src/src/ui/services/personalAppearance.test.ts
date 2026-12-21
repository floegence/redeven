// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { bindPersonalUI, changePersonalUI, personalValue, selectClientPreset } from './personalUI';

it('normalizes cached, synced and confirmed Activity layouts without changing other pins', async () => {
  localStorage.setItem('redeven.appearance-client','browser');
  const key = 'redeven.personal-ui:old:browser';
  const stale = {order:['files','dashboard','docs'],hidden:['dashboard','terminal'],pins:['instance:dashboard']};
  const clean = {order:['files','docs'],hidden:['terminal'],pins:stale.pins};
  const snapshot = (revision:number) => ({activity:{revision,value:stale}});
  localStorage.setItem(key, JSON.stringify(snapshot(1)));
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const writes:unknown[] = [];
  const dispose = bindPersonalUI('old', vi.fn(), async (_url, init) => {
    if (init?.method === 'PUT') writes.push(JSON.parse(String(init.body)));
    await wait;
    return Response.json({ok:true,data:snapshot(2+writes.length)});
  });
  try {
    await vi.waitFor(() => expect(personalValue('activity').order.length).toBeGreaterThan(0));
    expect(personalValue('activity')).toEqual(clean);
    release();
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(key)!).activity.revision).toBe(2));
    await changePersonalUI('activity', () => stale);
    expect(writes).toEqual([{section:'activity',revision:2,value:clean}]);
    expect(personalValue('activity')).toEqual(clean);
    expect(JSON.parse(localStorage.getItem(key)!).activity.value).toEqual(clean);
  } finally { release(); dispose(); localStorage.clear(); }
});

it.each([true,false])('waits for the first read, then reconciles a lost reply without replay (saved: %s)', async saved => {
  let release!: () => void;
  const firstRead = new Promise<void>(resolve => { release = resolve; });
  let light = 'mist';
  const writes:unknown[] = [];
  const dispose = bindPersonalUI('choice-test',vi.fn(),async (_url, init) => {
    if (init?.method === 'PUT') {
      writes.push(JSON.parse(String(init.body)));
      if (saved) light = 'paper';
      throw new Error('Lost reply');
    }
    await firstRead;
    return Response.json({ok:true,data:{shell:{revision:light === 'mist' ? 3 : 4,value:{source:'system',light,dark:'ink',library:[]}}}});
  });
  try {
    const click = selectClientPreset('light','paper');
    expect(writes).toEqual([]);
    release();
    if (saved) await click;
    else await expect(click).rejects.toThrow('appearance:unconfirmed');
    expect(writes).toEqual([{section:'shell',revision:3,selection:{field:'light',name:'paper'}}]);
    expect(personalValue('shell')).toMatchObject({light,dark:'ink'});
  } finally { dispose(); }
});

it('never routes a Desktop choice through the session when its appearance bridge is missing', async () => {
  const agent = vi.spyOn(navigator,'userAgent','get').mockReturnValue('Electron/45');
  const request = vi.fn(async () => Response.json({ok:true,data:{}}));
  const dispose = bindPersonalUI('missing-bridge',vi.fn(),request);
  try {
    await expect(selectClientPreset('light','paper')).rejects.toThrow('appearance:unavailable');
    expect(request.mock.calls).not.toContainEqual(expect.arrayContaining([expect.objectContaining({method:'PUT'})]));
  } finally { dispose(); agent.mockRestore(); }
});
