import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { firebaseSender, pilotDatabase, pollPilot, validateDatabase, validateProjects, validateSender } from '../server/pilot-sender.js'

const directory = join(homedir(), 'Library', 'Application Support', 'TaskFlow Staging')
const accountPath = join(directory, 'firebase-sender.json')
const json = path => JSON.parse(readFileSync(path, 'utf8'))

async function readSecret() {
  if (!process.stdin.isTTY) throw Error('Terminal required')
  const silent = new Writable({ write(_chunk, _encoding, done) { done() } })
  const prompt = createInterface({ input: process.stdin, output: silent, terminal: true, historySize: 0 })
  prompt.on('SIGINT', () => prompt.close())
  try {
    process.stdout.write('Paste the taskflow-staging sb_secret_ key here and press Return (hidden): ')
    return (await prompt.question('')).trim()
  } finally {
    prompt.close()
    process.stdout.write('\n')
  }
}

let problem = 'Check .env.taskflow-pilot.local and android/app/google-services.json.'
try {
  const env = parseEnv(readFileSync('.env.taskflow-pilot.local', 'utf8'))
  validateProjects(env.VITE_SUPABASE_URL, json('android/app/google-services.json'))
  console.log('TaskFlow Staging · Firebase philfida-taskflow · Supabase taskflow-staging')
  const hasFile = existsSync(accountPath)
  if (!hasFile && !process.env.GOOGLE_APPLICATION_CREDENTIALS &&
      !existsSync(join(homedir(), '.config', 'gcloud', 'application_default_credentials.json'))) {
    problem = 'Configure Google Application Default Credentials or save the approved sender JSON at ' + accountPath
    throw Error('Missing Firebase sender identity')
  }
  problem = 'Firebase validation failed. Check the sender identity, project, Cloud Messaging API and send permission.'
  const sender = firebaseSender(hasFile ? json(accountPath) : undefined)
  await validateSender(sender)
  console.log('Firebase validation passed. No alert was sent.')
  problem = 'Use a Terminal window and a secret API key from taskflow-staging. The key is never saved.'
  const db = pilotDatabase(await readSecret())
  await validateDatabase(db)
  console.log('Staging server access verified.')
  if (!process.argv.includes('--check')) {
    const stop = new AbortController()
    process.once('SIGINT', () => stop.abort())
    process.once('SIGTERM', () => stop.abort())
    console.log('Sender running. Tap Send a test alert in the app. Press Control-C to stop.')
    problem = 'Staging queue unavailable. Check connectivity and restart the sender.'
    await pollPilot(db, sender, ({ claimed, accepted, retryMs, recovered }) => {
      if (retryMs) return console.warn('Staging queue unavailable. Retrying in ' + retryMs / 1000 + 's.')
      if (recovered) return console.log('Staging queue reconnected.')
      console.log('Checked ' + claimed + ' queued. Firebase accepted ' + accepted + '.')
    }, ms => wait(ms, undefined, { signal: stop.signal }).catch(error => {
      if (!stop.signal.aborted) throw error
    }), stop.signal)
  }
} catch {
  // SDK errors can contain request details. Never print raw credentials or device tokens.
  console.error(problem)
  process.exitCode = 1
}
