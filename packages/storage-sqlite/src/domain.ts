import {createCollaborationDomain} from './collaboration-domain.js';
import {collaborationRequests} from './collaboration-protocol.js';
import type {CollaborationMethod} from './collaboration-protocol.js';
import {createWorkbenchSpaceDomain} from './workbench-spaces-domain.js';
import {workbenchSpaceRequests} from './workbench-spaces-protocol.js';
import type {WorkbenchSpaceMethod} from './workbench-spaces-protocol.js';
import {planAdmissionTable} from './plan-admissions.js';
import {createConversationDomain} from './conversation-domain.js';
import {conversationRequests} from './conversation-protocol.js';
import type {ConversationMethod} from './conversation-protocol.js';
import {createReleaseExportDomain} from './release-export-domain.js';
import {releaseExportRequests} from './release-export-protocol.js';
import type {ReleaseExportMethod} from './release-export-protocol.js';
import { randomUUID, createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { assertResourceVersion, domainEvent, executionPermit, parseContract, planDraft } from '@devmesh/contracts';
import { requests } from './protocol.js';
import type { Meta, Method, Parsed, RunView, AttemptView, OutboxView, ControlTargetView, ControlStatusView, ChangeView, ConfigAdjustmentView, InvocationView, ContentPinView, PublicTaskView, ContentArchiveView, HistoryExportView, ExposureView } from './protocol.js';
import { StorageError } from './errors.js';
import { digest, transaction } from './migrations.js';
import { canonical } from './json.js';
import { createRegistryDomain } from './registry-domain.js';
import { registryRequests } from './registry-protocol.js';
import type { RegistryMethod } from './registry-protocol.js';
import { createRuntimeDomain } from './runtime-domain.js';
import { runtimeRequests } from './runtime-protocol.js';
import type { RuntimeMethod } from './runtime-protocol.js';
import { createSessionDomain } from './session-domain.js';
import { sessionRequests } from './session-protocol.js';
import type { SessionMethod } from './session-protocol.js';
import { createInputDomain } from './input-domain.js';
import { inputRequests } from './input-protocol.js';
import type { InputMethod } from './input-protocol.js';
import { createPreparationDomain } from './preparation-domain.js';
import { createPlanDomain } from './plan-domain.js';
import {createCandidateIntegrationDomain} from './candidate-integration-domain.js';
import {candidateIntegrationRequests} from './candidate-integration-protocol.js';
import type {CandidateIntegrationMethod} from './candidate-integration-protocol.js';
import {createCandidateMaterialDomain} from './candidate-material-domain.js';
import {candidateMaterialRequests} from './candidate-material-protocol.js';
import type {CandidateMaterialMethod} from './candidate-material-protocol.js';
import { createSchedulerDomain } from './scheduler-domain.js';
import { createDispatchDomain } from './dispatch-domain.js';
import { preparationRequests } from './preparation-protocol.js';
import type { PreparationMethod } from './preparation-protocol.js';
import {createToolDomain} from './tool-domain.js';
import {toolRequests} from './tool-protocol.js';
import type {ToolMethod} from './tool-protocol.js';
import {createPipelineDomain} from './pipeline-domain.js';
import {pipelineRequests} from './pipeline-protocol.js';
import type {PipelineMethod} from './pipeline-protocol.js';
import {createRepoDomain} from './repo-domain.js';
import {repoRequests} from './repo-protocol.js';
import type {RepoMethod} from './repo-protocol.js';
import {createWorkspaceDomain} from './workspace-domain.js';
import {workspaceRequests} from './workspace-protocol.js';
import type {WorkspaceMethod} from './workspace-protocol.js';
import {createRepoFileDomain} from './repo-file-domain.js';
import {repoFileRequests} from './repo-file-protocol.js';
import type {RepoFileMethod} from './repo-file-protocol.js';
import {createSourceArchiveDomain} from './source-archive-domain.js';
import {sourceArchiveRequests} from './source-archive-protocol.js';
import type {SourceArchiveMethod} from './source-archive-protocol.js';
import {createWorkspacePreservationDomain} from './workspace-preservation-domain.js';
import {workspacePreservationRequests} from './workspace-preservation-protocol.js';
import type {WorkspacePreservationMethod} from './workspace-preservation-protocol.js';
import {createWorkspaceReclamationDomain} from './workspace-reclamation-domain.js';
import {workspaceReclamationRequests} from './workspace-reclamation-protocol.js';
import type {WorkspaceReclamationMethod} from './workspace-reclamation-protocol.js';
import {createWorkspaceMaintenanceDomain} from './workspace-maintenance-domain.js';
import {workspaceMaintenanceRequests} from './workspace-maintenance-protocol.js';
import type {WorkspaceMaintenanceMethod} from './workspace-maintenance-protocol.js';
import {createQualityDomain} from './quality-domain.js';
import {qualityRequests} from './quality-protocol.js';
import type {QualityMethod} from './quality-protocol.js';
import {createWorkVerificationDomain} from './work-verification-domain.js';
import {workVerificationRequests} from './work-verification-protocol.js';
import type {WorkVerificationMethod} from './work-verification-protocol.js';
import {knownAttemptEffects} from './work-effects.js';
import {createVerifiedFindingDomain} from './verified-finding-domain.js';
import {verifiedFindingRequests} from './verified-finding-protocol.js';
import type {VerifiedFindingMethod} from './verified-finding-protocol.js';
import {createVerifiedRepairDomain} from './verified-repair-domain.js';
import {createReleaseFreezeDomain} from './release-freeze-domain.js';
import {releaseFreezeRequests} from './release-freeze-protocol.js';
import type {ReleaseFreezeMethod} from './release-freeze-protocol.js';
import {createCandidateReviewDomain} from './candidate-review-domain.js';
import {candidateReviewRequests} from './candidate-review-protocol.js';
import type {CandidateReviewMethod} from './candidate-review-protocol.js';
import {createPreviewDomain} from './preview-domain.js';
import {previewRequests} from './preview-protocol.js';
import type {PreviewMethod} from './preview-protocol.js';
import {createPreviewAccessDomain} from './preview-access-domain.js';
import {previewAccessRequests} from './preview-access-protocol.js';
import type {PreviewAccessMethod} from './preview-access-protocol.js';
import {createPreviewSessionDomain} from './preview-session-domain.js';
import {previewSessionRequests} from './preview-session-protocol.js';
import type {PreviewSessionMethod} from './preview-session-protocol.js';
import {createAcceptanceDomain} from './acceptance-domain.js';
export {createAcceptanceDomain} from './acceptance-domain.js';
import {acceptanceRequests} from './acceptance-protocol.js';
import type {AcceptanceMethod} from './acceptance-protocol.js';
import {createAcceptanceReadinessDomain} from './acceptance-readiness-domain.js';
import {acceptanceReadinessRequests} from './acceptance-readiness-protocol.js';
import type {AcceptanceReadinessMethod} from './acceptance-readiness-protocol.js';
import {createAcceptanceCommitDomain} from './acceptance-commit-domain.js';
import {acceptanceCommitRequests} from './acceptance-commit-protocol.js';
import type {AcceptanceCommitMethod} from './acceptance-commit-protocol.js';
import {createAcceptanceAbortDomain} from './acceptance-abort-domain.js';
import {acceptanceAbortRequests} from './acceptance-abort-protocol.js';
import type {AcceptanceAbortMethod} from './acceptance-abort-protocol.js';
import {createAcceptanceAbortRecoveryDomain} from './acceptance-abort-recovery-domain.js';
import {acceptanceAbortRecoveryRequests} from './acceptance-abort-recovery-protocol.js';
import type {AcceptanceAbortRecoveryMethod} from './acceptance-abort-recovery-protocol.js';
import {createReleasePublicationDomain} from './release-publication-domain.js';
import {releasePublicationRequests} from './release-publication-protocol.js';
import type {ReleasePublicationMethod} from './release-publication-protocol.js';
import {createReleaseAccessDomain} from './release-access-domain.js';
import {releaseAccessRequests} from './release-access-protocol.js';
import type {ReleaseAccessMethod} from './release-access-protocol.js';
import {createReleaseSessionDomain} from './release-session-domain.js';
import {releaseSessionRequests} from './release-session-protocol.js';
import type {ReleaseSessionMethod} from './release-session-protocol.js';
import {createReleaseDeliveryDomain} from './release-delivery-domain.js';
import {releaseDeliveryRequests} from './release-delivery-protocol.js';
import type {ReleaseDeliveryMethod} from './release-delivery-protocol.js';
import {verifiedRepairRequests} from './verified-repair-protocol.js';
import type {VerifiedRepairMethod} from './verified-repair-protocol.js';
export { canonical } from './json.js';

type Row = Record<string, string | number | null>;
const uid = (prefix: string) => `${prefix}_${randomUUID().replaceAll('-', '')}`;
const now = () => new Date().toISOString();
export function createDomain(db: DatabaseSync) {
  const registry = createRegistryDomain(db,(runId,operationId,workId,attemptId,state)=>{
    bump(runId);event(runId,operationId,'AttemptStateChanged',{attemptId,state},{workId,attemptId});
  });
  const runtime = createRuntimeDomain(db,attemptId=>registry.markCandidateReady(attemptId));
  const repository=createRepoDomain(db);
  const repositoryFiles=createRepoFileDomain(db);
  const workspaces=createWorkspaceDomain(db);
  const sourceArchives=createSourceArchiveDomain(db);
  const workspacePreservations=createWorkspacePreservationDomain(db);
  const workspaceReclamations=createWorkspaceReclamationDomain(db);
  const workspaceMaintenance=createWorkspaceMaintenanceDomain(db);
  const sessions = createSessionDomain(db);
  const tools=createToolDomain(db,(runId,operationId,attemptId,payload)=>{
    bump(runId);event(runId,operationId,'IssueChanged',payload,{attemptId});
  });
  const pipelines=createPipelineDomain(db,(runId,operationId,attemptId,payload)=>{
    const original=get('SELECT operation_id FROM operations WHERE operation_id=?',operationId)?.operation_id??get('SELECT dispatch_operation_id FROM attempts WHERE attempt_id=?',attemptId)!.dispatch_operation_id;
    bump(runId);event(runId,String(original),'PipelineChanged',payload,{attemptId});
  },(attemptId,workspaceRef)=>quality.assertPipelinePrepared(attemptId,workspaceRef));
  const plans = createPlanDomain(db);
  const collaboration = createCollaborationDomain(db);
  const verifiedRepairs=createVerifiedRepairDomain(db);
  const candidateIntegrations=createCandidateIntegrationDomain(db,plans);
  const quality=createQualityDomain(db,candidateIntegrations);
  const releaseDeliveries=createReleaseDeliveryDomain(db,quality);
  const workVerifications=createWorkVerificationDomain(db,quality);
  const releaseFreezes=createReleaseFreezeDomain(db,plans,candidateIntegrations,releaseDeliveries,workVerifications,quality,{
    operation:(...args)=>operation(...args),
    changed(runId,operationId,candidateId){exec("UPDATE runs SET phase='REVIEW' WHERE run_id=?",runId);bump(runId);event(runId,operationId,'CandidateUpdated',{candidateId,state:'READY'});},
  });
  const verifiedFindings=createVerifiedFindingDomain(db,quality,candidateIntegrations,(runId,operationId,attemptId,payload)=>{
    bump(runId);event(runId,operationId,'IssueChanged',payload,{attemptId});
  });
  const candidateReviews=createCandidateReviewDomain(db,plans,releaseFreezes,{
    operation:(...args)=>operation(...args),
    changed(runId,operationId,candidateId,resultId){bump(runId);event(runId,operationId,'CandidateReviewRecorded',{candidateId,resultId});},
    rejected(runId,operationId,candidateId,rejectionId,resultId,state){bump(runId);event(runId,operationId,'CandidateRejected',{candidateId,rejectionId,resultId,state});},
  });
  const candidateMaterials=createCandidateMaterialDomain(db);
  const previews=createPreviewDomain(db,plans,releaseFreezes,{
    operation:(...args)=>operation(...args),
    changed(runId,operationId,target){bump(runId);event(runId,operationId,'datasetId' in target?'DatasetStateChanged':'PreviewOperationChanged',target);},
  });
  const previewAccess=createPreviewAccessDomain(db,previews);
  const previewSessions=createPreviewSessionDomain(db,previewAccess);
  const acceptances=createAcceptanceDomain(db,plans,releaseFreezes,candidateReviews,{
    operation:(...args)=>operation(...args),
    changed(runId,operationId,preparationId,state){bump(runId);event(runId,operationId,'AcceptancePreparationChanged',{preparationId,state});},
    decision(runId,operationId,decisionId){bump(runId);event(runId,operationId,'DecisionSaved',{decisionId});},
    sourceClosed(runId,operationId,datasetId,fence){bump(runId);event(runId,operationId,'DatasetWriteGateClosed',{datasetId,preparationId:operationId,fence});},
  });
  const acceptanceReadiness=createAcceptanceReadinessDomain(db,acceptances,(runId,operationId,sequence,state)=>{bump(runId);event(runId,operationId,'AcceptanceReadinessObserved',{preparationId:operationId,sequence,state});});
  const acceptanceCommits=createAcceptanceCommitDomain(db,plans,releaseFreezes,candidateReviews,acceptances,acceptanceReadiness,{
    operation:(...args)=>operation(...args),
    completed(runId,operationId,candidateId,releaseId,attempts){bump(runId);for(const a of attempts)event(runId,operationId,'AttemptStateChanged',{attemptId:a.attemptId,state:'SUCCEEDED'},a);event(runId,operationId,'ReleaseAccepted',{candidateId,releaseId});const r=run(runId);event(runId,operationId,'ControlProgress',{state:{phase:r.phase,controlGate:r.control_gate,terminalOutcome:'COMPLETED'},controlRevision:Number(r.control_revision),runEpoch:Number(r.run_epoch)});},
  });
  const releaseExports=createReleaseExportDomain(db,{operation:(...args)=>operation(...args)});
  const candidateBasis=candidateIntegrations.basis;
  const acceptanceAborts=createAcceptanceAbortDomain(db,plans,acceptances,{
    operation:(...args)=>operation(...args),
    requested(runId,operationId,preparationId){bump(runId);event(runId,operationId,'AcceptanceAbortRequested',{preparationId,abortOperationId:operationId});},
  });
  const acceptanceAbortRecovery=createAcceptanceAbortRecoveryDomain(db,(runId,abortId,preparationId)=>{bump(runId);event(runId,abortId,'AcceptanceAbortCompleted',{preparationId,abortOperationId:abortId});});
  const releasePublications=createReleasePublicationDomain(db,plans,p=>{bump(p.runId);event(p.runId,p.request.acceptanceOperationId,'ReleasePublicationChanged',{releaseId:p.releaseId,state:p.state,publicationRevision:p.revision,observationSequence:p.sequence,errorCode:p.errorCode});});
  const releaseAccess=createReleaseAccessDomain(db,releasePublications);
  const releaseSessions=createReleaseSessionDomain(db,releaseAccess);
  const scheduler = createSchedulerDomain(db,plans,candidateIntegrations);
  const get = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).get(...args) as Row | undefined;
  const all = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).all(...args) as Row[];
  const exec = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args);
  const insert = (table: string, row: Row) => {
    const keys = Object.keys(row);
    exec(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, ...Object.values(row));
  };
  const required = (row: Row | undefined): Row => { if (!row) throw new StorageError('RESOURCE_NOT_FOUND', 404, 'Requested storage record does not exist'); return row; };
  const run = (id: string) => required(get('SELECT * FROM runs WHERE run_id=?', id));
  const runView = (row: Row): RunView => ({ runId: String(row.run_id), projectId: String(row.project_id), taskId: String(row.task_id), resourceRevision: Number(row.resource_revision), runEpoch: Number(row.run_epoch), controlRevision: Number(row.control_revision), phase: String(row.phase), controlGate: String(row.control_gate), terminalOutcome: row.terminal_outcome as string | null, currentPlanRevision: row.current_plan_revision as number | null, currentRequirementRevision: row.current_requirement_revision as number | null, eventSeq: Number(row.event_seq) });
  const attemptView = (row: Row): AttemptView => ({ attemptId: String(row.attempt_id), runId: String(row.run_id), workId: String(row.work_id), role: String(row.role), state: String(row.state), attemptNo: Number(row.attempt_no), dispatchOperationId: String(row.dispatch_operation_id), endedAt: row.ended_at as string | null });
  const controlTargetView = (row: Row): ControlTargetView => ({ runId: String(row.run_id), targetKind: String(row.target_kind), targetId: String(row.target_id), state: String(row.state), attempts: Number(row.attempts), failureCode: row.failure_code as string | null, evidence: row.evidence_json === null ? null : JSON.parse(String(row.evidence_json)) as Record<string, unknown>, lastCheckedAt: String(row.last_checked_at), createdAt: String(row.created_at), updatedAt: String(row.updated_at) });
  const changeView = (row: Row): ChangeView => ({ changeId: String(row.change_id), projectId: String(row.project_id), runId: String(row.run_id), sourceMessageId: String(row.source_message_id), proposedText: String(row.proposed_text), state: String(row.state), basisHash: String(row.basis_hash), decisionOperationId: row.decision_operation_id as string | null, createdAt: String(row.created_at), updatedAt: String(row.updated_at) });
  const changeBasis = (row: Row) => digest(canonical({ runId: String(row.run_id), planRevision: row.current_plan_revision ?? null, requirementRevision: row.current_requirement_revision ?? null, resourceRevision: Number(row.resource_revision) }));
  const configView = (row: Row): ConfigAdjustmentView => ({ adjustmentId: String(row.adjustment_id), projectId: String(row.project_id), runId: String(row.run_id), baseGeneration: Number(row.base_generation), state: String(row.state), config: JSON.parse(String(row.config_json)) as Record<string, unknown>, appliedGeneration: row.applied_generation === null ? null : Number(row.applied_generation), createdAt: String(row.created_at), updatedAt: String(row.updated_at) });
  const configGeneration = () => Number(get('SELECT generation FROM config_control WHERE singleton_id=1')?.generation ?? 1);
  const invocationView = (row: Row): InvocationView => ({ invocationId: String(row.invocation_id), projectId: String(row.project_id), principalId: String(row.principal_id), endpointId: String(row.endpoint_id), endpointRevision: Number(row.endpoint_revision), registryGenerationId: String(row.registry_generation_id), state: String(row.state), inputManifestHash: String(row.input_manifest_hash), definitionSnapshotHash: String(row.definition_snapshot_hash), createdAt: String(row.created_at), updatedAt: String(row.updated_at) });
  const contentPinView = (row: Row): ContentPinView => ({ pinId: String(row.pin_id), contentHash: String(row.content_hash), reason: String(row.reason), createdAt: String(row.created_at), releasedAt: row.released_at === null ? null : String(row.released_at) });
  const publicTaskView = (row: Row): PublicTaskView => ({ taskKey: String(row.task_key), projectId: String(row.project_id), principalId: String(row.principal_id), kind: String(row.kind), state: String(row.state), payload: JSON.parse(String(row.payload_json)) as Record<string, unknown>, leaseOwner: row.lease_owner === null ? null : String(row.lease_owner), leaseUntil: row.lease_until === null ? null : String(row.lease_until), attempts: Number(row.attempts), createdAt: String(row.created_at), updatedAt: String(row.updated_at) });
  const contentArchiveView = (row: Row): ContentArchiveView => ({ archiveId: String(row.archive_id), contentHash: String(row.content_hash), projectId: String(row.project_id), state: String(row.state), requestedBy: String(row.requested_by), requestedAt: String(row.requested_at), ackedBy: row.acked_by === null ? null : String(row.acked_by), ackedAt: row.acked_at === null ? null : String(row.acked_at) });
  const exposureView = (row: Row): ExposureView => ({ exposureId: String(row.exposure_id), projectId: String(row.project_id), agentKey: String(row.agent_key), revision: Number(row.revision), state: String(row.state), card: JSON.parse(String(row.card_json)) as ExposureView['card'], cardHash: String(row.card_hash), createdAt: String(row.created_at), updatedAt: String(row.updated_at), publishedAt: row.published_at === null ? null : String(row.published_at) });
  const controlTargets = (runId: string) => all('SELECT * FROM run_control_targets WHERE run_id=? ORDER BY target_kind,target_id', runId).map(controlTargetView);
  const unresolvedTargets = (runId: string) => controlTargets(runId).filter(target => !['SAVED', 'RELEASED'].includes(target.state));
  function controlStatus(row: Row): ControlStatusView {
    const runId = String(row.run_id), targets = controlTargets(runId), unresolved = targets.filter(target => !['SAVED', 'RELEASED'].includes(target.state));
    const lastCheckedAt = targets.length ? targets.map(target => target.lastCheckedAt).sort().at(-1)! : null;
    const gate = String(row.control_gate);
    const verificationOverdue = lastCheckedAt !== null && ['PAUSING', 'CANCELLING'].includes(gate) && Date.now() - Date.parse(lastCheckedAt) >= 30000;
    return { runId, controlGate: gate, controlRevision: Number(row.control_revision), runEpoch: Number(row.run_epoch), unresolved, lastCheckedAt, verificationOverdue, recoveryReviewHash: row.recovery_review_hash === null || row.recovery_review_hash === undefined ? null : String(row.recovery_review_hash) };
  }
  function registerControlTargets(runId: string) {
    const time = now();
    for (const row of all('SELECT attempt_id FROM attempts WHERE run_id=? AND ended_at IS NULL ORDER BY attempt_id', runId))
      exec("INSERT OR IGNORE INTO run_control_targets(run_id,target_kind,target_id,state,attempts,last_checked_at,created_at,updated_at) VALUES(?, 'ATTEMPT', ?, 'PENDING', 0, ?, ?, ?)", runId, String(row.attempt_id), time, time, time);
    for (const row of all('SELECT preparation_attempt_id FROM preparation_attempts WHERE run_id=? AND ended_at IS NULL ORDER BY preparation_attempt_id', runId))
      exec("INSERT OR IGNORE INTO run_control_targets(run_id,target_kind,target_id,state,attempts,last_checked_at,created_at,updated_at) VALUES(?, 'PREPARATION', ?, 'PENDING', 0, ?, ?, ?)", runId, String(row.preparation_attempt_id), time, time, time);
  }
  function controlProgress(runId: string, operationId: string) {
    const row = run(runId), targets = controlTargets(runId);
    event(runId, operationId, 'ControlProgress', { state: { phase: row.phase, controlGate: row.control_gate, terminalOutcome: row.terminal_outcome }, controlRevision: Number(row.control_revision), runEpoch: Number(row.run_epoch), unresolvedTargets: targets.filter(target => !['SAVED', 'RELEASED'].includes(target.state)).length, ...(targets.length ? { lastCheckedAt: targets.map(target => target.lastCheckedAt).sort().at(-1) } : {}) });
  }
  const outboxView = (row: Row): OutboxView => ({ outboxId: String(row.outbox_id), operationId: String(row.operation_id), destination: String(row.destination), payload: JSON.parse(String(row.payload_json)), status: String(row.status), deliveryAttempt: Number(row.delivery_attempts), leaseOwner: row.lease_owner as string | null, leaseUntil: row.lease_until as string | null });
  const operationView = (row: Row) => ({ operationId: String(row.operation_id), status: String(row.status), result: row.result_json === null ? null : JSON.parse(String(row.result_json)) as Record<string, unknown> });
  const lookup = (meta: Meta) => get('SELECT * FROM operations WHERE principal_id=? AND scope_id=? AND idempotency_key=?', meta.principalId, meta.scopeId, meta.idempotencyKey);
  function operation(meta: Meta, kind: string, payload: unknown, action: (operationId: string) => Record<string, unknown>, authorize?:()=>void) {
    return transaction(db, () => {
      authorize?.();
      const requestHash = digest(canonical({ kind, payload }));
      const previous = lookup(meta);
      if (previous) {
        if (previous.request_hash !== requestHash) throw new StorageError('IDEMPOTENCY_KEY_REUSED', 409, 'The original key belongs to a different request');
        return operationView(previous);
      }
      const operationId = uid('op'), time = now();
      insert('operations', { operation_id: operationId, principal_id: meta.principalId, scope_id: meta.scopeId, idempotency_key: meta.idempotencyKey, request_hash: requestHash, kind, status: 'ACCEPTED', result_json: null, created_at: time, updated_at: time });
      const result = action(operationId);
      exec("UPDATE operations SET status='SUCCEEDED',result_json=?,updated_at=? WHERE operation_id=?", canonical(result), now(), operationId);
      return operationView(required(get('SELECT * FROM operations WHERE operation_id=?', operationId)));
    });
  }
  function writable(input: { runId: string; ifMatch?: string | undefined }) {
    const row = run(input.runId);
    assertResourceVersion(input.ifMatch, Number(row.resource_revision));
    if (row.terminal_outcome !== null) throw new StorageError('RUN_TERMINAL', 409, 'Terminal Run cannot change');
    return row;
  }
  const bump = (runId: string) => exec('UPDATE runs SET resource_revision=resource_revision+1 WHERE run_id=?', runId);
  function event(runId: string, operationId: string, type: string, payload: unknown, owner: { workId?: string; attemptId?: string } = {}) {
    exec('UPDATE runs SET event_seq=event_seq+1 WHERE run_id=?', runId);
    const row = run(runId), time = now();
    const data = parseContract(domainEvent, { schemaVersion: 1, eventId: uid('evt'), projectId: row.project_id, runId, seq: row.event_seq, type, occurredAt: time, observedAt: time, timeSource: 'observed', resourceRevision: row.resource_revision, requirementRevision: row.current_requirement_revision, planRevision: row.current_plan_revision, operationId, ...owner, payload });
    insert('events', { event_id: data.eventId, project_id: data.projectId, run_id: runId, work_id: owner.workId ?? null, attempt_id: owner.attemptId ?? null, seq: data.seq, operation_id: operationId, type, schema_version: 1, payload_json: canonical(payload), occurred_at: time, observed_at: time, time_source: 'observed', resource_revision: data.resourceRevision, requirement_revision: data.requirementRevision, plan_revision: data.planRevision });
  }
  function outbox(operationId: string, destination: string, payload: unknown) {
    insert('outbox', { outbox_id: uid('outbox'), operation_id: operationId, message_no: Number(get('SELECT count(*) n FROM outbox WHERE operation_id=?', operationId)?.n ?? 0), destination, payload_json: canonical(payload), status: 'PENDING', delivery_attempts: 0, lease_owner: null, lease_until: null, next_attempt_at: now() });
  }
  function readyContent(hash: string) { return required(get("SELECT * FROM content_objects WHERE content_hash=? AND state='READY'", hash)); }
  function createInputFacts(input:{principalId:string;projectId?:string|undefined;name:string;baseCommit:string;contentHash:string;kind:string;clientMessageId:string}, operationId:string, legacyUnderstanding:boolean) {
    const content=readyContent(input.contentHash),time=now();
    const projectId=input.projectId??uid('prj'), taskId=uid('task'),runId=uid('run'),artifactId=uid('artifact'),messageId=uid('message');
    if(!input.projectId){
      insert('projects',{project_id:projectId,owner_id:input.principalId,name:input.name,revision:1,accepted_release_id:null,created_at:time,updated_at:time});
      insert('project_members',{project_id:projectId,principal_id:input.principalId,role:'owner',created_at:time});
    }
    insert('user_tasks',{task_id:taskId,project_id:projectId,kind:input.kind,base_commit:input.baseCommit,request_artifact_id:artifactId,created_at:time});
    insert('runs',{run_id:runId,project_id:projectId,task_id:taskId,phase:'UNDERSTANDING',created_at:time});
    insert('artifacts',{artifact_id:artifactId,project_id:projectId,run_id:runId,attempt_id:null,kind:'USER_INPUT',content_hash:input.contentHash,byte_size:Number(content.byte_size),storage_key:String(content.storage_key),state:'READY',created_at:time});
    insert('input_messages',{message_id:messageId,project_id:projectId,run_id:runId,author:input.principalId,body_artifact_id:artifactId,client_message_id:input.clientMessageId,created_at:time});
    event(runId,operationId,'InputSaved',{messageId});
    if(legacyUnderstanding)outbox(operationId,'understanding',{schemaVersion:1,projectId,runId,messageId});
    exec('UPDATE projects SET updated_at=? WHERE project_id=?',time,projectId);
    return {projectId,taskId,runId,artifactId,messageId,revision:1};
  }
  const inputs=createInputDomain(db,{operation,createInputFacts,event,outbox,runView});
  const spaces=createWorkbenchSpaceDomain(db,operation,row=>conversations.deletionState(row));
  const conversations=createConversationDomain(db,operation,event,outbox,(input,id)=>confirmFacts(input,true,id),spaces);
  function publishPlanFacts(current:Row,requirementRevision:number,planRevision:number,plan:Parsed<'publishPlan'>['plan'],planHash:string,operationId:string){
    const runId=String(current.run_id),time=now(),planContent=readyContent(planHash),artifactId=uid('artifact');
    insert('plan_revisions',{run_id:runId,revision:planRevision,requirement_revision:requirementRevision,content_hash:planHash,content_json:canonical(plan),created_at:time});
    for(const work of plan.works){
      exec('INSERT OR IGNORE INTO works(run_id,work_id) VALUES(?,?)',runId,work.workId);
      const previous=get('SELECT definition_hash FROM work_revisions WHERE run_id=? AND work_id=? AND revision=?',runId,work.workId,work.workRevision),hash=digest(canonical(work));
      if(previous&&previous.definition_hash!==hash)throw new StorageError('WORK_REVISION_IMMUTABLE',409,'Published work definition cannot change');
      if(!previous)insert('work_revisions',{run_id:runId,work_id:work.workId,revision:work.workRevision,role:work.role,definition_json:canonical(work),definition_hash:hash});
      insert('plan_works',{run_id:runId,plan_revision:planRevision,work_id:work.workId,work_revision:work.workRevision});
    }
    for(const work of plan.works)for(const dependency of work.dependencies)insert('plan_edges',{run_id:runId,plan_revision:planRevision,predecessor:dependency.workId,successor:work.workId,required_outcome:dependency.requiredOutcome});
    exec("UPDATE runs SET phase='PLANNING',current_requirement_revision=?,current_plan_revision=? WHERE run_id=?",requirementRevision,planRevision,runId);bump(runId);
    insert('artifacts',{artifact_id:artifactId,project_id:String(current.project_id),run_id:runId,attempt_id:null,kind:'PLAN',content_hash:planHash,byte_size:Number(planContent.byte_size),storage_key:String(planContent.storage_key),state:'READY',created_at:time});
    event(runId,operationId,'PlanPublished',{planRevision,planRef:{artifactId,sha256:planHash}});
    return {artifactId,sha256:planHash,runId,planRevision,requirementRevision,reviewHash:planHash,revision:Number(run(runId).resource_revision)};
  }
  const preparations=createPreparationDomain(db,{operation,event,outbox,publishPlanFacts});
  const dispatch=createDispatchDomain(db,(runId,operationId,workId,attemptId,state)=>{
    bump(runId);event(runId,operationId,'AttemptStateChanged',{attemptId,state},{workId,attemptId});
  });
  function confirmFacts(input:Parsed<'confirmPlan'>,strict:boolean,operationId:string){
    const {meta}=input;
      const current=writable(input);
      if(!['OPEN','PAUSED'].includes(String(current.control_gate)))throw new StorageError('ADMISSION_CLOSED',409,'The Run is stopping');
      const plan=required(get('SELECT * FROM plan_revisions WHERE run_id=? AND revision=?',input.runId,input.planRevision));
      if(current.current_plan_revision!==input.planRevision||current.current_requirement_revision!==input.requirementRevision||plan.content_hash!==input.reviewHash||plan.requirement_revision!==input.requirementRevision)
        throw new StorageError('PLAN_SUPERSEDED',409,'The reviewed plan is no longer current',{currentPlanRevision:current.current_plan_revision,currentRequirementRevision:current.current_requirement_revision});
      if(get('SELECT 1 FROM plan_confirmations WHERE run_id=? AND plan_revision=?',input.runId,input.planRevision))
        throw new StorageError('PLAN_ALREADY_CONFIRMED',409,'This plan already has a decision');
      if(plans.pendingQuestions(input.runId))throw new StorageError('REQUIRED_QUESTIONS_UNANSWERED',409,'Required questions must be answered before implementation');
      if(plans.pendingInterpretation(input.runId,input.requirementRevision))throw new StorageError('INTERPRETATION_PENDING',409,'Saved answers must be interpreted before plan confirmation');
      if(plans.pendingSource(input.runId,input.requirementRevision))throw new StorageError('BASIS_SUPERSEDED',409,'Saved source input has not been processed into this plan');
      if(strict||get('SELECT 1 FROM understanding_revisions WHERE run_id=? AND requirement_revision=?',input.runId,input.requirementRevision)){
        const graph=plans.inspect(current,parseContract(planDraft,JSON.parse(String(plan.content_json))));
        if(graph.issues.length)throw new StorageError('PLAN_INVALID',422,'Plan checks must pass before confirmation',{issues:graph.issues.slice(0,100)});
      }
      const executionProfile=collaboration.profile(input.runId,input.planRevision);
      if((executionProfile?.profileHash??undefined)!==input.executionProfileHash)throw new StorageError('EXECUTION_PROFILE_CHANGED',409,'Review the expert requirements before confirming');
      const repair=verifiedRepairs.assertConfirmation(input.runId,input.planRevision,input.carryForwardHash);
      insert('plan_confirmations',{run_id:input.runId,plan_revision:input.planRevision,requirement_revision:input.requirementRevision,review_hash:input.reviewHash,actor:meta.principalId,operation_id:operationId,created_at:now()});
      const decisionId=uid('decision');
      insert('decisions',{decision_id:decisionId,run_id:input.runId,subject_id:String(input.planRevision),subject_kind:'PLAN',basis_hash:input.reviewHash,choice_json:canonical({confirmed:true,...(repair?{carryForwardHash:input.carryForwardHash}:{})}),operation_id:operationId,actor_id:meta.principalId,created_at:now()});
      if(repair)verifiedFindings.linkApprovedRepair(current,repair.issueIds,repair.fixWorkId);
      insert('input_operation_resources',{operation_id:operationId,project_id:current.project_id!,run_id:input.runId});
      bump(input.runId);
      event(input.runId,operationId,'PlanConfirmed',{planRevision:input.planRevision,decisionId});
      if(current.control_gate==='OPEN')outbox(operationId,'scheduler',{schemaVersion:1,runId:input.runId,planRevision:input.planRevision});
      return {projectId:current.project_id,runId:input.runId,planRevision:input.planRevision,revision:Number(run(input.runId).resource_revision)};
  }
  function confirm(input:Parsed<'confirmPlan'>,strict:boolean){
    const {meta,ifMatch:_ifMatch,...payload}=input;
    if(meta.scopeId!==input.runId)throw new StorageError('OPERATION_SCOPE_INVALID',422,'Invalid Run scope');
    return operation(meta,'ConfirmPlan',payload,id=>confirmFacts(input,strict,id),()=>{plans.authorized(meta.principalId,input.runId,true);});
  }
  function knownEffects(attemptId: string) {
    return knownAttemptEffects(db,attemptId);
  }
  function evidence(ref: { artifactId: string; sha256: string } | undefined, runId: string) {
    if (!ref || !get("SELECT artifact_id FROM artifacts WHERE artifact_id=? AND run_id=? AND content_hash=? AND state='READY'", ref.artifactId, runId, ref.sha256)) throw new StorageError('RECONCILIATION_EVIDENCE_REQUIRED', 409, 'A persisted evidence artifact belonging to the Run is required');
  }

  function admitWorkFacts(input:Parsed<'admitWorks'>,operationId:string,pooled=false){
    const {meta}=input;
    const current = writable(input);
    if (current.control_gate !== 'OPEN' || current.run_epoch !== input.runEpoch) throw new StorageError('ADMISSION_CLOSED', 409, 'Run gate or epoch changed');
    if (current.current_plan_revision !== input.planRevision || !get(`SELECT run_id FROM ${planAdmissionTable(db)} WHERE run_id=? AND plan_revision=? AND requirement_revision=?`, input.runId, input.planRevision,current.current_requirement_revision??null)) throw new StorageError('PLAN_NOT_CONFIRMED', 409, 'Current plan and requirement basis must be explicitly confirmed');
    const attemptIds: string[] = [];
    for (const requested of input.works) {
      const work = required(get('SELECT w.work_epoch,w.blocked_reason,r.role,r.definition_json FROM plan_works p JOIN works w ON w.run_id=p.run_id AND w.work_id=p.work_id JOIN work_revisions r ON r.run_id=p.run_id AND r.work_id=p.work_id AND r.revision=p.work_revision WHERE p.run_id=? AND p.plan_revision=? AND p.work_id=? AND p.work_revision=?', input.runId, input.planRevision, requested.workId, requested.workRevision));
      if (work.work_epoch !== requested.workEpoch || work.blocked_reason !== null || work.role !== requested.roleSnapshot.role) throw new StorageError('WORK_BASIS_CHANGED', 409, 'Work epoch, role or freeze changed');
      if (get('SELECT attempt_id FROM attempts WHERE run_id=? AND work_id=? AND ended_at IS NULL', input.runId, requested.workId)) throw new StorageError('ACTIVE_ATTEMPT_EXISTS', 409, 'Original attempt must be reconciled/ended before retry');
      for (const edge of all('SELECT predecessor,required_outcome FROM plan_edges WHERE run_id=? AND plan_revision=? AND successor=?', input.runId, input.planRevision, requested.workId)) {
        const previous = get('SELECT state FROM attempts WHERE run_id=? AND work_id=? ORDER BY attempt_no DESC LIMIT 1', input.runId, String(edge.predecessor));
        if (!previous || (previous.state !== 'SUCCEEDED' && !(edge.required_outcome === 'completed-with-findings' && previous.state === 'FAILED'))) throw new StorageError('DEPENDENCY_UNSATISFIED', 409, 'Predecessor has no required verified outcome');
      }
      const attemptId = uid('attempt'), activationId = uid('activation'), grantId = uid('grant'), dispatchId = uid('op'), time = now();
      const number = Number(get('SELECT max(attempt_no) n FROM attempts WHERE run_id=? AND work_id=?', input.runId, requested.workId)?.n ?? 0) + 1;
      const fingerprint = digest(canonical(requested.inputManifest));
      if (requested.inputManifest.requirements.length === 0) throw new StorageError('INPUT_MANIFEST_EMPTY', 422, 'Implementation work must reference requirements');
      const requirementData = JSON.parse(String(required(get('SELECT content_json FROM requirement_revisions WHERE run_id=? AND revision=?', input.runId, Number(current.current_requirement_revision))).content_json)) as { requirements: { id: string }[] };
      const hashes = new Map(requirementData.requirements.map(requirement => [requirement.id, digest(canonical(requirement))]));
      if (requested.inputManifest.requirements.some(ref => hashes.get(ref.requirementId) !== ref.sha256)) throw new StorageError('INPUT_BASIS_CHANGED', 409, 'Input requirement fingerprints differ from the current snapshot');
      const definition = JSON.parse(String(work.definition_json)) as { requirementIds: string[] };
      const included = new Set<string>(requested.inputManifest.requirements.map(ref => ref.requirementId));
      if (definition.requirementIds.some(id => !included.has(id))) throw new StorageError('INPUT_REQUIREMENTS_MISSING', 409, 'Input manifest omits requirements assigned to this work');
      insert('operations', { operation_id: dispatchId, principal_id: meta.principalId, scope_id: input.runId, idempotency_key: uid('dispatch'), request_hash: digest(canonical(requested)), kind: 'DISPATCH', status: 'ACCEPTED', result_json: null, created_at: time, updated_at: time });
      insert('attempts', { attempt_id: attemptId, run_id: input.runId, work_id: requested.workId, work_revision: requested.workRevision, role: String(work.role), attempt_no: number, state: 'RESERVED', admitted_run_epoch: input.runEpoch, admitted_work_epoch: requested.workEpoch, input_manifest_json: canonical(requested.inputManifest), input_fingerprint: fingerprint, role_snapshot_json: canonical(requested.roleSnapshot), dispatch_operation_id: dispatchId, created_at: time });
      const snapshotId = uid('role');
      insert('role_snapshots', { snapshot_id: snapshotId, role: String(work.role), revision: requested.roleSnapshot.revision, snapshot_json: canonical(requested.roleSnapshot), content_hash: digest(canonical(requested.roleSnapshot)), created_at: time });
      const permit = parseContract(executionPermit, { schemaVersion: 'devmesh.permit.v1', ownerKind: 'workflowAttempt', runId: input.runId, runEpoch: input.runEpoch, workId: requested.workId, workEpoch: requested.workEpoch, attemptId, grantId, activationId, notBefore: time, expiresAt: new Date(Date.parse(time)+15000).toISOString(), resources: requested.resources });
      insert('execution_grants', { grant_id: grantId, run_id: input.runId, attempt_id: attemptId, activation_id: activationId, permit_json: canonical(permit), status: 'ACTIVE', created_at: time, expires_at: permit.expiresAt });
      insert('role_slots', { run_id: input.runId, role: String(work.role), attempt_id: attemptId, activation_id: activationId });
      const inputManifestId=registry.freezeDispatch(attemptId,String(work.role),requested.endpoint,fingerprint,snapshotId,pooled);
      outbox(dispatchId, requested.endpoint.endpointId, { schemaVersion: 'devmesh.dispatch-intent.v1', operationId: dispatchId, runId: input.runId, attemptId, workId: requested.workId, workRevision: requested.workRevision, endpoint: requested.endpoint, roleSnapshotId: snapshotId, permit, inputFingerprint: fingerprint, ...(inputManifestId?{inputManifestId}:{}) });
      bump(input.runId);
      event(input.runId, operationId, 'WorkAdmitted', { workId: requested.workId, attemptId, activationId }, { workId: requested.workId, attemptId });
      attemptIds.push(attemptId);
    }
    exec("UPDATE runs SET phase='EXECUTING' WHERE run_id=?", input.runId);
    return { runId: input.runId, attemptIds, revision: Number(run(input.runId).resource_revision) };
  }
  const handlers = {
    getCandidateSourceBasis(input:Parsed<'getCandidateSourceBasis'>){return transaction(db,()=>candidateBasis.freeze(input));},
    assertCandidateSourceBasis(input:Parsed<'assertCandidateSourceBasis'>){return transaction(db,()=>{
      const current=candidateBasis.freeze(input);
      if(current.sha256!==input.basisSha256)throw new StorageError('CANDIDATE_BASIS_CHANGED',409,'Candidate source basis changed');
      return current;
    });},
    registerContent(input: Parsed<'registerContent'>) {
      return transaction(db, () => {
        const storageKey = `sha256/${input.contentHash.slice(0,2)}/${input.contentHash}`;
        const previous = get('SELECT * FROM content_objects WHERE content_hash=?', input.contentHash);
        if (previous && (previous.byte_size !== input.byteSize || previous.state !== 'READY')) throw new StorageError('CONTENT_CONFLICT', 409, 'Content size/state differs');
        if (!previous) insert('content_objects', { content_hash: input.contentHash, byte_size: input.byteSize, storage_key: storageKey, mime_type: input.mimeType, state: 'READY', created_at: now() });
        return { contentHash: input.contentHash, storageKey };
      });
    },
    createProjectWithRun(input: Parsed<'createProjectWithRun'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'CreateProjectWithRun', payload, operationId => {
        if (input.projectId) {
          const project = required(get('SELECT * FROM projects WHERE project_id=?', input.projectId));
          if (project.owner_id !== meta.principalId) throw new StorageError('FORBIDDEN', 403, 'Caller is not the project owner');
        }
        return createInputFacts({...input,principalId:meta.principalId},operationId,true);
      });
    },
    publishPlan(input: Parsed<'publishPlan'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'PublishPlan', payload, operationId => {
        const current = writable(input);
        if (get('SELECT attempt_id FROM attempts WHERE run_id=? AND ended_at IS NULL', input.runId)) throw new StorageError('ACTIVE_ATTEMPT_EXISTS', 409, 'Cannot replace a live execution plan');
        if (input.plan.requirementRevision !== input.requirementRevision || input.planRevision <= Number(current.current_plan_revision ?? 0) || input.requirementRevision <= Number(current.current_requirement_revision ?? 0)) throw new StorageError('PLAN_SUPERSEDED', 409, 'Plan/requirement revisions must advance together');
        const requirementHash = digest(canonical(input.requirements)), planHash = digest(canonical(input.plan));
        if (planHash !== input.planContentHash) throw new StorageError('PLAN_CONTENT_MISMATCH', 422, 'Published plan content must match its canonical JSON hash');
        insert('requirement_revisions', { run_id: input.runId, revision: input.requirementRevision, content_hash: requirementHash, content_json: canonical(input.requirements), created_at: now() });
        const {runId,planRevision,requirementRevision,reviewHash,revision}=publishPlanFacts(current,input.requirementRevision,input.planRevision,input.plan,planHash,operationId);
        return {runId,planRevision,requirementRevision,reviewHash,revision};
      });
    },
    confirmPlan(input: Parsed<'confirmPlan'>) {
      return confirm(input,false);
    },
    publishVerifiedRepair(input:Parsed<'publishVerifiedRepair'>){const {meta,...payload}=input;if(meta.scopeId!==input.runId)throw new StorageError('OPERATION_SCOPE_INVALID',422,'Invalid Run scope');return operation(meta,'PublishVerifiedRepair',payload,operationId=>verifiedRepairs.publish(meta.principalId,input.runId,input.operationId,meta.idempotencyKey,operationId,publishPlanFacts),()=>{const current=plans.authorized(meta.principalId,input.runId,true);if(current.membership!=='owner')throw new StorageError('FORBIDDEN',403,'Project owner required');});},
    confirmReviewedPlan(input: Parsed<'confirmReviewedPlan'>){return confirm(input,true);},
    getPlanReview(input:Parsed<'getPlanReview'>){return transaction(db,()=>plans.getPlanReview(input));},
    nextScheduledWork(input:Parsed<'nextScheduledWork'>){return transaction(db,()=>scheduler.next(input));},
    deferScheduledWork(input:Parsed<'deferScheduledWork'>){return transaction(db,()=>scheduler.defer(input));},
    listScheduledDispatches(input:Parsed<'listScheduledDispatches'>){return transaction(db,()=>dispatch.list(input));},
    markScheduledDispatchSent(input:Parsed<'markScheduledDispatchSent'>){return transaction(db,()=>dispatch.mark(input));},
    reconcileScheduledDispatch(input:Parsed<'reconcileScheduledDispatch'>){return transaction(db,()=>dispatch.reconcile(input));},
    admitScheduledWork(input:Parsed<'admitScheduledWork'>){
      const {meta,ifMatch:_version,...payload}=input;
      if(meta.scopeId!==input.runId)throw new StorageError('OPERATION_SCOPE_INVALID',422,'Invalid scheduler scope');
      return operation(meta,'AdmitScheduledWork',payload,operationId=>{
        const current=writable(input);
        if(current.run_epoch!==input.runEpoch||current.control_gate!=='OPEN'||current.current_plan_revision!==input.planRevision||
          !get(`SELECT 1 FROM ${planAdmissionTable(db)} WHERE run_id=? AND plan_revision=? AND requirement_revision=?`,input.runId,input.planRevision,current.current_requirement_revision??null))
          throw new StorageError('ADMISSION_CLOSED',409,'Run or confirmed plan changed before scheduling');
        if(plans.pendingQuestions(input.runId)||plans.pendingInterpretation(input.runId,Number(current.current_requirement_revision))||
          plans.pendingSource(input.runId,Number(current.current_requirement_revision)))
          throw new StorageError('ADMISSION_CLOSED',409,'Run still requires clarification');
        const {work,manifest,promptHash}=scheduler.currentManifest(input,current);
        scheduler.reserve(input,current,work,promptHash);
        const result=admitWorkFacts({...input,works:[{...input.work,inputManifest:manifest}]},operationId,true);
        collaboration.freezeScheduled(input,result.attemptIds[0]!);
        insert('scheduled_work',{attempt_id:result.attemptIds[0]!,run_id:input.runId,plan_revision:input.planRevision,runner_id:input.runnerId,reservation_key:input.reservationKey,caller_id:input.callerId});
        return result;
      },()=>{plans.authorized(meta.principalId,input.runId,true);});
    },
    recordVerifiedWork(input:Parsed<'recordVerifiedWork'>){
      const {meta,...payload}=input;
      if(meta.scopeId!==input.runId)throw new StorageError('OPERATION_SCOPE_INVALID',422,'Invalid verification scope');
      return operation(meta,'RecordVerifiedWork',payload,operationId=>{
        const current=run(input.runId);
        if(current.terminal_outcome!==null||current.control_gate!=='OPEN')throw new StorageError('ADMISSION_CLOSED',409,'Run does not accept a verification result');
        if(!knownEffects(input.attemptId))throw new StorageError('OUTCOME_UNKNOWN',409,'Original effects must be known before verification');
        const verification=workVerifications.assertCompletion(input);
        const {a,workId}=scheduler.verify(input);
        if(a.admitted_run_epoch!==current.run_epoch)throw new StorageError('WORK_BASIS_CHANGED',409,'Verification belongs to an older Run epoch');
        const state=input.outcome==='success'?'SUCCEEDED':'FAILED';
        exec('UPDATE attempts SET state=?,ended_at=? WHERE attempt_id=?',state,now(),input.attemptId);
        exec('DELETE FROM role_slots WHERE attempt_id=?',input.attemptId);
        exec("UPDATE execution_grants SET status='REVOKED' WHERE attempt_id=?",input.attemptId);
        workVerifications.applied(String(verification.operation_id));
        verifiedFindings.capture(String(verification.operation_id));
        bump(input.runId);
        event(input.runId,operationId,'AttemptStateChanged',{attemptId:input.attemptId,state},{workId,attemptId:input.attemptId});
        return {attemptId:input.attemptId,state,revision:Number(run(input.runId).resource_revision)};
      },()=>{plans.authorized(meta.principalId,input.runId,true);});
    },
    admitWorks(input: Parsed<'admitWorks'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'AdmitWorks', payload, operationId => {
        return admitWorkFacts(input,operationId);
      });
    },
    transitionAttempt(input: Parsed<'transitionAttempt'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'TransitionAttempt', payload, operationId => {
        if(input.state==='SUCCEEDED')throw new StorageError('WORK_VERIFICATION_REQUIRED',409,'Successful Work must be completed through its immutable verification');
        const attempt = required(get('SELECT * FROM attempts WHERE attempt_id=? AND run_id=?', input.attemptId, input.runId));
        const current = run(input.runId);
        if (attempt.ended_at !== null || current.terminal_outcome !== null || attempt.state !== input.expectedState) throw new StorageError('ATTEMPT_STATE_CONFLICT', 409, 'Attempt ended or expected state changed');
        const transitions: Record<string, string[]> = { RESERVED: ['SUBMITTED','STOPPING','OUTCOME_UNKNOWN','FAILED'], SUBMITTED: ['WORKING','STOPPING','OUTCOME_UNKNOWN','FAILED'], WORKING: ['INPUT_REQUIRED','VERIFYING','STOPPING','OUTCOME_UNKNOWN','FAILED'], INPUT_REQUIRED: ['WORKING','STOPPING','OUTCOME_UNKNOWN'], VERIFYING: ['SUCCEEDED','FAILED','STOPPING','OUTCOME_UNKNOWN'], OUTCOME_UNKNOWN: ['SUBMITTED','WORKING','INPUT_REQUIRED','VERIFYING','STOPPING','FAILED','INTERRUPTED','CANCELLED'], STOPPING: ['INTERRUPTED','CANCELLED','OUTCOME_UNKNOWN'] };
        if (!transitions[String(attempt.state)]?.includes(input.state)) throw new StorageError('ATTEMPT_TRANSITION_INVALID', 409, 'Illegal state transition');
        if (input.state === 'WORKING' && (current.control_gate !== 'OPEN' || current.run_epoch !== attempt.admitted_run_epoch || get('SELECT work_epoch FROM works WHERE run_id=? AND work_id=?', input.runId, String(attempt.work_id))?.work_epoch !== attempt.admitted_work_epoch || !get("SELECT grant_id FROM execution_grants WHERE attempt_id=? AND status='ACTIVE' AND expires_at>?", input.attemptId, now()))) throw new StorageError('ADMISSION_CLOSED', 409, 'Cannot resume work under a revoked or expired grant/epoch');
        const terminal = ['SUCCEEDED','FAILED','INTERRUPTED','CANCELLED'].includes(input.state);
        if (attempt.state === 'OUTCOME_UNKNOWN') evidence(input.evidenceRef, input.runId);
        if (terminal && !knownEffects(input.attemptId)) throw new StorageError('EFFECT_OUTCOME_UNKNOWN', 409, 'Original tool/job effects must be reconciled');
        exec('UPDATE attempts SET state=?,ended_at=? WHERE attempt_id=?', input.state, terminal ? now() : null, input.attemptId);
        if (terminal) {
          exec('DELETE FROM role_slots WHERE attempt_id=?', input.attemptId);
          exec("UPDATE execution_grants SET status='REVOKED' WHERE attempt_id=?", input.attemptId);
        }
        bump(input.runId);
        event(input.runId, operationId, 'AttemptStateChanged', { attemptId: input.attemptId, state: input.state }, { workId: String(attempt.work_id), attemptId: input.attemptId });
        return { attemptId: input.attemptId, state: input.state, revision: Number(run(input.runId).resource_revision) };
      });
    },
    setControlIntent(input: Parsed<'setControlIntent'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'SetControlIntent', payload, operationId => {
        const current = writable(input);
        if (current.control_gate === 'CANCELLING' && input.action === 'pause') throw new StorageError('CANCEL_INTENT_SAVED', 409, 'Pause cannot overwrite cancellation');
        const active=get('SELECT attempt_id FROM attempts WHERE run_id=? AND ended_at IS NULL',input.runId)||get('SELECT preparation_attempt_id FROM preparation_attempts WHERE run_id=? AND ended_at IS NULL',input.runId);
        const gate = input.action === 'cancel' ? 'CANCELLING' : active ? 'PAUSING' : 'PAUSED';
        if (current.control_gate !== gate) exec('UPDATE runs SET control_gate=?,run_epoch=run_epoch+1,control_revision=control_revision+1,resource_revision=resource_revision+1 WHERE run_id=?', gate, input.runId);
        exec("UPDATE execution_grants SET status='REVOKED' WHERE run_id=? AND status='ACTIVE'", input.runId);
        const updated = run(input.runId);
        controlProgress(input.runId, operationId);
        outbox(operationId, 'control-stop', { schemaVersion: 1, runId: input.runId, action: input.action });
        return { ...runView(updated) };
      });
    },
    pauseRun(input: Parsed<'pauseRun'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'PauseRun', payload, operationId => {
        const current = run(input.runId);
        if (current.terminal_outcome !== null) throw new StorageError('RUN_TERMINAL', 409, 'Terminal Run cannot change');
        if (Number(current.control_revision) !== input.controlRevision) throw new StorageError('CONTROL_REVISION_CONFLICT', 409, 'Control revision changed');
        if (current.control_gate === 'CANCELLING') throw new StorageError('CANCEL_INTENT_SAVED', 409, 'Pause cannot overwrite cancellation');
        if (current.control_gate === 'PAUSED' || current.control_gate === 'PAUSING') throw new StorageError('RUN_ALREADY_PAUSING', 409, 'Run is already pausing or paused');
        registerControlTargets(input.runId);
        exec("UPDATE runs SET control_gate='PAUSING',run_epoch=run_epoch+1,control_revision=control_revision+1,resource_revision=resource_revision+1 WHERE run_id=?", input.runId);
        exec("UPDATE execution_grants SET status='REVOKED' WHERE run_id=? AND status='ACTIVE'", input.runId);
        const updated = run(input.runId);
        controlProgress(input.runId, operationId);
        outbox(operationId, 'control-stop', { schemaVersion: 1, runId: input.runId, action: 'pause' });
        return { ...runView(updated), revision: Number(updated.resource_revision), targets: controlTargets(input.runId) };
      },()=>{inputs.execute('checkInputAccess',{principalId:meta.principalId,runId:input.runId,write:true});});
    },
    cancelRun(input: Parsed<'cancelRun'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'CancelRun', payload, operationId => {
        const current = run(input.runId);
        if (current.terminal_outcome !== null) throw new StorageError('RUN_TERMINAL', 409, 'Terminal Run cannot change');
        if (Number(current.control_revision) !== input.controlRevision) throw new StorageError('CONTROL_REVISION_CONFLICT', 409, 'Control revision changed');
        if (current.control_gate === 'CANCELLING') throw new StorageError('CANCEL_INTENT_SAVED', 409, 'Cancellation intent is already saved');
        registerControlTargets(input.runId);
        exec("UPDATE runs SET control_gate='CANCELLING',run_epoch=run_epoch+1,control_revision=control_revision+1,resource_revision=resource_revision+1 WHERE run_id=?", input.runId);
        exec("UPDATE execution_grants SET status='REVOKED' WHERE run_id=? AND status='ACTIVE'", input.runId);
        const updated = run(input.runId);
        controlProgress(input.runId, operationId);
        outbox(operationId, 'control-stop', { schemaVersion: 1, runId: input.runId, action: 'cancel' });
        return { ...runView(updated), revision: Number(updated.resource_revision), targets: controlTargets(input.runId) };
      },()=>{inputs.execute('checkInputAccess',{principalId:meta.principalId,runId:input.runId,write:true});});
    },
    resumeRun(input: Parsed<'resumeRun'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'ResumeRun', payload, operationId => {
        const current = run(input.runId);
        if (current.terminal_outcome !== null) throw new StorageError('RUN_TERMINAL', 409, 'Terminal Run cannot resume');
        if (Number(current.control_revision) !== input.controlRevision) throw new StorageError('CONTROL_REVISION_CONFLICT', 409, 'Control revision changed');
        if (current.control_gate !== 'PAUSED') throw new StorageError('CONTROL_NOT_PAUSED', 409, 'Only a paused Run can resume');
        if (current.recovery_review_hash === null) throw new StorageError('CONTROL_RECOVERY_REVIEW_REQUIRED', 409, 'Paused Run has no recovery review');
        if (String(current.recovery_review_hash) !== input.recoveryReviewHash) throw new StorageError('CONTROL_RECOVERY_REVIEW_CHANGED', 409, 'Recovery review basis changed');
        if (get('SELECT attempt_id FROM attempts WHERE run_id=? AND ended_at IS NULL', input.runId)) throw new StorageError('ACTIVE_ATTEMPT_EXISTS', 409, 'All attempts must be ended before resume');
        if (unresolvedTargets(input.runId).length) throw new StorageError('CONTROL_TARGETS_UNRESOLVED', 409, 'Control targets are still unresolved');
        exec("UPDATE runs SET control_gate='OPEN',run_epoch=run_epoch+1,control_revision=control_revision+1,resource_revision=resource_revision+1,recovery_review_hash=NULL WHERE run_id=?", input.runId);
        const updated = run(input.runId);
        controlProgress(input.runId, operationId);
        return { ...runView(updated), revision: Number(updated.resource_revision) };
      },()=>{inputs.execute('checkInputAccess',{principalId:meta.principalId,runId:input.runId,write:true});});
    },
    recordControlTarget(input: Parsed<'recordControlTarget'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'RecordControlTarget', payload, operationId => {
        const current = required(get('SELECT * FROM run_control_targets WHERE run_id=? AND target_kind=? AND target_id=?', input.runId, input.targetKind, input.targetId));
        const transitions: Record<string, string[]> = {
          PENDING: ['STOPPING', 'SAVED', 'RELEASED', 'UNKNOWN', 'FAILED'],
          STOPPING: ['SAVED', 'RELEASED', 'UNKNOWN', 'FAILED'],
          UNKNOWN: ['STOPPING', 'SAVED', 'RELEASED', 'FAILED'],
          FAILED: ['STOPPING', 'UNKNOWN'],
          SAVED: ['RELEASED'],
          RELEASED: []
        };
        if (!transitions[String(current.state)]?.includes(input.state)) throw new StorageError('CONTROL_TARGET_STATE_INVALID', 409, 'Illegal control target transition');
        const time = now();
        exec('UPDATE run_control_targets SET state=?,attempts=attempts+?,failure_code=?,evidence_json=?,last_checked_at=?,updated_at=? WHERE run_id=? AND target_kind=? AND target_id=?', input.state, input.state === 'STOPPING' ? 1 : 0, input.failureCode ?? null, input.evidence ? canonical(input.evidence) : null, time, time, input.runId, input.targetKind, input.targetId);
        controlProgress(input.runId, operationId);
        return controlTargetView(required(get('SELECT * FROM run_control_targets WHERE run_id=? AND target_kind=? AND target_id=?', input.runId, input.targetKind, input.targetId)));
      });
    },
    finishControl(input: Parsed<'finishControl'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'FinishControl', payload, operationId => {
        const current = run(input.runId);
        if (current.terminal_outcome !== null) throw new StorageError('RUN_TERMINAL', 409, 'Terminal Run cannot change');
        if (Number(current.control_revision) !== input.controlRevision) throw new StorageError('CONTROL_REVISION_CONFLICT', 409, 'Control revision changed');
        if (current.control_gate !== 'PAUSING') throw new StorageError('CONTROL_NOT_PAUSING', 409, 'Only a pausing Run can finish pause cleanup');
        const targets = controlTargets(input.runId);
        const unresolved = targets.filter(target => !['SAVED', 'RELEASED'].includes(target.state));
        if (unresolved.length) throw new StorageError('CONTROL_TARGETS_UNRESOLVED', 409, 'Control targets are still unresolved: ' + unresolved.map(target => target.targetKind + '/' + target.targetId + '=' + target.state).join(', '));
        const recoveryReviewHash = digest(canonical({ runId: input.runId, controlRevision: Number(current.control_revision), targets: targets.map(target => ({ targetKind: target.targetKind, targetId: target.targetId, state: target.state, evidence: target.evidence })) }));
        exec("UPDATE runs SET control_gate='PAUSED',control_revision=control_revision+1,resource_revision=resource_revision+1,recovery_review_hash=? WHERE run_id=?", recoveryReviewHash, input.runId);
        const updated = run(input.runId);
        controlProgress(input.runId, operationId);
        return { ...runView(updated), revision: Number(updated.resource_revision), targets, recoveryReviewHash };
      });
    },
    listControlTargets(input: Parsed<'listControlTargets'>) {
      run(input.runId);
      return controlTargets(input.runId);
    },
    getControlStatus(input: Parsed<'getControlStatus'>) {
      return controlStatus(run(input.runId));
    },
    listControlRuns(input: Parsed<'listControlRuns'>) {
      return all("SELECT * FROM runs WHERE control_gate IN ('PAUSING','CANCELLING') ORDER BY run_id LIMIT ?", input.limit).map(controlStatus);
    },
    getRecoveryState() {
      return {
        controlRuns: all("SELECT * FROM runs WHERE control_gate IN ('PAUSING','PAUSED','CANCELLING') ORDER BY run_id LIMIT 100").map(controlStatus),
        activeAttempts: Number(get('SELECT count(*) n FROM attempts WHERE ended_at IS NULL')?.n ?? 0),
        unknownAttempts: Number(get("SELECT count(*) n FROM attempts WHERE state='OUTCOME_UNKNOWN'")?.n ?? 0),
        pendingOutbox: Number(get("SELECT count(*) n FROM outbox WHERE status='PENDING'")?.n ?? 0),
        leasedOutbox: Number(get("SELECT count(*) n FROM outbox WHERE status='LEASED'")?.n ?? 0),
        reconcileOutbox: Number(get("SELECT count(*) n FROM outbox WHERE status='RECONCILE'")?.n ?? 0),
        openPreparations: Number(get('SELECT count(*) n FROM preparation_attempts WHERE ended_at IS NULL')?.n ?? 0)
      };
    },
    proposeChange(input: Parsed<'proposeChange'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'ProposeChange', payload, () => {
        const current = writable(input);
        const existing = get('SELECT * FROM change_proposals WHERE run_id=? AND source_message_id=?', input.runId, input.sourceMessageId);
        if (existing) return changeView(existing);
        const time = now(), changeId = uid('change'), basisHash = changeBasis(current);
        insert('change_proposals', { change_id: changeId, project_id: String(current.project_id), run_id: input.runId, source_message_id: input.sourceMessageId, proposed_text: input.proposedText, state: 'PROPOSED', basis_hash: basisHash, decision_operation_id: null, created_at: time, updated_at: time });
        return { ...changeView(required(get('SELECT * FROM change_proposals WHERE change_id=?', changeId))), revision: Number(current.resource_revision) };
      });
    },
    decideChange(input: Parsed<'decideChange'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'DecideChange', payload, operationId => {
        const row = required(get('SELECT * FROM change_proposals WHERE change_id=?', input.changeId));
        if (row.state !== 'PROPOSED') throw new StorageError('CHANGE_NOT_PROPOSED', 409, 'Change proposal is already decided');
        const current = run(String(row.run_id));
        if (input.basisHash !== String(row.basis_hash) || input.basisHash !== changeBasis(current)) throw new StorageError('CHANGE_BASIS_SUPERSEDED', 409, 'Change basis changed');
        const state = input.action === 'confirm' ? 'CONFIRMED' : 'REJECTED', time = now();
        exec('UPDATE change_proposals SET state=?,decision_operation_id=?,updated_at=? WHERE change_id=?', state, operationId, time, input.changeId);
        bump(String(row.run_id));
        return { ...changeView(required(get('SELECT * FROM change_proposals WHERE change_id=?', input.changeId))), revision: Number(run(String(row.run_id)).resource_revision) };
      });
    },
    getChange(input: Parsed<'getChange'>) {
      return changeView(required(get('SELECT * FROM change_proposals WHERE change_id=?', input.changeId)));
    },
    listChanges(input: Parsed<'listChanges'>) {
      run(input.runId);
      return all('SELECT * FROM change_proposals WHERE run_id=? ORDER BY created_at,change_id LIMIT ?', input.runId, input.limit).map(changeView);
    },
    redoRun(input: Parsed<'redoRun'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'RedoRun', payload, operationId => {
        const source = run(input.runId);
        if (!['FAILED', 'CANCELLED'].includes(String(source.terminal_outcome))) throw new StorageError('REDO_REQUIRES_TERMINAL', 409, 'Only a failed or cancelled Run can be redone');
        assertResourceVersion(input.ifMatch, Number(source.resource_revision));
        const projectId = String(source.project_id);
        if (get('SELECT run_id FROM runs WHERE project_id=? AND terminal_outcome IS NULL', projectId)) throw new StorageError('ACTIVE_RUN_EXISTS', 409, 'One active Run already exists');
        const newRunId = uid('run'), time = now();
        exec("INSERT INTO runs(run_id,project_id,task_id,origin_run_id,phase,control_gate,terminal_outcome,run_epoch,control_revision,resource_revision,current_requirement_revision,current_plan_revision,event_seq,created_at,ended_at) VALUES(?,?,?,?, 'PREPARING','OPEN',NULL,1,1,1,NULL,NULL,0,?,NULL)", newRunId, projectId, String(source.task_id), input.runId, time);
        const redoId = uid('redo');
        insert('run_redos', { redo_id: redoId, operation_id: operationId, project_id: projectId, source_run_id: input.runId, new_run_id: newRunId, review_hash: input.redoReviewHash, created_at: time });
        return { projectId, runId: newRunId, revision: 1, sourceRunId: input.runId, newRunId, redoId };
      });
    },
    proposeConfigAdjustment(input: Parsed<'proposeConfigAdjustment'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'ProposeConfigAdjustment', payload, operationId => {
        const current = run(input.runId);
        if (current.terminal_outcome !== null || current.control_gate !== 'PAUSED') throw new StorageError('CONFIG_REQUIRES_PAUSED', 409, 'Config adjustments require a paused Run');
        assertResourceVersion(input.ifMatch, Number(current.resource_revision));
        const serialized = canonical(input.config);
        if (serialized.length > 20000) throw new StorageError('CONFIG_TOO_LARGE', 422, 'Config snapshot is too large');
        const generation = configGeneration(), adjustmentId = uid('config_adj'), time = now();
        insert('config_adjustments', { adjustment_id: adjustmentId, project_id: String(current.project_id), run_id: input.runId, operation_id: operationId, base_generation: generation, state: 'PROPOSED', config_json: serialized, applied_generation: null, created_at: time, updated_at: time });
        return { ...configView(required(get('SELECT * FROM config_adjustments WHERE adjustment_id=?', adjustmentId))), revision: Number(current.resource_revision) };
      });
    },
    confirmConfigAdjustment(input: Parsed<'confirmConfigAdjustment'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'ConfirmConfigAdjustment', payload, () => {
        const row = required(get('SELECT * FROM config_adjustments WHERE adjustment_id=?', input.adjustmentId));
        if (row.state !== 'PROPOSED') throw new StorageError('CONFIG_NOT_PROPOSED', 409, 'Config adjustment is already decided');
        const current = run(String(row.run_id));
        if (current.terminal_outcome !== null || current.control_gate !== 'PAUSED') throw new StorageError('CONFIG_REQUIRES_PAUSED', 409, 'Config adjustments require a paused Run');
        const generation = configGeneration();
        if (Number(row.base_generation) !== generation) throw new StorageError('CONFIG_BASIS_SUPERSEDED', 409, 'Config generation changed');
        const time = now();
        exec("UPDATE config_adjustments SET state='CONFIRMED',applied_generation=?,updated_at=? WHERE adjustment_id=?", generation, time, input.adjustmentId);
        exec('UPDATE config_control SET generation=generation+1,updated_at=? WHERE singleton_id=1', time);
        bump(String(row.run_id));
        return { ...configView(required(get('SELECT * FROM config_adjustments WHERE adjustment_id=?', input.adjustmentId))), revision: Number(run(String(row.run_id)).resource_revision) };
      });
    },
    getConfigAdjustment(input: Parsed<'getConfigAdjustment'>) {
      return configView(required(get('SELECT * FROM config_adjustments WHERE adjustment_id=?', input.adjustmentId)));
    },
    listConfigAdjustments(input: Parsed<'listConfigAdjustments'>) {
      run(input.runId);
      return all('SELECT * FROM config_adjustments WHERE run_id=? ORDER BY created_at,adjustment_id LIMIT ?', input.runId, input.limit).map(configView);
    },
    getConfigGeneration() {
      return { generation: configGeneration() };
    },
    createInvocation(input: Parsed<'createInvocation'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'CreateInvocation', payload, operationId => {
        required(get('SELECT project_id FROM projects WHERE project_id=?', input.projectId));
        const invocationId = uid('invocation'), time = now();
        insert('invocations', { invocation_id: invocationId, project_id: input.projectId, principal_id: meta.principalId, endpoint_id: input.endpointId, endpoint_revision: input.endpointRevision, registry_generation_id: input.registryGenerationId, state: 'ACCEPTED', input_manifest_hash: input.inputManifestHash, definition_snapshot_hash: input.definitionSnapshotHash, operation_id: operationId, created_at: time, updated_at: time });
        return { ...invocationView(required(get('SELECT * FROM invocations WHERE invocation_id=?', invocationId))), revision: 1 };
      });
    },
    getInvocation(input: Parsed<'getInvocation'>) {
      return invocationView(required(get('SELECT * FROM invocations WHERE invocation_id=?', input.invocationId)));
    },
    listInvocations(input: Parsed<'listInvocations'>) {
      required(get('SELECT project_id FROM projects WHERE project_id=?', input.projectId));
      return all('SELECT * FROM invocations WHERE project_id=? ORDER BY created_at,invocation_id LIMIT ?', input.projectId, input.limit).map(invocationView);
    },
    transitionInvocation(input: Parsed<'transitionInvocation'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'TransitionInvocation', payload, () => {
        const row = required(get('SELECT * FROM invocations WHERE invocation_id=?', input.invocationId));
        if (row.state !== input.expectedState) throw new StorageError('INVOCATION_STATE_CONFLICT', 409, 'Invocation state changed');
        const terminal = ['COMPLETED', 'FAILED', 'CANCELED'].includes(String(row.state));
        if (terminal) throw new StorageError('INVOCATION_TERMINAL', 409, 'Terminal invocation cannot change');
        const transitions: Record<string, string[]> = { ACCEPTED: ['WORKING', 'INPUT_REQUIRED', 'CANCELED'], WORKING: ['INPUT_REQUIRED', 'COMPLETED', 'FAILED', 'CANCELED'], INPUT_REQUIRED: ['WORKING', 'CANCELED'] };
        if (!transitions[String(row.state)]?.includes(input.state)) throw new StorageError('INVOCATION_TRANSITION_INVALID', 409, 'Illegal invocation transition');
        exec('UPDATE invocations SET state=?,updated_at=? WHERE invocation_id=?', input.state, now(), input.invocationId);
        return invocationView(required(get('SELECT * FROM invocations WHERE invocation_id=?', input.invocationId)));
      });
    },
    pinContent(input: Parsed<'pinContent'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'PinContent', payload, operationId => {
        required(get('SELECT content_hash FROM content_objects WHERE content_hash=?', input.contentHash));
        const pinId = uid('pin'), time = now();
        insert('content_pins', { pin_id: pinId, content_hash: input.contentHash, reason: input.reason, operation_id: operationId, created_at: time, released_at: null });
        return contentPinView(required(get('SELECT * FROM content_pins WHERE pin_id=?', pinId)));
      });
    },
    releaseContentPin(input: Parsed<'releaseContentPin'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'ReleaseContentPin', payload, () => {
        const row = required(get('SELECT * FROM content_pins WHERE pin_id=?', input.pinId));
        if (row.released_at === null) exec('UPDATE content_pins SET released_at=? WHERE pin_id=?', now(), input.pinId);
        return contentPinView(required(get('SELECT * FROM content_pins WHERE pin_id=?', input.pinId)));
      });
    },
    listContentPins(input: Parsed<'listContentPins'>) {
      const rows = input.contentHash === undefined
        ? all('SELECT * FROM content_pins WHERE (?=0 OR released_at IS NULL) ORDER BY created_at,pin_id LIMIT ?', input.activeOnly ? 1 : 0, input.limit)
        : all('SELECT * FROM content_pins WHERE content_hash=? AND (?=0 OR released_at IS NULL) ORDER BY created_at,pin_id LIMIT ?', input.contentHash, input.activeOnly ? 1 : 0, input.limit);
      return rows.map(contentPinView);
    },
    getContentPin(input: Parsed<'getContentPin'>) {
      return contentPinView(required(get('SELECT * FROM content_pins WHERE pin_id=?', input.pinId)));
    },
    getStorageDiagnostics() {
      return {
        contentObjects: Number(get('SELECT count(*) n FROM content_objects')?.n ?? 0),
        activePins: Number(get('SELECT count(*) n FROM content_pins WHERE released_at IS NULL')?.n ?? 0),
        releasedPins: Number(get('SELECT count(*) n FROM content_pins WHERE released_at IS NOT NULL')?.n ?? 0)
      };
    },
    enqueuePublicTask(input: Parsed<'enqueuePublicTask'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'EnqueuePublicTask', payload, operationId => {
        required(get('SELECT project_id FROM projects WHERE project_id=?', input.projectId));
        const quota = input.quota ?? 100;
        const active = Number(get("SELECT count(*) n FROM public_tasks WHERE principal_id=? AND state IN ('QUEUED','LEASED')", meta.principalId)?.n ?? 0);
        if (active >= quota) throw new StorageError('PUBLIC_QUOTA_EXCEEDED', 429, 'Public task quota is exhausted');
        const taskKey = uid('ptask'), time = now(), serialized = canonical(input.payload);
        if (serialized.length > 100000) throw new StorageError('PUBLIC_TASK_TOO_LARGE', 422, 'Public task payload is too large');
        insert('public_tasks', { task_key: taskKey, project_id: input.projectId, principal_id: meta.principalId, kind: input.kind, state: 'QUEUED', payload_json: serialized, lease_owner: null, lease_until: null, attempts: 0, operation_id: operationId, created_at: time, updated_at: time });
        return publicTaskView(required(get('SELECT * FROM public_tasks WHERE task_key=?', taskKey)));
      });
    },
    claimPublicTask(input: Parsed<'claimPublicTask'>) {
      return transaction(db, () => {
        const time = now();
        const row = input.projectId === undefined
          ? get("SELECT * FROM public_tasks WHERE state='QUEUED' OR (state='LEASED' AND lease_until<=?) ORDER BY created_at,task_key LIMIT 1", time)
          : get("SELECT * FROM public_tasks WHERE project_id=? AND (state='QUEUED' OR (state='LEASED' AND lease_until<=?)) ORDER BY created_at,task_key LIMIT 1", input.projectId, time);
        if (!row) return null;
        const taskKey = String(row.task_key);
        exec("UPDATE public_tasks SET state='LEASED',lease_owner=?,lease_until=?,attempts=attempts+1,updated_at=? WHERE task_key=?", input.workerId, new Date(Date.now() + input.leaseMs).toISOString(), time, taskKey);
        return publicTaskView(required(get('SELECT * FROM public_tasks WHERE task_key=?', taskKey)));
      });
    },
    completePublicTask(input: Parsed<'completePublicTask'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'CompletePublicTask', payload, () => {
        const row = required(get('SELECT * FROM public_tasks WHERE task_key=?', input.taskKey));
        if (['COMPLETED', 'FAILED'].includes(String(row.state))) throw new StorageError('PUBLIC_TASK_TERMINAL', 409, 'Public task is already terminal');
        if (row.state !== 'LEASED' || row.lease_owner !== input.workerId) throw new StorageError('PUBLIC_TASK_LEASE_INVALID', 409, 'Public task lease does not belong to this worker');
        exec('UPDATE public_tasks SET state=?,updated_at=? WHERE task_key=?', input.outcome, now(), input.taskKey);
        return publicTaskView(required(get('SELECT * FROM public_tasks WHERE task_key=?', input.taskKey)));
      });
    },
    getPublicTask(input: Parsed<'getPublicTask'>) {
      return publicTaskView(required(get('SELECT * FROM public_tasks WHERE task_key=?', input.taskKey)));
    },
    listPublicTasks(input: Parsed<'listPublicTasks'>) {
      return all('SELECT * FROM public_tasks WHERE (? IS NULL OR project_id=?) AND (? IS NULL OR principal_id=?) AND (? IS NULL OR state=?) ORDER BY created_at,task_key LIMIT ?', input.projectId ?? null, input.projectId ?? null, input.principalId ?? null, input.principalId ?? null, input.state ?? null, input.state ?? null, input.limit).map(publicTaskView);
    },
    requestContentArchive(input: Parsed<'requestContentArchive'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'RequestContentArchive', payload, operationId => {
        required(get('SELECT project_id FROM projects WHERE project_id=?', input.projectId));
        required(get('SELECT content_hash FROM content_objects WHERE content_hash=?', input.contentHash));
        const archiveId = uid('archive'), time = now();
        insert('content_archive_requests', { archive_id: archiveId, content_hash: input.contentHash, project_id: input.projectId, state: 'REQUESTED', requested_by: meta.principalId, operation_id: operationId, requested_at: time, acked_by: null, acked_at: null });
        return contentArchiveView(required(get('SELECT * FROM content_archive_requests WHERE archive_id=?', archiveId)));
      });
    },
    ackContentArchive(input: Parsed<'ackContentArchive'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'AckContentArchive', payload, () => {
        const row = required(get('SELECT * FROM content_archive_requests WHERE archive_id=?', input.archiveId));
        if (row.state === 'ACKED') return contentArchiveView(row);
        if (row.state !== 'REQUESTED') throw new StorageError('ARCHIVE_NOT_REQUESTED', 409, 'Archive request is not open');
        exec("UPDATE content_archive_requests SET state='ACKED',acked_by=?,acked_at=? WHERE archive_id=?", meta.principalId, now(), input.archiveId);
        return contentArchiveView(required(get('SELECT * FROM content_archive_requests WHERE archive_id=?', input.archiveId)));
      });
    },
    getContentArchive(input: Parsed<'getContentArchive'>) {
      return contentArchiveView(required(get('SELECT * FROM content_archive_requests WHERE archive_id=?', input.archiveId)));
    },
    listContentArchives(input: Parsed<'listContentArchives'>) {
      return all('SELECT * FROM content_archive_requests WHERE (? IS NULL OR project_id=?) AND (? IS NULL OR content_hash=?) AND (? IS NULL OR state=?) ORDER BY requested_at,archive_id LIMIT ?', input.projectId ?? null, input.projectId ?? null, input.contentHash ?? null, input.contentHash ?? null, input.state ?? null, input.state ?? null, input.limit).map(contentArchiveView);
    },
    getProjectStats(input: Parsed<'getProjectStats'>) {
      const project = get('SELECT project_id FROM projects WHERE project_id=?', input.projectId);
      if (!project) throw new StorageError('RESOURCE_NOT_FOUND', 404, 'Project does not exist');
      const count = (query: string, ...args: string[]) => Number(get(query, ...args)?.n ?? 0);
      return {
        projectId: input.projectId,
        members: count('SELECT count(*) n FROM project_members WHERE project_id=?', input.projectId),
        runs: {
          total: count('SELECT count(*) n FROM runs WHERE project_id=?', input.projectId),
          active: count('SELECT count(*) n FROM runs WHERE project_id=? AND terminal_outcome IS NULL', input.projectId),
          terminal: count('SELECT count(*) n FROM runs WHERE project_id=? AND terminal_outcome IS NOT NULL', input.projectId)
        },
        messages: count('SELECT count(*) n FROM input_messages WHERE project_id=?', input.projectId),
        artifacts: count('SELECT count(*) n FROM artifacts WHERE project_id=?', input.projectId),
        releases: count('SELECT count(*) n FROM releases WHERE project_id=?', input.projectId)
      };
    },
    getProjectConfigExport(input: Parsed<'getProjectConfigExport'>) {
      const project = get('SELECT project_id,name FROM projects WHERE project_id=?', input.projectId);
      if (!project) throw new StorageError('RESOURCE_NOT_FOUND', 404, 'Project does not exist');
      const members = all('SELECT principal_id,role FROM project_members WHERE project_id=? ORDER BY principal_id', input.projectId).map(row => ({ principalId: String(row.principal_id), role: String(row.role) }));
      const control = get('SELECT c.active_generation_id,g.manifest_revision FROM registry_control c JOIN registry_generations g ON g.generation_id=c.active_generation_id WHERE c.singleton_id=1');
      const bindings = control ? all('SELECT role,endpoint_id,endpoint_revision FROM role_endpoint_bindings WHERE generation_id=? ORDER BY role', String(control.active_generation_id)).map(row => ({ role: String(row.role), endpointId: String(row.endpoint_id), revision: Number(row.endpoint_revision) })) : [];
      return { projectId: input.projectId, name: String(project.name), members, registry: { generationId: control ? String(control.active_generation_id) : null, manifestRevision: control ? String(control.manifest_revision) : null, bindings } };
    },
    createBackup(input: Parsed<'createBackup'>) {      const destination = input.destinationDirectory;
      if (!isAbsolute(destination) || !existsSync(destination) || !statSync(destination).isDirectory()) throw new StorageError('BACKUP_DIRECTORY_REQUIRED', 422, 'Backup destination must be an existing absolute directory');
      const main = all('PRAGMA database_list').find(row => String(row.name) === 'main');
      const databasePath = main && typeof main.file === 'string' ? main.file : '';
      if (!databasePath) throw new StorageError('BACKUP_SOURCE_UNKNOWN', 500, 'Database path is unavailable');
      const databaseDirectory = realpathSync(dirname(databasePath)), target = realpathSync(destination), relation = relative(databaseDirectory, target);
      if (relation === '' || (!relation.startsWith('..') && !isAbsolute(relation))) throw new StorageError('BACKUP_PATH_OVERLAP', 409, 'Backup directory must not overlap the database directory');
      const createdAt = new Date().toISOString(), path = resolve(target, `devmesh-${createdAt.replaceAll(':', '').replaceAll('.', '')}-${randomUUID()}.sqlite`);
      try {
        db.prepare('VACUUM INTO ?').run(path);
        const byteSize = statSync(path).size;
        if (byteSize <= 0) throw new StorageError('BACKUP_EMPTY', 500, 'Backup file is empty');
        const copy = new DatabaseSync(path);
        try {
          const quick = copy.prepare('PRAGMA quick_check').get() as { quick_check?: unknown } | undefined;
          if (!quick || quick.quick_check !== 'ok') throw new StorageError('BACKUP_INVALID', 500, 'Backup failed quick_check');
          if (copy.prepare('PRAGMA foreign_key_check').all().length > 0) throw new StorageError('BACKUP_INVALID', 500, 'Backup has foreign key violations');
        } finally { copy.close(); }
        return { path, sha256: createHash('sha256').update(readFileSync(path)).digest('hex'), byteSize, createdAt };
      } catch (error) {
        try { rmSync(path, { force: true }); } catch { /* best effort cleanup */ }
        throw error;
      }
    },
    exportProjectHistory(input: Parsed<'exportProjectHistory'>): HistoryExportView {
      const project = get('SELECT project_id FROM projects WHERE project_id=?', input.projectId);
      if (!project) throw new StorageError('RESOURCE_NOT_FOUND', 404, 'Project does not exist');
      const cutoffAt = input.cutoffAt ?? now();
      const runs = all('SELECT run_id,phase,terminal_outcome,created_at,ended_at FROM runs WHERE project_id=? AND created_at<=? ORDER BY created_at,run_id', input.projectId, cutoffAt).map(row => ({ runId: String(row.run_id), phase: String(row.phase), outcome: row.terminal_outcome === null ? null : String(row.terminal_outcome), createdAt: String(row.created_at), endedAt: row.ended_at === null ? null : String(row.ended_at) }));
      const missing: string[] = runs.length === 0 ? ['NO_RUNS_BEFORE_CUTOFF'] : runs.some(run => run.outcome === null) ? ['ACTIVE_RUNS_AT_CUTOFF'] : [];
      const count = (query: string) => Number(get(query, input.projectId, cutoffAt)?.n ?? 0);
      return {
        projectId: input.projectId,
        cutoffAt,
        complete: missing.length === 0,
        missing,
        runs,
        counts: {
          messages: count('SELECT count(*) n FROM input_messages WHERE project_id=? AND created_at<=?'),
          artifacts: count('SELECT count(*) n FROM artifacts WHERE project_id=? AND created_at<=?'),
          releases: count('SELECT count(*) n FROM releases WHERE project_id=? AND accepted_at<=?')
        }
      };
    },
    createExposureDraft(input: Parsed<'createExposureDraft'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'CreateExposureDraft', payload, operationId => {
        required(get('SELECT project_id FROM projects WHERE project_id=?', input.projectId));
        if (new Set(input.card.skills).size !== input.card.skills.length) throw new StorageError('EXPOSURE_CARD_CHANGED', 422, 'Card skills must be unique');
        if (get('SELECT exposure_id FROM agent_exposures WHERE project_id=? AND agent_key=?', input.projectId, input.agentKey)) throw new StorageError('EXPOSURE_DUPLICATE', 409, 'Agent key is already exposed');
        const exposureId = uid('exposure'), time = now(), cardHash = digest(canonical(input.card));
        insert('agent_exposures', { exposure_id: exposureId, project_id: input.projectId, agent_key: input.agentKey, revision: 1, state: 'DRAFT', card_json: canonical(input.card), card_hash: cardHash, operation_id: operationId, created_at: time, updated_at: time, published_at: null });
        return exposureView(required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', exposureId)));
      });
    },
    validateExposure(input: Parsed<'validateExposure'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'ValidateExposure', payload, () => {
        const row = required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId));
        if (row.state !== 'DRAFT') throw new StorageError('EXPOSURE_STATE_INVALID', 409, 'Only a DRAFT exposure can be validated');
        if (digest(canonical(JSON.parse(String(row.card_json)))) !== row.card_hash) throw new StorageError('EXPOSURE_CARD_CHANGED', 409, 'Card hash does not match the stored card');
        exec("UPDATE agent_exposures SET state='VALIDATED',updated_at=? WHERE exposure_id=?", now(), input.exposureId);
        return exposureView(required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId)));
      });
    },
    publishExposure(input: Parsed<'publishExposure'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'PublishExposure', payload, () => {
        const row = required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId));
        if (row.state !== 'VALIDATED') throw new StorageError('EXPOSURE_STATE_INVALID', 409, 'Only a VALIDATED exposure can be published');
        const time = now();
        exec("UPDATE agent_exposures SET state='PUBLISHED',published_at=?,updated_at=?,revision=revision+1 WHERE exposure_id=?", time, time, input.exposureId);
        return exposureView(required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId)));
      });
    },
    drainExposure(input: Parsed<'drainExposure'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'DrainExposure', payload, () => {
        const row = required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId));
        if (row.state !== 'PUBLISHED') throw new StorageError('EXPOSURE_STATE_INVALID', 409, 'Only a PUBLISHED exposure can be drained');
        exec("UPDATE agent_exposures SET state='DRAINING',updated_at=? WHERE exposure_id=?", now(), input.exposureId);
        return exposureView(required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId)));
      });
    },
    retireExposure(input: Parsed<'retireExposure'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'RetireExposure', payload, () => {
        const row = required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId));
        if (row.state !== 'DRAINING') throw new StorageError('EXPOSURE_STATE_INVALID', 409, 'Only a DRAINING exposure can be retired');
        exec("UPDATE agent_exposures SET state='RETIRED',updated_at=? WHERE exposure_id=?", now(), input.exposureId);
        return exposureView(required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId)));
      });
    },
    getExposure(input: Parsed<'getExposure'>) {
      return exposureView(required(get('SELECT * FROM agent_exposures WHERE exposure_id=?', input.exposureId)));
    },
    listExposures(input: Parsed<'listExposures'>) {
      return all('SELECT * FROM agent_exposures WHERE (? IS NULL OR project_id=?) AND (? IS NULL OR state=?) ORDER BY created_at,exposure_id LIMIT ?', input.projectId ?? null, input.projectId ?? null, input.state ?? null, input.state ?? null, input.limit).map(exposureView);
    },
    getExposureCatalog(input: Parsed<'getExposureCatalog'>) {
      return all("SELECT * FROM agent_exposures WHERE state IN ('PUBLISHED','DRAINING') AND (? IS NULL OR project_id=?) ORDER BY updated_at,exposure_id", input.projectId ?? null, input.projectId ?? null).map(exposureView);
    },
    finishRun(input: Parsed<'finishRun'>) {
      const { meta, ...payload } = input;
      return operation(meta, 'FinishRun', payload, operationId => {
        const current = writable(input);
        if (get('SELECT attempt_id FROM attempts WHERE run_id=? AND ended_at IS NULL', input.runId)) throw new StorageError('ACTIVE_ATTEMPT_EXISTS', 409, 'All attempts must be known and ended');
        if(get('SELECT preparation_attempt_id FROM preparation_attempts WHERE run_id=? AND ended_at IS NULL',input.runId))throw new StorageError('ACTIVE_PREPARATION_EXISTS',409,'Preparation effects must be known and ended');
        if (input.outcome === 'CANCELLED' && current.control_gate !== 'CANCELLING') throw new StorageError('CANCEL_INTENT_REQUIRED', 409, 'Cancellation must have a saved control intent');
        if (input.outcome === 'CANCELLED' && unresolvedTargets(input.runId).length) throw new StorageError('CONTROL_TARGETS_UNRESOLVED', 409, 'Cancellation targets are still unresolved');
        exec('UPDATE runs SET terminal_outcome=?,ended_at=?,resource_revision=resource_revision+1 WHERE run_id=?', input.outcome, now(), input.runId);
        const updated = run(input.runId);
        event(input.runId, operationId, 'ControlProgress', { state: { phase: current.phase, controlGate: current.control_gate, terminalOutcome: input.outcome }, controlRevision: current.control_revision, runEpoch: current.run_epoch });
        return { ...runView(updated), reason: input.reason };
      });
    },
    lookupOperation(input: Parsed<'lookupOperation'>) { const row = lookup(input); return row ? operationView(row) : null; },
    getOperation(input: Parsed<'getOperation'>) { return operationView(required(get('SELECT * FROM operations WHERE operation_id=?', input.operationId))); },
    getRun(input: Parsed<'getRun'>) { return runView(run(input.runId)); },
    getAttempt(input: Parsed<'getAttempt'>) { return attemptView(required(get('SELECT * FROM attempts WHERE attempt_id=?', input.attemptId))); },
    listEvents(input: Parsed<'listEvents'>) {
      run(input.runId);
      const events = all('SELECT * FROM events WHERE run_id=? AND seq>? ORDER BY seq LIMIT ?', input.runId, input.afterSeq, input.limit).map(row => parseContract(domainEvent, { schemaVersion: row.schema_version, eventId: row.event_id, projectId: row.project_id, runId: row.run_id, seq: row.seq, type: row.type, occurredAt: row.occurred_at, observedAt: row.observed_at, timeSource: row.time_source, resourceRevision: row.resource_revision, requirementRevision: row.requirement_revision, planRevision: row.plan_revision, operationId: row.operation_id, ...(row.work_id ? { workId: row.work_id } : {}), ...(row.attempt_id ? { attemptId: row.attempt_id } : {}), payload: JSON.parse(String(row.payload_json)) }));
      return { events, nextCursor: events.at(-1)?.seq ?? input.afterSeq };
    },
    claimOutbox(input: Parsed<'claimOutbox'>) {
      return transaction(db, () => {
        const time = now();
        exec("UPDATE outbox SET status='RECONCILE' WHERE status='LEASED' AND lease_until<=?", time);
        const rows = all("SELECT * FROM outbox WHERE status='PENDING' AND next_attempt_at<=? ORDER BY next_attempt_at,outbox_id LIMIT ?", time, input.limit);
        for (const row of rows) exec("UPDATE outbox SET status='LEASED',lease_owner=?,lease_until=?,delivery_attempts=delivery_attempts+1 WHERE outbox_id=?", input.workerId, new Date(Date.now()+input.leaseMs).toISOString(), String(row.outbox_id));
        return rows.map(row => outboxView(required(get('SELECT * FROM outbox WHERE outbox_id=?', String(row.outbox_id)))));
      });
    },
    settleOutbox(input: Parsed<'settleOutbox'>) {
      return transaction(db, () => {
        const row = required(get('SELECT * FROM outbox WHERE outbox_id=?', input.outboxId));
        if (row.lease_owner !== input.workerId || row.delivery_attempts !== input.deliveryAttempt || (row.status !== input.outcome && (row.status !== 'LEASED' || String(row.lease_until) <= now()))) throw new StorageError('OUTBOX_LEASE_CHANGED', 409, 'Lease owner, token or validity changed');
        if (row.status !== input.outcome) exec('UPDATE outbox SET status=? WHERE outbox_id=?', input.outcome, input.outboxId);
        return outboxView(required(get('SELECT * FROM outbox WHERE outbox_id=?', input.outboxId)));
      });
    },
  };
  return { execute(method: Method, input: unknown): unknown {
    if(Object.hasOwn(collaborationRequests,method))return collaboration.execute(method as CollaborationMethod,input);
    if(Object.hasOwn(workbenchSpaceRequests,method))return spaces.execute(method as WorkbenchSpaceMethod,input);
    if(Object.hasOwn(conversationRequests,method))return conversations.execute(method as ConversationMethod,input);
    if(Object.hasOwn(acceptanceAbortRecoveryRequests,method))return acceptanceAbortRecovery.execute(method as AcceptanceAbortRecoveryMethod,input);
    if(Object.hasOwn(releasePublicationRequests,method))return releasePublications.execute(method as ReleasePublicationMethod,input);
    if(Object.hasOwn(acceptanceAbortRequests,method))return acceptanceAborts.execute(method as AcceptanceAbortMethod,input);
    if(Object.hasOwn(releaseExportRequests,method))return releaseExports.execute(method as ReleaseExportMethod,input);
    if(Object.hasOwn(acceptanceCommitRequests,method))return acceptanceCommits.execute(method as AcceptanceCommitMethod,input);
    if(Object.hasOwn(acceptanceReadinessRequests,method))return acceptanceReadiness.execute(method as AcceptanceReadinessMethod,input);
    if(Object.hasOwn(releaseSessionRequests,method))return releaseSessions.execute(method as ReleaseSessionMethod,input);
    if(Object.hasOwn(releaseAccessRequests,method))return releaseAccess.execute(method as ReleaseAccessMethod,input);
    if(Object.hasOwn(previewSessionRequests,method))return previewSessions.execute(method as PreviewSessionMethod,input);
    if(Object.hasOwn(acceptanceRequests,method))return acceptances.execute(method as AcceptanceMethod,input);
    if(Object.hasOwn(previewAccessRequests,method))return previewAccess.execute(method as PreviewAccessMethod,input);
    if(Object.hasOwn(previewRequests,method))return previews.execute(method as PreviewMethod,input);
    if(Object.hasOwn(candidateReviewRequests,method))return candidateReviews.execute(method as CandidateReviewMethod,input);
    if(Object.hasOwn(releaseFreezeRequests,method))return releaseFreezes.execute(method as ReleaseFreezeMethod,input);
    if(Object.hasOwn(releaseDeliveryRequests,method))return releaseDeliveries.execute(method as ReleaseDeliveryMethod,input);
    if(Object.hasOwn(verifiedRepairRequests,method))return verifiedRepairs.execute(method as VerifiedRepairMethod,input);
    if(Object.hasOwn(workVerificationRequests,method))return workVerifications.execute(method as WorkVerificationMethod,input);
    if(Object.hasOwn(verifiedFindingRequests,method))return verifiedFindings.execute(method as VerifiedFindingMethod,input);
    if(Object.hasOwn(qualityRequests,method))return quality.execute(method as QualityMethod,input);
    if(Object.hasOwn(workspaceMaintenanceRequests,method))return workspaceMaintenance.execute(method as WorkspaceMaintenanceMethod,input);
    if(Object.hasOwn(workspaceReclamationRequests,method))return workspaceReclamations.execute(method as WorkspaceReclamationMethod,input);
    if(Object.hasOwn(workspacePreservationRequests,method))return workspacePreservations.execute(method as WorkspacePreservationMethod,input);
    if(Object.hasOwn(candidateMaterialRequests,method))return candidateMaterials.execute(method as CandidateMaterialMethod,input);
    if(Object.hasOwn(candidateIntegrationRequests,method))return candidateIntegrations.execute(method as CandidateIntegrationMethod,input);
    if(Object.hasOwn(sourceArchiveRequests,method))return sourceArchives.execute(method as SourceArchiveMethod,input);
    if(Object.hasOwn(workspaceRequests,method))return workspaces.execute(method as WorkspaceMethod,input);
    if(Object.hasOwn(pipelineRequests,method))return pipelines.execute(method as PipelineMethod,input);
    if(Object.hasOwn(repoFileRequests,method))return repositoryFiles.execute(method as RepoFileMethod,input);
    if(Object.hasOwn(repoRequests,method))return repository.execute(method as RepoMethod,input);
    if(Object.hasOwn(toolRequests,method))return tools.execute(method as ToolMethod,input);
    if(Object.hasOwn(preparationRequests,method))return preparations.execute(method as PreparationMethod,input);
    if (Object.hasOwn(inputRequests,method))return inputs.execute(method as InputMethod,input);
    if (Object.hasOwn(runtimeRequests, method)) return runtime.execute(method as RuntimeMethod, input);
    if (Object.hasOwn(registryRequests, method)) return registry.execute(method as RegistryMethod, input);
    if (Object.hasOwn(sessionRequests, method)) return sessions.execute(method as SessionMethod, input);
    if (method === 'inspect' || !Object.hasOwn(handlers, method)) throw new StorageError('METHOD_NOT_ALLOWED', 422, 'Unsupported storage command');
    const parsed = parseContract(requests[method], input);
    return (handlers[method as keyof typeof handlers] as (input: unknown) => unknown)(parsed);
  } };
}
