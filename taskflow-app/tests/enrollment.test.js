import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { GOOGLE_REQUEST, PILOT_CALLBACK, androidReturn, completeGoogle, passwordHint, submitAccount, takeGoogleRequest } from '../src/lib/enrollment.js'
import { checkTarget, production, staging, website } from '../scripts/targets.mjs'

test('web, API and Android agree on deployment targets and cannot mix pilot and main', () => {
  checkTarget({ release: true, project: production, serverProject: production, origin: website })
  checkTarget({ release: false, project: staging })
  for (const invalid of [
    { release: true, project: staging }, { release: true, project: production, serverProject: staging },
    { release: false, project: production }, { release: false, project: staging, origin: website },
    { release: true, project: production, origin: website + '.example.org' },
  ]) assert.throws(() => checkTarget(invalid))
})

test('registration submits no role, owner, status or user table writes', async () => {
  const client = { rpc: async (name, params) => {
    assert.equal(name, 'taskflow_register')
    assert.deepEqual(params, { p_id: 'EN-01', p_name: 'One', p_email: 'one@example.test', p_password: 'demo-only', p_region: 'Region XIII' })
    return { data: { error: 'pending', receipt: 'opaque' } }
  } }
  const pending = await submitAccount(client, { id:' EN-01 ', name:' One ', email:' One@Example.Test ',
    region:'Region XIII', pass:'demo-only', role:'Director', status:'Active' })
  assert.equal(pending.receipt, 'opaque')
  assert.equal(pending.token, undefined)
})

test('password rules include the byte length for non-ASCII names and reject surrounding spaces', () => {
  assert.ok(passwordHint('short'))
  assert.ok(passwordHint('abcdefgh '))
  assert.ok(passwordHint('ñ'.repeat(37)))
  assert.equal(passwordHint('ñ'.repeat(36)), '')
})

test('Google requests are one-use, expire, and never revive from an invalid clock', () => {
  for (const [start, wanted] of [[1, null], [2, 'Region XIII'], [600002, null]]) {
    const store = new Map([[GOOGLE_REQUEST, JSON.stringify({started:start, region:'Region XIII'})]])
    const storage = { getItem:k=>store.get(k), removeItem:k=>store.delete(k) }
    assert.equal(takeGoogleRequest(storage, 600001), wanted)
    assert.equal(takeGoogleRequest(storage, 600001), null)
  }
})

test('the staging return scheme is debug only and the production app only accepts its HTTPS callback', () => {
  const prod = website + '/android/callback'
  const scheme = new URL(PILOT_CALLBACK).protocol.slice(0,-1)
  assert.ok(readFileSync('android/app/src/debug/AndroidManifest.xml','utf8').includes(scheme))
  assert.ok(!readFileSync('android/app/src/main/AndroidManifest.xml','utf8').includes(scheme))
  for (const target of [prod, PILOT_CALLBACK]) {
    assert.equal(androidReturn(target + '?code=one%2Btwo', target), '/?code=one%2Btwo')
    assert.equal(androidReturn(target + '?code=a&code=b', target), '/?error=cancelled')
    assert.equal(androidReturn(target + '?code=a#error=cancel', target), '/?error=cancelled')
    assert.equal(androidReturn(target + '/other?code=a', target), null)
  }
  assert.equal(androidReturn(PILOT_CALLBACK + '?code=xyz', prod), null)
  assert.equal(androidReturn('https://other.example/android/callback?code=x', prod), null)
})

test('Google exchanges once then starts the same staff session without a supplied identity', async () => {
  const calls = []
  const auth = { exchangeCodeForSession: async code => { calls.push(code); return { data:{session:{}} } } }
  const user = {ID:'STAFF', AccountStatus:'Active', authMethod:'google'}
  const result = await completeGoogle(auth, 'code', 'Region XIII', async (...args) => {
    calls.push(args)
    return { user }
  })
  assert.deepEqual(calls, ['code',[null,null,'Region XIII']])
  assert.equal(result.user, user)
})

test('an old browser session cannot hide exchange failure and pending users leave Google locally', async () => {
  const auth = { exchangeCodeForSession: async () => ({error:Error('expired')}) }
  await assert.rejects(completeGoogle(auth,'old','Region I',assert.fail),/Sign-in failed/)
  await assert.rejects(completeGoogle(auth,null,'Region I',assert.fail),/expired/)
  for (const error of ['pending','deactivated','invalid_credentials']) {
    let closed = false
    const result = await completeGoogle({
      exchangeCodeForSession: async () => ({ data:{ session:{} } }),
      signOut: async ({scope}) => { closed = scope === 'local' },
    },'only','Region XIII',async()=>({ error }))
    assert.equal(result.error, error)
    assert.equal(closed,true)
  }
})
