import webpush from 'web-push'
import { backend, preflight, requestService } from '../server/backend.js'

import { deliverWebPush } from '../server/staffServices.js'
export { deliverWebPush }

export default async function handler(req, res) {
  if (preflight(req, res)) return
  if (req.method !== 'POST') return res.status(405).end()
  const token = req.headers.authorization?.match(/^Bearer ([a-f0-9-]{72})$/i)?.[1]
  if (!token) return res.status(401).end()
  const id = req.body?.notificationId
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return res.status(400).end()
  if (process.env.TASKFLOW_SERVICES === 'edge') {
    try {
      const result = await requestService('push-send', req.body, token)
      return res.status(result.status).end()
    } catch { return res.status(503).end() }
  }
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT = 'mailto:admin@philfida.gov.ph' } = process.env
  if (!VAPID_PRIVATE_KEY || !VAPID_PUBLIC_KEY) return res.status(503).end()
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
    await deliverWebPush(backend(), webpush, token, id)
    // Never expose a recipient's subscriptions or whether the ID exists.
    res.status(204).end()
  } catch { res.status(503).end() }
}
