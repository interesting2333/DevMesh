import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createModelProvider,assistantMessage} from '../packages/agent-runtime/dist/index.mjs';

const capabilities={revision:'fixture.v1',contextTokens:65536,maxOutputTokens:4096,toolCalls:true,structuredOutput:'json-object',tokenCounting:'utf8-conservative-v1',reasoningMode:'disabled',verification:'DECLARED'};
const request={messages:[{role:'system',content:'Return JSON.'},{role:'user',content:'检查资料'}],tools:[{name:'read_file',description:'Read a file',parameters:{type:'object',properties:{path:{type:'string'}},required:['path'],additionalProperties:false}}],maxOutputTokens:1024,jsonOutput:true};
const opts={timeout:20000};
async function fixture(t,protocol,handler,extra={}){
 const records=[],server=createServer(async(req,res)=>{let text='';for await(const chunk of req)text+=chunk;records.push({url:req.url,headers:req.headers,body:JSON.parse(text)});handler(req,res,records.length);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const config={providerId:'protocol.fixture',protocol,endpoint:`http://127.0.0.1:${server.address().port}${protocol==='google-generative-ai'?'/v1beta':''}`,model:protocol==='ollama'?'qwen3:latest':'gemini-fixture',credentialRef:'fixture.key',capabilities,requestTimeoutMs:3000,...extra};
 return {records,provider:createModelProvider(config,async()=>protocol==='ollama'?undefined:'fake-protocol-key'),config};
}
const sse=value=>'data: '+JSON.stringify(value)+'\n\n';
const googleReply=(parts=[{text:'{"ok":true}'}],extra={})=>({responseId:'gemini_reply_1',modelVersion:'gemini-fixture-2026-11',candidates:[{index:0,content:{role:'model',parts},finishReason:'STOP'}],usageMetadata:{promptTokenCount:11,candidatesTokenCount:7,thoughtsTokenCount:3},...extra});
const ollamaReply=(extra={})=>({model:'qwen3:latest',created_at:'2026-12-02T00:00:00Z',message:{role:'assistant',content:'{"ok":true}'},done:true,done_reason:'stop',prompt_eval_count:11,eval_count:7,...extra});

test('Gemini sends native model path, system and tool schemas with header authentication; snapshot model versions remain usable',opts,async t=>{
 const f=await fixture(t,'google-generative-ai',(_req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(googleReply()));},{model:'models/gemini-fixture'});
 const value=await f.provider.complete(request),sent=f.records[0];
 assert.equal(sent.url,'/v1beta/models/gemini-fixture:generateContent');assert.equal(sent.headers['x-goog-api-key'],'fake-protocol-key');assert.equal(sent.headers.authorization,undefined);
 assert.deepEqual(sent.body.systemInstruction,{parts:[{text:'Return JSON.'}]});assert.deepEqual(sent.body.contents,[{role:'user',parts:[{text:'检查资料'}]}]);
 assert.equal(sent.body.generationConfig.maxOutputTokens,1024);assert.equal(sent.body.generationConfig.responseMimeType,'application/json');
 assert.deepEqual(sent.body.tools[0].functionDeclarations[0].parametersJsonSchema,request.tools[0].parameters);
 assert.equal(value.content,'{"ok":true}');assert.equal(value.model,'models/gemini-fixture');assert.equal(value.resolvedModel,'gemini-fixture-2026-11');assert.deepEqual(value.usage,{inputTokens:11,outputTokens:10,source:'provider'});
});

test('Gemini tools preserve opaque thought signatures and names across an actual follow-up request',opts,async t=>{
 const f=await fixture(t,'google-generative-ai',(_req,res,n)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(n===1?googleReply([{functionCall:{id:'call_read',name:'read_file',args:{path:'README.md'}},thoughtSignature:'opaque-signature-fixture'}]):googleReply()));});
 const tool=await f.provider.complete(request);assert.equal(tool.finishReason,'tool_calls');assert.deepEqual(tool.toolCalls,[{id:'call_read',name:'read_file',arguments:'{"path":"README.md"}',thoughtSignature:'opaque-signature-fixture'}]);
 await f.provider.complete({...request,messages:[...request.messages,{role:'assistant',content:null,toolCalls:tool.toolCalls},{role:'tool',toolCallId:'call_read',content:'file body'}]});
 const sent=f.records[1].body.contents;assert.deepEqual(sent[1],{role:'model',parts:[{functionCall:{id:'call_read',name:'read_file',args:{path:'README.md'}},thoughtSignature:'opaque-signature-fixture'}]});
 assert.deepEqual(sent[2],{role:'user',parts:[{functionResponse:{id:'call_read',name:'read_file',response:{result:'file body'}}}]});
});

