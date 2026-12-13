import { protectedStorage } from './platform'

export const IDLE_LIMIT = 30 * 60 * 1000
export const IDLE_KEY = 'philfida_last_activity'
export const ACCESS_KEY = 'taskflow_access_v1'
const QUEUE_KEY = 'taskflow_revocations'
let current = null

export function expired(last, now = Date.now()) {
  return !Number.isFinite(last) || last <= 0 || last > now || now - last >= IDLE_LIMIT
}

export function credentials() {
  return current?.token ?? null
}

export async function restoreAccess() {
  current = JSON.parse(await protectedStorage.getItem(ACCESS_KEY) || 'null')
  return Boolean(current)
}

export async function storeAccess(grant) {
  if (!grant?.token || !grant.revoke) throw Error('Sign-in failed.')
  await protectedStorage.setItem(ACCESS_KEY, JSON.stringify(grant))
  localStorage.setItem(IDLE_KEY, String(Date.now()))
  current = grant
}

export async function forgetAccess() {
  const grant = current
  current = null
  localStorage.removeItem(IDLE_KEY)
  try {
    if (!grant?.revoke) return
    const ids = JSON.parse(await protectedStorage.getItem(QUEUE_KEY) || '[]')
    await protectedStorage.setItem(QUEUE_KEY, JSON.stringify([...ids, grant.revoke]))
  } finally {
    await protectedStorage.removeItem(ACCESS_KEY)
  }
}

export async function flushRevocations(client) {
  const ids = JSON.parse(await protectedStorage.getItem(QUEUE_KEY) || '[]')
  for (const id of ids) {
    const { error } = await client.rpc('taskflow_revoke', { p_revoke: id })
    if (error) return
    const pending = JSON.parse(await protectedStorage.getItem(QUEUE_KEY) || '[]')
    await protectedStorage.setItem(QUEUE_KEY, JSON.stringify(pending.filter(item => item !== id)))
  }
}
