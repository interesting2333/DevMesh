export {CollaborationTelemetry} from './telemetry.js';
export {RecoveryCoordinator} from './recovery.js';
import {LocalWorkbenchDirectories,AssistantWorkspaces,DockerAssistantCommands} from '@devmesh/code-workspaces';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type {AssistantBackend} from '@devmesh/contracts';
import type { AddressInfo, Socket } from 'node:net';
import express from 'express';
import { Context } from '@deepseek-ai/cordis';
import type { ServerConfig } from './config.js';
import type { LocalStorage, LocalContentStore, SessionStore } from '@devmesh/blob-store';
import type { mountInternalAgents, CredentialResolver } from '@devmesh/a2a-adapter';
import type { PreparationConsumer, RuntimeConsumer, RuntimeTool,RuntimeWorkspaceLifecycle } from '@devmesh/agent-runtime';
import type { IdentityResolver, LocalPlaywrightAccess, mountInputApi,PreviewAccessGateway,WorkbenchEventLimits } from '@devmesh/input-api';
import {CollaborationTelemetry} from './telemetry.js';
import {RecoveryCoordinator} from './recovery.js';
import type { WorkflowScheduler, WorkflowSchedulerOptions } from './scheduler.js';
import type {McpSettings,WorkflowMcpOptions,WorkflowMcpServices} from '@devmesh/mcp-tools';
import {ReleaseExportScheduler} from './release-exports.js';
import {ReleaseAcceptor} from './release-acceptor.js';
import {AcceptancePreparationConsumer} from './acceptance-consumer.js';
import type {AcceptancePreparationConsumerOptions} from './acceptance-consumer.js';
import {AcceptanceAbortConsumer} from './abort-consumer.js';
import type {AcceptanceAbortConsumerOptions} from './abort-consumer.js';
import {ReleasePublicationConsumer} from './publication-consumer.js';
import type {ReleasePublicationConsumerOptions} from './publication-consumer.js';
import {PreviewDatasetConsumer} from './dataset-consumer.js';
import type {PreviewDatasetConsumerOptions} from './dataset-consumer.js';
import {PreviewLifecycleConsumer} from './preview-consumer.js';
import {LocalModelRuntime} from './model-settings.js';
import {canonical,StorageError} from '@devmesh/storage-sqlite';
import type {PreviewLifecycleConsumerOptions} from './preview-consumer.js';

export { loadConfig, ConfigError } from './config.js';
export type { ServerConfig } from './config.js';
export type { WorkflowSchedulerOptions } from './scheduler.js';
export {PreviewDatasetConsumer} from './dataset-consumer.js';
export type {PreviewDatasetConsumerOptions,PreviewDatasetBinding} from './dataset-consumer.js';
export {DatasetPreparer} from './dataset-preparer.js';
export {AcceptancePreparer} from './acceptance-preparer.js';
export {AcceptancePreparationConsumer} from './acceptance-consumer.js';
export type {AcceptancePreparationConsumerOptions,AcceptancePreparationBinding} from './acceptance-consumer.js';
export {ReleaseAcceptor} from './release-acceptor.js';
export {ReleasePublisher} from './release-publisher.js';
export {AcceptanceAbortConsumer} from './abort-consumer.js';
export type {AcceptanceAbortConsumerOptions,AcceptanceAbortBinding} from './abort-consumer.js';
export {ReleasePublicationConsumer} from './publication-consumer.js';
export type {ReleasePublicationConsumerOptions,ReleasePublicationBinding} from './publication-consumer.js';
export {RunControlCoordinator} from './run-control-coordinator.js';
export type {RunControlCoordinatorOptions,ControlStopBackend,ControlStopTarget,ControlStopObservation} from './run-control-coordinator.js';
export {RecoveryScan} from './recovery-scan.js';
export {ReleaseExportScheduler} from './release-exports.js';
export type {ReleaseExportSchedulerOptions} from './release-exports.js';
export {PreviewLifecycleManager} from './preview-lifecycle.js';
export type {PreviewRecoveryScope} from './preview-lifecycle.js';
export {PreviewLifecycleConsumer} from './preview-consumer.js';
export type {PreviewLifecycleConsumerOptions,PreviewLifecycleBinding} from './preview-consumer.js';

