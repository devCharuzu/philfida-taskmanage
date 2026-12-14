// Exercise the released 1.9.2 UI unchanged. Staff data is always synthetic.
// Only --public-apk may contact TaskFlow, and only its public release routes.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { openBuild, releaseCheck } from './builds.mjs'
import { website } from '../scripts/targets.mjs'

assert.ok(releaseCheck)
const live = process.argv.includes('--public-apk')
const version = process.env.EXPECT_VERSION || '1.9.3'
const code = Number(version.split('.')[2]) + 10
const file = readFileSync('.cache/production-builds/TaskFlow-'+version+'.apk')
const digest = bytes=>createHash('sha256').update(bytes).digest('hex')
const release = { version_code:code,version_name:version,bytes:file.length,sha256:digest(file),minimum_code:7 }
const staff = {ID:'test',Role:'Employee',Name:'Example Employee',Region:'Region XIII',AccountStatus:'Active',Status:'Available',authMethod:'manual'}
const note = {ID:1001,UserID:staff.ID,Type:'info',Message:'TaskFlow for Android has an update. Open My profile → Settings → Update TaskFlow. When the file is ready, open Downloads and tap the APK to install.',CreatedAt:new Date().toISOString(),IsRead:'FALSE'}
const browser = await chromium.launch({channel:'chrome'})
const faults = []
let seen = 0
try {
  const p = await openBuild(browser,'.cache/check-1.9.2/assets/public',faults,(route,url)=>{
    const req = route.request()
    const path=url.pathname.split('/').at(-1)
    if(path==='Notifications' && req.method()==='GET')seen++
    if(url.pathname.includes('/storage/'))faults.push('Storage request')
    const json = path==='taskflow_login'?{token:'a'.repeat(72),revoke:'fixture'}:
      path==='taskflow_session' && req.postDataJSON().p_action==='profile'?staff:
      path==='Notifications'?[note]:path==='Users'?[staff]:[]
    return route.fulfill({json})
  })
  let starts = 0, finished = false
  await p.route(website+'/api/android-release',async route=>{
    const body=route.request().postDataJSON()
    assert.deepEqual(body,{download:false})
    if(!live)return route.fulfill({json:{release}})
    const result=await fetch(website+'/api/android-release',{method:'POST',redirect:'error',headers:{'content-type':'application/json',origin:'https://localhost'},body:JSON.stringify(body)})
    assert.equal(result.headers.get('access-control-allow-origin'),'https://localhost')
    const info=await result.json()
    assert.deepEqual(info,{release})
    await route.fulfill({json:info})
  })
  await p.exposeFunction('qaTransfer',async opts=>{
    assert.equal(opts.version_code,code)
    assert.equal(opts.bytes,file.length)
    assert.equal(opts.sha256,release.sha256)
    assert.equal(opts.url,undefined)
    if(opts.start){
      starts++
      const response = live ? await fetch(website+'/android/download?version='+code,{redirect:'manual'}) : null
      if(response) {
        assert.equal(response.status,200)
        assert.equal(response.headers.has('location'),false)
        const downloaded=Buffer.from(await response.arrayBuffer())
        assert.equal(digest(downloaded),release.sha256)
        writeFileSync('.cache/legacy-to-'+code+'.apk',downloaded)
      }
      finished=true
    }
    return {state:finished?'complete':'idle',bytes:finished?file.length:0}
  })
  await p.evaluate(staff=>{
    localStorage.setItem('taskflow_tour_'+JSON.stringify([staff.ID,staff.Role]),'off')
    window.qaUpdate=opts=>window.qaTransfer(opts)
  },staff)
  await p.fill('#login-id',staff.ID)
  await p.fill('#login-pass','example-only')
  await p.locator('form button[type=submit]').click()
  await p.getByRole('button',{name:'Close scheduled availability'}).click()
  await p.locator('[aria-label="Notifications"]').click()
  await p.getByText(note.Message).click()
  await p.locator('[aria-label="Close notifications"]').click()
  assert.ok(seen>0)
  assert.equal(starts,0)
  await p.locator('.desk-account').click()
  await p.locator('[data-tour=settings]').click()
  await p.getByRole('button',{name:'Update TaskFlow'}).evaluate(btn=>{for(let i=0;i<25;i++)btn.click()})
  await p.getByText(/Saved to Downloads/).waitFor({timeout:150000})
  assert.equal(starts,1)
  assert.equal(await p.evaluate(()=>!!window.openedLogin),false)
  assert.deepEqual(faults,[])
  console.log('PASS 1.9.2 bell instructions → Settings → Update TaskFlow',version,'one verified transfer',file.length,'bytes',live?'via live public endpoint':'offline')
} finally {await browser.close()}
