import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtemp, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createComputerScript, computerScriptMethods } from './redevenComputerScript.mjs';

test('one invocation combines page navigation, loops, conditional reads and a final screenshot', async () => {
  const script = await createComputerScript();
  const operations = [];
  try {
    const result = await script.execute(`
      const values=[];
      for(let page=1;page<=3;page++){
        await browser.navigate('https://fixture.test/page/'+page);
        const value=await ui.getByRole('region',{name:'Result',exact:true}).text();
        if(value.truncated) break;
        values.push(Number(value.text));
      }
      log(values.reduce((sum,value)=>sum+value,0));
      globalThis.image=await ui.screenshot();
    `, async op => { operations.push(op); return op.action==='text'?{text:String(operations.length/2),truncated:false}:op.action==='screenshot'?{frame_geometry:{frame:'f',document_id:'d'}}:{}; });
    assert.deepEqual(operations.map(op=>op.action),['navigate','text','navigate','text','navigate','text','screenshot']);
    assert.equal(result.logs[0][0],6);
    await script.execute('log(typeof image.click);', async()=>assert.fail());
  } finally { script.dispose(); }
});

test('drag forwards exact timing through CSS and image-bound calls', async () => {
  const script = await createComputerScript(); const operations = [];
  try {
    await script.execute('await ui.drag(1,2,30,40,500); const image=await ui.screenshot(); await image.drag(2,3,40,50,5000);', async operation => {
      operations.push(operation); return operation.action === 'screenshot' ? {frame_geometry:{frame:'f',document_id:'d'}} : {};
    });
    assert.deepEqual(operations.filter(o => o.action === 'drag').map(o => o.duration_ms), [500,5000]);
    assert.equal(operations[2].frame, 'f');
    assert.equal(operations[2].document_id, 'd');
  } finally { script.dispose(); }
});

test('optional zero matches and timeout remain branchable data', async () => {
  const script = await createComputerScript(); const operations = [];
  try {
    const result = await script.execute("const optional=ui.getByRole('button',{name:'Optional',exact:true}); if(await optional.count()) await optional.click(); const state=await optional.waitFor({state:'visible',timeout_ms:0}); if(state.state==='timeout') await ui.type('continued');", async operation => {
      operations.push(operation.action); return operation.action === 'query' ? {items:[],total:0} : operation.action === 'wait' ? {state:'timeout'} : {};
    });
    assert.deepEqual(operations, ['query','wait','type']); assert.equal(result.operations, 3);
  } finally { script.dispose(); }
});

test('catching a failed single-node read cannot resume host input', async () => {
  const script = await createComputerScript(); const operations = [];
  try {
    await assert.rejects(script.execute("try { await ui.getByRole('button',{name:'Missing',exact:true}).node(); } catch {} await ui.type('must not run');", async operation => {
      operations.push(operation.action); throw new Error('ELEMENT_NOT_FOUND');
    }));
    assert.deepEqual(operations, ['read']);
  } finally { script.dispose(); }
});

test('download byte reads validate ranges before dispatch', async () => {
  const script=await createComputerScript();
  try {
    const actions=[];
    await script.execute("log(await browser.readDownload('known',{offset:3,limit:10}));",async op=>{actions.push(op);return {base64:'YQ==',truncated:false};});
    assert.deepEqual(actions,[{action:'read_download',id:'known',offset:3,limit:10}]);
    await assert.rejects(script.execute("await browser.readDownload('known',{offset:-1});",async()=>assert.fail('invalid range dispatched')));
  } finally {script.dispose();}
});

test('budget and closed argument diagnostics describe repair', async () => {
  const script = await createComputerScript();
  try {
    const r = await script.execute('log(ui.budget()); await ui.snapshot(); log(ui.budget());', async () => ({observation:{nodes:[]}}));
    assert.equal(r.logs[0][0].remaining_operations, 50);
    assert.equal(r.logs[1][0].remaining_operations, 49);
    assert.ok(r.logs[1][0].remaining_ms <= r.logs[0][0].remaining_ms);
    await assert.rejects(script.execute('await ui.snapshot({limit:1200});', async () => assert.fail('invalid dispatch')), error => {
      assert.equal(error.result.diagnostic.method, 'ui.snapshot');
      assert.equal(error.result.diagnostic.field, 'limit');
      assert.equal(error.result.diagnostic.expected, 'integer_1_1000');
      assert.equal(JSON.stringify(error.result).includes('1200'), false);
      return true;
    });
  } finally { script.dispose(); }
});

