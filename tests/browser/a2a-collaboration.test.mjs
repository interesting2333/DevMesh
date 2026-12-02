import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {httpFixture,prepareDispatch,holdTestGrant} from '../fixtures/a2a-data.mjs';
import {mountInputApi} from '../../packages/input-api/dist/index.mjs';
import {RecoveryCoordinator} from '../../packages/platform-core/dist/index.mjs';
import {createRoleCard,cardHash} from '../../packages/a2a-adapter/dist/index.mjs';
import {plan} from '../fixtures/storage-data.mjs';
const {chromium,expect:baseExpect}=createRequire(new URL('../../templates/web-crud-v1/package.json',import.meta.url))('@playwright/test');
const expect=baseExpect.configure({timeout:15000});
function expertPool(original){
 const base=new URL(original.endpoints[0].address).origin,endpoints=original.endpoints.map(e=>({...e,revision:2,address:base+'/internal/services/'+e.agentKey+'/a2a',cardUrl:base+'/internal/services/'+e.agentKey+'/agent-card.json'})),developer=endpoints.find(e=>e.role==='developer');
 endpoints.push({...developer,endpointId:'developer.ui',agentKey:'developer.ui',address:base+'/internal/services/developer.ui/a2a',cardUrl:base+'/internal/services/developer.ui/agent-card.json',supportedSkills:[...developer.supportedSkills,'development.ui']});for(const e of endpoints)e.cardHash=cardHash(createRoleCard(e));
 const outputSchemaIds=[...new Set([...plan().works.flatMap(w=>w.outputSpec.map(o=>o.schemaId)),'devmesh.test-result.v1'])];
 return {schemaVersion:'devmesh.agent-manifest.v2',manifestRevision:'BROWSER.POOL',endpoints,defaultBindings:endpoints.slice(0,4).map(e=>({role:e.role,endpointId:e.endpointId,revision:e.revision})),capabilityProfiles:endpoints.map(e=>({endpointId:e.endpointId,revision:e.revision,executionProfileRef:'profile.'+e.role,priority:10,outputSchemaIds}))};
}

test('actual workbench makes A2A participation, experts, trace, safety and recovery visible',{timeout:90000},async t=>{
 const f=await httpFixture(t,{transformManifest:expertPool}),p=await prepareDispatch(f,f.registry,{},{writeScope:['src/board.ts'],scheduled:true,deferSend:true,executionProfile:draft=>({selectionPolicyVersion:'skills.v1',works:draft.works.map(w=>({workId:w.workId,workRevision:w.workRevision,requiredSkills:w.role==='developer'?['development.ui']:['devmesh.work.'+w.role],outputSchemaIds:w.outputSpec.map(o=>o.schemaId),allowedExecutionProfileRefs:['profile.'+w.role]}))})});
 // UI timing is independent of the production 15s lease; no Runtime host runs here.
 holdTestGrant(f,p.attemptId);
 const api=mountInputApi(f.app,f.content,{enabled:true,baseline:{version:'1.0.0',baseCommit:'b'.repeat(40)},identityResolver:()=>({principalId:'user_1'})});api.attachEvents(f.server);t.after(()=>api.stop());
 const recovery=new RecoveryCoordinator(f.storage);recovery.start();t.after(()=>recovery.stop());
 const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHROMIUM_CHANNEL??'msedge',headless:true}),context=await browser.newContext({viewport:{width:1600,height:1600}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(async()=>{await browser.close();assert.deepEqual(errors,[]);});
 const frames=[];page.on('websocket',socket=>socket.on('framereceived',frame=>{try{frames.push(JSON.parse(String(frame.payload)));}catch{/* Non-JSON transport frames do not count as collaboration evidence. */}}));
 await page.goto(f.base+'/api/v1/workbench/view?projectId='+p.projectId+'&runId='+p.runId);
 const card=page.getByRole('region',{name:'A2A 研发协作'});await expect(card).toBeVisible();await expect(card.getByText('尚未派发',{exact:true})).toBeVisible();
 await p.send();await expect(card.getByText('A2A 已参与',{exact:true})).toBeVisible();await expect(card.getByText('个任务已持久受理',{exact:true})).toBeVisible();
 await card.getByRole('button',{name:'查看专家分工与协作过程'}).click();await expect(card.getByText('developer.ui',{exact:false}).first()).toBeVisible();await expect(card.getByText('采用规则匹配，不增加评判模型调用。',{exact:true})).toBeVisible();
 await card.getByText('为什么选择或暂不选择这些专家？',{exact:true}).first().click();await expect(card.getByText('缺少本项工作需要的技能',{exact:false})).toBeVisible();
 await mkdir('.cache/a2a/screenshots',{recursive:true});await card.screenshot({path:'.cache/a2a/screenshots/team.png'});
 await card.getByRole('button',{name:'协作过程',exact:true}).click();await expect(card.getByText('标准 A2A 任务',{exact:false})).toBeVisible();await card.screenshot({path:'.cache/a2a/screenshots/trace.png'});
 const preview=await page.request.post(f.base+'/api/v1/runs/'+p.runId+'/operation-preflights',{data:{workId:'work_1',mode:'PLAN_SCOPE',toolName:'repo.writeFile',args:{path:'src/auth/policy.ts'}}});assert.equal(preview.status(),200);assert.equal((await preview.json()).decision,'DENY');
 await card.getByRole('button',{name:'安全检查',exact:true}).click();await expect(card.getByText('超出本任务允许修改的文件范围',{exact:true})).toBeVisible();await expect(card.getByText('计划范围预检 · 不代表执行授权',{exact:true})).toBeVisible();await card.screenshot({path:'.cache/a2a/screenshots/security.png'});
 await card.getByRole('button',{name:'恢复核对',exact:true}).click();await card.getByRole('button',{name:'核对原任务',exact:true}).first().click();await expect(card.getByText('原任务状态已核实',{exact:true})).toBeVisible();await card.screenshot({path:'.cache/a2a/screenshots/recovery.png'});
 await expect.poll(()=>frames.filter(frame=>frame.kind==='collaboration-changed').length).toBeGreaterThan(1);
 const counts=(await f.storage.request('inspect',{})).counts;assert.equal(counts.a2a_tasks,1);assert.equal(counts.tool_operations,0);assert.equal(counts.recovery_checks,1);
 t.diagnostic('Real React workbench + authenticated API + SQLite + A2A HTTP; no real model/Runner executed. Screenshots: .cache/a2a/screenshots/');
});
