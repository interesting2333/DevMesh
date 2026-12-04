import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {KeyboardEvent} from 'react';
import type {ConversationModelSelection,ModelProtocol} from '@devmesh/contracts';
import {WorkbenchIcon as Icon} from './workbench-icons.js';

type Connection={configured:boolean;providerId:string|null;protocol:ModelProtocol|null;endpoint:string|null;model:string|null;connectionRevision:string|null};
type Api=(path:string,init?:RequestInit)=>Promise<unknown>;
export function ConversationModels({api,value,disabled,version,onChange,onSettings}:{api:Api;value:ConversationModelSelection|null|undefined;disabled:boolean;version:number;onChange:(value:ConversationModelSelection|null)=>void;onSettings:()=>void}){
 const [connection,setConnection]=useState<Connection|null>(null),[models,setModels]=useState<string[]>([]),[busy,setBusy]=useState(true),[problem,setProblem]=useState(''),[open,setOpen]=useState(false),[query,setQuery]=useState('');
 const trigger=useRef<HTMLButtonElement|null>(null),menu=useRef<HTMLDivElement|null>(null),search=useRef<HTMLInputElement|null>(null),generation=useRef(0),popup=useId();
 const [position,setPosition]=useState({left:12,top:12,maxHeight:360});
 async function load(){
  const token=++generation.current;setBusy(true);setProblem('');setModels([]);
  try{
   const saved=await api('/api/v1/settings/model') as Connection;if(token!==generation.current)return;setConnection(saved);
   if(!saved.configured)return;
   const result=await api('/api/v1/settings/model:models',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({providerId:saved.providerId,protocol:saved.protocol,endpoint:saved.endpoint})}) as {ok:boolean;models:string[];message:string};
   if(token!==generation.current)return;setModels(result.models);if(!result.ok||!result.models.length)setProblem(result.message);
  }catch{if(token===generation.current)setProblem('模型列表暂时无法读取，可以重试或打开设置。');}
  finally{if(token===generation.current)setBusy(false);}
 }
 useEffect(()=>{void load();return()=>{generation.current++;};},[version]);
 useEffect(()=>{if(disabled)setOpen(false);},[disabled]);
 function close(focus=false){setOpen(false);if(focus)trigger.current?.focus();}
 useLayoutEffect(()=>{if(!open)return;
  const measure=()=>{if(!trigger.current||!menu.current)return;const rect=trigger.current.getBoundingClientRect(),width=Math.min(320,innerWidth-24),available=Math.max(96,rect.top-20),height=Math.min(menu.current.scrollHeight,available,360);setPosition({left:Math.max(12,Math.min(rect.right-width,innerWidth-width-12)),top:Math.max(12,rect.top-height-8),maxHeight:Math.min(available,360)});};
  measure();const observer=new ResizeObserver(measure);if(menu.current)observer.observe(menu.current);window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);
  return()=>{observer.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);};
 },[open,busy,models.length,problem,query]);
 useEffect(()=>{if(!open)return;const outside=(event:PointerEvent)=>{if(!trigger.current?.contains(event.target as Node)&&!menu.current?.contains(event.target as Node))close();};document.addEventListener('pointerdown',outside,true);if(matchMedia('(min-width:641px)').matches)search.current?.focus();return()=>document.removeEventListener('pointerdown',outside,true);},[open]);
 const selected=value?.model??connection?.model??'选择模型',filtered=models.filter(model=>model.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())),stale=!!value&&value.connectionRevision!==connection?.connectionRevision;
 function choose(model:string|null){if(disabled||!connection?.configured||!connection.connectionRevision)return;onChange(model===null?null:{model,connectionRevision:connection.connectionRevision});close(true);}
 function keyboard(event:KeyboardEvent){
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);return;}
  if(event.key==='Enter'&&event.target===search.current){event.preventDefault();if(filtered[0])choose(filtered[0]);return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  if(event.target===search.current&&['Home','End'].includes(event.key))return;
  event.preventDefault();const options=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role=option]')??[]);if(!options.length)return;const at=options.indexOf(document.activeElement as HTMLButtonElement),next=event.key==='Home'?0:event.key==='End'?options.length-1:(at+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;options[next]?.focus();
 }
 return <><button type="button" ref={trigger} className="conversation-model-trigger" role="combobox" aria-label="对话模型" aria-haspopup="dialog" aria-expanded={open} aria-controls={open?popup:undefined} title={selected} disabled={disabled} onClick={()=>{setQuery('');setOpen(!open);}} onKeyDown={event=>{if(open){keyboard(event);return;}if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setOpen(true);}}}><Icon name="mesh"/><span>{selected}</span><Icon name="chevron"/></button>
 {open&&createPortal(<div id={popup} ref={menu} className="conversation-model-popover" role="dialog" aria-label="选择对话模型" style={position} onKeyDown={keyboard} onBlur={event=>{if(!menu.current?.contains(event.relatedTarget as Node)&&event.relatedTarget!==trigger.current)close();}}>
  <div className="model-picker-heading"><span>选择模型</span><button type="button" className="icon-button" aria-label="刷新模型列表" disabled={busy} onClick={()=>void load()}><Icon name="refresh"/></button></div>
  {connection?.configured?<><label className="model-picker-search"><Icon name="search"/><input ref={search} aria-label="搜索模型" value={query} onChange={event=>setQuery(event.target.value)} placeholder="搜索模型" autoComplete="off"/></label><p className="model-picker-provider">{connection.providerId}</p><div role="listbox" aria-label="可用模型">
   {!query&&<button type="button" role="option" aria-selected={!value} onClick={()=>choose(null)}><span>跟随默认<span className="model-picker-default">{connection.model}</span></span>{!value&&<Icon name="check"/>}</button>}
   {filtered.map(model=><button type="button" role="option" key={model} aria-selected={!stale&&value?.model===model} onClick={()=>choose(model)} title={model}><span>{model}</span>{!stale&&value?.model===model&&<Icon name="check"/>}</button>)}
  </div>{busy&&<p className="model-picker-status" role="status">正在读取模型…</p>}{!busy&&!problem&&!filtered.length&&<p className="model-picker-status">没有匹配的模型</p>}{stale&&<p className="model-picker-status" role="status">接入配置已变化，请重新选择模型。</p>}</>:<p className="model-picker-status">{busy?'正在读取模型…':'先在设置中添加模型接入。'}</p>}
  {problem&&<p className="model-picker-status" role="status">{problem}</p>}<button type="button" className="model-picker-settings" onClick={()=>{close();onSettings();}}>模型设置<Icon name="arrow"/></button>
 </div>,document.body)}</>;
}
