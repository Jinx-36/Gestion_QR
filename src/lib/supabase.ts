import { createClient } from '@supabase/supabase-js'

/**
 * Reads the Supabase credentials injected by Vite at build time.
 *
 * `import.meta.env` values are inlined into the client bundle, so only the
 * public anon key may ever be stored there. Service-role keys must never be
 * added to this project.
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

// Fail fast with an actionable message instead of letting every later network
// call fail with an opaque "Invalid URL" error.
if (!supabaseUrl || !supabaseAnonKey) {
  const missingVariables = [
    ...(supabaseUrl ? [] : ['VITE_SUPABASE_URL']),
    ...(supabaseAnonKey ? [] : ['VITE_SUPABASE_ANON_KEY']),
  ]

  throw new Error(
    `Missing Supabase configuration: ${missingVariables.join(', ')}. ` +
      'Create a .env.local file at the project root (see .env.example) and ' +
      'restart the development server.',
  )
}

/**
 * Shared Supabase client for authentication, database queries, storage and
 * realtime subscriptions.
 *
 * Sessions are persisted in localStorage and refreshed automatically so an
 * organizer stays signed in between visits. `detectSessionInUrl` is enabled
 * to support Supabase auth links (for example password recovery).
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})
