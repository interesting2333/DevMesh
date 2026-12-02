import {createHash,randomUUID} from 'node:crypto';
import {canonical,StorageError} from '@devmesh/storage-sqlite';
import {operationPreflight} from '@devmesh/contracts';
import type {SqliteStorage} from '@devmesh/storage-sqlite';
import type {ToolAuthority} from './protocol.js';
import {ToolError} from './protocol.js';

/** Deployment-owned controllers; model arguments cannot add a controller or a tool. */
export function workflowToolAuthority(storage:SqliteStorage,controllers:ReadonlyMap<string,ReadonlySet<string>>):ToolAuthority{
  const frozen=new Map([...controllers].map(([id,tools])=>[id,new Set(tools)]));
  const record=async(input:Parameters<NonNullable<ToolAuthority['recordPreflight']>>[0],toolName:string,inspection:Parameters<NonNullable<ToolAuthority['recordPreflight']>>[2],forAudit=false)=>{
    if(input.permit.ownerKind!=='workflowAttempt')return;
    const context=await storage.request('getOperationPreflightContext',{permit:input.permit,operationId:input.operationId,toolName,forAudit});
    if(context.toolName!==toolName)throw new ToolError('PREFLIGHT_BASIS_INVALID','not-sent');
    const record=operationPreflight.parse({preflightId:'preflight_'+randomUUID().replaceAll('-',''),runId:context.runId,workId:context.workId,attemptId:context.attemptId,principalId:context.principalId,mode:'ACTIVE_REQUEST',toolName,operationId:input.operationId,argsHash:createHash('sha256').update(canonical(input.args)).digest('hex'),planRevision:context.planRevision,profileHash:context.profileHash,policyVersion:inspection.policyVersion,roleConfigHash:context.roleConfigHash,grantId:input.permit.grantId,activationId:input.permit.activationId,runEpoch:context.runEpoch,workEpoch:context.workEpoch,targetFacts:inspection.targetFacts,decision:inspection.decision,reasonCodes:inspection.reasonCodes,checkedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString()});
    await storage.request('recordOperationPreflight',{record});
  };
  return {requiresPreflightAudit:true,async recordPreflight(input,toolName,inspection){try{await record(input,toolName,inspection);}catch(error){if(error instanceof StorageError&&error.code==='EXECUTION_PERMIT_INVALID')await record(input,toolName,{...inspection,decision:'DENY',reasonCodes:['EXECUTION_PERMIT_INVALID']},true);throw error;}},recordAuthorityDenial:(input,toolName)=>record(input,toolName,{decision:'DENY',reasonCodes:['MCP_AUTHORITY_DENIED'],targetFacts:[],policyVersion:'task-authority.v1'},true),async authorize(controllerId,toolName,permit,action){
    if(!frozen.get(controllerId)?.has(toolName))throw new ToolError('MCP_AUTHORITY_DENIED','not-sent');
    await storage.request('authorizeMcpAction',{permit,toolName,action});
  }};
}
