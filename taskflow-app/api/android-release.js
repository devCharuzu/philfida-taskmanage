import { backend, preflight, requestService } from '../server/backend.js'

import { getRelease } from '../server/staffServices.js'
export { getRelease }

export default async function handler(req, res) {
  if (preflight(req, res)) return
  // A stable GET target works on a printed QR. Only the final Storage URL expires.
  const direct = req.method === 'GET' || req.method === 'HEAD'
  if (!direct && req.method !== 'POST') return res.status(405).end()
  if (process.env.TASKFLOW_ANDROID_ENV !== 'production') return res.status(404).end()
  const download = direct || req.body?.download === true
  try {
    let result
    if (process.env.TASKFLOW_SERVICES === 'edge') {
      const response = await requestService('android-release', { download })
      if (response.status !== 200) throw Error('Release lookup failed')
      result = await response.json()
    } else {
      result = await getRelease(backend(), download)
    }
    if (!direct) return res.status(200).json(result)
    if (!result.url) return res.redirect(302, '/android')
    const target = new URL(result.url)
    if (target.origin !== process.env.SUPABASE_URL ||
        target.pathname !== '/storage/v1/object/sign/taskflow-releases/taskflow-' + result.release.version_code + '.apk') {
      throw Error('Unexpected download location')
    }
    return res.redirect(302, target.href)
  } catch {
    if (direct) return res.redirect(302, '/android')
    return res.status(503).end()
  }
}
