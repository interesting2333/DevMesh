import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {agentManifest} from '../packages/storage-sqlite/dist/index.mjs';
import {collaborationView,planExecutionProfile,operationPreflight} from '../packages/contracts/dist/index.js';
import {AgentRegistry,createRoleCard,cardHash} from '../packages/a2a-adapter/dist/index.mjs';
import {httpFixture,registryFixture,prepareDispatch,manifest,commit,callerId} from './fixtures/a2a-data.mjs';
import {mountInputApi} from '../packages/input-api/dist/index.mjs';
import {RecoveryCoordinator} from '../packages/platform-core/dist/index.mjs';
import {startA2ACollaboration} from '../packages/platform-core/dist/collaboration.mjs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {WorkflowScheduler} from '../packages/platform-core/dist/scheduler.mjs';
import {meta,plan,requirements,admission,canonical,hash} from './fixtures/storage-data.mjs';

function pool(){const old=manifest(),endpoints=old.endpoints.map(e=>({...e,revision:2,address:'http://127.0.0.1:3210/internal/services/'+e.agentKey+'/a2a',cardUrl:'http://127.0.0.1:3210/internal/services/'+e.agentKey+'/agent-card.json'}));const tester=endpoints.find(e=>e.role==='tester');tester.supportedSkills=['test.api'];endpoints.push({...tester,endpointId:'tester.browser',agentKey:'tester.browser',address:'http://127.0.0.1:3210/internal/services/tester.browser/a2a',cardUrl:'http://127.0.0.1:3210/internal/services/tester.browser/agent-card.json',supportedSkills:['test.browser']});for(const e of endpoints)e.cardHash=cardHash(createRoleCard(e));return {schemaVersion:'devmesh.agent-manifest.v2',manifestRevision:'POOL.1',endpoints,defaultBindings:endpoints.slice(0,4).map(e=>({role:e.role,endpointId:e.endpointId,revision:e.revision})),capabilityProfiles:endpoints.map(e=>({endpointId:e.endpointId,revision:e.revision,outputSchemaIds:['devmesh.result.v1'],executionProfileRef:'profile.'+e.role,priority:10}))};}

test('v2 permits same-role experts but preserves v1 uniqueness and checks default references',()=>{
 const m=pool();assert.equal(agentManifest.parse(m).endpoints.length,5);
 const old=manifest();old.endpoints.push({...old.endpoints[3],endpointId:'second.tester'});assert.equal(agentManifest.safeParse(old).success,false);
 const bad=structuredClone(m);bad.defaultBindings[0].endpointId='tester.browser';assert.equal(agentManifest.safeParse(bad).success,false);
 const reused=structuredClone(m);reused.endpoints.at(-1).agentKey=reused.endpoints[0].agentKey;assert.equal(agentManifest.safeParse(reused).success,false);
});

test('profile contracts bound Work count and canonical confirmation hash changes with capability requirements',()=>{
 const work={workId:'work_1',workRevision:1,requiredSkills:['test.api'],outputSchemaIds:['result.v1'],allowedExecutionProfileRefs:['tester.api']},basis={schemaVersion:'devmesh.plan-execution-profile.v1',runId:'run_profile',planRevision:1,selectionPolicyVersion:'skills.v1',works:[work]},profile={...basis,profileHash:hash(canonical(basis))};
 assert(planExecutionProfile.safeParse(profile).success);assert.equal(hash(canonical({...basis,works:[{allowedExecutionProfileRefs:work.allowedExecutionProfileRefs,outputSchemaIds:work.outputSchemaIds,requiredSkills:work.requiredSkills,workRevision:1,workId:work.workId}]})),profile.profileHash);
 assert.notEqual(hash(canonical({...basis,works:[{...work,requiredSkills:['test.browser']}]})),profile.profileHash);assert.notEqual(hash(canonical({...basis,selectionPolicyVersion:'skills.v2'})),profile.profileHash);
 assert.equal(planExecutionProfile.safeParse({...profile,works:Array.from({length:31},(_,i)=>({...work,workId:'work_'+i}))}).success,false);assert.equal(planExecutionProfile.safeParse({...profile,works:[work,work]}).success,false);assert.equal(operationPreflight.safeParse({mode:'BROWSER_GRANT'}).success,false);
});

