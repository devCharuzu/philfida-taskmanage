import { checkTarget } from './targets.mjs'
import { build, loadEnv } from 'vite'
import { checkFirebase } from './firebase-config.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'

const target = process.argv[2]
const release = target === 'release'
const mode = release ? 'android-production' : 'android-staging'
const env = loadEnv(mode, process.cwd(), 'VITE_')
if (!env.VITE_TASKFLOW_ORIGIN) throw Error('Provide an approved VITE_TASKFLOW_ORIGIN in .env.' + mode + '.local')
const origin = new URL(env.VITE_TASKFLOW_ORIGIN)
if (origin.protocol !== 'https:' || origin.origin !== env.VITE_TASKFLOW_ORIGIN ||
    !/^https:\/\/[a-z0-9.-]+$/.test(origin.origin)) throw Error('Set VITE_TASKFLOW_ORIGIN to an approved HTTPS origin without a path.')
if (!/^https:\/\/[\w-]+\.supabase\.co$/.test(env.VITE_SUPABASE_URL) ||
    !env.VITE_SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_')) throw Error('Set the Supabase HTTPS URL and publishable key for ' + mode)
checkTarget({ release, origin: origin.origin, project: env.VITE_SUPABASE_URL })
const firebase = existsSync(release ? 'android/app/src/release/google-services.json' : 'android/app/google-services.json')
if (firebase) checkFirebase(release)
if (release && (!firebase || origin.hostname.endsWith('.invalid') ||
    !['TASKFLOW_KEYSTORE', 'TASKFLOW_KEY_ALIAS', 'TASKFLOW_STORE_PASSWORD', 'TASKFLOW_KEY_PASSWORD',
      'TASKFLOW_VERSION_CODE', 'TASKFLOW_VERSION_NAME'].every(k => process.env[k]))) {
  throw Error('Release requires a verified site, Firebase configuration, version and signing credentials.')
}
if (!firebase) console.warn('No google-services.json. Android alerts are disabled for this build.')
// Let Capacitor apply system bar and IME insets to the WebView itself.
await build({ mode, plugins: [{
  name: 'android-shell',
  transformIndexHtml: html => html.replace(', viewport-fit=cover', '')
    .replace("connect-src 'self'", "connect-src 'self' " + origin.origin),
}], define: { 'import.meta.env.VITE_ANDROID_PUSH': JSON.stringify(firebase) } })
execFileSync('node_modules/.bin/cap', ['sync', 'android'], { stdio: 'inherit' })
// The widget uses the same public project configuration as the bundled client.
if (!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(env.VITE_SUPABASE_PUBLISHABLE_KEY)) throw Error('Invalid publishable key')
writeFileSync('android/app/taskflow.properties', 'host=' + origin.hostname + '\ntarget=' + (release ? 'release' : 'debug') +
  '\nproject=' + env.VITE_SUPABASE_URL + '\npublishable=' + env.VITE_SUPABASE_PUBLISHABLE_KEY + '\n')
if (target !== 'sync') execFileSync('./gradlew', [release ? 'assembleRelease' : 'assembleDebug'], { cwd: 'android', stdio: 'inherit' })
