import {z} from 'zod';
import {ids,opaqueKey,planExecutionProfile,operationPreflight,executionPermit,recoveryCheck,expertCandidateEvaluation} from '@devmesh/contracts';
import type {CollaborationView,PlanExecutionProfile,OperationPreflight,RecoveryCheck} from '@devmesh/contracts';
import type {ExecutionHostView} from './runtime-protocol.js';
const scope={principalId:opaqueKey,runId:ids.run};
export const collaborationRequests={
 getCollaboration:z.strictObject({...scope,workId:ids.work.optional()}),
 getCollaborationRevision:z.strictObject(scope),
 recordExpertEvaluation:z.strictObject({runId:ids.run,planRevision:z.number().int().positive(),workId:ids.work,profileHash:z.string().regex(/^[a-f0-9]{64}$/),generationId:opaqueKey,projectionRevision:z.number().int().positive(),reasonCode:opaqueKey,candidates:z.array(expertCandidateEvaluation).max(100)}),
 getPlanExecutionProfile:z.strictObject({runId:ids.run,planRevision:z.number().int().positive()}),
 configurePlanExecutionProfile:z.strictObject({principalId:opaqueKey,profile:planExecutionProfile}),
 createRecoveryCheck:z.strictObject({...scope,attemptId:ids.attempt,requestKey:z.uuid()}),
 getRecoveryCheck:z.strictObject({...scope,checkId:opaqueKey}),
 claimRecoveryChecks:z.strictObject({workerId:opaqueKey,limit:z.number().int().min(1).max(2).default(2)}),
 settleRecoveryCheck:z.strictObject({workerId:opaqueKey,result:recoveryCheck}),
 inspectRecoveryFacts:z.strictObject({...scope,attemptId:ids.attempt}),
 getRecoveryRuntimeState:z.strictObject({...scope,attemptId:ids.attempt}),
 recordOperationPreflight:z.strictObject({record:operationPreflight}),
 getOperationPreflight:z.strictObject({...scope,preflightId:opaqueKey}),
 getOperationPreflightContext:z.strictObject({permit:executionPermit,operationId:ids.operation,toolName:opaqueKey.optional(),forAudit:z.boolean().default(false)}),
 inspectWorkScope:z.strictObject({...scope,workId:ids.work}),
 saveTraceContext:z.strictObject({operationId:opaqueKey,traceparent:z.string().regex(/^00-[a-f0-9]{32}-[a-f0-9]{16}-0[01]$/),tracestate:z.string().max(512).optional()}),
 getTraceContext:z.strictObject({operationId:opaqueKey}),
};
export type CollaborationMethod=keyof typeof collaborationRequests;
export type CollaborationInput<M extends CollaborationMethod>=z.output<(typeof collaborationRequests)[M]>;
export interface PreflightContext {runId:string;workId:string;attemptId:string;principalId:string;planRevision:number;profileHash:string|null;roleConfigHash:string;writeScope:string[];toolName:string;requestHash:string;runEpoch:number;workEpoch:number}
export interface CollaborationResults {
 getCollaboration:CollaborationView;
 getCollaborationRevision:{revision:number};
 recordExpertEvaluation:{saved:boolean};
 getPlanExecutionProfile:PlanExecutionProfile|null;
 configurePlanExecutionProfile:PlanExecutionProfile;
 createRecoveryCheck:RecoveryCheck;
 getRecoveryCheck:RecoveryCheck;
 claimRecoveryChecks:{check:RecoveryCheck;principalId:string}[];
 settleRecoveryCheck:RecoveryCheck;
 inspectRecoveryFacts:{state:'KNOWN'|'INCOMPLETE';reasonCode:string;taskId:string|null;details:string[];callerId:string|null;operations:{operationId:string;state:string}[]};
 getRecoveryRuntimeState:{host:ExecutionHostView;calls:{stepNo:number;toolCallId:string;toolName:string}[]}|null;
 recordOperationPreflight:OperationPreflight;
 getOperationPreflight:CollaborationView['preflights'][number];
 getOperationPreflightContext:PreflightContext;
 inspectWorkScope:{planRevision:number;profileHash:string|null;workEpoch:number;runEpoch:number;writeScope:string[]};
 saveTraceContext:{saved:boolean};
 getTraceContext:{traceparent:string;tracestate:string|null}|null;
}
