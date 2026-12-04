import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createModelProvider,providerConfigSchema,assistantMessage} from '../packages/agent-runtime/dist/index.mjs';

const capabilities={revision:'protocol.fixture',contextTokens:65536,maxOutputTokens:4096,toolCalls:true,structuredOutput:'json-object',tokenCounting:'utf8-conservative-v1',reasoningMode:'disabled',verification:'DECLARED'};
const request={messages:[{role:'system',content:'Return JSON.'},{role:'user',content:'你好'}],tools:[],maxOutputTokens:1024,jsonOutput:true};
const tool={name:'repo_read',description:'Read a file',parameters:{type:'object',properties:{path:{type:'string'}},required:['path']}};
const frame=value=>'event: '+value.type+'\r\ndata: '+JSON.stringify(value)+'\r\n\r\n';
const response=(output=[{type:'message',role:'assistant',content:[{type:'output_text',text:'{"ok":true}'}]}],extra={})=>({id:'resp_fixture',model:'fixture-model',status:'completed',output,usage:{input_tokens:12,output_tokens:5},...extra});
const anthropic=(content=[{type:'text',text:'{"ok":true}'}],extra={})=>({id:'msg_fixture',type:'message',role:'assistant',model:'fixture-model',content,stop_reason:'end_turn',usage:{input_tokens:12,output_tokens:5},...extra});
async function fixture(t,protocol,handle,extra={}){
 const records=[],server=createServer(async(req,res)=>{let text='';for await(const chunk of req)text+=chunk;records.push({path:req.url,headers:req.headers,body:JSON.parse(text)});await handle(req,res,records);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const config={providerId:'protocol-fixture',protocol,endpoint:'http://127.0.0.1:'+server.address().port+'/v1',model:'fixture-model',credentialRef:'fixture.key',capabilities,requestTimeoutMs:3000,connectTimeoutMs:2000,...extra};
 return {records,config,provider:createModelProvider(config,async()=>'synthetic-key')};
}

test('factory keeps absent protocol absent and explicit generic Chat excludes vendor-only parameters',async t=>{
 const f=await fixture(t,'openai-completions',(_req,res)=>{res.end(JSON.stringify({id:'chat_fixture',model:'fixture-model',choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:'{}'}}]}));});
 const legacy={...f.config};delete legacy.protocol;assert.equal(Object.hasOwn(providerConfigSchema.parse(legacy),'protocol'),false);
 assert.equal((await f.provider.complete(request)).content,'{}');assert.equal(f.records[0].path,'/v1/chat/completions');assert.equal(Object.hasOwn(f.records[0].body,'thinking'),false);assert.equal(f.records[0].headers.authorization,'Bearer synthetic-key');
 const deepseek=createModelProvider({...f.config,providerId:'deepseek'},async()=>'synthetic-key');await deepseek.complete(request);assert.deepEqual(f.records[1].body.thinking,{type:'disabled'});
 assert.throws(()=>createModelProvider({...f.config,protocol:'invented'},async()=>'synthetic-key'));
});

test('Responses converts tool history, structured output and native token usage over actual HTTP',async t=>{
 const f=await fixture(t,'openai-responses',(_req,res)=>res.end(JSON.stringify(response([{type:'function_call',call_id:'call_new',name:'repo_read',arguments:'{"path":"README.md"}',status:'completed'}]))));
 const value=await f.provider.complete({...request,tools:[tool],messages:[...request.messages,{role:'assistant',content:null,toolCalls:[{id:'call_old',name:'repo_read',arguments:'{"path":"old.md"}'}]},{role:'tool',toolCallId:'call_old',content:'old contents'}]});
 assert.equal(f.records[0].path,'/v1/responses');const {body,headers}=f.records[0];assert.equal(headers.authorization,'Bearer synthetic-key');assert.equal(body.store,false);assert.equal(body.max_output_tokens,1024);assert.deepEqual(body.text,{format:{type:'json_object'}});assert.equal(body.tools[0].type,'function');assert.equal(body.tools[0].name,'repo_read');assert.equal(body.input[2].type,'function_call');assert.equal(body.input[3].type,'function_call_output');assert.equal(body.input[3].call_id,'call_old');assert.equal(Object.hasOwn(body,'messages'),false);assert.equal(Object.hasOwn(body,'thinking'),false);
 assert.deepEqual(value.toolCalls,[{id:'call_new',name:'repo_read',arguments:'{"path":"README.md"}'}]);assert.equal(value.finishReason,'tool_calls');assert.deepEqual(value.usage,{inputTokens:12,outputTokens:5,source:'provider'});
});