test('expert candidate matching uses committed skills/output/config and no model',async t=>{
 const f=await registryFixture(t),m=pool();await commit(f.storage,m);const registry=new AgentRegistry(f.storage);await registry.refresh();
 const requirement={requiredSkills:['test.browser'],outputSchemaIds:['devmesh.result.v1'],allowedExecutionProfileRefs:['profile.tester']};
 assert.deepEqual(registry.candidates('tester',requirement,callerId).map(c=>c.endpoint.config.endpointId),['tester.browser']);
 assert.equal(registry.candidates('tester',{...requirement,requiredSkills:['missing.skill']},callerId).length,0);
 assert.equal(registry.candidates('tester',requirement,'untrusted.caller').length,0);
 assert.deepEqual(registry.candidates('tester',requirement,callerId).map(c=>c.endpoint.config.endpointId),['tester.browser']);
});

test('v2 same-role local experts expose independent authenticated HTTP routes',async t=>{
 const f=await httpFixture(t,{transformManifest:original=>{const m=pool(),base=new URL(original.endpoints[0].address).origin;for(const endpoint of m.endpoints){endpoint.address=base+new URL(endpoint.address).pathname;endpoint.cardUrl=base+new URL(endpoint.cardUrl).pathname;endpoint.cardHash=cardHash(createRoleCard(endpoint));}return m;}});
 for(const id of ['builtin.tester','tester.browser']){const endpoint=f.manifest.endpoints.find(e=>e.agentKey===id);assert.equal((await fetch(endpoint.cardUrl)).status,401);const client=await f.factory.createFromUrl(f.base,new URL(endpoint.cardUrl).pathname);assert.equal((await client.getAgentCard()).name,id);}
 const p=await prepareDispatch(f,f.registry);await f.client.sendMessage(p.params);assert.equal((await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId})).summary.a2aTasks,1);
});

test('switching local v1 routes to a v2 pool keeps the original Task queryable at its historical route',async t=>{
 let old;
 const f=await httpFixture(t,{beforeAgents:async(f,base)=>{await commit(f.storage,manifest(base));const registry=new AgentRegistry(f.storage);await registry.refresh();old=await prepareDispatch(f,registry);old.task=await f.storage.request('acceptA2AWork',old.request);},transformManifest:original=>{const m=pool(),base=new URL(original.endpoints[0].address).origin;for(const endpoint of m.endpoints){endpoint.address=base+new URL(endpoint.address).pathname;endpoint.cardUrl=base+new URL(endpoint.cardUrl).pathname;endpoint.cardHash=cardHash(createRoleCard(endpoint));}return m;}});
 const legacy=await f.factory.createFromUrl(f.base,'/internal/agents/developer/agent-card.json');const task=await legacy.getTask({id:old.task.taskId});assert.equal(task.id,old.task.taskId);assert.equal((await f.storage.request('getCollaboration',{principalId:'user_1',runId:old.runId})).summary.a2aTasks,1);
});

test('collaboration link and revision writes roll back with their source transaction',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry);await f.client.sendMessage(p.params);
 const db=new DatabaseSync(join(f.local.dataRoot,'db/devmesh.sqlite'));try{const before=db.prepare('SELECT revision FROM collaboration_clock').get().revision,links=db.prepare('SELECT count(*) n FROM collaboration_links').get().n;db.exec('BEGIN IMMEDIATE');db.prepare("UPDATE a2a_tasks SET protocol_state='working' WHERE attempt_id=?").run(p.attemptId);assert(db.prepare('SELECT revision FROM collaboration_clock').get().revision>before);db.exec('ROLLBACK');assert.equal(db.prepare('SELECT revision FROM collaboration_clock').get().revision,before);assert.equal(db.prepare('SELECT count(*) n FROM collaboration_links').get().n,links);}finally{db.close();}
});

test('scheduled A2A HTTP dispatch persists the original trace before asynchronous consumption',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry,{},{scheduled:true});const view=await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId});assert.match(view.works[0].traceId,/^[a-f0-9]{32}$/);const trace=await f.storage.request('getTraceContext',{operationId:p.delegation.operationId});assert.equal(trace.traceparent.split('-')[1],view.works[0].traceId);
});

test('explicit A2A composition refuses missing execution dependencies before startup',async()=>{
 await assert.rejects(startA2ACollaboration({host:'127.0.0.1',port:0,shutdownTimeoutMs:100},{}),/A2A_COLLABORATION_NOT_READY.*durable storage.*scheduler/);
 const config={storage:{},a2a:{},runtime:{},inputApi:{}};await assert.rejects(startA2ACollaboration(config,{scheduler:{},workspaceLifecycle:()=>{},mcp:()=>{},identityResolver:()=>null}),/preparation roles/);
});

