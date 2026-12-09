import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { ProfileRole } from '../types/database'

/**
 * Client for the `manage-users` Edge Function.
 *
 * The function owns the service-role key; this module only sends the caller's
 * JWT (added automatically by `supabase.functions.invoke`) and translates the
 * function's French error payloads into a single `Error` the UI can display.
 */

const FUNCTION_NAME = 'manage-users'

export interface OrganizerAccount {
  id: string
  email: string
  full_name: string
  role: ProfileRole
  created_at: string
}

export interface CreateOrganizerInput {
  full_name: string
  email: string
  password: string
  role: ProfileRole
}

export interface UpdateOrganizerInput {
  id: string
  full_name: string
  role: ProfileRole
}

interface ManageUsersErrorBody {
  error?: unknown
}

const GENERIC_ERROR =
  'Le service de gestion des comptes est indisponible. Vérifiez votre connexion, puis réessayez.'

/**
 * Reads the French `{ error }` body returned by the Edge Function.
 *
 * `FunctionsHttpError.context` is the raw `Response`, which must be cloned
 * before reading because the SDK may already have consumed it.
 */
async function readFunctionError(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response | undefined
    const status = response?.status ?? 0

    if (response) {
      try {
        const body = (await response
          .clone()
          .json()) as ManageUsersErrorBody

        if (typeof body.error === 'string' && body.error.trim()) {
          return body.error
        }
      } catch {
        // Fall back to a status-based message below.
      }
    }

    if (status === 401) {
      return 'Votre session a expiré. Reconnectez-vous, puis réessayez.'
    }

    if (status === 403) {
      return "Vous n'avez pas les droits nécessaires pour gérer les comptes."
    }

    if (status === 404) {
      return "Le service de gestion des comptes n'est pas déployé sur ce projet Supabase."
    }

    if (status === 409) {
      return 'Un compte existe déjà avec cette adresse e-mail.'
    }

    if (status === 400) {
      return 'La demande est invalide. Vérifiez les informations saisies.'
    }

    return 'Le service de gestion des comptes a rencontré une erreur. Réessayez dans un instant.'
  }

  if (error instanceof FunctionsFetchError) {
    return 'Impossible de contacter le service de gestion des comptes. Vérifiez votre connexion internet.'
  }

  if (error instanceof FunctionsRelayError) {
    return 'Le service de gestion des comptes est momentanément indisponible. Réessayez dans un instant.'
  }

  return GENERIC_ERROR
}

/** Invokes the Edge Function and throws a French `Error` on any failure. */
async function invokeManageUsers<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, {
    body,
  })

  if (error) {
    throw new Error(await readFunctionError(error))
  }

  // Defensive: a 2xx response should never carry an `error`, but if it does,
  // surface the French message instead of returning malformed data.
  if (data && typeof data === 'object' && 'error' in data) {
    const message = (data as ManageUsersErrorBody).error

    if (typeof message === 'string' && message.trim()) {
      throw new Error(message)
    }
  }

  return data as T
}

/** Returns every organizer account, newest first for the UI. */
export async function listOrganizers(): Promise<OrganizerAccount[]> {
  const result = await invokeManageUsers<{ users?: OrganizerAccount[] }>({
    action: 'list',
  })

  return (result.users ?? []).slice().reverse()
}

export async function createOrganizer(
  input: CreateOrganizerInput,
): Promise<OrganizerAccount> {
  const result = await invokeManageUsers<{ user: OrganizerAccount }>({
    action: 'create',
    ...input,
  })

  return result.user
}

export async function updateOrganizer(
  input: UpdateOrganizerInput,
): Promise<OrganizerAccount> {
  const result = await invokeManageUsers<{ user: OrganizerAccount }>({
    action: 'update',
    ...input,
  })

  return result.user
}

export async function deleteOrganizer(id: string): Promise<void> {
  await invokeManageUsers<{ deleted: boolean }>({ action: 'delete', id })
}
