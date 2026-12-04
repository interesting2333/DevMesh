import {lstat,realpath,statfs} from 'node:fs/promises';
import {dirname,sep} from 'node:path';
import {RunnerError} from './protocol.js';

/** A deployment-mounted, bounded filesystem is a shared hard capacity limit.
 * This never treats a directory size check or free-space estimate as a quota. */
export class MountedWorkspaceQuota {
 constructor(readonly root:string){}
 async probe(maximumBytes:number){
  if(process.platform!=='linux'||!Number.isSafeInteger(maximumBytes)||maximumBytes<1048576)throw new RunnerError('RUNNER_HARD_QUOTA_REQUIRED',503,'not-sent');
  const root=await realpath(this.root),[volume,parent,fs]=await Promise.all([lstat(root),lstat(dirname(root)),statfs(root,{bigint:true})]);
  if(root!==this.root||!volume.isDirectory()||volume.isSymbolicLink()||volume.dev===parent.dev||fs.blocks*fs.bsize>BigInt(maximumBytes))throw new RunnerError('RUNNER_HARD_QUOTA_REQUIRED',503,'not-sent');
  return {root,device:volume.dev};
 }
 async enforce(path:string,maximumBytes:number){
  const {root,device}=await this.probe(maximumBytes),workspace=await realpath(path),target=await lstat(workspace);
  if(!workspace.startsWith(root+sep)||!target.isDirectory()||target.dev!==device)throw new RunnerError('RUNNER_HARD_QUOTA_REQUIRED',503,'not-sent');
 }
}
