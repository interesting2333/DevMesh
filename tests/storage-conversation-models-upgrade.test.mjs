import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {readMigrations,applyMigrations} from '../packages/storage-sqlite/dist/migrations.mjs';
const source=fileURLToPath(new URL('../packages/storage-sqlite/migrations/',import.meta.url));
test('migration 62 preserves existing conversations, rolls back a late failure and makes model choices immutable',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('PRAGMA foreign_keys=ON');const migrations=readMigrations(source),id=randomUUID();applyMigrations(db,migrations,id,1,61);
  db.prepare("INSERT INTO conversations(conversation_id,owner_id,client_id,title,execution_mode,state,created_at,updated_at) VALUES(?,?,?,?, 'PLAN','IDLE',?,?)").run('conv_old','user_1',randomUUID(),'保留的对话','2026-12-02T00:00:00Z','2026-12-02T00:00:00Z');
  const before=db.prepare('SELECT * FROM conversations').all(),schema=db.prepare('SELECT name,sql FROM sqlite_schema ORDER BY name').all();
  assert.throws(()=>applyMigrations(db,migrations.map(m=>m.version===62?{...m,sql:m.sql+'\nSELECT * FROM late_model_migration_failure;'}:m),id));assert.deepEqual(db.prepare('SELECT name,sql FROM sqlite_schema ORDER BY name').all(),schema);
  assert.equal(applyMigrations(db,migrations,id),62);assert.equal(applyMigrations(db,migrations,id),62);assert.deepEqual(db.prepare('SELECT * FROM conversations').all(),before);
  db.prepare('INSERT INTO conversation_model_selections VALUES(?,?,?)').run('conv_old',1,JSON.stringify({model:'vendor/model',connectionRevision:'revision_fixture'}));assert.throws(()=>db.prepare("UPDATE conversation_model_selections SET selection_json='null'").run(),/CONVERSATION_MODEL_IMMUTABLE/);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close();}
});
