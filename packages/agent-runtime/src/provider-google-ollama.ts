import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {modelApiBase} from '@devmesh/contracts';
import {ModelError} from './provider.js';
import type {ModelRequest,ToolCall} from './provider.js';
import {invalid,notify,readSse} from './provider-protocol.js';
import type {ProtocolAdapter} from './provider-protocol.js';

type WireTool={id:string;type:'function';function:{name:string;arguments:string};thoughtSignature?:string};
type Usage={prompt_tokens:number;completion_tokens:number};
const token=z.number().int().safe().nonnegative();
const args=z.record(z.string(),z.unknown());
const functionName=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const callId=z.string().min(1).max(256);
const geminiPart=z.object({text:z.string().optional(),thought:z.boolean().optional(),thoughtSignature:z.string().max(1024*1024).optional(),functionCall:z.object({id:callId.optional(),name:functionName,args:args.optional()}).optional()});
const geminiChunk=z.object({responseId:z.string().min(1).max(512).optional(),modelVersion:z.string().min(1).max(256).optional(),candidates:z.array(z.object({index:z.literal(0).optional(),content:z.object({role:z.literal('model').optional(),parts:z.array(geminiPart).max(1024)}).optional(),finishReason:z.string().min(1).optional()})).max(1).optional(),promptFeedback:z.object({blockReason:z.string().optional()}).optional(),usageMetadata:z.object({promptTokenCount:token.optional(),candidatesTokenCount:token.optional(),thoughtsTokenCount:token.optional()}).optional()});

