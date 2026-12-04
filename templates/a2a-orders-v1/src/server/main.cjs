const express=require('express');
const {createStore}=require('./order-store.cjs');
const path=require('node:path');
const store=createStore(process.env.ORDERS_DATABASE??':memory:');
if(!store.list('tenant-a').total){store.add('tenant-a','PENDING',100);store.add('tenant-a','PAID',200);store.add('tenant-b','COMPLETED',900);}
const app=express();
// Isolated demo identities. The tenant is resolved from this server-owned map;
// a tenantId query/header never selects another identity.
const sessions=new Map([['demo-a',{tenantId:'tenant-a'}],['demo-b',{tenantId:'tenant-b'}]]);
app.use('/api',(req,res,next)=>{const identity=sessions.get((req.headers.authorization??'').replace(/^Bearer /,''));if(!identity)return res.status(401).json({error:'LOGIN_REQUIRED'});res.locals.identity=identity;next();});
app.get('/api/orders',(req,res)=>{try{res.json(store.list(res.locals.identity.tenantId,{page:Number(req.query.page??1),pageSize:Number(req.query.pageSize??20),...(req.query.status?{status:req.query.status}:{})}));}catch{res.status(400).json({error:'INVALID_QUERY'});}});
app.get('/api/orders/:id',(req,res)=>{const order=store.get(res.locals.identity.tenantId,Number(req.params.id));if(!order)return res.status(404).json({error:'NOT_FOUND'});res.json(order);});
app.use('/assets',express.static(process.env.ORDERS_ASSETS??path.resolve('dist')));
app.get('/',(_req,res)=>res.type('html').send('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>订单管理</title><div id="root"></div><script src="/assets/app.js"></script></html>'));
const server=app.listen(Number(process.env.PORT??4318),'127.0.0.1');
process.once('SIGTERM',()=>server.close(()=>{store.close();process.exit(0);}));
