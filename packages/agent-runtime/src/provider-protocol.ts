import type {z} from 'zod';
import {ModelError} from './provider.js';
import type {providerConfigSchema,ModelRequest} from './provider.js';

export type ResolvedProviderConfig=z.output<typeof providerConfigSchema>;
export type DeltaObserver=((text:string)=>void)|undefined;
export type ToolObserver=((value:{name:string;argumentChars:number})=>void)|undefined;
export interface ProtocolAdapter {
 build(config:ResolvedProviderConfig,request:ModelRequest,key:string|undefined):{url:string;headers:Record<string,string>;body:unknown};
 decode(raw:unknown,config:ResolvedProviderConfig):unknown;
 readStream(body:ReadableStream<Uint8Array>,config:ResolvedProviderConfig,onDelta?:DeltaObserver,onToolProgress?:ToolObserver):Promise<unknown>;
 streamContentType:RegExp;
}
export function invalid(code='MODEL_RESPONSE_INVALID'):never{throw new ModelError(code,false,'unknown');}
/** Official API aliases can resolve to a dated snapshot of that same model family. */
export function isModelSnapshot(expected:string,actual:string):boolean{
 return actual===expected||(actual.startsWith(expected+'-')&&/^(?:\d{8}|\d{4}-\d{2}-\d{2})$/.test(actual.slice(expected.length+1)));
}
export function modelIdentity(expected:string,actual:string):{model:string;resolvedModel?:string}{
 if(!isModelSnapshot(expected,actual))invalid('MODEL_ID_MISMATCH');
 return {model:expected,...(actual!==expected?{resolvedModel:actual}:{})};
}
export function notify<T>(observer:((value:T)=>void)|undefined,value:T):void{try{observer?.(value);}catch{/* Observers only affect display. */}}
export async function readJson(body:ReadableStream<Uint8Array>,maximumBytes:number):Promise<unknown>{
 const reader=body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
 try{
  for(;;){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>maximumBytes)invalid('MODEL_RESPONSE_TOO_LARGE');chunks.push(next.value);}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{invalid();}
 }finally{await reader.cancel().catch(()=>{});}
}

/** SSE transport only. Each adapter decides its own mandatory terminal event. */
export async function readSse(body:ReadableStream<Uint8Array>,maximumBytes:number,onEvent:(event:string,data:unknown)=>boolean|void):Promise<void>{
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let pending='',event='',data:string[]=[],bytes=0,done=false;
 function dispatch(){
  if(!data.length){event='';return;}
  const text=data.join('\n'),name=event;event='';data=[];
  let raw:unknown;try{raw=JSON.parse(text);}catch{invalid();}
  done=onEvent(name,raw)===true;
 }
 function line(value:string){
  if(!value){dispatch();return;}
  if(value.startsWith(':'))return;
  const at=value.indexOf(':'),field=at<0?value:value.slice(0,at),raw=at<0?'':value.slice(at+1),text=raw.startsWith(' ')?raw.slice(1):raw;
  if(field==='event')event=text;else if(field==='data')data.push(text);
 }
 function consume(eof=false){
  while(!done){const at=pending.search(/[\r\n]/);if(at<0)break;if(pending[at]==='\r'&&at===pending.length-1&&!eof)break;const size=pending[at]==='\r'&&pending[at+1]==='\n'?2:1,value=pending.slice(0,at);pending=pending.slice(at+size);line(value);}
  if(eof&&!done){if(pending){line(pending);pending='';}dispatch();}
 }
 function decode(value?:Uint8Array,stream=false){try{return decoder.decode(value,{stream});}catch{invalid();}}
 try{
  for(;;){const next=await reader.read();if(next.done){pending+=decode();consume(true);break;}bytes+=next.value.byteLength;if(bytes>maximumBytes)invalid('MODEL_RESPONSE_TOO_LARGE');pending+=decode(next.value,true);consume();if(done)break;}
  if(!done)invalid('MODEL_STREAM_INCOMPLETE');
 }finally{await reader.cancel().catch(()=>{});}
}

export function canonicalResponse(id:string,model:string,content:string,tools:{id:string;name:string;arguments:string}[],finish:string,usage?:{input:number;output:number}){
 return {id,model,choices:[{index:0,finish_reason:finish,message:{role:'assistant',content,tool_calls:tools.map(t=>({id:t.id,type:'function',function:{name:t.name,arguments:t.arguments}}))}}],...(usage?{usage:{prompt_tokens:usage.input,completion_tokens:usage.output}}:{})};
}

export function argumentsObject(value:string):Record<string,unknown>{
 try{const parsed:unknown=JSON.parse(value);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error();return parsed as Record<string,unknown>;}catch{throw new ModelError('MODEL_TOOL_ARGUMENTS_INVALID',false,'not-sent');}
}
