import { pipeline } from 'node:stream/promises'

function interval(range, bytes) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, bytes - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(bytes - 1, Number(match[2])) : bytes - 1
  return start <= end ? { start, end } : null
}

// The signature stays server-side. DownloadManager can reconnect to the
// same version URL and resume at a byte offset after a signature expires.
export async function streamApk(req, res, url, release) {
  const { bytes, sha256, version_code: code } = release
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || !/^[a-f0-9]{64}$/.test(sha256)) throw Error('Invalid release')
  const tag = '"' + sha256 + '"'
  const range = req.headers.range && (!req.headers['if-range'] || req.headers['if-range'] === tag)
  const part = range ? interval(req.headers.range,bytes) : {start:0,end:bytes-1}
  if (!part) {
    res.setHeader('Content-Range','bytes */'+bytes)
    return res.status(416).end()
  }
  const { start,end } = part
  const length = end-start+1
  const contentRange = `bytes ${start}-${end}/${bytes}`
  let upstream
  if (req.method !== 'HEAD') {
    const headers = { 'Accept-Encoding':'identity' }
    if (range) headers.Range = `bytes=${start}-${end}`
    upstream = await fetch(url,{ headers, redirect:'error', signal:AbortSignal.timeout(90000) })
    const partial = upstream.status === 206
    const expected = partial ? length : bytes
    if (!upstream.body || (partial ? !range || upstream.headers.get('content-range') !== contentRange : upstream.status !== 200)
        || (upstream.headers.has('content-length') && Number(upstream.headers.get('content-length')) !== expected)
        || /text\/html|application\/json/i.test(upstream.headers.get('content-type') || '')) {
      await upstream.body?.cancel()
      throw Error('APK unavailable')
    }
  }
  res.setHeader('Content-Type','application/vnd.android.package-archive')
  res.setHeader('Content-Disposition',`attachment; filename="taskflow-${code}.apk"`)
  res.setHeader('Content-Length',length)
  res.setHeader('Cache-Control','private, no-store, no-transform')
  res.setHeader('Accept-Ranges','bytes')
  res.setHeader('ETag',tag)
  if (range) res.setHeader('Content-Range',contentRange)
  res.status(range ? 206 : 200)
  if (!upstream) return res.end()
  async function* chunks() {
    // Storage may return the full object even when a Range was requested.
    let offset = upstream.status === 206 ? start : 0
    for await (const chunk of upstream.body) {
      const next = offset + chunk.length
      if (next > start) yield chunk.subarray(Math.max(0,start-offset),end+1-offset)
      offset = next
      if (offset > end) return
    }
    throw Error('Incomplete APK')
  }
  await pipeline(chunks(),res)
}