export interface FoundationServer {
  readonly address: Readonly<AddressInfo>;
  stop(): Promise<void>;
  services?: { local:LocalStorage; content:LocalContentStore; sessions:SessionStore;directories?:LocalWorkbenchDirectories;assistant?:AssistantBackend } | undefined;
  agents?:ReturnType<typeof mountInternalAgents>|undefined;
  consumer?:RuntimeConsumer|undefined;
  preparationConsumer?:PreparationConsumer|undefined;
  scheduler?:WorkflowScheduler|undefined;
  telemetry?:CollaborationTelemetry|undefined;
  inputApi?:ReturnType<typeof mountInputApi>|undefined;
  mcp?:WorkflowMcpServices|undefined;
  releaseExports?:ReleaseExportScheduler|undefined;
  acceptancePreparation?:AcceptancePreparationConsumer|undefined;
  releasePublication?:ReleasePublicationConsumer|undefined;
  acceptanceAbort?:AcceptanceAbortConsumer|undefined;
  previewLifecycle?:PreviewLifecycleConsumer|undefined;
  previewDatasets?:PreviewDatasetConsumer|undefined;
}

export async function startPlatform(config: Readonly<ServerConfig>,options:{conversationOrchestration?:'assistant'|'a2a';telemetry?:{endpoint:string;serviceName?:string};resolveCredential?:CredentialResolver;runtimeTools?:RuntimeTool[];workspaceLifecycle?:(services:NonNullable<FoundationServer['services']>)=>Promise<RuntimeWorkspaceLifecycle>|RuntimeWorkspaceLifecycle;identityResolver?:IdentityResolver;playwrightPreviewResultsDir?:string;localPlaywright?:LocalPlaywrightAccess;workbenchEvents?:WorkbenchEventLimits;previewGateway?:PreviewAccessGateway;previewPolicies?:Readonly<Record<string,string>>;previewDatasets?:(services:NonNullable<FoundationServer['services']>)=>Promise<PreviewDatasetConsumerOptions>|PreviewDatasetConsumerOptions;previewLifecycle?:(services:NonNullable<FoundationServer['services']>)=>Promise<PreviewLifecycleConsumerOptions>|PreviewLifecycleConsumerOptions;acceptancePolicies?:Readonly<Record<string,string>>;acceptancePreparation?:(services:NonNullable<FoundationServer['services']>)=>Promise<AcceptancePreparationConsumerOptions>|AcceptancePreparationConsumerOptions;acceptanceAbort?:(services:NonNullable<FoundationServer['services']>)=>Promise<AcceptanceAbortConsumerOptions>|AcceptanceAbortConsumerOptions;releasePublication?:(services:NonNullable<FoundationServer['services']>)=>Promise<ReleasePublicationConsumerOptions>|ReleasePublicationConsumerOptions;scheduler?:WorkflowSchedulerOptions;mcp?:(services:NonNullable<FoundationServer['services']>)=>Promise<WorkflowMcpOptions>|WorkflowMcpOptions}={}): Promise<FoundationServer> {
  const telemetry=options.telemetry?new CollaborationTelemetry(options.telemetry.endpoint,options.telemetry.serviceName):undefined;
  const previewPolicies=options.previewPolicies?Object.freeze({...options.previewPolicies}):undefined;
  const acceptancePolicies=options.acceptancePolicies?Object.freeze({...options.acceptancePolicies}):undefined;
  if(config.a2a&&!config.storage)throw new Error('A2A requires explicitly initialized durable storage');
  if(config.runtime&&(!config.storage||!config.a2a))throw new Error('Runtime requires durable storage and hosted A2A endpoints');
  if(config.inputApi&&!config.storage)throw new Error('Input API requires durable storage');
  if(options.workbenchEvents&&!config.inputApi)throw new Error('Workbench events require the configured Input API');
  if(config.releaseExports&&!config.storage)throw new Error('Release exports require durable storage');
  if(options.previewPolicies&&!config.inputApi)throw new Error('Preview management requires the explicitly configured Input API');
  if(options.previewGateway&&!config.inputApi)throw new Error('Preview entry requires the explicitly configured Input API');
  if(options.acceptancePolicies&&!config.inputApi)throw new Error('Acceptance entry requires the explicitly configured Input API');
  if(options.acceptancePreparation&&(!config.storage||!config.inputApi||!acceptancePolicies))throw new Error('Acceptance preparation requires durable storage, Input API and explicit acceptance policies');
  if(options.acceptanceAbort&&!config.storage)throw new Error('Acceptance abort requires durable storage');
  if(options.releasePublication&&!config.storage)throw new Error('Release publication requires durable storage');
  if(options.previewDatasets&&!config.storage)throw new Error('Preview datasets require durable storage');
  if(options.previewLifecycle&&!config.storage)throw new Error('Preview lifecycle requires durable storage');
  if(options.mcp&&!config.storage)throw new Error('MCP services require durable storage');
  if(config.mcp&&(!config.storage||!config.inputApi))throw new Error('External MCP settings require storage and Input API');
  if(options.workspaceLifecycle&&!config.runtime)throw new Error('Managed workspaces require an explicitly configured Runtime');
  if(options.scheduler&&(!config.runtime||!config.a2a?.identities.some(identity=>identity.principalId===options.scheduler?.callerId)))
    throw new Error('Scheduler requires configured Runtime and an internal service identity');
  const inputModule=config.inputApi?await import('@devmesh/input-api'):undefined;
  const inputBaseline=config.inputApi?await inputModule!.resolveTemplateBaseline(config.inputApi.repositoryRoot,config.inputApi.commit,config.inputApi.templatePath):undefined;
  const runtimeModule=config.runtime?await import('@devmesh/agent-runtime'):undefined;
  const runtimeConfig=runtimeModule?.parseRuntimeConfig(config.runtime);
  if(runtimeConfig?.preparation&&!config.inputApi)throw new Error('Preparation requires the input API and its trusted baseline');
  const context = new Context();
  let services: FoundationServer['services'];
  const storageFiber=config.storage?context.plugin({name:'devmesh-local-storage',async apply(scope:Context){
    await scope.effect(async()=>{
      const { openLocalStorage, LocalContentStore, SessionStore } = await import('@devmesh/blob-store');
      const local=await openLocalStorage(config.storage!);
      try{
        const content=new LocalContentStore(local.storage,local.dataRoot,local.minimumFreeBytes),sessions=new SessionStore(content);
        await content.recoverPublished();
        await local.storage.request('recoverUploadIntakes',{});
        const integrity=await content.verifyAll();
        if(integrity.failures.length)throw new Error(`Storage integrity blocked startup: ${integrity.failures.length} unavailable objects`);
        services={local,content,sessions};
        return ()=>local.close();
      }catch(error){await local.close();throw error;}
    },'devmesh.storage');
  }}):undefined;
  if(storageFiber)await storageFiber;
  const localModels=inputModule&&services?new LocalModelRuntime(runtimeConfig?.providers):undefined;
  try{if(localModels&&inputModule&&services){const saved=await inputModule.createModelSettingsStore(join(services.local.dataRoot,'settings')).readForRuntime();if(saved)localModels.apply(saved);}}
  catch(error){await storageFiber?.dispose();throw error;}
  const sockets = new Set<Socket>();
  let ready = false;
  let cleanupError: unknown;
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.get('/healthz', (_request, response) => {
    response.json({ status: 'ok', component: 'devmesh-server', scope: 'platform-foundation' });
  });
  app.get('/readyz', (_request, response) => {
    response.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'starting-or-stopping', scope: 'platform-foundation' });
  });
  let agents: ReturnType<typeof mountInternalAgents>|undefined;
  let consumer:RuntimeConsumer|undefined;
  let ownedWorkspace:RuntimeWorkspaceLifecycle|undefined;
  let preparationAvailable=false;
  let preparationConsumer:PreparationConsumer|undefined;
  let conversationConsumer:import('@devmesh/agent-runtime').ConversationRuntime|undefined;
  let conversationProvider:import('@devmesh/agent-runtime').ModelProvider|undefined;
  let configuredProviders:import('@devmesh/agent-runtime').ModelProvider[]=[];
  let scheduler:WorkflowScheduler|undefined;
  let recovery:RecoveryCoordinator|undefined;
  let a2aModule:typeof import('@devmesh/a2a-adapter')|undefined;
  let inputApi:ReturnType<typeof mountInputApi>|undefined;
  let mcp:WorkflowMcpServices|undefined;
  let externalMcp:McpSettings|undefined;
  let releaseExports:ReleaseExportScheduler|undefined;
  let acceptancePreparation:AcceptancePreparationConsumer|undefined;
  let releasePublication:ReleasePublicationConsumer|undefined;
  let acceptanceAbort:AcceptanceAbortConsumer|undefined;
  let previewLifecycle:PreviewLifecycleConsumer|undefined;
  let previewDatasets:PreviewDatasetConsumer|undefined;
  try{if(config.a2a&&services){a2aModule=await import('@devmesh/a2a-adapter');agents=a2aModule.mountInternalAgents(app,services.local.storage,{...config.a2a,resolveCredential:options.resolveCredential??a2aModule.environmentCredentials()});}}
  catch(error){await storageFiber?.dispose();throw error;}
  if(config.inputApi&&services)services.directories=new LocalWorkbenchDirectories(services.local.storage,config.inputApi.workspaceRoots??[config.inputApi.repositoryRoot]);
  if(config.assistant?.enabled&&services?.directories){const commands=config.assistant.backend==='docker-development'?new DockerAssistantCommands(join(services.local.dataRoot,'assistant-workspaces'),config.assistant.imageDigest!,config.assistant.timeoutMs):undefined;await commands?.probe();services.assistant=new AssistantWorkspaces(join(services.local.dataRoot,'assistant-workspaces'),services.directories,commands);}
  if(inputModule&&inputBaseline&&services){
    const {ConversationRuntime}=await import('@devmesh/agent-runtime');
    conversationConsumer=new ConversationRuntime(services.local.storage,services.content,{
      baseline:inputBaseline,orchestration:options.conversationOrchestration,assistant:options.conversationOrchestration==='a2a'?undefined:services.assistant,
      progress:update=>{if(inputApi?.enabled)inputApi.publishConversationProgress(update);},
      repositoryContext:async(principalId,conversationId)=>services!.assistant?{binding:(await services!.local.storage.request('getConversationSpaceContext',{principalId,conversationId})).binding}:services!.directories!.conversationContext(principalId,conversationId),
      provider:()=>localModels?.select()??conversationProvider,selectModel:selection=>localModels?.selectModel(selection),
      resolveProvider:snapshot=>localModels?.resolve(snapshot)??configuredProviders.find(p=>canonical(p.config)===canonical(snapshot)),
      preparation:()=>!!preparationConsumer&&preparationAvailable,execution:()=>!!scheduler&&!!options.workspaceLifecycle,tokenLimit:runtimeConfig?.tokenLimit??100000
    });
  }
  try{
    if(config.mcp&&services){
      const {createMcpSettings}=await import('@devmesh/mcp-tools');
      externalMcp=createMcpSettings(join(services.local.dataRoot,'settings'),services.local.storage,config.mcp.endpoints,undefined,
        ()=>config.runtime?mcp?.playwrightMcpCheckIds??[]:[]);
    }
    if(inputModule&&inputBaseline&&services){
      const acceptor=acceptancePolicies?new ReleaseAcceptor(services.local.storage,services.content):undefined,settingsRoot=join(services.local.dataRoot,'settings');
      inputApi=inputModule.mountInputApi(app,services.content,{
        enabled:true,baseline:inputBaseline,identityResolver:options.identityResolver,applyModelSettings:value=>localModels!.apply(value),
        collaborationDiagnostics:()=>({state:telemetry?.state??'disabled',droppedSpans:telemetry?.dropped??0}),
        events:{...options.workbenchEvents,closeTimeoutMs:Math.min(options.workbenchEvents?.closeTimeoutMs??250,config.shutdownTimeoutMs)},previewGateway:options.previewGateway,previewPolicies,settingsRoot,
        mcpSettings:externalMcp&&config.mcp?{...externalMcp,administrator:config.mcp.administrator,playwrightPreviewResultsDir:options.playwrightPreviewResultsDir,localPlaywright:options.localPlaywright}:undefined,
        directories:services.directories,assistant:services.assistant,
        conversations:conversationConsumer?{
          admission:()=>config.inputApi?.conversationAdmission!==false,capabilities:()=>conversationConsumer!.capabilities(),
          validateModelSelection:async selection=>{const saved=await inputModule.createModelSettingsStore(settingsRoot).getView();if(!saved.configured||saved.connectionRevision!==selection.connectionRevision||!localModels?.selectModel(selection))throw new StorageError('MODEL_SELECTION_UNAVAILABLE',409,'The selected model connection has changed');},
          control:(principalId,conversationId,body,key)=>conversationConsumer!.control(principalId,conversationId,body,key)
        }:undefined,...(acceptor?{acceptance:{policies:acceptancePolicies!,commit:input=>acceptor.accept(input)}}:{})
      });
    }}
  catch(error){await agents?.stop();await storageFiber?.dispose();throw error;}
  app.use((_request, response) => { response.status(404).json({ error: 'NOT_FOUND' }); });
  const server = createServer({ headersTimeout: 5000, requestTimeout: config.inputApi?35000:10000 }, app);
  if(inputApi?.enabled)inputApi.attachEvents(server);
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });

  const fiber = context.plugin({
    name: 'devmesh-http-foundation',
    async apply(scope: Context) {
      await scope.effect(async () => {
        await new Promise<void>((resolve, reject) => {
          const failed = (error: Error) => { server.off('listening', listening); reject(error); };
          const listening = () => { server.off('error', failed); resolve(); };
          server.once('error', failed);
          server.once('listening', listening);
          server.listen({ host: config.host, port: config.port });
        });
        return async () => {
          ready = false;
          const connectionsClosed = [...sockets].map(socket => new Promise<void>(resolve => { socket.once('close', () => resolve()); }));
          const timer = setTimeout(() => {
            server.closeAllConnections();
            for (const socket of sockets) socket.destroy();
          }, config.shutdownTimeoutMs);
          timer.unref();
          try {
            await Promise.all([
              new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); }),
              ...connectionsClosed,
            ]);
          } catch (error) {
            cleanupError = error;
            throw error;
          } finally {
            clearTimeout(timer);
          }
        };
      }, 'devmesh.http');
    },
  });

  async function releaseServices(){
    inputApi?.stopAdmission();
    acceptancePreparation?.stopAdmission();
    releasePublication?.stopAdmission();
    acceptanceAbort?.stopAdmission();
    previewLifecycle?.stopAdmission();
    previewDatasets?.stopAdmission();
    mcp?.stopAdmission();
    externalMcp?.stopAdmission();
    const failures:unknown[]=[];
    const actions=[()=>inputApi?.stop(),()=>conversationConsumer?.stop(),()=>previewLifecycle?.stop(),()=>previewDatasets?.stop(),()=>acceptancePreparation?.stop(),()=>releasePublication?.stop(),()=>acceptanceAbort?.stop(),()=>releaseExports?.stop(),()=>recovery?.stop(),()=>telemetry?.stop(),()=>scheduler?.stop(),()=>preparationConsumer?.stop(),()=>consumer?.stop(),()=>mcp?.close(),()=>externalMcp?.close(),()=>ownedWorkspace?.close?.(),()=>agents?.stop(),()=>fiber.dispose(),()=>storageFiber?.dispose()];
    for(const action of actions)try{await action();}catch(error){failures.push(error);}
    if(failures.length){server.closeAllConnections();for(const socket of sockets)socket.destroy();throw new AggregateError(failures,'Platform resource release failed');}
  }

  try {
    await fiber;
    if(agents)await agents.activate();
    if(options.acceptancePreparation&&services){
      const configured=await options.acceptancePreparation(services);
      if(!Array.isArray(configured.bindings)||configured.bindings.some(b=>acceptancePolicies?.[b.projectId]!==b.policyHash))throw new Error('Acceptance preparation binding must match the startup acceptance policy snapshot');
      acceptancePreparation=await AcceptancePreparationConsumer.create(services.local.storage,configured);
      acceptancePreparation.start();
    }
    if(options.acceptanceAbort&&services)acceptanceAbort=await AcceptanceAbortConsumer.create(services.local.storage,await options.acceptanceAbort(services));
    if(options.releasePublication&&services)releasePublication=await ReleasePublicationConsumer.create(services.local.storage,await options.releasePublication(services));
    if(options.previewDatasets&&services)previewDatasets=await PreviewDatasetConsumer.create(services.local.storage,await options.previewDatasets(services));
    if(options.previewLifecycle&&services)previewLifecycle=await PreviewLifecycleConsumer.create(services.local.storage,await options.previewLifecycle(services));
    telemetry?.start();
    if(options.mcp&&services){const {startWorkflowMcpServices}=await import('@devmesh/mcp-tools');mcp=await startWorkflowMcpServices(services.local.storage,services.content,{...await options.mcp(services),...(telemetry?{traceSink:telemetry.record}:{})});}
    const externalTools=await externalMcp?.start(Boolean(runtimeConfig));
    if(config.releaseExports&&services){
      const {LocalReleaseExportSources}=await import('@devmesh/code-workspaces');
      releaseExports=new ReleaseExportScheduler(services.content,new LocalReleaseExportSources(services.local.dataRoot),config.releaseExports);
      releaseExports.start();
    }
    if(services){recovery=new RecoveryCoordinator(services.local.storage);recovery.start();}
    if(runtimeConfig&&services&&runtimeModule){
      const { createModelProvider, AgentRuntime, RuntimeConsumer } = runtimeModule;
      const credentials=options.resolveCredential??a2aModule!.environmentCredentials();
      const providers=runtimeConfig.providers.map(p=>createModelProvider(p,credentials));
      configuredProviders=providers;
      const mainProvider=providers.find(p=>p.config.providerId===runtimeConfig.preparation?.productProviderId)??providers[0];
      if(mainProvider&&(mainProvider.config.protocol==='ollama'||await credentials(mainProvider.config.credentialRef)))conversationProvider=mainProvider;
      const progress=inputApi?.enabled?inputApi.publishModelProgress:undefined;
      ownedWorkspace=await options.workspaceLifecycle?.(services);
      const runtime=new AgentRuntime(services.local.storage,services.content,providers,[...(options.runtimeTools??[]),...(mcp?.tools??[]),...(externalTools??[])],runtimeConfig.tokenLimit,ownedWorkspace,progress,telemetry?.record);
      if(recovery)recovery.reconcile=async(attemptId,principalId,runId)=>{await runtime.reconcileAttempt(principalId,runId,attemptId);for(const method of ['settleUnstartedRuntimeFailure','settleKnownRuntimeFailure'] as const)try{await services!.local.storage.request(method,{principalId,runId,attemptId});break;}catch(error){if(!(error instanceof StorageError&&['RUNTIME_FAILURE_NOT_PROVEN','ATTEMPT_STATE_CONFLICT','RESOURCE_NOT_FOUND','FORBIDDEN'].includes(error.code)))throw error;}};
      const localEndpoints=config.a2a!.manifest.endpoints.filter(e=>e.hosting==='local'&&e.enabled);
      consumer=new RuntimeConsumer(services.local.storage,runtime,localEndpoints.map(e=>e.endpointId),'runtime.local');
      await consumer.start();
      if(options.scheduler){
        const {WorkflowScheduler}=await import('./scheduler.js');
        scheduler=new WorkflowScheduler(services.local.storage,agents!.registry,credentials,{...options.scheduler,...(telemetry?{traceSink:telemetry.record}:{}),async planResources(candidate,signal,selection){const plan=await options.scheduler!.planResources(candidate,signal,selection);if(plan)runtime.validateRole(plan.roleSnapshot);return plan;}});
        scheduler.start();
      }
      const prep=runtimeConfig.preparation;
      if(prep){
        const {PreparationRuntime,PreparationConsumer}=runtimeModule;
        if(!config.a2a!.identities.some(identity=>identity.principalId===prep.callerId))throw new Error('Preparation caller must be a configured internal identity');
        const preparation=new PreparationRuntime(services.content,agents!.registry,credentials,{
          callerId:prep.callerId,workerId:'preparation.local',tokenLimit:runtimeConfig.tokenLimit,maxInputBytes:prep.maxInputBytes,maxOutputTokens:prep.maxOutputTokens,
          providers:{product:providers.find(p=>p.config.providerId===prep.productProviderId)!,architect:providers.find(p=>p.config.providerId===prep.architectProviderId)!},
          selectProvider:()=>localModels?.select(),resolveProvider:hash=>localModels?.resolveProfile(hash),
          available:async provider=>provider===localModels?.select()||provider.config.protocol==='ollama'||!!await credentials(provider.config.credentialRef),
           progress,
          ...(config.a2a!.manifest.schemaVersion==='devmesh.agent-manifest.v2'?{expertPolicy:{selectionPolicyVersion:'configured-experts.v1',profiles:config.a2a!.manifest.capabilityProfiles.flatMap(profile=>{const endpoint=config.a2a!.manifest.endpoints.find(endpoint=>endpoint.endpointId===profile.endpointId&&endpoint.revision===profile.revision);return endpoint?.role?[{role:endpoint.role,executionProfileRef:profile.executionProfileRef,skills:endpoint.supportedSkills}]:[];})}}:{}),
          workspaceBootstrap:(principalId,runId,commit)=>services!.directories!.preparationBootstrap(principalId,runId,commit),
          ...(prep.bootstrapPaths.length?{bootstrap:{repositoryRoot:config.inputApi!.repositoryRoot,paths:prep.bootstrapPaths}}:{}),
        });
        preparationAvailable=(await Promise.all((['product','architect'] as const).map(async role=>{const e=localEndpoints.find(e=>e.role===role&&e.supportedSkills.includes('devmesh.prepare.'+role));return !!e&&!!await credentials(e.credentialRef);}))).every(Boolean);
        preparationConsumer=new PreparationConsumer(preparation,localEndpoints.filter(e=>e.supportedSkills.includes('devmesh.prepare.'+e.role)).map(e=>e.endpointId));
        if(preparationAvailable)await preparationConsumer.start();
      }
    }
    acceptanceAbort?.start();
    releasePublication?.start();
    previewDatasets?.start();
    previewLifecycle?.start();
    await conversationConsumer?.start();
    ready = true;
  } catch (error) {
    await releaseServices().catch(()=>{});
    server.closeAllConnections();
    for (const socket of sockets) socket.destroy();
    throw error;
  }

  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('HTTP server did not acquire a TCP address');
  let stopping: Promise<void> | undefined;
  return {
    address: Object.freeze({ ...address }),
    ...(services?{services}:{}),
    ...(agents?{agents}:{}),
    ...(consumer?{consumer}:{}),
    ...(preparationConsumer?{preparationConsumer}:{}),
    ...(scheduler?{scheduler}:{}),...(telemetry?{telemetry}:{}),
    ...(inputApi?{inputApi}:{}),
    ...(mcp?{mcp}:{}),
    ...(releaseExports?{releaseExports}:{}),
    ...(acceptancePreparation?{acceptancePreparation}:{}),
    ...(releasePublication?{releasePublication}:{}),
    ...(acceptanceAbort?{acceptanceAbort}:{}),
    ...(previewLifecycle?{previewLifecycle}:{}),
    ...(previewDatasets?{previewDatasets}:{}),
    stop() {
      ready = false;
      inputApi?.stopAdmission();
      acceptancePreparation?.stopAdmission();
      releasePublication?.stopAdmission();
      acceptanceAbort?.stopAdmission();
      previewLifecycle?.stopAdmission();
    previewDatasets?.stopAdmission();
      mcp?.stopAdmission();
      stopping ??= (async () => {
        await releaseServices();
        if (cleanupError) throw cleanupError;
        if (server.listening || sockets.size !== 0) throw new Error('HTTP resources remained active after Cordis disposal');
      })();
      return stopping;
    },
  };
}
