// Web keeps the request in the originating tab. The Android process can be killed
// while the system browser is open, so keep its start time across cold launches.
export const GOOGLE_REQUEST = 'taskflow_oauth_started'
export const PILOT_CALLBACK = 'ph.gov.philfida.taskflow.staging://auth/android/callback'

export function takeGoogleRequest(storage, now = Date.now()) {
  const raw = storage.getItem(GOOGLE_REQUEST)
  storage.removeItem(GOOGLE_REQUEST)
  let request
  try { request = JSON.parse(raw) } catch { return null }
  if (!request?.region || !Number.isFinite(request.started) ||
      now < request.started || now - request.started >= 600000) return null
  return request.region
}

export function androidReturn(url, callback) {
  let link
  try { link = new URL(url) } catch { return null }
  if (link.username || link.password || link.protocol + '//' + link.host + link.pathname !== callback) return null
  const code = link.searchParams.get('code')
  if (!code || link.searchParams.getAll('code').length !== 1 || link.searchParams.has('error') || link.hash) {
    return '/?error=cancelled'
  }
  return '/?code=' + encodeURIComponent(code)
}

export function passwordHint(password) {
  if (password.trim() !== password) return 'Remove spaces at the start or end of the password.'
  if ([...password].length < 8) return 'Use at least 8 characters for the password.'
  if (new TextEncoder().encode(password).length > 72) return 'Use a shorter password (up to 72 bytes).'
  return ''
}

export async function submitAccount(client, { id, name, email = '', region, pass }) {
  const { error, data } = await client.rpc('taskflow_register', {
    p_id: id.trim(), p_name: name.trim(), p_email: email.trim().toLowerCase(),
    p_region: region, p_password: pass,
  })
  if (error || !data?.error) throw Error('Registration unavailable.')
  return data
}

// Require this flow's exchange, never a pre-existing Auth session from another account.
export async function completeGoogle(auth, code, region, startSession) {
  if (!code || !region) throw Error('Sign-in expired.')
  const { data, error } = await auth.exchangeCodeForSession(code)
  if (error || !data?.session) throw Error('Sign-in failed.')
  let active = false
  try {
    const result = await startSession(null, null, region)
    active = result.user?.AccountStatus === 'Active' && result.user.authMethod === 'google'
    if (!active && !result.error) throw Error('Account verification failed.')
    return result
  } finally {
    if (!active) await auth.signOut({ scope: 'local' })
  }
}
