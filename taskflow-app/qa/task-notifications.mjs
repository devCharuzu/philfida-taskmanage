// Run against the built clients with synthetic staff and no network access.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { apk, web, openBuild, releaseCheck, button, snapshot } from './builds.mjs'

assert.ok(releaseCheck)
const browser = await chromium.launch({channel:'chrome'})
const faults = []
const now = new Date().toISOString()
const employee = {ID:'employee',Name:'Sample Employee',Role:'Employee',Region:'Region XIII',
  Unit:'Planning Unit',Status:'Available',AccountStatus:'Active',authMethod:'manual'}
const records = {...employee,ID:'sender',Name:'Sample Records',Role:'Records'}
const task = {TaskID:'target',Title:'[DOC-7] Committee meeting',EmployeeID:employee.ID,
  EmployeeName:employee.Name,Status:'Completed',Archived:'FALSE',Priority:'Urgent',Category:'Meeting',
  Region:employee.Region,CreatedAt:now,Instructions:'Review the meeting agenda.\n' + 'Background information. '.repeat(16) + 'Final line.'}
const tasks = [task,...Array.from({length:12},(_,i)=>({...task,TaskID:'other'+i,
  Title:'Committee meeting',Instructions:'A different assignment',Status:'Assigned'}))]

async function run(bundle,Role) {
  const mobile = bundle === apk
  const staff = Role==='Employee'?employee:{...employee,ID:Role==='Administrator'?'R13dev':'staff',Role}
  if (Role==='Director') staff.Status = 'On Leave — Wellness Leave: Rest (2026-12-14 to 2026-12-15)'
  const notes = Array.from({length:7},(_,i)=>({ID:100-i,UserID:staff.ID,TaskID:task.TaskID,
    Message:i===6?'Open completed assignment':i===0?'Chat about this task':'Another event '+i,
    Type:i===0?'chat':'task',IsRead:'FALSE',CreatedAt:now}))
  const page = await openBuild(browser,bundle,faults,(route,url)=>{
    const reply = json=>route.fulfill({json})
    const path = url.pathname.split('/').at(-1)
    const post = route.request().postDataJSON()
    if(path==='taskflow_snapshot')return reply(snapshot({
      users:staff===employee?[employee,records]:[staff,employee,records], tasks, notifications:notes,
      history:[{TaskID:task.TaskID,Action:'Dispatched',Actor:records.Name,ActorID:records.ID,CreatedAt:now}],
    }))
    if(path==='taskflow_login' || path==='taskflow_admin_login')return reply({token:'x'.repeat(72),revoke:'test'})
    if(path==='taskflow_session' && post.p_action==='profile')return reply(staff)
    if(path==='taskflow_session' && post.p_action==='resolve')return reply({kind:'task',id:94,taskId:task.TaskID})
    if(path==='Users')return reply(staff===employee?[employee,records]:[staff,employee,records])
    if(path==='Tasks')return reply(tasks)
    if(path==='TaskHistory')return reply([{TaskID:task.TaskID,Action:'Dispatched',Actor:records.Name,ActorID:records.ID,CreatedAt:now}])
    if(path==='Notifications' && route.request().method()==='GET')return reply(notes)
    if(path==='taskflow_feedback' && post.p_action==='count')return reply(0)
    return reply([])
  })
  page.setDefaultTimeout(6000)
  const active = page.locator('article[data-highlighted]')
  const verifyTask = async () => {
    await active.locator('.work-title[aria-expanded=true]:focus').waitFor()
    await active.getByText('#DOC-7',{exact:true}).waitFor()
    assert.equal(await active.count(),1)
    assert.equal(await page.getByRole('dialog').count(),0)
    assert.equal(await page.locator('main').getAttribute('aria-label'),Role==='Employee'?'My tasks':'Monitor')
    if(Role==='Unit Head')await page.locator('.work-source [aria-pressed=true]').filter({hasText:'Records'}).waitFor()
    assert.ok(await active.evaluate(el=>{
      const main=document.querySelector('main'), rect=el.getBoundingClientRect()
      return rect.top>=main.getBoundingClientRect().top-1 && rect.top<innerHeight-100 && main.scrollWidth<=main.clientWidth+1
    }),'target in viewport without horizontal overflow')
  }
  try {
    await page.evaluate(s=>localStorage.setItem('taskflow_tour_'+JSON.stringify([s.ID,s.Role]),'off'),staff)
    await page.fill('#login-id',staff.ID)
    await page.fill('#login-pass','example-only')
    await page.locator('form button[type=submit]').click()
    await button(page,'Close scheduled availability').click()
    await page.locator('[data-view=calendar]:visible').click()
    await page.locator('[data-tour=new-reminder]').click()
    await page.locator('.reminder-types button').filter({hasText:'Leave'}).click()
    await page.locator('#calendar-leave-type').selectOption('Wellness Leave')
    await page.locator('.desk-account').click()
    if(Role==='Director'){
      await page.getByRole('button',{name:/Edit Details/}).click()
      assert.equal(await page.locator('#profile-leave-type').inputValue(),'Wellness Leave')
      await page.locator('#profile-leave-type').selectOption('Sick Leave')
      await page.locator('#profile-leave-type').selectOption('Wellness Leave')
      await button(page,'Close').click()
    } else {
      await page.locator('[data-tour=presence] button').filter({hasText:'Schedule Leave'}).click()
      const choice=page.getByRole('button',{name:/Wellness Leave/i})
      await choice.click()
      assert.equal(await choice.getAttribute('aria-pressed'),'true')
      await button(page.getByRole('dialog',{name:'Schedule leave'}),'Close').click()
    }
    await button(page,'Notifications').click()
    await button(page,'See more').click()
    await page.getByText('Open completed assignment',{exact:true}).click()
    await verifyTask()
    if(process.env.QA_SCREENSHOTS && ['Employee','Director'].includes(Role))await page.screenshot({animations:'disabled',path:'.cache/task12-'+Role+'-'+(mobile?'mobile':'web')+'.png'})
    await button(active,'See more').click()
    await active.getByText(/Final line/).waitFor()
    await button(active,'Show less').click()
    await button(active,'Back to notifications').click()
    await button(page,'Close notifications').click()
    await button(active,'Close task details').click()
    assert.equal(await active.count(),0)
    await page.locator('.task-search input').fill('nonmatching query')
    await page.evaluate(mobile=>{
      if(mobile)localStorage.setItem('taskflow_pending_alert','example')
      else sessionStorage.setItem('taskflow_pending_notification','94')
      window.dispatchEvent(new Event('taskflow-route'))
    },mobile)
    await verifyTask()
    assert.equal(await page.locator('.task-search input').inputValue(),'')
    await button(active,'Back to notifications').click()
    await page.getByText('Chat about this task',{exact:true}).click()
    await page.getByRole('dialog',{name:'Task chat'}).waitFor()
    console.log('PASS',mobile?'Android':'web',Role)
  } catch(e) {
    console.log(Role,(await page.locator('body').innerText()).slice(-430),faults)
    await page.screenshot({path:'.cache/task12-failure.png'})
    throw e
  } finally { await page.close() }
}

try {
  for(const bundle of [web,apk]) for(const role of ['Employee','Director','Records','Unit Head','Administrator'])await run(bundle,role)
  assert.deepEqual(faults,[])
} finally { await browser.close() }
