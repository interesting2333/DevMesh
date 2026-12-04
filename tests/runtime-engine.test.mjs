import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from '../packages/agent-runtime/node_modules/zod/index.js';
import { AgentRuntime,DeepSeekProvider,RuntimeConsumer } from '../packages/agent-runtime/dist/index.mjs';
import { registryFixture,httpFixture,prepareDispatch } from './fixtures/a2a-data.mjs';
import { meta,canonical,hash } from './fixtures/storage-data.mjs';

const capabilities={revision:'local.protocol.v1',contextTokens:32768,maxOutputTokens:4096,toolCalls:true,structuredOutput:'json-object',tokenCounting:'utf8-conservative-v1',reasoningMode:'disabled',verification:'DECLARED'};
const final={schemaVersion:'devmesh.development-result.v1',role:'developer',baseCommit:'b'.repeat(40),resultCommit:'c'.repeat(40),changedFiles:['src/board.ts'],checkRefs:[],unverified:['Local transport fixture only'],handoffProposal:null};
const answer=(content=JSON.stringify(final),calls=[])=>({id:'local-response',model:'test.model',choices:[{index:0,finish_reason:calls.length?'tool_calls':'stop',message:{role:'assistant',content,tool_calls:calls.map(c=>({id:c.id,type:'function',function:{name:c.name,arguments:c.args}}))}}],usage:{prompt_tokens:50,completion_tokens:25}});
async function providerFixture(t,handle,extra={}){
 const requests=[];const server=createServer(async(req,res)=>{let body='';for await(const part of req)body+=part;requests.push(JSON.parse(body));await handle(requests,req,res);});
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const provider=new DeepSeekProvider({providerId:'test.provider',endpoint:'http://127.0.0.1:'+server.address().port,model:'test.model',credentialRef:'test.model.ref',capabilities,requestTimeoutMs:120000,...extra},async()=>'local-fixture-secret');return {provider,requests};
}
async function setup(t,handle,tool,extra={},progress){
 let db;t.after(()=>db?.close());
 const tools=tool?Array.isArray(tool)?tool:[tool]:[];
 const f=await registryFixture(t),p=await providerFixture(t,handle,extra),d=await prepareDispatch(f,f.registry,{outputSchemaId:final.schemaVersion,allowedTools:tools.map(item=>item.name),requestTimeoutMs:p.provider.config.requestTimeoutMs});
 const request=f.storage.request.bind(f.storage);f.storage.request=async(method,input)=>{try{return await request(method,input);}catch(e){t.diagnostic(method+': '+e.message);throw e;}};
 db=new DatabaseSync(join(f.local.dataRoot,'db','devmesh.sqlite'));
 // Protocol fixtures use a longer initial lease to isolate runtime behavior from
 // host load. Production admission still issues the original bounded lease.
 const grant=db.prepare('SELECT * FROM execution_grants WHERE attempt_id=?').get(d.attemptId),permit=JSON.parse(grant.permit_json);permit.expiresAt=new Date(Date.now()+180000).toISOString();db.prepare('UPDATE execution_grants SET expires_at=?,permit_json=? WHERE grant_id=?').run(permit.expiresAt,canonical(permit),grant.grant_id);
 const accepted=await f.storage.request('acceptA2AWork',d.request),[c]=await f.storage.request('claimAcceptedWork',{endpointId:d.delegation.endpointId,workerId:'runtime.test',limit:1}),claim={endpointId:c.endpointId,taskId:c.taskId,workerId:c.workerId,claimToken:c.claimToken};
 const runtime=new AgentRuntime(f.storage,f.content,[p.provider],tools,100000,undefined,progress);
 return {...f,...p,...d,accepted,claim,runtime,db};
}
const schema=z.strictObject({path:z.string().min(1)});
const call={id:'call_1',name:'repo_read',args:'{"path":"README.md"}'};

