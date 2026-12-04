import {mkdir,cp,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createModelSettingsStore} from '../../packages/input-api/dist/index.mjs';
import {openLocalStorage} from '../../packages/blob-store/dist/index.mjs';
import {openRunnerStorage} from '../../packages/runner/dist/index.mjs';
const args=process.argv.slice(2),root=resolve(args[0]??''),sourceSettings=args[1],imageDigest=args[2];
if(process.platform!=='linux'||![2,3].includes(args.length)||!isAbsolute(args[0])||root==='/'||!sourceSettings||imageDigest&&!imageDigest.includes('@sha256:'))throw Error('Usage on Linux: node prepare-local.mjs <dedicated-root> <existing-model-settings-root> [pinned-image-digest]');
const repositoryRoot=fileURLToPath(new URL('../../',import.meta.url)),source=join(root,'source');await mkdir(root,{recursive:true,mode:0o700});
let fresh=false;try{await mkdir(source);fresh=true;}catch(error){if(error.code!=='EEXIST')throw error;}
const git=argv=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=DevMesh Local','-c','user.email=devmesh@localhost',...argv],{cwd:source,encoding:'utf8'}).trim();
if(fresh){await cp(join(repositoryRoot,'templates/a2a-orders-v1'),source,{recursive:true});await mkdir(join(source,'metadata'));await cp(join(source,'template.json'),join(source,'metadata/template.json'));git(['init','-q']);git(['add','--all']);git(['commit','-q','-m','Initialize isolated order scenario']);}
const commit=git(['rev-parse','HEAD']),control=join(root,'control'),backupRoot=join(root,'backups'),runnerRoot=join(root,'runner-managed');
const config={host:'127.0.0.1',port:3330,shutdownTimeoutMs:10000,storage:{mode:'local',dataRoot:control,backupRoot,runnerDataRoot:runnerRoot,minimumFreeBytes:67108864},inputApi:{enabled:true,repositoryRoot:source,commit,templatePath:'metadata'}};
const local=await openLocalStorage({...config.storage,initialize:true});await local.close();
const runner=await openRunnerStorage({dataRoot:runnerRoot,controlDataRoot:control,backupRoot,runnerId:'runner.a2a.local',initialize:true});await runner.close();
const saved=await createModelSettingsStore(sourceSettings).readForRuntime();if(!saved)throw Error('Saved model settings are required');
const store=createModelSettingsStore(join(control,'settings'));if(!(await store.getView()).configured)await store.save({providerId:saved.settings.providerId,protocol:saved.settings.protocol,endpoint:saved.settings.endpoint,model:saved.settings.model,apiKey:saved.apiKey});
const configPath=join(root,'platform.json'),deployment={configPath,settingsRoot:join(control,'settings'),runnerRoot,backupRoot,quotaRoot:join(runnerRoot,'workspaces'),maximumWorkspaceBytes:1073741824,dockerPath:'/usr/bin/docker',socketPath:'/var/run/docker.sock',imageDigest,harnessModule:join(repositoryRoot,'tools/a2a-harness/deployment.mjs'),contextTokens:saved.settings.model==='deepseek-v4.1-flash'?131072:65536};
async function frozen(path,value){const text=JSON.stringify(value,null,2)+'\n';try{await writeFile(path,text,{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST'||await readFile(path,'utf8')!==text)throw Error('Existing local deployment differs; review it before replacing '+path);}}
await frozen(configPath,config);if(imageDigest)await frozen(join(root,'deployment.json'),deployment);
console.log(JSON.stringify({event:imageDigest?'local-a2a-prepared':'local-a2a-source-prepared',root,commit,configPath,deployment:imageDigest?join(root,'deployment.json'):null,model:saved.settings.model}));
