import { z } from 'zod';
import {collaborationRequests} from './collaboration-protocol.js';
import type {CollaborationResults} from './collaboration-protocol.js';
import {workbenchSpaceRequests} from './workbench-spaces-protocol.js';
import type {WorkbenchSpaceResults} from './workbench-spaces-protocol.js';
import {conversationRequests} from './conversation-protocol.js';
import type {ConversationResults} from './conversation-protocol.js';
import {releaseExportRequests} from './release-export-protocol.js';
import type {ReleaseExportResults} from './release-export-protocol.js';
import type { planReviewView } from '@devmesh/contracts';
import { ids, revision, epoch, sha256, gitCommit, projectName, opaqueKey, modelId, inputManifest, planDraft, productOutput, attemptState, role, artifactRef, workflowOwner, workDelegation } from '@devmesh/contracts';
import { sessionRequests } from './session-protocol.js';
import type { SessionResults } from './session-protocol.js';
import { registryRequests } from './registry-protocol.js';
import type { RegistryResults } from './registry-protocol.js';
import type { EndpointConfig } from './registry-protocol.js';
import { runtimeRequests } from './runtime-protocol.js';
import type { RuntimeResults } from './runtime-protocol.js';
import { inputRequests } from './input-protocol.js';
import type { InputResults } from './input-protocol.js';
import { preparationRequests } from './preparation-protocol.js';
import type { PreparationResults } from './preparation-protocol.js';
import {toolRequests} from './tool-protocol.js';
import type {ToolResults} from './tool-protocol.js';
import {pipelineRequests} from './pipeline-protocol.js';
import type {PipelineResults} from './pipeline-protocol.js';
import {repoRequests} from './repo-protocol.js';
import type {RepoResults} from './repo-protocol.js';
import {workspaceRequests} from './workspace-protocol.js';
import type {WorkspaceResults} from './workspace-protocol.js';
import {repoFileRequests} from './repo-file-protocol.js';
import type {RepoFileResults} from './repo-file-protocol.js';
import {sourceArchiveRequests} from './source-archive-protocol.js';
import type {SourceArchiveResults} from './source-archive-protocol.js';
import {candidateRequests} from './candidate-protocol.js';
import type {CandidateResults} from './candidate-protocol.js';
import {candidateIntegrationRequests} from './candidate-integration-protocol.js';
import type {CandidateIntegrationResults} from './candidate-integration-protocol.js';
import {candidateMaterialRequests} from './candidate-material-protocol.js';
import type {CandidateMaterialResults} from './candidate-material-protocol.js';
import {workspacePreservationRequests} from './workspace-preservation-protocol.js';
import type {WorkspacePreservationResults} from './workspace-preservation-protocol.js';
import {workspaceMaintenanceRequests} from './workspace-maintenance-protocol.js';
import type {WorkspaceMaintenanceResults} from './workspace-maintenance-protocol.js';
import {workspaceReclamationRequests} from './workspace-reclamation-protocol.js';
import type {WorkspaceReclamationResults} from './workspace-reclamation-protocol.js';
import {qualityRequests} from './quality-protocol.js';
import type {QualityResults} from './quality-protocol.js';
import {workVerificationRequests} from './work-verification-protocol.js';
import type {WorkVerificationResults} from './work-verification-protocol.js';
import {verifiedFindingRequests} from './verified-finding-protocol.js';
import type {VerifiedFindingResults} from './verified-finding-protocol.js';
import {releaseFreezeRequests} from './release-freeze-protocol.js';
import type {ReleaseFreezeResults} from './release-freeze-protocol.js';
import {candidateReviewRequests} from './candidate-review-protocol.js';
import type {CandidateReviewResults} from './candidate-review-protocol.js';
import {previewRequests} from './preview-protocol.js';
import type {PreviewResults} from './preview-protocol.js';
import {previewAccessRequests} from './preview-access-protocol.js';
import type {PreviewAccessResults} from './preview-access-protocol.js';
import {previewSessionRequests} from './preview-session-protocol.js';
import type {PreviewSessionResults} from './preview-session-protocol.js';
import {releaseDeliveryRequests} from './release-delivery-protocol.js';
import type {ReleaseDeliveryResults} from './release-delivery-protocol.js';
import {acceptanceRequests} from './acceptance-protocol.js';
import type {AcceptanceResults} from './acceptance-protocol.js';
import {acceptanceReadinessRequests} from './acceptance-readiness-protocol.js';
import type {AcceptanceReadinessResults} from './acceptance-readiness-protocol.js';
import {acceptanceCommitRequests} from './acceptance-commit-protocol.js';
import type {AcceptanceCommitResults} from './acceptance-commit-protocol.js';
import {acceptanceAbortRequests} from './acceptance-abort-protocol.js';
import type {AcceptanceAbortResults} from './acceptance-abort-protocol.js';
import {acceptanceAbortRecoveryRequests} from './acceptance-abort-recovery-protocol.js';
import type {AcceptanceAbortRecoveryResults} from './acceptance-abort-recovery-protocol.js';
import {releasePublicationRequests} from './release-publication-protocol.js';
import type {ReleasePublicationResults} from './release-publication-protocol.js';
import {releaseAccessRequests} from './release-access-protocol.js';
import type {ReleaseAccessResults} from './release-access-protocol.js';
import {releaseSessionRequests} from './release-session-protocol.js';
import type {ReleaseSessionResults} from './release-session-protocol.js';
import {verifiedRepairRequests,verifiedRepairPublish} from './verified-repair-protocol.js';
import type {VerifiedRepairResults} from './verified-repair-protocol.js';

