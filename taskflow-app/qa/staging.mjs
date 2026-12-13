// Run only against the manual-login pilot with disposable fixtures (see STAGING.md).
// This suite drives the real web UI. Native delivery requires a device as well.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = 'http://127.0.0.1:4176'
const pilot = 'https://xlznbtxjbnythugldcpc.supabase.co'
const { TASKFLOW_QA_PREFIX: prefix, TASKFLOW_QA_PASSWORD: password } = process.env
assert(/^WQ[A-Z0-9]{5}$/.test(prefix) && password?.length >= 16, 'Load the disposable QA fixture credentials')
const run = 'Review ' + Date.now()
const browser = await chromium.launch({ channel: 'chrome' })
const routes = { D: 'director', R: 'records', H: 'unithead', E: 'dashboard' }
const button = (page, name) => page.getByRole('button', { name, exact: true })
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 23000 })
const tab = (p, view) => p.locator('button[data-view="' + view + '"]:visible').click()
const row = (p, title) => p.locator('.work-item').filter({ hasText: title }).first()
const refresh = (p) => p.evaluate(() => window.dispatchEvent(new Event('taskflow-sync')))
const faults = []

async function login(role, phone = false) {
  const p = await browser.newPage({
    viewport: phone ? { width: 360, height: 780 } : { width: 1440, height: 940 },
    isMobile: phone,
    hasTouch: phone,
    timezoneId: 'Asia/Manila',
    serviceWorkers: 'block',
  })
  p.setDefaultTimeout(10000)
  p.on('pageerror', (e) => faults.push(role + ' ' + e.name))
  p.on('dialog', async (d) => {
    if (d.type() === 'confirm' && d.message().startsWith('Unsend this message')) await d.accept()
    else {
      faults.push(role + ' unexpected dialog')
      await d.dismiss()
    }
  })
  // Keep the browser off production even if port 4176 is reused by another server.
  await p.route('**/*', (route) =>
    [url, pilot].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort(),
  )
  await p.goto(url)
  await visible(p.getByText(/Staging · Use test accounts only/))
  await p.fill('#login-id', prefix + '-' + role)
  await p.fill('#login-pass', password)
  await p.locator('form button[type=submit]').click()
  await p.waitForURL('**/' + routes[role])
  await p.getByText('Don’t open this automatically', { exact: true }).click()
  await button(p, 'Done').click()
  assert.equal(await p.locator('[data-view=users]:visible').count(), Number(role === 'D'))
  assert.equal(await button(p, 'Phone tests').count(), Number(role === 'D'))
  return p
}

async function checkPhones(p) {
  await button(p, 'Phone tests').click()
  const panel = p.getByRole('dialog', { name: 'Phone tests' })
  const select = panel.getByLabel('Staging account')
  await select.selectOption(prefix + '-E')
  await visible(panel.getByText('0 active phones'))
  await visible(panel.getByText('No recent Android alerts for this account.'))
  // Intercept only the QA head's history. Never send alerts or mark a physical result.
  const endpoint = pilot + '/rest/v1/rpc/taskflow_pilot_phone_status'
  await p.route(endpoint, route => {
    if (route.request().postDataJSON().p_staff !== prefix + '-H') return route.fallback()
    return route.fulfill({ json: {
      channels: { active: 1, tasks: 1, chats: 1 },
      recent: ['test', 'task', 'chat'].map(kind => ({
        kind, ref: 'simulated-' + kind, attempts: 1, state: 'accepted',
        created: '2026-12-13T17:00:00Z', accepted: '2026-12-13T17:00:03Z',
      })),
    } })
  })
  await select.selectOption(prefix + '-H')
  await visible(panel.getByText('Setup check only'))
  await visible(panel.getByText('0 / 40 checked'))
  await panel.locator('summary').filter({hasText:'Device checks'}).click()
  await panel.getByLabel('Hardware Back and chat keyboard').selectOption('failed')
  await visible(panel.getByText('0 / 40 checked'))
  await panel.getByLabel(/^Task result/).selectOption('opened')
  await panel.getByLabel(/^Chat result/).selectOption('missing')
  await p.keyboard.press('Escape')
  await button(p, 'Phone tests').click()
  await visible(panel.getByText('2 / 40 checked'))
  const downloading = p.waitForEvent('download')
  await button(p, 'Export results').click()
  const download = await downloading
  const stream = await download.createReadStream()
  let raw = ''
  for await (const chunk of stream) raw += chunk.toString()
  const report = JSON.parse(raw)
  assert.equal(report.summary.onTime, 1)
  assert.equal(report.checks.filter(item => item.result === "failed").length,1)
  assert.equal(report.pilotChecksMet,false)
  assert.equal(report.records.length, 2)
  assert.ok(!raw.includes(prefix) && !raw.includes('simulated-'))
  await button(p, 'Close phone tests').click()
  await p.unroute(endpoint)
  console.log('PASS Director phone status, simulated observations and anonymous export')
}

