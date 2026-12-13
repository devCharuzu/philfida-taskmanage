// Simulate the provider with local Playwright routes. No identity, email or Auth service is contacted.
import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { PILOT_CALLBACK } from '../src/lib/enrollment.js'
import { website } from '../scripts/targets.mjs'
import { web, apk, base, button, openBuild, releaseCheck } from './builds.mjs'

const browser = await chromium.launch({channel:'chrome'})
const faults=[]
async function verify(mode) {
  const mobile = mode!=='web'
  const target = mobile ? (releaseCheck ? website + '/android/callback' : PILOT_CALLBACK) : base+'/'
  let challenge
  let exchanges=0
  let logins=0
  let signedOut=0
  function checkRequest(url) {
    assert.equal(url.searchParams.get('provider'),'google')
    assert.equal(url.searchParams.get('redirect_to'),target)
    challenge=url.searchParams.get('code_challenge')
    assert.equal(url.searchParams.get('code_challenge_method'),'s256')
    assert.ok(challenge)
  }
  const callback=target+'?code=qa-once'
  const p=await openBuild(browser,mobile?apk:web,faults,async (route,url)=>{
    const json = body=>route.fulfill({json:body})
    if(url.pathname==='/auth/v1/settings') return json({external:{google:true}})
    if(url.pathname==='/rest/v1/Users')return json([])
    if(url.pathname==='/auth/v1/authorize') {
      checkRequest(url)
      // Start a fresh navigation so Playwright intercepts the return page too.
      return route.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(callback)+')</script>'})
    }
    if(url.pathname==='/auth/v1/token') {
      const params = route.request().postDataJSON()
      assert.equal(params.auth_code,'qa-once')
      assert.equal(createHash('sha256').update(params.code_verifier).digest('base64url'),challenge)
      exchanges++
      return json({access_token:'qa-local-only',refresh_token:'qa-local-only',expires_in:3600,token_type:'bearer',
        user:{id:'qa',app_metadata:{provider:'google'}}})
    }
    if(url.pathname==='/rest/v1/rpc/taskflow_login') {
      assert.deepEqual(route.request().postDataJSON(),{p_id:null,p_password:null,p_region:'Region XIII'})
      logins++
      return json({error:'pending',isNew:true,receipt:'fixture'})
    }
    if(url.pathname==='/auth/v1/logout') {
      signedOut++
      return route.fulfill({status:204})
    }
    throw Error('Unexpected request '+url.pathname)
  })
  p.on('console',m=>{ if (m.type()==='error') console.log('Browser error',m.text().slice(0,80)) })
  await button(p,'Continue with Google').click()
  if (releaseCheck) await p.getByLabel('Assigned region').selectOption('Region XIII')
  await p.locator('button').filter({hasText:'Continue to Google'}).click()
  if(mobile) {
    await p.waitForFunction(()=>!!window.openedLogin)
    checkRequest(new URL(await p.evaluate(()=>window.openedLogin)))
    if(mode==='warm') await p.evaluate(url=>window.receiveLink({url}),callback)
    else {
      await p.evaluate(url=>sessionStorage.setItem('qaLaunchUrl',url),callback)
      await p.reload({waitUntil:'commit'})
    }
  }
  await p.getByText(/Your Google account is pending/).waitFor({state:'visible',timeout:5000}).catch(async err=>{
    console.log(mode, {exchanges,logins,signedOut,challenge:!!challenge},faults, (await p.locator('body').innerText()).slice(-550))
    throw err
  })
  assert.equal(new URL(p.url()).search,'')
  assert.deepEqual([exchanges,logins,signedOut],[1,1,1])
  await p.goto(base+'/?code=qa-once')
  await p.getByText(/cancelled or expired/).waitFor()
  assert.equal(exchanges,1)
  await p.close()
  console.log('PASS simulated Google exchange, pending access and replay rejection',mode)
}
try {
  for(const mode of ['web','warm','cold']) await verify(mode)
  assert.deepEqual(faults,[])
} finally { await browser.close() }
