import { createClient } from '@supabase/supabase-js'
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app'
import { getMessaging } from 'firebase-admin/messaging'
import { drain } from './delivery.js'

// Public project identifiers. Never use the regular web or deployment defaults.
export const pilotUrl = 'https://xlznbtxjbnythugldcpc.supabase.co'
export const firebaseProject = 'philfida-taskflow'

export function validateProjects(url, googleServices) {
  const stagingClient = googleServices?.client?.some?.(client =>
    client?.client_info?.android_client_info?.package_name === 'ph.gov.philfida.taskflow.staging')
  if (url !== pilotUrl || !stagingClient || googleServices?.project_info?.project_id !== firebaseProject) {
    throw Error('Check the TaskFlow staging project settings before starting the sender.')
  }
}

export function firebaseSender(account) {
  const projectId = firebaseProject
  let credential
  if (account === undefined) {
    credential = applicationDefault()
  } else {
    if (account?.type !== 'service_account' || account.project_id !== projectId ||
        !account.client_email?.endsWith('@' + projectId + '.iam.gserviceaccount.com') ||
        !account.private_key?.includes('BEGIN PRIVATE KEY')) {
      throw Error('Expected a Firebase sender service account for the staging project.')
    }
    credential = cert({ projectId, clientEmail: account.client_email, privateKey: account.private_key })
  }
  return getMessaging(initializeApp({ projectId, credential }, 'taskflow-pilot'))
}

export function pilotDatabase(key) {
  if (!/^sb_secret_[a-zA-Z0-9_-]{20,}$/.test(key)) throw Error('Expected a Supabase secret key.')
  return createClient(pilotUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export async function validateSender(sender) {
  // The second argument asks FCM to validate without delivering any message.
  await sender.send({ topic: 'taskflow-staging-validation', data: { check: '1' } }, true)
}

export async function validateDatabase(db) {
  // Only the backend has SELECT on android_releases. Never take a queue lease here.
  const { error } = await db.from('android_releases').select('version_code').limit(1)
  if (error) throw Error('Staging backend access unavailable.')
}

export async function pollPilot(db, sender, report, wait, signal) {
  let retryMs = 5000
  while (!signal.aborted) {
    let result
    try {
      result = await drain(db, sender)
    } catch {
      // A network failure should not require a new Terminal login. Leave any
      // partially sent batch under its server lease, then claim normally.
      if (signal.aborted) return
      report({ retryMs })
      await wait(retryMs)
      retryMs = Math.min(60000, retryMs * 2)
      continue
    }
    if (retryMs !== 5000) report({ recovered: true })
    retryMs = 5000
    if (result.claimed) report(result)
    if (result.claimed < 40 && !signal.aborted) await wait(10000)
  }
}
