// Offline production bundles only. The mock never contacts either project.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { openBuild, web, apk, releaseCheck, snapshot } from './builds.mjs'
import { readFileSync } from 'node:fs'

assert.ok(releaseCheck)
const browser = await chromium.launch({ channel:'chrome' })
const faults = []
const photo = readFileSync('public/philfida-seal.webp')
const limit = 10 * 1024 * 1024
const sample = bytes => ({ name:'portrait.webp', mimeType:'image/webp', buffer:Buffer.concat([photo], bytes) })
const button = (page,name) => page.getByRole('button',{ name:new RegExp(name+'$') })
async function run(bundle,Role) {
  const admin=Role==='Administrator'
  const staff={ID:admin?'R13dev':'example',Name:'Test Account',Role,Region:'Region XIII',Unit:'Planning Unit',AccountStatus:'Active',Status:'Available',authMethod:'manual'}
  const target={...staff,ID:'fixture',Name:'Test Director',Role:'Director'}
  let edit
  const page=await openBuild(browser,bundle,faults,(route,url)=>{
    const path=url.pathname.split('/').at(-1)
    const response=json=>route.fulfill({json})
    const body=route.request().postDataJSON()
    if(path==='taskflow_snapshot')return response(snapshot({users:[staff,target]}))
    if(path===(admin?'taskflow_admin_login':'taskflow_login')){
      assert.equal(body.p_id,staff.ID)
      return response({token:'t'.repeat(72),revoke:'sample'})
    }
    if(path==='taskflow_session'){
      const {p_action:action,p_input:args}=body
      if(action==='profile')return response(staff)
      if(action==='account-details')return response({manual:true,status:'Available'})
      if(action==='account-edit'){edit=args;return response({emailPending:false})}
      if(action==='profile-photo'){staff.ProfilePic=args.photo;return response(true)}
      if(action==='diagnostics')return response({sessions:3,alerts:{waiting:0,accepted:2},events:[],checkedAt:new Date().toISOString()})
      return response([])
    }
    if(path==='Users')return response([staff,target])
    return response([])
  })
  page.setDefaultTimeout(6500)
  try {
    await page.evaluate(user=>localStorage.setItem('taskflow_tour_'+JSON.stringify([user.ID,user.Role]),'off'),staff)
    await page.fill('#login-id',admin?'R13 dev':staff.ID)
    if(admin){
      await page.fill('#login-pass','password')
      await page.locator('form button[type=submit]').click()
      const dialog=page.getByRole('dialog',{name:'Set password'})
      await dialog.waitFor()
      const fields=dialog.locator('input[autocomplete="new-password"]')
      assert.equal(await fields.count(),2)
      const fieldTypes=()=>fields.evaluateAll(list=>list.map(field=>field.type))
      assert.deepEqual(await fieldTypes(),['password','password'])
      await fields.first().fill('example for toggle only')
      await button(dialog,'Show passwords').click()
      assert.deepEqual(await fieldTypes(),['text','text'])
      await button(dialog,'Hide passwords').click()
      assert.deepEqual(await fieldTypes(),['password','password'])
      assert.equal(await fields.first().inputValue(),'example for toggle only')
      await button(page,'Cancel').click()
    }
    await page.fill('#login-pass','example-only')
    await page.locator('form button[type=submit]').click()
    await button(page,'Close scheduled availability').click()
    if(admin) {
      assert.ok(page.url().includes('/administrator'))
      await button(page,'Active').click()
      await button(page,'Actions for Test Director').click()
      await button(page,'Edit User').click()
      const editor=page.getByRole('dialog',{name:'Edit user'})
      await editor.getByLabel('Full name').fill('Test Records')
      await editor.locator('#eu-role').selectOption('Records')
      await editor.getByLabel('Office',{exact:true}).fill('Regional Office')
      await button(editor,'Save changes').click()
      await page.getByPlaceholder('Enter your password to confirm').last().fill('sample-secret')
      await page.getByRole('button',{name:/Save$/}).last().click()
      await page.getByText('Account updated.').waitFor()
      assert.equal(edit.role,'Records')
      assert.equal(edit.name,'Test Records')
      assert.equal(edit.office,'Regional Office')
      await page.locator('[data-view=monitor]:visible').click()
      assert.equal(await page.locator('.dispatch-action,.dispatch-form').count(),0)
    }
    await page.locator('.desk-account').click()
    const picker=page.getByLabel('Choose profile photo')
    await picker.setInputFiles(sample(limit+1))
    await page.getByText('Choose a photo of 10 MB or less.').waitFor()
    assert.equal(staff.ProfilePic,undefined)
    await picker.setInputFiles(sample(limit))
    await button(page,'Save photo').click()
    await page.locator('.desk-account img').waitFor()
    assert.ok(staff.ProfilePic.startsWith('data:image/jpeg;base64,')&&staff.ProfilePic.length<131072)
    await page.locator('[aria-label="Profile photo"]').getByText('Remove',{exact:true}).click()
    await button(page,'Remove photo').click()
    await page.locator('.desk-account img').waitFor({state:'detached'})
    assert.equal(staff.ProfilePic,'')
    await page.locator('[data-tour=settings]').click()
    assert.equal(await page.getByText('Developer tools',{exact:true}).count(),Number(admin))
    if(admin) {
      await page.getByText('Developer tools',{exact:true}).click()
      await page.getByText(/3 active sessions/).waitFor()
    }
    console.log('PASS',bundle===web?'web':'Android',Role)
  } catch(error) {
    console.log(Role,(await page.locator('body').innerText()).slice(-650),faults)
    await page.screenshot({path:'.cache/admin-failure.png'})
    throw error
  } finally { await page.close() }
}
try {
  for(const bundle of [web,apk])for(const role of ['Administrator','Employee','Director','Records','Unit Head'])await run(bundle,role)
  assert.deepEqual(faults,[])
} finally {await browser.close()}
