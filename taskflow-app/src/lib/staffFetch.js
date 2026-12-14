// Invoker RPCs need the same RLS context as table queries.
export function staffFetch(project, credentials, request = fetch, pilot = false) {
  const origin = new URL(project).origin
  return (input, init = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    const token = credentials()
    const table = url.pathname.startsWith('/rest/v1/') && !url.pathname.startsWith('/rest/v1/rpc/')
    const scopedRpc = (init.method ?? input.method) === 'POST' && (
      url.pathname === '/rest/v1/rpc/mark_chat_read' ||
      (!pilot && ['/rest/v1/rpc/taskflow_snapshot', '/rest/v1/rpc/taskflow_submit'].includes(url.pathname))
    )
    const filePrefix = pilot ? 'pilot/' : 'staff/'
    const attachment = (init.method ?? input.method) === 'POST' &&
      (url.pathname.startsWith('/storage/v1/object/taskflow-files/' + filePrefix) ||
       url.pathname.startsWith('/storage/v1/object/sign/taskflow-files/' + filePrefix) ||
       (!pilot && url.pathname.startsWith('/storage/v1/object/sign/taskflow-files/uploads/')))
    if (!token || url.origin !== origin || !(table || scopedRpc || attachment)) return request(input, init)
    const headers = new Headers(init.headers ?? input.headers)
    headers.set('x-taskflow-session', token)
    // A stalled workspace request must eventually release the refresh queue
    // or pending button. A timed-out submission can be retried with its ID.
    const signal = init.signal ?? input.signal ?? (scopedRpc && AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined)
    return request(input, { ...init, signal, headers, redirect: 'error' })
  }
}

export function staffFilePath(staff, file, pilot = false) {
  if (!staff || !/^[A-Za-z0-9_-]+$/.test(staff)) throw Error('Sign in again to attach files.')
  // Keep delimiters out of the stored list and preserve the download extension.
  let name = file.name.replace(/[^A-Za-z0-9_.-]+/g, '_').slice(-128)
  if (file.type.startsWith('image/') && !/\.[a-z0-9]+$/i.test(name)) {
    const ext = file.type.slice(6).split('+')[0]
    if (/^[a-z0-9]+$/i.test(ext)) name += '.' + ext
  }
  if (!name || /^\.+$/.test(name)) name = 'attachment'
  return `${pilot ? 'pilot' : 'staff'}/${staff}/${crypto.randomUUID()}/${name}`
}
