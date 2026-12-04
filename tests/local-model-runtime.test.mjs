import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalModelRuntime} from '../packages/platform-core/src/model-settings.ts';
import {providerConfigSchema} from '../packages/agent-runtime/dist/index.mjs';
const value={settings:{providerId:'trusted',protocol:'openai-completions',endpoint:'http://127.0.0.1:1/v1',model:'configured',revision:'revision-a'},apiKey:'fixture-key'};
const declared=providerConfigSchema.parse({providerId:value.settings.providerId,protocol:value.settings.protocol,endpoint:value.settings.endpoint,model:value.settings.model,credentialRef:'fixture.key',capabilities:{revision:'deployment.v1',contextTokens:65536,maxOutputTokens:8192,toolCalls:true,structuredOutput:'json-object',tokenCounting:'utf8-conservative-v1',reasoningMode:'disabled',verification:'DECLARED'}});
test('saved connection retains exact deployment-declared model limits and immutable prior providers',()=>{
 const runtime=new LocalModelRuntime([declared]);runtime.apply(value);const first=runtime.select();assert.equal(first.config.capabilities.contextTokens,65536);assert.equal(first.config.capabilities.maxOutputTokens,8192);
 runtime.apply({...value,settings:{...value.settings,revision:'revision-b'},apiKey:'fixture-next'});assert.notEqual(runtime.select(),first);assert.equal(runtime.resolve(first.config),first);assert.equal(first.config.credentialRef,'models.local.revision-a');
});
test('changing model, protocol or endpoint cannot inherit another configured model limits',()=>{
 const runtime=new LocalModelRuntime([declared]);runtime.apply(value);assert.equal(runtime.selectModel({connectionRevision:'revision-a',model:'other'}).config.capabilities.contextTokens,32768);
 for(const change of [{endpoint:'http://127.0.0.1:2/v1'},{protocol:'openai-responses'},{model:'other'}]){runtime.apply({...value,settings:{...value.settings,...change}});assert.equal(runtime.select().config.capabilities.contextTokens,32768);}
});
