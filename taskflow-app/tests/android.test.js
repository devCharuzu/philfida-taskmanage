import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drain, message, resultFor } from '../server/delivery.js'
import { getRelease } from '../api/android-release.js'
import worker from '../api/android-worker.js'
import links from '../api/android-links.js'

test('FCM supplies a stable notification tag and no task, chat or staff details', () => {
  for (const kind of ['chat', 'task', 'test']) {
    const payload = message('opaque', { kind, token: 'device', title: 'Private title', Message: 'Secret' })
    assert.deepEqual(payload.data, { event: 'opaque' })
    assert.equal(payload.android.notification.tag, 'opaque')
    assert.equal(payload.android.notification.channelId, kind === 'chat' ? 'chat' : 'task')
    assert.doesNotMatch(JSON.stringify(payload), /Secret|Private title/)
  }
})

test('worker revalidates before sending, skips revoked devices and classifies failures', async () => {
  const results = []
  const db = { rpc: async (name, args) => {
    if (name === 'taskflow_claim') return { data: ['gone','broken','retry','ok'].map(event => ({ event, attempt: 1 })) }
    assert.equal(name, 'taskflow_delivery')
    if (args.p_result === 'check') return { data: args.p_event === 'gone' ? null : { token: args.p_event, kind: 'task' } }
    results.push([args.p_event, args.p_result, args.p_token])
    return { data: null }
  } }
  const sender = { send: async ({ token }) => {
    if (token === 'broken') throw { code:'messaging/registration-token-not-registered' }
    if (token === 'retry') throw { code:'messaging/server-unavailable' }
    assert.equal(token, 'ok')
  } }
  assert.deepEqual(await drain(db, sender), { claimed: 4, accepted: 1 })
  assert.deepEqual(results.sort(), [['broken','invalid','broken'],['ok','accepted',null],['retry','retry',null]])
  assert.equal(resultFor('messaging/invalid-argument'), 'failed')
})

test('download verifies staff and object availability, signs only the published version for a minute', async () => {
  let active = false, present = false, signed = 0
  const release = { version_code: 12 }
  const db = {
    rpc: async (name, args) => {
      assert.equal(name, 'taskflow_session')
      assert.deepEqual(args, { p_token: 'proof', p_action: 'profile' })
      return { data: active ? { AccountStatus:'Active' } : null }
    },
    from(table) {
      assert.equal(table, 'android_releases')
      assert.ok(active)
      return this
    },
    select() { return this },
    eq(field, value) { assert.deepEqual([field, value], ['published', true]); return this },
    order() { return this }, limit() { return this },
    maybeSingle: async () => ({ data: release }),
    storage: { getBucket: async () => ({ data:{public:false} }), from(bucket) {
      assert.equal(bucket, 'taskflow-releases')
      return {
        exists: async () => ({ data: present }),
        createSignedUrl: async (name, ttl) => {
          assert.deepEqual([name, ttl], ['taskflow-12.apk',60])
          signed++
          return { data: { signedUrl:'https://example.invalid/test' } }
        },
      }
    } },
  }
  assert.equal(await getRelease(db,'proof',true), null)
  active = true
  assert.deepEqual(await getRelease(db,'proof',true), { release:null })
  present = true
  assert.deepEqual(await getRelease(db,'proof',false), { release })
  assert.equal(signed, 0)
  assert.equal((await getRelease(db,'proof',true)).url,'https://example.invalid/test')
  db.storage.getBucket = async () => ({ data:{public:true} })
  await assert.rejects(getRelease(db,'proof',true), /Private release bucket/)
  active = false
  assert.equal(await getRelease(db,'proof',true), null)
  assert.equal(signed, 1)
})

test('worker rejects unauthenticated requests and App Links fail closed without a certificate', async () => {
  const res = { setHeader() {}, status(status) { this.code = status; return this }, end() {}, json() {} }
  await worker({ method: 'GET', headers: {} }, res)
  assert.equal(res.code,401)
  const previous = process.env.TASKFLOW_CERT_SHA256
  delete process.env.TASKFLOW_CERT_SHA256
  try {
    links({},res)
    assert.equal(res.code,404)
  } finally { if (previous) process.env.TASKFLOW_CERT_SHA256 = previous }
})

test('the idle boundary survives sleep, and offline logout queues only revocation proof', async () => {
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile:false, server:{ middlewareMode:true }, appType:'custom',
    optimizeDeps:{ noDiscovery:true, include:[] }, logLevel:'silent',
  })
  const saved = globalThis.localStorage
  const values = new Map()
  globalThis.localStorage = {
    setItem: (key,value) => values.set(key,value),
    getItem: key => values.get(key) ?? null,
    removeItem: key => values.delete(key),
  }
  try {
    const access = await server.ssrLoadModule('/src/lib/access.js')
    const now = Date.now()
    assert.ok(access.expired(now - 1800000, now))
    assert.ok(access.expired(now + 1000, now))
    assert.ok(!access.expired(now - 1799999, now))
    await access.storeAccess({ token: 'access-only', revoke: 'revoke-only' })
    await access.forgetAccess()
    assert.equal(access.credentials(),null)
    const attempts = []
    await access.flushRevocations({ rpc: async () => ({ error: 'offline' }) })
    assert.equal(JSON.stringify([...values]).includes('access-only'), false)
    await access.flushRevocations({ rpc: async (...args) => { attempts.push(args); return {} } })
    assert.deepEqual(attempts,[['taskflow_revoke',{ p_revoke:'revoke-only' }]])
    assert.equal(JSON.stringify([...values]).includes('revoke-only'),false)
  } finally {
    globalThis.localStorage = saved
    await server.close()
  }
})