test('explicit output streams before failure and is bounded in UTF-8 bytes', async () => {
  const script = await createComputerScript();
  const events = [];
  try {
    await assert.rejects(script.execute("log('safe-prefix'); await ui.click(1,2);", async () => {events.push('input'); throw new Error('unknown');}, 30000, values => events.push(values)));
    assert.deepEqual(events, [['safe-prefix'],'input']);
    await assert.rejects(script.execute("log('中'.repeat(22000));", async () => assert.fail(), 30000, () => assert.fail('oversized log emitted')));
  } finally { script.dispose(); }
});

test('coordinate scrolling and visible text use one operation each', async () => {
  const script = await createComputerScript();
  const operations = [];
  try {
    await script.execute("await ui.scrollAt(10,20,300); log(await ui.ref('known').text());", async op => {operations.push(op); return {text:'ready',truncated:false,scope:'rendered_element'};});
    assert.deepEqual(operations, [{action:'scroll',x:10,y:20,delta_y:300,delta_x:0},{action:'text',selector:{ref:'known'}}]);
  } finally {script.dispose();}
});

test('compact script supplies input and immutable image bindings', async () => {
  const script = await createComputerScript();
  const operations=[];
  try {
    await script.execute("globalThis.image=await ui.screenshot(); await ui.type('hello'); await image.click(4,5);", async op=>{
      operations.push(op);
      return op.action==='screenshot'?{frame_geometry:{frame:'original',document_id:'document-1'}}:{action_executed:true};
    });
    assert.deepEqual(operations.map(x=>x.action),['screenshot','type','pointer_click']);
    assert.deepEqual(operations[2],{action:'pointer_click',x:4,y:5,coordinate_space:'image_pixels',frame:'original',document_id:'document-1'});
    await script.execute("image.frame_geometry.frame='forged'; await image.click(8,9);", async op=>{operations.push(op);return {};});
    assert.equal(operations.at(-1).frame,'original');
  } finally {script.dispose();}
});

test('documentation is discoverable and snapshots have one canonical role', async () => {
  const script=await createComputerScript();
  try {
    const r=await script.execute("await ui.help('core'); const s=await ui.snapshot({emit:false}); log(s.nodes[0]);",async op=>op.action==='help'?{documentation:'core signatures'}:{url:'https://example.test',observation:{document_id:'d',nodes:[{ref:'r',role:'AXTextField',platform_role:'AXTextField',canonical_role:'textbox',name:'Search'}],truncated:false}});
    assert.deepEqual(r.logs,[['core signatures'],[{ref:'r',role:'textbox',name:'Search',platform_role:'AXTextField'}]]);
  }finally{script.dispose();}
});

test('script JSONL entrypoint starts through a symlinked bundle path', { timeout: 10000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'flower-script-entry-'));
  let child;
  let exited;
  try {
    const alias = path.join(directory, 'bundle');
    await symlink(fileURLToPath(new URL('.', import.meta.url)), alias, 'dir');
    child = spawn(process.execPath, [path.join(alias, 'redevenComputerScript.mjs')], { stdio: ['pipe', 'pipe', 'pipe'] });
    exited = new Promise(resolve => child.once('exit', resolve));
    const result = await new Promise((resolve, reject) => {
      let buffer = '';
      child.once('error', reject);
      child.once('exit', code => reject(new Error(`Script exited before its result: ${code}`)));
      child.stdout.on('data', bytes => {
        buffer += bytes;
        while (buffer.includes('\n')) {
          const end = buffer.indexOf('\n');
          const message = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
          if (message.type === 'ready') child.stdin.write(JSON.stringify({ type: 'execute', id: 'entry', code: 'log(typeof browser, typeof ui);' }) + '\n');
          else if (message.type !== 'log') resolve(message);
        }
      });
    });
    assert.equal(result.type, 'result');
    assert.equal(result.id, 'entry');
    assert.deepEqual(result.result.logs, [['undefined', 'object']]);
    child.stdin.end();
    assert.equal(await exited, 0);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    if (exited) await exited;
    await rm(directory, { recursive: true, force: true });
  }
});

