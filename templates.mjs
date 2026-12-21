import {existsSync,readFileSync} from 'node:fs'
import {join,basename,dirname,resolve} from 'node:path'
export function findSpec(dir){
 if(!dir)return ''
 const root=resolve(dir)
 const paths=[root,join(root,'ComfyUI')]
 if(basename(root).toLowerCase()==='comfyui'){
  const outer=dirname(root)
  if(existsSync(join(outer,'mobile_templates')))paths.push(outer)
 }
 return paths.find(path=>existsSync(join(path,'mobile_spec.json')))||''
}
export function specRoot(){
 const config=new URL('comfy-root.txt',import.meta.url)
 const dir=existsSync(config)?readFileSync(config,'utf8').trim():''
 if(!dir)return ''
 return findSpec(dir)
}
export function templates(index){
 const root=specRoot()
 const load=file=>JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
 if(!root)throw Error('missing root')
 const items=load(join(root,'mobile_spec.json')).workflows
 if(index===null)return items.map(w=>[w.group,w.cat,w.name||w.id].filter(Boolean).join(' · '))
 const w=items[Number(index)]
 if(!w||basename(w.template)!==w.template||!w.template.endsWith('.json'))throw Error('invalid template')
 return {nodes:load(join(root,'mobile_templates',w.template)),fields:w.fields||[]}
}

import {mkdirSync,writeFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
const home=fileURLToPath(new URL('./workflows/',import.meta.url))
function validate(data){
 const graph=data?.prompt?.class_type?data:data?.prompt??data
 if(!graph||Array.isArray(graph)||!Object.keys(graph).length||!Object.values(graph).every(n=>typeof n?.class_type==='string'&&n.inputs&&typeof n.inputs==='object'&&!Array.isArray(n.inputs)))throw Error('请选择 ComfyUI 导出的 API 格式 JSON，普通画布 JSON 不适用')
 return graph
}
function safe(s){
 s=String(s||'').trim()
 if(!s||s.length>96||/[\\/:*?"<>|\x00-\x1f]/.test(s)||s.endsWith('.')||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))throw Error('请使用简短有效的文件名与分类名')
 return s
}
export function add({name,group,data}){
 const graph=validate(data),dir=join(home,safe(group||'未分类'))
 mkdirSync(dir,{recursive:true})
 writeFileSync(join(dir,safe(name)+'.json'),JSON.stringify(graph),{flag:'wx'})
}
export function catalog(id){
 let list=[]
 try{list=templates(null).map((title,i)=>({title,id:String(i),group:title.split(' · ')[0]}))}catch{}
 if(id!==null&&/^\d+$/.test(id))return templates(id)
 mkdirSync(home,{recursive:true})
 function walk(dir,category=''){
 for(const f of readdirSync(dir,{withFileTypes:true})){
 const path=join(dir,f.name)
 if(f.isDirectory())walk(path,category?category+'/'+f.name:f.name)
 if(!f.isFile()||!f.name.toLowerCase().endsWith('.json'))continue
 const group=category||'未分类',title=group+' · '+f.name.slice(0,-5)
 list.push({group,title,path,id:'f'+createHash('sha256').update(category+'/'+f.name).digest('hex')})
 }
 }
 walk(home)
 if(id===null)return cleanList(list,item=>item.path?validate(JSON.parse(readFileSync(item.path,'utf8').replace(/^\uFEFF/,''))):templates(item.id).nodes)
 const file=list.find(x=>x.id===id)?.path
 if(!file)throw Error('missing')
 return {nodes:validate(JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))),fields:[]}
}

export function family(item,nodes){
 const names=[]
 for(const node of Object.values(nodes||{})){
  for(const [k,v] of Object.entries(node.inputs||{})){
   if(/^(unet_name|ckpt_name|diffusion_model|model_name)$/.test(k)&&typeof v==='string'&&!/lora/i.test(node.class_type))names.push(v)
  }
 }
 for(const name of [...names,item.group,item.title]){
  const hit=String(name).match(/anima(?!tion|ted)|moss|sd[ _-]?xl|flux|sd[ _-]?1[._-]5|qwen[ _-]?image/i)
  if(hit)return ({anima:'Anima',moss:'MOSS',sdxl:'SDXL',flux:'FLUX',sd15:'SD 1.5',qwenimage:'Qwen Image'})[hit[0].toLowerCase().replace(/[ ._-]/g,'')]
 }
 return item.group||'未分类'
}
function stable(x){
 if(Array.isArray(x))return x.map(stable)
 if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]))
 return x
}
export function cleanList(items,load){
 const seen=new Map(),result=[]
 for(const item of items){
  let graph
  try{graph=load(item)}catch{}
  const group=family(item,graph)
  const key=graph?createHash('sha256').update(JSON.stringify(stable(graph))).digest('hex'):null
  if(key&&seen.has(key)){
   seen.get(key).aliases.push({title:item.title,id:item.id})
   continue
  }
  const entry={uid:key||("invalid-"+item.id),group,title:item.title,id:item.id,aliases:[]}
  if(key)seen.set(key,entry)
  result.push(entry)
 }
 return result
}
