import '../../index.css';
import './project-workspace.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { bindSessionHTTP } from '../services/sessionHTTP';
import { LocalSourcePicker, ProjectSourceDialog } from './ProjectSources';
import { downloadMaterial } from './projectMaterialTransfer';
import type { JSX } from 'solid-js';

const deep = '/Volumes/Workspace/projects/redeven/fixtures/test-environment/very-long-run-folder/home/workspace';
vi.mock('../services/filesystemPicker', () => ({useEnvFilesystemPicker: () => ({
  scopeKey:'trial', copy:{root:'根目录', newFolder:'新建文件夹'},
  loadPathContext: async () => ({homePathAbs:deep,defaultRootId:'home',roots:[{id:'home',label:'主目录',pathAbs:deep},{id:'root',label:'根目录',pathAbs:'/'}]}),
  loadDirectory: async () => [], onCreateFolder: async () => {},
})}));

function mount(element: () => JSX.Element) {
  localStorage.setItem('redeven_ui_language_preference','zh-CN');
  const host = document.createElement('div');
  document.body.append(host);
  const dispose = render(() => <FloeProvider><I18nProvider>{element()}</I18nProvider></FloeProvider>,host);
  onTestFinished(() => { dispose(); host.remove(); localStorage.clear(); });
}

it.each([320,390])('collapses intermediate directories and confirms the selected ancestor at %ipx',async width => {
  await page.viewport(width,750);
  const select = vi.fn();
  mount(() => <LocalSourcePicker directory path="" choose={select} />);
  await page.getByRole('button').click();
  const picker = page.getByRole('dialog');
  await expect.element(picker.getByRole('textbox')).toHaveValue(deep);
  const nav = picker.element().querySelector('nav')!;
  await expect.poll(() => nav.clientHeight).toBeLessThan(40);
  await expect.element(picker.getByRole('button',{name:'新建文件夹'})).toBeVisible();
  expect(picker.element().querySelector<HTMLElement>('[data-floe-dialog-footer] span[title]')?.offsetWidth ?? 0).toBe(0);
  const menu = picker.getByRole('button',{name:'显示隐藏路径段',exact:true});
  await menu.click();
  await expect.element(page.getByRole('menuitem',{name:'projects',exact:true})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(picker).toBeVisible();
  await menu.click();
  await page.getByRole('menuitem',{name:'projects',exact:true}).click();
  await expect.element(picker.getByRole('textbox')).toHaveValue('/Volumes/Workspace/projects');
  await picker.getByRole('button',{name:'确认'}).click();
  expect(select).toHaveBeenCalledWith('/Volumes/Workspace/projects');
});

async function mountUpload() {
  const close = vi.fn();
  const refresh = vi.fn();
  mount(() => <ProjectSourceDialog project="studio" revision={1} canExecute target={{kind:'upload'}} busy={false} close={close} refresh={refresh} openTerminal={vi.fn()} registered={()=>false} save={vi.fn()} />);
  await expect.element(page.getByRole('dialog')).toBeVisible();
  return {close,refresh};
}

function dropFiles(...files: File[]) {
  const dataTransfer = new DataTransfer();
  for (const file of files) dataTransfer.items.add(file);
  page.getByRole('dialog').element().querySelector('.pr-upload')!.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer}));
}

function transport(fetch: Parameters<typeof bindSessionHTTP>[0]['fetch']) {
  onTestFinished(bindSessionHTTP({fetch, events:vi.fn()}));
}

it('allows replacement without losing a custom title and removes the selection', async () => {
  await mountUpload();
  const dialog = page.getByRole('dialog');
  const file = new File(['brief'],`${'文'.repeat(180)}.pdf`);
  dropFiles(file, file);
  await expect.element(dialog.getByRole('alert')).toBeVisible();
  dropFiles(file);
  const title = dialog.getByRole('textbox');
  await expect.element(title).toHaveValue(`${'文'.repeat(135)}…${'文'.repeat(20)}.pdf`);
  await title.fill('Requirements');
  dropFiles(new File(['other'],'release.md'));
  await expect.element(title).toHaveValue('Requirements');
  await expect.element(dialog.getByTitle('release.md')).toHaveTextContent('release.md');
  await dialog.getByRole('button',{name:'移除文件'}).click();
  await expect.element(dialog.getByRole('button',{name:'选择文件'})).toBeVisible();
  await expect.element(dialog.getByRole('button',{name:'上传',exact:true})).toBeDisabled();
});

