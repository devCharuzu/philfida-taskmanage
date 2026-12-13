// Exercise Settings in the signed APK's actual web bundle. The fake browser accepts an
// intent but never writes a file. Only the Android transfer reports saved bytes.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { openBuild, apk, releaseCheck } from './builds.mjs'
import { website, production } from '../scripts/targets.mjs'

assert.ok(releaseCheck)
const bytes = Buffer.from('APK test data')
const release = { version_code:12, version_name:'QA', minimum_code:7, bytes:bytes.length,
  sha256:createHash('sha256').update(bytes).digest('hex') }
const user = { ID:'fixture', Name:'QA Example', Role:'Employee', Region:'Region XIII', Status:'Available',
  AccountStatus:'Active', authMethod:'manual' }
const browser = await chromium.launch({channel:'chrome'})
const faults=[]
try {
  const p=await openBuild(browser,process.env.UPDATE_BUNDLE || apk,faults,(route,url)=>{
    const action=route.request().postDataJSON()?.p_action
    const json = url.pathname.endsWith('taskflow_login') ? {token:'a'.repeat(72),revoke:'fixture'} :
      action==='profile' ? user : []
    return route.fulfill({json})
  })
  p.setDefaultTimeout(6000)
  await p.route(website+'/api/android-release',route=>route.fulfill({json:{ release,
    url:production+'/storage/v1/object/sign/taskflow-releases/taskflow-12.apk?token=fixture' }}))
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
  await p.locator('.desk-account').click()
  await p.locator('[data-tour=settings]').click()
  const update=p.getByRole('button',{name:'Update TaskFlow'})
  await update.click()
  const progress = p.getByRole('progressbar',{name:'TaskFlow download'})
  await progress.waitFor()
  assert.equal(await progress.getAttribute('value'),'38')
  assert.equal(await update.count(),0)
  await p.locator('.settings-modal [aria-label="Close"]').click()
  await p.locator('[data-tour=settings]').click()
  await progress.waitFor()
  assert.equal(await p.evaluate(()=>window.qaStarts),1)
  await p.evaluate(()=>window.qaPhase='failed')
  await p.getByRole('button',{name:'Retry download'}).click()
  await p.getByText(/Android will retry/).waitFor()
  await p.evaluate(()=>window.qaPhase='complete')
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
  assert.deepEqual(faults,[])
} finally { await browser.close() }
