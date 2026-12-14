import { gatewayPickerTrigger, openGatewayPicker, gatewayPickerLabels, chooseGatewayPicker } from './gateway-picker-test-helpers.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createSSHSettingsPreviewServer } from './ssh-settings-preview.mjs';

const output = fileURLToPath(new URL('../dist/gateway-network-acceptance/',import.meta.url));
await mkdir(output,{recursive:true});
const server = await createSSHSettingsPreviewServer(0,['gateway-network.html']);
await server.watcher.close();
const browser = await chromium.launch({headless:true});
const report = {cases:[],errors:[]};
function mockGatewayActions() {
 window.gatewayRequests=[];
 window.redevenDesktopLauncher={performAction:async request=>{
  window.gatewayRequests.push(request);
  if(request.operation==='status')return {ok:true,outcome:'gateway_membership_updated',gateway_membership:{attachments:[],counts:{total:0,joined:0,connected:0,joining:0,removing:0},runtime_running:true,observed_at_unix_ms:Date.now()}};
  if(request.operation==='preview')return {ok:true,outcome:'gateway_membership_updated',gateway_preview:{invitation_id: 'invitation', preview_id:'a'.repeat(43),purpose:'join',gateway_id:'gateway',gateway_name:'Office Gateway',target_runtime_id:'runtime',expires_at_unix_ms:Date.now()+600000}};
  if(request.kind==='update_gateway_network_settings')return {ok:true,outcome:'gateway_members_updated',gateway_network_settings:{settings:request.settings,restart_required:true}};
  return {ok:true,outcome:'gateway_membership_updated',gateway_membership:{attachments:[{gateway_id:'gateway',gateway_name:'Office Gateway',attachment_id:'attachment',invitation_id:'invitation',attachment_state:'joined',connection_state:'connected',phase:'joined',route_selected:false,endpoints:[]}],counts:{total:1,joined:1,connected:1,joining:0,removing:0},runtime_running:true,observed_at_unix_ms:Date.now()}};
 }};
}
try {
 const {createDesktopI18n,listDesktopI18nLocales} = await server.ssrLoadModule(fileURLToPath(new URL('../src/shared/i18n/desktopI18n.ts',import.meta.url)));
 for(const locale of listDesktopI18nLocales()) {
  const i18n=createDesktopI18n(locale);
  for(const view of ['join','settings']) {
   const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
   page.on('pageerror',error=>report.errors.push(error.message));
   await page.addInitScript(mockGatewayActions);
   await page.goto(new URL(`gateway-network.html?locale=${locale}&view=${view}`,server.resolvedUrls.local[0]).href);
   if(view==='join') {
    await page.getByRole('button',{name:i18n.t('gatewayJoin.title'),exact:true}).click();
    const join=page.getByRole('dialog');
    const inputs=join.locator('input');
    const savedTab=page.getByRole('tab',{name:i18n.t('gatewayDiscovery.savedGateway'),exact:true});
    const newAddressTab=page.getByRole('tab',{name:i18n.t('gatewayDiscovery.enterAddress'),exact:true});
    const savedPanel=join.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    const picker=savedPanel.locator('[data-gateway-picker]');
    assert.equal(await savedTab.getAttribute('aria-selected'),'true');
    assert.equal(await savedPanel.locator('input').count(),0,'saved Gateway tab has no manual address field');
    assert.equal(await picker.getAttribute('data-value'),'');
    assert.deepEqual(await gatewayPickerLabels(picker),['Office Gateway · office.local:7443']);
    if(['en-US','zh-CN','de-DE'].includes(locale))await page.screenshot({path:`${output}/${locale}-join-saved.png`});
    await newAddressTab.click();
    const manualPanel=join.locator('[role="tabpanel"]:not([aria-hidden="true"])');
    const manualAddress=manualPanel.getByRole('textbox',{name:i18n.t('gatewayJoin.address')});
    await manualAddress.fill('https://draft.example:7443');
    assert.equal(await manualPanel.locator('[data-gateway-picker]').count(),0,'manual entry tab has no saved Gateway picker');
    if(['en-US','zh-CN','de-DE'].includes(locale))await page.screenshot({path:`${output}/${locale}-join-manual.png`});
    await savedTab.click();
    await chooseGatewayPicker(picker,'Office Gateway');
    assert.equal(await picker.getAttribute('data-value'),'local-gateway');
    assert.equal(await savedPanel.locator('input').count(),0);
    await newAddressTab.click();
    assert.equal(await manualAddress.inputValue(),'https://draft.example:7443','manual draft survives switching to a saved Gateway');
    await savedTab.click();
    await inputs.nth(1).fill('123456789ABCDEFGHJKMNPQRSTV');
    await join.getByRole('button',{name:i18n.t('gatewayJoin.verify'),exact:true}).click();
    await join.getByRole('button',{name:i18n.t('gatewayJoin.confirmEnable'),exact:true}).waitFor();
    await newAddressTab.click();
    await join.locator('.redeven-gateway-join-summary').waitFor({state:'detached'});
    assert.equal(await inputs.nth(1).inputValue(),'123456789ABCDEFGHJKMNPQRSTV');
    assert.equal(await page.evaluate(()=>window.gatewayRequests.filter(r=>r.operation==='preview').at(-1)?.address),'https://office.local:7443');
    assert.equal(await page.evaluate(()=>window.gatewayRequests.filter(r=>r.operation==='join').length),0);
   } else {
    const advanced=page.locator('[data-gateway-network-advanced]');
    await page.getByRole('button',{name:i18n.t('gatewayMembers.addAddress'),exact:true}).click();
    const blank=page.locator('.redeven-gateway-endpoint input').last();
    assert.equal(await blank.inputValue(),'');
    assert.equal(await blank.getAttribute('placeholder'),'https://gateway.example.com:7443');
    if(['en-US','zh-CN','de-DE'].includes(locale))await page.screenshot({path:output+'/'+locale+'-settings-placeholder.png'});
    await page.getByRole('button',{name:i18n.t('gatewayMembers.removeAddress'),exact:true}).last().click();
    if(locale==='zh-CN')await page.screenshot({path:`${output}/zh-CN-settings-default.png`});
    assert.equal(await advanced.evaluate(el=>el.open),false);
    await advanced.locator('summary').click();
    await page.locator('#gateway-listen-addresses').fill('0.0.0.0:7555');
    await page.locator('#gateway-allowed-hosts').fill('office.local');
    await page.getByRole('button',{name:i18n.t('gatewayNetwork.save'),exact:true}).click();
    await page.getByText(i18n.t('gatewayNetwork.restartRequired'),{exact:true}).waitFor();
    const request=await page.evaluate(()=>window.gatewayRequests[0]);
    assert.deepEqual(request.settings.listen_addresses,['0.0.0.0:7555']);
    assert.deepEqual(request.settings.allowed_hosts,['office.local']);
    assert.equal(request.settings.endpoints[0].address,'https://office.local:7443');
   }
   const layout=await page.locator('[role="dialog"]').evaluate(dialog=>({width:dialog.getBoundingClientRect().width,overflow:dialog.scrollWidth-dialog.clientWidth,buttons:[...dialog.querySelectorAll('button')].filter(el=>el.getClientRects().length).map(el=>({text:el.textContent,nowrap:getComputedStyle(el).whiteSpace}))}));
   assert.ok(layout.width<=374,`${locale}/${view}: dialog exceeds viewport`);
   assert.ok(layout.overflow<=1,`${locale}/${view}: horizontal overflow`);
   assert.ok(layout.buttons.every(button=>button.nowrap==='nowrap'),`${locale}/${view}: action text wraps`);
   if(['en-US','zh-CN','de-DE'].includes(locale))await page.screenshot({path:`${output}/${locale}-${view}.png`});
   report.cases.push({locale,view,status:'passed'});
   await page.close();
  }
 }
 for (const [locale,width,theme,scenario] of [
  ['zh-CN',1280,'light','default'],['zh-CN',1280,'dark','default'],
  ['zh-CN',390,'light','long'],['de-DE',390,'dark','long'],
  ['zh-CN',390,'light','multiple'],['zh-CN',1280,'light','multiple'],
  ['zh-CN',390,'light','none'],['en-US',1280,'light','none'],
 ]) {
  const i18n=createDesktopI18n(locale);
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  page.on('pageerror',error=>report.errors.push(error.message));
  await page.addInitScript(mockGatewayActions);
  await page.goto(new URL(`gateway-network.html?locale=${locale}&theme=${theme}&scenario=${scenario}`,server.resolvedUrls.local[0]).href);
  const trigger=page.getByRole('button',{name:i18n.t('gatewayJoin.title'),exact:true});
  await trigger.click();
  const picker=page.locator('[data-gateway-picker]');
  const optionCount=scenario==='none' ? 0 : 1;
  assert.equal(await picker.count(),scenario==='none' ? 0 : 1);
  if(scenario!=='none')assert.equal((await gatewayPickerLabels(picker)).length,optionCount);
  const dialog=page.getByRole('dialog');
  const layout=await dialog.evaluate(el=>({width:el.getBoundingClientRect().width,overflow:el.scrollWidth-el.clientWidth}));
  assert.ok(layout.width<=width-16 && layout.overflow<=1);
  if(scenario==='long') {
   assert.match((await gatewayPickerLabels(picker))[0],/design and engineering team/);
   await chooseGatewayPicker(picker,'design and engineering team');
   const bounds=await picker.boundingBox();
   assert.ok(bounds && bounds.width<=width-32,'long selected names fit the narrow panel');
  }
  if(scenario==='multiple') {
   assert.match((await gatewayPickerLabels(picker))[0],/office\.local:7443/);
   await chooseGatewayPicker(picker,'Office Gateway');
   const addresses=page.locator('[data-gateway-address-picker]');
   assert.match((await gatewayPickerLabels(addresses))[1],/office\.example:7443/);
   await chooseGatewayPicker(addresses,'office.example:7443');
   assert.equal(await addresses.getAttribute('data-value'),'https://office.example:7443');
  }
  if(scenario!=='none') {
   const field=gatewayPickerTrigger(picker);
   await page.getByRole('tab').last().focus();
   await page.waitForTimeout(150);
   const idle=await field.evaluate(el=>({border:getComputedStyle(el).borderColor,shadow:getComputedStyle(el).boxShadow}));
   await field.focus();
   await page.waitForTimeout(150);
   const focused=await field.evaluate(el=>({border:getComputedStyle(el).borderColor,outline:getComputedStyle(el).outlineStyle,shadow:getComputedStyle(el).boxShadow,width:getComputedStyle(el).borderTopWidth}));
   assert.notEqual(focused.border,idle.border,'focus lights the existing border');
   assert.equal(focused.outline,'none','field focus has no second outline');
   assert.equal(focused.shadow,idle.shadow,'field focus does not add a ring');
   assert.equal(focused.width,'1px');
   await field.press('ArrowDown');
   const menu=await openGatewayPicker(picker);
   const menuBounds=await menu.boundingBox();
   assert.ok(menuBounds && menuBounds.x>=0 && menuBounds.x+menuBounds.width<=width,'menu stays inside viewport');
   assert.ok(await menu.evaluate(el=>el.contains(document.activeElement)),'keyboard opening focuses an option');
   await page.screenshot({path:output+'/'+locale+'-'+width+'-'+theme+'-'+scenario+'-menu.png'});
   await page.keyboard.press('Escape');
   await page.waitForFunction(id=>document.activeElement?.getAttribute('aria-controls')===id,await field.getAttribute('aria-controls'));
   assert.equal(await field.evaluate(el=>el===document.activeElement),true);
   await field.press('Enter');
   const keyboardMenu=await openGatewayPicker(picker);
   await page.keyboard.press('Enter');
   await keyboardMenu.waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.querySelector('[data-gateway-picker]')?.getAttribute('data-value')==='local-gateway');
  }
  await page.screenshot({path:`${output}/${locale}-${width}-${theme}-${scenario}.png`});
  if(locale==='zh-CN' && width===1280 && scenario==='default')await dialog.screenshot({path:`${output}/zh-CN-dialog-${theme}.png`});
  await page.keyboard.press('Escape');
  assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
  report.cases.push({locale,width,theme,scenario,status:'passed'});
  await page.close();
 }
 assert.deepEqual(report.errors,[]);
 report.status='passed';
} finally {
 await writeFile(`${output}/report.json`,JSON.stringify(report,null,2)+'\n');
 await browser.close();await server.close();
}
