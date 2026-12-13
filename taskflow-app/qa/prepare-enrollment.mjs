// Rebuild the isolated web client and extract the two exact APK bundles for Chrome.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { build } from 'vite'
import { pilotOptions } from '../scripts/pilot.mjs'
import { web } from './builds.mjs'

const files = [
  ['.cache/staging-builds/TaskFlow-Staging-1.4.apk', '.cache/check-1.4'],
  ['android/app/build/outputs/apk/pilot/taskflow-pilot.apk', '.cache/check-1.5'],
]
for (const [apk, dir] of files) {
  if (!existsSync(apk)) throw Error('Missing staging fixture ' + apk)
  execFileSync('unzip', ['-oq',apk,'assets/public/*','-d',dir])
}
await build(pilotOptions(web))
