import {readFileSync,writeFileSync,renameSync,copyFileSync,existsSync} from 'node:fs'
import {catalog} from './templates.mjs'
import {connectBackend} from './connection.mjs'
const config=new URL('./frame-library.json',import.meta.url)
function read(){
 try{return JSON.parse(readFileSync(config,'utf8'))}
 catch(e){if(e.code==='ENOENT')return {};throw Error('无法读取 frame-library.json，请先检查文件内容')}
}
export function library(all=false){
 const map=read()
 return catalog(null).map(x=>{
 const settings=map[x.uid]||{}
 return {...x,original:x.title,family:x.group,...settings,aliases:[...x.aliases,{id:x.id,title:x.title},...(settings.previous||[])]}
 }).filter(x=>all||!x.hidden).sort((a,b)=>Number(!!b.pin)-Number(!!a.pin)||(a.order??100)-(b.order??100))
}
function save(x,data){
 const map=read(),s=map[x.uid]||{}
 const title=String(data.title??x.title).trim(),group=String(data.group??x.group).trim()
 const order=Number(data.order??x.order??100)
 if(!title||!group||title.length>240||group.length>100||!Number.isInteger(order)||order<0||order>9999)throw Error('请检查名称、分类和排序数值（0–9999）')
 if(x.title!==title)s.previous=[...(s.previous||[]),{id:x.id,title:x.title}]
 if(data.cover!==undefined){
 if(typeof data.cover!=='string'||data.cover.length>125000||data.cover&&!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data.cover))throw Error('请使用较小的封面')
 s.cover=data.cover
 }
 map[x.uid]={...s,title,group,order,pin:data.pin===undefined?!!x.pin:!!data.pin,hidden:data.hidden===undefined?!!x.hidden:!!data.hidden}
 persist(map)
}
function persist(map){
 if(existsSync(config))copyFileSync(config,new URL('./frame-library.previous.json',import.meta.url))
 const temp=new URL('./frame-library.tmp',import.meta.url)
 writeFileSync(temp,JSON.stringify(map,null,2))
 renameSync(temp,config)
}
export function inspect(nodes,info){
 const issues=new Set()
 for(const [id,n] of Object.entries(nodes)){
 const meta=info[n.class_type]
 if(!meta){issues.add('#'+id+' 缺少节点 '+n.class_type);continue}
 for(const [field,val] of Object.entries(n.inputs)){
 if(typeof val!=='string'||!val||!/(ckpt|unet|lora|vae|clip|control_net|model)_name\d*$/i.test(field))continue
 const spec=meta.input?.required?.[field]??meta.input?.optional?.[field]
 const choices=Array.isArray(spec?.[0])?spec[0]:spec?.[1]?.options
 if(choices?.length>=0&&!choices.includes(val))issues.add('#'+id+' 模型列表中未找到 '+val)
 }
 }
 return [...issues]
}
export async function manage(data,base){
 const items=library(true)
 if(!data.action)return {items}
 if(data.action==='audit'){
 const info=JSON.parse(await connectBackend(base))
 const warnings=[]
 for(const item of items.filter(i=>!i.hidden)){
 try{
 const issues=inspect(catalog(item.id).nodes,info)
 if(issues.length)warnings.push({uid:item.uid,title:item.title,issues})
 }catch{warnings.push({uid:item.uid,title:item.title,issues:['无法解析工作流']})}
 }
 return {warnings,total:items.filter(x=>!x.hidden).length}
 }
 const x=items.find(i=>i.uid===data.uid)
 if(!x)throw Error('工作流已变化，请刷新')
 if(data.action==='move'){
 const target=items.find(i=>i.uid===data.target)
 if(!target||!!target.pin!==!!x.pin||!!x.hidden!==!!target.hidden)throw Error('请在同一置顶状态的列表内拖动')
 const map=read(),arr=items.filter(i=>i!==x)
 arr.splice(items.indexOf(target),0,x)
 arr.forEach((v,i)=>map[v.uid]={...map[v.uid],order:i+1})
 persist(map)
 return {items:library(true),result:'顺序已更新'}
 }
 if(data.action==='save'){
 save(x,data)
 return {items:library(true),result:'已保存，在手机工作流抽屉点「刷新列表」同步。'}
 }
 const {nodes}=catalog(x.id)
 if(data.action==='export')return {nodes}
 if(data.action==='check'){
 const info=JSON.parse(await connectBackend(base,true))
 return {issues:inspect(nodes,info)}
 }
 throw Error('未知操作')
}

export function renameFlow({uid,previous,title}){
 const rows=library(),item=rows.find(x=>x.uid===uid)
 if(!item||item.title!==previous)throw Error('工作流已变更，请刷新工作流列表后重试')
 const next=typeof title==='string'?title.trim():''
 if(!next||next.length>240||/[\x00-\x1f]/.test(next))throw Error('请输入 1 至 240 个字符的名称')
 if(next!==item.title&&rows.some(x=>x.uid!==uid&&x.title===next))throw Error('已有同名工作流，请换个名称')
 if(next!==item.title)save(item,{title:next})
 return {title:next}
}
