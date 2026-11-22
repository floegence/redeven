// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { bindPersonalUI, personalValue, selectClientPreset } from './personalUI';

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
