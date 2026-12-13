// This is the only public operation. Ignore caller-supplied versions and paths.
export async function getRelease(db, download) {
  const { data: release, error: lookupError } = await db.from('android_releases')
    .select('version_code,version_name,minimum_code,bytes,sha256')
    .eq('published', true).order('version_code', { ascending: false }).limit(1).maybeSingle()
  if (lookupError) throw lookupError
  if (!release) return { release: null }
  if (!Number.isSafeInteger(release.version_code) || release.version_code < 1) throw Error('Invalid release version.')
  const config = await db.storage.getBucket('taskflow-releases')
  if (config.error || config.data?.public !== false) throw Error('Private release bucket required.')
  const bucket = db.storage.from('taskflow-releases')
  const path = 'taskflow-' + release.version_code + '.apk'
  const { data: exists, error: missing } = await bucket.exists(path)
  if (!exists || missing) return { release: null }
  if (!download) return { release }
  const { data, error: signingError } = await bucket.createSignedUrl(path, 60, { download: path })
  if (signingError) throw signingError
  return { release, url: data.signedUrl }
}

// Only browser push providers may receive a server request. Never follow an
// arbitrary endpoint supplied in a subscription.
function supportedProvider(endpoint) {
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      (['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(url.hostname) ||
       url.hostname.endsWith('.notify.windows.com') || url.hostname.endsWith('.push.apple.com'))
  } catch { return false }
}

export async function deliverWebPush(db, sender, token, notificationId) {
  const { data: delivery, error } = await db.rpc('taskflow_web_claim', { p_token: token, p_id: notificationId })
  if (error) throw Error('Cannot claim delivery.')
  if (!delivery) return
  const payload = JSON.stringify({
    title: 'PHILFIDA TaskFlow',
    body: delivery.kind === 'task' ? 'You have a task update.' :
      delivery.kind === 'chat' ? 'You have a new message.' : 'You have a new notification.',
    kind: delivery.kind, url: '/?notification=' + notificationId, tag: 'philfida-' + notificationId,
  })
  await Promise.allSettled(delivery.subscriptions.map(async ({endpoint,p256dh,auth}) => {
    if (!supportedProvider(endpoint)) return
    try {
      await sender.sendNotification({endpoint, keys:{p256dh,auth}}, payload, { TTL:300, timeout:10000 })
    } catch (e) {
      if ([404,410].includes(e.statusCode)) {
        // A refreshed registration may already be using a different key.
        await db.from('PushSubscriptions').delete().eq('Endpoint', endpoint).eq('P256dh', p256dh)
      }
    }
  }))
}