test('script combines operations, retains explicit variables and isolates host objects', async () => {
  const script = await createComputerScript();
  const operations = [];
  try {
    const first = await script.execute(`
      globalThis.query = 'hello';
      await ui.getByRole('textbox', {name: 'Search'}).fill(query);
      await ui.getByRole('button', {name: 'Search'}).click();
      log(typeof process, typeof require, typeof fetch, typeof __operation);
    `, async (operation) => { operations.push(operation); return { ok: true }; });
    assert.deepEqual(first.logs, [['undefined', 'undefined', 'undefined', 'undefined']]);
    assert.deepEqual(operations.map((op) => op.action), ['fill', 'click']);
    const second = await script.execute('log(query);', async () => assert.fail('unexpected action'));
    assert.deepEqual(second.logs, [['hello']]);
  } finally { script.dispose(); }
});

test('a caught host rejection cannot authorize a later operation', async () => {
  const script = await createComputerScript();
  let calls = 0;
  try {
    await assert.rejects(script.execute(`
      try { await browser.navigate('https://blocked.example'); } catch {}
      try { await ui.click(1, 1); } catch {}
    `, async () => { calls++; throw new Error('blocked'); }));
    assert.equal(calls, 1);
  } finally { script.dispose(); }
});

test('script enforces operation and CPU limits', async () => {
  const script = await createComputerScript();
  let calls = 0;
  try {
    await assert.rejects(script.execute('for (let i = 0; i < 51; i++) await ui.observe();', async () => { calls++; return {}; }));
    assert.equal(calls, 50);
    await assert.rejects(script.execute('while (true) {}', async () => ({}), 25));
  } finally { script.dispose(); }
});

test('unawaited effects cannot outlive an invocation', async () => {
  const script = await createComputerScript();
  try {
    await assert.rejects(script.execute('ui.click(1, 1);', async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return {};
    }));
  } finally { script.dispose(); }
});

test('guest heap exhaustion cannot reach the host or another namespace', async () => {
  const exhausted = await createComputerScript();
  try { await assert.rejects(exhausted.execute('const values=[]; for(;;) values.push(new Array(100000).fill(123));', async () => assert.fail('unexpected host operation'))); }
  finally { exhausted.dispose(); }
  const next = await createComputerScript();
  try { assert.deepEqual((await next.execute('log(typeof values);', async () => ({}))).logs, [['undefined']]); }
  finally { next.dispose(); }
});

test('desktop namespaces do not expose browser-only methods', async () => {
  const script = await createComputerScript({ browser: false });
  try { assert.deepEqual((await script.execute('log(typeof browser, typeof ui);', async () => ({}))).logs, [['undefined', 'object']]); }
  finally { script.dispose(); }
});

test('strict waits seal later input even when a guest catches timeout', async () => {
 const script=await createComputerScript();const actions=[];
 try {
  await assert.rejects(script.execute("await ui.type('first'); try { await ui.ref('r').requireState({state:'enabled',timeout_ms:0}); } catch {} await ui.type('second');",async op=>{actions.push(op.action);return op.action==='wait'?{state:'timeout'}:{};}),e=>e.result.diagnostic.code==='CONDITION_TIMEOUT');
  assert.deepEqual(actions,['type','wait']);
 } finally {script.dispose();}
});

test('read helpers preserve legacy shapes and precise attributes',async()=>{
 const script=await createComputerScript(); const actions=[];
 try {
  const result=await script.execute("const l=ui.ref('r'); log(await l.node(),await l.read(),await l.count(),await l.attribute('title'),await l.rows({limit:2}));",async op=>{
   actions.push(op);if(op.action==='read')return {node:{ref:'r',role:'AXButton',canonical_role:'button',platform_role:'AXButton'}};
   if(op.action==='query')return {total:9,items:[]};if(op.action==='attribute')return {attribute:op.attribute,value:op.attribute==='href'?'https://example.test/path':'Title'};
   return {rows:[],total:0,truncated:false};
  });
  assert.deepEqual(result.logs[0],[{ref:'r',role:'button',platform_role:'AXButton'},{node:{ref:'r',role:'AXButton',canonical_role:'button',platform_role:'AXButton'}},9,'Title',{rows:[],total:0,truncated:false}]);
  const raw=await script.execute("log(await ui.ref('r').attribute('href'),await ui.ref('r').getAttribute('data-resource'));",async op=>({attribute:op.attribute,value:op.attribute==='href'?'/report?id=2#tab':'raw source'}));
  assert.deepEqual(raw.logs,[['/report?id=2#tab',{attribute:'data-resource',value:'raw source'}]]);
 }finally{script.dispose();}
});

