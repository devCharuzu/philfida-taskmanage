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
const token = 'a'.repeat(72)
const target = project + '/storage/v1/object/sign/taskflow-releases/taskflow-9.apk?token=fixture'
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
  let mode = 'none', downloads = 0, lookups = 0
  const errors = []
  page.on('pageerror',e=>errors.push(e.name))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.href === target) {
      downloads++
      return route.fulfill({body:file,contentType:'application/vnd.android.package-archive',
        headers:{'Content-Disposition':'attachment; filename="taskflow-9.apk"'}})
    }
    if (url.origin === project) {
      if (url.pathname.endsWith('/taskflow_login')) return route.fulfill({json:{token,revoke:'sample'}})
      if (url.pathname.endsWith('/taskflow_session')) return route.fulfill({json:{
        ID:'local',AccountStatus:'Active',Role:'Employee',Region:'Region XIII',authMethod:'manual',
      }})
      return route.fulfill({json:[]})
    }
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/api/android-release') {
      assert.equal(request.headers().authorization, 'Bearer '+token)
      lookups++
      if (!request.postDataJSON().download) return route.fulfill({json:{release:mode==='none'?null:release}})
      if (mode === 'revoked') return route.fulfill({status:403})
      return route.fulfill({json:{url:target,release:mode==='changed'?{...release,sha256:'changed'}:release}})
    }
    const path = resolve(root,'.'+url.pathname)
    if (path.startsWith(root+'/') && existsSync(path)) return route.fulfill({path})
    return route.fulfill({path:resolve(root,'index.html')})
  })
  await page.goto(origin+'/android')
  await page.fill('#login-id','local')
  assert.equal(lookups,0)
  await page.fill('#login-pass','local-fixture')
  await page.locator('form button[type=submit]').click()
  await page.getByText('No Android release is available yet.').waitFor()
  assert.equal(new URL(page.url()).pathname,'/android')
  const button = page.getByRole('button',{name:'Download Android app'})
  assert.equal(await button.count(),0)
  for (mode of ['changed','revoked']) {
    await page.reload()
    await button.click()
    await page.getByText('Download unavailable. Refresh and try again.').waitFor()
    assert.equal(downloads,0)
  }
  mode = 'valid'
  await page.reload()
  const pending = page.waitForEvent('download')
  await button.click()
  const download = await pending
  assert.equal(download.suggestedFilename(),'taskflow-9.apk')
  assert.deepEqual(readFileSync(await download.path()),file)
  assert.equal(downloads,1)
  assert.deepEqual(errors,[])
  console.log('PASS protected /android login return, unpublished, changed, revoked and valid downloads using local fixtures')
} finally { await browser.close() }
