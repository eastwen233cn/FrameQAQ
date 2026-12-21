import {randomUUID} from 'node:crypto'
import {readFileSync,realpathSync,statSync} from 'node:fs'
import {resolve,join,relative,isAbsolute,sep} from 'node:path'
import {connectBackend} from './connection.mjs'

export function metadata(data){
 const sources=[data,data.modelVersion,data.model,data.civitai].filter(Boolean)
 const words=sources.flatMap(d=>[d.trainedWords,d.triggerWords,d.activationText,d['activation text'],d.trigger_words].flat()).filter(v=>typeof v==='string'&&v.trim()).map(v=>v.trim())
 return {words:[...new Set(words)].join(', ').slice(0,2500),base:String(sources.find(x=>x.baseModel)?.baseModel||'').slice(0,100)}
}
export function localLora(root,name){
 if(!root||!name||name.includes('\0')||name.includes(':')||name.split(/[\\/]/).includes('..'))return {}
 const file=name.replaceAll('\\','/').replace(/\.(safetensors|pt|bin|ckpt)$/i,'')
 for(const dir of [join(root,'ComfyUI','models','loras'),join(root,'models','loras')]){
 let base
 try{base=realpathSync(dir)}catch{continue}
 const item=(suffix,max)=>{
 try{
 const path=realpathSync(resolve(base,file+suffix)),rel=relative(base,path)
 if(isAbsolute(rel)||rel.startsWith('..'+sep)||rel==='..')return
 const st=statSync(path)
 if(st.isFile()&&st.size<=max)return path
 }catch{}
 }
 const meta={}
 for(const ext of ['.civitai.info','.metadata.json','.json','.cm-info.json']){
 const path=item(ext,1500000)
 if(path)try{
 const m=metadata(JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')))
 if(m.words&&!meta.words)meta.words=m.words
 if(m.base&&!meta.base)meta.base=m.base
 }catch{}
 }
 for(const ext of ['.preview.webp','.preview.png','.preview.jpg','.preview.jpeg','.webp','.png','.jpg','.jpeg']){
 const path=item(ext,12*1024*1024)
 if(path){meta.image=path;break}
 }
 if(Object.keys(meta).length)return meta
 }
 return {}
}
export function convertCanvas(data,info){
 if(!Array.isArray(data?.nodes)||!Array.isArray(data.links))return data
 const links=new Map(data.links.map(l=>Array.isArray(l)?[l[0],[String(l[1]),l[2]]]:[l.id,[String(l.origin_id),l.origin_slot]]))
 const graph=Object.create(null)
 for(const n of data.nodes){
 if(['Note','MarkdownNote'].includes(n.type)||n.mode===2)continue
 const meta=info[n.type]
 if(!meta||n.mode===4||n.type==='Reroute')throw Error('请将含 '+n.type+' 或旁路的画布导出为 API 格式')
 const id=String(n.id),inputs=Object.create(null)
 const widgets=n.widgets_values??[]
 if(!Array.isArray(widgets))throw Error('非标准控件，请改用 API 格式')
 const sockets=new Map((n.inputs||[]).map(x=>[x.name,x]))
 let pos=0
 for(const part of ['required','optional']){
 const fields=meta.input?.[part]||{}
 for(const k of meta.input_order?.[part]||Object.keys(fields)){
 const [type,opts]=fields[k]||[],socket=sockets.get(k)
 const widget=(!opts?.forceInput&&(!socket||socket.widget)&&(Array.isArray(type)||['INT','FLOAT','BOOLEAN','STRING','COMBO'].includes(type)))
 if(socket?.link!=null){
 const ref=links.get(socket.link)
 if(!ref)throw Error('连线缺失，请导出 API 格式')
 inputs[k]=ref
 }
 if(widget){
 const v=widgets[pos++]
 if(socket?.link==null){
 if(v!==undefined)inputs[k]=v
 else if(opts?.default!==undefined)inputs[k]=opts.default
 }
 if((k==='seed'||k==='noise_seed'||opts?.control_after_generate)&&['randomize','fixed','increment','decrement'].includes(widgets[pos]))pos++
 if(k==='image'&&['image','upload'].includes(widgets[pos]))pos++
 }
 if(part==='required'&&inputs[k]===undefined)throw Error(n.type+' 的 '+k+' 无法自动映射，请导出 API 格式')
 }
 }
 if(widgets.length>pos||[...sockets.values()].some(s=>s.link!=null&&!Object.hasOwn(inputs,s.name)))throw Error(n.type+' 含扩展控件，请导出 API 格式')
 graph[id]={class_type:n.type,inputs,_meta:{title:n.title||n.type}}
 }
 for(const n of Object.values(graph))for(const v of Object.values(n.inputs))if(Array.isArray(v)&&!graph[v[0]])throw Error('存在失效连线，请导出 API 格式')
 return graph
}
export function studio(base){
 const jobs=new Map(),client=randomUUID()
 let ws,active=null,lastInfo,knownLoras
 function socket(){
 if(typeof WebSocket==='undefined'||ws&&ws.readyState<2)return
 try{
 ws=new WebSocket(base.replace(/^http/,'ws')+'/ws?clientId='+client)
 ws.binaryType='arraybuffer'
 ws.onclose=()=>{active=null}
 ws.onerror=()=>{}
 ws.onmessage=e=>{
 try{
 if(typeof e.data==='string'){
 const {type,data}=JSON.parse(e.data)
 if(!data)return
 if(type==='execution_start'||type==='executing')active=data.node===null?null:data.prompt_id
 const job=jobs.get(data.prompt_id)
 if(!job)return
 if(type==='progress')job.step=[data.value,data.max]
 if(type==='execution_error'||type==='execution_interrupted')job.error=data.exception_message||'任务已中断'
 if(type==='execution_success'||type==='execution_error'||type==='execution_interrupted')active=null
 }else{
 const a=Buffer.from(e.data),job=jobs.get(active)
 if(job&&a.length>10&&a.length<4000000&&a.readUInt32BE(0)===1){
 job.preview=a.subarray(8);job.rev++
 }
 }
 }catch{}
 }
 }catch{}
 }
 async function upstream(path,body){
 const r=await fetch(base+path,{signal:AbortSignal.timeout(30000),...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
 if(!r.ok)throw Error('ComfyUI '+r.status+' '+(await r.text()).slice(0,650))
 return r
 }
 return async function route(req,res,u){
 const path=u.pathname
 if(!['/submit','/job','/stop-job','/preview','/upload','/lora-info','/lora-cover'].includes(path))return false
 const json=data=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))}
 try{
 const write=['/submit','/upload','/stop-job'].includes(path)
 if(req.method!==(write?'POST':'GET'))throw Error('方法不支持')
 let size=0,chunks=[]
 if(write)for await(const chunk of req){
 size+=chunk.length
 if(size>(path==='/upload'?16000000:4000000))throw Error('请求过大')
 chunks.push(chunk)
 }
 if(path==='/upload'){
 const b=Buffer.concat(chunks)
 const ext=b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'png':b[0]===255&&b[1]===216?'jpg':b.toString('ascii',8,12)==='WEBP'?'webp':''
 if(!ext)throw Error('请选择 PNG、JPEG 或 WebP 图片')
 const fd=new FormData()
 fd.append('image',new Blob([b],{type:'image/'+(ext==='jpg'?'jpeg':ext)}),'Frame-'+randomUUID()+'.'+ext)
 const r=await fetch(base+'/upload/image',{method:'POST',body:fd,signal:AbortSignal.timeout(60000)})
 if(!r.ok)throw Error('上传失败 '+r.status)
 const x=await r.json()
 json({name:x.subfolder?x.subfolder+'/'+x.name:x.name})
 }else if(path.startsWith('/lora-')){
 const name=u.searchParams.get('name')
 const buf=await connectBackend(base)
 if(lastInfo!==buf){
 const info=JSON.parse(buf)
 const s=info.LoraLoader?.input?.required?.lora_name
 knownLoras=new Set(Array.isArray(s?.[0])?s[0]:s?.[1]?.options||[]);lastInfo=buf
 }
 if(!knownLoras.has(name))throw Error('未登记的 LoRA')
 const root=readFileSync(new URL('comfy-root.txt',import.meta.url),'utf8').trim()
 const {image,...details}=localLora(root,name)
 if(path==='/lora-info')json({...details,cover:!!image})
 else if(image){res.setHeader('Content-Type','application/octet-stream');res.end(readFileSync(image))}
 else throw Error('没有封面')
 }else if(path==='/submit'){
 socket()
 if(ws?.readyState===0)await new Promise(done=>{
 const timer=setTimeout(done,400)
 ws.addEventListener('open',()=>{clearTimeout(timer);done()},{once:true})
 })
 const {prompt}=JSON.parse(Buffer.concat(chunks).toString())
 if(!prompt||!Object.keys(prompt).length)throw Error('空工作流')
 const data=await (await upstream('/prompt',{prompt,client_id:client})).json()
 if(!data.prompt_id)throw Error('未返回任务编号')
 jobs.set(data.prompt_id,{rev:0})
 if(jobs.size>256)jobs.delete(jobs.keys().next().value)
 json({id:data.prompt_id})
 }else{
 const id=u.searchParams.get('id'),job=jobs.get(id)
 if(!job){res.writeHead(404);res.end('任务不在本次 Frame 会话中');return true}
 if(path==='/preview'){
 if(!job.preview)throw Error('暂无预览')
 res.setHeader('Content-Type','application/octet-stream');res.end(job.preview)
 }else{
 const queue=await (await upstream('/queue')).json()
 const running=queue.queue_running||[],position=(queue.queue_pending||[]).findIndex(x=>x[1]===id)
 const busy=running.some(x=>x[1]===id)
 if(path==='/stop-job'){
 if(position>=0){await upstream('/queue',{delete:[id]});job.error='已移出队列'}
 else if(busy&&running.length===1)await upstream('/interrupt',{prompt_id:id})
 else throw Error('任务状态已变化，未执行中断')
 json({ok:true})
 }else if(busy||position>=0)json({state:busy?'running':'waiting',position:position+1,step:job.step,rev:job.rev})
 else{
 const h=(await (await upstream('/history/'+encodeURIComponent(id))).json())[id]
 const imgs=Object.values(h?.outputs||{}).flatMap(o=>o.images||[])
 const files=imgs.some(f=>f.type==='output')?imgs.filter(f=>f.type==='output'):imgs
 const error=job.error||h?.status?.messages?.find(x=>x[0]==='execution_error')?.[1]?.exception_message
 if(files.length||error||h?.status?.completed||h?.status?.status_str==='error'){
 delete job.preview
 json({state:error||!files.length?'error':'done',files,error:error||(!files.length?'工作流未输出图片':undefined)})
 }else json({state:'checking'})
 }
 }
 }
 }catch(e){res.writeHead(400);res.end(e.message)}
 return true
 }
}
