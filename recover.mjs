import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
export const ports=[8765,8767]
export function listener(text,port){
 const pids=new Set()
 for(const line of text.split(/\r?\n/)){
 const [proto,addr,remote,state,pid]=line.trim().split(/\s+/)
 if(proto==='TCP'&&['0.0.0.0:'+port,'127.0.0.1:'+port].includes(addr)&&remote==='0.0.0.0:0'&&state==='LISTENING'&&/^\d+$/.test(pid))pids.add(pid)
 }
 return pids.size===1?[...pids][0]:null
}
export function fingerprint(html){
 return ['<title>Frame</title>','id="other"','id="hist"','id="stage"','id="model"','id="run"','PromptHub','X-Pair'].every(k=>html.includes(k))
}
const win=(name,args)=>execFileSync(join(process.env.SystemRoot,'System32',name+'.exe'),args,{windowsHide:true,timeout:10000,encoding:'utf8'})
const pidFor=port=>listener(win('netstat',['-ano','-p','tcp']),port)
export async function reopenExisting(){
 for(const port of ports){
 try{
 const r=await fetch('http://127.0.0.1:'+port+'/reopen',{method:'POST',headers:{'X-Frame-Launcher':'110beta2'},redirect:'error',signal:AbortSignal.timeout(1800)})
 if(r.ok&&await r.text()==='Frame110beta2')return true
 }catch{}
 }
 return false
}
export async function recover(){
 if(process.platform!=='win32')throw Error('此清理入口仅用于 Windows')
 for(const port of ports){
 const pid=pidFor(port)
 if(!pid){console.log(port,'没有发现可清理的监听进程');continue}
 let html=''
 try{
 const r=await fetch('http://127.0.0.1:'+port+'/',{redirect:'error',signal:AbortSignal.timeout(3500)})
 if(r.ok)html=await r.text()
 }catch{}
 if(!fingerprint(html)||pid!==pidFor(port)){console.log(port,'无法确认为 Frame，已保留');continue}
 try{
 win('cscript',['//nologo','cleanup.vbs',pid])
 for(let i=0;i<12&&pidFor(port)===pid;i++)await wait(250)
 if(pidFor(port)===pid)throw Error('未释放')
 console.log(port,'已停止旧 Frame，进程号',pid)
 }catch(e){console.log(port,'未能验证或停止进程，已保留。错误码',e.status??e.message)}
 }
}