test('a trusted terminal check failure is retained and ends the role without another model request',async t=>{
 let executions=0;const tool={name:call.name,description:'Read original failed check',schema,effectClass:'READ',stopOnFailure:true,async execute(){executions++;return {state:'FAILED',value:{code:'QUALITY_PIPELINE_FAILED'}};},async query(){assert.fail('Known failure needs no query');}};
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer('',[call]))),tool),result=await f.runtime.execute(f.claim);
 assert.equal(result.state,'failed');assert.equal(result.code,'TOOL_REPORTED_FAILURE');assert.equal(executions,1);assert.equal(f.requests.length,1);assert.equal(f.db.prepare('SELECT state FROM runtime_tool_calls').get().state,'FAILED');assert.equal(f.db.prepare('SELECT state FROM runtime_activations').get().state,'FAILED');assert.equal(f.db.prepare('SELECT count(*) n FROM runtime_results').get().n,0);
});

test('resource planning can validate frozen role tools before dispatching any model request',async t=>{
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer()))),host=await f.storage.request('getExecutionHost',f.claim);
 assert.doesNotThrow(()=>f.runtime.validateRole(host.roleSnapshot));assert.throws(()=>f.runtime.validateRole({...host.roleSnapshot,allowedTools:['missing_tool']}),error=>error.code==='TOOL_NOT_CONFIGURED');assert.equal(f.requests.length,0);
});

test('a proven local failure before runtime admission releases capacity without replaying the original task',async t=>{
 const f=await setup(t,()=>assert.fail('No model may run')),snapshot=await f.storage.request('getAcceptedTaskSnapshot',f.claim),runtime=new AgentRuntime(f.storage,f.content,[]),outcome=await runtime.execute(f.claim);assert.equal(outcome.code,'MODEL_NOT_CONFIGURED');
 await f.storage.request('settleAcceptedWork',{...f.claim,state:'failed',snapshot:{...snapshot,status:{state:'TASK_STATE_FAILED',timestamp:new Date().toISOString()},metadata:{...snapshot.metadata,runtimeError:outcome.code}}});
 const input={principalId:'user_1',runId:f.runId,attemptId:f.attemptId};await assert.rejects(f.storage.request('settleUnstartedRuntimeFailure',{...input,principalId:'other_1'}));const result=await f.storage.request('settleUnstartedRuntimeFailure',input);assert.equal(result.state,'FAILED');assert.deepEqual(await f.storage.request('settleUnstartedRuntimeFailure',input),result);assert.equal(f.db.prepare('SELECT count(*) n FROM role_slots WHERE attempt_id=?').get(f.attemptId).n,0);assert.equal(f.requests.length,0);
});

test('known local runtime failure may settle once, while unknown model cost retains its resource hold',async t=>{
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer('invalid JSON')))),snapshot=await f.storage.request('getAcceptedTaskSnapshot',f.claim),outcome=await f.runtime.execute(f.claim);assert.equal(outcome.state,'failed');
 await f.storage.request('settleAcceptedWork',{...f.claim,state:'failed',snapshot:{...snapshot,status:{state:'TASK_STATE_FAILED',timestamp:new Date().toISOString()},metadata:{...snapshot.metadata,runtimeError:outcome.code}}});const input={principalId:'user_1',runId:f.runId,attemptId:f.attemptId};
 f.db.prepare('UPDATE runtime_activations SET unknown_usage=1').run();await assert.rejects(f.storage.request('settleKnownRuntimeFailure',input),error=>error.code==='RUNTIME_FAILURE_NOT_PROVEN');assert.equal(f.db.prepare('SELECT count(*) n FROM role_slots WHERE attempt_id=?').get(f.attemptId).n,1);f.db.prepare('UPDATE runtime_activations SET unknown_usage=0').run();
 const settled=await f.storage.request('settleKnownRuntimeFailure',input);assert.equal(settled.state,'FAILED');assert.deepEqual(await f.storage.request('settleKnownRuntimeFailure',input),settled);assert.equal(f.requests.length,1);
});

