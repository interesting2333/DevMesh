import {createHash} from 'node:crypto';
import {canonical} from '@devmesh/storage-sqlite';
import {createModelProvider} from '@devmesh/agent-runtime';
import type {ModelProvider} from '@devmesh/agent-runtime';
import type {RuntimeModelSettings} from '@devmesh/input-api';
import type {ConversationModelSelection} from '@devmesh/contracts';

/** Each selection owns an immutable credential closure, including in-flight calls. */
export class LocalModelRuntime {
 #current:ModelProvider|undefined;
 readonly #providers=new Map<string,ModelProvider>();
 readonly #profiles=new Map<string,ModelProvider>();
 readonly #connections=new Map<string,{provider:ModelProvider;credentials:()=>Promise<string>}>();
 readonly declaredProviders:readonly Pick<ModelProvider['config'],'providerId'|'protocol'|'endpoint'|'model'|'capabilities'>[];
 constructor(declaredProviders:readonly Pick<ModelProvider['config'],'providerId'|'protocol'|'endpoint'|'model'|'capabilities'>[]=[]){this.declaredProviders=declaredProviders;}
 private capabilitiesFor(config:Pick<ModelProvider['config'],'providerId'|'protocol'|'endpoint'|'model'>):ModelProvider['config']['capabilities']{
  const declared=this.declaredProviders.find(provider=>provider.providerId===config.providerId&&provider.protocol===config.protocol&&provider.endpoint.replace(/\/$/,'')===config.endpoint.replace(/\/$/,'')&&provider.model===config.model);
  return declared?.capabilities??{revision:'operator-declared.v1',contextTokens:32768,maxOutputTokens:4096,toolCalls:true,structuredOutput:config.protocol==='anthropic-messages'?'text-json':'json-object',tokenCounting:'utf8-conservative-v1',reasoningMode:'disabled',verification:'DECLARED'};
 }
 select(){return this.#current;}
 resolve(config:unknown){return this.#providers.get(canonical(config));}
 resolveProfile(hash:string){return this.#profiles.get(hash);}
 selectModel(selection:ConversationModelSelection){
  const connection=this.#connections.get(selection.connectionRevision);if(!connection)return;
  const basis={...connection.provider.config,model:selection.model},config={...basis,capabilities:this.capabilitiesFor(basis)},key=canonical(config);
  let provider=this.#providers.get(key);if(!provider){provider=createModelProvider(config,connection.credentials);this.#providers.set(key,provider);}return provider;
 }
 apply(value:RuntimeModelSettings){
  const {settings,apiKey}=value;
  const revision=settings.revision??createHash('sha256').update(canonical(settings)).digest('hex').slice(0,32),credentials=async()=>apiKey;
  const provider=createModelProvider({providerId:settings.providerId,protocol:settings.protocol,endpoint:settings.endpoint,model:settings.model,
   credentialRef:'models.local.'+revision,responseMode:'sse',...(settings.protocol==='openai-completions'?{modelIdentity:'reported' as const}:{}),connectTimeoutMs:120000,requestTimeoutMs:300000,
   capabilities:this.capabilitiesFor(settings)
  },credentials);
  const config=canonical(provider.config);
  this.#providers.set(config,provider);this.#profiles.set(createHash('sha256').update(config).digest('hex'),provider);this.#current=provider;
  this.#connections.set(revision,{provider,credentials});
 }
}
