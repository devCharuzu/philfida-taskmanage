import { backend, preflight, forwardService } from '../server/backend.js'

import { getRelease } from '../server/staffServices.js'
export { getRelease }

export default async function handler(req, res) {
  if (preflight(req, res)) return
  if (req.method !== 'POST') return res.status(405).end()
  const token = req.headers.authorization?.match(/^Bearer ([a-f0-9-]{72})$/i)?.[1]
  if (!token) return res.status(401).end()
  if (process.env.TASKFLOW_SERVICES === 'edge') return forwardService(req, res, 'android-release', token)
  try {
    const result = await getRelease(backend(), token, req.body?.download === true)
    if (!result) return res.status(403).end()
    res.status(200).json(result)
  } catch { res.status(503).end() }
}
