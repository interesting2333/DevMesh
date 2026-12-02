import {randomUUID} from 'node:crypto';
import type {EndpointConfig} from '@devmesh/storage-sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import type {AgentRegistry,CredentialResolver} from '@devmesh/a2a-adapter';
import {scheduledWorkClient} from '@devmesh/a2a-adapter';
import type {Request,ScheduledCandidate,ScheduledDispatch,SqliteStorage} from '@devmesh/storage-sqlite';
import {createTraceContext,traceAsync,withTraceContext} from '@devmesh/storage-sqlite';
import type {TraceSink} from '@devmesh/storage-sqlite';
import {StorageError} from '@devmesh/storage-sqlite';

type Admission=Request<'admitScheduledWork'>;
type ResourcePlan=Pick<Admission,'runnerId'|'reservationKey'|'runnerCapacity'|'runnerLimits'|'templateVersion'|'checkConfigHash'|'maximumAttempts'|'maximumReservedMs'>&
  Pick<Admission['work'],'roleSnapshot'|'resources'>;
export interface WorkflowSchedulerOptions {
  callerId:string;
  supportsExpertPools?:boolean;
  traceSink?:TraceSink;
  /** Trusted pre-admission code preparation; Worker admission rechecks its current basis. */
  prepareCodeBasis?(candidate:ScheduledCandidate,signal:AbortSignal):Promise<void>;
  /** Trusted, read-only allocator. Absence of a concrete grant plan keeps the work queued. */
  planResources(candidate:ScheduledCandidate,signal:AbortSignal,selection?:{endpoint:EndpointConfig;executionProfileRef:string}):Promise<ResourcePlan|null>;
}

