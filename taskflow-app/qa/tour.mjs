// Exercise the built clients offline with synthetic, role-specific staff and work.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { openBuild, web, apk, releaseCheck, snapshot } from './builds.mjs'

assert.ok(releaseCheck,'Run with --release-offline')
const browser = await chromium.launch({channel:'chrome'})
mkdirSync('.cache/tour-checks',{recursive:true})
const faults = []
const user = { ID:'tour-local', Name:'Alex Santos', Unit:'Admin', Office:'Admin', Email:'tour@example.test', Region:'Region XIII',
  AccountStatus:'Active', authMethod:'manual', Designation:'Staff', Status:'Available' }
const teammate = {...user,Name:'Taylor Cruz', Role:'Employee',ID:'example'}
const assignment = {TaskID:'EXAMPLE-1',Title:'Check the monthly field report',Instructions:'Review before submitting.',Category:'General',Status:'Assigned',
  EmployeeID:user.ID,EmployeeName:user.Name,Priority:'Normal',Region:user.Region,Archived:'FALSE',CreatedAt:new Date().toISOString()}
const submit = async p => {
  await p.fill('#login-id',user.ID)
  await p.fill('#login-pass','Example-local-only')
  await p.locator('form button[type=submit]').click()
}
async function check(role, width, mobile, empty = false) {
  const staff = {...user, Role:role}
  const id = role.replace(' ','')+'-'+width+(empty?'-empty':'')
  const writes=[]
  const page = await openBuild(browser,mobile?apk:web,faults,(route,url)=>{
    const req = route.request()
    const reply = json=>route.fulfill({json})
    const path = url.pathname.split('/').at(-1)
    if(path==='taskflow_snapshot')return reply(snapshot({users:[staff,teammate],tasks:empty?[]:[assignment]}))
    if(path==='taskflow_login') return reply({token:'a'.repeat(72),revoke:'sample'})
    if(path==='taskflow_session') {
      const action=req.postDataJSON().p_action
      if(action==='profile')return reply(staff)
      if(!['touch','schedules','calendar-list'].includes(action)) writes.push(action)
      return reply([])
    }
    if(path==='taskflow_feedback' && req.postDataJSON().p_action==='count')return reply(0)
    if(path==='taskflow_revoke') return route.fulfill({status:204})
    if(req.method()!=='GET') writes.push(path)
    if(path==='Users')return reply([staff,teammate])
    if(path==='Tasks')return reply(empty?[]:[assignment])
    return reply([])
  })
  const tour=page.locator('dialog.tour')
  const ready=page.locator('dialog.tour[data-ready]')
  const size={width,height:width<370?680:820}
  await page.setViewportSize(size)
  const snap=async name=>page.screenshot({path:'.cache/tour-checks/'+id+'-'+name+'.png'})
  page.on('pageerror',e=>console.log(id,e.message.slice(0,125)))
  try {
    await submit(page)
    await ready.waitFor({timeout:6000})
    if(!empty)await page.locator('.work-title').first().waitFor({state:'visible',timeout:6000})
    const seen=[]
    for(let i=0;i<45;i++) {
      await ready.waitFor({timeout:5000})
      const info=await ready.evaluate(el=>{
        const target=[...document.querySelectorAll(el.dataset.target)].find(n=>n.getClientRects().length)
        const t=target.getBoundingClientRect(), f=el.querySelector('.tour-focus').getBoundingClientRect()
        const c=el.querySelector('.tour-card').getBoundingClientRect()
        let clipped=false
        for(let p=target.parentElement;p;p=p.parentElement) {
          const b=p.getBoundingClientRect()
          const style=getComputedStyle(p)
          if (style.overflowY!=='visible' && (t.top<b.top-1||t.bottom>b.bottom+1)) clipped=true
        }
        const card = c.x>=0 && c.right<=innerWidth+1 && c.y>=0 && c.bottom<=innerHeight+1
        const overlap=c.left<f.right && c.right>f.left && c.top<f.bottom && c.bottom>f.top
        const fit=t.x>=f.left-4 && t.right<=f.right+4 && t.top>=f.top-4 && t.bottom<=f.bottom+4
        const wide=[...document.querySelectorAll('#workspace,.desk-bar,.desk-bottom')].some(n=>n.scrollWidth>n.clientWidth+2)
        return {index:el.querySelector('.tour-head span').textContent, title:el.querySelector('h2').textContent,
          target:el.dataset.target,card,overlap,fit,clipped, overflow:wide,
          short:el.querySelector('.tour-copy').clientHeight<40,
          rect:[t.left,t.top,t.width,t.height,f.left,f.top,f.width,f.height,c.top,c.height].map(Math.round)}
      })
      if(!info.card || !info.fit || info.overlap || info.short || info.clipped || info.overflow) {
        console.log('LAYOUT',id,JSON.stringify(info))
        faults.push([id,i,info.title])
        await snap(i)
      }
      if(process.env.QA_SCREENSHOTS && [0,2,4,7,10,12,14,17,19,21,23,25,27].includes(i))await snap(i)
      seen.push(info.title)
      if(info.title==='You’re ready')break
      const next = tour.getByRole('button',{name:'Next'})
      await next.click({timeout:7000})
      await page.waitForFunction(prev=>document.querySelector('.tour-head span')?.textContent!==prev,info.index,{timeout:2500})
    }
    assert.equal(seen.at(-1),'You’re ready')
    assert.equal(seen.includes('Review pending accounts'),['Director','Administrator'].includes(role))
    assert.equal(seen.includes('Choose recipients'),!['Employee','Administrator'].includes(role))
    assert.equal(seen.includes('Search and restore'),['Director','Records','Administrator'].includes(role))
    assert.equal(seen.includes('Android alerts'),mobile)
    assert.equal(seen.includes('Home screen widget'),mobile)
    assert.equal(seen.includes('Chat about a task'),!empty)
    assert.equal(seen.includes('Add a reminder'),true)
    assert.deepEqual(writes,[])
    await tour.getByRole('button',{name:'Back'}).click()
    await ready.getByRole('button',{name:'Next'}).click()
    await ready.getByRole('checkbox').check()
    await ready.getByRole('button',{name:'Finish'}).click()
    await tour.waitFor({state:'detached'})
    await page.getByRole('button',{name:'Close scheduled availability'}).click()
    assert.equal(await page.locator('.desk-account').getAttribute('aria-current'),null)
    if (role==='Administrator') await page.locator('[data-view=monitor]:visible').click()
    if (!empty) {
      await page.locator('.work-title').first().click()
      assert.equal(await page.locator('.work-title').first().getAttribute('aria-expanded'),'true')
    }
    await page.locator('.desk-account').click()
    await page.locator('[data-tour=settings]').click()
    const toggle=page.getByRole('switch',{name:'Show at every sign-in'})
    const widget=page.getByRole('switch',{name:'Show my tasks'})
    if (mobile) {
      await page.locator('.settings-body nav').getByText('Mobile app').click()
      await widget.waitFor()
      assert.ok(!await widget.isChecked())
      await widget.check()
      await page.getByRole('button',{name:'Add to home screen'}).click()
      await page.getByText('Confirm placement on your home screen.').waitFor()
      assert.ok(await page.evaluate(()=>window.qaWidgetPin && window.qaWidgetSync > 0))
      await widget.uncheck()
      await page.getByRole('button',{name:'Add to home screen'}).waitFor({state:'detached'})
    } else assert.equal(await widget.count(),0)
    const tourTab = page.locator('.settings-body nav').getByText('Workspace tour')
    await tourTab.click()
    assert.ok(await toggle.isChecked())
    await toggle.uncheck()
    await page.getByRole('button',{name:'Start tour'}).click()
    await ready.getByRole('button',{name:'Skip tour'}).click()
    assert.equal(await page.locator('.settings-page').count(),0)
    assert.equal(await page.locator('.desk-account').getAttribute('aria-current'),'page')
    await page.locator('[data-tour=settings]').click()
    await tourTab.click()
    assert.ok(!await toggle.isChecked())
    if (role==='Employee' && !empty) {
      const signInAgain = async () => {
        await page.locator('.settings-heading button').click()
        await page.getByRole('button',{name:'Sign out',exact:true}).click()
        await submit(page)
      }
      await signInAgain()
      await page.getByRole('button',{name:'Close scheduled availability'}).click()
      assert.equal(await tour.count(),0)
      await page.locator('.desk-account').click()
      await page.locator('[data-tour=settings]').click()
      await tourTab.click()
      await toggle.check()
      await signInAgain()
      await ready.waitFor()
      for(const size of [{width:720,height:360},{width:1100,height:700},{width:360,height:720}]) {
        await page.setViewportSize(size)
        await page.waitForFunction(()=>{
          const t = [...document.querySelectorAll('[data-view=my-tasks]')].find(el=>el.getClientRects().length).getBoundingClientRect()
          const r = document.querySelector('.tour-focus').getBoundingClientRect()
          return Math.abs(r.left-t.left)<8 && Math.abs(r.top-t.top)<8 && Math.abs(r.width-t.width)<12
        },undefined,{timeout:3000})
      }
      await page.keyboard.press('Escape')
      await tour.waitFor({state:'detached'})
    }
    console.log('PASS',id,seen.length,'steps, replay, preference, task selection')
  } catch (e) {
    await snap('failure')
    console.log('FAIL',id, (await page.locator('body').innerText()).slice(-260))
    throw e
  } finally {await page.close()}
}
try {
  for(const role of ['Director','Employee','Unit Head','Records','Administrator']) {
    await check(role,role==='Records'?1024:1366,false)
    if(!process.env.WEB_ONLY) await check(role,role==='Employee'?320:375,true)
  }
  await check('Employee',360,false,true)
  assert.deepEqual(faults,[])
} finally {await browser.close()}