test('collaboration exposes the original final-format failure without response text, replay or candidate success',async t=>{
 const privateText='private-runtime-final-response-marker',wrapped=privateText+'\n```json\n'+JSON.stringify(final)+'\n```';
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer(wrapped)))),scope={principalId:'user_1',runId:f.runId};
 const before=await f.storage.request('getCollaboration',scope);assert.equal(before.works.find(w=>w.attemptId===f.attemptId).failure,undefined);
 const snapshot=await f.storage.request('getAcceptedTaskSnapshot',f.claim),outcome=await f.runtime.execute(f.claim);assert.equal(outcome.state,'failed');assert.equal(outcome.code,'ROLE_OUTPUT_INVALID');
 await f.storage.request('settleAcceptedWork',{...f.claim,state:'failed',snapshot:{...snapshot,status:{state:'TASK_STATE_FAILED',timestamp:new Date().toISOString()},metadata:{...snapshot.metadata,runtimeError:outcome.code}}});
 await f.storage.request('settleKnownRuntimeFailure',{...scope,attemptId:f.attemptId});
 const original={requests:f.requests.length,steps:f.db.prepare('SELECT count(*) n FROM model_steps').get().n,operations:f.db.prepare('SELECT count(*) n FROM operations').get().n,events:f.db.prepare('SELECT count(*) n FROM events').get().n};
 for(let i=0;i<2;i++){
  const view=await f.storage.request('getCollaboration',scope),work=view.works.find(w=>w.attemptId===f.attemptId);
  assert.equal(work.state,'FAILED');assert.deepEqual(work.failure,{code:'ROLE_OUTPUT_INVALID',stage:'execution'});assert.equal(work.savedCommit,undefined);
  assert.equal(JSON.stringify(view).includes(privateText),false);assert.equal(JSON.stringify(view).includes('local-fixture-secret'),false);assert.equal(view.summary.modelCalls,1);
 }
 assert.deepEqual({requests:f.requests.length,steps:f.db.prepare('SELECT count(*) n FROM model_steps').get().n,operations:f.db.prepare('SELECT count(*) n FROM operations').get().n,events:f.db.prepare('SELECT count(*) n FROM events').get().n},original);
 assert.equal(f.requests.length,1);assert.equal(f.db.prepare('SELECT count(*) n FROM runtime_results').get().n,0);assert.equal(f.db.prepare('SELECT count(*) n FROM work_verifications').get().n,0);
});

test('several MCP tools freeze one complete shared connection snapshot within the storage RPC bound',async t=>{
 const snapshot={tools:['x'.repeat(110000)]},tools=['repo_a','repo_b','repo_c'].map(name=>({name,description:name,schema:z.strictObject({}),effectClass:'READ',connection:{source:'mcp',toolName:name,snapshot},execute:async()=>assert.fail('No tool was requested'),query:async()=>assert.fail('No recovery was requested')})),f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer())),tools);
 assert.equal((await f.runtime.execute(f.claim)).state,'completed');const frozen=JSON.parse(f.db.prepare('SELECT config_json FROM runtime_activations').get().config_json);assert.equal(frozen.connectionSnapshots.length,1);assert.deepEqual(frozen.connectionSnapshots[0].value,snapshot);assert.equal(frozen.connections.length,3);assert(Buffer.byteLength(JSON.stringify(frozen))<128*1024);assert.equal(f.requests.length,1);
});

