import {spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {readFile,mkdir,rename,rm,writeFile,stat} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join,dirname} from 'node:path'
import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
export const version='2026.12.2'
export const url='https://github.com/cloudflare/cloudflared/releases/download/'+version+'/cloudflared-windows-amd64.exe'
const digest='6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
const target=fileURLToPath(new URL('./network/cloudflared-'+version+'.exe',import.meta.url))
export function verifyBinary(bytes,expected=digest){
 if(createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('组件 SHA-256 校验失败，已拒绝运行。请按 QUICK.md 检查版本。')
}
export async function prepare(targetFile,signal,request=fetch,expected=digest){
 if(existsSync(targetFile)){
 if((await stat(targetFile)).size>128000000)throw Error('组件过大')
 verifyBinary(await readFile(targetFile),expected);return
 }
 const tmp=targetFile+'.'+randomUUID()+'.part'
 try{
 await mkdir(dirname(targetFile),{recursive:true})
 const r=await request(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])})
 if(!r.ok)throw Error('GitHub HTTP '+r.status)
 let size=0;const chunks=[]
 for await(const b of r.body){size+=b.length;if(size>128000000)throw Error('组件过大');chunks.push(b)}
 const data=Buffer.concat(chunks)
 verifyBinary(data,expected);signal.throwIfAborted()
 await writeFile(tmp,data,{flag:'wx'})
 await rename(tmp,targetFile)
 }catch(e){throw Error('组件下载或保存失败，详见 QUICK.md。'+e.message)}
 finally{await rm(tmp,{force:true}).catch(()=>{})}
}
export function diagnose(log,code){
 const rules=[
 [/flag provided but not defined|incorrect usage|unknown flag|unknown command/i,'启动参数不兼容，请确认使用整合包内的组件。'],
 [/no such host|getaddrinfo|lookup .*:|dns lookup/i,'域名解析失败，请检查电脑 DNS 或换网络测试。'],
 [/x509|certificate|tls handshake/i,'证书或 TLS 握手失败，请检查系统日期、时间和网络代理。'],
 [/(?:http(?:\/\d(?:\.\d)?)?|status(?: code)?|response(?: code)?)["':=\s]+429\b|\b429\s+too many requests/i,'Cloudflare 返回 HTTP 429，请求频繁，申请受限。请勿连续点击，建议改用私人连接。'],
 [/too many requests/i,'服务提示请求频繁，未确认状态码。请稍后再试。'],
 [/\b403\b|forbidden/i,'临时隧道申请被拒绝，请换网络或使用私人连接。'],
 [/\b50[0234]\b/i,'临时服务或上游网关异常，请稍后重试。'],
 [/timeout|timed out|deadline exceeded/i,'访问隧道服务超时。请确认电脑联网，或换网络重试。'],
 [/connection refused|connection reset|wsarecv|connectex|unreachable/i,'隧道连接被拒绝或中断，请检查网络和代理。'],
 [/access is denied|permission denied/i,'组件访问被拒绝，请检查文件夹权限。'],
 [/config\.ya?ml|failed to parse config/i,'检测到配置文件异常，请检查 cloudflared 配置。'],
 [/quick tunnel|trycloudflare/i,'未获得临时地址，请稍后重试或切换网络。']
 ]
 return '快速连接 · 退出码 '+(code??'未知')+' · '+(rules.find(([r])=>r.test(log))?.[1]||'没有识别出具体原因，请保留退出码。')
}
export function discover(child,signal,onExit,timeout=50000){
 return new Promise((resolve,reject)=>{
 let ready=false,ended=false,log=''
 function stop(){if(child.exitCode==null&&!child.killed)child.kill()}
 function fail(e){
 if(ended)return
 ended=true;clearTimeout(timer);signal.removeEventListener('abort',abort)
 process.off('exit',stop);stop()
 if(ready)onExit();else reject(e)
 }
 const timer=setTimeout(()=>fail(Error('连接超时，请检查网络或改用私人连接。')),timeout)
 const abort=()=>fail(Error('已取消快速连接'))
 process.once('exit',stop)
 child.once('error',()=>fail(Error('组件启动失败，请检查 Windows 权限。')))
 child.once('close',(code,sig)=>fail(Error(diagnose(log,code??sig))))
 signal.addEventListener('abort',abort,{once:true})
 if(signal.aborted)return abort()
 for(const stream of [child.stdout,child.stderr]){
 let buf=''
 stream.on('data',part=>{
 if(ready||ended)return
 log=(log+part.toString()).slice(-24000)
 buf=(buf+part.toString()).slice(-16384)
 const match=buf.match(/https:\/\/[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.trycloudflare\.com(?=[\s|])/i)
 if(match){ready=true;clearTimeout(timer);resolve(match[0].toLowerCase())}
 })
 }
 })
}
export async function quick(port,signal,onExit,note){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('快速连接当前支持 Windows x64 版 Node.js。')
 if(['config.yml','config.yaml'].some(f=>existsSync(join(homedir(),'.cloudflared',f))))throw Error('检测到自定义 cloudflared 配置，为避免冲突，请改用正式隧道。')
 note(existsSync(target)?'正在校验本地组件…':'正在从官方发布页下载并校验组件…')
 await prepare(target,signal)
 signal.throwIfAborted();note('正在申请临时 HTTPS 地址…')
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(TUNNEL_|CLOUDFLARED_)/i.test(k)))
 const child=spawn(target,['tunnel','--no-autoupdate','--url','http://127.0.0.1:'+port],{windowsHide:true,stdio:['ignore','pipe','pipe'],env,cwd:dirname(target)})
 return discover(child,signal,onExit)
}
