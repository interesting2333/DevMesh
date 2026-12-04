import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
type Order={id:number;status:string;amount:number};
function App(){
 const [items,setItems]=useState<Order[]>([]),[total,setTotal]=useState(0),[error,setError]=useState('');
 useEffect(()=>{fetch('/api/orders?page=1&pageSize=20',{headers:{authorization:'Bearer demo-a'}}).then(response=>{if(!response.ok)throw Error('读取失败');return response.json();}).then(body=>{setItems(body.items);setTotal(body.total);}).catch(()=>setError('订单读取失败'));},[]);
 return <main><h1>订单管理</h1><p>共 {total} 条订单</p>{error&&<p role="alert">{error}</p>}<table><thead><tr><th>编号</th><th>状态</th><th>金额</th></tr></thead><tbody>{items.map(item=><tr key={item.id}><td>{item.id}</td><td>{item.status}</td><td>{item.amount}</td></tr>)}</tbody></table></main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
