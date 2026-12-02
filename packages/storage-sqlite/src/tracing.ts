import {AsyncLocalStorage} from 'node:async_hooks';
import {randomBytes} from 'node:crypto';
export interface TraceContext {traceparent:string;tracestate?:string|null;asyncBoundary?:boolean}
export interface TraceSpan {name:string;traceId:string;spanId:string;parentSpanId:string;startTimeUnixNano:string;endTimeUnixNano:string;failed:boolean;links:{traceId:string;spanId:string}[];attributes:Record<string,string>}
export type TraceSink=(span:TraceSpan)=>void;
const scope=new AsyncLocalStorage<{context:TraceContext;sink:TraceSink|undefined}>();
export function readTraceContext(value:unknown):TraceContext|undefined{if(typeof value!=='string')return;const m=/^00-([a-f0-9]{32})-([a-f0-9]{16})-([a-f0-9]{2})$/.exec(value);if(!m||/^0+$/.test(m[1]!)||/^0+$/.test(m[2]!))return;return {traceparent:'00-'+m[1]+'-'+m[2]+'-'+((parseInt(m[3]!,16)&1)?'01':'00')};}
export function currentTraceContext(){return scope.getStore()?.context;}
export function createTraceContext(parent?:TraceContext|null):TraceContext{const valid=readTraceContext(parent?.traceparent);return {traceparent:'00-'+(valid?.traceparent.split('-')[1]??randomBytes(16).toString('hex'))+'-'+randomBytes(8).toString('hex')+'-'+(valid?.traceparent.split('-')[3]??'01')};}
export function currentTraceHeaders():Record<string,string>{const context=currentTraceContext();return context?{traceparent:context.traceparent}:{};}
export function withTraceContext<T>(context:TraceContext,action:()=>T,sink?:TraceSink):T{return scope.run({context,sink:sink??scope.getStore()?.sink},action);}
export async function traceAsync<T>(name:string,action:()=>Promise<T>,attributes:Record<string,string>={},parent:TraceContext|undefined=currentTraceContext(),sink?:TraceSink):Promise<T>{
 const context=createTraceContext(parent),target=sink??scope.getStore()?.sink,start=BigInt(Date.now())*1000000n;let failed=false;
 try{return await withTraceContext(context,action,target);}catch(error){failed=true;throw error;}finally{if(target){const parts=context.traceparent.split('-'),safe=Object.fromEntries(Object.entries(attributes).filter(([key,value])=>/^devmesh\.(run_id|attempt_id|operation_id|endpoint_id|tool)$/.test(key)&&value.length<=256));try{target({name:name.slice(0,128),traceId:parts[1]!,spanId:parts[2]!,parentSpanId:parent?.asyncBoundary?'':parent?.traceparent.split('-')[2]??'',links:parent?.asyncBoundary?[{traceId:parent.traceparent.split('-')[1]!,spanId:parent.traceparent.split('-')[2]!}]:[],startTimeUnixNano:String(start),endTimeUnixNano:String(BigInt(Date.now())*1000000n),failed,attributes:safe});}catch{/* Telemetry cannot change business outcomes. */}}}
}
