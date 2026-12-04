import {useEffect,useRef,useState} from 'react';
import {WorkbenchApiError} from './workbench-api.js';
import {WorkbenchMcpSettings} from './workbench-mcp-settings.js';
import {modelProtocols,modelApiBase} from '@devmesh/contracts';
import type {ModelProtocol} from '@devmesh/contracts';

type ModelSettings={configured:boolean;providerId:string|null;protocol:ModelProtocol|null;endpoint:string|null;model:string|null;hasApiKey:boolean;updatedAt:string|null;applied?:boolean;applicationMessage?:string};
type SettingsForm={providerId:string;protocol:ModelProtocol;endpoint:string;model:string;apiKey:string};
type ModelList={ok:boolean;status:number|null;models:string[];message:string};
type Api=(path:string,init?:RequestInit)=>Promise<unknown>;
const defaultForm:SettingsForm={providerId:'deepseek',protocol:'openai-completions',endpoint:'https://api.deepseek.com',model:'deepseek-chat',apiKey:''};
const endpoint=(value:string)=>/^https?:\/\//i.test(value.trim())?value.trim():`https://${value.trim()}`;

function failure(error:unknown,fallback:string){
  if(!(error instanceof WorkbenchApiError))return fallback;
  return ({MODEL_ENDPOINT_INVALID:'请填写有效的 HTTPS Endpoint，本机服务可使用 HTTP。',MODEL_KEY_REQUIRED:'请填写此接入的 API Key；已保存密钥仅用于原 Provider、API 协议和 Endpoint。',MODEL_PROTOCOL_INVALID:'请选择支持的 API 协议。',MODEL_KEY_INVALID:'API Key 含换行或长度不合法。',MODEL_SETTINGS_INVALID:'请检查 Provider 和模型 ID。'}[error.code]??fallback);
}

