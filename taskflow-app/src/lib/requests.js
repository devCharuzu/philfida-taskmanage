// In-flight work is scoped to one login, including sign-out/sign-in as the same user.
export function singleFlight() {
  const pending = new Map()
  return (session, key, start) => {
    const id = JSON.stringify([session, key])
    if (!pending.has(id)) {
      const work = Promise.resolve().then(start).finally(() => pending.delete(id))
      pending.set(id, work)
    }
    return pending.get(id)
  }
}

// A refresh requested while reading may follow a committed write. Share a
// single trailing read, so callers never have to accept a pre-write response.
export function refreshQueue() {
  let active
  return (session, read) => {
    if (active && active.session === session) {
      return active.next ??= active.work.then(readNext, readNext)
    }
    function readNext() {
      if (active && active.session !== session) throw Error('Session changed.')
      return run()
    }
    function run() {
      const slot = active = { session }
      slot.work = Promise.resolve().then(read).finally(() => {
        if (active === slot && !slot.next) active = null
      })
      return slot.work
    }
    return run()
  }
}

// Keep the exact prepared payload (including uploaded paths and generated
// task IDs) after a lost response. Edits or a successful send start a new intent.
export function submitDraft(ref, session, draft, prepare, send) {
  const { files: attachments, ...fields } = draft
  const files = attachments || []
  const key = JSON.stringify(fields)
  let entry = ref.current
  if (entry?.work) {
    if (entry.session !== session) return Promise.reject(Error('Session changed.'))
    return entry.work
  }
  if (!entry || entry.session !== session || entry.key !== key ||
      entry.files.length !== files.length || entry.files.some((file, i) => file !== files[i])) {
    entry = ref.current = { session, key, files: Array.from(files), id: crypto.randomUUID() }
  }
  entry.work = Promise.resolve().then(async () => {
    entry.input ??= await prepare()
    const result = await send(entry.input, entry.id)
    ref.current = null
    return result
  }).finally(() => { entry.work = null })
  return entry.work
}
