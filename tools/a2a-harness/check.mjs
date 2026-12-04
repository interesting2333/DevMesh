import {spawn} from 'node:child_process';
import {mkdir,access} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
const root='/workspace';
if(process.argv[2]==='probe'){if(!process.versions.node.startsWith('24.'))throw Error('The pinned Node 24 runtime is required');await access(chromium.executablePath());console.log(JSON.stringify({node:process.versions.node,browserAvailable:true}));process.exit(0);}
const run=(args,env={})=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,args,{cwd:root,env:{...process.env,...env},stdio:'inherit'});child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Check exited '+code)));});
await mkdir(root+'/reports',{recursive:true});
if(process.argv[2]==='unit')await run(['--require','/opt/devmesh-harness/instrument.cjs','--test','--test-reporter=/opt/devmesh-harness/node-reporter.cjs','tests/orders.test.cjs']);
else if(process.argv[2]==='browser'){
 await mkdir('/tmp/orders-web',{recursive:true});await build({entryPoints:[root+'/src/web/App.tsx'],bundle:true,outfile:'/tmp/orders-web/app.js',jsx:'automatic',platform:'browser'});
 const server=spawn(process.execPath,['src/server/main.cjs'],{cwd:root,env:{...process.env,PORT:'4318',ORDERS_ASSETS:'/tmp/orders-web'},stdio:'inherit'});let browser;
 try{
  for(let n=0;n<100;n++){try{const response=await fetch('http://127.0.0.1:4318/');if(response.ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,50));}
  const api=async(path,token='demo-a',extra={})=>fetch('http://127.0.0.1:4318/api'+path,{headers:{...(token?{authorization:'Bearer '+token}:{}),...extra}});
  if((await api('/orders',null)).status!==401||(await api('/orders/3')).status!==404||(await api('/orders/3','demo-b')).status!==200)throw Error('HTTP tenant identity or cross-tenant boundary failed');
  const spoofed=await (await api('/orders?tenantId=tenant-b','demo-a',{'x-tenant-id':'tenant-b'})).json();if(spoofed.total!==2||spoofed.items.some(item=>item.id===3))throw Error('Client tenant spoofing changed server identity');
  const filtered=await (await api('/orders?status=PAID')).json();if(filtered.total!==1||filtered.items.length!==1||filtered.items[0].status!=='PAID')throw Error('HTTP status filtering failed');
  for(const query of ['page=0','pageSize=101','status=UNKNOWN'])if((await api('/orders?'+query)).status!==400)throw Error('Invalid HTTP query was accepted: '+query);
  browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});const page=await browser.newPage();await page.goto('http://127.0.0.1:4318/');await page.getByRole('heading',{name:'订单管理',exact:true}).waitFor();await expect(page.getByRole('row')).toHaveCount(3);await page.getByRole('combobox',{name:'订单状态',exact:true}).selectOption('PAID');await expect(page.getByRole('row')).toHaveCount(2);console.log('Actual HTTP authentication, tenant isolation, pagination validation and Chromium status filtering passed');
 }finally{await browser?.close();server.kill('SIGTERM');await new Promise(resolve=>server.once('exit',resolve));}
}else throw Error('Unsupported approved check');