test('resource planning falls back to a viable expert and all-unavailable candidates reserve nothing',async t=>{
 const f=await httpFixture(t,{transformManifest:original=>{const m=pool(),base=new URL(original.endpoints[0].address).origin,developer=m.endpoints.find(e=>e.role==='developer');m.endpoints.push({...developer,endpointId:'developer.specialist',agentKey:'developer.specialist',address:'http://127.0.0.1:3210/internal/services/developer.specialist/a2a',cardUrl:'http://127.0.0.1:3210/internal/services/developer.specialist/agent-card.json'});m.capabilityProfiles.push({...m.capabilityProfiles.find(c=>c.endpointId===developer.endpointId),endpointId:'developer.specialist',priority:0});for(const e of m.endpoints){e.address=base+new URL(e.address).pathname;e.cardUrl=base+new URL(e.cardUrl).pathname;e.cardHash=cardHash(createRoleCard(e));}for(const c of m.capabilityProfiles)c.outputSchemaIds=[...new Set([...plan().works.flatMap(w=>w.outputSpec.map(o=>o.schemaId)),'devmesh.test-result.v1'])];return m;}});
 const options={scheduled:true,deferSend:true,executionProfile:draft=>({selectionPolicyVersion:'skills.v1',works:draft.works.map(w=>({workId:w.workId,workRevision:w.workRevision,requiredSkills:['devmesh.work.'+w.role],outputSchemaIds:w.outputSpec.map(o=>o.schemaId),allowedExecutionProfileRefs:['profile.'+w.role]}))})},checked=[];
 const p=await prepareDispatch(f,f.registry,{},{...options,planResources:(_c,_s,selection,allocation)=>{checked.push(selection.endpoint.endpointId);return selection.endpoint.endpointId==='developer.specialist'?null:allocation;}});assert.deepEqual(checked,['developer.specialist','builtin.developer']);const view=await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId});assert.equal(view.works[0].endpointId,'builtin.developer');assert.equal(view.works[0].selectionKind,'POOL');assert(view.works[0].candidateExplanations.find(c=>c.endpointId==='developer.specialist').reasonCodes.includes('RESOURCE_UNAVAILABLE'));assert.equal(view.summary.modelCalls,0);
 const before=(await f.storage.request('inspect',{})).counts;await assert.rejects(prepareDispatch(f,f.registry,{},{...options,planResources:()=>null}),/NO_ELIGIBLE_EXPERT/);const after=(await f.storage.request('inspect',{})).counts;for(const table of ['attempts','execution_grants','role_slots','team_selection_snapshots'])assert.equal(after[table],before[table],table);
});

test('collaboration graph shows real selection and A2A receipt, without secrets or invented tasks',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry);
 const before=await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId});assert.equal(before.executionMode,'NOT_STARTED');assert.equal(before.summary.a2aTasks,0);
 await f.client.sendMessage(p.params);
 const after=collaborationView.parse(await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId}));
 assert.equal(after.executionMode,'A2A');assert.equal(after.summary.a2aTasks,1);assert.equal(after.works[0].endpointId,'builtin.developer');assert.equal(after.works[0].selectionKind,'DEFAULT');assert.equal(after.nodes.filter(n=>n.kind==='model').length,0);
 assert(after.edges.some(e=>e.relation==='dispatched-to'));assert(!JSON.stringify(after).includes('credentialRef'));assert(!JSON.stringify(after).includes('devmesh-test-service-token'));
 await assert.rejects(f.storage.request('getCollaboration',{principalId:'outsider',runId:p.runId}),{code:'RESOURCE_NOT_FOUND'});
});

test('recovery checks are idempotent and consumer only reads the original task',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry);await f.client.sendMessage(p.params);
 const request={principalId:'user_1',runId:p.runId,attemptId:p.attemptId,requestKey:randomUUID()},one=await f.storage.request('createRecoveryCheck',request),two=await f.storage.request('createRecoveryCheck',request);
 assert.equal(one.checkId,two.checkId);const before=(await f.storage.request('inspect',{})).counts;
 const coordinator=new RecoveryCoordinator(f.storage);await coordinator.tick();
 const result=await f.storage.request('getRecoveryCheck',{principalId:'user_1',runId:p.runId,checkId:one.checkId});assert.equal(result.state,'KNOWN');assert(result.taskId);
 const after=(await f.storage.request('inspect',{})).counts;for(const table of ['attempts','tool_operations','a2a_tasks','accepted_work'])assert.equal(after[table],before[table],table);
});