async function checkLocations(director, records) {
  await tab(director, 'users')
  await director.getByLabel('Search users').fill(prefix + '-R')
  await director.locator('.people-filters button').filter({ hasText: /^Active/ }).click()
  await director.getByLabel('Actions for QA Test Records').click()
  const response = director.waitForResponse(r => r.url().startsWith(pilot + '/rest/v1/Users?'))
  await refresh(director)
  await response
  await director.locator('button:visible').filter({ hasText: /^\s*Edit User\s*$/ }).click()
  await tab(records, 'profile')
  const assigned = await records.inputValue('#pf-unit')
  assert.ok(assigned)
  assert.equal(await director.inputValue('#eu-unit'), assigned)
  assert.equal(await records.locator('#pf-unit').isDisabled(), true)
  const options = (p, id) => p.locator(id + ' option').evaluateAll(list => list.map(o => o.value).filter(Boolean))
  const choices = await options(director, '#eu-unit')
  assert.deepEqual(choices, await options(records, '#pf-unit'))
  assert.ok(choices.includes('Planning Unit') && choices.includes('Regional Office'))
  await director.locator('button:visible').filter({ hasText: /^\s*Cancel\s*$/ }).click()
  console.log('PASS Director and Records see the same unit or office')
}

async function dispatch(p, title, deadline) {
  await tab(p, 'monitor')
  await button(p, 'Dispatch task').click()
  await p.fill('#task-title', title)
  await p.getByLabel('Assign task to QA Test Employee', { exact: true }).check()
  if (deadline) await p.fill('#task-date', deadline)
  await p
    .locator('.dispatch-form button')
    .filter({ hasText: /Dispatch to 1 person/ })
    .click()
  await p.locator('#task-title').waitFor({ state: 'hidden' })
  await visible(row(p, title))
}

async function checkTask(records, head, staff) {
  const title = run + ' task'
  const deadline = '2035-02-19T16:30'
  await dispatch(records, title, deadline)
  const assignment = row(records, title)
  assert.equal(
    new Date(await assignment.locator('time').first().getAttribute('datetime')).toISOString(),
    '2035-02-19T08:30:00.000Z',
  )
  await assignment.getByTitle('Details and actions').click()
  await assignment.getByText('Edit task').click()
  assert.equal(await records.inputValue('#edit-Deadline'), deadline)
  await records.fill('#edit-Instructions', 'QA revision')
  await records.locator('button:visible').filter({ hasText: 'Save Changes' }).click()
  await records.locator('#edit-Title').waitFor({ state: 'hidden' })
  await tab(head, 'monitor')
  await refresh(head)
  await head.locator('.work-source button').filter({ hasText: 'Records' }).click()
  const item = row(head, title)
  await visible(item)
  await item.getByTitle('Details and actions').click()
  await visible(item.getByText('QA revision'))
  assert.equal(await item.getByText('Edit task').count(), 0)
  await refresh(staff)
  const personal = row(staff, title)
  await personal.getByText('Accept', { exact: true }).click()
  await personal.getByText('Complete', { exact: true }).click()
  await visible(personal.locator('[data-state=Completed]'))
  await refresh(records)
  await visible(records.locator('[data-stage=Completed] .work-item').filter({ hasText: title }))
  console.log('PASS Records dispatch, Manila deadline, unit oversight, acceptance and completion')
  return title
}

