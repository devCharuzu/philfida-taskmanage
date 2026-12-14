import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { web, apk, openBuild, releaseCheck, snapshot } from './builds.mjs'
assert.ok(releaseCheck)
const browser=await chromium.launch({channel:'chrome'})
const faults=[]
async function run(bundle,role) {
  const mobile=bundle===apk
  const staff={ID:role==='Administrator'?'R13dev':'qa',Name:'Maria Santos',Role:role,Region:'Region XIII',
    Unit:'Planning Unit',Designation:'Project Assistant II',Email:'maria@example.invalid',Status:'Available',
    AccountStatus:'Active',authMethod:'manual'}
  const director={...staff,Name:'Andrea Ramos',Role:'Director',ID:'d'}
  const changes=[]
  const page=await openBuild(browser,bundle,faults,async (route,url)=>{
    const path=url.pathname.split('/').at(-1)
    const reply=json=>route.fulfill({json})
    if(path==='taskflow_login'||path==='taskflow_admin_login')return reply({token:'a'.repeat(72),revoke:'qa'})
    if(path==='taskflow_snapshot')return reply(snapshot({users:role==='Director'?[staff]:[staff,director]}))
    if(path==='taskflow_session'){
      const {p_action,p_input}=route.request().postDataJSON()
      if(p_action==='profile')return reply(staff)
      if(p_action==='edit'){
        changes.push(p_input)
        await new Promise(resolve=>setTimeout(resolve,220))
        if(changes.length===1)return route.abort('connectionreset')
        Object.assign(staff,{Name:p_input.name,Designation:p_input.designation})
        if(p_input.unit)staff.Unit=p_input.unit
        return reply(true)
      }
    }
    return reply([])
  })
  page.setDefaultTimeout(6500)
  const shots=async name=>{
    if(process.env.QA_SCREENSHOTS && role==='Employee') {
      await page.waitForTimeout(220)
      await page.screenshot({path:'.cache/profile14-'+(mobile?'phone':'web')+'-'+name+'.png'})
    }
  }
  async function fits() {
    const bad=await page.evaluate(()=>[...document.querySelectorAll('body,.profile-view,.profile-wrap,.profile-card,.settings-page,.settings-pane:not([hidden]),.personal-form')]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2).map(el=>el.className))
    assert.deepEqual(bad,[])
  }
  try{
    await page.evaluate(s=>localStorage.setItem('taskflow_tour_'+JSON.stringify([s.ID,s.Role]),'off'),staff)
    await page.fill('#login-id',staff.ID)
    await page.fill('#login-pass','example-only')
    await page.locator('form button[type=submit]').click()
    await page.getByRole('button',{name:'Close scheduled availability'}).click()
    await page.locator('.desk-account').click()
    const settings=page.locator('[data-tour=settings]')
    await settings.waitFor()
    assert.equal(await page.locator('#pf-name').count(),0)
    assert.equal(await page.locator('.director-card').count(),role==='Director'?0:1)
    await fits()
    await shots('overview')
    await settings.click()
    const form=page.locator('.personal-form')
    await form.waitFor()
    assert.ok(new URL(page.url()).pathname.endsWith('/settings'))
    assert.equal(await page.locator('.settings-page').locator('xpath=ancestor::*[@role="dialog"]').count(),0)
    assert.equal(await page.locator('.profile-view').count(),0)
    assert.equal(await page.locator('.desk-bar:visible').count(),1)
    assert.equal(await page.locator('#pf-name').inputValue(),staff.Name)
    assert.equal(await page.locator('#pf-unit').isDisabled(),role!=='Director')
    await shots('settings')
    if(mobile){
      for(const [width,height] of [[320,620],[720,360],[390,844]]){
        await page.setViewportSize({width,height})
        await fits()
      }
    }
    const nav=page.locator('.settings-body nav')
    await page.fill('#pf-name','  ')
    const save=page.locator('[data-tour=save-profile]')
    await save.click()
    await form.getByText('Full name is required.').waitFor()
    await page.fill('#pf-name','Maria Santos dela Cruz')
    await page.fill('#pf-designation','Senior Project Assistant')
    if(role==='Director')await page.selectOption('#pf-unit','Regional Office')
    await form.getByText('Change password').click()
    await page.fill('#pf-password','ExampleOnly8')
    await page.fill('#pf-confirm','ExampleOnly9')
    await save.click()
    await form.getByText('Passwords do not match.').waitFor()
    assert.equal(changes.length,0)
    await page.fill('#pf-password','')
    await page.fill('#pf-confirm','')
    for(const section of ['Notifications','Mobile app','Workspace tour','Personal details']){
      await nav.getByText(section,{exact:true}).click()
      await fits()
    }
    assert.equal(await page.locator('#pf-name').inputValue(),'Maria Santos dela Cruz')
    await save.evaluate(b=>{for(let i=0;i<25;i++)b.click()})
    await form.getByRole('alert').waitFor()
    assert.equal(changes.length,1)
    await save.evaluate(b=>{for(let i=0;i<25;i++)b.click()})
    await form.getByText('Personal details saved.').waitFor()
    assert.equal(changes.length,2)
    assert.equal(changes[1].password,undefined)
    assert.equal(changes[1].unit,role==='Director'?'Regional Office':undefined)
    await page.locator('.settings-heading button').click()
    await page.locator('.profile-name').getByText('Maria Santos dela Cruz').waitFor()
    await page.locator('.profile-info').getByText('Senior Project Assistant').waitFor()
    await fits()
    await page.getByRole('button',{name:'Edit details',exact:true}).click()
    assert.equal(await page.locator('#pf-name').inputValue(),staff.Name)
    if(mobile) await page.evaluate(()=>window.qaAndroidBack())
    else await page.goBack()
    await form.waitFor({state:'detached'})
    await settings.waitFor()
    assert.ok(!new URL(page.url()).pathname.endsWith('/settings'))
    await page.goForward()
    await form.waitFor()
    await page.locator('[data-view=calendar]:visible').click()
    await form.waitFor({state:'detached'})
    assert.ok(!new URL(page.url()).pathname.endsWith('/settings'))
    console.log('PASS profile, settings, validation, retry and repeated saves',role,mobile?'Android':'web')
  }finally{await page.close()}
}
try{
  for (const role of ['Employee','Director','Unit Head','Administrator','Records']) for(const bundle of [web,apk])await run(bundle,role)
  assert.deepEqual(faults,[])
}finally{await browser.close()}