test('recovery lease expires safely and unknown originals use bounded query-only retries',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry),check=await f.storage.request('createRecoveryCheck',{principalId:'user_1',runId:p.runId,attemptId:p.attemptId,requestKey:randomUUID()}),db=new DatabaseSync(join(f.local.dataRoot,'db/devmesh.sqlite'));
 try{const [claimed]=await f.storage.request('claimRecoveryChecks',{workerId:'dead.worker',limit:2});assert.equal(claimed.check.checkId,check.checkId);assert.equal((await f.storage.request('claimRecoveryChecks',{workerId:'other.worker',limit:2})).length,0);db.prepare("UPDATE recovery_checks SET lease_until='2000-01-01T00:00:00.000Z' WHERE check_id=?").run(check.checkId);const consumer=new RecoveryCoordinator(f.storage),before=(await f.storage.request('inspect',{})).counts;for(let i=0;i<4;i++){await consumer.tick();db.prepare("UPDATE recovery_checks SET next_check_at='2000-01-01T00:00:00.000Z' WHERE check_id=?").run(check.checkId);}const result=await f.storage.request('getRecoveryCheck',{principalId:'user_1',runId:p.runId,checkId:check.checkId});assert.equal(result.state,'INCOMPLETE');assert.equal(result.taskId,null);assert.equal(db.prepare('SELECT retry_count FROM recovery_checks WHERE check_id=?').get(check.checkId).retry_count,3);const after=(await f.storage.request('inspect',{})).counts;for(const table of ['attempts','a2a_tasks','model_steps','tool_operations'])assert.equal(after[table],before[table],table);}finally{db.close();}
});

test('authenticated snapshot pagination rejects tampered/cross-user cursors and preserves one snapshot',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry);await f.client.sendMessage(p.params);let principalId='user_1';
 const api=mountInputApi(f.app,f.content,{enabled:true,baseline:{version:'1.0.0',baseCommit:'b'.repeat(40)},identityResolver:()=>({principalId})});t.after(()=>api.stop());
 const path=f.base+'/api/v1/runs/'+p.runId+'/collaboration?limit=1',first=await (await fetch(path)).json();assert(first.nextCursor);assert.equal(first.nodes.length,1);
 await f.storage.request('createRecoveryCheck',{principalId:'user_1',runId:p.runId,attemptId:p.attemptId,requestKey:randomUUID()});
 const second=await (await fetch(path+'&cursor='+encodeURIComponent(first.nextCursor))).json();assert.equal(second.snapshotId,first.snapshotId);assert.notEqual(second.nodes[0].id,first.nodes[0].id);assert.equal(second.recoveries.length,first.recoveries.length);assert.equal(second.collaborationRevision,first.collaborationRevision);assert.equal((await (await fetch(path)).json()).recoveries.length,1);
 const tampered=await fetch(path+'&cursor='+encodeURIComponent(first.nextCursor+'x'));assert.equal(tampered.status,409);
 principalId='outsider';assert.equal((await fetch(path+'&cursor='+encodeURIComponent(first.nextCursor))).status,404);
});

test('plan-scope preview cannot grant execution or mutate files and rejects forged active mode',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry,{},{writeScope:['src/board.ts']});
 const api=mountInputApi(f.app,f.content,{enabled:true,baseline:{version:'1.0.0',baseCommit:'b'.repeat(40)},identityResolver:()=>({principalId:'user_1'})});t.after(()=>api.stop());
 const before=(await f.storage.request('inspect',{})).counts;
 const inspect=body=>fetch(f.base+'/api/v1/runs/'+p.runId+'/operation-preflights',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const base={workId:'work_1',mode:'PLAN_SCOPE',toolName:'repo.writeFile',args:{path:'src/board.ts',expectedSha256:null}};
 const allowed=await (await inspect(base)).json();assert.equal(allowed.decision,'ALLOW');assert.equal(allowed.executionAuthorized,false);
 const saved=await (await fetch(f.base+'/api/v1/runs/'+p.runId+'/operation-preflights/'+allowed.preflightId)).json();assert.equal(saved.preflightId,allowed.preflightId);assert.equal(saved.argsHash,undefined);assert.equal(saved.grantId,undefined);await assert.rejects(f.storage.request('getOperationPreflight',{principalId:'outsider',runId:p.runId,preflightId:allowed.preflightId}),{code:'RESOURCE_NOT_FOUND'});
 const denied=await (await inspect({...base,args:{path:'src/auth/policy.ts'}})).json();assert.equal(denied.decision,'DENY');
 const unsupported=await (await inspect({...base,toolName:'shell.execute'})).json();assert.equal(unsupported.decision,'UNSUPPORTED');
 assert.equal((await inspect({...base,mode:'ACTIVE_REQUEST'})).status,422);
 const after=(await f.storage.request('inspect',{})).counts;for(const table of ['execution_grants','tool_operations','runner_jobs','attempts'])assert.equal(after[table],before[table],table);assert.equal(after.operation_preflights-before.operation_preflights,3);
 const view=await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId});assert.equal(view.summary.blockedOperations,0);assert.equal(view.preflights.length,3);
});