test('log budget measures encoded UTF-8 and reports a rejected output without claiming read failure',async()=>{
 const script=await createComputerScript();const actions=[];
 try{
  const result=await script.execute("log('中');log(ui.budget());",async()=>assert.fail('unexpected operation'));
  assert.equal(result.logs[1][0].remaining_log_bytes,65536-Buffer.byteLength(JSON.stringify(['中'])));
  assert.equal(result.logs[1][0].log_limit_bytes,65536);
  await assert.rejects(script.execute("await ui.snapshot({full:true});log('a'.repeat(65532));log('x');await ui.key('Enter');",async op=>{actions.push(op.action);return {observation:{nodes:[]}};}),error=>{
   assert.equal(error.result.diagnostic.code,'SCRIPT_OUTPUT_LIMIT');
   assert.deepEqual(error.result.output_limit,{stage:'log',limit_bytes:65536,attempted_bytes:5,remaining_bytes:0,emitted_logs:1});
   assert.deepEqual(actions,['snapshot']);assert.equal(error.result.logs.length,1);return true;
  });
 }finally{script.dispose();}
});

test('native helpers expose input parity without browser collections or image methods',async()=>{
 const script=await createComputerScript({browser:false});const actions=[];
 try {
  const r=await script.execute("await ui.type('abc'); await ui.doubleClick(1,2); await ui.scroll(80); const image=await ui.screenshot(); log(typeof image.click,typeof ui.ref('r').rows,typeof ui.ref('r').attribute);",async op=>{actions.push(op.action);return {};});
  assert.deepEqual(actions,['type','double_click','scroll','screenshot']);assert.deepEqual(r.logs,[['undefined','undefined','undefined']]);
 }finally{script.dispose();}
});

test('download cursor exposes an immutable waiter bound before the click', async () => {
 const vm=await createComputerScript(); const calls=[];
 try {
  await vm.execute("globalThis.pending=await browser.downloadCursor(); pending.cursor='changed'; await ui.ref('export').click(); log(await pending.wait({timeout_ms:1000}));",async op=>{
   calls.push(op); return op.action==='download_cursor'?{cursor:'original',downloads:[]}:{download:{state:'completed'}};
  });
  assert.deepEqual(calls.map(c=>c.action),['download_cursor','click','wait_for_download']);
  assert.deepEqual(calls[2],{action:'wait_for_download',after:'original',timeout_ms:1000});
 } finally { vm.dispose(); }
});

test('reference errors expose safe source locations without claiming context reuse', async () => {
 const script=await createComputerScript();
 try {
  await assert.rejects(script.execute("globalThis.pages=[1,2];\nawait ui.type('confirmed');\nsetTimeout(()=>{},1);",async()=>({})),e=>{
   assert.deepEqual(e.result.diagnostic,{phase:'execution',line:3,column:1,symbol:'setTimeout',code:'SCRIPT_REFERENCE_ERROR'});
   assert.equal(e.result.context_reusable,false);return true;
  });
  assert.deepEqual((await script.execute('log(pages.length)',async()=>({}))).logs,[[2]]);
  await assert.rejects(script.execute("throw new Error('private-secret')",async()=>({})),e=>{
   assert.equal(e.result.context_reusable,false);assert.ok(!JSON.stringify(e.result).includes('private-secret'));return true;
  });
 }finally{script.dispose();}
});

test('caught invalid arguments seal later input and native waits reject browser conditions',async()=>{
 for(const browser of [true,false]) {
  const script=await createComputerScript({browser});let calls=0;
  try {
   await assert.rejects(script.execute("try { await ui.key(42); } catch {} await ui.type('must not run')",async()=>{calls++;return {};}));
   assert.equal(calls,0);
   if(!browser)await assert.rejects(script.execute("await ui.ref('r').requireState({state:'value',equals:'ready'})",async()=>assert.fail('native dispatch')));
  }finally{script.dispose();}
 }
});

