const {DatabaseSync}=require('node:sqlite');
const statuses=['PENDING','PAID','COMPLETED','CANCELLED'];
function createStore(filename=':memory:'){
 const db=new DatabaseSync(filename);db.exec('CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,tenant_id TEXT NOT NULL,status TEXT NOT NULL,amount INTEGER NOT NULL) STRICT');
 return {
  add(tenantId,status,amount){if(!tenantId||!statuses.includes(status)||!Number.isSafeInteger(amount)||amount<0)throw Error('INVALID_ORDER');return Number(db.prepare('INSERT INTO orders(tenant_id,status,amount) VALUES(?,?,?)').run(tenantId,status,amount).lastInsertRowid);},
  get(tenantId,id){return db.prepare('SELECT id,status,amount FROM orders WHERE tenant_id=? AND id=?').get(tenantId,id)??null;},
  list(tenantId,{page=1,pageSize=20}={}){if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100)throw Error('INVALID_PAGINATION');return {items:db.prepare('SELECT id,status,amount FROM orders WHERE tenant_id=? ORDER BY id LIMIT ? OFFSET ?').all(tenantId,pageSize,(page-1)*pageSize),total:db.prepare('SELECT count(*) total FROM orders WHERE tenant_id=?').get(tenantId).total,page,pageSize};},
  close(){db.close();}
 };
}
module.exports={createStore,statuses};