test('plan preview preserves approved directory prefixes and rejects ambiguous or escaping paths',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry,{},{writeScope:['src']});const api=mountInputApi(f.app,f.content,{enabled:true,baseline:{version:'1.0.0',baseCommit:'b'.repeat(40)},identityResolver:()=>({principalId:'user_1'})});t.after(()=>api.stop());
 const preview=async path=>{const r=await fetch(f.base+'/api/v1/runs/'+p.runId+'/operation-preflights',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workId:'work_1',mode:'PLAN_SCOPE',toolName:'repo.writeFile',args:{path}})});assert.equal(r.status,200);return r.json();};
 assert.equal((await preview('src/board.ts')).decision,'ALLOW');for(const path of ['src/../outside.ts','src//board.ts','src2/board.ts','C:\\src\\board.ts'])assert.equal((await preview(path)).decision,'DENY',path);
 assert.equal((await f.storage.request('inspect',{})).counts.tool_operations,0);
});

test('security totals include older audit records beyond the bounded detail window',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry),d=p.delegation,base={runId:p.runId,workId:d.workId,attemptId:p.attemptId,principalId:'user_1',mode:'ACTIVE_REQUEST',toolName:'repo.writeFile',operationId:d.operationId,argsHash:hash('ledger fixture request'),planRevision:1,profileHash:null,policyVersion:'task-file.v1',roleConfigHash:hash('ledger fixture role'),grantId:d.grantId,activationId:d.activationId,runEpoch:d.runEpoch,workEpoch:d.workEpoch,targetFacts:[],reasonCodes:['WRITE_SCOPE_MATCHED'],expiresAt:new Date(Date.now()+60000).toISOString()};
 for(let i=0;i<201;i++)await f.storage.request('recordOperationPreflight',{record:{...base,preflightId:'preflight_'+randomUUID().replaceAll('-',''),decision:i===0?'DENY':'ALLOW',checkedAt:i===0?'2026-01-01T00:00:00.000Z':new Date().toISOString()}});
 const view=await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId});assert.equal(view.preflights.length,200);assert.equal(view.preflights.some(p=>p.decision==='DENY'),false);assert.equal(view.summary.blockedOperations,1);assert.equal(view.summary.safeOperations,200);assert.equal((await f.storage.request('inspect',{})).counts.tool_operations,0);t.diagnostic('Audit ledger fixture only; no tool action executed.');
});

