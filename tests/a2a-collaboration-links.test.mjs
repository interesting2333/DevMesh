import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {inspectCollaborationLinks} from '../scripts/check-a2a-collaboration.mjs';
import {httpFixture,prepareDispatch} from './fixtures/a2a-data.mjs';
test('the relation index reconstructs from business IDs, detects missing history and never changes source execution',async t=>{
 const f=await httpFixture(t),p=await prepareDispatch(f,f.registry);await f.client.sendMessage(p.params);const db=new DatabaseSync(join(f.local.dataRoot,'db/devmesh.sqlite'));
 try{const before=(await f.storage.request('inspect',{})).counts,report=inspectCollaborationLinks(db);assert.equal(report.status,'CONSISTENT',JSON.stringify(report));assert(report.expectedCount>0);const row=db.prepare("SELECT * FROM collaboration_links WHERE relation='dispatched-to'").get();db.prepare('DELETE FROM collaboration_links WHERE run_id=? AND from_id=? AND to_id=?').run(row.run_id,row.from_id,row.to_id);const incomplete=inspectCollaborationLinks(db);assert.equal(incomplete.status,'INCOMPLETE');assert.equal(incomplete.missing.length,1);assert.equal(incomplete.missing[0].to_id,row.to_id);assert.equal(incomplete.unexpected.length,0);const after=(await f.storage.request('inspect',{})).counts;for(const table of ['attempts','a2a_tasks','operations','events','execution_grants'])assert.equal(after[table],before[table],table);assert.equal((await f.storage.request('getCollaboration',{principalId:'user_1',runId:p.runId})).summary.a2aTasks,1);}finally{db.close();}
 const legacy=new DatabaseSync(':memory:');try{assert.equal(inspectCollaborationLinks(legacy).status,'LEGACY_INCOMPLETE');assert.equal(legacy.prepare('SELECT count(*) n FROM sqlite_schema').get().n,0);}finally{legacy.close();}
});
