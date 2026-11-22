import { bindPersonalUI, personalUIAvailable, personalValue } from '../ui/services/personalUI';
import { vi } from 'vitest';

export async function personalUIFixture(scope:string) {
  const state:Record<string,{revision:number; value:unknown}> = {};
  let failure = false;
  const connect = async () => {
    const dispose = bindPersonalUI(scope, error => { throw error; }, async (_url, init) => {
      if (init?.method === 'PUT') {
        if (failure) return new Response(null,{status:503});
        const {section,revision,value,selection} = JSON.parse(String(init.body));
        if (revision !== (state[section]?.revision ?? 0)) return new Response(null,{status:409});
        state[section] = {revision:revision+1,value:selection ? {...personalValue('shell'),[selection.field]:selection.name} : value};
      }
      return Response.json({ok:true,data:state});
    });
    await vi.waitFor(() => { if (!personalUIAvailable()) throw new Error('Loading'); });
    return dispose;
  };
  const dispose = await connect();
  return {dispose,connect,failWrites:(next:boolean)=>{ failure=next; }};
}
