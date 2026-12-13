import { createClient } from '@supabase/supabase-js'
import { checkTarget } from '../scripts/targets.mjs'

export function backend(env = process.env) {
  const release = env.TASKFLOW_ANDROID_ENV === 'production'
  if ((!release && env.TASKFLOW_ANDROID_ENV !== 'staging') ||
      (env.VERCEL_ENV && (env.VERCEL_ENV === 'production') !== release)) {
    throw Error('Check the TaskFlow server environment.')
  }
  checkTarget({release, project:env.SUPABASE_URL, serverProject:env.VITE_SUPABASE_URL})
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

// The packaged WebView runs on Capacitor's HTTPS localhost origin.
// The origin is a browser restriction only. Each sensitive action still verifies a session.
export function preflight(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.headers.origin === 'https://localhost') {
    res.setHeader('Access-Control-Allow-Origin', 'https://localhost')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return true
  }
  return false
}

// Production keeps privileged Supabase and push keys inside its own project.
export async function forwardService(req, res, operation, token, request = fetch) {
  try {
    if (process.env.VERCEL_ENV !== 'production' || !process.env.TASKFLOW_GATEWAY_JWT) throw Error('Production only')
    const project = process.env.SUPABASE_URL
    checkTarget({ release: true, project, serverProject: process.env.VITE_SUPABASE_URL })
    const result = await request(project + '/functions/v1/taskflow-services/' + operation, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(18000),
      headers: {
        'Content-Type': 'application/json', 'x-taskflow-session': token,
        Authorization: 'Bearer ' + process.env.TASKFLOW_GATEWAY_JWT,
      },
      body: JSON.stringify(operation === 'android-release'
        ? { download: req.body?.download === true }
        : { notificationId: req.body?.notificationId }),
    })
    if (result.status !== 200) return res.status(result.status).end()
    return res.status(200).json(await result.json())
  } catch { return res.status(503).end() }
}