test('Responses streams text and complete function arguments using response.completed, without DONE',async t=>{
 const emitted=Promise.withResolvers(),release=Promise.withResolvers();t.after(()=>release.resolve());
 const output=[{type:'message',role:'assistant',content:[{type:'output_text',text:'中文 🧪'}]},{type:'function_call',call_id:'call_new',name:'repo_read',arguments:'{"path":"README.md"}',status:'completed'}];
 const f=await fixture(t,'openai-responses',async(_req,res)=>{res.setHeader('content-type','text/event-stream');res.write(frame({type:'response.created',response:{id:'resp_fixture',model:'fixture-model'}})+frame({type:'response.output_text.delta',delta:'中文 🧪'}));await release.promise;res.end(frame({type:'response.output_item.added',item:{id:'fc_1',type:'function_call',name:'repo_read',arguments:''}})+frame({type:'response.function_call_arguments.delta',item_id:'fc_1',delta:'{"path":'})+frame({type:'response.function_call_arguments.delta',item_id:'fc_1',delta:'"README.md"}'})+frame({type:'response.completed',response:response(output)}));},{responseMode:'sse'});
 const texts=[],progress=[];let settled=false;const pending=f.provider.complete({...request,tools:[tool]},undefined,text=>{texts.push(text);emitted.resolve();},value=>progress.push(value)).finally(()=>{settled=true;});await emitted.promise;assert.equal(settled,false);release.resolve();const value=await pending;
 assert.deepEqual(texts,['中文 🧪']);assert.equal(value.content,'中文 🧪');assert.equal(value.toolCalls[0].arguments,'{"path":"README.md"}');assert.deepEqual(progress.at(-1),{name:'repo_read',argumentChars:20});assert.equal(f.records[0].body.stream,true);
});

test('Responses replays persisted encrypted reasoning and ordered native output on the next tool turn',async t=>{
 for(const responseMode of ['json','sse']){
  const output=[{type:'reasoning',id:'rs_fixture',summary:[],encrypted_content:'opaque-encrypted-fixture'},
   {type:'message',id:'msg_fixture',role:'assistant',phase:'commentary',status:'completed',content:[{type:'output_text',text:'Reading'}]},
   {type:'function_call',id:'fc_fixture',call_id:'call_read',name:'repo_read',arguments:'{"path":"README.md"}',status:'completed'}];
  const f=await fixture(t,'openai-responses',(_req,res,records)=>{
   const value=response(records.length===1?output:undefined);
   if(responseMode==='json')res.end(JSON.stringify(value));
   else{res.setHeader('content-type','text/event-stream');res.end(frame({type:'response.created',response:{id:value.id,model:value.model}})+frame({type:'response.completed',response:value}));}
  },{responseMode});
  const first=await f.provider.complete({...request,tools:[tool]});
  const persisted=JSON.parse(JSON.stringify(first));
  await f.provider.complete({...request,tools:[tool],messages:[...request.messages,assistantMessage(persisted),{role:'tool',toolCallId:'call_read',content:'file body'}]});
  assert.deepEqual(f.records[0].body.include,['reasoning.encrypted_content']);
  assert.deepEqual(f.records[1].body.input.slice(2,-1),output);
  assert.deepEqual(f.records[1].body.input.at(-1),{type:'function_call_output',call_id:'call_read',output:'file body'});
  const count=f.records.length,other=createModelProvider({...f.config,protocol:'openai-completions'},async()=>'synthetic-key');
  await assert.rejects(other.complete({...request,messages:[...request.messages,assistantMessage(persisted)]}),e=>e.code==='MODEL_PROTOCOL_STATE_MISMATCH'&&e.outcome==='not-sent');
  assert.equal(f.records.length,count);
 }
});

