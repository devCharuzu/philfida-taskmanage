import { android, pilot, protectedStorage } from './platform'
import { credentials } from './access'
import { staffFetch } from './staffFetch'
import { createClient } from '@supabase/supabase-js'

// Environment variables
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL
export const googleStorageKey = SUPABASE_URL ? 'sb-' + new URL(SUPABASE_URL).hostname.split('.')[0] + '-auth-token' : 'taskflow-auth'
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

// Debug logging utility (only in development)
const debugLog = (message, data = null) => {
  if (import.meta.env.DEV && !import.meta.env.SSR) {
    console.log(`[Supabase] ${message}`, data || '')
  }
}

// A local Supabase stack (`supabase start`) serves plain http on 127.0.0.1 and
// issues a JWT anon key, so the https/sb_ rules below would reject it — and in
// dev these errors throw rather than warn, so the app would not render at all.
// Deployed builds always have an https URL, which makes this false and leaves
// both rules fully in force.
const isLocalSupabase = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(SUPABASE_URL || '')

// Environment validation
const validateEnvironment = () => {
  const errors = []

  if (!SUPABASE_URL) {
    errors.push('VITE_SUPABASE_URL is missing')
  } else if (!SUPABASE_URL.startsWith('https://') && !isLocalSupabase) {
    errors.push('VITE_SUPABASE_URL must be a valid HTTPS URL, or a local Supabase stack (http://127.0.0.1:54321)')
  }

  if (!SUPABASE_PUBLISHABLE_KEY) {
    errors.push('VITE_SUPABASE_PUBLISHABLE_KEY is missing')
  } else if (!SUPABASE_PUBLISHABLE_KEY.startsWith('sb_') && !isLocalSupabase) {
    errors.push('VITE_SUPABASE_PUBLISHABLE_KEY appears invalid (should start with sb_)')
  } else if (SUPABASE_PUBLISHABLE_KEY.length < 30) {
    errors.push('VITE_SUPABASE_PUBLISHABLE_KEY appears incomplete (too short)')
  }

  return errors
}

// Supabase client config
const supabaseConfig = {
  auth: {
    flowType: 'pkce',
    storageKey: googleStorageKey,
    detectSessionInUrl: false, // One explicit PKCE exchange on both platforms.
    ...(android ? { storage: protectedStorage } : {}),
    persistSession: true,
    autoRefreshToken: true,
    debug: false,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
  global: {
    ...(SUPABASE_URL ? { fetch: staffFetch(SUPABASE_URL, credentials, fetch, pilot) } : {}),
    headers: {
      'X-Client-Info': 'taskflow-app/1.0.0',
    },
  },
  db: {
    schema: 'public',
  },
}

// Validate environment
const envErrors = validateEnvironment()

let supabaseClient
let utils

if (envErrors.length > 0) {
  const errorMessage = [
    'Supabase configuration error:',
    ...envErrors,
    '',
    'Please set the following in your .env.local file:',
    '  VITE_SUPABASE_URL=https://your-project-id.supabase.co',
    '  VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...',
    '',
    'Get these values from: Supabase Dashboard → Settings → API',
    'Then restart your dev server: npm run dev',
  ].join('\n')

  console.error(errorMessage)

  if (import.meta.env.PROD) {
    console.warn('Running in production with missing env vars — app will not function correctly.')
    supabaseClient = createClient('https://placeholder.supabase.co', 'placeholder-key', {
      auth: { persistSession: false },
    })
  } else {
    throw new Error(errorMessage)
  }

  utils = {
    isAuthenticated: () => Promise.resolve(false),
    getCurrentUser: () => Promise.resolve(null),
    signOut: () => Promise.resolve(false),
  }
} else {
  debugLog('Environment validated ✓')
  debugLog('URL:', SUPABASE_URL.substring(0, 30) + '...')
  debugLog('Key:', SUPABASE_PUBLISHABLE_KEY.substring(0, 10) + '...')

  // Create the Supabase client
  supabaseClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, supabaseConfig)

  // Only probe from the development browser. SSR tests must not contact a configured database.
  if (import.meta.env.DEV && !import.meta.env.SSR) {
    supabaseClient
      .from('Users')
      .select('ID')   // not 'count' — aggregates need table-wide SELECT
      .limit(1)
      .then(({ error }) => {
        if (error) {
          console.error('[Supabase] Connection test failed:', error.message)
          if (error.message?.includes('Legacy API keys are disabled')) {
            console.error(
              '[Supabase] Legacy API keys are disabled.\n' +
              'Go to Supabase Dashboard → Settings → API → get the new Publishable key\n' +
              'and update VITE_SUPABASE_PUBLISHABLE_KEY in your .env.local'
            )
          }
        } else {
          debugLog('Connection test passed ✓')
        }
      })
  }

  // Utility functions
  utils = {
    // Check if user is authenticated
    isAuthenticated: async () => {
      try {
        const { data: { session }, error } = await supabaseClient.auth.getSession()
        if (error) throw error
        return !!session
      } catch (error) {
        debugLog('isAuthenticated failed:', error)
        return false
      }
    },

    // Get current user
    getCurrentUser: async () => {
      try {
        const { data: { user }, error } = await supabaseClient.auth.getUser()
        if (error) throw error
        return user
      } catch (error) {
        debugLog('getCurrentUser failed:', error)
        return null
      }
    },

    // Sign out
    signOut: async () => {
      try {
        const { error } = await supabaseClient.auth.signOut()
        if (error) throw error
        debugLog('Signed out ✓')
        return true
      } catch (error) {
        debugLog('signOut failed:', error)
        return false
      }
    },
  }

  debugLog('Supabase client ready ✓')
}

export const supabase = supabaseClient
export const supabaseUtils = utils
export default supabase

// Staging can be prepared before the agency has configured its test OAuth client.
export async function stagingGoogleEnabled(signal) {
  const response = await fetch(SUPABASE_URL + '/auth/v1/settings', {
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY }, signal, cache: 'no-store',
  })
  if (!response.ok) throw Error('Cannot check Google sign-in.')
  return (await response.json()).external?.google === true
}