for (const [owner,methods] of Object.entries(computerScriptMethods)) {
  for(const [method,[min,max]] of Object.entries(methods)) {
    test(owner+'.'+method+' rejects undocumented argument counts before dispatch',async()=>{
      const script=await createComputerScript();
      const target={ui:'ui',locator:"ui.ref('known')",browser:'browser',image:'image',downloadCursor:'cursor'}[owner];
      try {
        if(owner==='image') await script.execute('globalThis.image=await ui.screenshot();',async()=>({frame_geometry:{frame:'f',document_id:'d'}}));
        if(owner==='downloadCursor') await script.execute('globalThis.cursor=await browser.downloadCursor();',async()=>({cursor:'c'}));
        for(const count of [max+1,...(min?[min-1]:[])]) {
          await assert.rejects(script.execute(target+'.'+method+'('+Array(count).fill('null').join(',')+');',async()=>assert.fail('invalid arguments dispatched')),error=>{
            assert.equal(error.result.diagnostic.method,owner+'.'+method);
            assert.equal(error.result.diagnostic.expected,'documented_arity');
            return true;
          });
        }
      } finally {script.dispose();}
    });
  }
}

test('unresolved guest promises report no progress without inventing host work', async () => {
  const script = await createComputerScript();
  const actions = [];
  try {
    await assert.rejects(script.execute("await ui.click(1,2); await new Promise(() => {}); await ui.click(3,4);", async operation => {
      actions.push(operation.action); return {};
    }), error => {
      assert.equal(error.result.diagnostic.code, 'SCRIPT_NO_PROGRESS');
      assert.equal(error.result.operations, 1);
      return true;
    });
    assert.deepEqual(actions, ['pointer_click']);
  } finally { script.dispose(); }
});

test('pointer geometry and preparation are explicit guest choices',async()=>{
  const script=await createComputerScript();const calls=[];
  try{
    await script.execute("const target=ui.ref('r'); log(await target.geometry({point:{x:30,y:20}})); await target.click({point:{x:30,y:20},scroll_into_view:false,stability_timeout_ms:0}); await target.hover({scroll_into_view:false});",async op=>{calls.push(op);return {};});
    assert.deepEqual(calls.map(c=>c.action),['geometry','click','hover']);assert.deepEqual(calls[0].point,calls[1].point);assert.equal(calls[1].scroll_into_view,false);assert.equal(calls[1].stability_timeout_ms,0);
  }finally{script.dispose();}
  const native=await createComputerScript({browser:false});
  try{await assert.rejects(native.execute("await ui.ref('r').click({point:{x:3,y:4}})",async()=>assert.fail('unsupported native point must not silently dispatch')));}finally{native.dispose();}
});


test('retired lossy link summaries reject before reading and name the exact replacement',async()=>{
 const script=await createComputerScript();let calls=0;
 try{await assert.rejects(script.execute("await ui.ref('r').linkSummary();",async()=>{calls++;return {};}),e=>e.result?.diagnostic?.expected==='precise_attribute_read'&&e.result?.diagnostic?.method==='locator.linkSummary');assert.equal(calls,0);}finally{script.dispose();}
});

test('browser action snapshots keep delivery, read and field checks separate',async()=>{
  const script=await createComputerScript(), ops=[];
  try {
    const result=await script.execute("await ui.ref('f').fill('ABC',{verify:true});const r=await ui.ref('x').click({button:'left',snapshot:true}); log(r.receipt.action_executed,r.snapshot.nodes[0].role)", async op=>{
      ops.push(op);
      if(op.action==='snapshot')return {observation:{nodes:[{canonical_role:'heading'}]}};
      if(op.action==='wait')return {state:'value'};
      return {action_executed:true};
    });
    assert.deepEqual(ops.map(o=>o.action),['fill','wait','click','snapshot']);
    assert.deepEqual(ops[1],{action:'wait',selector:{ref:'f'},state:'value',equals:'ABC',timeout_ms:1000});
    assert.deepEqual(ops[2],{action:'click',selector:{ref:'x'},button:'left'});
    assert.deepEqual(result.logs,[[true,'heading']]);
  }finally{script.dispose();}
});

