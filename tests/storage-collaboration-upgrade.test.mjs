import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {readMigrations as readAllMigrations,applyMigrations,checkHistory} from '../packages/storage-sqlite/dist/migrations.mjs';
const readMigrations=directory=>readAllMigrations(directory).filter(migration=>migration.version<=61);
const source=fileURLToPath(new URL('../packages/storage-sqlite/migrations/',import.meta.url));
const legacy='45ce2d340eb95f0d9a90a1023ad8b4bad1a6c93c8a8c490d26f3f18d41ee3563';

test('migration 61 installs relation triggers and preserves the exact known legacy 60 history row',()=>{
 const db=new DatabaseSync(':memory:');try{db.exec('PRAGMA foreign_keys=ON');const migrations=readMigrations(source),storeId=randomUUID();applyMigrations(db,migrations,storeId,1,60);db.prepare('UPDATE schema_migrations SET sha256=? WHERE version=60').run(legacy);assert.equal(checkHistory(db,migrations),60);assert.equal(applyMigrations(db,migrations,storeId),61);assert.equal(db.prepare('SELECT sha256 FROM schema_migrations WHERE version=60').get().sha256,legacy);assert(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE type='trigger' AND name LIKE 'collaboration_%'").get().n>=11);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(db.prepare('SELECT revision FROM collaboration_clock').get().revision,0);}finally{db.close();}
});
test('legacy digest compatibility rejects an unknown digest or changed installed DDL',()=>{
 for(const change of ['digest','ddl']){const db=new DatabaseSync(':memory:');try{const migrations=readMigrations(source);applyMigrations(db,migrations,randomUUID(),1,60);db.prepare('UPDATE schema_migrations SET sha256=? WHERE version=60').run(change==='digest'?'0'.repeat(64):legacy);if(change==='ddl')db.exec('ALTER TABLE conversation_generation_adoptions ADD COLUMN unexpected TEXT');assert.throws(()=>checkHistory(db,migrations),{code:'MIGRATION_HISTORY_MISMATCH'});}finally{db.close();}}
});

test('a late migration 61 failure restores the old schema and a repeated successful upgrade is idempotent',()=>{
 const db=new DatabaseSync(':memory:');try{db.exec('PRAGMA foreign_keys=ON');const migrations=readMigrations(source),id=randomUUID();applyMigrations(db,migrations,id,1,60);const before=db.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY name').all(),history=db.prepare('SELECT * FROM schema_migrations').all(),broken=migrations.map(m=>m.version===61?{...m,sql:m.sql+'\nSELECT * FROM collaboration_upgrade_cut;'}:m);assert.throws(()=>applyMigrations(db,broken,id),/collaboration_upgrade_cut/);assert.equal(db.prepare('PRAGMA user_version').get().user_version,60);assert.deepEqual(db.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY name').all(),before);assert.deepEqual(db.prepare('SELECT * FROM schema_migrations').all(),history);assert.equal(applyMigrations(db,migrations,id),61);assert.equal(applyMigrations(db,migrations,id),61);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);}finally{db.close();}
});
