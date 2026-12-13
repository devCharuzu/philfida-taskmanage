import { setTimeout } from 'node:timers/promises'
import { runWorker } from '../server/delivery.js'

if (!['production','staging'].includes(process.env.TASKFLOW_ANDROID_ENV) ||
    !process.env.FIREBASE_SERVICE_ACCOUNT_JSON || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.SUPABASE_URL) {
  throw Error('Configure the server-only Firebase and Supabase environment first.')
}
while (true) {
  try {
    const result = await runWorker()
    if (result.claimed) console.info(result)
    if (result.claimed === 40) continue
  } catch { console.error('Android delivery unavailable. Retrying.') }
  await setTimeout(10000)
}
