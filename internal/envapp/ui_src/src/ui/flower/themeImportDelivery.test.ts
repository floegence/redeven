import { expect, it, vi } from 'vitest';
import { expectThemeImport, receiveThemeImport } from './themeImportDelivery';
import { themeImportFilename } from './themeImportRequest';
import type { FlowerTaskFiles } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';

it.each(['appearance','terminal'] as const)('admits only the requested %s document and never replays installation', async kind => {
  const scope = `client-${kind}`, thread = 'design-thread', id = '5f82de2d-6f20-49f6-816c-0e1931dcfc00';
  const name = `scratch/${themeImportFilename(id,kind)}`, path = `/tasks/${thread}/${name}`;
  const files: FlowerTaskFiles = { files:[], working_path:`/tasks/${thread}`,working_bytes:2,working_files:1,working_truncated:false,can_clean:false,state_in_workspace:false };
  const read = vi.fn(async () => new Blob(['{}']));
  const list = vi.fn(async (): Promise<FlowerTaskFiles> => files);
  const install = vi.fn(async () => {}), controller = new AbortController();
  const receive = (client = scope, target = thread, turn = 'turn-2', active = true) => receiveThemeImport(client,target,turn,{loadTaskFiles:list,loadTaskFile:read},controller.signal,() => active);
  expectThemeImport(scope,thread,id,kind,install);
  await receive('other'); await receive(scope,'other'); await receive(scope,thread,'turn',false);
  expect(list).not.toHaveBeenCalled();
  await receive(scope,thread,'turn-1');
  expect(read).not.toHaveBeenCalled();
  list.mockResolvedValue({...files, working:[{path,name,size:2}]});
  await Promise.all([receive(),receive()]); await receive(scope,thread,'turn-3');
  expect(read).toHaveBeenCalledExactlyOnceWith(thread,path,true,controller.signal);
  expect(install).toHaveBeenCalledExactlyOnceWith(kind,'{}');
});

it('does not install a file whose read outlives the authorized environment', async () => {
  const id = '699dc6ab-e4c7-421c-982a-733c0fc77beb', name = `scratch/${themeImportFilename(id,'terminal')}`;
  const install = vi.fn(async () => {}), owner = new AbortController();
  expectThemeImport('cancel','thread',id,'terminal',install);
  await receiveThemeImport('cancel','thread','turn',{loadTaskFiles:async () => ({files:[],working_path:'/root',working_bytes:2,working_files:1,working_truncated:false,can_clean:false,state_in_workspace:false,working:[{name,path:`/root/${name}`,size:2}]}),
    loadTaskFile:async () => {owner.abort(); return new Blob(['{}']);}},owner.signal,() => true);
  expect(install).not.toHaveBeenCalled();
});
