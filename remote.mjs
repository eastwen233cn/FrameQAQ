import {quick} from './quick.mjs'
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {randomBytes,scrypt,timingSafeEqual,randomInt} from 'node:crypto'
import {promisify} from 'node:util'
import QR from './qr/index.js'
import {library} from './manager.mjs'
import {catalog} from './templates.mjs'
import {connectBackend} from './connection.mjs'
const token=()=>randomBytes(24).toString('hex'),derive=promisify(scrypt)
const page=readFileSync(new URL('./remote.html',import.meta.url),'utf8')
const day=86400000
const check=(ok,msg='参数无效')=>{if(!ok)throw Error(msg)}
function picture(text){
 const qr=new QR(0,1);qr.addData(text);qr.make()
 const n=qr.getModuleCount()
 let svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 '+(n+8)+' '+(n+8)+'"><rect x="-4" y="-4" width="100%" height="100%" fill="white"/>'
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(qr.isDark(i,j))svg+='<rect x="'+j+'" y="'+i+'" width="1" height="1"/>'
 return 'data:image/svg+xml;base64,'+Buffer.from(svg+'</svg>').toString('base64')
}
export function fieldsFor(nodes,advanced){
 const entries=[]
 for(const [id,{class_type:type,inputs:i,_meta}] of Object.entries(nodes)){
 const title=String(_meta?.title||type).slice(0,64)+' #'+id
 function add(k,label,min,max,step,sub){
 const value=sub?i[k][sub]:i[k]
 if(min==null?typeof value!=='string':!Number.isFinite(value))return
 entries.push({id,k,sub,label:label+' · '+title,value,min,max,step})
 }
 if(['CLIPTextEncode','CLIPTextEncodeSDXL','CLIPTextEncodeSDXLRefiner'].includes(type)){
 for(const k of ['text','text_g','text_l']){
 const neg=Object.values(nodes).some(x=>Array.isArray(x.inputs.negative)&&String(x.inputs.negative[0])===id)
 add(k,(neg?'反向提示词':'提示词')+(k==='text'?'':' '+k))
 }
 }
 if(!advanced)continue
 if(['KSampler','KSamplerAdvanced'].includes(type)){
 add('steps','步数',1,80,1);add('cfg','CFG',0,30,0.1)
 for(const k of ['seed','noise_seed'])add(k,'种子（-1 随机）',-1,Number.MAX_SAFE_INTEGER,1)
 }
 if(['EmptyLatentImage','EmptySD3LatentImage'].includes(type)){
 add('width','宽度',64,1536,8);add('height','高度',64,1536,8)
 }
 if(['LoraLoader','LoraLoaderModelOnly'].includes(type)){
 add('strength_model','模型强度 '+i.lora_name,-2,2,0.05)
 add('strength_clip','CLIP 强度 '+i.lora_name,-2,2,0.05)
 }
 if(type==='Power Lora Loader (rgthree)')for(const [k,v] of Object.entries(i))if(v?.lora){
 for(const sub of ['strength','strengthTwo'])add(k,v.lora+' · '+sub,-2,2,0.05,sub)
 }
 }
 return entries
}
export function assemble(flow,values){
 check(Array.isArray(values)&&values.length===flow.fields.length)
 const graph=structuredClone(flow.nodes)
 flow.fields.forEach(({id,k,sub,min,max,step,value},i)=>{
 let v=values[i]
 if(min==null)check(typeof v==='string'&&v.length<=12000,'提示词过长')
 else if(v!==value)check(Number.isFinite(v)&&v>=min&&v<=max&&(step<1||Number.isSafeInteger(v)&&v%step===0),'参数超出范围')
 if(sub)graph[id].inputs[k][sub]=v
 else graph[id].inputs[k]=v
 })
 for(const n of Object.values(graph))if(['KSampler','KSamplerAdvanced'].includes(n.class_type)){
 for(const k of ['seed','noise_seed'])if(n.inputs[k]===-1)n.inputs[k]=randomInt(4294967296)
 }
 return graph
}
export async function body(req){
 const chunks=[];let n=0
 for await(const b of req){n+=b.length;check(n<=256000,'请求过大');chunks.push(b)}
 return JSON.parse(Buffer.concat(chunks).toString()||'{}')
}
export function remoteService(base,port=8770,startQuick=quick){
 let quickRetryAt=0,instance=null,changing=false,pending=null,notice=''
 function close(x,msg=''){
 if(instance===x)instance=null
 clearTimeout(x.timer);x.sessions.clear();x.invite=null
 x.server.close();x.server.closeAllConnections()
 if(x.controller&&!x.controller.signal.aborted)x.controller.abort()
 notice=msg
 }
 async function flows(){
 const info=JSON.parse(await connectBackend(base))
 const spec=info.CheckpointLoaderSimple?.input?.required?.ckpt_name
 const models=Array.isArray(spec?.[0])?spec[0]:spec?.[1]?.options||[]
 return [...models.map((name,i)=>({id:'std:'+name,title:'标准 · '+name,model:name})),...library().map(x=>({id:'tpl:'+x.uid,title:x.title,source:x.id}))]
 }
 async function admin(data){
 const x=instance
 if(data.action==='list')return {items:(await flows()).map(({id,title})=>({id,title}))}
 if(data.action==='cancel'&&pending){pending.abort();return {}}
 if(data.action==='status')return x?{enabled:true,quick:!!x.controller,until:x.until,paired:!!x.invite&&x.invite.exp>Date.now(),url:x.url,count:x.flows.length,devices:[...x.sessions.values()].filter(d=>d.exp>Date.now()).map(({name,id,last})=>({name,id,last})) }:{enabled:false,starting:!!pending,quickRetryAt,notice}
 check(!changing,'操作进行中')
 if(data.action==='enable'){
 check(!x,'请先关闭原入口')
 const temp=data.mode==='quick'
 if(temp)check(Date.now()>=quickRetryAt,'HTTP 429 · 临时连接申请暂停中，请稍后再试。')
 if(temp)check(data.consent===true&&!data.password&&!data.user,'临时入口仅允许扫码，请确认使用说明')
 changing=true;notice=''
 if(temp){pending=new AbortController();notice='正在检查授权工作流…'}
 try{
 const u=temp?null:new URL(data.url)
 if(!temp){
 check(u.protocol==='https:'&&u.pathname==='/'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&u.hostname.includes('.'),'请输入专用 HTTPS 根域名，不带路径或端口')
 check(['ts','cf'].includes(data.mode)&& (data.mode==='ts'?u.hostname.endsWith('.ts.net'):data.protected===true),'请确认所选连接方式和访问保护')
 }
 const list=(await flows()).filter(f=>data.ids?.includes(f.id))
 check(list.length>0&&list.length<=200,'请选择 1 至 200 个可信工作流')
 const allowed=list.map(f=>{
 const nodes=f.model?standard(f.model):catalog(f.source).nodes
 return {id:token(),title:f.title,nodes,fields:fieldsFor(nodes,data.advanced===true)}
 })
 const state={controller:pending,url:u?.origin,flows:allowed,sessions:new Map(),tries:[],busy:0,authenticating:0}
 if(data.password||data.user){
 check(typeof data.user==='string'&&data.user.trim()&&data.user.length<=64&&typeof data.password==='string'&&data.password.length>=14&&data.password.length<=128,'请填写用户名和 14 至 128 位独立密码')
 state.salt=token();state.user=data.user.trim();state.hash=await derive(data.password,state.salt,64)
 }
 const server=state.server=http.createServer((req,res)=>handle(state,req,res))
 await new Promise((ok,no)=>{server.once('error',no);server.listen(temp?0:port,'127.0.0.1',ok)})
 if(temp){
 try{
 const ctrl=pending
 ctrl.signal.throwIfAborted()
 state.url=await startQuick(server.address().port,ctrl.signal,()=>{
 if(instance===state)close(state,'隧道已退出，远程授权已失效。')
 else if(!ctrl.signal.aborted)ctrl.abort()
 },msg=>{notice=msg})
 ctrl.signal.throwIfAborted()
 const duration=([1,4,8].includes(data.hours)?data.hours:1)*3600000
 state.until=Date.now()+duration
 state.timer=setTimeout(()=>close(state,'临时入口已到期并关闭。'),duration)
 }catch(e){
 if(e.message?.includes('HTTP 429')){
 quickRetryAt=Date.now()+300000
 e=new Error('Cloudflare 限流（HTTP 429）。Frame 已暂停申请，不会自动重试。倒计时结束后可手动再试，服务恢复时间由 Cloudflare 决定。')
 }
 close(state,'启动失败 · '+e.message);throw e}
 }
 instance=state;notice=''
 return {enabled:true,port:server.address().port}
 }catch(e){notice=e.message;throw e}finally{changing=false;pending=null}
 }
 check(x,'远程入口未开启')
 if(data.action==='disable'){close(x);return {}}
 if(data.action==='cancelInvite'){x.invite=null;return {}}
 if(data.action==='invite'){
 const key=token();x.invite={key,exp:Date.now()+120000}
 const link=x.url+'/#invite='+key
 return {img:picture(link),link}
 }
 if(data.action==='revoke'){
 for(const [k,d] of x.sessions)if(d.id===data.id)x.sessions.delete(k)
 return {}
 }
 throw Error('不支持的操作')
 }
 function standard(model){
 const graph=JSON.parse(readFileSync(new URL('examples/standard.json',import.meta.url)))
 for(const n of Object.values(graph)){
 if(n.class_type==='CheckpointLoaderSimple')n.inputs.ckpt_name=model
 if(n.class_type==='KSampler')n.inputs.seed=-1
 }
 return graph
 }
 async function handle(x,req,res){
 res.setHeader('Cache-Control','no-store, private')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Content-Type-Options','nosniff')
 const nonce=token()
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; connect-src 'self'; img-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
 const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
 try{
 if(instance!==x)return send({error:'入口尚未就绪'},503)
 const path=req.url
 if(path==='/'&&req.method==='GET'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(page.replace('<script>', '<script nonce="'+nonce+'">'))}
 if(req.method!=='POST'||req.headers.origin!==x.url||req.headers['x-frame-app']!=='1')return send({error:'请使用控制中心设置的 HTTPS 地址'},403)
 const data=await body(req)
 const sid=(req.headers.cookie||'').match(/(?:^|;\s*)__Host-frame=([a-f0-9]{48})(?:$|;)/)?.[1]
 const session=x.sessions.get(sid),live=()=>instance===x&&session&&session.exp>Date.now()&&x.sessions.has(sid)
 if(path==='/login'){
 const now=Date.now()
 x.tries=x.tries.filter(t=>now-t<60000)
 if((!x.controller&&x.tries.length>=10)||x.authenticating>=2)return send({error:'请稍后重试'},429)
 if(!x.controller)x.tries.push(now)
 if(data.invite&&x.invite?.key===data.invite&&x.invite.exp>now)x.invite=null
 else if(x.hash&&typeof data.password==='string'&&data.password.length<=128){
 x.authenticating++
 try{const hash=await derive(data.password,x.salt,64);check(timingSafeEqual(hash,x.hash)&&x.user===data.user,'登录失败')}finally{x.authenticating--}
 }else return send({error:'请重新扫码或检查账号密码'},401)
 check(instance===x)
 for(const [key,v] of x.sessions)if(v.exp<now)x.sessions.delete(key)
 check(x.sessions.size<16,'请先移除旧设备')
 const key=token()
 x.sessions.set(key,{name:String(data.name||'手机').slice(0,40),id:token(),last:now,exp:now+7*day,jobs:new Map(),files:new Map()})
 res.setHeader('Set-Cookie','__Host-frame='+key+'; Path=/; Max-Age=604800; Secure; HttpOnly; SameSite=Lax')
 return send({ok:true})
 }
 if(!live())return send({error:'请重新登录或扫码'},401)
 session.last=Date.now()
 if(path==='/logout'){x.sessions.delete(sid);res.setHeader('Set-Cookie','__Host-frame=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax');return send({})}
 if(path==='/list')return send({items:x.flows.map(({title,id})=>({title,id})),jobs:[...session.jobs].map(([key,v])=>({key,title:v.title}))})
 const flow=x.flows.find(f=>f.id===data.id)
 if(path==='/fields'&&flow)return send({fields:flow.fields.map(({id,k,sub,...v})=>v)})
 async function upstream(path,payload){
 const r=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(30000),...(payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})})
 check(r.ok&&live(),'后端暂不可用，请在电脑检查工作流和节点')
 return r
 }
 if(path==='/run'&&flow){
 const prompt=assemble(flow,data.values)
 check(x.busy<1,'正在提交，请稍后重试')
 x.busy++
 try{
 const q=await (await upstream('/queue')).json()
 check(q.queue_running.length+q.queue_pending.length<3,'电脑队列已有 3 项，请稍后重试')
 check(live())
 const r=await (await upstream('/prompt',{prompt})).json()
 check(typeof r.prompt_id==='string'&&/^[\w-]+$/.test(r.prompt_id))
 const key=token()
 session.jobs.set(key,{id:r.prompt_id,title:flow.title})
 if(session.jobs.size>30)session.jobs.delete(session.jobs.keys().next().value)
 return send({key})
 }finally{x.busy--}
 }
 const job=session.jobs.get(data.key)
 if(path==='/job'&&job){
 if(job.result)return send(job.result)
 const h=(await (await upstream('/history/'+job.id)).json())[job.id]
 if(!h)return send({pending:true})
 if(job.result)return send(job.result)
 const files=[]
 for(const out of Object.values(h.outputs||{}))for(const f of out.images||[]){
 if(f.type!=='output'||files.length>=12)continue
 const key=token()
 session.files.set(key,{filename:f.filename,subfolder:f.subfolder||'',type:'output'})
 if(session.files.size>360)session.files.delete(session.files.keys().next().value)
 files.push(key)
 }
 job.result={files}
 return send(job.result)
 }
 if(path==='/image'&&session.files.has(data.key)){
 const r=await upstream('/view?'+new URLSearchParams(session.files.get(data.key)))
 const b=Buffer.from(await r.arrayBuffer());check(live())
 const type=b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'png':b[0]===255&&b[1]===216?'jpeg':b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'?'webp':null
 check(type,'不支持的图片格式')
 res.setHeader('Content-Type','image/'+type);return res.end(b)
 }
 send({error:'无权访问或已过期'},404)
 }catch(e){if(!res.headersSent)send({error:e instanceof SyntaxError?'请求格式错误':e.message},400)}
 }
 return {admin,get enabled(){return !!instance||changing}}
}
