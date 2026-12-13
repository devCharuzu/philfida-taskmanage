import { timingSafeEqual } from 'node:crypto'
import { runWorker } from '../server/delivery.js'

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const secret = process.env.CRON_SECRET
  const actual = Buffer.from(req.headers.authorization || '')
  const expected = Buffer.from('Bearer ' + secret)
  if (!secret || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return res.status(401).end()
  }
  if (!['GET','POST'].includes(req.method)) return res.status(405).end()
  try { res.status(200).json(await runWorker()) }
  catch { res.status(503).json({ error: 'Delivery unavailable' }) }
}
