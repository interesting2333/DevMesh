import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {z} from '../packages/contracts/node_modules/zod/index.js';
import {loadConfig} from '../packages/platform-core/dist/config.mjs';
import {createModelSettingsStore} from '../packages/input-api/dist/index.mjs';
import {createRoleCard,cardHash} from '../packages/a2a-adapter/dist/index.mjs';
import {ControlledGit,LocalManagedWorkspaces,LocalSourceArchives,LocalCandidateIntegrations,LocalRunnerWorkspaceFencer,createLocalRepoAcquire,createLocalManagedRunnerAuthority,createLocalManagedBindingResolver,createLocalManagedRuntimeLifecycle} from '../packages/code-workspaces/dist/index.mjs';
import {RunnerManager,RunnerPolicy,RunnerMaterials,RunnerClient,DockerBackend,MountedWorkspaceQuota,openRunnerStorage,serveRunner,imageDigest as pinnedImage} from '../packages/runner/dist/index.mjs';
import {QualityCollector,WorkVerifier,qualityPolicyHash,VerificationError} from '../packages/result-verifier/dist/index.mjs';
import {StorageError} from '../packages/storage-sqlite/dist/index.mjs';
import {roleOutput,qualityPolicy,pipelineDefinition} from '../packages/contracts/dist/index.js';

const hash=value=>createHash('sha256').update(value).digest('hex');
const original=(kind,id)=>'op_'+hash(kind+'\0'+id).slice(0,48);
/** Local deployment recipe. All paths, check commands and source instrumentation
 * are provided by a trusted deployment file, never by chat or model tool args. */
