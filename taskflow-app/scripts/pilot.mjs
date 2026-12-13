import { checkTarget } from './targets.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { build, preview } from 'vite'

export function pilotOptions(outDir, android = false) {
  // Do not inherit the web app's .env.local or shell credentials.
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } =
    parseEnv(readFileSync('.env.taskflow-pilot.local', 'utf8'))
  checkTarget({ release: false, project: url })
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !key?.startsWith('sb_publishable_')) {
    throw Error('Set the isolated pilot project URL and publishable key.')
  }
  // The normal web checkout may already target production.
  if (existsSync('.env.local') && url === parseEnv(readFileSync('.env.local', 'utf8')).VITE_SUPABASE_URL) {
    throw Error('The pilot must use a separate project from the regular web app.')
  }
  return {
    mode: 'taskflow-pilot', envDir: false, envPrefix: 'PILOT_NO_INHERITED_ENV_',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(key),
      'import.meta.env.VITE_VAPID_PUBLIC_KEY': '""',
      'import.meta.env.VITE_TASKFLOW_ORIGIN': '""',
      'import.meta.env.VITE_ANDROID_PUSH': JSON.stringify(android),
    },
    plugins: android ? [{
      name: 'android-pilot-insets',
      transformIndexHtml: html => html.replace(', viewport-fit=cover', ''),
    }] : [],
    build: { outDir, emptyOutDir: true },
  }
}

if (process.argv[1] === resolve('scripts/pilot.mjs')) {
  const options = pilotOptions(resolve('.cache/pilot-web'))
  await build(options)
  const server = await preview({
    configFile: false, envDir: false, build: { outDir: options.build.outDir },
    preview: { host: '127.0.0.1', port: 4176, strictPort: true },
  })
  server.printUrls()
}
