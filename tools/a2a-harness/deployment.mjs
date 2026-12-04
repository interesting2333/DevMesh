import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdir,chmod,symlink,lstat,readlink,appendFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ControlledGit} from '../../packages/code-workspaces/dist/index.mjs';
import {freezeQualitySourceScope} from '../../packages/result-verifier/dist/index.mjs';
const {createInstrumenter}=createRequire(import.meta.url)('istanbul-lib-instrument');
const commandFor=stage=>['node','/opt/devmesh-harness/check.mjs',stage];
export const command=stage=>commandFor(stage);
export const bootstrapPaths=['package.json','src/server/order-store.cjs','src/server/main.cjs','src/web/App.tsx','tests/orders.test.cjs'];
export function createPolicy({imageDigest,requirements}){
 const ids=requirements.map(item=>item.id);if(!ids.length)throw Error('QUALITY_REQUIREMENTS_UNAVAILABLE');
 return {schemaVersion:'devmesh.quality-policy.v1',templateVersion:'orders.local.v1',producers:[{producerId:'unit',command:commandFor('unit'),imageDigest,pathPrefixes:['/workspace']},{producerId:'browser',command:commandFor('browser'),imageDigest,pathPrefixes:['/workspace']}],reports:[{reportId:'coverage.unit',producerId:'unit',format:'istanbul-v1',path:'reports/coverage.json',sourceInclude:['src/server/order-store.cjs']},{reportId:'tests.unit',producerId:'unit',format:'vitest-json-v1',path:'reports/tests.json',sourceInclude:[]}],checks:[{checkId:'check_required',kind:'tests',producerIds:['unit'],reportIds:['tests.unit'],requiredTests:['tenant isolation','pagination boundaries','order validation','status filtering'].map(fullName=>({path:'tests/orders.test.cjs',fullName,requirementIds:ids}))},{checkId:'check_coverage',kind:'coverage',producerIds:['unit'],reportIds:['coverage.unit'],requiredTests:[]},{checkId:'check_browser',kind:'command',producerIds:['browser'],reportIds:[],requiredTests:[]}],business:{include:['src/server/order-store.cjs'],exclude:[]},thresholds:{lines:80,branches:70},zeroBranches:'reject'};
}
export function pipeline(imageDigest){return {definitionId:'orders.checks',version:'v1',stages:['unit','browser'].map(stageId=>({stageId,kind:stageId==='unit'?'unit':'e2e',imageDigest,resourceLimits:{cpu:1,memoryMiB:1024,pids:256,temporaryMiB:128,timeoutMs:120000},networkPolicyRef:'none',outputSpec:stageId==='unit'?['reports/tests.json','reports/coverage.json']:[]}))};}
export function createSourceProvider({runnerDataRoot}){return {providerId:'orders.istanbul.v1',toolchainHash:createHash('sha256').update('istanbul-lib-instrument@6.0.3:coverageVariable=__devmesh_coverage__:compact=false:v1').digest('hex'),async prepare({verification,policy,manifest}){
 const repository=await ControlledGit.open(join(runnerDataRoot,'workspaces',verification.attemptId,'repo'),'checkout'),gitManifest=[],businessFiles=[];
 for(const file of manifest.files){const bytes=await repository.readBlob(file.objectId),text=bytes.toString('utf8');gitManifest.push({path:file.path,sha256:file.sha256,lineLengths:text.split('\n').map(line=>line.length)});if(file.path==='src/server/order-store.cjs'){const instrumenter=createInstrumenter({coverageVariable:'__devmesh_coverage__',compact:false,produceSourceMap:false});instrumenter.instrumentSync(text,'/workspace/'+file.path);const coverage=instrumenter.lastFileCoverage();businessFiles.push({path:file.path,statements:Object.values(coverage.statementMap),branches:Object.values(coverage.branchMap).map(branch=>({type:branch.type,loc:branch.loc,locations:branch.locations.map(location=>branch.type==='if'&&location?.start&&location?.end&&Object.values(location.start).every(value=>value===undefined)&&Object.values(location.end).every(value=>value===undefined)?null:location)}))});}}
 return freezeQualitySourceScope({policy,targetCommit:verification.basis.targetCommit,gitManifest,businessFiles});
 }};}
export async function prepareWorkspace({host,runnerDataRoot}){
 const root=join(runnerDataRoot,'workspaces',host.attemptId,'repo');
 // The contained source starts at templates/a2a-orders-v1. Actual project source
 // roots are selected by the deployment snapshot, never by model arguments.
 await mkdir(join(root,'reports'),{recursive:true});await chmod(join(root,'reports'),0o777);
 // A trailing slash in .gitignore matches directories, not this image-only
 // dependency link. Keep trusted runtime material out of source operations.
 await appendFile(join(root,'.git/info/exclude'),'\n/node_modules\n/reports/\n');
 const link=join(root,'node_modules');try{const stat=await lstat(link);if(!stat.isSymbolicLink()||await readlink(link)!=='/opt/devmesh-harness/node_modules')throw Error('DEPLOYMENT_DEPENDENCY_PATH_CHANGED');}catch(error){if(error.code!=='ENOENT')throw error;await symlink('/opt/devmesh-harness/node_modules',link);}
}
export function prompt({role,executionProfileRef}){
 const common='You are a real DevMesh '+role+' expert. Read work, requirements, materials and workspace from the input. All paths are relative to the workspace root. Respect the exact approved writeScope. Never invent tool receipts, commits, checks, artifacts or success. Return the supplied JSON output schema only when finished. ';
 if(role==='developer')return common+'Inspect actual files with repo_snapshot and repo_workspaceRead, implement the work, then use repo_diff and repo_commit at the original baseCommit. For the orders scenario, preserve tenant isolation and add status filtering to list and the React screen, with a select labelled 订单状态 and a node:test named status filtering in tests/orders.test.cjs. Keep the base tests. Use expected SHA or null for absent files. Only report a resultCommit returned by repo_commit. checkRefs may be empty; do not claim tests ran. The unverified list represents incomplete obligations of THIS developer work and blocks its completion. Required API/browser tests belong to downstream tester works and remain pending there. Once your assigned implementation and commit are complete, return unverified:[]; never assert those downstream tests passed. Do not execute arbitrary commands. An integration-only work still calls repo_commit to create a proven commit operation, including when the dependency snapshot is already integrated and changedFiles=[]. Never invent or reuse a commit receipt. ';
 return common+'Your configured profile is '+executionProfileRef+'. Start exactly one pipeline using pipeline_start with definitionId=orders.checks and workspaceRef from input; then use quality_report with that pipelineId to read independently verified original results and bound references. PENDING means query again, never start a replacement pipeline. Use result reference for buildRef, report.coverage.unit for coverageRef, report.tests.unit for the check_required case. targetCommit is workspace.baseCommit. Copy exact artifactId/sha256/targetCommit from quality_report.references; copy actual statuses and requirement IDs from its evaluation. Report failures honestly, never fabricate passing tests. ';
}
