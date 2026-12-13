// Run with the disposable staging test accounts only. No real Android or OAuth traffic.
// Browser contexts serve only local files and can reach only the staging API.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import assert from 'node:assert/strict'
import { web, apk, previous, button, wait, openBuild } from './builds.mjs'

const id = 'QAEN-' + randomUUID().slice(0,8)
const name = 'QA Enrollment ' + id
const pass = randomUUID()
const accounts = readFileSync(join(homedir(), 'Library/Application Support/TaskFlow Staging/test-accounts.txt'),'utf8')
const director = accounts.match(/^Director\s+Employee ID\s+(\S+)\s+Password\s+(\S+)/m)
if (!director) throw Error('Check staging fixture format')
const browser = await chromium.launch({ channel:'chrome' })
const faults = []
const open = root => openBuild(browser,root,faults)
async function login(p, user, password, path) {
  await p.fill('#login-id',user)
  await p.fill('#login-pass',password)
  await p.locator('form button[type=submit]').click()
  if(path) {
    await p.waitForURL('**/'+path)
    if (path==='director') await p.getByText('Don’t open this automatically',{exact:true}).click()
    await button(p,'Done').click()
  }
}
try {
  console.log('Disposable staging fixture',id)
  const phone = await open(apk)
  await button(phone,'Create an account').click()
  assert.equal(await phone.inputValue('#reg-region'),'Region XIII')
  await phone.fill('#reg-id',id)
  await phone.fill('#reg-name',name)
  await phone.fill('#reg-pass',pass)
  await phone.fill('#reg-confirm-pass',pass)
  await button(phone,'Create Account').click()
  await wait(phone.getByText(/Registration submitted/))
  console.log('PASS registration from the packaged APK')
  const webEmployee = await open(web)
  await login(webEmployee,id,pass)
  await wait(webEmployee.getByText(/pending approval by the Director/))
  console.log('PASS no access before approval')
  const d = await open(web)
  await login(d,director[1],director[2],'director')
  await d.locator('button[data-view="users"]:visible').click()
  await button(d,'Actions for '+name).click()
  await d.locator('button:visible').filter({hasText:/Approve Account/}).click()
  await d.getByPlaceholder('Enter your password to confirm').fill(director[2])
  await d.locator('button:visible').filter({hasText:/^\s*Approve\s*$/}).click()
  await wait(phone.getByText('Account Approved',{exact:true}))
  console.log('PASS Director approval on web reaches the registering APK')
  await login(webEmployee,id,pass,'dashboard')
  await login(phone,id,pass,'dashboard')
  const old = await open(previous)
  await login(old,id,pass,'dashboard')
  console.log('PASS same employee on web, current and previous Android assets')
  await phone.reload()
  await phone.waitForURL('**/dashboard')
  await wait(button(phone,'Done'))
  assert.deepEqual(faults,[])
  console.log('PASS Android web session restored without a new login')
  await d.locator('button[data-view="profile"]:visible').click()
  const signout=d.locator('button:visible').filter({hasText:'Sign out'})
  await signout.click()
  await wait(d.locator('#login-id'))
} catch (err) {
  for (const c of browser.contexts()) for (const p of c.pages()) console.log(new URL(p.url()).pathname,
    await p.evaluate(() => ({modals:document.querySelectorAll('[role=dialog]').length, cards:document.querySelectorAll('.user-grid .person-card').length,alerts:document.querySelectorAll('[role=alert]').length})))
  if(err.name==='TimeoutError') console.log(err.message.split('\n').slice(0,5).join(' ').replaceAll(director[2],'[redacted]').replaceAll(pass,'[redacted]'))
  console.error('QA failed',err.name,err.stack.split('\n').filter(l=>l.includes('at ')&&l.includes('enrollment.mjs')).join(' '),faults)
  process.exitCode=1
} finally {
  await browser.close()
}
