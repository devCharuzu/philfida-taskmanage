import { backend, preflight, requestService } from '../server/backend.js'

import { website } from '../scripts/targets.mjs'
import { getRelease } from '../server/staffServices.js'
export { getRelease }

export default async function handler(req, res) {
  if (preflight(req, res)) return
  // A stable GET target works on a printed QR. Only the final Storage URL expires.
  const direct = req.method === 'GET' || req.method === 'HEAD'
  if (!direct && req.method !== 'POST') return res.status(405).end()
  if (process.env.TASKFLOW_ANDROID_ENV !== 'production') return res.status(404).end()
  const version = direct ? req.query?.version : undefined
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
    if (!download || (!direct && !result.url)) return res.status(200).json(result)
    if (!result.url) throw Error('Missing download')
    const code = result.release.version_code
    if (!Number.isSafeInteger(code) || code <= 0) throw Error('Invalid release')
    if (version !== undefined && version !== String(code)) return res.status(409).end()
    const target = new URL(result.url)
    if (target.origin !== process.env.SUPABASE_URL ||
        target.pathname !== '/storage/v1/object/sign/taskflow-releases/taskflow-' + result.release.version_code + '.apk') {
      throw Error('Unexpected download location')
    }
    if (!direct) {
      // Installed builds through 1.9 hand the URL to a browser, which may fetch
      // it much later. Resolve a fresh Storage signature when the GET begins.
      if (req.headers.origin === 'https://localhost') {
        return res.status(200).json({ ...result, url: website + '/android/download?version=' + code })
      }
      return res.status(200).json(result)
    }
    return res.redirect(302, target.href)
  } catch {
    if (direct && version === undefined) return res.redirect(302, '/android')
    return res.status(503).end()
  }
}
