import { test } from 'node:test'
import assert from 'node:assert/strict'
import { message as localMessage } from '../server/delivery.js'
import { authorize, dispatch, message, validate } from '../../supabase/functions/taskflow-pilot-sender/fcm.mjs'

test('hosted alerts match the Android routes, generic copy and lifetime of the Mac sender', () => {
  for (const kind of ['chat','task','test']) {
    const input = { kind, token: 'test-token', title: 'Private', sender: 'Secret' }
    const original = localMessage('event-id', input)
    const hosted = message('event-id', input)
    assert.deepEqual(hosted.data, original.data)
    assert.deepEqual(hosted.notification, original.notification)
    assert.equal(hosted.android.notification.tag, original.android.notification.tag)
    assert.equal(hosted.android.notification.channel_id, original.android.notification.channelId)
    assert.equal(hosted.android.notification.visibility, 'PRIVATE')
    assert.equal(hosted.android.ttl, original.android.ttl/1000 + 's')
    assert.doesNotMatch(JSON.stringify(hosted), /Private|Secret/)
  }
})

test('hosted check rejects a different Firebase project and only validates a test topic', async () => {
  await assert.rejects(authorize({ type:'service_account', project_id:'other' }))
  await validate('fake', async (url, options) => {
    const body = JSON.parse(options.body)
    assert.equal(body.validate_only, true)
    assert.equal(body.message.token, undefined)
    assert.equal(body.message.topic, 'taskflow-staging-validation')
    assert.equal(options.redirect, 'error')
    assert.equal(url, 'https://fcm.googleapis.com/v1/projects/philfida-taskflow/messages:send')
    return Response.json({})
  })
})

test('hosted worker checks each device, skips revoked sessions and records FCM outcomes by attempt', async () => {
  const jobs = ['valid','revoked','gone','bad','busy','timeout'].map(event => ({ event, attempt: 2 }))
  const results = []
  const record = async (event, attempt, action, token) => {
    assert.equal(attempt, 2)
    if (action === 'check') return event === 'revoked' ? null : { kind:'chat', token:event }
    results.push([event,action,token])
  }
  const reply = async (_, options) => {
    const { message } = JSON.parse(options.body)
    if (message.token === 'timeout') throw Error('offline')
    if (message.token === 'gone') return Response.json({ error:{ details:[{
      '@type':'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode:'UNREGISTERED',
    }] } }, { status:404 })
    return Response.json({}, { status:({valid:200,bad:400,busy:503})[message.token] })
  }
  assert.deepEqual(await dispatch('fake', jobs, record, reply), { claimed:6, accepted:1 })
  assert.deepEqual(results.sort(), [
    ['bad','failed',null], ['busy','retry',null], ['gone','invalid','gone'],
    ['timeout','retry',null], ['valid','accepted',null],
  ])
})
