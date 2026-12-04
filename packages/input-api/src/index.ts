import {mountConversationLive} from './conversation-live.js';
import {mountAssistantRoutes} from './assistant-tasks.js';
import type {AssistantBackend} from '@devmesh/contracts';
import {mountWorkbenchSpaceRoutes} from './workbench-spaces.js';
import type {WorkbenchDirectoryAccess} from './workbench-spaces.js';
import express from 'express';
import {mountConversationRoutes} from './conversations.js';
import type {ConversationAccess} from './conversations.js';
import {mountExportRoutes} from './export.js';
import {mountReviewRoutes} from './review.js';
import {mountAcceptanceRoutes} from './acceptance.js';
import type {AcceptanceAccess} from './acceptance.js';
export type {AcceptanceAccess} from './acceptance.js';
import type { Express, Request, Response, NextFunction } from 'express';
import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createProjectInput,createTaskInput,renameProjectInput,saveMessageInput,answerQuestionsInput,retryUnderstandingInput,commandBodies,idempotencyKey,ids,opaqueKey,parseContract,gitCommit,ContractError,errorCode,revision,sha256,modelProtocol } from '@devmesh/contracts';
import { canonical, StorageError } from '@devmesh/storage-sqlite';
import type { OperationResult } from '@devmesh/storage-sqlite';
import type { LocalContentStore } from '@devmesh/blob-store';
import { receiveUpload } from './upload.js';
import {mountReleaseRoutes} from './release.js';
import type {ReleaseAccessGateway} from './release.js';
export type {ReleaseAccessGateway} from './release.js';
import {mountPreviewRoutes} from './preview.js';
import {mountPreviewManagementRoutes} from './preview-management.js';
import {mountWorkbenchRoutes} from './workbench.js';
import type {PreviewAccessGateway} from './preview.js';
import {createInputAuthenticator} from './input-auth.js';
import type {Identity,IdentityResolver} from './input-auth.js';
export type {Identity,IdentityResolver} from './input-auth.js';
import {createWorkbenchEventServer} from './workbench-events-server.js';
import type {WorkbenchEventLimits} from './workbench-events-server.js';
import {createModelSettingsStore} from './model-settings.js';
import type {RuntimeModelSettings} from './model-settings.js';
import {mountMcpSettingsRoutes} from './mcp-settings.js';
import type {McpSettingsAccess} from './mcp-settings.js';
export type {McpSettingsAccess,LocalPlaywrightAccess} from './mcp-settings.js';
export {createModelSettingsStore} from './model-settings.js';
export type {RuntimeModelSettings} from './model-settings.js';
export type {WorkbenchEventLimits} from './workbench-events-server.js';
export type {PreviewAccessGateway} from './preview.js';

export interface TemplateBaseline { readonly version:string;readonly baseCommit:string }
export type InputApiOptions={enabled?:false}|{
  enabled:true; identityResolver?:IdentityResolver|undefined; baseline:TemplateBaseline;
  previewGateway?:PreviewAccessGateway|undefined;
  previewPolicies?:Readonly<Record<string,string>>|undefined;
  releaseGateway?:ReleaseAccessGateway|undefined;
  acceptance?:AcceptanceAccess|undefined;
  events?:WorkbenchEventLimits|undefined;
  settingsRoot?:string|undefined;
  applyModelSettings?:(value:RuntimeModelSettings)=>void|Promise<void>;
  mcpSettings?:McpSettingsAccess|undefined;
  conversations?:ConversationAccess|undefined;
  directories?:WorkbenchDirectoryAccess|undefined;
  assistant?:AssistantBackend|undefined;
  collaborationDiagnostics?:()=>{state:'ready'|'degraded'|'disabled';droppedSpans:number};
  maximumUploads?:number;diagnostic?:(detail:{requestId:string;error:unknown})=>void;
};
const runFile=promisify(execFile);
/** Resolve from a trusted repository, never a client path or commit field. */
export async function resolveTemplateBaseline(repositoryRoot:string,commit:string,templatePath='templates/web-crud-v1'):Promise<TemplateBaseline>{
  parseContract(gitCommit,commit);
  if(!/^[A-Za-z0-9][A-Za-z0-9_/-]*$/.test(templatePath)||templatePath.split('/').some(p=>p==='..'))throw new Error('Invalid trusted template path');
  const {stdout:resolved}=await runFile('git',['rev-parse','--verify',`${commit}^{commit}`],{cwd:repositoryRoot,timeout:30000,maxBuffer:1024});
  if(resolved.trim()!==commit)throw new Error('Template commit was not resolved exactly');
  const {stdout}=await runFile('git',['show',`${commit}:${templatePath}/template.json`],{cwd:repositoryRoot,timeout:30000,maxBuffer:64*1024});
  const manifest=JSON.parse(stdout) as {templateId?:unknown;revision?:unknown};
  const version=manifest.revision;
  if(typeof version!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(version))throw new Error('Template version is missing');
  return Object.freeze({version,baseCommit:commit});
}
function fail(code:string,status:number,message:string):never{throw new StorageError(code,status,message);}
const scalar=(value:unknown,name:string):string=>typeof value==='string'?value:fail('SCHEMA_INVALID',422,`${name} must occur once`);
const positive=(value:unknown,fallback:number,max:number)=>{
  if(value===undefined)return fallback;
  const text=scalar(value,'limit');if(!/^\d+$/.test(text)||Number(text)<1||Number(text)>max)fail('SCHEMA_INVALID',422,'Invalid page size');return Number(text);
};
const scopeMeta=(principalId:string,scopeId:string,request:Request)=>({principalId,scopeId,idempotencyKey:parseContract(idempotencyKey,request.headers['idempotency-key'])});

