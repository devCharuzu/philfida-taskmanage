import postgres from 'npm:postgres@3.4.7'
import { authorize, validate, dispatch } from '../_shared/fcm.mjs'

const production = 'https://uyykiioakukzcmjxglyn.supabase.co'
const result = (status: number, body = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

Deno.serve(async req => {
  if (req.method !== 'POST') return result(405)
  const proof = req.headers.get('x-taskflow-job')
  if (!proof || !/^[a-f0-9]{64}$/.test(proof)) return result(401)
  if (Deno.env.get('SUPABASE_URL') !== production) return result(503)
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, {
    prepare: false, max: 2, connect_timeout: 8, idle_timeout: 10,
  })
  let stage = 'authorize'
  try {
    // Only the database scheduler can mint these proofs. The caller cannot
    // select a recipient, submit a message or choose validation vs. delivery.
    const [ticket] = await sql`
      delete from taskflow_private.sender_requests
      where proof=sha256(convert_to(${proof},'UTF8')) and created > now()-interval '1 minute'
      returning mode`
    if (!ticket) return result(401)
    stage = 'credential'
    const account = JSON.parse(Deno.env.get('TASKFLOW_FCM_JSON') || '{}')
    if (account.client_email !== 'taskflow-fcm-production@philfida-taskflow.iam.gserviceaccount.com') {
      return result(503, { stage })
    }
    stage = 'oauth'
    const access = await authorize(account)
    if (ticket.mode === 'validate') {
      stage = 'validation'
      await validate(access, fetch, 'taskflow-production-validation')
      return result(200, { validated: true })
    }
    if (ticket.mode !== 'run') return result(401)
    stage = 'claim'
    const jobs = await sql`select * from taskflow_private.claim()`
    stage = 'delivery'
    const metrics = await dispatch(access, jobs, async (event: string, attempt: number, action: string, token: string | null) => {
      const [row] = await sql`select taskflow_private.delivery(
        ${event}::uuid, ${attempt}::integer, ${action}::text, ${token}::text) as device`
      return row.device
    })
    return result(200, metrics)
  } catch {
    // Never log credentials, phone identifiers or errors containing request details.
    return result(503, { stage })
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {})
  }
})
