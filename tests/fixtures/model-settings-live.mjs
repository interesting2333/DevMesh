import {createServer} from 'node:http';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openLocalStorage} from '../../packages/blob-store/dist/index.mjs';
import {startPlatform} from '../../packages/platform-core/dist/index.mjs';

export async function modelSettingsPlatform(t,respond){
 const root=mkdtempSync(join(tmpdir(),'devmesh-live-models-')),options={dataRoot:join(root,'control'),backupRoot:join(root,'backups'),runnerDataRoot:join(root,'runner'),minimumFreeBytes:0};
 const local=await openLocalStorage({...options,initialize:true});await local.close();const records=[];
 const upstream=createServer(async(request,response)=>{
  let text='';for await(const part of request)text+=part;
  const body=text?JSON.parse(text):null,record={url:request.url,key:request.headers.authorization,body};records.push(record);
  if(request.method==='GET'){response.setHeader('content-type','application/json');response.end(JSON.stringify({data:[{id:'model-a'},{id:'model-b'}]}));return;}
  await respond(record,response);
 });
 upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
 const repositoryRoot=fileURLToPath(new URL('../../',import.meta.url)),commit=execFileSync('git',['rev-parse','HEAD'],{cwd:repositoryRoot,encoding:'utf8'}).trim();
 let server=await startPlatform({host:'127.0.0.1',port:0,shutdownTimeoutMs:500,storage:options,inputApi:{repositoryRoot,commit,templatePath:'templates/web-crud-v1'}},{identityResolver:()=>({principalId:'user_1'})});
 const origin=`http://127.0.0.1:${server.address.port}`;
 t.after(async()=>{await server.stop();upstream.closeAllConnections();await new Promise(resolve=>upstream.close(resolve));rmSync(root,{recursive:true,force:true});});
 const call=async(path,body,method=body===undefined?'GET':'POST')=>{
  const response=await fetch(origin+'/api/v1'+path,{method,...(body!==undefined?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()};
 };
 return {root,options,origin,server,records,call,endpoint:`http://127.0.0.1:${upstream.address().port}/v1`,restart:async()=>{await server.stop();server=await startPlatform({host:'127.0.0.1',port:0,shutdownTimeoutMs:500,storage:options,inputApi:{repositoryRoot,commit,templatePath:'templates/web-crud-v1'}},{identityResolver:()=>({principalId:'user_1'})});return `http://127.0.0.1:${server.address.port}`;}};
}

export function streamModelReply(record,response,text){
 const value={reply:text,intent:'QUERY',action:'NONE',goal:'',planOnly:false,answers:[]};
 response.setHeader('content-type','text/event-stream');
 response.end('data: '+JSON.stringify({id:'reply_fixture',model:record.body.model,choices:[{index:0,delta:{role:'assistant',content:JSON.stringify(value)},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
}
