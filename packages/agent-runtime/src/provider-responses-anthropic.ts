import {z} from 'zod';
import {ModelError} from './provider.js';
import type {ModelRequest} from './provider.js';
import {argumentsObject,canonicalResponse,invalid,modelIdentity,notify,readSse} from './provider-protocol.js';
import type {ProtocolAdapter,ResolvedProviderConfig} from './provider-protocol.js';

const bounded=z.string().min(1).max(512),tokens=z.number().int().safe().nonnegative();
const usage=z.object({input_tokens:tokens,output_tokens:tokens});
const responseOutput=z.discriminatedUnion('type',[
 z.object({type:z.literal('message'),id:bounded.optional(),role:z.literal('assistant'),phase:z.enum(['commentary','final_answer']).optional(),status:z.enum(['in_progress','completed','incomplete']).optional(),content:z.array(z.discriminatedUnion('type',[z.object({type:z.literal('output_text'),text:z.string()}),z.object({type:z.literal('refusal'),refusal:z.string()})])).max(128)}),
 z.object({type:z.literal('function_call'),id:bounded.optional(),call_id:bounded,name:z.string().min(1).max(128),arguments:z.string().max(1024*1024),status:z.enum(['in_progress','completed','incomplete']).optional()}),
 z.object({type:z.literal('reasoning'),id:bounded.optional(),summary:z.array(z.object({type:z.literal('summary_text'),text:z.string()})).max(128).default([]),encrypted_content:z.string().max(4*1024*1024).nullable().optional(),status:z.enum(['in_progress','completed','incomplete']).optional()})
]);
const responsesSchema=z.object({id:bounded,model:bounded,status:z.enum(['completed','incomplete']),output:z.array(responseOutput).max(256),usage:usage.nullable().optional(),incomplete_details:z.object({reason:z.enum(['max_output_tokens','content_filter'])}).nullable().optional()});
function decodeResponses(raw:unknown,c:ResolvedProviderConfig){
 const parsed=responsesSchema.safeParse(raw);if(!parsed.success)invalid();const d=parsed.data;
 const tools=d.output.flatMap(item=>item.type==='function_call'?[{id:item.call_id,name:item.name,arguments:item.arguments}]:[]);
 if(d.status==='completed'&&d.output.some(item=>item.type==='function_call'&&item.status!==undefined&&item.status!=='completed'))invalid('MODEL_TOOL_CALLS_INVALID');
 const refused=d.output.some(item=>item.type==='message'&&item.content.some(part=>part.type==='refusal'));
 const content=d.output.flatMap(item=>item.type==='message'?item.content.flatMap(part=>part.type==='output_text'?[part.text]:[]):[]).join('');
 const finish=d.status==='incomplete'?(d.incomplete_details?.reason==='content_filter'?'content_filter':'length'):refused?'content_filter':tools.length?'tool_calls':'stop';
 return {...canonicalResponse(d.id,d.model,content,tools,finish,d.usage?{input:d.usage.input_tokens,output:d.usage.output_tokens}:undefined),...modelIdentity(c.model,d.model),protocolState:{protocol:'openai-responses',output:d.output}};
}
function responseInput(request:ModelRequest){
 return request.messages.flatMap(message=>{
  if(message.role==='assistant'&&message.protocolState?.protocol==='openai-responses'){
   const parsed=z.array(responseOutput).max(256).safeParse(message.protocolState.output);if(!parsed.success)throw new ModelError('MODEL_REQUEST_INVALID',false,'not-sent');return parsed.data;
  }
  if(message.role==='tool')return [{type:'function_call_output',call_id:message.toolCallId,output:message.content??''}];
  const items:Record<string,unknown>[]=[];
  if(message.content!==null)items.push({role:message.role,content:message.content});
  for(const tool of message.toolCalls??[])items.push({type:'function_call',call_id:tool.id,name:tool.name,arguments:tool.arguments});
  return items;
 });
}
export const responsesAdapter:ProtocolAdapter={
 build(c,request,key){return {url:c.endpoint+'/responses',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:{model:c.model,input:responseInput(request),max_output_tokens:request.maxOutputTokens,store:false,include:['reasoning.encrypted_content'],stream:c.responseMode==='sse',...(request.tools.length?{tools:request.tools.map(t=>({type:'function',name:t.name,description:t.description,parameters:t.parameters,strict:false}))}:{}),...(request.jsonOutput?{text:{format:{type:'json_object'}}}:{})}};},
 decode:decodeResponses,
 streamContentType:/^text\/event-stream(?:;|$)/i,
 async readStream(body,c,onDelta,onToolProgress){
  let id:string|undefined,model:string|undefined,result:unknown;const tools=new Map<string,{name:string;arguments:string}>();
  await readSse(body,c.maximumResponseBytes,(event,raw)=>{
   const base=z.object({type:bounded}).safeParse(raw);if(!base.success)invalid();const type=base.data.type;if(event&&event!==type)invalid();
   if(type==='error'||type==='response.failed')invalid('MODEL_PROVIDER_UNAVAILABLE');
   if(type==='response.created'||type==='response.in_progress'){
    const parsed=z.object({response:z.object({id:bounded,model:bounded})}).safeParse(raw);if(!parsed.success)invalid();const r=parsed.data.response;
    if(id!==undefined&&(id!==r.id||model!==r.model))invalid('MODEL_STREAM_ID_MISMATCH');id=r.id;model=r.model;
   }else if(type==='response.output_text.delta'){
    const parsed=z.object({delta:z.string()}).safeParse(raw);if(!parsed.success||!id)invalid();notify(onDelta,parsed.data.delta);
   }else if(type==='response.output_item.added'){
    const parsed=z.object({item:z.object({id:bounded,type:bounded,name:z.string().max(128).optional(),arguments:z.string().max(1024*1024).optional()})}).safeParse(raw);if(!parsed.success||!id)invalid();const item=parsed.data.item;
    if(item.type==='function_call'){if(!item.name||tools.has(item.id)||tools.size>=128)invalid('MODEL_TOOL_CALLS_INVALID');tools.set(item.id,{name:item.name,arguments:item.arguments??''});}
    else if(!['message','reasoning'].includes(item.type))invalid('MODEL_STREAM_UNSUPPORTED_DELTA');
   }else if(type==='response.function_call_arguments.delta'){
    const parsed=z.object({item_id:bounded,delta:z.string()}).safeParse(raw);if(!parsed.success)invalid();const tool=tools.get(parsed.data.item_id);if(!tool)invalid('MODEL_TOOL_CALLS_INVALID');tool.arguments+=parsed.data.delta;if(tool.arguments.length>1024*1024)invalid('MODEL_RESPONSE_TOO_LARGE');notify(onToolProgress,{name:tool.name,argumentChars:tool.arguments.length});
   }else if(type==='response.completed'||type==='response.incomplete'){
    const parsed=z.object({response:responsesSchema}).safeParse(raw);if(!parsed.success)invalid();const r=parsed.data.response;
    if(!id||r.id!==id||r.model!==model)invalid('MODEL_STREAM_ID_MISMATCH');
    if((type==='response.completed')!==(r.status==='completed'))invalid();result=decodeResponses(r,c);return true;
   }
   return false;
  });
  if(result===undefined)invalid('MODEL_STREAM_INCOMPLETE');return result;
 }
};

