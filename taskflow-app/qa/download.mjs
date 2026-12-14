// Local production-mode UI with intercepted APIs. Never touch a deployed portal.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'

const root = resolve('.cache/download-check')
const origin = 'https://taskflow.example.invalid'
const project = 'https://fixture.supabase.co'
const file = Buffer.from('Local download fixture')
const release = {version_code:9,version_name:'QA',minimum_code:2,notes:'QA only',
  sha256:createHash('sha256').update(file).digest('hex'),bytes:file.length}
const target = origin + '/android/download?version=9'
await build({
  logLevel:'warn',envDir:false,envPrefix:'IGNORE_ALL_ENV_',
  define:{
    'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(project),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('sb_publishable_'+'x'.repeat(42)),
    'import.meta.env.VITE_VAPID_PUBLIC_KEY':'""',
  },
  build:{outDir:root,emptyOutDir:true},
})
const browser = await chromium.launch({channel:'chrome'})
try {
  const page = await browser.newPage({serviceWorkers:'block',viewport:{width:360,height:780}})
  page.setDefaultTimeout(6000)
  let mode = 'none', downloads = 0, staffRequests = 0
  const errors = []
  page.on('pageerror',e=>errors.push(e.name))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.href === target) {
      downloads++
      return route.fulfill({body:mode==='corrupt'?Buffer.alloc(file.length):file,contentType:'application/vnd.android.package-archive',
        headers:{'Content-Disposition':'attachment; filename="taskflow-9.apk"'}})
    }
    if (url.origin === project) {
      staffRequests++
      return route.fulfill({json:[]})
    }
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/api/android-release') {
      assert.equal(request.headers().authorization, undefined)
      if (!request.postDataJSON().download) return route.fulfill({json:{release:mode==='none'?null:release}})
      if (mode === 'revoked') return route.fulfill({json:{release:null}})
      return route.fulfill({json:{url:mode==='external'?project+'/storage/v1/object/sign/old':target,release:mode==='changed'?{...release,sha256:'changed'}:release}})
    }
    const path = resolve(root,'.'+url.pathname)
    if (path.startsWith(root+'/') && existsSync(path)) return route.fulfill({path})
    return route.fulfill({path:resolve(root,'index.html')})
  })
  await page.goto(origin+'/android')
  await page.getByText('No Android release is available yet.').waitFor()
  assert.equal(new URL(page.url()).pathname,'/android')
  const button = page.getByRole('button',{name:'Download Android app'})
  const code = page.getByRole('img',{name:'QR code to download TaskFlow for Android'})
  assert.equal(await button.count(),0)
  assert.equal(await code.count(),0)
  for (mode of ['changed','revoked','external']) {
    await page.reload()
    await button.click()
    await page.getByText('Download unavailable. Refresh and try again.').waitFor()
    assert.equal(downloads,0)
  }
  mode = 'corrupt'
  await page.reload()
  await button.click()
  await page.getByText('Download unavailable. Refresh and try again.').waitFor()
  assert.equal(downloads,1)
  downloads=0
  mode = 'valid'
  await page.reload()
  await code.waitFor()
  assert.equal(await page.locator('#login-id').count(),0)
  assert.equal(staffRequests,0)
  for(const width of [320,375,768,1280]) {
    await page.setViewportSize({width,height:800})
    assert.ok(await code.isVisible() && await button.isVisible())
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    if (process.env.QA_SCREENSHOTS) await page.screenshot({path:'.cache/android-page-'+width+'.png',fullPage:true})
  }
  const pending = page.waitForEvent('download',{timeout:6000})
  await button.evaluate(el=>{for(let i=0;i<25;i++)el.click()})
  const download = await pending
  assert.equal(download.suggestedFilename(),'taskflow-9.apk')
  assert.deepEqual(readFileSync(await download.path()),file)
  assert.equal(downloads,1)
  await page.getByRole('link',{name:'Back to TaskFlow'}).click()
  await page.locator('#login-id').waitFor()
  await page.getByRole('link',{name:'Download TaskFlow for Android'}).click()
  await code.waitFor()
  assert.equal(new URL(page.url()).pathname,'/android')
  await page.goto(origin+'/director')
  await page.locator('#login-id').waitFor()
  assert.equal(new URL(page.url()).pathname,'/')
  assert.deepEqual(errors,[])
  console.log('PASS public /android, QR, unpublished, changed, revoked, external, corrupt and valid downloads with repeated presses, login link and protected workspace')
} finally { await browser.close() }
