import {catalog} from './templates.mjs'
let pending,cache,updated=0,stats={ready:false,message:'正在连接 ComfyUI…'}
export const snapshot=()=>stats
function count(info,type,key){
 const spec=info[type]?.input?.required?.[key]
 return (Array.isArray(spec?.[0])?spec[0]:spec?.[1]?.options||[]).length
}
export function connectBackend(base,force=false){
 if(pending)return pending
 if(!force&&cache&&Date.now()-updated<60000)return Promise.resolve(cache)
 stats={ready:false,message:'正在读取模型和工作流…'}
 pending=(async()=>{
 try{
 const response=await fetch(base+'/object_info',{signal:AbortSignal.timeout(60000)})
 if(!response.ok)throw Error('HTTP '+response.status)
 const info=await response.json()
 if(!info.KSampler?.input)throw Error('未读到 KSampler 节点')
 const models=count(info,'CheckpointLoaderSimple','ckpt_name')
 const unets=count(info,'UNETLoader','unet_name')
 const loras=count(info,'LoraLoader','lora_name')
 let workflows
 try{workflows=catalog(null).length}catch{workflows='读取失败'}
 stats={ready:true,models,unets,loras,workflows,message:'已连接 · '+models+' 个 Checkpoint · '+unets+' 个底模 · '+loras+' 个 LoRA · 工作流 '+workflows}
 cache=Buffer.from(JSON.stringify(info));updated=Date.now()
 return cache
 }catch(e){
 cache=null
 stats={ready:false,message:'等待 '+base+' · '+(e.cause?.code||e.message)+' · 自动重试中'}
 throw e
 }finally{pending=null}
 })()
 return pending
}
export function startBackend(base){
 const check=()=>connectBackend(base).catch(()=>{})
 check();setInterval(check,5000).unref()
}
