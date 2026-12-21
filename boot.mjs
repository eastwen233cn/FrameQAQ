import {recover,reopenExisting,fingerprint} from './recover.mjs'
import {writeFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
function fail(e){
 const msg=e.code==='EADDRINUSE'?'两个端口均被占用。请运行 Repair-and-Start.cmd。':e.code==='EACCES'?'Windows 拒绝绑定端口，请检查端口保留或系统限制。':e.message
 const report=new Date().toLocaleString()+' · Node '+process.version+'\r\n'+msg+'\r\n'+e.stack
 console.error(report)
 try{writeFileSync('Frame-error.txt','\uFEFF'+report)}catch{}
 process.exit(1)
}
process.on('uncaughtException',fail)
process.on('unhandledRejection',fail)
if(process.argv.includes('--repair')){
 await recover()
 console.log('检查完成，即将打开控制中心。请保持此窗口开启。')
 await wait(1000)
}else if(await reopenExisting())process.exit(0)
if(process.platform==='win32'&&!process.argv.includes('--repair')){
 let old=false
 for(const port of [8765,8767]){
 try{
 const r=await fetch('http://127.0.0.1:'+port+'/',{redirect:'error',signal:AbortSignal.timeout(1800)})
 old=r.ok&&fingerprint(await r.text())
 }catch{}
 if(old)process.exit(42)
 }
}
await import('./server.mjs')
