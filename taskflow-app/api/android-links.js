// Serve this endpoint at /.well-known/assetlinks.json on the approved host.
export default function handler(req, res) {
  const fingerprint = process.env.TASKFLOW_CERT_SHA256?.toUpperCase()
  const staging = process.env.TASKFLOW_ANDROID_ENV === 'staging'
  if (!staging && process.env.TASKFLOW_ANDROID_ENV !== 'production') return res.status(404).json([])
  if (process.env.VERCEL_ENV && (process.env.VERCEL_ENV === 'production') === staging) return res.status(404).json([])
  if (!/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fingerprint || '')) return res.status(404).json([])
  res.setHeader('Cache-Control', 'public, max-age=300')
  res.status(200).json([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: 'ph.gov.philfida.taskflow' + (staging ? '.staging' : ''),
      sha256_cert_fingerprints: [fingerprint],
    },
  }])
}
