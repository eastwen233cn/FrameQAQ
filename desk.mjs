import {body as remoteBody} from './remote.mjs'
import {convertCanvas} from './studio.mjs'
import {manage} from './manager.mjs'
import {connectBackend,snapshot} from './connection.mjs'
import {networkInterfaces} from 'node:os'
import {readdir,stat} from 'node:fs/promises'
import {resolve} from 'node:path'
import {add,specRoot,findSpec} from './templates.mjs'
export const hits=[]
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {statSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join,dirname,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isIPv4} from 'node:net'
import {codes} from './launch.mjs'
import {randomBytes} from 'node:crypto'
const root=dirname(fileURLToPath(import.meta.url)),sys=join(process.env.SystemRoot||'C:/Windows','System32')
const run=(app,args)=>promisify(execFile)(join(sys,app+'.exe'),args,{windowsHide:true,encoding:'buffer',timeout:120000})
const config=join(root,'comfy-root.txt')
const read=()=>readFileSync(config,'utf8').trim()
const candidates=()=>[dirname(root),join(dirname(root),'ComfyUI_windows_portable'),join(dirname(root),'ComfyUI')].filter(p=>existsSync(join(p,'ComfyUI/main.py'))||existsSync(join(p,'main.py')))
export const admin=randomBytes(24).toString('hex')
export const seen=new Map()
export function gateways(text){
 const map=new Map()
 for(const line of text.split(/\r?\n/)){
 const [a,b,g,i]=line.trim().split(/\s+/)
 if(a==='0.0.0.0'&&a===b&&isIPv4(i)&&isIPv4(g)&&g!==a)map.set(i,g)
 }
 return map
}
async function cards(key,port){
 let gw=new Map()
 try{gw=gateways((await run('route',['print','-4'])).stdout.toString())}catch{}
 let list=[]
 try{list=codes(port,key)}catch{}
 return list.map(c=>({...c,gw:gw.get(new URL(c.url).hostname)})).sort((a,b)=>Number(!!b.gw)-Number(!!a.gw))
}
async function status(base){
 let gpu='',ready=false
 try{const s=await (await fetch(base+'/system_stats',{signal:AbortSignal.timeout(2000)})).json()
 ready=!!s.system;gpu=s.devices?.[0]?.name||''}catch{}
 return {gpu,ready,base,nodeVersion:process.versions.node,root:read(),clients:[...seen].map(([ip,t])=>ip+' · '+Math.floor((Date.now()-t)/1000)+' 秒前')}
}
export async function desk(req,res,u,key,base,port,life,personal){
 const local=req.socket.remoteAddress==='127.0.0.1'&&req.headers.host==='127.0.0.1:'+port
 res.setHeader('X-Frame-Options','DENY')
 if(!local){res.writeHead(403);return res.end()}
 if(u.pathname==='/desk'){res.setHeader('Content-Type','text/html;charset=utf-8');const ui=readFileSync(join(root,'index.html'),'utf8').match(/<meta name="frame-ui" content="([A-Za-z0-9.-]+)">/)?.[1]||'旧版'
 return res.end(readFileSync(join(root,'desk.html'),'utf8').replace('界面 B02','界面 '+ui))}
 if(req.headers['x-control']!==admin||req.method!=='POST'){res.writeHead(403);return res.end()}
 const action=u.pathname.slice(6)
 const reply=data=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))}
 try{
 if(action==='remote'){
 try{const result=await personal.admin(await remoteBody(req));life.touch();return reply(result)}
 catch(e){return reply({problem:e.code==='EADDRINUSE'?'8770 端口已占用，请关闭冲突程序。':e.code==='ERR_INVALID_URL'?'请输入正确的 HTTPS 根地址。':e.message})}
 }
 if(action==='manage'){
 let text='';req.setEncoding('utf8')
 for await(const part of req){text+=part;if(text.length>150000)throw Error('参数太长')}
 try{return reply(await manage(JSON.parse(text||'{}'),base))}catch(e){return reply({problem:e.message})}
 }
 if(action==='connect'){
 connectBackend(base,true).catch(()=>{})
 return reply({})
 }
 if(action==='auto'){
 const enabled=u.searchParams.get('enabled')==='1'
 writeFileSync(join(root,'auto-exit.txt'),enabled?'1':'0')
 life.setAutomatic(enabled)
 return reply({msg:enabled?'全部页面断开且队列空闲约一分钟后退出 Frame。':'关闭网页后继续提供手机服务。'})
 }
 if(action==='exitInfo'){
 let tasks=null
 try{
 const q=await (await fetch(base+'/queue',{signal:AbortSignal.timeout(2400)})).json()
 if(Array.isArray(q.queue_running)&&Array.isArray(q.queue_pending))tasks=q.queue_running.length+q.queue_pending.length
 }catch{}
 return reply({tasks,remote:personal.enabled})
 }
 if(action==='status'){
 let flowHint=''
 if(snapshot().workflows===0){
 try{
 const dir=specRoot()
 flowHint=!read()?'尚未设置 ComfyUI 目录。':!dir?'未找到模板清单。请在下方浏览整合包，检查 mobile_spec.json 与 mobile_templates 是否在同一层。':'找到了 mobile_spec.json，但工作流清单为空或无法解析。'
 }catch{flowHint='无法读取工作流配置，请检查目录权限。'}
 }
 let addresses=null
 try{addresses=Object.values(networkInterfaces()).flat().filter(x=>x.family==='IPv4'&&!x.internal).map(x=>x.address)}catch{}
 return reply({...await status(base),hits,addresses,flowHint,templateDir:specRoot(),build:"polish1",automatic:life.automatic,connection:snapshot()})
}
 if(action==='import'){
 let text='';req.setEncoding('utf8')
 for await(const chunk of req){text+=chunk;if(text.length>3500000)throw Error('文件过大')}
 try{
 const input=JSON.parse(text)
 if(Array.isArray(input.data?.nodes))input.data=convertCanvas(input.data,JSON.parse(await connectBackend(base)))
 add(input)
 }catch(e){return reply({msg:e.code==='EEXIST'?'已存在同名工作流，请更换名称':e.message})}
 connectBackend(base,true).catch(()=>{});return reply({msg:'已导入。请在创作页点「重新连接」加载工作流。'})
 }
 if(action==='cards'){
 const list=await cards(key,port)
 await Promise.all(list.map(async c=>{
 try{c.ok=(await (await fetch(c.url+'ping',{signal:AbortSignal.timeout(2200)})).text()).includes('手机已连到 Frame')}catch{c.ok=false}
 for(let i=hits.length-1;i>=0;i--)if(hits[i].ip===new URL(c.url).hostname&&hits[i].path==='/ping')hits.splice(i,1)
 }))
 return reply({cards:list,key})
 }
 if(action==='stop'){reply({});setTimeout(()=>process.exit(0),250);return}
 if(action==='detect'){
 const found=candidates()
 if(!found.length)return reply({msg:'未在相邻目录发现 ComfyUI，请用手动选择目录。'})
 return reply({paths:found})
 }
 if(action==='selectDetected'){
 const path=u.searchParams.get('path')
 if(!candidates().includes(path))throw Error('目录已变化，请重新检测')
 writeFileSync(config,path);connectBackend(base,true).catch(()=>{})
 return reply({msg:'目录已保存，下次启动 Frame 生效。'})
 }
 if(action==='folder'){
 const {path}=await remoteBody(req)
 if(!path){
 const disks=process.platform==='win32'?Array.from('CDEFGHIJKLMNOPQRSTUVWXYZAB',c=>c+':\\'):['/']
 const roots=await Promise.all(disks.map(async d=>{try{return (await stat(d)).isDirectory()?d:null}catch{return null}}))
 return reply({dirs:roots.filter(Boolean)})
 }
 if(typeof path!=='string'||!isAbsolute(path)||/[\x00-\x1f]/.test(path)||(process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(path)))return reply({msg:'请选择本机目录。'})
 const dir=resolve(path)
 try{
 const children=await readdir(dir,{withFileTypes:true})
 const dirs=children.filter(x=>x.isDirectory()&&!x.isSymbolicLink()).map(x=>x.name).sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true}))
 return reply({path:dir,parent:dirname(dir)===dir?'':dirname(dir),dirs:dirs.map(n=>join(dir,n)),spec:findSpec(dir),standard:existsSync(join(dir,'user','default','workflows'))})
 }catch{return reply({msg:'无法浏览此目录，请检查路径和读取权限，或返回磁盘列表。'})}
 }
 if(action==='saveRoot'){
 const data=await remoteBody(req)
 const p=typeof data?.path==='string'?data.path.trim().replace(/^"(.+)"$/,'$1'):''
 if(!isAbsolute(p)||/[\x00-\x1f"]/.test(p)||(process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(p)))return reply({msg:'请粘贴含盘符的本机完整目录路径。'})
 const file=name=>statSync(join(p,name),{throwIfNoEntry:false})?.isFile()
 const spec=findSpec(p)
 if(!spec&&!file('main.py')&&!file('ComfyUI/main.py'))return reply({msg:'未找到 mobile_spec.json 或 ComfyUI 的 main.py，请检查所选目录。原配置未更改。'})
 writeFileSync(config,p)
 connectBackend(base,true).catch(()=>{})
 return reply({saved:true,path:p,msg:spec?'已保存并开始刷新工作流。创作页请刷新后查看。':'已保存 ComfyUI 目录。未发现 mobile_spec.json，请核对旧模板库位置。'})
 }
 if(action==='allow'||action==='remove'){
 const args=['//nologo',join(root,'system.vbs'),action,String(port)]
 if(action==='allow'){
 const ip=u.searchParams.get('ip')
 const c=(await cards(key,port)).find(x=>new URL(x.url).hostname===ip)
 if(!c?.gw||c.gw!==u.searchParams.get('gw'))throw Error('网络有变化，请刷新二维码')
 if(!(await (await fetch(c.url+'ping',{signal:AbortSignal.timeout(3000)})).text()).includes('手机已连到 Frame'))throw Error('本机热点地址测试失败')
 args.push(ip,c.gw,process.execPath)
 }
 await run('cscript',args)
 return reply({msg:'已请求 Windows 授权。完成后请用手机重新扫码，结果以实际连接为准。'})
 }
 throw Error('未知操作')
 }catch(e){reply({msg:e.code?'操作未完成，请检查 Windows 是否允许此操作。':e.message})}
}