test('Responses rejects missing terminal, identity drift, unsupported server tools and oversized streams',async t=>{
 for(const [name,frames,code,extra] of [
  ['missing terminal',frame({type:'response.created',response:{id:'resp_fixture',model:'fixture-model'}}),'MODEL_STREAM_INCOMPLETE',{}],
  ['changed id',frame({type:'response.created',response:{id:'resp_fixture',model:'fixture-model'}})+frame({type:'response.completed',response:response(undefined,{id:'different'})}),'MODEL_STREAM_ID_MISMATCH',{}],
  ['server tool',frame({type:'response.created',response:{id:'resp_fixture',model:'fixture-model'}})+frame({type:'response.output_item.added',item:{id:'server1',type:'web_search_call'}}),'MODEL_STREAM_UNSUPPORTED_DELTA',{}],
  ['oversized',frame({type:'response.created',response:{id:'resp_fixture',model:'fixture-model'}})+frame({type:'response.output_text.delta',delta:'x'.repeat(2048)}),'MODEL_RESPONSE_TOO_LARGE',{maximumResponseBytes:1024}]
 ]){
  const f=await fixture(t,'openai-responses',(_req,res)=>{res.setHeader('content-type','text/event-stream');res.end(frames);},{responseMode:'sse',...extra});await assert.rejects(f.provider.complete(request),e=>e.code===code&&e.outcome==='unknown',name);assert.equal(f.records.length,1);
 }
});

test('Responses preserves incomplete and refusal outcomes and rejects wrong models',async t=>{
 let raw=response(undefined,{status:'incomplete',incomplete_details:{reason:'max_output_tokens'}});const f=await fixture(t,'openai-responses',(_req,res)=>res.end(JSON.stringify(raw)));
 assert.equal((await f.provider.complete(request)).finishReason,'length');raw=response([{type:'message',role:'assistant',content:[{type:'refusal',refusal:'private refusal'}]}]);const refused=await f.provider.complete(request);assert.equal(refused.finishReason,'content_filter');assert.equal(refused.content,'');raw=response(undefined,{model:'wrong'});await assert.rejects(f.provider.complete(request),e=>e.code==='MODEL_ID_MISMATCH');
});