it('cancels an in-flight transfer and discards only that staging file', async () => {
  const calls: string[] = [];
  transport(async (url, init) => {
    calls.push(`${init?.method} ${url}`);
    if (init?.method === 'DELETE') return Response.json({ok:true});
    if (calls.length === 1) return Response.json({data:{offset:2097152}});
    return new Promise<Response>((_,reject) => init?.signal?.addEventListener('abort',()=>reject(new DOMException('Canceled','AbortError'))));
  });
  const {close,refresh} = await mountUpload();
  dropFiles(new File([new Uint8Array(4194304)],'video.mov'));
  await page.getByRole('button',{name:'上传',exact:true}).click();
  await expect.poll(()=>calls.length).toBe(2);
  await expect.element(page.getByRole('progressbar')).toHaveAttribute('value','50');
  await page.getByRole('button',{name:'取消'}).click();
  await expect.poll(()=>close.mock.calls.length).toBe(1);
  const base = calls[0].slice(4,-2);
  expect(calls).toEqual([`PUT ${base}/0`,`PUT ${base}/2097152`,`DELETE ${base}`]);
  expect(refresh).not.toHaveBeenCalled();
});

it('retries only the original manifest after an uncertain commit', async () => {
  const requests: {url:string; method?:string; body?:BodyInit|null}[] = [];
  transport(async (url, init) => {
    requests.push({url:String(url),method:init?.method,body:init?.body});
    if (requests.length === 2) throw new Error('Lost reply');
    return Response.json({data:{offset:3}});
  });
  const {close} = await mountUpload();
  dropFiles(new File(['abc'],'brief.md'));
  await page.getByRole('button',{name:'上传',exact:true}).click();
  await expect.element(page.getByRole('alert')).toHaveTextContent('尚未确认');
  await expect.element(page.getByRole('textbox')).toHaveAttribute('readonly');
  await page.getByRole('button',{name:'重试'}).click();
  await expect.poll(()=>close.mock.calls.length).toBe(1);
  expect(requests.map(request=>request.method)).toEqual(['PUT','POST','POST']);
  expect(requests[1]).toEqual(requests[2]);
  expect(requests[0].url).toEqual(`${requests[1].url}/0`);
  expect(JSON.parse(String(requests[1].body))).toEqual({name:'brief.md',revision:1,size:3,sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'});
});

it('rejects corrupted ranges before offering a download',async () => {
  const ranges: (string|null)[] = [];
  transport(async (_,init) => {
    ranges.push(new Headers(init?.headers).get('Range'));
    return new Response(new Uint8Array(ranges.length === 1 ? 2097152 : 1),{status:206});
  });
  await expect(downloadMaterial('studio',{id:'test',kind:'upload',name:'video.mov',size:2097153,sha256:'0'.repeat(64)},new AbortController().signal)).rejects.toThrow('checksum');
  expect(ranges).toEqual(['bytes=0-2097151','bytes=2097152-2097152']);
});

it('accepts a large file and fits its editable title on a phone',async () => {
  await page.viewport(320,660);
  await mountUpload();
  const dialog = page.getByRole('dialog');
  await expect.element(dialog).toBeVisible();
  const file = new File([new Uint8Array(9 * 1024 * 1024)],'specification-for-the-next-release-of-the-project.pdf');
  const files = new DataTransfer();
  files.items.add(file);
  const input = dialog.element().querySelector<HTMLInputElement>('input[type=file]')!;
  input.files = files.files;
  input.dispatchEvent(new Event('change',{bubbles:true}));
  await expect.element(dialog.getByRole('button',{name:/上传|保存/})).toBeEnabled();
  expect(dialog.element().textContent).not.toContain('8 MiB');
  expect(dialog.element().querySelector('input[type=file]')?.checkVisibility()).toBe(false);
  await expect.element(dialog.getByRole('textbox')).toHaveValue(file.name);
  expect(dialog.element().scrollWidth).toBeLessThanOrEqual(dialog.element().clientWidth);
});