export async function createCollaborationConfig(file=process.env.DEVMESH_A2A_DEPLOYMENT){
 if(!file)throw Error('Set DEVMESH_A2A_DEPLOYMENT to a trusted local deployment JSON file');
 const deployment=z.strictObject({configPath:z.string(),settingsRoot:z.string(),runnerId:z.string().default('runner.a2a.local'),runnerRoot:z.string(),backupRoot:z.string(),quotaRoot:z.string(),maximumWorkspaceBytes:z.number().int().positive(),dockerPath:z.string(),socketPath:z.string(),imageDigest:pinnedImage,harnessModule:z.string(),principalId:z.string().default('user_1'),contextTokens:z.number().int().min(8192).max(1048576).default(65536)}).parse(JSON.parse(await readFile(file,'utf8')));
 const loaded=loadConfig(process.env,deployment.configPath),saved=await createModelSettingsStore(deployment.settingsRoot).readForRuntime();
 if(!loaded.storage||!loaded.inputApi||!saved)throw Error('A2A_COLLABORATION_NOT_READY: initialized storage, template and saved model are required');
 const harness=await import(pathToFileURL(resolve(deployment.harnessModule)).href);
 if(typeof harness.createPolicy!=='function'||typeof harness.createSourceProvider!=='function'||typeof harness.pipeline!=='function')throw Error('A2A_COLLABORATION_NOT_READY: trusted check and instrumentation harness');
 // Validate deployment metadata before advertising execution. This static
 // sample validates shape only; it cannot publish a business check or result.
 qualityPolicy.parse(harness.createPolicy({imageDigest:deployment.imageDigest,requirements:[{id:'requirement_deployment_probe'}]}));
 pipelineDefinition.parse(harness.pipeline(deployment.imageDigest));
 const runnerId=deployment.runnerId,callerId='orchestrator',controllerId='controller.a2a.local',principalId=deployment.principalId;
 const deploymentVersion=hash(JSON.stringify({providerId:saved.settings.providerId,protocol:saved.settings.protocol,endpoint:saved.settings.endpoint,model:saved.settings.model,credentialRevision:saved.settings.revision??null,contextTokens:deployment.contextTokens,imageDigest:deployment.imageDigest,harnessHash:hash(await readFile(resolve(deployment.harnessModule))),recipeHash:hash(await readFile(new URL(import.meta.url)))})).slice(0,16);
 const secrets=new Map([['a2a.local',randomUUID()],['runner.local',randomUUID()],['mcp.repo',randomUUID()],['mcp.pipeline',randomUUID()]]),credential=async ref=>ref==='models.local'?saved.apiKey:secrets.get(ref);
 const origin='http://'+loaded.host+':'+loaded.port,roles=['product','architect','developer','tester'];
 const endpoints=[...roles.map(role=>({role,id:'local.'+role,skills:['devmesh.work.'+role,...(['product','architect'].includes(role)?['devmesh.prepare.'+role]:role==='tester'?['test.api']:[])]})),{role:'tester',id:'local.tester.browser',skills:['devmesh.work.tester','test.browser']}].map(item=>{
  const endpoint={endpointId:item.id,revision:1,role:item.role,agentKey:item.id,hosting:'local',implementationVersion:'1.0.0',address:origin+'/internal/services/'+item.id+'/a2a',cardUrl:origin+'/internal/services/'+item.id+'/agent-card.json',protocol:'1.0',sdkVersion:'1.3.0',supportedSkills:item.skills,streaming:true,credentialRef:'a2a.local',allowedCallers:[callerId],enabled:true};return {...endpoint,cardHash:cardHash(createRoleCard(endpoint))};
 });
 const manifest={schemaVersion:'devmesh.agent-manifest.v2',manifestRevision:'local-a2a.'+deploymentVersion,endpoints,defaultBindings:roles.map(role=>({role,endpointId:'local.'+role,revision:1})),capabilityProfiles:endpoints.map(endpoint=>({endpointId:endpoint.endpointId,revision:endpoint.revision,outputSchemaIds:[{product:'devmesh.requirements.v1',architect:'devmesh.architecture.v1',developer:'devmesh.development-result.v1',tester:'devmesh.test-result.v1'}[endpoint.role]],executionProfileRef:'local.profile.'+endpoint.agentKey+'.'+deploymentVersion,priority:10}))};
 const executionProfiles=new Map(manifest.capabilityProfiles.map(profile=>{const endpoint=endpoints.find(endpoint=>endpoint.endpointId===profile.endpointId);return [profile.executionProfileRef,{...profile,role:endpoint.role,allowedTools:endpoint.role==='developer'?['repo_workspaceRead','repo_snapshot','repo_writeFile','repo_deleteFile','repo_diff','repo_commit','repo_by-operation']:['pipeline_start','pipeline_get','pipeline_logs','pipeline_by-operation','quality_report']}];}));
 const provider={providerId:saved.settings.providerId,protocol:saved.settings.protocol,endpoint:saved.settings.endpoint,model:saved.settings.model,credentialRef:'models.local',responseMode:'sse',modelIdentity:'reported',connectTimeoutMs:120000,requestTimeoutMs:300000,capabilities:{revision:'local-declared.v1',contextTokens:deployment.contextTokens,maxOutputTokens:8192,toolCalls:true,structuredOutput:saved.settings.protocol==='anthropic-messages'?'text-json':'json-object',tokenCounting:'utf8-conservative-v1',reasoningMode:'disabled',verification:'DECLARED'}};
 const config={...loaded,a2a:{manifest,identities:[{principalId:callerId,credentialRef:'a2a.local'}]},runtime:{providers:[provider],tokenLimit:2000000,preparation:{callerId,productProviderId:provider.providerId,architectProviderId:provider.providerId,maxInputBytes:300000,maxOutputTokens:8192,bootstrapPaths:harness.bootstrapPaths??[]}}};
 const cleanup=[],abort=new AbortController();let state,verificationLoop,closing;
 const close=()=>closing??=(async()=>{abort.abort();await verificationLoop;const failures=[];for(const action of [...cleanup].reverse())try{await action();}catch(error){failures.push(error);}if(failures.length)throw new AggregateError(failures,'Local collaboration cleanup failed');})();
 const subject=host=>({principalId:host.principalId,operationId:original('quality',host.attemptId)});
 const runtimeTools=[];
 const options={identityResolver:()=>({principalId}),resolveCredential:credential,runtimeTools,
  async mcp(services){
   const {local,content}=services,storage=local.storage;
   const quota=new MountedWorkspaceQuota(deployment.quotaRoot),backend=new DockerBackend({enabled:true,runnerId,dockerPath:deployment.dockerPath,socketPath:deployment.socketPath,workspaceBytes:deployment.maximumWorkspaceBytes,quota});
   await backend.probe();
   const cli=promisify(execFile),docker=['--host','unix://'+deployment.socketPath],{stdout:images}=await cli(deployment.dockerPath,[...docker,'image','inspect','--format','{{json .RepoDigests}}',deployment.imageDigest],{timeout:30000,maxBuffer:128*1024});
   if(!JSON.parse(images).includes(deployment.imageDigest))throw Error('A2A_COLLABORATION_NOT_READY: pinned check image is unavailable');
   // Static deployment probe only: no project source, credentials or workspace
   // are mounted and this is never recorded as a business test or Runner Job.
   await cli(deployment.dockerPath,[...docker,'run','--rm','--runtime=runsc','--network=none','--user=10001:10001','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges:true','--pids-limit=64','--cpus=1','--memory=256m','--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=64m',deployment.imageDigest,'node','/opt/devmesh-harness/check.mjs','probe'],{timeout:60000,maxBuffer:128*1024});
   const layout=await openRunnerStorage({dataRoot:deployment.runnerRoot,controlDataRoot:local.dataRoot,backupRoot:deployment.backupRoot,runnerId,initialize:true});cleanup.push(()=>layout.close());
   await quota.probe(deployment.maximumWorkspaceBytes);
   const definition=harness.pipeline(deployment.imageDigest),commands=Object.fromEntries(definition.stages.map(stage=>[stage.kind,harness.command(stage.stageId)]));
   const manager=new RunnerManager(layout.store,new RunnerPolicy({runnerId,dataRoot:layout.dataRoot,imageDigests:[deployment.imageDigest],commands,maximumCpu:4,maximumMemoryMiB:4096,maximumTemporaryMiB:256,workspaces:{}}),backend,createLocalManagedRunnerAuthority({mode:'local-development',storage,runnerId,controllerId}),new RunnerMaterials(layout.dataRoot),{maximumJobs:2});
   await manager.start();cleanup.push(()=>manager.close());const server=await serveRunner(manager,{identities:[{controllerId,credentialRef:'runner.local'}],credentials:credential});cleanup.push(()=>server.close());
   const runner=new RunnerClient('http://127.0.0.1:'+server.address.port,'runner.local',credential),fencer=new LocalRunnerWorkspaceFencer({mode:'local-development',runner,controlDataRoot:local.dataRoot,runnerDataRoot:layout.dataRoot,backupRoot:deployment.backupRoot});
   const common={mode:'local-development',storage,controlDataRoot:local.dataRoot,runnerDataRoot:layout.dataRoot,backupRoot:deployment.backupRoot,fencer},source=await ControlledGit.open(config.inputApi.repositoryRoot,'checkout');
   const allocator=new LocalManagedWorkspaces({...common,runnerId,templates:new Map([[config.inputApi.commit,source]]),resolveSource:services.directories?.projectSource.bind(services.directories)}),archives=new LocalSourceArchives(common),integrations=new LocalCandidateIntegrations(common),collector=new QualityCollector(storage,content,runner,harness.createSourceProvider({storage,runnerDataRoot:layout.dataRoot})),verifier=new WorkVerifier(storage,content);
   state={...services,storage,runner,allocator,archives,integrations,collector,verifier,policies:new Map()};
   runtimeTools.push({name:'quality_report',description:'Collect the original completed pipeline, independently validate its real tests and coverage, and return bound artifact references. This never starts a job. Call after pipeline_start; report PENDING or failures accurately.',schema:z.strictObject({pipelineId:z.string().min(1)}),effectClass:'READ',stopOnFailure:true,async execute(_operationId,args,host,signal){
    try{
    const pipeline=await storage.request('getPipeline',{permit:host.permit,pipelineId:args.pipelineId});if(pipeline.attemptId!==host.attemptId)return {state:'FAILED',value:{code:'QUALITY_ORIGIN_CHANGED'}};const policy=state.policies.get(host.runId);if(!policy)return {state:'FAILED',value:{code:'QUALITY_POLICY_UNAVAILABLE'}};
    for(const [ordinal,producer] of policy.producers.entries())await collector.bind(subject(host),{producerId:producer.producerId,pipelineId:pipeline.pipelineId,ordinal});
    const deadline=Date.now()+60000;let collected;do{signal.throwIfAborted();collected=await collector.collect(subject(host));if(collected.state==='EVALUATED')break;const current=await storage.request('getPipeline',{permit:host.permit,pipelineId:args.pipelineId});if(['FAILED','CANCELLED'].includes(current.state))return {state:'FAILED',value:{code:'QUALITY_PIPELINE_FAILED',pipelineId:current.pipelineId,state:current.state,stages:current.stages,codes:collected.codes}};await delay(300,undefined,{signal});}while(Date.now()<deadline);
    return {state:'SUCCEEDED',value:collected.state==='EVALUATED'?{state:collected.state,evaluation:collected.verification.evaluation,references:await collector.references(subject(host))}:{state:'PENDING'}};
    }catch(error){if(error instanceof StorageError||error instanceof VerificationError)return {state:'FAILED',value:{code:error.code}};throw error;}
   },async query(_operationId,host,args){return this.execute(_operationId,args,host,AbortSignal.timeout(5000));}});
   verificationLoop=(async()=>{let failures=0;while(!abort.signal.aborted){try{for(const item of await storage.request('listPendingWorkVerifications',{limit:16})){try{await verifier.verify({...item,operationId:original('verify',item.attemptId),...(item.role==='tester'?{qualityOperationId:original('quality',item.attemptId)}:{})});}catch(error){state.lastVerificationError=error.code??'WORK_VERIFICATION_UNAVAILABLE';}}failures=0;}catch(error){state.lastVerificationError=error.code??'WORK_VERIFICATION_UNAVAILABLE';failures=Math.min(failures+1,5);}try{await delay(Math.min(10000,500*2**failures),undefined,{signal:abort.signal});}catch{break;}}})();
   return {identities:{repo:{serviceId:'mcp.repo',controllerId:'controller.repo',credentialRef:'mcp.repo'},pipeline:{serviceId:'mcp.pipeline',controllerId:'controller.pipeline',credentialRef:'mcp.pipeline'}},credentials:credential,repo:{snapshots:[],git:{bindings:[],resolveBinding:createLocalManagedBindingResolver({mode:'local-development',storage,runnerId,runnerDataRoot:layout.dataRoot}),scratchRoot:join(local.dataRoot,'cache','git-scratch'),acquire:createLocalRepoAcquire(fencer)}},pipeline:{runner,definitions:[definition]}};
  },
  async workspaceLifecycle(){
   const lifecycle=createLocalManagedRuntimeLifecycle({mode:'local-development',allocator:state.allocator,archives:state.archives});
   return {...lifecycle,close,async prepare(host,signal){const workspace=await lifecycle.prepare(host,signal);await harness.prepareWorkspace?.({host,workspace,runnerDataRoot:deployment.runnerRoot});if(host.roleSnapshot.role==='tester'){const policy=state.policies.get(host.runId);await state.collector.prepare({...subject(host),runId:host.runId,attemptId:host.attemptId,allocationOperationId:workspace.allocationOperationId,configHash:qualityPolicyHash(policy)});}return workspace;}};
  },
  scheduler:{callerId,supportsExpertPools:true,
   async prepareCodeBasis(candidate,signal){
    const current=await state.storage.request('getUnderstanding',{principalId:candidate.principalId,runId:candidate.runId});
    const policy=harness.createPolicy({imageDigest:deployment.imageDigest,requirements:current.understanding?.requirements??[],work:candidate.work});await state.storage.request('registerQualityPolicy',{principalId:candidate.principalId,projectId:candidate.projectId,policy});state.policies.set(candidate.runId,policy);
    await state.allocator.ensureRepository({principalId:candidate.principalId,projectId:candidate.projectId,operationId:original('repository',candidate.projectId),resourceId:'repository.'+candidate.projectId,templateCommit:config.inputApi.commit},signal);
    await state.integrations.prepareWorkInput({principalId:candidate.principalId,runId:candidate.runId,workId:candidate.work.workId},signal);
   },
   async planResources(candidate,_signal,selection){
    if(!['developer','tester'].includes(candidate.work.role))return null;
    const executionProfileRef=selection?.executionProfileRef??manifest.capabilityProfiles.find(profile=>profile.endpointId==='local.'+candidate.work.role)?.executionProfileRef,profile=executionProfiles.get(executionProfileRef);
    if(!profile||profile.role!==candidate.work.role||selection&&(profile.endpointId!==selection.endpoint.endpointId||profile.revision!==selection.endpoint.revision))return null;
    const reservationKey=randomUUID(),role=candidate.work.role,prompt=await state.content.putText({principalId:candidate.principalId,scopeId:candidate.runId,idempotencyKey:randomUUID()},{kind:'content'},harness.prompt({role,executionProfileRef:selection?.executionProfileRef})+'\nOutput schema: '+JSON.stringify(z.toJSONSchema(roleOutput.options.find(schema=>schema.shape.role.value===role),{io:'input'}))),artifact=await state.storage.request('registerRuntimePrompt',{principalId:candidate.principalId,runId:candidate.runId,role,contentHash:prompt.expectedHash});
    const policy=state.policies.get(candidate.runId);
    return {runnerId,runnerCapacity:2,runnerLimits:{cpu:4,memoryMiB:4096,timeoutMs:1800000},reservationKey,maximumAttempts:60,maximumReservedMs:18000000,templateVersion:policy.templateVersion,checkConfigHash:qualityPolicyHash(policy),roleSnapshot:{role,revision:executionProfileRef+'.v1',provider:provider.providerId,model:provider.model,promptArtifactId:artifact.artifactId,outputSchemaId:role==='developer'?'devmesh.development-result.v1':'devmesh.test-result.v1',allowedTools:profile.allowedTools,maxSteps:40,contextLimitTokens:provider.capabilities.contextTokens,outputReserveTokens:8192,requestTimeoutMs:provider.requestTimeoutMs,maxReadOnlyRetries:0},resources:[{kind:'workspace',resourceId:'workspace.'+hash(JSON.stringify([candidate.runId,candidate.work.workId,reservationKey])),access:'write'},{kind:'projectRepository',resourceId:'repository.'+candidate.projectId,access:'read'}]};
   }
  }
 };
 return {config,options,close};
}