test('dated model aliases keep the actual returned model for audit and reject unrelated models',async t=>{
 for(const protocol of ['openai-completions','openai-responses','anthropic-messages']){
  for(const responseMode of ['json','sse']){
   const actual='fixture-model-2026-10-01';let model=actual;
   const f=await fixture(t,protocol,(_req,res)=>{
    const raw=protocol==='openai-responses'?response(undefined,{model}):protocol==='anthropic-messages'?anthropic(undefined,{model}):{id:'chat_fixture',model,choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:'{}'}}]};
    if(responseMode==='json'){res.end(JSON.stringify(raw));return;}
    res.setHeader('content-type','text/event-stream');
    if(protocol==='openai-responses')res.end(frame({type:'response.created',response:{id:'resp_fixture',model}})+frame({type:'response.completed',response:raw}));
    else if(protocol==='anthropic-messages')res.end(anthropicStream().replaceAll('fixture-model',model));
    else res.end('data: '+JSON.stringify({id:'chat_fixture',model,choices:[{index:0,delta:{content:'{}'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
   },{responseMode,capabilities:{...capabilities,structuredOutput:protocol==='anthropic-messages'?'text-json':'json-object'}});
   const value=await f.provider.complete({...request,jsonOutput:protocol!=='anthropic-messages'});assert.equal(value.model,'fixture-model');assert.equal(value.resolvedModel,actual);
   model='unrelated-2026-10-01';await assert.rejects(f.provider.complete({...request,jsonOutput:protocol!=='anthropic-messages'}),e=>e.code==='MODEL_ID_MISMATCH',protocol+' '+responseMode);
  }
 }
});

test('Anthropic converts system, tools and grouped results with x-api-key, without unsupported JSON mode',async t=>{
 const f=await fixture(t,'anthropic-messages',(_req,res)=>res.end(JSON.stringify(anthropic([{type:'tool_use',id:'call_new',name:'repo_read',input:{path:'README.md'}}],{stop_reason:'tool_use'}))),{capabilities:{...capabilities,structuredOutput:'text-json'}});
 const value=await f.provider.complete({...request,jsonOutput:false,tools:[tool],messages:[...request.messages,{role:'assistant',content:'read',toolCalls:[{id:'call_old',name:'repo_read',arguments:'{"path":"old.md"}'}]},{role:'tool',toolCallId:'call_old',content:'old contents'},{role:'user',content:'continue'}]});
 const {body,headers,path}=f.records[0];assert.equal(path,'/v1/messages');assert.equal(headers['x-api-key'],'synthetic-key');assert.equal(headers['anthropic-version'],'2023-06-01');assert.equal(headers.authorization,undefined);assert.equal(body.system,'Return JSON.');assert.equal(body.max_tokens,1024);assert.equal(body.messages[1].content[1].type,'tool_use');assert.equal(body.messages[2].content[0].type,'tool_result');assert.equal(body.messages[2].content[1].text,'continue');assert.equal(body.tools[0].input_schema.type,'object');assert.equal(Object.hasOwn(body,'response_format'),false);assert.equal(value.finishReason,'tool_calls');assert.deepEqual(value.toolCalls,[{id:'call_new',name:'repo_read',arguments:'{"path":"README.md"}'}]);
 const count=f.records.length;await assert.rejects(f.provider.complete(request),e=>e.code==='MODEL_JSON_CAPABILITY_UNAVAILABLE'&&e.outcome==='not-sent');assert.equal(f.records.length,count);
});

function anthropicStream({terminal=true,toolResult=false}={}){
 const content=toolResult?{type:'tool_use',id:'call_new',name:'repo_read',input:{}}:{type:'text',text:''},delta=toolResult?{type:'input_json_delta',partial_json:'{"path":"README.md"}'}:{type:'text_delta',text:'中文 🧪'};
 return frame({type:'message_start',message:anthropic([], {stop_reason:null,usage:{input_tokens:12,output_tokens:0}})})+frame({type:'content_block_start',index:0,content_block:content})+frame({type:'content_block_delta',index:0,delta})+frame({type:'content_block_stop',index:0})+frame({type:'message_delta',delta:{stop_reason:toolResult?'tool_use':'end_turn',stop_sequence:null},usage:{output_tokens:5}})+(terminal?frame({type:'message_stop'}):'');
}
test('Anthropic SSE finishes only at message_stop and collects final tool input without displaying it',async t=>{
 for(const toolResult of [false,true]){
  const f=await fixture(t,'anthropic-messages',(_req,res)=>{res.setHeader('content-type','text/event-stream');res.end(anthropicStream({toolResult}));},{responseMode:'sse',capabilities:{...capabilities,structuredOutput:'text-json'}}),texts=[],progress=[];
  const value=await f.provider.complete({...request,jsonOutput:false,tools:toolResult?[tool]:[]},undefined,text=>texts.push(text),value=>progress.push(value));assert.deepEqual(texts,toolResult?[]:['中文 🧪']);assert.equal(value.finishReason,toolResult?'tool_calls':'stop');assert.deepEqual(value.usage,{inputTokens:12,outputTokens:5,source:'provider'});if(toolResult){assert.equal(value.toolCalls[0].arguments,'{"path":"README.md"}');assert.equal(progress.at(-1).argumentChars,20);}
 }
 const f=await fixture(t,'anthropic-messages',(_req,res)=>{res.setHeader('content-type','text/event-stream');res.end(anthropicStream({terminal:false}));},{responseMode:'sse',capabilities:{...capabilities,structuredOutput:'text-json'}});await assert.rejects(f.provider.complete({...request,jsonOutput:false}),e=>e.code==='MODEL_STREAM_INCOMPLETE'&&e.outcome==='unknown');assert.equal(f.records.length,1);
});

test('new protocol transport retains abort, timeout, HTTP auth classification and redirect refusal',async t=>{
 let mode='auth';const f=await fixture(t,'openai-responses',(_req,res)=>{if(mode==='auth'){res.writeHead(401);res.end('synthetic-key should never escape');}else if(mode==='redirect'){res.writeHead(307,{location:'http://127.0.0.1:1/leak'});res.end();}},{requestTimeoutMs:50});
 await assert.rejects(f.provider.complete(request),e=>e.code==='MODEL_AUTH_REQUIRED'&&e.outcome==='known-failed'&&!e.message.includes('synthetic-key'));mode='redirect';await assert.rejects(f.provider.complete(request),e=>e.code==='MODEL_TRANSPORT_FAILURE'&&e.outcome==='unknown');mode='hang';await assert.rejects(f.provider.complete(request),e=>e.code==='MODEL_TIMEOUT'&&e.outcome==='unknown');
 const controller=new AbortController();controller.abort();const count=f.records.length;await assert.rejects(f.provider.complete(request,controller.signal),e=>e.code==='MODEL_ABORTED'&&e.outcome==='not-sent');assert.equal(f.records.length,count);
});
