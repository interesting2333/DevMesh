import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import type {SqliteStorage} from '@devmesh/storage-sqlite';
import type {RecoveryCheck} from '@devmesh/contracts';

/** Reads original operations only. No send/execute/admit path is available here. */
export class RecoveryCoordinator {
 readonly workerId='recovery_'+randomUUID().replaceAll('-','');
 readonly #controller=new AbortController();
 #loop:Promise<void>|undefined;
 constructor(readonly storage:SqliteStorage,public reconcile?:((attemptId:string,principalId:string,runId:string)=>Promise<void>)){}
 async tick(){
  const checks=await this.storage.request('claimRecoveryChecks',{workerId:this.workerId,limit:2});
  await Promise.all(checks.map(async({check,principalId})=>{
   let result:RecoveryCheck;
   try{
    await this.storage.request('checkInputAccess',{principalId,runId:check.runId});
    if(this.reconcile){let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([this.reconcile(check.attemptId,principalId,check.runId),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Recovery query deadline')),10000);})]);}finally{clearTimeout(timer);}}
    const facts=await this.storage.request('inspectRecoveryFacts',{principalId,runId:check.runId,attemptId:check.attemptId});
    result={...check,state:facts.state,reasonCode:facts.reasonCode,taskId:facts.taskId,details:facts.details,checkedAt:new Date().toISOString()};
   }catch{result={...check,state:'INCOMPLETE',reasonCode:'RECOVERY_FACTS_INCOMPLETE',details:['暂时无法核实原执行；没有重新提交任务或工具操作。'],checkedAt:new Date().toISOString()};}
   await this.storage.request('settleRecoveryCheck',{workerId:this.workerId,result});
  }));
 }
 start(){if(this.#loop)throw Error('Recovery coordinator already started');this.#loop=(async()=>{while(!this.#controller.signal.aborted){try{await this.tick();}catch{/* Preserve source state; retry check admission later. */}try{await delay(2000,undefined,{signal:this.#controller.signal});}catch{break;}}})();}
 async stop(){this.#controller.abort();await this.#loop;}
}