test('confirmed expert profile selects a non-default expert and stale admission rolls back all reservations',async t=>{
 const f=await registryFixture(t),m=pool(),base=m.endpoints.find(e=>e.role==='developer'),specialist={...base,endpointId:'developer.specialist',agentKey:'developer.specialist',address:'http://127.0.0.1:3210/internal/services/developer.specialist/a2a',cardUrl:'http://127.0.0.1:3210/internal/services/developer.specialist/agent-card.json'};specialist.cardHash=cardHash(createRoleCard(specialist));m.endpoints.push(specialist);m.capabilityProfiles.push({...m.capabilityProfiles.find(p=>p.endpointId===base.endpointId),endpointId:specialist.endpointId,priority:0});
 const draft=plan();draft.works[0].inputRefs=[];Object.assign(draft.works[1],{inputRefs:[{kind:'output',workId:draft.works[0].workId,outputSlot:draft.works[0].outputSpec[0].slot}],dependencies:[{workId:draft.works[0].workId,requiredOutcome:'success'}],outputSpec:[{slot:'verification.report',schemaId:'devmesh.test-result.v1'}],completionChecks:[{kind:'required-tests-pass',checkId:'check_required'}]});
 for(const cap of m.capabilityProfiles)cap.outputSchemaIds=[...new Set(draft.works.flatMap(w=>w.outputSpec.map(o=>o.schemaId)))];await commit(f.storage,m);await f.registry.refresh();
 const body=await f.content.putText(meta(),{kind:'content'},'按技能选择研发专家'),p=(await f.storage.request('createProjectWithRun',{meta:meta(),name:'Expert pool',baseCommit:'b'.repeat(40),contentHash:body.expectedHash,clientMessageId:randomUUID()})).result;
 const stored=await f.content.putJson(meta(),{kind:'content'},draft),published=await f.storage.request('publishPlan',{meta:meta(p.runId),runId:p.runId,ifMatch:'"r1"',requirementRevision:1,planRevision:1,requirements:requirements(),plan:draft,planContentHash:stored.expectedHash});
 const basis={schemaVersion:'devmesh.plan-execution-profile.v1',runId:p.runId,planRevision:1,selectionPolicyVersion:'skills.v1',works:draft.works.map(w=>({workId:w.workId,workRevision:1,requiredSkills:w.role==='tester'?['test.api']:['devmesh.work.developer'],outputSchemaIds:w.outputSpec.map(o=>o.schemaId),allowedExecutionProfileRefs:['profile.'+w.role]}))},profile={...basis,profileHash:hash(canonical(basis))};await f.storage.request('configurePlanExecutionProfile',{principalId:'user_1',profile});
 const confirm={meta:meta(p.runId),runId:p.runId,ifMatch:'"r2"',requirementRevision:1,planRevision:1,reviewHash:published.result.reviewHash};await assert.rejects(f.storage.request('confirmReviewedPlan',confirm),{code:'EXECUTION_PROFILE_CHANGED'});await f.storage.request('confirmReviewedPlan',{...confirm,meta:meta(p.runId),executionProfileHash:profile.profileHash});
 const input=await admission(f.storage,{...p,draft,requirements:requirements()}),allocation=input.works[0];allocation.roleSnapshot.outputSchemaId=draft.works[0].outputSpec[0].schemaId;let stale=true;
 const scheduler=new WorkflowScheduler(f.storage,f.registry,async()=>undefined,{callerId,supportsExpertPools:true,planResources:async(_candidate,_signal,selected)=>{assert.equal(selected.endpoint.endpointId,'developer.specialist');if(stale){stale=false;await commit(f.storage,m);}return {runnerId:'runner.local',runnerCapacity:2,runnerLimits:{cpu:4,memoryMiB:4096,timeoutMs:600000},reservationKey:randomUUID(),maximumAttempts:5,maximumReservedMs:3000000,templateVersion:allocation.inputManifest.templateVersion,checkConfigHash:allocation.inputManifest.checkConfigHash,roleSnapshot:allocation.roleSnapshot,resources:allocation.resources};}});
 assert.equal(await scheduler.tick(new AbortController().signal),null);assert.equal((await f.storage.request('inspect',{})).counts.attempts,0);await f.registry.refresh();
 const db=new DatabaseSync(join(f.local.dataRoot,'db/devmesh.sqlite'));try{db.exec("CREATE TRIGGER cut_team_selection BEFORE INSERT ON team_selection_snapshots BEGIN SELECT RAISE(ABORT,'selection-cut'); END");const before=(await f.storage.request('inspect',{})).counts;assert.equal(await scheduler.tick(new AbortController().signal),null);const after=(await f.storage.request('inspect',{})).counts;for(const table of ['attempts','execution_grants','role_slots','team_selection_snapshots','scheduler_expert_policies','attempt_dispatch_bindings','outbox']){assert.equal(typeof before[table],'number',table);assert.equal(after[table],before[table],table);}db.exec('DROP TRIGGER cut_team_selection');}finally{db.close();}
 const result=await scheduler.tick(new AbortController().signal);assert(result, scheduler.lastError);const view=await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId});assert.equal(view.works[0].endpointId,'developer.specialist');assert.equal(view.works[0].selectionKind,'POOL');assert.equal(view.summary.a2aTasks,0);assert.equal((await f.storage.request('inspect',{})).counts.team_selection_snapshots,1);
});