export class WorkflowScheduler {
  readonly #stop=new AbortController();
  #loop:Promise<void>|undefined;
  lastError:string|null=null;
  constructor(readonly storage:SqliteStorage,readonly registry:AgentRegistry,readonly credential:CredentialResolver,readonly options:WorkflowSchedulerOptions){}
  async send(dispatch:ScheduledDispatch,signal:AbortSignal){
    if(dispatch.callerId!==this.options.callerId)return;
    const key={attemptId:dispatch.attemptId,callerId:dispatch.callerId};
    const current=await this.storage.request('reconcileScheduledDispatch',key);
    if(current.state!=='PENDING')return current;
    const token=await this.credential(dispatch.endpoint.credentialRef);
    if(!token||signal.aborted)return current;
    const saved=await this.storage.request('getTraceContext',{operationId:dispatch.delegation.operationId});
    const context=saved??createTraceContext();if(!saved)await this.storage.request('saveTraceContext',{operationId:dispatch.delegation.operationId,traceparent:context.traceparent});
    const send=await withTraceContext(context,()=>scheduledWorkClient(dispatch.endpoint,token,signal),this.options.traceSink);
    signal.throwIfAborted();
    const mark=await this.storage.request('markScheduledDispatchSent',key);
    if(!mark.send)return this.storage.request('reconcileScheduledDispatch',key);
    try{await traceAsync('a2a.dispatch',()=>send(dispatch.delegation),{'devmesh.run_id':dispatch.delegation.runId,'devmesh.attempt_id':dispatch.attemptId,'devmesh.operation_id':dispatch.delegation.operationId,'devmesh.endpoint_id':dispatch.endpoint.endpointId},context,this.options.traceSink);}catch{/* A missing response cannot prove non-admission. */}
    return this.storage.request('reconcileScheduledDispatch',key);
  }
  async tick(signal:AbortSignal){
    for(const item of await this.storage.request('listScheduledDispatches',{limit:8})){
      if(signal.aborted)return null;
      try{await this.send(item,signal);}catch(error){this.lastError=error instanceof StorageError?error.code:'SCHEDULED_TRANSPORT_UNAVAILABLE';}
    }
    if(signal.aborted)return null;
    for(const candidate of await this.storage.request('nextScheduledWork',{limit:24})){
      if(signal.aborted)return null;
      const defer=()=>this.storage.request('deferScheduledWork',{runId:candidate.runId,resourceRevision:candidate.resourceRevision});
      try{
        await this.options.prepareCodeBasis?.(candidate,signal);
        signal.throwIfAborted();
        const profile=await this.storage.request('getPlanExecutionProfile',{runId:candidate.runId,planRevision:candidate.planRevision});
        const requirement=profile?.works.find(w=>w.workId===candidate.work.workId);
        if(profile&&(!requirement||!this.options.supportsExpertPools)){this.lastError='EXPERT_POOL_CONFIGURATION_REQUIRED';await defer();continue;}
        const evaluations=requirement?this.registry.evaluateCandidates(candidate.work.role,requirement,this.options.callerId):[],candidates=evaluations.filter(c=>c.eligible);
        let target=requirement?undefined:await this.registry.resolveRole(candidate.work.role),allocation:ResourcePlan|null=null,executionProfileRef:string|undefined;
        if(requirement){for(const selected of candidates){const plan=await this.options.planResources(candidate,signal,{endpoint:selected.endpoint.config,executionProfileRef:selected.profile.executionProfileRef});if(plan){target=selected.endpoint;allocation=plan;executionProfileRef=selected.profile.executionProfileRef;break;}selected.eligible=false;selected.reasonCodes=['RESOURCE_UNAVAILABLE'];}}
        else allocation=await this.options.planResources(candidate,signal);
        if(profile){const version=this.registry.version;await this.storage.request('recordExpertEvaluation',{runId:candidate.runId,planRevision:candidate.planRevision,workId:candidate.work.workId,profileHash:profile.profileHash,generationId:version.generationId,projectionRevision:version.projectionRevision,reasonCode:allocation?'CANDIDATE_READY_FOR_ADMISSION':'NO_ELIGIBLE_EXPERT',candidates:evaluations.map(e=>({endpointId:e.profile.endpointId,revision:e.profile.revision,priority:e.profile.priority,queueDepth:e.queueDepth,eligible:e.eligible,reasonCodes:e.reasonCodes}))});}
        if(!allocation||!target){this.lastError=requirement?'NO_ELIGIBLE_EXPERT':null;await defer();continue;}
        const version=this.registry.version;
        const {roleSnapshot,resources,...policy}=allocation;
        const result=await this.storage.request('admitScheduledWork',{
          ...policy,meta:{scopeId:candidate.runId,principalId:candidate.principalId,idempotencyKey:randomUUID()},
          runId:candidate.runId,ifMatch:`"r${candidate.resourceRevision}"`,runEpoch:candidate.runEpoch,planRevision:candidate.planRevision,callerId:this.options.callerId,
          work:{workId:candidate.work.workId,workRevision:candidate.work.workRevision,workEpoch:candidate.workEpoch,roleSnapshot,resources,
            ...(profile&&executionProfileRef?{selectionBasis:{profileHash:profile.profileHash,registryProjectionRevision:version.projectionRevision,executionProfileRef,reasonCodes:['SKILL_MATCHED','OUTPUT_SCHEMA_MATCHED','CONFIGURED_PRIORITY']}}:{}),
            endpoint:{endpointId:target.config.endpointId,revision:target.config.revision,cardHash:target.config.cardHash,registryGenerationId:version.generationId}},
        });
        return result;
      }catch(error){
        this.lastError=error instanceof StorageError?error.code:'SCHEDULER_CANDIDATE_UNAVAILABLE';
        if(!signal.aborted&&(!(error instanceof StorageError)||error.status<500))await defer();
      }
    }
    return null;
  }
  start(){
    if(this.#loop||this.#stop.signal.aborted)throw new Error('Scheduler can only start once');
    this.#loop=(async()=>{const signal=this.#stop.signal;
      while(!signal.aborted){
        try{await this.tick(signal);}catch(error){this.lastError=error instanceof StorageError?error.code:'SCHEDULER_UNAVAILABLE';}
        try{await delay(250,undefined,{signal});}catch{break;}
      }
    })();
  }
  async stop(){this.#stop.abort();await this.#loop;}
}