test('failed verification or failed post-action read seals the batch without resubmission',async()=>{
  for(const action of ['fill','click']){
    const script=await createComputerScript(),ops=[];
    try {
      const step=action==='fill'?"fill('new',{verify:true})":"click({snapshot:true})";
      await assert.rejects(script.execute("try {await ui.ref('item')."+step+"}catch{} await ui.ref('submit').click()",async op=>{
        ops.push(op.action);
        if(op.action==='wait')return {state:'timeout'};
        if(op.action==='snapshot')throw Error('observation unavailable');
        return {action_executed:true};
      }));
      assert.deepEqual(ops,action==='fill'?['fill','wait']:['click','snapshot']);
    }finally{script.dispose();}
  }
});

test('browser action options and operation budget are checked before the first input',async()=>{
  for(const [browser,code] of [[true,"await ui.ref('x').click({snapshot:'yes'})"],[false,"await ui.ref('x').click({snapshot:true})"],[true,"await ui.ref('x').fill('abc',{verify:1})"],[true,"for(let i=0;i<49;i++)await ui.ref('x').node();await ui.ref('x').click({snapshot:true})"]]){
    const script=await createComputerScript({browser}),ops=[];
    try{
      await assert.rejects(script.execute(code,async op=>{ops.push(op.action);return {node:{role:'button'}};}));
      assert.ok(ops.every(op=>op==='read'));if(code.startsWith('for'))assert.equal(ops.length,49);
    }finally{script.dispose();}
  }
});

test('lean presentation keeps guest nodes and never reaches an input operation', async () => {
  const script = await createComputerScript(), ops = [];
  try {
    const result = await script.execute(
      "const a=await ui.snapshot({lean:true}); const b=await ui.ref(a.nodes[0].ref).fill('A',{verify:true,snapshot:'lean'}); log(b.snapshot.nodes[0].ref, typeof __reserveOperations)",
      async op => {
        ops.push(op);
        if (op.action === 'snapshot') return {observation:{nodes:[{ref:'real',role:'textbox'}]}};
        if (op.action === 'wait') return {state:'value'};
        return {action_executed:true};
      });
    assert.deepEqual(ops, [
      {action:'snapshot',lean:true},
      {action:'fill',selector:{ref:'real'},text:'A'},
      {action:'wait',selector:{ref:'real'},state:'value',equals:'A',timeout_ms:1000},
      {action:'snapshot',lean:true},
    ]);
    assert.deepEqual(result.logs, [['real','undefined']]);
  } finally { script.dispose(); }
});

test('invalid lean combinations and unsupported checks fail before any operation', async () => {
  for (const [browser, code] of [
    [true, 'ui.snapshot({lean:true,full:true})'],
    [true, "ui.snapshot({lean:'yes'})"],
    [true, 'ui.snapshot({lean:true,emit:false})'],
    [true, 'ui.observe({lean:true})'],
    [false, 'ui.snapshot({lean:true})'],
    [false, "ui.ref('x').fill('A',{verify:true})"],
    [true, "ui.ref('x').fill('A'.repeat(2001),{verify:true})"],
    [true, "ui.ref('x').snapshot({lean:true,full:true})"],
  ]) {
    const script = await createComputerScript({browser});
    let calls = 0;
    try {
      await assert.rejects(script.execute('await '+code, async () => { calls++; return {}; }));
      assert.equal(calls, 0, code);
    } finally { script.dispose(); }
  }
});

test('a verified role edit stays on the same field even if a replacement has the same label', async () => {
  const script = await createComputerScript(), ops = [];
  try {
    await assert.rejects(script.execute(
      "await ui.getByRole('textbox',{name:'Code'}).fill('A',{verify:true}); await ui.ref('submit').click()",
      async op => {
        ops.push(op);
        if (op.action === 'read') return {node:{ref:'original'}};
        if (op.action === 'wait') {
          if (op.selector.ref === 'original') throw Error('STALE_REFERENCE');
          return {state:'value'};
        }
        return {action_executed:true};
      }));
    assert.deepEqual(ops.map(op => op.action), ['read','fill','wait']);
    assert.deepEqual(ops.slice(1).map(op => op.selector), [{ref:'original'},{ref:'original'}]);
  } finally { script.dispose(); }
});