const meta = z.strictObject({ principalId: opaqueKey, scopeId: opaqueKey, idempotencyKey: z.uuid() });
const conditional = { meta, runId: ids.run, ifMatch: z.string().optional() };
const limit = z.number().int().min(1).max(200).default(50);
const roleSnapshot = z.strictObject({ role, revision: opaqueKey, provider: opaqueKey, model: modelId, promptArtifactId: ids.artifact, outputSchemaId: opaqueKey, allowedTools: z.array(opaqueKey), maxSteps: revision, contextLimitTokens: revision, outputReserveTokens: revision, requestTimeoutMs: revision, maxReadOnlyRetries: epoch });
const endpointTarget=z.strictObject({endpointId:opaqueKey,revision,cardHash:sha256,registryGenerationId:opaqueKey});
const resources=z.array(z.strictObject({kind:z.enum(['snapshot','workspace','projectRepository','dataset']),resourceId:opaqueKey,access:z.enum(['read','write'])})).min(1).max(64);
const admissionWork=z.strictObject({workId:ids.work,workRevision:revision,workEpoch:epoch,inputManifest,roleSnapshot,endpoint:endpointTarget,resources,selectionBasis:z.strictObject({profileHash:sha256,registryProjectionRevision:revision,executionProfileRef:opaqueKey,reasonCodes:z.array(opaqueKey).min(1).max(32)}).optional()});
const verificationOutputs=z.array(z.strictObject({slot:opaqueKey,ref:artifactRef})).max(64);
export const requests = {
  ...collaborationRequests,
  ...conversationRequests,...workbenchSpaceRequests,
  ...releaseExportRequests,
  ...releaseAccessRequests,
  ...releaseSessionRequests,
  ...releasePublicationRequests,
  ...acceptanceAbortRecoveryRequests,
  ...acceptanceAbortRequests,
  ...acceptanceCommitRequests,
  ...acceptanceReadinessRequests,
  ...acceptanceRequests,
  ...previewSessionRequests,
  ...previewAccessRequests,
  ...previewRequests,
  ...candidateReviewRequests,
  ...releaseFreezeRequests,
  ...releaseDeliveryRequests,
  ...verifiedRepairRequests,
  publishVerifiedRepair:verifiedRepairPublish,
  ...verifiedFindingRequests,
  ...workVerificationRequests,
  ...qualityRequests,
  ...workspaceMaintenanceRequests,
  ...workspaceReclamationRequests,
  ...workspacePreservationRequests,
  ...candidateMaterialRequests,
  ...candidateIntegrationRequests,
  ...candidateRequests,
  ...sourceArchiveRequests,
  ...repoFileRequests,
  ...workspaceRequests,
  ...repoRequests,
  ...pipelineRequests,
  ...toolRequests,
  ...preparationRequests,
  ...inputRequests,
  ...runtimeRequests,
  ...registryRequests,
  ...sessionRequests,
  registerContent: z.strictObject({ contentHash: sha256, byteSize: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), mimeType: z.string().min(1).max(128) }),
  createProjectWithRun: z.strictObject({ meta, projectId: ids.project.optional(), name: projectName, baseCommit: gitCommit, contentHash: sha256, kind: z.enum(['NEW', 'ITERATION', 'FIX']).default('NEW'), clientMessageId: z.uuid() }),
  publishPlan: z.strictObject({ ...conditional, requirementRevision: revision, planRevision: revision, requirements: productOutput, plan: planDraft, planContentHash: sha256 }),
  confirmPlan: z.strictObject({ ...conditional, planRevision: revision, requirementRevision: revision, reviewHash: sha256,carryForwardHash:sha256.optional(),executionProfileHash:sha256.optional() }),
  getPlanReview: z.strictObject({ principalId: opaqueKey, runId: ids.run, planRevision: revision.optional() }),
  confirmReviewedPlan: z.strictObject({ ...conditional, planRevision: revision, requirementRevision: revision, reviewHash: sha256,carryForwardHash:sha256.optional(),executionProfileHash:sha256.optional() }),
  admitWorks: z.strictObject({ ...conditional, runEpoch: epoch, planRevision: revision, works: z.array(admissionWork).min(1).max(2) }),
  nextScheduledWork:z.strictObject({limit:z.number().int().min(1).max(100).default(24)}),
  deferScheduledWork:z.strictObject({runId:ids.run,resourceRevision:revision}),
  admitScheduledWork:z.strictObject({...conditional,runEpoch:epoch,planRevision:revision,work:admissionWork.omit({inputManifest:true}),
    callerId:opaqueKey,runnerId:opaqueKey,reservationKey:opaqueKey,runnerCapacity:z.number().int().min(1).max(4),
    runnerLimits:z.strictObject({cpu:z.number().positive().max(64),memoryMiB:revision,timeoutMs:revision}),
    maximumAttempts:z.number().int().min(1).max(200),maximumReservedMs:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    templateVersion:opaqueKey,checkConfigHash:sha256}),
  recordVerifiedWork:z.strictObject({meta,runId:ids.run,attemptId:ids.attempt,outcome:z.enum(['success','completed-with-findings']),
    evidence:artifactRef,outputs:verificationOutputs,codeCommit:gitCommit.nullable(),verificationOperationId:ids.operation.optional()}),
  listScheduledDispatches:z.strictObject({limit:z.number().int().min(1).max(50).default(8)}),
  markScheduledDispatchSent:z.strictObject({attemptId:ids.attempt,callerId:opaqueKey}),
  reconcileScheduledDispatch:z.strictObject({attemptId:ids.attempt,callerId:opaqueKey}),
  transitionAttempt: z.strictObject({ meta, runId: ids.run, attemptId: ids.attempt, expectedState: attemptState, state: attemptState, evidenceRef: artifactRef.optional() }),
  setControlIntent: z.strictObject({ ...conditional, action: z.enum(['pause', 'cancel']) }),
  pauseRun: z.strictObject({ ...conditional, controlRevision: revision, reason: z.string().min(1).max(2000).optional() }),
  cancelRun: z.strictObject({ ...conditional, controlRevision: revision, impactReviewHash: sha256 }),
  resumeRun: z.strictObject({ ...conditional, controlRevision: revision, recoveryReviewHash: sha256 }),
  listControlTargets: z.strictObject({ runId: ids.run }),
  getControlStatus: z.strictObject({ runId: ids.run }),
  listControlRuns: z.strictObject({ limit: z.number().int().min(1).max(50).default(10) }),
  getRecoveryState: z.strictObject({}),
  proposeChange: z.strictObject({ ...conditional, sourceMessageId: opaqueKey, proposedText: z.string().min(1).max(40000) }),
  decideChange: z.strictObject({ meta, changeId: ids.change, action: z.enum(['confirm', 'reject']), basisHash: sha256, ifMatch: z.string().optional() }),
  getChange: z.strictObject({ changeId: ids.change }),
  listChanges: z.strictObject({ runId: ids.run, limit: z.number().int().min(1).max(100).default(50) }),
  redoRun: z.strictObject({ ...conditional, redoReviewHash: sha256 }),
  proposeConfigAdjustment: z.strictObject({ ...conditional, config: z.record(z.string(), z.json()) }),
  confirmConfigAdjustment: z.strictObject({ meta, adjustmentId: opaqueKey }),
  getConfigAdjustment: z.strictObject({ adjustmentId: opaqueKey }),
  listConfigAdjustments: z.strictObject({ runId: ids.run, limit: z.number().int().min(1).max(100).default(50) }),
  getConfigGeneration: z.strictObject({}),
  createInvocation: z.strictObject({ meta, projectId: ids.project, endpointId: opaqueKey, endpointRevision: revision, registryGenerationId: opaqueKey, inputManifestHash: sha256, definitionSnapshotHash: sha256 }),
  getInvocation: z.strictObject({ invocationId: opaqueKey }),
  listInvocations: z.strictObject({ projectId: ids.project, limit: z.number().int().min(1).max(100).default(50) }),
  transitionInvocation: z.strictObject({ meta, invocationId: opaqueKey, expectedState: z.enum(['ACCEPTED','WORKING','INPUT_REQUIRED','COMPLETED','FAILED','CANCELED']), state: z.enum(['WORKING','INPUT_REQUIRED','COMPLETED','FAILED','CANCELED']) }),
  pinContent: z.strictObject({ meta, contentHash: sha256, reason: z.string().min(1).max(500) }),
  releaseContentPin: z.strictObject({ meta, pinId: opaqueKey }),
  listContentPins: z.strictObject({ contentHash: sha256.optional(), activeOnly: z.boolean().default(true), limit: z.number().int().min(1).max(200).default(100) }),
  getContentPin: z.strictObject({ pinId: opaqueKey }),
  getStorageDiagnostics: z.strictObject({}),
  enqueuePublicTask: z.strictObject({ meta, projectId: ids.project, kind: z.string().min(1).max(100), payload: z.record(z.string(), z.json()), quota: z.number().int().min(1).max(10000).optional() }),
  claimPublicTask: z.strictObject({ meta, projectId: ids.project.optional(), workerId: opaqueKey, leaseMs: z.number().int().min(1000).max(300000).default(30000) }),
  completePublicTask: z.strictObject({ meta, taskKey: opaqueKey, workerId: opaqueKey, outcome: z.enum(['COMPLETED','FAILED']) }),
  getPublicTask: z.strictObject({ taskKey: opaqueKey }),
  listPublicTasks: z.strictObject({ projectId: ids.project.optional(), principalId: opaqueKey.optional(), state: z.enum(['QUEUED','LEASED','COMPLETED','FAILED']).optional(), limit: z.number().int().min(1).max(200).default(50) }),
  requestContentArchive: z.strictObject({ meta, projectId: ids.project, contentHash: sha256 }),
  ackContentArchive: z.strictObject({ meta, archiveId: opaqueKey }),
  getContentArchive: z.strictObject({ archiveId: opaqueKey }),
  listContentArchives: z.strictObject({ projectId: ids.project.optional(), contentHash: sha256.optional(), state: z.enum(['REQUESTED','ACKED','CANCELED']).optional(), limit: z.number().int().min(1).max(200).default(50) }),
  getProjectStats: z.strictObject({ projectId: ids.project }),
  getProjectConfigExport: z.strictObject({ projectId: ids.project }),
  createBackup: z.strictObject({ destinationDirectory: z.string().min(1), label: z.string().min(1).max(100).optional() }),
  exportProjectHistory: z.strictObject({ projectId: ids.project, cutoffAt: z.string().datetime().optional() }),
  createExposureDraft: z.strictObject({ meta, projectId: ids.project, agentKey: opaqueKey, card: z.strictObject({ name: z.string().min(1).max(200), description: z.string().min(1).max(2000), version: z.string().min(1).max(50), skills: z.array(opaqueKey).min(1).max(64) }) }),
  validateExposure: z.strictObject({ meta, exposureId: opaqueKey }),
  publishExposure: z.strictObject({ meta, exposureId: opaqueKey }),
  drainExposure: z.strictObject({ meta, exposureId: opaqueKey }),
  retireExposure: z.strictObject({ meta, exposureId: opaqueKey }),
  getExposure: z.strictObject({ exposureId: opaqueKey }),
  listExposures: z.strictObject({ projectId: ids.project.optional(), state: z.enum(['DRAFT','VALIDATED','PUBLISHED','DRAINING','RETIRED']).optional(), limit: z.number().int().min(1).max(200).default(50) }),
  getExposureCatalog: z.strictObject({ projectId: ids.project.optional() }),
  recordControlTarget: z.strictObject({ meta, runId: ids.run, targetKind: z.enum(['ATTEMPT','PREPARATION','PREVIEW','JOB','WORKSPACE']), targetId: opaqueKey, state: z.enum(['PENDING','STOPPING','SAVED','RELEASED','UNKNOWN','FAILED']), failureCode: z.string().min(1).max(200).optional(), evidence: z.record(z.string(), z.json()).optional() }),
  finishControl: z.strictObject({ ...conditional, controlRevision: revision, outcome: z.literal('PAUSED') }),
  finishRun: z.strictObject({ ...conditional, outcome: z.enum(['FAILED', 'CANCELLED']), reason: z.string().min(1).max(2000) }),
  lookupOperation: z.strictObject({ principalId: opaqueKey, scopeId: opaqueKey, idempotencyKey: z.uuid() }),
  getOperation: z.strictObject({ operationId: ids.operation }),
  getRun: z.strictObject({ runId: ids.run }),
  getAttempt: z.strictObject({ attemptId: ids.attempt }),
  listEvents: z.strictObject({ runId: ids.run, afterSeq: epoch.default(0), limit }),
  claimOutbox: z.strictObject({ workerId: opaqueKey, limit, leaseMs: z.number().int().min(100).max(30000).default(5000) }),
  settleOutbox: z.strictObject({ outboxId: opaqueKey, workerId: opaqueKey, deliveryAttempt: revision, outcome: z.enum(['ACKED','RECONCILE']) }),
  inspect: z.strictObject({}),
};
export type Method = keyof typeof requests;
export type Request<M extends Method> = z.input<(typeof requests)[M]>;
export type OperationResult = { operationId: string; status: string; result: Record<string, unknown> | null };
export type RunView = { runId: string; projectId: string; taskId: string; resourceRevision: number; runEpoch: number; controlRevision: number; phase: string; controlGate: string; terminalOutcome: string | null; currentPlanRevision: number | null; currentRequirementRevision: number | null; eventSeq: number };
export type ControlTargetView = { runId: string; targetKind: string; targetId: string; state: string; attempts: number; failureCode: string | null; evidence: Record<string, unknown> | null; lastCheckedAt: string; createdAt: string; updatedAt: string };
export type ControlStatusView = { runId: string; controlGate: string; controlRevision: number; runEpoch: number; unresolved: ControlTargetView[]; lastCheckedAt: string | null; verificationOverdue: boolean; recoveryReviewHash: string | null };
export type RecoveryStateView = { controlRuns: ControlStatusView[]; activeAttempts: number; unknownAttempts: number; pendingOutbox: number; leasedOutbox: number; reconcileOutbox: number; openPreparations: number };
export type ChangeView = { changeId: string; projectId: string; runId: string; sourceMessageId: string; proposedText: string; state: string; basisHash: string; decisionOperationId: string | null; createdAt: string; updatedAt: string; revision?: number };
export type ConfigAdjustmentView = { adjustmentId: string; projectId: string; runId: string; baseGeneration: number; state: string; config: Record<string, unknown>; appliedGeneration: number | null; createdAt: string; updatedAt: string; revision?: number };
export type InvocationView = { invocationId: string; projectId: string; principalId: string; endpointId: string; endpointRevision: number; registryGenerationId: string; state: string; inputManifestHash: string; definitionSnapshotHash: string; createdAt: string; updatedAt: string };
export type ContentPinView = { pinId: string; contentHash: string; reason: string; createdAt: string; releasedAt: string | null };
export type PublicTaskView = { taskKey: string; projectId: string; principalId: string; kind: string; state: string; payload: Record<string, unknown>; leaseOwner: string | null; leaseUntil: string | null; attempts: number; createdAt: string; updatedAt: string };
export type ContentArchiveView = { archiveId: string; contentHash: string; projectId: string; state: string; requestedBy: string; requestedAt: string; ackedBy: string | null; ackedAt: string | null };
export type ProjectStatsView = { projectId: string; members: number; runs: { total: number; active: number; terminal: number }; messages: number; artifacts: number; releases: number };
export type ProjectConfigExportView = { projectId: string; name: string; members: { principalId: string; role: string }[]; registry: { generationId: string | null; manifestRevision: string | null; bindings: { role: string; endpointId: string; revision: number }[] } };
export type BackupView = { path: string; sha256: string; byteSize: number; createdAt: string };
export type HistoryExportView = { projectId: string; cutoffAt: string; complete: boolean; missing: string[]; runs: { runId: string; phase: string; outcome: string | null; createdAt: string; endedAt: string | null }[]; counts: { messages: number; artifacts: number; releases: number } };
export type ExposureView = { exposureId: string; projectId: string; agentKey: string; revision: number; state: string; card: { name: string; description: string; version: string; skills: string[] }; cardHash: string; createdAt: string; updatedAt: string; publishedAt: string | null };
export type AttemptView = { attemptId: string; runId: string; workId: string; role: string; state: string; attemptNo: number; dispatchOperationId: string; endedAt: string | null };
export type OutboxView = { outboxId: string; operationId: string; destination: string; payload: Record<string, unknown>; status: string; deliveryAttempt: number; leaseOwner: string | null; leaseUntil: string | null };
export interface Results extends CollaborationResults, WorkbenchSpaceResults, ConversationResults, ReleaseExportResults, SessionResults, RegistryResults, RuntimeResults, InputResults, PreparationResults, ToolResults, PipelineResults, RepoResults, WorkspaceResults, RepoFileResults, SourceArchiveResults, CandidateIntegrationResults, CandidateMaterialResults, WorkspacePreservationResults, WorkspaceMaintenanceResults, WorkspaceReclamationResults, CandidateResults, QualityResults, WorkVerificationResults, VerifiedFindingResults, VerifiedRepairResults, ReleaseDeliveryResults, ReleaseFreezeResults, CandidateReviewResults, PreviewResults, PreviewAccessResults, PreviewSessionResults, AcceptanceResults, AcceptanceReadinessResults, AcceptanceCommitResults, AcceptanceAbortResults, AcceptanceAbortRecoveryResults, ReleasePublicationResults, ReleaseAccessResults, ReleaseSessionResults {
  registerContent: { contentHash: string; storageKey: string };
  createProjectWithRun: OperationResult;
  publishPlan: OperationResult;
  publishVerifiedRepair:OperationResult;
  confirmPlan: OperationResult;
  confirmReviewedPlan: OperationResult;
  getPlanReview: z.output<typeof planReviewView>;
  admitWorks: OperationResult;
  nextScheduledWork: ScheduledCandidate[];
  deferScheduledWork: {deferred:boolean};
  admitScheduledWork: OperationResult;
  recordVerifiedWork: OperationResult;
  listScheduledDispatches: ScheduledDispatch[];
  markScheduledDispatchSent: {send:boolean;state:string};
  reconcileScheduledDispatch:{state:string;taskId:string|null};
  transitionAttempt: OperationResult;
  setControlIntent: OperationResult;
  pauseRun: OperationResult;
  cancelRun: OperationResult;
  resumeRun: OperationResult;
  recordControlTarget: ControlTargetView;
  finishControl: OperationResult;
  listControlTargets: ControlTargetView[];
  getControlStatus: ControlStatusView;
  listControlRuns: ControlStatusView[];
  getRecoveryState: RecoveryStateView;
  proposeChange: OperationResult;
  decideChange: OperationResult;
  getChange: ChangeView;
  listChanges: ChangeView[];
  redoRun: OperationResult;
  proposeConfigAdjustment: OperationResult;
  confirmConfigAdjustment: OperationResult;
  getConfigAdjustment: ConfigAdjustmentView;
  listConfigAdjustments: ConfigAdjustmentView[];
  getConfigGeneration: { generation: number };
  createInvocation: OperationResult;
  getInvocation: InvocationView;
  listInvocations: InvocationView[];
  transitionInvocation: OperationResult;
  pinContent: OperationResult;
  releaseContentPin: OperationResult;
  listContentPins: ContentPinView[];
  getContentPin: ContentPinView;
  getStorageDiagnostics: { contentObjects: number; activePins: number; releasedPins: number };
  enqueuePublicTask: OperationResult;
  claimPublicTask: PublicTaskView | null;
  completePublicTask: OperationResult;
  getPublicTask: PublicTaskView;
  listPublicTasks: PublicTaskView[];
  requestContentArchive: OperationResult;
  ackContentArchive: OperationResult;
  getContentArchive: ContentArchiveView;
  listContentArchives: ContentArchiveView[];
  getProjectStats: ProjectStatsView;
  getProjectConfigExport: ProjectConfigExportView;
  createBackup: BackupView;
  exportProjectHistory: HistoryExportView;
  createExposureDraft: OperationResult;
  validateExposure: OperationResult;
  publishExposure: OperationResult;
  drainExposure: OperationResult;
  retireExposure: OperationResult;
  getExposure: ExposureView;
  listExposures: ExposureView[];
  getExposureCatalog: ExposureView[];
  finishRun: OperationResult;
  lookupOperation: OperationResult | null;
  getOperation: OperationResult;
  getRun: RunView;
  getAttempt: AttemptView;
  listEvents: { events: Record<string, unknown>[]; nextCursor: number };
  claimOutbox: OutboxView[];
  settleOutbox: OutboxView;
  inspect: { version: number; storeId: string; layoutVersion: number; sqliteVersion: string; workerThreadId: number; pragmas: Record<string, unknown>; counts: Record<string, number>; backupPath: string | null; foreignKeyErrors: unknown[] };
}
export type Meta = z.output<typeof meta>;
export type Parsed<M extends Method> = z.output<(typeof requests)[M]>;
export interface ScheduledCandidate {
  projectId:string;runId:string;principalId:string;runEpoch:number;resourceRevision:number;planRevision:number;workEpoch:number;
  work: z.output<typeof planDraft>['works'][number];
}
export interface ScheduledDispatch {
  attemptId:string;callerId:string;endpoint:EndpointConfig;state:'PENDING'|'SENT'|'RECONCILE';
  delegation:z.output<typeof workDelegation>;
}
export type WorkflowOwner = z.infer<typeof workflowOwner>;
