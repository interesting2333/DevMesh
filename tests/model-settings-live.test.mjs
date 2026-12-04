import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {modelSettingsPlatform,streamModelReply} from './fixtures/model-settings-live.mjs';

const meta=scopeId=>({principalId:'user_1',scopeId,idempotencyKey:randomUUID()});
async function submit(f,text){
 const created=await f.server.services.local.storage.request('createConversation',{meta:meta('conversations.create'),body:{clientConversationId:randomUUID()}}),id=created.result.conversationId;
 await f.server.services.local.storage.request('appendConversationMessage',{meta:meta(id),conversationId:id,body:{clientMessageId:randomUUID(),text,attachmentIds:[],executionMode:'PLAN'}});return id;
}
async function reply(f,id){
 for(let attempt=0;attempt<100;attempt++){
  const value=await f.server.services.local.storage.request('getConversation',{principalId:'user_1',conversationId:id});
  const message=value.messages.find(m=>m.role==='assistant');if(message)return message.text;
  if(['BLOCKED','UNKNOWN'].includes(value.conversation.state))assert.fail(JSON.stringify(value));
  await new Promise(resolve=>setTimeout(resolve,50));
 }assert.fail('No saved assistant reply');
}

test('draft probes do not save; the first save applies immediately, and a later save preserves an in-flight Provider and key',{timeout:120000},async t=>{
 const started=Promise.withResolvers(),release=Promise.withResolvers();t.after(()=>release.resolve());
 const f=await modelSettingsPlatform(t,async(record,response)=>{if(record.body.model==='model-a'){started.resolve();await release.promise;}streamModelReply(record,response,'reply '+record.body.model);});
 assert.equal((await f.call('/conversation-capabilities')).body.model,false);
 const connection={providerId:'proxy',protocol:'openai-completions',endpoint:f.endpoint,apiKey:'key-a'},body={...connection,model:'model-a'};
 const probe=await f.call('/settings/model:test',connection);assert.equal(probe.status,200);assert.equal(probe.body.ok,true);assert.equal((await f.call('/settings/model')).body.configured,false);
 assert.deepEqual((await f.call('/settings/model:models',connection)).body.models,['model-a','model-b']);
 const saved=await f.call('/settings/model',body,'PUT');assert.equal(saved.body.applied,true);assert.equal(JSON.stringify(saved.body).includes('key-a'),false);assert.equal((await f.call('/conversation-capabilities')).body.model,true);
 const first=await submit(f,'hello A');await started.promise;
 const switched=await f.call('/settings/model',{...body,model:'model-b',apiKey:'key-b'},'PUT');assert.equal(switched.body.applied,true);release.resolve();
 assert.equal(await reply(f,first),'reply model-a');const second=await submit(f,'hello B');assert.equal(await reply(f,second),'reply model-b');
 const requests=f.records.filter(r=>r.body);assert.deepEqual(requests.map(r=>[r.body.model,r.key]),[['model-a','Bearer key-a'],['model-b','Bearer key-b']]);
 const origin=await f.restart();const capability=await fetch(origin+'/api/v1/conversation-capabilities');assert.equal((await capability.json()).model,true);
});
