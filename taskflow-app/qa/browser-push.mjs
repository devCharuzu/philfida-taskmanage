// Exercise the real Chrome worker without contacting a push service or staff.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const server = createServer((req, res) => {
  if (req.url === '/sw.js') {
    res.setHeader('Content-Type','application/javascript')
    res.end(readFileSync('public/sw.js'))
  } else if (req.url === '/philfida-logo.png') {
    res.setHeader('Content-Type','image/png')
    res.end(readFileSync('public/philfida-logo.png'))
  } else {
    res.setHeader('Content-Type','text/html')
    res.end('<title>Local worker check</title>')
  }
})
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
const origin = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({channel:'chrome'})
  const context = await browser.newContext()
  await context.grantPermissions(['notifications'], {origin})
  const probe = await context.newPage()
  const cdp = await context.newCDPSession(probe)
  let registrationId
  cdp.on('ServiceWorker.workerRegistrationUpdated', ({registrations}) => {
    const reg = registrations.find(r => r.scopeURL === origin + '/' && !r.isDeleted)
    if (reg) registrationId = reg.registrationId
  })
  await cdp.send('ServiceWorker.enable')
  const tab = await context.newPage()
  await tab.goto(origin)
  await tab.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
  })
  assert.ok(registrationId)
  await tab.close()
  assert.equal(context.pages().filter(p => p.url().startsWith(origin)).length, 0)
  const worker = context.serviceWorkers()[0]
  const read = () => worker.evaluate(async () => (await self.registration.getNotifications())
    .map(({title,body,tag,data}) => ({title,body,tag,data})))
  async function send(kind,url) {
    await cdp.send('ServiceWorker.deliverPushMessage', {origin,registrationId,
      data:JSON.stringify({kind,url,title:'Private name',body:'Private text',tag:'Private reference'})})
  }
  async function until(check) {
    for(let i=0;i<100;i++) {
      const rows = await read()
      if(check(rows)) return rows
      await new Promise(resolve => setTimeout(resolve,60))
    }
    throw Error('Timed out waiting for Chrome notifications')
  }
  await send('task','/?notification=101')
  const [first] = await until(rows => rows.length === 1)
  assert.deepEqual(first,{title:'PHILFIDA TaskFlow',body:'You have a task update.',tag:'philfida-101',data:{url:'/?notification=101'}})
  await send('task','/?notification=101')
  await send('chat','/?notification=102')
  await send('info','https://other.invalid/?notification=103')
  const rows = await until(rows => rows.some(r => r.data.url === '/') && rows.some(r => r.tag === 'philfida-102'))
  assert.equal(rows.length,3)
  assert.ok(!JSON.stringify(rows).includes('Private'))
  assert.equal(rows.find(r => r.tag==='philfida-102').body,'You have a new message.')
  await worker.evaluate(async () => (await self.registration.getNotifications()).forEach(n => n.close()))
  console.log('PASS Chrome with the site tab closed, simulated push, private text suppressed, duplicate replaced, external route discarded')
} finally {
  await browser?.close()
  server.close()
}