export function WorkbenchSettings({api,onClose,onApplied}:{api:Api;onClose:()=>void;onApplied?:()=>void}){
  const [section,setSection]=useState<'model'|'mcp'>('model');
  const [saved,setSaved]=useState<ModelSettings|null>(null),[form,setForm]=useState<SettingsForm>(defaultForm),[busy,setBusy]=useState(true),[message,setMessage]=useState('');
  const [models,setModels]=useState<string[]>([]),[modelsBusy,setModelsBusy]=useState(false),[modelsMessage,setModelsMessage]=useState(''),[manual,setManual]=useState(false);
  const alive=useRef(true),modelGeneration=useRef(0),modelAbort=useRef<AbortController|null>(null),operationAbort=useRef<AbortController|null>(null);
  const protocolInfo=modelProtocols.find(item=>item.id===form.protocol)!;
  const savedConnection=saved?.providerId===form.providerId&&saved.protocol===form.protocol&&saved.endpoint===modelApiBase(endpoint(form.endpoint),form.protocol);
  const canProbe=!!form.providerId.trim()&&!!form.endpoint.trim()&&(form.protocol==='ollama'||!!form.apiKey.trim()||!!(savedConnection&&saved?.hasApiKey));

  async function discover(connection:SettingsForm){
    modelAbort.current?.abort();
    const controller=new AbortController(),version=++modelGeneration.current;
    modelAbort.current=controller;setModelsBusy(true);setModelsMessage('正在获取可选模型…');
    try{
      const result=await api('/api/v1/settings/model:models',{method:'POST',headers:{'content-type':'application/json'},signal:controller.signal,body:JSON.stringify({providerId:connection.providerId,protocol:connection.protocol,endpoint:endpoint(connection.endpoint),...(connection.apiKey.trim()?{apiKey:connection.apiKey.trim()}:{})})}) as ModelList;
      if(!alive.current||version!==modelGeneration.current)return;
      setModels(result.models);setModelsMessage(result.message);
      if(!result.ok||!result.models.length)setManual(true);
    }catch(error){
      if(!alive.current||version!==modelGeneration.current)return;
      setModels([]);setManual(true);setModelsMessage(failure(error,'获取模型列表失败，可重试或手动输入模型 ID。'));
    }finally{
      if(alive.current&&version===modelGeneration.current)setModelsBusy(false);
    }
  }

  useEffect(()=>{
    alive.current=true;
    const controller=new AbortController();operationAbort.current=controller;
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose();};
    window.addEventListener('keydown',escape);
    void api('/api/v1/settings/model',{signal:controller.signal}).then(value=>{
      if(!alive.current)return;
      const current=value as ModelSettings,next={providerId:current.providerId??defaultForm.providerId,protocol:current.protocol??defaultForm.protocol,endpoint:current.endpoint??defaultForm.endpoint,model:current.model??defaultForm.model,apiKey:''};
      setSaved(current);setForm(next);
      if(current.configured)void discover(next);
    }).catch(()=>{if(alive.current)setMessage('设置暂时无法加载，请关闭后重试。');}).finally(()=>{if(alive.current)setBusy(false);});
    return()=>{alive.current=false;modelGeneration.current++;modelAbort.current?.abort();operationAbort.current?.abort();window.removeEventListener('keydown',escape);};
  },[]);

  function editConnection(patch:Partial<SettingsForm>){
    modelGeneration.current++;modelAbort.current?.abort();setModelsBusy(false);setModels([]);setModelsMessage('接入信息已变化，请重新获取模型列表。');setMessage('');setForm(current=>({...current,...patch}));
  }

  async function save(){
    const controller=new AbortController();operationAbort.current=controller;setBusy(true);setMessage('');
    try{
      const value=await api('/api/v1/settings/model',{method:'PUT',headers:{'content-type':'application/json'},signal:controller.signal,body:JSON.stringify({...form,endpoint:endpoint(form.endpoint),...(form.apiKey.trim()?{apiKey:form.apiKey.trim()}:{apiKey:undefined})})}) as ModelSettings;
      if(!alive.current)return;
      setSaved(value);setForm(current=>({...current,providerId:value.providerId!,protocol:value.protocol!,endpoint:value.endpoint!,model:value.model!,apiKey:''}));setMessage(value.applied?'已保存并生效，后续请求将使用此配置。':value.applicationMessage??'配置已保存。');if(value.applied)onApplied?.();
    }catch(error){if(alive.current)setMessage(failure(error,'保存失败，请检查网络后重试。'));}
    finally{if(alive.current)setBusy(false);}
  }

  async function testConnection(){
    const controller=new AbortController();operationAbort.current=controller;setBusy(true);setMessage('正在测试当前连接…');
    try{
      const result=await api('/api/v1/settings/model:test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({providerId:form.providerId,protocol:form.protocol,endpoint:endpoint(form.endpoint),...(form.apiKey.trim()?{apiKey:form.apiKey.trim()}:{})}),signal:controller.signal}) as {ok:boolean;status:number|null;message:string};
      if(alive.current)setMessage(result.ok?'连接成功'+(result.status?`（HTTP ${result.status}）`:'')+'。':result.status===401||result.status===403?`认证未通过（HTTP ${result.status}），请检查当前接入的 API Key。`:result.status===404?'模型目录接口不存在（HTTP 404），可手动填写模型 ID。':result.message);
    }catch(error){if(alive.current)setMessage(failure(error,'测试失败，请检查当前地址、密钥或网络后重试。'));}
    finally{if(alive.current)setBusy(false);}
  }

  return <div className="modal-backdrop" onClick={onClose}><section className="modal" role="dialog" aria-modal="true" aria-label="设置" onClick={event=>event.stopPropagation()}>
    <div className="modal-head"><h2>设置</h2><button onClick={onClose} aria-label="关闭设置">关闭</button></div>
    <nav className="settings-nav" aria-label="设置分类">
      <button type="button" aria-pressed={section==='model'} onClick={()=>setSection('model')}>模型设置</button>
      <button type="button" aria-pressed={section==='mcp'} onClick={()=>setSection('mcp')}>MCP 服务</button>
    </nav>
    {section==='mcp'?<WorkbenchMcpSettings api={api}/>:<>
    <h3>模型接入</h3><p className="muted">选择接入服务和模型。保存后立即用于后续请求。</p>
    <label>Provider<input value={form.providerId} disabled={busy} onChange={event=>editConnection({providerId:event.target.value})} autoComplete="off" maxLength={64}/></label>
    <label>API 协议<select value={form.protocol} disabled={busy} onChange={event=>editConnection({protocol:event.target.value as ModelProtocol,apiKey:''})}>
      {modelProtocols.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
    </select></label>
    <p className="muted settings-key-hint">{protocolInfo.hint}</p>
    <label>Endpoint<input value={form.endpoint} disabled={busy} placeholder={protocolInfo.endpoint} onChange={event=>editConnection({endpoint:event.target.value})} autoComplete="off" inputMode="url" maxLength={500}/></label>
    <label>API Key<input type="password" value={form.apiKey} disabled={busy} placeholder={savedConnection&&saved?.hasApiKey?'已保存，留空保持不变':form.protocol==='ollama'?'本机 Ollama 可留空':'输入 API Key'} onChange={event=>editConnection({apiKey:event.target.value})} autoComplete="new-password" maxLength={500}/></label>
    <p className="muted settings-key-hint">密钥只保存在本机，不回显，也不写入数据库。</p>
    <label htmlFor="settings-model-choice">模型</label>
    <div className="settings-model-choice">
      <select id="settings-model-choice" value={manual?'$custom':form.model} disabled={busy} onChange={event=>{const value=event.target.value;setManual(value==='$custom');if(value!=='$custom')setForm(current=>({...current,model:value}));}}>
        {!models.includes(form.model)&&<option value={form.model}>{form.model}{saved?.model===form.model?'（当前配置）':''}</option>}
        {models.map(model=><option key={model} value={model}>{model}</option>)}
        <option value="$custom">手动输入模型 ID…</option>
      </select>
      <button disabled={busy||modelsBusy||!canProbe} onClick={()=>void discover(form)}>{modelsBusy?'获取中…':models.length?'刷新列表':'获取模型列表'}</button>
    </div>
    {manual&&<label>自定义模型 ID<input value={form.model} disabled={busy} onChange={event=>setForm(current=>({...current,model:event.target.value}))} autoComplete="off" maxLength={128} placeholder="填写服务商提供的模型 ID"/></label>}
    <p className="muted settings-model-hint" role="status" aria-label="模型列表状态">{modelsMessage||'获取此接入的可选模型，也可以选择手动输入。'}</p>
    <div className="actions"><button disabled={busy||!canProbe} onClick={()=>void testConnection()} title="测试当前填写的接入，无需先保存">测试连接</button><button className="primary" disabled={busy||!form.model.trim()} onClick={()=>void save()}>保存设置</button></div>
    {message&&<p role="status" aria-label="设置操作状态" className="settings-message">{message}</p>}
    <div className="settings-current"><span className={saved?.configured?'badge settings-connected':'badge'}>{saved?.configured?'已配置':'未配置'}</span><span>{saved?.model??'保存配置后即可使用'}{saved?.hasApiKey?' · 密钥已保存':''}</span></div>
    </>}
  </section></div>;
}
