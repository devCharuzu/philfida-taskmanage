// Offline. No storage or server credentials required.
import { inspectApk, releaseApk } from './release.mjs'

const [mode, file, previous, extra] = process.argv.slice(2)
const pilot = mode === '--staging'
if ((!pilot && mode !== '--production') || (pilot && (!file || !previous)) || extra) {
  throw Error('Use --staging new.apk previous.apk or --production [new.apk] [previous.apk]')
}
const { metadata } = inspectApk(file || releaseApk, { previous, pilot })
console.log('Verified locally', { environment:mode.slice(2), ...metadata, upgradeChecked:!!previous })