async function checkChat(records, staff, title) {
  for (const p of [records, staff]) await row(p, title).getByTitle('Open chat').click()
  const message = run + ' live'
  await records.getByLabel('Message', { exact: true }).fill(message)
  await button(records, 'Send message').click()
  await visible(records.getByText(message, { exact: true }))
  await refresh(staff)
  await visible(staff.getByText(message, { exact: true }))
  await staff.locator('[aria-label="Close chat"]:visible').click()
  await refresh(staff)
  await row(staff, title).getByTitle('Open chat').locator('b').waitFor({ state: 'hidden' })
  await button(records, 'Message options').click()
  await records.locator('button:visible').filter({ hasText: 'Unsend' }).click()
  await visible(records.getByText('You unsent a message'))
  await records.locator('[aria-label="Close chat"]:visible').click()
  await row(staff, title).getByTitle('Open chat').click()
  await refresh(staff)
  await visible(staff.getByText(/unsent a message/))
  await staff.locator('[aria-label="Close chat"]:visible').click()
  console.log('PASS read while open and unsend across accounts')
}

async function checkNotices(head, director, records) {
  const title = run + ' notice'
  await tab(head, 'announcements')
  await button(head, 'New announcement').click()
  await head.fill('#ann-title', title)
  await head.fill('#ann-body', 'QA only')
  for (const name of ['QA Test Director', 'QA Test Records'])
    await head.getByRole('checkbox', { name: new RegExp(name) }).check()
  await head.locator('button:visible').filter({ hasText: 'Post announcement' }).click()
  await visible(head.getByText(title, { exact: true }))
  for (const recipient of [director, records]) {
    await refresh(recipient)
    await visible(button(recipient, 'Read more'))
    const response = recipient.waitForResponse((r) =>
      r.url().startsWith(pilot + '/rest/v1/AnnouncementRecipients'),
    )
    await refresh(recipient)
    await response
    assert.equal(await button(recipient, 'Read more').count(), 1)
    await recipient.getByLabel('Do not show this announcement again').check()
    await button(recipient, 'Read more').click()
    await visible(recipient.locator('article h1').filter({ hasText: title }))
  }
  await refresh(head)
  await visible(
    head
      .locator('article')
      .filter({ hasText: title })
      .getByText(/2\/2 read/),
  )
  console.log('PASS one popup per recipient and both receipts')
}

async function checkSwitch(p) {
  await p.route(pilot + '/rest/v1/rpc/taskflow_revoke', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fallback()
  })
  await tab(p, 'profile')
  await p.locator('button:visible').filter({ hasText: 'Sign out' }).click()
  await p.fill('#login-id', prefix + '-R')
  // A delayed revocation used to reload the form after the user began typing.
  await p.waitForTimeout(2700)
  assert.equal(await p.inputValue('#login-id'), prefix + '-R')
  console.log('PASS switching accounts during a slow logout')
}

try {
  const [director, records, head, staff] = await Promise.all([
    login('D'),
    login('R'),
    login('H', true),
    login('E', true),
  ])
  await checkPhones(director)
  await checkLocations(director, records)
  const title = await checkTask(records, head, staff)
  await checkChat(records, staff, title)
  await checkNotices(head, director, records)
  await checkSwitch(records)
  assert.deepEqual(faults, [])
} finally {
  await browser.close()
}