test('native protocol metadata survives durable Runtime history and the complete tool execution loop',async t=>{
 for(const protocol of ['openai-responses','google-generative-ai'])await t.test(protocol,async t=>{
  let executions=0,f;
  const tool={name:call.name,description:'read',schema,effectClass:'READ',async execute(){executions++;assert.equal(f.db.prepare('SELECT state FROM model_steps WHERE step_no=1').get().state,'RESPONDED');return {state:'SUCCEEDED',value:'file body'};},async query(){throw Error('No recovery expected');}};
  const native=protocol==='openai-responses'?
   [{type:'reasoning',id:'rs_fixture',summary:[],encrypted_content:'opaque-runtime-fixture'},{type:'function_call',call_id:call.id,name:call.name,arguments:call.args,status:'completed'}]:
   [{text:'Checking',thoughtSignature:'signed-text-fixture'},{functionCall:{id:call.id,name:call.name,args:JSON.parse(call.args)},thoughtSignature:'signed-call-fixture'}];
  f=await setup(t,(requests,_req,res)=>{
   const first=requests.length===1;
   if(protocol==='openai-responses')res.end(JSON.stringify({id:'resp_fixture',model:'test.model',status:'completed',output:first?native:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(final)}]}]}));
   else res.end(JSON.stringify({responseId:'gemini_fixture',modelVersion:'test.model',candidates:[{content:{role:'model',parts:first?native:[{text:JSON.stringify(final)}]},finishReason:'STOP'}]}));
  },tool,{protocol});
  const result=await f.runtime.execute(f.claim);assert.equal(result.state,'completed',JSON.stringify(result));assert.equal(executions,1);assert.equal(f.requests.length,2);
  if(protocol==='openai-responses')assert.deepEqual(f.requests[1].input.slice(-3,-1),native);
  else assert.deepEqual(f.requests[1].contents.at(-2),{role:'model',parts:native});
 });
});

