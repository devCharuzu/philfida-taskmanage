import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firebaseProject, firebaseSender, pilotDatabase, pilotUrl, pollPilot, validateDatabase, validateProjects, validateSender } from '../server/pilot-sender.js'

const services = {
  project_info: { project_id: firebaseProject },
  client: [{ client_info: { android_client_info: { package_name: 'ph.gov.philfida.taskflow.staging' } } }],
}

test('pilot sender refuses other projects, Android config as server identity, and public API keys', () => {
  validateProjects(pilotUrl, services)
  assert.throws(() => validateProjects('https://other.supabase.co', services))
  assert.throws(() => validateProjects(pilotUrl, { ...services, project_info: { project_id: 'other' } }))
  assert.throws(() => validateProjects(pilotUrl, { ...services, client: [] }))
  assert.throws(() => firebaseSender(services))
  assert.throws(() => firebaseSender({ type: 'service_account', project_id: 'other' }))
  assert.throws(() => pilotDatabase('sb_publishable_example'))
})

test('pilot checks use FCM dry run and do not claim real jobs', async () => {
  let checked = false
  await validateSender({ send: async (payload, dryRun) => {
    assert.equal(dryRun, true)
    assert.equal(payload.token, undefined)
    checked = true
  } })
  assert.equal(checked, true)
  const db = {
    from(table) { assert.equal(table, 'android_releases'); return this },
    select(field) { assert.equal(field, 'version_code'); return this },
    limit(count) { assert.equal(count, 1); return { error: null } },
  }
  await validateDatabase(db)
  await assert.rejects(validateDatabase({ ...db, limit: () => ({ error: {} }) }))
})

test('pilot sender delivers one simulated queued alert with only generic output', async () => {
  const control = new AbortController()
  const results = []
  const db = { rpc: async (name, args) => {
    if (name === 'taskflow_claim') return { data: [{ event: 'test-event', attempt: 1 }] }
    assert.equal(name, 'taskflow_delivery')
    if (args.p_result === 'check') return { data: { kind: 'test', token: 'mock-device' } }
    assert.equal(args.p_result, 'accepted')
    return { data: null }
  } }
  let sent = 0
  await pollPilot(db, { send: async payload => {
    assert.equal(payload.token, 'mock-device')
    assert.equal(payload.notification.body, 'TaskFlow alerts are working.')
    sent++
  } }, result => results.push(result), async ms => {
    assert.equal(ms, 10000)
    control.abort()
  }, control.signal)
  assert.equal(sent, 1)
  assert.deepEqual(results, [{ claimed: 1, accepted: 1 }])
})

test('sender recovers from a queue outage with capped waits and logs no request data', async () => {
  const control = new AbortController()
  const waits = []
  const reports = []
  let calls = 0
  const db = { rpc: async name => {
    assert.equal(name, 'taskflow_claim')
    if (++calls === 7) return { data: [] }
    throw Error('sensitive database request')
  } }
  await pollPilot(db, {}, report => reports.push(report), async ms => {
    waits.push(ms)
    if (waits.length === 8) control.abort()
  }, control.signal)
  assert.deepEqual(waits, [5000, 10000, 20000, 40000, 60000, 60000, 10000, 5000])
  assert.deepEqual(reports[6], { recovered: true })
  assert.doesNotMatch(JSON.stringify(reports), /sensitive/)
})