const anthropicBlock=z.discriminatedUnion('type',[
 z.object({type:z.literal('text'),text:z.string()}),
 z.object({type:z.literal('tool_use'),id:bounded,name:z.string().min(1).max(128),input:z.record(z.string(),z.unknown())})
]);
const anthropicFinish=z.enum(['end_turn','stop_sequence','tool_use','max_tokens','refusal','pause_turn','model_context_window_exceeded']);
const anthropicResponse=z.object({id:bounded,type:z.literal('message'),role:z.literal('assistant'),model:bounded,content:z.array(anthropicBlock).max(128),stop_reason:anthropicFinish,usage:usage});
function decodeAnthropic(raw:unknown,c:ResolvedProviderConfig){
 const parsed=anthropicResponse.safeParse(raw);if(!parsed.success)invalid();const d=parsed.data;
 const tools=d.content.flatMap(b=>b.type==='tool_use'?[{id:b.id,name:b.name,arguments:JSON.stringify(b.input)}]:[]),content=d.content.flatMap(b=>b.type==='text'?[b.text]:[]).join('');
 const finish=d.stop_reason==='tool_use'?'tool_calls':d.stop_reason==='max_tokens'||d.stop_reason==='model_context_window_exceeded'||d.stop_reason==='pause_turn'?'length':d.stop_reason==='refusal'?'content_filter':'stop';
 return {...canonicalResponse(d.id,d.model,content,tools,finish,{input:d.usage.input_tokens,output:d.usage.output_tokens}),...modelIdentity(c.model,d.model)};
}
function anthropicMessages(request:ModelRequest){
 const messages:{role:'assistant'|'user';content:Record<string,unknown>[]}[]=[];
 for(const message of request.messages){
  if(message.role==='system')continue;
  const role=message.role==='assistant'?'assistant':'user',content:Record<string,unknown>[]=[];
  if(message.role==='tool')content.push({type:'tool_result',tool_use_id:message.toolCallId,content:message.content??''});
  else{
   if(message.content)content.push({type:'text',text:message.content});
   for(const tool of message.toolCalls??[])content.push({type:'tool_use',id:tool.id,name:tool.name,input:argumentsObject(tool.arguments)});
  }
  if(!content.length)throw new ModelError('MODEL_REQUEST_INVALID',false,'not-sent');
  if(messages.at(-1)?.role===role)messages.at(-1)!.content.push(...content);else messages.push({role,content});
 }
 if(!messages.length)throw new ModelError('MODEL_REQUEST_INVALID',false,'not-sent');return messages;
}
type AnthropicPart={type:'text';text:string;closed:boolean}|{type:'tool_use';id:string;name:string;input:Record<string,unknown>;arguments:string;closed:boolean};
export const anthropicAdapter:ProtocolAdapter={
 build(c,request,key){
  // Anthropic has JSON Schema output, but no unconstrained json_object mode.
  if(request.jsonOutput)throw new ModelError('MODEL_JSON_CAPABILITY_UNAVAILABLE',false,'not-sent');
  return {url:c.endpoint+'/messages',headers:{'x-api-key':key??'','anthropic-version':'2023-06-01','Content-Type':'application/json'},body:{model:c.model,max_tokens:request.maxOutputTokens,stream:c.responseMode==='sse',system:request.messages.filter(m=>m.role==='system').map(m=>m.content??'').join('\n\n'),messages:anthropicMessages(request),...(request.tools.length?{tools:request.tools.map(t=>({name:t.name,description:t.description,input_schema:t.parameters}))}:{})}};
 },
 decode:decodeAnthropic,
 streamContentType:/^text\/event-stream(?:;|$)/i,
 async readStream(body,c,onDelta,onToolProgress){
  let message:{id:string;model:string;input_tokens:number;output_tokens:number}|undefined,stop:z.infer<typeof anthropicFinish>|undefined;const parts=new Map<number,AnthropicPart>();
  await readSse(body,c.maximumResponseBytes,(event,raw)=>{
   const base=z.object({type:bounded}).safeParse(raw);if(!base.success)invalid();const type=base.data.type;if(event&&event!==type)invalid();
   if(type==='ping')return false;if(type==='error')invalid('MODEL_PROVIDER_UNAVAILABLE');
   if(type==='message_start'){
    const parsed=z.object({message:z.object({id:bounded,type:z.literal('message'),role:z.literal('assistant'),model:bounded,content:z.array(z.unknown()).length(0),usage:usage})}).safeParse(raw);if(!parsed.success||message)invalid();const m=parsed.data.message;message={id:m.id,model:m.model,input_tokens:m.usage.input_tokens,output_tokens:m.usage.output_tokens};
   }else if(type==='content_block_start'){
    if(!message||stop)invalid();const parsed=z.object({index:z.number().int().min(0).max(127),content_block:anthropicBlock}).safeParse(raw);if(!parsed.success)invalid('MODEL_STREAM_UNSUPPORTED_DELTA');const {index,content_block:block}=parsed.data;if(index!==parts.size)invalid();
    parts.set(index,block.type==='text'?{...block,closed:false}:{...block,arguments:'',closed:false});
    if(block.type==='text'&&block.text)notify(onDelta,block.text);
   }else if(type==='content_block_delta'){
    const parsed=z.object({index:z.number().int(),delta:z.discriminatedUnion('type',[z.object({type:z.literal('text_delta'),text:z.string()}),z.object({type:z.literal('input_json_delta'),partial_json:z.string()})])}).safeParse(raw);if(!parsed.success)invalid('MODEL_STREAM_UNSUPPORTED_DELTA');const {index,delta}=parsed.data,part=parts.get(index);if(!part||part.closed||stop)invalid('MODEL_STREAM_AFTER_FINISH');
    if(delta.type==='text_delta'){if(part.type!=='text')invalid();part.text+=delta.text;notify(onDelta,delta.text);}
    else {if(part.type!=='tool_use'||Object.keys(part.input).length)invalid('MODEL_TOOL_CALLS_INVALID');part.arguments+=delta.partial_json;if(part.arguments.length>1024*1024)invalid('MODEL_RESPONSE_TOO_LARGE');notify(onToolProgress,{name:part.name,argumentChars:part.arguments.length});}
   }else if(type==='content_block_stop'){
    const parsed=z.object({index:z.number().int()}).safeParse(raw);if(!parsed.success)invalid();const part=parts.get(parsed.data.index);if(!part||part.closed||stop)invalid();part.closed=true;
    if(part.type==='tool_use'&&part.arguments){let input:unknown;try{input=JSON.parse(part.arguments);}catch{invalid('MODEL_TOOL_CALLS_INVALID');}if(!input||typeof input!=='object'||Array.isArray(input))invalid('MODEL_TOOL_CALLS_INVALID');part.input=input as Record<string,unknown>;}
   }else if(type==='message_delta'){
    const parsed=z.object({delta:z.object({stop_reason:anthropicFinish}),usage:z.object({output_tokens:tokens,input_tokens:tokens.optional()})}).safeParse(raw);if(!parsed.success||!message||stop||[...parts.values()].some(p=>!p.closed))invalid();stop=parsed.data.delta.stop_reason;message.output_tokens=parsed.data.usage.output_tokens;if(parsed.data.usage.input_tokens!==undefined)message.input_tokens=parsed.data.usage.input_tokens;
   }else if(type==='message_stop'){
    if(!message||!stop||[...parts.values()].some(p=>!p.closed))invalid('MODEL_STREAM_INCOMPLETE');return true;
   }else invalid('MODEL_STREAM_UNSUPPORTED_DELTA');
   return false;
  });
  if(!message||!stop)invalid('MODEL_STREAM_INCOMPLETE');
  return decodeAnthropic({id:message.id,type:'message',role:'assistant',model:message.model,stop_reason:stop,content:[...parts.values()].map(p=>p.type==='text'?{type:'text',text:p.text}:{type:'tool_use',id:p.id,name:p.name,input:p.input}),usage:{input_tokens:message.input_tokens,output_tokens:message.output_tokens}},c);
 }
};
