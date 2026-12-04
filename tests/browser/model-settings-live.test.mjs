import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {modelSettingsPlatform,streamModelReply} from '../fixtures/model-settings-live.mjs';
const {chromium,expect}=createRequire(new URL('../../templates/web-crud-v1/package.json',import.meta.url))('@playwright/test');

test('the real conversation page discovers HTTP 200 models, tests before saving and applies the selection without a reload',{timeout:120000},async t=>{
 const f=await modelSettingsPlatform(t,(record,response)=>streamModelReply(record,response,'connected '+record.body.model)),browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHROMIUM_CHANNEL??'msedge',headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));t.after(async()=>{await browser.close();assert.deepEqual(errors,[]);});
 await page.goto(f.origin+'/api/v1/workbench/view');
 await page.getByRole('button',{name:'设置',exact:true}).click();const dialog=page.getByRole('dialog',{name:'设置',exact:true});
 await expect(dialog.getByLabel('Provider',{exact:true})).toBeEnabled();
 await dialog.getByLabel('Provider',{exact:true}).fill('proxy');await dialog.getByLabel('Endpoint',{exact:true}).fill(f.endpoint);await dialog.getByLabel('API Key',{exact:true}).fill('synthetic-browser-key');
 const testButton=dialog.getByRole('button',{name:'测试连接',exact:true});await expect(testButton).toBeEnabled();await testButton.click();
 await expect(dialog.getByRole('status',{name:'设置操作状态'})).toContainText('连接成功');assert.equal((await f.call('/settings/model')).body.configured,false);
 await dialog.getByRole('button',{name:'获取模型列表',exact:true}).click();await expect(dialog.getByRole('status',{name:'模型列表状态'})).toHaveText('已获取 2 个模型。');
 await dialog.getByRole('combobox',{name:'模型',exact:true}).selectOption('model-b');await dialog.getByRole('button',{name:'保存设置',exact:true}).click();await expect(dialog.getByRole('status',{name:'设置操作状态'})).toContainText('已保存并生效');
 assert.equal((await f.call('/conversation-capabilities')).body.model,true);assert.equal((await dialog.innerText()).includes('重启'),false);
 const output='project/evidence/P0-06/development/model-settings-live';mkdirSync(output,{recursive:true});await page.screenshot({path:output+'/settings-live-1440.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:output+'/settings-live-390.png',fullPage:true});
 await dialog.getByRole('button',{name:'关闭设置',exact:true}).click();await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'设置',exact:true}).click();await expect(dialog.getByRole('status',{name:'模型列表状态'})).toHaveText('已获取 2 个模型。');await expect(dialog.getByRole('combobox',{name:'模型',exact:true})).toHaveValue('model-b');
 await dialog.getByRole('button',{name:'关闭设置',exact:true}).click();
 await expect(page.getByRole('button',{name:'配置模型',exact:true})).toHaveCount(0);
 await page.getByRole('textbox',{name:'任务需求或补充说明',exact:true}).fill('请回复一个简短问候');await page.getByRole('button',{name:'发送',exact:true}).click();
 await expect(page.getByText('connected model-b',{exact:true})).toBeVisible();assert.equal(f.records.filter(record=>record.body).at(-1).body.model,'model-b');
});
