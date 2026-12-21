import {readFileSync,writeFileSync,renameSync,copyFileSync,existsSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const keys=['stars','images','weightPins','pinnedText','frame-presets-v1','loData']
const max=12*1024*1024
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)
const photo=x=>!x||typeof x==='string'&&/^data:image\/(png|webp|jpeg);base64,[a-z0-9+/=]+$/i.test(x)
export function valid(data){
 if(!obj(data))return false
 for(const [k,v] of Object.entries(data)){
 if(!keys.includes(k))return false
 if(k==='loData'){
 if(!obj(v)||Object.entries(v).some(([n,x])=>['__proto__','constructor','prototype'].includes(n)||!obj(x)||!photo(x.cover)||(x.group!=null&&typeof x.group!=='string')))return false
 continue
 }
 if(!Array.isArray(v)||v.length>5000)return false
 for(const x of v){
 if(k==='stars'||k==='images'){
 if(!obj(x)||!obj(x.p)||typeof x.name!=='string'||k==='images'&&(!obj(x.file)||typeof x.file.filename!=='string'))return false
 if(x.tags!=null&&(!Array.isArray(x.tags)||x.tags.some(t=>typeof t!=='string')))return false
 if(x.album!=null&&typeof x.album!=='string')return false
 if(x.p.extra!=null&&!Array.isArray(x.p.extra))return false
 }else if(k==='frame-presets-v1'){
 if(!obj(x)||typeof x.name!=='string'||!Array.isArray(x.values)||typeof x.id!=='string'||!photo(x.cover))return false
 }else if(typeof x!=='string')return false
 }
 }
 return true
}
export function shared(dir=new URL('./',import.meta.url)){
 const file=new URL('frame-shared.json',dir),backup=new URL('frame-shared.previous.json',dir),tmp=new URL('frame-shared.tmp',dir)
 let state
 function write(next){
 const raw=JSON.stringify(next)
 if(Buffer.byteLength(raw)>max)throw Error('共享库已达 12 MB 上限，请先备份并清理历史或封面')
 if(existsSync(file))copyFileSync(file,backup)
 writeFileSync(tmp,raw,{mode:0o600})
 renameSync(tmp,file)
 state=next
 }
 function load(){
 if(state)return
 if(!existsSync(file))return write({id:randomUUID(),rev:0,data:{}})
 const saved=JSON.parse(readFileSync(file,'utf8'))
 if(!saved.id||!Number.isSafeInteger(saved.rev)||!valid(saved.data))throw Error('共享库损坏，请检查备份')
 state=saved
 }
 return async(req,res,u)=>{
 res.setHeader('Content-Type','application/json;charset=utf-8')
 const send=x=>res.end(JSON.stringify(x))
 try{
 load()
 if(req.method==='GET'){
 if(u.searchParams.get('id')===state.id&&u.searchParams.get('rev')===String(state.rev))return send({same:true})
 return send(state)
 }
 if(req.method!=='POST')throw Error('不支持该请求')
 const chunks=[];let size=0
 for await(const b of req){size+=b.length;if(size>max)throw Error('共享数据过大');chunks.push(b)}
 const input=JSON.parse(Buffer.concat(chunks).toString())
 if(input.id!==state.id||input.rev!==state.rev)return send({conflict:true})
 if(!valid(input.changes))throw Error('共享内容格式错误，请检查备份或图片格式')
 write({id:state.id,rev:state.rev+1,data:{...state.data,...input.changes}})
 send({rev:state.rev})
 }catch(e){res.statusCode=400;res.end(e.code?'无法读写电脑共享库，请检查目录权限':e.message)}
 }
}
