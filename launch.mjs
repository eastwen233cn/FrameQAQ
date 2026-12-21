import QR from './qr/index.js'
import {networkInterfaces} from 'node:os'
import {spawn} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
export function codes(port,key,interfaces=networkInterfaces()){
 const cards=[]
 for(const [name,rows] of Object.entries(interfaces))for(const x of rows){
 if(x.internal||x.family!=='IPv4'||/^(169\.254|198\.1[89])\./.test(x.address))continue
 const url='http://'+x.address+':'+port+'/'
 const qr=new QR(0,1)
 qr.addData(url+'#key='+key);qr.make()
 const n=qr.getModuleCount()
 let svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 '+(n+8)+' '+(n+8)+'" shape-rendering="crispEdges">'
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(qr.isDark(i,j))svg+='<rect width="1" height="1" x="'+j+'" y="'+i+'"/>'
 cards.push({name,url,img:'data:image/svg+xml;base64,'+Buffer.from(svg+'</svg>').toString('base64')})
 }
 return cards.sort((a,b)=>Number(/virtual|vpn|tun|vmware|wsl/i.test(a.name))-Number(/virtual|vpn|tun|vmware|wsl/i.test(b.name)))
}
export async function launch(url,base,port){
 if(process.platform!=='win32')return
 spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true}).on('error',console.error)
 try{
 const r=await fetch(base+'/system_stats',{signal:AbortSignal.timeout(4000)})
 console.log('Existing backend HTTP',r.status);return
 }catch(e){if(e.cause?.code!=='ECONNREFUSED')return console.log('Check ComfyUI manually')}
 const root=readFileSync(new URL('comfy-root.txt',import.meta.url),'utf8').trim()
 if(!root)return
 const python=existsSync(join(root,'python','python.exe'))?join(root,'python','python.exe'):join(root,'python_embeded','python.exe'),cwd=join(root,'ComfyUI')
 if(!existsSync(python)||!existsSync(join(cwd,'main.py')))return console.log('Start ComfyUI manually or edit comfy-root.txt')
 console.log('Starting ComfyUI...')
 const child=spawn(python,['-s','main.py','--listen','127.0.0.1','--port',String(port)],{cwd,stdio:'inherit',windowsHide:true})
 child.on('error',console.error)
 child.on('exit',code=>console.log('ComfyUI exited',code))
}
