import { createClient } from 'npm:@supabase/supabase-js@2.103.3'
import webpush from 'npm:web-push@3.6.7'
import { getRelease, deliverWebPush } from '../../../taskflow-app/server/staffServices.js'

const project = 'https://uyykiioakukzcmjxglyn.supabase.co'
const headers = { 'Cache-Control': 'private, no-store' }
const empty = (status: number) => new Response(null, { status, headers })

Deno.serve(async req => {
  if (req.method !== 'POST') return empty(405)
  if (Deno.env.get('SUPABASE_URL') !== project) return empty(503)
  const token = req.headers.get('x-taskflow-session')
  if (!token || !/^[a-f0-9-]{72}$/i.test(token)) return empty(401)
  const op = new URL(req.url).pathname.split('/').pop()
  try {
    const db = createClient(project, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const body = await req.json()
    if (op === 'android-release') {
      const data = await getRelease(db, token, body?.download === true)
      return data ? Response.json(data, { headers }) : empty(403)
    }
    if (op !== 'push-send') return empty(404)
    const id = body?.notificationId
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) return empty(400)
    webpush.setVapidDetails('https://caraga-tms.vercel.app', Deno.env.get('TASKFLOW_VAPID_PUBLIC')!,
      Deno.env.get('TASKFLOW_VAPID_PRIVATE')!)
    await deliverWebPush(db, webpush, token, id)
    return empty(204)
  } catch { return empty(503) }
})
