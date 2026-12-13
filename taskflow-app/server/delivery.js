import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getMessaging } from 'firebase-admin/messaging'
import { backend } from './backend.js'

export function message(event, { token, kind }) {
  const body = {
    chat: 'You have a new message.',
    task: 'You have a task update.',
    test: 'TaskFlow alerts are working.',
  }[kind]
  return {
    token,
    notification: { title: 'TaskFlow', body },
    data: { event },
    android: {
      priority: 'high', ttl: 300000,
      notification: { channelId: kind === 'chat' ? 'chat' : 'task', tag: event, visibility: 'private' },
    },
  }
}

export function resultFor(code) {
  if (['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(code)) return 'invalid'
  if (['messaging/invalid-argument', 'messaging/mismatched-credential', 'messaging/invalid-payload'].includes(code)) return 'failed'
  return 'retry'
}

async function call(db, name, args) {
  const { data, error } = await db.rpc(name, args)
  if (error) throw Error('Delivery database request failed')
  return data
}

export async function drain(db, sender) {
  const jobs = await call(db, 'taskflow_claim')
  const results = await Promise.allSettled(jobs.map(async ({ event, attempt }) => {
    const record = (p_result, p_token = null) => call(db, 'taskflow_delivery', {
      p_event: event, p_attempt: attempt, p_result, p_token,
    })
    const device = await record('check')
    if (!device) return 'skipped'
    let result
    try {
      await sender.send(message(event, device))
      result = 'accepted'
    } catch (error) { result = resultFor(error.code) }
    await record(result, result === 'invalid' ? device.token : null)
    return result
  }))
  if (results.some(r => r.status === 'rejected')) throw Error('Incomplete delivery batch')
  return { claimed: jobs.length, accepted: results.filter(r => r.value === 'accepted').length }
}

export function runWorker() {
  const app = getApps()[0] || initializeApp({
    credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)),
  })
  return drain(backend(), getMessaging(app))
}
