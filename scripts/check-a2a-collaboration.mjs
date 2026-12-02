import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// This projection is reconstructed from authoritative IDs, never used to advance execution.
export function inspectCollaborationLinks(db){
 const exists=name=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name);
 if(!exists('collaboration_links'))return {status:'LEGACY_INCOMPLETE',message:'旧库尚无协作关系索引；先按正式升级流程备份并迁移。',expectedCount:null,storedCount:0,missing:[],unexpected:[]};
 const expected=new Map(),key=row=>JSON.stringify([row.run_id,row.from_type,row.from_id,row.relation,row.to_type,row.to_id]);
 const put=(run,fromType,fromId,relation,toType,toId)=>{if(!run||!fromId||!toId)return;const row={run_id:run,from_type:fromType,from_id:fromId,relation,to_type:toType,to_id:toId};expected.set(key(row),row);};
 for(const row of db.prepare('SELECT run_id,work_id FROM plan_works').all())put(row.run_id,'run',row.run_id,'contains','work',row.work_id);
 for(const row of db.prepare('SELECT p.run_id,p.work_id,w.definition_json FROM plan_works p JOIN work_revisions w ON w.run_id=p.run_id AND w.work_id=p.work_id AND w.revision=p.work_revision').all())for(const dep of JSON.parse(row.definition_json).dependencies)put(row.run_id,'work',row.work_id,'blocked-by','work',dep.workId);
 for(const row of db.prepare('SELECT run_id,work_id,attempt_id FROM attempts').all())put(row.run_id,'work',row.work_id,'contains','attempt',row.attempt_id);
 for(const row of db.prepare('SELECT a.run_id,a.attempt_id FROM attempt_dispatch_bindings b JOIN attempts a ON a.attempt_id=b.attempt_id').all())put(row.run_id,'attempt',row.attempt_id,'selected','selection',row.attempt_id);
 for(const row of db.prepare('SELECT run_id,attempt_id,endpoint_id,task_id FROM a2a_tasks').all())put(row.run_id,'attempt',row.attempt_id,'dispatched-to','task',row.endpoint_id+'.'+row.task_id);
 for(const row of db.prepare('SELECT a.run_id,a.attempt_id,m.session_id,m.step_no FROM model_steps m JOIN agent_sessions s ON s.session_id=m.session_id JOIN attempts a ON a.attempt_id=s.attempt_id').all())put(row.run_id,'attempt',row.attempt_id,'called','model',row.session_id+'.'+row.step_no);
 for(const row of db.prepare('SELECT run_id,attempt_id,operation_id FROM tool_operations').all())put(row.run_id,'attempt',row.attempt_id,'called','tool',row.operation_id);
 for(const row of db.prepare('SELECT t.run_id,t.operation_id,j.job_id FROM runner_jobs j JOIN tool_operations t ON t.operation_id=j.operation_id').all())put(row.run_id,'tool',row.operation_id,'called','job',row.job_id);
 for(const row of db.prepare('SELECT run_id,attempt_id,artifact_id FROM artifacts').all())put(row.run_id,row.attempt_id?'attempt':'run',row.attempt_id??row.run_id,'produced','artifact',row.artifact_id);
 for(const row of db.prepare('SELECT a.run_id,v.attempt_id FROM verified_work_results v JOIN attempts a ON a.attempt_id=v.attempt_id').all())put(row.run_id,'attempt',row.attempt_id,'verified-by','verification',row.attempt_id);
 for(const row of db.prepare('SELECT run_id,work_id,attempt_id,preflight_id FROM operation_preflights').all())put(row.run_id,row.attempt_id?'attempt':'work',row.attempt_id??row.work_id,'called','preflight',row.preflight_id);
 for(const row of db.prepare('SELECT run_id,attempt_id,check_id FROM recovery_checks').all())put(row.run_id,'attempt',row.attempt_id,'called','recovery',row.check_id);
 const actual=new Map(db.prepare('SELECT run_id,from_type,from_id,relation,to_type,to_id FROM collaboration_links').all().map(row=>[key(row),row]));
 const missing=[...expected].filter(([k])=>!actual.has(k)).map(([,row])=>row),unexpected=[...actual].filter(([k])=>!expected.has(k)).map(([,row])=>row);
 return {status:missing.length||unexpected.length?'INCOMPLETE':'CONSISTENT',message:missing.length||unexpected.length?'协作索引与原业务 ID 不一致；不据此改变执行状态。':'协作索引与原业务 ID 一致。',expectedCount:expected.size,storedCount:actual.size,missing,unexpected};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==4||process.argv[2]!=='--database')throw Error('Usage: node scripts/check-a2a-collaboration.mjs --database <existing.sqlite>');
 const db=new DatabaseSync(resolve(process.argv[3]),{readOnly:true});
 try{db.exec('BEGIN');const report=inspectCollaborationLinks(db);db.exec('COMMIT');process.stdout.write(JSON.stringify(report,null,2)+'\n');if(report.status!=='CONSISTENT')process.exitCode=2;}finally{db.close();}
}
