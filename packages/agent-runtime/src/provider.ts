import { z } from 'zod';
import { opaqueKey,parseContract,modelApiBase,modelProtocol,modelId } from '@devmesh/contracts';
import type { CredentialResolver } from '@devmesh/a2a-adapter';
import {readDeepSeekStream} from './provider-stream.js';
import {readJson,isModelSnapshot} from './provider-protocol.js';
import type {ProtocolAdapter} from './provider-protocol.js';
import {responsesAdapter,anthropicAdapter} from './provider-responses-anthropic.js';
import {geminiAdapter,ollamaAdapter} from './provider-google-ollama.js';

export class ModelError extends Error {
 constructor(readonly code:string,readonly retryable:boolean,readonly outcome:'not-sent'|'known-failed'|'unknown',message=code){super(message);}
}
export const capabilitiesSchema=z.strictObject({revision:opaqueKey,contextTokens:z.number().int().min(1024),maxOutputTokens:z.number().int().positive(),toolCalls:z.boolean(),structuredOutput:z.enum(['json-object','text-json']),tokenCounting:z.literal('utf8-conservative-v1'),reasoningMode:z.literal('disabled'),verification:z.enum(['DECLARED','VERIFIED']),evidenceRef:z.string().min(1).optional()}).superRefine((v,c)=>{if(v.maxOutputTokens>=v.contextTokens)c.addIssue({code:'custom',message:'Output capacity must be smaller than context capacity'});if(v.verification==='VERIFIED'&&!v.evidenceRef)c.addIssue({code:'custom',message:'Verified capabilities require evidence'});});
export const providerConfigSchema=z.strictObject({providerId:opaqueKey,protocol:modelProtocol.optional(),endpoint:z.url().refine(v=>{const u=new URL(v);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&!u.search&&!u.hash&&(u.protocol==='https:'||['127.0.0.1','[::1]','localhost'].includes(u.hostname));},'TLS endpoint or explicit local test endpoint required'),model:modelId,credentialRef:opaqueKey,responseMode:z.enum(['json','sse']).optional(),modelIdentity:z.enum(['strict','reported']).optional(),capabilities:capabilitiesSchema,connectTimeoutMs:z.number().int().min(10).max(120000).default(10000),requestTimeoutMs:z.number().int().min(10).max(300000).default(120000),maximumResponseBytes:z.number().int().min(1024).max(16*1024*1024).default(4*1024*1024)});
export type ProviderConfig=z.input<typeof providerConfigSchema>;
export interface ModelProtocolState {protocol:'openai-responses'|'google-generative-ai';output:Record<string,unknown>[]}
export interface ChatMessage {role:'system'|'user'|'assistant'|'tool';content:string|null;toolCallId?:string;toolCalls?:ToolCall[];protocolState?:ModelProtocolState}
export interface ToolCall {id:string;name:string;arguments:string;thoughtSignature?:string}
export interface ToolDefinition {name:string;description:string;parameters:Record<string,unknown>}
export interface ModelRequest {messages:ChatMessage[];tools:ToolDefinition[];maxOutputTokens:number;jsonOutput:boolean}
export interface ModelResponse {content:string;toolCalls:ToolCall[];finishReason:'stop'|'tool_calls'|'length'|'content_filter'|'insufficient_system_resource';requestId:string;usage:{inputTokens:number;outputTokens:number;source:'provider'|'estimated'};model:string;resolvedModel?:string;protocolState?:ModelProtocolState;cost:null}
export function assistantMessage(response:ModelResponse):ChatMessage{return {role:'assistant',content:response.content,toolCalls:response.toolCalls,...(response.protocolState?{protocolState:response.protocolState}:{})};}
export interface ModelProvider {readonly config:z.output<typeof providerConfigSchema>;complete(request:ModelRequest,signal?:AbortSignal,onDelta?:(text:string)=>void,onToolProgress?:(value:{name:string;argumentChars:number})=>void):Promise<ModelResponse>}

