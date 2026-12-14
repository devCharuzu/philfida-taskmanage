import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { web, apk, openBuild, releaseCheck, button } from './builds.mjs'

// Called only by the isolated synthetic PostgreSQL load test. No hosted calls.
export async function exerciseButtons(db, read, submit) {
  assert.ok(releaseCheck)
  for (const bundle of [web, apk]) await exerciseBundle(bundle, db, read, submit)
}

async function exerciseBundle(bundle, db, read, submit) {
  const platform = bundle === web ? 'web' : 'Android'
  const message = 'Test response loss on ' + platform
  const browser = await chromium.launch({ channel:'chrome' })
  const faults = []
  const calls = []
  const staff = {ID:'u4',Name:'Staff 4',Region:'Region XIII',Role:'Employee',
    Status:'Available',AccountStatus:'Active',authMethod:'manual'}
  let release
  const hold = new Promise(resolve=>{release=resolve})
  let logins = 0
  let loseReply = true
  try {
    const page = await openBuild(browser,bundle,faults,async (route,url)=>{
      const req = route.request()
      const path = url.pathname.split('/').at(-1)
      const json = body=>route.fulfill({json:body})
      if (path==='taskflow_login') {
        logins++
        await new Promise(resolve=>setTimeout(resolve,150))
        return json({token:'test-4',revoke:'fixture'})
      }
      if (path==='taskflow_session' && req.postDataJSON()?.p_action==='profile') return json(staff)
      if (path==='taskflow_snapshot' || path==='taskflow_submit') {
        assert.equal(req.headers()['x-taskflow-session'],'test-4')
        const args = req.postDataJSON()
        if (path==='taskflow_snapshot') return json(await read(db,args.p_revision))
        calls.push(args)
        await hold
        const result = await submit(db,args.p_action,args.p_input,args.p_request)
        if (args.p_action==='chat' && loseReply) {
          loseReply = false
          return route.abort('connectionreset')
        }
        return json(result)
      }
      return json([])
    })
    page.setDefaultTimeout(7000)
    await page.evaluate(s=>localStorage.setItem('taskflow_tour_'+JSON.stringify([s.ID,s.Role]),'off'),staff)
    await page.fill('#login-id',staff.ID)
    await page.fill('#login-pass','example-only')
    await page.locator('form button[type=submit]').evaluate(el=>{for(let i=0;i<20;i++) el.click()})
    await button(page,'Close scheduled availability').click()
    assert.equal(logins,1)
    const steps = page.locator('.task-step')
    await steps.nth(1).waitFor()
    await steps.evaluateAll(buttons=>{
      for (let i=0; i<20; i++) { buttons[0].click(); buttons[1].click() }
    })
    await page.waitForFunction(()=>document.querySelectorAll('.task-step:disabled').length===2)
    await page.waitForTimeout(300)
    assert.equal(calls.length,2)
    assert.notEqual(calls[0].p_input.taskId,calls[1].p_input.taskId)
    release()
    await page.waitForFunction(()=>document.querySelectorAll('.task-step:disabled').length===0)
    assert.equal(calls.length,2)
    await page.locator('button[title="Open chat"]').first().click()
    const box = page.getByLabel('Message',{exact:true})
    await box.fill(message)
    const send = button(page,'Send message')
    await send.evaluate(el=>{for(let i=0;i<20;i++) el.click()})
    await page.waitForFunction(()=>!document.querySelector('button[aria-label="Send message"]').disabled)
    assert.equal(calls.length,3)
    await send.click()
    await page.waitForFunction(()=>document.querySelector('textarea[aria-label="Message"]').value==='')
    assert.equal(calls.length,4)
    assert.deepEqual(calls[2],calls[3])
    const {rows} = await db.query(`select count(*)::int n from public."Comments" where "Message"=$1`,[message])
    assert.equal(rows[0].n,1)
    assert.deepEqual(faults,[])
    console.log(platform, '20 login clicks, 40 rapid task clicks, 20 chat clicks and retry after lost response passed.')
  } finally {
    release()
    await browser.close()
  }
}
