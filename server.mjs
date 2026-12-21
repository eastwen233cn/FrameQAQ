import {remoteService} from './remote.mjs'
import {shared} from './shared.mjs'
const syncRoute=shared()
import {studio} from './studio.mjs'
import {library,renameFlow} from './manager.mjs'
import {startBackend,connectBackend} from './connection.mjs'
import {lifecycle,reopen} from './lifecycle.mjs'
import {desk,admin,seen,hits} from './desk.mjs'
import {catalog} from './templates.mjs'
import {codes,launch} from './launch.mjs'
import http from 'node:http'
import {readFileSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {networkInterfaces} from 'node:os'
let port=8765
const key=randomBytes(18).toString('hex'), lan=process.argv.includes('--lan')
for(const [name,value] of [['comfy-port.txt','8188\n'],['comfy-root.txt','']]){
  try{writeFileSync(new URL(name,import.meta.url),value,{flag:'wx'})}
  catch(e){if(e.code!=='EEXIST')throw e}
}
const backend=Number(process.env.COMFY_PORT||readFileSync(new URL('comfy-port.txt',import.meta.url),'utf8').trim()||8188)
if(!Number.isInteger(backend)||backend<1||backend>65535) throw Error('Invalid ComfyUI port')
const base='http://127.0.0.1:'+backend
console.log('ComfyUI -> '+base)
import {readFile as readPage} from 'node:fs/promises'
const routes=/^\/(object_info|prompt|view|history\/[\w-]+)$/
const personal=remoteService(base)
const life=lifecycle(base,()=>personal.enabled),studioRoutes=studio(base)
try{life.setAutomatic(readFileSync(new URL('auto-exit.txt',import.meta.url),'utf8').trim()==='1')}catch{}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Cache-Control','no-store')
 try{
 const host=req.headers.host
 const destination=req.socket.localAddress
 const trusted=host===destination+':'+port||(destination==='127.0.0.1'&&host==='localhost:'+port)
 if(!trusted||(req.headers.origin&&req.headers.origin!=='http://'+host)){
   res.writeHead(403);return res.end('请从 Frame 启动器或配对二维码进入')
 }
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('X-Content-Type-Options','nosniff')
 const u=new URL(req.url,'http://localhost')
 if(u.pathname==='/reopen'&&req.method==='POST'&&req.headers['x-frame-launcher']==='110beta2'&&req.socket.remoteAddress==='127.0.0.1'&&req.headers.host==='127.0.0.1:'+port){
 life.touch();reopen(port,admin);return res.end('Frame110beta2')
 }
 if(u.pathname==='/live'&&(req.headers['x-pair']===key||(req.socket.remoteAddress==='127.0.0.1'&&req.headers['x-control']===admin)))return life.attach(res)
 if(u.pathname.startsWith('/desk'))return await desk(req,res,u,key,base,port,life,personal)
 if(['/','/ping','/object_info'].includes(u.pathname)&&req.socket.remoteAddress!=='127.0.0.1'){
 hits.unshift({ip:req.socket.remoteAddress,path:u.pathname,time:Date.now(),paired:req.headers['x-pair']===key})
 hits.length=Math.min(8,hits.length)
 }
 if(u.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(await readPage(new URL("index.html",import.meta.url)))}
 if(u.pathname==='/ping'){res.setHeader('Content-Type','text/plain;charset=utf-8');return res.end('手机已连到 Frame。请扫描电脑上的二维码配对。')}
 if(req.headers['x-pair']!==key){res.writeHead(403,{'Content-Type':'text/plain;charset=utf-8'});return res.end('请用终端显示的完整地址重新连接')}
 if(req.socket.remoteAddress!=='127.0.0.1')seen.set(req.socket.remoteAddress,Date.now())
 life.touch()
 if(u.pathname==='/shared')return await syncRoute(req,res,u)
 if(await studioRoutes(req,res,u))return
 if(u.pathname==='/rename-flow'&&req.method==='POST'){
 try{
 const parts=[];let size=0
 for await(const chunk of req){size+=chunk.length;if(size>8192)throw Error('名称过长');parts.push(chunk)}
 const result=renameFlow(JSON.parse(Buffer.concat(parts).toString()))
 res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(result))
 }catch(e){res.writeHead(400);return res.end(e.code?'保存失败，请检查工作流目录权限':e.message)}
 }
 if(u.pathname==='/templates'){
 try{res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(u.searchParams.has('id')?catalog(u.searchParams.get('id')):library()))}
 catch{res.writeHead(404);return res.end('未读取到本地模板')}
 }
 if(u.pathname==='/pair' && req.socket.remoteAddress==='127.0.0.1'){
 res.setHeader('Content-Type','application/json')
 return res.end(JSON.stringify(lan?codes(port,key):[]))
 }
 if(u.pathname==='/object_info'&&req.method==='GET'){
 const data=await connectBackend(base,u.searchParams.has('refresh'))
 res.setHeader('Content-Type','application/json');return res.end(data)
 }
 if(!routes.test(u.pathname)||req.method!==(u.pathname==='/prompt'?'POST':'GET')){res.writeHead(404);return res.end()}
 let body
 if(req.method==='POST'){
 req.setEncoding('utf8');body=''
 for await(const chunk of req){body+=chunk;if(body.length>4000000)throw Error('请求太大')}
 }

 const r=await fetch(base+u.pathname+u.search,{method:req.method,body,headers:body?{'Content-Type':'application/json'}:{},signal:AbortSignal.timeout(35000)})
 if(u.pathname==='/object_info')console.log('ComfyUI object_info HTTP',r.status)
 res.writeHead(r.status,{'Content-Type':u.pathname==='/view'?'application/octet-stream':'application/json'})
 res.end(Buffer.from(await r.arrayBuffer()))
 }catch(e){console.log('ComfyUI',e.cause?.code||e.message);if(!res.headersSent)res.writeHead(502);res.end('连接失败，请检查 '+base+' '+e.message)}
})
const listen=()=>server.listen(port,lan?'0.0.0.0':'127.0.0.1')
server.on('error',e=>{
 if(["EADDRINUSE","EACCES"].includes(e.code)&&port===8765){port=8767;listen();return}
 throw e
})
server.on('listening',()=>{
 startBackend(base)
 const url='http://127.0.0.1:'+port+'/#key='+key
 if(!lan){
   console.log(url)
   console.log('http://127.0.0.1:'+port+'/desk#'+admin)
 }else console.log('Frame 已启动 · 端口 '+port+'。配对码仅在控制中心显示。')
 if(lan)launch('http://127.0.0.1:'+port+'/desk#'+admin,base,backend).catch(console.error)
})

listen()