export function estimateTokens(value:unknown):number{
 const r=value as {messages?:ChatMessage[];tools?:ToolDefinition[]}|null;
 const framing=r&&typeof r==='object'?128*((r.messages?.length??0)+(r.tools?.length??0)+(r.messages?.reduce((n,m)=>n+(m.toolCalls?.length??0),0)??0)):0;
 return Buffer.byteLength(JSON.stringify(value),'utf8')+1024+framing;
}
export function checkModelRequest(config:z.output<typeof providerConfigSchema>,r:ModelRequest){
 if(!Number.isSafeInteger(r.maxOutputTokens)||r.maxOutputTokens<1||r.maxOutputTokens>config.capabilities.maxOutputTokens)throw new ModelError('MODEL_OUTPUT_LIMIT',false,'not-sent');
 if(r.tools.length&&!config.capabilities.toolCalls)throw new ModelError('MODEL_TOOL_CAPABILITY_UNAVAILABLE',false,'not-sent');
 if(r.tools.some(t=>!/^[A-Za-z0-9_-]{1,128}$/.test(t.name))||new Set(r.tools.map(t=>t.name)).size!==r.tools.length)throw new ModelError('MODEL_TOOL_NAME_INVALID',false,'not-sent');
 if(r.jsonOutput&&config.capabilities.structuredOutput!=='json-object')throw new ModelError('MODEL_JSON_CAPABILITY_UNAVAILABLE',false,'not-sent');
 if(estimateTokens({messages:r.messages,tools:r.tools})+r.maxOutputTokens>config.capabilities.contextTokens)throw new ModelError('CONTEXT_LIMIT',false,'not-sent');
 if(!r.messages.length||r.messages.some(m=>!['system','user','assistant','tool'].includes(m.role)||!(m.content===null||typeof m.content==='string')||(m.role==='tool'&&!m.toolCallId)))throw new ModelError('MODEL_REQUEST_INVALID',false,'not-sent');
 if(r.messages.some(m=>m.protocolState&&(m.role!=='assistant'||m.protocolState.protocol!==config.protocol)))throw new ModelError('MODEL_PROTOCOL_STATE_MISMATCH',false,'not-sent');
}
const toolCallSchema=z.object({id:z.string().min(1).max(256),type:z.literal('function'),function:z.object({name:z.string().min(1).max(128),arguments:z.string().max(1024*1024)}),thoughtSignature:z.string().max(1024*1024).optional()});
const responseSchema=z.object({id:z.string().min(1).max(512),model:z.string().min(1),resolvedModel:z.string().min(1).max(512).optional(),choices:z.array(z.object({index:z.number().int(),finish_reason:z.enum(['stop','tool_calls','length','content_filter','insufficient_system_resource']),message:z.object({role:z.literal('assistant'),content:z.string().nullable().optional(),tool_calls:z.array(toolCallSchema).max(128).nullable().optional()})})).length(1),usage:z.object({prompt_tokens:z.number().int().nonnegative(),completion_tokens:z.number().int().nonnegative()}).optional()});
export class HttpModelProvider implements ModelProvider {
 readonly config:z.output<typeof providerConfigSchema>;
 constructor(config:ProviderConfig,readonly credentials:CredentialResolver,private readonly deepseekThinking=false){const parsed=parseContract(providerConfigSchema,config);parsed.endpoint=modelApiBase(parsed.endpoint,parsed.protocol);Object.freeze(parsed.capabilities);this.config=Object.freeze(parsed);}
 async complete(request:ModelRequest,signal?:AbortSignal,onDelta?:(text:string)=>void,onToolProgress?:(value:{name:string;argumentChars:number})=>void):Promise<ModelResponse>{
  checkModelRequest(this.config,request);
  let key:string|undefined;try{key=await this.credentials(this.config.credentialRef);}catch{throw new ModelError('MODEL_AUTH_UNAVAILABLE',false,'not-sent');}if(!key&&this.config.protocol!=='ollama')throw new ModelError('MODEL_NOT_CONFIGURED',false,'not-sent');
  if(signal?.aborted)throw new ModelError('MODEL_ABORTED',false,'not-sent');
  const c=this.config,adapter:ProtocolAdapter|undefined=c.protocol==='openai-responses'?responsesAdapter:c.protocol==='anthropic-messages'?anthropicAdapter:c.protocol==='google-generative-ai'?geminiAdapter:c.protocol==='ollama'?ollamaAdapter:undefined;
  const transport=adapter?adapter.build(c,request,key):{url:c.endpoint+'/chat/completions',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:{model:c.model,messages:request.messages.map(m=>({role:m.role,content:m.content,...(m.toolCallId?{tool_call_id:m.toolCallId}:{}),...(m.toolCalls?.length?{tool_calls:m.toolCalls.map(t=>({id:t.id,type:'function',function:{name:t.name,arguments:t.arguments}}))}:{})})),max_tokens:request.maxOutputTokens,stream:c.responseMode==='sse',...(c.responseMode==='sse'?{stream_options:{include_usage:true}}:{}),...(this.deepseekThinking?{thinking:{type:'disabled'}}:{}),...(request.tools.length?{tools:request.tools.map(t=>({type:'function',function:{name:t.name,description:t.description,parameters:t.parameters}}))}:{}),...(request.jsonOutput?{response_format:{type:'json_object'}}:{})}};
  const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
  let sent=false,timedOut=false;const connectionTimer=setTimeout(()=>{timedOut=true;controller.abort();},c.connectTimeoutMs),timer=setTimeout(()=>{timedOut=true;controller.abort();},c.requestTimeoutMs);connectionTimer.unref();timer.unref();
  try{
   sent=true;const response=await fetch(transport.url,{method:'POST',headers:transport.headers,body:JSON.stringify(transport.body),redirect:'error',signal:controller.signal});clearTimeout(connectionTimer);
   if(!response.ok){await response.body?.cancel();throw new ModelError(response.status===401||response.status===403?'MODEL_AUTH_REQUIRED':response.status===429?'MODEL_RATE_LIMITED':response.status>=500?'MODEL_PROVIDER_UNAVAILABLE':'MODEL_REQUEST_REJECTED',response.status===429||response.status>=500,'known-failed');}
   if(!response.body)throw new ModelError('MODEL_RESPONSE_INVALID',false,'unknown');
   let raw:unknown;
   if(c.responseMode==='sse'){
    if(!(adapter?.streamContentType??/^text\/event-stream(?:;|$)/i).test(response.headers.get('content-type')??'')){await response.body.cancel();throw new ModelError('MODEL_RESPONSE_INVALID',false,'unknown');}
    raw=adapter?await adapter.readStream(response.body,c,onDelta,onToolProgress):await readDeepSeekStream(response.body,c.maximumResponseBytes,c.model,onDelta,code=>{throw new ModelError(code,false,'unknown');},onToolProgress,actual=>c.modelIdentity==='reported'&&modelId.safeParse(actual).success||!this.deepseekThinking&&c.protocol==='openai-completions'&&isModelSnapshot(c.model,actual));
   }else{
    raw=await readJson(response.body,c.maximumResponseBytes);if(adapter)raw=adapter.decode(raw,c);
   }
   const decoded=responseSchema.extend({protocolState:z.object({protocol:z.enum(['openai-responses','google-generative-ai']),output:z.array(z.record(z.string(),z.unknown())).max(1024)}).optional()}).safeParse(raw);if(!decoded.success)throw new ModelError('MODEL_RESPONSE_INVALID',false,'unknown');
   const d=decoded.data,choice=d.choices[0]!,toolCalls=(choice.message.tool_calls??[]).map(t=>({id:t.id,name:t.function.name,arguments:t.function.arguments,...(t.thoughtSignature!==undefined?{thoughtSignature:t.thoughtSignature}:{})}));
   let resolvedModel=d.resolvedModel;
   if(d.model!==c.model){if(c.modelIdentity==='reported'&&modelId.safeParse(d.model).success||!this.deepseekThinking&&c.protocol==='openai-completions'&&isModelSnapshot(c.model,d.model))resolvedModel=d.model;else throw new ModelError('MODEL_ID_MISMATCH',false,'unknown');}
   if(new Set(toolCalls.map(t=>t.id)).size!==toolCalls.length||(choice.finish_reason==='tool_calls'&&!toolCalls.length)||(choice.finish_reason==='stop'&&toolCalls.length))throw new ModelError('MODEL_TOOL_CALLS_INVALID',false,'unknown');
   const content=choice.message.content??'';
   return {content,toolCalls,finishReason:choice.finish_reason,requestId:d.id,usage:d.usage?{inputTokens:d.usage.prompt_tokens,outputTokens:d.usage.completion_tokens,source:'provider'}:{inputTokens:estimateTokens({messages:request.messages,tools:request.tools}),outputTokens:estimateTokens({content,toolCalls}),source:'estimated'},model:c.model,...(resolvedModel?{resolvedModel}:{}),...(d.protocolState?{protocolState:d.protocolState}:{}),cost:null};
  }catch(error){if(error instanceof ModelError)throw error;throw new ModelError(timedOut?'MODEL_TIMEOUT':signal?.aborted?'MODEL_ABORTED':'MODEL_TRANSPORT_FAILURE',false,sent?'unknown':'not-sent');}
  finally{clearTimeout(connectionTimer);clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 }
}

/** Compatibility entry point: legacy DeepSeek keeps its explicit thinking switch. */
export class DeepSeekProvider extends HttpModelProvider {
 constructor(config:ProviderConfig,credentials:CredentialResolver){super(config,credentials,true);}
}
export function createModelProvider(config:ProviderConfig,credentials:CredentialResolver):ModelProvider{
 return config.protocol===undefined||(config.protocol==='openai-completions'&&config.providerId==='deepseek')?new DeepSeekProvider(config,credentials):new HttpModelProvider(config,credentials);
}