function parseArguments(value:string):Record<string,unknown>{
 try{const parsed=args.safeParse(JSON.parse(value));if(parsed.success)return parsed.data;}catch{/* Reject before sending malformed tool history. */}
 throw new ModelError('MODEL_TOOL_CALLS_INVALID',false,'not-sent');
}
function toolNames(request:ModelRequest){
 const names=new Map<string,string>();
 for(const message of request.messages)for(const call of message.toolCalls??[])names.set(call.id,call.name);
 return names;
}
function responseObject(value:string|null):Record<string,unknown>{
 if(value!==null)try{const decoded:unknown=JSON.parse(value);const parsed=args.safeParse(decoded);if(parsed.success)return parsed.data;}catch{/* Text tool output is carried under result. */}
 return {result:value??''};
}
function canonical(id:string,model:string,content:string,tools:WireTool[],finish:string,usage?:Usage,resolvedModel?:string){
 return {id,model,...(resolvedModel&&resolvedModel!==model?{resolvedModel}:{}),choices:[{index:0,finish_reason:finish,message:{role:'assistant',content,tool_calls:tools}}],...(usage?{usage}:{})};
}
function geminiFinish(reason:string,tools:WireTool[]):string{
 if(reason==='STOP')return tools.length?'tool_calls':'stop';
 if(tools.length)invalid('MODEL_TOOL_CALLS_INVALID');
 if(reason==='MAX_TOKENS')return 'length';
 if(['SAFETY','RECITATION','LANGUAGE','BLOCKLIST','PROHIBITED_CONTENT','SPII','IMAGE_SAFETY','IMAGE_PROHIBITED_CONTENT'].includes(reason))return 'content_filter';
 invalid('MODEL_RESPONSE_INVALID');
}
function geminiUsage(value:z.infer<typeof geminiChunk>['usageMetadata']):Usage|undefined{
 if(value?.promptTokenCount===undefined||value.candidatesTokenCount===undefined)return;
 return {prompt_tokens:value.promptTokenCount,completion_tokens:value.candidatesTokenCount+(value.thoughtsTokenCount??0)};
}
function validateGeminiModel(actual:string|undefined,expected:string){
 if(!actual)return;
 const name=expected.replace(/^models\//u,''),resolved=actual.replace(/^models\//u,'');
 if(name===resolved)return;
 // GenerateContent returns a version identifier; a numeric release or dated
 // preview/experimental revision may refine the exact requested model name.
 if(resolved.startsWith(name+'-')&&/^(?:\d+(?:-\d+)*|(?:preview|exp)(?:-\d+)*)$/u.test(resolved.slice(name.length+1)))return;
 invalid('MODEL_ID_MISMATCH');
}
function addGeminiParts(parts:z.infer<typeof geminiPart>[],tools:WireTool[],onText?:(value:string)=>void,onToolProgress?:(value:{name:string;argumentChars:number})=>void):string{
 let content='';
 for(const part of parts){
  if(part.thought)continue;
  if(part.text){content+=part.text;notify(onText,part.text);}
  if(part.functionCall){
   const call=part.functionCall,argumentsText=JSON.stringify(call.args??{});
   const tool:WireTool={id:call.id??`gemini_call_${randomUUID()}`,type:'function',function:{name:call.name,arguments:argumentsText},...(part.thoughtSignature?{thoughtSignature:part.thoughtSignature}:{})};
   if(tools.some(existing=>existing.id===tool.id)||tools.length>=128)invalid('MODEL_TOOL_CALLS_INVALID');
   tools.push(tool);notify(onToolProgress,{name:tool.function.name,argumentChars:argumentsText.length});
  }
  if(part.text===undefined&&!part.functionCall&&!part.thoughtSignature)invalid('MODEL_STREAM_UNSUPPORTED_DELTA');
 }
 return content;
}

export const geminiAdapter:ProtocolAdapter={
 streamContentType:/^text\/event-stream(?:;|$)/i,
 build(config,request,key){
  const names=toolNames(request),system=request.messages.filter(message=>message.role==='system').map(message=>message.content??'').join('\n\n');
  const contents:{role:'model'|'user';parts:unknown[]}[]=[];
  for(const message of request.messages){
   if(message.role==='system')continue;
   if(message.role==='assistant'&&message.protocolState?.protocol==='google-generative-ai'){
    const parsed=z.array(geminiPart).min(1).max(1024).safeParse(message.protocolState.output);if(!parsed.success)throw new ModelError('MODEL_REQUEST_INVALID',false,'not-sent');
    contents.push({role:'model',parts:parsed.data});continue;
   }
   if(message.role==='tool'){
    const name=names.get(message.toolCallId!);if(!name)throw new ModelError('MODEL_TOOL_CALLS_INVALID',false,'not-sent');
    const original=request.messages.find(m=>m.toolCalls?.some(call=>call.id===message.toolCallId));
    const hasNativeId=!original?.protocolState||original.protocolState.output.some(part=>typeof part.functionCall==='object'&&part.functionCall!==null&&'id' in part.functionCall&&part.functionCall.id===message.toolCallId);
    const part={functionResponse:{...(hasNativeId?{id:message.toolCallId}:{}),name,response:responseObject(message.content)}};
    const previous=contents.at(-1);
    if(previous?.role==='user'&&previous.parts.some(value=>typeof value==='object'&&value!==null&&'functionResponse' in value))previous.parts.push(part);
    else contents.push({role:'user',parts:[part]});
    continue;
   }
   const parts:unknown[]=[];
   if(message.content!==null&&message.content!=='')parts.push({text:message.content});
   for(const call of message.toolCalls??[])parts.push({functionCall:{id:call.id,name:call.name,args:parseArguments(call.arguments)},...(call.thoughtSignature?{thoughtSignature:call.thoughtSignature}:{})});
   if(!parts.length)parts.push({text:''});
   contents.push({role:message.role==='assistant'?'model':'user',parts});
  }
  const stream=config.responseMode==='sse',model=config.model.replace(/^models\//u,'');
  return {url:modelApiBase(config.endpoint,'google-generative-ai')+`/models/${encodeURIComponent(model)}:${stream?'streamGenerateContent?alt=sse':'generateContent'}`,headers:{'Content-Type':'application/json',...(key?{'x-goog-api-key':key}:{})},body:{contents,...(system?{systemInstruction:{parts:[{text:system}]}}:{}),generationConfig:{candidateCount:1,maxOutputTokens:request.maxOutputTokens,...(request.jsonOutput?{responseMimeType:'application/json'}:{})},...(request.tools.length?{tools:[{functionDeclarations:request.tools.map(tool=>({name:tool.name,description:tool.description,parametersJsonSchema:tool.parameters}))}]}:{})}};
 },
 decode(raw,config){
  const parsed=geminiChunk.safeParse(raw);if(!parsed.success)invalid();const value=parsed.data,tools:WireTool[]=[];validateGeminiModel(value.modelVersion,config.model);
  const id=value.responseId??`gemini_${randomUUID()}`,candidate=value.candidates?.[0];
  if(!candidate){if(value.promptFeedback?.blockReason)return canonical(id,config.model,'',[],'content_filter',geminiUsage(value.usageMetadata),value.modelVersion);invalid();}
  if(!candidate.finishReason)invalid('MODEL_STREAM_INCOMPLETE');
  const parts=candidate.content?.parts??[],content=addGeminiParts(parts,tools);
  return {...canonical(id,config.model,content,tools,geminiFinish(candidate.finishReason,tools),geminiUsage(value.usageMetadata),value.modelVersion),...(parts.length?{protocolState:{protocol:'google-generative-ai',output:parts}}:{})};
 },
 async readStream(body,config,onDelta,onToolProgress){
  const tools:WireTool[]=[],output:z.infer<typeof geminiPart>[]=[];let id:string|undefined,version:string|undefined,content='',finish:string|undefined,usage:Usage|undefined;
  await readSse(body,config.maximumResponseBytes,(_event,raw)=>{
   const parsed=geminiChunk.safeParse(raw);if(!parsed.success)invalid();const value=parsed.data;validateGeminiModel(value.modelVersion,config.model);
   if(value.responseId){if(id&&id!==value.responseId)invalid('MODEL_STREAM_ID_MISMATCH');id=value.responseId;}
   if(value.modelVersion){if(version&&version!==value.modelVersion)invalid('MODEL_STREAM_ID_MISMATCH');version=value.modelVersion;}
   usage=geminiUsage(value.usageMetadata)??usage;
   const candidate=value.candidates?.[0];
   if(!candidate){if(value.promptFeedback?.blockReason){finish='content_filter';return true;}if(value.usageMetadata)return;invalid();}
   const parts=candidate.content?.parts??[];output.push(...parts);if(output.length>1024)invalid('MODEL_RESPONSE_TOO_LARGE');
   content+=addGeminiParts(parts,tools,onDelta,onToolProgress);
   if(candidate.finishReason){finish=geminiFinish(candidate.finishReason,tools);return true;}
  });
  if(!finish)invalid('MODEL_STREAM_INCOMPLETE');
  return {...canonical(id??`gemini_${randomUUID()}`,config.model,content,tools,finish,usage,version),...(output.length?{protocolState:{protocol:'google-generative-ai',output}}:{})};
 }
};

const ollamaTool=z.object({id:callId.optional(),type:z.literal('function').optional(),function:z.object({index:z.number().int().nonnegative().optional(),name:functionName,arguments:args})});
const ollamaChunk=z.object({model:z.string().min(1).max(256),created_at:z.string().max(256).optional(),message:z.object({role:z.literal('assistant'),content:z.string().optional(),thinking:z.string().optional(),tool_calls:z.array(ollamaTool).max(128).optional()}).optional(),done:z.boolean(),done_reason:z.string().optional(),prompt_eval_count:token.optional(),eval_count:token.optional()});
function validateOllamaModel(model:string,expected:string){
 if(model!==expected&&!(model===expected+':latest'&&!expected.split('/').at(-1)?.includes(':')))invalid('MODEL_ID_MISMATCH');
}
function addOllamaTools(values:z.infer<typeof ollamaTool>[],tools:WireTool[],onToolProgress?:((value:{name:string;argumentChars:number})=>void)){
 for(const value of values){
  const call:WireTool={id:value.id??`ollama_call_${randomUUID()}`,type:'function',function:{name:value.function.name,arguments:JSON.stringify(value.function.arguments)}};
  if(tools.length>=128||tools.some(existing=>existing.id===call.id))invalid('MODEL_TOOL_CALLS_INVALID');
  tools.push(call);notify(onToolProgress,{name:call.function.name,argumentChars:call.function.arguments.length});
 }
}
function ollamaFinish(reason:string|undefined,tools:WireTool[]):string{
 if(reason===undefined||reason==='stop')return tools.length?'tool_calls':'stop';
 if(tools.length)invalid('MODEL_TOOL_CALLS_INVALID');
 if(reason==='length')return 'length';
 invalid();
}
function ollamaUsage(value:z.infer<typeof ollamaChunk>):Usage|undefined{
 if(value.prompt_eval_count===undefined||value.eval_count===undefined)return;
 return {prompt_tokens:value.prompt_eval_count,completion_tokens:value.eval_count};
}
async function readOllamaLines(body:ReadableStream<Uint8Array>,maximumBytes:number,onValue:(value:unknown)=>boolean){
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let pending='',bytes=0,done=false;
 const decode=(value?:Uint8Array,stream=false)=>{try{return decoder.decode(value,{stream});}catch{invalid();}};
 const line=(value:string)=>{if(!value.trim())return;if(done)invalid('MODEL_STREAM_AFTER_FINISH');let parsed:unknown;try{parsed=JSON.parse(value);}catch{invalid();}done=onValue(parsed);};
 const consume=(eof=false)=>{let at:number;while((at=pending.indexOf('\n'))>=0){line(pending.slice(0,at).replace(/\r$/u,''));pending=pending.slice(at+1);}if(eof&&pending){line(pending);pending='';}if(done&&pending.trim())invalid('MODEL_STREAM_AFTER_FINISH');};
 try{
  for(;;){const next=await reader.read();if(next.done){pending+=decode();consume(true);break;}bytes+=next.value.byteLength;if(bytes>maximumBytes)invalid('MODEL_RESPONSE_TOO_LARGE');pending+=decode(next.value,true);consume();if(done)break;}
  if(!done)invalid('MODEL_STREAM_INCOMPLETE');
 }finally{await reader.cancel().catch(()=>{});}
}

export const ollamaAdapter:ProtocolAdapter={
 streamContentType:/^application\/(?:x-ndjson|ndjson)(?:;|$)/i,
 build(config,request,key){
  const names=toolNames(request);
  const messages=request.messages.map(message=>{
   if(message.role==='tool'){
    const name=names.get(message.toolCallId!);if(!name)throw new ModelError('MODEL_TOOL_CALLS_INVALID',false,'not-sent');
    return {role:'tool',tool_name:name,content:message.content??''};
   }
   return {role:message.role,content:message.content??'',...(message.toolCalls?.length?{tool_calls:message.toolCalls.map((call:ToolCall,index)=>({type:'function',function:{index,name:call.name,arguments:parseArguments(call.arguments)}}))}:{})};
  });
  return {url:modelApiBase(config.endpoint,'ollama')+'/api/chat',headers:{'Content-Type':'application/json',...(key?{Authorization:`Bearer ${key}`}:{})},body:{model:config.model,messages,stream:config.responseMode==='sse',think:false,options:{num_predict:request.maxOutputTokens},...(request.jsonOutput?{format:'json'}:{}),...(request.tools.length?{tools:request.tools.map(tool=>({type:'function',function:{name:tool.name,description:tool.description,parameters:tool.parameters}}))}:{})}};
 },
 decode(raw,config){
  const parsed=ollamaChunk.safeParse(raw);if(!parsed.success)invalid();const value=parsed.data;validateOllamaModel(value.model,config.model);
  if(!value.done)invalid('MODEL_STREAM_INCOMPLETE');
  const tools:WireTool[]=[];addOllamaTools(value.message?.tool_calls??[],tools);
  return canonical(`ollama_${randomUUID()}`,config.model,value.message?.content??'',tools,ollamaFinish(value.done_reason,tools),ollamaUsage(value),value.model);
 },
 async readStream(body,config,onDelta,onToolProgress){
  const tools:WireTool[]=[];let content='',finish:string|undefined,resolvedModel:string|undefined,usage:Usage|undefined;
  await readOllamaLines(body,config.maximumResponseBytes,raw=>{
   const parsed=ollamaChunk.safeParse(raw);if(!parsed.success)invalid();const value=parsed.data;validateOllamaModel(value.model,config.model);
   if(resolvedModel&&resolvedModel!==value.model)invalid('MODEL_STREAM_ID_MISMATCH');resolvedModel=value.model;
   if(!value.message&&!value.done)invalid();
   const delta=value.message?.content??'';content+=delta;if(delta)notify(onDelta,delta);
   addOllamaTools(value.message?.tool_calls??[],tools,onToolProgress);
   if(value.done){finish=ollamaFinish(value.done_reason,tools);usage=ollamaUsage(value);return true;}return false;
  });
  if(!finish)invalid('MODEL_STREAM_INCOMPLETE');
  return canonical(`ollama_${randomUUID()}`,config.model,content,tools,finish,usage,resolvedModel);
 }
};
