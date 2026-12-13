// Start OAuth on staging and simulate cancellation without contacting Google or signing in.
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { createHash, randomBytes } from 'node:crypto'
import { checkTarget, staging } from '../scripts/targets.mjs'
import { androidReturn, PILOT_CALLBACK } from '../src/lib/enrollment.js'
import { base } from './builds.mjs'

async function checkCancellation(platform, returnTo, state) {
  // Supabase can silently substitute its site URL if a requested redirect is missing.
  const callback = new URL('/auth/v1/callback', staging)
  callback.search = new URLSearchParams({state, error:'access_denied', error_description:'User cancelled sign-in'})
  const response = await fetch(callback, {
    redirect:'manual', signal:AbortSignal.timeout(12000),
  }).catch(() => { throw Error(platform+' cancellation request failed.') })
  const location = response.headers.get('location')
  if (![302,303,307].includes(response.status) || location?.split(/[?#]/)[0] !== returnTo) {
    throw Error(platform+' did not return to its staging login.')
  }
  const result = new URL(location)
  const params = [result.searchParams, new URLSearchParams(result.hash.slice(1))]
  if (!params.some(p => p.get('error') === 'access_denied') ||
      params.some(p => p.has('code') || p.has('access_token') || p.has('refresh_token')) ||
      (returnTo === PILOT_CALLBACK && androidReturn(location, PILOT_CALLBACK) !== '/?error=cancelled')) {
    throw Error(platform+' did not return a clean cancellation.')
  }
}

const env = parseEnv(readFileSync('.env.taskflow-pilot.local', 'utf8'))
checkTarget({ release:false, project:env.VITE_SUPABASE_URL })
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!key?.startsWith('sb_publishable_')) throw Error('Missing staging publishable key.')
const settings = await fetch(staging + '/auth/v1/settings', {
  headers:{apikey:key}, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(12000),
})
if (!settings.ok) throw Error('Could not read staging Auth settings.')
if ((await settings.json()).external?.google !== true) {
  console.error('Google is disabled on taskflow-staging.')
  process.exitCode = 1
} else {
  let expectedClient
  for (const [platform, returnTo] of [['Web',base+'/'],['Android',PILOT_CALLBACK]]) {
    const params = new URLSearchParams({
      provider:'google', redirect_to:returnTo, prompt:'select_account',
      code_challenge:createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'),
      code_challenge_method:'s256',
    })
    const response = await fetch(staging + '/auth/v1/authorize?' + params, {
      redirect:'manual', signal:AbortSignal.timeout(12000),
    })
    const location = response.headers.get('location')
    if (!location || ![302,303,307].includes(response.status)) throw Error(platform+' did not start OAuth.')
    const dest = new URL(location)
    const client = dest.searchParams.get('client_id')
    if (dest.origin !== 'https://accounts.google.com' || !client?.endsWith('.apps.googleusercontent.com') ||
        dest.searchParams.get('redirect_uri') !== staging + '/auth/v1/callback' ||
        dest.searchParams.get('response_type') !== 'code' || !dest.searchParams.get('state') ||
        (expectedClient && expectedClient !== client)) throw Error(platform+' OAuth destination mismatch.')
    expectedClient = client
    await checkCancellation(platform, returnTo, dest.searchParams.get('state'))
    console.log(platform+' starts Google sign-in and a simulated denial returns to the exact staging login.')
  }
  console.log('Both use the same Google client. A real account return and approval still require a tester.')
}
