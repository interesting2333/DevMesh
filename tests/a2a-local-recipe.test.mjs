import test from 'node:test';
import assert from 'node:assert/strict';
import {qualityPolicy,pipelineDefinition} from '../packages/contracts/dist/index.js';
import {createPolicy,pipeline,command} from '../tools/a2a-harness/deployment.mjs';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {prepareWorkspace,createSourceProvider} from '../tools/a2a-harness/deployment.mjs';
import {ControlledGit} from '../packages/code-workspaces/dist/index.mjs';
import {parseIstanbulReport} from '../packages/result-verifier/dist/index.mjs';
import {createRequire} from 'node:module';
test('local deployment recipe declares a valid fixed policy, pipeline and exact producer commands',()=>{
 const imageDigest='localhost/devmesh@sha256:'+'a'.repeat(64),policy=qualityPolicy.parse(createPolicy({imageDigest,requirements:[{id:'requirement_fixture'}]})),definition=pipelineDefinition.parse(pipeline(imageDigest));
 assert.equal(policy.zeroBranches,'reject');assert.equal(policy.checks.find(check=>check.kind==='tests').requiredTests.length,4);
 for(const stage of definition.stages){assert.deepEqual(policy.producers.find(producer=>producer.producerId===stage.stageId).command,command(stage.stageId));assert.equal(stage.networkPolicyRef,'none');assert.equal(stage.imageDigest,imageDigest);}
});
test('trusted workspace dependency material stays outside source snapshots without broadening the approved write scope',{skip:process.platform==='win32'},async()=>{
 const runnerDataRoot=await mkdtemp(join(tmpdir(),'a2a-recipe-')),host={attemptId:'attempt_fixture'},repo=join(runnerDataRoot,'workspaces',host.attemptId,'repo');
 try{await mkdir(repo,{recursive:true});execFileSync('git',['init','-q',repo]);await writeFile(join(repo,'source.txt'),'source');await prepareWorkspace({host,runnerDataRoot});const files=execFileSync('git',['ls-files','--others','--exclude-standard'],{cwd:repo,encoding:'utf8'}).trim();assert.equal(files,'source.txt');assert((await readFile(join(repo,'.git/info/exclude'),'utf8')).includes('/node_modules'));}finally{await rm(runnerDataRoot,{recursive:true,force:true});}
});

test('trusted Istanbul topology preserves implicit else branches with the same identities as actual reports',async()=>{
 const runnerDataRoot=await mkdtemp(join(tmpdir(),'a2a-topology-')),attemptId='attempt_fixture',repo=join(runnerDataRoot,'workspaces',attemptId,'repo');
 try{
  await mkdir(join(repo,'src/server'),{recursive:true});execFileSync('git',['init','-q',repo]);
  const source='function value(x) { if (x) return 1; return 0; }\nmodule.exports = value;\n';
  await writeFile(join(repo,'src/server/order-store.cjs'),source);execFileSync('git',['add','.'],{cwd:repo});execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','fixture'],{cwd:repo});
  const git=await ControlledGit.open(repo,'checkout'),commit=execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim(),manifest=await git.manifest(commit),policy=createPolicy({imageDigest:'localhost/devmesh@sha256:'+'a'.repeat(64),requirements:[{id:'requirement_fixture'}]});
  const scope=await createSourceProvider({runnerDataRoot}).prepare({verification:{attemptId,basis:{targetCommit:commit}},policy,manifest});
  assert.equal(scope.businessFiles[0].branches[0].locations[1],null);
  const {createInstrumenter}=createRequire(new URL('../tools/a2a-harness/package.json',import.meta.url))('istanbul-lib-instrument'),instrumenter=createInstrumenter({coverageVariable:'__devmesh_coverage__',compact:false,produceSourceMap:false});instrumenter.instrumentSync(source,'/workspace/src/server/order-store.cjs');
  const parsed=parseIstanbulReport(Buffer.from(JSON.stringify({'/workspace/src/server/order-store.cjs':instrumenter.lastFileCoverage()})),['/workspace'],scope.gitManifest);
  assert.deepEqual([...parsed.values()][0].branches.values().next().value.branch,scope.businessFiles[0].branches[0]);
 }finally{await rm(runnerDataRoot,{recursive:true,force:true});}
});
