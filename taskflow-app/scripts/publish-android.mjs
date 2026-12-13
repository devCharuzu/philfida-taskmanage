// Only run after release approval. Use android:verify for a local, read-only check.
import { backend } from '../server/backend.js'
import { checkTarget } from './targets.mjs'
import { inspectApk, publish, releaseApk } from './release.mjs'

if (process.env.TASKFLOW_ANDROID_ENV !== 'production') throw Error('Production release configuration required.')
checkTarget({ release:true, project:process.env.SUPABASE_URL })
const artifact = inspectApk(releaseApk)
await publish(backend(), artifact, Number(process.env.TASKFLOW_MINIMUM_CODE), process.env.TASKFLOW_RELEASE_NOTES)
console.info(artifact.metadata)
