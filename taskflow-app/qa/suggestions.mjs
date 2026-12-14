// Synthetic staff only. The signed APK's web assets and web build share the same fixture inbox.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { apk, web, openBuild, releaseCheck, button, snapshot } from './builds.mjs'

assert.ok(releaseCheck)
const browser = await chromium.launch({channel:'chrome'})
const faults = []
const file = readFileSync('public/philfida-seal.webp')
const shot = (bytes=file.length) => ({name:'sample.webp',mimeType:'image/webp',buffer:Buffer.concat([file],bytes)})
const limit = 5*1024*1024
const reports = []
const now = new Date().toISOString()
const profile = {ID:'employee',Name:'Sample Employee',Role:'Employee',Region:'Region XIII',
  Unit:'Planning Unit',Status:'Available',AccountStatus:'Active',authMethod:'manual'}
const supervisor = {...profile,ID:'director',Name:'Sample Director',Role:'Director'}

async function run(bundle,Role) {
  const admin = Role === 'Administrator'
  const staff = {...profile,ID:admin?'R13dev':Role.toLowerCase().replace(' ', '-'),Role}
  const ownTitle = Role + ' suggestion to remove'
  reports.push({kind:'Suggestion',title:ownTitle,subject:'Test removal',author:staff.ID,
    author_name:staff.Name,id:'own-'+staff.ID,created_at:now,status:'Resolved',attachments:0})
  let failOnce = Role==='Employee'
  const colleague = Role==='Employee' ? supervisor : profile
  const task = {TaskID:'T1',Title:'QA Task',EmployeeID:profile.ID,EmployeeName:profile.Name,Status:'Assigned',
    Instructions:'From: Sample Director',Archived:'FALSE',Priority:'Normal',Region:staff.Region,CreatedAt:now}
  const page = await openBuild(browser,bundle,faults,(route,url) => {
    const reply = json=>route.fulfill({json})
    const path = url.pathname.split('/').at(-1)
    const post = route.request().postDataJSON()
    if(path==='taskflow_snapshot')return reply(snapshot({
      users:[staff,colleague],tasks:[task],
      history:[{TaskID:'T1',Action:'Dispatched',Actor:supervisor.Name,ActorID:supervisor.ID,CreatedAt:now}],
      comments:[{ID:'c1',TaskID:'T1',TimeStamp:now,SenderName:colleague.Name,SenderID:colleague.ID,Message:'Hello'}],
    }))
    if(path==='taskflow_login' || path==='taskflow_admin_login')return reply({token:'x'.repeat(72),revoke:'test'})
    if(path==='taskflow_session' && post.p_action==='profile')return reply(staff)
    if(path==='Users')return reply([staff,colleague])
    if(path==='Tasks')return reply([task])
    if(path==='TaskHistory')return reply([{TaskID:'T1',Action:'Dispatched',Actor:supervisor.Name,ActorID:supervisor.ID,CreatedAt:now}])
    if(path==='Comments')return reply([{ID:'c1',TaskID:'T1',TimeStamp:now,SenderName:colleague.Name,SenderID:colleague.ID,Message:'Hello'}])
    if(path==='taskflow_feedback' || path==='taskflow_submit'){
      const {p_action,p_input:args} = post
      const action = p_action==='feedback'?'send':p_action
      assert.equal(post.p_token || route.request().headers()['x-taskflow-session'],'x'.repeat(72))
      const row = reports.find(r=>r.id===args.id)
      if(action==='count')return reply(reports.filter(r=>r.status==='Open').length)
      if(action==='send'){
        assert.ok(!admin)
        assert.deepEqual(Object.keys(args).sort(),['kind','screenshots','subject','title'])
        const id = String(reports.length+1)
        reports.unshift({...args,author:staff.ID,author_name:staff.Name,id,created_at:now,status:'Open',attachments:args.screenshots.length})
        return reply(path==='taskflow_submit'?{notifications:[]}:{id})
      }
      if(action==='list')return reply(reports.filter(r=>admin || r.author===staff.ID).map(({screenshots,...rest})=>rest))
      if(action==='delete'){
        assert.deepEqual(args,{id:'own-'+staff.ID})
        assert.equal(row.author,staff.ID)
        if(failOnce){failOnce=false;return route.fulfill({status:403,json:{message:'Report unavailable.'}})}
        reports.splice(reports.indexOf(row),1)
        return reply(true)
      }
      if(action==='image')return reply(row.screenshots[args.position-1])
      if(action==='status'){assert.ok(admin);row.status=args.status;return reply(true)}
      throw Error(action)
    }
    return reply([])
  })
  page.setDefaultTimeout(6500)
  try {
    await page.evaluate(user=>localStorage.setItem('taskflow_tour_'+JSON.stringify([user.ID,user.Role]),'off'),staff)
    await page.fill('#login-id',staff.ID)
    await page.fill('#login-pass','example-only')
    await page.locator('form button[type=submit]').click()
    await button(page,'Close scheduled availability').click()
    const sync = async color=>{
      colleague.ProfilePic = color ? await page.evaluate(color=>{
        const c=document.createElement('canvas')
        c.width=c.height=32
        const ctx=c.getContext('2d')
        ctx.fillStyle=color
        ctx.fillRect(0,0,32,32)
        return c.toDataURL('image/jpeg')
      },color) : ''
      await Promise.all([page.waitForResponse(r=>/\/rest\/v1\/(Users\?|rpc\/taskflow_snapshot)/.test(r.url())),
        page.evaluate(()=>window.dispatchEvent(new Event('taskflow-sync')))])
    }
    const photo = async selector=>page.waitForFunction(([sel,src])=>{
      const img=document.querySelector(sel+' img')
      return src ? img?.getAttribute('src')===src && img.naturalWidth>0 && img.clientWidth>0 : !img
    },[selector,colleague.ProfilePic])
    await sync('#883322')
    if(Role==='Employee'){
      await photo('.work-owner')
      await page.getByRole('button',{name:/Open chat for QA Task/}).first().click()
      await photo('[aria-label="Task chat"]')
      await sync('#008877')
      await photo('[aria-label="Task chat"]')
      await sync('')
      await photo('[aria-label="Task chat"]')
      await page.locator('[aria-label="Close chat"]:visible').first().click()
      await photo('.work-owner')
      await sync('#883322')
    }
    if(admin){
      await button(page,'Active').click()
      await photo('.person-identity')
      await page.locator('[data-view=monitor]:visible').click()
      await photo('.work-owner')
      await page.locator('[title="Personnel availability"]').first().click()
      await photo('[aria-label="Personnel status"]')
      await sync('#008877')
      await photo('[aria-label="Personnel status"]')
      await button(page.getByRole('dialog',{name:'Personnel status'}),'Close').first().click()
    }
    for(const width of [320,375,1024,1150,1280,1440]){
      await page.setViewportSize({width,height:760})
      assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.desk-bar,.desk-bottom')].every(el=>el.scrollWidth<=el.clientWidth+1)),Role+' nav '+width)
    }
    await page.setViewportSize({width:bundle===apk?320:1366,height:800})
    const target = admin?'inbox':'suggestions'
    await page.locator('[data-view='+target+']:visible').click()
    assert.equal(await page.locator('[data-view='+(admin?'suggestions':'inbox')+']').count(),0)
    if(!admin) {
      await button(page,'Report a bug').click()
      await page.getByLabel('Title',{exact:true}).fill(Role+' issue')
      await page.getByLabel('Subject',{exact:true}).fill('Screen freezes while saving')
      if(Role==='Employee'){
        const pick=page.getByLabel('Choose screenshots')
        await pick.setInputFiles(shot(limit+1))
        await page.getByText(/Each screenshot must/).waitFor()
        await pick.setInputFiles(Array.from({length:6},()=>shot()))
        await page.getByText(/Attach up to five/).waitFor()
        await pick.setInputFiles([shot(limit),shot(),shot(),shot(),shot()])
        await button(page,'Remove screenshot 3').click()
        await pick.setInputFiles(shot())
        await button(page,'Remove screenshot 5').waitFor()
      }
      if(process.env.QA_SCREENSHOTS && Role==='Employee')await page.screenshot({path:'.cache/submit-'+(bundle===web?'web':'apk')+'.png'})
      await button(page,'Send report').click()
      await page.getByText('Sent to your regional Administrator.').waitFor()
      assert.equal(reports[0].attachments,Role==='Employee'?5:0)
      await page.getByText(Role+' issue',{exact:true}).first().waitFor()
    } else {
      assert.equal(await page.getByRole('button',{name:'Send report'}).count(),0)
      await page.getByText('Employee issue',{exact:true}).first().click()
      assert.equal(await button(page.locator('details[open]'),'Delete report').count(),0)
      if(process.env.QA_SCREENSHOTS)await page.screenshot({path:'.cache/inbox-'+(bundle===web?'web':'apk')+'.png'})
      await page.getByRole('button',{name:'Screenshot 5',exact:true}).click()
      await page.waitForFunction(()=>document.querySelector('img[alt="Attached screenshot"]')?.naturalWidth>0)
      await button(page,'Close screenshot').click()
      await page.locator('details[open] select').selectOption('In review')
      await page.locator('details[open]').getByText('In review',{exact:true}).first().waitFor()
      assert.equal(reports.find(r=>r.author==='employee').status,'In review')
    }
    const own=page.locator('details').filter({hasText:ownTitle})
    await own.locator('summary').click()
    await button(own,'Delete report').click()
    await button(own,'Cancel').click()
    assert.ok(reports.some(r=>r.title===ownTitle))
    await button(own,'Delete report').click()
    await button(own,'Delete permanently').click()
    if(Role==='Employee'){
      await own.getByRole('alert').waitFor()
      assert.ok(reports.some(r=>r.title===ownTitle))
      await button(own,'Delete permanently').click()
    }
    await page.getByText('Report deleted.').waitFor()
    await page.getByText(Role==='Administrator'?'Employee issue':Role+' issue',{exact:true}).first().waitFor()
    assert.equal(await own.count(),0)
    assert.ok(!reports.some(r=>r.title===ownTitle))
    assert.ok(await page.evaluate(()=>{const w=document.querySelector('#workspace');return w.scrollWidth<=w.clientWidth+1}),'report width')
    console.log('PASS',bundle===apk?'Android':'web',Role)
  } catch(e) {
    console.log(Role,(await page.locator('body').innerText()).slice(-550),faults)
    await page.screenshot({path:'.cache/suggestions-failure.png'})
    throw e
  } finally {await page.close()}
}
try {
  for(const bundle of [web,apk]){
    reports.length=0
    for(const role of ['Employee','Director','Records','Unit Head','Administrator']) await run(bundle,role)
  }
  assert.deepEqual(faults,[])
} finally {await browser.close()}
