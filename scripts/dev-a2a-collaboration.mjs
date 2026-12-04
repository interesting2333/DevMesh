import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {startA2ACollaboration} from '../packages/platform-core/dist/collaboration.mjs';
const args=process.argv.slice(2);
if(args.length!==2||args[0]!=='--adapter')throw Error('Usage: node scripts/dev-a2a-collaboration.mjs --adapter <trusted-deployment-module.mjs>');
const adapter=await import(pathToFileURL(resolve(args[1])).href);
if(typeof adapter.createCollaborationConfig!=='function')throw Error('The trusted deployment module must export createCollaborationConfig().');
const {config,options,close}=await adapter.createCollaborationConfig();
let platform;
try{platform=await startA2ACollaboration(config,options);}catch(error){await close?.();throw error;}
process.stdout.write('A2A collaboration workbench: http://'+config.host+':'+platform.address.port+'/api/v1/workbench/view\n');
const lastErrors=new Map();
const diagnostics=setInterval(()=>{for(const [component,consumer] of [['preparation',platform.preparationConsumer],['scheduler',platform.scheduler],['runtime',platform.consumer]]){const code=consumer?.lastError;if(code&&code!==lastErrors.get(component)){lastErrors.set(component,code);process.stderr.write(JSON.stringify({event:'collaboration-consumer-blocked',component,code:/^[A-Z0-9_]+$/.test(code)?code:'CONSUMER_UNAVAILABLE'})+'\n');}}},1000);diagnostics.unref();
let stopping;
const stop=()=>{clearInterval(diagnostics);stopping??=platform.stop().finally(()=>close?.()).then(()=>{process.exitCode=0;},()=>{process.stderr.write('Collaboration shutdown needs reconciliation.\n');process.exitCode=1;});};
process.once('SIGINT',stop);process.once('SIGTERM',stop);
