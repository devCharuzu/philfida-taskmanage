// Shared by both TaskFlow apps in the PhilFIDA Firebase project. Use FCM HTTP v1 from the hosted Deno runtime.
const project = 'philfida-taskflow'
const oauthUrl = 'https://oauth2.googleapis.com/token'
const sendUrl = 'https://fcm.googleapis.com/v1/projects/' + project + '/messages:send'
const encoder = new TextEncoder()
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '')
const part = value => encode(encoder.encode(JSON.stringify(value)))

export async function authorize(account, request = fetch) {
  if (account?.type !== 'service_account' || account.project_id !== project ||
      !account.client_email?.endsWith('@' + project + '.iam.gserviceaccount.com')) throw Error('Identity mismatch')
  const raw = account.private_key.replace(/-----[A-Z ]+-----|\s/g, '')
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(raw), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const iat = Math.floor(Date.now() / 1000)
  const payload = part({ alg:'RS256', typ:'JWT', kid:account.private_key_id }) + '.' + part({
    iss:account.client_email, aud:oauthUrl, scope:'https://www.googleapis.com/auth/firebase.messaging',
    iat, exp:iat + 600,
  })
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(payload))
  const res = await request(oauthUrl, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(9000),
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: payload + '.' + encode(new Uint8Array(signature)),
    }),
  })
  if (!res.ok) throw Error('Firebase authorization failed')
  const { access_token } = await res.json()
  if (!access_token) throw Error('Missing grant')
  return access_token
}

export function message(event, { token, kind }) {
  const body = {
    task: 'You have a task update.',
    chat: 'You have a new message.',
    test: 'TaskFlow alerts are working.',
  }[kind]
  return {
    token, notification: { title: 'TaskFlow', body }, data: { event },
    android: {
      priority: 'HIGH', ttl: '300s',
      notification: { channel_id: kind === 'chat' ? 'chat' : 'task', tag: event, visibility: 'PRIVATE' },
    },
  }
}

async function submit(access, body, request) {
  const response = await request(sendUrl, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + access, 'Content-Type':'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => null)
  if (response.ok) return 'accepted'
  const code = data?.error?.details?.find(detail =>
    detail['@type'] === 'type.googleapis.com/google.firebase.fcm.v1.FcmError')?.errorCode
  if (code === 'UNREGISTERED') return 'invalid'
  if (code === 'SENDER_ID_MISMATCH' || response.status === 400) return 'failed'
  return 'retry'
}

export async function validate(access, request = fetch, topic = 'taskflow-staging-validation') {
  const result = await submit(access, {
    validate_only: true, message: { topic, data: { check: '1' } },
  }, request)
  if (result !== 'accepted') throw Error('Validation failed')
}

export async function dispatch(access, jobs, record, request = fetch) {
  const results = await Promise.allSettled(jobs.map(async ({ event, attempt }) => {
    const device = await record(event, attempt, 'check', null)
    if (!device) return 'skipped'
    let result
    try { result = await submit(access, { message: message(event, device) }, request) }
    catch { result = 'retry' }
    await record(event, attempt, result, result === 'invalid' ? device.token : null)
    return result
  }))
  if (results.some(r => r.status === 'rejected')) throw Error('Incomplete delivery batch')
  return { claimed: results.length, accepted: results.filter(r => r.value === 'accepted').length }
}
