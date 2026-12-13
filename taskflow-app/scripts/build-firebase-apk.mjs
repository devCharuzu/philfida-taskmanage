import { execFileSync } from 'node:child_process'
import { basename, join, resolve } from 'node:path'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { build } from 'vite'
import { checkFirebase } from './firebase-config.mjs'

const pilot = process.argv[2] === 'pilot'
const projectId = checkFirebase()
const variant = pilot ? 'pilot' : 'firebase-test'
const output = 'android/app/build/outputs/apk/' + variant
mkdirSync('.cache', { recursive: true })
const temp = mkdtempSync(resolve('.cache/firebase-test-'))
const android = join(temp, 'android')

// Keep the test bundle out of dist, the normal Android assets and all release tasks.
try {
  symlinkSync(resolve('node_modules'), join(temp, 'node_modules'), 'dir')
  for (const file of ['package.json', 'capacitor.config.json', 'android/gradlew', 'android/gradle',
    'android/gradle.properties', 'android/build.gradle', 'android/settings.gradle', 'android/variables.gradle',
    'android/app/build.gradle', 'android/app/proguard-rules.pro', 'android/app/google-services.json',
    'android/app/src/main', 'android/app/src/debug']) {
    cpSync(file, join(temp, file), { recursive: true, filter: src => !['assets', '.DS_Store'].includes(basename(src)) })
  }
  const labels = join(android, 'app/src/main/res/values/strings.xml')
  writeFileSync(labels, readFileSync(labels, 'utf8').replaceAll('>TaskFlow<', pilot ? '>TaskFlow Staging<' : '>TaskFlow Test<'))
  writeFileSync(join(android, 'app/taskflow.properties'), 'target=debug\n')

  const outDir = join(temp, 'dist')
  if (pilot) {
    const { pilotOptions } = await import('./pilot.mjs')
    await build(pilotOptions(outDir, true))
  } else await build({
    root: 'firebase-test', configFile: false, envDir: false, publicDir: false,
    define: { __FIREBASE_PROJECT__: JSON.stringify(projectId) },
    build: { outDir, emptyOutDir: true, target: 'chrome89' },
  })
  execFileSync(resolve('node_modules/.bin/cap'), ['sync', 'android'], { cwd: temp, stdio: 'inherit' })
  execFileSync('./gradlew', [':app:assembleDebug'], { cwd: android, stdio: 'inherit' })
  mkdirSync(output, { recursive: true })
  const apk = join(output, 'taskflow-' + variant + '.apk')
  copyFileSync(join(android, 'app/build/outputs/apk/debug/app-debug.apk'), apk)
  console.log('TaskFlow debug APK written to ' + apk)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
