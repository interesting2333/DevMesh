import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readTraceContext,traceAsync,withTraceContext,currentTraceHeaders} from '../packages/storage-sqlite/dist/index.mjs';
import {CollaborationTelemetry} from '../packages/platform-core/dist/index.mjs';

test('Trace Context is validated, propagated and linked across asynchronous consumption',async()=>{
 assert.equal(readTraceContext('00-'+'0'.repeat(32)+'-'+'b'.repeat(16)+'-01'),undefined);
 const parent={traceparent:'00-'+'a'.repeat(32)+'-'+'b'.repeat(16)+'-01'},spans=[];
 const value=await withTraceContext({...parent,asyncBoundary:true},()=>traceAsync('agent.model',async()=>{assert.match(currentTraceHeaders().traceparent,/^00-a{32}-[a-f0-9]{16}-01$/);return 42;},{'devmesh.run_id':'run_1','prompt':'must-not-export'}),span=>spans.push(span));
 assert.equal(value,42);assert.equal(spans[0].parentSpanId,'');assert.deepEqual(spans[0].links,[{traceId:'a'.repeat(32),spanId:'b'.repeat(16)}]);assert.equal(spans[0].attributes.prompt,undefined);
 assert.equal(await traceAsync('agent.model',async()=>7,{},undefined,()=>{throw Error('sink unavailable');}),7);
});

test('OTLP export is bounded, omits sensitive fields and degrades without changing business results',async t=>{
 const bodies=[];let fail=false;const server=createServer(async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);bodies.push(JSON.parse(Buffer.concat(chunks)));res.writeHead(fail?503:200,{'content-type':'application/json'});res.end('{}');});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const telemetry=new CollaborationTelemetry('http://127.0.0.1:'+server.address().port+'/v1/traces','devmesh-test',2,500);
 let captured;await traceAsync('mcp.repo.writeFile',async()=>true,{'devmesh.run_id':'run_1'},undefined,span=>{captured=span;});
 telemetry.record({...captured,prompt:'must-not-export',attributes:{...captured.attributes,'api.key':'must-not-export'}});await telemetry.flush();assert.equal(telemetry.state,'ready');assert.equal(JSON.stringify(bodies).includes('must-not-export'),false);assert.equal(bodies[0].resourceSpans[0].scopeSpans[0].spans.length,1);
 fail=true;assert.equal(await traceAsync('agent.model',async()=>42,{},undefined,telemetry.record),42);await telemetry.flush();assert.equal(telemetry.state,'degraded');assert.equal(telemetry.dropped,1);
 telemetry.record(captured);telemetry.record(captured);telemetry.record(captured);assert.equal(telemetry.dropped,2);await telemetry.stop();
});
