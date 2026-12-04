import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {modelSettingsPlatform} from './fixtures/model-settings-live.mjs';

test('message model choices persist per conversation and replay their original selection without changing the default',{timeout:120000},async t=>{
 const f=await modelSettingsPlatform(t,(record,response)=>{
  response.setHeader('content-type','text/event-stream');const frame=choice=>'data: '+JSON.stringify({id:'gateway_reply',model:'gateway/'+record.body.model,choices:[choice]})+'\n\n';
  response.end(frame({index:0,delta:{role:'assistant',content:JSON.stringify({reply:'reply '+record.body.model,intent:'QUERY',action:'NONE',goal:'',planOnly:false,answers:[]})}})+frame({index:0,delta:{},finish_reason:'stop'})+'data: [DONE]\n\n');
 });
 const connection={providerId:'proxy',protocol:'openai-completions',endpoint:f.endpoint,model:'model-a',apiKey:'synthetic-choice-key'};
 assert.equal((await f.call('/settings/model',connection,'PUT')).body.applied,true);const settings=(await f.call('/settings/model')).body;
 const create=async()=>{const response=await fetch(f.origin+'/api/v1/conversations',{method:'POST',headers:{'content-type':'application/json','idempotency-key':randomUUID()},body:JSON.stringify({clientConversationId:randomUUID()})});return (await response.json()).result.conversationId;};
 const send=async(id,selection,key=randomUUID(),clientMessageId=randomUUID(),text='hello')=>{const response=await fetch(f.origin+'/api/v1/conversations/'+id+'/messages',{method:'POST',headers:{'content-type':'application/json','idempotency-key':key},body:JSON.stringify({clientMessageId,text,attachmentIds:[],executionMode:'PLAN',...(selection!==undefined?{modelSelection:selection}:{})})});return {status:response.status,body:await response.json(),key,clientMessageId};};
 const wait=async(id,count)=>{for(let n=0;n<100;n++){const response=await f.call('/conversations/'+id);if(response.body.messages.filter(m=>m.role==='assistant').length===count)return response.body;await new Promise(resolve=>setTimeout(resolve,50));}assert.fail('No assistant response');};
 const id=await create(),choice={model:'model-b',connectionRevision:settings.connectionRevision},first=await send(id,choice);assert.equal(first.status,202);const view=await wait(id,1);assert.deepEqual(view.conversation.modelSelection,choice);
 const db=new DatabaseSync(join(f.options.dataRoot,'db','devmesh.sqlite'),{readOnly:true});try{const row=db.prepare('SELECT request_json,raw_response_json FROM conversation_turns WHERE conversation_id=?').get(id);assert.equal(JSON.parse(row.request_json).provider.model,'model-b');const reported=JSON.parse(row.raw_response_json);assert.equal(reported.model,'model-b');assert.equal(reported.resolvedModel,'gateway/model-b');}finally{db.close();}
 assert.equal((await f.call('/settings/model')).body.model,'model-a');const before=f.records.length,replay=await send(id,choice,first.key,first.clientMessageId);assert.deepEqual(replay.body,first.body);assert.equal(f.records.length,before);
 await send(id,undefined);await wait(id,2);assert.deepEqual(f.records.filter(record=>record.body).map(record=>record.body.model),['model-b','model-b']);
 const other=await create();await send(other,undefined);await wait(other,1);assert.equal(f.records.filter(record=>record.body).at(-1).body.model,'model-a');
 const wrong=await send(id,{...choice,connectionRevision:'stale-connection'});assert.equal(wrong.status,409);assert.equal(wrong.body.error.code,'MODEL_SELECTION_UNAVAILABLE');
 await f.call('/settings/model',{...connection,apiKey:'new-fixture-key'},'PUT');
 const repeated=await send(id,choice,first.key,first.clientMessageId);assert.equal(repeated.status,202);assert.deepEqual(repeated.body,first.body);
 const stale=await send(id,undefined);assert.equal(stale.status,409);
 await send(id,null);await wait(id,3);assert.equal(f.records.filter(record=>record.body).at(-1).body.model,'model-a');
});
