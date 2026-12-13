import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phoneSummary, recordObservation } from '../src/lib/phoneTests.js'

const sample = (n, kind = 'task') => ({ ref: String(n), kind, created: '2026-12-14T00:00Z', accepted: '2026-12-14T00:01Z', token: 'excluded' })

test('only manual task and chat observations count and each can be corrected or cleared', () => {
  let log = recordObservation({}, sample(1, 'test'), 'opened')
  log = recordObservation(log, sample(2), 'accepted')
  assert.equal(phoneSummary(log).total, 0)
  log = recordObservation(log, sample(2), 'opened')
  log = recordObservation(log, sample(2), 'missing')
  assert.deepEqual(Object.values(log), [{ kind:'task', created:sample(2).created, outcome:'missing' }])
  assert.deepEqual(recordObservation(log, sample(2), ''), {})
})

test('the 40-alert target requires both kinds, 95% on time, no duplicates or misrouting', () => {
  let log = {}
  for (let i=0; i<40; i++) log = recordObservation(log, sample(i), i<38 ? 'opened' : 'late')
  assert.equal(phoneSummary(log).met, false)
  log = recordObservation(log, sample(40, 'chat'), 'opened')
  assert.equal(phoneSummary(log).met, true)
  log = recordObservation(log, sample(0), '')
  assert.equal(phoneSummary(log).met, true)
  for (const issue of ['account', 'wrong', 'duplicate']) {
    const summary = phoneSummary(recordObservation(log, sample(39), issue))
    assert.equal(summary.onTime, 38)
    assert.equal(summary.problems, 1)
    assert.equal(summary.met, false)
  }
  assert.equal(phoneSummary(recordObservation(log, sample(1), 'missing')).met, false)
  assert.equal(phoneSummary(recordObservation(log, sample(39), '')).met, false)
})

test('device checks and observations are separate, anonymous and both must pass', async () => {
  const { deviceChecks, phoneReport } = await import('../src/lib/phoneTests.js')
  let log = {}
  for (let i=0;i<40;i++) log = recordObservation(log, sample(i,i%2?'task':'chat'),'opened')
  const checks = Object.fromEntries(Object.keys(deviceChecks).map(key => [key,'passed']))
  assert.equal(phoneReport({},checks).summary.total,0)
  assert.equal(phoneReport(log,{}).pilotChecksMet,false)
  assert.equal(phoneReport(log,{...checks,access:'failed'}).pilotChecksMet,false)
  const report = phoneReport(log,{...checks,staff:'private-name'})
  assert.equal(report.pilotChecksMet,true)
  assert.doesNotMatch(JSON.stringify(report), /private-name|excluded|token/)
  assert.equal(phoneReport(recordObservation(log,sample(1),'duplicate'),checks).pilotChecksMet,false)
})