export function mountInputApi(app:Express,content:LocalContentStore,options:InputApiOptions={enabled:false}){
  if(!options.enabled)return {enabled:false as const,stopAdmission:()=>{},stop:async()=>{}};
  parseContract(gitCommit,options.baseline.baseCommit);parseContract(opaqueKey,options.baseline.version);
  const baseline=Object.freeze({...options.baseline}),maximumUploads=options.maximumUploads??4;
  if(!Number.isInteger(maximumUploads)||maximumUploads<1||maximumUploads>8)throw new Error('maximumUploads must be 1..8');
  const auth=createInputAuthenticator(options.identityResolver),events=createWorkbenchEventServer(content,auth,options.events);
  let accepting=true,activeUploads=0;
  const pending=new Map<Promise<void>,Request>();
  const router=express.Router(),identities=new WeakMap<Request,Identity>(),requestIds=new WeakMap<Request,string>();
  const route=(handler:(request:Request,response:Response,identity:Identity)=>Promise<void>)=>(request:Request,response:Response,next:NextFunction)=>{
    const work=Promise.resolve().then(()=>{if(!accepting)fail('SERVICE_STOPPING',503,'Input API is stopping');return handler(request,response,identities.get(request)!);});
    pending.set(work,request);work.catch(next).finally(()=>{pending.delete(work);});
  };
  router.use((request,response,next)=>{
    const requestId=`req_${randomUUID().replaceAll('-','')}`;requestIds.set(request,requestId);
    response.setHeader('Cache-Control','no-store');response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('X-Request-Id',requestId);
    const work=(async()=>{try{
      if(!accepting)fail('SERVICE_STOPPING',503,'Input API is stopping');
       const {principalId}=await auth.authenticate(request);
       if(!accepting)fail('SERVICE_STOPPING',503,'Input API is stopping');
       identities.set(request,{principalId});next();
    }catch(error){next(error);}})();
    pending.set(work,request);void work.finally(()=>{pending.delete(work);});
  });
  router.use(express.json({limit:256*1024,strict:true,type:'application/json'}));
  const conversationLive=mountConversationLive(router,content,route,auth);
  const bodyMeta=(request:Request,scope:string,identity:Identity)=>scopeMeta(identity.principalId,scope,request);
  const json=(request:Request)=>{if(!request.is('application/json'))fail('CONTENT_TYPE_INVALID',415,'Expected application/json');return request.body as unknown;};
  if(options.mcpSettings)mountMcpSettingsRoutes(router,options.mcpSettings,route,json);
  const modelSettings=options.settingsRoot?createModelSettingsStore(options.settingsRoot):undefined;
  const modelSettingsInput=z.strictObject({providerId:z.string().min(1).max(64),protocol:modelProtocol.optional(),endpoint:z.string().min(1).max(500),model:z.string().min(1).max(128),apiKey:z.string().min(1).max(500).optional()});
  if(modelSettings){
    let saving:Promise<unknown>=Promise.resolve();
    router.get('/settings/model',route(async(_request,response)=>{response.json(await modelSettings.getView());}));
    router.put('/settings/model',route(async(request,response)=>{
      const body=parseContract(modelSettingsInput,json(request));
      const work=saving.then(async()=>{
        const saved=await modelSettings.save(body);
        if(!options.applyModelSettings)return {...saved,applied:false,applicationMessage:'配置已保存，当前服务未提供模型应用入口。'};
        try{await options.applyModelSettings((await modelSettings.readForRuntime())!);return {...saved,applied:true};}
        catch{return {...saved,applied:false,applicationMessage:'配置已保存，但暂未应用；原接入保持可用，请重试保存。'};}
      });saving=work.catch(()=>{});response.json(await work);
    }));
    router.post('/settings/model\\:test',route(async(request,response)=>{const body=request.body===undefined?undefined:parseContract(modelSettingsInput.omit({model:true}),json(request));response.json(await modelSettings.test(body));}));
    router.post('/settings/model\\:models',route(async(request,response)=>{const body=parseContract(modelSettingsInput.omit({model:true}),json(request));response.json(await modelSettings.listModels(body));}));
  }
  const putBody=async(principalId:string,scopeId:string,key:string,text:string)=>{
    // A separate deterministic operation namespace protects content publication.
    const bytes=Buffer.from(text,'utf8'),hash=createHash('sha256').update(bytes).digest('hex');
    await content.putBytes({principalId,scopeId:`body.${scopeId}`,idempotencyKey:key},{kind:'content'},bytes,'text/plain; charset=utf-8');return hash;
  };
  const receipt=(operation:OperationResult)=>{
    const result=operation.result;if(!result||typeof result.projectId!=='string'||typeof result.runId!=='string'||typeof result.revision!=='number')fail('SERVICE_UNAVAILABLE',503,'Original operation receipt is unavailable');
    return {...operation,resource:{projectId:result.projectId,runId:result.runId,revision:result.revision},links:{operation:`/api/v1/operations/${operation.operationId}`}};
  };
  const controlRevisionOf=(request:Request)=>{
    const ifMatch=request.headers['if-match'];
    if(ifMatch===undefined)fail('PRECONDITION_REQUIRED',428,'If-Match control revision is required');
    const match=/^"r([1-9]\d*)"$/.exec(scalar(ifMatch,'If-Match'));
    if(!match)fail('PRECONDITION_INVALID',428,'If-Match must be the current control revision');
    return Number(match[1]);
  };
  const invocationCreate=z.strictObject({endpointId:opaqueKey,endpointRevision:revision,registryGenerationId:opaqueKey,inputManifestHash:sha256,definitionSnapshotHash:sha256});
  const invocationTransition=z.strictObject({expectedState:z.enum(['ACCEPTED','WORKING','INPUT_REQUIRED','COMPLETED','FAILED','CANCELED']),state:z.enum(['WORKING','INPUT_REQUIRED','COMPLETED','FAILED','CANCELED'])});
  const contentPinCreate=z.strictObject({contentHash:sha256,reason:z.string().min(1).max(500)});
  const publicTaskState=z.enum(['QUEUED','LEASED','COMPLETED','FAILED']);
  const publicTaskCreate=z.strictObject({kind:z.string().min(1).max(100),payload:z.record(z.string(),z.json()),quota:z.number().int().min(1).max(10000).optional()});
  const publicTaskClaim=z.strictObject({workerId:opaqueKey,leaseMs:z.number().int().min(1000).max(300000).optional()});
  const publicTaskComplete=z.strictObject({workerId:opaqueKey,outcome:z.enum(['COMPLETED','FAILED'])});
  const contentArchiveRequest=z.strictObject({contentHash:sha256});
  const exposureCard=z.strictObject({name:z.string().min(1).max(200),description:z.string().min(1).max(2000),version:z.string().min(1).max(50),skills:z.array(opaqueKey).min(1).max(64)});
  const exposureCreate=z.strictObject({agentKey:opaqueKey,card:exposureCard});
  router.post('/attachments',route(async(request,response,identity)=>{
    const meta=bodyMeta(request,'uploads',identity);
    if(activeUploads>=maximumUploads)fail('UPLOAD_CAPACITY',429,'Upload capacity is full');
    activeUploads++;
    try{
      const intake=await receiveUpload(request,content,identity.principalId,meta.idempotencyKey);
      if(intake.state!=='READY'||!intake.attachmentId)fail('UPLOAD_IN_PROGRESS',409,'Query the original upload result');
      const attachment=await content.storage.request('getInputAttachment',{principalId:identity.principalId,attachmentId:intake.attachmentId});
      response.status(201).json({attachment,operationId:intake.operationId});
    }finally{activeUploads--;}
  }));
  router.get('/attachments/:attachmentId',route(async(request,response,identity)=>{
    const attachmentId=parseContract(ids.attachment,request.params.attachmentId);
    response.json(await content.storage.request('getInputAttachment',{principalId:identity.principalId,attachmentId}));
  }));
  router.get('/attachments/:attachmentId/content',route(async(request,response,identity)=>{
    const attachmentId=parseContract(ids.attachment,request.params.attachmentId),principalId=identity.principalId;
    const attachment=await content.storage.request('getInputAttachment',{principalId,attachmentId});if(attachment.state!=='READY')fail('RESOURCE_NOT_FOUND',404,'Attachment has been removed');
    const bytes=await content.readBytes(principalId,{kind:'attachment',attachmentId},2*1024*1024);
    await content.storage.request('getInputAttachment',{principalId,attachmentId});
    response.type('text/plain; charset=utf-8').setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(attachment.name)}`);response.send(Buffer.from(bytes));
  }));
  router.delete('/attachments/:attachmentId',route(async(request,response,identity)=>{
    response.json(await content.storage.request('removeInputAttachment',{principalId:identity.principalId,attachmentId:parseContract(ids.attachment,request.params.attachmentId)}));
  }));
  router.post('/projects',route(async(request,response,identity)=>{
    const body=parseContract(createProjectInput,json(request)),meta=bodyMeta(request,'projects.create',identity);
    const name=body.name??([...body.initialRequest.text.trim()].slice(0,40).join('')||'新项目');
    const bodyHash=await putBody(identity.principalId,'projects.create',meta.idempotencyKey,body.initialRequest.text);
    const operation=await content.storage.request('createInputProject',{meta,name,baseCommit:baseline.baseCommit,bodyHash,attachmentIds:body.initialRequest.attachmentIds,clientDraftId:body.clientDraftId});
    response.status(201).json(receipt(operation));
  }));
  router.put('/projects/:projectId/name',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),meta=bodyMeta(request,projectId,identity),body=parseContract(renameProjectInput,json(request));
    response.json(await content.storage.request('renameInputProject',{meta,projectId,body}));
  }));
  router.post('/projects/:projectId/tasks',route(async(request,response,identity)=>{
    const body=parseContract(createTaskInput,json(request)),projectId=parseContract(ids.project,request.params.projectId),meta=bodyMeta(request,projectId,identity);
    // Authorize before a potentially durable content write; commit rechecks it.
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:true});
    const bodyHash=await putBody(identity.principalId,projectId,meta.idempotencyKey,body.goal.text);
    response.status(201).json(receipt(await content.storage.request('createInputTask',{meta,projectId,bodyHash,body,...(request.headers['if-match']!==undefined?{ifMatch:scalar(request.headers['if-match'],'If-Match')}:{})})));
  }));
  router.post('/runs/:runId/messages',route(async(request,response,identity)=>{
    const body=parseContract(saveMessageInput,json(request)),runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity);
    // A scoped lookup checks visibility before publishing body bytes.
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:true});
    const bodyHash=await putBody(identity.principalId,runId,meta.idempotencyKey,body.text);
    response.status(202).json(receipt(await content.storage.request('appendInputMessage',{meta,runId,bodyHash,body,...(request.headers['if-match']!==undefined?{ifMatch:scalar(request.headers['if-match'],'If-Match')}:{})})));
  }));
  router.get('/runs/:runId/understanding',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId);
    const requirementRevision=request.query.requirementRevision===undefined?undefined:positive(request.query.requirementRevision,1,Number.MAX_SAFE_INTEGER);
    response.json(await content.storage.request('getUnderstanding',{runId,principalId:identity.principalId,...(requirementRevision===undefined?{}:{requirementRevision})}));
  }));
  router.post('/runs/:runId/questions\\:answer',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(answerQuestionsInput,json(request));
    const ifMatch=request.headers['if-match'];
    response.status(202).json(receipt(await content.storage.request('answerPreparationQuestions',{meta,runId,body,...(ifMatch===undefined?{}:{ifMatch:scalar(ifMatch,'If-Match')})})));
  }));
  router.post('/runs/:runId/understanding\\:retry',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(retryUnderstandingInput,json(request));
    const ifMatch=request.headers['if-match'];
    response.status(202).json(receipt(await content.storage.request('retryPreparationInterpretation',{meta,runId,...body,...(ifMatch===undefined?{}:{ifMatch:scalar(ifMatch,'If-Match')})})));
  }));
  router.get('/runs/:runId/plans',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId);
    const planRevision=request.query.revision===undefined?undefined:positive(request.query.revision,1,Number.MAX_SAFE_INTEGER);
    const review=await content.storage.request('getPlanReview',{runId,principalId:identity.principalId,...(planRevision===undefined?{}:{planRevision})});
    if(review.mode==='current')response.setHeader('ETag',`"r${review.resourceRevision}"`);
    response.json(review);
  }));
  router.post('/runs/:runId/plans/:planRevision\\:confirm',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(commandBodies.ConfirmPlan,json(request));
    const planRevision=positive(request.params.planRevision,1,Number.MAX_SAFE_INTEGER),ifMatch=request.headers['if-match'];
    response.status(202).json(receipt(await content.storage.request('confirmReviewedPlan',{meta,runId,planRevision,...body,...(ifMatch===undefined?{}:{ifMatch:scalar(ifMatch,'If-Match')})})));
  }));
  router.post('/runs/:runId\\:pause',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(commandBodies.PauseRun,json(request)),controlRevision=controlRevisionOf(request);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:true});
    response.status(202).json(receipt(await content.storage.request('pauseRun',{meta,runId,controlRevision,...(body.reason===undefined?{}:{reason:body.reason})})));
  }));
  router.post('/runs/:runId\\:cancel',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(commandBodies.CancelRun,json(request)),controlRevision=controlRevisionOf(request);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:true});
    response.status(202).json(receipt(await content.storage.request('cancelRun',{meta,runId,controlRevision,impactReviewHash:body.impactReviewHash})));
  }));
  router.post('/runs/:runId\\:resume',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(commandBodies.ResumeRun,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:true});
    response.status(202).json(receipt(await content.storage.request('resumeRun',{meta,runId,controlRevision:body.controlRevision,recoveryReviewHash:body.recoveryReviewHash})));
  }));
  router.get('/runs/:runId/control',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:false});
    response.json(await content.storage.request('getControlStatus',{runId}));
  }));
  router.post('/runs/:runId/changes',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(commandBodies.ProposeChange,json(request)),ifMatch=request.headers['if-match'];
    if(ifMatch===undefined)fail('PRECONDITION_REQUIRED',428,'If-Match resource revision is required');
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:true});
    response.status(202).json(receipt(await content.storage.request('proposeChange',{meta,runId,sourceMessageId:body.sourceMessageId,proposedText:body.proposedText,ifMatch:scalar(ifMatch,'If-Match')})));
  }));
  router.post('/changes/:changeId\\:decide',route(async(request,response,identity)=>{
    const changeId=parseContract(ids.change,request.params.changeId),meta=bodyMeta(request,changeId,identity),body=parseContract(commandBodies.DecideChange,json(request));
    const change=await content.storage.request('getChange',{changeId});
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId:change.runId,write:true});
    response.status(202).json(receipt(await content.storage.request('decideChange',{meta,changeId,action:body.action,basisHash:body.basisHash})));
  }));
  router.get('/runs/:runId/changes',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),limit=positive(request.query.limit??'50',1,100);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:false});
    response.json({changes:await content.storage.request('listChanges',{runId,limit})});
  }));
  router.get('/changes/:changeId',route(async(request,response,identity)=>{
    const changeId=parseContract(ids.change,request.params.changeId),change=await content.storage.request('getChange',{changeId});
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId:change.runId,write:false});
    response.json(change);
  }));
  router.post('/runs/:runId\\:redo',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(commandBodies.RedoRun,json(request)),ifMatch=request.headers['if-match'];
    if(ifMatch===undefined)fail('PRECONDITION_REQUIRED',428,'If-Match resource revision is required');
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:true});
    response.status(202).json(receipt(await content.storage.request('redoRun',{meta,runId,redoReviewHash:body.redoReviewHash,ifMatch:scalar(ifMatch,'If-Match')})));
  }));
  router.post('/runs/:runId/config-adjustments',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),meta=bodyMeta(request,runId,identity),body=parseContract(commandBodies.ProposeConfigAdjustment,json(request)),ifMatch=request.headers['if-match'];
    if(ifMatch===undefined)fail('PRECONDITION_REQUIRED',428,'If-Match resource revision is required');
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:true});
    response.status(202).json(receipt(await content.storage.request('proposeConfigAdjustment',{meta,runId,config:body.config,ifMatch:scalar(ifMatch,'If-Match')})));
  }));
  router.post('/config-adjustments/:adjustmentId\\:confirm',route(async(request,response,identity)=>{
    const adjustmentId=parseContract(opaqueKey,request.params.adjustmentId),meta=bodyMeta(request,adjustmentId,identity),adjustment=await content.storage.request('getConfigAdjustment',{adjustmentId});
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId:adjustment.runId,write:true});
    response.status(202).json(receipt(await content.storage.request('confirmConfigAdjustment',{meta,adjustmentId})));
  }));
  router.get('/runs/:runId/config-adjustments',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.params.runId),limit=positive(request.query.limit??'50',1,100);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:false});
    response.json({adjustments:await content.storage.request('listConfigAdjustments',{runId,limit})});
  }));
  router.get('/config-adjustments/:adjustmentId',route(async(request,response,identity)=>{
    const adjustmentId=parseContract(opaqueKey,request.params.adjustmentId),adjustment=await content.storage.request('getConfigAdjustment',{adjustmentId});
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId:adjustment.runId,write:false});
    response.json(adjustment);
  }));
  router.get('/config/generation',route(async(request,response,identity)=>{
    const runId=parseContract(ids.run,request.query.runId as string);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,runId,write:false});
    response.json(await content.storage.request('getConfigGeneration',{}));
  }));
  router.post('/projects/:projectId/invocations',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),meta=bodyMeta(request,projectId,identity),body=parseContract(invocationCreate,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:true});
    const snapshot=await content.storage.request('getRegistrySnapshot',{});
    if(snapshot.generationId!==null){
      const endpoint=snapshot.endpoints.find(candidate=>candidate.config.endpointId===body.endpointId&&candidate.config.revision===body.endpointRevision);
      if(!endpoint||snapshot.generationId!==body.registryGenerationId)fail('ENDPOINT_UNAVAILABLE',503,'Endpoint is not in the active registry generation');
    }
    response.status(202).json(await content.storage.request('createInvocation',{meta,projectId,...body}));
  }));
  router.get('/projects/:projectId/invocations',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),limit=positive(request.query.limit??'50',1,100);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json({invocations:await content.storage.request('listInvocations',{projectId,limit})});
  }));
  router.get('/invocations/:invocationId',route(async(request,response,identity)=>{
    const invocation=await content.storage.request('getInvocation',{invocationId:parseContract(opaqueKey,request.params.invocationId)});
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId:invocation.projectId,write:false});
    response.json(invocation);
  }));
  router.post('/invocations/:invocationId\\:transition',route(async(request,response,identity)=>{
    const invocationId=parseContract(opaqueKey,request.params.invocationId),invocation=await content.storage.request('getInvocation',{invocationId}),meta=bodyMeta(request,invocation.projectId,identity),body=parseContract(invocationTransition,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId:invocation.projectId,write:true});
    response.status(202).json(await content.storage.request('transitionInvocation',{meta,invocationId,expectedState:body.expectedState,state:body.state}));
  }));
  router.post('/projects/:projectId/content-pins',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),meta=bodyMeta(request,projectId,identity),body=parseContract(contentPinCreate,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:true});
    response.status(202).json(await content.storage.request('pinContent',{meta,contentHash:body.contentHash,reason:body.reason}));
  }));
  router.get('/projects/:projectId/content-pins',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),hash=request.query.contentHash===undefined?undefined:parseContract(sha256,request.query.contentHash);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json({pins:await content.storage.request('listContentPins',{...(hash===undefined?{}:{contentHash:hash}),activeOnly:request.query.activeOnly!=='false'})});
  }));
  router.post('/projects/:projectId/content-pins/:pinId\\:release',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),pinId=parseContract(opaqueKey,request.params.pinId),meta=bodyMeta(request,projectId,identity);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:true});
    response.status(202).json(await content.storage.request('releaseContentPin',{meta,pinId}));
  }));
  router.get('/storage/diagnostics',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.query.projectId as string);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json(await content.storage.request('getStorageDiagnostics',{}));
  }));
  router.post('/projects/:projectId/public-tasks',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),meta=bodyMeta(request,projectId,identity),body=parseContract(publicTaskCreate,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:true});
    response.status(202).json(await content.storage.request('enqueuePublicTask',{meta,projectId,kind:body.kind,payload:body.payload,...(body.quota===undefined?{}:{quota:body.quota})}));
  }));
  router.get('/projects/:projectId/public-tasks',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),state=request.query.state===undefined?undefined:parseContract(publicTaskState,request.query.state),limit=positive(request.query.limit??'50',1,200);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json({tasks:await content.storage.request('listPublicTasks',{projectId,limit,...(state===undefined?{}:{state})})});
  }));
  router.post('/projects/:projectId/public-tasks\\:claim',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),meta=bodyMeta(request,projectId,identity),body=parseContract(publicTaskClaim,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:true});
    response.json({task:await content.storage.request('claimPublicTask',{meta,projectId,workerId:body.workerId,...(body.leaseMs===undefined?{}:{leaseMs:body.leaseMs})})});
  }));
  router.get('/public-tasks/:taskKey',route(async(request,response,identity)=>{
    const task=await content.storage.request('getPublicTask',{taskKey:parseContract(opaqueKey,request.params.taskKey)});
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId:task.projectId,write:false});
    response.json(task);
  }));
  router.post('/public-tasks/:taskKey\\:complete',route(async(request,response,identity)=>{
    const taskKey=parseContract(opaqueKey,request.params.taskKey),task=await content.storage.request('getPublicTask',{taskKey}),meta=bodyMeta(request,task.projectId,identity),body=parseContract(publicTaskComplete,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId:task.projectId,write:true});
    response.status(202).json(await content.storage.request('completePublicTask',{meta,taskKey,workerId:body.workerId,outcome:body.outcome}));
  }));
  router.post('/projects/:projectId/content-archive',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),meta=bodyMeta(request,projectId,identity),body=parseContract(contentArchiveRequest,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:true});
    response.status(202).json(await content.storage.request('requestContentArchive',{meta,projectId,contentHash:body.contentHash}));
  }));
  router.get('/projects/:projectId/content-archive',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),hash=request.query.contentHash===undefined?undefined:parseContract(sha256,request.query.contentHash),state=request.query.state===undefined?undefined:parseContract(z.enum(['REQUESTED','ACKED','CANCELED']),request.query.state);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json({archives:await content.storage.request('listContentArchives',{projectId,limit:positive(request.query.limit??'50',1,200),...(hash===undefined?{}:{contentHash:hash}),...(state===undefined?{}:{state})})});
  }));
  router.get('/content-archives/:archiveId',route(async(request,response,identity)=>{
    const archive=await content.storage.request('getContentArchive',{archiveId:parseContract(opaqueKey,request.params.archiveId)});
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId:archive.projectId,write:false});
    response.json(archive);
  }));
  router.post('/content-archives/:archiveId\\:ack',route(async(request,response,identity)=>{
    const archiveId=parseContract(opaqueKey,request.params.archiveId),archive=await content.storage.request('getContentArchive',{archiveId}),meta=bodyMeta(request,archive.projectId,identity);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId:archive.projectId,write:true});
    response.status(202).json(await content.storage.request('ackContentArchive',{meta,archiveId}));
  }));
  router.get('/projects/:projectId/stats',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json(await content.storage.request('getProjectStats',{projectId}));
  }));
  router.get('/projects/:projectId/config-export',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json(await content.storage.request('getProjectConfigExport',{projectId}));
  }));
  router.get('/projects/:projectId/history-export',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),cutoffAt=request.query.cutoffAt===undefined?undefined:parseContract(z.string().datetime(),request.query.cutoffAt);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json(await content.storage.request('exportProjectHistory',{projectId,...(cutoffAt===undefined?{}:{cutoffAt})}));
  }));
  router.post('/projects/:projectId/exposures',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),meta=bodyMeta(request,projectId,identity),body=parseContract(exposureCreate,json(request));
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:true});
    response.status(202).json(await content.storage.request('createExposureDraft',{meta,projectId,agentKey:body.agentKey,card:body.card}));
  }));
  router.get('/projects/:projectId/exposures',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),state=request.query.state===undefined?undefined:parseContract(z.enum(['DRAFT','VALIDATED','PUBLISHED','DRAINING','RETIRED']),request.query.state);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json({exposures:await content.storage.request('listExposures',{projectId,limit:positive(request.query.limit??'50',1,200),...(state===undefined?{}:{state})})});
  }));
  router.get('/projects/:projectId/agent-catalog',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId,write:false});
    response.json({exposures:await content.storage.request('getExposureCatalog',{projectId})});
  }));
  router.get('/exposures/:exposureId',route(async(request,response,identity)=>{
    const exposure=await content.storage.request('getExposure',{exposureId:parseContract(opaqueKey,request.params.exposureId)});
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId:exposure.projectId,write:false});
    response.json(exposure);
  }));
  for(const action of ['validate','publish','drain','retire'] as const)router.post(`/exposures/:exposureId\\:${action}`,route(async(request,response,identity)=>{
    const exposureId=parseContract(opaqueKey,request.params.exposureId),exposure=await content.storage.request('getExposure',{exposureId}),meta=bodyMeta(request,exposure.projectId,identity);
    await content.storage.request('checkInputAccess',{principalId:identity.principalId,projectId:exposure.projectId,write:true});
    const method=({validate:'validateExposure',publish:'publishExposure',drain:'drainExposure',retire:'retireExposure'} as const)[action];
    response.status(202).json(await content.storage.request(method,{meta,exposureId}));
  }));
  router.get('/operations/lookup',route(async(request,response,identity)=>{
    const includeAbsence=request.query.includeAbsence===undefined?'false':scalar(request.query.includeAbsence,'includeAbsence');
    if(!['true','false'].includes(includeAbsence))fail('SCHEMA_INVALID',422,'Invalid absence selection');
    const scope=parseContract(opaqueKey,request.query.scope),key=parseContract(idempotencyKey,request.query.key);
    const result=await content.storage.request('lookupInputOperation',{principalId:identity.principalId,scopeId:scope,idempotencyKey:key});
    if(includeAbsence==='true'){response.json({principalId:identity.principalId,scope,key,operation:result});return;}
    if(!result)fail('RESOURCE_NOT_FOUND',404,'Original operation has not been recorded');response.json(result);
  }));
  router.get('/operations/:operationId',route(async(request,response,identity)=>{
    response.json(await content.storage.request('getInputOperation',{principalId:identity.principalId,operationId:parseContract(ids.operation,request.params.operationId)}));
  }));
  router.get('/projects',route(async(request,response,identity)=>{
    let cursor:{updatedAt:string;projectId:string}|undefined;
    if(request.query.cursor!==undefined){try{const encoded=scalar(request.query.cursor,'cursor');if(encoded.length>1024)throw new Error();const value=Buffer.from(encoded,'base64url').toString('utf8');if(value.length>512)throw new Error();cursor=JSON.parse(value) as typeof cursor;}catch{fail('SCHEMA_INVALID',422,'Invalid project cursor');}}
    const page=await content.storage.request('listInputProjects',{principalId:identity.principalId,limit:positive(request.query.limit,20,100),...(cursor?{cursor}:{})});
    response.json({...page,nextCursor:page.nextCursor?Buffer.from(canonical(page.nextCursor)).toString('base64url'):null});
  }));
  router.get('/projects/:projectId/workspace',route(async(request,response,identity)=>{
    const projectId=parseContract(ids.project,request.params.projectId),principalId=identity.principalId;
    const snapshot=await content.storage.request('getInputWorkspace',{principalId,projectId,...(request.query.runId!==undefined?{runId:parseContract(ids.run,request.query.runId)}:{}),...(request.query.afterMessageId!==undefined?{afterMessageId:scalar(request.query.afterMessageId,'afterMessageId')}:{}),limit:positive(request.query.limit,50,200)});
    const messages=[];
    for(const message of snapshot.messages)messages.push({...message,text:await content.readText(principalId,{kind:'artifact',artifactId:message.bodyArtifactId},256*1024)});
    // Recheck current membership after asynchronous immutable body reads, while
    // returning the original metadata/cursor snapshot rather than a mixed one.
    await content.storage.request('checkInputAccess',{principalId,projectId});
    response.setHeader('ETag',`"r${snapshot.run.resourceRevision}"`);response.json({...snapshot,messages,templateBaseline:baseline});
  }));
  router.get('/projects/:projectId/runs/:runId/events',route(async(request,response,identity)=>{
    const after=request.query.afterSeq===undefined?'0':scalar(request.query.afterSeq,'afterSeq');if(!/^\d+$/.test(after)||!Number.isSafeInteger(Number(after)))fail('SCHEMA_INVALID',422,'Invalid event cursor');
    response.json(await content.storage.request('listInputEvents',{principalId:identity.principalId,projectId:parseContract(ids.project,request.params.projectId),runId:parseContract(ids.run,request.params.runId),afterSeq:Number(after),limit:positive(request.query.limit,50,200)}));
  }));
  mountWorkbenchSpaceRoutes(router,content,route,options.directories);
  mountConversationRoutes(router,content,route,options.conversations,options.directories);
  mountAssistantRoutes(router,content,route,options.assistant);
  mountWorkbenchRoutes(router,content,route,!!options.conversations,options.conversations?.admission?.()!==false,options.collaborationDiagnostics);
  mountPreviewRoutes(router,content,options.previewGateway,route);
  mountPreviewManagementRoutes(router,content,options.previewPolicies,route);
  mountExportRoutes(router,content,route);
  mountReviewRoutes(router,content,route);
  mountAcceptanceRoutes(router,content,options.acceptance,route);
  mountReleaseRoutes(router,content,options.releaseGateway,route);
  router.use((error:unknown,request:Request,response:Response,_next:NextFunction)=>{
    const framework=error as {type?:string;status?:number};
    const schemaFailure=error instanceof ContractError||Boolean(error&&typeof error==='object'&&'issues' in error);
    const originalStatus=error instanceof StorageError||error instanceof ContractError?error.status:framework.type==='entity.too.large'?413:framework.type==='entity.parse.failed'||schemaFailure?422:500;
    const candidate=error instanceof StorageError||error instanceof ContractError?error.code:framework.type==='entity.too.large'?'REQUEST_TOO_LARGE':framework.type==='entity.parse.failed'?'JSON_INVALID':schemaFailure?'SCHEMA_INVALID':'SERVICE_UNAVAILABLE';
    const recognized=errorCode.safeParse(candidate).success,code=recognized?candidate:'SERVICE_UNAVAILABLE',status=recognized?originalStatus:503;
    const requestId=requestIds.get(request)??`req_${randomUUID().replaceAll('-','')}`;
    try{options.diagnostic?.({requestId,error});}catch{/* Diagnostic sinks cannot change an HTTP result. */}
    if(!request.complete&&!response.headersSent){response.setHeader('Connection','close');response.once('finish',()=>request.destroy());}
    const details=error instanceof StorageError&&['PLAN_INVALID','PLAN_SUPERSEDED'].includes(code)?error.details:{};
    if(!response.headersSent&&!response.destroyed)response.status(status).json({error:{code,message:status>=500?'Service is unavailable; query the original operation before retrying':'Request could not be accepted',requestId,retryable:status>=500||status===429,details}});
  });
  app.use('/api/v1',router);
  function stopAdmission(){accepting=false;auth.stop();events.stopAdmission();conversationLive.stop();}
  return {enabled:true as const,attachEvents:events.attach,publishConversationProgress:conversationLive.publish,publishModelProgress:events.publishModelProgress,stopAdmission,async stop(){
    stopAdmission();
    const timer=setTimeout(()=>{for(const request of pending.values())request.destroy();},10000);timer.unref();
    try{await Promise.all([events.stop(),Promise.allSettled(pending.keys())]);}finally{clearTimeout(timer);}
  }};
}
