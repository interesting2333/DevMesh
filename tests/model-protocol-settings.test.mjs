import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inputFixture} from './fixtures/input-data.mjs';
import {createModelSettingsStore} from '../packages/input-api/dist/index.mjs';
import {modelProtocols,modelId,preparationProfile} from '../packages/contracts/dist/index.js';
import {roleConfigSchema} from '../packages/agent-runtime/dist/index.mjs';

async function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'devmesh-protocol-')),requests=[];
 const server=createServer((req,res)=>{requests.push({path:req.url,headers:req.headers});res.setHeader('content-type','application/json');const model='vendor/model:tag';res.end(JSON.stringify(req.url.endsWith('/api/tags')?{models:[{name:model}]}:{data:[{id:model}],models:[{name:'models/'+model,supportedGenerationMethods:['generateContent']},{name:'models/embedding',supportedGenerationMethods:['embedContent']}]}));});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});});
 const f=await inputFixture(t,{settingsRoot:root});
 const send=(path,body,method='POST')=>f.call('/settings/model'+path,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 return {root,requests,f,send,endpoint:`http://127.0.0.1:${server.address().port}/proxy/v1`};
}

test('all five protocols persist and drive discovery and saved connection authentication',async t=>{
 const h=await fixture(t);
 for(const {id:protocol} of modelProtocols){
  const body={providerId:'proxy',protocol,endpoint:h.endpoint,model:'vendor/model:tag',...(protocol==='ollama'?{}:{apiKey:'synthetic-secret'})};
  const listed=await h.send(':models',{providerId:body.providerId,protocol,endpoint:body.endpoint,...(body.apiKey?{apiKey:body.apiKey}:{})});assert.equal(listed.response.status,200);assert.deepEqual(listed.body.models,['vendor/model:tag']);
  const saved=await h.send('',body,'PUT');assert.equal(saved.response.status,200,JSON.stringify(saved.body));assert.equal(saved.body.protocol,protocol);assert.equal(saved.body.configured,true);assert.equal(saved.body.hasApiKey,protocol!=='ollama');
  assert.equal((await h.f.call('/settings/model')).body.protocol,protocol);
  assert.equal((await h.f.call('/settings/model:test',{method:'POST'})).body.ok,true);
  const runtime=await createModelSettingsStore(h.root).readForRuntime();assert.equal(runtime.settings.protocol,protocol);assert.equal(runtime.apiKey,protocol==='ollama'?'':'synthetic-secret');
  for(const request of h.requests.slice(-2)){
   assert.equal(request.path,h.endpoint.replace(/^https?:\/\/[^/]+/,'')+(protocol==='ollama'?'/api/tags':protocol==='anthropic-messages'?'/models?limit=1000':protocol==='google-generative-ai'?'/models?pageSize=1000':'/models'));
   if(protocol==='anthropic-messages'){assert.equal(request.headers['x-api-key'],'synthetic-secret');assert.equal(request.headers['anthropic-version'],'2023-06-01');assert.equal(request.headers.authorization,undefined);}
   else if(protocol==='google-generative-ai'){assert.equal(request.headers['x-goog-api-key'],'synthetic-secret');assert.equal(request.headers.authorization,undefined);}
   else assert.equal(request.headers.authorization,protocol==='ollama'?undefined:'Bearer synthetic-secret');
  }
  assert.equal(JSON.stringify(saved.body).includes('synthetic-secret'),false);
 }
 assert.equal(existsSync(join(h.root,'model-secret.json')),false);
});

test('protocol and address changes cannot inherit secrets on discovery or save',async t=>{
 const h=await fixture(t),original={providerId:'proxy',protocol:'openai-completions',endpoint:h.endpoint,model:'test-model',apiKey:'original-secret'};
 assert.equal((await h.send('',original,'PUT')).response.status,200);
 const before=readFileSync(join(h.root,'model.json'),'utf8'),secret=readFileSync(join(h.root,'model-secret.json'),'utf8');
 for(const patch of [{protocol:'anthropic-messages'},{providerId:'another'},{endpoint:h.endpoint+'/another'}]){
  const body={...original,...patch};delete body.apiKey;
  for(const [suffix,method] of [[':models','POST'],['','PUT']]){const value={...body};if(suffix)delete value.model;const result=await h.send(suffix,value,method);assert.equal(result.response.status,422);assert.equal(result.body.error.code,'MODEL_KEY_REQUIRED');}
 }
 assert.equal(h.requests.length,0);assert.equal(readFileSync(join(h.root,'model.json'),'utf8'),before);assert.equal(readFileSync(join(h.root,'model-secret.json'),'utf8'),secret);
 const bad=await h.send('',{...original,protocol:'invented'},'PUT');assert.equal(bad.response.status,422);
 const kept={...original,model:'vendor/model:tag'};delete kept.apiKey;assert.equal((await h.send('',kept,'PUT')).response.status,200);
});

test('namespaced model IDs have consistent bounded validation in profiles and role snapshots',()=>{
 for(const value of ['qwen3:8b','vendor/model-v1','models/gemini-pro','org/model:latest'])assert.equal(modelId.safeParse(value).success,true);
 for(const value of ['<script>','bad name','x'.repeat(129),'bad?key','bad#key',''])assert.equal(modelId.safeParse(value).success,false);
 assert.equal(preparationProfile.safeParse({providerId:'test',model:'qwen3:8b',promptHash:'a'.repeat(64),providerHash:'b'.repeat(64),maxOutputTokens:100,tokenLimit:1000,maxInputBytes:1024}).success,true);
 assert.equal(roleConfigSchema.safeParse({role:'developer',revision:'v1',provider:'test',model:'qwen3:8b',promptArtifactId:'artifact_prompt',outputSchemaId:'devmesh.development-result.v1',allowedTools:[],maxSteps:1,contextLimitTokens:1024,outputReserveTokens:100,requestTimeoutMs:1000,maxReadOnlyRetries:0}).success,true);
});