test('real HTTP loop persists request/response/tool result, freezes config and publishes only a role candidate',async t=>{
 let executions=0,operationId,f;
 const tool={name:'repo_read',description:'Read a file',schema,effectClass:'READ',async execute(id,args){executions++;operationId=id;assert.equal(args.path,'README.md');const rows=f.db.prepare('SELECT state,response_hash FROM runtime_tool_calls').all();assert.equal(rows[0].state,'SENT');assert.ok(rows[0].response_hash);return {state:'SUCCEEDED',value:'read result'};},async query(){throw Error('Query is unnecessary');}};
 f=await setup(t,(rs,_req,res)=>res.end(JSON.stringify(rs.length===1?answer('',[call]):answer())),tool);
 const host=await f.storage.request('getExecutionHost',f.claim),result=await f.runtime.execute(f.claim);assert.equal(result.state,'completed',JSON.stringify(result));assert.equal(executions,1);assert.match(operationId,/^op_/);assert.equal(f.requests.length,2);
 assert.equal(f.requests[1].messages.at(-1).role,'tool');assert.equal(f.requests[1].messages.at(-1).tool_call_id,call.id);
 const session=await f.storage.request('getSession',{principalId:host.principalId,sessionId:result.sessionId});assert.equal(session.lastStepNo,2);
 const a=f.db.prepare('SELECT * FROM runtime_activations').get();assert.equal(a.state,'FINISHED');assert.equal(a.tokens_used,150);assert.equal(a.config_hash,hash(canonical(JSON.parse(a.config_json))));assert.ok(JSON.parse(a.config_json).toolSchemas[0].parameters);
 assert.equal((await f.storage.request('accountRuntimeModel',{activationId:host.activationId,stepNo:2})).tokensUsed,150);
 assert.throws(()=>f.db.prepare('UPDATE runtime_activations SET token_limit=token_limit+1').run(),/RUNTIME_CONFIGURATION_IMMUTABLE/);
 await assert.rejects(f.storage.request('assertRuntimeActivation',{activationId:host.activationId,reservedTokens:1}),e=>e.code==='RUNTIME_NOT_RUNNING');
 await assert.rejects(f.storage.request('markRuntimeToolSent',{activationId:host.activationId,operationId}),e=>e.code==='TOOL_ALREADY_SENT');
 assert.deepEqual(await f.storage.request('publishRuntimeResult',{activationId:host.activationId,stepNo:2,contentHash:result.candidate.sha256,output:final}),result.candidate);
 const bytes=await f.content.readText('user_1',{kind:'artifact',artifactId:result.candidate.artifactId});assert.deepEqual(JSON.parse(bytes),final);
 assert.notEqual((await f.storage.request('getAttempt',{attemptId:f.attemptId})).state,'SUCCEEDED');assert.deepEqual((await f.storage.request('inspect',{})).foreignKeyErrors,[]);
 await assert.rejects(f.storage.request('beginRuntimeActivation',{...f.claim,activationId:host.activationId,principalId:'another.user',sessionId:result.sessionId,configHash:a.config_hash,config:JSON.parse(a.config_json),maxSteps:40,tokenLimit:100000}),e=>e.code==='EXECUTION_HOST_CLAIM_CHANGED');
});
test('all complete tool arguments validate before any call can execute',async t=>{
 let executions=0;const tool={name:call.name,description:'read',schema,effectClass:'READ',async execute(){executions++;return {state:'SUCCEEDED',value:''};},async query(){return {state:'OUTCOME_UNKNOWN'};}};
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer('',[call,{...call,id:'call_2',args:'{"path":'}]))),tool);
 const result=await f.runtime.execute(f.claim);assert.equal(result.code,'TOOL_ARGUMENTS_INVALID');assert.equal(result.state,'failed');assert.equal(executions,0);assert.equal(f.db.prepare('SELECT count(*) n FROM runtime_tool_calls').get().n,0);assert.equal(f.db.prepare('SELECT state FROM model_steps').get().state,'RESPONDED');
});
test('complete response commit failure prevents tool admission and retains model uncertainty',async t=>{
 let executions=0;const tool={name:call.name,description:'read',schema,effectClass:'READ',async execute(){executions++;return {state:'SUCCEEDED',value:''};},async query(){return {state:'OUTCOME_UNKNOWN'};}};
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer('',[call]))),tool);
 f.db.exec("CREATE TRIGGER cut_response BEFORE UPDATE OF response_content_hash ON model_steps WHEN NEW.response_content_hash IS NOT NULL BEGIN SELECT RAISE(ABORT,'disk-cut'); END");
 const result=await f.runtime.execute(f.claim);assert.equal(result.state,'reconcile');assert.equal(executions,0);assert.equal(f.db.prepare('SELECT state FROM model_steps').get().state,'SENT');assert.equal(f.db.prepare('SELECT unknown_usage FROM runtime_activations').get().unknown_usage,1);
});
test('result message survives final acknowledgement failure and repairs operation without query or execution',async t=>{
 let executions=0,queries=0;const tool={name:call.name,description:'write',schema,effectClass:'NONIDEMPOTENT_WRITE',async execute(){executions++;return {state:'SUCCEEDED',value:{written:true}};},async query(){queries++;return {state:'OUTCOME_UNKNOWN'};}};
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer('',[call]))),tool);
 f.db.exec("CREATE TRIGGER cut_tool_ack BEFORE UPDATE OF state ON runtime_tool_calls WHEN NEW.state='SUCCEEDED' BEGIN SELECT RAISE(ABORT,'ack-cut'); END");
 const result=await f.runtime.execute(f.claim);assert.equal(result.state,'reconcile');const host=await f.storage.request('getExecutionHost',f.claim);assert.equal(executions,1);
 f.db.exec('DROP TRIGGER cut_tool_ack');const repaired=await f.runtime.reconcileTool(host,1,call.id,tool.name);assert.equal(repaired.state,'SUCCEEDED');assert.equal(executions,1);assert.equal(queries,0);
});
test('unknown write only queries original operation and cannot be replayed on recovery',async t=>{
 let executions=0,queries=0,known=false,original;const tool={name:call.name,description:'write',schema,effectClass:'NONIDEMPOTENT_WRITE',async execute(id){executions++;original=id;throw Error('connection lost');},async query(id){queries++;assert.equal(id,original);return known?{state:'SUCCEEDED',value:'confirmed by original id'}:{state:'OUTCOME_UNKNOWN'};}};
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer('',[call]))),tool);
 const result=await f.runtime.execute(f.claim);assert.equal(result.state,'reconcile');const host=await f.storage.request('getExecutionHost',f.claim);assert.equal(executions,1);known=true;
 assert.equal((await f.runtime.reconcileTool(host,1,call.id,tool.name)).state,'SUCCEEDED');assert.equal(executions,1);assert.equal(queries,2);
 assert.equal((await f.runtime.execute(f.claim)).code,'RUNTIME_RESUME_REQUIRES_RECONCILIATION');assert.equal(f.requests.length,1);assert.equal(executions,1);
});
test('pause during provider response closes the next tool admission',async t=>{
 let f,executions=0;const tool={name:call.name,description:'read',schema,effectClass:'READ',async execute(){executions++;return {state:'SUCCEEDED',value:''};},async query(){return {state:'OUTCOME_UNKNOWN'};}};
 f=await setup(t,async(_r,_q,res)=>{const run=await f.storage.request('getRun',{runId:f.runId});await f.storage.request('setControlIntent',{meta:meta(f.runId),runId:f.runId,ifMatch:'"r'+run.resourceRevision+'"',action:'pause'});res.end(JSON.stringify(answer('',[call])));},tool);
 const result=await f.runtime.execute(f.claim);assert.equal(result.code,'EXECUTION_PERMIT_INVALID');assert.equal(executions,0);assert.equal(f.db.prepare('SELECT count(*) n FROM runtime_results').get().n,0);
});
test('provider timeout leaves SENT and unknown cost, rather than automatically retrying',async t=>{
 const f=await setup(t,()=>{},undefined,{requestTimeoutMs:50});const result=await f.runtime.execute(f.claim);assert.equal(result.state,'reconcile');assert.equal(result.code,'MODEL_TIMEOUT');assert.ok(f.requests.length<=1,'a timeout never retries; it can precede server receipt');assert.equal(f.db.prepare('SELECT state FROM model_steps').get().state,'SENT');assert.equal(f.db.prepare('SELECT unknown_usage FROM runtime_activations').get().unknown_usage,1);
});
test('token reservation prevents a network call and missing provider has an explicit outcome',async t=>{
 const f=await setup(t,(_r,_q,res)=>res.end(JSON.stringify(answer())));const low=new AgentRuntime(f.storage,f.content,[f.provider],[],1);assert.equal((await low.execute(f.claim)).code,'MODEL_BUDGET_EXCEEDED');assert.equal(f.requests.length,0);
 const missing=new AgentRuntime(f.storage,f.content,[]);assert.equal((await missing.execute(f.claim)).code,'MODEL_NOT_CONFIGURED');
});
test('A2A HTTP acceptance reaches optional consumer and returns durable candidate without business success',async t=>{
 let consumer;t.after(()=>consumer?.stop());const f=await httpFixture(t),p=await providerFixture(t,(_r,_q,res)=>res.end(JSON.stringify(answer())));
 const d=await prepareDispatch(f,f.registry,{outputSchemaId:final.schemaVersion});const db=new DatabaseSync(join(f.local.dataRoot,'db','devmesh.sqlite'));try{const g=db.prepare('SELECT * FROM execution_grants WHERE attempt_id=?').get(d.attemptId),permit=JSON.parse(g.permit_json);permit.expiresAt=new Date(Date.now()+180000).toISOString();db.prepare('UPDATE execution_grants SET expires_at=?,permit_json=? WHERE grant_id=?').run(permit.expiresAt,canonical(permit),g.grant_id);}finally{db.close();}consumer=new RuntimeConsumer(f.storage,new AgentRuntime(f.storage,f.content,[p.provider]),['builtin.developer'],'runtime.http');await consumer.start();
 const accepted=await f.client.sendMessage(d.params);let task;for(let i=0;i<150;i++){task=await f.client.getTask({id:accepted.id});if(task.status?.state===3)break;await delay(20);}
 assert.equal(task.status.state,3);assert.equal(task.artifacts.length,1);assert.equal(p.requests.length,1);assert.notEqual((await f.storage.request('getAttempt',{attemptId:d.attemptId})).state,'SUCCEEDED');
 await consumer.stop();
});

