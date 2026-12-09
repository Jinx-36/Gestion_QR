/// <reference types="vite/client" />

/**
 * Environment variables consumed by the application.
 * Keeping them typed here gives autocompletion and makes a missing or
 * misspelled variable visible at compile time.
 */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
