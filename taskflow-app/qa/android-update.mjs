// Exercise Settings in the signed APK's actual web bundle. The fake browser accepts an
// intent but never writes a file. Only the Android transfer reports saved bytes.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { openBuild, apk, web, base, releaseCheck, snapshot } from './builds.mjs'
import { website, production } from '../scripts/targets.mjs'

assert.ok(releaseCheck)
const bytes = Buffer.from('APK test data')
const release = { version_code:15, version_name:'QA', minimum_code:7, bytes:bytes.length,
  sha256:createHash('sha256').update(bytes).digest('hex') }
const user = { ID:'fixture', Name:'QA Example', Role:'Employee', Region:'Region XIII', Status:'Available',
  AccountStatus:'Active', authMethod:'manual' }
const browser = await chromium.launch({channel:'chrome'})
const faults=[]
try {
  const mock = (route,url)=>{
    const action=route.request().postDataJSON()?.p_action
    const json = url.pathname.endsWith('taskflow_login') ? {token:'a'.repeat(72),revoke:'fixture'} :
      url.pathname.endsWith('taskflow_snapshot') ? snapshot({users:[user]}) : action==='profile' ? user : []
    return route.fulfill({json})
  }
  const p=await openBuild(browser,process.env.UPDATE_BUNDLE || apk,faults,mock)
  p.setDefaultTimeout(6000)
  let published={...release,version_code:14}
  await p.route(website+'/api/android-release',route=>route.fulfill({json:{ release:published,
    url:production+'/storage/v1/object/sign/taskflow-releases/taskflow-15.apk?token=fixture' }}))
  await p.evaluate(user=>localStorage.setItem('taskflow_tour_'+JSON.stringify([user.ID,user.Role]),'off'),user)
  await p.fill('#login-id',user.ID)
  await p.fill('#login-pass','example-only')
  await p.locator('form button[type=submit]').click()
  await p.getByRole('button',{name:'Close scheduled availability'}).click()
  await p.evaluate(release => {
    window.qaStarts = 0
    window.qaPhase = 'idle'
    window.qaUpdate = options => {
      if (options.version_code !== release.version_code || options.sha256 !== release.sha256 ||
          options.bytes !== release.bytes || options.url) throw Error('Unexpected release')
      if (options.start) {
        window.qaStarts++
        window.qaPhase = window.qaStarts === 1 ? 'running' : 'waiting'
      }
      if (window.qaPhase === 'complete') window.qaUpdateBytes = release.bytes
      return {state:window.qaPhase, bytes:window.qaUpdateBytes || 5}
    }
  },release)
  const alert = p.locator('.taskflow-inbox .release-alert')
  const bell=p.locator('[aria-label="Notifications"]')
  const closeInbox=()=>p.locator('[aria-label="Close notifications"]').click()
  const resume = () => p.evaluate(()=>window.dispatchEvent(new Event('taskflow-resume')))
  const tap = code => p.evaluate(value=>{
    window.qaTap=value
    window.dispatchEvent(new Event('taskflow-update'))
  },code)
  await resume()
  await p.waitForFunction(()=>window.qaNotice===14)
  assert.equal(await alert.count(),0)
  published={...release,sha256:'broken'}
  await resume()
  await p.waitForTimeout(200)
  assert.equal(await alert.count(),0)
  published=release
  await resume()
  await p.waitForFunction(()=>window.qaNotice===15)
  await bell.getByText('1').waitFor()
  assert.equal(await p.getByText(/TaskFlow for Android QA/).count(),0)
  await bell.click()
  await alert.waitFor()
  assert.equal(await p.evaluate(()=>window.qaNotice),15)
  assert.equal(await p.evaluate(()=>!!window.qaPermission),false)
  await closeInbox()
  await resume()
  await p.waitForTimeout(300)
  assert.equal(await alert.count(),0)
  await bell.click()
  await alert.waitFor()
  assert.equal(await p.evaluate(()=>window.qaStarts),0)
  await p.getByRole('button',{name:/^Unread/}).click()
  await p.getByLabel('Search notifications').fill('update')
  await alert.waitFor()
  const update=alert.getByRole('button',{name:'Update TaskFlow'})
  await update.evaluate(button=>{for(let i=0;i<25;i++)button.click()})
  const progress = p.getByRole('progressbar',{name:'TaskFlow download'})
  await progress.waitFor()
  assert.equal(await progress.getAttribute('value'),'38')
  assert.equal(await update.count(),0)
  assert.equal(await p.getByText('Download in browser').count(),0)
  assert.equal(await p.getByText('Install update').count(),0)
  await closeInbox()
  await p.locator('.desk-account').click()
  await p.locator('[data-tour=settings]').click()
  await p.locator('.settings-body nav').getByText('Notifications').click()
  await p.getByRole('button',{name:'App update alerts'}).click()
  await p.waitForFunction(()=>window.qaPermission)
  await p.locator('.settings-body nav').getByText('Mobile app').click()
  await progress.waitFor()
  assert.equal(await p.evaluate(()=>window.qaStarts),1)
  await p.evaluate(()=>window.qaPhase='failed')
  await p.getByRole('button',{name:'Retry download'}).click()
  await p.getByText(/Android will retry/).waitFor()
  await p.evaluate(()=>window.qaPhase='complete')
  const install = p.getByRole('button',{name:'Install update'})
  await install.click()
  await p.getByText(/Allow installs/).waitFor()
  assert.equal(await p.evaluate(()=>window.qaInstall.sha256),release.sha256)
  await p.evaluate(()=>window.qaInstallAllowed=true)
  await install.click()
  await p.getByRole('button',{name:'Open Downloads'}).click()
  assert.ok(await p.evaluate(()=>window.qaOpenedDownloads && window.qaStarts===2))
  const result=await p.evaluate(()=>({
    handedToBrowser:!!window.openedLogin,
    transferred:window.qaUpdateBytes || 0,
    done:!!document.body.innerText.match(/Saved to Downloads/),
    idle:[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Update TaskFlow')&&!b.disabled),
  }))
  console.log('Settings → Update TaskFlow',result)
  assert.equal(result.transferred,bytes.length,'No completed APK transfer after Settings returned')
  assert.equal(result.done,true)
  assert.equal(result.handedToBrowser,false)
  assert.equal(result.idle,false)
  await p.locator('.settings-heading button').click()
  await p.evaluate(()=>window.qaPhase='idle')
  await tap(-1)
  await alert.waitFor()
  await closeInbox()
  await tap(14)
  await alert.waitFor()
  assert.equal(await p.evaluate(()=>window.qaStarts),2)
  await tap(15)
  await progress.waitFor()
  assert.equal(await p.evaluate(()=>window.qaStarts),3)
  await p.evaluate(()=>{for(let i=0;i<25;i++)window.dispatchEvent(new Event('taskflow-resume'))})
  await p.waitForTimeout(1200)
  assert.equal(await p.evaluate(()=>window.qaStarts),3)
  assert.equal(await p.evaluate(()=>!!window.openedLogin),false)
  console.log('PASS native bell only, permission, review vs update, rapid taps, progress, retry, installer and no external browser')
  const desktop=await openBuild(browser,web,faults,mock)
  const appUrl=base+'/android/download?version=15'
  await desktop.route(base+'/api/android-release',route=>route.fulfill({json:{release:published,url:appUrl}}))
  let fetched=0
  await desktop.route(appUrl,route=>{
    fetched++
    return route.fulfill({body:bytes,contentType:'application/vnd.android.package-archive'})
  })
  await desktop.evaluate(user=>localStorage.setItem('taskflow_tour_'+JSON.stringify([user.ID,user.Role]),'off'),user)
  await desktop.fill('#login-id',user.ID)
  await desktop.fill('#login-pass','example-only')
  await desktop.locator('form button[type=submit]').click()
  await desktop.getByRole('button',{name:'Close scheduled availability'}).click()
  const banner=desktop.getByText(/TaskFlow for Android QA is available/)
  const webBell=desktop.locator('[aria-label="Notifications"]')
  await webBell.getByText('1').waitFor()
  assert.equal(await banner.count(),0)
  await webBell.click()
  await desktop.getByRole('button',{name:'Mark all read'}).click()
  assert.equal(await webBell.innerText(),'')
  await banner.waitFor()
  const received=desktop.waitForEvent('download',{timeout:6000})
  await desktop.getByRole('button',{name:'Download APK'}).evaluate(el=>{for(let i=0;i<25;i++)el.click()})
  assert.equal((await received).suggestedFilename(),'taskflow-15.apk')
  assert.equal(fetched,1)
  await desktop.getByRole('button',{name:'Clear',exact:true}).click()
  await desktop.evaluate(()=>window.dispatchEvent(new Event('online')))
  await desktop.waitForTimeout(300)
  await webBell.click()
  assert.equal(await banner.count(),0)
  published={...release,version_code:16,version_name:'next'}
  await desktop.evaluate(()=>window.dispatchEvent(new Event('online')))
  await desktop.getByText(/TaskFlow for Android next is available/).waitFor()
  console.log('PASS website bell only, one transfer across 25 presses and dismissal per release')
  assert.deepEqual(faults,[])
} finally { await browser.close() }
