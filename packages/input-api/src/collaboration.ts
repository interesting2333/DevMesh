import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {ids,opaqueKey,sha256,operationPreflight,workSelectionRequirement} from '@devmesh/contracts';
import type {CollaborationView} from '@devmesh/contracts';
import {StorageError,canonical} from '@devmesh/storage-sqlite';
import type {LocalContentStore} from '@devmesh/blob-store';
import type {Router,Request,Response,RequestHandler} from 'express';
import type {Identity} from './index.js';
type Route=(handler:(request:Request,response:Response,identity:Identity)=>Promise<void>)=>RequestHandler;
type Cached={principalId:string;runId:string;workId:string|undefined;view:CollaborationView;expires:number;bytes:number;paged:boolean};
export function mountCollaborationRoutes(router:Router,content:LocalContentStore,route:Route,diagnostics?:(()=>{state:'ready'|'degraded'|'disabled';droppedSpans:number})){
 const secret=randomBytes(32),cache=new Map<string,Cached>();
 const sign=(body:string)=>createHmac('sha256',secret).update(body).digest('base64url');
 const encode=(snapshot:string,offset:number)=>{const body=Buffer.from(JSON.stringify({snapshot,offset})).toString('base64url');return body+'.'+sign(body);};
 function decode(cursor:string){const [body,signature]=cursor.split('.');if(!body||!signature)throw new StorageError('COLLABORATION_CURSOR_INVALID',409,'Reload collaboration snapshot');const expected=Buffer.from(sign(body)),actual=Buffer.from(signature);if(expected.length!==actual.length||!timingSafeEqual(expected,actual))throw new StorageError('COLLABORATION_CURSOR_INVALID',409,'Reload collaboration snapshot');return z.strictObject({snapshot:z.uuid(),offset:z.number().int().min(0).max(10000)}).parse(JSON.parse(Buffer.from(body,'base64url').toString('utf8')));}
 router.get('/runs/:runId/collaboration',route(async(req,res,identity)=>{
  const runId=ids.run.parse(req.params.runId),query=z.strictObject({workId:ids.work.optional(),cursor:z.string().max(2048).optional(),limit:z.coerce.number().int().min(1).max(200).default(50)}).parse(req.query);
  await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId});
  for(const [id,item] of cache)if(item.expires<=Date.now())cache.delete(id);
  let id:string,offset=0,item:Cached|undefined;
  if(query.cursor){const decoded=decode(query.cursor);id=decoded.snapshot;offset=decoded.offset;item=cache.get(id);if(!item||item.principalId!==identity.principalId||item.runId!==runId||item.workId!==query.workId)throw new StorageError('COLLABORATION_SNAPSHOT_EXPIRED',409,'Reload collaboration snapshot');}
  else{const view=await content.storage.request('getCollaboration',{principalId:identity.principalId,runId,...(query.workId?{workId:query.workId}:{})}),bytes=Buffer.byteLength(JSON.stringify(view));if(bytes>2*1024*1024)throw new StorageError('COLLABORATION_SCOPE_TOO_LARGE',422,'Select a Work');id=randomUUID();item={principalId:identity.principalId,runId,workId:query.workId,view,bytes,paged:false,expires:Date.now()+300000};const siblings=[...cache].filter(([,v])=>v.principalId===identity.principalId&&v.runId===runId);while(siblings.length>=2){const at=siblings.findIndex(([,value])=>!value.paged);cache.delete(siblings.splice(at<0?0:at,1)[0]![0]);}while([...cache.values()].reduce((sum,v)=>sum+v.bytes,bytes)>16*1024*1024&&cache.size)cache.delete(cache.keys().next().value!);cache.set(id,item);}
  await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId});
  const end=Math.min(offset+query.limit,item.view.nodes.length);
  if(query.cursor)item.paged=end<item.view.nodes.length;
  res.json({...item.view,...(diagnostics?{telemetryStatus:diagnostics()}:{}),nodes:item.view.nodes.slice(offset,end),nextCursor:end<item.view.nodes.length?encode(id,end):null,snapshotId:id});
 }));
 router.post('/runs/:runId/plans/:planRevision/execution-profile',route(async(req,res,identity)=>{
  const runId=ids.run.parse(req.params.runId),planRevision=z.coerce.number().int().positive().parse(req.params.planRevision),body=z.strictObject({selectionPolicyVersion:opaqueKey,works:z.array(workSelectionRequirement).min(1).max(30)}).parse(req.body);
  const basis={schemaVersion:'devmesh.plan-execution-profile.v1' as const,runId,planRevision,...body},profileHash=createHash('sha256').update(canonical(basis)).digest('hex');
  res.json(await content.storage.request('configurePlanExecutionProfile',{principalId:identity.principalId,profile:{...basis,profileHash}}));
 }));
 router.get('/runs/:runId/team',route(async(req,res,identity)=>{const view=await content.storage.request('getCollaboration',{principalId:identity.principalId,runId:ids.run.parse(req.params.runId)});res.json({runId:view.runId,works:view.works,limitations:view.limitations});}));
 router.get('/runs/:runId/operation-preflights/:preflightId',route(async(req,res,identity)=>{res.json(await content.storage.request('getOperationPreflight',{principalId:identity.principalId,runId:ids.run.parse(req.params.runId),preflightId:opaqueKey.parse(req.params.preflightId)}));}));
 router.post('/runs/:runId/recovery-checks',route(async(req,res,identity)=>{const body=z.strictObject({attemptId:ids.attempt}).parse(req.body),requestKey=z.uuid().parse(req.header('idempotency-key'));res.status(202).json(await content.storage.request('createRecoveryCheck',{principalId:identity.principalId,runId:ids.run.parse(req.params.runId),attemptId:body.attemptId,requestKey}));}));
 router.get('/runs/:runId/recovery-checks/:checkId',route(async(req,res,identity)=>{res.json(await content.storage.request('getRecoveryCheck',{principalId:identity.principalId,runId:ids.run.parse(req.params.runId),checkId:opaqueKey.parse(req.params.checkId)}));}));
 router.post('/runs/:runId/operation-preflights',route(async(req,res,identity)=>{
  const runId=ids.run.parse(req.params.runId),body=z.strictObject({workId:ids.work,mode:z.literal('PLAN_SCOPE'),toolName:opaqueKey,args:z.record(z.string(),z.json())}).parse(req.body);
  const basis=await content.storage.request('inspectWorkScope',{principalId:identity.principalId,runId,workId:body.workId});
  const path=typeof body.args.path==='string'?body.args.path:null,supported=['repo.writeFile','repo.deleteFile'].includes(body.toolName),within=path!==null&&basis.writeScope.some(scope=>path===scope||path.startsWith(scope+'/'))&&!path.split('/').some(x=>!x||x==='..'||x==='.')&&!/[\\:]/.test(path)&&!path.startsWith('/');
  const record=operationPreflight.parse({preflightId:'preflight_'+randomUUID().replaceAll('-',''),runId,workId:body.workId,attemptId:null,principalId:identity.principalId,mode:'PLAN_SCOPE',toolName:body.toolName,operationId:null,argsHash:createHash('sha256').update(canonical(body.args)).digest('hex'),planRevision:basis.planRevision,profileHash:basis.profileHash,policyVersion:'task-scope.v1',roleConfigHash:null,grantId:null,activationId:null,runEpoch:basis.runEpoch,workEpoch:basis.workEpoch,targetFacts:path?[{resourceId:path,expectedHash:sha256.safeParse(body.args.expectedSha256).success?body.args.expectedSha256:null}]:[],decision:!supported?'UNSUPPORTED':within?'ALLOW':'DENY',reasonCodes:[!supported?'PREFLIGHT_UNSUPPORTED':within?'PLAN_SCOPE_MATCHED':'WRITE_SCOPE_DENIED'],checkedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString()});
  await content.storage.request('recordOperationPreflight',{record});res.json({mode:record.mode,decision:record.decision,preflightId:record.preflightId,reasonCodes:record.reasonCodes,targetFacts:record.targetFacts,expiresAt:record.expiresAt,executionAuthorized:false});
 }));
}
