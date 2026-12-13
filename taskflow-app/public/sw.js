// Notification worker only. Leave the web app and its user data out of caches.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

function notificationId(value) {
  try {
    const url = new URL(value || '/', self.location.origin)
    const id = url.searchParams.get('notification')
    if (url.origin === self.location.origin && url.pathname === '/' && /^[1-9]\d{0,9}$/.test(id)) return id
  } catch { /* Open the app without a destination. */ }
  return null
}

self.addEventListener('push', event => {
  let payload
  try { payload = event.data?.json() } catch { /* Discard legacy plaintext. */ }
  const id = notificationId(payload?.url)
  // Never display free-form content, including pushes queued by a previous build.
  const body = payload?.kind === 'chat' ? 'You have a new message.' :
    payload?.kind === 'task' ? 'You have a task update.' : 'You have a new notification.'
  const tag = id ? 'philfida-' + id : 'philfida-notification'
  event.waitUntil(self.registration.showNotification('PHILFIDA TaskFlow', {
    body, icon:'/philfida-logo.png', badge:'/philfida-logo.png',
    tag, renotify:false, data:{ url:id ? '/?notification=' + id : '/' },
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const id = notificationId(event.notification.data?.url)
  const target = id ? '/?notification=' + id : '/'
  event.waitUntil(
    self.clients.matchAll({ type:'window' }).then(list => {
      for (const client of list) {
        // Keep existing drafts when the app is already open.
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          if (id) client.postMessage({ type:'taskflow-open-notification', id })
          return client.focus()
        }
      }
      return self.clients.openWindow?.(target)
    })
  )
})