function streamAnswer(res,value){res.setHeader('content-type','text/event-stream');const choice=value.choices[0],delta={role:'assistant',content:choice.message.content,...(choice.message.tool_calls.length?{tool_calls:choice.message.tool_calls.map((tool,index)=>({...tool,index}))}:{})};res.end('data: '+JSON.stringify({id:value.id,model:value.model,choices:[{index:0,delta,finish_reason:choice.finish_reason}],usage:value.usage})+'\n\ndata: [DONE]\n\n');}

test('actual SSE runtime progress is separate from durable seq and tools follow the saved complete response',async t=>{
 const frames=[];let executions=0,f;
 const tool={name:call.name,description:'read',schema,effectClass:'READ',async execute(){executions++;assert.equal(f.db.prepare('SELECT state FROM model_steps WHERE step_no=1').get().state,'RESPONDED');assert.equal(frames.at(-1).state,'persisted');return {state:'SUCCEEDED',value:'read'};},async query(){throw Error('No query expected');}};
 f=await setup(t,(rs,_req,res)=>streamAnswer(res,rs.length===1?answer('只读临时进展',[call]):answer()),tool,{responseMode:'sse'},frame=>{assert.equal(frame.runId,f.runId);assert.equal(frame.projectId,f.projectId);assert.equal(Object.hasOwn(frame,'seq'),false);frames.push(frame);});
 const result=await f.runtime.execute(f.claim);assert.equal(result.state,'completed',JSON.stringify(result));assert.equal(executions,1);assert.equal(f.requests.length,2);assert.equal(frames.filter(frame=>frame.state==='started').length,2);assert.equal(frames.filter(frame=>frame.state==='persisted').length,2);assert.equal(frames.filter(frame=>frame.state==='interrupted').length,0);assert.equal(frames.some(frame=>frame.text?.includes('README.md')),false);assert.equal(JSON.parse(f.db.prepare('SELECT config_json FROM runtime_activations').get().config_json).provider.responseMode,'sse');
});

test('SSE response persistence failure interrupts display and admits no tool',async t=>{
 const frames=[];let executions=0;const tool={name:call.name,description:'read',schema,effectClass:'READ',async execute(){executions++;return {state:'SUCCEEDED',value:''};},async query(){return {state:'OUTCOME_UNKNOWN'};}};
 const f=await setup(t,(_rs,_req,res)=>streamAnswer(res,answer('临时但未保存',[call])),tool,{responseMode:'sse'},frame=>frames.push(frame));f.db.exec("CREATE TRIGGER cut_sse_response BEFORE UPDATE OF response_content_hash ON model_steps WHEN NEW.response_content_hash IS NOT NULL BEGIN SELECT RAISE(ABORT,'sse-disk-cut'); END");
 const result=await f.runtime.execute(f.claim);assert.equal(result.state,'reconcile');assert.equal(executions,0);assert.equal(f.requests.length,1);assert.equal(frames.at(-1).state,'interrupted');assert.equal(frames.some(frame=>frame.state==='persisted'),false);assert.equal(f.db.prepare('SELECT state FROM model_steps').get().state,'SENT');assert.equal(f.db.prepare('SELECT unknown_usage FROM runtime_activations').get().unknown_usage,1);
});
