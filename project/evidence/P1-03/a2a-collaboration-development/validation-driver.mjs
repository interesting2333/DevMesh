import {spawnSync,execFileSync} from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const checks=[
 ['typecheck','node_modules/pnpm/bin/pnpm.cjs','typecheck'],
 ['lint','node_modules/pnpm/bin/pnpm.cjs','lint'],
 ['contracts artifact','scripts/contracts.mjs','--check'],
 ['contracts tests','--test','tests/contracts.test.mjs'],
 ['OpenSpec strict','project/openspec.mjs','validate','implement-a2a-collaboration-core','--strict'],
 ['design generation','design/生成完整方案.mjs','--check'],
 ['project render','project/manage.mjs','render'],
 ['project check','project/manage.mjs','check']
];
let failed=false;
for(const [label,...args] of checks){console.log('CHECK '+label);const r=spawnSync(process.execPath,args,{stdio:'inherit',env:{...process.env,OPENSPEC_TELEMETRY:'0'}});console.log('EXIT '+label+' '+r.status);if(r.error)console.error(r.error);if(r.status!==0)failed=true;}
console.log('CHECK git diff whitespace');const diff=spawnSync('git',['diff','--check'],{stdio:'inherit'});console.log('EXIT git diff whitespace '+diff.status);if(diff.status!==0)failed=true;
try{const before=JSON.parse(execFileSync('git',['show','HEAD:project/tasks.json'],{encoding:'utf8'})),after=JSON.parse(fs.readFileSync('project/tasks.json','utf8'));
assert.deepEqual(after.gates,before.gates);
const fields=['status','owner','reviewer','startedAt','completedAt','blockedReason','nextCheck'];
for(const t of after.tasks){const prior=before.tasks.find(p=>p.id===t.id);for(const f of fields)assert.deepEqual(t[f],prior[f],t.id+'.'+f);}
console.log('PASS formal task status, owners and gates unchanged');
}catch(e){console.error(e);failed=true;}
console.log('FINAL_VALIDATION '+(failed?'FAILED':'PASSED'));process.exitCode=failed?1:0;
