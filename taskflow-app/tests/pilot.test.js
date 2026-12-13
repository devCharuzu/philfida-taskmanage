import test from 'node:test'
import assert from 'node:assert/strict'
import { staffFetch, staffFilePath } from '../src/lib/staffFetch.js'
const pilotFetch = (project, credentials, request) => staffFetch(project, credentials, request, true)
const pilotFilePath = (staff, file) => staffFilePath(staff, file, true)

test('pilot staff sessions stay on the selected REST endpoint and never follow redirects', async () => {
  let session = 'test-session'
  const base = 'https://staging.example'
  const request = pilotFetch(base, () => session, (_input, init) => init)
  const table = base + '/rest/v1/Tasks'
  const init = request(table, { headers: { apikey: 'publishable' } })
  assert.equal(init.headers.get('x-taskflow-session'), session)
  assert.equal(init.headers.get('apikey'), 'publishable')
  assert.equal(init.redirect, 'error')
  for (const path of ['/auth/v1/token','/storage/v1/objects','/rest/v1/rpc/taskflow_login']) {
    assert.equal(request(base + path).headers, undefined)
  }
  assert.equal(request('https://staging.example.other/rest/v1/Tasks').headers, undefined)
  session = null
  assert.equal(request(table).headers, undefined)
})

test('only pilot attachment uploads and signing requests receive the active session', () => {
  const base = 'https://staging.example'
  const path = 'pilot/STAGE-DIR/a/photo.png'
  const request = pilotFetch(base, () => 'staff', (_input, init) => init)
  for (const prefix of ['object/', 'object/sign/']) {
    const url = base + '/storage/v1/' + prefix + 'taskflow-files/' + path
    const init = request(url, { method: 'POST', headers: { apikey: 'public' } })
    assert.equal(init.headers.get('x-taskflow-session'), 'staff')
    assert.equal(init.headers.get('apikey'), 'public')
    assert.equal(init.redirect, 'error')
    for (const other of [url.replace(base, 'https://other.example'), url.replace('pilot/', 'uploads/'),
      url.replace('taskflow-files', 'taskflow-releases')]) {
      assert.equal(request(other, { method: 'POST' }).headers, undefined)
    }
    assert.equal(request(url).headers, undefined)
  }
})

test('pilot uploads are unique, scoped to staff and retain image extensions', () => {
  const image = { name: 'Photo 1 | copy.png', type: 'image/png' }
  const path = pilotFilePath('STAGE-EMP', image)
  assert.match(path, /^pilot\/STAGE-EMP\/[a-f0-9-]{36}\/Photo_1_copy\.png$/)
  assert.notEqual(path, pilotFilePath('STAGE-EMP', image))
  assert.match(pilotFilePath('STAGE-EMP', { ...image, name: 'image' }), /image\.png$/)
  assert.throws(() => pilotFilePath('../invalid', image))
})

test('chat read receipts use the current pilot session for the invoker RPC only', () => {
  const base = 'https://staging.example'
  const request = pilotFetch(base, () => 'test', (_input, init) => init)
  const url = base + '/rest/v1/rpc/mark_chat_read'
  const sent = request(url, { method: 'POST' })
  assert.equal(sent.headers?.get('x-taskflow-session'), 'test')
  assert.equal(sent.redirect, 'error')
  for (const other of [url + '_other', url.replace(base, 'https://other.example'), base + '/rest/v1/rpc/taskflow_login']) {
    assert.equal(request(other, { method: 'POST' }).headers, undefined)
  }
  assert.equal(request(url).headers, undefined)
})

test('production uses scoped uploads and can sign legacy TaskFlow attachments', () => {
  const base = 'https://production.example'
  const request = staffFetch(base, () => 'staff-session', (_input, init) => init)
  const path = staffFilePath('EMP-1', {name:'memo.pdf',type:'application/pdf'})
  assert.match(path, /^staff\/EMP-1\/[a-f0-9-]{36}\/memo.pdf$/)
  const headers = path => request(base+'/storage/v1/object/'+path,{method:'POST'}).headers
  for (const file of ['taskflow-files/'+path,'sign/taskflow-files/'+path,'sign/taskflow-files/uploads/legacy.pdf']) {
    assert.equal(headers(file)?.get('x-taskflow-session'),'staff-session')
  }
  for (const file of ['taskflow-files/uploads/legacy.pdf','sign/taskflow-releases/secret.apk','taskflow-files/pilot/x']) {
    assert.equal(headers(file),undefined)
  }
})