test('Gemini streams only display text and requires terminal finish before returning complete tools',opts,async t=>{
 let mode='complete';
 const f=await fixture(t,'google-generative-ai',(_req,res)=>{res.setHeader('content-type','text/event-stream');res.write(sse({responseId:'gemini_stream',candidates:[{content:{role:'model',parts:[{text:'private-thought',thought:true},{text:'正在检查'}]}}]}));
  if(mode==='complete')res.end(sse({responseId:'gemini_stream',candidates:[{content:{parts:[{functionCall:{name:'read_file',args:{path:'README.md'}},thoughtSignature:'opaque-fixture'}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:10}}));else res.end();
 },{responseMode:'sse'});
 const observed=[],progress=[],result=await f.provider.complete(request,undefined,text=>observed.push(text),value=>progress.push(value));
 assert.deepEqual(observed,['正在检查']);assert.equal(result.toolCalls.length,1);assert.equal(result.toolCalls[0].thoughtSignature,'opaque-fixture');assert.equal(result.finishReason,'tool_calls');assert.deepEqual(progress,[{name:'read_file',argumentChars:20}]);
 assert.equal(f.records[0].url,'/v1beta/models/gemini-fixture:streamGenerateContent?alt=sse');
 mode='truncated';await assert.rejects(f.provider.complete(request),error=>error.code==='MODEL_STREAM_INCOMPLETE'&&error.outcome==='unknown');assert.equal(f.records.length,2);
});

test('Gemini rejects identity changes, wrong models, unsupported signed layouts, finish and oversized streams without retrying',opts,async t=>{
 let mode='identity';
 const f=await fixture(t,'google-generative-ai',(_req,res)=>{res.setHeader('content-type','text/event-stream');
  if(mode==='identity')res.end(sse({responseId:'first',candidates:[{content:{parts:[{text:'partial'}]}}]})+sse({...googleReply(),responseId:'second'}));
  else if(mode==='model')res.end(sse(googleReply(undefined,{modelVersion:'unrelated-model'})));
  else if(mode==='finish')res.end(sse(googleReply([],{candidates:[{finishReason:'MALFORMED_FUNCTION_CALL'}]})));
  else res.end(sse(googleReply([{text:'x'.repeat(2048)}])));
 },{responseMode:'sse',maximumResponseBytes:1024});
 for(const [name,code] of [['identity','MODEL_STREAM_ID_MISMATCH'],['model','MODEL_ID_MISMATCH'],['finish','MODEL_RESPONSE_INVALID'],['size','MODEL_RESPONSE_TOO_LARGE']]){mode=name;await assert.rejects(f.provider.complete(request),error=>error.code===code&&error.outcome==='unknown');}
 assert.equal(f.records.length,4);
});

test('Gemini replays signed text and native calls in their original order after persistence',opts,async t=>{
 for(const responseMode of ['json','sse']){
  const parts=[{text:'Checking',thoughtSignature:'signed-text-fixture'},{functionCall:{name:'read_file',args:{path:'README.md'}},thoughtSignature:'signed-call-fixture'}];
  const f=await fixture(t,'google-generative-ai',(_req,res,n)=>{
   const value=googleReply(n===1?parts:undefined);
   if(responseMode==='json')res.end(JSON.stringify(value));
   else{res.setHeader('content-type','text/event-stream');res.end(sse(value));}
  },{responseMode});
  const first=JSON.parse(JSON.stringify(await f.provider.complete(request))),id=first.toolCalls[0].id;
  await f.provider.complete({...request,messages:[...request.messages,assistantMessage(first),{role:'tool',toolCallId:id,content:'file body'}]});
  assert.deepEqual(f.records[1].body.contents[1],{role:'model',parts});
  assert.deepEqual(f.records[1].body.contents[2],{role:'user',parts:[{functionResponse:{name:'read_file',response:{result:'file body'}}}]});
 }
});

test('Ollama native JSON supports local keyless access, model tags and complete tool history',opts,async t=>{
 const f=await fixture(t,'ollama',(_req,res,n)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(n===1?ollamaReply({message:{role:'assistant',content:'',tool_calls:[{function:{index:0,name:'read_file',arguments:{path:'README.md'}}}]}}):ollamaReply()));});
 const tools=await f.provider.complete(request);assert.equal(tools.finishReason,'tool_calls');assert.equal(tools.toolCalls.length,1);assert.match(tools.toolCalls[0].id,/^ollama_call_/u);assert.equal(tools.toolCalls[0].name,'read_file');assert.equal(tools.toolCalls[0].arguments,'{"path":"README.md"}');
 await f.provider.complete({...request,messages:[...request.messages,{role:'assistant',content:null,toolCalls:tools.toolCalls},{role:'tool',toolCallId:tools.toolCalls[0].id,content:'file body'}]});
 const first=f.records[0];assert.equal(first.url,'/api/chat');assert.equal(first.headers.authorization,undefined);assert.equal(first.body.think,false);assert.equal(first.body.stream,false);assert.equal(first.body.format,'json');assert.deepEqual(first.body.options,{num_predict:1024});
 assert.deepEqual(f.records[1].body.messages.at(-1),{role:'tool',tool_name:'read_file',content:'file body'});assert.deepEqual(f.records[1].body.messages.at(-2).tool_calls[0].function.arguments,{path:'README.md'});
});

test('Ollama NDJSON handles split UTF-8 and terminal usage while keeping thoughts and arguments out of display',opts,async t=>{
 const f=await fixture(t,'ollama',(_req,res)=>{res.setHeader('content-type','application/x-ndjson');const bytes=Buffer.from(JSON.stringify(ollamaReply({done:false,done_reason:undefined,message:{role:'assistant',thinking:'private-fixture',content:'检查'}}))+'\n'+JSON.stringify(ollamaReply({message:{role:'assistant',content:'完成'}}))+'\n');const at=bytes.indexOf(Buffer.from('检查'))+1;res.write(bytes.subarray(0,at));res.end(bytes.subarray(at));},{responseMode:'sse'});
 const observed=[],value=await f.provider.complete(request,undefined,text=>observed.push(text));assert.deepEqual(observed,['检查','完成']);assert.equal(value.content,'检查完成');assert.equal(value.finishReason,'stop');assert.deepEqual(value.usage,{inputTokens:11,outputTokens:7,source:'provider'});assert.equal(f.records[0].body.stream,true);
});

test('Ollama NDJSON rejects truncation, foreign models, trailing data and invalid UTF-8',opts,async t=>{
 let mode='truncated';
 const f=await fixture(t,'ollama',(_req,res)=>{res.setHeader('content-type','application/x-ndjson');
  if(mode==='truncated')res.end(JSON.stringify(ollamaReply({done:false,done_reason:undefined}))+'\n');
  else if(mode==='model')res.end(JSON.stringify(ollamaReply({model:'another-model'}))+'\n');
  else if(mode==='trailing')res.end(JSON.stringify(ollamaReply())+'\n'+JSON.stringify(ollamaReply())+'\n');
  else res.end(Buffer.from([0xff,0x0a]));
 },{responseMode:'sse'});
 for(const [name,code] of [['truncated','MODEL_STREAM_INCOMPLETE'],['model','MODEL_ID_MISMATCH'],['trailing','MODEL_STREAM_AFTER_FINISH'],['utf8','MODEL_RESPONSE_INVALID']]){mode=name;await assert.rejects(f.provider.complete(request),error=>error.code===code&&error.outcome==='unknown');}
 assert.equal(f.records.length,4);
});

test('Ollama accepts an omitted latest tag and propagates transport timeout/cancellation',opts,async t=>{
 let mode='complete';const f=await fixture(t,'ollama',(_req,res)=>{if(mode==='complete'){res.setHeader('content-type','application/json');res.end(JSON.stringify(ollamaReply()));}},{model:'qwen3',requestTimeoutMs:75});
 const reply=await f.provider.complete(request);assert.equal(reply.model,'qwen3');assert.equal(reply.resolvedModel,'qwen3:latest');mode='hang';
 await assert.rejects(f.provider.complete(request),error=>error.code==='MODEL_TIMEOUT'&&error.outcome==='unknown');
 const controller=new AbortController();setTimeout(()=>controller.abort(),10);await assert.rejects(f.provider.complete(request,controller.signal),error=>error.code==='MODEL_ABORTED'&&error.outcome==='unknown');
 assert.equal(f.records.length,3);
});
