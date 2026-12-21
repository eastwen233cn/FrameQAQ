import {spawn} from 'node:child_process'
export function reopen(port,admin){
 if(process.platform==='win32')spawn('rundll32.exe',['url.dll,FileProtocolHandler','http://127.0.0.1:'+port+'/desk#'+admin],{windowsHide:true}).on('error',console.error)
}
export function lifecycle(base,protectedMode=()=>false){
 let clients=0,last=Date.now(),armed=false,busy=false
 function touch(){last=Date.now()}
 function attach(res){
 armed=true;clients++;touch()
 res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
 res.write('data: ok\n\n')
 const tick=setInterval(()=>res.write(': alive\n\n'),15000)
 res.on('close',()=>{clearInterval(tick);clients--;touch()})
 }
 async function check(){
 if(protectedMode()||!armed||clients||busy||Date.now()-last<60000)return
 busy=true
 try{
 const r=await fetch(base+'/queue',{signal:AbortSignal.timeout(4000)})
 const q=await r.json()
 if(!Array.isArray(q.queue_running)||!Array.isArray(q.queue_pending)||q.queue_running.length||q.queue_pending.length)return touch()
 }catch(e){if(e.cause?.code!=='ECONNREFUSED')return touch()}
 finally{busy=false}
 if(automatic&&!protectedMode()&&!clients&&Date.now()-last>=60000)process.exit(0)
 }
 let automatic=process.env.FRAME_AUTO_EXIT==='1'
 setInterval(()=>automatic&&check(),5000).unref()
 return {attach,touch,get automatic(){return automatic},setAutomatic(value){automatic=value;touch()}}
}
