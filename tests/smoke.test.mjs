import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import QR from '../qr/index.js'
import {findSpec} from '../templates.mjs'
import {valid} from '../shared.mjs'

test('模板目录：空目录、上级识别、本级优先', t=>{
  const root=mkdtempSync(join(tmpdir(),'frame-test-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const child=join(root,'ComfyUI')
  mkdirSync(child)
  assert.equal(findSpec(child),'')
  writeFileSync(join(root,'mobile_spec.json'),'{}')
  assert.equal(findSpec(child),'')
  mkdirSync(join(root,'mobile_templates'))
  assert.equal(findSpec(child),root)
  writeFileSync(join(child,'mobile_spec.json'),'{}')
  assert.equal(findSpec(child),child)
})
test('共享配置拒绝未知字段',()=>assert.equal(valid({unknown:1}),false))
test('二维码生成',()=>{
  const qr=new QR(3,1)
  qr.addData('http://127.0.0.1/')
  qr.make()
  assert.equal(qr.getModuleCount(),29)
})
