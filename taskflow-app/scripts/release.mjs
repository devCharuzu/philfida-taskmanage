import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { production, staging, website } from './targets.mjs'

export const releaseApk = 'android/app/build/outputs/apk/release/app-release.apk'
const appId = 'ph.gov.philfida.taskflow'
const hash = data => createHash('sha256').update(data).digest('hex')
const run = (tool, ...args) => execFileSync(tool, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })

function identify(file, bin) {
  const verification = run(join(bin, 'apksigner'), 'verify', '--print-certs', file)
  const certs = [...verification.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]{64})$/gmi)]
  if (certs.length !== 1) throw Error('Expected one verified APK signer.')
  const manifest = run(join(bin, 'aapt'), 'dump', 'badging', file)
  const pkg = manifest.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/)
  if (!pkg) throw Error('Missing APK identity or version.')
  return { packageName:pkg[1], version_code:Number(pkg[2]), version_name:pkg[3],
    debug:manifest.includes('application-debuggable'), signer:certs[0][1].toLowerCase() }
}

export function checkIdentity(current, previous, pilot, fingerprint) {
  if (current.packageName !== appId + (pilot ? '.staging' : '') || current.debug !== pilot ||
      !Number.isSafeInteger(current.version_code) || current.version_code < 1) {
    throw Error('Wrong APK package, build type or version.')
  }
  if (!pilot && (!/^(?:[A-Fa-f0-9]{2}:){31}[A-Fa-f0-9]{2}$/.test(fingerprint || '') ||
      current.signer !== fingerprint.replaceAll(':','').toLowerCase())) throw Error('Release certificate mismatch.')
  if (previous && (previous.packageName !== current.packageName || previous.signer !== current.signer ||
      previous.version_code >= current.version_code)) throw Error('Expected a higher version with the same package and signer.')
}

export function inspectApk(file, { previous, pilot = false, env = process.env } = {}) {
  const bin = env.ANDROID_BUILD_TOOLS
  if (!bin) throw Error('Set ANDROID_BUILD_TOOLS to the directory containing aapt and apksigner.')
  const apk = resolve(file)
  const bytes = readFileSync(apk)
  const current = identify(apk, bin)
  checkIdentity(current, previous && identify(resolve(previous), bin), pilot, env.TASKFLOW_CERT_SHA256)
  const tree = run(join(bin, 'aapt'), 'dump', 'xmltree', apk, 'AndroidManifest.xml')
  const filters = tree.split('E: intent-filter').slice(1).map(fragment => fragment.split('E: meta-data')[0])
  const scheme = pilot ? appId + '.staging' : 'https'
  const host = pilot ? 'auth' : new URL(website).hostname
  if (!filters.some(f => f.includes('="' + scheme + '"') && f.includes('="' + host + '"') &&
        f.includes('="/android/callback"') && (pilot || /android:autoVerify.*0xffffffff/.test(f))) ||
      (!pilot && tree.includes(appId + '.staging'))) throw Error('Incorrect Android sign-in callback.')
  const html = run('unzip', '-p', apk, 'assets/public/index.html')
  const entry = html.match(/src="\/(assets\/index-[\w-]+\.js)"/)?.[1]
  if (!entry) throw Error('Missing TaskFlow frontend.')
  const code = run('unzip', '-p', apk, 'assets/public/' + entry)
  if (!code.includes(pilot ? staging : production) || code.includes(pilot ? production : staging) ||
      (!pilot && !code.includes(website))) throw Error('Website or backend mismatch in the packaged app.')
  const sha256 = hash(bytes)
  if (sha256 !== hash(readFileSync(apk))) throw Error('APK changed during verification.')
  const { version_code, version_name } = current
  return { bytes, metadata: { version_code, version_name, bytes: bytes.length, sha256 } }
}

export async function publish(db, artifact, minimum_code, notes) {
  const { bytes, metadata } = artifact
  const { version_code } = metadata
  if (!notes?.trim() || !Number.isSafeInteger(minimum_code) || minimum_code < 1 || minimum_code > version_code) {
    throw Error('Check the minimum compatible version and release notes.')
  }
  const latest = await db.from('android_releases').select('version_code').order('version_code',{ ascending:false }).limit(1)
  if (latest.error || version_code <= (latest.data[0]?.version_code || 0)) throw Error('Increase the APK version code.')
  const bucket = 'taskflow-releases'
  const config = await db.storage.getBucket(bucket)
  if (config.error || config.data?.public !== false) throw Error('Private release bucket required.')
  const store = db.storage.from(bucket)
  const path = 'taskflow-' + version_code + '.apk'
  const upload = await store.upload(path, bytes, { upsert:false, contentType:'application/vnd.android.package-archive' })
  if (upload.error) throw Error('APK upload failed. Check the bucket, size limit and immutable version.')
  const copy = await store.download(path)
  if (copy.error || copy.data?.size !== metadata.bytes || hash(Buffer.from(await copy.data.arrayBuffer())) !== metadata.sha256) {
    throw Error('Uploaded APK failed verification. It remains unpublished.')
  }
  const result = await db.from('android_releases').insert({ ...metadata, minimum_code, notes:notes.trim(), published:true })
  if (result.error) throw Error('APK uploaded but unpublished. Reconcile the metadata before retrying.')
}
